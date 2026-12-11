/*
 * tree/silhouette - the crown envelope on the trunk: where the live crown starts and ends (fractions of tree height) and how far limbs reach by height (profile: x = height in the crown 0..1, y = reach factor).
 * Stored on the root curves as attrs crownBase, crownTop (m) and sil0..sil8 (the profile); tree/branchLevel reads them.
 */
import { defineNode, num, curve1d } from '../../core/define.js';
import { T } from '../../core/types.js';
import { toList, fromList, silFrom, treeHeight, lvOf } from '../../lib/curves.js';

export default defineNode({
 id: 'tree.silhouette',
 title: 'Silhouette',
 domain: 'tree',
 version: 1,
 cost: 'fast',
 inputs: {
  curves: T.Curves,
  crownBase: num(0.3, { min: 0, max: 0.9 }),
  crownTop: num(0.97, { min: 0.2, max: 1 }),
  profile: curve1d([[0, 1], [0.25, 0.76], [0.5, 0.52], [0.75, 0.27], [1, 0.03]])
 },
 outputs: { curves: T.Curves },
 run(i) {
  const list = toList(i.curves);
  const H = treeHeight(list);
  for (const b of list) {
   if (lvOf(b) !== 0) continue;
   b.at.crownBase = H * i.crownBase;
   b.at.crownTop = Math.max(H * i.crownTop, H * i.crownBase + 0.1);
   silFrom(i.profile, b.at);
  }
  return { curves: fromList(list) };
 }
});
