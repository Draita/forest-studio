// Persistent quick-render session: one vite server and one headless Edge stay up, every command talks to the open tab over CDP (no relaunch, no GPU context switch).
// node tools/live-audit/quickd.mjs start [--scene "Hill Line"] [--port 8768] [--cdp 9333] [--size 1280x900] [--flags "--use-angle=d3d11 ..."]
// node tools/live-audit/quickd.mjs shot --scene "Fog Grove" --preset draft --out shots/a.png [--w 1600]   (scene optional: loads it into the same tab first)
// node tools/live-audit/quickd.mjs cam --pos x,y,z --target x,y,z [--focal 35]     (cam alone prints the current camera)
// node tools/live-audit/quickd.mjs scene "Hill Line"  (always (re)loads it; reload the page first after editing src/: eval "location.reload()")
// node tools/live-audit/quickd.mjs world [off]   (10 km world on/off, waits for the build)
// node tools/live-audit/quickd.mjs eval "js"  |  status  |  stop
// SHARED: `start` reuses a running session (from any worktree: it swaps vite to this checkout and reloads the tab).
// QUICKD_SLOT=1 env: a separate browser on ports 8769/9334 with its own profile (when another session holds the shared one).
// Agents never `stop`: the browser stays warm for the next one. Only the user or the main session stops it.
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, readFileSync, rmSync, writeFileSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const SLOT = +(process.env.QUICKD_SLOT ?? 0) /* QUICKD_SLOT=1,2..: a separate browser (own state, profile and ports) that never touches the shared one */;
const STATE = join(tmpdir(), SLOT ? `forest-quickd-${SLOT}.json` : 'forest-quickd.json');
const sleep = ms => new Promise(r => setTimeout(r, ms));
const [cmd, ...rest] = process.argv.slice(2);
const A = {};
const pos = [];
for (let i = 0; i < rest.length; i++) rest[i].startsWith('--') ? (A[rest[i].slice(2)] = rest[++i]) : pos.push(rest[i]);
const st = () => (existsSync(STATE) ? JSON.parse(readFileSync(STATE, 'utf8')) : null);
const up = url => fetch(url).then(r => r.ok, () => false);

/* one Runtime.evaluate on the open tab; the page's promise is awaited, the value comes back as JSON */
async function page(expression) {
 const s = st();
 if (!s) throw new Error('not started: run `start` first');
 writeFileSync(STATE, JSON.stringify({ ...s, t: Date.now() })) /* last use: another checkout may not take the session while it is busy */;
 const tabs = await (await fetch(`http://127.0.0.1:${s.cdp}/json/list`)).json();
 const tab = tabs.find(t => t.type === 'page' && t.url.includes(`localhost:${s.port}`));
 if (!tab) throw new Error('no app tab open');
 const ws = new WebSocket(tab.webSocketDebuggerUrl);
 await new Promise((ok, no) => ((ws.onopen = ok), (ws.onerror = no)));
 const r = await new Promise(ok => {
  ws.onmessage = m => {
   const d = JSON.parse(m.data);
   if (d.id === 1) ok(d.result);
  };
  ws.send(JSON.stringify({ id: 1, method: 'Runtime.evaluate', params: { expression, awaitPromise: true, returnByValue: true } }));
 });
 ws.close();
 if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text);
 return r.result.value;
}

const loadScene = name =>
 page(`(async()=>{const fs=window.fs,sl=ms=>new Promise(r=>setTimeout(r,ms));
 await fs.setMode('edit');fs.applyState(structuredClone(fs.SCENES[${JSON.stringify(name)}]));fs.setView('cam');await sl(3000);fs.lodNow();fs.setLq(true);fs.lodNow();await sl(4000);
 for(let i=0;i<20;i++){fs.pass();await fs.renderer.backend.device.queue.onSubmittedWorkDone();await sl(16)}
 return fs.renderer.domElement.width+'x'+fs.renderer.domElement.height})()`);

const serve = (s, port) => {
 s.vite = spawn('node', [join(ROOT, 'node_modules', 'vite', 'bin', 'vite.js'), '--port', port, '--strictPort'], { cwd: ROOT, detached: true, stdio: 'ignore', windowsHide: true }).pid;
 s.root = ROOT;
};
const waitApp = async () => {
 for (let i = 0; i < 120; i++) {
  if (await page('!!window.fs?.setLq').catch(() => false)) return;
  await sleep(500);
 }
};

/* shared session: a running Edge is reused by every agent and worktree; a different checkout only swaps vite and reloads the tab (Edge, its GPU process and the CDN cache stay warm) */
const old = cmd === 'start' && st();
if (old && !(await up(`http://127.0.0.1:${old.cdp}/json/version`))) rmSync(STATE);
if (old && existsSync(STATE)) {
 const moved = old.root !== ROOT;
 const idle = (Date.now() - (old.t ?? 0)) / 60000;
 if (moved && idle < 10 && !A.take) throw new Error(`in use by ${old.root} (${idle.toFixed(1)} min ago): wait until it is idle for 10 min, or pass --take`);
 const dead = !(await up(`http://localhost:${old.port}/`)) /* vite died (same checkout): serve it again */;
 if (moved || dead) {
  if (old.vite) spawnSync('taskkill', ['/PID', old.vite, '/T', '/F']);
  await sleep(500);
  serve(old, old.port);
  for (let i = 0; i < 60 && !(await up(`http://localhost:${old.port}/`)); i++) await sleep(500);
  old.scene = '';
  writeFileSync(STATE, JSON.stringify(old));
  await page('setTimeout(()=>location.reload(),50),1').catch(() => 0);
  await sleep(1000);
  await waitApp();
 }
 if (A.scene) (await loadScene(A.scene), (old.scene = A.scene), writeFileSync(STATE, JSON.stringify(old)));
 console.log('reused', moved ? 'switched to ' + ROOT : 'same checkout', A.scene ?? '');
} else if (cmd === 'start') {
 const port = +(A.port ?? 8768 + SLOT);
 const cdp = +(A.cdp ?? 9333 + SLOT);
 const s = { port, cdp, vite: 0, root: '', profile: join(tmpdir(), 'fs-quickd-profile' + (SLOT ? '-' + SLOT : '')) /* kept across runs: its HTTP cache holds the CDN three.js (80 s cold) */, scene: '' };
 if (!(await up(`http://localhost:${port}/`))) {
  serve(s, port);
  for (let i = 0; i < 60 && !(await up(`http://localhost:${port}/`)); i++) await sleep(500);
 }
 const EDGE = [String.raw`C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe`, String.raw`C:\Program Files\Microsoft\Edge\Application\msedge.exe`].find(existsSync);
 const flags = ['--headless=new', '--enable-unsafe-webgpu', '--disable-background-timer-throttling', '--disable-renderer-backgrounding', '--disable-gpu-vsync', '--no-first-run', `--window-size=${(A.size ?? '1280x900').replace('x', ',')}`, '--force_high_performance_gpu', `--remote-debugging-port=${cdp}`, '--remote-allow-origins=*', '--user-data-dir=' + s.profile, ...(A.flags ?? '').split(' ').filter(Boolean)];
 spawn(EDGE, [...flags, `http://localhost:${port}/#dev`], { detached: true, stdio: 'ignore', windowsHide: true }).unref();
 writeFileSync(STATE, JSON.stringify(s));
 await waitApp();
 console.log('webgpu:', await page('(async()=>{const a=await navigator.gpu?.requestAdapter();return a?JSON.stringify(a.info&&{v:a.info.vendor,a:a.info.architecture,d:a.info.description}):"none"})()'));
 if (A.scene) (await loadScene(A.scene), (s.scene = A.scene), writeFileSync(STATE, JSON.stringify(s)));
 console.log('started', A.scene ?? '');
} else if (cmd === 'shot') {
 const s = st();
 if (A.scene && A.scene !== s?.scene) (console.log('canvas', await loadScene(A.scene)), writeFileSync(STATE, JSON.stringify({ ...s, scene: A.scene })));
 const t = Date.now();
 const o = JSON.stringify({ preset: A.preset ?? 'good', w: A.w && +A.w, h: A.h && +A.h });
 const r = JSON.parse(await page(`(async()=>{const t=performance.now(),b=await window.fs.quick(${o}),u=await new Promise(r=>{const f=new FileReader();f.onload=()=>r(f.result);f.readAsDataURL(b)});return JSON.stringify({ms:performance.now()-t,fm:b.frameMs,slow:b.slow,u})})()`));
 mkdirSync(dirname(resolve(A.out ?? 'shot.png')), { recursive: true });
 writeFileSync(A.out ?? 'shot.png', Buffer.from(r.u.split(',')[1], 'base64'));
 console.log(`${A.preset ?? 'good'} ${(r.ms / 1000).toFixed(1)} s in page (probe ${r.fm} ms/frame${r.slow ? ', slow fallback: no GI/froxel/SSGI' : ''}), ${((Date.now() - t) / 1000).toFixed(1)} s round trip -> ${A.out ?? 'shot.png'}`);
} else if (cmd === 'scene') (console.log('canvas', await loadScene(pos[0])), writeFileSync(STATE, JSON.stringify({ ...st(), scene: pos[0] })));
else if (cmd === 'cam') {
 const v = k => (A[k] ? `[${A[k]}]` : 'null');
 console.log(await page(`(()=>{const fs=window.fs,p=${v('pos')},t=${v('target')};if(p)fs.pcam.position.set(...p);if(t)fs.ctlC.target.set(...t);if(${!!A.focal})fs.S().cam.focal=${+A.focal};fs.ctlC.update();fs.pass();const q=x=>x.toArray().map(n=>+n.toFixed(2));return JSON.stringify({pos:q(fs.pcam.position),target:q(fs.ctlC.target),focal:fs.S().cam.focal})})()`));
} else if (cmd === 'world') {
 /* the 10 km world on (or `world off`), waits for the macro grid to publish */
 const on = pos[0] !== 'off';
 console.log(await page(`(async()=>{const t=performance.now(),m=window.fs.world(${on}),w={macro:m};window.fs.setView?.('cam');
 for(let i=0;i<240&&!!w.macro.grid!==${on};i++)await new Promise(r=>setTimeout(r,250));
 for(let i=0;i<30;i++){window.fs.pass();await new Promise(r=>setTimeout(r,16))}
 return 'world ${on ? 'on' : 'off'} '+(!!w.macro.grid===${on}?'ready':'TIMEOUT')+' in '+((performance.now()-t)/1000).toFixed(1)+' s'})()`));
} else if (cmd === 'eval') console.log(await page(pos[0]));
else if (cmd === 'status') console.log(st() ?? 'stopped', st() ? await page('document.title+" "+!!window.fs').catch(e => e.message) : '');
else if (cmd === 'stop') {
 const s = st();
 if (s) {
  /* Edge hands off to a new process: kill every Edge on this profile, as run.py does */
  const ps = `Get-CimInstance Win32_Process -Filter "Name='msedge.exe'" | Where-Object { $_.CommandLine -like '*${basename(s.profile)} *' } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }`;
  spawnSync('powershell', ['-NoProfile', '-Command', ps]);
  if (s.vite) spawnSync('taskkill', ['/PID', s.vite, '/T', '/F']);
  await sleep(1000);
  rmSync(STATE);
 }
 console.log('stopped');
} else console.log('usage: start | shot | cam | scene | world | eval | status | stop (see the header)');
