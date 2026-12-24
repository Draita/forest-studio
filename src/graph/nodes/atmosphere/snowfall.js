/*
 * atmosphere.snowfall - falling snow: one Volume item with today's S.snowfall numbers (fog.js buildSnow() places the flakes in sinks/atmosphere.js, a view-cost job).
 * Sliders and ranges are today's S.snowfall ones (state.js LIM). Blow / drift / gust belong to the weather feature node.
 *   snow  Volume  items[0] = { kind:'snowfall', on, count, size, area, streak, wind }
 */
import { defineNode, num, int, bool } from '../../core/define.js';
import { T } from '../../core/types.js';
import { WORLD_DEFAULTS } from '../../migrate.js';

const D = WORLD_DEFAULTS.snowfall; /* the one copy of state.js DEF().snowfall in the graph */

export default defineNode({
 id: 'atmosphere.snowfall',
 title: 'Snowfall',
 domain: 'atmosphere',
 version: 1,
 cost: 'view',
 inputs: {
  on: bool(D.on),
  count: int(D.count, { min: 500, max: 15000 }),
  size: num(D.size, { min: 0.003, max: 0.015, step: 0.0005 }),
  area: num(D.area, { min: 10, max: 100, step: 1 }),
  streak: num(D.streak, { min: 0, max: 0.6, step: 0.01 }),
  wind: num(D.wind, { min: -45, max: 45, step: 1 })
 },
 outputs: {
  snow: T.Volume
 },
 run(i) {
  return { snow: { items: [{ kind: 'snowfall', on: i.on, count: i.count, size: i.size, area: i.area, streak: i.streak, wind: i.wind }] } };
 }
});
