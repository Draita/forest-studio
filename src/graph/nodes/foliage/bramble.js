/* foliage.bramble - the arching dead bramble canes of gen/life.js brambleGeo as an asset (variants seed 0..n-1, as features/plants.js builds three). */
import { defineNode, int } from '../../core/define.js';
import { T } from '../../core/types.js';
import { brambleGeo, asGeometry } from '../../lib/foliageGeo.js';
import { PLANT_KINDS } from '../../lib/plantRules.js';

export default defineNode({
 id: 'foliage.bramble',
 title: 'Bramble Canes',
 domain: 'foliage',
 version: 1,
 cost: 'slow',
 inputs: { seed: int(0, { min: 0, max: 99999 }), variants: int(PLANT_KINDS[2].variants, { min: 1, max: 8 }) },
 outputs: { geometry: T.Geometry, variants: T.Any, asset: T.Asset },
 run(i) {
  const g = Array.from({ length: Math.max(1, Math.round(i.variants)) }, (_, k) => asGeometry(brambleGeo(i.seed + k)));
  return { geometry: g[0], variants: g, asset: { ref: 'asset:bramble', params: { seed: i.seed, variants: g.length } } };
 }
});
