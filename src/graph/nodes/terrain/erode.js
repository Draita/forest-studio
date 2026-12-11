/*
 * terrain.erode - stream-power erosion: gullies cut where the water collects, sediment fans at the foot of slopes, thermal talus softens ridges
 * (lib/erode.js, adapted from Infinigen's erosion element, BSD-3-Clause). Adds the erosion offset (a fraction of a metre) to the height.
 * No sliders of its own: it reads hills, scale and seed from the upstream terrain.noise and fades out toward the round lake.
 *   height   Field  the input plus the erosion offset, still a sampler
 *   erosion  Field  the offset alone on the 301x301 terrain vertices (what legacy.erosion outputs)
 */
import { defineNode } from '../../core/define.js';
import { T } from '../../core/types.js';
import { TiledField } from '../../core/tiles.js';
import { asFn, keyOf } from '../../lib/heightField.js';
import { erodeGrid, dhAt } from '../../lib/erode.js';
import { mkNoise, mkHF, tpOf, N1 } from '../../lib/terrainStages.js';

export default defineNode({
 id: 'terrain.erode',
 title: 'Erode',
 domain: 'terrain',
 version: 1,
 cost: 'slow',
 inputs: {
  height: T.Field
 },
 outputs: {
  height: T.Field,
  erosion: T.Field
 },
 run(i) {
  const tp = tpOf(i.height);
  const f = erodeGrid(tp, mkNoise(tp.seed));
  const h = asFn(i.height);
  const erosion = new TiledField({ nx: N1, nz: N1, x0: -451.5, z0: -451.5, cell: 3, tile: 32 });
  erosion.fill((x, z) => dhAt(f, tp, x, z));
  erosion.takeDirty();
  return { height: mkHF((x, z) => h(x, z) + dhAt(f, tp, x, z), tp, ['terrain.erode', keyOf(i.height)]), erosion };
 }
});
