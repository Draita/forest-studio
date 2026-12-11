/*
 * atmosphere.weather - light weather: snow blown off the crowns, ground drift, wind strength (S.snowfall blow / drift / gust). Pure settings; sinks/foliage.js runs the builder (gen/weather.js).
 * Same output as the old legacy.weather: link `feature` into legacy.life.weather.
 *   feature  Any  { key: 'weather', early: false, blow, drift, gust }
 */
import { defineNode, bool, num } from '../../core/define.js';
import { T } from '../../core/types.js';

export default defineNode({
 id: 'atmosphere.weather',
 title: 'Light Weather',
 domain: 'atmosphere',
 version: 1,
 cost: 'fast',
 inputs: { stands: T.Any, blow: bool(false), drift: bool(false), gust: num(0.5, { min: 0, max: 1 }) },
 outputs: { feature: T.Any },
 run(i) {
  return { feature: { key: 'weather', early: false, blow: i.blow, drift: i.drift, gust: i.gust } };
 }
});
