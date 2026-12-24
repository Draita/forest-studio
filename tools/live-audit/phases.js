// Live frame time split by state (GI baking / settled / settled with a cached shadow map) and A/B of geometry settings on the settled view, with triangles per frame.
// (0,eval)(await (await fetch('/tools/live-audit/phases.js')).text()) in a page with Live on; resolves to the PHASE lines (also console.warn).
// window.__geo = [[name, on, off], ...] adds variants (functions). Warns PHASE lines. Variants run interleaved, twice, so all see the same GPU load.
(async () => {
 const R = fs.renderer,
  dev = R.backend.device,
  now = () => performance.now(),
  q = (a, x) => [...a].sort((u, v) => u - v)[Math.floor(x * (a.length - 1))],
  f = x => x.toFixed(1),
  gi = () => fs.lqDbg?.().gi;
 const log = [],
  warn = s => (log.push(s), console.warn(s));
 let sh = null;
 fs.scene.traverse(o => o.isDirectionalLight && o.shadow && o.castShadow && (sh = o.shadow));
 /* passes, mirrors and shadows draw once per nodeFrame.frameId, which only the animation loop advances: advance it by hand, so each frame here is a whole frame.
    The queue is drained once per K frames (onSubmittedWorkDone can resolve on a 60 Hz tick): ms = batch / K */
 const K = 5,
  nf = (R._nodes ?? R.nodes).nodeFrame,
  one = () => (nf.update(), R.info.reset(), fs.frame());
 const frame = async () => {
  R.info.autoReset = false;
  const t = now();
  for (let i = 0; i < K; i++) one();
  cpu = (now() - t) / K;
  await dev.queue.onSubmittedWorkDone();
  return [(now() - t) / K, R.info.render.triangles, R.info.render.drawCalls, cpu];
 };
 let cpu = 0;
 /* each render call of one frame that draws more than 0.1 M triangles, innermost first, its own triangles only */
 const parts = async k => {
  const o = R.render,
   st = [],
   out = [];
  R.render = function (sc) {
   const t0 = R.info.render.triangles;
   st.push(0);
   const r = o.apply(this, arguments),
    all = R.info.render.triangles - t0,
    own = all - st.pop();
   if (st.length) st[st.length - 1] += all;
   if (own > 1e5) out.push(`${R.getRenderTarget()?.texture?.name || sc.name || sc.type} ${(own / 1e6).toFixed(1)}M`);
   return r;
  };
  nf.update(), R.info.reset(), fs.frame();
  delete R.render;
  if (R.render !== o) R.render = o;
  await dev.queue.onSubmittedWorkDone();
  warn(`PHASE draws, ${k}: ${out.join(', ')}`);
 };
 const run = async (n, warm = 2) => {
  for (let i = 0; i < warm; i++) await frame();
  const a = [];
  for (let i = 0; i < n; i++) a.push(await frame());
  return a;
 };
 const say = (k, a) => {
  const t = a.map(x => x[0]);
  warn(`PHASE ${k.padEnd(24)} med ${f(q(t, 0.5))} p90 ${f(q(t, 0.9))} max ${f(q(t, 1))} ms | ${(a.at(-1)[1] / 1e6).toFixed(1)} M tris, ${a.at(-1)[2]} draws, cpu ${f(q(a.map(x => x[3]), 0.5))}`);
 };
 const loop = R.getAnimationLoop?.() ?? null;
 R.setAnimationLoop(null); /* the app's own loop would draw extra frames between these */
 fs.lqReset();
 /* a bake, however long the view has been still, at two rates: every probe each 4th frame (the old rate) and each 16th */
 for (const n of [4, 16, 4, 16]) {
  gi()?.fixRound(n);
  say(`GI baking, round ${n}`, await run(5));
 }
 gi()?.fixRound(0);
 /* a frozen cache traces nothing: skip its update instead of waiting out the 480-frame bake */
 const g = gi(),
  up = g?.update;
 if (g) g.update = () => {};
 const cached = on => {
  if (!sh) return;
  if (on) Object.defineProperty(sh, 'needsUpdate', { get: () => false, set() {}, configurable: true });
  else delete sh.needsUpdate, (sh.needsUpdate = true);
 };
 await parts('settled');
 cached(true);
 await parts('shadow cached');
 cached(false);
 const sc0 = fs.S().render.lq.scale;
 const V = [
  ['settled', () => cached(false), () => {}],
  ['settled, shadow cached', () => cached(true), () => cached(false)],
  ['LOD x1 (editor)', () => ((fs.LQLOD.k = 1), fs.lodNow()), () => ((fs.LQLOD.k = 2), fs.lodNow())],
  ['half resolution', () => ((fs.S().render.lq.scale = 0.5), fs.lqReset()), () => ((fs.S().render.lq.scale = sc0), fs.lqReset())],
  ...(window.__geo ?? [])
 ];
 const res = V.map(() => []);
 for (let rep = 0; rep < 2; rep++)
  for (let j = 0; j < V.length; j++) {
   V[j][1]();
   res[j].push(...(await run(8)));
   V[j][2]();
  }
 V.forEach((v, j) => say(v[0], res[j]));
 if (g) g.update = up;
 R.info.autoReset = true;
 R.setAnimationLoop(loop);
 return log.join('\n');
})();
