/*
 * terrain.sculpt - the hand-sculpted offsets of the terrain brush: S.terrain.sculpt, base64 Int16 centimetres on the 301x301 terrain vertices,
 * added bilinearly to the height (nothing outside the map).
 *   height  Field  the input plus the sculpt offsets, still a sampler
 */
import { defineNode } from '../../core/define.js';
import { T, hashAny } from '../../core/types.js';
import { asFn, keyOf } from '../../lib/heightField.js';
import { text } from '../../lib/params.js';
import { decodeSculpt } from '../../lib/terrainH.js';
import { mkHF, tpOf, bil } from '../../lib/terrainStages.js';

export default defineNode({
 id: 'terrain.sculpt',
 title: 'Sculpt',
 domain: 'terrain',
 version: 1,
 cost: 'fast',
 inputs: {
  height: T.Field,
  sculpt: text('')
 },
 outputs: {
  height: T.Field
 },
 run(i) {
  const tp = tpOf(i.height, { sculpt: i.sculpt });
  const SC = decodeSculpt(i.sculpt);
  const h = asFn(i.height);
  return { height: mkHF((x, z) => h(x, z) + (bil(SC, x, z) ?? 0), tp, ['terrain.sculpt', hashAny(i.sculpt), keyOf(i.height)]) };
 }
});
