/* field/region - mask of a Region (ring sector between rMin and rMax, angles a0..a1 in degrees, height band hMin..hMax of the optional height Field). */
import { defineNode, num, int, region } from '../../core/define.js';
import { T } from '../../core/types.js';
import { makeLike, sstep, isUnset } from '../../lib/fields.js';

export default defineNode({
 id: 'field.region',
 title: 'Region',
 domain: 'field',
 version: 1,
 cost: 'slow',
 inputs: {
  height: T.Field,
  region: region(),
  feather: num(2, { min: 0, max: 50, unit: 'm' }),
  size: num(100, { min: 10, max: 400, unit: 'm' }),
  res: int(32, { min: 2, max: 128 })
 },
 outputs: { mask: T.Field },
 examples: [{
  params: { region: { cx: 0, cz: 0, rMin: 0, rMax: 5, a0: 0, a1: 360, hMin: -1e9, hMax: 1e9 }, feather: 0, size: 40, res: 40 },
  expect: o => o.mask.sample(0, 0) === 1 && o.mask.sample(15, 0) === 0 || 'inside 1, outside 0'
 }],
 run(i) {
  const f = makeLike(i.height, i.size, i.res);
  const R = i.region;
  const useH = !isUnset(i.height);
  const fe = Math.max(i.feather, 1e-6);
  const span = ((R.a1 - R.a0) % 360 + 360) % 360 || (R.a1 !== R.a0 ? 360 : 0);
  f.fill((x, z) => {
   const dx = x - R.cx;
   const dz = z - R.cz;
   const d = Math.hypot(dx, dz);
   let v = sstep(R.rMin - fe, R.rMin, d) * (1 - sstep(R.rMax, R.rMax + fe, d));
   if (span > 0 && span < 360) {
    const a = (((Math.atan2(dz, dx) * 180 / Math.PI - R.a0) % 360) + 360) % 360;
    if (a > span) v = 0;
   }
   if (useH) {
    const h = i.height.sample(x, z);
    v *= sstep(R.hMin - fe, R.hMin, h) * (1 - sstep(R.hMax, R.hMax + fe, h));
   }
   return v;
  });
  f.takeDirty();
  return { mask: f };
 }
});
