/* curve/smooth - round the corners: Catmull-Rom through the points then even spacing (step > 0, copy of sketchtree smooth), or Laplacian relax (step = 0). Children stay on their parent. */
import { defineNode, num, int } from '../../core/define.js';
import { T } from '../../core/types.js';
import { toList, fromList, smooth, remap, reanchor } from '../../lib/curves.js';

export default defineNode({
 id: 'curve.smooth',
 title: 'Smooth',
 domain: 'curve',
 version: 1,
 cost: 'fast',
 inputs: {
  curves: T.Curves,
  step: num(0.3, { min: 0, max: 3, unit: 'm' }),
  iterations: int(1, { min: 1, max: 6 }),
  strength: num(0.5, { min: 0, max: 1 })
 },
 outputs: { curves: T.Curves },
 run(i) {
  const list = toList(i.curves);
  for (const b of list) {
   if (b.pts.length < 3) continue;
   let P = b.pts;
   if (i.step > 0) P = smooth(P, i.step);
   else {
    for (let it = 0; it < i.iterations; it++) {
     const Q = P;
     P = Q.map((p, k) => (k === 0 || k === Q.length - 1 ? p.slice() : p.map((x, d) => x + ((Q[k - 1][d] + Q[k + 1][d]) / 2 - x) * i.strength)));
    }
   }
   remap(b, P);
  }
  return { curves: fromList(reanchor(list)) };
 }
});
