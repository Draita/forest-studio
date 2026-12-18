// the procedural snow maps and the water ripple (snowgen.js) start building in workers now, so their ~13 s of noise overlap the engine's download and never block the page;
// snowmat.js and water.js await them (their own module, so the single-file build does not tie them to home.js's init). No worker (file:// page, an old browser): they are built here, as before
const job = name =>
 new Promise((ok, no) => {
  const w = new Worker(new URL('./snowgen.js', import.meta.url), { type: 'module' });
  w.onmessage = e => (w.terminate(), e.data ? ok(e.data) : no());
  w.onerror = no;
  w.postMessage({ url: import.meta.resolve('simplex-noise'), job: name });
 }).catch(async () => (await import('./snowgen.js')).JOBS[name]((await import('simplex-noise')).createNoise4D));
export const snowJob = job('snow'),
 rippleJob = job('ripple');
