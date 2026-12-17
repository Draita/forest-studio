/*
 * ground-fine-check - the fine ground nodes (ground.floor / trackPlan / wellPlan / frost / windPlaster, wired by migrate.buildWorldFine) give the same outputs as the
 * legacy wrappers (legacy.floor / tracks / wells / frost / windPlaster) they replace: the feature descriptors, legacy.life (amounts) and the wind plaster strengths, compared by content hash over
 *   - every built-in preset of src/scenes.js (nature, fog and snowfall sections)
 *   - stress settings: every toggle off, amounts 0 / 1, nature amount 0 / 0.3 / 1, fog off / dense, wind off
 * It also checks that src/graph/groups/world-fine.json holds exactly those ground nodes (no legacy.floor / tracks / wells / frost / windPlaster left).
 *   node tools/graph/ground-fine-check.mjs      Exit 1 on any difference. Called by tools/graph-check.mjs.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { loadNodes, rootDir } from './loadNodes.mjs';

const imp = p => import(pathToFileURL(join(rootDir, p)).href);
const registry = await loadNodes();
const { hashAny } = await imp('src/graph/core/types.js');
const { Evaluator } = await imp('src/graph/core/eval.js');
const G = await imp('src/graph/core/graph.js');
const { buildWorldLegacy, buildWorldFine } = await imp('src/graph/migrate.js');
const { SCENES } = await imp('src/scenes.js');

const fails = [];
const fail = m => {
 fails.push(m);
 console.error('FAIL ' + m);
};
const NEW = { floor: 'ground.floor', tracks: 'ground.trackPlan', wells: 'ground.wellPlan', frost: 'ground.frost', windPlaster: 'atmosphere.windPlaster' };
const OLD = { floor: 'legacy.floor', tracks: 'legacy.tracks', wells: 'legacy.wells', frost: 'legacy.frost', windPlaster: 'legacy.windPlaster' };
const IDS = ['floor', 'tracks', 'wells', 'frost', 'life', 'windPlaster'];

const cases = Object.entries(SCENES).map(([name, sc]) => ({ name: 'preset ' + name, S: sc.s || {} }));
const nat = o => ({ nature: o });
cases.push({ name: 'defaults', S: {} });
cases.push({ name: 'everything off', S: nat({ floor: false, tracks: false, under: false, plants: false, wind: false, rime: 0 }) });
cases.push({ name: 'amounts 1', S: nat({ trackN: 8, underAmt: 1, plantAmt: 1, windAmt: 1, rime: 1 }) });
cases.push({ name: 'amounts 0', S: nat({ trackN: 0, underAmt: 0, plantAmt: 0, windAmt: 0, rime: 0 }) });
for (const amount of [0, 0.3, 1]) cases.push({ name: 'nature amount ' + amount, S: nat({ amount, reroll: 7 }) });
cases.push({ name: 'wind off', S: nat({ wind: false }) });
cases.push({ name: 'fog off', S: { fog: { on: false, density: 0.05 } } });
cases.push({ name: 'dense fog + rime', S: { fog: { on: true, density: 0.05 }, nature: { rime: 1, windAmt: 1 } } });
cases.push({ name: 'thin fog', S: { fog: { on: true, density: 0.002 } } });

const run = (json, tag) => {
 const { graph, warnings } = G.loadGraph(json, registry);
 if (warnings.length) fail(`${tag}: graph warnings ${warnings.slice(0, 2)}`);
 const r = new Evaluator(graph, { reg: registry }).evaluate({ targets: IDS });
 if (Object.keys(r.errors).length) fail(`${tag}: errors ${JSON.stringify(r.errors)}`);
 return { graph, out: r.out };
};

for (const c of cases) {
 const legacy = run(buildWorldLegacy(c.S), c.name + ' legacy');
 const fine = run(buildWorldFine(c.S), c.name + ' fine');
 for (const id of IDS) {
  const a = legacy.out.get(id);
  const b = fine.out.get(id);
  if (!a || !b) {
   fail(`${c.name}: ${id} has no output (${!a ? 'legacy' : 'fine'})`);
   continue;
  }
  /* the fine nodes may output more than the legacy ones (placement data); every legacy output must be identical */
  const bb = Object.fromEntries(Object.keys(a).map(k => [k, b[k]]));
  if (hashAny(a) !== hashAny(bb)) fail(`${c.name}: ${id} differs: ${JSON.stringify(a).slice(0, 160)} vs ${JSON.stringify(b).slice(0, 160)}`);
 }
 for (const id of Object.keys(NEW)) {
  if (fine.graph.nodes.find(n => n.id === id)?.type !== NEW[id]) fail(`${c.name}: fine ${id} is not ${NEW[id]}`);
  if (legacy.graph.nodes.find(n => n.id === id)?.type !== OLD[id]) fail(`${c.name}: legacy ${id} is not ${OLD[id]}`);
 }
}

/* the saved world-fine.json: ground nodes are the fine ones, with today's default params */
const file = JSON.parse(readFileSync(join(rootDir, 'src/graph/groups/world-fine.json'), 'utf8'));
const gen = buildWorldFine({});
for (const id of Object.keys(NEW)) {
 const f = file.nodes.find(n => n.id === id);
 const g = gen.nodes.find(n => n.id === id);
 if (!f || f.type !== NEW[id]) fail(`world-fine.json: ${id} is ${f?.type}, want ${NEW[id]}`);
 else if (hashAny(f.params) !== hashAny(g.params)) fail(`world-fine.json: ${id} params differ from buildWorldFine`);
}
for (const n of file.nodes) if (Object.values(OLD).includes(n.type)) fail(`world-fine.json: ${n.id} is still ${n.type}`);

console.log(`ground-fine-check: ${cases.length} cases`);
if (fails.length) {
 console.error(`ground-fine-check: ${fails.length} failure(s)`);
 process.exit(1);
}
console.log('ground-fine-check: ok');
process.exit(0);
