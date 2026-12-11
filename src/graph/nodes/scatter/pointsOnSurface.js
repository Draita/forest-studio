/* scatter/pointsOnSurface - points over a height Field surface (uniform: jittered grid, random or regular grid). Normals follow the surface. */
import { defineNode, num, int, enumOf } from '../../core/define.js';
import { T, makePoints } from '../../core/types.js';
import { extent, normalOf } from '../../lib/fields.js';

export default defineNode({
 id: 'scatter.pointsOnSurface',
 title: 'Points on Surface',
 domain: 'scatter',
 version: 1,
 cost: 'fast',
 inputs: {
  surface: T.Field,
  mode: enumOf(['jitter', 'random', 'grid'], 'jitter'),
  count: int(100, { min: 1, max: 5000 }),
  margin: num(0, { min: 0, max: 50, unit: 'm' })
 },
 outputs: { points: T.Points },
 examples: [{
  params: { mode: 'random', count: 30 },
  expect: o => o.points.n === 30 || `expected 30 points, got ${o.points.n}`
 }],
 run(i, ctx) {
  const e = extent(i.surface);
  const x0 = e.x0 + i.margin;
  const z0 = e.z0 + i.margin;
  const w = Math.max(e.x1 - e.x0 - 2 * i.margin, 1e-6);
  const h = Math.max(e.z1 - e.z0 - 2 * i.margin, 1e-6);
  const n = ctx.budget.take(Math.round(i.count));
  const p = makePoints(n);
  const nx = Math.max(1, Math.ceil(Math.sqrt(n * w / h)));
  const nz = Math.max(1, Math.ceil(n / nx));
  for (let k = 0; k < n; k++) {
   let x;
   let z;
   if (i.mode === 'random') {
    x = x0 + ctx.rng() * w;
    z = z0 + ctx.rng() * h;
   } else {
    const cx = k % nx;
    const cz = Math.floor(k / nx) % nz;
    const jx = i.mode === 'jitter' ? ctx.rng() : 0.5;
    const jz = i.mode === 'jitter' ? ctx.rng() : 0.5;
    x = x0 + (cx + jx) * w / nx;
    z = z0 + (cz + jz) * h / nz;
   }
   p.P.set([x, i.surface.sample(x, z), z], 3 * k);
   p.N.set(normalOf(i.surface, x, z), 3 * k);
   p.rot[k] = ctx.rng() * Math.PI * 2;
   p.id[k] = k;
  }
  return { points: p };
 }
});
