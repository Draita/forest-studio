// Live frame time while the camera orbits vs settled: run.py <round> <scene> --no-pt --var "o=await (0,eval)(await (await fetch('/tools/live-audit/orbit.js')).text())"
// Settles the view, times settled frames, then orbits the target (20 deg/s at 30 fps steps, one Live frame per step, GPU drained each frame), then times
// the frames after the camera stops (how fast it sharpens back). Warns ORBIT lines: medians, p90, and the GPU time per pass while moving.
(async () => {
 const R = fs.renderer,
  dev = R.backend.device,
  c = fs.pcam,
  T = fs.ctlC.target,
  p0 = c.position.clone(),
  t0 = T.clone(),
  drain = () => dev.queue.onSubmittedWorkDone(),
  now = () => performance.now(),
  N = window.__orbitN ?? 90;
 const q = (a, x) => (a = [...a].sort((u, v) => u - v))[Math.floor(x * (a.length - 1))];
 const gi = fs.lqDbg?.().gi;
 let giMs = 0;
 const cpuA = [], giA = [];
 if (gi && !gi.__orb) {
  const up = gi.update.bind(gi);
  gi.update = (...a) => {
   const t = now();
   const r = up(...a);
   giMs += now() - t;
   return r;
  };
  gi.__orb = 1;
 }
 const frame = async () => {
  giMs = 0;
  const t = now();
  fs.frame();
  cpuA.push(now() - t);
  giA.push(giMs);
  await drain();
  return now() - t;
 };
 /* GPU time per pass, labelled by the calling source line (as perf.js) */
 const lab = new Map(),
  tot = new Map();
 let gAll = 0,
  gN = 0;
 const at = () => {
  const l = new Error().stack.split('\n').slice(2).find(x => /\/src\//.test(x) && !/node_modules|vendor\//.test(x)) ?? '';
  return (l.match(/\/(src\/[^?:]+)(?:\?[^:]*)?:(\d+)/) ?? []).slice(1, 3).join(':');
 };
 const oR = R.render,
  oC = R.compute;
 const gframe = async () => {
  lab.clear();
  for (const t of ['render', 'compute']) R.backend.timestampQueryPool[t]?.timestamps?.clear();
  R.render = function (sc) {
   const r = oR.apply(this, arguments);
   lab.set('r:' + R.info.render.frameCalls, `${at()} ${R.getRenderTarget()?.texture?.name || sc.name || sc.type}`);
   return r;
  };
  R.compute = function (node) {
   const r = oC.apply(this, arguments);
   lab.set('c:' + R.info.compute.frameCalls, `${at()} ${[node].flat()[0]?.name || 'compute'}`);
   return r;
  };
  let ms;
  try {
   ms = await frame();
  } finally {
   R.render = oR;
   R.compute = oC;
  }
  for (const t of ['render', 'compute']) {
   await R.resolveTimestampsAsync(t);
   for (const [uid, v] of R.backend.timestampQueryPool[t]?.timestamps ?? []) {
    const k = lab.get(uid.split(':').slice(0, 2).join(':')) ?? uid.split(':')[0] + ' ?';
    tot.set(k, (tot.get(k) ?? 0) + v);
    gAll += v;
   }
  }
  gN++;
  return ms;
 };
 for (let i = 0; i < 400; i++) (fs.frame(), i % 10 || (await drain()));
 await drain();
 const still = [];
 for (let i = 0; i < 30; i++) still.push(await frame());
 cpuA.length = giA.length = 0;
 const off = p0.clone().sub(t0);
 const mov = [];
 for (let k = 1; k <= N; k++) {
  c.position.copy(t0).add(off.clone().applyAxisAngle(c.up, k * 0.0116)); // 20 deg/s at 30 fps
  c.lookAt(T);
  fs.ctlC.update();
  mov.push(k % 3 ? await frame() : await gframe());
 }
 const cpuM = q(cpuA, 0.5), giM = q(giA, 0.5);
 const after = [];
 for (let i = 0; i < 20; i++) after.push(await frame());
 const f = x => x.toFixed(1);
 /* window.__ab = [cfgA, cfgB]: orbit again with each fs.lqMove config, interleaved A B A B, so both see the same GPU conditions */
 if (window.__ab) {
  const res = window.__ab.map(() => []);
  for (let rep = 0; rep < 2; rep++)
   for (let j = 0; j < window.__ab.length; j++) {
    fs.lqMove(window.__ab[j]);
    for (let i = 0; i < 20; i++) await frame();
    for (let k = 1; k <= N; k++) {
     c.position.copy(t0).add(off.clone().applyAxisAngle(c.up, (rep * 2 + 1) * 0.3 + k * 0.0116 * (rep ? -1 : 1)));
     c.lookAt(T);
     fs.ctlC.update();
     res[j].push(await frame());
    }
    c.position.copy(p0), c.lookAt(T), fs.ctlC.update();
   }
  console.warn('ORBIT A/B ' + (fs.S().name ?? '') + ' ' + window.__ab.map((cf, j) => `${JSON.stringify(cf)}: moving med ${f(q(res[j], 0.5))} p90 ${f(q(res[j], 0.9))}`).join(' | '));
 }
 console.warn(`ORBIT ${fs.S().name ?? ''} settled med ${f(q(still, 0.5))} | moving med ${f(q(mov, 0.5))} p90 ${f(q(mov, 0.9))} max ${f(q(mov, 1))} (cpu med ${f(cpuM)}, gi.update cpu ${f(giM)}) | after stop ${after.slice(0, 8).map(f).join(' ')}`);
 console.warn(`ORBIT gpu while moving ${f(gAll / gN)} ms/frame: ` + [...tot].sort((a, b) => b[1] - a[1]).slice(0, 14).map(([k, v]) => `${f(v / gN)} ${k}`).join(' ; '));
 c.position.copy(p0);
 T.copy(t0);
 c.lookAt(T);
 fs.ctlC.update();
})();
