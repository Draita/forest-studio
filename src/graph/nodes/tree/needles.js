/*
 * tree/needles - conifer foliage: branchlets along each limb of `level`, alternating sides, each a thin rod ending in a V-folded spray card (6 verts, 4 tris, atlas UV like the legacy conifer).
 * density = branchlets per metre of limb; the lower and thinner the limb, the shorter the branchlet. Per-vertex attrs: curve, t, part = 1.
 */
import { defineNode, num, int, bool } from '../../core/define.js';
import { T } from '../../core/types.js';
import { toList, newGeo, tube, geoOut, atT, arc, jit, sprayCard, Y, treeVar } from '../../lib/curves.js';
import { add3, nrm3, cross3, D2R } from '../../../lib/util.js';

export default defineNode({
 id: 'tree.needles',
 title: 'Needles',
 domain: 'tree',
 version: 1,
 cost: 'slow',
 inputs: {
  curves: T.Curves,
  level: int(1, { min: 1, max: 5 }),
  density: num(9.5, { min: 0.5, max: 30, unit: '/m' }),
  start: num(0.06, { min: 0, max: 0.9 }),
  angle: num(52, { min: 10, max: 90, unit: '°' }),
  angleJitter: num(20, { min: 0, max: 45, unit: '°' }),
  length: num(0.55, { min: 0.05, max: 3, unit: 'm' }),
  width: num(0.5, { min: 0.05, max: 3, unit: 'm' }),
  sag: num(0.18, { min: 0, max: 0.6 }),
  rods: bool(true),
  max: int(6000, { min: 100, max: 20000 }),
  treeVar: num(0, { min: 0, max: 1 })
 },
 outputs: { geometry: T.Geometry },
 run(i, ctx) {
  const r = ctx.rng;
  const list = toList(i.curves);
  const G = newGeo();
  let made = 0;
  const full = treeVar(ctx.seed, i.treeVar).full;
  const rod = [];
  for (let c = 0; c < list.length; c++) {
   const b = list[c];
   if ((b.at.level || 0) !== i.level || b.pts.length < 2 || b.at.dead) continue;
   const S = arc(b.pts);
   const L = S[S.length - 1];
   if (L < 0.15) continue;
   const cnt = Math.max(3, Math.round(L * i.density * full * jit(r, 0.45, 1.3)));
   const n = ctx.budget.take(Math.min(cnt, i.max - made));
   for (let k = 0; k < n; k++) {
    const t = i.start + ((k + 0.5) / n) * (1 - i.start);
    const a = atT(b, t);
    const side = k % 2 ? 1 : -1;
    const s = nrm3(cross3(a.d, Y));
    const ang = (i.angle + jit(r, -i.angleJitter, i.angleJitter)) * D2R;
    let d = nrm3(add3(add3(a.d, a.d, Math.cos(ang) - 1), add3(s, Y, 0.3 * jit(r, 0.3, 1)), side * Math.sin(ang)));
    const Lc = i.length * jit(r, 0.7, 1.15) * (0.4 + 0.6 * (1 - t) ** 0.5);
    d = nrm3(add3(d, Y, -i.sag));
    const out = nrm3([a.p[0], 0.2, a.p[2]]);
    if (i.rods) {
     const e = add3(a.p, d, Lc * 0.35);
     rod.push([G.P.length / 3]);
     tube(G, { pts: [a.p, e], rr: [0.004, 0.0025] }, c, 3, false);
     rod[rod.length - 1].push(G.P.length / 3);
    }
    sprayCard(G, r, c, t, add3(a.p, d, Lc * 0.3), d, Lc * 0.7, i.width * jit(r, 0.8, 1.15), r() * 6.283, out);
    made++;
   }
  }
  /* the stems are wood: part 0, so the spray cards stay consecutive sets of 6 vertices (cardLOD) */
  const geo = geoOut(G, 1);
  for (const [a, b] of rod) geo.attrs.part.fill(0, a, b);
  return { geometry: geo };
 }
});
