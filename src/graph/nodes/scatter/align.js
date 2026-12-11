/*
 * scatter/align - set point normals and yaw.
 *   normal   up (world Y), surface (height Field gradient), keep; `blend` mixes the chosen normal with up (0 = up, 1 = full)
 *   yaw      keep, random, downhill (faces the steepest descent of the height Field)
 *   tilt     extra random lean in degrees
 * The points are seated on the height Field when one is linked.
 */
import { defineNode, num, enumOf } from '../../core/define.js';
import { T } from '../../core/types.js';
import { copy } from '../../lib/points.js';
import { isUnset, normalOf } from '../../lib/fields.js';

export default defineNode({
 id: 'scatter.align',
 title: 'Align',
 domain: 'scatter',
 version: 1,
 cost: 'fast',
 inputs: {
  points: T.Points,
  height: T.Field,
  normal: enumOf(['up', 'surface', 'keep'], 'surface'),
  blend: num(1, { min: 0, max: 1 }),
  yaw: enumOf(['keep', 'random', 'downhill'], 'keep'),
  tilt: num(0, { min: 0, max: 45, unit: 'deg' })
 },
 outputs: { points: T.Points },
 examples: [{
  params: { normal: 'up', tilt: 0 },
  inputs: { points: T.Points.random(() => 0.6, 2) },
  expect: o => o.points.N[1] === 1 || 'up normal expected'
 }],
 run(i, ctx) {
  const o = copy(i.points);
  const has = !isUnset(i.height);
  const tilt = i.tilt * Math.PI / 180;
  for (let k = 0; k < o.n; k++) {
   const x = o.P[3 * k];
   const z = o.P[3 * k + 2];
   let n = [0, 1, 0];
   const s = has ? normalOf(i.height, x, z) : [0, 1, 0];
   if (i.normal === 'surface') n = s;
   else if (i.normal === 'keep') n = [o.N[3 * k], o.N[3 * k + 1], o.N[3 * k + 2]];
   const b = i.blend;
   n = [n[0] * b, 1 + (n[1] - 1) * b, n[2] * b];
   if (tilt > 0) {
    n[0] += (ctx.rng() * 2 - 1) * Math.tan(tilt);
    n[2] += (ctx.rng() * 2 - 1) * Math.tan(tilt);
   }
   const l = Math.hypot(n[0], n[1], n[2]) || 1;
   o.N.set([n[0] / l, n[1] / l, n[2] / l], 3 * k);
   if (i.yaw === 'random') o.rot[k] = ctx.rng() * Math.PI * 2;
   else if (i.yaw === 'downhill' && has) o.rot[k] = Math.atan2(s[2], s[0]);
   if (has) o.P[3 * k + 1] = i.height.sample(x, z);
  }
  return { points: o };
 }
});
