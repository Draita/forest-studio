// Live frame-time spikes while the camera walks: run.py <round> <scene> --no-pt --var "s=await (0,eval)(await (await fetch('/tools/live-audit/spike.js')).text())"
// Settles the view, then walks forward and turns, one Live frame per step (GPU drained each frame), and warns a line per slow frame with what the GI did.
(async () => {
 const R = fs.renderer,
  dev = R.backend.device,
  gi = fs.lqDbg().gi,
  c = fs.pcam,
  T = fs.ctlC.target,
  p0 = c.position.clone(),
  t0 = T.clone(),
  drain = () => dev.queue.onSubmittedWorkDone(),
  now = () => performance.now();
 let giMs = 0;
 if (gi && !gi.__spk) {
  const up = gi.update.bind(gi);
  gi.update = (...a) => {
   const t = now();
   const r = up(...a);
   giMs += now() - t;
   return r;
  };
  gi.__spk = 1;
 }
 /* CPU time per render/compute call, by the calling source line: what a CPU spike was spent on */
 let by = new Map();
 for (const k of ['render', 'compute', 'renderAsync']) {
  const o = R[k]?.bind(R);
  if (!o || R['__spk' + k]) continue;
  R['__spk' + k] = 1;
  R[k] = (...a) => {
   const t = now();
   const r = o(...a);
   const l = (new Error().stack.split('\n')[2] ?? '').replace(/.*\/(src\/.*?):(\d+):\d+.*/, '$1:$2').trim();
   by.set(k + ' ' + l, (by.get(k + ' ' + l) ?? 0) + now() - t);
   return r;
  };
 }
 const frame = async () => {
  giMs = 0;
  by = new Map();
  const t = now();
  fs.frame();
  const cpu = now() - t;
  await drain();
  return { ms: now() - t, cpu, gi: giMs, top: [...by].sort((a, b) => b[1] - a[1]).slice(0, 3).map(([l, v]) => l + ' ' + v.toFixed(0)).join(' | ') };
 };
 for (let i = 0; i < 600; i++) (fs.frame(), i % 10 || (await drain()));
 await drain();
 const rows = [];
 console.warn('SPKSTART ' + (fs.S().name ?? ''));
 const fwd = T.clone().sub(p0).setY(0).normalize();
 for (let k = 0; k < 300; k++) {
  /* 2 m/s forward (at 30 fps), then a 90 degree turn over the last 100 steps */
  const p = p0.clone().addScaledVector(fwd, Math.min(k, 200) * 0.066);
  const a = Math.max(0, k - 200) * 0.0157;
  const d = fwd.clone().applyAxisAngle(c.up, a);
  c.position.copy(p);
  T.copy(p).addScaledVector(d, 10).setY(t0.y + p.y - p0.y);
  c.lookAt(T);
  fs.ctlC.update();
  let lod = 0;
  if (k % 15 === 0) {
   const t = now();
   fs.lodNow();
   lod = now() - t;
  }
  const f = await frame();
  rows.push({ k, lod, ...f, st: gi?.still() });
 }
 console.warn('SPKEND');
 const ms = rows.map(r => r.ms).sort((a, b) => a - b),
  q = x => ms[Math.floor(x * (ms.length - 1))];
 console.warn(`SPIKE summary p50 ${q(0.5).toFixed(0)} p90 ${q(0.9).toFixed(0)} p99 ${q(0.99).toFixed(0)} max ${q(1).toFixed(0)} ms`);
 for (const r of rows) if (r.ms > 1.6 * q(0.5) || r.lod > 20) console.warn(`SPIKE k ${r.k} ${r.ms.toFixed(0)} ms cpu ${r.cpu.toFixed(0)} gi ${r.gi.toFixed(0)} lod ${r.lod.toFixed(0)} still ${r.st?.still} fresh ${r.st?.fresh} frozen ${r.st?.frozen}${r.cpu > 50 ? ' :: ' + r.top : ''}`);
 c.position.copy(p0);
 T.copy(t0);
 c.lookAt(T);
 fs.ctlC.update();
})();
