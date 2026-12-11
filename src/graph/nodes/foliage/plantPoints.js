/* foliage.plantPoints - candidate points of the ground-plants layer: a jittered 3 m grid (Points on Surface for plants), five slots per cell (grass twice, bracken, bramble, young spruce).
   Every slot has its own RNG stream seeded by (cell, slot, seed), so a point is stable whatever else changes. Decisions come later: foliage.plantFit (density, water, trunks, snow depth) and scatter.filter.
   Cells within `radius` of the origin; the sink picks the ones near the camera. Points: P on the `height` Field, rot = yaw, scale = size factor;
   attrs kind (0 grass 1 fern 2 bramble 3 spruce), u (acceptance draw), variant (which model), tiltX, tiltZ (radians). */
import { defineNode, int, num } from '../../core/define.js';
import { T, makePoints } from '../../core/types.js';
import { mul } from '../../../lib/util.js';
import { isUnset } from '../../lib/fields.js';
import { asFn } from '../../lib/heightField.js';
import { CELL, SLOTS, VARIANTS, SEEDLING_SLOT } from '../../lib/plantRules.js';

export default defineNode({
 id: 'foliage.plantPoints',
 title: 'Plant Points',
 domain: 'foliage',
 version: 1,
 cost: 'view',
 inputs: {
  height: T.Field,
  seed: int(3, { min: 0, max: 999999 }),
  radius: num(150, { min: 3, max: 450, unit: 'm' }),
  seedlings: num(0, { min: 0, max: 1 })
 },
 outputs: { points: T.Points },
 examples: [{
  params: { radius: 12 },
  expect: o => (o.points.n > 0 && o.points.n % 5 === 0) || 'five slots per cell'
 }],
 run(i, ctx) {
  const R = i.radius;
  const g = isUnset(i.height) ? () => 0 : asFn(i.height);
  const cells = [];
  for (let iz = Math.floor(-R / CELL); iz <= R / CELL; iz++) for (let ix = Math.floor(-R / CELL); ix <= R / CELL; ix++) if ((ix * CELL) ** 2 + (iz * CELL) ** 2 <= R * R) cells.push([ix, iz]);
  const slots = i.seedlings > 0 ? [...SLOTS, SEEDLING_SLOT] : SLOTS;
  const n = ctx.budget.take(cells.length * slots.length);
  const m = Math.floor(n / slots.length);
  const p = makePoints(m * slots.length);
  const kind = new Uint8Array(p.n);
  const variant = new Uint8Array(p.n);
  const u = new Float32Array(p.n);
  const tiltX = new Float32Array(p.n);
  const tiltZ = new Float32Array(p.n);
  let k = 0;
  for (let c = 0; c < m; c++) {
   const [ix, iz] = cells[c];
   slots.forEach(([kd], s) => {
    const r = mul((((ix * 73856093) ^ (iz * 19349663) ^ (i.seed * 83492791)) ^ Math.imul(s, 0x9e3779b1)) | 0);
    const x = (ix + r()) * CELL;
    const z = (iz + r()) * CELL;
    u[k] = r() / (kd === 4 ? i.seedlings : 1);
    p.rot[k] = r() * 6.283;
    p.scale[k] = 0.75 + r() * 0.5;
    variant[k] = (r() * VARIANTS[kd]) | 0;
    tiltX[k] = (r() - 0.5) * 0.15;
    tiltZ[k] = (r() - 0.5) * 0.15;
    kind[k] = kd;
    p.P[3 * k] = x;
    p.P[3 * k + 1] = g(x, z);
    p.P[3 * k + 2] = z;
    p.N[3 * k + 1] = 1;
    p.id[k] = k;
    k++;
   });
  }
  Object.assign(p.attrs, { kind, variant, u, tiltX, tiltZ });
  return { points: p };
 }
});
