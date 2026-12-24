/*
 * render - draws generated shapes to PNG in plain Node: a small CPU rasterizer, no browser and no GPU.
 *   node tools/render.mjs [tree] [town] [terrain]      default: all three -> shots/render/<subject>.png
 *   --preset "Oak Medium" (tree)  --scene "Hill Line" (terrain)  --seed 1  --yaw 35  --pitch (degrees)  --size 800x600  --out shots/render
 * Shows form, proportion, placement and missing or broken geometry. Not the app's look: no textures, materials, snow shading, fog or GI; leaf cards are solid, so crowns look denser.
 * Exit 1 when a generator throws, a mesh is empty or not finite, or nothing lands in the image.
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { register } from 'node:module';
import { join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { writePng } from './audit/png.mjs';

/* the tree and texture code asks for a canvas at import time: a stand-in that draws nothing (as in graph/tree-silhouette.mjs) */
const ctx = () =>
 new Proxy(function () {}, {
  get: (t, k) => (/^create(Linear|Radial)Gradient$/.test(k) ? () => ({ addColorStop() {} }) : k === 'getImageData' || k === 'createImageData' ? (...a) => ({ data: new Uint8ClampedArray(a.at(-2) * a.at(-1) * 4) }) : () => {}),
  set: () => true
 });
const el = () => {
 const on = {};
 return { getContext: ctx, style: {}, width: 0, height: 0, addEventListener: (k, f) => (on[k] = f), removeEventListener() {}, set src(v) { setTimeout(() => on.error?.(new Error('no images')), 0); } };
};
globalThis.document = { createElement: el, createElementNS: el };
globalThis.location = { protocol: 'http:' };
globalThis.window = globalThis;
register('./graph/legacyHook.mjs', import.meta.url);
const { registry, imp, allScenes, evalScene, G, Evaluator } = await import('./graph/sceneLib.mjs');
const { rootDir } = await import('./graph/loadNodes.mjs');

/* part -> linear colour. Tree vertex colours are tints over a texture, so they multiply it; elsewhere vertex colours replace it */
const COLOR = { bark: [0.09, 0.055, 0.03], leaves: [0.05, 0.16, 0.045], snow: [0.82, 0.845, 0.87], cones: [0.12, 0.06, 0.025], wall: [0.45, 0.36, 0.27], roof: [0.16, 0.07, 0.05], ground: [0.5, 0.52, 0.55] };

/* a BufferGeometry or a graph Geometry as { P, I, C, base } */
const part = (g, base, tint = false) => ({ P: g.attributes?.position.array ?? g.position, I: g.attributes ? g.index?.array : g.index, C: g.attributes?.color?.array ?? g.attrs?.color, base: COLOR[base], tint });

const SUBJECTS = {
 async tree(o) {
  const { PRESETS } = await imp('src/gen/trees.js');
  if (!PRESETS.includes(o.preset)) throw new Error(`unknown preset "${o.preset}": ${PRESETS.join(', ')}`);
  const { groupVariant } = await imp('src/graph/sinks/groupGeo.js');
  const v = groupVariant({ preset: o.preset, snow: 0, twigs: 1, branches: 1, leaves: true, scale: 1 }, o.seed, 0, null, { needleTex: () => ({}), frostTex: () => ({}), twigTex: () => ({ map: {} }) });
  if (!v) throw new Error(`no species group for "${o.preset}"`);
  return Object.entries({ b: 'bark', l: 'leaves', s: 'snow', co: 'cones' }).filter(([k]) => v[k]?.attributes.position.count).map(([k, c]) => part(v[k], c, true));
 },
 async town(o) {
  const { TiledField } = await imp('src/graph/core/tiles.js');
  const { setExternal } = await imp('src/graph/lib/externals.js');
  const { specFromLot } = await imp('src/graph/lib/buildingPipeline.js');
  const { buildingMesh } = await imp('src/gen/buildings.js');
  const flat = () => new TiledField({ nx: 200, nz: 200, x0: -400, z0: -400, cell: 4, tile: 32 });
  setExternal('height', flat());
  setExternal('river', flat());
  const { graph } = G.loadGraph(JSON.parse(readFileSync(join(rootDir, 'src/graph/graphs/town-old.json'), 'utf8')), registry);
  const ev = new Evaluator(graph, { reg: registry });
  const r = ev.evaluate({ seed: o.seed });
  const lots = r.out.get('specs')?.specs;
  if (!lots?.length) throw new Error('the town graph gave no lots');
  return lots.flatMap(l => Object.entries(buildingMesh(specFromLot(l, { sample: () => 0 }), 0).g).map(([k, g]) => part(g, /slate|tile|thatch|roof/.test(k) ? 'roof' : 'wall')));
 },
 async terrain(o) {
  const sc = allScenes().find(s => s.name === 'preset:' + o.scene);
  if (!sc) throw new Error(`unknown scene "${o.scene}"`);
  const { graph, r } = evalScene({ ...sc, objs: [] }, o.seed);
  const id = [...r.out.keys()].find(k => G.nodeOf(graph, k).type === 'terrain.mesh');
  if (!id) throw new Error(`"${o.scene}" has no terrain.mesh node`);
  return [part(r.out.get(id).mesh, 'ground')];
 }
};

/* perspective camera on the bounding box, depth buffer, one sun + ambient, flat two-sided normals, 2x2 samples per pixel */
function draw(parts, { w, h, yaw, pitch }) {
 const lo = [1 / 0, 1 / 0, 1 / 0];
 const hi = [-1 / 0, -1 / 0, -1 / 0];
 for (const { P } of parts) {
  if (!P?.length) throw new Error('empty mesh');
  for (let i = 0; i < P.length; i++) {
   if (!Number.isFinite(P[i])) throw new Error('mesh position is not finite');
   if (P[i] < lo[i % 3]) lo[i % 3] = P[i];
   if (P[i] > hi[i % 3]) hi[i % 3] = P[i];
  }
 }
 if (!parts.length) throw new Error('empty mesh');
 const [sy, cy, sp, cp] = [Math.sin(yaw), Math.cos(yaw), Math.sin(pitch), Math.cos(pitch)];
 const mid = lo.map((a, k) => (a + hi[k]) / 2);
 /* view axes: x right, y up, z away from the camera */
 const view = (x, y, z) => {
  const [a, b, c] = [x - mid[0], y - mid[1], z - mid[2]];
  const f = a * sy + c * cy;
  return [a * cy - c * sy, b * cp - f * sp, -b * sp - f * cp];
 };
 const W = w * 2;
 const H = h * 2;
 const ty = Math.tan((35 * Math.PI) / 360) * 0.94; /* 6 % margin */
 const tx = (ty * w) / h;
 /* the closest distance that keeps every vertex in frame */
 let dist = 0;
 for (const { P } of parts) {
  for (let i = 0; i < P.length; i += 3) {
   const [x, y, z] = view(P[i], P[i + 1], P[i + 2]);
   dist = Math.max(dist, Math.abs(x) / tx - z, Math.abs(y) / ty - z);
  }
 }
 const px = (W / 2 / tx) * 0.94;
 const depth = new Float32Array(W * H); /* 1 / distance: larger is nearer, 0 = background */
 const rgb = new Float32Array(W * H * 3);
 const sun = [-0.62, 0.48, 0.62]; /* fairly low, so gentle relief still shades */
 let tris = 0;
 for (const { P, I, C, base, tint } of parts) {
  const n = P.length / 3;
  const X = new Float32Array(n);
  const Y = new Float32Array(n);
  const Q = new Float32Array(n);
  for (let i = 0; i < n; i++) {
   const [x, y, z] = view(P[i * 3], P[i * 3 + 1], P[i * 3 + 2]);
   Q[i] = 1 / (z + dist);
   X[i] = W / 2 + x * Q[i] * px;
   Y[i] = H / 2 - y * Q[i] * px;
  }
  const m = I?.length ? I.length : n;
  for (let t = 0; t < m; t += 3) {
   const [a, b, c] = I?.length ? [I[t], I[t + 1], I[t + 2]] : [t, t + 1, t + 2];
   const area = (X[b] - X[a]) * (Y[c] - Y[a]) - (X[c] - X[a]) * (Y[b] - Y[a]);
   if (!area) continue;
   tris++;
   const [ux, uy, uz, vx, vy, vz] = [P[b * 3] - P[a * 3], P[b * 3 + 1] - P[a * 3 + 1], P[b * 3 + 2] - P[a * 3 + 2], P[c * 3] - P[a * 3], P[c * 3 + 1] - P[a * 3 + 1], P[c * 3 + 2] - P[a * 3 + 2]];
   let [nx, ny, nz] = [uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx];
   const s = (view(nx + mid[0], ny + mid[1], nz + mid[2])[2] > 0 ? -1 : 1) / (Math.hypot(nx, ny, nz) || 1); /* two-sided: the normal faces the camera */
   [nx, ny, nz] = [nx * s, ny * s, nz * s];
   const light = 0.2 + 0.1 * ny + 0.7 * Math.max(0, nx * sun[0] + ny * sun[1] + nz * sun[2]);
   const col = [0, 1, 2].map(k => (C ? (C[a * 3 + k] + C[b * 3 + k] + C[c * 3 + k]) / 3 : 1) * (C && !tint ? 1 : base[k]) * light);
   const x1 = Math.min(W - 1, Math.floor(Math.max(X[a], X[b], X[c])));
   const y1 = Math.min(H - 1, Math.floor(Math.max(Y[a], Y[b], Y[c])));
   for (let y = Math.max(0, Math.floor(Math.min(Y[a], Y[b], Y[c]))); y <= y1; y++) {
    for (let x = Math.max(0, Math.floor(Math.min(X[a], X[b], X[c]))); x <= x1; x++) {
     const [qx, qy] = [x + 0.5, y + 0.5];
     const wb = ((qx - X[a]) * (Y[c] - Y[a]) - (X[c] - X[a]) * (qy - Y[a])) / area;
     const wc = ((X[b] - X[a]) * (qy - Y[a]) - (qx - X[a]) * (Y[b] - Y[a])) / area;
     if (wb < 0 || wc < 0 || wb + wc > 1) continue;
     const d = Q[a] + wb * (Q[b] - Q[a]) + wc * (Q[c] - Q[a]);
     const p = y * W + x;
     if (d > depth[p]) (depth[p] = d), rgb.set(col, p * 3);
    }
   }
  }
 }
 const out = Buffer.alloc(w * h * 3);
 let hit = 0;
 for (let y = 0; y < h; y++) {
  for (let x = 0; x < w; x++) {
   const s = [0, 1, W, W + 1].map(k => y * 2 * W + x * 2 + k);
   if (s.some(p => depth[p])) hit++;
   for (let k = 0; k < 3; k++) {
    const v = s.reduce((sum, p) => sum + (depth[p] ? Math.min(1, rgb[p * 3 + k]) : 0.72), 0) / 4;
    out[(y * w + x) * 3 + k] = Math.round(255 * (v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055));
   }
  }
 }
 if (!hit) throw new Error('nothing landed in the image');
 return { png: writePng(w, h, out), tris, fill: (100 * hit) / (w * h) };
}

const { values: v, positionals } = parseArgs({
 allowPositionals: true,
 options: { preset: { type: 'string', default: 'Oak Medium' }, scene: { type: 'string', default: 'Hill Line' }, seed: { type: 'string', default: '1' }, yaw: { type: 'string', default: '35' }, pitch: { type: 'string' }, size: { type: 'string', default: '800x600' }, out: { type: 'string', default: join(rootDir, 'shots/render') } }
});
const PITCH = { tree: 8, town: 35, terrain: 30 };
const [w, h] = v.size.split('x').map(Number);
if (!(w > 0 && h > 0)) throw new Error('--size is WIDTHxHEIGHT');
mkdirSync(v.out, { recursive: true });
for (const name of positionals.length ? positionals : Object.keys(SUBJECTS)) {
 const t = performance.now();
 try {
  if (!Object.hasOwn(SUBJECTS, name)) throw new Error(`unknown subject, use ${Object.keys(SUBJECTS).join(', ')}`);
  const r = draw(await SUBJECTS[name]({ preset: v.preset, scene: v.scene, seed: +v.seed }), { w, h, yaw: (+v.yaw * Math.PI) / 180, pitch: (+(v.pitch ?? PITCH[name]) * Math.PI) / 180 });
  const file = resolve(v.out, name + '.png');
  writeFileSync(file, r.png);
  console.log(`${name}: ${r.tris} triangles, ${r.fill.toFixed(0)} % of the image, ${((performance.now() - t) / 1000).toFixed(1)} s -> ${file}`);
 } catch (e) {
  console.error(`FAIL ${name}: ${e.message}`);
  process.exitCode = 1;
 }
}
