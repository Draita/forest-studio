/*
 * tree/snowLoad - snow weight: attr snow per curve = amount x how flat-and-upward it lies; limbs bow down by sag x snow x length towards the tip (children ride along).
 */
import { defineNode, num } from '../../core/define.js';
import { T } from '../../core/types.js';
import { toList, fromList, arc, reanchor } from '../../lib/curves.js';

export default defineNode({
 id: 'tree.snowLoad',
 title: 'Snow Load',
 domain: 'tree',
 version: 1,
 cost: 'fast',
 inputs: {
  curves: T.Curves,
  amount: num(0.5, { min: 0, max: 1 }),
  sag: num(0.12, { min: 0, max: 0.5 })
 },
 outputs: { curves: T.Curves },
 run(i) {
  const list = toList(i.curves);
  for (const b of list) {
   if (b.par < 0 || b.pts.length < 2) {
    b.at.snow = 0;
    continue;
   }
   const a = b.pts[0];
   const e = b.pts[b.pts.length - 1];
   const h = Math.hypot(e[0] - a[0], e[2] - a[2]);
   const flat = h / (Math.hypot(h, e[1] - a[1]) || 1);
   const sn = i.amount * flat * (b.at.dead ? 0.3 : 1);
   b.at.snow = sn;
   const S = arc(b.pts);
   const L = S[S.length - 1] || 1;
   b.pts = b.pts.map((p, k) => [p[0], p[1] - i.sag * sn * L * (S[k] / L) ** 2, p[2]]);
   b.S = null;
  }
  return { curves: fromList(reanchor(list)) };
 }
});
