/*
 * tree/cones - conifer cones (Norway spruce): long brown cones, 10-15 cm, hanging in clusters near the bough tips of the upper crown. Port of the cone block of gen/trees.js growConifer.
 * Per limb of `level` above `minHeight` x tree height: odds (u - minHeight + .03) x rate, then 1-3 cones at 78-98 % of its length. Per-vertex attrs: curve, t, part = 4 (cone texture).
 */
import { defineNode, num, int } from '../../core/define.js';
import { T } from '../../core/types.js';
import { toList, newGeo, geoOut, atT, jit } from '../../lib/curves.js';
import { add3, nrm3, cross3 } from '../../../lib/util.js';

export default defineNode({
 id: 'tree.cones',
 title: 'Cones',
 domain: 'tree',
 version: 1,
 cost: 'fast',
 inputs: {
  curves: T.Curves,
  level: int(1, { min: 1, max: 5 }),
  minHeight: num(0.65, { min: 0, max: 1 }),
  rate: num(0.9, { min: 0, max: 3 }),
  length: num(0.1, { min: 0.03, max: 0.4, unit: 'm' })
 },
 outputs: { geometry: T.Geometry },
 run(i, ctx) {
  const r = ctx.rng;
  const list = toList(i.curves);
  const G = newGeo();
  let H = 0;
  for (const b of list) for (const p of b.pts) H = Math.max(H, p[1]);
  if (H < 6) return { geometry: geoOut(G, 4) };
  for (let c = 0; c < list.length; c++) {
   const b = list[c];
   if ((b.at.level || 0) !== i.level || b.at.dead || b.pts.length < 2) continue;
   const u = b.pts[0][1] / H;
   if (u < i.minHeight || r() > (u - i.minHeight + 0.03) * i.rate) continue;
   for (let q = 1 + ((r() * 2.6) | 0); q--; ) {
    const t = 0.78 + r() * 0.2;
    const a = atT(b, t);
    const k = Math.min(b.rr.length - 1, Math.round(t * (b.rr.length - 1)));
    const L = i.length + jit(r, 0, 0.05);
    const d = nrm3([a.d[0] * 0.3 + r() * 0.2 - 0.1, -1, a.d[2] * 0.3 + r() * 0.2 - 0.1]);
    const e1 = nrm3(cross3(d, [1, 0, 0]));
    const e2 = cross3(d, e1);
    const p0 = [a.p[0] + (r() - 0.5) * 0.05, a.p[1] - (b.rr[k] || 0) - 0.01, a.p[2] + (r() - 0.5) * 0.05];
    const g = G.P.length / 3;
    for (let s = 0; s <= 5; s++) {
     const f = s / 5;
     const rad = L * 0.16 * Math.sin(Math.PI * f ** 0.75) + 0.002;
     const m = add3(p0, d, f * L);
     for (let h = 0; h <= 5; h++) {
      const th = (h / 5) * 6.2832;
      const n = add3([Math.cos(th) * e1[0], Math.cos(th) * e1[1], Math.cos(th) * e1[2]], e2, Math.sin(th));
      G.P.push(...add3(add3(m, e1, Math.cos(th) * rad), e2, Math.sin(th) * rad));
      G.NR.push(...nrm3(n));
      G.UV.push(h / 2.5, f * 3);
      G.C.push(c);
      G.T.push(t);
     }
     if (s)
      for (let h = 0; h < 5; h++) {
       const o = g + (s - 1) * 6 + h;
       G.I.push(o, o + 1, o + 6, o + 1, o + 7, o + 6);
      }
    }
   }
  }
  return { geometry: geoOut(G, 4) };
 }
});
