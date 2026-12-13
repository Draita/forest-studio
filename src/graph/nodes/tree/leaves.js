/*
 * tree/leaves - broadleaf foliage: leaf-spray quads (4 verts, 2 tris, atlas UV) at the tip of every branch of level >= `level`, plus `along` extra quads spread over its last `span` fraction.
 * Quads face outward from the crown centre and tilt with a random roll. Per-vertex attrs: curve, t, part = 2.
 */
import { defineNode, num, int } from '../../core/define.js';
import { T } from '../../core/types.js';
import { toList, newGeo, geoOut, atT, jit } from '../../lib/curves.js';
import { add3, nrm3, cross3, rot3, perp3 } from '../../../lib/util.js';

const QUAD = [[-0.5, 0], [0.5, 0], [-0.5, 1], [0.5, 1]];

export default defineNode({
 id: 'tree.leaves',
 title: 'Leaves',
 domain: 'tree',
 version: 1,
 cost: 'slow',
 inputs: {
  curves: T.Curves,
  level: int(3, { min: 1, max: 6 }),
  size: num(0.55, { min: 0.05, max: 3, unit: 'm' }),
  sizeJitter: num(0.3, { min: 0, max: 0.8 }),
  along: int(1, { min: 0, max: 40 }),
  span: num(0.35, { min: 0.05, max: 1 }),
  max: int(8000, { min: 100, max: 30000 })
 },
 outputs: { geometry: T.Geometry },
 run(i, ctx) {
  const r = ctx.rng;
  const list = toList(i.curves);
  const G = newGeo();
  let made = 0;
  /* over the cap every twig is thinned alike (filling in curve order left the last-grown part of the crown bare) */
  const ok = b => (b.at.level || 0) >= i.level && b.pts.length > 1 && !b.at.dead, f = Math.min(1, i.max / ((1 + i.along) * list.filter(ok).length || 1));
  let acc = 0;
  for (let c = 0; c < list.length && made < i.max; c++) {
   const b = list[c];
   if (!ok(b)) continue;
   const q = Math.round((acc += (1 + i.along) * f)) - Math.round(acc - (1 + i.along) * f);
   if (!q) continue;
   const n = ctx.budget.take(Math.min(q, i.max - made));
   for (let k = 0; k < n; k++) {
    const t = k ? 1 - (i.span * k) / (n - 1 || 1) * r() : 1;
    const a = atT(b, t);
    const sz = i.size * jit(r, 1 - i.sizeJitter, 1 + i.sizeJitter);
    const out = nrm3([a.p[0], Math.max(a.p[1] * 0.2, 0.3), a.p[2]]);
    let s = rot3(perp3(out), out, r() * 6.283);
    let up = nrm3(cross3(out, s));
    const base = add3(a.p, a.d, -sz * 0.1);
    const g = G.P.length / 3;
    const vm = Math.floor(r() * 4) / 4;
    for (const [x, y] of QUAD) {
     const fs = x * sz, fu = y * sz - sz * 0.1; /* base + s fs + up fu, in add3's order */
     G.P.push(base[0] + s[0] * fs + up[0] * fu, base[1] + s[1] * fs + up[1] * fu, base[2] + s[2] * fs + up[2] * fu);
     G.NR.push(out[0], out[1], out[2]);
     G.UV.push((x + 0.5) / 4 + vm, y);
     G.C.push(c);
     G.T.push(t);
    }
    G.I.push(g, g + 1, g + 3, g, g + 3, g + 2);
    made++;
   }
  }
  return { geometry: geoOut(G, 2) };
 }
});
