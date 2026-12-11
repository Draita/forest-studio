/*
 * atmos-fine-check - the fine atmosphere nodes equal the legacy wrappers they replace, over every built-in preset of src/scenes.js (+ snow / weather / wind variants):
 *   atmosphere.fog + pockets == legacy.fog ; atmosphere.snowfall == legacy.snowfall ; atmosphere.weather == legacy.weather ; atmosphere.windField == the S.wind sliders (and windfn's default wind)
 * and the default graph (migrate.buildWorld) loads without a warning, runs, holds no legacy.* node at all,
 * and upgradeGraph() turns an old save (the legacy wrappers) into that same default world. Also: the wind is f(t) (same t, same value; a gust front moves with t), which is what a path tracer samples.
 *   node tools/graph/atmos-fine-check.mjs      exit 1 on any difference
 */
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { loadNodes, rootDir } from './loadNodes.mjs';

const imp = p => import(pathToFileURL(join(rootDir, p)).href);
const registry = await loadNodes();
const { hashAny } = await imp('src/graph/core/types.js');
const { Evaluator } = await imp('src/graph/core/eval.js');
const G = await imp('src/graph/core/graph.js');
const { buildWorld, buildWorldLegacy, upgradeGraph, WORLD_DEFAULTS: WD } = await imp('src/graph/migrate.js');
const { WIND_DEFAULT, windSig } = await imp('src/graph/lib/windfn.js');
const { SCENES } = await imp('src/scenes.js');

const fails = [];
const fail = m => {
 fails.push(m);
 console.error('FAIL ' + m);
};
const eq = (what, a, b) => hashAny(a) === hashAny(b) || fail(`${what} differs: ${JSON.stringify(a)} vs ${JSON.stringify(b)}`);
const run = (id, i) => registry.get(id).run(i, { seed: 1 });
const sec = (S, k) => ({ ...WD[k], ...(S[k] || {}) });

const cases = Object.entries(SCENES).map(([n, sc]) => ['preset ' + n, sc.s || {}]);
cases.push(['snow + weather', { fog: { on: false, density: 0.04, pockets: 3 }, snowfall: { on: true, count: 12000, size: 0.01, area: 70, streak: 0.4, wind: -20, blow: true, drift: true, gust: 0.9 } }]);
cases.push(['wind', { wind: { sway: 1, strength: 2, dir: -70, gust: 0.8, speed: 15 } }]);

for (const [name, S] of cases) {
 const fo = sec(S, 'fog');
 const sn = sec(S, 'snowfall');
 const w = sec(S, 'wind');
 const g = G.loadGraph(buildWorld(S), registry);
 if (g.warnings.length) fail(`${name}: default graph warnings ${g.warnings.slice(0, 2)}`);
 for (const n of g.graph.nodes) if (n.type.startsWith('legacy.')) fail(`${name}: ${n.type} in the default graph`);
 const r = new Evaluator(g.graph, { reg: registry }).evaluate({ targets: ['fog', 'snowfall', 'weather', 'windField', 'outWind', 'outScene', 'outLod'] });
 if (Object.keys(r.errors).length) {
  fail(`${name}: errors ${JSON.stringify(r.errors)}`);
  continue;
 }
 eq(`${name}: fog`, r.out.get('fog').fog, run('legacy.fog', fo).fog);
 eq(`${name}: snowfall`, r.out.get('snowfall').snow, run('legacy.snowfall', sn).snow);
 eq(`${name}: weather`, r.out.get('weather').feature, run('legacy.weather', { blow: sn.blow, drift: sn.drift, gust: sn.gust }).feature);
 const wf = r.out.get('windField').wind;
 eq(`${name}: output.wind passes the wind through`, r.out.get('outWind').wind, wf);
 eq(`${name}: output.lod is gen/lod.js LODK`, r.out.get('outLod').lod, { k: [1, 0.3, 0.08], err: 0.1, open: false });
 eq(`${name}: output.scene collects the domains`, r.out.get('outScene').domains, ['terrain', 'water', 'sky', 'atmosphere', 'snow', 'trees', 'ground', 'foliage', 'wind']);
 const a = (w.dir * Math.PI) / 180;
 const d = WIND_DEFAULT();
 eq(`${name}: wind`, { ...wf }, { ...d, amp: w.strength, dir: [Math.cos(a), Math.sin(a)], ...(w.freq !== undefined && { freq: w.freq }), ...(w.gust !== undefined && { gust: w.gust }), ...(w.gustFreq !== undefined && { gustFreq: w.gustFreq }), ...(w.speed !== undefined && { scroll: w.speed }) });
 /* the old save of this scene becomes the same world */
 /* (a legacy graph carries no wind: the upgrade gives the default wind node) */
 const { wind: _w, ...S0 } = S;
 const old = JSON.parse(JSON.stringify(buildWorldLegacy(S0)));
 const up = upgradeGraph(old);
 const ug = G.loadGraph(up, registry);
 if (ug.warnings.length) fail(`${name}: upgraded graph warnings ${ug.warnings.slice(0, 2)}`);
 for (const n of up.nodes) if (n.type.startsWith('legacy.')) fail(`${name}: upgraded graph keeps ${n.type}`);
 const now = buildWorld(S0);
 const byId = j => Object.fromEntries(j.nodes.map(n => [n.id, [n.type, n.params]]));
 const key = l => l.from.join('.') + '>' + l.to.join('.');
 eq(`${name}: upgraded nodes`, byId(up), byId(now));
 eq(`${name}: upgraded links`, up.links.map(key).sort(), now.links.map(key).sort());
 eq(`${name}: upgraded exposed`, up.exposed.map(e => e.node + '.' + e.param).sort(), now.exposed.map(e => e.node + '.' + e.param).sort());
}

/* old saves: the removed / moved node types load as their successors, params and links intact */
{
 const j = JSON.parse(JSON.stringify(buildWorld({})));
 const old = [['tree', 'legacy.ezTree'], ['windPlaster', 'ground.windPlaster']];
 for (const [id, type] of old) j.nodes.find(n => n.id === id).type = type;
 const r = G.loadGraph(j, registry);
 if (r.warnings.length) fail(`alias load warnings ${r.warnings.slice(0, 2)}`);
 const t = id => r.graph.nodes.find(n => n.id === id)?.type;
 eq('alias tree', [t('tree'), t('windPlaster')], ['tree.layer', 'atmosphere.windPlaster']);
 eq('alias links', r.graph.links.length, j.links.length);
}

/* the wind is an analytic f(x, z, t): the same time gives the same value, the signal moves with t and a gust front travels with `scroll` m/s */
const wd = { ...WIND_DEFAULT(), amp: 1.3 };
eq('wind f(t) repeatable', windSig(wd, 5, 7, 12.5), windSig(wd, 5, 7, 12.5));
if (windSig(wd, 5, 7, 12.5) === windSig(wd, 5, 7, 12.9)) fail('wind does not change with t');
eq('wind scrolls', windSig(wd, 0, 0, 10), windSig(wd, wd.dir[0] * wd.scroll, wd.dir[1] * wd.scroll, 11));

if (fails.length) {
 console.error(`atmos-fine-check: ${fails.length} failure(s)`);
 process.exit(1);
}
console.log(`atmos-fine-check: ok (${cases.length} cases)`);
