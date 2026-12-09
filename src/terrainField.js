// ---------- terrain field: analytic height H (hills, drifts, lake basin, spit, sculpt offsets), rendered height Ht / Hg, terrain tint tCol, carve ----------
import * as THREE from 'three/webgpu';
import { GT } from './gen/terrain.js';
import { sstep } from './lib/util.js';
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
 const q = new Int16Array(Uint8Array.from(atob(t), c => c.charCodeAt(0)).buffer);
 q.forEach((v, i) => (SC[i] = v / 100));
}
export const lakeLo = a => sstep(0.2, 0.8, -noise(Math.cos(a) * 3 + 7, Math.sin(a) * 3 + 3)); // low spots of the lake bank by angle (H and buildShore share it)
// spit: a low point (top ~70 cm above the water at the root, ~5 m wide, slight bend) from the far bank toward the default camera, crossing the water diagonally, its tip sinking into a shoal.
// Root / tip in lakeR units from the lake centre; spit() -> [distance from its axis (lakeR units), t along it]
export const SPS = [Math.cos(-1.91) * 1.06, Math.sin(-1.91) * 1.06],
 SPT = [Math.cos(-1.7) * 0.48, Math.sin(-1.7) * 0.48],
 SPL = Math.hypot(SPT[0] - SPS[0], SPT[1] - SPS[1]),
 SPU = [(SPT[0] - SPS[0]) / SPL, (SPT[1] - SPS[1]) / SPL];
const spit = (px, pz) => {
 const qx = px - SPS[0],
  qz = pz - SPS[1],
  t = (qx * SPU[0] + qz * SPU[1]) / SPL,
  e = qx * SPU[1] - qz * SPU[0] - 0.05 * Math.sin(Math.PI * Math.min(1, Math.max(0, t)));
 return [Math.hypot(e, (t < 0 ? -t : t > 1 ? t - 1 : 0) * SPL), t];
};
// painted lakes' height change: water.js registers lkH here (identity until then)
let lakeH = (x, z, h) => h;
export const setLakeH = f => (lakeH = f);
// large smooth landforms for the forest generator, added on top of the hills (never negative, so nothing drowns): 'rolling' soft long swells (shapeR = swell size), 'round hill' a gaussian dome,
// 'ridge' a line of high ground along angle shapeA (tapering at its ends), 'valley' a flat floor along the line with walls rising to shapeH, 'basin' the same around a point. 'flat' only damps the noise hills (see H).
// Hill and ridge fade out toward the map edge so they meet the far hills; valley and basin walls fade too, closing the form at the edge.
const shapeAt = (x, z, T) => {
 const R = T.shapeR,
  dx = x - T.shapeX,
  dz = z - T.shapeZ,
  ca = Math.cos(T.shapeA),
  sa = Math.sin(T.shapeA),
  u = dx * ca + dz * sa,
  d = Math.abs(dz * ca - dx * sa),
  f = 1 - sstep(360, 450, Math.max(Math.abs(x), Math.abs(z)));
 switch (T.shape) {
  case 'rolling':
   return T.shapeH * (noise(x / R + 17, z / R - 5) * 0.35 + noise((x * 2.3) / R - 9, (z * 2.3) / R + 4) * 0.15 + 0.5) * f;
  case 'round hill':
   return T.shapeH * Math.exp(-((dx * dx + dz * dz) / (R * R))) * f;
  case 'ridge':
   return T.shapeH * Math.exp(-((d / R) ** 2) - (u / (4 * R)) ** 2) * (0.8 + 0.2 * noise(u / (R * 1.5) + 5, 3)) * f;
  case 'valley':
   return T.shapeH * sstep(0.3 * R, 1.5 * R, d) * f;
  case 'basin':
   return T.shapeH * sstep(0.3 * R, 1.5 * R, Math.hypot(dx, dz)) * f;
 }
 return 0;
};
export function H(x, z) {
 const T = S.terrain,
  k = T.scale;
 let h =
  (noise(x * k, z * k) * 0.7 + noise(x * k * 2.7 + 9, z * k * 2.7) * 0.3) * T.hills * (T.shape === 'flat' ? 0.2 : 1) +
  noise(x / 14 + 41, z / 14 - 9) * 0.06 +
  (HF ? noise(x / 7 + 3, z / 7 - 5) * 0.06 + noise(x / 3 - 11, z / 3 + 7) * 0.03 + noise(x / 1.2 + 23, z / 1.2) * 0.01 : 0); // + small relief (14 m; 7 / 3 / 1.2 m only where the mesh can hold it (HF: lake-bank skirt), on the 3 m grid they only zig-zag the facets into hard creases)
 h += GT.dh(x, z); /* eroded gullies and fans, see gen/terrain.js */
 if (T.shape && T.shape !== 'none') h += shapeAt(x, z, T);
 if (T.lake) {
  // d: distance over a noisy (±6%) shore radius. Profile: drop-off to -2.5, shallow shelf at -1 (water -.8), rise to a snow bank whose steepness (st) and rim height (bh) wander with angle; low spots (lo) rise late and gently so the water reaches up
  const dx = x - T.lakeX,
   dz = z - T.lakeZ,
   a = Math.atan2(dz, dx),
   ca = Math.cos(a),
   sa = Math.sin(a),
   d =
    Math.hypot(dx, dz) /
    (T.lakeR *
     (1 +
      0.045 * noise(ca * 1.5 + 50, sa * 1.5 + 50) +
      0.015 * noise(ca * 5 + 80, sa * 5 - 30) +
      0.035 * noise(ca * 4 + 31, sa * 4 - 61) +
      0.015 * noise(ca * 7 - 5, sa * 7 + 41))); // + headlands / coves ~10-20 m apart
  const lo = lakeLo(a),
   st = (0.05 + 0.17 * sstep(-0.5, 0.6, noise(ca * 2.2 + 20, sa * 2.2 - 40) * 0.7 + noise(ca * 6 + 3, sa * 6 - 22) * 0.3)) * (1 + 1.2 * lo),
   b0 = 0.97 + 0.03 * lo,
   bh = (0.15 + 0.55 * sstep(-0.6, 0.6, noise(ca * 6 - 9, sa * 6 + 17) * 0.65 + noise(ca * 13 + 4, sa * 13 - 8) * 0.35)) * (1 - 0.8 * lo),
   rs = 1.1 + 0.7 * sstep(-0.4, 0.5, noise(ca * 3.3 + 71, sa * 3.3 - 12)); // steep low cliffs to gentle slopes, rim height and bank rise wander
  let lp = -1 + (rs - 0.5 * lo) * sstep(b0, b0 + st, d) - 1.5 * (1 - sstep(0.52, 0.78, d)) + bh * Math.exp(-(((d - b0 - st - 0.04) / 0.1) ** 2));
  {
   const [e, t] = spit(dx / T.lakeR, dz / T.lakeR),
    tc = Math.min(1, Math.max(0, t));
   lp = Math.max(lp, -2.5 + (2.4 - 0.9 * tc + 0.15 * noise(x / 6 + 17, z / 6)) * Math.exp(-(((e * T.lakeR) / (4.5 * (1 - 0.45 * tc))) ** 2.5)));
  }
  h += (Math.max(h, 0.4) - h) * (1 - sstep(1.4, 1.9, d));
  h = lp + (h - lp) * sstep(1.1, 1.6, d);
 }
 if (T.drifts) {
  const wa = 0.52 + noise(x / 160 + 5, z / 160 - 3) * 0.2,
   a = x * Math.cos(wa) + z * Math.sin(wa),
   b = z * Math.cos(wa) - x * Math.sin(wa);
  h +=
   T.drifts *
   0.5 *
   Math.max(0, 1.1 - Math.hypot(noise(a / 25 + 71, b / 80), 0.1)) ** 2 *
   sstep(-0.3, 0.5, noise(x / 90 + 31, z / 90)) *
   (T.lake ? sstep(T.lakeR * 1.1, T.lakeR * 1.6, Math.hypot(x - T.lakeX, z - T.lakeZ)) : 1);
 } // drift axis wanders ±11° cross-wind
 return lakeH(x, z, GT.cut(x, z, h + scAt(x, z)));
}
// terrain vertex tint: faint wind-packed greyer slabs, breaks the texture repeat (trail patches copy it so their edge doesn't show)
// + snowfall: snow slides off slopes past ~31° (thins to an earth/rock-grey tint, faded 25-40°) and fills hollows (a touch cleaner); under the lake a dark silt bed. after Infinigen (Princeton, BSD-3)
export const tCol = (x, z, h0) => {
 const h = h0 ?? Ht(x, z),
  a = Ht(x + 3, z),
  b = Ht(x - 3, z),
  d = Ht(x, z + 3),
  e = Ht(x, z - 3),
  sl = sstep(0.466, 0.839, Math.hypot(a - b, d - e) / 6) * (0.35 + 0.4 * sstep(-0.4, 0.4, noise(x / 6 + 61, z / 6 - 3))),
  c =
   1.015 +
   0.012 * noise(x / 13.7 + 5, z / 13.7 - 2) -
   0.035 * sstep(0.1, 0.8, noise(x / 55 + 91, z / 55 - 37)) -
   0.03 * sstep(0.2, 0.7, noise(x / 9 + 13, z / 9 - 7)) -
   0.0175 * sstep(0.3, 0.8, noise(x / 3.5 + 40, z / 3.5)) +
   0.02 * sstep(0.03, 0.25, (a + b + d + e) / 4 - h);
 const w = S.terrain.lake ? sstep(-0.8, -0.95, h) : 0,
  k = (c0, r, s) => (c0 + (r - c0) * sl) * (1 - w) + s * w;
 const pa = noise(x / 7 + 3, z / 7 - 11) + noise(x / 2.5 - 9, z / 2.5 + 2) * 0.3,
  ro = sstep(0.1, 0.35, pa),
  ea = sstep(-0.1, -0.35, pa),
  P = [0, 1, 2].map(i => [0.29, 0.24, 0.19][i] * ea + [0.46, 0.46, 0.47][i] * ro + [0.3, 0.23, 0.24][i] * (1 - ro - ea));
 return [k(c, P[0], 0.08), k(c, P[1], 0.072), k(c * 1.01, P[2], 0.06)];
}; // bare steep ground in patches: earth, rock, heather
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
export function Hg(x, z) {
 const gx = (x + 450) / 3,
  gz = (z + 450) / 3,
  ix = Math.floor(gx),
  iz = Math.floor(gz),
  fx = gx - ix,
  fz = gz - iz,
  b = terrain.geometry.userData.base,
  h = (i, k) => b?.[(k * 301 + i) * 3 + 1] ?? H(-450 + i * 3, -450 + k * 3);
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
 g.computeVertexNormals();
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
 const gx = (hb(x + 0.5, z) - hb(x - 0.5, z)) * S.terrain.tex,
  gz = (hb(x, z + 0.5) - hb(x, z - 0.5)) * S.terrain.tex,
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
