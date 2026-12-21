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

/* ring mesh height at macro coordinates (x, z): exact macro edge at r = 5000, the grid from 5.6 km on */
export function ringH(hz, g, x, z) {
 const e = edge(g, x, z);
 const w = sstep(RIN, RIN + 600, Math.max(Math.abs(x), Math.abs(z)));
 if (w <= 0) return e;
 const b = bilS(hz, HN, -HH, HC, x, z);
 /* sub-cell ridges and gullies (the 400 m grid is too smooth): ridged noise that grows with the height above the lowlands, so valley floors stay flat */
 const up = sstep(250, 1500, b);
 /* warped lattice + a broad amplitude field: the ridge creases no longer sit on an even grid (that made a regular saw-tooth crest) */
 const ux = x + (vn(x / 3300 + 2, z / 3300, 4421) - 0.5) * 2600, uz = z + (vn(x / 3300, z / 3300 + 6, 4422) - 0.5) * 2600;
 const ab = 0.35 + 1.1 * Math.pow(vn(x / 5200 + 9, z / 5200, 4423), 1.3);
 const q1 = vn(ux / 1500, uz / 1500, 4401), q2 = vn(ux / 620 + 5, uz / 620, 4407), q3 = vn(ux / 260, uz / 260 + 3, 4411);
 const cr = sstep(10000, 24000, Math.max(Math.abs(x), Math.abs(z))), u1 = 2 * q1 - 1, r1 = Math.pow(1 - Math.abs(u1), 1.5) * (1 - cr) + (1 - u1 * u1) * cr, /* far: rounded, the crease repeats per lattice cell */ r2 = (1 - (2 * q2 - 1) ** 2) ** 1.3 * (0.4 + 0.6 * r1), r3 = (1 - (2 * q3 - 1) ** 2) * (0.3 + 0.7 * r2);
 const fd = 1 - sstep(6000, 22000, Math.max(Math.abs(x), Math.abs(z))); /* fine octaves fade with distance: past the mesh spacing they alias into a regular saw-tooth crest */
 const d = r1 * 520 * Math.min(1.3, ab) * (1 - 0.35 * (1 - fd)) + (r2 * 170 + r3 * 45) * fd - 400 + (1 - fd) * 70;
 return e * (1 - w) + (b + d * up) * w;
}
