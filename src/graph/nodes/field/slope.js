/* field/slope - steepness of a height Field (central differences over +-d). Same maths as the legacy forest and floor slope tests. */
import { defineNode, num, enumOf } from '../../core/define.js';
import { T } from '../../core/types.js';
import { slopeOf } from '../../lib/fields.js';

export default defineNode({
 id: 'field.slope',
 title: 'Slope',
 domain: 'field',
 version: 1,
 cost: 'fast',
 inputs: {
  height: T.Field,
  unit: enumOf(['rise/run', 'degrees'], 'rise/run'),
  d: num(0.75, { min: 0.05, max: 5, unit: 'm' })
 },
 outputs: { slope: T.Field },
 examples: [{
  params: { d: 1 },
  expect: o => o.slope.get(0, 0) === 0 || 'flat ground must have slope 0'
 }],
 run(i) {
  const h = i.height;
  const f = h.clone();
  const deg = i.unit === 'degrees';
  f.fill((x, z) => {
   const s = slopeOf(h, x, z, i.d);
   return deg ? Math.atan(s) * 180 / Math.PI : s;
  });
  f.takeDirty();
  return { slope: f };
 }
});
