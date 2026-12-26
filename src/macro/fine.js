/* Fine height grid: the 20 m macro grid refined to FCELL by a second erosion pass (own code, same implicit stream-power solver as erode.js). The coarse grid stays the source for rivers, lakes,
   flow and masks; this one only adds the 30-150 m relief it cannot hold (rills, spurs, couloirs), so it is what the sampler, the chunk meshes and the slope texture read.
   Each round: route the flow over the refined ground, cut every cell into its receiver, cap the talus, then put the ~100 m mean back to the coarse height, so landforms, peaks and
   floors keep their place and only the detail stays. Nothing changes on or beside water. Deterministic per seed. */
import { sstep, hyp } from '../lib/util.js';
import { vn, mkg, gv } from './height.js';
/* literals, not height.js N / CELL: the two modules import each other, and those are not initialised yet when this one is evaluated first */
const N = 501, CELL = 20;
export const FR = 4, NF = (N - 1) * FR + 1, FCELL = CELL / FR;
const cr = (a, b, c, d, t) => b + .5 * t * (c - a + t * (2 * a - 5 * b + 4 * c - d + t * (3 * (b - c) + d - a)));

/* value noise of vn, one lattice per scale, fade curves per column and row: no hash per cell */
const mkn = (sc, sd) => { const n = NF; const q = Math.ceil((n - 1) * FCELL / sc) + 2, L = new Float32Array(q * q), ix = new Int32Array(n), fd = new Float32Array(n); for (let j = 0; j < q; j++) for (let i = 0; i < q; i++) L[j * q + i] = hs(i, j, sd); /* vn on a lattice point */ for (let i = 0; i < n; i++) { const x = i * FCELL / sc, a = Math.floor(x), t = x - a; ix[i] = a; fd[i] = t * t * t * (t * (t * 6 - 15) + 10); } return { q, L, ix, fd }; };
const nz = (g, i, j) => { const o = g.ix[j] * g.q + g.ix[i], a = g.L[o], b = g.L[o + 1], c = g.L[o + g.q], d = g.L[o + g.q + 1], u = g.fd[i], v = g.fd[j]; return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v; };
/* nz(g, 0..n-1, j) into o: one lattice cell after the other, same sums */
const nzRow = (g, j, o) => {
  const { L, ix, fd, q } = g, r = ix[j] * q, v = fd[j];
  for (let i = 0, k = ix[0]; i < NF; k++) { const a = L[r + k], b = L[r + k + 1], c = L[r + q + k], d = L[r + q + k + 1], p = b - a, y = (c - a) * v, t = a - b - c + d; for (; i < NF && ix[i] === k; i++) { const u = fd[i]; o[i] = a + p * u + y + t * u * v; } }
};

/* bicubic (Catmull-Rom) upsample, separable */
const upsample = h => {
  const t = new Float32Array(N * NF), o = new Float32Array(NF * NF), ix = (i, m) => Math.min(m - 1, Math.max(0, i));
  for (let j = 0; j < N; j++) for (let i = 0; i < NF; i++) { const a = i / FR | 0, f = i / FR - a, r = j * N; t[j * NF + i] = f ? cr(h[r + ix(a - 1, N)], h[r + a], h[r + ix(a + 1, N)], h[r + ix(a + 2, N)], f) : h[r + a]; }
  for (let j = 0; j < NF; j++) { const a = j / FR | 0, f = j / FR - a, r0 = ix(a - 1, N) * NF, r1 = a * NF, r2 = ix(a + 1, N) * NF, r3 = ix(a + 2, N) * NF; for (let i = 0; i < NF; i++) o[j * NF + i] = f ? cr(t[r0 + i], t[r1 + i], t[r2 + i], t[r3 + i], f) : t[r1 + i]; }
  return o;
};
/* box blur of radius r cells, two passes (running sums; the vertical pass keeps one sum per column and walks row by row, several times faster than walking columns) */
let BS1 = null, BS2 = null;
export const blur = (a, r) => {
  const n = NF, L = n - 1, k = 1 / (2 * r + 1), q = new Float64Array(n); let s = a;
  for (let p = 0; p < 4; p++) {
    const o = p === 3 ? new Float32Array(n * n) : p & 1 ? (BS2 ||= new Float32Array(n * n)) : (BS1 ||= new Float32Array(n * n)); /* the middle passes ping-pong between two scratch grids; only the result is new */
    if (p & 1) {
      q.fill(0);
      for (let d = -r; d <= r; d++) { const b = Math.max(0, d) * n; for (let i = 0; i < n; i++) q[i] += s[b + i]; }
      for (let j = 0; j < n; j++) { const b = j * n, u = Math.min(L, j + r + 1) * n, v = Math.max(0, j - r) * n; for (let i = 0; i < n; i++) { o[b + i] = q[i] * k; q[i] += s[u + i] - s[v + i]; } }
    } else for (let j = 0; j < n; j++) {
      const b = j * n; let t = 0; for (let d = -r; d <= r; d++) t += s[b + Math.max(0, d)];
      let i = 0; for (; i <= r && i < n; i++) { o[b + i] = t * k; t += s[b + Math.min(L, i + r + 1)] - s[b + Math.max(0, i - r)]; }
      for (const ie = Math.max(i, n - r - 1); i < ie; i++) { o[b + i] = t * k; t += s[b + i + r + 1] - s[b + i - r]; }
      for (; i < n; i++) { o[b + i] = t * k; t += s[b + Math.min(L, i + r + 1)] - s[b + Math.max(0, i - r)]; }
    }
    s = o;
  }
  return s;
};

/* Flow routing without a flood: a few sweeps lift the small pits the noise makes, then every cell gets its receiver by the stochastic D8 rule (Rho8, Fairfield & Leymarie 1991: a diagonal's
   drop is divided by 2 - random instead of sqrt 2, so a plain face drains along its true fall line on average and not in 45 degree stripes). A pit that is left is a local base level (-1).
   order is receivers-first, built by walking each chain down from its springs, so neighbours in the order are neighbours in memory */
let markA = null, markB = null;
const HEAD = 1 << 22, JOIN = 1 << 23; /* flags on the cell numbers in the order (4 004 001 cells, under 2^22) */
const route = (f, recv, order, ao, deg, acc, n, s) => {
  if (!markA || markA.length !== n * n) { markA = new Uint8Array(n * n); markB = new Uint8Array(n * n); }
  const D = [1, -1, n, -n, n + 1, n - 1, -n + 1, -n - 1], M = n * n; recv.fill(-1); deg.fill(0);
  /* three sweeps lift the small pits. A cell is only looked at again when something in its 3 x 3 changed since it was last looked at (same result as looking at every cell: the old loop, in a faster order) */
  { let cur = markA, nxt = markB; cur.fill(1); nxt.fill(0);
    for (let p = 0; p < 3; p++) { let ch = 0;
      for (let j = 1; j < n - 1; j++) for (let c = j * n + 1, e = c + n - 2; c < e; c++) {
        if (!cur[c]) continue; const h = f[c]; if (Number(f[c + 1] < h) | Number(f[c - 1] < h) | Number(f[c + n] < h) | Number(f[c - n] < h)) continue; /* one jump that is nearly always taken, not four at random */ let m = Infinity; for (let k = 0; k < 8; k++) m = Math.min(m, f[c + D[k]]);
        if (m >= h) { f[c] = m + .01; ch++; for (let k = 0; k < 8; k++) { const q = c + D[k]; if (q > c) cur[q] = 1; nxt[q] = 1; } nxt[c] = 1; }
      }
      if (!ch) break; cur.fill(0); const sw = cur; cur = nxt; nxt = sw; } }
  const row = j => { for (let i = 1; i < n - 1; i++) {
    const c = j * n + i, h = f[c]; let r = Math.imul(i, 374761393) ^ Math.imul(j, 668265263) ^ Math.imul(s, 1274126177), b = 0, bq = -1;
    r = Math.imul(r ^ r >>> 13, 1103515245); const dg = 1 / (2 - ((r ^ r >>> 16) >>> 0) / 4294967296);
    /* the eight neighbours unrolled, in the order of D, first strict maximum wins */
    let q = c + 1, e = h - f[q]; if (e > b) (b = e, bq = q);
    q = c - 1; e = h - f[q]; if (e > b) (b = e, bq = q);
    q = c + n; e = h - f[q]; if (e > b) (b = e, bq = q);
    q = c - n; e = h - f[q]; if (e > b) (b = e, bq = q);
    q = c + n + 1; e = (h - f[q]) * dg; if (e > b) (b = e, bq = q);
    q = c + n - 1; e = (h - f[q]) * dg; if (e > b) (b = e, bq = q);
    q = c - n + 1; e = (h - f[q]) * dg; if (e > b) (b = e, bq = q);
    q = c - n - 1; e = (h - f[q]) * dg; if (e > b) (b = e, bq = q);
    recv[c] = bq; if (bq >= 0) deg[bq]++;
  } };
  for (let j = 1; j < n - 1; j++) row(j);
  /* acc: the cells that drain through each cell, itself included; a chain goes on only when every donor of the next cell is done, so its sum is complete.
       ao is acc in that order. HEAD marks a cell whose receiver is not the one before it in the order, JOIN a cell that a second chain runs into (deg 255 or more: the bit was set in passing) */
  acc.fill(1); let o = M;
  for (let c = 0; c < M; c++) if (!deg[c]) {
    let q = c; for (; ;) { const a = acc[q]; order[--o] = deg[q] ? q | JOIN : q; ao[o] = a; deg[q] = 255; q = recv[q]; if (q < 0) break; acc[q] += a; const d = deg[q] - 1; if (d & 15) { deg[q] = d | 16; break; } deg[q] = d; }
    order[o] |= HEAD;
  }
};

/* lattice blends use a smoothstep weight: a linear one has a gradient jump on every 20 m line, which the carve depths turn into axis-aligned scratch lines */
const sm3 = t => t + .7 * (t * t * (3 - 2 * t) - t);
let lastAcc = null;
/* per 5 m column (or row): its 20 m cell and blend weight; upl reads a whole 20 m grid bilinear */
const IA = Int32Array.from({ length: NF }, (_, i) => Math.min(N - 2, i / FR | 0)), FX = Float64Array.from({ length: NF }, (_, i) => sm3(i / FR - IA[i]));
const upl = (A, o) => {
  for (let j = 0; j < NF; j++) { const r = IA[j] * N, fy = FX[j]; for (let i = 0, c = j * NF; i < NF; i++, c++) { const fx = FX[i], q = r + IA[i]; o[c] = (A[q] * (1 - fx) + A[q + 1] * fx) * (1 - fy) + (A[q + N] * (1 - fx) + A[q + N + 1] * fx) * fy; } }
  return o;
};
const bl2 = (A, q, fx, fy) => (A[q] * (1 - fx) + A[q + 1] * fx) * (1 - fy) + (A[q + N] * (1 - fx) + A[q + N + 1] * fx) * fy;
let WALLR = null; /* the real wall weight (0 in the window and on the valley floors, where WALL is held at 1 for the old rules) */
let WALL = null; /* wall weight per 5 m cell (1 wall, 0 calm slope), from height.js wallRelax */
const activeCells = w => { let na = 0; for (let c = 0; c < w.length; c++) if (w[c]) na++; const act = new Int32Array(na); for (let c = 0, o = 0; c < w.length; c++) if (w[c]) act[o++] = c; return act; };
function talus(f, w, TF, act, n, LM) {
  const L0 = LM[0], L1 = LM[1], L2 = LM[2], L3 = LM[3], N0 = 1, N1 = n, N2 = n + 1, N3 = n - 1, na = act.length; /* the four neighbours unrolled */
    for (let o = 0; o < na; o++) {
      const c = act[o], tf = TF[c]; let fc = f[c], q = c + N0, d, e, g;
      if (w[q]) { d = fc - f[q]; e = Math.abs(d) - L0 * tf; if (e > 0) { g = (d < 0 ? -.25 : .25) * e; fc -= g; f[q] += g; } }
      q = c + N1; if (w[q]) { d = fc - f[q]; e = Math.abs(d) - L1 * tf; if (e > 0) { g = (d < 0 ? -.25 : .25) * e; fc -= g; f[q] += g; } }
      q = c + N2; if (w[q]) { d = fc - f[q]; e = Math.abs(d) - L2 * tf; if (e > 0) { g = (d < 0 ? -.25 : .25) * e; fc -= g; f[q] += g; } }
      q = c + N3; if (w[q]) { d = fc - f[q]; e = Math.abs(d) - L3 * tf; if (e > 0) { g = (d < 0 ? -.25 : .25) * e; fc -= g; f[q] += g; } }
      f[c] = fc;
    }
}
export function fineGrid({ h, water, lakeId, mtnH, s, wall = null }) {
  const n = NF, M = n * n; const up = upsample(h); const f = Float32Array.from(up), recv = new Int32Array(M), order = new Int32Array(M), deg = new Uint8Array(M), w = new Float32Array(M), wn = new Float32Array(M);
  const TF = new Float32Array(NF * NF); /* talus factor per cell: calm slopes stop at about 35 degrees, walls at the old limit */
  WALL = new Float32Array(NF * NF); if (wall) upl(wall, WALL); else WALL.fill(1);
  WALLR = new Float32Array(NF * NF); if (wall?.real) upl(wall.real, WALLR);
  for (let c = 0; c < NF * NF; c++) TF[c] = .52 + .48 * WALL[c] * WALL[c];
  const g1 = mkn(110, s + 401), g2 = mkn(47, s + 402), g3 = mkn(19, s + 403);
  const SQ = new Float64Array(4001); /* acc counts whole cells: the root once per value */
  const K = 6, rounds = 2, TAL = 1.25, ND = [1, 1, 1.414, 1.414].map(v => v * FCELL), LM = ND.map(v => TAL * v);
  /* masks are read bilinear from the 20 m lattice: a nearest read leaves 20 m terraces (dark staircase lines) wherever a mask weight changes */
  const WL = new Float32Array(N * N), WNL = new Float32Array(N * N); for (let q = 0; q < N * N; q++) if (lakeId[q] < 0) { WL[q] = sstep(15, 70, water[q]); WNL[q] = sstep(60, 160, water[q]); }
  const WAR = new Float32Array(N * N); for (let q = 0; q < N * N; q++) WAR[q] = sstep(15, 75, water[q]); /* 0 on the water, 1 from 75 m out (the lake shores too) */
  const r1 = new Float64Array(n), r2 = new Float64Array(n), r3 = new Float64Array(n);
  const row = j => { for (let i = 0; i < n; i++) {
    const c = j * n + i, fx = FX[i], fy = FX[j], q = IA[j] * N + IA[i];
    w[c] = bl2(WL, q, fx, fy);
    if (!w[c] || !i || !j || i === n - 1 || j === n - 1) { w[c] = 0; continue; }
    wn[c] = bl2(WNL, q, fx, fy); /* the net keeps off the river banks */
    const gx = up[c + 1] - up[c - 1], gz = up[c + n] - up[c - n], sl = Math.sqrt(gx * gx + gz * gz) / (2 * FCELL);
    w[c] *= sstep(.08, .35, sl); if (!w[c]) continue;
    f[c] += w[c] * (.2 + .8 * WALL[c]) * 43 * Math.min(1.2, sl) * (r1[i] - .5 + .5 * (r2[i] - .5) + .15 * (r3[i] - .5));
  } };
  for (let j = 0; j < n; j++) { nzRow(g1, j, r1); nzRow(g2, j, r2); nzRow(g3, j, r3); row(j); }
  const act = activeCells(w), na = act.length, SW = new Float32Array(M * 4), fr = Math.fround;
  const back = k => { const d = new Float32Array(M); for (let c = 0; c < M; c++) d[c] = up[c] - f[c]; const b = blur(d, 15); for (let o = 0; o < na; o++) { const c = act[o]; f[c] += k * w[c] * b[c]; } };
  const acc = lastAcc = new Float32Array(M), ao = new Float32Array(M);
  /* the four sweeps in one walk down the flow order (a receiver comes before its cells): the cells upstream read the height their receiver had after the same sweep. Along a chain those are the last
     four numbers (y0..y3), only where chains join they are kept (SW) */
  const sweeps = () => {
    let last = -1, y0 = 0, y1 = 0, y2 = 0, y3 = 0;
    for (let k = 0; k < M; k++) {
      const e = order[k], c = e & HEAD - 1, q = e & HEAD ? recv[c] : last, wc = w[c]; let v = f[c];
      if (q >= 0 && wc) {
        if (e & HEAD) { const r = q * 4; y0 = SW[r]; y1 = SW[r + 1]; y2 = SW[r + 2]; y3 = SW[r + 3]; }
        const ac = ao[k], a = ac > 4000 ? 4000 : ac, d = c - q, F = fr(wc * K * FCELL * (SQ[a] || (SQ[a] = Math.sqrt(a))) / 100 / (d === 1 || d === -1 || d === n || d === -n ? FCELL : FCELL * 1.414)), g = 1 + F;
        if (F > 0) {
          if (v > y0) v = fr((v + F * y0) / g); y0 = v; if (v > y1) v = fr((v + F * y1) / g); y1 = v;
          if (v > y2) v = fr((v + F * y2) / g); y2 = v; if (v > y3) v = fr((v + F * y3) / g); y3 = v; f[c] = v;
        } else y0 = y1 = y2 = y3 = v;
      } else y0 = y1 = y2 = y3 = v;
      last = c; if (e & JOIN) { const u = c * 4; SW[u] = y0; SW[u + 1] = y1; SW[u + 2] = y2; SW[u + 3] = y3; }
    }
  };
  const creep = () => { const kd = .08, p = Float32Array.from(f); for (let o = 0; o < na; o++) { const c = act[o]; f[c] += kd * w[c] * (p[c - 1] + p[c + 1] + p[c - n] + p[c + n] - 4 * p[c]); } };
  for (let r = 0; r < rounds; r++) { route(f, recv, order, ao, deg, acc, n, s + r); sweeps(); back(1); creep(); for (let p = 0; p < 1 + r; p++) talus(f, w, TF, act, n, LM); }
  if (!globalThis.NOFAC) facets(f, wn, n, s);  if (!globalThis.NODOM) domes(f, wn, n, s);
  HOLD = summitHold(f, n, mtnH);
  if (!globalThis.NOFACE) faces(f, wn, n, s, mtnH);
  if (!globalThis.NOCOUL) couloirs(f, lastAcc, wn, n, s, mtnH);
  if (!globalThis.NOTRUNK) trunks(f, lastAcc, wn, n, s, mtnH);
  if (!globalThis.NOBRK) breakup(f, lastAcc, wn, n, s, mtnH);
  if (!globalThis.NOBW) bigWalls(f, h, wn, n, s);
  if (!globalThis.NOCALM) calmCreases(f, wn, n, s, mtnH);
  if (!globalThis.NOARETE) summitAretes(f, n, s, mtnH, WAR);
  if (!globalThis.NORK) rockify(f, wn, n, s);
  if (!globalThis.NOCAP) capBumps(f, wn, n);
  if (!globalThis.NOPIN) bluntPins(f, n);
  for (let c = 0; c < M; c++) f[c] = Math.min(f[c], mtnH);
  return f;
}


/* The calm ground (25-38 degrees) is not smooth cream: planar facets that meet in crisp creases. Everything runs along the fall line (the smoothed downhill direction, so the lines are continuous from the walls
   down to the valley): V-shaped gullies 3-7 m deep every 80-250 m that join downward (two scales, the fine one a branch of the coarse), sharp spurs between them fanning out below a summit, and rock ribs
   (outcrops 5-14 m high, 15-30 m wide, 60-150 m long) on 10-20 % of the flank, more towards the crest. Weight: the calm ground (1 - WALL) above the treeline on slopes over about 20 degrees. */
function calmCreases(f, w, n, s, mtnH) {
  const G = 2, g = ((n - 1) / G | 0) + 1, M = n * n, GX = new Float32Array(g * g), GZ = new Float32Array(g * g);
  const lo = new Float32Array(g * g); for (let b = 0; b < g; b++) for (let a = 0; a < g; a++) lo[b * g + a] = f[b * G * n + a * G];
  /* three box blurs of radius r cells that shrink at the edge; running sums, the columns with one sum each, walked row by row */
  const across = (A, T, r) => {
    for (let j = 0; j < g; j++) {
      const o = j * g; let sum = 0, cnt = 0, i = 0; for (; i <= r; i++) { sum += A[o + i]; cnt++; }
      for (i = 0; i < g; i++) { T[o + i] = sum / cnt; if (i >= r) { sum -= A[o + i - r]; cnt--; } if (i + r + 1 < g) { sum += A[o + i + r + 1]; cnt++; } }
    }
  };
  const down = (T, B, r) => {
    const S = new Float64Array(g); let cnt = 0; for (let j = 0; j <= r; j++) { for (let i = 0; i < g; i++) S[i] += T[j * g + i]; cnt++; }
    for (let j = 0; j < g; j++) {
      const o = j * g, u = (j - r) * g, v = (j + r + 1) * g, m = cnt;
      if (u >= 0 && v < g * g) { for (let i = 0; i < g; i++) { const q = S[i]; B[o + i] = q / m; S[i] = q - T[u + i] + T[v + i]; } continue; }
      for (let i = 0; i < g; i++) B[o + i] = S[i] / m;
      if (u >= 0) { for (let i = 0; i < g; i++) S[i] -= T[u + i]; cnt--; } if (v < g * g) { for (let i = 0; i < g; i++) S[i] += T[v + i]; cnt++; }
    }
  };
  const bl = (X, r) => { let A = X; const T = new Float32Array(g * g); for (let p = 0; p < 3; p++) { const B = new Float32Array(g * g); across(A, T, r); down(T, B, r); A = B; } return A; };
  const sm = bl(lo, 12); /* the 300 m ground: its downhill is the fall line */
  for (let b = 1; b < g - 1; b++) for (let a = 1; a < g - 1; a++) { GX[b * g + a] = sm[b * g + a + 1] - sm[b * g + a - 1]; GZ[b * g + a] = sm[(b + 1) * g + a] - sm[(b - 1) * g + a]; }
  const GXs = bl(GX, 4), GZs = bl(GZ, 4), UX = new Float32Array(g * g), UZ = new Float32Array(g * g); for (let o = 0; o < g * g; o++) { const l = hyp(GXs[o], GZs[o]) || 1; UX[o] = GXs[o] / l; UZ[o] = GZs[o] / l; }
  /* u and v below turn with the fall line about the grid's corner, kilometres away: where it turns, the pattern is squeezed (a wavelength over q, q = the length of the gradient of v or a quarter of u's). A noise squeezed under
     3 of its 10 m samples is no crease but a lattice of dots, so each one fades out by its size there */
  const squeeze = (o, X, Z) => { const e = 1 / (2 * G * FCELL), ax = (UX[o + 1] - UX[o - 1]) * e, az = (UX[o + g] - UX[o - g]) * e, bx = (UZ[o + 1] - UZ[o - 1]) * e, bz = (UZ[o + g] - UZ[o - g]) * e, fx = UX[o], fz = UZ[o]; return Math.max(hyp(-fz - X * bx + Z * ax, fx - X * bz + Z * az), hyp(fx + X * ax + Z * bx, fz + X * az + Z * bz) / 4); };
  const src = Float32Array.from(f), D = new Float32Array(n * n);
  const cr = (x, z, sd) => Math.abs(2 * vn(x, z, sd) - 1); /* 0 on the crease, 1 midway */
  const AX = Float64Array.from({ length: (n + 1) >> 1 }, (_, a) => a * G * FCELL), NG = (k, sd, o = 0) => mkg(AX.map(x => x / k + o), AX.map(z => z / k), s + sd), N0 = NG(170, 1210, 3), N1 = NG(300, 1201), N4 = NG(400, 1204), N5 = NG(250, 1205), N6 = NG(140, 1206, 9), N7 = NG(60, 1207), N9 = NG(90, 1209); /* the noises of the place, per lattice cell */
  const V = (c, wd) => Math.max(0, 1 - c / wd); /* a sharp V of relative width wd */
  const row = j => { for (let i = 2; i < n - 2; i += G) {
    const c = j * n + i, wt = w[c]; if (!wt) continue;
    const h = src[c], hf = h / mtnH; if (h < 330) continue;
    const gx = (src[c + 2] - src[c - 2]) / (4 * FCELL), gz = (src[c + 2 * n] - src[c - 2 * n]) / (4 * FCELL), sl = hyp(gx, gz), ca = sstep(.3, .5, sl); if (!ca) continue;
    const a = i >> 1, b = j >> 1, o = b * g + a; if (a < 1 || b < 1 || a >= g - 1 || b >= g - 1) continue;
    const fx = UX[o], fz = UZ[o]; /* uphill, unit */
    const X = i * FCELL, Z = j * FCELL, wl = 1 / squeeze(o, X, Z), u = X * fx + Z * fz, v = -X * fz + Z * fx; /* u up the fall line, v across */
    const wall = 1 - (WALL[c] ?? 0), wr = WALLR[c], crest = .35 + .65 * sstep(.35, .7, hf);
    let dw = 0;
    if (wr > .02 && sl > .5) { /* walls: gullies of three widths (110, 44 and 17 m lanes, each lane with its own width and depth), each only above a ledge of its own and ending at the next one, V floors: the ribs between differ in width and have crisp edges */
      const yb = h + .16 * X - .11 * Z, vw = v + 26 * (gv(N0, a, b) - .5);
      for (let q = 0; q < 3; q++) { const Ls = q === 0 ? 110 : q === 1 ? 44 : 17, k = Math.floor(vw / Ls), pr = hs(k, q, s + 1211); if (pr < (q === 0 ? .3 : q === 1 ? .42 : .55)) continue; const cen = (k + .5 + .7 * (hs(k, q + 5, s + 1211) - .5)) * Ls, wd = Ls * (.12 + .14 * hs(k, q + 9, s + 1211)), dd = Math.abs(vw - cen); if (dd > wd) continue; const Pb = 50 + 60 * hs(k, q + 13, s + 1211), fr0 = yb / Pb + hs(k, q + 17, s + 1211), fr = fr0 - Math.floor(fr0); dw -= (q === 0 ? 17 : q === 1 ? 8 : 3.4) * (.6 + .8 * hs(k, q + 21, s + 1211)) * (1 - dd / wd) * sstep(0, .2, fr) * (fr < .93 ? 1 : 0); }
      dw *= sstep(.55, .85, sl) * wr;
    }
    if (wall < .02) { D[c] = dw; continue; }
    const warp = 40 * (gv(N1, a, b) - .5);
    /* the coarse V gullies: across wavelength 150-250 m, long along the line; the fine ones branch off, joining downward */
    const gc = cr((v + warp) / 190, u / 520, s + 1202), g2 = cr((v + warp * .6) / 70 + 3.1, u / 190, s + 1203), g2m = sstep(.1, .5, 1 - gc * .6);
    let dz = -(3 + 4 * gv(N4, a, b)) * V(gc, .16) * sstep(18, 36, 190 * wl) - 2.6 * sstep(18, 36, 70 * wl) * g2m * V(g2, .18) * (.5 + .5 * sstep(.2, .6, gv(N5, a, b)));
    /* the spurs: sharp crests between the gullies, higher where the gullies are far */
    dz += 2.4 * V(1 - gc, .18) * crest * sstep(18, 36, 190 * wl);
    /* rock ribs */
    const rm = sstep(.72, .84, gv(N6, a, b) * (.85 + .3 * crest)), rb = cr((v + 20 * (gv(N7, a, b) - .5)) / 30, u / 120, s + 1208);
    dz += rm * sstep(14, 26, 30 * wl) * (5 + 9 * gv(N9, a, b)) * V(rb, .5);
    D[c] = dz * CAMP * wall * wt * ca + dw;
  } };
  const CAMP = globalThis.CAMP ?? 1.7; for (let j = 2; j < n - 2; j += G) row(j);
  /* the lattice cells in between: bilinear fill from the even cells */
  const fillRow = j => { for (let i = 0; i < n; i++) {
    if (!(i & 1) && !(j & 1) && i >= 2 && j >= 2 && i < n - 2 && j < n - 2) continue; const j0 = Math.min(n - 3, Math.max(2, j & ~1)), j1 = Math.min(n - 3, j0 + 2), i0 = Math.min(n - 3, Math.max(2, i & ~1)), i1 = Math.min(n - 3, i0 + 2);
    if (!D[j0 * n + i0] && !D[j0 * n + i1] && !D[j1 * n + i0] && !D[j1 * n + i1]) continue; const fx = (i - i0) / 2, fy = (j - j0) / 2; D[j * n + i] = (D[j0 * n + i0] * (1 - fx) + D[j0 * n + i1] * fx) * (1 - fy) + (D[j1 * n + i0] * (1 - fx) + D[j1 * n + i1] * fx) * fy; } };
  for (let j = 0; j < n; j++) fillRow(j);
  if (globalThis.DBGC) { let mx = 0, nz = 0; for (let c = 0; c < M; c++) { mx = Math.max(mx, Math.abs(D[c])); if (D[c]) nz++; } console.log("calm D", mx, nz); }
  for (let c = 0; c < M; c++) f[c] += D[c] * HOLD[c];
}

/* A summit is not a round pyramid: three or four crisp arêtes run down from it at their own angles (wandering a little), between them faces of different steepness, and the arêtes carry notches.
   Only ever lowers the ground, and not within 25 m of the top, so the summit keeps its height and its place. Peaks: local maxima over 80 m radius and over half the range height (about 100 of them). */
function summitAretes(f, n, s, mtnH, WAR) {
  const R = 16, pk = [], lo = .5 * mtnH;
  for (let j = R; j < n - R; j += 2) for (let i = R; i < n - R; i += 2) { const v = f[j * n + i]; if (v < lo) continue; let ok = 1; for (let b = -R; b <= R && ok; b += 2) for (let a = -R; a <= R; a += 2) if (f[(j + b) * n + i + a] > v) { ok = 0; break; } if (ok) pk.push([v, i, j]); }
  pk.sort((p, q) => q[0] - p[0]); const P = []; for (const p of pk) { if (P.length >= 120) break; if (P.every(q => (q[1] - p[1]) ** 2 + (q[2] - p[2]) ** 2 > 3600)) P.push(p); }
  const src = Float32Array.from(f), RR = 90, TP = Math.PI * 2, P3 = 3 * Math.PI,
    md = x => x < TP && x > -TP ? x : x >= TP && x < 2 * TP ? x - TP : x <= -TP && x > -2 * TP ? x + TP : x % TP, /* x % TP: one subtraction is exact below two turns */ prot = new Float32Array(n * n).fill(1); /* every summit keeps its top, also against the arêtes of its neighbours */
  for (const [, pi, pj] of P) for (let j = Math.max(0, pj - 20); j <= Math.min(n - 1, pj + 20); j++) for (let i = Math.max(0, pi - 20); i <= Math.min(n - 1, pi + 20); i++) { const v = sstep(45, 95, Math.hypot(i - pi, j - pj) * FCELL); if (v < prot[j * n + i]) prot[j * n + i] = v; }
  /* how close to a cone is each summit: the spread of the heights on rings of 30 to 150 m around the top (azimuth), relative to the height of the top over the 150 m ring. A cone has none. */
  const cone = ([ht, pi, pj]) => { let sq = 0, m150 = 0; for (let r = 30; r <= 150; r += 20) { let sm = 0, s2 = 0; for (let q = 0; q < 24; q++) { const a = q * TP / 24, ii = Math.round(pi + r / FCELL * Math.cos(a)), jj = Math.round(pj + r / FCELL * Math.sin(a)); const v = ii >= 0 && jj >= 0 && ii < n && jj < n ? src[jj * n + ii] : ht; sm += v; s2 += v * v; } const mu = sm / 24; sq += Math.max(0, s2 / 24 - mu * mu); if (r === 150) m150 = mu; } return Math.sqrt(sq / 7) / Math.max(20, ht - m150); };
  /* three slow noises (70-120 m) on a 20 m lattice round a top, the same for every top: read bilinear, a tenth of the noise calls */
  const LS = 4, LN = Math.ceil(RR * 2 / LS) + 2, mkL = (sc, ox, sd) => { const A = new Float32Array(LN * LN), T = Float64Array.from({ length: LN }, (_, a) => ((a * LS - RR) * FCELL) / sc), g = mkg(T.map(t => t + ox), T, sd); for (let b = 0; b < LN; b++) for (let a = 0; a < LN; a++) A[b * LN + a] = gv(g, a, b); return A; };
  const L70 = mkL(70, 5, s + 1302), L120 = mkL(120, 9, s + 1307), L90 = mkL(90, 0, s + 1304);
  /* what a cell needs that depends only on where it lies from the top (distance, angle, the noises and fades along the way out): one row of FT numbers per cell of the square, shared by all tops */
  const FT = 28, W2 = 2 * RR + 1, OT = new Float64Array(W2 * W2 * FT);
  const offsets = q => { for (let p = 0; p < W2; p++) {
    const dx = (p - RR) * FCELL, dz = (q - RR) * FCELL, r = hyp(dx, dz), o = (q * W2 + p) * FT; OT[o] = r; if (r < 55 || r > RR * FCELL) continue;
    const x = p / LS, y = q / LS, a = x | 0, b = y | 0, fx = x - a, fy = y - b, l = b * LN + a, rd = A => (A[l] * (1 - fx) + A[l + 1] * fx) * (1 - fy) + (A[l + LN] * (1 - fx) + A[l + LN + 1] * fx) * fy;
    OT[o + 1] = Math.atan2(dz, dx); OT[o + 2] = OT[o + 1] / (TP / 28);
    OT[o + 3] = sstep(55, 150, r) * (1 - sstep(300, 440, r)); OT[o + 4] = sstep(70, 140, r) * (1 - sstep(300, 400, r));
    OT[o + 5] = .6 + .5 * rd(L70); OT[o + 6] = 3.5 + 5 * rd(L120); OT[o + 7] = .4 * rd(L90);
    OT[o + 8] = sstep(60, 130, r); OT[o + 9] = 1 - sstep(330, 440, r); OT[o + 10] = sstep(80, 150, r); OT[o + 11] = sstep(75, 130, r);
    for (let k = 0; k < 4; k++) { OT[o + 12 + k] = .1 * Math.sin(r / 85 + k * 2.1); OT[o + 16 + k] = 2.2 * (vn(r / 95, k * 3.3, s + 1306) - .5); OT[o + 20 + k] = sstep(.6, .78, vn(r / 55 + k * 7.3, 3.3, s + 1303)); OT[o + 24 + k] = 45 * sstep(.42, .7, vn(r / 62 + k * 5.1, 7.7, s + 1305)); }
  } };
  for (let q = 0; q < W2; q++) offsets(q);
  const report = [], topJobs = [];
  P.forEach(([ht, pi, pj], pn) => {
    const K = hs(pn, 1, s + 1301) > .45 ? 4 : 3, ph = TP * hs(pn, 2, s + 1301), amp = 95 + 60 * hs(pn, 3, s + 1301), rc = cone([ht, pi, pj]);
    let rim = 0, cnt = 0; for (let q = 0; q < 16; q++) { const a = q * TP / 16, ii = Math.round(pi + 60 * Math.cos(a)), jj = Math.round(pj + 60 * Math.sin(a)); if (ii >= 0 && jj >= 0 && ii < n && jj < n) { rim += src[jj * n + ii]; cnt++; } }
    const rel = Math.min(1, Math.max(0, (ht - rim / cnt) / 260)); if (globalThis.ALAP) report.push([pn, Math.round(pi * FCELL - 5000), Math.round(pj * FCELL - 5000), Math.round(ht), +rc.toFixed(3), rel < .2 ? 'skip' : '']); if (rel < .2) return; /* only real summits, not a bump on a plateau */
    const bad = 1 - sstep(.05, .2, rc), st = .8 + .9 * bad; /* the closer to a cone, the harder the cut */
    /* the arêtes: three or four, at uneven angles (sectors from a third to twice the mean) */
    /* the arêtes are the real ridges: the angles where the ring means at 120, 180 and 240 m peak (smoothed over 15 degrees), the highest K at least 50 degrees apart; missing ones at random angles */
    const NA = 72, rg = new Float32Array(NA); for (let q = 0; q < NA; q++) { let sm = 0; for (let w = -1; w <= 1; w++) for (const rr of [120, 180, 240]) { const a = (q + w * .6) * TP / NA, ii = Math.round(pi + rr / FCELL * Math.cos(a)), jj = Math.round(pj + rr / FCELL * Math.sin(a)); sm += ii >= 0 && jj >= 0 && ii < n && jj < n ? src[jj * n + ii] - (ht - rr * .9) : 0; } rg[q] = sm; }
    const cand = []; for (let q = 0; q < NA; q++) if (rg[q] >= rg[(q + NA - 1) % NA] && rg[q] > rg[(q + 1) % NA]) cand.push([rg[q], q]); cand.sort((u, v) => v[0] - u[0]);
    const ak = []; for (const [, q] of cand) { if (ak.length >= K) break; const a = q * TP / NA; if (ak.every(o => Math.abs(((a - o) % TP + 3 * Math.PI) % TP - Math.PI) > 2.4 * Math.PI / 6 * .73)) ak.push(a); }
    while (ak.length < K) ak.push(ph + TP * ak.length / K);
    ak.sort((u, v) => u - v);
    /* one face is the steep one (hardly cut), the others are cut hard; one arête carries a col and, beyond it, a second summit; each sector has one or two gullies */
    const steep = Math.floor(hs(pn, 20, s + 1301) * K), colK = Math.floor(hs(pn, 21, s + 1301) * K), colR = 110 + 110 * hs(pn, 22, s + 1301), colD = 55 + 40 * hs(pn, 23, s + 1301);
    const SS = s + 1301, FA = [], GW = [], GDp = [], G2on = [], NAm = [], GEN = []; /* per sector and arête, drawn once and not per cell */
    for (let q = 0; q < 15; q++) { FA.push(q === steep ? .2 : .8 + 1.2 * hs(pn, 30 + q, SS)); GW.push(14 + 12 * hs(pn, 40 + q, SS)); GDp.push(9 + 12 * hs(pn, 45 + q, SS)); G2on.push(hs(pn, 50 + q, SS) > .5 ? 1 : 0); }
    for (let k = 0; k < K; k++) { NAm.push(11 + 17 * hs(pn, 50 + k, SS)); const gl = []; for (let q = 0; q < 3; q++) gl.push([90 + 230 * hs(pn, 60 + k * 3 + q, SS), 14 + 12 * hs(pn, 80 + k * 3 + q, SS), 30 + 40 * hs(pn, 100 + k * 3 + q, SS)]); GEN.push(gl); }
    const ks = pn < 3 ? 1 : .4; /* the three summits seen from the P camera keep the full cut; ordinary faces get half, which keeps the share of 60 degree ground down */
    const RP = pn < 3 ? RR : 72; /* ordinary summits: the cut is 40 % and the gullies and fans past 360 m are not worth the cells */
    const tpC = ht - 12 - 18 * hs(pn, 24, SS);
    for (let j = Math.max(0, pj - RP); j <= Math.min(n - 1, pj + RP); j++) for (let i = Math.max(0, pi - RP); i <= Math.min(n - 1, pi + RP); i++) {
      const o = ((j - pj + RR) * W2 + i - pi + RR) * FT, r = OT[o]; if (r < 55 || r > RR * FCELL) continue;
      const c = j * n + i, a0 = OT[o + 1];
      let best = 9, bi = 0, sec = 9, si = 0; for (let k = 0; k < K; k++) { const a = ak[k] + OT[o + 12 + k], d = Math.abs(md(md(a0 - a) + P3) - Math.PI); if (d < best) { sec = best; si = bi; best = d; bi = k; } else if (d < sec) { sec = d; si = k; } }
      const E = OT[o + 3], half = (best + sec) / 2, u = Math.min(1, best / Math.max(1e-3, half)); /* u 0 on the arête, 1 midway between two */
      const sector = Math.min(bi, si) + (Math.max(bi, si) - Math.min(bi, si) > 1 ? 7 : 0), fa = FA[sector];
      let dep = amp * rel * st * E * fa * Math.pow(u, 1.25) * OT[o + 5];
      const mid = (1 - u) * (best + sec) * r / 2; /* metres from the middle line of the sector */
      /* gullies splitting the faces: V, 25-45 m wide, from 70 m out to the fan */
      const gw = GW[sector], gl = Math.max(0, 1 - mid / gw), gr = OT[o + 4];
      dep += GDp[sector] * gl * gr * rel * (sector === steep ? .6 : 1);
      if (u > .8) { const g2 = Math.max(0, 1 - Math.abs(u - .55) * (best + sec) * r / 2 / (gw * .8)); dep += 5 * g2 * gr * rel * G2on[sector]; }
      /* radial gullies on the faces, 28 round the top: 17 m apart at 100 m, 35 m at 200 m, 70 m at 400 m, wandering */
      if (u > .12 && r > 60 && r < 440) { const ph2 = OT[o + 2] + OT[o + 16 + bi], gf = Math.abs(ph2 - Math.round(ph2)) * 2; dep += OT[o + 6] * Math.max(0, 1 - gf / .55) * sstep(.12, .4, u) * OT[o + 8] * OT[o + 9] * rel * (sector === steep ? .5 : 1); }
      /* notches on the arêtes */
      const br = best * r; if (br < 26) dep += OT[o + 20 + bi] * (1 - br / 26) * NAm[bi] * OT[o + 10] * rel;
      /* the ridge line itself undulates: dips of up to 45 m over 40-70 m, so the silhouette is not a straight line down from the top */
      if (br < 38) dep += OT[o + 24 + bi] * (1 - br / 38) * OT[o + 11] * rel;
      /* the col on one arête: the ridge dips 28-54 m over 50 m, and the part beyond it is a second summit */
      if (bi === colK) dep += colD * Math.max(0, 1 - Math.abs(r - colR) / 34) * Math.max(0, 1 - best * r / 40) * rel;
      /* shoulders: the faces step down in benches of 7 m every 38 m of height */
      if (E > .2 && u > .2) { const q = (ht - src[c]) / 52 + OT[o + 7], fr = q - Math.floor(q); dep += 9 * (fr < .8 ? fr / .8 : (1 - fr) / .2) * E * Math.min(1, u * 2) * rel * (sector === steep ? .3 : 1); }
      /* gendarmes: two rock towers 22-45 m high on every arête, 90 to 300 m out (the silhouette is toothed, not straight) */
      if (br < 22) for (const [rg, pw, gh] of GEN[bi]) if (Math.abs(r - rg) < pw * 1.5) dep -= gh * Math.max(0, 1 - Math.abs(r - rg) / pw) * Math.max(0, 1 - br / 14) * rel;
      f[c] = Math.min(f[c], src[c]) - dep * ks * prot[c];
      /* the second summit: on the arête with the col, beyond it, a tower that stands 12 to 30 m under the top */
      if (bi === colK && !globalThis.NO2ND) { const rs = colR + 65, al = 1 - Math.abs(r - rs) / 85, ac = 1 - best * r / 62;
        /* a block with a roof ridge along the arête, 170 m long and 120 m wide, at most 52 m high (it was up to 110 m on a base of 60 m: a black pin on the skyline); the ridge is broken into uneven teeth of 4-14 m */
        if (al > 0 && ac > 0) { const h = Math.min(1, 1.35 * Math.min(al, ac)), bmp = h * h * (3 - 2 * h) * .5 + h * .5, tp = tpC, rz = (Math.min(52, Math.max(0, tp - src[c])) * bmp - 14 * h * h * vn(r / 17 + pn * 3.7, best * r / 40, s + 1316)) * rel, up = src[c] + rz - f[c]; if (up > 0) f[c] += up * sstep(0, .6, h); /* the arête's cut under the block fades out: no wall round its foot */ } }
      /* the fans at the foot of the gullies and faces: material comes down a face and lies in a cone 350-480 m out */
      if (r > 330 && r < 520 && mid < 60) { const rr = (r - 420) / 90, fh = Math.max(0, 1 - rr * rr) * Math.max(0, 1 - mid / 55) * 16 * rel * (sector === steep ? .6 : 1) * (1 - sstep(.5, .9, hyp(f[c + 1] - f[c - 1], f[c + n] - f[c - n]) / (2 * FCELL))); if (fh > 0) f[c] += fh * prot[c]; }
    }
    /* chunk-scale outline (40-200 m, what a 10-20 m chunk mesh at 1 km still shows): the three big summits are not pyramids. One side gets a shoulder at about 65 % of the height (a bench 45-70 m wide with a
       step up to the top), the side next to it a second, lower step, and the steep face keeps its line; the middle of the cone is pushed off by a lean (the far side of the top is cut back harder) */
    if (pn < 3 && !globalThis.NOSHLD) {
      let base = 0, bc = 0; for (let q = 0; q < 24; q++) { const a = q * TP / 24, ii = Math.round(pi + 450 / FCELL * Math.cos(a)), jj = Math.round(pj + 450 / FCELL * Math.sin(a)); if (ii >= 0 && jj >= 0 && ii < n && jj < n) { base += src[jj * n + ii]; bc++; } }
      base /= bc; const H = Math.max(80, ht - base), o1 = ak.map((x, q) => [Math.abs(((x - 2.1) % TP + 3 * Math.PI) % TP - Math.PI), q]).sort((u, v) => u[0] - v[0]), a1 = ak[o1[0][1]], a2 = ak[o1[1][1]] /* the two arêtes towards the west-north-west, where the long views come from */, lean = ph, D1 = .17 * H, D2 = .11 * H;
      const ang = (a, b) => Math.abs(((a - b) % TP + 3 * Math.PI) % TP - Math.PI);
      for (let j = Math.max(0, pj - 100); j <= Math.min(n - 1, pj + 100); j++) for (let i = Math.max(0, pi - 100); i <= Math.min(n - 1, pi + 100); i++) {
        const dx = (i - pi) * FCELL, dz = (j - pj) * FCELL, r = Math.hypot(dx, dz); if (r < 40 || r > 480) continue;
        const c = j * n + i, a0 = Math.atan2(dz, dx), hr0 = (f[c] - base) / H;
        /* the shoulder is not one band at one relative height all the way round (that was a bench of one altitude, with its snow): the height wanders by +-.15 (40-80 m of height) over 60-120 m, the span breaks into pieces with gaps and a height offset each, the lower edge is a slope (the band starts over .25 of hr), and the depth changes by a factor of 2 along the bearing */
        const hr = hr0 + .15 * (2 * vn(r / 90 + a0 * 1.5, 2.2, s + 1311) - 1) + .1 * (vn(a0 * 2.5 + 7, 3.3, s + 1313) - .5);
        const gap = sstep(.32, .5, vn(a0 * 2.3 + 9, r / 220, s + 1312)), dv = .67 + .66 * vn(a0 * 1.7 + 3, 5.5, s + 1314);
        const w1 = (1 - sstep(.5, 1.0, ang(a0, a1))) * gap, w2 = (1 - sstep(.5, 1.0, ang(a0, a2))) * (.35 + .65 * sstep(.32, .5, vn(a0 * 2.1 + 21, r / 200, s + 1315)));
        const band1 = sstep(.44, .68, hr) * (1 - sstep(.74, .88, hr)), band2 = sstep(.2, .42, hr) * (1 - sstep(.5, .62, hr));
        const wob = .75 + .5 * vn(r / 70 + a0 * 2, 4.4, s + 1310);
        let dep = (D1 * dv * w1 * band1 + D2 * w2 * band2) * wob;
        const lw = Math.cos(a0 - lean); if (lw < 0) dep += .08 * H * -lw * sstep(.55, .9, hr) * (1 - sstep(.95, 1, hr)) * sstep(40, 110, r);
        f[c] -= dep * prot[c];
      }
    }
    /* the top 30 % (20-80 m scale): a crest line instead of a point. The ground inside 110 m of the top is pulled towards a designed surface: along the crest (u) two or three uneven teeth with notches
       between them (the top itself stays the highest, 5 m round it is untouched), across it (v) one side drops in a near-vertical face and the other is a ramp that climbs in steps. Moves are
       capped at -45 m and +30 m, so it reads as a reshaping of the top and not a new mountain. */
    if (pn < 3 || pn === 11) topJobs.push(() => { /* run after every summit: a later neighbour's cut (min with the old ground) would flatten what is added here */
      const ph0 = pn === 0 ? 3.92 : TP * hs(pn, 70, s + 1320) /* the crest runs across the long view (WNW) for the first one */, cu = Math.cos(ph0), su = Math.sin(ph0), SD = hs(pn, 71, s + 1320) > .5 ? 1 : -1;
      const nt = [[-30 - 14 * hs(pn, 72, s + 1320), 9 + 7 * hs(pn, 73, s + 1320), 10 + 9 * hs(pn, 74, s + 1320)], [26 + 18 * hs(pn, 75, s + 1320), 13 + 8 * hs(pn, 76, s + 1320), 16 + 12 * hs(pn, 77, s + 1320)], [-62 + 8 * hs(pn, 78, s + 1320), 8, 9]]; /* notch: centre along the crest, half width, depth */
      const rr = k => hs(pn, 79 + k, s + 1320), tw = [[0, 0, 1.6 + .5 * rr(0)], [-(46 + 16 * rr(1)), 20 + 14 * rr(2), 1.4 + .5 * rr(3)], [50 + 18 * rr(4), 34 + 16 * rr(5), 1.5 + .5 * rr(6)]]; /* tower: position along the crest, how far under the top it stands, flank slope */
      const sv = [2.3 + .5 * hs(pn, 81, s + 1320), .62 + .15 * hs(pn, 82, s + 1320)], stp = [8 + 4 * hs(pn, 83, s + 1320), 13 + 5 * hs(pn, 84, s + 1320)]; /* slope of the steep face, of the ramp; ramp step height and tread */
      const snap = Float32Array.from(f);
      for (let j = Math.max(0, pj - 24); j <= Math.min(n - 1, pj + 24); j++) for (let i = Math.max(0, pi - 24); i <= Math.min(n - 1, pi + 24); i++) {
        const dx = (i - pi) * FCELL, dz = (j - pj) * FCELL, rho = Math.hypot(dx, dz), wgt = sstep(5, 16, rho) * (1 - sstep(70, 112, rho)); if (wgt <= 0) continue;
        const c = j * n + i, u = dx * cu + dz * su, v = (-dx * su + dz * cu) * SD;
        let Ht = -1e9; for (const [uk, hk, sk] of tw) Ht = Math.max(Ht, ht - hk - sk * Math.abs(u - uk)); /* towers: the summit and two lower ones, steep flanks: between them a notch 25-60 m deep */
        let drop; if (v >= 0) drop = sv[0] * v; else { const a = -v, q = a / stp[1], k = Math.floor(q), fr = q - k; drop = sv[1] * a + stp[0] * (k + sstep(.6, 1, fr)) * .5; } /* the ramp: gentle slope plus a riser every tread */
        const T = Math.min(ht, Ht - drop), d = Math.max(-45, Math.min(30, T - snap[c]));
        f[c] = Math.min(ht, snap[c] + d * wgt);
      }
    });
  });
  topJobs.forEach(fn => fn());
  /* the arêtes, shoulders and fans keep off the rivers: their cut fades out within 75 m of the water (the river bed is carved afterwards into whatever the field holds: a gully or an arête that ends in the bank was a 6-9 m spike) */
  if (WAR ) for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) { const c = j * n + i; if (f[c] === src[c]) continue; const wa = bl2(WAR, IA[j] * N + IA[i], FX[i], FX[j]); if (wa < 1) f[c] = src[c] + (f[c] - src[c]) * wa; }
  if (globalThis.ALAP) console.log('cone list', JSON.stringify(report));
}

/* No pins: a top that stands over 20 m above ALL the ground 25 m round it (a stack of rock 40 m wide and 25-55 m high, where a tower, a notch and a cut face of different steps meet) keeps its lowest 14 m,
   and 30 % of what is over them: a blunt, broken block. The ring itself is lower than where the cut starts, so nothing outside it moves and there is no step. The summits (HOLD) count too: capBumps leaves them alone. */
const PINR = Array.from({ length: 16 }, (_, q) => [Math.round(5 * Math.cos(q * Math.PI / 8)), Math.round(5 * Math.sin(q * Math.PI / 8))]);
function bluntPins(f, n) {
  const ring = PINR.map(([a, b]) => b * n + a), pins = [];
  for (let j = 6; j < n - 6; j++) for (let i = 6; i < n - 6; i++) {
    const c = j * n + i, v = f[c]; if (v < f[c + 1] || v < f[c - 1] || v < f[c + n] || v < f[c - n] || v - f[c + 5] <= 20) continue;
    let m = -1e9; for (const o of ring) m = Math.max(m, f[c + o]);
    if (v - m > 20) pins.push(c, m + 14);
  }
  for (let q = 0; q < pins.length; q += 2) { const c = pins[q], L = pins[q + 1]; for (let b = -5; b <= 5; b++) for (let a = -5; a <= 5; a++) if (a * a + b * b <= 27) { const k = c + b * n + a; if (f[k] > L) f[k] = L + (f[k] - L) * .3; } }
}

/* Directional opening: a bump shorter than 60 m in every direction (a saw tooth on a ridge, a cone) is cut toward the lowest ground that still joins it along some line.
   open(x) = max over 8 orientations of the longest-reach segments (about 60 m: 13 cells on an axis, 9 on a diagonal, 6 on a knight step) holding x of the minimum height on the segment.
   Long aretes and monotone slopes have a segment along them, so they stay exactly; only isolated bumps drop. 85 % of the bump goes, 15 % stays, so a cut top is not a table.
   Only candidates are tested (a cell over 2 m above the mean of its 15-20 m ring, on ground steeper than .45), reading a copy. The summits keep their shape (HOLD). */
const CAPD = [[1, 0, 13], [0, 1, 13], [1, 1, 9], [1, -1, 9], [2, 1, 6], [1, 2, 6], [2, -1, 6], [1, -2, 6]];
/* Walls read as layered, broken rock, not as folded cloth. Two steps on steep ground (slope .6 and up, none on summits, softer on crest lines):
   1. sharpening: the ground minus the mean of its four neighbours 15 m away is added back (limited to +-10 m), so a rounded rib gets an arris and a gully a floor line; flat faces stay flat;
   2. bedding ledges in the tilt of the rock texture (chunks.js: yb = y + .16 x - .11 z): the surface is read a distance A downhill that grows from 0 to A over the lower part of every bed
      and falls back to 0 at the bed boundary. Where the wall rises, that flattens it into a bench (width A, 3-15 m, the same on a steep or a gentle wall) and the fall back is a riser
      of A * slope (5-25 m). Beds are 16, 28 or 40 m thick in patches of a few hundred metres, each with its own bench width and a wandering phase, on about 60 % of the walls. */
const RKT = [16, 28, 40];
function rockify(f, w, n, s) {
  const M = n * n, gT = mkn(330, s + 951), gG = mkn(420, s + 952), gW = mkn(60, s + 953), out = Float32Array.from(f); /* reads come from f, results go to out */
  /* the two slow noises (patches of 330-420 m) are read from a 20 m lattice */
  const g4 = ((n - 1) >> 2) + 1, LG = new Float32Array(g4 * g4), LT = new Float32Array(g4 * g4); for (let b = 0; b < g4; b++) for (let a = 0; a < g4; a++) { LG[b * g4 + a] = sstep(.3, .4, nz(gG, a * 4, b * 4)); LT[b * g4 + a] = nz(gT, a * 4, b * 4); }
  const AT = new Float32Array(3 * 2048); for (let m = 0; m < 3; m++) for (let k = 0; k < 2048; k++) AT[m * 2048 + k] = 6 + 11 * hs(k, m, s + 955);
  const SHG = globalThis.RK_SH ?? 1.1, CAPS = 10;
  for (let j = 7; j < n - 7; j++) for (let c = j * n + 7, e = j * n + n - 7, i = 7; c < e; c++, i++) {
    const q = w[c] * HOLD[c] * WALL[c]; if (!q) continue;
    if (Math.abs(f[c + 2] - f[c - 2]) + Math.abs(f[c + 2 * n] - f[c - 2 * n]) < 9) continue; /* a slope of .6 needs 12 m over 4 cells (|gx| + |gz| >= hypot); 9 m lets the noisy ones through */
    const gx = (f[c + 3] - f[c - 3]) * .6667, gz = (f[c + 3 * n] - f[c - 3 * n]) * .6667, gl = Math.sqrt(gx * gx + gz * gz), sl = gl / (4 * FCELL), st = (sl < .6 ? 0 : sl > 1 ? 1 : sstep(.6, 1, sl)) * q; if (st < .02) continue;
    const v = f[c]; let r = v;
    const d = v - (f[c - 3] + f[c + 3] + f[c - 3 * n] + f[c + 3 * n]) * .25; r += SHG * st * Math.max(-CAPS, Math.min(CAPS, d));
    const gate = (globalThis.RK_G ? 1 : LG[(j >> 2) * g4 + (i >> 2)]) * (sl > .8 ? 1 : sstep(.6, .8, sl)) * q;
    if (gate > .02) {
      const crest = 1 - .35 * sstep(2, 10, v - (f[c - 6] + f[c + 6] + f[c - 6 * n] + f[c + 6 * n]) * .25), X = i * FCELL, Z = j * FCELL;
      const yb = v + .16 * X - .11 * Z + 12 * (nz(gW, i, j) - .5), tv = LT[(j >> 2) * g4 + (i >> 2)];
      const s1 = sstep(.28, .38, tv), s2 = sstep(.62, .72, tv);
      let sh = 0; /* downhill shift in metres: thickness 16 (weight 1 - s1), 28 (s1 - s2 band) or 40 (s2) */
      for (let m = 0; m < 3; m++) {
        const wm = m === 0 ? 1 - s1 : m === 1 ? s1 * (1 - s2) : s2; if (wm < .01) continue;
        const T = RKT[m], u = yb / T, k = Math.floor(u), fr = u - k, A = AT[m * 2048 + (k & 2047)], pb = Math.min(.85, Math.max(.2, A * sl / T));
        sh += wm * A * (fr < pb ? fr / pb : 1);
      }
      sh *= gate * crest * (globalThis.RK_ST ?? 1);
      /* read the old ground sh metres downhill (bilinear) */
      const px = i - gx / gl * sh / FCELL, py = j - gz / gl * sh / FCELL, ix = Math.floor(px), iy = Math.floor(py), fx = px - ix, fy = py - iy, o = iy * n + ix;
      const hd = (f[o] * (1 - fx) + f[o + 1] * fx) * (1 - fy) + (f[o + n] * (1 - fx) + f[o + n + 1] * fx) * fy;
      r += hd - v;
    }
    out[c] = r;
  }
  f.set(out);
}
/* the highest summits (local maxima over 40 m, over 70 % of the top height, 100 m apart, at most 48) keep the shape they had before the crest and ledge rules: HOLD is 0 on the summit and rises to 1 at 120 m */
let HOLD = null;
function summitHold(f, n, mtnH) {
  const hd = new Float32Array(n * n).fill(1), c0 = []; const lo = .7 * mtnH;
  for (let j = 8; j < n - 8; j += 2) for (let i = 8; i < n - 8; i += 2) { const v = f[j * n + i]; if (v < lo) continue; let ok = 1; for (let b = -8; b <= 8 && ok; b += 2) for (let a = -8; a <= 8; a += 2) if (f[(j + b) * n + i + a] > v) { ok = 0; break; } if (ok) c0.push([v, i, j]); }
  c0.sort((p, q) => q[0] - p[0]); const pk = []; for (const p of c0) { if (pk.length >= 48) break; if (pk.every(q => (q[1] - p[1]) ** 2 + (q[2] - p[2]) ** 2 > 400)) pk.push(p); }
  for (const [, pi, pj] of pk) for (let j = Math.max(0, pj - 24); j <= Math.min(n - 1, pj + 24); j++) for (let i = Math.max(0, pi - 24); i <= Math.min(n - 1, pi + 24); i++) { const d = Math.hypot(i - pi, j - pj) * FCELL, v = sstep(10, 120, d), c = j * n + i; if (v < hd[c]) hd[c] = v; }
  return hd;
}
/* one scan collects the candidates (local maxima, steep), then both scales read the untouched copy */
function capBumps(f, w, n) {
  const src = Float32Array.from(f), R = 21, n3 = 3 * n, cand = []; 
  for (let j = R; j < n - R; j++) for (let c = j * n + R, e = j * n + n - R; c < e; c++) {
    const v = src[c]; if (v < 300 || v < src[c - 1] || v < src[c + 1] || v < src[c - n] || v < src[c + n]) continue;
    if (v - Math.min(src[c - 3], src[c + 3], src[c - n3], src[c + n3]) < 6.75 || !w[c] || !HOLD[c]) continue; /* steep: the ground drops by over .45 toward some side within 15 m */
    cand.push(c);
  }
  const cut = new Float32Array(cand.length);
  for (let q = 0; q < cand.length; q++) {
    const c = cand[q], v = src[c], m1 = (src[c - 3] + src[c + 3] + src[c - 4] + src[c + 4] + src[c - n3] + src[c + n3] + src[c - 4 * n] + src[c + 4 * n]) * .125;
    let b = 0;
    if (v - m1 >= 3.5) b = capOpen(src, c, n, CAPD, v) * .85;
    const m2 = (src[c - 7] + src[c + 7] + src[c - 9] + src[c + 9] + src[c - 7 * n] + src[c + 7 * n] + src[c - 9 * n] + src[c + 9 * n]) * .125;
    if (v - m2 >= 9 && Math.max(src[c - 14], src[c + 14], src[c - 14 * n], src[c + 14 * n], src[c - 20], src[c + 20], src[c - 20 * n], src[c + 20 * n]) >= v + 6) b = Math.max(b, capOpen(src, c, n, CAPD2, v) * .75);
    cut[q] = b;
  }
  for (let q = 0; q < cand.length; q++) if (cut[q]) { const c = cand[q]; f[c] = src[c] - cut[q] * HOLD[c] * w[c]; }
}
/* second scale (about 105 m): pillars and cones of 30-60 m standing in front of a wall (higher ground within 100 m behind them) are cut toward the wall's foot line */
const CAPD2 = [[1, 0, 21], [0, 1, 21], [1, 1, 15], [1, -1, 15], [2, 1, 9], [1, 2, 9], [2, -1, 9], [1, -2, 9]];
/* the bump above its opening: highest over all segments through c of the lowest height on the segment */
function capOpen(src, c, n, dirs, v) {
  let op = -1e9; const lim = v - .3;
  for (let d = 0; d < 8 && op < lim; d++) {
    const dd = dirs[d], o = dd[1] * n + dd[0], m2 = dd[2];
    for (let k = 0; k < m2 && op < lim; k++) { /* segment start k steps behind c */
      const s0 = c - k * o, x0 = (c % n) - k * dd[0], y0 = ((c / n) | 0) - k * dd[1], x1 = x0 + (m2 - 1) * dd[0], y1 = y0 + (m2 - 1) * dd[1];
      if (x0 < 0 || x1 < 0 || x0 >= n || x1 >= n || y0 < 0 || y1 < 0 || y0 >= n || y1 >= n) continue;
      let mn = 1e9; for (let q = 0, p = s0; q < m2; q++, p += o) { const u = src[p]; if (u < mn) { mn = u; if (mn <= op) break; } }
      if (mn > op) op = mn;
    }
  }
  return op < -1e8 ? 0 : Math.max(0, v - op - .3 > 0 ? v - op : 0);
}

/* flat rock faces that meet in sharp aretes: the steep ground is drawn toward two continuous triangle nets (160 m and 55 m) whose corners sit on the
   real ridges and gullies (the point near each corner with the strongest curvature), split along the diagonal that fits the ground best. No steps, no needles. */
function net(f, n, S, R) {
  const q = Math.ceil((n - 1) / S) + 1, vx = new Int32Array(q * q), vy = new Int32Array(q * q), out = Float32Array.from(f), e = Math.max(2, S >> 3);
  for (let b = 0; b < q; b++) for (let a = 0; a < q; a++) {
    const x0 = Math.min(n - 1, a * S), y0 = Math.min(n - 1, b * S); let bx = x0, by = y0, bv = -1;
    if (a && b && a < q - 2 && b < q - 2) for (let y = y0 - R; y <= y0 + R; y += 2) for (let x = x0 - R; x <= x0 + R; x += 2) {
      if (x < e || y < e || x >= n - e || y >= n - e) continue;
      const c = y * n + x, v = Math.abs(4 * f[c] - f[c - e] - f[c + e] - f[c - e * n] - f[c + e * n]);
      if (v > bv) { bv = v; bx = x; by = y; }
    }
    vx[b * q + a] = bx; vy[b * q + a] = by;
  }
  const tri = (A, B, C) => {
    const ax = vx[A], ay = vy[A], bx = vx[B], by = vy[B], cx = vx[C], cy = vy[C], D = (bx - ax) * (cy - ay) - (cx - ax) * (by - ay); if (D <= 0) return;
    const ha = f[ay * n + ax], hb = f[by * n + bx], hc = f[cy * n + cx];
    const x0 = Math.min(ax, bx, cx), x1 = Math.max(ax, bx, cx), y1 = Math.max(ay, by, cy), ux = (cy - ay) / D, uy = (ax - cx) / D, vX = (ay - by) / D, vY = (bx - ax) / D, E = -1e-9;
    for (let y = Math.min(ay, by, cy); y <= y1; y++) {
      let u = (x0 - ax) * ux + (y - ay) * uy, v = (x0 - ax) * vX + (y - ay) * vY, lo = 0, hi = x1 - x0, ok = 1;
      /* only the part of the row inside the triangle (one cell of slack each side, the exact test stays) */
      const cl = (p, q, e) => { if (q > 0) lo = Math.max(lo, Math.ceil((e - p) / q) - 1); else if (q < 0) hi = Math.min(hi, Math.floor((e - p) / q) + 1); else if (p < e - 1e-6) ok = 0; };
      cl(u, ux, E); cl(v, vX, E); cl(1 - E - u - v, -(ux + vX), 0); if (!ok || lo > hi) continue;
      u += ux * lo; v += vX * lo;
      for (let x = x0 + lo, o = y * n + x, xe = x0 + hi; x <= xe; x++, o++, u += ux, v += vX) if (u >= E && v >= E && u + v <= 1 - E) out[o] = ha + u * (hb - ha) + v * (hc - ha);
    }
  };
  const miss = (A, B) => { let m = 0; for (let k = 1; k < 4; k++) { const t = k / 4, x = Math.round(vx[A] + t * (vx[B] - vx[A])), y = Math.round(vy[A] + t * (vy[B] - vy[A])); m += Math.abs(f[y * n + x] - f[vy[A] * n + vx[A]] * (1 - t) - f[vy[B] * n + vx[B]] * t); } return m; };
  for (let b = 0; b < q - 1; b++) for (let a = 0; a < q - 1; a++) {
    const A = b * q + a, B = A + 1, C = A + q, D = C + 1;
    if (miss(A, D) < miss(B, C)) { tri(A, B, D); tri(A, D, C); } else { tri(A, B, C); tri(B, D, C); }
  }
  return out;
}
function facets(f, w, n, s) {
  const big = net(f, n, 32, 7), small = net(f, n, 11, 2);
  /* w: distance to water only. With a slope mask (0 on a flat top) the old ground stands out of the net there as a spike */
  for (let j = 0; j < n; j++) for (let i0 = 0, k0 = vn(0, j / 60, s + 9); i0 < n; i0 += 8) {
    const k1 = vn((i0 + 8) / 60, j / 60, s + 9), e = Math.min(n, i0 + 8);
    for (let i = i0; i < e; i++) {
      const c = j * n + i; if (!w[c]) continue;
      const k = .2 + .4 * (k0 + (k1 - k0) * (i - i0) / 8);
      f[c] += w[c] * (big[c] * k + small[c] * (.72 - k) - f[c] * .72);
    }
    k0 = k1;
  }
  /* a crease one cell wide is sharper than the chunk triangles can follow: round it off by a few dm */
  big.set(f);
  for (let j = 1; j < n - 1; j++) for (let c = j * n + 1, e = c + n - 2; c < e; c++) if (w[c]) f[c] += .15 * w[c] * (big[c - 1] + big[c + 1] + big[c - n] + big[c + n] - 4 * big[c]);
}

/* Face relief on steep ground: chutes that follow the fall line with sharp buttresses between them. One 256 x 256 tile (6 m a pixel) holds ridged noise
   stretched along the chute direction at three widths (about 25, 50 and 100 m) with irregular lengths. Each cell reads it in a frame turned to the local fall
   line, taken from the 20 m lattice and snapped to 24 directions; two neighbouring directions are cross-faded. */
let tile = null, tileG = null; const CK0 = globalThis.CK0 ?? 2, CK1 = globalThis.CK1 ?? 9;
const hs = (a, b, c) => { let x = Math.imul(a, 374761393) ^ Math.imul(b, 668265263) ^ Math.imul(c, 1274126177); x = Math.imul(x ^ x >>> 13, 1103515245); return ((x ^ x >>> 16) >>> 0) / 4294967296; };
/* pn over the whole tile: the lattice hashed once (one period), one weight per column and row */
const pnGrid = (px, py, c) => {
  const L = Float64Array.from({ length: px * py }, (_, k) => hs(k % px, k / px | 0, c)), T = new Float64Array(65536);
  for (let y = 0; y < 256; y++) for (let x = 0, v = y * py / 256, j = Math.floor(v), b = v - j, q = b * b * (3 - 2 * b), r0 = j % py * px, r1 = (j + 1) % py * px; x < 256; x++) { const u = x * px / 256, i = Math.floor(u), a = u - i, s = a * a * (3 - 2 * a), i0 = i % px, i1 = (i + 1) % px; T[y * 256 + x] = (L[r0 + i0] * (1 - s) + L[r0 + i1] * s) * (1 - q) + (L[r1 + i0] * (1 - s) + L[r1 + i1] * s) * q; }
  return T;
};
const mkTile = () => {
  const T = new Float32Array(256 * 256), B = [[30, 4, 1, 1], [14, 3, 2, .9], [44, 7, 3, .5]].map(([px, py, k, a]) => [pnGrid(px, py, k * 7), pnGrid(px >> 3 || 1, 2, k * 7 + 3), a]);
  for (let y = 0; y < 256; y++) for (let x = 0; x < 256; x++) {
    let m = 0;
    for (const [A, C, a] of B) {
      const r = 1 - Math.abs(2 * A[y * 256 + x] - 1), th = .5 + .3 * C[y * 256 + x];
      m = Math.max(m, a * sstep(th, th + .22, r));
    }
    T[y * 256 + x] = m;
  }
  return T;
};
const mkTileG = () => {
  const T = new Float32Array(256 * 256), B = [[6, 2, 1, 1], [10, 3, 2, .6]].map(([px, py, k, a]) => [pnGrid(px, py, k * 11), a]);
  for (let y = 0; y < 256; y++) for (let x = 0; x < 256; x++) {
    let m = 0;
    for (const [A, a] of B) m = Math.max(m, a * sstep(.62, .95, 1 - Math.abs(2 * A[y * 256 + x] - 1)));
    T[y * 256 + x] = m;
  }
  return T;
};
function faces(f, w, n, s, mtnH) {
  tile ||= mkTile(); tileG ||= mkTileG();
  const S = 24, G = 4, SX = new Float32Array((((n - 1) / 4 | 0) + 1) ** 2), g = ((n - 1) / G | 0) + 1, md = new Float32Array(g * g), mg = new Float32Array(g * g), ma = new Float32Array(g * g), L = new Float32Array(g * g), cs = [], sn = [];
  for (let k = 0; k < S; k++) { cs.push(Math.cos(k * 2 * Math.PI / S)); sn.push(Math.sin(k * 2 * Math.PI / S)); }
  const lat = () => { for (let b = 0; b < g; b++) for (let a = 0; a < g; a++) L[b * g + a] = f[Math.min(n - 1, b * G) * n + Math.min(n - 1, a * G)]; };
  lat();
  for (let b = 2; b < g - 2; b++) for (let a = 2; a < g - 2; a++) {
    const o = b * g + a, c = (b * G) * n + a * G, h = L[o];
    if (!w[c] || h < 200) continue;
    const gx = (L[o + 1] - L[o - 1]) / (2 * G * FCELL), gz = (L[o + g] - L[o - g]) / (2 * G * FCELL), sl = Math.hypot(gx, gz), X = a * G * FCELL, Z = b * G * FCELL;
    const sx = L[o + 2] + L[o + 1] - L[o - 1] - L[o - 2], sz = L[o + 2 * g] + L[o + g] - L[o - g] - L[o - 2 * g];
    SX[o] = Math.atan2(sz, sx) / (2 * Math.PI) * S;
    /* joints steer the chutes: two joint directions (75 degrees apart, turning slowly over kilometres); a chute within 45 degrees of one leans up to 30 degrees toward it */
    { const j1 = 12 * vn(X / 3200, Z / 3200, s + 97), d1 = ((SX[o] - j1) % 12 + 18) % 12 - 6, d2 = ((SX[o] - j1 - 5) % 12 + 18) % 12 - 6, dj = Math.abs(d1) < Math.abs(d2) ? d1 : d2; SX[o] -= .8 * Math.max(-2, Math.min(2, dj)) * HOLD[c]; }
    /* a crest is not carved into fins: where the ground is convex over 20 m the chutes fade out, so no row of teeth stands on the ridge line */
    const cv = (L[o - 1] + L[o + 1] + L[o - g] + L[o + g]) / 4 - h, crest = globalThis.CRESTK === 0 ? 1 : 1 - .65 * sstep(CK0, CK1, -cv) * HOLD[c];
    md[o] = w[c] * sstep(.3, .6, sl) * sstep(200, 380, h) * crest * ((1 - WALL[c]) * (3 + 5 * vn(X / 130, Z / 130, s + 92)) + WALL[c] * sstep(.1, .3, vn(X / 260, Z / 260, s + 91)) * (1 - HOLD[c] * (1 - sstep(.42, .56, vn(X / 210, Z / 210, s + 96)) * sstep(.3, .5, hs(Math.floor((h + .16 * X - .11 * Z) / 34), Math.floor((X * .8 + Z * .6) / 95), s + 98)))) * (48 + 30 * vn(X / 150, Z / 150, s + 92)));
    /* buttresses: wide gullies (one every 150-250 m, 20-60 m deep) that die out toward the summit */
    mg[o] = WALL[c] * crest * w[c] * sstep(.4, .65, sl) * sstep(350, 500, h) * (1 - .9 * sstep(.55, .95, h / mtnH)) * sstep(.05, .3, vn(X / 420, Z / 420, s + 93)) * (30 + 50 * vn(X / 300, Z / 300, s + 94));
  }
  const bil = (T, x, y) => { const xi = Math.floor(x), yi = Math.floor(y), fx = x - xi, fy = y - yi, o = (yi & 255) * 256 + (xi & 255), o1 = (xi + 1 & 255) - (xi & 255), o2 = ((yi + 1 & 255) - (yi & 255)) * 256; return (T[o] * (1 - fx) + T[o + o1] * fx) * (1 - fy) + (T[o + o2] * (1 - fx) + T[o + o2 + o1] * fx) * fy; };
  /* per 20 m block (4 x 4 cells): mask and fall-line angle blend bilinear from the block corners (a nearest read leaves 20 m steps wherever the depth or the direction changes: dark staircase lines);
     the angle is blended unwrapped around the first corner that has a mask, corners without one do not turn it */
  const BW = [0, 1, 2, 3].map(iy => [0, 1, 2, 3].map(ix => { const fx = sm3(ix / 4), fy = sm3(iy / 4); return [(1 - fx) * (1 - fy), fx * (1 - fy), (1 - fx) * fy, fx * fy]; }));
  /* the stripes bend: the across coordinate is shifted by a slow noise, so neighbouring chutes drift together, merge and part instead of running parallel */
  const WP = new Float32Array(g * g), gw1 = mkn(210, s + 701), gw2 = mkn(90, s + 702); for (let b = 0; b < g; b++) for (let a = 0; a < g; a++) WP[b * g + a] = 10 * (2 * nz(gw1, a * G, b * G) - 1 + .5 * (2 * nz(gw2, a * G, b * G) - 1));
  const carve = (T, A, cap) => {
    for (let b = 0; b < g - 1; b++) for (let a = 0; a < g - 1; a++) {
      const o = b * g + a, A0 = A[o], A1 = A[o + 1], A2 = A[o + g], A3 = A[o + g + 1]; if (!A0 && !A1 && !A2 && !A3) continue;
      const e = [o, o + 1, o + g, o + g + 1], m = [A0, A1, A2, A3], r0 = A0 ? 0 : A1 ? 1 : A2 ? 2 : 3, u0 = SX[e[r0]], dd = [0, 0, 0, 0];
      for (let k = 0; k < 4; k++) if (m[k] && k !== r0) { const d = SX[e[k]] - u0; dd[k] = d - S * Math.round(d / S); }
      for (let iy = 0; iy < 4; iy++) for (let ix = 0; ix < 4; ix++) {
        const i = a * 4 + ix, j = b * 4 + iy; if (!i || !j) continue; const W = BW[iy][ix], d = A0 * W[0] + A1 * W[1] + A2 * W[2] + A3 * W[3]; if (d <= 0) continue;
        const wp = WP[o] * W[0] + WP[o + 1] * W[1] + WP[o + g] * W[2] + WP[o + g + 1] * W[3], uu = u0 + dd[1] * W[1] + dd[2] * W[2] + dd[3] * W[3], kk = Math.floor(uu), k = (kk % S + S) % S, q = (k + 1) % S, w1 = 1 - (uu - kk), x = i * FCELL / 6, z = j * FCELL / 6;
        f[j * n + i] -= Math.min(cap, d * (w1 * bil(T, -x * sn[k] + z * cs[k] + wp, x * cs[k] + z * sn[k]) + (1 - w1) * bil(T, -x * sn[q] + z * cs[q] + wp, x * cs[q] + z * sn[q])));
      }
    }
  };
  carve(tileG, mg, 70);
  /* ledges: one bed direction per massif (dip 11 degrees), only on faces that look into it, never on round tops, in gullies or in patches that end after 100-400 m */
  lat();
  for (let b = 9; b < g - 9; b++) for (let a = 9; a < g - 9; a++) {
    const o = b * g + a, c = (b * G) * n + a * G, h = L[o]; ma[o] = 0;
    if (!w[c] || h < 300) continue;
    const gx = (L[o + 1] - L[o - 1]) / (2 * G * FCELL), gz = (L[o + g] - L[o - g]) / (2 * G * FCELL), sl = Math.hypot(gx, gz); if (sl < .55) continue;
    const ang = 6.2832 * vn(a * G * FCELL / 3000, b * G * FCELL / 3000, s + 511), asp = -(gx * Math.cos(ang) + gz * Math.sin(ang)) / sl;
    const c160 = (L[o - 8] + L[o + 8] + L[o - 8 * g] + L[o + 8 * g]) / 4 - h, c40 = (L[o - 2] + L[o + 2] + L[o - 2 * g] + L[o + 2 * g]) / 4 - h;
    ma[o] = w[c] * sstep(.55, .9, sl) * sstep(.15, .55, asp) * sstep(-30, -12, c160) * (1 - sstep(1, 3, c40)) * sstep(300, 420, h);
  }
  const gm = mkn(230, s + 501), th = 6.2832 * vn(3.3, 7.1, s + 504), cx = .2 * Math.cos(th), cz = .2 * Math.sin(th);
  for (let j = 2; j < n - 2; j++) for (let i = 2, c = j * n + 2; i < n - 2; i++, c++) {
    const a = i >> 2, b = j >> 2, o = b * g + a; if (!ma[o] && !ma[o + 1] && !ma[o + g] && !ma[o + g + 1]) continue;
    const fx = sm3((i & 3) / 4), fy = sm3((j & 3) / 4), m = (ma[o] * (1 - fx) + ma[o + 1] * fx) * (1 - fy) + (ma[o + g] * (1 - fx) + ma[o + g + 1] * fx) * fy; if (m < .02) continue;
    const pm = sstep(.38, .58, nz(gm, i, j)); if (!pm) continue;
    const h = f[c], u = (h + cx * i * FCELL + cz * j * FCELL) / 64, k = Math.floor(u), fr = u - k; if (hs(k, 3, s) < .4) continue;
    f[c] += m * pm * (10 + 35 * hs(k, 5, s)) * (sstep(.2 + .45 * hs(k, 7, s), .5 + .45 * hs(k, 7, s), fr) - fr);
  }
  carve(tile, md, 38);
}

/* Round tops at 80-300 m are cut to planes: a triangle net (320 m and 100 m) whose corners sit on the strongest curvature, and wherever the ground stands above it
   (the convex tops) it is lowered toward it, softly capped (30 m and 12 m). The planes meet at sharp edges and the chutes then bite into them. */
function domes(f, w, n, s) {
  for (const [S, R, cap] of [[64, 14, 40], [22, 4, 14]]) {
    const nt = net(f, n, S, R), c0 = S === 64 ? 1 : .8;
    for (let c = 0; c < n * n; c++) { const q = w[c]; if (!q) continue; const d = f[c] - nt[c]; if (d > 0) f[c] -= c0 * q * cap * Math.tanh(d / cap); }
  }
}

/* Couloirs: on faces steeper than about 45 degrees the drainage the 5 m stage already found (Rho8 flow, merging downhill) is cut into a chute 5-25 m deep, deeper where more
   water collects, so the chutes start thin under the crest and join as they go down. A slow noise switches whole stretches on and off (spacing 60-180 m, patches that end), the
   cut fades out where the slope eases at the foot, and the strips between are left standing as rock ribs. Nothing is radial: the paths are the flow lines. */

/* Big chutes follow the drainage: where much ground drains through one line of a steep wall, a broad chute is cut along it. The cut is made on the 20 m lattice (the deepest accumulation per
   block, blurred), so it is 60-150 m wide for the biggest lines (they branch upward like a tree, as the drainage does) and 40-60 m for the next size down, 8-45 m deep; small lines get none.
   Between them the wall stays whole (the small flutes of faces() are gated to part of the ground). */
function trunks(f, acc, w, n, s, mtnH) {
  const G = 4, g = ((n - 1) / G | 0) + 1, A = new Float32Array(g * g), D1 = new Float32Array(g * g), D2 = new Float32Array(g * g);
  for (let j = 0; j < n; j++) for (let c = j * n, i = 0; i < n; i++, c++) { const a = acc[c]; if (a > 60) { const o = (j >> 2) * g + (i >> 2); if (a > A[o]) A[o] = a; } }
  let any = false;
  for (let b = 3; b < g - 3; b++) for (let a = 3; a < g - 3; a++) {
    const o = b * g + a, v = A[o]; if (v <= 60) continue; const c = b * G * n + a * G, h = f[c]; if (h < 350 || !w[c]) continue;
    const gx = (f[c + 4] - f[c - 4]) / (8 * FCELL), gz = (f[c + 4 * n] - f[c - 4 * n]) / (8 * FCELL), sl = Math.sqrt(gx * gx + gz * gz), st = (sl < .6 ? 0 : sl > .95 ? 1 : sstep(.6, .95, sl)) * w[c] * HOLD[c] * WALL[c] * (1 - .8 * sstep(.8, .97, h / mtnH)); if (!st) continue;
    if (v > 450) D1[o] = Math.min(45, 2.2 * Math.sqrt(v)) * st; else D2[o] = Math.min(20, 1.7 * Math.sqrt(v)) * st; any = true;
  }
  if (!any) return;
  const lb = (X, r) => { let s0 = X; for (let p = 0; p < 4; p++) { const o = new Float32Array(g * g); for (let j = 0; j < g; j++) for (let i = 0; i < g; i++) { let sum = 0, m = 0; for (let d = -r; d <= r; d++) { const a = p & 1 ? i : Math.min(g - 1, Math.max(0, i + d)), b = p & 1 ? Math.min(g - 1, Math.max(0, j + d)) : j; sum += s0[b * g + a]; m++; } o[j * g + i] = sum / m; } s0 = o; } return s0; };
  const B1 = lb(D1, 3), B2 = lb(D2, 1);
  for (let j = 1; j < n - 1; j++) { const b = j >> 2, fy = sm3((j & 3) / 4); for (let c = j * n + 1, i = 1; i < n - 1; i++, c++) { const a = i >> 2, o = b * g + a; if (o + g + 1 >= g * g) continue; const q1 = B1[o] + B1[o + 1] + B1[o + g] + B1[o + g + 1], q2 = B2[o] + B2[o + 1] + B2[o + g] + B2[o + g + 1]; if (q1 + q2 < .05) continue; const fx = sm3((i & 3) / 4), k = [(1 - fx) * (1 - fy), fx * (1 - fy), (1 - fx) * fy, fx * fy]; const d1 = B1[o] * k[0] + B1[o + 1] * k[1] + B1[o + g] * k[2] + B1[o + g + 1] * k[3], d2 = B2[o] * k[0] + B2[o + 1] * k[1] + B2[o + g] * k[2] + B2[o + g + 1] * k[3]; f[c] -= Math.min(50, 3.2 * d1 + 2.4 * d2); } }
}
function couloirs(f, acc, w, n, s, mtnH) {
  const M = n * n, D = new Float32Array(M), g2 = mkn(70, s + 811), g3 = mkn(26, s + 812); let any = false;
  for (let j = 2; j < n - 2; j++) for (let i = 2, c = j * n + 2; i < n - 2; i++, c++) {
    const a = acc[c]; if (a < 3 || !w[c]) continue; const h = f[c]; if (h < 350) continue;
    const gx = f[c + 1] - f[c - 1], gz = f[c + n] - f[c - n], sl = Math.sqrt(gx * gx + gz * gz) / (2 * FCELL), st = sstep(.75, 1.05, sl); if (!st) continue;
    const on = sstep(.2, .45, nz(g2, i, j)); if (!on) continue;
    D[c] = Math.min(25, 3.2 * Math.sqrt(a)) * st * on * (.3 + .7 * WALL[c]) * (.55 + .9 * nz(g3, i, j)) * w[c] * (1 - .8 * sstep(.8, .97, h / mtnH)); any = true;
  }
  if (!any) return; const B = blur(D, 1);
  for (let c = 0; c < M; c++) if (B[c] > 0) f[c] -= Math.min(25, 4.5 * B[c]);
}

/* Rock detail at the 5 m grid, after the couloirs. Three things, each gated by noise so nothing is regular and nothing is radial:
   1. crests: along ridge lines (drainage area near zero, strongly convex at 15 m) the crest is cut into notches, small towers and steps of 2-12 m, spacing 15-80 m, stronger on the steep side and on hard rock,
      none on broad rounded ridges (they are not convex at 15 m);
   2. summits: the same cut is stronger above 80 % of the top height, so the tops are blocky and uneven instead of a cone tip;
   3. walls over 45 degrees: horizontal rock steps of 2-6 m (period 14-30 m in altitude, the hardness bands) that stop and start with noise, and a talus apron at 30-36 degrees where a wall meets a slope. */
function breakup(f, acc, w, n, s, mtnH) {
  const M = n * n, g1 = mkn(41, s + 901), g2 = mkn(17, s + 902), g3 = mkn(230, s + 903), g4 = mkn(33, s + 904), g5 = mkn(90, s + 905), g6 = mkn(24, s + 906), up = Float32Array.from(f), D = new Float32Array(M), wall = new Float32Array(M), ledm = new Float32Array(M), WLs = new Int32Array(M >> 1); let nw = 0;
  for (let j = 4; j < n - 4; j++) for (let i = 4, c = j * n + 4; i < n - 4; i++, c++) {
    const h = up[c]; if (h < 620 || !w[c]) continue;
    const gx = up[c + 1] - up[c - 1], gz = up[c + n] - up[c - n], g2s = gx * gx + gz * gz, sl = g2s > 0 ? Math.sqrt(g2s) / (2 * FCELL) : 0;
    /* crest */
    if (acc[c] <= 3 && (up[c + 3] + up[c - 3] + up[c + 3 * n] + up[c - 3 * n]) / 4 - h < -2.5) { const hard = .55 + .9 * nz(g3, i, j), steep = sstep(.7, 1.3, sl), top = sstep(.78, .95, h / mtnH), k3 = (up[c + 3] + up[c - 3] + up[c + 3 * n] + up[c - 3 * n]) / 4 - h, cr = sstep(2.5, 8, -k3); if (cr > 0) {
      const v = .65 * nz(g1, i, j) + .35 * nz(g2, i, j), q = sstep(.3, .36, v) + sstep(.62, .68, v) - .75, A = Math.min(12, (3 + 9 * nz(g5, i, j)) * hard * (.6 + .8 * steep) * (1 + .5 * top));
      let mx = h; for (let b = -12; b <= 12; b += 6) for (let a = -12; a <= 12; a += 6) { const v = up[c + b * n + a]; if (v > mx) mx = v; }
      const keep = sstep(0, 14, mx - h); /* the highest points of a summit keep their height (and place): the cut grows with the drop below the local top */
      D[c] += cr * A * q * keep; } }
    /* wall steps and the apron mask */
    if (g2s > 64) wall[c] = sstep(.8, 1.05, sl);
    if (g2s > 25) { ledm[c] = sstep(.5, .85, sl); WLs[nw++] = c; }
  }
  /* (the ledges and steps of the flanks are made by rockify(): bedding in the texture's tilt) */
  /* apron: slopes of 22-45 degrees within about 60 m of a wall are filled toward the mean height of their 25 m neighbourhood (raise only: a concave 30-36 degree fan, no lowering of crests).
     "Near a wall" is read bilinear from the 20 m lattice of the wall mask, dilated by 3 cells. */
  const G = 4, g = ((n - 1) / G | 0) + 1, WL = new Float32Array(g * g), W2 = new Float32Array(g * g);
  for (let c = 0; c < M; c++) if (wall[c] > 0) { const o = ((c / n | 0) >> 2) * g + ((c % n) >> 2); if (wall[c] > WL[o]) WL[o] = wall[c]; }
  for (let p = 0; p < 3; p++) { for (let b = 1; b < g - 1; b++) for (let a = 1; a < g - 1; a++) { const o = b * g + a; W2[o] = Math.max(WL[o], WL[o - 1] * .8, WL[o + 1] * .8, WL[o - g] * .8, WL[o + g] * .8); } WL.set(W2); }
  for (let j = 4; j < n - 4; j++) for (let i = 4, c = j * n + 4; i < n - 4; i++, c++) {
    const h = up[c]; if (h < 620 || !w[c]) continue; const o = (j >> 2) * g + (i >> 2); if (WL[o] + WL[o + 1] + WL[o + g] + WL[o + g + 1] < .08) continue; const fx = (i & 3) / 4, fy = (j & 3) / 4, a = (WL[o] * (1 - fx) + WL[o + 1] * fx) * (1 - fy) + (WL[o + g] * (1 - fx) + WL[o + g + 1] * fx) * fy; if (a < .08) continue;
    const gx = up[c + 1] - up[c - 1], gz = up[c + n] - up[c - n], sl = Math.sqrt(gx * gx + gz * gz) / (2 * FCELL), ap = sstep(.08, .25, a) * sstep(.4, .55, sl) * (1 - sstep(.8, .95, sl)); if (!ap) continue;
    let sm = 0; for (let b = -4; b <= 4; b += 2) for (let a2 = -4; a2 <= 4; a2 += 2) sm += up[c + b * n + a2]; sm /= 25; if (sm > h) D[c] += .7 * ap * (sm - h);
  }
  for (let c = 0; c < M; c++) if (D[c]) f[c] += D[c];
}

/* The largest walls (steeper than about 50 degrees over more than 150 m of height, found on the 20 m grid as connected steep areas with that relief) get large rock structure in the 5 m grid:
   - two joint sets per massif, 60-90 degrees apart, whose direction turns slowly (noise over 1.2-1.8 km), cut the wall into blocks 28-78 m wide (the block coordinate is a rotated, warped lattice, so
     no joint line is straight for more than one block and corners look like broken rock, not waves);
   - every block sits 0-30 m in or (a few) out of the wall, with the step between neighbours rounded over about 2.5 m: dihedrals, corners, detached pillars; one block in eight along its first joint is a chimney
     10-25 m deeper and a few metres wide;
   - tilted ledges: bedding at about 15 degrees to the horizontal (its tilt follows the second joint set), 22-52 m apart in height, broken by noise so each ledge is a patch, not a line round the wall;
   - heights near the local top are left alone (the cut fades in over 10-55 m below the local summit), so peaks keep their height.
   A horizontal shift of d metres of a wall of slope s is a height change of d * s. */
const BWC = globalThis.BWC ?? .9, BC0 = globalThis.BC0 ?? 2, BC1 = globalThis.BC1 ?? 10;
function bigWalls(f, h, w, n, s) {
  const N20 = N, M20 = N * N, st = new Uint8Array(M20), lab = new Int32Array(M20), BW = new Float32Array(M20), LT = new Float32Array(M20), TMP = new Float32Array(M20), SL = new Float32Array(M20);
  for (let j = 1; j < N20 - 1; j++) for (let i = 1; i < N20 - 1; i++) { const c = j * N20 + i, gx = (h[c + 1] - h[c - 1]) / 40, gz = (h[c + N20] - h[c - N20]) / 40; const g2 = gx * gx + gz * gz; SL[c] = Math.min(2.2, Math.max(1, Math.sqrt(g2))); if (g2 > 1) st[c] = 1; } /* 45 degrees on the smoothed 20 m grid */
  const q = new Int32Array(M20); let any = false;
  for (let c0 = 0; c0 < M20; c0++) {
    if (!st[c0] || lab[c0]) continue; let qh = 0, qt = 0, mn = 1e9, mx = -1e9; q[qt++] = c0; lab[c0] = 1;
    while (qh < qt) { const c = q[qh++], i = c % N20, j = c / N20 | 0; if (h[c] < mn) mn = h[c]; if (h[c] > mx) mx = h[c];
      for (let d = 0; d < 8; d++) { const a = i + (d === 0 || d === 4 || d === 5 ? 1 : d === 1 || d === 6 || d === 7 ? -1 : 0), b = j + (d === 2 || d === 4 || d === 6 ? 1 : d === 3 || d === 5 || d === 7 ? -1 : 0); if (a < 1 || b < 1 || a >= N20 - 1 || b >= N20 - 1) continue; const k = b * N20 + a; if (st[k] && !lab[k]) { lab[k] = 1; q[qt++] = k; } } }
    if (mx - mn > 150 && qt > 25) { for (let k = 0; k < qt; k++) BW[q[k]] = 1; any = true; }
  }
  if (!any) return;
  /* soft edge: one blur of the 20 m mask, and the local top (max over +-6 lattice cells = 120 m, two 1-D passes) */
  for (let j = 1; j < N20 - 1; j++) for (let i = 1; i < N20 - 1; i++) { const c = j * N20 + i; TMP[c] = (BW[c - 1] + 2 * BW[c] + BW[c + 1]) / 4; } for (let j = 1; j < N20 - 1; j++) for (let i = 1; i < N20 - 1; i++) { const c = j * N20 + i; BW[c] = (TMP[c - N20] + 2 * TMP[c] + TMP[c + N20]) / 4; }
  for (let j = 0; j < N20; j++) for (let i = 0; i < N20; i++) { let m = 0; for (let a = Math.max(0, i - 6); a <= Math.min(N20 - 1, i + 6); a++) m = Math.max(m, h[j * N20 + a]); TMP[j * N20 + i] = m; }
  for (let j = 0; j < N20; j++) for (let i = 0; i < N20; i++) { let m = 0; for (let b = Math.max(0, j - 6); b <= Math.min(N20 - 1, j + 6); b++) m = Math.max(m, TMP[b * N20 + i]); LT[j * N20 + i] = m; }
  const gD = mkn(70, s + 934), gF = mkn(140, s + 936), gG = mkn(45, s + 937), gH = mkn(900, s + 938), up = Float32Array.from(f), D = new Float32Array(n * n);
  const bil = (A, o, fx, fy) => (A[o] * (1 - fx) + A[o + 1] * fx) * (1 - fy) + (A[o + N20] * (1 - fx) + A[o + N20 + 1] * fx) * fy;
  /* per block: offset, chimney flag and bedding gate from a small direct-mapped cache (the same block is asked for by hundreds of cells) */
  const CK = new Int32Array(8192 * 2).fill(1 << 30), CV = new Float32Array(8192 * 4), blk = (ia, ib, k) => { const h = (Math.imul(ia, 73856093) ^ Math.imul(ib, 19349663) ^ k * 83492791) >>> 0 & 8191; if (CK[h * 2] !== ia || CK[h * 2 + 1] !== ib + k * 100003) { CK[h * 2] = ia; CK[h * 2 + 1] = ib + k * 100003; const u = hs(ia, ib, s + 940), v = hs(ia, ib, s + 941); CV[h * 4] = u < .55 ? 3 + 7 * v : u < .85 ? 9 + 9 * v : u < .95 ? 16 + 14 * v : -2 - 4 * v; CV[h * 4 + 1] = hs(ia, ib, s + 942 + k) < .125 ? 10 + 15 * hs(ia, ib, s + 943) : 0; CV[h * 4 + 2] = hs(ia, ib, s + 944); } return h * 4; };
  const DT = [0, 1, 2, 3].map(k => { const th1 = 6.2832 * hs(k, 0, s + 950), th2 = th1 + 1.05 + .52 * hs(k, 1, s + 950); return { c1: Math.cos(th1), s1: Math.sin(th1), c2: Math.cos(th2), s2: Math.sin(th2), S1: 30 + 45 * hs(k, 2, s + 950), S2: 30 + 45 * hs(k, 3, s + 950) }; }); /* metres in (positive) or out (negative) */
  /* four joint domains (the massifs): each has its own pair of joint directions 60-90 degrees apart and its own block widths; where two domains meet the offsets cross-fade, so there is no straight domain line */
  let X = 0, Z = 0, WA = 0, WB = 0; const RA = { off: 0, g: 0, q: DT[0] }, RB = { off: 0, g: 0, q: DT[0] }, dom = (k, R) => { const q = DT[k], a = (X * q.c1 + Z * q.s1 + WA) / q.S1, b = (X * q.c2 + Z * q.s2 + WB) / q.S2, ia = Math.floor(a), ib = Math.floor(b), fa = a - ia, fb = b - ib, da = Math.min(fa, 1 - fa) * q.S1, db = Math.min(fb, 1 - fb) * q.S2;
      const B0 = blk(ia, ib, k), o0 = CV[B0], ea = .5 * (1 - sstep(0, 4.5, da)), eb = .5 * (1 - sstep(0, 4.5, db));
      let off = o0; if (ea > 0) off += ea * (CV[blk(fa < .5 ? ia - 1 : ia + 1, ib, k)] - o0); if (eb > 0) off += eb * (CV[blk(ia, fb < .5 ? ib - 1 : ib + 1, k)] - o0);
      if (CV[B0 + 1] > 0) off += CV[B0 + 1] * (1 - sstep(0, 3.5, da));
      R.off = off; R.g = CV[B0 + 2]; R.q = q; };
  for (let j = 6; j < n - 6; j++) for (let i = 6, c = j * n + 6; i < n - 6; i++, c++) {
    const o4 = (j >> 2) * N20 + (i >> 2); if (!(BW[o4] || BW[o4 + 1] || BW[o4 + N20] || BW[o4 + N20 + 1])) continue; const la = Math.min(N20 - 2, i >> 2), lb = Math.min(N20 - 2, j >> 2), lo = lb * N20 + la, lfx = i / 4 - la, lfy = j / 4 - lb, bw = bil(BW, lo, lfx, lfy); if (bw < .05) continue; const hc = up[c]; if (hc < 380 || !w[c]) continue;
    const gx = up[c + 1] - up[c - 1], gz = up[c + n] - up[c - n], sl = Math.sqrt(gx * gx + gz * gz) / (2 * FCELL), m = sl > 1.05 ? bw * sstep(1.05, 1.35, sl) * sstep(380, 560, hc) : 0; if (m < .02) continue;
    /* blocks do not cut the crest line itself: where the ground is convex over 30 m (a ridge, not a face) the offsets fade out, so the block lattice does not leave a row of teeth along an arete */
    const keep = sstep(16, 60, bil(LT, lo, lfx, lfy) - hc) * (1 - BWC * HOLD[c] * sstep(BC0, BC1, hc - (up[c - 6] + up[c + 6] + up[c - 6 * n] + up[c + 6 * n]) * .25)); if (keep <= 0) continue;
    const x = i * FCELL, z = j * FCELL, nD = nz(gD, i, j), nG = nz(gG, i, j), wa = 44 * (nD - .5), wb = 44 * (nG - .5);
    X = x; Z = z; WA = wa; WB = wb; const dv = nz(gH, i, j) * 4, k0 = Math.min(3, Math.floor(dv)), fq = dv - k0;

    dom(k0, RA); const R = RA; const wn1 = sstep(.8, 1, fq), wn0 = 1 - sstep(.2, 0, fq), kk = fq > .5 ? Math.min(3, k0 + 1) : Math.max(0, k0 - 1), wo = fq > .5 ? wn1 : 1 - wn0;
    if (wo > 0 && kk !== k0) { dom(kk, RB); R.off += wo * (RB.off - R.off); }
    const off = R.off, c2 = R.q.c2, s2 = R.q.s2;
    /* tilted, broken ledges */
    const gate = sstep(.42, .58, nG * .7 + .3 * R.g); let led = 0; if (gate > 0) { const P = 22 + 30 * nz(gF, i, j), u = (hc + .27 * (x * c2 + z * s2)) / P + .6 * nD, fr = u - Math.floor(u); led = 4.5 * gate * (sstep(.55, .88, fr) - fr); }
    D[c] = Math.min(4, Math.max(-32, led - off * bil(SL, lo, lfx, lfy))) * m * keep;
  }
  for (let c = 0; c < n * n; c++) if (D[c]) f[c] += D[c];
}


