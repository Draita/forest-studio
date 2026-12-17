/*
 * eval.js - evaluates a graph: topo order, hash cache (LRU by bytes), dirty propagation, per-node seed.
 *
 * const ev = new Evaluator(graph, { reg = registry, cacheBytes = 256MB, budget = {total, depth}, checkPurity = false });
 * ev.evaluate({ targets?: [nodeIds], seed?, time?, tile? }) -> result          (sync, main thread)
 * await ev.evaluateAsync({ ...same, pool })                                    ('slow' nodes run in the WorkerPool of worker.js; a pool whose worker dies gets pool.broken = true and the rest runs on the main thread)
 *   result = { out: Map(nodeId -> { output: value }), keys: Map(nodeId -> key), ran: [ids computed], hits: [ids from cache],
 *              errors: { nodeId: message }, ms: { nodeId: ms }, budget: Budget }
 * createEvaluator(graph, registry = registry, { seed, ...EvaluatorOptions }) -> { run(outputNodeId?), runAsync(outputNodeId?, pool?), markDirty(id), get(nodeId, socket), result }
 *   run() evaluates the whole graph (or only the upstream of outputNodeId) and returns the result below; get() reads the last result (running once if none).
 * ev.markDirty(id) -> Set of downstream ids; those nodes are recomputed on the next evaluate (cache bypassed).
 * ev.invalidateAll() / ev.cacheBytes() / ev.cacheSize()
 * Cache key = hash(nodeId, def.version, seed, time if def.time, own params, key+socket of every linked upstream). Same key = cached output,
 * so only nodes whose params / upstream keys changed run ("dirty propagation by key"). Linked inputs override that param.
 * Unlinked socket inputs get T.<Type>.default. Output of a failed node is missing and every downstream node reports 'upstream failed'.
 * ctx = { rng: mul(seed ^ hashStr(nodeId) ^ hashStr(tile)), seed, nodeId, budget, tile, time }   (makeCtx is shared with worker.js)
 * Tiles: evaluate({ tile: { x0, z0, x1, z1 } }) hands the rect to every node as ctx.tile. Only nodes with def.tiled put it (and the Field tiles of their inputs inside it + halo)
 *   in their cache key (a Field input: only its cells inside tile + halo); every node downstream of one inherits the tile through the upstream keys, the rest of the graph stays shared between tiles.
 * ev.evaluateTiles({ rect, size = 64, ...evaluate options }) -> { tiles: [{ tile, result }], ran: Set(ids that ran in any tile), ranIn: { nodeId: tileCount } }
 * Budgets: result.budget.shares = Map(nodeId -> instances used); result.budgetShare = { nodeId: share 0..1 of the budget total } (cached nodes included).
 * checkPurity: hashes inputs before/after run() and reports mutation as that node's error.
 */
import { mul } from '../../lib/util.js';
import { hashAny, hashStr, bytesOf, tileKey } from './types.js';
export { tileKey };
import { Budget } from './budget.js';
import { registry } from './registry.js';
import { topoOrder, downstream, upstream, nodeOf, inLinks } from './graph.js';

export const makeCtx = (seed, nodeId, budget, time = null, tile = null) => ({ rng: mul((seed ^ hashStr(nodeId) ^ (tile ? hashStr(tileKey(tile)) : 0)) >>> 0), seed, nodeId, budget, tile, time });

/* what a tiled node's key sees of an input: a Field contributes only the cells inside the rect */
const hashIn = (v, rect) => {
 if (!v || typeof v.cellRange !== 'function') return hashAny(v);
 const [a, b, c, d] = v.cellRange(rect);
 const w = Math.max(0, c - a + 1);
 const cells = new Float32Array(w * Math.max(0, d - b + 1));
 for (let iz = b; iz <= d; iz++) for (let ix = a; ix <= c; ix++) cells[(iz - b) * w + ix - a] = v.get(ix, iz);
 return hashAny([v.meta(), cells]);
};
const grow = (t, h) => ({ x0: t.x0 - h, z0: t.z0 - h, x1: t.x1 + h, z1: t.z1 + h });

/* build the `i` object of run(i, ctx): linked values, else param value, else type default */
export function buildInputs(def, node, linked) {
 const i = {};
 for (const [name, inp] of Object.entries(def.ins)) {
  if (name in linked) i[name] = linked[name];
  else if (inp.param) i[name] = node.params[name] ?? inp.desc.default;
  else i[name] = inp.desc.default;
 }
 return i;
}

export function checkOutputs(def, out) {
 if (!out || typeof out !== 'object') throw new Error('run() must return an object');
 for (const [name, t] of Object.entries(def.outs)) {
  if (!(name in out)) throw new Error(`missing output '${name}'`);
  if (!t.check(out[name])) throw new Error(`output '${name}' is not a valid ${t.id}`);
 }
}

export class Evaluator {
 constructor(graph, o = {}) {
  this.g = graph;
  this.reg = o.reg || registry;
  this.max = o.cacheBytes ?? 256 * 1024 * 1024;
  this.budgetOpts = o.budget || {};
  this.checkPurity = !!o.checkPurity;
  this.cache = new Map();
  this.bytes = 0;
  this.forced = new Set();
 }
 cacheBytes() { return this.bytes; }
 cacheSize() { return this.cache.size; }
 invalidateAll() {
  this.cache.clear();
  this.bytes = 0;
 }
 markDirty(id) {
  const s = downstream(this.g, id);
  for (const x of s) this.forced.add(x);
  return s;
 }
 _put(key, entry, live) {
  entry.bytes = bytesOf(entry.out);
  const old = this.cache.get(key);
  if (old) {
   this.cache.delete(key);
   this.bytes -= old.bytes;
  }
  this.cache.set(key, entry);
  this.bytes += entry.bytes;
  for (const [k, e] of this.cache) {
   if (this.bytes <= this.max) break;
   if (live.has(k)) continue;
   this.cache.delete(k);
   this.bytes -= e.bytes;
  }
 }
 _begin(o) {
  const g = this.g;
  const order = topoOrder(g);
  const need = o.targets ? upstream(g, o.targets) : null;
  return {
   order: need ? order.filter(i => need.has(i)) : order,
   seed: o.seed ?? g.seed ?? 1,
   time: o.time ?? null,
   tile: o.tile ?? null,
   budget: new Budget(this.budgetOpts),
   r: { out: new Map(), keys: new Map(), ran: [], hits: [], errors: {}, ms: {} },
   live: new Set()
  };
 }
 /* decide cache hit / inputs for one node. returns { hit } | { def, node, i, key, ctx } | { error } */
 _step(S, id) {
  const { r } = S;
  const node = nodeOf(this.g, id);
  const def = this.reg.get(node.type);
  if (!def) return { error: `unknown node type ${node.type}` };
  const linked = {};
  const tiled = def.tiled && S.tile;
  const rect = tiled ? grow(S.tile, def.tiled) : null;
  const keyParts = [id, def.version, S.seed, def.time ? S.time : 0, tiled ? S.tile : null];
  const own = {};
  for (const l of inLinks(this.g, id)) {
   if (!r.out.has(l.from[0])) return { error: `upstream failed (${l.from[0]})` };
   linked[l.to[1]] = r.out.get(l.from[0])[l.from[1]];
   keyParts.push(l.to[1], tiled ? hashIn(linked[l.to[1]], rect) : r.keys.get(l.from[0]), l.from[1]);
  }
  for (const k of Object.keys(def.params)) if (!(k in linked)) own[k] = node.params[k];
  keyParts.push(own);
  const key = hashAny(keyParts);
  r.keys.set(id, key);
  S.live.add(key);
  const hit = this.cache.get(key);
  /* a node that drew from the instance budget is only valid for the budget it saw (bl); a different remainder reruns it */
  if (hit && !this.forced.has(id) && (hit.bl === undefined || hit.bl === S.budget.left)) {
   this.cache.delete(key);
   this.cache.set(key, hit);
   return { hit };
  }
  return { def, node, i: buildInputs(def, node, linked), key, bl: S.budget.left, ctx: makeCtx(S.seed, id, S.budget.forNode(id), def.time ? S.time : null, S.tile) };
 }
 _hit(S, id, hit) {
  S.budget.charge(hit.used, id);
  S.r.out.set(id, hit.out);
  S.r.hits.push(id);
 }
 _done(S, id, p, out, ms) {
  checkOutputs(p.def, out);
  this._put(p.key, { out, used: p.ctx.budget.used, bl: p.ctx.budget.used > 0 ? p.bl : undefined }, S.live);
  S.r.out.set(id, out);
  S.r.ran.push(id);
  S.r.ms[id] = ms;
  this.forced.delete(id);
 }
 _fail(S, id, e) {
  S.r.errors[id] = e && e.message || String(e);
 }
 _end(S) {
  S.r.budget = S.budget;
  S.r.budgetShare = {};
  for (const [id, n] of S.budget.shares) S.r.budgetShare[id] = S.budget.total ? n / S.budget.total : 0;
  /* only nodes that really produced output in this run lose their forced mark (a targeted run must not clear the rest) */
  for (const id of S.order) if (S.r.out.has(id)) this.forced.delete(id);
  return S.r;
 }
 _runSync(S, id, p) {
  const before = this.checkPurity ? hashAny(p.i) : null;
  const t0 = performance.now();
  const out = p.def.run(p.i, p.ctx);
  const ms = performance.now() - t0;
  if (before && hashAny(p.i) !== before) throw new Error('run() mutated its inputs');
  this._done(S, id, p, out, ms);
 }
 evaluate(o = {}) {
  const S = this._begin(o);
  for (const id of S.order) {
   const p = this._step(S, id);
   if (p.error) this._fail(S, id, p.error);
   else if (p.hit) this._hit(S, id, p.hit);
   else try {
    this._runSync(S, id, p);
   } catch (e) {
    this._fail(S, id, e);
   }
  }
  return this._end(S);
 }
 /* evaluate the graph once per tile of the rect (a grid of `size` m aligned to the origin); a tile whose tiled-node inputs did not change inside tile + halo is all cache hits */
 evaluateTiles({ rect, size = 64, ...o }) {
  const tiles = [];
  const ran = new Set();
  const ranIn = {};
  for (let tz = Math.floor(rect.z0 / size); tz * size < rect.z1; tz++) {
   for (let tx = Math.floor(rect.x0 / size); tx * size < rect.x1; tx++) {
    const tile = { x0: tx * size, z0: tz * size, x1: (tx + 1) * size, z1: (tz + 1) * size };
    const result = this.evaluate({ ...o, tile });
    for (const id of result.ran) {
     ran.add(id);
     ranIn[id] = (ranIn[id] || 0) + 1;
    }
    tiles.push({ tile, result });
   }
  }
  return { tiles, ran, ranIn };
 }
 async evaluateAsync(o = {}) {
  const S = this._begin(o);
  for (const id of S.order) {
   const p = this._step(S, id);
   if (p.error) this._fail(S, id, p.error);
   else if (p.hit) this._hit(S, id, p.hit);
   else try {
    /* legacy.* nodes read the main-thread legacyHost (GT, noise, lakeH), which a worker does not have */
    if (o.pool && !o.pool.broken && p.def.cost === 'slow' && !p.def.id.startsWith('legacy.') && !p.i.height?.tp?.macro) {
     /* tp.macro (world.on): the macro height M lives on the main thread, so the terrain stack after terrain.noise runs here */
     const t0 = performance.now();
     let w = null;
     try {
      w = await o.pool.run(p.def.id, p.i, { seed: S.seed, nodeId: id, time: p.ctx.time, tile: S.tile, budgetLeft: S.budget.left });
     } catch (e) {
      /* a worker that could not start or died (no Worker, a module that does not load there): this and every later node run on the main thread */
      if (!/^worker error/.test(e && e.message)) throw e;
      o.pool.broken = true;
     }
     if (w) {
      S.budget.charge(w.used, id);
      p.ctx.budget.used = w.used;
      this._done(S, id, p, w.out, performance.now() - t0);
     } else this._runSync(S, id, p);
    } else this._runSync(S, id, p);
   } catch (e) {
    this._fail(S, id, e);
   }
  }
  return this._end(S);
 }
}

/* hash of every output of every node, { 'node.socket': hash }; used by golden + round-trip checks */
export const outputHashes = result => {
 const o = {};
 for (const [id, outs] of [...result.out].sort((a, b) => a[0] < b[0] ? -1 : 1)) for (const k of Object.keys(outs).sort()) o[`${id}.${k}`] = hashAny(outs[k]);
 return o;
};

export function createEvaluator(graph, reg = registry, o = {}) {
 const ev = new Evaluator(graph, { ...o, reg });
 const api = {
  ev,
  result: null,
  run(id) {
   api.result = ev.evaluate({ targets: id ? [id] : undefined, seed: o.seed, time: o.time, tile: o.tile });
   return api.result;
  },
  async runAsync(id, pool) {
   api.result = await ev.evaluateAsync({ targets: id ? [id] : undefined, seed: o.seed, time: o.time, tile: o.tile, pool });
   return api.result;
  },
  markDirty: id => ev.markDirty(id),
  get(id, socket) {
   if (!api.result || !api.result.out.has(id)) api.run(id);
   const out = api.result.out.get(id);
   return out && socket ? out[socket] : out;
  }
 };
 return api;
}
