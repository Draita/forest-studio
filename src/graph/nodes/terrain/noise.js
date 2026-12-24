/*
 * terrain.noise - the hills: simplex noise at two scales (a flat map damps it) plus a fine ripple. First stage of the fine terrain stack
 * (see lib/terrainStages.js): the output Field is an analytic sampler (lib/heightField.js), and carries the settings the later stages read.
 * Owns the sliders hills, scale, seed, the landform kind (shape) and the round lake's position and size (lake*), because the later stages need them.
 * Sliders and ranges are today's S.terrain ones (state.js LIM).
 *   height  Field  sampler: height at any (x, z), exact (not a grid)
 */
import { defineNode, num, int, enumOf, bool } from '../../core/define.js';
import { T } from '../../core/types.js';
import { MF } from '../../../macro/field.js';
import { baseAt, mkNoise, mkHF, tpOf, SHAPES } from '../../lib/terrainStages.js';

export default defineNode({
 id: 'terrain.noise',
 title: 'Terrain Noise',
 domain: 'terrain',
 version: 2,
 /* v2: macro (world.on) puts the macro height M' under the stack; mver = the macro grid version, so a rebuilt world re-runs the node. Old graphs migrate with both off */
 migrate: p => ({ macro: false, mver: 0, ...p }),
 cost: 'fast',
 inputs: {
  hills: num(1.5, { min: 0, max: 12, step: 0.01 }),
  scale: num(0.01, { min: 0.004, max: 0.02, step: 0.0005 }),
  seed: int(3, { min: 0, max: 9999 }),
  shape: enumOf(SHAPES, 'none'),
  lake: bool(false),
  lakeX: num(0, { min: -450, max: 450, step: 1 }),
  lakeZ: num(-50, { min: -450, max: 450, step: 1 }),
  lakeR: num(42, { min: 5, max: 200, step: 1 }),
  macro: bool(false),
  mver: int(0, { min: 0, max: 1e9 })
 },
 outputs: {
  height: T.Field
 },
 run(i) {
  const own = { hills: i.hills, scale: i.scale, seed: i.seed, shape: i.shape, lake: i.lake, lakeX: i.lakeX, lakeZ: i.lakeZ, lakeR: i.lakeR };
  const mac = i.macro && !!MF.M;
  const tp = tpOf(null, mac ? { ...own, macro: true, mkey: MF.key } : own);
  return { height: mkHF(baseAt(tp, mkNoise(tp.seed)), tp, mac ? ['terrain.noise', own, MF.key, i.mver] : ['terrain.noise', own]) };
 }
});
