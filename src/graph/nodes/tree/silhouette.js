/*
 * tree/silhouette - the crown envelope on the trunk: where the live crown starts and ends (fractions of tree height) and how far limbs reach by height (profile: x = height in the crown 0..1, y = reach factor).
 * crownBaseTo > 0: every tree draws its own crown base between crownBase and crownBaseTo (gen/trees.js growConifer cb: self-pruned stand trees keep the live crown high, edge trees low).
 * crownLow: the share of trees (with crownBaseTo) that are open grown instead, crown down to 0.04 - 0.16 of the height (growConifer cbf).
 * reachAbs: the profile runs over the whole tree height (x = y / crown top) instead of the crown, so a higher crown base starts on a shorter limb (the legacy cone Lb ~ (1 - y / H)).
 * baseTaper: over the first baseTaper x height above the crown base the reach rises from 55 % to full (the lowest whorls are short).
 * top: the crown seen from above, x = compass 0..1 (0..360 deg, the tree's own frame: north = -z), y = reach x 2 (0.5 = even); flat stores nothing.
 * Stored on the root curves as attrs crownBase, crownTop (m) and sil0..sil8 (the profile); tree/branchLevel reads them.
 */
import { defineNode, num, curve1d, bool } from '../../core/define.js';
import { T } from '../../core/types.js';
import { toList, fromList, silFrom, topFrom, treeHeight, lvOf } from '../../lib/curves.js';
import { mul } from '../../../lib/util.js';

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
  profile: curve1d([[0, 1], [0.25, 0.76], [0.5, 0.52], [0.75, 0.27], [1, 0.03]]),
  crownBaseTo: num(0, { min: 0, max: 0.9 }),
  crownLow: num(0, { min: 0, max: 1 }),
  reachAbs: bool(false),
  baseTaper: num(0, { min: 0, max: 0.5 }),
  top: curve1d([[0, 0.5], [1, 0.5]])
 },
 outputs: { curves: T.Curves },
 run(i, ctx) {
  const list = toList(i.curves);
  const H = treeHeight(list);
  const q = mul((ctx.seed | 0) * 5381 + 11), cu = q();
  const cb = !(i.crownBaseTo > i.crownBase) ? i.crownBase : i.crownLow > 0 && q() < i.crownLow ? 0.04 + 0.12 * cu : i.crownBase + (i.crownBaseTo - i.crownBase) * cu;
  for (const b of list) {
   if (lvOf(b) !== 0) continue;
   b.at.crownBase = H * cb;
   b.at.crownTop = Math.max(H * i.crownTop, H * cb + 0.1);
   if (i.reachAbs) b.at.reachAbs = 1;
   if (i.baseTaper > 0) b.at.baseTaper = H * i.baseTaper;
   silFrom(i.profile, b.at);
   if (i.top) topFrom(i.top, b.at);
  }
  return { curves: fromList(list) };
 }
});
