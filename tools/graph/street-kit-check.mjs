/*
 * street-kit-check - static: the street prop presets (src/gen/propCatalog.json, runes.json, src/lib/streetKit.json, townLife.json, paving.json) match the code that reads them.
 * Checks: every catalogue street type has a builder in gen/streetProps.js MAKE / SPANS (same order, nothing missing), odds tables ascend to 1, rune words use known glyphs, paving kinds have tile sizes.
 *   node tools/graph/street-kit-check.mjs
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { rootDir } from './loadNodes.mjs';

const read = p => readFileSync(join(rootDir, p), 'utf8');
const json = p => JSON.parse(read(p));
let bad = 0;
const ok = (c, m) => {
 if (!c) {
  bad++;
  console.error('FAIL ' + m);
 } else console.log('ok   ' + m);
};
const CAT = json('src/gen/propCatalog.json');
const RUN = json('src/gen/runes.json');
const KIT = json('src/lib/streetKit.json');
const LIFE = json('src/lib/townLife.json');
const PV = json('src/lib/paving.json');
const sp = read('src/gen/streetProps.js');
const block = start => {
 const a = sp.indexOf(start);
 return sp.slice(a, sp.indexOf('\n};', a));
};
const make = [...block('const MAKE = {').matchAll(/^ '?([\w-]+)'?: /gm)].map(m => m[1]);
const spans = [...(sp.match(/const SPANS = \{[^\n]*\};/)?.[0] ?? '').matchAll(/(?:\{ |, )'?([\w-]+)'?(?=: | \})/g)].map(m => m[1]);
const types = Object.keys(CAT.street);
ok(make.length > 0 && spans.length > 0, `streetProps.js: ${make.length} MAKE + ${spans.length} SPANS builders`);
ok(JSON.stringify(types) === JSON.stringify([...make, ...spans]), 'propCatalog street types = MAKE then SPANS builders, in order');
ok(types.every(t => Number.isInteger(CAT.street[t]) && CAT.street[t] >= 1), 'variant counts are integers >= 1');
ok(new Set(CAT.forest).size === CAT.forest.length && CAT.forest.length >= 18, `forest props: ${CAT.forest.length}, unique`);
const asc = (list, at) => list.every((e, k) => at(e) > (k ? at(list[k - 1]) : 0)) && at(list[list.length - 1]) === 1;
ok(asc(KIT.laneClutter, e => e[1]), 'laneClutter thresholds ascend to 1');
ok(asc(KIT.facadeClutter.pick, e => e.below), 'facadeClutter thresholds ascend to 1');
const kinds = new Set(types);
ok([...KIT.laneClutter.map(e => e[0]), ...KIT.facadeClutter.pick.map(e => e.type), ...KIT.doorSide.odds.map(e => e[0]), ...Object.keys(KIT.caps).filter(k => k !== 'side')].every(t => kinds.has(t)), 'street kit types are catalogue types');
ok(KIT.doorSide.odds.reduce((a, e) => a + e[1] * KIT.doorSide.scale, 0) <= 1, 'door-side odds sum <= 1');
ok(KIT.streetNames.names.length === 16, `${KIT.streetNames.names.length} street names (the plaque atlas has 16 rows)`);
/* 'p' (kaupaukR) has no Younger Futhark stave: propmats.js leaves it blank; listed, not failed */
const miss = [...new Set(RUN.words.join('').split('').filter(ch => !(ch in RUN.glyphs)))];
ok(miss.every(ch => ch === 'p'), `${RUN.words.length} rune words spelled with the ${Object.keys(RUN.glyphs).length} glyphs` + (miss.length ? ` (no glyph, drawn blank: ${miss.join(' ')})` : ''));
ok(LIFE.folk.every(f => f.length === 2) && LIFE.tones.length > 0 && LIFE.cars.halfWidth > 0 && LIFE.cars.halfLength > 0, 'townLife: folk, tones, car body');
ok(['cobble', 'setts', 'herringbone', 'fan', 'asphalt', 'pavers', 'granite', 'slush'].every(k => PV.tile[k] > 0) && PV.stone.every(c => c.length === 3), 'paving: tile per kind, rgb stones');
console.log(bad ? `street-kit-check: ${bad} failed` : 'street-kit-check: ok');
process.exit(bad ? 1 : 0);
