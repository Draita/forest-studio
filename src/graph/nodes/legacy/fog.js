/*
 * legacy.fog - phase 0 wrapper around fog.js applyFog().
 * applyFog reads S.fog, the camera target and the terrain height (Ht) and drives the fog volume mesh and the scene fog uniforms, all three.js.
 * The node only normalises the settings into a Volume (what S.fog holds today); sinks/atmosphere.js writes it back and calls applyFog().
 *   fog  Volume  items[0] = { kind:'fog', on, density, color, glow, height, aniso, falloff, pockets }
 * Every S.fog key is a param (already clamped by clampS('fog')).
 */
import { defineNode } from '../../core/define.js';
import { T } from '../../core/types.js';
import { paramsOf } from '../../lib/legacyParams.js';
import { WORLD_DEFAULTS } from '../../migrate.js';

/* copy of state.js DEF().fog, only fills keys a settings object leaves out */
const FOG_DEF = { on: true, density: 0.013, color: '#e3e8ee', glow: 1.7, height: 70, aniso: 0.6, falloff: 0.7, pockets: 8 };

const pick = i => Object.fromEntries(Object.keys(FOG_DEF).map(k => [k, i[k]]));

export default defineNode({
 id: 'legacy.fog',
 title: 'Legacy Fog',
 domain: 'legacy',
 version: 1,
 cost: 'fast',
 inputs: {
  ...paramsOf('fog', WORLD_DEFAULTS.fog)
 },
 outputs: {
  fog: T.Volume
 },
 run(i) {
  return { fog: { items: [{ kind: 'fog', ...FOG_DEF, ...pick(i) }] } };
 }
});
