/*
 * erode.js - pure copy of the erosion + frozen stream / river code of src/gen/terrain.js (no three.js, no module state, no textures).
 * Same numbers as GT.prep / GT.dh / GT.cut / GT.rpts; the fine terrain nodes (terrain/erode, terrain/riverCarve) call these instead of the GT singleton.
 * Both techniques are adapted from Infinigen (Princeton, BSD-3-Clause, https://github.com/princeton-vl/infinigen), see CREDITS.md.
 *
 *   erodeGrid(T, n)            301 x 301 erosion offsets in metres (cached per seed + hills + scale), n = terrain noise
 *   dhAt(f, T, x, z)           GT.dh: bilinear erosion offset, faded out toward the lake
 *   buildStreams(T, H)         GT.prep's stream part: { str, cells } or null;  H(x, z) = height with erosion, before the stream cut
 *   makeCut(ST)                GT.cut(x, z, h): stream bed carved into h
 *   rptsOf(ST)                 GT.rpts: river centre line every 4 m [x, z, normal x, normal z, half width]
 */
import { createNoise2D } from './noise.js';
import { mul, sstep, wrapA } from '../../lib/util.js';
import { MF, flatLake, riverT } from '../../macro/field.js';

const N1 = 301;
const NN = N1 * N1;
export const CS = 8;
export const G = 120;
export const CO = 480; /* the stream cells cover the window and the 30 m round it (the river runs on under the apron) */
const lerp = (a, b, t) => a + (b - a) * t;
const cl = (v, a, b) => Math.min(b, Math.max(a, v));
const DX = [1, -1, 0, 0, 1, 1, -1, -1];
const DZ = [0, 0, 1, -1, 1, -1, 1, -1];
const DD = [1, 1, 1, 1, 1.414, 1.414, 1.414, 1.414];

/* erosion: heights are normalised (std 8 units, 1 cell = 1 unit) so the same constants work for every hills value; the change is rescaled to a soft 0.15-0.75 m amplitude at the end */
const cache = new Map();
export function erodeGrid(T, n) {
 /* world.on: hv includes M' and the macro key joins the cache key; the window's auto-streams are off (buildStreams) */
 const mac = T.macro && MF.M;
 const key = mac ? [T.mkNoise ? 'p' : 'g', T.seed, T.hills, T.scale, MF.key, T.lake ? [T.lakeX, T.lakeZ, T.lakeR] : 0].join() : [T.mkNoise ? 'p' : 'g', T.seed, T.hills, T.scale].join();
 if (cache.has(key)) return cache.get(key);
 const k = T.scale;
 const r = (T.mkNoise ?? createNoise2D)(mul(T.seed * 31 + 7)); /* T.mkNoise: gen/terrain.js hands in the simplex-noise package (scale 70.0); the graph keeps its own 70.148 */
 const hv = new Float32Array(NN);
 let m = 0;
 let m2 = 0;
 for (let j = 0, p = 0; j < N1; j++)
  for (let i = 0; i < N1; i++, p++) {
   const x = -450 + i * 3;
   const z = -450 + j * 3;
   /* same hills formula as H(), plus a little fixed relief so a flat map still drains */
   const v = (n(x * k, z * k) * 0.7 + n(x * k * 2.7 + 9, z * k * 2.7) * 0.3) * T.hills + n(x / 14 + 41, z / 14 - 9) * 0.06 + r(x / 45, z / 45) * 0.5 + r(x / 17 + 9, z / 17) * 0.2 + (mac ? flatLake(T, x, z, MF.M(x, z)) : 0);
   hv[p] = v;
   m += v;
   m2 += v * v;
  }
 m /= NN;
 const sc = 8 / Math.max(Math.sqrt(m2 / NN - m * m), 0.05);
 for (let p = 0; p < NN; p++) hv[p] = (hv[p] - m) * sc;
 const h0 = hv.slice();
 const rc = new Int32Array(NN).fill(-1);
 const A = new Float32Array(NN).fill(1);
 const S = new Float32Array(NN);
 for (let j = 1; j < N1 - 1; j++)
  for (let i = 1; i < N1 - 1; i++) {
   const p = j * N1 + i;
   let b = 1e-5;
   let o = -1;
   /* steepest of 8 neighbours; pits and the border keep -1 */
   for (let d = 0; d < 8; d++) {
    const q = p + DZ[d] * N1 + DX[d];
    const s = (hv[p] - hv[q]) / DD[d];
    if (s > b) {
     b = s;
     o = q;
    }
   }
   rc[p] = o;
  }
 let mn = 1e9;
 let mx = -1e9;
 for (let p = 0; p < NN; p++) {
  mn = Math.min(mn, hv[p]);
  mx = Math.max(mx, hv[p]);
 }
 const K = new Float64Array(NN);
 for (let p = 0; p < NN; p++) K[p] = Math.floor(((hv[p] - mn) / (mx - mn || 1)) * 1073741823) * 131072 + p;
 K.sort();
 /* high -> low from the end */
 const ord = i => {
  const v = K[NN - 1 - i];
  return v - Math.floor(v / 131072) * 131072;
 };
 for (let t = 0; t < NN; t++) {
  const p = ord(t);
  const q = rc[p];
  if (q >= 0) A[q] += A[p];
 }
 /* stream power: erosion ~ sqrt(area) * slope, limited by the carrying capacity; sediment is passed downstream and dropped where the capacity falls */
 for (let t = 0; t < NN; t++) {
  const p = ord(t);
  const q = rc[p];
  if (q < 0) {
   hv[p] += S[p];
   continue;
  }
  const dd = hv[p] - hv[q];
  const sl = dd / (Math.abs(q - p) === N1 || Math.abs(q - p) === 1 ? 1 : 1.414);
  const qa = Math.sqrt(A[p]);
  const cap = 0.25 * qa * sl;
  let out = S[p];
  if (out > cap) {
   const dp = (out - cap) * 0.5;
   hv[p] += dp;
   out -= dp;
  } else {
   const e = Math.min(0.03 * qa * sl, cap - out, dd * 0.4);
   hv[p] -= e;
   out += e;
  }
  S[q] += out;
 }
 /* thermal: slopes past the talus (1.6 x the mean slope) slump into their lower neighbours, softening ridges */
 let ms = 0;
 for (let p = N1; p < NN - N1; p++) ms += Math.abs(hv[p + 1] - hv[p]);
 const talus = (1.6 * ms) / (NN - 2 * N1);
 const dl = new Float32Array(NN);
 for (let it = 0; it < 6; it++) {
  dl.fill(0);
  for (let j = 1; j < N1 - 1; j++)
   for (let i = 1; i < N1 - 1; i++) {
    const p = j * N1 + i;
    for (let d = 0; d < 4; d++) {
     const q = p + DZ[d] * N1 + DX[d];
     const df = hv[p] - hv[q] - talus;
     if (df > 0) {
      dl[p] -= df * 0.2;
      dl[q] += df * 0.2;
     }
    }
   }
  for (let p = 0; p < NN; p++) hv[p] += dl[p];
 }
 const dv = new Float32Array(NN);
 const ab = [];
 for (let p = 0; p < NN; p++) {
  dv[p] = hv[p] - h0[p];
  if (p % 5 == 0) ab.push(Math.abs(dv[p]));
 }
 ab.sort((a, b) => a - b);
 const p98 = ab[(ab.length * 0.98) | 0];
 const amp = cl(0.15 + 0.07 * T.hills, 0.15, 0.75);
 const f = new Float32Array(NN);
 if (p98 > 1e-6) for (let p = 0; p < NN; p++) f[p] = 1.6 * amp * Math.tanh(dv[p] / (1.6 * p98));
 const g = new Float32Array(NN);
 for (let j = 0; j < N1; j++)
  for (let i = 0; i < N1; i++) {
   let s = 0;
   let w = 0;
   for (let b = -1; b <= 1; b++)
    for (let a = -1; a <= 1; a++) {
     const x = i + a;
     const z = j + b;
     if (x < 0 || z < 0 || x >= N1 || z >= N1) continue;
     const q = (2 - Math.abs(a)) * (2 - Math.abs(b));
     s += f[z * N1 + x] * q;
     w += q;
    }
   /* soften, fade out at the map edge */
   g[j * N1 + i] = (s / w) * sstep(0, 12, Math.min(i, j, N1 - 1 - i, N1 - 1 - j));
  }
 if (cache.size >= 4) cache.delete(cache.keys().next().value);
 cache.set(key, g);
 return g;
}

/* erosion offset (m) at a point, faded out toward the lake so it never raises ground into it (GT.dh) */
export function dhAt(f, T, x, z) {
 if (!f) return 0;
 const gx = (x + 450) / 3;
 const gz = (z + 450) / 3;
 const i = Math.floor(gx);
 const k = Math.floor(gz);
 if (i < 0 || k < 0 || i >= 300 || k >= 300) return 0;
 const fx = gx - i;
 const fz = gz - k;
 const a = k * N1 + i;
 const v = (f[a] * (1 - fx) + f[a + 1] * fx) * (1 - fz) + (f[a + N1] * (1 - fx) + f[a + N1 + 1] * fx) * fz;
 return T.lake ? v * sstep(1.3, 2.1, Math.hypot(x - T.lakeX, z - T.lakeZ) / T.lakeR) : v;
}

/* ---------- streams ---------- */
function trace(T, H, rnd) {
 const n2 = (T.mkNoise ?? createNoise2D)(rnd);
 const cand = [];
 for (let c = 0; c < 160; c++) {
  const x = (rnd() - 0.5) * 560;
  const z = (rnd() - 0.5) * 560;
  if (T.lake && Math.hypot(x - T.lakeX, z - T.lakeZ) < T.lakeR * 1.5) continue;
  cand.push([x, z, H(x, z)]);
 }
 cand.sort((a, b) => b[2] - a[2]);
 const st = [];
 /* springs on the highest ground, >90 m apart */
 for (const c of cand) if (st.length < T.streamN && st.every(s => Math.hypot(s[0] - c[0], s[1] - c[1]) > 90)) st.push(c);
 const out = [];
 const gr = (x, z) => [(H(x + 2, z) - H(x - 2, z)) / 4, (H(x, z + 2) - H(x, z - 2)) / 4];
 st.forEach(([x, z], q) => {
  const P = [];
  let [gx, gz] = gr(x, z);
  let hd = Math.atan2(-gz, -gx);
  for (let s = 0; s < 380; s++) {
   P.push([x, z]);
   [gx, gz] = gr(x, z);
   if (Math.hypot(gx, gz) > 1e-5) hd += wrapA(Math.atan2(-gz, -gx) - hd) * 0.06;
   hd += n2(s / 22, q * 7.3) * 0.05;
   x += Math.cos(hd);
   z += Math.sin(hd);
   /* map edge, the lake */
   if (Math.abs(x) > 420 || Math.abs(z) > 420 || (T.lake && Math.hypot(x - T.lakeX, z - T.lakeZ) < T.lakeR * 1.2)) break;
   /* circling in a pit */
   if (s > 40 && Math.hypot(x - P[s - 40][0], z - P[s - 40][1]) < 12) break;
  }
  if (P.length < 50) return;
  for (let it = 0; it < 3; it++) for (let i = 1; i < P.length - 1; i++) P[i] = [0, 1].map(d => P[i - 1][d] * 0.25 + P[i][d] * 0.5 + P[i + 1][d] * 0.25);
  const L = P.length;
  const X = Float32Array.from(P, p => p[0]);
  const Z = Float32Array.from(P, p => p[1]);
  const tx = new Float32Array(L);
  const tz = new Float32Array(L);
  const w = new Float32Array(L);
  const bed = new Float32Array(L);
  const raw = Float32Array.from(P, p => H(p[0], p[1]));
  for (let i = 0; i < L; i++) {
   const a = Math.max(0, i - 1);
   const b = Math.min(L - 1, i + 1);
   const l = Math.hypot(X[b] - X[a], Z[b] - Z[a]) || 1;
   tx[i] = (X[b] - X[a]) / l;
   tz[i] = (Z[b] - Z[a]) / l;
  }
  let hm = 1e9;
  for (let i = 0; i < L; i++) {
   let s = 0;
   let c = 0;
   for (let o = -10; o <= 10; o++) {
    const j = i + o;
    if (j >= 0 && j < L) {
     s += raw[j];
     c++;
    }
   }
   /* centre-line level: smoothed, never rising downstream */
   hm = Math.min(hm - 0.003, s / c);
   const dp = cl(0.4 + 0.6 * (0.5 + 0.5 * n2(i / 25, q * 3 + 33)), 0.4, 1) * sstep(0, 10, i) * sstep(0, 14, L - 1 - i);
   w[i] = cl(1.5 + 1.5 * sstep(0, L * 0.8, i) + 0.35 * n2(i / 30, q * 5 + 77), 1.5, 3);
   bed[i] = hm - dp;
  }
  out.push({ x: X, z: Z, tx, tz, w, bed, n: L });
 });
 return out;
}

/* centripetal Catmull-Rom through points [x, z], ~2 m apart, kept on the map (lim 440; 450 for a macro river, so it meets the macro ribbon on the edge) */
function crSample(pts, lim = 440) {
 const Pp = pts.map(p => [cl(p[0], -lim, lim), cl(p[1], -lim, lim)]);
 const n = Pp.length;
 const out = [Pp[0]];
 const g = i => Pp[cl(i, 0, n - 1)];
 for (let i = 0; i < n - 1; i++) {
  let p0 = g(i - 1);
  const p1 = g(i);
  const p2 = g(i + 1);
  let p3 = g(i + 2);
  if (i === 0) p0 = [2 * p1[0] - p2[0], 2 * p1[1] - p2[1]];
  if (i === n - 2) p3 = [2 * p2[0] - p1[0], 2 * p2[1] - p1[1]];
  const d = (a, b) => Math.max(1e-4, Math.hypot(a[0] - b[0], a[1] - b[1]) ** 0.5);
  const t0 = 0;
  const t1 = t0 + d(p0, p1);
  const t2 = t1 + d(p1, p2);
  const t3 = t2 + d(p2, p3);
  const m = Math.ceil(Math.hypot(p2[0] - p1[0], p2[1] - p1[1]) / 2);
  for (let k = 1; k <= m; k++) {
   const t = t1 + ((t2 - t1) * k) / m;
   out.push(
    [0, 1].map(c => {
     const a1 = lerp(p0[c], p1[c], (t - t0) / (t1 - t0));
     const a2 = lerp(p1[c], p2[c], (t - t1) / (t2 - t1));
     const a3 = lerp(p2[c], p3[c], (t - t2) / (t3 - t2));
     const b1 = lerp(a1, a2, (t - t0) / (t2 - t0));
     const b2 = lerp(a2, a3, (t - t1) / (t3 - t1));
     return lerp(b1, b2, (t - t1) / (t2 - t1));
    })
   );
  }
 }
 return out;
}

/*
 * One river from a map edge to the opposite edge (or, with a lake, into the lake), carved wider and deeper than a stream (T.riverW wide, 1.2-1.8 m deep; T.riverIce: ice strip or dark open water).
 * Route: Dijkstra over a 12 m grid of H. Cost = distance, climbs charged 14x, a little for height above the low ground, low-frequency noise so seeds differ. Then Chaikin-smoothed, resampled at 1 m, meandered, and given a bed that never rises downstream.
 */
/* the same function as gen/terrain.js (river runs: the drawn course, its end widths, the window-edge hand-over); the earlier copy here had fallen behind it: no end widths (T.riverWE), no 30 m width cap, a 410-450 m edge rise instead of the macro ribbon's own level, so the ground under the river was cut to a different course and depth than its ribbon */
function river(T, H, rnd) {
 const n2 = (T.mkNoise ?? createNoise2D)(rnd), CG = 12, NG = 76, NN2 = NG * NG, h = new Float32Array(NN2), W = T.riverW ?? 8, lk = T.lake, R2 = T.lakeR * 1.35, p0 = i => -450 + i * CG;
 let P;
 if (T.riverPath?.length > 1) P = crSample(T.riverPath, T.riverLim); // a drawn course (S.terrain.riverPath): a smooth curve through the points, no meanders
 else {
 for (let j = 0; j < NG; j++) for (let i = 0; i < NG; i++) h[j * NG + i] = H(p0(i), p0(j));
 const lo = Float32Array.from(h).sort()[NN2 * .2 | 0], ax = T.shape === 'valley' || T.shape === 'ridge' ? Math.abs(Math.cos(T.shapeA)) >= Math.abs(Math.sin(T.shapeA)) : rnd() < .5, t0 = (rnd() - .5) * 500, t1 = (rnd() - .5) * 500;
 const at = (a, b) => ax ? b * NG + a : a * NG + b; // a along the river's axis, b across
 const dist = new Float32Array(NN2).fill(1e9), prev = new Int32Array(NN2).fill(-1), hp = []; // binary heap of [dist, node]
 const push = (d, v) => { let i = hp.push([d, v]) - 1; while (i) { const q = i - 1 >> 1; if (hp[q][0] <= hp[i][0]) break; [hp[q], hp[i]] = [hp[i], hp[q]]; i = q; } };
 const pop = () => { const t = hp[0], e = hp.pop(); if (hp.length) { hp[0] = e; let i = 0; for (;;) { let m = i; const a = 2 * i + 1, b = a + 1; if (a < hp.length && hp[a][0] < hp[m][0]) m = a; if (b < hp.length && hp[b][0] < hp[m][0]) m = b; if (m === i) break; [hp[m], hp[i]] = [hp[i], hp[m]]; i = m; } } return t; };
 for (let b = 0; b < NG; b++) { const v = at(0, b); dist[v] = Math.abs(p0(b) - t0) * .4; push(dist[v], v); }
 while (hp.length) {
  const [d, u] = pop(); if (d > dist[u]) continue; const ui = u % NG, uj = u / NG | 0, ux = p0(ui), uz = p0(uj);
  for (let k = 0; k < 8; k++) { const i = ui + DX[k], j = uj + DZ[k]; if (i < 0 || j < 0 || i >= NG || j >= NG) continue; const v = j * NG + i, len = DD[k] * CG;
   const c = len * (1 + .04 * Math.max(0, h[v] - lo) + .5 * (n2(p0(i) / 70, p0(j) / 70) * .5 + .5)) + 14 * Math.max(0, h[v] - h[u]); if (d + c < dist[v]) { dist[v] = d + c; prev[v] = u; push(d + c, v); } }
 }
 let best = -1, bd = 1e12; // goal: the lake's disc, or the far edge near a random point
 for (let v = 0; v < NN2; v++) { const i = v % NG, j = v / NG | 0, x = p0(i), z = p0(j); if (lk ? Math.hypot(x - T.lakeX, z - T.lakeZ) > R2 : (ax ? i : j) !== NG - 1) continue; const c = dist[v] + (lk ? 0 : Math.abs((ax ? z : x) - t1) * .4); if (c < bd) { bd = c; best = v; } }
 if (best < 0) return null;
 P = []; for (let v = best; v >= 0; v = prev[v]) P.push([p0(v % NG), p0(v / NG | 0)]); P.reverse();
 if (lk) { const k = P.findIndex(q => Math.hypot(q[0] - T.lakeX, q[1] - T.lakeZ) < T.lakeR * 1.22); if (k > 0) P = P.slice(0, k + 1); }
 for (let it = 0; it < 3; it++) { const Q2 = [P[0]]; for (let i = 0; i < P.length - 1; i++) { const a = P[i], b = P[i + 1]; Q2.push([.75 * a[0] + .25 * b[0], .75 * a[1] + .25 * b[1]], [.25 * a[0] + .75 * b[0], .25 * a[1] + .75 * b[1]]); } Q2.push(P.at(-1)); P = Q2; }
 }
 let R = [P[0]], acc = 0; for (let i = 1; i < P.length; i++) { const a = P[i - 1], b = P[i], l = Math.hypot(b[0] - a[0], b[1] - a[1]); while (acc + 1 <= l && R.length < 2040) { acc += 1; R.push([a[0] + (b[0] - a[0]) * acc / l, a[1] + (b[1] - a[1]) * acc / l]); } acc -= l; if (R.length >= 2040) break; } // 1 m steps
 const L0 = R.length; if (L0 < (T.riverEdge ? 18 : T.riverPath?.length > 1 ? 45 : 80)) return null;
 R = R.map((q, i) => { const a = R[Math.max(0, i - 2)], b = R[Math.min(L0 - 1, i + 2)], l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, o = (T.riverPath?.length > 1 ? 0 : 9) * n2(i / 80, 7) * sstep(0, 50, i) * sstep(0, 50, L0 - 1 - i); return [q[0] - (b[1] - a[1]) / l * o, q[1] + (b[0] - a[0]) / l * o]; }); // meanders
 for (let it = 0; it < (T.riverEdge ? 1 : 6); it++) for (let i = 1; i < L0 - 1; i++) R[i] = [0, 1].map(d => R[i - 1][d] * .25 + R[i][d] * .5 + R[i + 1][d] * .25);
 const ev = (a, b) => { let s = 0; for (let i = a; i < b; i++) s += H(R[i][0], R[i][1]); return s / (b - a); };
 { const q = Math.min(40, L0 >> 1); if (ev(0, q) < ev(L0 - q, L0)) R.reverse(); } // flows from the higher end
 const L = R.length, X = Float32Array.from(R, q => q[0]), Z = Float32Array.from(R, q => q[1]), tx = new Float32Array(L), tz = new Float32Array(L), w = new Float32Array(L), bed = new Float32Array(L), raw = Float32Array.from(R, q => H(q[0], q[1]));
 for (let i = 0; i < L; i++) { const a = Math.max(0, i - 1), b = Math.min(L - 1, i + 1), l = Math.hypot(X[b] - X[a], Z[b] - Z[a]) || 1; tx[i] = (X[b] - X[a]) / l; tz[i] = (Z[b] - Z[a]) / l; }
 let hm = 1e9, wm = 0; const lakeEnd = lk && Math.hypot(X[L - 1] - T.lakeX, Z[L - 1] - T.lakeZ) < T.lakeR * 1.5;
 for (let i = 0; i < L; i++) {
  let s = 0, c = 0; for (let o = -25; o <= 25; o++) { const j = i + o; if (j >= 0 && j < L) { s += raw[j]; c++; } } hm = Math.min(hm - .003, s / c);
  { /* a macro river: the width the macro ribbon has at each end (T.riverWE), eased by distance along; the ragged variation dies out to the edge so both sides have the same width there */
   const dd = Math.max(Math.abs(X[i]), Math.abs(Z[i])), me = T.riverEdge ? sstep(380, 450, dd) : 0, we = T.riverWE, ds = Math.hypot(X[i] - T.riverPath?.[0]?.[0], Z[i] - T.riverPath?.[0]?.[1]), de = Math.hypot(X[i] - T.riverPath?.at(-1)?.[0], Z[i] - T.riverPath?.at(-1)?.[1]), Wi = we && ds + de > 1e-3 ? (we[0] * de + we[1] * ds) / (ds + de) : W;
   const v = Wi * (.85 + .3 * (.5 + .5 * n2(i / 60, 21))) * (.85 + .3 * i / L) * (1 + .1 * n2(i / 11, 51) + .05 * n2(i / 3.5, 52));
   w[i] = cl(Wi + (v - Wi) * (1 - me), 3.5, T.riverEdge ? 30 : 15); } /* + ragged width, so the banks are never parallel */ wm = Math.max(wm, w[i]);
  bed[i] = hm - (1.2 + .6 * (.5 + .5 * n2(i / 40, 41))) * (lakeEnd ? sstep(0, 12, L - 1 - i) : 1); }
 if (T.riverEdge) { const LV = new Float32Array(L); for (let i = 0; i < L; i++) { const hw = w[i] / 2, nx = -tz[i], nz = tx[i], fm = (x, z) => flatLake(T, x, z, MF.M(x, z)); LV[i] = Math.min(fm(X[i], Z[i]), fm(X[i] + nx * hw, Z[i] + nz * hw), fm(X[i] - nx * hw, Z[i] - nz * hw)); } /* the macro ribbon lies .25 over the lowest of centre and both banks; its 1 m jitter is averaged over 9 stations, over fewer to both sides alike near an end (an average to one side only lies off the slope: 5.6 cm at a tributary that ends at its junction 10 m past the border), and not in the last 10 m, where the window meets the macro's own */ for (let i = 0; i < L; i++) { let sm = 0, cn = 0; const m = Math.min(4, i, L - 1 - i); for (let o = -m; o <= m; o++) { sm += LV[i + o]; cn++; } const dd = Math.max(Math.abs(X[i]), Math.abs(Z[i])), lv = LV[i] + (sm / cn - LV[i]) * (1 - sstep(478, 488, dd)); bed[i] += (lv + .25 - (T.riverIce ? .09 : .75) - bed[i]) * sstep(400, 436, Math.max(Math.abs(X[i]), Math.abs(Z[i]))); } } /* full weight 14 m before the border, so the smoothing and the 3 m grid do not pull the level off the macro's at the crossing */ // macro river (3b): over the blend band the ice rises to the macro ribbon (M + 0.25 m)
 return { x: X, z: Z, tx, tz, w, bed, n: L, river: true, slump: !!T.macro, open: !T.riverIce, ex: Math.max(0, wm / 2 - 1.5) };
}

/* GT.prep's stream part: springs / river paths traced over H, binned into 8 m cells; null when there is nothing to carve */
export function buildStreams(T, H) {
 /* world.on: only the river handed in from the macro rivers (3b) runs; no random auto-streams */
 T = riverT(T);
 if (!T || (!T.stream && !T.river)) return null;
 const str = T.stream ? trace(T, H, mul(T.seed * 977 + 13)) : [];
 const cells = new Array(G * G);
 if (T.river) {
  const rv = river(T, H, mul(T.seed * 641 + 29));
  rv && str.push(rv);
 }
 /* the window's other river runs and courses (rivers.js windowRivers, handed in by riverT): carved like the first, as gen/terrain.js prep does; without them the ground under their ribbons stood uncut */
 (T.riverMore ?? []).forEach((r, k) => {
  const rv = river({ ...T, riverPath: r.path, riverW: Math.min(30, Math.max(4, r.w)), riverWE: r.we }, H, mul(T.seed * 641 + 29 + 97 * (k + 1)));
  rv && str.push(rv);
 });
 str.forEach((s, k) => {
  const rr = s.river ? 3 : 1;
  for (let i = 0; i < s.n; i++) {
   const cx = ((s.x[i] + CO) / CS) | 0;
   const cz = ((s.z[i] + CO) / CS) | 0;
   for (let b = -rr; b <= rr; b++)
    for (let a = -rr; a <= rr; a++) {
     const x = cx + a;
     const z = cz + b;
     if (x < 0 || z < 0 || x >= G || z >= G) continue;
     (cells[z * G + x] ??= []).push((k << 11) | i);
    }
  }
 });
 return str.length ? { str, cells } : null;
}

/* nearest stream segment within R m (8.6 + a river's extra half-width) -> Q {d, k, i, t, ex, sl}: the one function gen/terrain.js and makeCut both read (they used to be two copies) */
export function nearest(ST, Q, x, z, R) {

 const cx = ((x + CO) / CS) | 0;
 const cz = ((z + CO) / CS) | 0;
 if (cx < 0 || cz < 0 || cx >= G || cz >= G) return false;
 const l = ST.cells[cz * G + cx];
 if (!l) return false;
 let bd = 1e9;
 Q.sl = 1e9;
 for (const c of l) {
  const s = ST.str[c >> 11];
  const i = c & 2047;
  if (i >= s.n - 1) continue;
  const ax = s.x[i];
  const az = s.z[i];
  const dx = s.x[i + 1] - ax;
  const dz = s.z[i + 1] - az;
  const t = cl(((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz), 0, 1);
  const d = Math.hypot(x - ax - dx * t, z - az - dz * t);
  if (d < bd) {
   bd = d;
   Q.k = c >> 11;
   Q.i = i;
   Q.t = t;
  }
  if (s.slump) {
   /* the slump of every reach in range: the lowest wins, so two reaches at different heights (a meander neck) meet in a ridge, not a cliff */
   const e = Math.max(0, d - lerp(s.w[i], s.w[i + 1], t) / 2);
   const v = lerp(s.bed[i], s.bed[i + 1], t) + 0.55 * e + 0.4 * Math.max(0, e - 8);
   if (v < Q.sl) Q.sl = v;
  }
 }
 Q.d = bd;
 /* a river's ribbon reaches ex further out (its half-width less a stream's) */
 Q.ex = ST.str[Q.k]?.ex ?? 0;
 return bd < R + Q.ex;
}

/* GT.cut: stream bed carved into the height, a smooth bowl (width a, 0.4-1 m deep) below the centre-line level */
export function makeCut(ST) {
 MF.bank = null;
 if (!ST) return (x, z, h) => h;
 const Q = { d: 0, k: 0, i: 0, t: 0, ex: 0, sl: 0 };
 const near = (x, z, R) => nearest(ST, Q, x, z, R);
 /* beside a macro river the window keeps less rock detail towards the bank (macro/field.js blend) */
 if (ST.str.some(s => s.slump)) {
  MF.bank = (x, z) => {
   if (!near(x, z, 40)) return 1;
   const s = ST.str[Q.k];
   if (!s.slump) return 1;
   const a = lerp(s.w[Q.i], s.w[Q.i + 1], Q.t) / 2;
   return sstep(a + 8, a + 24, Q.d);
  };
 }
 return (x, z, h) => {
  if (!near(x, z, 22)) return h;
  const s = ST.str[Q.k];
  const i = Q.i;
  const t = Q.t;
  const a = lerp(s.w[i], s.w[i + 1], t) / 2;
  const bed = lerp(s.bed[i], s.bed[i + 1], t);
  if (!s.river && Q.d >= 8.6) return h;
  /* a river runs in a floodplain: ground within ~15 m is pulled down toward a bank plane 1.4 m over the bed that rises 9 % outward */
  if (s.river) {
   const f = bed + 1.4 + 0.09 * Math.max(0, Q.d - a);
   if (h > f) h += (f - h) * (1 - sstep(a + 3, 15.5, Q.d));
  }
  if (s.slump) {
   /* a macro river: snow does not hold a slope over about 45 degrees, so the bank slumps: a plane at 29 degrees from the water edge that steepens to 44 degrees past 8 m, joined to the hillside with a rounded shoulder (soft minimum, no crease), and handed back to the terrain over the last 10 m of the reach (gen/terrain.js build follows it; same numbers as GT.cut) */
   const c = Q.sl;
   const k = 1.2;
   const g = Math.min(h, c) - k * Math.log(1 + Math.exp(-Math.abs(h - c) / k));
   return h + (g - h) * (1 - sstep(10 + (s.ex ?? 0), 22 + (s.ex ?? 0), Q.d));
  }
  return bed < h ? h + (bed - h) * (1 - sstep(a * 0.7, a + 1.7, Q.d)) : h;
 };
}

/* the river's centre line every 4 m: [x, z, normal x, normal z, half width] */
export function rptsOf(ST) {
 const s = ST?.str.find(q => q.river);
 return s ? [...Array(s.n >> 2)].map((_, k) => [s.x[k * 4], s.z[k * 4], -s.tz[k * 4], s.tx[k * 4], s.w[k * 4] / 2]) : [];
}
