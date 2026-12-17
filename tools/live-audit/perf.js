// Live frame-time profiler: each scene's preset camera, Live on, then the whole frame timed with every effect on and with each one off in turn.
// Runs inside the page at /#dev (needs window.fs); page.html calls it when run.py gets --perf N (N timed frames per configuration).
// Results land in <round>/perf.txt through sink.py.
const OUT = 'http://localhost:8794/';
const sleep = ms => new Promise(r => setTimeout(r, ms));
const FX = ['gi', 'ssgi', 'ssr', 'planar', 'vol', 'froxel', 'contact', 'fogblur', 'dof', 'bloom', 'sharpen', 'sparkle'];
export async function perf(round, scenes, n = 30) {
 const fs = window.fs;
 const dev = fs.renderer.backend.device;
 const lq = () => fs.S().render.lq;
 /* one frame = fs.frame() (a Live pass, the editor loop left asleep: it renders only on change) + the GPU queue drained, so ms/frame is the real CPU + GPU cost
    with nothing else queued (no vsync cap, no save). cpu = the frame() call alone (JS + command encoding). 20 warm-up frames first: a rebuilt pipeline compiles its shaders then */
 const time = async () => {
  for (let i = 0; i < 20; i++) {
   await fs.frame();
   await dev.queue.onSubmittedWorkDone();
  }
  await sleep(1600); // let the loop's own wake window run out
  const f = [];
  let cpu = 0;
  for (let i = 0; i < n; i++) {
   const t = performance.now();
   await fs.frame();
   cpu += performance.now() - t;
   await dev.queue.onSubmittedWorkDone();
   f.push(performance.now() - t);
  }
  f.sort((a, b) => a - b);
  return { med: f[n >> 1], p90: f[Math.floor(n * 0.9)], cpu: cpu / n };
 };
 /* GPU time per pass: three records a timestamp pair for every render and compute call (view.js sets trackTimestamp). Each call is labelled with the first app source line
    on its stack (and the render target or compute node name), frames run one at a time with the queue drained, and the pass times are summed per label over n frames */
 const R = fs.renderer;
 const passes = async () => {
  const lab = new Map();
  const at = () => {
   const l = new Error().stack.split('\n').slice(2).find(x => !/node_modules|perf\.js|vendor\//.test(x)) ?? '';
   return (l.match(/\/(src\/[^?:]+)(?:\?[^:]*)?:(\d+)/) ?? []).slice(1, 3).join(':');
  };
  const oR = R.render, oC = R.compute;
  R.render = function (sc, cam) {
   const r = oR.apply(this, arguments);
   lab.set('r:' + R.info.render.frameCalls, `${at()} ${R.getRenderTarget()?.texture?.name || sc.name || sc.type}`);
   return r;
  };
  R.compute = function (node) {
   const r = oC.apply(this, arguments);
   lab.set('c:' + R.info.compute.frameCalls, `${at()} ${[node].flat()[0]?.name || 'compute'}`);
   return r;
  };
  const tot = new Map();
  let all = 0;
  try {
   for (let i = 0; i < n; i++) {
    lab.clear();
    for (const t of ['render', 'compute']) R.backend.timestampQueryPool[t]?.timestamps?.clear(); // the pool keeps every past uid: count each frame once
    await fs.frame();
    await dev.queue.onSubmittedWorkDone();
    for (const t of ['render', 'compute']) {
     await R.resolveTimestampsAsync(t);
     for (const [uid, ms] of R.backend.timestampQueryPool[t]?.timestamps ?? []) {
      const k = lab.get(uid.split(':').slice(0, 2).join(':')) ?? uid.split(':')[0] + ' ?';
      tot.set(k, (tot.get(k) ?? 0) + ms);
      all += ms;
     }
    }
   }
  } finally {
   R.render = oR;
   R.compute = oC;
  }
  return [`  GPU per frame ${(all / n).toFixed(1)} ms over ${n} frames:`, ...[...tot].sort((a, b) => b[1] - a[1]).slice(0, 25).map(([k, ms]) => `  ${(ms / n).toFixed(2).padStart(8)} ms  ${k}`)];
 };
 const fmt = (k, r, base) => `${k.padEnd(14)} ${r.med.toFixed(1).padStart(7)} ms  p90 ${r.p90.toFixed(1).padStart(7)}  cpu ${r.cpu.toFixed(1).padStart(6)}` + (base ? `  saves ${(base.med - r.med).toFixed(1).padStart(6)} ms` : '');
 const log = [`canvas ${fs.renderer.domElement.width}x${fs.renderer.domElement.height}, ${n} frames per row (median, p90)`];
 for (const name of scenes) {
  await fs.setMode('edit');
  fs.applyState(structuredClone(fs.SCENES[name]));
  fs.setView('cam');
  await sleep(3000);
  fs.lodNow();
  log.push(`== ${name}`, fmt('raster only', await time()), ...(await passes()));
  fs.setLq(true);
  fs.lodNow();
  await sleep(4000); // GI scene build
  if (window.__var) await (0, eval)('(async()=>{' + window.__var + '})()'); // run.py --var name=js: a variant; set window.__fast to skip the per-effect rows
  const was = structuredClone(lq());
  const base = await time();
  log.push(fmt('live, all on', base));
  log.push(...(await passes()));
  /* window.__track: time the same view again every 60 frames, with the raster triangle count, to see whether the cost drifts as the scene settles */
  for (let i = 0; i < (window.__track ?? 0); i++) {
   for (let j = 0; j < 60; j++) await fs.frame(), await dev.queue.onSubmittedWorkDone();
   const t = await time(6);
   log.push(`  +${(i + 1) * 60} frames ${t.med.toFixed(1)} ms  tris ${fs.renderer.info.render.triangles}  round ${fs.lqDbg().gi?.u.round.value}  ${JSON.stringify(fs.lqDbg().gi?.still())}`);
  }
  if (window.__track) log.push('  settled:', ...(await passes()));
  for (const k of window.__fast ? [] : FX) {
   if (was[k] === false) continue;
   lq()[k] = false;
   fs.lqReset();
   await sleep(300);
   log.push(fmt('- ' + k, await time(), base));
   lq()[k] = was[k];
  }
  if (!window.__fast) {
   lq().scale = 0.5;
   fs.lqReset();
   log.push(fmt('scale 0.5', await time(), base));
  }
  Object.assign(lq(), was);
  fs.lqReset();
  fs.setLq(false);
  await post(`${round}/perf.txt`, log.join('\n'));
 }
 return log;
}
const post = (path, body) => fetch(OUT + path, { method: 'POST', body });
