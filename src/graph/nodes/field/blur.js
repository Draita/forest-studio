/* field/blur - separable box blur of a Field (radius in cells, repeated `passes` times approaches a gaussian). Grid unchanged, edges clamp. */
import { defineNode, int } from '../../core/define.js';
import { T } from '../../core/types.js';
import { TiledField } from '../../core/tiles.js';

const pass = (a, nx, nz, r) => {
 const t = new Float32Array(a.length);
 const w = 2 * r + 1;
 for (let z = 0; z < nz; z++) {
  let s = 0;
  for (let k = -r; k <= r; k++) s += a[z * nx + Math.min(nx - 1, Math.max(0, k))];
  for (let x = 0; x < nx; x++) {
   t[z * nx + x] = s / w;
   s += a[z * nx + Math.min(nx - 1, x + r + 1)] - a[z * nx + Math.max(0, x - r)];
  }
 }
 const o = new Float32Array(a.length);
 for (let x = 0; x < nx; x++) {
  let s = 0;
  for (let k = -r; k <= r; k++) s += t[Math.min(nz - 1, Math.max(0, k)) * nx + x];
  for (let z = 0; z < nz; z++) {
   o[z * nx + x] = s / w;
   s += t[Math.min(nz - 1, z + r + 1) * nx + x] - t[Math.max(0, z - r) * nx + x];
  }
 }
 return o;
};

export default defineNode({
 id: 'field.blur',
 title: 'Blur',
 domain: 'field',
 version: 1,
 cost: 'slow',
 inputs: {
  field: T.Field,
  radius: int(2, { min: 0, max: 16, unit: 'cells' }),
  passes: int(2, { min: 1, max: 4 })
 },
 outputs: { field: T.Field },
 examples: [{
  params: { radius: 1, passes: 1 },
  expect: o => o.field.nx === 1 || 'grid must not change'
 }],
 run(i) {
  const f = i.field;
  let a = f.toFlat();
  const r = Math.round(i.radius);
  if (r > 0) for (let k = 0; k < Math.round(i.passes); k++) a = pass(a, f.nx, f.nz, r);
  const o = TiledField.fromFlat(a, { nx: f.nx, nz: f.nz, x0: f.x0, z0: f.z0, cell: f.cell, tile: f.tile });
  return { field: o };
 }
});
