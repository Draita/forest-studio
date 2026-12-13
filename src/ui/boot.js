// DOM lookup, the boot overlay and the error message box (shared by main.js and the ui modules)
export const $ = id => document.getElementById(id);
// loading overlay (inline in index.html so it shows before any JS): boot(step) shows it, bootDone() fades it once the next frames are drawn
// bg.hold: the engine is loading behind the home screen, so boot() reports its steps to bg.fn (a thin progress line) instead of covering the page
export const bg = { hold: false, fn: null };
// a macrotask yield that background tabs don't throttle (setTimeout is clamped to 1 s there, MessageChannel is not)
export const yieldNow = () =>
 new Promise(r => {
  const c = new MessageChannel();
  c.port1.onmessage = () => (c.port1.close(), r());
  c.port2.postMessage(0);
 });
export const boot = t => {
  $('bootT').textContent = t;
  bg.fn?.(t);
  if (!bg.hold) $('boot').classList.remove('off');
 },
 paint = () =>
  new Promise(r => {
   if (document.hidden) return yieldNow().then(r); // hidden tab: no frames and 1 s timers, so don't wait for either
   requestAnimationFrame(() => setTimeout(r));
   setTimeout(r, 100);
  }); // (the timeout: background tabs get no frames)
export const bootDone = () => requestAnimationFrame(() => requestAnimationFrame(() => $('boot').classList.add('off', 'busy')));
export const busy = async (t, f) => {
 boot(t);
 await paint();
 try {
  await f();
 } finally {
  bootDone();
 }
};
export const fail = t => {
 $('msgT').innerHTML = t + '<p style="text-align:right;margin:14px 0 0"><button>OK</button></p>';
 $('msgT').querySelector('button').onclick = () => ($('msg').style.display = 'none');
 $('msg').style.display = 'grid';
};
addEventListener('error', e => fail('Something broke: ' + e.message));
addEventListener('unhandledrejection', e => fail('Something broke: ' + (e.reason?.message || e.reason)));
if (!navigator.gpu) fail('<b>WebGPU is needed.</b><br>Open this in a recent Chrome or Edge on desktop.');
