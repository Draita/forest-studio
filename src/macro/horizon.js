/* Horizon ring (plan 2g). Pure: no DOM, no three.js. horizonGrid = 301^2 heights (altitude, same datum as the macro grid) over +-60 km at 400 m cells, built in the macro worker.
   Cells inside 7 km are blended from the macro edge height (clamped bilinear) to the horizon (smoothstep 5-7 km, Chebyshev radius), so the macro square meets the ring without a wall.
   ringH = the height the ring mesh uses: exact macro edge at r = 5000, the grid beyond. */
import { vn, N, CELL, HALF } from './height.js';
import { sstep } from '../lib/util.js';
export const HN = 301, HC = 400, HH = 60000, RIN = 5000, RJ = 7000;
const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);
const bil = (a, n, c0, cs, x, z) => {
 const u = clamp((x - c0) / cs, 0, n - 1.001);
 const v = clamp((z - c0) / cs, 0, n - 1.001);
 const i = u | 0;
 const j = v | 0;
 const fx = u - i;
 const fz = v - j;
 const c = j * n + i;
 return (a[c] * (1 - fx) + a[c + 1] * fx) * (1 - fz) + (a[c + n] * (1 - fx) + a[c + n + 1] * fx) * fz;
};
const edge = (g, x, z) => bil(g.h, N, -HALF, CELL, clamp(x, -HALF, HALF), clamp(z, -HALF, HALF));
const seedOf = w => (typeof w.seed === 'string' ? [...w.seed].reduce((a, c) => (Math.imul(a, 31) + c.charCodeAt(0)) | 0, 7) : w.seed | 0);

/* openness per compass sector seen from the window: 1 = the macro terrain stays below the horizon that way, so ranges behind it show */
const SEC = 32;
function openness(g, wx, wz) {
 const o = new Float32Array(SEC).fill(1);
 if (wx == null || wz == null) return o;
 const h0 = edge(g, wx, wz) + 20;
 for (let k = 0; k < SEC; k++) {
  const a = (k / SEC) * 6.2832;
  let m = -1;
  for (let d = 200; d < 7000; d *= 1.15) m = Math.max(m, (edge(g, wx + Math.cos(a) * d, wz + Math.sin(a) * d) - h0) / d);
  o[k] = 1 - sstep(0, 0.15, m);
 }
 return o;
}

/* g = macro grid, (wx, wz) = window centre in macro coordinates (null: no bias). Returns null when horizonH is 0 */
export function horizonGrid(world, g, wx, wz) {
 const H = world.horizonH ?? 2800;
 if (!(H > 0)) return null;
 const s = seedOf(world) + 500;
 const op = openness(g, wx, wz);
 const raw = new Float32Array(HN * HN);
 const f0 = 1 / (2300 * (world.mtnScale ?? 1) * 3.5);
 for (let j = 0; j < HN; j++) {
  for (let i = 0; i < HN; i++) {
   const x = i * HC - HH;
   const z = j * HC - HH;
   /* warped distance from the map centre -> 3 concentric bands (about 13, 24, 35 km) with valleys between */
   const rho = Math.hypot(x, z) + (vn(x / 9000, z / 9000, s) - 0.5) * 9000;
   let env = 0;
   for (let b = 0; b < 3; b++) env = Math.max(env, (0.7 + 0.3 * vn(b, 3, s + 5)) * Math.pow(Math.max(0, 1 - Math.abs(rho - (13000 + b * 11000)) / 7000), 0.8));
   /* bias by the openness of this direction seen from the window (0.45 .. 1) */
   const u = (Math.atan2(z - (wz ?? 0), x - (wx ?? 0)) / 6.2832 + 1) * SEC;
   const k0 = Math.floor(u) % SEC;
   const q = op[k0] * (1 - (u % 1)) + op[(k0 + 1) % SEC] * (u % 1);
   let sum = 0;
   let amp = 0.5;
   let nn = 0;
   let fx = x * f0;
   let fz = z * f0;
   for (let k = 0; k < 4; k++) {
    sum += amp * Math.pow(1 - Math.abs(2 * vn(fx, fz, s + 20 + k * 3) - 1), 1.6);
    nn += amp;
    amp *= 0.5;
    fx = fx * 2.1 + 3.1;
    fz = fz * 2.1 - 1.7;
   }
   const r = Math.min(1, (sum / nn) * 1.7);
   raw[j * HN + i] = 250 + H * Math.min(1, 0.1 * r + env * (0.6 + 0.4 * q) * (0.15 + 1.1 * r * r)); /* r² sharpens peaks against the valleys; peaks reach H */
  }
 }
 /* 3x3 smooth, then the join */
 const out = new Float32Array(HN * HN);
 for (let j = 0; j < HN; j++) {
  for (let i = 0; i < HN; i++) {
   let t = 0;
   for (let b = -1; b <= 1; b++) for (let a = -1; a <= 1; a++) t += raw[clamp(j + b, 0, HN - 1) * HN + clamp(i + a, 0, HN - 1)];
   const x = i * HC - HH;
   const z = j * HC - HH;
   const w = sstep(RIN, RJ, Math.max(Math.abs(x), Math.abs(z)));
   out[j * HN + i] = edge(g, x, z) * (1 - w) + (t / 9) * w;
  }
 }
 return out;
}

/* 2g shadows: sun-shadow factor (1 lit .. 0 shadowed) for points at macro (x, z) and altitude y (xyz triples), marching ringH toward the sun in 400 m steps out to 60 km,
   soft over ~120 m of clearance like the macro grid's march (shadow.js). Compass degrees: 0 = north (-z), 90 = east (+x) */
export function ringShadow(hz, g, xyz, azDeg, elevDeg) {
 const n = xyz.length / 3, o = new Float32Array(n), a = azDeg * Math.PI / 180, dx = Math.sin(a), dz = -Math.cos(a), rise = Math.tan(Math.max(0.5, elevDeg) * Math.PI / 180) * HC;
 let top = -1e9; for (const v of hz) top = Math.max(top, v);
 for (const v of g.h) top = Math.max(top, v);
 top += 50;
 for (let i = 0; i < n; i++) {
  const x0 = xyz[i * 3], y0 = xyz[i * 3 + 1] + 2, z0 = xyz[i * 3 + 2];
  let minC = 1e9;
  for (let k = 1; k <= HH * 2 / HC; k++) {
   const x = x0 + dx * k * HC, z = z0 + dz * k * HC, ray = y0 + k * rise;
   if (ray > top || Math.abs(x) > HH || Math.abs(z) > HH) break;
   minC = Math.min(minC, ray - ringH(hz, g, x, z));
   if (minC < -90) break;
  }
  o[i] = minC > 1e8 ? 1 : Math.min(1, Math.max(0, (minC + 90) / 120));
 }
 return o;
}

/* ring mesh height at macro coordinates (x, z): exact macro edge at r = 5000, the grid from 5.6 km on */
export function ringH(hz, g, x, z) {
 const e = edge(g, x, z);
 const w = sstep(RIN, RIN + 600, Math.max(Math.abs(x), Math.abs(z)));
 return w <= 0 ? e : e * (1 - w) + bil(hz, HN, -HH, HC, x, z) * w;
}
