/*
 * graph-check - headless World Graph checks, plain Node (no browser, no build needed).
 *   node tools/graph-check.mjs            run everything, exit 1 on any failure
 *   node tools/graph-check.mjs --bless    also (re)write tools/graph/golden.json from the current default graph
 *   node tools/graph-check.mjs --only=field.noise   L2 for one node
 *   node tools/graph-check.mjs --update   --bless plus: rewrite the L1 scene hashes (golden.json `scenes`) and the L5 baseline (perf-baseline.json); only for an intended change of output / speed
 *   skip flags: --no-l10 (edit latency, ~3 s) --no-l1 (scene golden, ~40 s) --no-l4 (migrate round-trip, ~6 s) --no-l5 (perf, ~30 s) --no-l3 (fine-world equivalence)
 * L10 edit latency  per-tick cost of a slider edit (setParam, old snapshot path, evaluate after one change, graph queries) vs tools/graph/edit-baseline.json (tools/graph/edit-perf.mjs)
 * Browser loops (not run here, need a page): L6 render diff (tools/audit/graph-render.js + graph-render-diff.mjs), L7 critique notes (tools/audit/critique.mjs), L9 UI loop (tools/audit/graph-ui.js)
 * L2 node contract   every registered node: default/min/max/zero/random params x 50 seeds, random + empty socket inputs; no throw, no NaN/Infinity,
 *                    declared output types, deterministic (same ctx twice), inputs not mutated, median time inside its cost tier, examples[]
 * L1 golden          default graph x 5 seeds, hash of every node output vs tools/graph/golden.json; worker result == main-thread result; cache behaviour
 * L4 round-trip      save/load hash, every command + undo + redo hash, group/ungroup hash;
 *                    migrateState vs buildWorldLegacy over every preset + the old-format saves in tools/graph/saves (tools/graph/migrate-roundtrip.mjs)
 * L1 scenes          every preset + audit scene x 5 seeds: geometry / instance / field hashes (tools/graph/golden-scenes.mjs, golden.json `scenes`)
 * L5 perf            per-node ms, build ms, triangles, instances, heap vs tools/graph/perf-baseline.json, >10% = fail (tools/graph/perf-check.mjs)
 */
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { Worker } from 'node:worker_threads';
import { loadNodes, rootDir } from './graph/loadNodes.mjs';

const imp = p => import(pathToFileURL(join(rootDir, p)).href);
const registry = await loadNodes();
const { T, hashAny, hashStr, nonFinite } = await imp('src/graph/core/types.js');
const { mul } = await imp('src/lib/util.js');
const { Budget } = await imp('src/graph/core/budget.js');
const { createEvaluator, Evaluator, makeCtx, buildInputs, checkOutputs, outputHashes } = await imp('src/graph/core/eval.js');
const { defaultParams } = await imp('src/graph/core/define.js');
const { WorkerPool } = await imp('src/graph/core/worker.js');
const G = await imp('src/graph/core/graph.js');
const { buildDefaultGraph } = await import('./graph/defaultGraph.mjs');

const args = process.argv.slice(2);
const update = args.includes('--update');
const bless = args.includes('--bless') || update;
const only = (args.find(a => a.startsWith('--only=')) || '').slice(7);
const fails = [];
const fail = m => {
 fails.push(m);
 console.error('FAIL ' + m);
};
const ok = (c, m) => c || fail(m);
const LIMIT = { fast: 5, slow: 200 };
const median = a => [...a].sort((x, y) => x - y)[a.length >> 1] || 0;

/* ---------- L2 ---------- */
function paramSets(def, rng) {
 const sets = [{}];
 const ps = Object.entries(def.params);
 const pick = (p, mode) => {
  if (p.type === 'Number') {
   if (mode === 'min') return p.min;
   if (mode === 'max') return p.max;
   if (mode === 'zero') return p.min <= 0 && p.max >= 0 ? 0 : p.min;
   const v = p.min + rng() * (p.max - p.min);
   return p.int ? Math.round(v) : v;
  }
  if (p.type === 'Enum') return p.options[Math.floor(rng() * p.options.length)];
  if (p.type === 'Bool') return rng() < 0.5;
  if (p.type === 'Color') return '#' + Math.floor(rng() * 0xffffff).toString(16).padStart(6, '0');
  return p.default;
 };
 for (const mode of ['min', 'max', 'zero']) sets.push(Object.fromEntries(ps.map(([k, p]) => [k, pick(p, mode)])));
 for (let s = 0; s < 50; s++) sets.push(Object.fromEntries(ps.map(([k, p]) => [k, pick(p, 'rand')])));
 return sets;
}

function l2(def) {
 const rng = mul(hashStr(def.id));
 const times = [];
 const sets = paramSets(def, rng);
 sets.forEach((set, n) => {
  const params = { ...defaultParams(def), ...set };
  const linked = {};
  for (const [k, t] of Object.entries(def.sockets)) linked[k] = n % 2 ? t.random(rng) : t.default;
  const node = { id: 'n', params };
  const seed = n * 7919 + 1;
  const run = () => {
   const i = buildInputs(def, node, linked);
   const before = hashAny(i);
   const ctx = makeCtx(seed, 'n', new Budget({ total: 1000 }).forNode('n'), def.time ? 1.5 : null, null);
   const t0 = performance.now();
   const out = def.run(i, ctx);
   times.push(performance.now() - t0);
   checkOutputs(def, out);
   ok(hashAny(i) === before, `${def.id}: run() mutated its inputs (case ${n})`);
   const bad = nonFinite(out);
   ok(!bad, `${def.id}: non-finite output at ${bad} (case ${n})`);
   return hashAny(out);
  };
  try {
   const a = run();
   const b = run();
   ok(a === b, `${def.id}: not deterministic (case ${n})`);
  } catch (e) {
   fail(`${def.id}: threw on case ${n} ${JSON.stringify(params).slice(0, 120)}: ${e.message}`);
  }
 });
 for (const [k, ex] of def.examples.entries()) {
  try {
   const node = { id: 'n', params: { ...defaultParams(def), ...(ex.params || {}) } };
   const i = buildInputs(def, node, ex.inputs || {});
   const out = def.run(i, makeCtx(1, 'n', new Budget({ total: 1000 }).forNode('n')));
   checkOutputs(def, out);
   const r = ex.expect ? ex.expect(out) : true;
   ok(r === true, `${def.id}: example ${k} failed: ${r}`);
  } catch (e) {
   fail(`${def.id}: example ${k} threw: ${e.message}`);
  }
 }
 const med = median(times);
 const lim = LIMIT[def.cost];
 if (lim) ok(med < lim, `${def.id}: median ${med.toFixed(2)}ms exceeds ${def.cost} tier (${lim}ms)`);
 return med;
}

console.log(`nodes: ${registry.list().length}`);
ok(registry.list().length > 0, 'registry is empty');
for (const def of registry.list()) {
 if (only && def.id !== only) continue;
 console.log(`L2 ${def.id.padEnd(16)} ${def.cost.padEnd(5)} median ${l2(def).toFixed(2)}ms`);
}

/* ---------- L1 golden + evaluator behaviour ---------- */
const SEEDS = [1, 2, 3, 4, 5];
const golden = {};
const defaultGraph = () => buildDefaultGraph(G, registry);
for (const seed of SEEDS) {
 const ev = new Evaluator(defaultGraph(), { reg: registry, checkPurity: true });
 const r = ev.evaluate({ seed });
 ok(!Object.keys(r.errors).length, `default graph seed ${seed}: errors ${JSON.stringify(r.errors)}`);
 golden[seed] = outputHashes(r);
 const r2 = new Evaluator(defaultGraph(), { reg: registry }).evaluate({ seed });
 ok(JSON.stringify(outputHashes(r2)) === JSON.stringify(golden[seed]), `default graph seed ${seed}: two fresh runs differ`);
}
ok(new Set(SEEDS.map(s => JSON.stringify(golden[s]))).size === SEEDS.length, 'different seeds gave identical output');

{
 /* cache + dirty propagation: second run is all hits; editing a leaf re-runs only it and its downstream */
 const g = defaultGraph();
 const ev = new Evaluator(g, { reg: registry });
 ev.evaluate();
 const again = ev.evaluate();
 ok(again.ran.length === 0 && again.hits.length === 4, `cache: expected 0 ran / 4 hits, got ${again.ran.length}/${again.hits.length}`);
 G.setParam(g, 'detail', 'scale', 9, registry);
 const r = ev.evaluate();
 ok(r.ran.slice().sort().join() === 'detail,sum', `dirty: expected detail,sum to re-run, got ${r.ran}`);
 const r3 = ev.evaluate({ targets: ['shape'] });
 ok(r3.out.has('shape') && !r3.out.has('sum'), 'targets: should evaluate only upstream of shape');
 ev.markDirty('hills');
 ok(ev.evaluate().ran.slice().sort().join() === 'hills,shape,sum', 'markDirty');
 const small = new Evaluator(defaultGraph(), { reg: registry, cacheBytes: 1 });
 small.evaluate();
 ok(small.cacheSize() <= 4, 'LRU: cache grew beyond live set');
 const bad = defaultGraph();
 G.setParam(bad, 'hills', 'res', 0, registry);
 const rb = new Evaluator(bad, { reg: registry }).evaluate();
 ok(!rb.errors.sum || rb.errors.sum.includes('upstream') || !rb.errors.hills, 'error propagation');
}

{
 const ce = createEvaluator(defaultGraph(), registry, { seed: 1 });
 ok(ce.get('sum', 'field').nx === 48 && ce.run('shape').out.size === 2, 'createEvaluator: get/run');
}

{
 /* worker result == main-thread result */
 const spawn = () => new Worker(join(rootDir, 'tools/graph/worker-node.mjs'));
 const pool = new WorkerPool(spawn, 2);
 try {
  const g = defaultGraph();
  const main = outputHashes(new Evaluator(g, { reg: registry }).evaluate({ seed: 3 }));
  const w = await new Evaluator(g, { reg: registry }).evaluateAsync({ seed: 3, pool });
  ok(!Object.keys(w.errors).length, `worker: errors ${JSON.stringify(w.errors)}`);
  ok(JSON.stringify(outputHashes(w)) === JSON.stringify(main), 'worker output differs from main thread');
 } catch (e) {
  fail('worker: ' + e.message);
 } finally {
  pool.terminate();
 }
}

const goldenPath = join(rootDir, 'tools/graph/golden.json');
if (bless) {
 const prev = existsSync(goldenPath) ? JSON.parse(readFileSync(goldenPath, 'utf8')) : {};
 writeFileSync(goldenPath, JSON.stringify({ graph: 'default', seeds: golden, ...(prev.scenes && { scenes: prev.scenes }) }, null, 1) + '\n');
 console.log('blessed tools/graph/golden.json');
} else if (!existsSync(goldenPath)) fail('tools/graph/golden.json missing: run node tools/graph-check.mjs --bless');
else {
 const want = JSON.parse(readFileSync(goldenPath, 'utf8')).seeds;
 for (const s of SEEDS) for (const k of new Set([...Object.keys(golden[s]), ...Object.keys(want[s] || {})])) ok(golden[s][k] === (want[s] || {})[k], `golden: seed ${s} ${k} changed (${(want[s] || {})[k]} -> ${golden[s][k]}); intended? run --bless and commit golden.json`);
}

/* ---------- L4 round-trip ---------- */
{
 const g = defaultGraph();
 G.group(g, 'Hills', ['hills', 'shape'], 'g1', registry);
 G.expose(g, 'shape', 'outMax', 'Height', undefined, registry);
 const hash = G.graphHash(g);
 const text = JSON.stringify(G.saveGraph(g));
 const { graph: g2, warnings } = G.loadGraph(JSON.parse(text), registry);
 ok(!warnings.length, 'load warnings: ' + warnings);
 ok(G.graphHash(g2) === hash, 'save/load: graph hash differs');
 const e1 = JSON.stringify(outputHashes(new Evaluator(g, { reg: registry }).evaluate()));
 ok(e1 === JSON.stringify(outputHashes(new Evaluator(g2, { reg: registry }).evaluate())), 'save/load: evaluation differs');
 /* old node version migrates */
 const old = JSON.parse(text);
 old.nodes.find(n => n.id === 'sum').v = 0;
 ok(G.loadGraph(old, registry).graph.nodes.find(n => n.id === 'sum').v === 1, 'node version not migrated');

 const steps = {
  add: g => G.add(g, 'field.math', { id: 'extra', params: { op: 'max' } }, registry),
  remove: g => G.remove(g, 'shape', registry),
  removeGrouped: g => G.remove(g, 'hills', registry),
  linkReplace: g => G.link(g, 'detail', 'field', 'shape', 'field', registry),
  link: g => G.link(g, 'hills', 'field', 'sum', 'b', registry),
  unlink: g => G.unlink(g, 'sum', 'b', registry),
  setParam: g => G.setParam(g, 'sum', 'op', 'mul', registry),
  setParamObj: g => G.setParam(g, 'shape', 'curve', { pts: [[0, 0], [1, 0.5]] }, registry),
  group: g => G.group(g, 'All', ['sum', 'detail'], 'g2', registry),
  ungroup: g => G.ungroup(g, 'g1', registry),
  expose: g => G.expose(g, 'sum', 'k', 'K', undefined, registry),
  unexpose: g => G.expose(g, 'shape', 'outMax', null, undefined, registry),
  batch: g => G.exec(g, { op: 'batch', cmds: [{ op: 'setParam', id: 'sum', name: 'k', value: 2 }, { op: 'remove', id: 'detail' }] }, registry)
 };
 for (const [name, step] of Object.entries(steps)) {
  try {
   const t = G.loadGraph(G.saveGraph(g), registry).graph;
   const h0 = G.graphHash(t);
   const inv = step(t);
   const h1 = G.graphHash(t);
   const redo = G.exec(t, inv, registry);
   ok(G.graphHash(t) === h0, `undo ${name}: hash differs from before`);
   G.exec(t, redo, registry);
   ok(G.graphHash(t) === h1, `redo ${name}: hash differs from after`);
   ok(name === 'ungroup' || name === 'group' || h0 !== h1 || name === 'linkReplace', `${name}: command changed nothing`);
  } catch (e) {
   fail(`command ${name}: ${e.message}`);
  }
 }
 /* group then ungroup == original */
 const t = G.loadGraph(G.saveGraph(g), registry).graph;
 const h0 = G.graphHash(t);
 G.group(t, 'X', ['sum'], 'gx', registry);
 G.ungroup(t, 'gx', registry);
 ok(G.graphHash(t) === h0, 'group then ungroup: hash differs');
 /* rejects */
 for (const [name, f] of Object.entries({
  cycle: t => G.link(t, 'sum', 'field', 'shape', 'field', registry),
  type: t => G.link(t, 'hills', 'field', 'sum', 'op', registry),
  unknownParam: t => G.setParam(t, 'sum', 'nope', 1, registry)
 })) {
  let threw = false;
  try {
   f(G.loadGraph(G.saveGraph(g), registry).graph);
  } catch {
   threw = true;
  }
  ok(threw, `invalid command accepted: ${name}`);
 }
}

/* ---------- L8 wind ---------- */
await (await import('./graph/wind-check.mjs')).windCheck(ok, fail);
/* ---------- L3 tree equivalence (Pine / Oak groups vs legacy treeGeo) ---------- */
/*
 * Legacy numbers (tools/graph/legacyTrees.json) were measured in the browser: src/gen/trees.js needs three.js (CDN importmap), it cannot load in Node. Measure again with tools/graph/legacyTrees.html.
 * The graph uses a per-node rng, so streams cannot match the legacy ones: compared are means over 24 seeds. Seed-to-seed spread of the legacy trees alone is +-50% of the triangle count.
 */
if (!only) {
 const { pine, oak } = await import('./graph/treeGroups.mjs');
 const { measure } = await import('./graph/treeStats.mjs');
 const presets = JSON.parse(readFileSync(join(rootDir, 'tools/graph/treePresets.json'), 'utf8'));
 const legacy = JSON.parse(readFileSync(join(rootDir, 'tools/graph/legacyTrees.json'), 'utf8'));
 const TOL = { tris: 0.07, width: 0.05, top: 0.08 };
 for (const [key, p] of Object.entries(presets)) {
  const [kind, size] = key.split('-');
  const L = legacy[kind][size[0].toUpperCase() + size.slice(1)];
  const m = measure((kind === 'pine' ? pine : oak)(p.params), Array.from({ length: 24 }, (_, i) => i + 1)).mean;
  const tris = m.bark + m.needles + m.leaves;
  const dev = { tris: tris / L.tris - 1, width: m.width / L.width - 1, top: m.top / L.top - 1 };
  console.log(`L3 ${key.padEnd(12)} tris ${(dev.tris * 100).toFixed(1)}%  width ${(dev.width * 100).toFixed(1)}%  top ${(dev.top * 100).toFixed(1)}%  ${m.ms.toFixed(0)}ms/tree`);
  for (const k of Object.keys(TOL)) ok(Math.abs(dev[k]) <= TOL[k], `L3 ${key}: ${k} deviates ${(dev[k] * 100).toFixed(1)}% from legacy (limit ${TOL[k] * 100}%)`);
 }
}

/* ---------- live tree layers grown from their Pine / Oak group ---------- */
if (!only) (await import('./graph/tree-group-check.mjs')).treeGroupCheck(ok);

/* ---------- tree groups load and evaluate ---------- */
if (!only) {
 const { readdirSync } = await import('node:fs');
 const dir = join(rootDir, 'src/graph/groups');
 for (const f of readdirSync(dir).filter(x => x.endsWith('.json'))) {
  const { graph, warnings } = G.loadGraph(JSON.parse(readFileSync(join(dir, f), 'utf8')), registry);
  ok(!warnings.length, `groups/${f}: load warnings ${warnings}`);
  const r = new Evaluator(graph, { reg: registry }).evaluate({ seed: 3 });
  ok(!Object.keys(r.errors || {}).length, `groups/${f}: ${JSON.stringify(r.errors)}`);
  const o = r.out.get('out');
  /* a house group's out is a BuildingSpec (lib/houseGroups.js), a tree group's a geometry */
  if (o?.spec) ok(o.spec.footprint.length >= 3 && o.spec.floors.length > 0, `groups/${f}: empty house`);
  else if (o) ok(o.geometry.index.length > 0, `groups/${f}: empty geometry`);
 }
 /* exit demo: the drawn profile with a 20-50 deg mask lifts only branches heading inside it */
 const { graph: dg } = G.loadGraph(JSON.parse(readFileSync(join(dir, 'branch-profile.json'), 'utf8')), registry);
 const lifted = (amount, seed) => {
  G.setParam(dg, 'profile', 'amount', amount, registry);
  const c = new Evaluator(dg, { reg: registry }).evaluate({ seed }).out.get('profile').curves;
  return Array.from(c.P.subarray(0, c.P.length));
 };
 let moved = 0;
 let all = 0;
 for (let seed = 1; seed <= 6; seed++) {
  const a = lifted(0, seed);
  const b = lifted(0.5, seed);
  all += a.length / 3;
  for (let k = 0; k < a.length; k += 3) if (Math.abs(a[k + 1] - b[k + 1]) > 1e-4) moved++;
 }
 ok(moved > 0 && moved < all, `branch profile demo: ${moved} of ${all} points moved over 6 seeds (want some, not all)`);
}

/* L3: the fine world graph equals the legacy wrapper nodes (own process: it registers a module hook for gen/terrain.js); skip with --no-l3 */
if (!process.argv.includes('--no-l3') && !process.argv.some(a => a.startsWith('--only'))) {
 const { spawnSync } = await import('node:child_process');
 const r = spawnSync(process.execPath, [join(rootDir, 'tools/graph/world-fine-check.mjs')], { stdio: 'inherit' });
 ok(r.status === 0, 'world-fine-check failed');
 const g = spawnSync(process.execPath, [join(rootDir, 'tools/graph/ground-fine-check.mjs')], { stdio: 'inherit' });
 ok(g.status === 0, 'ground-fine-check failed');
 const f = spawnSync(process.execPath, [join(rootDir, 'tools/graph/ground-floor-check.mjs')], { stdio: 'inherit' });
 ok(f.status === 0, 'ground-floor-check failed');
 const fr = spawnSync(process.execPath, [join(rootDir, 'tools/graph/ground-frost-check.mjs')], { stdio: 'inherit' });
 ok(fr.status === 0, 'ground-frost-check failed');
  const fo = spawnSync(process.execPath, [join(rootDir, 'tools/graph/foliage-fine-check.mjs')], { stdio: 'inherit' });
  ok(fo.status === 0, 'foliage-fine-check failed');
  const ti = spawnSync(process.execPath, [join(rootDir, 'tools/graph/tiles-check.mjs')], { stdio: 'inherit' });
  ok(ti.status === 0, 'tiles-check failed');
}

/* the default world is the fine graph: its atmosphere nodes equal the legacy wrappers over every preset, no legacy.* node besides the ones still being replaced, old saves upgrade to it */
if (!process.argv.some(a => a.startsWith('--only'))) {
 const { spawnSync } = await import('node:child_process');
 const r = spawnSync(process.execPath, [join(rootDir, 'tools/graph/atmos-fine-check.mjs')], { stdio: 'inherit' });
 ok(r.status === 0, 'atmos-fine-check failed');
}

/* ---------- L1 scene golden, L4 migrate round-trip, L5 perf (own steps, each can be skipped) ---------- */
if (!args.some(a => a.startsWith('--only'))) {
 const { spawnSync } = await import('node:child_process');
 const node = (flags, file, ...rest) => spawnSync(process.execPath, [...flags, join(rootDir, file), ...rest], { stdio: 'inherit' });
 if (!args.includes('--no-l1')) {
  const g = await import('./graph/golden-scenes.mjs');
  const r = g.sceneGolden({ fail, update });
  if (update) {
   const prev = JSON.parse(readFileSync(goldenPath, 'utf8'));
   writeFileSync(goldenPath, JSON.stringify({ ...prev, scenes: r.got }, null, 1) + '\n');
   console.log('blessed tools/graph/golden.json scenes');
  }
 }
 if (!args.includes('--no-l4')) ok(node([], 'tools/graph/migrate-roundtrip.mjs').status === 0, 'migrate-roundtrip (L4) failed');
 if (!args.includes('--no-l5')) ok(node(['--expose-gc'], 'tools/graph/perf-check.mjs', ...(update ? ['--update'] : [])).status === 0, 'perf-check (L5) failed');
 if (!args.includes('--no-l10')) ok(node([], 'tools/graph/edit-perf.mjs', ...(update ? ['--update'] : [])).status === 0, 'edit-perf (L10) failed');
}

if (fails.length) {
 console.error(`graph-check: ${fails.length} failure(s)`);
 process.exit(1);
}
console.log('graph-check: ok');
process.exit(0);
