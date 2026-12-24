/*
 * atmosphere.fog - the mist: one Volume item with today's S.fog numbers (fog.js applyFog() turns it into the fog volume and the scene fog uniforms in sinks/atmosphere.js).
 * The bank count comes from a linked atmosphere.pockets (8 without it). Sliders and ranges are today's S.fog ones (state.js LIM).
 *   fog  Volume  items[0] = { kind:'fog', on, density, color, glow, height, aniso, falloff, pockets }
 */
import { defineNode, num, bool, color } from '../../core/define.js';
import { T } from '../../core/types.js';
import { WORLD_DEFAULTS } from '../../migrate.js';

const D = WORLD_DEFAULTS.fog; /* the one copy of state.js DEF().fog in the graph */

export default defineNode({
 id: 'atmosphere.fog',
 title: 'Fog',
 domain: 'atmosphere',
 version: 1,
 cost: 'fast',
 inputs: {
  pockets: T.Volume,
  on: bool(D.on),
  density: num(D.density, { min: 0.0001, max: 0.336, step: 0.0001 } /* 10 km .. 3 m of visibility at the default falloff */),
  color: color(D.color),
  glow: num(D.glow, { min: 0.6, max: 2.2, step: 0.01 }),
  height: num(D.height, { min: 10, max: 150, step: 1 }),
  aniso: num(D.aniso, { min: 0.2, max: 0.85, step: 0.01 }),
  falloff: num(D.falloff, { min: 0, max: 1, step: 0.01 })
 },
 outputs: {
  fog: T.Volume
 },
 run(i) {
  const p = i.pockets?.items?.find(it => it.kind === 'pockets');
  const o = { on: i.on, density: i.density, color: i.color, glow: i.glow, height: i.height, aniso: i.aniso, falloff: i.falloff, pockets: p ? p.pockets : D.pockets };
  return { fog: { items: [{ kind: 'fog', ...o }] } };
 }
});
