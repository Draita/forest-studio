/* Macro relief by erosion (r10). Uplift U (ridge belts + peak bumps, low in the window valley) only decides WHERE rock rises; the SHAPE comes from the Braun & Willett 2013 implicit
   stream-power solver (own code: receivers first, h = (h + dt*U + F*h_r) / (1 + F), F = K*dt*A^m / dist) with explicit hillslope diffusion and a thermal talus cap that is steeper where uplift is
   high (rock faces). Depressions are priority-flooded every `RE` steps (Barnes 2014, mkFill in height.js). Glacial pass above the ELA: parabolic U-valleys along channels and cirque bowls at
   channel heads. All typed arrays, deterministic per seed. */
const NB = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, 1], [1, -1], [-1, -1]];
const sst = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
/* belts only (no radial bumps): massifs and saddles come from the low-frequency modulation; two trunk corridors (low uplift, wobbling lines border to border) become the through-valleys */
export function upliftField(n, CELL, HALF, s, hs, vn) {
  const M = n * n, U = new Float32Array(M), h0 = new Float32Array(M), nb = 7, belts = [], cor = [];
  for (let k = 0; k < nb; k++) { const a = hs(k, 7, s + 301) * Math.PI, cx = (hs(k, 8, s + 301) - .5) * 6000, cz = (hs(k, 9, s + 301) - .5) * 6000; belts.push({ co: Math.cos(a), si: Math.sin(a), cx, cz, w: 850 + 800 * hs(k, 10, s + 301), a: .7 + .5 * hs(k, 11, s + 301) }); }
  for (let k = 0; k < 2; k++) { const a = hs(k, 20, s + 305) * 6.283, d = 4800, A = [Math.cos(a) * d, Math.sin(a) * d], B = [-A[0] * (.8 + .2 * hs(k, 21, s + 305)), -A[1] * (.8 + .2 * hs(k, 21, s + 305))], L = Math.hypot(B[0] - A[0], B[1] - A[1]), pe = [-(B[1] - A[1]) / L, (B[0] - A[0]) / L], amp = 500 + 500 * hs(k, 22, s + 305), ph = hs(k, 23, s + 305) * 6.283, pts = []; for (let q = 0; q <= 160; q++) { const t = q / 160, w = amp * Math.sin(ph + t * 8) * Math.sin(Math.PI * t); pts.push([A[0] + (B[0] - A[0]) * t + pe[0] * w, A[1] + (B[1] - A[1]) * t + pe[1] * w, t]); } cor.push(pts); }
  const trunk = cor[0][80]; let bestD = 0;
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    const x = i * CELL - HALF, z = j * CELL - HALF; let u = .02;
    for (const b of belts) { const dx = x - b.cx, dz = z - b.cz, al = dx * b.co + dz * b.si, ac = -dx * b.si + dz * b.co, wob = ac + 700 * (vn(al / 1500, 3.1, s + 302) - .5) * 2; u = Math.max(u, b.a * Math.exp(-(wob * wob) / (2 * b.w * b.w)) * (.3 + .9 * sst(.25, .75, vn(al / 1100 + 9, ac / 1100, s + 303)))); }
    let dm = 1e9, tt = 0; for (const pts of cor) for (let q = 0; q <= 160; q += 2) { const P = pts[q], d = (x - P[0]) ** 2 + (z - P[1]) ** 2; if (d < dm) { dm = d; tt = P[2]; } }
    dm = Math.sqrt(dm); u *= 1 - .96 * Math.exp(-(dm * dm) / (2 * 520 * 520)); h0[j * n + i] = Math.min(60, .04 * dm) + 8 * (1 - tt) * Math.exp(-dm / 900);
    if (Math.abs(x) > HALF - 250 || Math.abs(z) > HALF - 250) u *= .3;
    U[j * n + i] = u;
  }
  return { U, h0, trunk: { x: trunk[0], z: trunk[1] }, cor };
}
/* peaks emerge from the eroded relief: the highest local maxima, >= 3000 m apart, keep the preset peak objects (type, dominance, R) */
export function findPeaks(h, n, CELL, HALF, peaks, mtnH) {
  const c = []; for (let j = 4; j < n - 4; j += 2) for (let i = 4; i < n - 4; i += 2) { const q = j * n + i, v = h[q]; if (v < .55 * mtnH) continue; let mx = true; for (let b = -4; b <= 4 && mx; b += 2) for (let a = -4; a <= 4; a += 2) if (h[q + b * n + a] > v) { mx = false; break; } if (mx) c.push([v, i, j]); }
  c.sort((a, b) => b[0] - a[0]); const pick = []; for (const q of c) { if (pick.length >= peaks.length) break; if (pick.every(p => Math.hypot(p[1] - q[1], p[2] - q[2]) * CELL >= 3000)) pick.push(q); }
  peaks.sort((a, b) => b.h - a.h); pick.forEach((q, k) => { const p = peaks[k]; p.x = q[1] * CELL - HALF; p.z = q[2] * CELL - HALF; p.h = q[0]; p.base = q[0] - 300; });
  peaks.length = Math.min(peaks.length, pick.length);
}
export function erode(o) {
  const { n, CELL, fill, accum, U, h0, mtnH, ero, s, hs, vn } = o, HALF = n * CELL / 2 - CELL / 2, M = n * n, h = new Float32Array(M), ND = [1, 1, 1, 1, 1.414, 1.414, 1.414, 1.414].map(v => v * CELL);
  const steps = 560, RE = 40, UM = 4.2 * (.7 + .6 * ero), K = 7, m = .45, kd = .02, tUp = .7, tRock = 1.45;
  for (let c = 0; c < M; c++) h[c] = h0[c] + (1.2 + 22 * sst(.25, .6, U[c])) * hs(c % n, c / n | 0, s + 310);
  const kh = new Float32Array(M); for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) { const x = i * CELL - HALF, z = j * CELL - HALF, bd = .5 + .5 * Math.sin((x * .8 + z * .6) / 620 + 3 * vn(x / 2500, z / 2500, s + 330)); kh[j * n + i] = .5 + .9 * sst(.3, .7, .6 * vn(x / 3000 + 4, z / 3000, s + 331) + .4 * bd); }
  const Fc = new Float32Array(M), dU = new Float32Array(M), tal = new Float32Array(M);
  for (let c = 0; c < M; c++) { dU[c] = U[c] * UM; tal[c] = tUp + (tRock - tUp) * Math.min(1, (kh[c] - .5) / .9) ** 1.3; }
  const thermal = (passes) => { for (let p = 0; p < passes; p++) for (let j = 1; j < n - 1; j++) for (let i = 1; i < n - 1; i++) { const c = j * n + i; for (let k = 0; k < 8; k++) { const q = c + NB[k][1] * n + NB[k][0], e = h[c] - h[q] - tal[c] * ND[k]; if (e > 0) { h[c] -= .25 * e; h[q] += .25 * e; } } } };
  let fl, acc;
  for (let it = 0; it < steps; it++) {
    if (it % RE === 0) {
      fl = fill(h, .001); acc = accum(fl, n); const f = fl.f, rec = fl.recv; for (let c = 0; c < M; c++) { h[c] = f[c]; const r = rec[c]; Fc[c] = r < 0 ? 0 : K / (.2 + kh[c]) * Math.pow(acc[c], m) / (Math.abs((c % n) - (r % n)) + Math.abs((c / n | 0) - (r / n | 0)) > 1 ? CELL * 1.414 : CELL); }
    }
    const { recv, order } = fl, ramp = Math.min(1, (it + 1) / 120);
    for (let k = 0; k < M; k++) { const c = order[k], r = recv[c]; if (r < 0) continue; const F = Fc[c], hc = h[c] + dU[c] * ramp; h[c] = hc > h[r] ? (hc + F * h[r]) / (1 + F) : hc; }
    if (it % 6 === 5) { const t = Float32Array.from(h); for (let j = 1; j < n - 1; j++) for (let i = 1; i < n - 1; i++) { const c = j * n + i; h[c] += kd * (t[c - 1] + t[c + 1] + t[c - n] + t[c + n] - 4 * t[c]); } thermal(1); }
  }
  thermal(6);
  /* rescale to the scene's altitude range */
  const srt = Float32Array.from(h).sort(); const mx = srt[M * .998 | 0]; const sc = (mtnH - 150) * .92 / Math.max(1, mx); globalThis.DBGS?.(sc); for (let c = 0; c < M; c++) h[c] = 150 + h[c] * sc;
  /* glacial: above the ELA, U-valleys (parabolic, width ~ sqrt(A)) around channels and cirque bowls at channel heads */
  const ela = 150 + .55 * mtnH; fl = fill(h, .001); acc = accum(fl, n);
  const D = new Float32Array(M).fill(1e9), B = new Float32Array(M), R = new Float32Array(M), W0 = new Float32Array(M), TH = 70, TT = 220;
  for (let c = 0; c < M; c++) { const a = acc[c]; if (a >= TT) { D[c] = 0; B[c] = h[c]; R[c] = Math.min(800, 70 + 22 * Math.sqrt(a)); W0[c] = 1; } else if (a >= TH && h[c] > ela - 120) { D[c] = 0; B[c] = h[c]; R[c] = Math.min(450, 60 + 14 * Math.sqrt(a)); W0[c] = Math.min(1, (h[c] - (ela - 120)) / 240); } }
  const rel = (c, q, w) => { if (D[q] + w < D[c]) { D[c] = D[q] + w; B[c] = B[q]; R[c] = R[q]; W0[c] = W0[q]; } };
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) { const c = j * n + i; if (i) rel(c, c - 1, 1); if (j) rel(c, c - n, 1); if (i && j) rel(c, c - n - 1, 1.41); if (j && i < n - 1) rel(c, c - n + 1, 1.41); }
  for (let j = n - 1; j >= 0; j--) for (let i = n - 1; i >= 0; i--) { const c = j * n + i; if (i < n - 1) rel(c, c + 1, 1); if (j < n - 1) rel(c, c + n, 1); if (i < n - 1 && j < n - 1) rel(c, c + n + 1, 1.41); if (j < n - 1 && i) rel(c, c + n - 1, 1.41); }
  for (let c = 0; c < M; c++) { const d = D[c] * CELL; if (D[c] > 45 || d >= R[c] * 1.4 || W0[c] <= 0) continue; const fw = R[c] * .18, e = Math.max(0, d - fw), tg = B[c] + 6 + .9 * e * e / R[c]; if (h[c] > tg) h[c] += (tg - h[c]) * W0[c]; }
  thermal(16);
  /* lakes: scoop basins into a few mid-order, low-slope valley cells (hash-ranked, spaced >= 900 m); the later raw-vs-filled test turns them into lakes */
  { fl = fill(h, .001); acc = accum(fl, n); const cand = []; for (let j = 12; j < n - 12; j++) for (let i = 12; i < n - 12; i++) { const c = j * n + i, sl = Math.hypot(h[c + 1] - h[c - 1], h[c + n] - h[c - n]) / (2 * CELL); if (acc[c] > 60 && acc[c] < 2500 && sl < .3 && h[c] > 180 && h[c] < 900) cand.push([hs(i, j, s + 320), i, j]); }
    cand.sort((a, b) => a[0] - b[0]); const lk = []; for (const [, i, j] of cand) { if (lk.length >= 16) break; if (lk.some(q => Math.hypot(q[0] - i, q[1] - j) < 45)) continue; lk.push([i, j]); const R = 8 + (hs(i, j, s + 321) * 4 | 0), dep = 9 + 6 * hs(i, j, s + 322), b = h[j * n + i]; for (let dj = -R; dj <= R; dj++) for (let di = -R; di <= R; di++) { const d = Math.hypot(di, dj) / R; if (d < 1) { const q = (j + dj) * n + i + di; h[q] = Math.min(h[q], b - dep * (1 - d * d)); } } } }
  for (let c = 0; c < M; c++) h[c] = Math.min(h[c], mtnH);
  return h;
}
