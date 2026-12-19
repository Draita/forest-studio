/*
 * env.sky - the sky gradient: horizon and zenith colours, how fast it blends and how bright it is (S.sky). The sky texture itself is made in sinks/sky.js.
 * Link it into env.sun, which adds the sun. Sliders and ranges are today's S.sky ones (state.js LIM).
 *   env  Env  { sky: { top, bottom, exponent, intensity }, sun: [0, 1, 0] }
 */
import { defineNode, num, color } from '../../core/define.js';
import { T } from '../../core/types.js';
import { WORLD_DEFAULTS } from '../../migrate.js';

const D = WORLD_DEFAULTS.sky; /* the one copy of state.js DEF().sky in the graph */

export default defineNode({
 id: 'env.sky',
 title: 'Sky',
 domain: 'env',
 version: 1,
 cost: 'fast',
 inputs: {
  top: color(D.top),
  bottom: color(D.bottom),
  exponent: num(D.exponent, { min: 0.6, max: 3, step: 0.01 }),
  intensity: num(D.intensity, { min: 0.4, max: 2, step: 0.01 })
 },
 outputs: {
  env: T.Env
 },
 run(i) {
  return { env: { sky: { top: i.top, bottom: i.bottom, exponent: i.exponent, intensity: i.intensity }, sun: [0, 1, 0] } };
 }
});
