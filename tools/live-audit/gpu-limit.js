/* Frame limiter for the test browser, put into the page head by vite.config.js when GPU_DUTY is set (dev server only, never in a build). Every wait for the GPU also waits out a rest,
   and the next frame starts only after the last one is done and rested: the page works the card at most DUTY of the time (work w, then rest w (1 - DUTY) / DUTY). */
(duty => {
 if (!window.GPUQueue) return;
 const P = GPUQueue.prototype, G = (window.__guard = { duty, waits: 0, last: 0, hold: 0, holds: 0 }), own = P.onSubmittedWorkDone, sub = P.submit, sl = ms => new Promise(r => setTimeout(r, ms));

 /* the watcher (gpu-guard.mjs) sets G.hold while the card is busier than its soft limit: nothing new starts until it is calm again */
 const rest = async ms => {
  await sl(ms);
  while (G.hold > performance.now()) await sl(100);
 };
 let t0 = 0, dev = null, q = Promise.resolve();
 P.submit = function (b) {
  dev = this;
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
   return rest((w * (1 - G.duty)) / G.duty);
  });
 };
 const raf = window.requestAnimationFrame.bind(window);
 window.requestAnimationFrame = f => (q.then(() => raf(t => (f(t), (q = dev ? dev.onSubmittedWorkDone() : q)))), 0);
})(DUTY);
