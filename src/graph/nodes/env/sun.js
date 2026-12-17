/*
 * env.sun - the sun: height above the horizon (degrees), compass direction, strength and colour (S.sun). Adds the sun direction (main.js applySun) to the Env of a linked env.sky.
 * The light, its shadow and the bounce light are made in sinks/sky.js. Sliders and ranges are today's S.sun ones (state.js LIM).
 *   env  Env  { sky, sun: [x, y, z] (unit vector to the sun), sunParams: { elev, azim, intensity, color, visible, castShadow } }
 */
import { defineNode, num, color } from '../../core/define.js';
import { T } from '../../core/types.js';
import { D2R } from '../../../lib/util.js';

export default defineNode({
 id: 'env.sun',
 title: 'Sun',
 domain: 'env',
 version: 1,
 cost: 'fast',
 inputs: {
  sky: T.Env,
  elev: num(18, { min: -4, max: 40, step: 0.1 }),
  azim: num(210, { min: 0, max: 360, step: 1 }),
  intensity: num(0.35, { min: 0, max: 2, step: 0.01 }),
  color: color('#fff3e2')
 },
 outputs: {
  env: T.Env
 },
 run(i) {
  const e = i.elev * D2R;
  const a = i.azim * D2R;
  return {
   env: {
    sky: i.sky?.sky ?? null,
    sun: [Math.cos(e) * Math.sin(a), Math.sin(e), Math.cos(e) * Math.cos(a)],
    sunParams: { elev: i.elev, azim: i.azim, intensity: i.intensity, color: i.color, visible: i.intensity > 0, castShadow: i.intensity >= 0.3 }
   }
  };
 }
});
