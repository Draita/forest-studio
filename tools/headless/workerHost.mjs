/* A browser-style Worker on node:worker_threads. The worker file runs through its own vite instance (workerBoot.mjs), so ?raw, imports of
   workers' own deps and everything else resolve as they do in the app. Blob URLs are written to a temp .mjs first. */
import { Worker as NodeWorker } from 'node:worker_threads';
import { resolveObjectURL } from 'node:buffer';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const NEvent = globalThis.Event; /* Node's own: this class extends Node's EventTarget, the page's Event is happy-dom's */
const BOOT = new URL('./workerBoot.mjs', import.meta.url);
export const workerStats = { started: 0, errors: [], onError: null };
const ALL = new Set();
/* kill every worker thread (shutdown) */
export const terminateAll = () => Promise.allSettled([...ALL].map(w => w.terminate()));
/* messages posted to workers that have not been answered yet (a rough 'a worker is busy' signal) */
export const busyWorkers = () => [...ALL].filter(w => w.out > 0 && (!w.answered || Date.now() - w.lastPost < 2000)).length;
export const busyList = () => [...ALL].filter(w => w.out > 0 && (!w.answered || Date.now() - w.lastPost < 2000)).map(w => `${w.entry} (${w.out} unanswered)`);
const fail = (w, e) => { const m = String(e?.stack ?? e?.message ?? e).slice(0, 600); workerStats.errors.push(m); workerStats.onError?.(m); };
let tmp = null;

export class FsWorker extends EventTarget {
 constructor(url, opts = {}) {
  super();
  this.onmessage = this.onerror = this.onmessageerror = null;
  this._q = [];
  this._w = null;
  this._dead = false;
  this.out = 0; this.answered = 0; this.lastPost = 0;
  this.entry = String(url?.href ?? url).slice(-60);
  ALL.add(this);
  workerStats.started++;
  Promise.resolve(typeof url === 'string' || url instanceof URL ? String(url) : url).then(async u => {
   if (u.startsWith('blob:')) {
    const b = resolveObjectURL(u);
    if (!b) throw new Error('worker blob not found');
    tmp ??= mkdtempSync(join(tmpdir(), 'fs-headless-'));
    const f = join(tmp, 'w' + workerStats.started + Math.random().toString(36).slice(2) + '.mjs');
    writeFileSync(f, await b.text());
    u = pathToFileURL(f).href;
   } else if (!u.startsWith('file:')) u = pathToFileURL(join(fileURLToPath(new URL('../../', import.meta.url)), u.replace(/^https?:\/\/[^/]+/, '').replace(/^\/+/, ''))).href;
   if (this._dead) return;
   const w = (this._w = new NodeWorker(BOOT, { workerData: { entry: fileURLToPath(u) }, stdout: false, stderr: false }));
   w.on('message', data => { if (data && typeof data === 'object' && data.__hlError) return fail(this, `worker ${this.entry}: ${data.__hlError}`); this.answered++; this.out = Math.max(0, this.out - 1); this._emit('message', { data }); });
   w.on('exit', () => ALL.delete(this));
   w.on('error', e => { fail(this, `worker ${this.entry}: ${e?.stack ?? e}`); this._emit('error', { message: String(e?.message ?? e), error: e }); });
   for (const [m, t] of this._q.splice(0)) w.postMessage(m, t);
  }).catch(e => { fail(this, `worker ${this.entry} did not start: ${e?.stack ?? e}`); this._emit('error', { message: String(e?.message ?? e), error: e }); });
 }
 _emit(type, init) {
  const ev = Object.assign(new NEvent(type), init);
  this['on' + type]?.(ev);
  this.dispatchEvent(ev);
 }
 postMessage(m, t) {
  const tr = Array.isArray(t) ? t : t?.transfer ?? [];
  this.out++; this.lastPost = Date.now();
  if (this._w) this._w.postMessage(m, tr); else this._q.push([m, tr]);
 }
 terminate() { this._dead = true; ALL.delete(this); return this._w?.terminate(); }
}
