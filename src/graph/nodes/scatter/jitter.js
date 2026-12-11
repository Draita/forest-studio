/* scatter/jitter - random offset of position (m), yaw (deg) and scale (fraction) per point. With a height Field the points are re-seated on it. */
import { defineNode, num } from '../../core/define.js';
import { T } from '../../core/types.js';
import { copy } from '../../lib/points.js';
import { isUnset } from '../../lib/fields.js';

export default defineNode({
 id: 'scatter.jitter',
 title: 'Jitter',
 domain: 'scatter',
 version: 1,
 cost: 'fast',
 inputs: {
  points: T.Points,
  height: T.Field,
  position: num(0.3, { min: 0, max: 10, unit: 'm' }),
  yaw: num(180, { min: 0, max: 180, unit: 'deg' }),
  scale: num(0.2, { min: 0, max: 0.9 })
 },
 outputs: { points: T.Points },
 examples: [{
  params: { position: 0, yaw: 0, scale: 0 },
  inputs: { points: T.Points.random(() => 0.7, 4) },
  expect: o => o.points.n === 4 && o.points.rot[0] === T.Points.random(() => 0.7, 4).rot[0] || 'zero jitter keeps the points'
 }],
 run(i, ctx) {
  const o = copy(i.points);
  const reseat = !isUnset(i.height);
  for (let k = 0; k < o.n; k++) {
   o.P[3 * k] += (ctx.rng() * 2 - 1) * i.position;
   o.P[3 * k + 2] += (ctx.rng() * 2 - 1) * i.position;
   o.rot[k] += (ctx.rng() * 2 - 1) * i.yaw * Math.PI / 180;
   o.scale[k] *= 1 + (ctx.rng() * 2 - 1) * i.scale;
   if (reseat) o.P[3 * k + 1] = i.height.sample(o.P[3 * k], o.P[3 * k + 2]);
  }
  return { points: o };
 }
});
