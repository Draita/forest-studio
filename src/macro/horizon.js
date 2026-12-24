/* Horizon ring (plan 2g). Pure: no DOM, no three.js. horizonGrid = 301^2 heights (altitude, same datum as the macro grid) over +-60 km at 400 m cells, built in the macro worker.
   Cells inside 7 km are blended from the macro edge height (clamped bilinear) to the horizon (smoothstep 5-7 km, Chebyshev radius), so the macro square meets the ring without a wall.
   ringH = the height the ring mesh uses: exact macro edge at r = 5000, beyond it the macro's own eroded ground, as high as this grid says. */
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
/* smoothstep-weighted bilinear: plain bilinear on the 400 m cells leaves a crease at every node, a row of evenly spaced teeth along a crest */
const bilS = (a, n, c0, cs, x, z) => {
 const u = clamp((x - c0) / cs, 0, n - 1.001);
 const v = clamp((z - c0) / cs, 0, n - 1.001);
 const i = u | 0;
 const j = v | 0;
 let fx = u - i;
 let fz = v - j;
 fx *= fx * (3 - 2 * fx);
 fz *= fz * (3 - 2 * fz);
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
   /* domain-warped ridged fbm: knife ridges, saddles and spurs instead of domes */
   const wxp = (vn(x / 7000 + 9, z / 7000, s + 90) - 0.5) * 5500;
   const wzp = (vn(x / 7000, z / 7000 + 9, s + 91) - 0.5) * 5500;
   let sum = 0;
   let amp = 0.5;
   let nn = 0;
   let fx = (x + wxp) * f0;
   let fz = (z + wzp) * f0;
   let prev = 1;
   for (let k = 0; k < 4; k++) { /* octaves 5-6 (435 and 250 m) aliased on the 400 m grid into evenly spaced teeth */
    const u2 = 2 * vn(fx, fz, s + 20 + k * 3) - 1;
    const rg = k < 2 ? 1 - Math.abs(u2) : 1 - u2 * u2; /* fine octaves: a rounded crest, the sharp crease of |u| repeats once per lattice cell = evenly spaced teeth */
    const t = Math.pow(rg, 1.4) * (k ? 0.35 + 0.65 * prev : 1);
    sum += amp * t;
    prev = t;
    nn += amp;
    amp *= 0.52;
    fx = fx * 2.07 + 3.1;
    fz = fz * 2.07 - 1.7;
   }
   const r = Math.min(1, (sum / nn) * 1.9);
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

/* The land past 5 km is made of the macro's own eroded ground, so it has the same ribs, gullies and crests: first mirrored at the edge (no seam), then, from 6-10 km on, a copy
   turned by TILE.a and TILE.s times as large (its slopes stay the same), as high as the horizon grid's ranges say. TILE is shared with the ring's shader (ring.js), which lights the 5 m gullies per pixel. */
export const TILE = { s: 1.5, c: Math.cos(0.64), n: Math.sin(0.64), ox: 1900, oz: -2700, L: 4960 };
export const fold = v => { const q = (v + TILE.L) / (2 * TILE.L), k = Math.floor(q), f = q - k; return ((k & 1 ? 1 - f : f) * 2 - 1) * TILE.L; };
const box = (h, n, r) => {
 const o = new Float32Array(n * n), t = new Float32Array(n * n), k = 1 / (2 * r + 1);
 for (let j = 0; j < n; j++) { let a = 0; for (let i = -r; i <= r; i++) a += h[j * n + clamp(i, 0, n - 1)]; for (let i = 0; i < n; i++) { t[j * n + i] = a * k; a += h[j * n + Math.min(n - 1, i + r + 1)] - h[j * n + Math.max(0, i - r)]; } }
 for (let i = 0; i < n; i++) { let a = 0; for (let j = -r; j <= r; j++) a += t[clamp(j, 0, n - 1) * n + i]; for (let j = 0; j < n; j++) { o[j * n + i] = a * k; a += t[Math.min(n - 1, j + r + 1) * n + i] - t[Math.max(0, j - r) * n + i]; } }
 return o;
};
/* smoothed copies: the ring's vertices lie 40-350 m apart, a 20 m crest sampled that wide turns into teeth */
const LV = new WeakMap();
const lv = h => { let q = LV.get(h); if (!q) { let lo = 1e9; for (const v of h) lo = Math.min(lo, v); LV.set(h, (q = { lo, a: box(h, N, 1), b: box(h, N, 4) })); } return q; };
const EN = new WeakMap();
const env = hz => { let q = EN.get(hz); if (!q) EN.set(hz, (q = box(box(hz, HN, 2), HN, 2))); return q; };
/* the ring's height = B + A1 * (mirrored ground) + A2 * (turned ground); o = [B, A1, A2] */
export function ringMix(hz, x, z, o) {
 const w = sstep(6000, 10000, Math.max(Math.abs(x), Math.abs(z)));
 if (w <= 0) return (o[0] = 0), (o[1] = 1), (o[2] = 0), o;
 const e = bilS(env(hz), HN, -HH, HC, x, z);
 o[0] = (250 + (e - 250) * 0.6) * w;
 o[1] = 1 - w;
 o[2] = TILE.s * (0.3 + 0.75 * sstep(300, 1500, e)) * w;
 return o;
}
const O = [0, 0, 0];
/* ring mesh height at macro coordinates (x, z): exact macro edge at r = 5000 */
export function ringH(hz, g, x, z) {
 const r = Math.max(Math.abs(x), Math.abs(z)), q = lv(g.h);
 ringMix(hz, x, z, O);
 let h = O[0];
 if (O[1] > 0) {
  const mx = x > HALF ? 2 * HALF - x : x < -HALF ? -2 * HALF - x : x, mz = z > HALF ? 2 * HALF - z : z < -HALF ? -2 * HALF - z : z;
  const w = sstep(RIN, RIN + 900, r), a = bil(g.h, N, -HALF, CELL, mx, mz);
  let m = w > 0 ? a + (bil(q.a, N, -HALF, CELL, mx, mz) - a) * w : a;
  /* the mirror folds the ground at the edge (the slope across it flips sign: a crease up to 68 deg along the whole 10 km border, macro-ringseam-check): the first 900 m go from the edge's own slope
     continued (tapering to 0 over 700 m) to the mirrored ground, with a zero-slope blend weight, so height and slope are continuous at the border */
  const dx = Math.max(0, Math.abs(x) - HALF), dz = Math.max(0, Math.abs(z) - HALF), d = Math.max(dx, dz);
  if (d > 0 && d < 900) {
   const cx = Math.max(-HALF, Math.min(HALF, x)), cz = Math.max(-HALF, Math.min(HALF, z)), h0 = bil(g.h, N, -HALF, CELL, cx, cz), E = 40, cl = v => Math.max(-0.8, Math.min(0.8, v));
   const sx = dx > 0 ? cl((h0 - bil(g.h, N, -HALF, CELL, cx - Math.sign(x) * E, cz)) / E) : 0, sz = dz > 0 ? cl((h0 - bil(g.h, N, -HALF, CELL, cx, cz - Math.sign(z) * E)) / E) : 0;
   const tp = u => (u > 0 && u < 700 ? u * (1 - u / 700) : 0), b = sstep(0, 900, d);
   m = m * b + (h0 + sx * tp(dx) + sz * tp(dz)) * (1 - b);
  }
  h += O[1] * m;
 }
 if (O[2] > 0) {
  const u = fold((x * TILE.c + z * TILE.n) / TILE.s + TILE.ox), v = fold((z * TILE.c - x * TILE.n) / TILE.s + TILE.oz), f = sstep(12000, 34000, r);
  h += O[2] * ((f < 1 ? bil(q.a, N, -HALF, CELL, u, v) * (1 - f) : 0) + (f > 0 ? bil(q.b, N, -HALF, CELL, u, v) * f : 0) - q.lo);
 }
 return h;
}
