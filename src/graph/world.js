/*
 * world.js - the integration of the world graph into the app (phase 0 exit): the scene is built THROUGH the graph.
 *
 * createWorld(h) -> world     h = main.js hooks (all lazy, called when used):
 *   S, GT, createNoise2D, lakeH, ground (() => env of features/groundEnv.js for the ground placement nodes)   the legacy host (lib/legacyHost.js) and the settings object
 *   terrainCtx() / waterCtx() / atmosCtx() / skyCtx()   the ctx objects of sinks/terrain.js, water.js, atmosphere.js, sky.js
 *   worldOpts()                             optional: { objs: [[kind, p, pos, rotY, scale, name], ...] } of the scene's layers (every pull adds the tree layers and their Pine / Oak groups to the graph)
 *   spawnWorker()                           optional: () => Worker of core/worker.js (core/spawn.js). world.runAsync() / warm() then run the pure 'slow' nodes off-thread; without it, or when the worker fails, they run here
 *   onChange()                              called after a graph edit through the canvas / lil-gui changed S (main.js rebuilds what the key touches)
 *
 * world.graph()                the persistent graph (S.graph): migrateState(S) for the legacy wrapper nodes, plus whatever nodes / links the user added
 * world.pull(opts)             refresh the legacy wrapper nodes' params from S (opts as migrateState: objs, trees, forest); user nodes stay
 * world.pin(fn)               run fn with pull() skipped (the graph is the source: a flush of plain param edits)
 * world.run()                  pull, evaluate (cached by key), returns the evaluator result
 * world.terrain() / sky(part) / atmosphere(which)    run + apply through the sinks
 * world.push(node, param, v)   write one graph param back into S (the S section of SECTION_MAP)
 * world.setGraph(json)         adopt a saved graph (S.graph in saves.js); an old save with the legacy terrain / water / fog / sky / snowfall / weather wrappers becomes the fine graph (migrate.js upgradeGraph)
 * world.wind()                 the atmosphere.windField output of the last run (T.Wind) or null; main.js feeds it to the tree sway shader (sinks/windsway.js setWind)
 * GT keeps module state (erosion grid, stream cells) that H reads, so the terrain node is forced to run again whenever its params differ from the ones GT.prep last ran with (an undo can hit the cache with a stale GT).
 */
import { loadGraph, nodeOf, linkId, upstream } from './core/graph.js';
import { createEvaluator } from './core/eval.js';
import { WorkerPool } from './core/worker.js';
import { registry } from './core/registry.js';
import { migrateState, upgradeGraph, SECTION_MAP, WIND_KEYS } from './migrate.js';
import { makeTerrain, decodeSculpt, terrainSettings } from './lib/terrainH.js';
import { mul } from '../lib/util.js';
import { setLegacyHost } from './lib/legacyHost.js';
import { MF } from '../macro/field.js';
import * as terrainSink from './sinks/terrain.js';
import * as waterSink from './sinks/water.js';
import * as atmosphereSink from './sinks/atmosphere.js';
import * as skySink from './sinks/sky.js';
import * as groundSink from './sinks/ground.js';
import * as foliageSink from './sinks/foliage.js';
import * as outputSink from './sinks/output.js';

/* nodes migrate.js owns and may remove again (the forest generator, the template tree, one node per tree layer) */
const OWNED = /^(forest|tree|(layer|house)\d+(\..+)?|plant(Pts|Fit|Keep)|(grass|fern|bramble|spruce|seedling)(Asset|Kind|Inst))$/;
const LAYER = /^(layer|house)\d+(\.|$)/;
const SUN = { sunElev: 'elev', sunAzim: 'azim', sunIntensity: 'intensity', sunColor: 'color' };

export function createWorld(h) {
 let g = null;
 let ev = null;
 let evG = null;
 let evSeed = null;
 let gtKey = null;
 let kept = null;
 let pinRes = null; /* the result of the first run() inside a pin(): the later sinks of that flush reuse it instead of walking the graph again */
 const sameParams = (a, b) => {
  if (!a || !b) return a === b;
  const ka = Object.keys(a);
  return ka.length === Object.keys(b).length && ka.every(k => a[k] === b[k] || (a[k] && typeof a[k] === 'object' && JSON.stringify(a[k]) === JSON.stringify(b[k])));
 };
 let opts = {};
 let last = null;
 setLegacyHost({ GT: h.GT, createNoise2D: h.createNoise2D, lakeH: h.lakeH, ground: h.ground, plantEnv: h.plantEnv, stands: h.stands });

 const fresh = () => {
  const r = loadGraph(migrateState(h.S, { ...opts, ...h.worldOpts?.(), mver: MF.M ? MF.ver : 0 }), registry);
  if (r.warnings.length) console.warn('world graph', r.warnings);
  return r.graph;
 };
 let pinned = 0;
 /* what pull() reads of S, flat: a pull whose inputs equal the last merged ones would rebuild the same graph, so it is skipped (compared by value: S is written from hundreds of places, no revision counter to miss one) */
 const SECS = ['terrain', 'sky', 'sun', 'fog', 'snowfall', 'wind', 'nature'];
 const fpOf = () => {
  const a = [];
  for (const k of SECS) {
   const s = h.S[k] || {};
   for (const x in s) a.push(x, s[x] !== null && typeof s[x] === 'object' ? JSON.stringify(s[x]) : s[x]);
   a.push('|');
  }
  a.push(JSON.stringify(h.worldOpts?.() ?? null), MF.M ? MF.ver : 0);
  return a;
 };
 let fp = null;
 let rev = 0;
 const pull = o => {
  let nf = null;
  if (o) ((opts = o), (fp = null));
  else if (g) {
   if (pinned) return g;
   nf = fpOf();
   if (fp && fp.length === nf.length && fp.every((v, i) => v === nf[i])) return g;
  }
  rev++;
  nf ||= fpOf();
  const f = fresh();
  fp = nf;
  if (!g) {
   g = f;
   return g;
  }
  const ids = new Set(f.nodes.map(n => n.id));
  for (const n of f.nodes) {
   const old = nodeOf(g, n.id);
   if (!old) g.nodes.push(n);
   /* an owned node that changed type (a drawn house's fp: building.footprint -> building.drawnFootprint) is replaced whole */
   else if (old.type !== n.type && OWNED.test(n.id)) Object.assign(old, n);
   else if (old.type === n.type) old.params = n.id === 'windField' || n.id === 'outLod' ? { ...old.params, ...n.params } : n.params; /* the wind node also holds the region / shelter the S.wind slider set does not */
  }
  g.nodes = g.nodes.filter(n => !OWNED.test(n.id) || ids.has(n.id));
  const have = new Set(g.nodes.map(n => n.id));
  g.links = g.links.filter(l => have.has(l.from[0]) && have.has(l.to[0]));
  for (const l of f.links) if (!g.links.some(x => linkId(x) === linkId(l))) g.links.push(l);
  for (const e of f.exposed) if (!g.exposed.some(x => x.node === e.node && x.param === e.param)) g.exposed.push(e);
  g.exposed = g.exposed.filter(e => have.has(e.node));
  /* the order loadGraph and the graph commands keep: a merged layer otherwise sits at the end, and the graph a history restore loads (sorted) hashes differently from the live one */
  const by = k => (a, b) => (k(a) < k(b) ? -1 : k(a) > k(b) ? 1 : 0);
  g.nodes.sort(by(n => n.id)), g.links.sort(by(linkId)), g.exposed.sort(by(e => `${e.node}.${e.param}`));
  for (const k of Object.keys(g.groups)) if (/^(layer|house)\d+$/.test(k) && !f.groups[k]) delete g.groups[k];
  for (const k of Object.keys(f.groups)) g.groups[k] = f.groups[k];
  for (const e of f.exposed) {
   const x = g.exposed.find(q => q.node === e.node && q.param === e.param);
   if (x) x.label = e.label;
  }
  g.seed = f.seed;
  return g;
 };
 const prep = force => {
  pull();
  if (!ev || evG !== g || evSeed !== g.seed) {
   ev = createEvaluator(g, registry, { seed: g.seed });
   if (kept) ((ev.ev.cache = kept.cache), (ev.ev.bytes = kept.bytes), (kept = null));
   evG = g;
   evSeed = g.seed;
  }
  /* the terrain node's params as GT.prep last saw them: compared by value, shallow (the sculpt string compares by ===) */
  const tk = nodeOf(g, 'terrain').params;
  if (force && !sameParams(tk, gtKey)) ev.markDirty('terrain'), (pinRes = null);
  /* the tree layers (layerN, layerN.*) grow through lib/treeGroups.js, not here: evaluating their geometry on every sky or fog edit would cost seconds in a forest */
  const ids = g.nodes.map(n => n.id).filter(id => !LAYER.test(id));
  return { tk, ids: ids.length < g.nodes.length ? ids : null };
 };
 const done = (r, tk) => {
  /* only a terrain run that succeeded may count as the one GT.prep saw */
  if (!r.errors.terrain && !sameParams(tk, gtKey)) gtKey = structuredClone(tk);
  if (Object.keys(r.errors).length) console.error('world graph errors', r.errors);
  last = r;
  return r;
 };
 const run = () => {
  if (pinned && pinRes) return pinRes;
  const { tk, ids } = prep(true);
  const r = done(ids ? (ev.result = ev.ev.evaluate({ targets: ids, seed: g.seed })) : ev.run(), tk);
  if (pinned) pinRes = r;
  return r;
 };
 /* the worker pool of the pure 'slow' nodes, made on first use; null when there is no spawn hook or the worker failed (evaluateAsync then runs everything here) */
 let pool;
 const getPool = () => {
  if (pool === undefined) {
   pool = null;
   try {
    if (h.spawnWorker && typeof Worker !== 'undefined') pool = new WorkerPool(h.spawnWorker, Math.max(1, Math.min(2, (navigator.hardwareConcurrency || 2) - 1)));
   } catch (e) {
    console.warn('world graph: no worker, running on the main thread', e);
   }
  }
  return pool && !pool.broken ? pool : null;
 };
 /* like run(), the 'slow' pure nodes off the main thread. Results land in the evaluator cache, so the next sync run() is all hits */
 const runAsync = async () => {
  /* no markDirty / gtKey here: GT.prep only runs on the main thread, the sync run still has to see the terrain as changed */
  const { ids } = prep(false);
  return ev.ev.evaluateAsync({ targets: ids || undefined, seed: g.seed, pool: getPool() });
 };
 const prepGT = () => {
  const Ts = { ...terrainSettings(h.S.terrain), macro: !!MF.M };
  const noise = h.createNoise2D(mul(Ts.seed * 7919));
  h.GT.prep(Ts, noise, makeTerrain(Ts, { noise, SC: decodeSculpt(Ts.sculpt), GT: h.GT, lakeH: h.lakeH }).Hu);
 };
 const world = {
  graph: () => pull(),
  pull,
  /* fn runs with pull() returning the live graph as is (a flush of plain param edits: S already holds them, see ui/wire.js) */
  pin(fn) {
   pinned++;
   try {
    return fn();
   } finally {
    if (!--pinned) pinRes = null;
   }
  },
  run,
  runAsync,
  /* fill the cache off-thread (the scheduler's slow tier calls this after an edit): only the pure 'slow' nodes whose whole upstream is pure, so nothing here touches the legacy host */
  warm() {
   pull();
   const ids = g.nodes.filter(n => registry.get(n.type)?.cost === 'slow' && !n.type.startsWith('legacy.') && ![...upstream(g, [n.id])].some(u => nodeOf(g, u)?.type.startsWith('legacy.')) && !LAYER.test(n.id)).map(n => n.id);
   if (!ids.length || !getPool()) return Promise.resolve(null);
   if (!ev || evG !== g || evSeed !== g.seed) prep(false);
   return ev.ev.evaluateAsync({ targets: ids, seed: g.seed, pool: getPool() }).catch(e => console.warn('world graph warm', e));
  },
  /* bumps whenever pull() merged S into the graph or setGraph swapped it (a cache key for the graph's JSON, with the store's pv) */
  rev: () => rev,
  last: () => last,
  evaluator: () => ev,
  /* keep: an undo step keeps the evaluator's cache (keyed by node, params and upstream keys, so valid for any graph): only the changed nodes run again, not a cold evaluation of the whole world */
  setGraph(json, keep) {
   fp = null;
   pinRes = null;
   rev++;
   g = loadGraph(upgradeGraph(json), registry).graph;
   kept = keep ? ev?.ev : null;
   ev = null;
   return g;
  },
  terrain() {
   terrainSink.prelude(h.terrainCtx());
   const o = run().out;
   /* the fine terrain nodes are pure: GT (erosion grid, stream paths) is prepared here, like legacy.terrain did, so terrainField's H and the stream ribbons read it */
   const fine = !!o.get('mesh');
   if (fine) prepGT();
   const t = o.get(fine ? 'mesh' : 'terrain');
   terrainSink.apply(t, h.terrainCtx());
   waterSink.apply(o.get(fine ? 'shore' : 'water'), h.waterCtx());
   terrainSink.applyStreams(t, h.terrainCtx());
  },
  sky(part = 'both') {
   const o = run().out;
   skySink.apply(o.get('sun') ?? o.get('sky'), h.skyCtx(), part);
  },
  atmosphere(which = 'both') {
   const o = run().out;
   const out = {};
   if (which !== 'snow' && o.get('fog')) out.fog = o.get('fog').fog;
   if (which !== 'fog' && o.get('snowfall')) out.snow = o.get('snowfall').snow;
   atmosphereSink.apply(out, h.atmosCtx());
  },
  /* buildLife: the ground and plant sinks build the LIFE meshes from the fresh node outputs (forest.stands reads the grown trees through the host) */
  life(host) {
   pull();
   if (!ev) run();
   ev.markDirty('stands');
   pinRes = null;
   const o = run().out;
   const ctx = { graph: g, host, life: null, force: true };
   groundSink.apply(o, ctx);
   foliageSink.apply(o, ctx);
   outputSink.apply(o, ctx);
  },
  wind: () => last?.out.get('outWind')?.wind ?? last?.out.get('windField')?.wind ?? null,
  push(id, k, v) {
   const S = h.S;
   if (id === 'windField') {
    if (WIND_KEYS[k]) S.wind[WIND_KEYS[k]] = v;
   } else if (id === 'sun') S.sun[k] = v;
   else if (id === 'sky' && SUN[k]) S.sun[SUN[k]] = v;
   else if (SECTION_MAP[id]) S[SECTION_MAP[id]][k] = v;
  }
 };
 return world;
}
