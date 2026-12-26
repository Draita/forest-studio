/* node tools/graph/macro-settled-check.mjs [k v] : what Live asks of the computer and the graphics card once a still camera has settled over the 10 km world. The real app runs in Node on a WebGPU device that only
   counts (tools/headless/countGpu.mjs): no graphics card, no browser. Per view: every loader stops (ground chunks, forest, canopy map), the ground on the window is built by the workers, and a settled frame stays under
   fixed counts of draw calls, triangles and uploaded bytes, with no new buffer, bind group or pipeline. The counts do not depend on the speed of the machine. They exist because of two faults that no picture shows:
   the window chunks took 4 ms of the first 600 frames of a still camera, and the 19 tree buffers (14.6 MB) were uploaded again in every frame. */
process.env.FS_GPU = 'count';
const { vs, boot, step, ready, issues } = await import('../headless/app.mjs');
const { GPU, hookRenderer } = await import('../headless/countGpu.mjs');
const { busyWorkers } = await import('../headless/workerHost.mjs');
const say = s => process.stdout.write(s + '\n'), sleep = ms => new Promise(r => setTimeout(r, ms)), exit = process.exit.bind(process), fails = [], ok = (c, m) => { say((c ? 'ok   ' : 'FAIL ') + m); if (!c) fails.push(m); };
setInterval(() => {}, 1000);
globalThis.__streamMs = 240000;
/* two views of the 10 km world with one tree layer in the window: k low over the slope, v from 420 m up. Limits per drawn frame, about 7 % over what they are now, each frame with its sun shadow pass (k 245 calls, 3.26 M triangles; v 145 and 1.73 M) */
const world = { on: true, mtnH: 1500, erosion: 0.6, treeline: 1000, snowline: 1150 }, trees = ['trees', { preset: 'Pine Medium', leaves: true, count: 24, width: 160, depth: 40, scale: 0.45, vary: 0.4 }, [0, 0, -120]];
const VIEWS = {
 k: { azim: 200, cam: [0, 60, 0, -67, 240, -2275], draws: 262, tris: 3.5e6 },
 v: { azim: 300, cam: [0, 420, 0, -800, 0, 680], draws: 155, tris: 1.85e6 }
};
const BYTES = 32768, GROUND = 400, WAIT = 300000; /* buffer bytes per drawn frame (8 kB now); drawn frames until the ground is complete (90 now, 600 when the main thread built the window's chunks); the longest wait for the loaders, ms */
const fs = await boot({ width: 1240, height: 840 }).catch(e => { say('boot: ' + (e.stack ?? e)); exit(1); });
hookRenderer(fs.renderer, c => (c.camera?.isPerspectiveCamera && c.textures?.length > 2 ? 'main' : c.textures?.[0]?.name || 'other'));
const C = await vs().ssrLoadModule('/src/macro/chunks.js'), F = await vs().ssrLoadModule('/src/macro/forest.js'), { farStands } = await vs().ssrLoadModule('/src/macro/farStands.js');
const sum = (L, k) => [...L.values()].reduce((t, r) => t + r[k], 0);
for (const n of process.argv.slice(2).length ? process.argv.slice(2) : Object.keys(VIEWS)) {
 const V = VIEWS[n];
 await fs.setMode('edit');
 fs.applyState({ s: { world, fog: { density: 0.00025, height: 120, on: false }, cam: { focal: 35, aspect: '3:2' }, sun: { azim: V.azim, elev: 40, intensity: 2 } }, cam: V.cam, objs: [trees] });
 fs.setView('cam');
 await ready({ timeout: 20000 });
 const m = fs.world(true);
 for (let i = 0; i < 480 && !m.grid; i++) await sleep(250);
 fs.layout(); fs.setLq(true);
 await sleep(3000);
 await Promise.race([fs.lqReady?.(), sleep(90000)]);
 fs.ctlC.enabled = false; fs.applyCam(); fs.lodNow?.();
 /* frames until nothing loads any more for 40 frames in a row */
 const t0 = performance.now(), busy = () => C.updateChunks(fs.pcam) || C.chunksLeft() > 0 || F.macroForest.update(fs.pcam) || busyWorkers() > 0;
 let quiet = 0, i = 0, ground = 0, drawn = 0;
 while (quiet < 40 && performance.now() - t0 < WAIT) {
  GPU.take(); step(1); fs.pass(); i++;
  const L = GPU.take(), d = sum(L, 'draws');
  if (d > 20) drawn++;
  if (C.chunksLeft()) ground = drawn;
  quiet = d > 20 && !busy() && !sum(L, 'newPipes') && !sum(L, 'newBufs') ? quiet + 1 : 0;
  await sleep(5);
 }
 ok(quiet >= 40, `${n}: every loader stops (${i} frames, ${((performance.now() - t0) / 1000).toFixed(0)} s here; ${n === 'k' ? 'low' : 'high'} view)`);
 ok(ground <= GROUND, `${n}: the ground is complete after ${ground} drawn frames (limit ${GROUND})`);
 { const q = farStands.state, g = q.mesh?.geometry; ok(q.mesh?.visible && q.sig && !q.left && g.instanceCount > 1000 && g.instanceCount === q.n, `${n}: the far stands are drawn: ${g?.instanceCount ?? 0} cards from ${q.tiles.length} tiles, picture ${q.sig || 'none'}`); }
 /* 32 settled frames */
 GPU.take();
 const N = 32; let work = 0;
 for (let k = 0; k < N; k++) { fs.pass(); if (C.updateChunks(fs.pcam) || F.macroForest.update(fs.pcam)) work++; await sleep(5); }
 const L = GPU.take(), per = k => sum(L, k) / N;
 ok(work === 0, `${n}: ${work} of ${N} settled frames with loader work`);
 ok(per('draws') > 60 && per('draws') <= V.draws, `${n}: ${per('draws').toFixed(0)} draw calls per frame (limit ${V.draws}), ${((L.get('main')?.draws ?? 0) / N).toFixed(0)} of them in the main pass`);
 ok(per('tris') <= V.tris, `${n}: ${(per('tris') / 1e6).toFixed(2)} M triangles per frame (limit ${(V.tris / 1e6).toFixed(2)} M)`);
 ok(per('bytes') <= BYTES, `${n}: ${(per('bytes') / 1024).toFixed(1)} kB of buffer uploads per frame (limit ${BYTES / 1024} kB)`);
 ok(per('texBytes') <= 65536, `${n}: ${(per('texBytes') / 1024).toFixed(1)} kB of texture uploads per frame (limit 64 kB, the film grain)`);
 const made = ['newBufs', 'newGroups', 'newPipes', 'newShaders'].map(k => sum(L, k));
 ok(made.every(v => !v), `${n}: new buffers, bind groups, pipelines, shaders: ${made.join(', ')}`);
}
const errs = issues.filter(q => q.kind === 'error');
ok(!errs.length, 'no errors from the app' + (errs.length ? ': ' + errs.slice(0, 3).map(q => q.msg.slice(0, 200)).join(' | ') : ''));
say(fails.length ? `macro settled: ${fails.length} failed` : 'macro settled ok');
exit(fails.length ? 1 : 0);
