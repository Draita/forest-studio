// DOM lookup, the boot overlay and the error message box (shared by main.js and the ui modules)
export const $ = id => document.getElementById(id);
// loading overlay (inline in index.html so it shows before any JS): boot(step) shows it, bootDone() fades it once the next frames are drawn
export const boot = t => {
  $('boot').classList.remove('off');
  $('bootT').textContent = t;
 },
 paint = () =>
  new Promise(r => {
   requestAnimationFrame(() => setTimeout(r));
   setTimeout(r, 100);
  }); // (the timeout: background tabs get no frames)
export const bootDone = () => requestAnimationFrame(() => requestAnimationFrame(() => $('boot').classList.add('off', 'busy')));
export const busy = async (t, f) => {
 boot(t);
 await paint();
 try {
  f();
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
