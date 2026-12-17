/*
 * scatter/pointsOnCurve - points on curves. Modes: rings (a ring of `count` points every `spacing` m, each ring turned by `offset` deg: whorls),
 * spiral (one point per step, turned by `offset`, phyllotaxis at 137.5), tips (the end of every curve), random (`count` per curve).
 * Output normals point away from the curve axis, rot is the azimuth, attrs: curve, t (0..1 along it), radius.
 */
import { defineNode, num, int, enumOf } from '../../core/define.js';
import { T } from '../../core/types.js';
import { pointsAlong } from '../../lib/curvesample.js';

export default defineNode({
 id: 'scatter.pointsOnCurve',
 title: 'Points on Curve',
 domain: 'scatter',
 version: 1,
 cost: 'fast',
 inputs: {
  curves: T.Curves,
  mode: enumOf(['rings', 'spiral', 'tips', 'random'], 'rings'),
  count: int(5, { min: 1, max: 16 }),
  spacing: num(0.6, { min: 0.05, max: 5, unit: 'm' }),
  offset: num(137.5, { min: 0, max: 360, unit: 'deg' })
 },
 outputs: { points: T.Points },
 examples: [{
  params: { mode: 'tips' },
  inputs: { curves: T.Curves.random(() => 0.5, 3) },
  expect: o => o.points.n === 3 || `tips gives one point per curve, got ${o.points.n}`
 }],
 run(i, ctx) {
  const p = pointsAlong(i.curves, i.mode, i.count, i.spacing, i.offset, ctx.rng, ctx.budget.left);
  ctx.budget.take(p.n);
  return { points: p };
 }
});
