/* field/hollow - concavity mask: how far the mean of the four neighbours at +-d lies above the cell, smoothstepped between lo and hi (1 = hollow). Same as the floor's hollows. */
import { defineNode, num } from '../../core/define.js';
import { T } from '../../core/types.js';
import { sstep } from '../../lib/fields.js';

export default defineNode({
 id: 'field.hollow',
 title: 'Hollows',
 domain: 'field',
 version: 1,
 cost: 'fast',
 inputs: {
  height: T.Field,
  d: num(2, { min: 0.1, max: 10, unit: 'm' }),
  lo: num(-0.02, { min: -2, max: 2 }),
  hi: num(0.12, { min: -2, max: 2 })
 },
 outputs: { hollow: T.Field },
 examples: [{
  params: { d: 1 },
  expect: o => o.hollow.get(0, 0) >= 0 || 'mask 0..1'
 }],
 run(i) {
  const h = i.height;
  const f = h.clone();
  f.fill((x, z) => sstep(i.lo, i.hi, (h.sample(x + i.d, z) + h.sample(x - i.d, z) + h.sample(x, z + i.d) + h.sample(x, z - i.d)) / 4 - h.sample(x, z)));
  f.takeDirty();
  return { hollow: f };
 }
});
