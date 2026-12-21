/* Macro relief by erosion (r10). Uplift U (ridge belts + peak bumps, low in the window valley) only decides WHERE rock rises; the SHAPE comes from the Braun & Willett 2013 implicit
   stream-power solver (own code: receivers first, h = (h + dt*U + F*h_r) / (1 + F), F = K*dt*A^m / dist) with explicit hillslope diffusion and a thermal talus cap that is steeper where uplift is
   high (rock faces). Depressions are priority-flooded every `RE` steps (Barnes 2014, mkFill in height.js). Glacial pass above the ELA: parabolic U-valleys along channels and cirque bowls at
   channel heads. All typed arrays, deterministic per seed. */
const NB = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, 1], [1, -1], [-1, -1]];
export function upliftField(n, CELL, HALF, s, peaks, hs, vn) {
  const M = n * n, U = new Float32Array(M), nb = 3, belts = [];
  for (let k = 0; k < nb; k++) { const a = hs(k, 7, s + 301) * Math.PI, cx = (hs(k, 8, s + 301) - .5) * 5000, cz = (hs(k, 9, s + 301) - .5) * 5000; belts.push({ co: Math.cos(a), si: Math.sin(a), cx, cz, w: 600 + 500 * hs(k, 10, s + 301), a: .6 + .4 * hs(k, 11, s + 301) }); }
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    const x = i * CELL - HALF, z = j * CELL - HALF; let u = .02;
    for (const b of belts) { const dx = x - b.cx, dz = z - b.cz, al = dx * b.co + dz * b.si, ac = -dx * b.si + dz * b.co, wob = ac + 500 * (vn(al / 1800, 3.1, s + 302) - .5) * 2; u = Math.max(u, b.a * Math.exp(-(wob * wob) / (2 * b.w * b.w)) * (.55 + .9 * vn(al / 900 + 9, ac / 900, s + 303))); }
    for (const p of peaks) { const d2 = (x - p.x) ** 2 + (z - p.z) ** 2, r = p.R * .9; u = Math.max(u, (p.dominant ? 1.25 : .9) * Math.exp(-d2 / (2 * r * r))); }
    const dw = Math.hypot(x, z); u *= 1 - .93 * Math.exp(-(dw * dw) / (2 * 1100 * 1100));
    if (Math.abs(x) > HALF - 250 || Math.abs(z) > HALF - 250) u *= .3;
    U[j * n + i] = u;
  }
  return U;
}
export function erode(o) {
  const { n, CELL, fill, accum, U, mtnH, ero, s, hs } = o, M = n * n, h = new Float32Array(M), ND = [1, 1, 1, 1, 1.414, 1.414, 1.414, 1.414].map(v => v * CELL);
  const steps = 520, RE = 20, UM = 4.2 * (.7 + .6 * ero), K = 1.1, m = .45, kd = .02, tUp = .7, tRock = 1.1;
  for (let c = 0; c < M; c++) h[c] = 1.2 * hs(c % n, c / n | 0, s + 310);
  const Fc = new Float32Array(M), dU = new Float32Array(M), tal = new Float32Array(M);
  for (let c = 0; c < M; c++) { dU[c] = U[c] * UM; tal[c] = tUp + (tRock - tUp) * Math.min(1, U[c] ** 2); }
  const thermal = (passes) => { for (let p = 0; p < passes; p++) for (let j = 1; j < n - 1; j++) for (let i = 1; i < n - 1; i++) { const c = j * n + i; for (let k = 0; k < 8; k++) { const q = c + NB[k][1] * n + NB[k][0], e = h[c] - h[q] - tal[c] * ND[k]; if (e > 0) { h[c] -= .25 * e; h[q] += .25 * e; } } } };
  let fl, acc;
  for (let it = 0; it < steps; it++) {
    if (it % RE === 0) {
      fl = fill(h, .001); acc = accum(fl, n); const f = fl.f, rec = fl.recv; for (let c = 0; c < M; c++) { h[c] = f[c]; const r = rec[c]; Fc[c] = r < 0 ? 0 : K * Math.pow(acc[c], m) / (Math.abs((c % n) - (r % n)) + Math.abs((c / n | 0) - (r / n | 0)) > 1 ? CELL * 1.414 : CELL); }
    }
    const { recv, order } = fl, ramp = Math.min(1, (it + 1) / 120);
    for (let k = 0; k < M; k++) { const c = order[k], r = recv[c]; if (r < 0) continue; const F = Fc[c], hc = h[c] + dU[c] * ramp; h[c] = hc > h[r] ? (hc + F * h[r]) / (1 + F) : hc; }
    if (it % 4 === 3) { const t = Float32Array.from(h); for (let j = 1; j < n - 1; j++) for (let i = 1; i < n - 1; i++) { const c = j * n + i; h[c] += kd * (t[c - 1] + t[c + 1] + t[c - n] + t[c + n] - 4 * t[c]); } thermal(1); }
  }
  thermal(6);
  /* rescale to the scene's altitude range */
  let mx = 0; for (let c = 0; c < M; c++) mx = Math.max(mx, h[c]); const sc = (mtnH - 150) * 1.04 / Math.max(1, mx); globalThis.DBGS?.(sc); for (let c = 0; c < M; c++) h[c] = 150 + h[c] * sc;
  /* glacial: above the ELA, U-valleys (parabolic, width ~ sqrt(A)) around channels and cirque bowls at channel heads */
  const ela = 150 + .55 * mtnH; fl = fill(h, .001); acc = accum(fl, n);
  const D = new Float32Array(M).fill(1e9), B = new Float32Array(M), R = new Float32Array(M), TH = 60;
  for (let c = 0; c < M; c++) if (acc[c] >= TH && h[c] > ela - 120) { D[c] = 0; B[c] = h[c]; R[c] = Math.min(520, 60 + 14 * Math.sqrt(acc[c])); }
  const rel = (c, q, w) => { if (D[q] + w < D[c]) { D[c] = D[q] + w; B[c] = B[q]; R[c] = R[q]; } };
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) { const c = j * n + i; if (i) rel(c, c - 1, 1); if (j) rel(c, c - n, 1); if (i && j) rel(c, c - n - 1, 1.41); if (j && i < n - 1) rel(c, c - n + 1, 1.41); }
  for (let j = n - 1; j >= 0; j--) for (let i = n - 1; i >= 0; i--) { const c = j * n + i; if (i < n - 1) rel(c, c + 1, 1); if (j < n - 1) rel(c, c + n, 1); if (i < n - 1 && j < n - 1) rel(c, c + n + 1, 1.41); if (j < n - 1 && i) rel(c, c + n - 1, 1.41); }
  for (let c = 0; c < M; c++) { const d = D[c] * CELL; if (D[c] > 30 || d >= R[c] * 1.3) continue; const w = Math.min(1, (h[c] - (ela - 120)) / 240), tg = B[c] + 40 + .6 * d * d / R[c]; if (h[c] > tg) h[c] += (tg - h[c]) * Math.max(0, w); }
  const don = new Uint8Array(M); for (let c = 0; c < M; c++) { const r = fl.recv[c]; if (r >= 0 && acc[c] >= TH * .5) don[r] = 1; }
  for (let c = 0; c < M; c++) if (acc[c] >= 30 && acc[c] < TH && !don[c] && h[c] > ela + 60) { const i = c % n, j = c / n | 0, Rb = 6; for (let dj = -Rb; dj <= Rb; dj++) for (let di = -Rb; di <= Rb; di++) { const a = i + di, b = j + dj; if (a < 1 || b < 1 || a >= n - 1 || b >= n - 1) continue; const d = Math.hypot(di, dj) / Rb; if (d < 1) { const q = b * n + a; h[q] = Math.min(h[q], h[c] - 70 + 70 * d * d + 25 * d); } } }
  thermal(16);
  /* lakes: scoop basins into a few mid-order, low-slope valley cells (hash-ranked, spaced >= 900 m); the later raw-vs-filled test turns them into lakes */
  { fl = fill(h, .001); acc = accum(fl, n); const cand = []; for (let j = 12; j < n - 12; j++) for (let i = 12; i < n - 12; i++) { const c = j * n + i, sl = Math.hypot(h[c + 1] - h[c - 1], h[c + n] - h[c - n]) / (2 * CELL); if (acc[c] > 60 && acc[c] < 2500 && sl < .3 && h[c] > 180 && h[c] < 900) cand.push([hs(i, j, s + 320), i, j]); }
    cand.sort((a, b) => a[0] - b[0]); const lk = []; for (const [, i, j] of cand) { if (lk.length >= 16) break; if (lk.some(q => Math.hypot(q[0] - i, q[1] - j) < 45)) continue; lk.push([i, j]); const R = 8 + (hs(i, j, s + 321) * 4 | 0), dep = 9 + 6 * hs(i, j, s + 322), b = h[j * n + i]; for (let dj = -R; dj <= R; dj++) for (let di = -R; di <= R; di++) { const d = Math.hypot(di, dj) / R; if (d < 1) { const q = (j + dj) * n + i + di; h[q] = Math.min(h[q], b - dep * (1 - d * d)); } } } }
  let m2 = 0; for (let c = 0; c < M; c++) m2 = Math.max(m2, h[c]); const s2 = (mtnH - 150) / Math.max(1, m2 - 150); for (let c = 0; c < M; c++) h[c] = 150 + (h[c] - 150) * s2;
  return h;
}
