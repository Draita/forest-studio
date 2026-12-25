// Terrain erosion + frozen streams. Both techniques are adapted from Infinigen (Princeton, BSD-3-Clause, https://github.com/princeton-vl/infinigen):
// its terrain "erosion" element (flow routing, stream-power gullies, sediment deposited where the slope relaxes, thermal talus) and its river / ice-water surfaces.
// GT.prep(T, noise, H) once per buildTerrain: erosion field (cached per seed + hills + scale), then the stream paths. H() adds GT.dh (erosion) and runs its result through GT.cut (stream bed).
import { createNoise2D } from 'simplex-noise';
import { mul, sstep, wrapA } from '../lib/util.js';
import { SNOW } from './snow.js';
import { MF, flatLake, riverT } from '../macro/field.js';
import { ribbonGround } from '../macro/apron.js';

const N1 = 301, NN = N1 * N1, CS = 8, G = 120, CO = 480, /* the stream cells cover the window and the 30 m round it (the river runs on under the apron) */ lerp = (a, b, t) => a + (b - a) * t, cl = (v, a, b) => Math.min(b, Math.max(a, v));
let EC = { key: '', f: null }, T0 = null, ST = null, HFN = null;
const Q = { d: 0, k: 0, i: 0, t: 0, ex: 0 };
const DX = [1, -1, 0, 0, 1, 1, -1, -1], DZ = [0, 0, 1, -1, 1, -1, 1, -1], DD = [1, 1, 1, 1, 1.414, 1.414, 1.414, 1.414];

// ---------- erosion ----------
// Heights are normalised (std 8 units, 1 cell = 1 unit) so the same constants work for every hills value; the resulting change is rescaled to a soft 0.15-0.75 m amplitude at the end.
function erode(T, n) {
 const mac = T.macro && MF.M, key = mac ? [T.seed, T.hills, T.scale, MF.key, T.lake ? [T.lakeX, T.lakeZ, T.lakeR] : 0].join() : [T.seed, T.hills, T.scale].join(); if (EC.key === key) return EC.f; /* world.on: hv includes M' (same as graph/lib/erode.js) */
 const k = T.scale, r = createNoise2D(mul(T.seed * 31 + 7)), hv = new Float32Array(NN); let m = 0, m2 = 0;
 for (let j = 0, p = 0; j < N1; j++) for (let i = 0; i < N1; i++, p++) { const x = -450 + i * 3, z = -450 + j * 3, v = (n(x * k, z * k) * .7 + n(x * k * 2.7 + 9, z * k * 2.7) * .3) * T.hills + n(x / 14 + 41, z / 14 - 9) * .06 + r(x / 45, z / 45) * .5 + r(x / 17 + 9, z / 17) * .2 + (mac ? flatLake(T, x, z, MF.M(x, z)) : 0); hv[p] = v; m += v; m2 += v * v; } // same hills formula as H(), plus a little fixed relief so a flat map still drains
 m /= NN; const sc = 8 / Math.max(Math.sqrt(m2 / NN - m * m), .05); for (let p = 0; p < NN; p++) hv[p] = (hv[p] - m) * sc;
 const h0 = hv.slice(), rc = new Int32Array(NN).fill(-1), A = new Float32Array(NN).fill(1), S = new Float32Array(NN);
 for (let j = 1; j < N1 - 1; j++) for (let i = 1; i < N1 - 1; i++) { const p = j * N1 + i; let b = 1e-5, o = -1; for (let d = 0; d < 8; d++) { const q = p + DZ[d] * N1 + DX[d], s = (hv[p] - hv[q]) / DD[d]; if (s > b) { b = s; o = q; } } rc[p] = o; } // steepest of 8 neighbours; pits and the border keep -1
 let mn = 1e9, mx = -1e9; for (let p = 0; p < NN; p++) { mn = Math.min(mn, hv[p]); mx = Math.max(mx, hv[p]); }
 const K = new Float64Array(NN); for (let p = 0; p < NN; p++) K[p] = Math.floor((hv[p] - mn) / (mx - mn || 1) * 1073741823) * 131072 + p; K.sort(); // high -> low from the end
 const ord = i => { const v = K[NN - 1 - i]; return v - Math.floor(v / 131072) * 131072; };
 for (let t = 0; t < NN; t++) { const p = ord(t), q = rc[p]; if (q >= 0) A[q] += A[p]; } // drainage area
 // stream power: erosion ~ sqrt(area) * slope, limited by the carrying capacity; sediment is passed downstream and dropped where the capacity falls (fans at the foot of slopes, in pits)
 for (let t = 0; t < NN; t++) { const p = ord(t), q = rc[p]; if (q < 0) { hv[p] += S[p]; continue; }
  const dd = hv[p] - hv[q], sl = dd / (Math.abs(q - p) === N1 || Math.abs(q - p) === 1 ? 1 : 1.414), qa = Math.sqrt(A[p]), cap = .25 * qa * sl; let out = S[p];
  if (out > cap) { const dp = (out - cap) * .5; hv[p] += dp; out -= dp; } else { const e = Math.min(.03 * qa * sl, cap - out, dd * .4); hv[p] -= e; out += e; }
  S[q] += out; }
 // thermal: slopes past the talus (1.6 x the mean slope) slump into their lower neighbours, softening ridges
 let ms = 0; for (let p = N1; p < NN - N1; p++) ms += Math.abs(hv[p + 1] - hv[p]); const talus = 1.6 * ms / (NN - 2 * N1), dl = new Float32Array(NN);
 for (let it = 0; it < 6; it++) { dl.fill(0); for (let j = 1; j < N1 - 1; j++) for (let i = 1; i < N1 - 1; i++) { const p = j * N1 + i; for (let d = 0; d < 4; d++) { const q = p + DZ[d] * N1 + DX[d], df = hv[p] - hv[q] - talus; if (df > 0) { dl[p] -= df * .2; dl[q] += df * .2; } } } for (let p = 0; p < NN; p++) hv[p] += dl[p]; }
 const dv = new Float32Array(NN), ab = []; for (let p = 0; p < NN; p++) { dv[p] = hv[p] - h0[p]; if (p % 5 == 0) ab.push(Math.abs(dv[p])); } ab.sort((a, b) => a - b);
 const p98 = ab[ab.length * .98 | 0], amp = cl(.15 + .07 * T.hills, .15, .75), f = new Float32Array(NN); // metres
 if (p98 > 1e-6) for (let p = 0; p < NN; p++) f[p] = 1.6 * amp * Math.tanh(dv[p] / (1.6 * p98));
 const g = new Float32Array(NN); for (let j = 0; j < N1; j++) for (let i = 0; i < N1; i++) { let s = 0, w = 0; for (let b = -1; b <= 1; b++) for (let a = -1; a <= 1; a++) { const x = i + a, z = j + b; if (x < 0 || z < 0 || x >= N1 || z >= N1) continue; const q = (2 - Math.abs(a)) * (2 - Math.abs(b)); s += f[z * N1 + x] * q; w += q; } g[j * N1 + i] = s / w * sstep(0, 12, Math.min(i, j, N1 - 1 - i, N1 - 1 - j)); } // soften, fade out at the map edge
 EC = { key, f: g }; return g;
}

// ---------- streams ----------
function trace(T, H, rnd) {
 const n2 = createNoise2D(rnd), cand = [];
 for (let c = 0; c < 160; c++) { const x = (rnd() - .5) * 560, z = (rnd() - .5) * 560; if (T.lake && Math.hypot(x - T.lakeX, z - T.lakeZ) < T.lakeR * 1.5) continue; cand.push([x, z, H(x, z)]); }
 cand.sort((a, b) => b[2] - a[2]); const st = []; for (const c of cand) if (st.length < T.streamN && st.every(s => Math.hypot(s[0] - c[0], s[1] - c[1]) > 90)) st.push(c); // springs on the highest ground, >90 m apart
 const out = [], gr = (x, z) => [(H(x + 2, z) - H(x - 2, z)) / 4, (H(x, z + 2) - H(x, z - 2)) / 4];
 st.forEach(([x, z], q) => {
  const P = []; let [gx, gz] = gr(x, z), hd = Math.atan2(-gz, -gx);
  for (let s = 0; s < 380; s++) { P.push([x, z]); [gx, gz] = gr(x, z);
   if (Math.hypot(gx, gz) > 1e-5) hd += wrapA(Math.atan2(-gz, -gx) - hd) * .06; hd += n2(s / 22, q * 7.3) * .05; x += Math.cos(hd); z += Math.sin(hd);
   if (Math.abs(x) > 420 || Math.abs(z) > 420 || T.lake && Math.hypot(x - T.lakeX, z - T.lakeZ) < T.lakeR * 1.2) break; // map edge, the lake
   if (s > 40 && Math.hypot(x - P[s - 40][0], z - P[s - 40][1]) < 12) break; } // circling in a pit
  if (P.length < 50) return;
  for (let it = 0; it < 3; it++) for (let i = 1; i < P.length - 1; i++) { P[i] = [0, 1].map(d => P[i - 1][d] * .25 + P[i][d] * .5 + P[i + 1][d] * .25); }
  const L = P.length, X = Float32Array.from(P, p => p[0]), Z = Float32Array.from(P, p => p[1]), tx = new Float32Array(L), tz = new Float32Array(L), w = new Float32Array(L), bed = new Float32Array(L), raw = Float32Array.from(P, p => H(p[0], p[1]));
  for (let i = 0; i < L; i++) { const a = Math.max(0, i - 1), b = Math.min(L - 1, i + 1), l = Math.hypot(X[b] - X[a], Z[b] - Z[a]) || 1; tx[i] = (X[b] - X[a]) / l; tz[i] = (Z[b] - Z[a]) / l; }
  let hm = 1e9; for (let i = 0; i < L; i++) {
   let s = 0, c = 0; for (let o = -10; o <= 10; o++) { const j = i + o; if (j >= 0 && j < L) { s += raw[j]; c++; } } hm = Math.min(hm - .003, s / c); // centre-line level: smoothed, never rising downstream
   const dp = cl(.4 + .6 * (.5 + .5 * n2(i / 25, q * 3 + 33)), .4, 1) * sstep(0, 10, i) * sstep(0, 14, L - 1 - i);
   w[i] = cl(1.5 + 1.5 * sstep(0, L * .8, i) + .35 * n2(i / 30, q * 5 + 77), 1.5, 3); bed[i] = hm - dp; }
  out.push({ x: X, z: Z, tx, tz, w, bed, n: L });
 });
 return out;
}
// ---------- river ----------
// centripetal Catmull-Rom through points [x, z] (as THREE.CatmullRomCurve3 draws it in the pen overlay), ~2 m apart, kept on the map
function crSample(pts, lim = 440) { // lim 450 for a macro river (plan 3b), so it meets the macro ribbon on the edge
 const Pp = pts.map(p => [cl(p[0], -lim, lim), cl(p[1], -lim, lim)]), n = Pp.length, out = [Pp[0]], g = i => Pp[cl(i, 0, n - 1)];
 for (let i = 0; i < n - 1; i++) {
  let p0 = g(i - 1), p1 = g(i), p2 = g(i + 1), p3 = g(i + 2);
  if (i === 0) p0 = [2 * p1[0] - p2[0], 2 * p1[1] - p2[1]];
  if (i === n - 2) p3 = [2 * p2[0] - p1[0], 2 * p2[1] - p1[1]];
  const d = (a, b) => Math.max(1e-4, Math.hypot(a[0] - b[0], a[1] - b[1]) ** .5), t0 = 0, t1 = t0 + d(p0, p1), t2 = t1 + d(p1, p2), t3 = t2 + d(p2, p3), m = Math.ceil(Math.hypot(p2[0] - p1[0], p2[1] - p1[1]) / 2);
  for (let k = 1; k <= m; k++) {
   const t = t1 + (t2 - t1) * k / m;
   out.push([0, 1].map(c => {
    const a1 = lerp(p0[c], p1[c], (t - t0) / (t1 - t0)), a2 = lerp(p1[c], p2[c], (t - t1) / (t2 - t1)), a3 = lerp(p2[c], p3[c], (t - t2) / (t3 - t2)), b1 = lerp(a1, a2, (t - t0) / (t2 - t0)), b2 = lerp(a2, a3, (t - t1) / (t3 - t1));
    return lerp(b1, b2, (t - t1) / (t2 - t1));
   }));
  }
 }
 return out;
}
// One river from a map edge to the opposite edge (or, with a lake, into the lake), carved wider and deeper than a stream (T.riverW wide, 1.2-1.8 m deep; T.riverIce: ice strip or dark open water).
// Route: Dijkstra over a 12 m grid of H. Cost = distance, climbs charged 14x, a little for height above the low ground, low-frequency noise so seeds differ. Then Chaikin-smoothed, resampled at 1 m, meandered, and given a bed that never rises downstream.
function river(T, H, rnd) {
 const n2 = createNoise2D(rnd), CG = 12, NG = 76, NN2 = NG * NG, h = new Float32Array(NN2), W = T.riverW ?? 8, lk = T.lake, R2 = T.lakeR * 1.35, p0 = i => -450 + i * CG;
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

function near(x, z, R = 8.6) { // nearest stream segment within R m (8.6 + a river's extra half-width) -> Q
 const cx = (x + CO) / CS | 0, cz = (z + CO) / CS | 0; if (cx < 0 || cz < 0 || cx >= G || cz >= G) return false; const l = ST.cells[cz * G + cx]; if (!l) return false;
 let bd = 1e9; Q.sl = 1e9; for (const c of l) { const s = ST.str[c >> 11], i = c & 2047; if (i >= s.n - 1) continue; const ax = s.x[i], az = s.z[i], dx = s.x[i + 1] - ax, dz = s.z[i + 1] - az, t = cl(((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz), 0, 1), d = Math.hypot(x - ax - dx * t, z - az - dz * t); if (d < bd) { bd = d; Q.k = c >> 11; Q.i = i; Q.t = t; } if (s.slump) { const e = Math.max(0, d - lerp(s.w[i], s.w[i + 1], t) / 2), v = lerp(s.bed[i], s.bed[i + 1], t) + .55 * e + .4 * Math.max(0, e - 8); if (v < Q.sl) Q.sl = v; } /* the slump of every reach in range: the lowest wins, so two reaches at different heights (a meander neck) meet in a ridge, not a cliff */ }
 Q.d = bd; Q.ex = ST.str[Q.k]?.ex ?? 0; return bd < R + Q.ex; // a river's fine ribbon reaches ex further out (its half-width less a stream's)
}

// ice strip texture: u across (-1..1 over the channel), v along. Layers: snow-covered ice (drifts, thicker at the banks), dark clear ice with two crack sets and bubbles,
// a few open dark-water riffles with a thin grey ice rim. Plain colour / roughness / normal maps (the tracer reads no nodes).
function iceTex(THREE, n2, L, ae) {
 /* texels of 0.1 m both ways (the strip was 64 wide and 2048 long over the whole course: 28 x 60 cm texels, which smeared into long streaks). A course over 80 m repeats one 80 m tile (the uv runs in metres, seamless: the tile end is cross-faded into its start), so memory stays about what it was */
 const W = Math.max(32, Math.min(256, Math.round(2 * ae / .1))), TL = Math.min(L, 80), tiled = L > 80, Hh = Math.max(64, Math.ceil(TL / .1)), mk = () => Object.assign(document.createElement('canvas'), { width: W, height: Hh }), [cc, rr, nn] = [0, 1, 2].map(mk), [ic, ir, inn] = [cc, rr, nn].map(c => c.getContext('2d').createImageData(W, Hh)), HI = new Float32Array(W * Hh), col = [0, 0, 0], mix = (r, g, b, f) => { col[0] += (r - col[0]) * f; col[1] += (g - col[1]) * f; col[2] += (b - col[2]) * f; };
 const F = (s, c) => { /* colour, roughness and height at s metres along, c across (-1..1) */
  const ac = Math.abs(c);
  const DR = (s, c) => n2(s / 6 + 3, c * 1.3) * .6 + n2(s / 2.2 - 9, c * 3.5) * .3 + n2(s / 40 + 5, .5) * .35 + n2(s / 60 + 2, 7) * .3, dr = DR(s, c), thr = .6 - .6 * ac * ac;
  /* drifts: one wind for the whole course (across the channel, a little downstream). The edge of a drift is soft on the windward side (the field rises along the wind: about 0.5 m) and crisp on the lee side (it drops along the wind: about 7 cm). The distance to the edge is the field over its gradient in metres */
  const e = .25, ds = (DR(s + e, c) - DR(s - e, c)) / (2 * e), dx = (DR(s, c + e / ae) - DR(s, c - e / ae)) / (2 * e), gl = Math.hypot(ds, dx) || 1e-4, wc = (ds * .35 + dx * -.94) / gl, hw = .07 + .43 * sstep(-.3, .3, wc), dd = (dr - thr) / gl, dft = sstep(-hw, hw, dd);
  const rf = n2(s / 3.2 + 40, c * 1.6 + 4) * .7 + n2(s / 9 + 11, c * .8) * .4, th = sstep(.62, .7, rf) * sstep(1, .55, ac), rim = sstep(.57, .62, rf) * (1 - th) * sstep(1, .55, ac);
  const sn = Math.max(dft, sstep(.86, .97, ac) * (.65 + .35 * n2(s * .9 + c * 8, 9 + s * .3))) * (1 - th), g = n2(s * 3, c * 9) * 3;
  const xm = c * ae, k1 = n2((s * .8 + xm * .45) / 1.4 + 7, (xm * .7 - s * .4) / 1.4), k2 = n2((s * .5 - xm * .6) / 2.1 + 20, (xm * .5 + s * .55) / 2.1 + 1), cr = Math.max((1 - Math.abs(k1)) ** 40 * .9, (1 - Math.abs(k2)) ** 40 * .7) * sstep(.28, .56, n2(s / 11 + 30, xm / 6 + 5)) /* cracks only in patches */ * (1 - sn) * (1 - th) * (.5 + .5 * sstep(-.2, .4, n2(s / 7, c))), tn = n2(s / 3 + 3, c * 3) * .6 + n2(s * 1.5, c * 6) * .4, bb = sstep(.82, .94, n2(s * 3.3, c * 14)) * .5;
  col[0] = 38 + 4 * tn; col[1] = 46 + 4 * tn; col[2] = 54 + 4 * tn; mix(165, 175, 184, bb * (1 - sn)); mix(205, 212, 220, cr); mix(88, 98, 106, rim); mix(8, 20, 24, th); mix(SNOW[0] * 255 + g, SNOW[1] * 255 + g, SNOW[2] * 255 + g, sn * .92);
  let ro = (.1 + .03 * n2(s * 2.5, c * 8) + .3 * bb + .45 * cr) * (1 - sn) + .85 * sn; ro = ro * (1 - th) + .03 * th; ro += (.4 - ro) * rim;
  return [col[0], col[1], col[2], ro, sn * (.05 + .02 * n2(s * 2, c * 5)) - th * .02 - cr * .004 + rim * .01 + n2(s * 4, c * 12) * .001];
 };
 for (let j = 0; j < Hh; j++) for (let i = 0; i < W; i++) {
  const c = (i + .5) / W * 2 - 1, s = (1 - (j + .5) / Hh) * TL, o = (j * W + i) * 4, w = tiled ? sstep(.8, 1, s / TL) : 0, A = F(s, c), B = w > 0 ? F(s - TL, c) : A, V = A.map((v, k) => v + (B[k] - v) * w);
  ic.data[o] = V[0]; ic.data[o + 1] = V[1]; ic.data[o + 2] = V[2]; ic.data[o + 3] = 255; ir.data[o + 1] = V[3] * 255; ir.data[o + 3] = 255; HI[j * W + i] = V[4];
 }
 const pa = 2 * ae / W, ps = TL / Hh, jm = j => (tiled ? (j + Hh) % Hh : Math.max(0, Math.min(Hh - 1, j)));
 for (let j = 0; j < Hh; j++) for (let i = 0; i < W; i++) { const p = j * W + i, gx = (HI[p - (i > 0)] - HI[p + (i < W - 1)]) / (2 * pa), gy = (HI[jm(j + 1) * W + i] - HI[jm(j - 1) * W + i]) / (2 * ps), l = Math.hypot(gx, gy, 1); const d = inn.data; d[p * 4] = (gx / l * .5 + .5) * 255; d[p * 4 + 1] = (gy / l * .5 + .5) * 255; d[p * 4 + 2] = (.5 / l + .5) * 255; d[p * 4 + 3] = 255; }
 const T = [cc, rr, nn].map((c, m) => { c.getContext('2d').putImageData([ic, ir, inn][m], 0, 0); const t = new THREE.CanvasTexture(c); t.anisotropy = 8; t.colorSpace = m ? THREE.NoColorSpace : THREE.SRGBColorSpace; t.userData.own = true; /* main.js clear(shore) frees own textures */ if (tiled) t.wrapT = THREE.RepeatWrapping; return t; });
 T.tl = tiled ? TL : 0; /* metres of one tile along the flow, 0 = the texture covers the whole course */
 return T;
}

// ---------- river: open water bake, channel boulders ----------
// Rocks in the channel: [s (m along), x (m across from the centre line), radius]. Shared by the water bake (V wakes behind them) and the boulder mesh (snow-capped).
function rvRocks(s, rnd) {
 const out = [];
 let d = 8 + rnd() * 20;
 while (d < s.n - 6) {
  const k = 1 + ((rnd() * 2.4) | 0);
  for (let j = 0; j < k; j++) {
   const ss = d + (rnd() - 0.5) * 6,
    a = s.w[Math.min(s.n - 1, ss | 0)] / 2,
    r = 0.35 + rnd() ** 2 * 0.9;
   out.push([ss, (rnd() * 2 - 1) * Math.max(0, a - r - 0.4), r]);
  }
  d += 12 + rnd() * 40;
 }
 return out;
}
// Open-water strip bake (u across -1..1 over the channel, v along the flow). Near-black sky-mirroring water with silty shallows at the edge; flow ripples stretched along the current
// (stronger in riffles, calm behind rocks, V-shaped wakes off every rock); a ragged shelf of snow-covered ice along both banks that thickens in slow reaches and closes the channel in frozen stretches,
// its outer rim thin and glassy. Plain colour / roughness / normal maps (the tracer reads no nodes). Ripple layering after Infinigen's water (BSD-3); shelf ice after river photographs.
function rvTex(THREE, n2, L, ae, rocks) {
 const W = 256,
  Hh = Math.min(4096, Math.max(256, Math.ceil(L / 0.2))),
  mk = () => Object.assign(document.createElement('canvas'), { width: W, height: Hh }),
  cvs3 = [mk(), mk(), mk()],
  [ic, ir, inn] = cvs3.map(c => c.getContext('2d').createImageData(W, Hh)),
  HI = new Float32Array(W * Hh),
  WK = new Float32Array(W * Hh),
  CA = new Float32Array(W * Hh),
  ps = L / Hh,
  px = (2 * ae) / W,
  SN = SNOW.map(v => v * 255);
 // wakes: two arms at 0.9 r + 0.3 dt either side of each rock, 20 m long, with a calm tongue between
 for (const [sr, xr, r] of rocks) {
  for (let dt = 0.3; dt < 20; dt += ps) {
   const j = Math.round((1 - (sr + dt) / L) * Hh - 0.5);
   if (j < 0 || j >= Hh) continue;
   const am = r * 0.9 + 0.3 * dt,
    fd = (1 - dt / 20) * sstep(0, 0.8, dt),
    wd = 0.16 + 0.02 * dt;
   for (let i = 0; i < W; i++) {
    const x = (((i + 0.5) / W) * 2 - 1) * ae,
     ax = Math.abs(x - xr),
     da = Math.abs(ax - am),
     p = j * W + i;
    WK[p] = Math.max(WK[p], Math.exp(-((da / wd) ** 2)) * fd);
    CA[p] = Math.max(CA[p], sstep(am, am * 0.4, ax) * fd);
   }
  }
 }
 for (let j = 0; j < Hh; j++) {
  const s = (1 - (j + 0.5) / Hh) * L,
   fz = sstep(0.3, 0.55, n2(s / 70 + 11, 5) * 0.8 + n2(s / 23, 2) * 0.3),
   rif = sstep(0.5, 0.75, n2(s / 18 + 40, 3)),
   swL = (0.35 + 1.1 * (0.5 + 0.5 * n2(s / 45 + 3, 1)) + 0.5 * n2(s / 2.6, 4) + 0.2 * n2(s / 0.9, 9)) * (1 - 0.5 * rif) + fz * ae * 2,
   swR = (0.35 + 1.1 * (0.5 + 0.5 * n2(s / 45 + 83, 1)) + 0.5 * n2(s / 2.6, 14) + 0.2 * n2(s / 0.9, 19)) * (1 - 0.5 * rif) + fz * ae * 2;
  for (let i = 0; i < W; i++) {
   const c = ((i + 0.5) / W) * 2 - 1,
    x = c * ae,
    bd = (1 - Math.abs(c)) * ae,
    sw = (c < 0 ? swL : swR) + 0.15 * n2(s * 1.7, bd * 2),
    m = sstep(sw + 0.03, sw - 0.03, bd),
    rim = m * (1 - sstep(sw - 0.35, sw - 0.1, bd)),
    p = j * W + i,
    o = p * 4,
    wk = WK[p],
    calm = CA[p],
    sh = Math.exp(-bd / 0.9) * (0.35 + 0.3 * n2(s / 5, 3)),
    sn = sstep(sw - 0.25, sw - 0.6, bd) * (0.92 - 0.25 * sstep(0.3, 0.8, n2(s * 1.3, bd * 3))) * (1 - fz * 0.55 * sstep(0.1, 0.5, n2(s / 3, x / 1.2 + 4))),
    amp = (0.35 + 0.65 * sstep(0.2, 1.8, bd - sw)) * (1 + 1.6 * rif) * (1 - 0.7 * calm),
    wx = x + 0.45 * n2(s / 7 + 5, x / 1.6) + 0.12 * n2(s / 1.8, x / 0.5),
    ws = s + 0.6 * n2(s / 3.3 + 9, x / 0.9),
    rp = n2(ws / 2.2, wx / 0.35) * 0.35 + n2(ws / 0.9 + 17, wx / 0.15) * 0.2 + n2(ws / 6, wx / 0.8) * 0.2 + n2(ws / 14 + 3, wx / 2.2) * 0.3 + n2(ws / 0.45 + 31, wx / 0.09) * 0.12,
    dp = sstep(0.3, 2.2, bd - sw),
    ti = n2(s * 2, x * 3) * 6,
    g = n2(s * 6, x * 12) * 3,
    k = sh * 0.6 * (1 - m),
    /* clear shallows: the stony bed shows through next to the bank and the water darkens smoothly with depth */
    shal = (1 - m) * (1 - sstep(0.05, 1.7, bd - sw)),
    sv = n2(s * 2.6 + 60, x * 2.6) * 0.6 + n2(s * 7, x * 7 + 5) * 0.4,
    stone = sstep(0.1, 0.32, sv) * shal,
    pb = (0.5 + 0.5 * n2(s * 15, x * 15)) * 14;
   const dk = 1 - 0.4 * dp,
    rr = 8 * rp * amp;
   /* broad tonal drift (sky mirror patches, lighter shallows toward the bank), stretched along the current */
   const tv = n2(s / 12 + 7, x / 1.3) * 0.5 + n2(s / 4 + 21, x / 0.6) * 0.3 + n2(s / 1.6 + 5, x / 0.5) * 0.2,
    sky = (0.5 + 0.5 * tv) * (1 - 0.6 * dp),
    fo = (1 - m) * (Math.exp(-(((bd - sw - 0.04) / 0.1) ** 2)) * sstep(-0.15, 0.3, n2(s * 4, x * 9)) * 0.9 + Math.min(1, wk * 1.3) * sstep(0.1, 0.45, n2(s * 5 + 9, x * 11)) * 0.6);
   const bk = (1 - m) * Math.exp(-Math.max(0, bd - sw) / 1.1) * (0.5 + 0.5 * sstep(-0.2, 0.5, rp + 0.4 * n2(s / 1.5 + 2, x / 0.4))) * (0.6 + 0.4 * sstep(0.2, 0.7, n2(s / 5 + 14, 3))); // bank mirror, broken by ripples
   let R = (11 + rr + 7 * sky + 5 * tv) * dk + 15 * wk,
    G = (19 + rr + 9 * sky + 5 * tv) * dk + 18 * wk,
    B = (23 + rr + 13 * sky + 6 * tv) * dk + 20 * wk;
   R += (44 - R) * k;
   G += (46 - G) * k;
   B += (40 - B) * k;
   {
    const tr = shal * 0.8,
     sr = 52 + pb + 40 * stone,
     sgc = 49 + pb + 38 * stone,
     sb = 43 + pb + 34 * stone;
    R += (sr - R) * tr;
    G += (sgc - G) * tr;
    B += (sb - B) * tr;
   }
   R += (82 - R) * bk * 0.5;
   G += (92 - G) * bk * 0.5;
   B += (100 - B) * bk * 0.5;
   R += (170 - R) * fo * 0.75;
   G += (180 - G) * fo * 0.75;
   B += (186 - B) * fo * 0.75;
   // shelf: blue-grey ice under snow, glassy rim
   R += (60 + ti - R) * m;
   G += (72 + ti - G) * m;
   B += (80 + ti - B) * m;
   R += (96 - R) * rim * 0.7;
   G += (110 - G) * rim * 0.7;
   B += (118 - B) * rim * 0.7;
   R += (SN[0] + g - R) * sn * m;
   G += (SN[1] + g - G) * sn * m;
   B += (SN[2] + g - B) * sn * m;
   ic.data[o] = R;
   ic.data[o + 1] = G;
   ic.data[o + 2] = B;
   ic.data[o + 3] = 255;
   let ro = 0.045 + 0.05 * rif + 0.45 * fo + 0.08 * wk + 0.03 * Math.abs(rp) * amp;
   ro += (0.4 - ro) * stone * 0.6;
   ro = ro * (1 - m) + (0.85 * sn + 0.25 * (1 - sn)) * m;
   ro += (0.2 - ro) * rim * 0.6;
   ir.data[o + 1] = ro * 255;
   ir.data[o + 3] = 255;
   HI[p] = m * (0.05 + 0.02 * n2(s * 3, x * 5) + sn * 0.015 * n2(s * 9, x * 18)) + (1 - m) * (rp * 0.014 * amp * (1 - shal * 0.6) + wk * 0.015 + stone * 0.035 + shal * 0.004 * n2(s * 15, x * 15)) - rim * 0.01;
  }
 }
 for (let j = 0; j < Hh; j++)
  for (let i = 0; i < W; i++) {
   const p = j * W + i,
    gx = (HI[p - (i > 0)] - HI[p + (i < W - 1)]) / (2 * px),
    gy = (HI[p + W * (j < Hh - 1)] - HI[p - W * (j > 0)]) / (2 * ps),
    l = Math.hypot(gx, gy, 1),
    d = inn.data;
   d[p * 4] = (gx / l * 0.5 + 0.5) * 255;
   d[p * 4 + 1] = (gy / l * 0.5 + 0.5) * 255;
   d[p * 4 + 2] = (0.5 / l + 0.5) * 255;
   d[p * 4 + 3] = 255;
  }
 return cvs3.map((c, m) => {
  c.getContext('2d').putImageData([ic, ir, inn][m], 0, 0);
  const t = new THREE.CanvasTexture(c);
  t.anisotropy = 8;
  t.colorSpace = m ? THREE.NoColorSpace : THREE.SRGBColorSpace;
  t.userData.own = true; /* main.js clear(shore) frees own textures */
  return t;
 });
}
// Boulders in the channel: smooth deformed spheres, wet dark rock below, a snow pillow on every upward face (the same normal-based cap as the field rocks). One merged geometry,
// vertex colours, world uv like the bank ribbon.
function rvRockGeo(TH, rocks, s, n2, y0) {
 const P = [],
  C = [],
  U = [],
  I = [];
 rocks.forEach(([ss, x, r], k) => {
  const g = new TH.SphereGeometry(1, 16, 10),
   p = g.attributes.position,
   i = Math.min(s.n - 2, ss | 0),
   cx = s.x[i] - s.tz[i] * x,
   cz = s.z[i] + s.tx[i] * x,
   wy = s.bed[i] + y0,
   sx = r * (1 + 0.4 * n2(k, 1)),
   sy = r * (0.5 + 0.3 * n2(k, 2)),
   sz = r * (1 + 0.4 * n2(k, 3));
  for (let v = 0; v < p.count; v++) {
   const vx = p.getX(v),
    vy = p.getY(v),
    vz = p.getZ(v),
    d = 1 + 0.2 * n2(vx * 1.6 + k * 7, vy * 1.6 + vz * 1.6) + 0.07 * n2(vx * 5 + k, vz * 5);
   p.setXYZ(v, cx + vx * d * sx, wy - 0.12 * r + Math.max(vy * d, -0.5) * sy + sy * 0.45, cz + vz * d * sz);
  }
  g.computeVertexNormals();
  const nr = g.attributes.normal,
   w = [];
  for (let v = 0; v < p.count; v++) w.push(sstep(0.12, 0.5, nr.getY(v) + 0.3 * n2(p.getX(v) * 3 + k, p.getZ(v) * 3)));
  for (let v = 0; v < p.count; v++) {
   const q = 0.09 * Math.sqrt(r) * w[v];
   p.setXYZ(v, p.getX(v) + nr.getX(v) * q, p.getY(v) + nr.getY(v) * q, p.getZ(v) + nr.getZ(v) * q);
  }
  const base = P.length / 3,
   tn = 0.8 + 0.4 * n2(k * 3, 7);
  for (let v = 0; v < p.count; v++) {
   const px = p.getX(v),
    py = p.getY(v),
    pz = p.getZ(v),
    wet = 0.55 + 0.45 * sstep(wy + 0.1, wy + 0.5, py),
    q = w[v];
   P.push(px, py, pz);
   C.push(0.2 * tn * wet + (SNOW[0] - 0.2 * tn * wet) * q, 0.19 * tn * wet + (SNOW[1] - 0.19 * tn * wet) * q, 0.18 * tn * wet + (SNOW[2] - 0.18 * tn * wet) * q);
   U.push(0.5 + px / 900, 0.5 - pz / 900);
  }
  for (const idx of g.index.array) I.push(base + idx);
 });
 const g = new TH.BufferGeometry();
 g.setAttribute('position', new TH.BufferAttribute(new Float32Array(P), 3));
 g.setAttribute('color', new TH.BufferAttribute(new Float32Array(C), 3));
 g.setAttribute('uv', new TH.BufferAttribute(new Float32Array(U), 2));
 g.setIndex(new TH.BufferAttribute(new Uint32Array(I), 1));
 g.computeVertexNormals();
 return g;
}

export const GT = {
 snk: null, ms: 0, lens: () => ST?.str.map(s => s.n),
 /* how far (m) the ground under (x, z) is sunk where a fine ribbon lies over it: the window ground's own rule (vertices within 5.8 m of a macro river, 3.2 m of a stream sink 3 m); the apron beyond the window takes it too (apron.js) */
 sink: (x, z) => (ST && near(x, z) && Q.d < (T0?.macro && ST.str[Q.k].river ? 5.8 : 3.2) + Q.ex ? 3 : 0),
 /* the apron's own sink: the ribbon's whole footprint (its rim at 8.6 m + ex), not only the 3 m grid's 5.8 m: the drawn ribbon there is not the window's Ht, so the apron stays under it */
 sinkApron: (x, z) => (ST && near(x, z) && Q.d < 6.4 + Q.ex + 1.7 * sstep(450, 460, Math.max(Math.abs(x), Math.abs(z))) ? 4.6 * (1 - sstep(5.8 + Q.ex, 6.4 + Q.ex + 1.7 * sstep(450, 460, Math.max(Math.abs(x), Math.abs(z))), Q.d)) * (1 - sstep(478, 488, Math.max(Math.abs(x), Math.abs(z)))) : 0), /* full under the water and the walls, none at the rim (so the drawn apron meets the rim), none at the river's far end */
 rivers: () => ST?.str.filter(q => q.river) ?? [], /* every river of the window: x, z, w, bed arrays (tools/graph/macro-window-edge-check.mjs) */
 // the river's centre line every 4 m: [x, z, normal x, normal z, half width]
 rpts() { const s = ST?.str.find(q => q.river); return s ? [...Array(s.n >> 2)].map((_, k) => [s.x[k * 4], s.z[k * 4], -s.tz[k * 4], s.tx[k * 4], s.w[k * 4] / 2]) : []; },
 // distance (m) from a point to the river's water edge (negative on the water), 99 beyond ~16 m
 wd(x, z) { const cx = (x + CO) / CS | 0, cz = (z + CO) / CS | 0; if (!ST || cx < 0 || cz < 0 || cx >= G || cz >= G) return 99; let bd = 99;
  for (const c of ST.cells[cz * G + cx] ?? []) { const s = ST.str[c >> 11], i = c & 2047; if (!s.river || i >= s.n - 1) continue; const ax = s.x[i], az = s.z[i], dx = s.x[i + 1] - ax, dz = s.z[i + 1] - az, t = cl(((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz), 0, 1); bd = Math.min(bd, Math.hypot(x - ax - dx * t, z - az - dz * t) - lerp(s.w[i], s.w[i + 1], t) / 2); }
  return bd; },
 // erosion offset (m) at a point, faded out toward the lake so it never raises ground into it
 dh(x, z) { const f = EC.f; if (!f || !T0) return 0; const gx = (x + 450) / 3, gz = (z + 450) / 3, i = Math.floor(gx), k = Math.floor(gz); if (i < 0 || k < 0 || i >= 300 || k >= 300) return 0;
  const fx = gx - i, fz = gz - k, a = k * N1 + i, v = (f[a] * (1 - fx) + f[a + 1] * fx) * (1 - fz) + (f[a + N1] * (1 - fx) + f[a + N1 + 1] * fx) * fz; return T0.lake ? v * sstep(1.3, 2.1, Math.hypot(x - T0.lakeX, z - T0.lakeZ) / T0.lakeR) : v; },
 // stream bed carved into the height: a smooth bowl (width a, 0.4-1 m deep) below the centre-line level
 cut(x, z, h) {
  if (!ST || !near(x, z, 22)) return h;
  const s = ST.str[Q.k], i = Q.i, t = Q.t, a = lerp(s.w[i], s.w[i + 1], t) / 2, bed = lerp(s.bed[i], s.bed[i + 1], t);
  if (!s.river && Q.d >= 8.6) return h;
  // a river runs in a floodplain: ground within ~15 m is pulled down toward a bank plane 1.4 m over the bed that rises 9 % outward, so the water is never hidden in a slot between hills
  if (s.river) { const f = bed + 1.4 + .09 * Math.max(0, Q.d - a); if (h > f) h += (f - h) * (1 - sstep(a + 3, 15.5, Q.d)); }
  if (s.slump) { /* a macro river: snow does not hold a slope over about 45 degrees, so the bank slumps: a plane at 29 degrees from the water edge that steepens to 44 degrees past 8 m, joined to the hillside with a rounded shoulder (soft minimum, no crease), and handed back to the terrain over the last 10 m of the reach so there is no cut-off cliff at its end (it was a hard min(h, plane) that stopped dead at 16 m) */
   const c = Q.sl, k = 1.2, g = Math.min(h, c) - k * Math.log(1 + Math.exp(-Math.abs(h - c) / k)); return h + (g - h) * (1 - sstep(10 + Q.ex, 22 + Q.ex, Q.d)); }
  return bed < h ? h + (bed - h) * (1 - sstep(a * .7, a + 1.7, Q.d)) : h;
 },
 // height as rendered inside the fine stream ribbon (else null: the caller falls back to the 3 m grid)
 ht(x, z, Hg) {
  if (ST?.on && ST.tri && Math.abs(x) < 450 && Math.abs(z) < 450) { /* the walking and placing height is the drawn top surface: the bank ribbon or the drawn grid (its sunk vertices included), whichever is higher */ let y = -1e9; for (const q of ST.tri.get(Math.floor(x / 2) * 4096 + Math.floor(z / 2)) ?? []) { const d = (q[5] - q[8]) * (q[0] - q[6]) + (q[6] - q[3]) * (q[2] - q[8]); if (!d) continue; const l1 = ((q[5] - q[8]) * (x - q[6]) + (q[6] - q[3]) * (z - q[8])) / d, l2 = ((q[8] - q[2]) * (x - q[6]) + (q[0] - q[6]) * (z - q[8])) / d, l3 = 1 - l1 - l2; if (l1 >= -1e-9 && l2 >= -1e-9 && l3 >= -1e-9) y = Math.max(y, l1 * q[1] + l2 * q[4] + l3 * q[7]); } return y > -1e8 ? Math.max(y, ST.drawn(x, z)) : ST.drawn(x, z); }
  if (!ST?.on || !near(x, z)) return null; const g = Hg(x, z), tg = ST.str[Q.k].slump ? Math.min(g, Q.sl) : HFN(x, z); /* a macro river's ribbon follows the drawn 3 m grid, never above the slump plane (hr() in build): that is what is drawn there, not the analytic H (it differs from the grid by up to 0.8 m on a bend) */ return g + (tg - g) * (1 - sstep(4 + Q.ex, 8.6 + Q.ex, Q.d)); },
 prep(T, noise, H) { 
  const t0 = performance.now(); T0 = T; ST = null; MF.bank = null; HFN = H; this.snk = null; EC.f = erode(T, noise); this.ms = performance.now() - t0; T = riverT(T); if (!T || !T.stream && !T.river) return; // world.on: only the macro river (3b), no auto-streams
  const str = T.stream ? trace(T, H, mul(T.seed * 977 + 13)) : [], cells = new Array(G * G);
  if (T.river) { const rv = river(T, H, mul(T.seed * 641 + 29)); rv && str.push(rv); } (T.riverMore ?? []).forEach((r, k) => { const rv = river({ ...T, riverPath: r.path, riverW: Math.min(30, Math.max(4, r.w)), riverWE: r.we }, H, mul(T.seed * 641 + 29 + 97 * (k + 1))); rv && str.push(rv); }); str.forEach((s, k) => { const rr = s.river ? 3 : 1; for (let i = 0; i < s.n; i++) { const cx = (s.x[i] + CO) / CS | 0, cz = (s.z[i] + CO) / CS | 0; for (let b = -rr; b <= rr; b++) for (let a = -rr; a <= rr; a++) { const x = cx + a, z = cz + b; if (x < 0 || z < 0 || x >= G || z >= G) continue; (cells[z * G + x] ??= []).push(k << 11 | i); } } });
  if (str.length) ST = { str, cells, on: false };
  MF.bank = ST && str.some(s => s.slump) ? (x, z) => { if (!near(x, z, 40)) return 1; const s = ST.str[Q.k]; return s.slump ? sstep(lerp(s.w[Q.i], s.w[Q.i + 1], Q.t) / 2 + 8, lerp(s.w[Q.i], s.w[Q.i + 1], Q.t) / 2 + 24, Q.d) : 1; } : null;
 },
 // fine meshes: snow bank ribbon (undercut cornice along both edges, the bed, blend back into the 3 m grid) and the ice strip. ctx: { THREE, group, Hg, tCol, snow (the lake-skirt snow material), carve }
 build(c) { 
  if (!ST) return; const { THREE: TH, group, Hg: Hw, tCol, snow } = c, Hg = (x, z) => (Math.max(Math.abs(x), Math.abs(z)) > 450 && MF.M ? ribbonGround(Hw, MF.M, x, z, true) : Hw(x, z)) /* the rim row's ground: past the dents of the sunk vertices it is the plain grid inside and the apron's drawn surface outside */, HgN = (x, z) => (Math.max(Math.abs(x), Math.abs(z)) > 450 && MF.M ? ribbonGround(Hw, MF.M, x, z, true) : Hw(x, z)) /* without the sink: the ground the banks rise to */, H = HFN, n2 = createNoise2D(mul(T0.seed * 5 + 3)), b0 = c.base; this.snk = []; const sk = new Set(), drawnIn = (x, z) => { const gx = (x + 450) / 3, gz = (z + 450) / 3, ix = Math.max(0, Math.min(299, Math.floor(gx))), iz = Math.max(0, Math.min(299, Math.floor(gz))), fx = gx - ix, fz = gz - iz, h = (i, k) => b0[(k * 301 + i) * 3 + 1] - (sk.has(k * 301 + i) ? 3 : 0); return fx + fz <= 1 ? h(ix, iz) + (h(ix + 1, iz) - h(ix, iz)) * fx + (h(ix, iz + 1) - h(ix, iz)) * fz : h(ix + 1, iz + 1) + (h(ix, iz + 1) - h(ix + 1, iz + 1)) * (1 - fx) + (h(ix + 1, iz) - h(ix + 1, iz + 1)) * (1 - fz); }; /* the 3 m grid as rendered: the vertices under the ribbon are sunk 3 m, so the triangles beside the ribbon dip */
  for (let i = 0; i < b0.length / 3; i++) { near(b0[i * 3], b0[i * 3 + 2]) && Q.d < (T0?.macro && ST.str[Q.k >> 11].river ? 5.8 : 3.2) + Q.ex && sk.add(i); } this.snk = [...sk]; c.carve(); // vertices within 5.8 m (the slumped wall is up to 3.7 m wide) sink 3 m under the ribbon
  ST.tri = new Map(); ST.drawn = drawnIn; /* the bank ribbons' triangles by 2 m cell: ht() reads the drawn surface itself */
  ST.str.forEach(s => {
   const wide = !!(T0?.macro && s.river), Hs = wide ? HgN : H, /* a macro river: the ground as drawn (the 3 m grid under the window blend, with the cut) - the plain H is not what stands there */ L = s.n, FAR = [1.3, 2.4, 4.2, 5.6, 8, 10.2, 12.5].map(o => o + s.ex) /* the rim lies past the 3 m grid's dents beside the ribbon (the sunk vertices reach 5.8 m, their triangles 4.3 m further): 10.4 m, where the ground is the plain grid again */, M = 1 + 2 * (8 + FAR.length), P = new Float32Array(L * M * 3), C = new Float32Array(L * M * 3), U = new Float32Array(L * M * 2), I = new Uint32Array((L - 1) * (M - 1) * 6);
   const LP = new Float32Array(L * 6); /* per station and side: snow lip thickness, overhang, sag (applied after the column smoothing) */
   for (let i = 0; i < L; i++) {
    const nx = -s.tz[i], nz = s.tx[i], a = s.w[i] / 2, bed = s.bed[i], at = (o, sg) => [s.x[i] + nx * o * sg, s.z[i] + nz * o * sg];
    const side = sg => {
     /* ragged bank: the edge wanders in and out, mostly inward so the snow lip overhangs the water. cb breaks the cornice in places: the snow has fallen away and dark soil shows */
     const bn = n2(i / 9, sg * 7.3 + 2) * .5 + n2(i / 2.7, sg * 3.1 + 4) * .2,
      ab = a + (bn - .35) * .4,
      cb = sstep(.55, .78, n2(i / 6 + 40, sg * 2.9 + 13)),
      lip = (.12 + .22 * (.5 + .5 * n2(i / 6, sg * 5.1 + 8))) * (1 - .8 * cb),
      sl = .3 + .2 * (.5 + .5 * n2(i / 8, sg * 4.4 + 1)),
      [tx, tz] = at(a + (wide ? 3 : 2.6), sg),
      top = Math.max(Hs(tx, tz), bed + .3) + .1 * n2(i / 5, sg * 2.3 + 6),
      hg = top - bed,
      /* slumped bank: snow does not stand steeper than about 50 degrees, so the wall runs out at 30-40 degrees (run = height x 1.2-1.9), the lip is rounded and broken (cb), not an overhang */
      run = wide ? Math.max(sl + .4, hg * (1.5 + .35 * n2(i / 14, sg * 1.7 + 9))) * (1 - .12 * cb) : 0, /* only a river in a macro world (T0.macro, passed in by riverT) gets the slumped bank; scenes and streams keep the undercut cornice */
      wob = (f, k) => .16 * n2(i / 1.8 + k * 5, f * 4 + sg * 3 + k),
      ledge = (f, k) => .07 * hg * n2(i / 2.4 + k * 9, f * 3 + sg),
      [cx, cz] = at(ab + run + .55 + cb * .3, sg),
      crest = .5 * (top + Hs(cx, cz)) + .05 + .05 * n2(i / 4, sg * 1.9 + 3) - cb * .1,
      /* a wall row follows the ground H the trees and the walker stand on (cut() gives the same 35 degree slump) to within 3 cm below it: a row is lifted to H - 3 cm, never lowered */
      hr = (o, y, tt, sc) => { const g = Hs(...at(o, sg)); return [o, Math.min(Math.max(y, (pl => pl + Math.max(0, g - pl) /* the drawn grid is the chord of the 3 m cells: over the slump's rounded shoulder it lies up to 0.3 m above the plane, and a ribbon on the plane lay under it (the grey teeth along the bank); from 2-5 m off the water edge the ribbon follows the drawn ground */ * sstep(1, 2.5, o - a))(bed + .55 * Math.max(0, o - a) + .4 * Math.max(0, o - a - 8)) - .03), g + .08), tt, sc]; }, /* within [the ground (never above the 35 degree slump) - 3 cm, the ground + 8 cm]: a row above the ground made a step down to the next ground row */ /* the ground, but never above the cut's own 35 degree slump from the water edge (the 3 m grid smears a 2 m step into a wall at the first row) */
      /* snow lip with real thickness (wide banks): the tip row splits in three (dark recess under the slab, the slab front, the roll), all at one place here so the column smoothing leaves them alone; the thickness, overhang and sag are put on after the smoothing */
      tipR = hr(ab + run * .95 - lip * .3, top - .12 - cb * .22, 2, 0),
      gp = sstep(.5, .92, n2(i / 5 + 120, sg * 2.2 + 17)),
      br = Math.max(cb, gp),
      brs = [1, 2, 3, 2, 1].reduce((u, w, k) => u + w * Math.max(sstep(.55, .78, n2((i + k - 2) / 6 + 40, sg * 2.9 + 13)), sstep(.5, .92, n2((i + k - 2) / 5 + 120, sg * 2.2 + 17))), 0) / 9, /* the broken stretches fade in over a few stations */
      th = (.2 + .28 * (.5 + .5 * n2(i / 5.2 + 130, sg * 3.3 + 21))) * (1 - .85 * brs),
      ov = (.12 + .22 * (.5 + .5 * n2(i / 5.5 + 140, sg * 4.1 + 23))) * (1 - brs),
      sag = .14 * sstep(-.2, .6, n2(i / 7 + 150, sg * 1.9 + 29)) * (1 - brs) + .05 * (.5 + .5 * n2(i / 1.7 + 160, sg * 5.3)),
      rows = [
       ...(wide ? [
[a * .5, bed + .02, 1, 0],
       [ab + .1, bed + .04, 1, 0],
       hr(ab + run * .46 + wob(.4, 2), bed + .5 * hg + ledge(.5, 2), 1, .25),
       hr(ab + run * .76 + wob(.7, 3), bed + .78 * hg + ledge(.8, 3), 1, .5),
       tipR,
       [tipR[0], tipR[1], br > .5 ? 1 : 0, br > .5 ? .1 : 1],
       hr(ab + run + .12 + cb * .3 + .1 * n2(i / 2.2 + 55, sg * 1.7), top + .04 - cb * .1 + .09 * n2(i / 3.1 + 61, sg * 2.1) + .04 * n2(i / .9, sg + 9), 0, 1),
       hr(ab + run + .55 + cb * .3 + .18 * n2(i / 3.4 + 77, sg * 2.6), crest + .1 * n2(i / 4.3 + 83, sg * 1.3) + .05 * n2(i / 1.3 + 3, sg * 4.1), 0, 1),
       ] : [
[a * .5, bed + .02, 1, 0],
       [ab + .1, bed + .04, 1, 0],
       [ab + .1 + (sl - .1) * .5 + wob(.2, 1), bed + .22 * hg + ledge(.2, 1), 1, .05],
       [ab + sl + wob(.4, 2), bed + .5 * hg + ledge(.5, 2), 1, .25],
       [ab + sl * .5 - lip * .4 + wob(.7, 3), bed + .76 * hg + ledge(.8, 3), 1, .5],
       [ab - lip, top - .1 - cb * .22, 1, .85 * (1 - cb) + .1],
       [ab + .12 + cb * .3 + .1 * n2(i / 2.2 + 55, sg * 1.7), top + .04 - cb * .1 + .09 * n2(i / 3.1 + 61, sg * 2.1) + .04 * n2(i / .9, sg + 9), 0, 1],
       [ab + .55 + cb * .3 + .18 * n2(i / 3.4 + 77, sg * 2.6), crest + .1 * n2(i / 4.3 + 83, sg * 1.3) + .05 * n2(i / 1.3 + 3, sg * 4.1), 0, 1]
       ])]; /* bed, toe, three undercut wall rows, cornice tip (overhangs the water edge), roll, crest. The 4th value is the snow cover on the wall */
     FAR.forEach((o, fi) => {
      const o2 = Math.max(o, ab + run + .85 + fi * .3),
       [x, z] = at(o2, sg),
       g = Hg(x, z),
       f = Hs(x, z),
       fl = 1 - sstep(4 + s.ex, 8.6 + s.ex, o2);
      rows.push([o2, fi >= FAR.length - 2 ? g - (fi === FAR.length - 1 ? .15 : .04) : g + (f - g) * fl + .01 - .03 * (1 - fl), 0, 0]); /* the last two rows run from just under the drawn ground to 15 cm under it: the ribbon crosses the ground at a shallow angle instead of ending above it (no step, no slit) */ /* the outer rim ends 2 cm under the ground (the bank check wants it within 3 cm): overlap, not a lip or a slit */
     });
     if (wide) LP.set([th, ov, sag], (i * 2 + (sg < 0 ? 0 : 1)) * 3);
     return rows;
    };
    const R = side(-1).reverse().map(([o, y, t, sc]) => [-o, y, t, sc]).concat([[0, bed, 1, 0]], side(1));
    /* soil shows only in patches (about a third of the bank): the outer side of a bend (undercut), tall banks, and a slow noise; elsewhere the snow runs down to the ice */
    const i3 = Math.min(L - 1, i + 3), i0 = Math.max(0, i - 3), kb = (s.tx[i3] - s.tx[i0]) * nx + (s.tz[i3] - s.tz[i0]) * nz,
     sF = [-1, 1].map(sg => .5 + .5 * n2(i / 21 + 200, sg * 3.7 + 31) + .28 * sstep(.005, .05, -sg * kb) + .14 * sstep(1.6, 3, R[sg < 0 ? 0 : R.length - 1][1] - bed) - .45); /* soil only on the tall or undercut banks: snow banks are soft and run down to the water */
    R.forEach(([o, y, t, sc], j) => {
     const [x, z] = at(o, 1),
      q = (i * M + j) * 3,
      hh = y - bed,
      kk = sstep(.08, .3, hh);
     let col0 = tCol(x, z, y), pv = 1;
     if (t) {
      /* bank face: dark soil in strata with rusty root seams, snow draped in patches that thickens toward the cornice */
      const st = n2(i / 11 + 70, hh * 7 + o * .3),
       pt = .6 * n2(i / 4 + 20, hh * 2.5 + o) + .4 * n2(i / 1.9 + 33, hh * 4 + o * 1.5),
       rt = sstep(.55, .9, n2(i / 2 + 90, hh * 3 + o)) * .8,
       sf = sstep(.1, .9, pt + (sc - .5) * 1.5) * kk * .8,
       PP = pv = t === 2 ? 1 : sstep(.5, .58, sF[o < 0 ? 0 : 1] + .14 * n2(i / 1.6 + 210, hh * 3.5 + o * .7)), /* 1 in a soil patch */
       stn = sstep(.72, .86, n2(i / .8 + 230, hh * 5 + o * 2.3)), dust = sstep(.55, .85, n2(i / .9 + 240, hh * 6 + o)) * .75,
       sn0 = col0.map((v, d) => v * [.96, .98, 1][d]); /* the snow on the wall is the ground's own snow colour, not a grey */
      col0 = [.1, .085, .07].map((v, d) => {
       const sv = ((v + kk * [.13, .08, .06][d] * (.7 + .5 * st)) * (1 - .5 * rt)) * (1 - stn * .5) + stn * [.3, .29, .27][d] * .5;
       if (t === 2) return sv * .45;
       const so = sv + (sn0[d] - sv) * Math.max(sf, dust);
       return sn0[d] * (1 - PP) * .97 + so * PP;
      });
     }
     const wet = t ? (1 - sstep(.12, .42, Math.abs(hh - .75))) * (.55 + .45 * n2(i / 3, o * .5 + 3)) * .8 * pv : 0,
      col = col0.map(v => v + (.04 - v) * wet);
     P.set([x, y, z], q);
     C.set(col, q);
     U.set([.5 + x / 900, .5 - z / 900], (i * M + j) * 2);
    });
   }
   /* lumps, not teeth: the rows are built station by station from noise and the ground under them, which at 1 m spacing turns the bank edge into a row of 0.5-1.5 m teeth (bends of 50-60 degrees between neighbours). Every column but the bed, the centre and the outer ground rows is smoothed along the stations (offset across the stream and height, 7 stations: features under about 4 m go, the bends and the slow width stay); the lip rows are only smoothed where the macro world's slumped bank is built (wide) */
   if (wide) {
    const KW = [1, 2, 3, 4, 3, 2, 1], KS = 16, JS = [], C0 = 8 + FAR.length; for (let j = 0; j < M; j++) if (j >= 2 && j <= 2 * (8 + FAR.length) - 2 && j !== C0) JS.push(j);
    const off = new Float32Array(L), hy = new Float32Array(L);
    for (const j of JS) {
     if (Math.abs(j - C0) > 8) continue; /* the 8 rows each side of the centre: bed to crest; the FAR rows keep following the ground */
     for (let i = 0; i < L; i++) { const q = (i * M + j) * 3; off[i] = (P[q] - s.x[i]) * -s.tz[i] + (P[q + 2] - s.z[i]) * s.tx[i]; hy[i] = P[q + 1]; }
     for (let i = 0; i < L; i++) { let so = 0, sh = 0, sw = 0; for (let k = -3; k <= 3; k++) { const ii = i + k; if (ii < 0 || ii >= L) continue; const w = KW[k + 3]; so += w * off[ii]; sh += w * hy[ii]; sw += w; } const q = (i * M + j) * 3, o = so / sw; P[q] = s.x[i] - s.tz[i] * o; P[q + 2] = s.z[i] + s.tx[i] * o; P[q + 1] = sh / sw; }
    }
   }
   if (wide) {
    /* the lip: dark recess under the slab, the slab front overhangs the soil, the roll sags */
    const C0 = 8 + FAR.length, ob = (q, i, sn) => ((P[q] - s.x[i]) * -s.tz[i] + (P[q + 2] - s.z[i]) * s.tx[i]) * sn, put = (q, i, sn, o, y) => { P[q] = s.x[i] - s.tz[i] * o * sn; P[q + 2] = s.z[i] + s.tx[i] * o * sn; P[q + 1] = y; };
    for (let i = 0; i < L; i++) for (let sd = 0; sd < 2; sd++) {
     const sn = sd ? 1 : -1, [th, ov, sag] = [LP[(i * 2 + sd) * 3], LP[(i * 2 + sd) * 3 + 1], LP[(i * 2 + sd) * 3 + 2]], qR = (i * M + C0 + sn * 5) * 3, qE = qR + sn * 3 * M * 0 + sn * 3, qL = qR + sn * 6, oR = ob(qR, i, sn), yR = P[qR + 1], oL = ob(qL, i, sn), yL = P[qL + 1];
     put(qR, i, sn, oR + th * .4, yR - th);
     put(qE, i, sn, oR - ov, yR - th * .4 - sag);
     put(qL, i, sn, oL, yL);
    }
   }
   if (wide) for (let i = 0; i < L; i++) { /* the hand-over to the painted river: the banks' last 10 m sink to just under the ground (the macro chunk), so the wall, lip and bed fade out instead of ending in a cut */ const fe = sstep(478, 488, Math.max(Math.abs(s.x[i]), Math.abs(s.z[i]))); if (fe > 0) for (let j = 0; j < M; j++) { const q = (i * M + j) * 3, off = Math.abs((P[q] - s.x[i]) * -s.tz[i] + (P[q + 2] - s.z[i]) * s.tx[i]); if (off < s.w[i] / 2 + .3) { P[q + 1] -= .35 * fe; continue; } /* the bed dives with the water (.35 m, the ice mesh below) and stays under it */ /* the channel columns stay down: the bed rising to the ground put a strip of snow over the water before the painted river begins (K export: ribbon over water at 467-476 m) */ const gy = Hg(P[q], P[q + 2]) - .02; P[q + 1] += (gy - P[q + 1]) * fe; } }
   for (let i = 0, n = 0; i < L - 1; i++) for (let j = 0; j < M - 1; j++) { const A = i * M + j, B = (i + 1) * M + j; I.set([A, A + 1, B, B, A + 1, B + 1], n); n += 6; }
   const g = new TH.BufferGeometry(); g.setAttribute('position', new TH.BufferAttribute(P, 3)); g.setAttribute('color', new TH.BufferAttribute(C, 3)); g.setAttribute('uv', new TH.BufferAttribute(U, 2)); g.setIndex(new TH.BufferAttribute(I, 1)); g.computeVertexNormals();
   { /* the last 3 m before the crossing take the ground's own shading normal (from the drawn ground), so the ribbon's rim has no lighter or darker line against the ground beside it: the outermost column fully, the next one half */
    const Nn = g.attributes.normal.array;
    for (let i = 0; i < L; i++) for (const [j, w] of [[0, 1], [1, .55], [M - 1, 1], [M - 2, .55]]) {
     const q = (i * M + j) * 3, x = P[q], z = P[q + 2], hx = (Hg(x + 1.5, z) - Hg(x - 1.5, z)) / 3, hz = (Hg(x, z + 1.5) - Hg(x, z - 1.5)) / 3, l = Math.hypot(hx, 1, hz);
     const a0 = Nn[q] * (1 - w) - hx / l * w, a1 = Nn[q + 1] * (1 - w) + 1 / l * w, a2 = Nn[q + 2] * (1 - w) - hz / l * w, ln = Math.hypot(a0, a1, a2) || 1;
     Nn[q] = a0 / ln; Nn[q + 1] = a1 / ln; Nn[q + 2] = a2 / ln;
    }
   }
   if (wide) { /* the lip's rolled edge folds back over itself by up to 0.3 m (the slab overhang), which put a 40-58 degree crease between neighbouring columns in the normals: the thin wavy line along every bank. The geometry stays; the normals of the lip columns (3 each side of the roll) are smoothed across the columns, eight passes (mean angle 51 to 6 degrees) */
    const Nn = g.attributes.normal.array, C0 = 8 + FAR.length;
    for (let pass = 0; pass < (globalThis.LIPPASS ?? 8); pass++) for (let i = 0; i < L; i++) for (const sn of [-1, 1]) { const js = [3, 4, 5, 6, 7, 8].map(k => C0 + sn * k), old = js.concat([C0 + sn * 2, C0 + sn * 9]).map(j => Nn.slice((i * M + j) * 3, (i * M + j) * 3 + 3)), at = j => old[js.indexOf(j) >= 0 ? js.indexOf(j) : j === C0 + sn * 2 ? 6 : 7];
     for (const j of js) { const a = at(j - sn), b = at(j), d = at(j + sn), v = [0, 1, 2].map(k => .25 * a[k] + .5 * b[k] + .25 * d[k]), l = Math.hypot(...v) || 1, q = (i * M + j) * 3; Nn[q] = v[0] / l; Nn[q + 1] = v[1] / l; Nn[q + 2] = v[2] / l; } }
   }
   const m = new TH.Mesh(g, wide && c.bank ? c.bank : snow); if (wide && c.bank) m.userData.ptMat = snow; /* the path tracer takes no node material */ m.castShadow = m.receiveShadow = true; group.add(m);
   for (let k = 0; k < I.length; k += 3) { const a = I[k] * 3, b = I[k + 1] * 3, d = I[k + 2] * 3, q = [P[a], P[a + 1], P[a + 2], P[b], P[b + 1], P[b + 2], P[d], P[d + 1], P[d + 2]]; for (let u = Math.floor(Math.min(q[0], q[3], q[6]) / 2); u <= Math.floor(Math.max(q[0], q[3], q[6]) / 2); u++) for (let v = Math.floor(Math.min(q[2], q[5], q[8]) / 2); v <= Math.floor(Math.max(q[2], q[5], q[8]) / 2); v++) { const key = u * 4096 + v; (ST.tri.get(key) ?? ST.tri.set(key, []).get(key)).push(q); } }
   // ice strip, .09 m over the bed, the full channel width
   const wa = s.w.reduce((u, v) => u + v, 0) / L / 2, ae = wa + (s.open ? .35 : .05), rocks = s.river ? rvRocks(s, mul(T0.seed * 131 + 7)) : [], TX = s.open ? rvTex(TH, n2, L, ae, rocks) : iceTex(TH, n2, L, ae), [tx, rx, nx] = TX, K = 9, IP = new Float32Array(L * K * 3), IU = new Float32Array(L * K * 2), IC = new Float32Array(L * K * 3), II = new Uint32Array((L - 1) * (K - 1) * 6);
   for (let i = 0; i < L; i++) { const e = s.w[i] / 2 + (s.open ? .35 : .05); for (let j = 0; j < K; j++) { const u = j / (K - 1), o = (u * 2 - 1) * e; IP.set([s.x[i] - s.tz[i] * o, s.bed[i] + (s.open ? .75 : .09) - .35 * sstep(478, 488, Math.max(Math.abs(s.x[i]), Math.abs(s.z[i]))) /* the last 10 m dive under the macro's own water: no straight end line */, s.z[i] + s.tx[i] * o], (i * K + j) * 3); IU.set([u, TX.tl ? i / TX.tl : i / (L - 1)], (i * K + j) * 2); const vv = TX.tl ? .9 + .1 * (.5 + .5 * n2(i / 37 + 300, u * .7 + 5)) * (.7 + .3 * n2(i / 13 + 330, u * 2 + 1)) / .85 : 1; IC.set([Math.min(1, vv * .985), Math.min(1, vv), 1], (i * K + j) * 3); } } /* a second, slow noise by course metres hides the 80 m repeat of the tile */
   for (let i = 0, n = 0; i < L - 1; i++) for (let j = 0; j < K - 1; j++) { const A = i * K + j, B = (i + 1) * K + j; II.set([A, A + 1, B, B, A + 1, B + 1], n); n += 6; }
   const ig = new TH.BufferGeometry(); ig.setAttribute('position', new TH.BufferAttribute(IP, 3)); ig.setAttribute('uv', new TH.BufferAttribute(IU, 2)); ig.setAttribute('color', new TH.BufferAttribute(IC, 3)); ig.setIndex(new TH.BufferAttribute(II, 1)); ig.computeVertexNormals();
   const im = new TH.Mesh(ig, s.open ? new TH.MeshPhysicalMaterial({ map: tx, roughnessMap: rx, roughness: 1, metalness: 0, ior: 1.33, normalMap: nx, normalScale: new TH.Vector2(1.2, 1.2), polygonOffset: true, polygonOffsetFactor: -2 }) : new TH.MeshPhysicalMaterial({ map: tx, roughnessMap: rx, vertexColors: true, roughness: 1, ior: 1.31, normalMap: nx, normalScale: new TH.Vector2(1, 1), polygonOffset: true, polygonOffsetFactor: -2 })); im.receiveShadow = true; group.add(im);
   if (rocks.length) { const rm = new TH.Mesh(rvRockGeo(TH, rocks, s, n2, s.open ? .75 : .09), snow); rm.castShadow = rm.receiveShadow = true; group.add(rm); }
  });
  ST.on = true;
 },
};

// ---------- ground snow normal: one large non-repeating bake ----------
// The tracer reads only standard maps, so the blend is baked once into a single tile instead of living in a shader. The tile covers GT_TILE m (5.9 mm/texel) and mixes the procedural snow
// normal (12 m tile, the ripple field) with three CC0 scans (Poly Haven snow_field_aerial, snow_03, snow_02) at unrelated scales (11 m, 3.7 m, 1.4 m across one scan). Each scan layer is cut into
// hashed cells; every cell gets its own rotation and offset, and neighbouring cells cross-fade with variance-preserving weights, so no scan tile shows twice in a row. Low-frequency masks decide
// where each layer is felt (wind-scoured vs drifted zones). Everything wraps on the tile. Slopes are blended (UDN style) and re-normalised. Cell blending after Deliot and Heitz 2019 and
// Mikkelsen 2022 (hex-tiling), simplified. The pixel work runs in a few Blob workers (the function below is stringified, so it must stay self-contained).
export const GT_TILE = 24;
function gnWorker() {
  const lerp = (a, b, t) => a + (b - a) * t,
    sstep = (a, b, x) => {
      const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
      return t * t * (3 - 2 * t);
    },
    hz = (a, b, c, s) => {
      let h = Math.imul(a + 374761393, 668265263) ^ Math.imul(b + 1274126177, 2246822519) ^ Math.imul(c + 97, 3266489917) ^ Math.imul(s + 31, 40503);
      h = Math.imul(h ^ (h >>> 15), 2246822519);
      h = Math.imul(h ^ (h >>> 13), 3266489917);
      return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
    },
    // periodic value noise, n cells per tile, smooth, 0..1
    pnz = (x, y, n, s) => {
      x *= n;
      y *= n;
      const i = Math.floor(x),
        j = Math.floor(y),
        fx = x - i,
        fy = y - j,
        u = fx * fx * (3 - 2 * fx),
        v = fy * fy * (3 - 2 * fy),
        g = (a, b) => hz(((a % n) + n) % n, ((b % n) + n) % n, n, s);
      return lerp(lerp(g(i, j), g(i + 1, j), u), lerp(g(i, j + 1), g(i + 1, j + 1), u), v);
    },
    // normal-map pixels -> slopes (nx/nz, -ny/nz) per texel in image-row coordinates, box-filtered by f
    slopesOf = (d, W, f) => {
      const M = W / f,
        o = new Float32Array(M * M * 2);
      for (let j = 0; j < M; j++)
        for (let i = 0; i < M; i++) {
          let a = 0,
            b = 0;
          for (let v = 0; v < f; v++)
            for (let u = 0; u < f; u++) {
              const q = ((j * f + v) * W + i * f + u) * 4,
                z = Math.max(0.2, (d[q + 2] / 255) * 2 - 1);
              a += ((d[q] / 255) * 2 - 1) / z;
              b -= ((d[q + 1] / 255) * 2 - 1) / z;
            }
          o[(j * M + i) * 2] = a / (f * f);
          o[(j * M + i) * 2 + 1] = b / (f * f);
        }
      let s = 0;
      for (let k = 0; k < o.length; k++) s += o[k] * o[k];
      return { a: o, M, rms: Math.sqrt((s / o.length) * 2) };
    },
    // bilinear wrapped fetch of slopes at (u, v), tile units
    fetch2 = (S, u, v, o) => {
      const M = S.M,
        x = (u - Math.floor(u)) * M,
        y = (v - Math.floor(v)) * M,
        i = x | 0,
        j = y | 0,
        fx = x - i,
        fy = y - j,
        i1 = (i + 1) % M,
        j1 = (j + 1) % M,
        a = S.a,
        p = (j * M + i) * 2,
        q = (j * M + i1) * 2,
        r = (j1 * M + i) * 2,
        s = (j1 * M + i1) * 2,
        w0 = (1 - fx) * (1 - fy),
        w1 = fx * (1 - fy),
        w2 = (1 - fx) * fy,
        w3 = fx * fy;
      o[0] = a[p] * w0 + a[q] * w1 + a[r] * w2 + a[s] * w3;
      o[1] = a[p + 1] * w0 + a[q + 1] * w1 + a[r + 1] * w2 + a[s + 1] * w3;
    };
  onmessage = e => {
    const { base: bd, BW, scans: sc0, seed, N, T, y0, y1 } = e.data,
      texel = T / N,
      scans = [{ d: bd, W: BW }, ...sc0],
      base = slopesOf(bd, BW, 1),
      cfg = [
        { sc: 12, cell: 8, gain: 1, rot: 3.1, mk: 4 }, // the procedural tile itself, now cell-hashed (offset + any rotation) instead of tiled
        { sc: 11, cell: 6, gain: 0.7, rot: 0.9, mk: 3 },
        { sc: 3.7, cell: 3, gain: 0.8, rot: 1.1, mk: 5 },
        { sc: 1.4, cell: 1.5, gain: 0.55, rot: 1.4, mk: 8 }
      ],
      L = cfg.map((c, k) => {
        const { d, W } = scans[k],
          r = texel / (c.sc / W); // scan texels per output texel: box-filter down to about one
        c.S = slopesOf(d, W, r < 2 ? 1 : 2 ** Math.floor(Math.log2(r)));
        c.n = Math.round(T / c.cell);
        c.k = k;
        c.h = new Float32Array(c.n * c.n * 3);
        c.cs = new Float32Array(c.n * c.n);
        c.sn = new Float32Array(c.n * c.n);
        for (let j = 0; j < c.n; j++)
          for (let i = 0; i < c.n; i++) {
            const q = j * c.n + i,
              o = q * 3;
            c.h[o] = (hz(i, j, 1, seed + k * 17) - 0.5) * 2 * c.rot;
            c.h[o + 1] = hz(i, j, 2, seed + k * 17);
            c.h[o + 2] = hz(i, j, 3, seed + k * 17);
            c.cs[q] = Math.cos(c.h[o]);
            c.sn[q] = Math.sin(c.h[o]);
          }
        return c;
      }),
      out = new Uint8ClampedArray((y1 - y0) * N * 4),
      tmp = [0, 0],
      bn = base.rms,
      MG = 256,
      MK = new Float32Array(MG * MG * 4); // low-frequency masks on a coarse wrapped grid: base gain, then one amplitude per scan layer
    for (let j = 0; j < MG; j++)
      for (let i = 0; i < MG; i++) {
        const ux = i / MG,
          uy = j / MG,
          // scoured (strong relief) vs drifted (smooth) zones, ~9 m and ~3.6 m
          sco = 0.65 + 0.8 * sstep(0.3, 0.7, pnz(ux, uy, 2, seed + 91) * 0.65 + pnz(ux, uy, 5, seed + 92) * 0.35),
          o = (j * MG + i) * 4;
        for (const l of L) MK[o + l.k] = l.gain * bn * (0.15 + 1.1 * sstep(0.25, 0.75, pnz(ux, uy, l.mk, seed + 100 + l.k))) * sco;
      }
    const mk = (ux, uy, c) => {
      const x = ux * MG,
        y = uy * MG,
        i = x | 0,
        j = y | 0,
        fx = x - i,
        fy = y - j,
        i1 = (i + 1) % MG,
        j1 = (j + 1) % MG;
      return (MK[(j * MG + i) * 4 + c] * (1 - fx) + MK[(j * MG + i1) * 4 + c] * fx) * (1 - fy) + (MK[(j1 * MG + i) * 4 + c] * (1 - fx) + MK[(j1 * MG + i1) * 4 + c] * fx) * fy;
    };
    // one hashed-cell layer at world pos (wx, wy), added into acc; the base tile runs at full res, the three smooth scan layers on a half-res grid (interpolated below)
    const acc = [0, 0],
      lay = (l, wx, wy, ux, uy) => {
        const n = l.n,
          cx = wx / l.cell - 0.5,
          cy = wy / l.cell - 0.5,
          i0 = Math.floor(cx),
          j0 = Math.floor(cy);
        // cross-fade only in the middle band between cell centres, so most texels read one cell
        let fx = Math.min(1, Math.max(0, (cx - i0 - 0.35) / 0.3)),
          fy = Math.min(1, Math.max(0, (cy - j0 - 0.35) / 0.3)),
          ax = 0,
          ay = 0,
          ws = 0;
        fx = fx * fx * (3 - 2 * fx);
        fy = fy * fy * (3 - 2 * fy);
        for (let k = 0; k < 4; k++) {
          const di = k & 1,
            dj = k >> 1,
            w = (di ? fx : 1 - fx) * (dj ? fy : 1 - fy);
          if (w < 1e-4) continue;
          const c = ((((j0 + dj) % n) + n) % n) * n + ((((i0 + di) % n) + n) % n),
            o = c * 3,
            co = l.cs[c],
            si = l.sn[c];
          // coordinates relative to the cell centre (not world) so the pattern wraps seamlessly at the tile edge
          const rx = wx - (i0 + di + 0.5) * l.cell,
            ry = wy - (j0 + dj + 0.5) * l.cell;
          fetch2(l.S, (co * rx - si * ry) / l.sc + l.h[o + 1], (si * rx + co * ry) / l.sc + l.h[o + 2], tmp);
          ax += w * (co * tmp[0] + si * tmp[1]); // slope back to world frame: rotate by -th
          ay += w * (-si * tmp[0] + co * tmp[1]);
          ws += w * w;
        }
        const g = mk(ux, uy, l.k) / ((l.S.rms || 1) * Math.sqrt(ws || 1));
        acc[0] += ax * g;
        acc[1] += ay * g;
      },
      H = N / 2,
      hy0 = y0 >> 1,
      hy1 = (y1 >> 1) + 1,
      D = new Float32Array((hy1 - hy0 + 1) * H * 2);
    for (let hy = hy0; hy <= hy1; hy++)
      for (let hx = 0; hx < H; hx++) {
        acc[0] = acc[1] = 0;
        for (let k = 1; k < L.length; k++) lay(L[k], hx * 2 * texel, hy * 2 * texel, hx / H, (hy % H) / H);
        D[((hy - hy0) * H + hx) * 2] = acc[0];
        D[((hy - hy0) * H + hx) * 2 + 1] = acc[1];
      }
    for (let y = y0; y < y1; y++)
      for (let x = 0; x < N; x++) {
        const wx = x * texel,
          wy = y * texel,
          hx = x >> 1,
          hx1 = (hx + 1) % H,
          fx = (x & 1) / 2,
          hr = (y >> 1) - hy0,
          fy = (y & 1) / 2,
          p = (hr * H + hx) * 2,
          q = (hr * H + hx1) * 2,
          r = ((hr + 1) * H + hx) * 2,
          s = ((hr + 1) * H + hx1) * 2;
        acc[0] = (D[p] * (1 - fx) + D[q] * fx) * (1 - fy) + (D[r] * (1 - fx) + D[s] * fx) * fy;
        acc[1] = (D[p + 1] * (1 - fx) + D[q + 1] * fx) * (1 - fy) + (D[r + 1] * (1 - fx) + D[s + 1] * fx) * fy;
        lay(L[0], wx, wy, x / N, y / N);
        const sx = acc[0],
          sy = acc[1];
        const z = 1 / Math.sqrt(1 + sx * sx + sy * sy),
          o = ((y - y0) * N + x) * 4;
        out[o] = (sx * z * 0.5 + 0.5) * 255;
        out[o + 1] = (-sy * z * 0.5 + 0.5) * 255;
        out[o + 2] = (z * 0.5 + 0.5) * 255;
        out[o + 3] = 255;
      }
    postMessage({ y0, out }, [out.buffer]);
  };
}
const imgData = src =>
  new Promise((ok, no) => {
    const im = new Image();
    im.onload = () => {
      const c = document.createElement('canvas');
      c.width = c.height = im.width;
      const x = c.getContext('2d', { willReadFrequently: true });
      x.drawImage(im, 0, 0);
      ok({ d: x.getImageData(0, 0, im.width, im.width).data, W: im.width });
    };
    im.onerror = no;
    im.src = src;
  });
// TH: three namespace; baseCanvas: the procedural snow normal canvas (12 m tile); urls: [aerial, snow_03, snow_02]. Resolves with a CanvasTexture; repeat it 900 / GT_TILE times over the terrain uv.
export async function bakeGroundNormal(TH, baseCanvas, urls, seed = 7, N = 4096) {
  const BW = baseCanvas.width,
    base = baseCanvas.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, BW, BW).data,
    scans = await Promise.all(urls.map(imgData)),
    K = Math.max(1, Math.min(4, (navigator.hardwareConcurrency || 4) - 1)),
    blob = URL.createObjectURL(new Blob([`(${gnWorker})()`], { type: 'text/javascript' })),
    out = new Uint8ClampedArray(N * N * 4);
  await Promise.all(
    Array.from({ length: K }, (_, k) => {
      const w = new Worker(blob);
      return new Promise((ok, no) => {
        w.onmessage = e => {
          out.set(e.data.out, e.data.y0 * N * 4);
          w.terminate();
          ok();
        };
        w.onerror = no;
        w.postMessage({ base, BW, scans, seed, N, T: GT_TILE, y0: Math.round((k * N) / K), y1: Math.round(((k + 1) * N) / K) });
      });
    })
  );
  URL.revokeObjectURL(blob);
  const c = document.createElement('canvas');
  c.width = c.height = N;
  c.getContext('2d').putImageData(new ImageData(out, N, N), 0, 0);
  const t = new TH.CanvasTexture(c);
  Object.assign(t, { wrapS: TH.RepeatWrapping, wrapT: TH.RepeatWrapping, colorSpace: TH.NoColorSpace, anisotropy: 16 });
  return t;
}
