/*
 * scene - one still of a whole scene, drawn by the app itself in plain Node (tools/headless/app.mjs): no browser of any kind.
 *   node tools/headless/scene.mjs "Fog Grove" [--pos x,y,z] [--rot x,y,z] [--focal 35] [--preset draft|good|live|editor|render] [--spp 64] [--w 960] [--h 600] [--out file.png]
 * The scene is a preset name or a .json / .forest file.
 *   --pos  metres, y above the ground (as in the scene files). Default: the scene's camera
 *   --rot  degrees: x tilt (+ up), y heading (+ left, 0 looks along -z), z roll. Default: the scene's camera, or its target when --pos moves it
 *   --preset  draft / good: the app's quick still (Live pipeline, jittered frames added up, film finish). live: one settled Live frame, no film finish.
 *             render: the app's Render mode (path tracer), --spp samples a pixel (default 64).
 *             editor: the editor view. --w / --h are the box the picture is fitted into at the scene's aspect.
 *   --pick x,y;x,y  prints what stands at these pixels of the picture (--w x --h): object, distance, point, slope. With --preset draft
 *   --jump dx,dz  with --preset live: settles, moves the camera by dx,dz (m) and writes a CPU profile of the next 40 frames next to the picture (.cpuprofile), with the main thread's and the whole frame's ms per frame
 *   --dump dir  writes the ground as the app has it, for node tools: every plain mesh over 1000 points (world positions .f32, index .u32), the terrain and world settings (state.json, meshes.json)
 * Every frame is followed by a rest (--rest ms, default 80), so the card is never driven flat out. It uses the GPU: one run at a time.
 * Prints the camera it used, ready to paste back. Default output: shots/render/<scene>.png. Exit 1: bad input or the render failed.
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { basename, dirname, resolve } from 'node:path';
import { createCanvas, ImageData } from '@napi-rs/canvas';
import { boot, step, readCanvas, syncPage, ready, issues, shutdown } from './app.mjs';
import { guardStart, rest, peak } from './gpuSafe.mjs';

const a = process.argv.slice(2),
 opt = (k, d) => (a.includes('--' + k) ? a[a.indexOf('--' + k) + 1] : d),
 vec = k => (a.includes('--' + k) ? opt(k).split(',').map(Number) : null),
 src = a[0],
 isFile = /\.(json|forest)$/i.test(src ?? ''),
 name = isFile ? basename(src).replace(/\.\w+$/, '') : src,
 mode = opt('preset', opt('mode', 'draft')),
 W = +opt('w', 960),
 H = +opt('h', 600),
 N = +opt('frames', mode === 'live' ? 60 : 12),
 REST = +opt('rest', 80),
 pos = vec('pos'),
 rot = vec('rot'),
 focal = +opt('focal', 0),
 out = resolve(opt('out', `shots/render/${(name ?? '').replace(/[^\w.-]+/g, '_')}.png`));
if (!src || !['draft', 'good', 'live', 'editor', 'render'].includes(mode) || [pos, rot].some(v => v && (v.length !== 3 || v.some(isNaN)))) {
 process.stdout.write('usage: node tools/headless/scene.mjs "<scene or file>" [--pos x,y,z] [--rot x,y,z] [--focal mm] [--preset draft|good|live|editor|render] [--spp n] [--w px] [--h px] [--out file.png]\n');
 process.exit(1);
}
const DBG = process.argv.includes('--debug');
if (DBG) (await import('./watch.mjs')).watch(+(process.env.FS_WATCH ?? 60000));
const sleep = ms => new Promise(r => setTimeout(r, ms));
const say = s => process.stdout.write(s + '\n'); /* the harness keeps console for the app's own messages */
const t0 = performance.now(),
 sec = () => ((performance.now() - t0) / 1000).toFixed(1) + ' s';

await guardStart(); /* the kill switch: 60 % load, 230 W, 72 C */
globalThis.__streamMs = 240000; /* the quick still waits this long for the 10 km forest to stream in; 20 s gave a map without trees */
const fs = await boot({ width: W + 40, height: H + 40 }); /* the app keeps a 20 px margin round its view */
if (!isFile && !fs.SCENES[name]) {
 say(`no scene "${name}". Scenes: ${Object.keys(fs.SCENES).join(', ')}`);
 await shutdown(1);
}
const st = isFile ? JSON.parse(readFileSync(src, 'utf8')) : structuredClone(fs.SCENES[name]);
if (pos) st.cam = [...pos, ...(st.cam ?? fs.SCENES['Return Home'].cam).slice(3)];
const dev = fs.renderer.backend.device;
/* one frame of the app's own loop, then wait for the card to finish it and rest */
const frame = async () => {
 const t = performance.now();
 step(1); /* the app's loop: controls, tree detail levels, streaming (it draws nothing by itself while idle) */
 DBG && say('pass...');
 fs.pass(); /* one frame of the camera pane, as the loop draws it */
 DBG && say('submitted');
 await dev.queue.onSubmittedWorkDone();
 const ms = performance.now() - t;
 DBG && say('frame ' + ms.toFixed(0) + ' ms');
 await rest(REST);
 return ms;
};
await fs.setMode('edit');
fs.applyState(st);
fs.setView('cam');
const rd = await ready({ timeout: st.s?.world?.on ? 20000 : 90000 }); /* the 10 km forest only streams while frames are drawn: its workers stay busy here, and the quick still waits for them itself */ /* trees, snow jobs, images, workers */
if (!rd.ok) say('not everything finished loading: ' + JSON.stringify(rd));
if (fs.S().world?.on) {
 const m = fs.world(true); /* the 10 km world */
 for (let i = 0; i < 480 && !m.grid; i++) await sleep(250);
 if (!m.grid) throw new Error('the 10 km world did not build');
}
if (focal) fs.S().cam.focal = focal;
const R = 180 / Math.PI,
 { pcam, ctlC, THREE } = fs;
/* the app's own rotation order (main.js look); the target follows, or the orbit control would turn the camera back */
const aim = () => {
 if (!rot) return;
 const d = Math.max(2, pcam.position.distanceTo(ctlC.target));
 pcam.quaternion.setFromEuler(new THREE.Euler(rot[0] / R, rot[1] / R, rot[2] / R, 'YXZ'));
 ctlC.target.copy(pcam.position).add(new THREE.Vector3(0, 0, -d).applyQuaternion(pcam.quaternion));
 pcam.updateMatrixWorld();
};
aim();
fs.lodNow?.();
say(`scene built ${sec()}`);
let refused = false;
try {
fs.layout();
if (DBG) { const m = document.getElementById('main'), c = fs.renderer.domElement; say(`main ${m?.clientWidth}x${m?.clientHeight} inner ${innerWidth}x${innerHeight} canvas ${c.width}x${c.height} client ${c.clientWidth}x${c.clientHeight} panes ${JSON.stringify(fs.panes?.())}`); }
const times = [];
if (mode !== 'editor') {
 fs.setLq(true);
 await sleep(3000); /* the light-cache build is queued behind the app's own timers and needs no frames */
 await Promise.race([fs.lqReady?.(), sleep(90000)]);
 say(`live ready ${sec()}` + (fs.lqDbg?.().giOk ? '' : ' (light cache NOT built)'));
}
ctlC.enabled = false; /* it re-aims at its target every frame and would drop the roll; last, since Live lays the panes out again */
aim();
fs.applyCam(); /* lens and autofocus for this view */
say(`focus ${fs.S().cam.focus} m`);
fs.lodNow?.();
const e = new THREE.Euler().setFromQuaternion(pcam.quaternion, 'YXZ');
say(`camera: --pos ${(pos ?? (st.cam ?? fs.SCENES['Return Home'].cam).slice(0, 3)).map(v => +(+v).toFixed(3)).join(',')} --rot ${[e.x, e.y, e.z].map(v => +(v * R).toFixed(2)).join(',')} --focal ${fs.S().cam.focal}`);
let png = null;
if (mode === 'draft' || mode === 'good' || mode === 'render') {
 /* the app's quick still drives its own frames, one after the other: give each the same rest */
 const q = dev.queue,
  done = q.onSubmittedWorkDone.bind(q);
 q.onSubmittedWorkDone = async () => (await done(), await rest(REST));
 globalThis.__fsSync = syncPage; /* quick.js copies the finished frame to the CPU before its film finish (src/live/quick.js) */
 globalThis.__slowMs = 1e9; /* the rests are not a slow card: keep GI, fog volume and SSGI */
 const blob = await fs.quick({ preset: mode === 'render' ? 'draft' : mode }); /* before a path trace too: it waits until the 10 km forest has streamed in */
 q.onSubmittedWorkDone = done;
 if (mode !== 'render') png = Buffer.from(await blob.arrayBuffer());
 say(`quick ${mode}: ${(blob.ms / 1000).toFixed(1)} s, ${blob.frameMs} ms a frame`);
}
let img = { width: 0, height: 0 };
if (mode === 'render') {
 const rs = fs.S().render;
 rs.samples = +opt('spp', 64);
 rs.noise = 0;
 rs.denoise = a.includes('--denoise'); /* the noise filter over the finished picture (its weights are fetched once, shims.mjs oidnWeights); off: the bare samples */
 fs.setLq(false);
 await fs.setMode('render');
 say(`render scene built ${sec()}`);
 let told = 0;
 for (const t = performance.now(), max = +opt('max', 900) * 1000; !fs.pt()?.complete; ) {
  if (performance.now() - t > max) { say(`stopped at the time limit (--max ${max / 1000} s), not all samples are in`); break; }
  step(1); /* the app's own loop: one tracer step */
  await dev.queue.onSubmittedWorkDone();
  await rest(REST);
  if (performance.now() - told > 5000) {
   told = performance.now();
   const c = await fs.pt()?.getSampleCountsAsync?.().catch(() => null);
   if (c) say(`${sec()}: ${Math.floor(c.avg)} / ${rs.samples} samples`);
   if (c?.finished >= 1 && c.min >= rs.samples) break; /* 'complete' also waits for the noise filter, which gets its own steps below */
  }
 }
 if (rs.denoise) for (let i = 0; i < 240 && !fs.pt()._denoiser?.complete && !fs.pt()._denoiser?._failed; i++) step(1), await dev.queue.onSubmittedWorkDone(), await sleep(250);
 say(`traced ${sec()}, denoised: ${!!fs.pt()._denoiser?.complete}${fs.pt()._denoiser?._failed ? ' (the filter failed)' : ''}`);
}
if (!png) {
if (mode !== 'render') for (let i = 0; i < N; i++) times.push(await frame());
 else step(1), await dev.queue.onSubmittedWorkDone();
if (a.includes('--jump') && mode === 'live') {
 const [dx, dz] = opt('jump').split(',').map(Number), { Session } = await import('node:inspector/promises'), ses = new Session(), cpu = [], all = [];
 for (let i = 0; i < 60; i++) await frame();
 ses.connect();
 await ses.post('Profiler.enable');
 await ses.post('Profiler.setSamplingInterval', { interval: 500 });
 pcam.position.x += dx;
 pcam.position.z += dz;
 pcam.updateMatrixWorld();
 await ses.post('Profiler.start');
 for (let i = 0; i < 40; i++) {
  const t = performance.now();
  step(1);
  fs.pass();
  cpu.push(performance.now() - t);
  await dev.queue.onSubmittedWorkDone();
  all.push(performance.now() - t);
  await rest(REST);
 }
 const { profile } = await ses.post('Profiler.stop'), f = out.replace(/\.\w+$/, '.cpuprofile');
 mkdirSync(dirname(f), { recursive: true });
 writeFileSync(f, JSON.stringify(profile));
 say(`jump main thread ms: ${cpu.map(v => v.toFixed(0)).join(' ')}`);
 say(`jump whole frame ms: ${all.map(v => v.toFixed(0)).join(' ')}`);
}
img = await readCanvas();
if (a.includes('--debug')) { let m = [0, 0, 0, 0]; for (let i = 0; i < img.data.length; i += 4) for (let k = 0; k < 4; k++) m[k] += img.data[i + k]; say('mean rgba ' + m.map(v => (v / (img.data.length / 4)).toFixed(1)).join(' ') + ' | canvas ' + fs.renderer.domElement.width + 'x' + fs.renderer.domElement.height + ' | draws ' + fs.renderer.info.render.calls + ' tris ' + fs.renderer.info.render.triangles + ' | frame ' + fs.renderer.info.frame + ' | times ' + times.map(t => t.toFixed(0)).join(',')); }
const cv = createCanvas(img.width, img.height);
cv.getContext('2d').putImageData(new ImageData(new Uint8ClampedArray(img.data.buffer), img.width, img.height), 0, 0);
png = cv.toBuffer('image/png');
}
if (a.includes('--pick')) {
 const ray = new THREE.Raycaster();
 let root = pcam;
 while (root.parent) root = root.parent;
 if (!root.children.length) root = fs.scene;
 ray.layers.enableAll();
 ray.far = 20000;
 pcam.updateMatrixWorld();
 for (const p of opt('pick').split(';')) {
  const [x, y] = p.split(',').map(Number);
  ray.setFromCamera({ x: (x / W) * 2 - 1, y: 1 - (y / H) * 2 }, pcam);
  let h = [];
  root.traverseVisible(o => { if (o.isMesh) try { o.raycast(ray, h); } catch {} });
  h = h.sort((u, v) => u.distance - v.distance).slice(0, 4);
  say(`pick ${x},${y}: ` + (h.map(k => {
   const path = [];
   for (let o = k.object; o; o = o.parent) path.unshift(o.name || o.userData?.kind || o.type);
   const n = k.face?.normal.clone().transformDirection(k.object.matrixWorld);
   return `${path.join('/')} [${k.object.geometry?.attributes?.position?.count} pts${k.instanceId != null ? ', instance ' + k.instanceId : ''}] at ${k.distance.toFixed(1)} m (${k.point.toArray().map(v => v.toFixed(1)).join(', ')}) slope ${n ? ((Math.acos(Math.min(1, Math.abs(n.y))) * 180) / Math.PI).toFixed(0) : '?'}`;
  }).join('\n   ') || 'nothing'));
 }
}
if (a.includes('--dump')) {
 const dir = resolve(opt('dump')), list = [];
 mkdirSync(dir, { recursive: true });
 let root = pcam;
 while (root.parent) root = root.parent;
 if (!root.children.length) root = fs.scene;
 root.updateMatrixWorld(true);
 root.traverseVisible(o => {
  const g = o.geometry, at = g?.attributes?.position;
  if (!o.isMesh || o.isInstancedMesh || g.isInstancedBufferGeometry || !at?.array || at.count < 1000 || list.length > 400) return;
  const P = new Float32Array(at.count * 3), v = new THREE.Vector3(), n = list.length, path = [];
  for (let i = 0; i < at.count; i++) v.fromBufferAttribute(at, i).applyMatrix4(o.matrixWorld).toArray(P, i * 3);
  for (let q = o; q; q = q.parent) path.unshift(q.name || q.userData?.kind || q.type);
  writeFileSync(`${dir}/${n}.pos.f32`, new Uint8Array(P.buffer));
  if (g.index) writeFileSync(`${dir}/${n}.idx.u32`, new Uint8Array(Uint32Array.from(g.index.array).buffer));
  list.push({ n, path: path.join('/'), points: at.count, tris: (g.index?.count ?? at.count) / 3, attributes: Object.keys(g.attributes) });
 });
 /* what stands on the ground: every drawn instance's foot within 460 m, and the walking height under it */
 const inst = [], m4 = new THREE.Matrix4(), v = new THREE.Vector3(), Ht = fs.Ht;
 root.traverseVisible(o => {
  if (!o.isInstancedMesh || inst.length > 60000) return;
  for (let i = 0; i < o.count; i++) {
   o.getMatrixAt(i, m4);
   v.setFromMatrixPosition(m4.premultiply(o.matrixWorld));
   if (Math.max(Math.abs(v.x), Math.abs(v.z)) < 460) inst.push([o.id, +v.x.toFixed(2), +v.y.toFixed(3), +v.z.toFixed(2), Ht ? +Ht(v.x, v.z).toFixed(3) : null]);
  }
 });
 writeFileSync(dir + '/instances.json', JSON.stringify(inst));
 if (Ht) {
  const n = 451, q = new Float32Array(n * n);
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) q[j * n + i] = Ht(i * 2 - 450, j * 2 - 450);
  writeFileSync(dir + '/walk.f32', new Uint8Array(q.buffer)); /* Ht every 2 m from (-450, -450), rows along z */
 }
 writeFileSync(dir + '/meshes.json', JSON.stringify(list, null, 1));
 const s = fs.S();
 writeFileSync(dir + '/state.json', JSON.stringify({ state: s, macroWorld: fs.macro?.world ?? null, camera: pcam.position.toArray() }, null, 1));
 say(`dumped ${list.length} meshes to ${dir}`);
}
mkdirSync(dirname(out), { recursive: true });
writeFileSync(out, png);
const s = [...times, 0].sort((x, y) => x - y);
say(`${name} (${mode}${img.width ? ', ' + img.width + 'x' + img.height : ''}): ${png.length >> 10} KB, ${sec()}, GPU peak ${peak()[0]} % ${peak()[1]} W ${peak()[2]} C -> ${out}`);
const bad = issues.filter(i => i.kind === 'error');
refused = bad.some(i => /exceeds the maximum|pipeline creation failed|ValidationError|is invalid due to/i.test(i.msg)); /* the card refused a material: part of the scene is missing from the picture */
if (refused) say('FAILED: the graphics card refused a material, part of the scene is missing');
if (bad.length) say('errors:\n' + bad.slice(0, 8).map(i => ' - ' + i.msg.slice(0, 300)).join('\n'));
} catch (e) {
 say('failed: ' + (e?.stack ?? e));
 issues.filter(i => i.kind === 'error').slice(0, 6).forEach(i => say(' - ' + i.msg.slice(0, 400)));
 await shutdown(1);
}
await shutdown(refused ? 1 : 0);
