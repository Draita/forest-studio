/*
 * L10 edit latency: what one slider tick costs on the headless side of the World Graph editor (the browser half is the performance marks in ui/wire.js, read by tools/audit/graph-ui.js).
 * Per scene (the 3 biggest graphs): median ms of
 *   setParam    graph.exec(setParam) on a wrapper param (the store.run core of every tick)
 *   oldTick     what a tick used to cost on top of that: snapshot of every node's params + structure stringify (the old wire.onEdit); kept as the yardstick
 *   evalOne     evaluate() after changing one fog / sky / terrain param (everything else is a cache hit)
 *   evalIdle    evaluate() with nothing changed (all hits: the fixed cost of every run)
 *   queries     nodeOf + downstream + topoOrder + inLinks for every node (what the UI and evaluator ask per run)
 * Gates (machine-calibrated like L5, sceneLib.calibrate): setParam <= 0.2 ms, setParam * 100 <= oldTick (headless graphs are small; the browser sculpt strings make the real ratio far larger), queries and evaluate against tools/graph/edit-baseline.json (>25% + 0.3 ms = fail).
 *   node tools/graph/edit-perf.mjs [--update]
 */
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { allScenes, buildGraph, registry, Evaluator, G, calibrate } from './sceneLib.mjs';
import { rootDir } from './loadNodes.mjs';

const update = process.argv.includes('--update');
const FILE = join(rootDir, 'tools/graph/edit-baseline.json');
const median = a => [...a].sort((x, y) => x - y)[a.length >> 1];
const time = (n, f) => {
 const t = [];
 for (let i = 0; i < n; i++) {
  const t0 = performance.now();
  f(i);
  t.push(performance.now() - t0);
 }
 return +median(t).toFixed(4);
};
const fails = [];
const fail = m => (fails.push(m), console.error('FAIL ' + m));

/* the old wire.onEdit work per tick */
const oldTick = g => {
 const snap = new Map(g.nodes.map(n => [n.id, JSON.stringify(n.params)]));
 const s = JSON.stringify([g.nodes.map(n => [n.id, n.type, n.group]), g.links, Object.values(g.groups).map(x => [x.id, x.name, x.parent])]);
 return snap.size + s.length;
};
const pick = g => {
 for (const id of ['fog', 'sky', 'terrain']) {
  const n = G.nodeOf(g, id);
  const k = n && Object.keys(n.params).find(k => typeof n.params[k] === 'number');
  if (k) return { id, k, v: n.params[k] };
 }
 return null;
};

const scenes = allScenes()
 .map(sc => ({ sc, g: buildGraph(sc).graph }))
 .sort((a, b) => b.g.nodes.length - a.g.nodes.length)
 .slice(0, 3);
const cal = Math.min(calibrate(), calibrate(), calibrate());
const cur = {};
for (const { sc, g } of scenes) {
 const p = pick(g);
 if (!p) continue;
 const ev = new Evaluator(g, { reg: registry });
 ev.evaluate({ seed: 1 });
 const m = {};
 m.setParam = time(200, i => G.exec(g, { op: 'setParam', id: p.id, name: p.k, value: p.v + (i & 1) * 1e-6 }, registry));
 m.oldTick = time(20, () => oldTick(g));
 m.evalIdle = time(5, () => ev.evaluate({ seed: 1 }));
 m.evalOne = time(5, i => {
  G.exec(g, { op: 'setParam', id: p.id, name: p.k, value: p.v + (i + 1) * 1e-3 }, registry);
  ev.evaluate({ seed: 1 });
 });
 m.queries = time(5, () => {
  for (const n of g.nodes) (G.nodeOf(g, n.id), G.downstream(g, n.id), G.inLinks(g, n.id));
  G.topoOrder(g);
 });
 m.nodes = g.nodes.length;
 cur[sc.name] = m;
 console.log(sc.name.padEnd(26) + Object.entries(m).map(([k, v]) => `${k} ${v}`).join('  '));
 if (m.setParam > 0.2) fail(`L10 ${sc.name}: setParam ${m.setParam} ms > 0.2`);
 if (m.setParam * 100 > m.oldTick) fail(`L10 ${sc.name}: setParam ${m.setParam} ms is more than 1/100 of the old tick (${m.oldTick} ms)`);
}
if (update) {
 writeFileSync(FILE, JSON.stringify({ note: 'written by tools/graph/edit-perf.mjs --update; ms, cal = calibration loop of the writing machine', cal: +cal.toFixed(1), scenes: cur }, null, 1) + '\n');
 console.log('wrote tools/graph/edit-baseline.json');
} else if (!existsSync(FILE)) fail('L10: tools/graph/edit-baseline.json missing: run node tools/graph/edit-perf.mjs --update');
else {
 const base = JSON.parse(readFileSync(FILE, 'utf8'));
 const scale = cal / base.cal;
 console.log(`L10 edit-perf: machine x${scale.toFixed(2)} vs baseline`);
 for (const [name, m] of Object.entries(cur)) {
  const b = base.scenes[name];
  if (!b) {
   fail(`L10 ${name}: not in edit-baseline.json: run --update`);
   continue;
  }
  for (const k of ['evalIdle', 'evalOne', 'queries']) if (m[k] > b[k] * scale * 1.25 + 0.3) fail(`L10 ${name}: ${k} ${b[k]} -> ${m[k]} ms (x${scale.toFixed(2)} machine)`);
 }
}
if (fails.length) {
 console.error(`edit-perf: ${fails.length} failure(s)`);
 process.exit(1);
}
console.log('edit-perf: ok');
