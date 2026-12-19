/*
 * forest/standDensity - tree density Field (relative, 0..1) of a stand. Product of
 *   base + (1 - base) * core            thinner toward the map edge (edges node)
 *   clump noise                         clamp(.55 + .45 fbm(x / clumpScale + 3, z / clumpScale, 33), .1, 1)
 *   1 - clearCut * clearing             clearings (clearings node)
 *   1 - smoothstep(slopeFrom, slopeTo, slope)   no trees on steep ground (height Field)
 * and zero within a wandering bank strip (stripMin..stripMax m) of the water edge (shore Field = distance to water, unlinked = no water).
 * Grid follows core, clearing, height or shore (first one linked), else size x res. Rules after gen/forest.js.
 */
import { defineNode, num, int } from '../../core/define.js';
import { T } from '../../core/types.js';
import { makeLike, firstSet, sstep, clamp, slopeOf, isUnset } from '../../lib/fields.js';
import { fbm, vn } from '../../lib/noise.js';
import { STAND as D } from '../../../gen/forest.js'; /* defaults: gen/forestDefaults.json `stand` */

export default defineNode({
 id: 'forest.standDensity',
 title: 'Stand Density',
 domain: 'forest',
 version: 1,
 cost: 'slow',
 inputs: {
  core: T.Field,
  clearing: T.Field,
  height: T.Field,
  shore: T.Field,
  base: num(D.base, { min: 0, max: 1 }),
  clumpScale: num(D.clumpScale, { min: 5, max: 100, unit: 'm' }),
  clumpAmount: num(D.clumpAmount, { min: 0, max: 0.9 }),
  clearCut: num(D.clearCut, { min: 0, max: 1 }),
  slopeFrom: num(D.slopeFrom, { min: 0, max: 2 }),
  slopeTo: num(D.slopeTo, { min: 0, max: 3 }),
  stripMin: num(D.stripMin, { min: 0, max: 20, unit: 'm' }),
  stripMax: num(D.stripMax, { min: 0, max: 30, unit: 'm' }),
  size: num(300, { min: 10, max: 1000, unit: 'm' }),
  res: int(64, { min: 2, max: 512 })
 },
 outputs: { density: T.Field },
 examples: [{
  params: { size: 100, res: 20, base: 1, clumpAmount: 0 },
  expect: o => o.density.sample(0, 0) > 0.5 || 'an open map with no clumping is dense'
 }],
 run(i) {
  const f = makeLike(firstSet(i.core, i.clearing, i.height, i.shore), i.size, i.res);
  const hasCore = !isUnset(i.core);
  const hasClear = !isUnset(i.clearing);
  const hasH = !isUnset(i.height);
  const hasShore = !isUnset(i.shore);
  const cs = Math.max(i.clumpScale, 1e-3);
  const lo = Math.min(i.stripMin, i.stripMax);
  const hi = Math.max(i.stripMin, i.stripMax);
  f.fill((x, z) => {
   if (hasShore) {
    const strip = lo + (hi - lo) * (0.5 + 0.5 * vn(x / 23 + 3, z / 23 - 9, 5));
    if (i.shore.sample(x, z) < strip) return 0;
   }
   const core = hasCore ? i.core.sample(x, z) : 1;
   const c = hasClear ? i.clearing.sample(x, z) : 0;
   let rho = (i.base + (1 - i.base) * core) * clamp(1 - i.clumpAmount + i.clumpAmount * fbm(x / cs + 3, z / cs, 33), 0.1, 1) * (1 - i.clearCut * c);
   if (hasH) rho *= 1 - sstep(i.slopeFrom, i.slopeTo, slopeOf(i.height, x, z, 2));
   return rho;
  });
  f.takeDirty();
  return { density: f };
 }
});
