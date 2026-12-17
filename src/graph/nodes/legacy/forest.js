/* legacy.forest - phase 0 wrapper around gen/forest.js forest() + forestTerrain(): a seed and a few options -> a whole scene state (applyState shape) and the terrain section it needs.
   Pure (gen/forest.js has no three.js). `terrain` input: anything exposing { H(x, z), wd(x, z), rpts() } (the built terrain); unlinked it reads a flat map without water.
   Sink: sinks/forest.js (growForest in main.js). */
import { defineNode, num, int, enumOf } from '../../core/define.js';
import { T } from '../../core/types.js';
import { legacyHost } from '../../lib/legacyHost.js';
import { forest, forestTerrain, FOREST_OPT, SHAPES, SPECIES } from '../../../gen/forest.js';

const FLAT = { H: () => 0, wd: () => 99, rpts: () => [] };

export default defineNode({
 id: 'legacy.forest',
 title: 'Forest (legacy)',
 domain: 'legacy',
 version: 1,
 cost: 'slow',
 inputs: {
  terrain: T.Any,
  seed: int(1, { min: 0, max: 999999 }),
  area: int(FOREST_OPT.area, { min: 150, max: 900 }),
  trees: int(FOREST_OPT.trees, { min: 50, max: 6000 }),
  shape: enumOf(['random', ...SHAPES], FOREST_OPT.shape),
  water: enumOf(['none', 'river', 'lake', 'both'], FOREST_OPT.water),
  mix: enumOf(['spruce', 'mixed', 'broadleaf', 'birch', 'custom'], FOREST_OPT.mix),
  snow: num(FOREST_OPT.snow, { min: 0, max: 1 }),
  clearings: num(FOREST_OPT.clearings, { min: 0, max: 1 }),
  riverW: num(FOREST_OPT.riverW, { min: 0, max: 14 }),
  frozen: enumOf(['auto', 'yes', 'no'], FOREST_OPT.frozen),
  weather: enumOf(['auto', 'clear', 'mist', 'fog', 'snowfall'], FOREST_OPT.weather),
  sun: enumOf(['auto', 'dawn', 'morning', 'midday', 'dusk', 'overcast'], FOREST_OPT.sun),
  wSpruce: int(0, { min: 0, max: 100 }),
  wBeech: int(0, { min: 0, max: 100 }),
  wHornbeam: int(0, { min: 0, max: 100 }),
  wBirch: int(0, { min: 0, max: 100 }),
  wAlder: int(0, { min: 0, max: 100 })
 },
 outputs: {
  scene: T.Any,
  terrain: T.Any
 },
 run(i) {
  const o = { area: i.area, trees: i.trees, shape: i.shape, water: i.water, mix: i.mix, snow: i.snow, clearings: i.clearings, riverW: i.riverW, frozen: i.frozen, weather: i.weather, sun: i.sun };
  if (i.mix === 'custom') o.weights = Object.fromEntries(SPECIES.map(k => [k, i['w' + k[0].toUpperCase() + k.slice(1)]]));
  /* the built terrain: the legacy host's env { H, wd, rpts } (set by the integration after legacy.terrain ran), flat without one */
  const env = i.terrain && typeof i.terrain.H === 'function' ? i.terrain : legacyHost().env || FLAT;
  return { scene: forest(i.seed, o, env), terrain: forestTerrain(i.seed, o) };
 }
});
