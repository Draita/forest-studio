/* Fine height grid: the 20 m macro grid refined to FCELL by a second erosion pass (own code, same implicit stream-power solver as erode.js). The coarse grid stays the source for rivers, lakes,
   flow and masks; this one only adds the 30-150 m relief it cannot hold (rills, spurs, couloirs), so it is what the sampler, the chunk meshes and the slope texture read.
   Each round: route the flow over the refined ground, cut every cell into its receiver, cap the talus, then put the ~100 m mean back to the coarse height, so landforms, peaks and
   floors keep their place and only the detail stays. Nothing changes on or beside water. Deterministic per seed. */
import { sstep } from '../lib/util.js';
import { accum, vn } from './height.js';
/* literals, not height.js N / CELL: the two modules import each other, and those are not initialised yet when this one is evaluated first */
const N = 501, CELL = 20;
export const FR = 4, NF = (N - 1) * FR + 1, FCELL = CELL / FR;
const cr = (a, b, c, d, t) => b + .5 * t * (c - a + t * (2 * a - 5 * b + 4 * c - d + t * (3 * (b - c) + d - a)));

/* bicubic (Catmull-Rom) upsample, separable */
const upsample = h => {
  const t = new Float32Array(N * NF), o = new Float32Array(NF * NF), ix = (i, m) => Math.min(m - 1, Math.max(0, i));
  for (let j = 0; j < N; j++) for (let i = 0; i < NF; i++) { const a = i / FR | 0, f = i / FR - a, r = j * N; t[j * NF + i] = f ? cr(h[r + ix(a - 1, N)], h[r + a], h[r + ix(a + 1, N)], h[r + ix(a + 2, N)], f) : h[r + a]; }
  for (let j = 0; j < NF; j++) { const a = j / FR | 0, f = j / FR - a, r0 = ix(a - 1, N) * NF, r1 = a * NF, r2 = ix(a + 1, N) * NF, r3 = ix(a + 2, N) * NF; for (let i = 0; i < NF; i++) o[j * NF + i] = f ? cr(t[r0 + i], t[r1 + i], t[r2 + i], t[r3 + i], f) : t[r1 + i]; }
  return o;
};
/* box blur of radius r cells, two passes (running sums) */
export const blur = (a, r) => {
  const n = NF; let s = a;
  for (let p = 0; p < 4; p++) {
    const o = new Float32Array(n * n), st = p & 1 ? n : 1, ln = p & 1 ? 1 : n;
    for (let l = 0; l < n; l++) { const b = l * ln, at = i => s[b + Math.min(n - 1, Math.max(0, i)) * st]; let q = 0; for (let d = -r; d <= r; d++) q += at(d); for (let i = 0; i < n; i++) { o[b + i * st] = q / (2 * r + 1); q += at(i + r + 1) - at(i - r); } }
    s = o;
  }
  return s;
};

/* Flow routing without a flood: a few sweeps lift the small pits the noise makes, then every cell gets its receiver by the stochastic D8 rule (Rho8, Fairfield & Leymarie 1991: a diagonal's
   drop is divided by 2 - random instead of sqrt 2, so a plain face drains along its true fall line on average and not in 45 degree stripes). A pit that is left is a local base level (-1).
   order is receivers-first, built by walking each chain down from its springs, so neighbours in the order are neighbours in memory */
const route = (f, recv, order, deg, n, s) => {
  const D = [1, -1, n, -n, n + 1, n - 1, -n + 1, -n - 1], M = n * n; recv.fill(-1); deg.fill(0);
  for (let p = 0; p < 3; p++) for (let j = 1; j < n - 1; j++) for (let c = j * n + 1, e = c + n - 2; c < e; c++) { const h = f[c]; if (f[c + 1] < h || f[c - 1] < h || f[c + n] < h || f[c - n] < h) continue; let m = Infinity; for (let k = 0; k < 8; k++) m = Math.min(m, f[c + D[k]]); if (m >= h) f[c] = m + .01; }
  for (let j = 1; j < n - 1; j++) for (let i = 1; i < n - 1; i++) {
    const c = j * n + i, h = f[c]; let r = Math.imul(i, 374761393) ^ Math.imul(j, 668265263) ^ Math.imul(s, 1274126177), b = 0, bq = -1;
    r = Math.imul(r ^ r >>> 13, 1103515245); const dg = 1 / (2 - ((r ^ r >>> 16) >>> 0) / 4294967296);
    for (let k = 0; k < 8; k++) { const q = c + D[k], e = (h - f[q]) * (k < 4 ? 1 : dg); if (e > b) (b = e, bq = q); }
    recv[c] = bq; if (bq >= 0) deg[bq]++;
  }
  let o = M; for (let c = 0; c < M; c++) if (!deg[c]) { let q = c; do { deg[q] = 255; order[--o] = q; q = recv[q]; } while (q >= 0 && --deg[q] === 0); }
};

export function fineGrid({ h, water, lakeId, mtnH, s }) {
  const n = NF, M = n * n, up = upsample(h), f = Float32Array.from(up), recv = new Int32Array(M), order = new Int32Array(M), deg = new Uint8Array(M), w = new Float32Array(M), Fm = new Float32Array(M);
  const K = 6, rounds = 2, its = 4, TAL = 1.25, NB = [1, n, n + 1, n - 1], ND = [1, 1, 1.414, 1.414].map(v => v * FCELL);
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    const c = j * n + i, a = Math.min(N - 1, Math.round(i / FR)), b = Math.min(N - 1, Math.round(j / FR)), q = b * N + a;
    w[c] = lakeId[q] >= 0 ? 0 : sstep(15, 70, water[q]);
    if (!w[c] || !i || !j || i === n - 1 || j === n - 1) { w[c] = 0; continue; }
    const sl = Math.hypot(up[c + 1] - up[c - 1], up[c + n] - up[c - n]) / (2 * FCELL), x = i * FCELL, z = j * FCELL;
    w[c] *= sstep(.08, .35, sl);
    f[c] += w[c] * 43 * Math.min(1.2, sl) * (vn(x / 110, z / 110, s + 401) - .5 + .5 * (vn(x / 47, z / 47, s + 402) - .5) + .15 * (vn(x / 19, z / 19, s + 403) - .5));
  }
  const back = k => { const d = new Float32Array(M); for (let c = 0; c < M; c++) d[c] = up[c] - f[c]; const b = blur(d, 15); for (let c = 0; c < M; c++) if (w[c]) f[c] += k * w[c] * b[c]; };
  for (let r = 0; r < rounds; r++) {
    route(f, recv, order, deg, n, s + r); const acc = accum({ recv, order }, n);
    for (let c = 0; c < M; c++) { const q = recv[c]; Fm[c] = q < 0 ? 0 : w[c] * K * FCELL * Math.sqrt(Math.min(acc[c], 4000)) / 100 / (Math.abs(c - q) === 1 || Math.abs(c - q) === n ? FCELL : FCELL * 1.414); }
    for (let t = 0; t < its; t++) for (let k = 0; k < M; k++) { const c = order[k], q = recv[c]; if (q >= 0 && f[c] > f[q]) f[c] = (f[c] + Fm[c] * f[q]) / (1 + Fm[c]); }
    back(1);
    { const kd = .08, p = Float32Array.from(f); for (let c = n + 1; c < M - n - 1; c++) if (w[c]) f[c] += kd * w[c] * (p[c - 1] + p[c + 1] + p[c - n] + p[c + n] - 4 * p[c]); }
    for (let p = 0; p < 2; p++) for (let j = 1; j < n - 1; j++) for (let i = 1; i < n - 1; i++) { const c = j * n + i; if (!w[c]) continue; for (let k = 0; k < 4; k++) { const q = c + NB[k]; if (!w[q]) continue; const d = f[c] - f[q], e = Math.abs(d) - TAL * ND[k]; if (e > 0) { const g = Math.sign(d) * .25 * e; f[c] -= g; f[q] += g; } } }
  }
  facets(f, up, w, n, s);
  for (let c = 0; c < M; c++) f[c] = Math.min(f[c], mtnH);
  return f;
}

// Plane-cut faceting: planar rock faces meeting in sharp arêtes on high steep ground.
const hsh = (a, b, s) => { let x = Math.imul(a, 374761393) ^ Math.imul(b, 668265263) ^ Math.imul(s, 2147483647); x = Math.imul(x ^ (x >>> 13), 1274126177); return ((x ^ (x >>> 16)) >>> 0) / 4294967296; };
function facets(f, up, w, n, s) {
  const hs = blur(up, 16), M = n * n;
  for (const [S, NP, amp, D] of [[300, 4, 1, 280], [90, 3, .6, 90]]) {
    const q = Math.ceil(n * FCELL / S) + 2, cn = new Float32Array(q * q * NP * 4), cx = new Float32Array(q * q), cz = new Float32Array(q * q), ch = new Float32Array(q * q);
    for (let b = 0; b < q; b++) for (let a = 0; a < q; a++) {
      const o = b * q + a, x = (a - 1 + hsh(a, b, s + 1)) * S, z = (b - 1 + hsh(a, b, s + 2)) * S, i = Math.max(2, Math.min(n - 3, Math.round(x / FCELL))), j = Math.max(2, Math.min(n - 3, Math.round(z / FCELL))), c = j * n + i;
      cx[o] = x; cz[o] = z; ch[o] = hs[c];
      const gx = (hs[c + 2] - hs[c - 2]) / (4 * FCELL), gz = (hs[c + 2 * n] - hs[c - 2 * n]) / (4 * FCELL), sl = Math.hypot(gx, gz), az = Math.atan2(gz, gx);
      for (let k = 0; k < NP; k++) {
        const e = hsh(a * 7 + k, b, s + 3), r = az + (hsh(a, b * 7 + k, s + 4) - .5) * 2.6, sp = Math.max(1, Math.min(2.7, sl * (.8 + .6 * hsh(a + k, b + 5, s + 6)))) * amp + (1 - amp), d = e * 22 * amp, o4 = (o * NP + k) * 4;
        cn[o4] = Math.cos(r) * sp; cn[o4 + 1] = Math.sin(r) * sp; cn[o4 + 2] = d;
      }
    }
    for (let j = 1; j < n - 1; j++) for (let i = 1; i < n - 1; i++) {
      const c = j * n + i, hc = up[c];
      if (!w[c] || hc < 700 || j < 5 || i < 5 || i > n - 6 || j > n - 6) continue;
      const sl = Math.hypot(hs[c + 4] - hs[c - 4], hs[c + 4 * n] - hs[c - 4 * n]) / (8 * FCELL), m = w[c] * sstep(.25, .55, sl) * sstep(700, 1050, hc);
      if (m <= 0) continue;
      const x = i * FCELL + (vn(i / 40, j / 40, s + 9) - .5) * 60, z = j * FCELL + (vn(i / 40, j / 40, s + 10) - .5) * 60, a = Math.max(0, Math.min(q - 1, Math.floor(x / S) + 1)), b = Math.max(0, Math.min(q - 1, Math.floor(z / S) + 1)), o = b * q + a;
      let pm = 1e9;
      for (let k = 0; k < NP; k++) { const o4 = (o * NP + k) * 4, v = ch[o] + cn[o4 + 2] + cn[o4] * (x - cx[o]) + cn[o4 + 1] * (z - cz[o]); if (v < pm) pm = v; }
      const cut = f[c] - pm;
      if (cut > 0) f[c] -= m * Math.min(D, cut);
    }
  }
}
