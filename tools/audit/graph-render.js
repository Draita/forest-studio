// L6 render diff, browser half: captures close / mid / wide of every world-graph domain and every tree species group, as editor (raster) renders, so two builds can be compared pixel by pixel.
//
// ONE COMMAND (starts vite + the upload sink + headless Edge, waits, stops everything; nothing else to open):
//     py tools/audit/shot.py --graph r1 [--out shots] [--port 8806] [--show]       -> <out>/shots/graph/r1/<scene>/<view>.png   (take the browser lock in agent_log.md first)
//     node tools/audit/graph-render-diff.mjs r1 [--out shots]                      -> SSIM + pixel diff + heat map per image vs tools/audit/graph-ref/ (first time: add --update to store the references)
// (pass scene names after --graph r1 to capture only those: py tools/audit/shot.py --graph r1 river lake ash)
//
// By hand in a #dev page (http://localhost:<port>/#dev) with `py tools/audit/server.py <out> 8793` running:
//     const A = await import('/tools/audit/graph-render.js'); await A.run('r1');            // all scenes
//     await A.run('r1', ['river', 'ash']);                                                    // some
// Editor renders (no path tracing): deterministic for a given build, so a diff is a real change, not sampling noise. 800x600 PNG per view.
// Scenes: DOMAINS (terrain, water, forest, ground, foliage, atmosphere, sky; built from the audit parts of scenes.js) and one scene per species group of src/graph/lib/treeGroups.js (SPECIES_LIST).
import { PARTS } from './scenes.js';

const OUT = 'http://localhost:8793/';
const W = 800;
const H = 600;
const sleep = ms => new Promise(r => setTimeout(r, ms));
const post = (path, blob) => fetch(OUT + path, { method: 'POST', body: blob });

// domain -> audit parts that show it (a part is one isolated scene with close / mid / wide views)
export const DOMAINS = {
 terrain: ['ground'],
 water: ['lake', 'river'],
 forest: ['conifer', 'broadleaf'],
 ground: ['undergrowth'],
 foliage: ['undergrowth', 'spruce'],
 atmosphere: ['atmosphere']
};
const SKY = {
 s: { fog: { on: false }, snowfall: { on: false }, sky: { intensity: 1 }, sun: { intensity: 2, elev: 12, azim: 250 }, cam: PARTS.ground.s.cam, art: { preset: 'None' } },
 objs: [],
 views: { close: [0, 1.6, 0, 0, 12, -40], mid: [0, 1.6, 0, 0, 25, -40], wide: [0, 1.6, 0, 0, 50, -40] }
};
const VIEWS = { close: [0.8, 1.5, -8.2, 0, 1.8, -10], mid: [0, 1.6, 0, 0, 3, -10], wide: [0, 3, 30, 0, 4, -14] };

// every scene by name: { st: state without cam, views }
export async function scenes(fs) {
 const out = {};
 const part = n => (PARTS[n].preset ? { st: structuredClone(fs.SCENES[PARTS[n].preset]), views: PARTS[n].views } : { st: { s: structuredClone(PARTS[n].s), objs: structuredClone(PARTS[n].objs) }, views: PARTS[n].views });
 for (const [d, parts] of Object.entries(DOMAINS)) for (const p of parts) out[`${d}_${p}`] = part(p);
 out.sky_sky = { st: { s: structuredClone(SKY.s), objs: [] }, views: SKY.views };
 const { SPECIES_LIST } = await import('/src/graph/lib/treeGroups.js');
 const { PRESETS } = await import('/src/gen/trees.js');
 const conifer = new Set(['pine', 'spruce', 'fir']);
 for (const sp of SPECIES_LIST) {
  const cap = sp[0].toUpperCase() + sp.slice(1);
  const preset = PRESETS.includes(cap + ' Medium') ? cap + ' Medium' : conifer.has(sp) ? 'Pine Medium' : 'Oak Medium';
  out['species_' + sp] = {
   st: { s: structuredClone(PARTS.broadleaf.s), objs: [['trees', { preset, species: sp, leaves: conifer.has(sp), seed: 7, scale: 0.45 }, [0, 0, -10]]] },
   views: VIEWS
  };
 }
 return out;
}

async function frame(blob, path) {
 const im = await createImageBitmap(blob);
 const c = new OffscreenCanvas(W, H);
 const k = Math.max(W / im.width, H / im.height);
 c.getContext('2d').drawImage(im, (W - im.width * k) / 2, (H - im.height * k) / 2, im.width * k, im.height * k);
 await post(path, await c.convertToBlob({ type: 'image/png' }));
}

// round = a name (r1, before, after ...). only = scene names (or prefixes: 'species', 'water') to capture, default all
export async function run(round, only = []) {
 const fs = window.fs;
 const all = await scenes(fs);
 const names = Object.keys(all).filter(n => !only.length || only.some(o => n === o || n.startsWith(o + '_') || n.endsWith('_' + o)));
 const log = [];
 await fs.setMode('edit');
 for (const name of names) {
  const { st, views } = all[name];
  for (const [vn, cam] of Object.entries(views)) {
   const t0 = performance.now();
   fs.applyState({ ...structuredClone(st), cam });
   await sleep(4000); // layers, LOD and scatter settle
   await frame(await fs.edSnap(), `shots/graph/${round}/${name}/${vn}.png`);
   log.push(`${name}/${vn} ${((performance.now() - t0) / 1000).toFixed(0)}s`);
  }
 }
 return log;
}
