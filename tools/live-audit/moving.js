// GPU time of each pass of a Live frame while the camera moves: (0,eval)(await (await fetch('/tools/live-audit/moving.js')).text()) in a page with Live on; resolves to the MOVE lines.
// Steps an orbit (20 deg/s at 30 fps) with the app loop paused. Whole frames: nodeFrame.update() per frame, else pass nodes and shadows skip their draws.
// window.__mv = [[name, on, off], ...] (functions) times frames with each variant on, interleaved with the plain moving frame, so all see the same GPU load.
(async () => {
 const R = fs.renderer,
  dev = R.backend.device,
  nf = (R._nodes ?? R.nodes).nodeFrame,
  c = fs.pcam,
  T = fs.ctlC.target,
  p0 = c.position.clone(),
  off = p0.clone().sub(T),
  now = () => performance.now(),
  f = x => x.toFixed(2),
  q = (a, x) => [...a].sort((u, v) => u - v)[Math.floor(x * (a.length - 1))],
  out = [];
 const loop = R.getAnimationLoop?.() ?? null;
 R.setAnimationLoop(null);
 let k = 0;
 const step = () => {
  k++;
  c.position.copy(T).add(off.clone().applyAxisAngle(c.up, 0.6 * Math.sin(k * 0.0193)));
  c.lookAt(T);
  fs.ctlC.update();
  nf.update();
  fs.frame();
 };
 const batch = async (n, K = 6) => {
  const a = [];
  for (let i = 0; i < n; i++) {
   const t = now();
   for (let j = 0; j < K; j++) step();
   await dev.queue.onSubmittedWorkDone();
   a.push((now() - t) / K);
  }
  return a;
 };
 const oR = R.render,
  oC = R.compute,
  lab = new Map(),
  tot = new Map();
 let N = 0;
 const gpu = async () => {
  for (const k of lab.keys()) k[1] === ':' && lab.delete(k);
  for (const t of ['render', 'compute']) R.backend.timestampQueryPool[t]?.timestamps?.clear();
  R.render = function (sc) {
   const rt = R.getRenderTarget(),
    r = oR.apply(this, arguments);
   lab.set('r:' + R.info.render.frameCalls, `${rt?.texture?.name || '-'} (${sc.name || sc.type}) ${rt ? rt.width + 'x' + rt.height : 'canvas'}`);
   return r;
  };
  R.compute = function (n) {
   const l = new Error().stack.split('\n').slice(2).find(x => /\/src\//.test(x)) ?? '',
    r = oC.apply(this, arguments);
   lab.set('c' + [n].flat().map(x => x.id), 'compute ' + (l.match(/\/(src\/[^?:]+)(?:\?[^:]*)?:(\d+)/) ?? []).slice(1, 3).join(':') + ' ' + ([n].flat()[0].name || ''));
   return r;
  };
  try {
   step();
  } finally {
   R.render = oR;
   R.compute = oC;
  }
  await dev.queue.onSubmittedWorkDone();
  for (const t of ['render', 'compute']) {
   await R.resolveTimestampsAsync(t);
   const all = [...(R.backend.timestampQueryPool[t]?.timestamps ?? [])],
    last = Math.max(...all.map(x => +x[0].split(':f')[1]));
   for (const [uid, v] of all) {
    const [a, b, d, e] = uid.split(':');
    if (e !== 'f' + last) continue; /* a late stamp of an earlier frame */
    const
     n = lab.get(a === 'c' ? 'c' + d : a + ':' + b) ?? a + ' node ' + d;
    (tot.get(n) ?? tot.set(n, []).get(n)).push(v);
   }
  }
  N++;
 };
 try {
  await batch(8);
  const V = [['moving', () => {}, () => {}], ...(window.__mv ?? [])],
   res = V.map(() => []);
  for (let r = 0; r < 4; r++)
   for (let i = 0; i < V.length; i++) {
    V[i][1]();
    await batch(2);
    res[i].push(...(await batch(6)));
    V[i][2]();
   }
  V.forEach((v, i) => out.push(`MOVE ${v[0].padEnd(22)} med ${f(q(res[i], 0.5))} best ${f(q(res[i], 0))} p90 ${f(q(res[i], 0.9))} ms`));
  await batch(2);
  if (!window.__mvNoGpu) {
   for (let i = 0; i < 40; i++) await gpu();
   const S = [...tot].map(([n, a]) => [n, (q(a, 0.5) * a.length) / N, q(a, 0.5), a.length / N]).sort((a, b) => b[1] - a[1]);
   out.push(`MOVE gpu sum of medians ${f(S.reduce((x, s) => x + s[1], 0))} ms a frame, ${R.domElement.width}x${R.domElement.height}`, ...S.slice(0, 22).map(s => `  ${f(s[1])} ms (${f(s[2])} x ${s[3].toFixed(1)}) ${s[0]}`));
  }
 } finally {
  c.position.copy(p0);
  c.lookAt(T);
  fs.ctlC.update();
  R.setAnimationLoop(loop);
 }
 return out.join('\n');
})();
