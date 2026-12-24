/* foliage.grass - the winter grass tuft of gen/props.js grassGeo as an asset: a list of variants (tuft meshes, vertex colours = the real albedo) and an Asset ref for scatter.instanceOnPoints.
   Variant k uses the RNG mul(seed + 37 k) like features/plants.js (seed 900). `snowGeometry` = the snow ridges on folded blades of variant 0 (each entry of `variants` carries its own). */
import { defineNode, int, num, bool, color } from '../../core/define.js';
import { T } from '../../core/types.js';
import { mul } from '../../../lib/util.js';
import { grassGeo, linearHex, asGeometry } from '../../lib/foliageGeo.js';
import { PLANT_KINDS } from '../../lib/plantRules.js';
const G = PLANT_KINDS[0];

export default defineNode({
 id: 'foliage.grass',
 title: 'Grass Tuft',
 domain: 'foliage',
 version: 1,
 cost: 'slow',
 inputs: {
  seed: int(G.seed, { min: 0, max: 99999 }),
  variants: int(G.variants, { min: 1, max: 8 }),
  snow: num(0.5, { min: 0, max: 1 }),
  sparse: bool(true),
  tint: color(G.tint)
 },
 outputs: { geometry: T.Geometry, snowGeometry: T.Geometry, variants: T.Any, asset: T.Asset },
 run(i) {
  const col = linearHex(i.tint);
  const g = Array.from({ length: Math.max(1, Math.round(i.variants)) }, (_, k) => grassGeo(mul(i.seed + k * G.seedStep), i.sparse, i.snow, col));
  return {
   geometry: asGeometry(g[0]),
   snowGeometry: asGeometry(g[0].snow),
   variants: g.map(x => ({ geometry: asGeometry(x), snow: x.snow ? asGeometry(x.snow) : null })),
   asset: { ref: 'asset:grass', params: { seed: i.seed, variants: g.length, snow: i.snow, sparse: i.sparse, tint: i.tint } }
  };
 }
});
