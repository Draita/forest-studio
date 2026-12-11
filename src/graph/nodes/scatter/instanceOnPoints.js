/*
 * scatter/instanceOnPoints - put an Asset on every point. Pure data: the output Points carry the instance transform (P, N, rot, scale)
 * and attrs.asset (index into `assets`, always 0 here) plus attrs.variant (random 0..variants-1); a sink turns them into instanced meshes.
 * Instances are charged to the instance budget (ctx.budget), so a graph cannot explode.
 */
import { defineNode, num, int, asset } from '../../core/define.js';
import { T } from '../../core/types.js';
import { pick } from '../../lib/points.js';

export default defineNode({
 id: 'scatter.instanceOnPoints',
 title: 'Instance on Points',
 domain: 'scatter',
 version: 1,
 cost: 'fast',
 inputs: {
  points: T.Points,
  asset: asset(),
  scaleMin: num(0.8, { min: 0.01, max: 10 }),
  scaleMax: num(1.2, { min: 0.01, max: 10 }),
  variants: int(1, { min: 1, max: 8 })
 },
 outputs: { points: T.Points, asset: T.Asset },
 examples: [{
  params: { variants: 3 },
  inputs: { points: T.Points.random(() => 0.4, 5) },
  expect: o => o.points.n === 5 && o.points.attrs.variant.length === 5 || 'one instance per point'
 }],
 run(i, ctx) {
  const n = ctx.budget.take(i.points.n);
  const o = pick(i.points, Array.from({ length: n }, (_, k) => k));
  const lo = Math.min(i.scaleMin, i.scaleMax);
  const hi = Math.max(i.scaleMin, i.scaleMax);
  const v = Math.max(1, Math.round(i.variants));
  const variant = new Uint8Array(n);
  for (let k = 0; k < n; k++) {
   o.scale[k] *= lo + (hi - lo) * ctx.rng();
   variant[k] = Math.min(v - 1, Math.floor(ctx.rng() * v));
  }
  /* points that already carry a model choice (attrs.variant, e.g. from foliage.plantPoints) keep it */
  if (i.points.attrs.variant) for (let k = 0; k < n; k++) variant[k] = Math.min(v - 1, i.points.attrs.variant[k]);
  o.attrs.asset = new Uint8Array(n);
  o.attrs.variant = variant;
  return { points: o, asset: JSON.parse(JSON.stringify(i.asset)) };
 }
});
