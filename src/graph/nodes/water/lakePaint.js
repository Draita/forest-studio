/*
 * water.lakePaint - the painted lakes: the lake brush's water mask (S.terrain.water, run-length + base64 on the 301x301 terrain vertices) digs a basin per
 * connected patch (level from the ring of dry ground around it) and eases the banks toward it (lib/lakePaint.js, copy of water.js lkPrep).
 * Takes the ground (after sculpt and stream cuts) and adds the per-vertex change. The round lake's own basin is in terrain.shape.
 * Materials, ice sheets, shore points and reeds stay in water.js / sinks/water.js.
 *   height  Field  the input plus the lake change, still a sampler (the input itself when nothing is painted)
 *   delta   Field  the lake change alone on the 301x301 vertices (zero without a painted lake)
 *   mask    Field  the painted water mask on the vertices (what legacy.water outputs)
 */
import { defineNode } from '../../core/define.js';
import { T, hashAny } from '../../core/types.js';
import { TiledField } from '../../core/tiles.js';
import { asFn, keyOf } from '../../lib/heightField.js';
import { text } from '../../lib/params.js';
import { lkDec, lakeDelta, applyDelta } from '../../lib/lakePaint.js';
import { mkNoise, mkHF, tpOf, N1 } from '../../lib/terrainStages.js';

const GRID = { nx: N1, nz: N1, x0: -451.5, z0: -451.5, cell: 3, tile: 32 };

export default defineNode({
 id: 'water.lakePaint',
 title: 'Painted Lakes',
 domain: 'water',
 version: 1,
 cost: 'slow',
 inputs: {
  height: T.Field,
  water: text('')
 },
 outputs: {
  height: T.Field,
  delta: T.Field,
  mask: T.Field
 },
 run(i) {
  const tp = tpOf(i.height, { water: i.water });
  const h = asFn(i.height);
  const W = lkDec(i.water, N1 * N1);
  const D = W.some(v => v >= 128) ? lakeDelta(tp, W, mkNoise(tp.seed), h) : null;
  const delta = D ? TiledField.fromFlat(D, GRID) : new TiledField(GRID);
  const mask = TiledField.fromFlat(Float32Array.from(W), GRID);
  const key = ['water.lakePaint', hashAny(i.water), keyOf(i.height)];
  return { height: mkHF(D ? (x, z) => applyDelta(D, x, z, h(x, z)) : h, tp, key), delta, mask };
 }
});
