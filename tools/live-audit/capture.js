// Live vs Render audit: the same preset and camera drawn by the Live pipeline and by the path tracer, plus Live GPU frame time.
// Runs inside the page at /#dev (needs window.fs). Saves <round>/<scene>_live.png, _pt.png (1200x900) and times.txt through sink.py.
const OUT = 'http://localhost:8794/';
const sleep = ms => new Promise(r => setTimeout(r, ms));
const post = (path, body) => fetch(OUT + path, { method: 'POST', body });
// saved 1200 px wide at the frame's own aspect (presets use 4:3, 4:5, 3:2...)
async function save(blob, path) {
 const im = await createImageBitmap(blob);
 const h = Math.round((1200 * im.height) / im.width);
 const c = new OffscreenCanvas(1200, h);
 c.getContext('2d').drawImage(im, 0, 0, 1200, h);
 await post(path, await c.convertToBlob({ type: 'image/png' }));
}
// draw n full editor frames without requestAnimationFrame (a hidden or headless page gets none): Live pipeline, GI cache update, TRAA history
async function frames(fs, n) {
 const dev = fs.renderer.backend.device;
 for (let i = 0; i < n; i++) {
  fs.pass();
  await dev.queue.onSubmittedWorkDone();
  await sleep(16);
 }
}
// mean GPU time of n Live frames (each waits for the queue to drain, so vsync does not hide the cost)
async function liveMs(fs, n) {
 const dev = fs.renderer.backend.device;
 const p = fs.lqPipes(fs.pcam);
 for (let i = 0; i < 5; i++) {
  p.render();
  await dev.queue.onSubmittedWorkDone();
 }
 const t = performance.now();
 for (let i = 0; i < n; i++) {
  p.render();
  await dev.queue.onSubmittedWorkDone();
 }
 return (performance.now() - t) / n;
}
export async function run(round, scenes, spp = 64, pt = true, settle = 40) {
 const fs = window.fs;
 const log = [];
 for (const name of scenes) {
  const st = structuredClone(fs.SCENES[name]);
  const pre = window.__var?.startsWith('MOD ');
  if (pre) (0, eval)('(st=>{' + window.__var.slice(4) + '})')(st); /* --var "name=MOD js": js edits the preset (st) before it loads, e.g. st.fog.on=false for a sunny shot */
  await fs.setMode('edit');
  fs.applyState(st);
  fs.setView('cam');
  await sleep(3000);
  fs.lodNow();
  /* Live draws at the window size, Render at the output size: raise the pixel ratio so both sample the same pixel grid */
  const res0 = fs.S().render.res;
  const outW = fs.S().render.outW | 0;
  if (outW > 0) {
   fs.S().render.res = (res0 * outW) / fs.renderer.domElement.width;
   fs.layout();
   await sleep(500);
  }
  fs.setLq(true);
  fs.lodNow(); /* Live keeps trees at full detail further (main.js LQLOD): re-bucket now, the app's own lodTick needs requestAnimationFrame */
  await sleep(4000); /* GI scene build */
  await frames(fs, settle); /* GI cache (hysteresis .97, ~33 frame time constant), froxel grid (.9) and TRAA settle: 40 for audit rounds, 120 for final shots */
  if (window.__var && !pre) {
   await (0, eval)("(async()=>{" + window.__var + "})()");
   await frames(fs, 20);
  }
  const ms = await liveMs(fs, 20);
  const f = name.replace(/\W+/g, '_');
  await save(await fs.edSnap(), `${round}/${f}_live.png`);
  fs.setLq(false);
  fs.S().render.res = res0;
  fs.layout();
  const cv = fs.renderer.domElement;
  const ai = fs.renderer.backend.adapter?.info ?? {};
  log.push(`${name}: live ${ms.toFixed(2)} ms, canvas ${cv.width}x${cv.height}, gpu ${ai.vendor} ${ai.architecture} ${ai.description ?? ''}`);
  if (!pt) continue;
  fs.S().render.samples = spp;
  await fs.setMode('render');
  const P = fs.pt();
  P.maxSamples = spp;
  P.updateCamera();
  await sleep(500);
  const t0 = performance.now();
  while (!P.complete && performance.now() - t0 < 600000) await sleep(250);
  await sleep(2000); /* denoiser */
  await save(await fs.grab(), `${round}/${f}_pt.png`);
  await fs.setMode('edit');
 }
 await post(`${round}/times.txt`, log.join('\n'));
 return log;
}
