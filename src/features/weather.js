import { buildWeather } from '../gen/weather.js';
import { WIND } from '../gen/trees.js';
import { S, LIM } from '../state.js';
import { pcam, objs } from '../view.js';
import { Ht } from '../terrainField.js';
import { flakeMat } from '../fog.js';
import { LIFE } from '../main.js';

// light weather (gen/weather.js): blown snow and ground drift ride in LIFE, rebuilt with it (trees, camera, snowfall settings)
export const weatherSync = () => {
 const g = buildWeather(S.snowfall, { objs, Ht, flake: flakeMat, cam: pcam, WIND });
 g && LIFE.add(g);
};
// registry entry (src/features.js): defaults, limits and GUI rows per state section, the LIFE builder, the path-tracer switch
export default {
 key: 'weather',
 defaults: { snowfall: { blow: false, drift: false, gust: 0.5 } },
 lim: { snowfall: { gust: [0, 1] } },
 gui: {
  snowfall: (f, sf) => {
   f.add(sf, 'blow').name('Snow blown off crowns');
   f.add(sf, 'drift').name('Ground drift');
   f.add(sf, 'gust', ...LIM.snowfall.gust, 0.01).name('Wind strength');
  }
 },
 life: weatherSync
};
