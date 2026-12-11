/* roofs/index - roof type name -> builder, with a flat-roof fallback so a roof always exists. Plain functions, no run(). */
import { buildGabled } from './gabled.js';
import { buildHipped } from './hipped.js';
import { buildHalfHipped } from './halfHipped.js';
import { buildGambrel } from './gambrel.js';
import { buildMansard } from './mansard.js';
import { buildPyramidal } from './pyramidal.js';
import { buildFlat } from './flat.js';
import { buildSawtooth } from './sawtooth.js';

export const ROOF_TYPES = ['gabled', 'hipped', 'halfHipped', 'gambrel', 'mansard', 'pyramidal', 'flat', 'sawtooth'];
const B = { gabled: buildGabled, hipped: buildHipped, halfHipped: buildHalfHipped, gambrel: buildGambrel, mansard: buildMansard, pyramidal: buildPyramidal, flat: buildFlat, parapetFlat: buildFlat, sawtooth: buildSawtooth };

export function buildRoof(type, ring, p = {}) {
 let r = null;
 try {
  r = (B[type] || buildHipped)(ring, p);
 } catch {
  r = null;
 }
 return r && r.faces && r.faces.length ? r : buildFlat(ring, p);
}
