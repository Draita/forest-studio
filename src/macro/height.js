/* Macro height grid (plan 2a). Pure: no DOM, no three.js. Grid index (i, j): x = -5000 + 20 i, z = -5000 + 20 j, value at j * n + i. Compass: 0 deg = -z (north), 90 = +x. */
import { carveRivers } from './riverBed.js';
import { fillLakes } from './lakeSurf.js';
import { riverLines, makeHAt } from './riverLine.js';
import { mul, sstep, hyp } from '../lib/util.js';
import REG from './presets/regions.json' with { type: 'json' };
import { erode, upliftField, findPeaks } from './erode.js';
import { ridgeGrid } from './detail.js';
import { fineGrid } from './fine.js';
export const N = 501, CELL = 20, HALF = 5000, RC = REG.cell;
const JIT = REG.jitter, DEN = REG.density, RGH = REG.roughness, DST = REG.disturbance;
const NB = [[-1, -1], [0, -1], [1, -1], [-1, 0], [1, 0], [-1, 1], [0, 1], [1, 1]], ND = NB.map(([a, b]) => Math.hypot(a, b) * CELL);
const clamp = (x, a, b) => x < a ? a : x > b ? b : x;
export const hs = (x, z, s) => { let h = Math.imul(x | 0, 374761393) ^ Math.imul(z | 0, 668265263) ^ Math.imul(s | 0, 1274126177); h = Math.imul(h ^ h >>> 13, 1103515245); h ^= h >>> 16; return (h >>> 0) / 4294967296; };
export const vn = (x, z, s) => { const ix = Math.floor(x), iz = Math.floor(z), fx = x - ix, fz = z - iz, u = fx * fx * fx * (fx * (fx * 6 - 15) + 10), v = fz * fz * fz * (fz * (fz * 6 - 15) + 10), a = hs(ix, iz, s), b = hs(ix + 1, iz, s), c = hs(ix, iz + 1, s), d = hs(ix + 1, iz + 1, s); return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v; };
/* vn on a grid: gv(g, i, j) === vn(X[i], Z[j], s) bit for bit, with the lattice hashed once and one fade value per column and row */
export const mkg = (X, Z, s) => {
  const fd = t => t * t * t * (t * (t * 6 - 15) + 10), lo = A => Math.floor(A.reduce((a, b) => Math.min(a, b))), hi = A => Math.floor(A.reduce((a, b) => Math.max(a, b)));
  const x0 = lo(X), z0 = lo(Z), q = hi(X) - x0 + 2, r = hi(Z) - z0 + 2, L = new Float64Array(q * r); for (let b = 0; b < r; b++) for (let a = 0; a < q; a++) L[b * q + a] = hs(x0 + a, z0 + b, s);
  return { q, L, I: Int32Array.from(X, x => Math.floor(x) - x0), J: Int32Array.from(Z, z => (Math.floor(z) - z0) * q), U: Float64Array.from(X, x => fd(x - Math.floor(x))), V: Float64Array.from(Z, z => fd(z - Math.floor(z))) };
};
export const gv = (g, i, j) => { const o = g.J[j] + g.I[i], L = g.L, a = L[o], b = L[o + 1], c = L[o + g.q], d = L[o + g.q + 1], u = g.U[i], v = g.V[j]; return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v; };
const axis = (n, f) => Float64Array.from({ length: n }, (_, i) => f(i));
/* one mkg per octave of fbm(X, Z, s, o), and their sum at a grid point */
const mkf = (X, Z, s, o) => { const G = []; for (let k = 0; k < o; k++) { G.push(mkg(X, Z, s + k * 7)); X = X.map(x => x * 2.03 + 11.1); Z = Z.map(z => z * 2.03 - 5.3); } return G; };
const fgv = (G, i, j) => { let t = 0, a = .5, n = 0; for (let k = 0; k < G.length; k++) { t += a * gv(G[k], i, j); n += a; a *= .5; } return t / n; };
const seedOf = w => typeof w.seed === 'string' ? [...w.seed].reduce((a, c) => Math.imul(a, 31) + c.charCodeAt(0) | 0, 7) : (w.seed | 0);
const px2 = v => (v + HALF) / CELL;

/* G1 region table (presets/regions.json): jittered 1.5 km grid, parity-banded density, grain per centre */
function mkRegions(s) {
  const L = [], at = (gi, gj) => L[clamp(gi, -1, 7) + 1 + (clamp(gj, -1, 7) + 1) * 9];
  for (let gj = -1; gj <= 7; gj++) for (let gi = -1; gi <= 7; gi++) {
    const R = k => hs(gi, gj, s * 31 + k), par = (gi + gj & 1) === 0, x = -HALF + (gi + .5 + (R(1) - .5) * JIT) * RC, z = -HALF + (gj + .5 + (R(2) - .5) * JIT) * RC, dk = R(6), dn = par ? DEN.even : DEN.odd;
    L.push({ id: L.length, gi, gj, x, z, density: dn[0] + dn[1] * R(3), roughness: RGH[0] + RGH[1] * R(4), grain: R(5) * Math.PI, peak: null, dist: dk < DST.burn ? { kind: 'burn', x: x + (R(7) - .5) * DST.offset, z: z + (R(8) - .5) * DST.offset, r: DST.radius[0] + DST.radius[1] * R(9) } : dk < DST.windthrow ? { kind: 'windthrow', x: x + (R(7) - .5) * DST.offset, z: z + (R(8) - .5) * DST.offset, r: DST.radius[0] + DST.radius[1] * R(9) } : null });
  }
  return { s, list: L, at };
}
/* the region lookup is a closure and cannot be cloned: plain() strips it before any postMessage or IndexedDB put, withAt() puts it back */
export const plain = g => ({ ...g, regions: { s: g.regions.s, list: g.regions.list } });
export const withAt = g => {
  const L = g.regions.list;
  g.regions.at = (gi, gj) => L[clamp(gi, -1, 7) + 1 + (clamp(gj, -1, 7) + 1) * 9];
  return g;
};
const _D = new Float64Array(9), _R = new Array(9);
let _L = null, _C = null, _S = null; /* cos and sin of twice the grain per region of the list read last */
/* warped region lookup (300 m), continuous traits blended over 200 m, discrete ones from the nearest centre */
export function regionAt(R, x, z, o = {}) {
  const s = R.s, px = x + (vn(x / 1200, z / 1200, s + 11) - .5) * 600, pz = z + (vn(x / 1200 + 9.1, z / 1200, s + 12) - .5) * 600, gi = Math.floor((px + HALF) / RC), gj = Math.floor((pz + HALF) / RC);
  if (_L !== R.list) { _L = R.list; _C = Float64Array.from(_L, r => Math.cos(2 * r.grain)); _S = Float64Array.from(_L, r => Math.sin(2 * r.grain)); }
  let dm = 1e30, k = 0, near = null;
  for (let b = -1; b <= 1; b++) for (let a = -1; a <= 1; a++, k++) { const r = R.at(gi + a, gj + b), ex = px - r.x, ez = pz - r.z, d = Math.sqrt(ex * ex + ez * ez); _R[k] = r; _D[k] = d; if (d < dm) { dm = d; near = r; } }
  let w = 0, de = 0, ro = 0, gc = 0, gs = 0, gw = 0;
  for (k = 0; k < 9; k++) { const q = Math.max(0, 1 - (_D[k] - dm) / 200), r = _R[k]; w += q; de += q * r.density; ro += q * r.roughness; const gx = x - r.x, gz = z - r.z, g = Math.exp(-((Math.sqrt(gx * gx + gz * gz) / 700) ** 2)); gc += g * _C[r.id]; gs += g * _S[r.id]; gw += g; }
  o.id = near.id; o.density = de / w; o.roughness = ro / w; o.peak = near.peak; o.grain = gw > 1e-6 ? Math.atan2(gs, gc) / 2 : near.grain;
  const dt = near.dist; o.disturbance = dt ? 1 - sstep(DST.edge * dt.r, dt.r, hyp(x - dt.x, z - dt.z)) : 0; o.kind = dt ? dt.kind : null;
  return o;
}

/* priority-flood fill with epsilon slope; returns shared buffers (f filled, recv receiver or -1, order receivers-first).
   The binary heap holds [key, cell] pairs in one integer array: the bits of a float32 sort like the number itself (negative ones flipped), and past the end stands the largest integer, so the smaller
   child is picked without a jump the processor would mispredict. Its moves are those of a plain heap, so cells of equal height leave it in the same order. The grid has a closed ring round it. */
function mkFill(n) {
  const M = n * n, m = n + 2, P = m * m, H = new Int32Array(2 * P + 4).fill(0x7fffffff), hp = new Float32Array(P), hb = new Int32Array(hp.buffer), closed = new Uint8Array(P), un = new Int32Array(P);
  const f = new Float32Array(M), recv = new Int32Array(M), order = new Int32Array(M), NQ = Int32Array.from(NB, b => b[1] * m + b[0]);
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) un[(j + 1) * m + i + 1] = j * n + i; /* ring cell -> grid cell */
  return (h, EPS = .002) => {
    let sz = 0, oc = 0; /* sz counts integers, two per entry */
    const push = q => { let k = hb[q], p = sz; k ^= k >> 31 >>> 1; sz += 2; while (p > 0) { const u = p - 2 >> 2 << 1, ku = H[u]; if (ku <= k) break; H[p] = ku; H[p + 1] = H[u + 1]; p = u; } H[p] = k; H[p + 1] = q; };
    closed.fill(1); recv.fill(-1); for (let j = 0; j < n; j++) { const o = (j + 1) * m + 1; hp.set(h.subarray(j * n, j * n + n), o); closed.fill(0, o, o + n); }
    for (let i = 1; i <= n; i++) for (const j of [1, n]) for (const c of [j * m + i, i * m + j]) if (!closed[c]) { closed[c] = 1; push(c); }
    while (sz) {
      const c = H[1], uc = un[c], lo = hp[c] + EPS; order[oc++] = uc; sz -= 2;
      const k = H[sz], i = H[sz + 1]; H[sz] = 0x7fffffff;
      if (sz) { let p = 0, e = 2; while (e < sz) { e += Number(H[e + 2] < H[e]) << 1; const ke = H[e]; if (ke >= k) break; H[p] = ke; H[p + 1] = H[e + 1]; p = e; e = 2 * p + 2; } H[p] = k; H[p + 1] = i; }
      for (let d = 0; d < 8; d++) { const q = c + NQ[d]; if (closed[q]) continue; closed[q] = 1; recv[un[q]] = uc; if (!(hp[q] > lo)) hp[q] = lo; push(q); }
    }
    for (let j = 0; j < n; j++) f.set(hp.subarray((j + 1) * m + 1, (j + 1) * m + 1 + n), j * n);
    return { f, recv, order };
  };
}
/* Walls and slopes. The eroded ground is steep nearly everywhere; real glaciated ranges are calm (repose slopes of 30-38 degrees, scree fans at the foot) with the steep ground
   concentrated in whole walls. Per 200-400 m region a rock-strength noise (and big-scale steepness, altitude, the peaks' surroundings) decides wall (1) or slope (0). Outside the walls
   the ground is relaxed to the angle of repose (talus .68, 34 degrees, a little varied): material moves down to the foot, where it lies as an apron. Walls keep their slopes. The 450 m
   window stays as it is. Returns the wall weight (0..1) for the 5 m stage, which keeps its small detail off the calm ground. */
export function wallRelax(h, n, peaks, s, mtnH) {
  const M = n * n, Lc = blur(h, n, 20), Lp = blur(h, n, 5), sL = slopeGrid(Lp, n), W = new Float32Array(M), T = new Float32Array(M), TH = globalThis.WTH ?? .74, P = axis(n, i => i * CELL - HALF), G = (k, a, b, sd) => mkg(P.map(x => x / k + a), P.map(z => z / k + b), s + sd);
  const a0 = G(420, 7.1, 0, 160), a1 = G(170, 0, 3, 161), a2 = G(110, 0, 0, 162), a3 = G(320, 3.3, 0, 163);
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    const c = j * n + i, x = i * CELL - HALF, z = j * CELL - HALF, rs = .65 * gv(a0, i, j) + .35 * gv(a1, i, j);
    W[c] = Math.max(sstep(TH - .04, TH + .04, rs) * sstep(.4, .7, sL[c]) * sstep(450, 800, h[c]), sstep(.62, .74, h[c] / mtnH), sstep(80, 200, h[c] - Lc[c]) * sstep(450, 700, h[c])); /* crests and summits keep their rock */
  }
  for (const p of peaks) for (let j = Math.max(0, px2(p.z - 450) | 0); j <= Math.min(n - 1, px2(p.z + 450) | 0); j++) for (let i = Math.max(0, px2(p.x - 450) | 0); i <= Math.min(n - 1, px2(p.x + 450) | 0); i++) { const d = Math.hypot(i * CELL - HALF - p.x, j * CELL - HALF - p.z), c = j * n + i; W[c] = Math.max(W[c], 1 - sstep(250, 450, d)); }
  const Ws = blur(W, n, 3);
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    const c = j * n + i, x = i * CELL - HALF, z = j * CELL - HALF, w = Math.min(1, Ws[c] * 1.45); Ws[c] = w;
    const win = 1 - sstep(450, 700, Math.max(Math.abs(x), Math.abs(z))); /* the opening window stays */
    T[c] = (.64 + .09 * (2 * gv(a2, i, j) - 1) + .07 * (2 * gv(a3, i, j) - 1) + w * w * (4 - .66));
  }
  const h0 = Float32Array.from(h), DG = Math.hypot(1, 1) * CELL;
  const thermal = passes => {
  for (let pass = 0; pass < passes; pass++) {
    let moved = 0;
    for (let j = 1; j < n - 1; j++) for (let c = j * n + 1, e = c + n - 2; c < e; c++) { /* the eight neighbours unrolled in the order of NB (same arithmetic as the loop) */
      const tc = T[c], ta = tc * CELL, td = tc * DG; let v = h[c], d, p;
      p = c - n - 1; d = v - h[p] - td; if (d > 0) { v -= .25 * d; h[p] += .25 * d; moved++; }
      p = c - n; d = v - h[p] - ta; if (d > 0) { v -= .25 * d; h[p] += .25 * d; moved++; }
      p = c - n + 1; d = v - h[p] - td; if (d > 0) { v -= .25 * d; h[p] += .25 * d; moved++; }
      p = c - 1; d = v - h[p] - ta; if (d > 0) { v -= .25 * d; h[p] += .25 * d; moved++; }
      p = c + 1; d = v - h[p] - ta; if (d > 0) { v -= .25 * d; h[p] += .25 * d; moved++; }
      p = c + n - 1; d = v - h[p] - td; if (d > 0) { v -= .25 * d; h[p] += .25 * d; moved++; }
      p = c + n; d = v - h[p] - ta; if (d > 0) { v -= .25 * d; h[p] += .25 * d; moved++; }
      p = c + n + 1; d = v - h[p] - td; if (d > 0) { v -= .25 * d; h[p] += .25 * d; moved++; }
      h[c] = v;
    }
    if (moved < 40) break;
  }
  };
  thermal(globalThis.WPASS ?? 70);
  /* a repose slope is a plane: give the calm ground its spurs, gullies and bowls back (ridged noise from 70 m to 900 m, stronger where the ground is steeper), then relax again so no slope passes repose */
  if (!globalThis.NOWNOISE) { const R = (g, i, j) => 1 - Math.abs(2 * gv(g, i, j) - 1), b0 = G(70, 0, 0, 170), b1 = G(170, 4, 0, 171), b2 = G(400, 0, 7, 172), b3 = G(900, 2, 0, 173);
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
      const c = j * n + i, x = i * CELL - HALF, z = j * CELL - HALF, k = (1 - Ws[c]) * sstep(.12, .4, sL[c]) * (1 - sstep(450, 700, Math.max(Math.abs(x), Math.abs(z))) * 0 - (1 - sstep(450, 700, Math.max(Math.abs(x), Math.abs(z))))); if (k < .01) continue;
      h[c] += k * (7 * (R(b0, i, j) - .5) + 14 * (R(b1, i, j) - .5) + 28 * (R(b2, i, j) - .5) + 40 * (R(b3, i, j) - .5)) * (globalThis.WNA ?? 2.2);
    }
    thermal(globalThis.WPASS2 ?? 8); }
  for (let i = 0; i < n; i++) { h[i] = h[n + i]; h[M - 1 - i] = h[M - 1 - n - i]; h[i * n] = h[i * n + 1]; h[i * n + n - 1] = h[i * n + n - 2]; }
  /* the opening window (450 m) and the valley floors (below 250 m) stay as they were: the relaxed ground fades in over 450-700 m and over 240-330 m of height; there the 5 m stage keeps its old (wall) rules */
  const Wr = Float32Array.from(Ws);
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) { const c = j * n + i, keep = sstep(520, 800, Math.max(Math.abs(i * CELL - HALF), Math.abs(j * CELL - HALF))) * sstep(240, 330, h0[c]); h[c] = h0[c] + (h[c] - h0[c]) * keep; Ws[c] += (1 - Ws[c]) * (1 - keep); Wr[c] *= keep; }
  Ws.real = Wr;
  globalThis.DBGW?.(Ws);
  return Ws;
}
export const accum = (fl, n) => { const acc = new Float32Array(n * n).fill(1), { recv, order } = fl; for (let k = order.length - 1; k >= 0; k--) { const c = order[k], r = recv[c]; if (r >= 0) acc[r] += acc[c]; } return acc; };
const slopeGrid = (h, n) => { const o = new Float32Array(n * n); for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) { const c = j * n + i, a = h[j * n + Math.min(n - 1, i + 1)] - h[j * n + Math.max(0, i - 1)], b = h[Math.min(n - 1, j + 1) * n + i] - h[Math.max(0, j - 1) * n + i], sx = i === 0 || i === n - 1 ? 1 : 2, sz = j === 0 || j === n - 1 ? 1 : 2; o[c] = hyp(a / (sx * CELL), b / (sz * CELL)); } return o; };
/* box blur, clamped edges, two passes. Running sums: the window holds at most 2r+1 float32 values, so every sum is exact in a double and the result is the same bits as summing each window afresh */
const blur = (h, n, r) => {
  const t = new Float32Array(n * n), o = new Float32Array(n * n), m = 2 * r + 1, L = n - 1;
  for (let j = 0; j < n; j++) { const b = j * n; let s = 0; for (let d = -r; d <= r; d++) s += h[b + clamp(d, 0, L)]; for (let i = 0; i < n; i++) { t[b + i] = s / m; s += h[b + Math.min(L, i + r + 1)] - h[b + Math.max(0, i - r)]; } }
  const q = new Float64Array(n);
  for (let d = -r; d <= r; d++) { const b = clamp(d, 0, L) * n; for (let i = 0; i < n; i++) q[i] += t[b + i]; }
  for (let j = 0; j < n; j++) { const b = j * n, u = Math.min(L, j + r + 1) * n, v = Math.max(0, j - r) * n; for (let i = 0; i < n; i++) { o[b + i] = q[i] / m; q[i] += t[u + i] - t[v + i]; } }
  return o;
};
const bil = (a, x, z) => { const u = clamp(px2(x), 0, N - 1.001), v = clamp(px2(z), 0, N - 1.001), i = u | 0, j = v | 0, fx = u - i, fz = v - j, c = j * N + i; return (a[c] * (1 - fx) + a[c + 1] * fx) * (1 - fz) + (a[c + N] * (1 - fx) + a[c + N + 1] * fx) * fz; };
/* line of sight over the grid from (x0,z0,y0) to (x1,z1,y1): true when no terrain rises above the ray */
export function los(h, x0, z0, y0, x1, z1, y1, step = 40) { const d = Math.hypot(x1 - x0, z1 - z0), m = Math.max(1, d / step | 0); for (let k = 1; k < m; k++) { const t = k / m; if (bil(h, x0 + (x1 - x0) * t, z0 + (z1 - z0) * t) > y0 + (y1 - y0) * t + 2) return false; } return true; }

/* The steps of macroGrid as functions of their own: every one runs once per grid, and a small function is compiled while the loops of one long body would wait for the whole of it */
function regionGrids(R, n, rid, grain, rough) {
  const o = {}, row = j => { for (let i = 0; i < n; i++) { const c = j * n + i; regionAt(R, i * CELL - HALF, j * CELL - HALF, o); rid[c] = o.id; grain[c] = o.grain; rough[c] = o.roughness; } };
  for (let j = 0; j < n; j++) row(j);
}
function formulaRelief(h, n, PX, grain, rough, mtnH, SC, s) {
  const n1 = mkf(PX.map(x => x / 2500 / SC), PX.map(z => z / 2500 / SC), s + 1, 3), n2 = mkf(PX.map(x => x / 2500 / SC + 5.2), PX.map(z => z / 2500 / SC + 1.3), s + 2, 3), n3 = mkf(PX.map(x => x / 6000 / SC), PX.map(z => z / 6000 / SC), s + 3, 2);
  const row = j => { for (let i = 0; i < n; i++) {
    const c = j * n + i, x = i * CELL - HALF, z = j * CELL - HALF, th = grain[c], co = Math.cos(th), si = Math.sin(th), W = 700 * SC;
    const wx = x + (fgv(n1, i, j) - .5) * 2 * W, wz = z + (fgv(n2, i, j) - .5) * 2 * W;
    const u = (wx * co + wz * si) / 1.75, v = -wx * si + wz * co, pw = 1.5 + rough[c], f0 = 1 / (2300 * SC);
    let sum = 0, amp = .5, wt = 1, nn = 0, fx = u * f0, fz = v * f0;
    for (let k = 0; k < 6; k++) { let r = 1 - Math.abs(2 * vn(fx, fz, s + 40 + k * 3) - 1); r = Math.pow(r, pw) * wt; wt = clamp(r * 2, 0, 1); sum += r * amp; nn += amp; amp *= .5; fx = fx * 2.07 + 3.1; fz = fz * 2.07 - 1.7; }
    const env = fgv(n3, i, j);
    h[c] = 150 + .8 * mtnH * (.25 * env + .75 * Math.pow(Math.min(1, (sum / nn) * 2), 1.5) * (.4 + .6 * env));
  } };
  for (let j = 0; j < n; j++) row(j);
}
const cellNoise = (n, k, s, a = 0, b = 0) => mkg(axis(n, i => i / k + a), axis(n, j => j / k + b), s);
function talusLimits(h, n, peaks, s) {
  const M = n * n;
  const pkm = new Uint8Array(M); for (const p of peaks) for (let j = Math.max(0, px2(p.z - p.R) | 0); j <= Math.min(n - 1, px2(p.z + p.R) | 0); j++) for (let i = Math.max(0, px2(p.x - p.R) | 0); i <= Math.min(n - 1, px2(p.x + p.R) | 0); i++) pkm[j * n + i] = 1;
  /* talus relaxation (Jacobi, all lower neighbours): ~38 deg (.78) on most of the map, steeper rock faces (up to 1.3) on a few percent, so no long vertical walls */
  /* G14 / G11: crest cells (convex: the top 3 % of 4-neighbour curvature after incision) and peak cells hold a steeper talus (crest +0.25, peaks 45 deg) instead of being
     skipped: a full skip left 9 % of cells with > 40 m neighbour drops (cliff curtains, macro-check) */
  const crest = new Uint8Array(M), CRT = .1, PKT = 1; { const cv = new Float32Array(M); for (let j = 1; j < n - 1; j++) for (let i = 1; i < n - 1; i++) { const c = j * n + i; cv[c] = 4 * h[c] - h[c - 1] - h[c + 1] - h[c - n] - h[c + n]; } const big = cv.filter(v => v > 1).sort(), k = (M * .97 | 0) - (M - big.length), q = k >= 0 ? big[k] : 1; /* the 97th percentile, no less than 1: only the values over 1 are sorted */ for (let c = 0; c < M; c++) crest[c] = cv[c] > q ? 1 : 0; }
  const tal = new Float32Array(M), t0 = cellNoise(n, 11, s + 12), t1 = cellNoise(n, 9, s + 9), t2 = cellNoise(n, 40, s + 10); for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) { const c = j * n + i; tal[c] = (.62 + .5 * gv(t0, i, j)) * (.78 + .25 * sstep(450, 1000, h[c])) / .87 + .55 * sstep(.74, .86, gv(t1, i, j)) * sstep(.3, .6, gv(t2, i, j)); }
  for (let c = 0; c < M; c++) tal[c] = Math.max(tal[c] + (crest[c] ? CRT : 0), pkm[c] ? PKT : 0);
  return tal;
}
function talusRelax(h, tal, n, passes) {
  const M = n * n, NQ = NB.map(b => b[1] * n + b[0]);
  for (let pass = 0; pass < passes; pass++) {
    const out = Float32Array.from(h);
    for (let j = 1; j < n - 1; j++) for (let i = 1; i < n - 1; i++) {
      const c = j * n + i, hc = h[c], tc = tal[c];
      for (let k = 0; k < 8; k++) { const q = c + NQ[k], e = hc - h[q] - tc * ND[k]; if (e > 0) { const m = .12 * e; out[c] -= m; out[q] += m; } }
    }
    h = out;
  }
    for (let i = 0; i < n; i++) { h[i] = h[n + i]; h[M - 1 - i] = h[M - 1 - n - i]; h[i * n] = h[i * n + 1]; h[i * n + n - 1] = h[i * n + n - 2]; } /* edge ring follows its neighbour: the relax loop skips it */
  return h;
}
function levelFloors(h, n, Lp, sL, acc, n7, s, EROD) {
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    const c = j * n + i, x = i * CELL - HALF, z = j * CELL - HALF, m1 = (1 - sstep(.08, .2, sL[c])) * (EROD ? sstep(250, 900, acc[c]) : sstep(60, 300, acc[c])), m2 = EROD ? 0 : sstep(.62, .78, vn(x / 3000, z / 3000, s + 5)) * (1 - sstep(.1, .25, sL[c])), m = Math.max(m1, m2) * (1 - sstep(450, 750, h[c])), k = .25 + .25 * gv(n7, i, j);
    h[c] = Lp[c] + (h[c] - Lp[c]) * (1 - m * (1 - k));
  }
}
function findLakes({ h, n, raw, filled, f2, recv, peaks, s, lakeId, lakes }) {
  const M = n * n, seen = new Uint8Array(M);
    for (let c0 = 0; c0 < M; c0++) {
      if (seen[c0] || filled[c0] - raw[c0] <= .3) continue; const comp = [], stack = [c0]; seen[c0] = 1; let md = 0, lv = 0, sx = 0, sz = 0;
      while (stack.length) { const c = stack.pop(), ci = c % n, cj = c / n | 0; comp.push(c); md = Math.max(md, filled[c] - raw[c]); lv = Math.max(lv, filled[c]); sx += ci; sz += cj; for (let k = 0; k < 8; k++) { const a = ci + NB[k][0], b = cj + NB[k][1]; if (a < 0 || b < 0 || a >= n || b >= n) continue; const q = b * n + a; if (!seen[q] && filled[q] - raw[q] > .3) { seen[q] = 1; stack.push(q); } } }
      if (comp.length < 50 || md < 1.5) continue;
      const inC = new Set(comp); let out = -1, ol = 1e9; for (const c of comp) { const r = recv[c]; if (r >= 0 && !inC.has(r) && filled[c] < ol) { ol = filled[c]; out = r; } } if (out < 0) continue;
      const cx = (sx / comp.length) * CELL - HALF, cz = (sz / comp.length) * CELL - HALF, ox = (out % n) * CELL - HALF, oz = (out / n | 0) * CELL - HALF, od = Math.hypot(ox - cx, oz - cz) || 1;
      let keep = false; for (const p of peaks) { const dx = p.x - cx, dz = p.z - cz, d = Math.hypot(dx, dz); if (d > 4500 || d < 1) continue; if (-((ox - cx) * dx + (oz - cz) * dz) / od / d < Math.cos(1.3)) continue; if (los(raw, cx, cz, lv + 3, p.x, p.z, p.h)) { keep = true; break; } }
      const far = Math.max(Math.abs(cx), Math.abs(cz)) > 900; /* the opening window keeps the old rule */
      if (!keep) keep = hs(out, 7, s) < (far ? (globalThis.LKP ?? 0) : .25); if (far && lv > (globalThis.LKMAX ?? 300)) keep = false; /* noise basins on the calm slopes are no lakes */
      if (!keep) { for (const c of comp) h[c] = f2[c]; continue; }
      /* a lake's long arms one cell wide are pooled brooks: diagonal chains of single cells that drew as strings of pits. Only what lies within two cells of a 2 x 2 block of lake is lake, the arms stay brook beds; the
         lakes of the opening window keep every cell */
      if (far) {
        let wide = new Set(comp.filter(c => [1, -1].some(a => [n, -n].some(b => inC.has(c + a) && inC.has(c + b) && inC.has(c + a + b))))); for (let p = 0; p < 2; p++) wide = new Set(comp.filter(c => wide.has(c) || NB.some(b => wide.has(c + b[1] * n + b[0]))));
        for (const c of comp) h[c] = f2[c]; if (wide.size < 50) continue; comp.length = 0; comp.push(...wide);
      }
      for (const c of comp) lakeId[c] = lakes.length; for (const c of comp) h[c] = raw[c];
      lakes.push({ x: cx, z: cz, r: Math.sqrt(comp.length * CELL * CELL / Math.PI), level: lv, outlet: out });
    }
}
/* distance to the water by two passes over the grid (chamfer), 0..99 m */
function spreadDistance(water, n) {
  const NQ = NB.map(b => b[1] * n + b[0]);
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) { const c = j * n + i; let w = water[c]; for (let k = 0; k < 4; k++) { const a = i + NB[k][0], b = j + NB[k][1]; if (a >= 0 && b >= 0 && a < n && b < n) w = Math.min(w, water[c + NQ[k]] + ND[k]); } water[c] = w; }
  for (let j = n - 1; j >= 0; j--) for (let i = n - 1; i >= 0; i--) { const c = j * n + i; let w = water[c]; for (let k = 4; k < 8; k++) { const a = i + NB[k][0], b = j + NB[k][1]; if (a >= 0 && b >= 0 && a < n && b < n) w = Math.min(w, water[c + NQ[k]] + ND[k]); } water[c] = w; }
  for (let c = 0; c < n * n; c++) water[c] = Math.min(99, Math.max(0, water[c]));
}
function screeFans(h, n, slope, order) {
  const M = n * n;
  /* scree: multiple-flow-direction spread from cliff cells (slope > 45 deg) until slope < 35 deg */
  const mass = new Float32Array(M), scree = new Float32Array(M); for (let c = 0; c < M; c++) if (slope[c] > 1) mass[c] = 1;
  const wv = new Float64Array(8);
  for (let k = order.length - 1; k >= 0; k--) {
    const c = order[k], m = mass[c]; if (m <= .001) continue; const steep = slope[c] >= .7, out = steep ? m * .85 : 0; scree[c] += m - out; if (!out) continue;
    const ci = c % n, cj = c / n | 0; let tw = 0; wv.fill(0);
    for (let q = 0; q < 8; q++) { const a = ci + NB[q][0], b = cj + NB[q][1]; if (a < 0 || b < 0 || a >= n || b >= n) continue; const dr = (h[c] - h[b * n + a]) / ND[q]; if (dr > 0) { wv[q] = Math.pow(dr, 1.1); tw += wv[q]; } }
    if (tw) for (let q = 0; q < 8; q++) if (wv[q]) mass[c + NB[q][1] * n + NB[q][0]] += out * wv[q] / tw;
  }
  for (let c = 0; c < M; c++) scree[c] = Math.min(1, scree[c] * .5);
  return scree;
}
/* the cells of a brook (over 40 cells drain through them), but none within 8 cells of a lake of the opening window (findLakes): the banks there keep their slope */
function brookBeds(n, flow, lakeId, lakes) {
  const o = Uint8Array.from(flow, f => (f >= 40 ? 1 : 0)), R = 8;
  for (let c = 0; c < n * n; c++) if (lakeId[c] >= 0 && Math.max(Math.abs(lakes[lakeId[c]].x), Math.abs(lakes[lakeId[c]].z)) <= 900) for (let b = -R; b <= R; b++) for (let a = -R; a <= R; a++) { const i = c % n + a, j = (c / n | 0) + b; if (i >= 0 && j >= 0 && i < n && j < n) o[j * n + i] = 0; }
  return o;
}
function floorRelief(h, n, slope, water, s, bed) {
  /* floors: fill and flattening leave dead-level plains; add a few metres of undulation plus a slight fall toward water, only where the slope is tiny and clear of lakes/rivers */
  const sm1 = blur(h, n, 2), u0 = cellNoise(n, 30, s + 61), u1 = cellNoise(n, 14, s + 63, 4.4), u2 = cellNoise(n, 8, s + 64, -2.7, 1.9);
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    const c = j * n + i, w = water[c]; if (w <= 0) continue; const wd = sstep(0, 25, w), m = (1 - sstep(.03, .1, slope[c])) * wd, sm = (1 - sstep(.15, .35, slope[c])) * wd; if (!m && !sm) continue;
    /* a brook's bed (over 40 cells drain through it) is not lifted to its banks: between two banks the slope across it cancels, so every second cell of its D8 staircase passed for a floor: a row of round pits 40 m apart */
    const up = sm1[c] - h[c]; h[c] += .8 * sm * (bed[c] && up > 0 ? 0 : up) + m * (8 * (gv(u0, i, j) - .5) + 5 * (gv(u1, i, j) - .5) + 3 * (gv(u2, i, j) - .5) + .04 * Math.min(w, 99));
  }
}
/* long planar slopes: on gentle ground every hump of 40-200 m is cut down toward the mean slope around it, channels stay (the valley sides read as round pillows). The steepness is the mean over
     260 m: a mountain crest, level itself but with steep flanks, keeps its height */
function planarSlopes(h, n, water) {
    const M = n * n;
    const st = new Float32Array(M);
    for (let j = 1; j < n - 1; j++) for (let i = 1; i < n - 1; i++) { const c = j * n + i; st[c] = hyp(h[c + 1] - h[c - 1], h[c + n] - h[c - n]) / (2 * CELL); }
    const sb = blur(st, n, 6); for (let c = 0; c < M; c++) st[c] = (1 - sstep(.45, .72, sb[c])) * (water[c] > 0 ? sstep(0, 40, water[c]) : 0);
    for (const [r, k] of [[5, .8], [3, .85], [2, .85]]) { const b = blur(blur(h, n, r), n, r); for (let c = 0; c < M; c++) { const d = h[c] - b[c]; if (d > 0) h[c] -= k * d * st[c]; } }
}
/* a brook that steps diagonally over the 20 m grid is a chain of pits between two banks once the grid is read smooth: the lower of the two corner cells at each such step goes down to the bed */
function joinBeds(h, n, recv, bed, lakeId) {
  for (let c = 0; c < n * n; c++) {
    const r = recv[c]; if (r < 0 || !bed[c] || lakeId[r] >= 0) continue; const di = r % n - c % n, dj = (r / n | 0) - (c / n | 0); if (!di || !dj) continue;
    const a = c + di, b = c + dj * n, q = h[a] < h[b] ? a : b, m = (h[c] + h[r]) / 2; if (lakeId[q] < 0 && h[q] - m > 2) h[q] = m;
  }
}
const foldHash = (h, u) => { for (let k = 0; k < u.length; k++) h = Math.imul(h ^ u[k], 16777619); return h >>> 0; };

export function macroGrid(world = {}) {
  const T0 = performance.now(), tm = {}, lap = (k, t) => { tm[k] = +(performance.now() - t).toFixed(1); };
  const s = seedOf(world), mtnH = world.mtnH ?? 1500, SC = world.mtnScale ?? 1, ero = world.erosion ?? .5, n = N, M = n * n, rnd = mul(s ^ 0x5bd1e995), fill = mkFill(n);
  /* 1 regions + grain field */
  let t = performance.now(); const R = mkRegions(s), rid = new Int16Array(M), grain = new Float32Array(M), rough = new Float32Array(M), o = {};
  regionGrids(R, n, rid, grain, rough);
  lap('1 regions', t);
  /* 2 ridged multifractal, warped, stretched 1.75:1 along grain, sharpness by roughness */
  t = performance.now(); let h = new Float32Array(M);
  const PX = axis(n, i => i * CELL - HALF); formulaRelief(h, n, PX, grain, rough, mtnH, SC, s);
  lap('2 noise', t);
  /* 3 peaks */
  t = performance.now(); const lists = R.list.map(() => []);
  for (let c = 0; c < M; c++) lists[rid[c]].push(h[c]);
  const p90 = lists.map(a => a.length ? Float32Array.from(a).sort()[a.length * .9 | 0] : 0), cand = R.list.filter(r => Math.abs(r.x) < 4500 && Math.abs(r.z) < 4500 && lists[r.id].length > 200);
  const rank = cand.slice().sort((a, b) => p90[b.id] - p90[a.id] || a.id - b.id), dom = new Set(), peaks = [];
  for (const r of rank) { if (dom.size >= 2) break; if ([...dom].every(q => Math.hypot(q.x - r.x, q.z - r.z) >= 3000)) dom.add(r); }
  for (const r of [...dom, ...cand.filter(r => !dom.has(r) && hs(r.gi, r.gj, s + 99) < .25).sort((a, b) => p90[b.id] - p90[a.id])]) {
    if (peaks.some(p => Math.hypot(p.x - r.x, p.z - r.z) < 3000)) continue;
    let bx = r.x, bz = r.z, bh = -1; for (let dz = -500; dz <= 500; dz += 40) for (let dx = -500; dx <= 500; dx += 40) { const v = bil(h, r.x + dx, r.z + dz); if (v > bh) { bh = v; bx = r.x + dx; bz = r.z + dz; } }
    if (peaks.some(p => Math.hypot(p.x - bx, p.z - bz) < 3000)) continue;
    const d = dom.has(r), T = Math.min(mtnH, d ? mtnH * (.97 + .03 * rnd()) : Math.max(p90[r.id] * (1.3 + .3 * rnd()), bh + 200)), type = ['horn', 'dome', 'block'][d ? 0 : rnd() * 3 | 0];
    const pk = { x: bx, z: bz, h: T, base: bh, type, dominant: d, region: r.id, R: 700 + 500 * rnd(), a0: rnd() * 6.283 }; peaks.push(pk); r.peak = pk;
  }
  /* with erosion on the ground is made anew below: the formula relief only placed the peaks, so its peak shapes and its pit fill are left out */
  const EROD = world.erode !== false;
  if (!EROD) for (const p of peaks) for (let j = Math.max(0, px2(p.z - p.R * 1.4) | 0); j <= Math.min(n - 1, px2(p.z + p.R * 1.4) | 0); j++) for (let i = Math.max(0, px2(p.x - p.R * 1.4) | 0); i <= Math.min(n - 1, px2(p.x + p.R * 1.4) | 0); i++) {
    const dx = i * CELL - HALF - p.x, dz = j * CELL - HALF - p.z, d = Math.hypot(dx, dz), th = Math.atan2(dz, dx), c = j * n + i;
    let f, scoop = 0; if (p.type === 'horn') {
      const a1 = hs(p.region, 1, s + 201) * 6.283, Rr = p.R * (1 + .4 * Math.cos(4 * (th - p.a0)) + .15 * Math.cos(7 * th)) * (1 + .5 * Math.cos(2 * (th - a1))) * (1 - .3 * sstep(.2, .9, Math.sin(th - a1)));
      f = Math.pow(Math.max(0, 1 - d / Rr), 1.15) * (.8 + .4 * vn(dx / 220, dz / 220, s + 80));
      for (let k = 0; k < 2; k++) { const an = p.a0 + (k ? 2.1 : -1.9) + (hs(p.region, k, s + 202) - .5) * .8, sd = p.R * (.55 + .25 * hs(p.region, k, s + 203)), d2 = Math.hypot(dx - Math.cos(an) * sd, dz - Math.sin(an) * sd); f = Math.max(f, (.35 + .25 * hs(p.region, k, s + 204)) * Math.pow(Math.max(0, 1 - d2 / (p.R * .35)), 1.2)); }
      for (let k = 0; k < 3; k++) { const an = hs(p.region, k, s + 205) * 6.283, cd = p.R * (.45 + .2 * hs(p.region, k, s + 206)), Rc = p.R * (.28 + .1 * hs(p.region, k, s + 207)), q = Math.hypot(dx - Math.cos(an) * cd, dz - Math.sin(an) * cd) / Rc; if (q < 1) scoop = Math.max(scoop, (1 - q * q) ** .7); }
    } else if (p.type === 'dome') f = Math.pow(Math.max(0, 1 - (d / p.R) ** 2), 1.5); else {
      const co = Math.cos(p.a0), si = Math.sin(p.a0), al = dx * co + dz * si, ac = -dx * si + dz * co, e = Math.hypot(al / (1.9 * p.R), (ac + 80 * Math.sin(al / 300)) / (.65 * p.R));
      f = Math.pow(Math.max(0, 1 - e), 1.3) * (.7 + .6 * vn(al / 280 + 40, 3.1, s + 81)) * (.85 + .3 * vn(dx / 200, dz / 200, s + 82));
      for (let k = 0; k < 4; k++) { const an = hs(p.region, k, s + 205) * 6.283, cd = p.R * (.35 + .25 * hs(p.region, k, s + 206)), Rc = p.R * (.25 + .1 * hs(p.region, k, s + 207)), q = Math.hypot(dx - Math.cos(an) * cd, dz - Math.sin(an) * cd) / Rc; if (q < 1) scoop = Math.max(scoop, (1 - q * q) ** .7); }
    }
    if (f > 0 && p.h > h[c]) h[c] += (p.h - h[c]) * f;
    if (scoop > 0) h[c] -= 170 * scoop * sstep(.05, .25, f);
  }
  lap('3 peaks', t);
  /* 4 pit fill */
  t = performance.now(); let fl; if (!EROD) { fl = fill(h); h = Float32Array.from(fl.f); } lap('4 fill', t);
  /* 5 stream-power incision (implicit, receivers first, flow refreshed every round) + 4 thermal passes */
  /* r9 uplift + stream-power (Cordonnier 2016 / FastScape idea, own code): the formula relief is only the UPLIFT pattern (ridge belts, horns, blocks): the ground starts at 30 % of it and is raised
     by that pattern over `its` steps while every cell cuts into its D8 receiver with a drainage-area law (implicit, receivers first), so channels branch, concave valleys form and ridges
     sharpen where drainage is small; a small diffusion keeps hillslopes smooth. The result is rescaled to the formula's top so peak heights and dominance hold. */
  t = performance.now(); let acc, trunk;
  let wallM = null;
  if (EROD) { const uf = upliftField(n, CELL, HALF, s, hs, vn); h = erode({ n, CELL, fill, accum, U: uf.U, h0: uf.h0, mtnH, ero, s, hs, vn }); trunk = uf.trunk; ridgeGrid(h, n, CELL, HALF, s); ridgeGrid(h, n, CELL, HALF, s + 9, 20, 170, 0.04, 0.3); findPeaks(h, n, CELL, HALF, peaks, mtnH); if (!globalThis.NOWALLS) wallM = wallRelax(h, n, peaks, s, mtnH); }
  else {
  t = performance.now(); const rounds = 12, per = Math.round((18 + 14 * ero)), its = rounds * per, kE = .006 * (.5 + ero), hf = Float32Array.from(h); let hfMax = 0;
  for (let c = 0; c < M; c++) { hfMax = Math.max(hfMax, hf[c]); h[c] = 150 + .3 * (hf[c] - 150); }
  const dU = new Float32Array(M); for (let c = 0; c < M; c++) dU[c] = .7 * (hf[c] - 150) / its;
  for (let rd = 0; rd < rounds; rd++) {
    fl = fill(h);
    acc = accum(fl, n); const { recv, order } = fl;
    for (let it = 0; it < per; it++) for (let k = 0; k < order.length; k++) { const c = order[k], r = recv[c]; if (r < 0) continue; const F = Math.min(.95, kE * Math.pow(acc[c], .5)), hc = h[c] + dU[c]; h[c] = h[r] < hc ? (hc + F * h[r]) / (1 + F) : hc; }
  }
  { let mx = 0; for (let c = 0; c < M; c++) mx = Math.max(mx, h[c]); const k = (hfMax - 150) / Math.max(1, mx - 150); for (let c = 0; c < M; c++) h[c] = 150 + (h[c] - 150) * k; }
  }
  lap('5a incision', t); t = performance.now();
  const FLU = 330, tal = talusLimits(h, n, peaks, s);
  const relax = passes => { h = talusRelax(h, tal, n, passes); }; relax(EROD ? 0 : 60);
  lap('5b thermal', t); globalThis.DBG?.('thermal', h);
  /* 5c fall-line fluting: ribs and gullies parallel to the slope on high steep faces (noise across the fall line, long along it) */
  t = performance.now(); if (!EROD) { const sl = slopeGrid(h, n), g = Float32Array.from(h);
    for (let j = 1; j < n - 1; j++) for (let i = 1; i < n - 1; i++) {
      const c = j * n + i, m = sstep(.55, .85, sl[c]) * sstep(500, 800, g[c]) * sstep(.5, .7, vn(i / 25, j / 25, s + 90)); if (m < .01) continue;
      const P = 45 + 35 * vn(i / 60, j / 60, s + 91), u = g[c] / P + 1.5 * vn(i / 18, j / 18, s + 92), fr = u - Math.floor(u);
      h[c] += m * .6 * P * (sstep(.55, .92, fr) - fr);
    }
    for (let j = 1; j < n - 1; j++) for (let i = 1; i < n - 1; i++) {
      const c = j * n + i, A = FLU * sstep(.2, .55, sl[c]) * sstep(350, 900, g[c]); if (A < 1) continue;
      const gx = g[c + 1] - g[c - 1], gz = g[c + n] - g[c - n], m = Math.hypot(gx, gz) || 1, ux = -gz / m, uz = gx / m, x = i * CELL - HALF, z = j * CELL - HALF, q = x * ux + z * uz, a = x * gx / m + z * gz / m;
      const r = 1 - Math.abs(2 * vn(q / 420, a / 1300, s + 70) - 1), r2 = 1 - Math.abs(2 * vn(q / 170, a / 700, s + 71) - 1), r4 = 1 - Math.abs(2 * vn(q / 240, a / 900 + .5 * vn(q / 500, a / 500, s + 73), s + 74) - 1);
      h[c] += A * (.35 * (r - .5) + .3 * (r2 - .5) + .75 * (r4 - .5)) * (.5 + .9 * vn(x / 800, z / 800, s + 75));
    } }
  relax(3); lap("5c flutes", t);
  /* 6 flow */
  t = performance.now(); fl = fill(h); acc = accum(fl, n); lap('6 flow', t);
  /* 6b U-shaped main valleys: around high-flow channels (acc >= 300) the walls are cut back to a 4 % bank for ~300 m, then rise steeply */
  t = performance.now(); if (!EROD) { const D = new Float32Array(M).fill(1e9), B = new Float32Array(M);
    for (let c = 0; c < M; c++) if (acc[c] >= 300) { D[c] = 0; B[c] = h[c]; }
    const rel = (c, q, w) => { if (D[q] + w < D[c]) { D[c] = D[q] + w; B[c] = B[q]; } };
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) { const c = j * n + i; if (i) rel(c, c - 1, 1); if (j) rel(c, c - n, 1); if (i && j) rel(c, c - n - 1, 1.41); if (j && i < n - 1) rel(c, c - n + 1, 1.41); }
    for (let j = n - 1; j >= 0; j--) for (let i = n - 1; i >= 0; i--) { const c = j * n + i; if (i < n - 1) rel(c, c + 1, 1); if (j < n - 1) rel(c, c + n, 1); if (i < n - 1 && j < n - 1) rel(c, c + n + 1, 1.41); if (j < n - 1 && i) rel(c, c + n - 1, 1.41); }
    for (let c = 0; c < M; c++) { const d = D[c]; if (d > 22) continue; const w = (1 - sstep(12, 22, d)) * (1 - sstep(350, 550, B[c])), tg = B[c] + d * CELL * .04 + 4; if (h[c] > tg) h[c] += (tg - h[c]) * w; } }
  lap('6b U valleys', t);
  /* 7 valley floors + plateaus toward the 150 m low-pass, then cirque basins */
  t = performance.now(); const Lp = blur(h, n, 7), sL = slopeGrid(Lp, n), n7 = mkg(PX.map(x => x / 1000), PX.map(z => z / 1000), s + 6);
  levelFloors(h, n, Lp, sL, acc, n7, s, EROD);
  globalThis.DBG?.('flatten', h); const sl0 = slopeGrid(h, n);
  for (const p of EROD ? [] : [...peaks, ...peaks, ...peaks]) {
    let best = null; for (let a = 0; a < 16; a++) { const an = rnd() * 6.283, d = 500 + 700 * rnd(), x = p.x + Math.cos(an) * d, z = p.z + Math.sin(an) * d; if (Math.abs(x) > 4500 || Math.abs(z) > 4500) continue; const sv = bil(sl0, x, z), hv = bil(h, x, z); if (sv < .5 && hv > .2 * p.h && (!best || sv < best.sv)) best = { x, z, sv }; }
    if (!best) continue; const Rb = 130 + 70 * rnd(), depth = 45 + 20 * rnd(); let ring = 1e9; for (let a = 0; a < 64; a++) for (const m of [1, 1.15]) ring = Math.min(ring, bil(h, best.x + Math.cos(a * .098175) * Rb * m, best.z + Math.sin(a * .098175) * Rb * m));
    const F = ring - depth; for (let j = px2(best.z - Rb) | 0; j <= px2(best.z + Rb) + 1 | 0; j++) for (let i = px2(best.x - Rb) | 0; i <= px2(best.x + Rb) + 1 | 0; i++) { const d = Math.hypot(i * CELL - HALF - best.x, j * CELL - HALF - best.z); if (d < Rb) h[j * n + i] = Math.min(h[j * n + i], F + depth * (d / Rb) ** 2); }
    p.cirque = best;
  }
  relax(EROD ? 0 : 12);
  lap('7 flatten+cirque', t); globalThis.DBG?.('floor', h);
  /* 8 final fill + flow (keep the raw bed for lakes) */
  t = performance.now(); const raw = Float32Array.from(h); fl = fill(h); const filled = Float32Array.from(fl.f), recv = Int32Array.from(fl.recv), order = Int32Array.from(fl.order); acc = accum(fl, n); const f2 = Float32Array.from(fill(raw, .12).f); lap('8 final fill', t);
  globalThis.DBG?.('final', h);
  /* 9 derived: lakes, rivers, water distance, knolls, avalanche, scree, rock */
  t = performance.now(); const lakeId = new Int16Array(M).fill(-1), lakes = []; h = Float32Array.from(filled);
  findLakes({ h, n, raw, filled, f2, recv, peaks, s, lakeId, lakes });
  const slope = slopeGrid(h, n), flow = acc, THR = 400, up = new Uint8Array(M), rivers = [], rv = new Uint8Array(M);
  for (let c = 0; c < M; c++) if (flow[c] >= THR && recv[c] >= 0) up[recv[c]] = 1;
  const wOf = a => clamp(4 * Math.sqrt(a * 4e-4), 1.5, 40);
  for (let c0 = 0; c0 < M; c0++) { if (flow[c0] < THR || up[c0]) continue; const line = []; let c = c0; while (c >= 0) { line.push([+((c % n) * CELL - HALF).toFixed(1), +((c / n | 0) * CELL - HALF).toFixed(1), +wOf(flow[c]).toFixed(1)]); if (rv[c] || flow[c] < THR) break; rv[c] = 1; c = recv[c]; } if (line.length > 1) rivers.push(line); }
  const water = new Float32Array(M).fill(1e4); for (let c = 0; c < M; c++) { if (lakeId[c] >= 0) water[c] = 0; else if (rv[c]) water[c] = -wOf(flow[c]) / 2; }
  spreadDistance(water, n);
  /* knolls (G8): asymmetric drumlin shapes on flat floors and lake shores (12-80 m from a lake, no river within 80 m), never on channels or water */
  const shore = c => { const ci = c % n, cj = c / n | 0; let lk = false; for (let b = -4; b <= 4; b++) for (let a = -4; a <= 4; a++) { const i = ci + a, j = cj + b; if (i < 0 || j < 0 || i >= n || j >= n) continue; const q = j * n + i; if (rv[q]) return false; if (lakeId[q] >= 0) lk = true; } return lk; };
  const knolls = [];
  for (const r of R.list) { if (Math.abs(r.x) > 4400 || Math.abs(r.z) > 4400) continue; const kr = mul(s ^ Math.imul(r.id + 1, 0x9e3779b1)), want = 3 + (kr() * 6 | 0); let cnt = 0; for (let tr = 0; tr < 60 && cnt < want; tr++) { const x = r.x + (kr() - .5) * 1200, z = r.z + (kr() - .5) * 1200; if (Math.abs(x) > 4900 || Math.abs(z) > 4900) continue; const c = Math.round(px2(z)) * n + Math.round(px2(x)); if (slope[c] > .12 || flow[c] > 40 || water[c] < 12 || (water[c] < 80 && !shore(c)) || lakeId[c] >= 0 || regionAt(R, x, z, o).id !== r.id) continue; knolls.push({ x, z, len: 10 + 20 * kr(), h: 3 + 5 * kr(), a: o.grain, outcrop: kr() < .3, region: r.id }); cnt++; } }
  /* avalanche gullies: steep high-flow cells traced down to the floor, 20 m strips */
  const avalanche = new Float32Array(M);
  for (let c0 = 0; c0 < M; c0++) { if (slope[c0] < .58 || flow[c0] < 8 || flow[c0] > 600 || avalanche[c0]) continue; let c = c0, calm = 0; for (let st = 0; st < 150 && c >= 0 && calm < 3; st++) { avalanche[c] = 1; for (const k of [3, 4, 1, 6]) { const q = c + NB[k][1] * n + NB[k][0]; if (q >= 0 && q < M && !avalanche[q]) avalanche[q] = .5; } calm = slope[c] < .2 ? calm + 1 : 0; c = recv[c]; } }
  const scree = screeFans(h, n, slope, order);
  const rock = new Float32Array(M); for (let c = 0; c < M; c++) rock[c] = sstep(.65, .95, slope[c]);
  const bed = brookBeds(n, flow, lakeId, lakes); floorRelief(h, n, slope, water, s, bed);
  if (EROD) { planarSlopes(h, n, water); joinBeds(h, n, recv, bed, lakeId); }
  for (let c = 0; c < M; c++) h[c] = Math.min(h[c], mtnH);
  lap('9 derived', t);
  t = performance.now(); const hf = EROD ? fineGrid({ h, water, lakeId, mtnH, s, wall: wallM }) : null; lap('10 fine', t);
  t = performance.now(); const rl = riverLines(rivers, makeHAt(h, n, CELL, HALF)); if (hf) carveRivers(hf, rivers, rl, { lakeId, lakes }); lap('11 river beds', t);
  t = performance.now(); if (world.lakeFill !== false) fillLakes({ h, hf, lakeId, lakes }); lap('11b lake sheets', t);
  let hh = 2166136261 >>> 0; for (const a of [h, ...(hf ? [hf] : []), flow, scree, avalanche, rock, water]) hh = foldHash(hh, new Uint32Array(a.buffer));
  hh = Math.imul(hh ^ lakes.length * 977 ^ rivers.length * 131 ^ knolls.length * 7 ^ peaks.length, 16777619) >>> 0;
  tm.total = +(performance.now() - T0).toFixed(1);
  return { n, cell: CELL, half: HALF, seed: s, mtnH, trunk, h, hf, flow, slope, regions: R, knolls, lakes, lakeId, rivers, rl, water, masks: { scree, avalanche, rock }, peaks, hash: hh.toString(16).padStart(8, '0'), timings: tm };
}
