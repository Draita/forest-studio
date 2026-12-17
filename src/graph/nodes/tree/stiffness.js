/*
 * tree/stiffness - wind stiffness per point (per-point attr stiffness, 0 = floppy tip, 1 = rigid) and a phase per curve (attr phase, 0..2pi).
 * stiffness = base^(level) lowered toward the tip by the thickness: thin and far from the trunk sways most. treeOutput carries both into the mesh.
 */
import { defineNode, num } from '../../core/define.js';
import { T } from '../../core/types.js';
import { toList, fromList, arc, lvOf } from '../../lib/curves.js';

export default defineNode({
 id: 'tree.stiffness',
 title: 'Stiffness',
 domain: 'tree',
 version: 1,
 cost: 'fast',
 inputs: {
  curves: T.Curves,
  trunk: num(1, { min: 0, max: 1 }),
  perLevel: num(0.55, { min: 0.1, max: 1 }),
  tipFloor: num(0.15, { min: 0, max: 1 })
 },
 outputs: { curves: T.Curves },
 run(i, ctx) {
  const list = toList(i.curves);
  for (const b of list) {
   const lv = lvOf(b);
   const S = arc(b.pts);
   const L = S[S.length - 1] || 1;
   const base = i.trunk * i.perLevel ** lv;
   b.pa.stiffness = b.pts.map((_, k) => Math.max(0, Math.min(1, base * (1 - (1 - i.tipFloor) * (S[k] / L) ** 1.5 * (lv ? 1 : 0.3)))));
   b.at.phase = ctx.rng() * 6.283;
  }
  return { curves: fromList(list) };
 }
});
