/*
 * worker.js - evaluates pure 'slow' nodes off the main thread. Inputs are copied, outputs come back as transferable arrays.
 *
 *   const pool = new WorkerPool(spawn, size = 2)   spawn() -> a Worker whose script is this module (browser: spawnWorker; Node: tools/graph/worker-node.mjs)
 *   await pool.run(nodeType, inputs, { seed, nodeId, time, tile, budgetLeft }) -> { out, used }
 *   pool.terminate()
 *   spawnWorker()                 browser helper: new Worker(this file, { type:'module' })
 *   handleMessage(msg, reg)       -> { msg, transfer }   the worker-side step (also used directly by tests)
 * Pass the pool to Evaluator.evaluateAsync({ pool }); nodes with cost 'slow' then run here, everything else on the main thread.
 */
import { pack, unpack } from './types.js';
import { Budget } from './budget.js';
import { makeCtx, checkOutputs } from './eval.js';
import { registry } from './registry.js';

export function handleMessage(m, reg = registry) {
 try {
  const def = reg.get(m.type);
  if (!def) throw new Error(`unknown node type ${m.type}`);
  const b = new Budget({ total: m.ctx.budgetLeft });
  const ctx = makeCtx(m.ctx.seed, m.ctx.nodeId, b.forNode(m.ctx.nodeId), m.ctx.time, m.ctx.tile);
  const out = def.run(unpack(m.inputs), ctx);
  checkOutputs(def, out);
  const transfer = [];
  return { msg: { id: m.id, out: pack(out, transfer), used: ctx.budget.used }, transfer };
 } catch (e) {
  return { msg: { id: m.id, error: e.message || String(e) }, transfer: [] };
 }
}

const listen = (w, cb) => w.on ? w.on('message', cb) : w.addEventListener('message', e => cb(e.data));

export class WorkerPool {
 constructor(spawn, size = 2) {
  this.workers = [];
  this.pending = new Map();
  this.n = 0;
  this.next = 0;
  for (let i = 0; i < size; i++) {
   const w = spawn();
   listen(w, d => {
    const p = this.pending.get(d.id);
    this.pending.delete(d.id);
    if (d.error) p.reject(new Error(d.error));
    else p.resolve({ out: unpack(d.out), used: d.used });
   });
   /* a crashed worker never answers: reject what it still owed */
   const fail = e => {
    for (const [id, p] of this.pending) {
     if (p.w !== w) continue;
     this.pending.delete(id);
     p.reject(new Error('worker error: ' + (e && (e.message || e.error?.message) || e)));
    }
   };
   if (w.on) w.on('error', fail);
   else {
    w.addEventListener('error', fail);
    w.addEventListener('messageerror', fail);
   }
   this.workers.push(w);
  }
 }
 run(type, inputs, ctx) {
  return new Promise((resolve, reject) => {
   const id = ++this.n;
   const transfer = [];
   const w = this.workers[this.next++ % this.workers.length];
   this.pending.set(id, { resolve, reject, w });
   w.postMessage({ id, type, inputs: pack(inputs, transfer, true), ctx }, transfer);
  });
 }
 terminate() {
  for (const w of this.workers) w.terminate();
 }
}

export const spawnWorker = () => new Worker(new URL('./worker.js', import.meta.url), { type: 'module' });

if (typeof WorkerGlobalScope !== 'undefined' && typeof self !== 'undefined' && self instanceof WorkerGlobalScope) {
 self.onmessage = e => {
  const r = handleMessage(e.data);
  self.postMessage(r.msg, r.transfer);
 };
}
