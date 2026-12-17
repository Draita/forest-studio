/*
 * water.ice - where the lakes are frozen: the lake brush's ice / snow masks (S.terrain.frozen, run-length + base64, two layers of 301 rows) and the ice cover amount.
 * The ice sheet meshes and their material stay in water.js (three.js).
 *   ice    Field   the painted ice masks, two layers of 301 rows (rows 0..300 and 301..601), what legacy.water outputs
 *   cover  Number  the ice cover slider (S.terrain.ice)
 */
import { defineNode, num } from '../../core/define.js';
import { T } from '../../core/types.js';
import { TiledField } from '../../core/tiles.js';
import { text } from '../../lib/params.js';
import { lkDec } from '../../lib/lakePaint.js';
import { N1 } from '../../lib/terrainStages.js';

export default defineNode({
 id: 'water.ice',
 title: 'Lake Ice',
 domain: 'water',
 version: 1,
 cost: 'fast',
 inputs: {
  ice: num(0.5, { min: 0, max: 1, step: 0.01 }),
  frozen: text('')
 },
 outputs: {
  ice: T.Field,
  cover: T.Number
 },
 run(i) {
  const data = Float32Array.from(lkDec(i.frozen, N1 * N1 * 2));
  return { ice: TiledField.fromFlat(data, { nx: N1, nz: N1 * 2, x0: -451.5, z0: -451.5, cell: 3, tile: 32 }), cover: i.ice };
 }
});
