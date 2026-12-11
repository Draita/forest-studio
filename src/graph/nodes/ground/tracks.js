/*
 * ground/tracks - wandering game trails as Curves (radius = half the path width). Each trail starts at a random spot inside the area and walks
 * `step` metres at a time, turning by a smooth random amount (`wander`); with a height Field it also steers away from steep ground.
 * Pair with field.distanceTo to get a "keep off the path" mask.
 */
import { defineNode, num, int } from '../../core/define.js';
import { T, makeCurves } from '../../core/types.js';
import { isUnset, slopeOf } from '../../lib/fields.js';

export default defineNode({
 id: 'ground.tracks',
 title: 'Tracks',
 domain: 'ground',
 version: 1,
 cost: 'fast',
 inputs: {
  height: T.Field,
  count: int(3, { min: 0, max: 12 }),
  length: num(60, { min: 4, max: 300, unit: 'm' }),
  step: num(2, { min: 0.5, max: 10, unit: 'm' }),
  wander: num(0.25, { min: 0, max: 1.5, unit: 'rad' }),
  width: num(0.8, { min: 0.2, max: 4, unit: 'm' }),
  area: num(100, { min: 10, max: 400, unit: 'm' })
 },
 outputs: { curves: T.Curves },
 examples: [{
  params: { count: 2, length: 20, step: 2 },
  expect: o => o.curves.count === 2 && o.curves.offsets[1] === 11 || 'two trails of 11 points'
 }],
 run(i, ctx) {
  const per = Math.floor(i.length / i.step) + 1;
  const count = Math.round(i.count);
  const c = makeCurves(count, count * per);
  const h = i.height;
  const has = !isUnset(h);
  const y = (x, z) => has ? h.sample(x, z) : 0;
  const half = i.area / 2;
  for (let t = 0; t < count; t++) {
   let x = (ctx.rng() * 2 - 1) * half;
   let z = (ctx.rng() * 2 - 1) * half;
   let a = ctx.rng() * Math.PI * 2;
   let turn = 0;
   c.offsets[t] = t * per;
   for (let k = 0; k < per; k++) {
    const m = t * per + k;
    c.P.set([x, y(x, z), z], 3 * m);
    c.radius[m] = i.width / 2;
    turn = turn * 0.7 + (ctx.rng() * 2 - 1) * i.wander;
    a += turn;
    if (has) {
     /* steer toward the gentler of two probes */
     const pa = slopeOf(h, x + Math.cos(a + 0.5) * i.step, z + Math.sin(a + 0.5) * i.step, 1);
     const pb = slopeOf(h, x + Math.cos(a - 0.5) * i.step, z + Math.sin(a - 0.5) * i.step, 1);
     a += pa < pb ? 0.15 : -0.15;
    }
    x += Math.cos(a) * i.step;
    z += Math.sin(a) * i.step;
   }
  }
  c.offsets[count] = count * per;
  return { curves: c };
 }
});
