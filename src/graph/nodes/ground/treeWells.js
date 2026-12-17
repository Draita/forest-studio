/*
 * ground/treeWells - what trees do to the ground around them, as Fields.
 *   cover   crown shade, 0..1: sum over trees of 1 - smoothstep(.35, 1.1, distance / max(1, crown)), capped at 1
 *   dist    distance to the nearest trunk surface, capped at maxDist
 *   well    snow-well mask: 1 at the trunk, fading to 0 over `wellWidth` m
 * Crown radius and trunk radius come from attrs `crown` / `trunk` (m) when present, else `crown` / `trunk` params times the point scale.
 * Same terms as gen/floor.js (cover, near). Grid follows `like`, else size x res.
 */
import { defineNode, num, int } from '../../core/define.js';
import { T } from '../../core/types.js';
import { makeLike, sstep } from '../../lib/fields.js';

export default defineNode({
 id: 'ground.treeWells',
 title: 'Tree Wells',
 domain: 'ground',
 version: 1,
 cost: 'slow',
 inputs: {
  trees: T.Points,
  like: T.Field,
  crown: num(4, { min: 0.5, max: 12, unit: 'm' }),
  trunk: num(0.35, { min: 0.05, max: 1.5, unit: 'm' }),
  wellWidth: num(0.8, { min: 0.1, max: 4, unit: 'm' }),
  maxDist: num(12, { min: 1, max: 40, unit: 'm' }),
  size: num(100, { min: 10, max: 400, unit: 'm' }),
  res: int(50, { min: 2, max: 128 })
 },
 outputs: { cover: T.Field, dist: T.Field, well: T.Field },
 examples: [{
  params: { size: 20, res: 20, crown: 3, trunk: 0.3, maxDist: 8 },
  inputs: { trees: { ...T.Points.default, n: 1, P: new Float32Array([0, 0, 0]), N: new Float32Array([0, 1, 0]), rot: new Float32Array(1), scale: new Float32Array([1]), id: new Uint32Array(1) } },
  expect: o => o.cover.sample(0.5, 0.5) > 0.9 && o.dist.sample(9, 9) === 8 || 'cover under the tree, dist capped far away'
 }],
 run(i) {
  const cover = makeLike(i.like, i.size, i.res);
  const dist = makeLike(i.like, i.size, i.res);
  const well = makeLike(i.like, i.size, i.res);
  dist.fill(() => i.maxDist);
  const p = i.trees;
  const ac = p.attrs.crown;
  const at = p.attrs.trunk;
  const c = cover.cell;
  for (let k = 0; k < p.n; k++) {
   const tx = p.P[3 * k];
   const tz = p.P[3 * k + 2];
   const cr = Math.max(1, ac ? ac[k] : i.crown * p.scale[k]);
   const tr = at ? at[k] : i.trunk * p.scale[k];
   const reach = Math.max(1.1 * cr, i.maxDist + tr, tr + i.wellWidth);
   const x0 = Math.max(0, Math.floor((tx - reach - cover.x0) / c));
   const x1 = Math.min(cover.nx - 1, Math.floor((tx + reach - cover.x0) / c));
   const z0 = Math.max(0, Math.floor((tz - reach - cover.z0) / c));
   const z1 = Math.min(cover.nz - 1, Math.floor((tz + reach - cover.z0) / c));
   for (let iz = z0; iz <= z1; iz++) {
    for (let ix = x0; ix <= x1; ix++) {
     const d = Math.hypot(cover.x0 + (ix + 0.5) * c - tx, cover.z0 + (iz + 0.5) * c - tz);
     cover.set(ix, iz, Math.min(1, cover.get(ix, iz) + 1 - sstep(0.35, 1.1, d / cr)));
     const e = d - tr;
     if (e < dist.get(ix, iz)) dist.set(ix, iz, e);
     well.set(ix, iz, Math.max(well.get(ix, iz), 1 - sstep(0, i.wellWidth, e)));
    }
   }
  }
  cover.takeDirty();
  dist.takeDirty();
  well.takeDirty();
  return { cover, dist, well };
 }
});
