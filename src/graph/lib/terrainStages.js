/*
 * terrainStages.js - terrainField.js H() cut into the stages the fine terrain nodes stack (pure, no three.js).
 * The arithmetic and its order are copied unchanged from lib/terrainH.js makeTerrain().H, so a stack of stages gives the same float as H():
 *   base(x, z)                  noise hills (flat map damped) + fine noise
 *   h += dhAt(erosion)          terrain/erode
 *   h += shapeAt; lake block; drifts           terrain/shape
 *   h + scAt                    terrain/sculpt
 *   cut(h)                      terrain/riverCarve        then  + painted-lake delta   water/lakePaint
 * Terrain settings travel with the HeightField as `hf.tp` (hills, scale, seed, shape, lake*, ...), so a node only owns the sliders of its own stage.
 */
import { sstep, mul } from '../../lib/util.js';
import { createSimplex2D as createNoise2D } from './noise.js';
import { TERRAIN_DEF, N1 } from './terrainH.js';
import { HeightField } from './heightField.js';
import { MF, flatLake } from '../../macro/field.js';

export { N1 };
export const mkNoise = seed => createNoise2D(mul(seed * 7919));

/* settings of a stage: defaults, the upstream Field's `tp` (when it has one), then the node's own params */
export const tpOf = (f, own = {}) => ({ ...TERRAIN_DEF, ...(f && f.tp), ...own });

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

const SPS = [Math.cos(-1.91) * 1.06, Math.sin(-1.91) * 1.06];
const SPT = [Math.cos(-1.7) * 0.48, Math.sin(-1.7) * 0.48];
const SPL = Math.hypot(SPT[0] - SPS[0], SPT[1] - SPS[1]);
const SPU = [(SPT[0] - SPS[0]) / SPL, (SPT[1] - SPS[1]) / SPL];
const spit = (px, pz) => {
 const qx = px - SPS[0];
 const qz = pz - SPS[1];
 const t = (qx * SPU[0] + qz * SPU[1]) / SPL;
 const e = qx * SPU[1] - qz * SPU[0] - 0.05 * Math.sin(Math.PI * Math.min(1, Math.max(0, t)));
 return [Math.hypot(e, (t < 0 ? -t : t > 1 ? t - 1 : 0) * SPL), t];
};

export const baseAt = (T, noise) => (x, z) => {
 const k = T.scale;
 const b = (noise(x * k, z * k) * 0.7 + noise(x * k * 2.7 + 9, z * k * 2.7) * 0.3) * T.hills * (T.shape === 'flat' ? 0.2 : 1) + noise(x / 14 + 41, z / 14 - 9) * 0.06;
 /* T.macro (world.on): the macro height M' is the base the stack sits on (same as makeTerrain's Hd) */
 return T.macro && MF.M ? b + flatLake(T, x, z, MF.M(x, z)) : b;
};

export const lakeLoAt = noise => a => sstep(0.2, 0.8, -noise(Math.cos(a) * 3 + 7, Math.sin(a) * 3 + 3));

export const shapeAt = (T, noise) => (x, z) => {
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

/* the round lake's basin, bank and spit pressed into the height h at (x, z) */
export const lakeBlock = (T, noise) => {
 const lakeLo = lakeLoAt(noise);
 return (x, z, h) => {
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
  return lp + (h - lp) * sstep(1.1, 1.6, d);
 };
};

/* a HeightField for one stage: fn = the stage's analytic height, tp = settings so far, key = what identifies it (node id, own params, upstream key) */
export const mkHF = (fn, tp, key) => {
 const h = new HeightField(fn, key);
 h.tp = tp;
 return h;
};
export const SHAPES = ['none', 'flat', 'rolling', 'round hill', 'ridge', 'valley', 'basin'];

/* wind-blown snow drifts: the amount added at (x, z) */
export const driftAt = (T, noise) => (x, z) => {
 const wa = 0.52 + noise(x / 160 + 5, z / 160 - 3) * 0.2;
 const a = x * Math.cos(wa) + z * Math.sin(wa);
 const b = z * Math.cos(wa) - x * Math.sin(wa);
 return (
  T.drifts *
  0.5 *
  Math.max(0, 1.1 - Math.hypot(noise(a / 25 + 71, b / 80), 0.1)) ** 2 *
  sstep(-0.3, 0.5, noise(x / 90 + 31, z / 90)) *
  (T.lake ? sstep(T.lakeR * 1.1, T.lakeR * 1.6, Math.hypot(x - T.lakeX, z - T.lakeZ)) : 1)
 );
};
