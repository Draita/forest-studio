// ---------- terrain field: analytic height H (hills, drifts, lake basin, spit, sculpt offsets), rendered height Ht / Hg, terrain tint tCol, carve ----------
import * as THREE from 'three/webgpu';
import { GT } from './gen/terrain.js';
import { sstep } from './lib/util.js';
import { makeTerrain, SPS, SPT, SPL, SPU } from './graph/lib/terrainH.js';
import { S } from './state.js';
import { objs } from './view.js';
import { terrain, lifeQ, warmBVH, EV, drawElev } from './main.js';

// the terrain's simplex noise, reseeded by buildTerrain
export let noise;
// sculpted offsets on the 301×301 terrain grid (3 m cells), saved as base64 Int16 centimetres in S.terrain.sculpt
export const N1 = 301;
export let SC = new Float32Array(N1 * N1),
 scKey = '';
// bilinear sample of a value per 301×301 grid vertex (3 m cells over -450..450); undefined off the grid
export const bil = (A, x, z) => {
 const gx = (x + 450) / 3,
  gz = (z + 450) / 3,
  i = Math.floor(gx),
  k = Math.floor(gz);
 if (i < 0 || k < 0 || i >= 300 || k >= 300) return;
 const fx = gx - i,
  fz = gz - k,
  a = k * N1 + i;
 return (A[a] * (1 - fx) + A[a + 1] * fx) * (1 - fz) + (A[a + N1] * (1 - fx) + A[a + N1 + 1] * fx) * fz;
};
const scAt = (x, z) => bil(SC, x, z) ?? 0;
export function scEnc() {
 const q = Int16Array.from(SC, v => Math.round(v * 100));
 if (q.every(v => !v)) return '';
 const b = new Uint8Array(q.buffer);
 let t = '';
 for (let i = 0; i < b.length; i += 8192) t += String.fromCharCode(...b.subarray(i, i + 8192));
 return btoa(t);
}
export function scDec(t) {
 SC = new Float32Array(N1 * N1);
 if (!t) return;
 const b = Uint8Array.from(atob(t), c => c.charCodeAt(0));
 const q = new Int16Array(b.buffer, 0, b.length >> 1);
 q.forEach((v, i) => (SC[i] = v / 100));
}
/* H, tCol and lakeLo are graph/lib/terrainH.js (one copy of the height function, also what the legacy.terrain node runs); rebuilt when the noise, the settings object, the sculpt grid or the lake hook is swapped */
let TH, thN, thT, thS, thL;
const th = () => (TH && thN === noise && thT === S.terrain && thS === SC && thL === lakeH ? TH : (thN = noise, thT = S.terrain, thS = SC, thL = lakeH, (TH = { ...makeTerrain(S.terrain, { noise, SC, GT, lakeH, scAt, hf: () => HF }), tc: null })));
export const lakeLo = a => th().lakeLo(a);
// spit constants (the lake spit itself is in terrainH): root / tip in lakeR units from the lake centre
export { SPS, SPT, SPL, SPU };
// painted lakes' height change: water.js registers lkH here (identity until then)
let lakeH = (x, z, h) => h;
export const setLakeH = f => (lakeH = f);
export function H(x, z) {
 return th().H(x, z) + (GT.fd ? (bil(GT.fd, x, z) ?? 0) : 0); /* the faired river banks (GT.fairBanks): trees, brushes and gizmos stand on the drawn grid */
}
// terrain vertex tint, see terrainH.tCol (Ht = the rendered height below)
export const tCol = (x, z, h0) => (th().tc ||= th().tCol(Ht))(x, z, h0);
// terrain height exactly as rendered, so patches sit flush on it: the fine lake-bank skirt where it covers (BANK), else the 3 m triangle grid (Hg)
export var BANK = null,
 SINK = null,
 HF = false;
// main.js and the shore builder swap these through setters (imported bindings are read-only)
export const setNoise = n => (noise = n),
 setBank = f => (BANK = f),
 setSink = a => (SINK = a),
 setHF = b => (HF = b),
 setScKey = k => (scKey = k);
export function Ht(x, z) {
 return BANK?.(x, z) ?? GT.ht(x, z, Hg) ?? Hg(x, z);
}
export const groundN = () => terrain.geometry.attributes.normal.array; /* the drawn window ground's normals, relief included */
export function Hg(x, z) {
 const gx = (x + 450) / 3,
  gz = (z + 450) / 3,
  ix = Math.floor(gx),
  iz = Math.floor(gz),
  fx = gx - ix,
  fz = gz - iz,
  b = terrain.geometry.userData.base,
  h = (i, k) => (i < 0 || i > 300 || k < 0 || k > 300 ? undefined : b?.[(k * 301 + i) * 3 + 1]) ?? H(-450 + i * 3, -450 + k * 3);
 return fx + fz <= 1
  ? h(ix, iz) + (h(ix + 1, iz) - h(ix, iz)) * fx + (h(ix, iz + 1) - h(ix, iz)) * fz
  : h(ix + 1, iz + 1) + (h(ix, iz + 1) - h(ix + 1, iz + 1)) * (1 - fx) + (h(ix + 1, iz) - h(ix + 1, iz + 1)) * (1 - fz);
}
// sink terrain vertices under each footprint patch; only vertices a full cell inside the patch, so every moved triangle stays covered
export function carve() {
 const g = terrain.geometry,
  p = g.attributes.position,
  b = g.userData.base;
 if (!b) return;
 p.array.set(b);
 g.computeVertexNormals(); /* from the unsunk grid: the hidden sinks below no longer tilt their visible neighbours' normals */
 const v = new THREE.Vector3();
 SINK?.forEach(i => p.setY(i, b[i * 3 + 1] - 1.5));
 GT.snk?.forEach(i => p.setY(i, b[i * 3 + 1] - 3)); // under the fine lake-bank skirt / stream ribbon
 for (const o of objs.children)
  for (const r of o.userData.rects ?? []) {
   const inv = o.matrixWorld.clone().invert(),
    g0 = c => Math.max(0, Math.floor((c - r.R + 450) / 3)),
    g1 = c => Math.min(N1 - 1, Math.ceil((c + r.R + 450) / 3)); // only the grid vertices within R of the object, not all 90k per rect
   for (let k = g0(o.position.z), k1 = g1(o.position.z); k <= k1; k++)
    for (let j = g0(o.position.x), j1 = g1(o.position.x); j <= j1; j++) {
     const i = k * N1 + j,
      x = b[i * 3],
      z = b[i * 3 + 2];
     if (Math.abs(x - o.position.x) > r.R || Math.abs(z - o.position.z) > r.R) continue;
     v.set(x, 0, z).applyMatrix4(inv);
     if (v.x > r.x0 + 4.3 && v.x < r.x1 - 4.3 && v.z > r.z0 + 4.3 && v.z < r.z1 - 4.3) p.setY(i, b[i * 3 + 1] - 0.4);
    }
  }
 // planar world-XZ UVs (matches tree wells / bough snow), once per grid; per-row arc-length UVs sheared and left a seam cross through the centre lines
 const uv = g.attributes.uv;
 if (!g.userData.uvW) {
  for (let i = 0; i < p.count; i++) uv.setXY(i, 0.5 + b[i * 3] / 900, 0.5 - b[i * 3 + 2] / 900);
  uv.needsUpdate = g.userData.uvW = true;
 }
 lifeQ();
 p.needsUpdate = true;
 for (let i = 0, N = g.attributes.normal.array; i < p.count; i++) bumpN(N, i, b[i * 3], b[i * 3 + 2], p.getY(i));
 g.computeBoundingSphere();
 g.boundsTree = null;
 warmBVH();
 if (EV.on) drawElev();
}
// snow settling relief as shading only (the 3 m grid can't carry it as height; finer octaves in H() crease the facets): uneven settling hummocks ~8-15 m and low
// wind dunes stretched across the drift wind (.52 rad), ±10 cm, tilt each grid normal by their gradient; editor and tracer both read the vertex normals
const hb = (x, z) => {
 const a = x * 0.8678 + z * 0.4969,
  b = z * 0.8678 - x * 0.4969;
 return noise(x / 7 + 13, z / 7 - 29) * 0.065 + noise(x / 4.2 - 7, z / 4.2 + 3) * 0.03 + noise(a / 5.5 + 61, b / 16) * 0.07;
};
export function bumpN(A, i, x, z, h) {
 if (h < -0.7) return;
 const tk = S.terrain.tex ?? 1,
  gx = (hb(x + 0.5, z) - hb(x - 0.5, z)) * tk,
  gz = (hb(x, z + 0.5) - hb(x, z - 0.5)) * tk,
  nx = A[i * 3] - gx * A[i * 3 + 1],
  ny = A[i * 3 + 1],
  nz = A[i * 3 + 2] - gz * A[i * 3 + 1],
  l = Math.hypot(nx, ny, nz);
 A[i * 3] = nx / l;
 A[i * 3 + 1] = ny / l;
 A[i * 3 + 2] = nz / l;
}
// snow depth (m) at x, z for a stand's snow amount sn: base + the drifts' share of H
export const snDepth = (x, z, sn) => {
 const T0 = S.terrain,
  d0 = T0.drifts,
  h = H(x, z);
 T0.drifts = 0;
 const h0 = H(x, z);
 T0.drifts = d0;
 return 0.08 + 0.3 * sn + Math.min(1, Math.max(0, h - h0)) * 0.8;
};
