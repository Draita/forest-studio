import { ART } from './art.js';
import returnHome from './scenes/return-home.json' with { type: 'json' };
import fogGrove from './scenes/fog-grove.json' with { type: 'json' };
import loneWalker from './scenes/lone-walker.json' with { type: 'json' };
import stillWater from './scenes/still-water.json' with { type: 'json' };
import hillLine from './scenes/hill-line.json' with { type: 'json' };
import mountainValley from './scenes/mountain-valley.json' with { type: 'json' };
import forestPath from './scenes/forest-path.json' with { type: 'json' };
import dusk from './scenes/dusk.json' with { type: 'json' };
import snowyOldTown from './scenes/snowy-old-town.json' with { type: 'json' };
import modernCity from './scenes/modern-city.json' with { type: 'json' };
import mixedTown from './scenes/mixed-town.json' with { type: 'json' };
// the built-in scene presets (plain JSON in src/scenes/, no engine imports: the home screen lists them before the engine has loaded)
// s.art as a look name (a string) = that whole look (art.js ART); an object = the look name + its own overrides, kept as written
const twoPines = {
 s: {
  terrain: { hills: 5, drifts: 1, scale: 0.008, seed: 5, tex: 0.3 },
  sky: { top: '#0d0e0f', bottom: '#8f9296', exponent: 0.8, intensity: 0.8 },
  sun: { elev: 25, azim: 200, intensity: 1.2 },
  fog: { density: 0.0008, color: '#8d9093', height: 60, falloff: 0.5, glow: 0.6 },
  snowfall: { on: true, count: 15000, size: 0.005, area: 60, streak: 0.1 },
  cam: { focal: 50, fStop: 8, aspect: '3:2', af: false, focus: 70, eye: 1.7 },
  render: { exposure: 1 },
  art: { preset: 'Etching', ...ART['Etching'], sepia: 0, tintAmt: 0, contrast: 1.35, bright: 1.05, lift: 0.02, grain: 0.4, vignette: 0.5 }
 },
 cam: [0, 1.7, 0, 0, 6, -70],
 objs: [
  ['trees', { preset: 'Pine Small', leaves: true, count: 3, width: 1.4, depth: 1.4, scale: 0.75, seed: 12, vary: 0.15, lean: 2, twigs: 3 }, [0.5, 0, -72]],
  ['trees', { preset: 'Pine Small', leaves: true, count: 3, width: 1.4, depth: 1.4, scale: 0.68, seed: 17, vary: 0.15, lean: 2, twigs: 3 }, [-12, 0, -66]],
  ['person', { who: 'man', pose: 'walk', tone: 0.95 }, [-4.2, 0, -58], 0],
  ['person', { who: 'woman', pose: 'walk', tone: 0.95 }, [-3.4, 0, -58], 0],
  ['fence', { style: 'wire fence', height: 1.2, spacing: 4, seed: 3, snow: 0.8, path: [[14, -46], [24, -47], [34, -49], [44, -50]] }, [0, 0, 0], 0],
  ['trees', { preset: 'Pine Small', leaves: true, scale: 0.4, seed: 31 }, [38, 0, -110]]
 ]
};
export const SCENES = {
 'Return Home': returnHome,
 'Fog Grove': fogGrove,
 'Lone Walker': loneWalker,
 'Still Water': stillWater,
 'Hill Line': hillLine,
 'Mountain Valley': mountainValley, // the 10 km world (src/macro): mountains, valleys and streamed forest around the editable 900 m window; light fog so the peaks read
 'Forest Path': forestPath, // dense spruce wall, open fog field, walker on a curving trail (built in the app; the older export in scenes/forest-path.json differs in tree snow)
 Dusk: dusk, // an old-town street at dusk: cobbled lane and cross street, snow ruts, lit lanterns and hanging lamps (street layer, gen/streets.js); matches the audited street part (tools/audit/scenes.js)
 'Modern city': modernCity, // a snowy evening in a modern district (town layer, era modern: tensor-field avenues, towers and slabs, asphalt, LED poles); street-level camera down an avenue
 'Mixed town': mixedTown, // an old core (half-timber and plaster) inside a ring of modern blocks (town layer, era mixed)
 'Snowy old town': snowyOldTown, // a walled medieval town on flat snow (town layer, graph town-old.json); walk in through a gate
 'Two Pines': twoPines
};
for (const k in SCENES) {
 const s = SCENES[k].s;
 if (typeof s?.art === 'string') s.art = { preset: s.art, ...ART[s.art] };
}
