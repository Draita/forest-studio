/*
 * tree/bark - tube mesh round every curve (parallel-transport rings from the curve points, metric v so bark texels stay square, own cap ring at tips).
 * Sides by radius like the legacy trees: trunk sidesTrunk, thick limbs sidesThick, mid sidesMid, twigs sidesThin.
 * trunkStep: the trunk gets a ring at least every trunkStep metres (smooth relief), 0 = one ring per curve point.
 * tile (m, 0 = off): the bark photo's physical size; trunks and limbs then get a whole number of repeats round (square texels, no seam), v in tile units / ry (the material's v repeat). With relief (m peak to peak, hf = the height field's name in
 * gen/barkhf.json) the trunk's lower zone metres are real geometry: a ring every reliefStep m, each moved out by the photo's height; oval: slight 2-4 lobe cross-section.
 * roots: n buttress ridges round the trunk butt (rootSpread: how far they swell, rootHeight: how fast they fade up the trunk); 0 = round.
 * Per-vertex attrs: curve (index), t (arc fraction), part = 0.
 */
import { defineNode, num, int, bool, enumOf } from '../../core/define.js';
import { T } from '../../core/types.js';
import { toList, newGeo, tube, geoOut, cloneBranch, remap, resamplePts, arc, pointAtS } from '../../lib/curves.js';
import { hfOf } from '../../lib/barkTex.js';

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
  rootHeight: num(0.5, { min: 0.05, max: 3, unit: 'm' }),
  tile: num(0, { min: 0, max: 4, unit: 'm' }),
  ry: num(0.25, { min: 0.05, max: 2 }),
  relief: num(0, { min: 0, max: 0.2, step: 0.001, unit: 'm' }),
  zone: num(3, { min: 0.5, max: 10, unit: 'm' }),
  reliefStep: num(0.05, { min: 0.02, max: 0.3, step: 0.005, unit: 'm' }),
  hf: enumOf(['none', 'Pine'], 'none'),
  oval: num(0, { min: 0, max: 0.2, step: 0.005 }),
  blend: num(0.8, { min: 0, max: 3, unit: 'm' })
 },
 outputs: { geometry: T.Geometry },
 run(i, ctx) {
  const list = toList(i.curves);
  const G = newGeo();
  const n = ctx.budget.take(list.length);
  for (let c = 0; c < n; c++) {
   let b = list[c];
   if (b.pts.length < 2) continue;
   const hf = i.relief > 0 && i.hf !== 'none' ? hfOf(i.hf) : null;
   if (b.par < 0 && i.trunkStep > 0) {
    /* relief rings: the trunk gets a ring every trunkStep m (legacy barkDense), every reliefStep m in the relief zone */
    const d = cloneBranch(b);
    if (hf) {
     const S0 = arc(d.pts);
     const L0 = S0[S0.length - 1];
     const z = Math.min(i.zone * 1.6, L0 * 0.5);
     const ds = [];
     for (let q = 0; q < z / i.reliefStep - 1e-6; q++) ds.push(q * i.reliefStep);
     const nz = Math.max(1, Math.round((L0 - ds.length * i.reliefStep) / Math.max(i.trunkStep, 0.02)));
     const s1 = ds.length * i.reliefStep;
     for (let q = 0; q <= nz; q++) ds.push(s1 + ((L0 - s1) * q) / nz);
     remap(d, ds.map(x => pointAtS(d.pts, S0, x)));
    } else remap(d, resamplePts(d.pts, Math.max(i.trunkStep, d.pts.length > 400 ? 0.5 : 0.02)));
    b = d;
   }
   const r0 = Math.max(...b.rr);
   const trunk = b.par < 0;
   /* trunk sides by girth (a ring side ~3 cm at most): a young tree has no use for 56 */
   const s = trunk ? (i.tile > 0 ? Math.min(i.sidesTrunk, Math.max(16, Math.round((6.283 * r0) / 0.03))) : i.sidesTrunk) : r0 > i.thick ? i.sidesThick : r0 > i.mid ? i.sidesMid : i.sidesThin;
   const lobe = b.par < 0 && (i.roots ?? 0) > 0 ? { n: i.roots, a: i.rootSpread, h: i.rootHeight, p: c * 1.7 } : null;
   tube(G, b, c, s, i.caps, lobe, i.tile > 0 ? { tile: i.tile, ry: i.ry, hf: trunk ? hf : null, amp: i.relief, zone: i.zone, oval: trunk ? i.oval : 0, blend: i.blend } : undefined);
  }
  return { geometry: geoOut(G, 0) };
 }
});
