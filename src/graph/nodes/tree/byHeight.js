/*
 * tree/byHeight - weight branches by where they leave the tree: Curve1D x = height of the root over tree height (0..1), y = weight.
 * keep: a branch survives with probability weight (its sub-branches go with it). length: the branch is scaled about its root by the weight.
 */
import { defineNode, int, enumOf, curve1d } from '../../core/define.js';
import { T } from '../../core/types.js';
import { toList, fromList, curveAt, reanchor, treeHeight } from '../../lib/curves.js';

export default defineNode({
 id: 'tree.byHeight',
 title: 'By Height',
 domain: 'tree',
 version: 1,
 cost: 'fast',
 inputs: {
  curves: T.Curves,
  level: int(0, { min: 0, max: 6 }),
  mode: enumOf(['keep', 'length'], 'keep'),
  weight: curve1d([[0, 0.2], [0.5, 1], [1, 1]])
 },
 outputs: { curves: T.Curves },
 run(i, ctx) {
  let list = toList(i.curves);
  const H = Math.max(treeHeight(list), 1e-3);
  if (i.mode === 'length') {
   for (const b of list) {
    const lv = b.at.level || 0;
    if (b.pts.length < 2 || lv < 1 || (i.level > 0 && lv !== i.level)) continue;
    const w = Math.max(0.05, curveAt(i.weight, b.pts[0][1] / H));
    const o = b.pts[0];
    b.pts = b.pts.map(p => [o[0] + (p[0] - o[0]) * w, o[1] + (p[1] - o[1]) * w, o[2] + (p[2] - o[2]) * w]);
    b.S = null;
   }
   return { curves: fromList(reanchor(list)) };
  }
  const gone = new Set();
  list.forEach((b, q) => {
   const lv = b.at.level || 0;
   const u = ctx.rng();
   if (b.par >= 0 && gone.has(b.par)) gone.add(q);
   else if (lv >= 1 && (i.level === 0 || lv === i.level) && b.pts.length && u > curveAt(i.weight, b.pts[0][1] / H)) gone.add(q);
  });
  const map = new Map();
  const kept = [];
  list.forEach((b, q) => {
   if (gone.has(q)) return;
   map.set(q, kept.length);
   kept.push(b);
  });
  for (const b of kept) b.par = b.par >= 0 ? map.get(b.par) ?? -1 : -1;
  list = kept;
  return { curves: fromList(list) };
 }
});
