/*
 * L5 performance: the whole world graph of every built-in preset and audit scene, evaluated N times (median).
 * Per scene: total build ms, per-node ms (median), triangles (sum of every Geometry output), points / curves (sum of every Points / Curves output), instance budget spent, heap = MB of typed arrays held by the node outputs (each buffer once; deterministic, the process heap itself is too noisy to gate on and is only printed).
 * Baseline: tools/graph/perf-baseline.json (written by --update). Fails on a regression of more than 10% (time, triangles, points, instances, heap).
 * A loaded or slower machine is not a regression: every time is compared with the baseline scaled by a calibration loop (fixed CPU workload, sceneLib.calibrate) run in the same process,
 * and a scene whose calibration moved by more than 25% while it ran is skipped (machine busy). A scene that looks slower is measured again (3x the runs) before it fails.
 * Per-node times only count for nodes that took 30 ms or more in the baseline (smaller ones are timer noise).
 *   node --expose-gc tools/graph/perf-check.mjs [--runs=3] [--update] [--scene=name]      (graph-check starts it; works without --expose-gc, the heap figure is then rougher)
 */
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import v8 from 'node:v8';
import vm from 'node:vm';
import { allScenes, evalScene, calibrate, outputBytes } from './sceneLib.mjs';
import { rootDir } from './loadNodes.mjs';

const arg = (k, d) => (process.argv.find(a => a.startsWith('--' + k + '=')) || '=' + d).split('=')[1];
const update = process.argv.includes('--update');
const RUNS = +arg('runs', update ? 5 : 3);
const only = arg('scene', '');
const FILE = join(rootDir, 'tools/graph/perf-baseline.json');
const LIMIT = 1.1;
const NODE_FLOOR = 30;
const MOVED = 1.25;
let gc = globalThis.gc;
if (!gc) {
 v8.setFlagsFromString('--expose-gc');
 gc = vm.runInNewContext('gc');
}
const mem = () => process.memoryUsage().heapUsed + process.memoryUsage().arrayBuffers; /* typed arrays live outside the JS heap */
const median = a => [...a].sort((x, y) => x - y)[a.length >> 1];
const fails = [];
const fail = m => (fails.push(m), console.error('FAIL ' + m));

function measure(sc, runs) {
 const totals = [];
 const per = {};
 let last;
 gc();
 const heap0 = mem();
 const cal0 = (gc(), calibrate());
 for (let k = 0; k < runs; k++) {
  const e = evalScene(sc, 1);
  totals.push(e.ms);
  for (const [id, ms] of Object.entries(e.r.ms)) (per[id] ||= []).push(ms);
  last = e;
 }
 gc();
 const cal1 = calibrate();
 const heap = (mem() - heap0) / 1048576;
 const nodeMs = Object.fromEntries(
  Object.entries(per)
   .map(([id, a]) => [id, +median(a).toFixed(2)])
   .filter(([, ms]) => ms >= 5)
   .sort((a, b) => b[1] - a[1])
   .slice(0, 12)
 );
 return {
  total: +median(totals).toFixed(1),
  nodeMs,
  tris: last.n.tris,
  points: last.n.points,
  curves: last.n.curves,
  instances: last.r.budget.spent,
  nodes: last.n.nodes,
  heapMB: +(outputBytes(last.r) / 1048576).toFixed(1),
  procMB: +Math.max(0, heap).toFixed(0),
  cal: Math.max(cal0, cal1),
  calSpread: Math.max(cal0, cal1) / Math.min(cal0, cal1)
 };
}

const scenes = allScenes().filter(s => !only || s.name.includes(only));
evalScene(scenes[0], 1); /* warm-up: JIT and module init are not part of any scene's time */
const cal = Math.min(calibrate(), calibrate(), calibrate());
const cur = {};
for (const sc of scenes) cur[sc.name] = measure(sc, RUNS);

if (update) {
 const old = existsSync(FILE) ? JSON.parse(readFileSync(FILE, 'utf8')) : { scenes: {} };
 const out = { note: 'written by tools/graph/perf-check.mjs --update; times in ms on the machine that wrote it, cal = its calibration loop', cal: +cal.toFixed(1), runs: RUNS, scenes: only ? { ...old.scenes } : {} };
 for (const [k, v] of Object.entries(cur)) {
  const { cal: c, calSpread, procMB, ...rest } = v;
  out.scenes[k] = rest;
 }
 writeFileSync(FILE, JSON.stringify(out, null, 1) + '\n');
 console.log(`wrote tools/graph/perf-baseline.json (${Object.keys(cur).length} scenes, calibration ${cal.toFixed(0)} ms)`);
 process.exit(0);
}
if (!existsSync(FILE)) {
 fail('L5: tools/graph/perf-baseline.json missing: run node --expose-gc tools/graph/perf-check.mjs --update');
 process.exit(1);
}
const base = JSON.parse(readFileSync(FILE, 'utf8'));
const pct = (a, b) => ((a / b - 1) * 100).toFixed(0) + '%';
let skipped = 0;
const regressions = (name, c, scale, timing = true) => {
 const b = base.scenes[name];
 const o = [];
 if (timing && c.total > b.total * scale * LIMIT && c.total - b.total * scale > 15) o.push(`total ${b.total} ms -> ${c.total} ms (x${scale.toFixed(2)} machine, ${pct(c.total, b.total * scale)})`);
 for (const [id, ms] of Object.entries(b.nodeMs)) if (timing && ms >= NODE_FLOOR && (c.nodeMs[id] ?? 0) > ms * scale * LIMIT + 5) o.push(`node ${id} ${ms} ms -> ${c.nodeMs[id] ?? '<5'} ms`);
 for (const k of ['tris', 'points', 'instances', 'nodes']) if (c[k] > b[k] * LIMIT + 1) o.push(`${k} ${b[k]} -> ${c[k]} (${pct(c[k], b[k])})`);
 if (c.heapMB > b.heapMB * LIMIT + 0.5) o.push(`heap ${b.heapMB} MB -> ${c.heapMB} MB`);
 return o;
};
console.log(`L5 perf: calibration ${cal.toFixed(0)} ms (baseline ${base.cal} ms, machine x${(cal / base.cal).toFixed(2)}), ${RUNS} runs`);
console.log('scene'.padEnd(26) + 'ms'.padStart(7) + 'base'.padStart(7) + 'tris'.padStart(10) + 'points'.padStart(9) + 'inst'.padStart(8) + 'heapMB'.padStart(8) + 'procMB'.padStart(8));
for (const sc of scenes) {
 const name = sc.name;
 let c = cur[name];
 const b = base.scenes[name];
 if (!b) {
  fail(`L5 ${name}: not in perf-baseline.json (new scene?) run --update`);
  continue;
 }
 let scale = c.cal / base.cal;
 let bad = regressions(name, c, scale);
 if (bad.length && c.calSpread <= MOVED) {
  /* looks slower: measure again with more runs before it counts */
  c = measure(sc, RUNS * 3);
  scale = c.cal / base.cal;
  bad = regressions(name, c, scale);
 }
 console.log(name.padEnd(26) + String(c.total).padStart(7) + String(b.total).padStart(7) + String(c.tris).padStart(10) + String(c.points).padStart(9) + String(c.instances).padStart(8) + String(c.heapMB).padStart(8) + String(c.procMB).padStart(8));
 if (!bad.length) continue;
 if (c.calSpread > MOVED) {
  /* counts are deterministic: they never depend on how busy the machine is */
  const hard = regressions(name, c, scale, false);
  if (hard.length) fail(`L5 ${name}: ${hard.join('; ')}`);
  else {
   skipped++;
   console.log(`  skipped: machine busy while measuring (calibration moved x${c.calSpread.toFixed(2)}): ${bad.join('; ')}`);
  }
 } else fail(`L5 ${name}: ${bad.join('; ')}`);
}
if (skipped) console.warn(`L5: ${skipped} scene(s) skipped because the machine was busy; run again when idle`);
if (fails.length) {
 console.error(`perf-check: ${fails.length} failure(s)`);
 process.exit(1);
}
console.log('perf-check: ok');
process.exit(0);
