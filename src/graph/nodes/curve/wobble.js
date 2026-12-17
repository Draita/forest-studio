/* curve/wobble - gnarl: two sines per curve (random phase and wavelength), amplitude a fraction of its length, fading in over the first part. Children stay on their parent. */
import { defineNode, num, int } from '../../core/define.js';
import { T } from '../../core/types.js';
import { toList, fromList, arc, reanchor } from '../../lib/curves.js';
import { add3, cross3, perp3, nrm3, sstep } from '../../../lib/util.js';

export default defineNode({
 id: 'curve.wobble',
 title: 'Wobble',
 domain: 'curve',
 version: 1,
 cost: 'fast',
 inputs: {
  curves: T.Curves,
  amount: num(0.035, { min: 0, max: 0.3, step: 0.001 }),
  fade: num(0.12, { min: 0, max: 1 }),
  level: int(-1, { min: -1, max: 6 })
 },
 outputs: { curves: T.Curves },
 run(i, ctx) {
  const list = toList(i.curves);
  for (const b of list) {
   const w = [1, 2].map(q => [ctx.rng(), ctx.rng(), q]);
   if (b.pts.length < 2 || (i.level >= 0 && (b.at.level || 0) !== i.level)) continue;
   const S = arc(b.pts);
   const L = S[S.length - 1];
   if (L < 1e-6) continue;
   const ch = nrm3(add3(b.pts[b.pts.length - 1], b.pts[0], -1));
   const n1 = perp3(ch);
   const n2 = cross3(ch, n1);
   const f = w.map(([a, p, q]) => [6.283 / (L * (0.35 + 0.7 * a) * q), p * 6.283]);
   const A = i.amount * L;
   const first = b.pts[0];
   b.pts = b.pts.map((p, k) => {
    const e = sstep(0, Math.max(0.3, L * i.fade), S[k]) * A;
    return add3(add3(p, n1, Math.sin(S[k] * f[0][0] + f[0][1]) * e), n2, Math.sin(S[k] * f[1][0] + f[1][1]) * e);
   });
   if (b.par >= 0) b.pts[0] = first;
   b.S = null;
  }
  return { curves: fromList(reanchor(list)) };
 }
});
