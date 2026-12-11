/*
 * frostPlace.js - the pure half of gen/frost.js (no three.js, runs in Node): rime tints, icicle points and the icicle mesh arrays.
 * gen/frost.js keeps the scene side (reading props / rocks into `jobs`, writing colours into geometries, the ice material), the ground.frost node wraps the same functions.
 *
 *   cardRime(x, y, z, rad, top)   crown rime 0..1: windward side, outer crown, upper two thirds; ragged
 *   frostTintInto(out, c0, P, N, k, kind, rot, minY, top, snow)   white crystal tips: out[] = c0[] pulled toward snow by the strength (kind 0 grass / reed tips, 1 prop faces; N null = flat .3)
 *   icePoints({ jobs, cam, ht, wet, amt, seed }) -> [[x, y, z, len, seed]]   icicle roots from overhang edges + water banks
 *       jobs = [[[{ P, I, M }], cap]]: P flat positions, I index array or null, M 16 numbers (column-major world matrix); cap max edges for the job
 *   icicleArrays(pts) -> { P, C, I }   tapered wavy cones with drip bulbs (the sink builds the BufferGeometry and computes normals)
 */
import { mul, sstep } from '../../lib/util.js';

export const WIND = 0.52; /* the one prevailing wind (rad), = gen/trees.js WIND */
const wc = Math.cos(WIND);
const ws = Math.sin(WIND);
export const hx = (a, b) => (Math.sin(a * 12.9898 + b * 78.233) * 43758.5453) % 1;

export const cardRime = (x, y, z, rad, top) => {
 const r = Math.hypot(x, z);
 return sstep(0.05, 0.7, (x * wc + z * ws) / (r + 0.02 * top)) * sstep(0.4, 0.95, r / rad) * sstep(0.08, 0.5, y) * (0.55 + 0.45 * Math.abs(hx((x * 40) / top, (z * 40) / top + y * 9)));
};

export function frostTintInto(out, c0, P, N, k, kind, rot, minY, top, snow) {
 const ca = Math.cos(WIND + rot);
 const sa = Math.sin(WIND + rot);
 const n = P.length / 3;
 for (let i = 0; i < n; i++) {
  const q = i * 3;
  const y = (P[q + 1] - minY) / top;
  const nz = 0.5 + 0.5 * Math.abs(hx(P[q] * 53 + i, P[q + 2] * 31 + y * 17));
  const w = Math.min(0.85, k * nz * (kind ? (N ? sstep(0.1, 0.7, N[q] * ca + N[q + 2] * sa) : 0.3) * (0.4 + 0.6 * sstep(0.05, 0.7, y)) : sstep(0.55, 0.95, y)));
  for (let d = 0; d < 3; d++) out[q + d] = c0[q + d] + (Math.max(c0[q + d], snow[d]) - c0[q + d]) * w;
 }
}

/* voxel cloud of mesh surfaces (6 cm) so a candidate point can ask "is there air below / beside me" */
const VS = 0.06;
const vk = (x, y, z) => (((Math.floor(x / VS) * 73856093) ^ (Math.floor(y / VS) * 19349663) ^ (Math.floor(z / VS) * 83492791)) | 0);
const D4 = [[1, 0], [-1, 0], [0, 1], [0, -1]];
const xf = (M, x, y, z) => {
 const w = 1 / (M[3] * x + M[7] * y + M[11] * z + M[15]);
 return [(M[0] * x + M[4] * y + M[8] * z + M[12]) * w, (M[1] * x + M[5] * y + M[9] * z + M[13]) * w, (M[2] * x + M[6] * y + M[10] * z + M[14]) * w];
};

/* overhang edge points of one job [{ P, I, M }] (world space): downward faces >= 10 cm above the ground, open air for 30 cm below, and air beside them (an edge) */
function overhangs(job, ht, rnd, cap) {
 const T = [];
 const V = new Set();
 for (const { P, I, M } of job) {
  const n = I ? I.length : P.length / 3;
  for (let t = 0; t < n; t += 3) {
   const i0 = I ? I[t] : t;
   const i1 = I ? I[t + 1] : t + 1;
   const i2 = I ? I[t + 2] : t + 2;
   const a = xf(M, P[i0 * 3], P[i0 * 3 + 1], P[i0 * 3 + 2]);
   const b = xf(M, P[i1 * 3], P[i1 * 3 + 1], P[i1 * 3 + 2]);
   const c = xf(M, P[i2 * 3], P[i2 * 3 + 1], P[i2 * 3 + 2]);
   const e1 = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
   const e2 = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
   const nn = [e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]];
   const ar = Math.sqrt(nn[0] * nn[0] + nn[1] * nn[1] + nn[2] * nn[2]) / 2;
   const l1 = e1[0] * e1[0] + e1[1] * e1[1] + e1[2] * e1[2];
   const l2 = e2[0] * e2[0] + e2[1] * e2[1] + e2[2] * e2[2];
   const m = Math.min(16, Math.ceil(Math.sqrt(Math.max(l1, l2)) / 0.05));
   for (let i = 0; i <= m; i++) for (let j = 0; i + j <= m; j++) V.add(vk(a[0] + (e1[0] * i + e2[0] * j) / m, a[1] + (e1[1] * i + e2[1] * j) / m, a[2] + (e1[2] * i + e2[2] * j) / m));
   if (ar > 1e-6 && nn[1] / (2 * ar) < -0.55) T.push(a, b, c, ar);
  }
 }
 const out = [];
 let tries = 0;
 for (let t = 0; t < T.length && out.length < cap && tries < 4000; t += 4) {
  const ar = T[t + 3];
  for (let s = Math.floor(ar * 600 + rnd()); s > 0 && out.length < cap && tries < 4000; s--, tries++) {
   let u = rnd();
   let v = rnd();
   if (u + v > 1) {
    u = 1 - u;
    v = 1 - v;
   }
   const A = T[t];
   const B = T[t + 1];
   const C = T[t + 2];
   const x = A[0] + (B[0] - A[0]) * u + (C[0] - A[0]) * v;
   const y = A[1] + (B[1] - A[1]) * u + (C[1] - A[1]) * v;
   const z = A[2] + (B[2] - A[2]) * u + (C[2] - A[2]) * v;
   if (y - ht(x, z) < 0.1) continue;
   let air = true;
   for (let d = 0.1; d <= 0.3 && air; d += 0.06) air = !V.has(vk(x, y - d, z));
   if (!air || !D4.some(([dx, dz]) => !V.has(vk(x + dx * 0.09, y - 0.03, z + dz * 0.09)) && !V.has(vk(x + dx * 0.09, y + 0.03, z + dz * 0.09))) || out.some(o => (o[0] - x) ** 2 + (o[2] - z) ** 2 + (o[1] - y) ** 2 < 0.02)) continue;
   out.push([x, y - 0.005, z, Math.min(0.4, (y - ht(x, z)) * 0.9)]);
  }
 }
 out.V = V;
 return out;
}

/* water banks within R of the camera: dry cells beside water where the ground drops away across the lip (undercut snow lip); [x, y, z, hang limit] */
function banks(cam, wet, ht, rnd, R) {
 const out = [];
 const S = 2;
 for (let iz = Math.floor((cam.z - R) / S); iz <= (cam.z + R) / S; iz++)
  for (let ix = Math.floor((cam.x - R) / S); ix <= (cam.x + R) / S; ix++) {
   const x = (ix + rnd()) * S;
   const z = (iz + rnd()) * S;
   if (wet(x, z)) continue;
   const d = D4.find(([dx, dz]) => wet(x + dx * 1.2, z + dz * 1.2));
   if (!d) continue;
   let t = 0;
   while (t < 1.2 && !wet(x + d[0] * (t + 0.2), z + d[1] * (t + 0.2))) t += 0.2;
   const lx = x + d[0] * t;
   const lz = z + d[1] * t;
   const drop = ht(lx, lz) - ht(lx + d[0] * 0.5, lz + d[1] * 0.5);
   if (drop > 0.1) out.push([lx + d[0] * 0.05, ht(lx, lz) - 0.02, lz + d[1] * 0.05, Math.min(0.4, drop * 0.9)]);
  }
 return out;
}

export function icePoints({ jobs, cam, ht, wet, amt, seed }) {
 const E = [];
 jobs.forEach(([j, cap], i) => {
  const rnd = mul(seed + i * 131);
  const o = overhangs(j, ht, rnd, cap);
  o.forEach(q => E.push([...q, rnd(), o.V]));
 });
 const rb = mul(seed + 77);
 banks(cam, wet, ht, rb, 60).forEach(q => E.push([q[0], q[1], q[2], q[3], rb()]));
 const pts = [];
 const r = mul(seed + 5);
 E.forEach(([x, y, z, lim, s0, V]) => {
  if (r() > Math.min(1, amt)) return;
  for (let k = 0, n = (2 + r() * 4) | 0; k < n; k++) {
   const len = Math.min(lim, 0.02 + 0.38 * r() ** 2.2);
   if (len < 0.02) continue;
   let px = x + (r() - 0.5) * 0.14;
   let pz = z + (r() - 0.5) * 0.14;
   /* anchor: the jittered root must still touch the overhang surface, else hang from the edge point itself */
   if (V && ![0.015, 0.045].some(d => V.has(vk(px, y + d, pz)))) {
    px = x;
    pz = z;
   }
   pts.push([px, y + 0.01, pz, len, (s0 * 1e6 + k * 17 + pts.length) | 0]);
  }
 });
 return pts;
}

/* the geometry: pts [x, y, z, maxLen, seed]; radius profile with a drip bulb at the tip, wavy axis, a few degrees of lean */
const PR = [[0, 1], [0.2, 0.78], [0.4, 0.58], [0.6, 0.42], [0.8, 0.26], [0.93, 0.14], [0.975, 0.17]];
const NS = 5;
export function icicleArrays(pts) {
 const P = [];
 const C = [];
 const I = [];
 for (const [x, y, z, len, sd] of pts) {
  const r = mul(sd);
  const R = Math.max(0.003, len * 0.06 + 0.003);
  const ph = r() * 6.28;
  const lx = (r() - 0.5) * 0.08 * len;
  const lz = (r() - 0.5) * 0.08 * len;
  const b = P.length / 3;
  PR.forEach(([t, k], row) => {
   const cx = x + lx * t + Math.sin(t * 5 + ph) * len * 0.025 * t;
   const cz = z + lz * t + Math.cos(t * 4 + ph) * len * 0.025 * t;
   const cy = y - len * t;
   const rr = R * k * (0.9 + (0.2 * ((row * 7 + sd) % 3)) / 3);
   const milk = 1 - sstep(0.05, 0.45, t) * 0.8;
   for (let s = 0; s < NS; s++) {
    const a = (s / NS) * 6.2832 + ph;
    P.push(cx + Math.cos(a) * rr, cy, cz + Math.sin(a) * rr);
    C.push(0.55 + 0.45 * milk, 0.72 + 0.28 * milk, 0.85 + 0.15 * milk);
   }
  });
  P.push(x + lx + Math.sin(5 + ph) * len * 0.025, y - len * 1.01, z + lz + Math.cos(4 + ph) * len * 0.025);
  C.push(0.7, 0.85, 0.95);
  const tip = b + PR.length * NS;
  for (let row = 0; row < PR.length; row++)
   for (let s = 0; s < NS; s++) {
    const a = b + row * NS + s;
    const n = b + row * NS + ((s + 1) % NS);
    if (row < PR.length - 1) I.push(a, a + NS, n, n, a + NS, n + NS);
    else I.push(a, tip, n);
   }
 }
 return { P, C, I };
}
