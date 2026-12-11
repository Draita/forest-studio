/* field/distanceTo - distance (m) from every cell to the nearest point or curve, capped at maxDist. Grid follows `like`, else size x res. */
import { defineNode, num, int, bool } from '../../core/define.js';
import { T } from '../../core/types.js';
import { makeLike, segDist } from '../../lib/fields.js';
import { forSegments } from '../../lib/curvesample.js';

export default defineNode({
 id: 'field.distanceTo',
 title: 'Distance To',
 domain: 'field',
 version: 1,
 cost: 'slow',
 inputs: {
  like: T.Field,
  points: T.Points,
  curves: T.Curves,
  maxDist: num(20, { min: 0.5, max: 100, unit: 'm' }),
  subtractRadius: bool(false),
  size: num(100, { min: 10, max: 400, unit: 'm' }),
  res: int(32, { min: 2, max: 128 })
 },
 outputs: { dist: T.Field },
 examples: [{
  params: { maxDist: 5, res: 10, size: 10 },
  inputs: { points: { ...T.Points.default, n: 1, P: new Float32Array([0, 0, 0]), N: new Float32Array([0, 1, 0]), rot: new Float32Array(1), scale: new Float32Array(1), id: new Uint32Array(1) } },
  expect: o => o.dist.sample(0.5, 0.5) < 1 || 'a cell next to the point must be near 0'
 }],
 run(i) {
  const f = makeLike(i.like, i.size, i.res);
  const m = i.maxDist;
  f.fill(() => m);
  const p = i.points;
  const rad = i.subtractRadius && p.attrs.radius;
  const touch = (ax, az, bx, bz, sub) => {
   const c = f.cell;
   const x0 = Math.max(0, Math.floor((Math.min(ax, bx) - m - f.x0) / c));
   const x1 = Math.min(f.nx - 1, Math.floor((Math.max(ax, bx) + m - f.x0) / c));
   const z0 = Math.max(0, Math.floor((Math.min(az, bz) - m - f.z0) / c));
   const z1 = Math.min(f.nz - 1, Math.floor((Math.max(az, bz) + m - f.z0) / c));
   for (let iz = z0; iz <= z1; iz++) {
    for (let ix = x0; ix <= x1; ix++) {
     const d = segDist(f.x0 + (ix + 0.5) * c, f.z0 + (iz + 0.5) * c, ax, az, bx, bz) - sub;
     if (d < f.get(ix, iz)) f.set(ix, iz, d);
    }
   }
  };
  for (let k = 0; k < p.n; k++) touch(p.P[3 * k], p.P[3 * k + 2], p.P[3 * k], p.P[3 * k + 2], rad ? rad[k] : 0);
  forSegments(i.curves, (ci, ax, ay, az, bx, by, bz) => touch(ax, az, bx, bz, 0));
  f.takeDirty();
  return { dist: f };
 }
});
