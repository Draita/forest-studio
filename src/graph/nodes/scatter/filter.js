/*
 * scatter/filter - keep some points. Modes:
 *   field      keep where the Field value is >= min          chance  keep with probability = Field value
 *   attr       keep where attribute `attr` lies in [min, max] ('scale' is the built-in scale, others are named attrs; a missing attr counts as 0)
 *   dart       min-distance thinning: spacing from attr `spacing` when present, else the uniform `spacing`; acceptance from attrs rho / u when
 *              present (density-driven, see lib/dart.js); count > 0 retunes the acceptance to land on that many points
 *   box        keep points inside the box [x0, z0, x1, z1]
 */
import { defineNode, num, int, enumOf } from '../../core/define.js';
import { T } from '../../core/types.js';
import { pick } from '../../lib/points.js';
import { thin } from '../../lib/dart.js';

export default defineNode({
 id: 'scatter.filter',
 title: 'Filter',
 domain: 'scatter',
 version: 1,
 cost: 'fast',
 inputs: {
  points: T.Points,
  field: T.Field,
  mode: enumOf(['field', 'chance', 'attr', 'dart', 'box'], 'field'),
  attr: enumOf(['scale', 'rho', 'mat', 'species', 'curve', 't', 'radius', 'density', 'vet', 'keep', 'kind'], 'scale'),
  min: num(0.5, { min: -100, max: 1000 }),
  max: num(1e6, { min: -100, max: 1e6 }),
  spacing: num(2, { min: 0, max: 30, unit: 'm' }),
  count: int(0, { min: 0, max: 6000 }),
  x0: num(-50, { min: -500, max: 500, unit: 'm' }),
  z0: num(-50, { min: -500, max: 500, unit: 'm' }),
  x1: num(50, { min: -500, max: 500, unit: 'm' }),
  z1: num(50, { min: -500, max: 500, unit: 'm' })
 },
 outputs: { points: T.Points },
 examples: [{
  params: { mode: 'box', x0: -1, z0: -1, x1: 1, z1: 1 },
  inputs: { points: T.Points.random(() => 0.99, 3) },
  expect: o => o.points.n === 0 || 'points at 9.9 m must be outside the box'
 }],
 run(i, ctx) {
  const p = i.points;
  const keep = [];
  const a = i.attr === 'scale' ? p.scale : p.attrs[i.attr];
  if (i.mode === 'dart') {
   const S = { x: new Float64Array(p.n), z: new Float64Array(p.n), rho: new Float64Array(p.n).fill(1), u: new Float64Array(p.n), d: new Float64Array(p.n).fill(i.spacing) };
   for (let k = 0; k < p.n; k++) {
    S.x[k] = p.P[3 * k];
    S.z[k] = p.P[3 * k + 2];
    S.u[k] = p.attrs.u ? p.attrs.u[k] : ctx.rng() * 0.999;
    if (p.attrs.rho) S.rho[k] = p.attrs.rho[k];
    if (p.attrs.spacing) S.d[k] = p.attrs.spacing[k];
   }
   const idx = p.attrs.rho ? thin(S, i.count, 0.015, 6, ctx.rng) : thin({ ...S, rho: S.rho.fill(1e9) }, i.count, 0.015, 0, ctx.rng);
   return { points: pick(p, idx) };
  }
  for (let k = 0; k < p.n; k++) {
   const x = p.P[3 * k];
   const z = p.P[3 * k + 2];
   if (i.mode === 'field') {
    if (i.field.sample(x, z) >= i.min) keep.push(k);
   } else if (i.mode === 'chance') {
    if (ctx.rng() < i.field.sample(x, z)) keep.push(k);
   } else if (i.mode === 'attr') {
    const v = a ? a[k] : 0;
    if (v >= i.min && v <= i.max) keep.push(k);
   } else if (x >= i.x0 && x <= i.x1 && z >= i.z0 && z <= i.z1) keep.push(k);
  }
  return { points: pick(p, keep) };
 }
});
