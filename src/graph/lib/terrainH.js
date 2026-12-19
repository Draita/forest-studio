/*
 * terrainH.js - pure copy of the terrain height / tint / grid code of src/terrainField.js (H, shapeAt, lakeLo, spit, tCol, Hg, sculpt decode), no three.js, no globals.
 * terrainField.js delegates its H / tCol / lakeLo here (the single copy of the height function); the legacy.terrain node uses it with hf absent.
 *
 * makeTerrain(T, { noise, SC, GT, lakeH }) -> { H, Hg(base) -> fn, tCol(Ht) -> fn, lakeLo }
 *   T      S.terrain         noise  simplex noise2D (mul(T.seed * 7919))     SC  Float32Array(301*301) sculpt offsets (decodeSculpt)
 *   GT     gen/terrain.js GT (only dh() and cut() are read)   scAt(x, z) / hf() optional: live sculpt sampler, fine-octave flag (terrainField)            lakeH(x, z, h, noise) painted-lake change, optional
 */
import { sstep } from '../../lib/util.js';
import { MF, blend, flatLake, layerCol, layerN, strataW } from '../../macro/field.js';

export const N1 = 301;

export function decodeSculpt(t) {
 const SC = new Float32Array(N1 * N1);
 if (!t) return SC;
 const b = Uint8Array.from(atob(t), c => c.charCodeAt(0));
 const q = new Int16Array(b.buffer, 0, b.length >> 1);
 q.forEach((v, i) => (SC[i] = v / 100));
 return SC;
}

export const bil = (A, x, z) => {
 const gx = (x + 450) / 3;
 const gz = (z + 450) / 3;
 const i = Math.floor(gx);
 const k = Math.floor(gz);
 if (i < 0 || k < 0 || i >= 300 || k >= 300) return;
 const fx = gx - i;
 const fz = gz - k;
 const a = k * N1 + i;
 return (A[a] * (1 - fx) + A[a + 1] * fx) * (1 - fz) + (A[a + N1] * (1 - fx) + A[a + N1 + 1] * fx) * fz;
};

export const SPS = [Math.cos(-1.91) * 1.06, Math.sin(-1.91) * 1.06];
export const SPT = [Math.cos(-1.7) * 0.48, Math.sin(-1.7) * 0.48];
export const SPL = Math.hypot(SPT[0] - SPS[0], SPT[1] - SPS[1]);
export const SPU = [(SPT[0] - SPS[0]) / SPL, (SPT[1] - SPS[1]) / SPL];
const spit = (px, pz) => {
 const qx = px - SPS[0];
 const qz = pz - SPS[1];
 const t = (qx * SPU[0] + qz * SPU[1]) / SPL;
 const e = qx * SPU[1] - qz * SPU[0] - 0.05 * Math.sin(Math.PI * Math.min(1, Math.max(0, t)));
 return [Math.hypot(e, (t < 0 ? -t : t > 1 ? t - 1 : 0) * SPL), t];
};

export function makeTerrain(T, { noise, SC, GT, lakeH, scAt: sc, hf }) {
 const scAt = sc || ((x, z) => bil(SC, x, z) ?? 0);
 const lakeLo = a => sstep(0.2, 0.8, -noise(Math.cos(a) * 3 + 7, Math.sin(a) * 3 + 3));
 const shapeAt = (x, z) => {
  const R = T.shapeR;
  const dx = x - T.shapeX;
  const dz = z - T.shapeZ;
  const ca = Math.cos(T.shapeA);
  const sa = Math.sin(T.shapeA);
  const u = dx * ca + dz * sa;
  const d = Math.abs(dz * ca - dx * sa);
  const f = 1 - sstep(360, 450, Math.max(Math.abs(x), Math.abs(z)));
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
 const Hd = (x, z, m) => {
  const k = T.scale;
  /* hf() = the fine octaves the lake-bank skirt turns on (terrainField HF), absent in graph runs */
  let h =
   (noise(x * k, z * k) * 0.7 + noise(x * k * 2.7 + 9, z * k * 2.7) * 0.3) * T.hills * (T.shape === 'flat' ? 0.2 : 1) +
   noise(x / 14 + 41, z / 14 - 9) * 0.06 +
   (hf?.() ? noise(x / 7 + 3, z / 7 - 5) * 0.06 + noise(x / 3 - 11, z / 3 + 7) * 0.03 + noise(x / 1.2 + 23, z / 1.2) * 0.01 : 0);
  /* world.on: the macro height M' is the base the detail stack sits on */
  if (m) h += m;
  h += GT.dh(x, z);
  if (T.shape && T.shape !== 'none') h += shapeAt(x, z);
  if (T.lake) {
   const dx = x - T.lakeX;
   const dz = z - T.lakeZ;
   const a = Math.atan2(dz, dx);
   const ca = Math.cos(a);
   const sa = Math.sin(a);
   const d =
    Math.hypot(dx, dz) /
    (T.lakeR *
     (1 +
      0.045 * noise(ca * 1.5 + 50, sa * 1.5 + 50) +
      0.015 * noise(ca * 5 + 80, sa * 5 - 30) +
      0.035 * noise(ca * 4 + 31, sa * 4 - 61) +
      0.015 * noise(ca * 7 - 5, sa * 7 + 41)));
   const lo = lakeLo(a);
   const st = (0.05 + 0.17 * sstep(-0.5, 0.6, noise(ca * 2.2 + 20, sa * 2.2 - 40) * 0.7 + noise(ca * 6 + 3, sa * 6 - 22) * 0.3)) * (1 + 1.2 * lo);
   const b0 = 0.97 + 0.03 * lo;
   const bh = (0.15 + 0.55 * sstep(-0.6, 0.6, noise(ca * 6 - 9, sa * 6 + 17) * 0.65 + noise(ca * 13 + 4, sa * 13 - 8) * 0.35)) * (1 - 0.8 * lo);
   const rs = 1.1 + 0.7 * sstep(-0.4, 0.5, noise(ca * 3.3 + 71, sa * 3.3 - 12));
   let lp = -1 + (rs - 0.5 * lo) * sstep(b0, b0 + st, d) - 1.5 * (1 - sstep(0.52, 0.78, d)) + bh * Math.exp(-(((d - b0 - st - 0.04) / 0.1) ** 2));
   {
    const [e, t] = spit(dx / T.lakeR, dz / T.lakeR);
    const tc = Math.min(1, Math.max(0, t));
    lp = Math.max(lp, -2.5 + (2.4 - 0.9 * tc + 0.15 * noise(x / 6 + 17, z / 6)) * Math.exp(-(((e * T.lakeR) / (4.5 * (1 - 0.45 * tc))) ** 2.5)));
   }
   h += (Math.max(h, 0.4) - h) * (1 - sstep(1.4, 1.9, d));
   h = lp + (h - lp) * sstep(1.1, 1.6, d);
  }
  if (T.drifts) {
   const wa = 0.52 + noise(x / 160 + 5, z / 160 - 3) * 0.2;
   const a = x * Math.cos(wa) + z * Math.sin(wa);
   const b = z * Math.cos(wa) - x * Math.sin(wa);
   h +=
    T.drifts *
    0.5 *
    Math.max(0, 1.1 - Math.hypot(noise(a / 25 + 71, b / 80), 0.1)) ** 2 *
    sstep(-0.3, 0.5, noise(x / 90 + 31, z / 90)) *
    (T.lake ? sstep(T.lakeR * 1.1, T.lakeR * 1.6, Math.hypot(x - T.lakeX, z - T.lakeZ)) : 1);
  }
  const hh = GT.cut(x, z, h + scAt(x, z));
  return lakeH ? lakeH(x, z, hh, noise) : hh;
 };
 /* world.on: H = M + w (Hdetail - M), w fading 400..450 m; off: today's function */
 const H = (x, z) => (MF.M ? blend(T, x, z, Hd) : Hd(x, z, 0));
 /* the detail height before the window blend (what the graph's riverCarve sees): GT.prep traces the streams / river on it; == H with the world off */
 const Hu = (x, z) => Hd(x, z, MF.M ? flatLake(T, x, z, MF.M(x, z)) : 0);
 /* rendered height on the 3 m triangle grid; base = interleaved xyz of the grid (y = H) */
 const Hg = base => (x, z) => {
  const gx = (x + 450) / 3;
  const gz = (z + 450) / 3;
  const ix = Math.floor(gx);
  const iz = Math.floor(gz);
  const fx = gx - ix;
  const fz = gz - iz;
  const h = (i, k) => (i < 0 || i > 300 || k < 0 || k > 300 ? undefined : base?.[(k * 301 + i) * 3 + 1]) ?? H(-450 + i * 3, -450 + k * 3);
  return fx + fz <= 1
   ? h(ix, iz) + (h(ix + 1, iz) - h(ix, iz)) * fx + (h(ix, iz + 1) - h(ix, iz)) * fz
   : h(ix + 1, iz + 1) + (h(ix, iz + 1) - h(ix + 1, iz + 1)) * (1 - fx) + (h(ix + 1, iz) - h(ix + 1, iz + 1)) * (1 - fz);
 };
 /* terrain vertex tint (terrainField.tCol); Ht = rendered height function */
 const tCol = Ht => (x, z, h0) => {
  const h = h0 ?? Ht(x, z);
  const a = Ht(x + 3, z);
  const b = Ht(x - 3, z);
  const d = Ht(x, z + 3);
  const e = Ht(x, z - 3);
  const sl = sstep(0.466, 0.839, Math.hypot(a - b, d - e) / 6) * (0.35 + 0.4 * sstep(-0.4, 0.4, noise(x / 6 + 61, z / 6 - 3)));
  const c =
   1.015 +
   0.012 * noise(x / 13.7 + 5, z / 13.7 - 2) -
   0.035 * sstep(0.1, 0.8, noise(x / 55 + 91, z / 55 - 37)) -
   0.03 * sstep(0.2, 0.7, noise(x / 9 + 13, z / 9 - 7)) -
   0.0175 * sstep(0.3, 0.8, noise(x / 3.5 + 40, z / 3.5)) +
   0.02 * sstep(0.03, 0.25, (a + b + d + e) / 4 - h);
  const w = T.lake ? sstep(-0.8, -0.95, h) : 0;
  const k = (c0, r, s) => (c0 + (r - c0) * sl) * (1 - w) + s * w;
  const pa = noise(x / 7 + 3, z / 7 - 11) + noise(x / 2.5 - 9, z / 2.5 + 2) * 0.3;
  const ro = sstep(0.1, 0.35, pa);
  const ea = sstep(-0.1, -0.35, pa);
  const P = [0, 1, 2].map(i => [0.29, 0.24, 0.19][i] * ea + [0.46, 0.46, 0.47][i] * ro + [0.3, 0.23, 0.24][i] * (1 - ro - ea));
  /* world.on: the same altitude / slope / wind layers as the macro terrain (no square colour seam), the micro variation c and the lake silt kept */
  const Y = MF.lyr;
  if (Y) {
   const gs = Math.hypot(a - b, d - e) / 6,
    sc = Y.scree ? Y.scree(x, z) : 0,
    sw = strataW(x, z),
    q = layerCol(h + Y.L0, gs, Y.expo(x, z), layerN(x, z), Y, sc, sw),
    q0 = layerCol(h + Y.L0, gs, Y.expo(x, z), 0, Y, sc, sw), /* n = 0: no forest patch */
    u = Math.min(1, Math.max(0, (Math.max(Math.abs(x), Math.abs(z)) - 150) / 270)),
    f = u * u * (3 - 2 * u); /* the forest tint (.72) stands for canopy seen from km away; under the camera it read as grey snow with a hard patch edge, so it fades in from 150 m to the window's 420 m (macro seam unchanged) */
   for (let i = 0; i < 3; i++) q[i] = q0[i] + (q[i] - q0[i]) * f;
   return [q[0] * c * (1 - w) + 0.08 * w, q[1] * c * (1 - w) + 0.072 * w, q[2] * c * (1 - w) + 0.06 * w];
  }
  return [k(c, P[0], 0.08), k(c, P[1], 0.072), k(c * 1.01, P[2], 0.06)];
 };
 return { H, Hu, Hg, tCol, lakeLo };
}

/* S.terrain defaults (copy of state.js DEF().terrain), only used to fill keys a settings object leaves out */
export const TERRAIN_DEF = {
 hills: 1.5,
 drifts: 0.8,
 tex: 1,
 scale: 0.01,
 seed: 3,
 lake: false,
 lakeX: 0,
 lakeZ: -50,
 lakeR: 42,
 mirror: 0.7,
 ripples: 0.25,
 ice: 0.5,
 reeds: 150,
 sculpt: '',
 water: '',
 frozen: '',
 stream: false,
 streamN: 1,
 shape: 'none',
 shapeH: 25,
 shapeR: 120,
 shapeX: 0,
 shapeZ: 0,
 shapeA: 0,
 river: false,
 riverW: 8,
 riverIce: true,
 riverPath: []
};
export const terrainSettings = s => ({ ...TERRAIN_DEF, ...(s || {}) });
