/*
 * atmosphere.weather - light weather: snow blown off the crowns, ground drift, wind strength (S.snowfall blow / drift / gust). Pure settings; sinks/foliage.js runs the builder (gen/weather.js).
 * Same output as the old legacy.weather: link `feature` into legacy.life.weather.
 *   feature  Any  { key: 'weather', early: false, blow, drift, gust }
 */
import { defineNode, bool, num } from '../../core/define.js';
import { T } from '../../core/types.js';
import { WORLD_DEFAULTS } from '../../migrate.js';

const D = WORLD_DEFAULTS.snowfall; /* blow / drift / gust defaults: state.js DEF().snowfall */

export default defineNode({
 id: 'atmosphere.weather',
 title: 'Light Weather',
 domain: 'atmosphere',
 version: 1,
 cost: 'fast',
 inputs: { stands: T.Any, blow: bool(D.blow), drift: bool(D.drift), gust: num(D.gust, { min: 0, max: 1 }) },
 outputs: { feature: T.Any },
 run(i) {
  return { feature: { key: 'weather', early: false, blow: i.blow, drift: i.drift, gust: i.gust } };
 }
});
