/* foliage.spruce - the half-buried young spruce of gen/life.js spruceGeo as an asset: needle cards, wood and snow pillows per variant (features/plants.js builds three, seed 0..2).
   `snow` (0..1) loads the shoots with snow. */
import { defineNode, int, num } from '../../core/define.js';
import { T } from '../../core/types.js';
import { spruceGeo, asGeometry } from '../../lib/foliageGeo.js';
import { PLANT_KINDS } from '../../lib/plantRules.js';

export default defineNode({
 id: 'foliage.spruce',
 title: 'Young Spruce',
 domain: 'foliage',
 version: 1,
 cost: 'slow',
 inputs: { seed: int(0, { min: 0, max: 99999 }), variants: int(PLANT_KINDS[3].variants, { min: 1, max: 8 }), snow: num(0.5, { min: 0, max: 1 }) },
 outputs: { cards: T.Geometry, wood: T.Geometry, snowGeometry: T.Geometry, variants: T.Any, asset: T.Asset },
 run(i) {
  const g = Array.from({ length: Math.max(1, Math.round(i.variants)) }, (_, k) => {
   const s = spruceGeo(i.seed + k, i.snow);
   return { cards: asGeometry(s.c), wood: asGeometry(s.w), snow: asGeometry(s.s) };
  });
  return { cards: g[0].cards, wood: g[0].wood, snowGeometry: g[0].snow, variants: g, asset: { ref: 'asset:spruce', params: { seed: i.seed, variants: g.length, snow: i.snow } } };
 }
});
