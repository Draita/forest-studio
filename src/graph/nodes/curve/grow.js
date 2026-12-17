/* curve/grow - one momentum-walk curve per seed point (Points P = start, N = direction, scale = length multiplier). Seeds with attrs parent/t hang on `base`; output = base + new curves. */
import { defineNode, num, int } from '../../core/define.js';
import { T } from '../../core/types.js';
import { toList, fromList, growWalk, jit } from '../../lib/curves.js';

export default defineNode({
 id: 'curve.grow',
 title: 'Grow Curve',
 domain: 'curve',
 version: 1,
 cost: 'slow',
 inputs: {
  base: T.Curves,
  seeds: T.Points,
  length: num(2, { min: 0.05, max: 40, unit: 'm' }),
  lengthJitter: num(0.2, { min: 0, max: 1 }),
  segment: num(0.3, { min: 0.05, max: 2, unit: 'm' }),
  momentum: num(0.5, { min: 0, max: 1 }),
  wander: num(0.1, { min: 0, max: 1 }),
  gravity: num(0, { min: -0.3, max: 0.3 }),
  tipUp: num(0, { min: -0.3, max: 1 }),
  kink: num(0, { min: 0, max: 0.5 }),
  flat: num(0, { min: 0, max: 1 }),
  level: int(1, { min: 0, max: 6 })
 },
 outputs: { curves: T.Curves },
 run(i, ctx) {
  const list = toList(i.base);
  const nb = list.length;
  const S = i.seeds;
  const n = ctx.budget.take(Math.min(S.n, 2000));
  const par = S.attrs.parent;
  const tt = S.attrs.t;
  for (let q = 0; q < n; q++) {
   const p0 = [S.P[3 * q], S.P[3 * q + 1], S.P[3 * q + 2]];
   const d = [S.N[3 * q], S.N[3 * q + 1], S.N[3 * q + 2]];
   const len = i.length * (S.scale[q] || 1) * jit(ctx.rng, 1 - i.lengthJitter, 1 + i.lengthJitter);
   const pts = growWalk(ctx.rng, p0, d, len, { seg: i.segment, momentum: i.momentum, wander: i.wander, gravity: i.gravity, tipUp: i.tipUp, kink: i.kink, flat: i.flat });
   list.push({ pts, rr: pts.map(() => 0), par: par && par[q] < nb ? Math.round(par[q]) : -1, t: tt ? tt[q] : 0, at: { level: i.level, age: 0 }, pa: {} });
  }
  return { curves: fromList(list) };
 }
});
