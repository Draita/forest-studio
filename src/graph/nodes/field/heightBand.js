/* field/heightBand - mask (0..1) of ground between two heights with soft edges. Grid follows the height Field. */
import { defineNode, num } from '../../core/define.js';
import { T } from '../../core/types.js';
import { sstep } from '../../lib/fields.js';

export default defineNode({
 id: 'field.heightBand',
 title: 'Height Band',
 domain: 'field',
 version: 1,
 cost: 'fast',
 inputs: {
  height: T.Field,
  lo: num(0, { min: -100, max: 500, unit: 'm' }),
  hi: num(10, { min: -100, max: 500, unit: 'm' }),
  feather: num(2, { min: 0, max: 50, unit: 'm' })
 },
 outputs: { mask: T.Field },
 examples: [{
  params: { lo: 1, hi: 3, feather: 0 },
  inputs: { height: T.Field.default },
  expect: o => o.mask.get(0, 0) === 0 || 'height 0 is below the band'
 }],
 run(i) {
  const f = i.height.clone();
  const lo = Math.min(i.lo, i.hi);
  const hi = Math.max(i.lo, i.hi);
  for (const t of f.tiles) {
   for (let k = 0; k < t.length; k++) {
    const h = t[k];
    t[k] = sstep(lo - i.feather, lo, h) * (1 - sstep(hi, hi + i.feather, h));
   }
  }
  return { mask: f };
 }
});
