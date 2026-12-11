/*
 * world.js - the integration of the world graph into the app (phase 0 exit): the scene is built THROUGH the graph.
 *
 * createWorld(h) -> world     h = main.js hooks (all lazy, called when used):
 *   S, GT, createNoise2D, lakeH, ground (() => env of features/groundEnv.js for the ground placement nodes)   the legacy host (lib/legacyHost.js) and the settings object
 *   terrainCtx() / waterCtx() / atmosCtx() / skyCtx()   the ctx objects of sinks/terrain.js, water.js, atmosphere.js, sky.js
 *   worldOpts()                             optional: { objs: [[kind, p, pos, rotY, scale, name], ...] } of the scene's layers (every pull adds the tree layers and their Pine / Oak groups to the graph)
 *   onChange()                              called after a graph edit through the canvas / lil-gui changed S (main.js rebuilds what the key touches)
 *
 * world.graph()                the persistent graph (S.graph): migrateState(S) for the legacy wrapper nodes, plus whatever nodes / links the user added
 * world.pull(opts)             refresh the legacy wrapper nodes' params from S (opts as migrateState: objs, trees, forest); user nodes stay
 * world.run()                  pull, evaluate (cached by key), returns the evaluator result
 * world.terrain() / sky(part) / atmosphere(which)    run + apply through the sinks
 * world.push(node, param, v)   write one graph param back into S (the S section of SECTION_MAP)
 * world.setGraph(json)         adopt a saved graph (S.graph in saves.js)
 * GT keeps module state (erosion grid, stream cells) that H reads, so the terrain node is forced to run again whenever its params differ from the ones GT.prep last ran with (an undo can hit the cache with a stale GT).
 */
import { loadGraph, nodeOf, linkId } from './core/graph.js';
import { createEvaluator } from './core/eval.js';
import { registry } from './core/registry.js';
import { migrateState, SECTION_MAP } from './migrate.js';
import { setLegacyHost } from './lib/legacyHost.js';
import * as terrainSink from './sinks/terrain.js';
import * as waterSink from './sinks/water.js';
import * as atmosphereSink from './sinks/atmosphere.js';
import * as skySink from './sinks/sky.js';

/* nodes migrate.js owns and may remove again (the forest generator, the template tree, one node per tree layer) */
const OWNED = /^(forest|tree|layer\d+(\..+)?)$/;
const LAYER = /^layer\d+(\.|$)/;
const SUN = { sunElev: 'elev', sunAzim: 'azim', sunIntensity: 'intensity', sunColor: 'color' };

export function createWorld(h) {
 let g = null;
 let ev = null;
 let evG = null;
 let evSeed = null;
 let gtKey = '';
 let opts = {};
 let last = null;
 setLegacyHost({ GT: h.GT, createNoise2D: h.createNoise2D, lakeH: h.lakeH, ground: h.ground });

 const fresh = () => {
  const r = loadGraph(migrateState(h.S, { ...opts, ...h.worldOpts?.() }), registry);
  if (r.warnings.length) console.warn('world graph', r.warnings);
  return r.graph;
 };
 const pull = o => {
  if (o) opts = o;
  const f = fresh();
  if (!g) {
   g = f;
   return g;
  }
  const ids = new Set(f.nodes.map(n => n.id));
  for (const n of f.nodes) {
   const old = nodeOf(g, n.id);
   if (!old) g.nodes.push(n);
   else if (old.type === n.type) old.params = n.params;
  }
  g.nodes = g.nodes.filter(n => !OWNED.test(n.id) || ids.has(n.id));
  const have = new Set(g.nodes.map(n => n.id));
  g.links = g.links.filter(l => have.has(l.from[0]) && have.has(l.to[0]));
  for (const l of f.links) if (!g.links.some(x => linkId(x) === linkId(l))) g.links.push(l);
  for (const e of f.exposed) if (!g.exposed.some(x => x.node === e.node && x.param === e.param)) g.exposed.push(e);
  g.exposed = g.exposed.filter(e => have.has(e.node));
  for (const k of Object.keys(g.groups)) if (/^layer\d+$/.test(k) && !f.groups[k]) delete g.groups[k];
  for (const k of Object.keys(f.groups)) g.groups[k] = f.groups[k];
  for (const e of f.exposed) {
   const x = g.exposed.find(q => q.node === e.node && q.param === e.param);
   if (x) x.label = e.label;
  }
  g.seed = f.seed;
  return g;
 };
 const run = () => {
  pull();
  if (!ev || evG !== g || evSeed !== g.seed) {
   ev = createEvaluator(g, registry, { seed: g.seed });
   evG = g;
   evSeed = g.seed;
  }
  const tk = JSON.stringify(nodeOf(g, 'terrain').params);
  if (tk !== gtKey) ev.markDirty('terrain');
  /* the tree layers (layerN, layerN.*) grow through lib/treeGroups.js, not here: evaluating their geometry on every sky or fog edit would cost seconds in a forest */
  const ids = g.nodes.map(n => n.id).filter(id => !LAYER.test(id));
  const r = ids.length < g.nodes.length ? (ev.result = ev.ev.evaluate({ targets: ids, seed: g.seed })) : ev.run();
  /* only a terrain run that succeeded may count as the one GT.prep saw */
  if (!r.errors.terrain) gtKey = tk;
  const bad = Object.entries(r.errors);
  if (bad.length) console.error('world graph errors', r.errors);
  last = r;
  return r;
 };
 const world = {
  graph: () => pull(),
  pull,
  run,
  last: () => last,
  evaluator: () => ev,
  setGraph(json) {
   g = loadGraph(json, registry).graph;
   ev = null;
   return g;
  },
  terrain() {
   terrainSink.prelude(h.terrainCtx());
   const o = run().out;
   terrainSink.apply(o.get('terrain'), h.terrainCtx());
   waterSink.apply(o.get('water'), h.waterCtx());
   terrainSink.applyStreams(o.get('terrain'), h.terrainCtx());
  },
  sky(part = 'both') {
   skySink.apply(run().out.get('sky'), h.skyCtx(), part);
  },
  atmosphere(which = 'both') {
   const o = run().out;
   const out = {};
   if (which !== 'snow' && o.get('fog')) out.fog = o.get('fog').fog;
   if (which !== 'fog' && o.get('snowfall')) out.snow = o.get('snowfall').snow;
   atmosphereSink.apply(out, h.atmosCtx());
  },
  push(id, k, v) {
   const S = h.S;
   if (id === 'sky' && SUN[k]) S.sun[SUN[k]] = v;
   else if (SECTION_MAP[id]) S[SECTION_MAP[id]][k] = v;
  }
 };
 return world;
}
