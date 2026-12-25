/* The macro world in Render mode. The raster meshes (chunks.js pool, ring.js) stay out of the tracer: compiled into its kernels, their ground rule (~100 noise calls) took minutes and ran the GPU
   out of memory. While it traces, the same camera quadtree stands in as two plain meshes, with the ground colour (snow, rock, rivers, far canopy) drawn top-down by the rasterizer into two maps:
   NEAR m round the camera and the whole 10 km. The map shares the chunks' uv (0.5 + x / 900, 0.5 - z / 900), which the 450 m window ground also has, so it wears the near map too.
   The far ring (ring.js) gets two maps of its own the same way; the forest is real instanced trees (forestPT.js) to the canopy's edge, forest colour on the ground past it. Not drawn: the rock blocks. Only for a real render: the Live GI build also runs cardMats(true) and must not pay for this. */
import * as THREE from 'three/webgpu';
import { uniform } from 'three/tsl';
import { snowMat } from '../snowmat.js';
import { macro } from './world.js';
import { MF } from './field.js';
import { fillChunk, groundNodes, rockT, chunkEnv } from './chunks.js';
import { photoReady } from './rockPhoto.js';
import { tileWant } from './rockTiles.js';
import { buildTileSet, sinkChunks, tileTiers, tileBytes, TILE_ATLAS_PX, TILE_PAGES, TILE_VIS_R } from './tracerTiles.js';
import { tangents, clipSquare, snowNear } from './tracerGround.js';
import { planSteep, faceData, growPositions, CUT, PAD } from './tracerSteep.js';
import { ringPT, ringBake, RSPLIT } from './ring.js';
import { treesOn, treesOff } from './forestPT.js';
import { rocksPT, rocksPTOff } from './rockMesh.js';
import { floorUpdate } from './floor.js';
import { ROOT, NV, NC, chunkIndex, selectChunks } from './chunkgrid.js';
import LOOK from './presets/look.json' with { type: 'json' };
import { footprint, planBands, steepTiers, pixelAt, horizonTable, cameraVis, HALF_W } from './tracerPlan.js';

/* the lift of band i of n (nearest first) along its normals: 3 cm for the nearest down to 1.2 cm for the farthest. A band must lie above the coarser ones (and the top tiles), but its edge over a steep face (unlifted atlas) opens a slit as wide as the lift, which Render shows as a dark crack: 0.5 m with 3 cm a band over 17 bands */
export const BAND_LIFT = (i, n) => 0.012 + (0.018 * (n - 1 - i)) / Math.max(1, n - 1);
const PIC_W = 1500, DMAX = 5200, BAND_TEXELS = 32e6; /* the picture width the texels are sized for, the reach of the bands and steep tiers, the band memory (128 MB; the steep atlases add at most 176) */
const GROUND_TIERS = [[50, 24, 40, 2048], [200, 50, 12, 4096], [600, 120, 3.5, 4096], [Infinity, 240, 0.8, 2048]];
const CAP = 300, NEAR = 2500, SMALL = 240; /* SMALL: the sharp tile round the camera, 240 m in 4096 px = 5.9 cm a texel */
const texel = uniform(1); /* the bake's texel size in m: groundNodes fades terms finer than ~2 texels to their mean (chunks.js toMean) */
const eye = uniform(new THREE.Vector3()); /* the render camera: the rule's detail fades with the distance to it, not to the top-down bake camera */
let tiles = [], bakeMat = null, ringMat = null, win = null, key = '', snowT = null;
const tanAdded = []; /* geometries that got a tangent attribute for Render (taken off again in tracerOff) */
const held = []; /* [mesh, its own material array] */

/* a bake target with a depth buffer of its own, freed with free() after the bake: the tracer reads only the colour, and 4096 px of depth is 64 MB */
function target(w, h) {
 const rt = new THREE.RenderTarget(w, h, { generateMipmaps: false }), z = (rt.depthTexture = new THREE.DepthTexture(w, h));
 rt.texture.colorSpace = THREE.SRGBColorSpace;
 return { rt, free: () => z.dispose() };
}

/* the baked colour maps and their meshes: only while Render needs them. key goes with them, so the next Render builds anew */
export function tracerFree(scene) {
 tracerOff(scene);
 freeTiles();
}
function freeTiles() {
 tiles.forEach(t => (t.mesh.geometry.dispose(), t.mesh.material.dispose(), t.nm?.dispose(), t.rt.dispose()));
 tiles = [];
 key = '';
 win?.dispose();
 win = null;
}

function geometry(sel) {
 const n = sel.length * NV, ci = chunkIndex(), g = new THREE.BufferGeometry(), I = new Uint32Array(sel.length * ci.length), A = {};
 for (const [k, w] of [['position', 3], ['normal', 3], ['color', 3], ['uv', 2], ['cf', 3]]) g.setAttribute(k, (A[k] = new THREE.BufferAttribute(new Float32Array(n * w), w)));
 sel.forEach((c, s) => {
  const at = k => A[k].array.subarray(s * NV * A[k].itemSize, (s + 1) * NV * A[k].itemSize);
  fillChunk(c, { pos: at('position'), nor: at('normal'), col: at('color'), uv: at('uv') }, at('cf'), true, true);
  for (let i = 0; i < ci.length; i++) I[s * ci.length + i] = ci[i] + s * NV;
 });
 g.setIndex(new THREE.BufferAttribute(I, 1));
 g.setAttribute('tangent', new THREE.BufferAttribute(tangents(A.position.array, A.normal.array, n, -1), 4));
 return g;
}

/* the snow relief of Live's ground (chunks.js sN1 / sN2) as plain normal maps: the 80 m scan alone for the big tile (the uv is the chunks' 900 m one, repeat 900 / 80, negative in v: the map's v runs with +z
   there, and the tangent's w is -1 to match), and the scan combined with its quarter turn at 20 m for the sharp tile; normalScale 2 is Live's strength. null until the scan has loaded. */
function snowTex() {
 const s = rockT.sn;
 if (!s.image || !(s.image.width > 1) || s.image.complete === false) return snowT;
 if (snowT) return snowT;
 const rep = 900 / 80, set = t => (t.wrapS = t.wrapT = THREE.RepeatWrapping, t.repeat.set(rep, -rep), t.offset.set(-0.5 * rep, 0.5 * rep), t.colorSpace = THREE.NoColorSpace, t.anisotropy = 1, t.needsUpdate = true, t);
 const base = set(s.clone()), w = s.image.width, h = s.image.height, c = document.createElement('canvas');
 c.width = w;
 c.height = h;
 const g = c.getContext('2d', { willReadFrequently: true });
 g.drawImage(s.image, 0, 0);
 const d = g.getImageData(0, 0, w, h), o = snowNear(d.data, w, h);
 g.putImageData(new ImageData(o, w, h), 0, 0);
 return (snowT = { base, near: set(new THREE.CanvasTexture(c)) });
}

/* the near tile's triangles cut to a square (see tracerGround.js clipSquare), lifted 3 cm so they lie over the big tile */
function clipped(gs, x0, z0, size, z1 = z0 + size, lift = 0.03, x1 = x0 + size) {
 const parts = gs.map(g => {
  const a = g.attributes, A = {};
  for (const k of ['position', 'normal', 'color', 'uv', 'cf']) A[k] = [a[k].array, a[k].itemSize];
  return clipSquare(A, g.index.array, x0, z0, x1, z1, lift);
 }).filter(r => r.n), n = parts.reduce((q, r) => q + r.n, 0), g = new THREE.BufferGeometry();
 if (!n) return null;
 for (const k of ['position', 'normal', 'color', 'uv', 'cf']) {
  const w = parts[0].A[k][1], arr = new Float32Array(n * w);
  let o = 0;
  for (const r of parts) (arr.set(r.A[k][0], o), (o += r.A[k][0].length));
  g.setAttribute(k, new THREE.BufferAttribute(arr, w));
 }
 const N = g.attributes.normal.array;
 for (let i = 0; i < n; i++) { const l = Math.hypot(N[i * 3], N[i * 3 + 1], N[i * 3 + 2]) || 1; N[i * 3] /= l; N[i * 3 + 1] /= l; N[i * 3 + 2] /= l; }
 g.setAttribute('tangent', new THREE.BufferAttribute(tangents(g.attributes.position.array, N, n, -1), 4));
 return g;
}

/* Steep ground (normal.y < CUT) leaves the top tiles: the triangles of all the tile geometries are merged, planned into patches (tracerSteep.js) and drawn from two atlases, each patch baked by an orthographic
   camera looking along the patch's own normal with the same bakeMat (groundNodes works in world position, so the colour at a point equals the top bake's). Returns the top-only geometries (same attributes,
   fewer indices) and the steep meshes. Only plain materials are traced; the bakes run in one small submit per patch. */
function steepSplit(R, gs, p, so = {}) {
 const parts = gs.map(g => ({ g, nv: g.attributes.position.count, nt: g.index.count / 3 })), NVt = parts.reduce((q, x) => q + x.nv, 0), NT = parts.reduce((q, x) => q + x.nt, 0), K = ['position', 'normal', 'color', 'uv', 'cf'];
 const M = {}, I = new Uint32Array(NT * 3);
 for (const k of K) { const w = gs[0].attributes[k].itemSize; M[k] = new Float32Array(NVt * w); let o = 0; for (const x of parts) (M[k].set(x.g.attributes[k].array, o), (o += x.g.attributes[k].array.length)); }
 { let vo = 0, to = 0; for (const x of parts) { for (let i = 0; i < x.nt * 3; i++) I[to * 3 + i] = x.g.index.array[i] + vo; x.to = to; vo += x.nv; to += x.nt; } }
 const tS = parts.length > 2 ? parts[0].nt + parts[1].nt : NT; /* the third part is the rock tiles: every triangle of it is patched (tracerSteep.js tile) */
 const plan = planSteep(M.position, M.normal, I, NT, { cx: p.x, cz: p.z, ...so, ...(so.tile && { tile: { ...so.tile, force: t => t >= tS } }) });
 const tops = parts.map(x => {
  const keep = []; for (let t = x.to; t < x.to + x.nt; t++) if (!plan.steep[t]) keep.push(I[t * 3] - (x.to ? 0 : 0), I[t * 3 + 1], I[t * 3 + 2]);
  const off = parts.slice(0, parts.indexOf(x)).reduce((q, y) => q + y.nv, 0), g = new THREE.BufferGeometry();
  for (const k of [...K, 'tangent']) if (x.g.attributes[k]) g.setAttribute(k, x.g.attributes[k]);
  g.setIndex(new THREE.BufferAttribute(Uint32Array.from(keep, v => v - off), 1));
  return g;
 });
 const col = new THREE.Color(), acc = [0, 0, 0]; let na = 0;
 const meshes = plan.atlases.map((at, ai) => {
  if (!at.nv) return null;
  const g = new THREE.BufferGeometry(), b = new THREE.BufferGeometry();
  for (const k of K) { const w = M[k].length / NVt, arr = new Float32Array(at.nv * w); for (let i = 0; i < at.nv; i++) for (let c = 0; c < w; c++) arr[i * w + c] = M[k][at.src[i] * w + c]; b.setAttribute(k, new THREE.BufferAttribute(arr, w)); if (k !== 'uv') g.setAttribute(k, b.attributes[k]); }
  g.setAttribute('uv', new THREE.BufferAttribute(at.uv, 2));
  g.setAttribute('tangent', new THREE.BufferAttribute(at.tan, 4));
  const C = b.attributes.color.array; for (let i = 0; i < at.nv; i += 7) { acc[0] += C[i * 3]; acc[1] += C[i * 3 + 1]; acc[2] += C[i * 3 + 2]; na++; }
  return { at, g, b };
 });
 if (na) col.setRGB(acc[0] / na, acc[1] / na, acc[2] / na);
 const out = meshes.map((m, ai) => {
  if (!m) return null;
  const { at, g, b } = m, { rt, free } = target(at.PX, at.PX), cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 1, 10), sc = new THREE.Scene(), me = new THREE.Mesh(b, bakeMat), pad = new THREE.BufferGeometry();
  for (const k of K) pad.setAttribute(k, k === 'position' ? new THREE.BufferAttribute(growPositions(at, b.attributes.position.array), 3) : b.attributes[k]);
  me.frustumCulled = false;
  sc.add(me);
  const prt = R.getRenderTarget(), pc = R.getClearColor(new THREE.Color()), pa = R.getClearAlpha(), pt = R.toneMapping, ac = R.autoClear;
  R.toneMapping = THREE.NoToneMapping;
  R.autoClear = false;
  R.setClearColor(col, 1); /* the pad texels outside a patch's triangles: the average ground colour (a clear cannot be scissored) */
  R.setRenderTarget(rt);
  R.clear();
  rt.scissorTest = true;
  const d = at.dens;
  for (const q of at.patches) {
   const dq = d * (q.k || 1), dr = dq * q.fr, du = dq * q.fu, r = q.rect, o = q.origin, L = q.maxD + 10; /* the tile atlas: each patch has its own texels per metre (q.k; q.fr and q.fu of them along its axes, fewer where the face is seen at a grazing angle) */
   cam.left = q.minR - PAD / dr; cam.right = cam.left + r.w / dr; cam.top = q.maxU + PAD / du; cam.bottom = cam.top - r.h / du; cam.near = 1; cam.far = L - q.minD + 10;
   texel.value = 1 / Math.sqrt(dr * du);
   cam.up.set(...q.up);
   cam.position.set(o[0] + q.dir[0] * L, o[1] + q.dir[1] * L, o[2] + q.dir[2] * L);
   cam.lookAt(o[0], o[1], o[2]);
   cam.updateProjectionMatrix();
   cam.updateMatrixWorld();
   rt.viewport.set(r.x, r.y, r.w, r.h);
   rt.scissor.set(r.x, r.y, r.w, r.h);
   R.setRenderTarget(rt);
   /* first the faces grown by the pad width (growPositions), so every texel a bilinear read can touch holds the face's own colour (the average ground colour there showed as white lines), then the faces in place */
   for (const bb of [pad, b]) {
    me.geometry = bb;
    bb.setDrawRange(q.start * 3, q.count * 3);
    R.clearDepth();
    R.render(sc, cam);
   }
  }
  pad.dispose();
  b.dispose();
  free();
  rt.scissorTest = false;
  R.autoClear = ac;
  R.setRenderTarget(prt);
  R.setClearColor(pc, pa);
  R.toneMapping = pt;
  /* rock detail where the texel is finer than a few decimetres: the rock normal map at about 3 m a repeat (atlas uv is metres / (PX / dens)) */
  let nm = null;
  if (ai < 2 && rockT.n?.image && rockT.n.image.width > 1) { nm = rockT.n.clone(); nm.wrapS = nm.wrapT = THREE.RepeatWrapping; nm.repeat.set(at.PX / d / 3, at.PX / d / 3); nm.colorSpace = THREE.NoColorSpace; nm.needsUpdate = true; }
  const mesh = new THREE.Mesh(g, new THREE.MeshPhysicalMaterial({ map: rt.texture, roughness: 0.85, side: THREE.DoubleSide, ...(nm && { normalMap: nm, normalScale: new THREE.Vector2(1, 1) }) }));
  mesh.name = at.tile ? 'macroTracerRockTiles' + ai : 'macroTracerSteep' + ai;
  return { mesh, rt, nm };
 }).filter(Boolean);
 return { tops, out, plan };
}

/* a non-indexed geometry (the clipped sharp tile) without its steep triangles */
/* a band triangle turned away from the camera is not lifted (lift L, camera cam): a ray grazing a crest by less than the lift hit the lifted far side from behind (a back face first). It cannot be seen from the front anyway, and the top tile lies under it. */
function dropSteep(g, cam = null, L = 0) {
 const a = g.attributes, nt = a.position.count / 3, { F, A } = faceData(a.position.array, a.normal.array, null, nt), keep = [];
 for (let t = 0; t < nt; t++) if (A[t] && F[t * 3 + 1] >= CUT) keep.push(t);
 if (cam && L) { const P = a.position.array, Nn = a.normal.array; for (const t of keep) { const q = t * 9, f = F.subarray(t * 3, t * 3 + 3), mx = (P[q] + P[q + 3] + P[q + 6]) / 3, my = (P[q + 1] + P[q + 4] + P[q + 7]) / 3, mz = (P[q + 2] + P[q + 5] + P[q + 8]) / 3; if (f[0] * (cam.x - mx) + f[1] * (cam.y - my) + f[2] * (cam.z - mz) < 0) for (let k = 0; k < 3; k++) for (let d = 0; d < 3; d++) P[q + k * 3 + d] -= Nn[q + k * 3 + d] * L; } }
 const o = new THREE.BufferGeometry();
 for (const k of Object.keys(a)) { const w = a[k].itemSize, arr = new Float32Array(keep.length * 3 * w); keep.forEach((t, j) => arr.set(a[k].array.subarray(t * 3 * w, t * 3 * w + 3 * w), j * 3 * w)); o.setAttribute(k, new THREE.BufferAttribute(arr, w)); }
 return o;
}

/* the ground colour of these geometries over the square (x0, z0, size), from above */
function bake(R, geos, x0, z0, size, mat = bakeMat, PX = 4096, sizeZ = size, PXz = PX) {
 texel.value = size / PX;
 const { rt, free } = target(PX, PXz);
 const cam = new THREE.OrthographicCamera(-size / 2, size / 2, sizeZ / 2, -sizeZ / 2, 1, 20000), sc = new THREE.Scene();
 cam.position.set(x0 + size / 2, 10000, z0 + sizeZ / 2);
 cam.rotation.x = -Math.PI / 2; /* up = -z */
 cam.updateMatrixWorld();
 geos.forEach(g => {
  const m = new THREE.Mesh(g, mat);
  m.frustumCulled = false;
  sc.add(m);
 });
 const prt = R.getRenderTarget(), pc = R.getClearColor(new THREE.Color()), pa = R.getClearAlpha(), pt = R.toneMapping;
 R.toneMapping = THREE.NoToneMapping;
 R.setClearColor(0xffffff, 1);
 /* in small tiles, each its own submit: one 16 Mpx pass of this rule can outlast the GPU watchdog (device lost) */
 const T = 8, q = PX / T, qz = PXz / T, ac = R.autoClear;
 R.autoClear = false;
 rt.scissorTest = true;
 for (let i = 0; i < T * T; i++) {
  const x = (i % T) * q, y = ((i / T) | 0) * qz;
  rt.viewport.set(x, y, q, qz);
  rt.scissor.set(x, y, q, qz);
  cam.setViewOffset(PX, PXz, x, y, q, qz);
  R.setRenderTarget(rt);
  if (!i) R.clear();
  R.render(sc, cam);
 }
 R.autoClear = ac;
 R.setRenderTarget(prt);
 R.setClearColor(pc, pa);
 R.toneMapping = pt;
 free();
 const t = rt.texture;
 t.repeat.set(900 / size, -900 / sizeZ); /* row 0 = z0 (north) */
 t.offset.set((-450 - x0) / size, (450 - z0) / sizeZ);
 return rt;
}

function build(R, cam) {
 const p = cam.position, w = macro.world, ox = -w.wx - ROOT / 2, oz = -w.wz - ROOT / 2, nx = p.x - NEAR / 2, nz = p.z - NEAR / 2;
 eye.value.copy(p);
 floorUpdate(p.x, p.z, true); /* the forest floor round the render camera: its field is in the ground colour the bake below draws, its props are plain meshes the tracer takes as they are */
 bakeMat ??= groundNodes(new THREE.MeshBasicNodeMaterial({ vertexColors: true, color: '#fbfcfd', side: THREE.DoubleSide, fog: false }), false, eye, texel);
  /* the rock tiles within 80 m (tracerTiles.js): built first, the 1.2 m chunks follow them as in Live */
  let ts = null;
  if (photoReady() && !localStorage.getItem('noRockTiles')) { cam.updateMatrixWorld(); const e = cam.matrixWorld.elements, dl = Math.hypot(e[8], e[10]) || 1; ts = buildTileSet(chunkEnv(), p, { x: -e[8] / dl, z: -e[10] / dl }); if (!ts.tiles) ts = null; }
  const sel = selectChunks(-w.wx, -w.wz, p.x, p.y, p.z, CAP, macro.S.M(p.x, p.z), ts ? tileWant(ts.list) : null), near = c => c.x0 >= nx && c.z0 >= nz && c.x0 + c.size <= nx + NEAR && c.z0 + c.size <= nz + NEAR;
 const lists = [sel.filter(near), sel.filter(c => !near(c))], gs = lists.map(geometry);
 if (ts) lists.forEach((l, i) => sinkChunks(ts, l, gs[i].attributes.position.array, NV, NC, ox, oz)); /* the chunk under a tile goes 1 m down, as in Live */
 freeTiles();
 const sn = snowTex();
 /* from anywhere the colour texels go by distance inside the frustum (tracerPlan.js): bands of the footprint (marched against the ground, so what a nearer ridge hides is not baked) instead of the sharp tile, and steep atlases
    by slant distance only for faces that are in view, turned towards the camera and not hidden behind a nearer ridge (a horizon table): about one picture pixel (PIC_W wide) a texel to 5.2 km. Without a plan (the
    footprint does not fit its memory) the fixed tiers of the ground view stay. */
 let bands = null, so = {};
 macro.ptPlan = null;
 cam.updateMatrixWorld();
 const E = cam.matrixWorld.elements, tanV = Math.tan((cam.fov * Math.PI) / 360), B = { fwd: [-E[8], -E[9], -E[10]], right: [E[0], E[1], E[2]], up: [E[4], E[5], E[6]], tanV, tanH: tanV * cam.aspect }, Wp = (PIC_W * HALF_W) / B.tanH; /* pixelAt assumes a 35 mm lens */
 const rays = [];
 for (let j = 0; j <= 32; j++) for (let i = 0; i <= 32; i++) { const a = (i / 16 - 1) * B.tanH, b = (j / 16 - 1) * B.tanV, r = [0, 1, 2].map(k => B.fwd[k] + B.right[k] * a + B.up[k] * b), l = Math.hypot(...r); rays.push(r.map(v => v / l)); }
 bands = planBands(footprint(p, rays, macro.S.M, DMAX), { W: Wp, dmaxCap: DMAX, budget: BAND_TEXELS });
 if (bands && !bands.bands.length) bands = null; /* the camera sees no ground */
 const hz = horizonTable(p, macro.S.M, { maxD: DMAX });
 so = { cy: p.y, back: true, vis: cameraVis(p, B, hz, { widen: 1.25 }), tiers: bands ? steepTiers(bands.dmin, { W: Wp, n: 4, dmax: DMAX, px: [2048, 4096, 4096, 2048] }) : GROUND_TIERS };
 macro.ptPlan = bands && { bands: bands.bands.length, texels: bands.texels, mb: (bands.texels * 4) / 1048576, ratio: bands.ratio, k: bands.k };
 let tg = null;
 if (ts) { tg = new THREE.BufferGeometry(); for (const [k, w2] of [['position', 3], ['normal', 3], ['color', 3], ['uv', 2], ['cf', 3]]) tg.setAttribute(k, new THREE.BufferAttribute(ts[k === 'position' ? 'pos' : k === 'normal' ? 'nor' : k === 'color' ? 'col' : k], w2)); tg.setIndex(new THREE.BufferAttribute(ts.idx, 1)); so.tile = { tiers: tileTiers(ts.dmin, Wp), px: TILE_ATLAS_PX, pages: TILE_PAGES, vis: cameraVis(p, B, hz, { widen: 1.25, r: TILE_VIS_R }) }; }
 const sp = steepSplit(R, tg ? [...gs, tg] : gs, p, so), pages = sp.plan.atlases.filter(a => a.tile && a.nv).length;
 macro.ptTiles = ts && { tiles: ts.tiles, triangles: ts.nt, pages, geometryMB: ts.bytes / 1048576, atlasMB: tileBytes(pages) / 1048576 }; /* atlasMB: the baked pages and the tracer's own copies of them */
 tiles = [[nx, nz, NEAR], [ox, oz, ROOT]].map((q, i) => {
  const rt = bake(R, gs, ...q), mesh = new THREE.Mesh(sp.tops[i], new THREE.MeshPhysicalMaterial({ map: rt.texture, roughness: 0.85, side: THREE.DoubleSide, ...(sn && { normalMap: sn.base, normalScale: new THREE.Vector2(2, 2) }) }));
  mesh.name = 'macroTracer' + i;
  return { mesh, rt };
 });
 /* the sharp tile: 240 m round the camera (snapped to 50 m, like the rebuild key) in 4096 px, its own cut of the near geometry, the 80 m and 20 m snow relief combined */
 {
  const sx = Math.round(p.x / 50) * 50 - SMALL / 2, sz = Math.round(p.z / 50) * 50 - SMALL / 2, cg = bands ? null : clipped(gs, sx, sz, SMALL);
  if (cg) {
   const rt = bake(R, gs, sx, sz, SMALL), mesh = new THREE.Mesh(dropSteep(cg), new THREE.MeshPhysicalMaterial({ map: rt.texture, roughness: 0.85, side: THREE.DoubleSide, ...(sn && { normalMap: sn.near, normalScale: new THREE.Vector2(2, 2) }) }));
   mesh.name = 'macroTracerSharp';
   tiles.push({ mesh, rt });
  }
 }
 bands?.bands.forEach((b, i, all) => {
  const cg = clipped(gs, b.x0, b.z0, b.x1 - b.x0, b.z1, BAND_LIFT(i, all.length)); /* the finer, nearer band lies above the coarser one */
  if (!cg) return;
  const rt = bake(R, gs, b.x0, b.z0, b.x1 - b.x0, bakeMat, b.pw, b.z1 - b.z0, b.ph), mesh = new THREE.Mesh(dropSteep(cg, p, BAND_LIFT(i, all.length)), new THREE.MeshPhysicalMaterial({ map: rt.texture, roughness: 0.85, side: THREE.DoubleSide, ...(sn && { normalMap: sn.base, normalScale: new THREE.Vector2(2, 2) }) }));
  mesh.name = 'macroTracerBand' + i;
  tiles.push({ mesh, rt });
 });
 tiles.push(...sp.out); /* the steep patches */
 /* the ring: 8 m texels to 16 km, 29 m past it */
 const c = [macro.world.wx, macro.world.wz].map(v => -v), far = macro.hz ? ringPT() : null;
 ringMat ??= ringBake(eye);
 far?.forEach((g, i) => {
  const h = i ? 60000 : RSPLIT, rt = bake(R, [g], c[0] - h, c[1] - h, 2 * h, ringMat), mesh = new THREE.Mesh(g, new THREE.MeshPhysicalMaterial({ map: rt.texture, roughness: 0.9, side: THREE.DoubleSide }));
  mesh.name = 'horizonTracer' + i;
  tiles.push({ mesh, rt });
 });
 gs.forEach(g => g.dispose()); /* the bakes are done: their vertex buffers on the graphics card go, the tracer reads the arrays */
 win = new THREE.MeshPhysicalMaterial().copy(snowMat);
 win.map = tiles[0].rt.texture;
 win.color.set('#fff');
 Object.assign(win, { vertexColors: false, sheen: 0, clearcoat: 0, userData: {} }); /* tint and rock are in the map; sheen and coat would whiten the rock, sss (userData) would turn it blue next to the chunks */
}

export function tracerOff(scene) {
 tiles.forEach(t => scene.remove(t.mesh));
 treesOff(scene);
 rocksPTOff(scene);
 held.splice(0).forEach(([o, m, w]) => o.material === w && (o.material = m));
 tanAdded.splice(0).forEach(g => g.deleteAttribute('tangent'));
}

export function tracerOn(scene, cam, R) {
 tracerOff(scene);
 if (!MF.M || !macro.S) return freeTiles(); /* the world is off */
 const p = cam.position, keyOf = () => [macro.ver, !!macro.hz, macro.world.wx, macro.world.wz, ...[p.x, p.y, p.z].map(v => Math.round(v / (macro.ptTiles ? 10 : 50))), ...[cam.quaternion.x, cam.quaternion.y, cam.quaternion.z, cam.quaternion.w, cam.fov].map(v => Math.round(v * 40))].join(); /* the bands and the steep atlases follow where the camera looks (about 3 degrees a step) */
 if (keyOf() !== key) {
  build(R, cam);
  key = keyOf(); /* after the build: with rock tiles near the camera the step is 10 m, their texels go by the distance and the view */
 }
 tiles.forEach(t => scene.add(t.mesh));
 macro.ptTrees = treesOn(scene, cam); /* count, for checks */
 macro.ptRocks = rocksPT(scene, cam);
 /* the river banks: the plain snow with their own vertex colours, at any distance */
 scene.traverse(o => o.userData.ptMat && o.material !== o.userData.ptMat && (held.push([o, o.material, o.userData.ptMat]), (o.material = o.userData.ptMat)));
 /* the window ground wears the near map while the camera is close enough for the map to hold all of it */
 if (Math.max(Math.abs(p.x), Math.abs(p.z)) > NEAR / 2 - 450) return;
 scene.traverse(o => {
  if (!Array.isArray(o.material) || !o.material.includes(snowMat)) return;
  const w = o.material.map(m => (m === snowMat ? win : m));
  held.push([o, o.material, w]);
  o.material = w;
  /* the path tracer reads a normal map only where the geometry has tangents: the window ground has none, so it gets planar ones (its uv is the chunks' 900 m one) for as long as it is traced */
  const g = o.geometry, a = g?.attributes;
  if (a?.position && a.normal && a.uv && !a.tangent) (g.setAttribute('tangent', new THREE.BufferAttribute(tangents(a.position.array, a.normal.array, a.position.count, 1), 4)), tanAdded.push(g));
 });
}
