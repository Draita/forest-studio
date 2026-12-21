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
/* box blur of radius r cells, two passes (running sums; the vertical pass keeps one sum per column and walks row by row, several times faster than walking columns) */
export const blur = (a, r) => {
  const n = NF, L = n - 1, k = 1 / (2 * r + 1), q = new Float64Array(n); let s = a;
  for (let p = 0; p < 4; p++) {
    const o = new Float32Array(n * n);
    if (p & 1) {
      q.fill(0);
      for (let d = -r; d <= r; d++) { const b = Math.max(0, d) * n; for (let i = 0; i < n; i++) q[i] += s[b + i]; }
      for (let j = 0; j < n; j++) { const b = j * n, u = Math.min(L, j + r + 1) * n, v = Math.max(0, j - r) * n; for (let i = 0; i < n; i++) { o[b + i] = q[i] * k; q[i] += s[u + i] - s[v + i]; } }
    } else for (let j = 0; j < n; j++) {
      const b = j * n; let t = 0; for (let d = -r; d <= r; d++) t += s[b + Math.max(0, d)];
      for (let i = 0; i < n; i++) { o[b + i] = t * k; t += s[b + Math.min(L, i + r + 1)] - s[b + Math.max(0, i - r)]; }
    }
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
  const n = NF, M = n * n, up = upsample(h), f = Float32Array.from(up), recv = new Int32Array(M), order = new Int32Array(M), deg = new Uint8Array(M), w = new Float32Array(M), wn = new Float32Array(M), Fm = new Float32Array(M);
  const K = 6, rounds = 2, its = 4, TAL = 1.25, NB = [1, n, n + 1, n - 1], ND = [1, 1, 1.414, 1.414].map(v => v * FCELL);
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    const c = j * n + i, a = Math.min(N - 1, Math.round(i / FR)), b = Math.min(N - 1, Math.round(j / FR)), q = b * N + a;
    w[c] = lakeId[q] >= 0 ? 0 : sstep(15, 70, water[q]);
    if (!w[c] || !i || !j || i === n - 1 || j === n - 1) { w[c] = 0; continue; }
    wn[c] = lakeId[q] >= 0 ? 0 : sstep(60, 160, water[q]); /* the net keeps off the river banks */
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
  warp(f, wn, n, s);
  facets(f, wn, n, s);
  crest(f, wn, n, s);
  for (let c = 0; c < M; c++) f[c] = Math.min(f[c], mtnH);
  return f;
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
      let u = (x0 - ax) * ux + (y - ay) * uy, v = (x0 - ax) * vX + (y - ay) * vY;
      for (let x = x0, o = y * n + x0; x <= x1; x++, o++, u += ux, v += vX) if (u >= E && v >= E && u + v <= 1 - E) out[o] = ha + u * (hb - ha) + v * (hc - ha);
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

/* spurs of different width, spacing and lean: the ground is read from a point moved by a smooth field (350 m and 140 m waves), which widens some spurs, pinches others and tips their crests to one side. Fades out toward water and on low ground. */
function warp(f, w, n, s) {
  const G = 8, g = Math.ceil((n - 1) / G) + 1, dx = new Float32Array(g * g), dz = new Float32Array(g * g), src = Float32Array.from(f);
  for (let b = 0; b < g; b++) for (let a = 0; a < g; a++) {
    const x = a * G * FCELL, z = b * G * FCELL, c = Math.min(n - 1, b * G) * n + Math.min(n - 1, a * G);
    const m = w[c] * sstep(450, 700, src[c]);
    dx[b * g + a] = m * (120 * (vn(x / 380, z / 380, s + 71) - .5) + 40 * (vn(x / 140, z / 140, s + 72) - .5)) / FCELL;
    dz[b * g + a] = m * (120 * (vn(x / 380, z / 380, s + 73) - .5) + 40 * (vn(x / 140, z / 140, s + 74) - .5)) / FCELL;
  }
  for (let j = 1; j < n - 1; j++) for (let i = 1; i < n - 1; i++) {
    const a = Math.min(g - 2, i / G | 0), b = Math.min(g - 2, j / G | 0), u = i / G - a, v = j / G - b, o = b * g + a;
    const X = (dx[o] * (1 - u) + dx[o + 1] * u) * (1 - v) + (dx[o + g] * (1 - u) + dx[o + g + 1] * u) * v;
    if (!X && !dz[o] && !dz[o + 1] && !dz[o + g] && !dz[o + g + 1]) continue;
    const Z = (dz[o] * (1 - u) + dz[o + 1] * u) * (1 - v) + (dz[o + g] * (1 - u) + dz[o + g + 1] * u) * v;
    const x = Math.max(0, Math.min(n - 1.001, i + X)), y = Math.max(0, Math.min(n - 1.001, j + Z)), xi = x | 0, yi = y | 0, fx = x - xi, fy = y - yi, q = yi * n + xi;
    const vv = (src[q] * (1 - fx) + src[q + 1] * fx) * (1 - fy) + (src[q + n] * (1 - fx) + src[q + n + 1] * fx) * fy, o2 = j * n + i;
    f[o2] = src[o2] + 24 * Math.tanh((vv - src[o2]) / 24); /* never more than 24 m from the unwarped ground */
  }
}
/* horns with a steeper side and uneven notches. The height is compared with its 140 m mean (box blur on a 20 m grid, interpolated back): where it stands above it a third of the excess is added, tilted toward one side, and where a wide, irregular noise is high the crest is cut down in a notch.
   Between notches the ridge stays quiet for a long stretch. */
function crest(f, w, n, s) {
  const m = (n - 1) / FR + 1, a = new Float32Array(m * m), t = new Float32Array(m * m), R = 3, ne = new Float32Array(m * m * 3);
  for (let j = 0; j < m; j++) for (let i = 0; i < m; i++) { const o = (j * m + i) * 3, x = i * FR, y = j * FR; ne[o] = vn(x / 40, y / 40, s + 81); ne[o + 1] = vn(x / 17, y / 17, s + 83); ne[o + 2] = vn(x / 55, y / 55, s + 84); }
  for (let j = 0; j < m; j++) for (let i = 0; i < m; i++) a[j * m + i] = f[j * FR * n + i * FR];
  for (let p = 0; p < 2; p++) {
    for (let j = 0; j < m; j++) for (let i = 0; i < m; i++) { let u = 0; for (let d = -R; d <= R; d++) u += a[j * m + Math.max(0, Math.min(m - 1, i + d))]; t[j * m + i] = u / (2 * R + 1); }
    for (let j = 0; j < m; j++) for (let i = 0; i < m; i++) { let u = 0; for (let d = -R; d <= R; d++) u += t[Math.max(0, Math.min(m - 1, j + d)) * m + i]; a[j * m + i] = u / (2 * R + 1); }
  }
  for (let j = 1; j < n - 1; j++) for (let i = 1; i < n - 1; i++) {
    const c = j * n + i, q = w[c] * sstep(450, 700, f[c]); if (!q) continue;
    const x = i / FR, y = j / FR, xi = Math.min(m - 2, x | 0), yi = Math.min(m - 2, y | 0), fx = x - xi, fy = y - yi, o = yi * m + xi;
    const d = f[c] - ((a[o] * (1 - fx) + a[o + 1] * fx) * (1 - fy) + (a[o + m] * (1 - fx) + a[o + m + 1] * fx) * fy);
    if (d <= 0) continue;
    const k = (o + m) * 3, h = (o + 1) * 3, l = (o + m + 1) * 3, o3 = o * 3, z = (u) => (ne[o3 + u] * (1 - fx) + ne[h + u] * fx) * (1 - fy) + (ne[k + u] * (1 - fx) + ne[l + u] * fx) * fy, e = z(0), nt = sstep(.62, .8, z(1)) * sstep(.45, .6, e);
    f[c] += q * d * (.34 * (.5 + e) - 1.1 * nt) * (1 + .5 * (z(2) - .5));
  }
}
