/*
 * scene - one still of a whole scene exactly as the app's Live quick render draws it, from any camera position and rotation. Hidden Edge (quickd.mjs) behind the GPU guard (gpu-guard.mjs).
 *   node tools/live-audit/scene.mjs "Fog Grove" [--pos x,y,z] [--rot x,y,z] [--focal 35] [--preset draft|good] [--w 1600] [--size 1280x900] [--out file.png]
 * The scene is a preset name or a .json / .forest file.
 *   --pos  metres, y above the ground (as in the scene files). Default: the scene's camera
 *   --rot  degrees: x tilt (+ up), y heading (+ left, 0 looks along -z), z roll. Default: the scene's camera, or its target when --pos moves it
 *   --size the app window while the scene loads (default 1280x900). The 10 km map loads under the guard's limit at 900x600; the still keeps its own width (--w)
 * Prints the camera it used, ready to paste back. Default output: shots/render/<scene>.png
 * Exit 1: bad input or the render failed. Exit 2: could not run safely (card busy or not answering, guard stopped it, not on the NVIDIA card).
 * Switched off (2026-12-24): renders go through the CPU renderer (tools/render.mjs), which starts no browser. FS_EDGE_RENDER=1 turns this one back on.
 */
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gunzipSync } from 'node:zlib';

if (process.env.FS_EDGE_RENDER !== '1') {
 console.error('render scene is switched off: it starts hidden Edge on the GPU. Use the CPU renderer: py tools/claude_pipeline.py render [tree|town|terrain]. FS_EDGE_RENDER=1 turns it back on.');
 process.exit(2);
}

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(HERE, '..', '..');
const SLOT = '9'; /* its own browser, profile and ports (8777 / 9342): never the shared one */
const env = { ...process.env, QUICKD_SLOT: SLOT, GPU_DUTY: process.env.GPU_DUTY || '0.3' };
const STATE = join(tmpdir(), `forest-quickd-${SLOT}.json`);
const BEAT = join(tmpdir(), `forest-gpu-guard-${SLOT}.beat`);
const sleep = ms => new Promise(r => setTimeout(r, ms));
const stop = (msg, code = 1) => Object.assign(new Error(msg), { code });

function options() {
 const o = { preset: 'good' };
 const names = [];
 const args = process.argv.slice(2);
 for (let i = 0; i < args.length; i++) {
  const m = /^--(pos|rot|focal|preset|w|size|out)(?:=(.*))?$/.exec(args[i]);
  if (m) o[m[1]] = m[2] ?? args[++i];
  else if (args[i].startsWith('--')) throw stop(`unknown option ${args[i]}`);
  else names.push(args[i]);
 }
 if (names.length !== 1) throw stop('give one scene: a preset name or a .json / .forest file');
 for (const k of ['pos', 'rot']) {
  if (!(k in o)) continue;
  o[k] = String(o[k]).split(',').map(s => (s.trim() ? +s : NaN));
  if (o[k].length !== 3 || !o[k].every(Number.isFinite)) throw stop(`--${k} is three numbers: x,y,z`);
 }
 for (const k of ['focal', 'w']) if (k in o && !((o[k] = +o[k]) > 0)) throw stop(`--${k} is a positive number`);
 if (o.size && !/^\d+x\d+$/.test(o.size)) throw stop('--size is WIDTHxHEIGHT');
 if (!['draft', 'good'].includes(o.preset)) throw stop('--preset is draft or good');
 const file = /\.(json|forest)$/i.test(names[0]);
 if (file) {
  const b = readFileSync(names[0]);
  o.state = JSON.parse(b[0] === 0x1f && b[1] === 0x8b ? gunzipSync(b) : b);
 }
 o.name = file ? basename(names[0]).replace(/\.\w+$/, '') : names[0];
 o.out = resolve(o.out ?? join(ROOT, 'shots', 'render', o.name.replace(/\W+/g, '_') + '.png'));
 return o;
}

function gpu() {
 const r = spawnSync('nvidia-smi', ['--query-gpu=utilization.gpu', '--format=csv,noheader,nounits'], { encoding: 'utf8', timeout: 10000, windowsHide: true });
 const load = parseInt(r.stdout, 10);
 if (r.status !== 0 || !Number.isFinite(load)) throw stop('the graphics card does not answer: ' + (r.stdout || r.stderr || r.error?.message || '').trim().slice(0, 120), 2);
 return load;
}

/* a process with everything it started: quickd's vite would outlive it */
const killTree = p => p && p.exitCode === null && spawnSync('taskkill', ['/PID', String(p.pid), '/T', '/F'], { windowsHide: true });

let guard = null;
let guardLog = '';
let child = null;
/* quickd in a child process, so a guard kill ends the wait at once. until: done when this is printed (`start` stays attached to vite and never exits) */
async function quickd(args, ms, until) {
 const p = (child = spawn(process.execPath, [join(HERE, 'quickd.mjs'), ...args], { cwd: ROOT, env, windowsHide: true }));
 let out = '';
 p.stdout.on('data', d => (out += d));
 p.stderr.on('data', d => (out += d));
 const code = await new Promise(r => {
  const t = setTimeout(() => (killTree(p), r('timeout')), ms);
  const g = () => (killTree(p), r('guard'));
  guard?.once('exit', g);
  if (until) p.stdout.on('data', () => until.test(out) && (clearTimeout(t), guard?.off('exit', g), r(0), p.kill()));
  p.once('exit', c => (clearTimeout(t), guard?.off('exit', g), r(c)));
 });
 child = null;
 if (code === 'guard' || (guard && guard.exitCode !== null)) throw stop('the GPU guard stopped the render: ' + (guardLog.match(/KILLED: .*/)?.[0] ?? guardLog.trim().slice(-200)), 2);
 if (code !== 0) throw stop(`quickd ${args[0]} ${code === 'timeout' ? 'took too long' : 'failed'}: ${out.match(/Error: .*(?:\r?\n\s+at .*){0,4}/)?.[0].replace(/\s*\r?\n\s+/g, ' ') ?? out.trim().slice(-300)}`);
 return out.trim();
}

/* runs in the page: load the scene, place the camera, let Live settle; returns the camera used */
const setup = async o => {
 const fs = window.fs;
 const sl = ms => new Promise(r => setTimeout(r, ms));
 if (!o.state && !fs.SCENES[o.name]) return { error: `unknown scene "${o.name}": ${Object.keys(fs.SCENES).join(', ')}` };
 const st = structuredClone(o.state ?? fs.SCENES[o.name]);
 if (o.pos) st.cam = [...o.pos, ...(st.cam ?? fs.SCENES['Return Home'].cam).slice(3)];
 window.__streamMs = 240000; /* throttled frames: 20 s were too few for the 10 km forest, the still had no trees */
 window.__slowMs = 1e9; /* the limiter's rests are not a slow card: keep GI, fog volume and SSGI */
 await fs.setMode('edit');
 fs.applyState(st);
 fs.setView('cam');
 if (fs.S().world?.on) {
  const m = fs.world(true);
  for (let i = 0; i < 240 && !m.grid; i++) await sl(250);
  if (!m.grid) return { error: 'the 10 km world did not build' };
 }
 await sl(3000);
 await fs.treesDone();
 const { pcam, ctlC, THREE } = fs;
 if (o.focal) fs.S().cam.focal = o.focal;
 const R = 180 / Math.PI;
 const aim = () => {
  if (!o.rot) return;
  const d = Math.max(2, pcam.position.distanceTo(ctlC.target));
  pcam.quaternion.setFromEuler(new THREE.Euler(o.rot[0] / R, o.rot[1] / R, o.rot[2] / R, 'YXZ')); /* the app's own order (main.js look) */
  ctlC.target.copy(pcam.position).add(new THREE.Vector3(0, 0, -d).applyQuaternion(pcam.quaternion));
  pcam.updateMatrixWorld();
 };
 aim();
 fs.setLq(true);
 fs.lodNow();
 await sl(4000);
 ctlC.enabled = false; /* the orbit control re-aims at its target every frame and would drop the roll; last, since setLq lays the panes out again */
 aim();
 const e = new THREE.Euler().setFromQuaternion(pcam.quaternion, 'YXZ');
 return { pos: o.pos ?? (st.cam ?? fs.SCENES['Return Home'].cam).slice(0, 3).map(a => +a.toFixed(3)), rot: [e.x, e.y, e.z].map(a => +(a * R).toFixed(2)), focal: fs.S().cam.focal };
};

/* every Edge process on this slot's own profile, and how many are left. quickd stop matches only the unquoted path, and Edge's renderers have it quoted */
function sweep() {
 const ps = `$q = { Get-CimInstance Win32_Process -Filter "Name='msedge.exe'" | Where-Object { $_.CommandLine -match 'fs-quickd-profile-${SLOT}("|\\s|$)' } }; for ($i = 0; $i -lt 10; $i++) { $p = @(& $q); if (!$p.Count) { break }; $p | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }; Start-Sleep -Milliseconds 500 }; @(& $q).Count`;
 return +spawnSync('powershell', ['-NoProfile', '-Command', ps], { encoding: 'utf8', windowsHide: true }).stdout.trim();
}

function cleanup() {
 killTree(child);
 if (existsSync(STATE)) spawnSync(process.execPath, [join(HERE, 'quickd.mjs'), 'stop'], { cwd: ROOT, env, windowsHide: true });
 const left = sweep();
 killTree(guard); /* with its nvidia-smi; last, so the card stays watched until Edge is gone */
 if (left) console.error(`warning: ${left} Edge processes of slot ${SLOT} did not stop`);
}

let mine = false;
for (const s of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.on(s, () => (mine && cleanup(), process.exit(2)));
try {
 const o = options();
 if (existsSync(STATE)) throw stop(`another scene render is running, or one was cut off. If none is: QUICKD_SLOT=${SLOT} node tools/live-audit/quickd.mjs stop`, 2);
 const a = gpu();
 await sleep(1000);
 const load = (a + gpu()) / 2;
 if (load > 25) throw stop(`the graphics card is already ${load.toFixed(0)} % busy: try again when it is free`, 2);
 mine = true;
 const t0 = Date.now();
 guard = spawn(process.execPath, [join(HERE, 'gpu-guard.mjs'), 'watch'], { cwd: ROOT, env, windowsHide: true });
 guard.stdout.on('data', d => (guardLog += d));
 guard.stderr.on('data', d => (guardLog += d));
 const watched = () => guard.exitCode === null && existsSync(BEAT) && statSync(BEAT).mtimeMs > t0;
 for (let i = 0; i < 40 && !watched(); i++) await sleep(250);
 if (!watched()) throw stop('the GPU guard did not start: ' + guardLog.trim().slice(-200), 2);
 console.log('starting the app (the first run is slower)');
 const start = await quickd(['start', ...(o.size ? ['--size', o.size] : [])], 240000, /^started/m);
 if (!/"v":"nvidia"/i.test(start)) throw stop('not running on the NVIDIA card: ' + start.slice(-200), 2);
 for (let i = 0; !(await quickd(['eval', '!!window.fs?.setLq'], 30000)).includes('true'); i++) {
  if (i > 40) throw stop('the app did not start');
  await sleep(2000);
 }
 await quickd(['eval', `(() => { window.__gpuErr = []; (fs.renderer).backend.device.addEventListener('uncapturederror', e => __gpuErr.push(e.error.message.slice(0, 300))); return 1; })()`], 30000); /* a refused pipeline draws nothing and only logs */
 const cam = JSON.parse(await quickd(['eval', `(${setup})(${JSON.stringify(o)}).then(JSON.stringify)`], 240000));
 if (cam.error) throw stop(cam.error);
 const gpuErr = JSON.parse(await quickd(['eval', 'JSON.stringify(window.__gpuErr ?? [])'], 30000));
 if (gpuErr.length) throw stop('the graphics card refused a material, so part of the scene is missing: ' + gpuErr.slice(0, 2).join(' | '));
 mkdirSync(dirname(o.out), { recursive: true });
 const shot = await quickd(['shot', '--preset', o.preset, '--out', o.out, ...(o.w ? ['--w', String(o.w)] : [])], 420000);
 if (/slow fallback/.test(shot)) throw stop('the still was drawn without GI and fog volume');
 const { peak } = JSON.parse(readFileSync(BEAT, 'utf8'));
 console.log(`camera: --pos ${cam.pos.join(',')} --rot ${cam.rot.join(',')} --focal ${cam.focal}`);
 console.log(`${o.name}: ${((Date.now() - t0) / 1000).toFixed(0)} s, GPU peak ${peak[0]} % ${peak[1]} W ${peak[2]} C -> ${o.out}`);
} catch (e) {
 console.error('FAIL ' + e.message);
 process.exitCode = e.code === 2 ? 2 : 1;
} finally {
 if (mine) cleanup();
}
