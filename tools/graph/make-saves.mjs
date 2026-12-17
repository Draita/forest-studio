/*
 * make-saves - writes tools/graph/saves/*.json: stored saves in the OLD format (a world graph built while legacy.terrain / erosion / water / fog / snowfall / sky / weather were the default,
 * i.e. migrate.buildWorldLegacy) of a few representative presets, next to the state they came from. migrate-roundtrip.mjs (L4) upgrades them and compares with today's migrateState.
 *   node tools/graph/make-saves.mjs        (rewrites the files; they are committed, so a diff means the legacy builder changed)
 * save = { name, s: S sections, objs: [tree objects], graph: old-format graph JSON }
 */
import { writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { imp } from './sceneLib.mjs';
import { rootDir } from './loadNodes.mjs';

const { buildWorldLegacy } = await imp('src/graph/migrate.js');
const { SCENES } = await imp('src/scenes.js');
/* [file, preset, S overrides]: plain preset, a lake, snowfall + drifts, and one with a painted-free river + custom wind-less fog */
const SAVES = [
 ['return-home', 'Return Home', {}],
 ['still-water', 'Still Water', {}],
 ['lone-walker', 'Lone Walker', { snowfall: { blow: true, drift: true, gust: 0.8 } }],
 ['hill-line-river', 'Hill Line', { terrain: { river: true, riverW: 6, stream: true, streamN: 2 }, fog: { pockets: 4 } }]
];
const dir = join(rootDir, 'tools/graph/saves');
mkdirSync(dir, { recursive: true });
for (const [file, preset, over] of SAVES) {
 const sc = SCENES[preset];
 const s = {};
 for (const k of ['terrain', 'sky', 'sun', 'fog', 'snowfall', 'nature']) if (sc.s?.[k] || over[k]) s[k] = { ...(sc.s?.[k] || {}), ...(over[k] || {}) };
 const objs = sc.objs.filter(o => o[0] === 'trees');
 const graph = JSON.parse(JSON.stringify(buildWorldLegacy(s, { objs })));
 writeFileSync(join(dir, file + '.json'), JSON.stringify({ name: preset, s, objs, graph }) + '\n');
 console.log('wrote saves/' + file + '.json');
}
