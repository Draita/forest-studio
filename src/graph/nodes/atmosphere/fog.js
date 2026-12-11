/*
 * atmosphere.fog - the mist: one Volume item with today's S.fog numbers (fog.js applyFog() turns it into the fog volume and the scene fog uniforms in sinks/atmosphere.js).
 * The bank count comes from a linked atmosphere.pockets (8 without it). Sliders and ranges are today's S.fog ones (state.js LIM).
 *   fog  Volume  items[0] = { kind:'fog', on, density, color, glow, height, aniso, falloff, pockets }
 */
import { defineNode, num, bool, color } from '../../core/define.js';
import { T } from '../../core/types.js';

export default defineNode({
 id: 'atmosphere.fog',
 title: 'Fog',
 domain: 'atmosphere',
 version: 1,
 cost: 'fast',
 inputs: {
  pockets: T.Volume,
  on: bool(true),
  density: num(0.013, { min: 0.002, max: 0.06, step: 0.0005 }),
  color: color('#e3e8ee'),
  glow: num(1.7, { min: 0.6, max: 2.2, step: 0.01 }),
  height: num(70, { min: 10, max: 150, step: 1 }),
  aniso: num(0.6, { min: 0.2, max: 0.85, step: 0.01 }),
  falloff: num(0.7, { min: 0, max: 1, step: 0.01 })
 },
 outputs: {
  fog: T.Volume
 },
 run(i) {
  const p = i.pockets?.items?.find(it => it.kind === 'pockets');
  const o = { on: i.on, density: i.density, color: i.color, glow: i.glow, height: i.height, aniso: i.aniso, falloff: i.falloff, pockets: p ? p.pockets : 8 };
  return { fog: { items: [{ kind: 'fog', ...o }] } };
 }
});
