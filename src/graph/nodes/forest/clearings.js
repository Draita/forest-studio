/*
 * forest/clearings - open-ground mask (1 = clearing) from low-frequency noise. `amount` 0..1 widens the clearings.
 * Same field as gen/forest.js clearAt: smoothstep(.8 - .85a, 1.1 - .85a, fbm(x / scale + 11, z / scale - 3, seed)).
 */
import { defineNode, num, int } from '../../core/define.js';
import { T } from '../../core/types.js';
import { makeLike, sstep } from '../../lib/fields.js';
import { fbm } from '../../lib/noise.js';
import { CLEARINGS as D } from '../../../gen/forest.js'; /* gen/forestDefaults.json `clearings` */

export default defineNode({
 id: 'forest.clearings',
 title: 'Clearings',
 domain: 'forest',
 version: 1,
 cost: 'slow',
 inputs: {
  like: T.Field,
  amount: num(D.amount, { min: 0, max: 1 }),
  scale: num(D.scale, { min: 10, max: 300, unit: 'm' }),
  seed: int(D.seed, { min: 0, max: 9999 }),
  size: num(300, { min: 10, max: 1000, unit: 'm' }),
  res: int(64, { min: 2, max: 512 })
 },
 outputs: { clearing: T.Field },
 examples: [{
  params: { amount: 1, size: 100, res: 20 },
  expect: o => o.clearing.tiles.every(t => t.every(v => v >= 0 && v <= 1)) || 'mask must stay in 0..1'
 }],
 run(i) {
  const f = makeLike(i.like, i.size, i.res);
  const s = Math.max(i.scale, 1e-3);
  f.fill((x, z) => sstep(D.lo - D.widen * i.amount, D.hi - D.widen * i.amount, fbm(x / s + 11, z / s - 3, i.seed)));
  f.takeDirty();
  return { clearing: f };
 }
});
