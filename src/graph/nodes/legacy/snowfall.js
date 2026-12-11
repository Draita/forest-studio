/*
 * legacy.snowfall - phase 0 wrapper around fog.js buildSnow().
 * buildSnow places the flakes from S.snowfall and the live camera (view cost) into an InstancedMesh, all three.js.
 * The node only normalises the settings into a Volume; sinks/atmosphere.js writes it back and calls buildSnow().
 *   snow  Volume  items[0] = { kind:'snowfall', on, count, size, area, streak, wind, ...feature keys }
 * Every key is a param (already clamped by clampS('snowfall')).
 */
import { defineNode } from '../../core/define.js';
import { T } from '../../core/types.js';
import { paramsOf } from '../../lib/legacyParams.js';
import { WORLD_DEFAULTS } from '../../migrate.js';

/* copy of state.js DEF().snowfall without the feature registry keys (those pass through from settings) */
const SNOW_DEF = { on: false, count: 8000, size: 0.006, area: 45, streak: 0.15, wind: 10 };

export default defineNode({
 id: 'legacy.snowfall',
 title: 'Legacy Snowfall',
 domain: 'legacy',
 version: 1,
 cost: 'view',
 inputs: {
  ...paramsOf('snowfall', SNOW_DEF)
 },
 outputs: {
  snow: T.Volume
 },
 run(i) {
  return { snow: { items: [{ kind: 'snowfall', ...SNOW_DEF, ...Object.fromEntries(Object.keys(SNOW_DEF).map(k => [k, i[k]])) }] } };
 }
});
