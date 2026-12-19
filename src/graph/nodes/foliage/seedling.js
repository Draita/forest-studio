/* foliage.seedling - a small conifer / broadleaf seedling (15-45 cm) as an asset, pure like the other foliage nodes (lib/foliageGeo.js seedlingGeo).
   kind: conifer | broadleaf | mixed (variants alternate). The asset goes into any instance socket (scatter.instanceOnPoints.asset); the plants chain uses it for the optional seedling kind. */
import { defineNode, int, enumOf } from '../../core/define.js';
import { T } from '../../core/types.js';
import { seedlingGeo, asGeometry } from '../../lib/foliageGeo.js';
import { PLANT_KINDS } from '../../lib/plantRules.js';
const SHAPE = PLANT_KINDS[4].shapes; /* kind -> seedlingGeo shape (0 conifer, 1 broadleaf); mixed alternates */

export default defineNode({
 id: 'foliage.seedling',
 title: 'Seedling',
 domain: 'foliage',
 version: 1,
 cost: 'slow',
 inputs: { seed: int(0, { min: 0, max: 99999 }), variants: int(PLANT_KINDS[4].variants, { min: 1, max: 8 }), kind: enumOf(['conifer', 'broadleaf', 'mixed'], 'mixed') },
 outputs: { geometry: T.Geometry, variants: T.Any, asset: T.Asset },
 run(i) {
  const g = Array.from({ length: Math.max(1, Math.round(i.variants)) }, (_, k) => asGeometry(seedlingGeo(i.seed + k, SHAPE[i.kind] ?? k % 2)));
  return { geometry: g[0], variants: g, asset: { ref: 'asset:seedling', params: { seed: i.seed, variants: g.length, kind: i.kind } } };
 }
});
