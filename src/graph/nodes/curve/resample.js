/* curve/resample - even point spacing along every curve (radius and per-point attributes follow). */
import { defineNode, num } from '../../core/define.js';
import { T } from '../../core/types.js';
import { toList, fromList, resamplePts, remap, reanchor } from '../../lib/curves.js';

export default defineNode({
 id: 'curve.resample',
 title: 'Resample',
 domain: 'curve',
 version: 1,
 cost: 'fast',
 inputs: {
  curves: T.Curves,
  spacing: num(0.3, { min: 0.02, max: 5, unit: 'm' })
 },
 outputs: { curves: T.Curves },
 run(i) {
  const list = toList(i.curves);
  for (const b of list) if (b.pts.length > 1) remap(b, resamplePts(b.pts, i.spacing));
  return { curves: fromList(reanchor(list)) };
 }
});
