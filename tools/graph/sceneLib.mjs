/*
 * sceneLib - shared by the scene-level graph loops (L1 golden, L4 round-trip, L5 perf).
 *   allScenes()            every built-in preset of src/scenes.js + every audit scene of tools/audit/scenes.js: [{ name, S, objs }]
 *   buildGraph(sc, o)      the world graph of a scene as a loaded graph (migrate.buildWorld; o = buildWorld opts, e.g. { fine: false })
 *   evalScene(reg, sc, seed) evaluate the whole world graph: { r (Evaluator result), cat (hash per category), n (counts), ms (total evaluate ms) }
 * Categories (by the output socket's type): geometry (Geometry), instances (Points, Curves, Polygons), fields (Field, Mask tiles), other (everything else: assets, env, wind, volumes ...).
 * Cities / towns / buildings are out of scope: buildWorld only turns tree objects into nodes, other scene objects are not in the graph.
 */
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { loadNodes, rootDir } from './loadNodes.mjs';

export const imp = p => import(pathToFileURL(join(rootDir, p)).href);
export const registry = await loadNodes();
const { hashAny, hashStr } = await imp('src/graph/core/types.js');
const { Evaluator } = await imp('src/graph/core/eval.js');
const G = await imp('src/graph/core/graph.js');
const { buildWorld } = await imp('src/graph/migrate.js');
const { SCENES } = await imp('src/scenes.js');
const { PARTS } = await imp('tools/audit/scenes.js');
export { Evaluator, G, hashAny, hashStr, buildWorld };

export const SEEDS = [1, 2, 3, 4, 5];
const CAT = { Geometry: 'geometry', Points: 'instances', Curves: 'instances', Polygons: 'instances', Field: 'fields', Mask: 'fields' };

export function allScenes() {
 const out = Object.entries(SCENES).map(([name, sc]) => ({ name: 'preset:' + name, S: sc.s || {}, objs: sc.objs || [] }));
 for (const [name, p] of Object.entries(PARTS)) {
  const sc = p.preset ? SCENES[p.preset] : p;
  out.push({ name: 'audit:' + name, S: (p.preset ? sc.s : p.s) || {}, objs: (p.preset ? sc.objs : p.objs) || [] });
 }
 return out;
}

export function buildGraph(sc, opts = {}) {
 const { graph, warnings } = G.loadGraph(buildWorld(sc.S, { objs: sc.objs, ...opts }), registry);
 return { graph, warnings };
}

const sum = (a, f) => a.reduce((s, x) => s + f(x), 0);
const tris = g => (g.index?.length ? g.index.length / 3 : (g.position?.length || 0) / 9);

/* hash + counts of every output of one result, by category */
export function categorise(r, g) {
 const parts = { geometry: [], instances: [], fields: [], other: [] };
 const n = { tris: 0, points: 0, curves: 0, nodes: r.out.size };
 for (const [id, outs] of [...r.out].sort((a, b) => (a[0] < b[0] ? -1 : 1))) {
  const def = registry.get(G.nodeOf(g, id).type);
  for (const k of Object.keys(outs).sort()) {
   const t = def.outs[k]?.id;
   const v = outs[k];
   parts[CAT[t] || 'other'].push(id + '.' + k + ':' + hashAny(v));
   if (t === 'Geometry') n.tris += tris(v);
   else if (t === 'Points') n.points += v.n || 0;
   else if (t === 'Curves') n.curves += v.count || 0;
  }
 }
 const cat = Object.fromEntries(Object.entries(parts).map(([k, a]) => [k, hashAny(a)]));
 return { cat, n };
}

export function evalScene(sc, seed, opts = {}) {
 const { graph, warnings } = buildGraph(sc, opts);
 const ev = new Evaluator(graph, { reg: registry });
 const t0 = performance.now();
 const r = ev.evaluate({ seed });
 const ms = performance.now() - t0;
 return { graph, warnings, r, ms, ...categorise(r, graph) };
}

/* a fixed CPU workload (typed-array maths + hashing); its time scales with how fast / loaded this machine is right now */
export function calibrate() {
 const best = [];
 for (let k = 0; k < 3; k++) {
  const a = new Float64Array(1 << 16);
  const t0 = performance.now();
  let s = 0;
  for (let it = 0; it < 40; it++) {
   for (let i = 0; i < a.length; i++) {
    a[i] = Math.sin(i * 0.001 + it) * Math.sqrt(i + 1) + (a[(i * 7) & 65535] || 0) * 0.5;
    s += a[i];
   }
  }
  best.push(performance.now() - t0 + (s === 12345.6789 ? 1 : 0));
 }
 return Math.min(...best);
}

/* bytes held by every typed array reachable from the outputs of a result (each buffer once): a deterministic stand-in for the scene's memory */
export function outputBytes(r) {
 const seen = new Set();
 let bytes = 0;
 const walk = (v, d) => {
  if (!v || typeof v !== 'object' || d > 8 || seen.has(v)) return;
  seen.add(v);
  if (ArrayBuffer.isView(v)) {
   if (!seen.has(v.buffer)) (seen.add(v.buffer), (bytes += v.buffer.byteLength));
   return;
  }
  for (const x of v instanceof Map ? v.values() : Object.values(v)) walk(x, d + 1);
 };
 for (const outs of r.out.values()) walk(outs, 0);
 return bytes;
}
