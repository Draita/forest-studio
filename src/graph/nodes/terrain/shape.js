/*
 * terrain.shape - the large landforms on top of the hills: the landform of terrain.noise's `shape` (rolling swells, round hill, ridge, valley, basin),
 * the round lake's basin, bank and spit (when the lake is on), and the wind-blown snow drifts.
 * The landform kind and the lake come from the upstream terrain.noise. Sliders and ranges are today's S.terrain ones (state.js LIM).
 *   height  Field  the input plus landform, lake basin and drifts, still a sampler
 */
import { defineNode, num } from '../../core/define.js';
import { T } from '../../core/types.js';
import { asFn, keyOf } from '../../lib/heightField.js';
import { mkNoise, mkHF, tpOf, shapeAt, lakeBlock, driftAt } from '../../lib/terrainStages.js';

export default defineNode({
 id: 'terrain.shape',
 title: 'Landform, Lake and Drifts',
 domain: 'terrain',
 version: 1,
 cost: 'fast',
 inputs: {
  height: T.Field,
  shapeH: num(25, { min: 0, max: 80, step: 1 }),
  shapeR: num(120, { min: 30, max: 400, step: 1 }),
  shapeX: num(0, { min: -450, max: 450, step: 1 }),
  shapeZ: num(0, { min: -450, max: 450, step: 1 }),
  shapeA: num(0, { min: 0, max: 6.2832, step: 0.01 }),
  drifts: num(0.8, { min: 0, max: 1.5, step: 0.01 })
 },
 outputs: {
  height: T.Field
 },
 run(i) {
  const own = { shapeH: i.shapeH, shapeR: i.shapeR, shapeX: i.shapeX, shapeZ: i.shapeZ, shapeA: i.shapeA, drifts: i.drifts };
  const tp = tpOf(i.height, own);
  const noise = mkNoise(tp.seed);
  const h0 = asFn(i.height);
  const sh = shapeAt(tp, noise);
  const lk = lakeBlock(tp, noise);
  const dr = driftAt(tp, noise);
  const withShape = !!tp.shape && tp.shape !== 'none';
  /* same order as terrainField.js H(): landform, lake basin, drifts */
  const fn = (x, z) => {
   let h = h0(x, z);
   if (withShape) h += sh(x, z);
   if (tp.lake) h = lk(x, z, h);
   if (tp.drifts) h += dr(x, z);
   return h;
  };
  return { height: mkHF(fn, tp, ['terrain.shape', own, keyOf(i.height)]) };
 }
});
