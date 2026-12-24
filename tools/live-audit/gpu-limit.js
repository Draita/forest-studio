/* Frame limiter for the test browser, put into the page head by vite.config.js when GPU_DUTY is set (dev server only, never in a build). Every wait for the GPU also waits out a rest,
   and the next frame starts only after the last one is done and rested: the page works the card at most DUTY of the time (work w, then rest w (1 - DUTY) / DUTY). */
(duty => {
 if (!window.GPUQueue) return;
 Error.stackTraceLimit = 60; /* the outermost callers name the loop that did not wait */
 const P = GPUQueue.prototype, G = (window.__guard = { duty, waits: 0, last: 0, hold: 0, holds: 0, big: [], leaks: {} }), own = P.onSubmittedWorkDone, sub = P.submit, sl = ms => new Promise(r => setTimeout(r, ms));

 /* the watcher (gpu-guard.mjs) sets G.hold while the card is busier than its soft limit: nothing new starts until it is calm again */
 let until = 0; /* resting until: work sent in that time slips past the limiter; it is counted per caller for the watcher's log */
 const rest = async ms => {
  until = Math.max(until, performance.now() + ms); /* one rest for all: a frame has several waiters, and the one with the shortest rest started the next frame while the others still rested */
  for (let t; (t = Math.max(until, G.hold) - performance.now()) > 0; ) await sl(Math.min(t, 100));
 };
 let t0 = 0, dev = null, q = Promise.resolve();
 P.submit = function (b) {
  dev = this;
  if (performance.now() < until - 5) {
   const k = (new Error().stack || '').split('\n').slice(2).filter(l => !/three\.|gpu-limit/.test(l)).slice(-4).map(l => l.replace(/^.*at /, '').replace(/https?:\/\/[^/]*/, '').replace(/\?[^:)]*/, '')).join(' < ');
   G.leaks[k] = (G.leaks[k] || 0) + 1;
  }
  t0 ||= performance.now();
  return sub.call(this, b);
 };
 P.onSubmittedWorkDone = function () {
  const s = t0 || performance.now();
  return own.call(this).then(() => {
   const w = Math.min(6000, Math.max(5, performance.now() - s));
   t0 = 0;
   G.waits++;
   G.last = w;
   if (w > 250) G.big.push([Date.now(), Math.round(w)]), G.big.length > 12 && G.big.shift();
   return rest((w * (1 - G.duty)) / G.duty);
  });
 };
 const raf = window.requestAnimationFrame.bind(window);
 window.requestAnimationFrame = f => (q.then(() => raf(t => (f(t), (q = dev ? dev.onSubmittedWorkDone() : q)))), 0);
})(DUTY);
