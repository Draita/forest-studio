// Realism audit capture: run in the page at http://localhost:<port>/#dev (needs window.fs).
// const A = await import('/tools/audit/capture.js'); await A.run(1, ['ground', 'river']);
// Saves <round>/<part>/<view>.png (1200x900) and <view>_crop.jpg (600x600 centre) through tools/audit/server.py.
import { PARTS } from './scenes.js';
const OUT = 'http://localhost:8793/';
const sleep = ms => new Promise(r => setTimeout(r, ms));
const post = (path, blob) => fetch(OUT + path, { method: 'POST', body: blob });
async function frame(blob, path) {
 const im = await createImageBitmap(blob),
  c = new OffscreenCanvas(1200, 900),
  k = Math.max(1200 / im.width, 900 / im.height);
 c.getContext('2d').drawImage(im, (1200 - im.width * k) / 2, (900 - im.height * k) / 2, im.width * k, im.height * k);
 await post(path + '.png', await c.convertToBlob({ type: 'image/png' }));
 const s = new OffscreenCanvas(600, 600);
 s.getContext('2d').drawImage(c, 300, 150, 600, 600, 0, 0, 600, 600);
 await post(path + '_crop.jpg', await s.convertToBlob({ type: 'image/jpeg', quality: 0.9 }));
}
// held-out views: random camera around the part's mid view (same random stream for a given round)
function held(v, r, i) {
 let s = r * 977 + i * 131;
 const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647),
  a = (rnd() - 0.5) * 1.2,
  d = 0.5 + rnd() * 1.5,
  [x, y, z, tx, ty, tz] = v,
  dx = (x - tx) * d,
  dz = (z - tz) * d;
 return [tx + dx * Math.cos(a) - dz * Math.sin(a), Math.max(0.6, y * (0.6 + rnd())), tz + dx * Math.sin(a) + dz * Math.cos(a), tx, ty, tz];
}
// load a state and path-trace it to spp samples (same waits as the timeline renderer); resolves once denoised
export async function render(fs, st, spp) {
 await fs.setMode('edit');
 fs.applyState(st);
 fs.S().render.samples = spp;
 await sleep(3000); // layers and LOD settle
 await fs.setMode('render');
 const pt = fs.pt();
 pt.maxSamples = spp;
 pt.updateCamera();
 await sleep(500);
 const t0 = performance.now();
 while (!pt.complete && performance.now() - t0 < 600000) await sleep(250);
 await sleep(2000); // denoiser pass
}
// one preset (or a full state) at spp samples, saved as <out>.png
export async function shot(scene, spp = 20, out = 'shots/' + scene.replace(/\W+/g, '_')) {
 const fs = window.fs,
  st = typeof scene === 'string' ? structuredClone(PARTS[scene] && !PARTS[scene].preset ? { ...PARTS[scene], cam: PARTS[scene].views.mid } : fs.SCENES[PARTS[scene]?.preset ?? scene]) : scene;
 await render(fs, st, spp);
 const b = await fs.grab();
 await post(out + '.png', b);
 return out + '.png';
}
export async function run(round, parts = Object.keys(PARTS), spp = 64) {
 const fs = window.fs,
  log = [];
 for (const name of parts) {
  const P = PARTS[name],
   st = P.preset ? structuredClone(fs.SCENES[P.preset]) : { s: structuredClone(P.s), objs: structuredClone(P.objs), cam: [0, 1.6, 4, 0, 1, -10] };
  st.objs?.forEach(o => o[1] && (o[1].seed = (o[1].seed ?? 1) + round * 101));
  const views = Object.entries(P.views).filter(([, v]) => v);
  views.push(['held1', held(P.views.mid ?? views[0][1], round, 1)], ['held2', held(P.views.mid ?? views[0][1], round, 2)]);
  for (const [vn, cam] of views) {
   const t0 = performance.now();
   await render(fs, { ...st, cam }, spp);
   await frame(await fs.grab(), `${round}/${name}/${vn}`);
   log.push(`${name}/${vn} ${((performance.now() - t0) / 1000).toFixed(0)}s`);
  }
 }
 await fs.setMode('edit');
 return log;
}
