/*
 * tree/bark - tube mesh round every curve (parallel-transport rings from the curve points, metric v so bark texels stay square, own cap ring at tips).
 * Sides by radius like the legacy trees: trunk sidesTrunk, thick limbs sidesThick, mid sidesMid, twigs sidesThin.
 * trunkStep: the trunk gets a ring at least every trunkStep metres (smooth relief), 0 = one ring per curve point.
 * roots: n buttress ridges round the trunk butt (rootSpread: how far they swell, rootHeight: how fast they fade up the trunk); 0 = round.
 * Per-vertex attrs: curve (index), t (arc fraction), part = 0.
 */
import { defineNode, num, int, bool } from '../../core/define.js';
import { T } from '../../core/types.js';
import { toList, newGeo, tube, geoOut, cloneBranch, remap, resamplePts } from '../../lib/curves.js';

export default defineNode({
 id: 'tree.bark',
 title: 'Bark',
 domain: 'tree',
 version: 1,
 cost: 'slow',
 inputs: {
  curves: T.Curves,
  sidesTrunk: int(32, { min: 3, max: 64 }),
  sidesThick: int(8, { min: 3, max: 24 }),
  sidesMid: int(5, { min: 3, max: 16 }),
  sidesThin: int(3, { min: 3, max: 8 }),
  thick: num(0.03, { min: 0.005, max: 0.5, unit: 'm' }),
  mid: num(0.012, { min: 0.002, max: 0.2, unit: 'm' }),
  trunkStep: num(0.12, { min: 0, max: 1, unit: 'm' }),
  caps: bool(true),
  roots: int(0, { min: 0, max: 9 }),
  rootSpread: num(0.8, { min: 0, max: 3 }),
  rootHeight: num(0.5, { min: 0.05, max: 3, unit: 'm' })
 },
 outputs: { geometry: T.Geometry },
 run(i, ctx) {
  const list = toList(i.curves);
  const G = newGeo();
  const n = ctx.budget.take(list.length);
  for (let c = 0; c < n; c++) {
   let b = list[c];
   if (b.pts.length < 2) continue;
   if (b.par < 0 && i.trunkStep > 0) {
    /* relief rings: the trunk gets a ring every trunkStep m (legacy barkDense) */
    const d = cloneBranch(b);
    remap(d, resamplePts(d.pts, Math.max(i.trunkStep, d.pts.length > 400 ? 0.5 : 0.02)));
    b = d;
   }
   const r0 = Math.max(...b.rr);
   const s = b.par < 0 ? i.sidesTrunk : r0 > i.thick ? i.sidesThick : r0 > i.mid ? i.sidesMid : i.sidesThin;
   const lobe = b.par < 0 && (i.roots ?? 0) > 0 ? { n: i.roots, a: i.rootSpread, h: i.rootHeight, p: c * 1.7 } : null;
   tube(G, b, c, s, i.caps, lobe);
  }
  return { geometry: geoOut(G, 0) };
 }
});
