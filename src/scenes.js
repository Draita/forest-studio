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
 'Snowy old town': snowyOldTown // a walled medieval town on flat snow (town layer, graph town-old.json); walk in through a gate
};
for (const k in SCENES) {
 const s = SCENES[k].s;
 if (typeof s?.art === 'string') s.art = { preset: s.art, ...ART[s.art] };
}
