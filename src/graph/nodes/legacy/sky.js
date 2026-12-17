/*
 * legacy.sky - phase 0 wrapper around main.js applySky() / applySun() / skyGen().
 * Pure part: the sun direction (applySun) and the normalised sky / sun settings. The sky texture callback, bounce light and Live GI colours need
 * THREE.Color, the sky texture and the sun light, so they run in sinks/sky.js (skyGen moved there unchanged).
 *   env  Env  { sky: { top, bottom, exponent, intensity }, sun: [x, y, z] (unit vector to the sun),
 *               sunParams: { elev, azim, intensity, color, visible, castShadow } }
 * Params: the S.sky keys plus sunElev / sunAzim / sunIntensity / sunColor (S.sun, already clamped).
 */
import { defineNode } from '../../core/define.js';
import { T } from '../../core/types.js';
import { paramsOf } from '../../lib/legacyParams.js';
import { D2R } from '../../../lib/util.js';

/* copies of state.js DEF().sky / DEF().sun, only fill keys a settings object leaves out */
const SKY_DEF = { top: '#dde4ea', bottom: '#f6f3ec', exponent: 1.5, intensity: 1 };
const SUN_DEF = { elev: 18, azim: 210, intensity: 0.35, color: '#fff3e2' };

export default defineNode({
 id: 'legacy.sky',
 title: 'Legacy Sky and Sun',
 domain: 'legacy',
 version: 1,
 cost: 'fast',
 inputs: {
  ...paramsOf('sky', { ...SKY_DEF, sunElev: SUN_DEF.elev, sunAzim: SUN_DEF.azim, sunIntensity: SUN_DEF.intensity, sunColor: SUN_DEF.color })
 },
 outputs: {
  env: T.Env
 },
 run(i) {
  const k = i;
  const s = { elev: i.sunElev, azim: i.sunAzim, intensity: i.sunIntensity, color: i.sunColor };
  const e = s.elev * D2R;
  const a = s.azim * D2R;
  return {
   env: {
    sky: { top: k.top, bottom: k.bottom, exponent: k.exponent, intensity: k.intensity },
    sun: [Math.cos(e) * Math.sin(a), Math.sin(e), Math.cos(e) * Math.cos(a)],
    sunParams: { elev: s.elev, azim: s.azim, intensity: s.intensity, color: s.color, visible: s.intensity > 0, castShadow: s.intensity >= 0.3 }
   }
  };
 }
});
