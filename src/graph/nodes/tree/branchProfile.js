/*
 * tree/branchProfile - bend branches along a drawn profile (Curve1D: x = along the branch 0..1, y = offset factor).
 * The offset is amount x branch length x profile(x), along up / out (the branch heading) / side. mask: only branches heading into the azimuth sector (deg), starting inside the height and radius range.
 * Branches carried by a bent branch ride along with it.
 */
import { defineNode, num, int, enumOf, bool, curve1d, region } from '../../core/define.js';
import { T } from '../../core/types.js';
import { toList, fromList, arc, curveAt, inRegion, reanchor, Y } from '../../lib/curves.js';
import { nrm3, cross3 } from '../../../lib/util.js';

export default defineNode({
 id: 'tree.branchProfile',
 title: 'Branch Profile',
 domain: 'tree',
 version: 1,
 cost: 'fast',
 inputs: {
  curves: T.Curves,
  level: int(0, { min: 0, max: 6 }),
  profile: curve1d([[0, 0], [0.5, 0.35], [1, 1]]),
  amount: num(0.3, { min: -1, max: 1 }),
  axis: enumOf(['up', 'out', 'side'], 'up'),
  useMask: bool(false),
  mask: region()
 },
 outputs: { curves: T.Curves },
 run(i) {
  const list = toList(i.curves);
  const base = curveAt(i.profile, 0);
  for (const b of list) {
   const lv = b.at.level || 0;
   if (b.pts.length < 2 || lv < 1 || (i.level > 0 && lv !== i.level) || b.at.dead) continue;
   const tip = b.pts[b.pts.length - 1];
   const root = b.pts[0];
   const heading = [tip[0] - root[0], 0, tip[2] - root[2]];
   if (i.useMask && !inRegion(i.mask, root, heading)) continue;
   const S = arc(b.pts);
   const L = S[S.length - 1];
   if (L < 1e-6) continue;
   const out = nrm3(heading);
   const dir = i.axis === 'up' ? Y : i.axis === 'out' ? out : nrm3(cross3(Y, out));
   b.pts = b.pts.map((p, k) => {
    const o = i.amount * L * (curveAt(i.profile, S[k] / L) - base);
    return [p[0] + dir[0] * o, p[1] + dir[1] * o, p[2] + dir[2] * o];
   });
   b.S = null;
  }
  return { curves: fromList(reanchor(list)) };
 },
 examples: [{ params: { level: 1, amount: 1 }, expect: o => (o.curves.count === 0 ? true : 'empty in, empty out') }]
});
