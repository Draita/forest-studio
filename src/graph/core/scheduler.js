/*
 * scheduler.js - cost-tier debounce. main.js / nature.js use the shared `sched` below for the life rebuild (400), the tracer scene rebuild (300), the live-quality timer and the camSettled view jobs.
 *
 * DELAYS = { fast:0, textures:150, tracer:300, life:400 } ms.   Node cost tiers map: fast->fast, slow->textures, gpu->fast, view->'view'.
 * const s = createScheduler({ delays?, setTimer = setTimeout, clearTimer = clearTimeout });
 * s.request(tier, fn, key = tier, ms?)   debounce (ms overrides the tier delay): a newer request with the same key replaces the pending one; 'view' tier waits for s.camSettled()
 * s.camSettled()                    runs pending 'view' jobs
 * s.flush()                         runs everything pending now;   s.cancel(key);   s.pending() -> keys;   s.delay(tierOrCost) -> ms
 */
export const DELAYS = { fast: 0, textures: 150, tracer: 300, life: 400 };
const COST_TIER = { fast: 'fast', slow: 'textures', gpu: 'fast', view: 'view' };
/* fast / medium / slow of the plan = textures 150 / tracer 300 / life 400 */

export function createScheduler({ delays = DELAYS, setTimer = (f, ms) => setTimeout(f, ms), clearTimer = h => clearTimeout(h) } = {}) {
 const jobs = new Map();
 const delay = t => delays[COST_TIER[t] || t] ?? 0;
 const run = key => {
  const j = jobs.get(key);
  if (!j) return;
  jobs.delete(key);
  if (j.h !== null) clearTimer(j.h);
  j.fn();
 };
 return {
  delay,
  request(tier, fn, key = tier, ms) {
   const t = COST_TIER[tier] || tier;
   const old = jobs.get(key);
   if (old && old.h !== null) clearTimer(old.h);
   const j = { fn, view: t === 'view', h: null };
   jobs.set(key, j);
   if (!j.view) j.h = setTimer(() => run(key), ms ?? delay(t));
  },
  camSettled() {
   for (const [k, j] of [...jobs]) if (j.view) run(k);
  },
  flush() {
   for (const k of [...jobs.keys()]) run(k);
  },
  cancel(key) {
   const j = jobs.get(key);
   if (j && j.h !== null) clearTimer(j.h);
   jobs.delete(key);
  },
  pending: () => [...jobs.keys()]
 };
}

/* the app's one scheduler */
export const sched = createScheduler();
