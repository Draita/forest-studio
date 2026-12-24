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
  /* the corridor points flat (every second one, as before): per row the squared z gap is computed once, and a point whose z gap alone is no closer than the best so far cannot win */
  const CX = [], CZ = [], CT = []; for (const pts of cor) for (let q = 0; q <= 160; q += 2) { CX.push(pts[q][0]); CZ.push(pts[q][1]); CT.push(pts[q][2]); } const NP = CX.length, DZ2 = new Float64Array(NP), near = new Int32Array(NP); let nn = 0;
  for (let j = 0; j < n; j++) { const z = j * CELL - HALF; for (let q = 0; q < NP; q++) DZ2[q] = (z - CZ[q]) ** 2;
   for (let i = 0; i < n; i++) {
    const x = i * CELL - HALF; let u = .02;
    if (i % 10 === 0) { /* the corridor points that can be the nearest for these ten columns: no farther from their middle than the nearest one plus the way there and back */
      const xm = x + 90; let b = 1e18; for (let q = 0; q < NP; q++) { const d = (xm - CX[q]) ** 2 + DZ2[q]; if (d < b) b = d; } b = (Math.sqrt(b) + 181) ** 2;
      nn = 0; for (let q = 0; q < NP; q++) if ((xm - CX[q]) ** 2 + DZ2[q] <= b) near[nn++] = q;
    }
    for (const b of belts) { const dx = x - b.cx, dz = z - b.cz, al = dx * b.co + dz * b.si, ac = -dx * b.si + dz * b.co, wob = ac + 700 * (vn(al / 1500, 3.1, s + 302) - .5) * 2, e = b.a * Math.exp(-(wob * wob) / (2 * b.w * b.w)); if (e * 1.21 < u) continue; /* the factor below is at most 1.2 */ u = Math.max(u, e * (.3 + .9 * sst(.25, .75, vn(al / 1100 + 9, ac / 1100, s + 303)))); }
    let dm = 1e9, tt = 0; for (let k = 0; k < nn; k++) { const q = near[k], d = (x - CX[q]) ** 2 + DZ2[q]; if (d < dm) { dm = d; tt = CT[q]; } }
    u = .9 + .4 * (Math.min(1, u) - .5); dm = Math.sqrt(dm); u *= 1 - .96 * Math.exp(-(dm * dm) / (2 * 520 * 520)); h0[j * n + i] = Math.min(60, .04 * dm) + 8 * (1 - tt) * Math.exp(-dm / 900);
    if (Math.abs(x) > HALF - 250 || Math.abs(z) > HALF - 250) u *= .3;
    U[j * n + i] = u;
   }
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
  const EP = globalThis.EP || {}, steps = EP.steps ?? 340, RE = EP.RE ?? 20, UM = (EP.UM ?? 29) * (.7 + .6 * ero), K = EP.K ?? 17, m = EP.m ?? .45, kd = .02, tUp = .7, tRock = 1.45;
  for (let c = 0; c < M; c++) h[c] = h0[c] + (1.2 + 22 * sst(.25, .6, U[c])) * hs(c % n, c / n | 0, s + 310);
  const kh = new Float32Array(M); for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) { const x = i * CELL - HALF, z = j * CELL - HALF, bd = .5 + .5 * Math.sin((x * .8 + z * .6) / 620 + 3 * vn(x / 2500, z / 2500, s + 330)); kh[j * n + i] = .75 + .45 * sst(.3, .7, .6 * vn(x / 3000 + 4, z / 3000, s + 331) + .4 * bd); }
  const dU = new Float32Array(M), tal = new Float32Array(M);
  for (let c = 0; c < M; c++) { dU[c] = U[c] * UM; tal[c] = tUp + (tRock - tUp) * Math.min(1, (kh[c] - .75) / .45) ** 1.3; }
  /* neighbour offsets and limits kept in locals: the same sums in the same order as a plain loop over NB */
  const [q0, q1, q2, q3, q4, q5, q6, q7] = NB.map(b => b[1] * n + b[0]), fr = Math.fround;
  const thermal = (passes, tm = 1) => {
    for (let p = 0; p < passes; p++) for (let j = 1; j < n - 1; j++) for (let c = j * n + 1, end = j * n + n - 1; c < end; c++) {
      const T = tal[c] * tm, a = T * ND[0], d = T * ND[4]; let v = h[c], e;
      if ((e = v - h[c + q0] - a) > 0) { v = fr(v - .25 * e); h[c + q0] += .25 * e; }
      if ((e = v - h[c + q1] - a) > 0) { v = fr(v - .25 * e); h[c + q1] += .25 * e; }
      if ((e = v - h[c + q2] - a) > 0) { v = fr(v - .25 * e); h[c + q2] += .25 * e; }
      if ((e = v - h[c + q3] - a) > 0) { v = fr(v - .25 * e); h[c + q3] += .25 * e; }
      if ((e = v - h[c + q4] - d) > 0) { v = fr(v - .25 * e); h[c + q4] += .25 * e; }
      if ((e = v - h[c + q5] - d) > 0) { v = fr(v - .25 * e); h[c + q5] += .25 * e; }
      if ((e = v - h[c + q6] - d) > 0) { v = fr(v - .25 * e); h[c + q6] += .25 * e; }
      if ((e = v - h[c + q7] - d) > 0) { v = fr(v - .25 * e); h[c + q7] += .25 * e; }
      h[c] = v;
    }
  };
  let fl, acc;
  const PW = new Float64Array(M + 2); /* acc counts whole cells: one pow per distinct value */
  /* one 32-byte record per cell: strength of the rock and uplift (double), then filled ground (float), first upstream cell, next cell with the same receiver (integers) */
  const RD = new Float64Array(4 * M), RF = new Float32Array(RD.buffer), RI = new Int32Array(RD.buffer); for (let c = 0; c < M; c++) { RD[4 * c] = K / (.2 + kh[c]); RD[4 * c + 1] = dU[c]; }
  /* the cells laid out in flow order: each step then runs through memory in a line. Any order with the receiver before its cells gives the same bits; this one goes outward ring by ring from the
     outlets, so the receivers are read in a line too and the cells of a ring do not wait for each other */
  const ho = new Float32Array(M), h1 = new Float32Array(M), ao = new Float32Array(M), fo = new Float32Array(M), uo = new Float32Array(M), ko = new Float64Array(M), ro = new Int32Array(M), order = new Int32Array(M);
  let nr = 0; /* the outlets, first in the order */
  const layout = ({ f, recv }) => {
    let sz = 0; for (let c = 0; c < M; c++) RI[8 * c + 5] = -1;
    for (let c = 0; c < M; c++) { const r = recv[c]; RF[8 * c + 4] = f[c]; if (r < 0) { ro[sz] = -1; order[sz++] = c; } else { RI[8 * c + 6] = RI[8 * r + 5]; RI[8 * r + 5] = c; } }
    const out = sz;
    for (let k = 0; k < M; k++) {
      const c = order[k], b = 8 * c; ho[k] = RF[b + 4]; uo[k] = RD[4 * c + 1]; ko[k] = RD[4 * c];
      for (let e = RI[b + 5]; e >= 0; e = RI[8 * e + 6]) { ro[sz] = k; order[sz++] = e; }
    }
    ao.fill(1); for (let k = M - 1; k >= out; k--) ao[ro[k]] += ao[k]; /* drainage area */
    for (let k = out; k < M; k++) { const d = order[k] - order[ro[k]], a = ao[k]; fo[k] = ko[k] * (PW[a] || (PW[a] = Math.pow(a, m))) / (d === 1 || d === -1 || d === n || d === -n ? CELL : CELL * 1.414); }
    return out;
  };
  const step = ramp => { for (let k = nr; k < M; k++) { const F = fo[k], hc = ho[k] + uo[k] * ramp, hr = ho[ro[k]]; ho[k] = hc > hr ? (hc + F * hr) / (1 + F) : hc; } };
  /* two steps in one walk: h1 keeps the heights after the first one for the cells upstream */
  const step2 = (ramp, ramp2) => {
    for (let k = 0; k < nr; k++) h1[k] = ho[k];
    for (let k = nr; k < M; k++) { const F = fo[k], g = 1 + F, u = uo[k], r = ro[k], a = ho[k] + u * ramp, ar = h1[r], v = fr(a > ar ? (a + F * ar) / g : a), b = v + u * ramp2, br = ho[r]; h1[k] = v; ho[k] = b > br ? (b + F * br) / g : b; }
  };
  const read = () => { for (let k = 0; k < M; k++) ho[k] = h[order[k]]; }, write = () => { for (let k = 0; k < M; k++) h[order[k]] = ho[k]; };
  const creep = () => { const t = Float32Array.from(h); for (let j = 1; j < n - 1; j++) for (let c = j * n + 1, e = j * n + n - 1; c < e; c++) h[c] += kd * (t[c - 1] + t[c + 1] + t[c - n] + t[c + n] - 4 * t[c]); };
  const ramp = it => Math.min(1, (it + 1) / 120), last = it => it % 6 === 5 || it % RE === RE - 1 || it === steps - 1; /* last: the ground is needed after this step */
  for (let it = 0; it < steps; it++) {
    if (it % RE === 0) nr = layout(fill(h, .001)); else if (it % 6 === 0) read();
    if (last(it)) step(ramp(it)); else { step2(ramp(it), ramp(it + 1)); it++; }
    if (last(it)) write();
    if (it % 6 === 5) { creep(); thermal(1); }
  }
  thermal(6);
  /* rescale to the scene's altitude range */
  let mx = 0; for (let c = 0; c < M; c++) mx = Math.max(mx, h[c]); const sc = (mtnH - 150) / Math.max(1, mx); globalThis.DBGS?.(sc); for (let c = 0; c < M; c++) h[c] = 150 + h[c] * sc;
  /* glacial: above the ELA, U-valleys (parabolic, width ~ sqrt(A)) around channels and cirque bowls at channel heads */
  const ela = 150 + .55 * mtnH;
  const carve = (dk, tt) => {
  fl = fill(h, .001); acc = accum(fl, n);
  const D = new Float32Array(M).fill(1e9), B = new Float32Array(M), R = new Float32Array(M), W0 = new Float32Array(M), TH = 70, TT = tt;
  for (let c = 0; c < M; c++) { const a = acc[c]; if (EP.noGlac) break; if (a >= TT && h[c] > ela - (EP.gl ?? 300)) { D[c] = 0; B[c] = h[c] - Math.min(EP.od ?? 220, dk * Math.sqrt(a)); R[c] = Math.min(800, 70 + 22 * Math.sqrt(a)); W0[c] = 1; } else if (a >= TH && h[c] > ela - 120) { D[c] = 0; B[c] = h[c] - (a < TH * 1.8 ? (EP.cq ?? 28) : 0); R[c] = Math.min(450, 60 + 14 * Math.sqrt(a)); W0[c] = Math.min(1, (h[c] - (ela - 120)) / 240); } }
  const rel = (c, q, w) => { if (D[q] + w < D[c]) { D[c] = D[q] + w; B[c] = B[q]; R[c] = R[q]; W0[c] = W0[q]; } };
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) { const c = j * n + i; if (i) rel(c, c - 1, 1); if (j) rel(c, c - n, 1); if (i && j) rel(c, c - n - 1, 1.41); if (j && i < n - 1) rel(c, c - n + 1, 1.41); }
  for (let j = n - 1; j >= 0; j--) for (let i = n - 1; i >= 0; i--) { const c = j * n + i; if (i < n - 1) rel(c, c + 1, 1); if (j < n - 1) rel(c, c + n, 1); if (i < n - 1 && j < n - 1) rel(c, c + n + 1, 1.41); if (j < n - 1 && i) rel(c, c + n - 1, 1.41); }
  let nc = 0, sd = 0, nk = 0, mxa = 0; for (let c = 0; c < M; c++) { if (D[c] === 0) nk++; mxa = Math.max(mxa, acc[c]); }
  for (let c = 0; c < M; c++) { const d = D[c] * CELL; if (D[c] > 45 || d >= R[c] * 1.4 || W0[c] <= 0) continue; const fw = R[c] * (EP.fw ?? .4), e = Math.max(0, d - fw), tg = B[c] + 6 + 1.3 * e * e / R[c]; if (h[c] > tg) { sd += (h[c] - tg) * W0[c]; nc++; h[c] += (tg - h[c]) * W0[c]; } }
  
  };
  carve(EP.dk ?? 2.5, 220);
  thermal(16, Math.min(sc, EP.tmax ?? 1));
  /* arete sharpening: raise convex crests above the local mean (positive part only, so glacial floors stay) */
  { const bl = Float32Array.from(h), t2 = new Float32Array(M); for (let p = 0; p < 2; p++) { for (let j = 2; j < n - 2; j++) for (let i = 2; i < n - 2; i++) { let a = 0; const c = j * n + i; for (let b = -2; b <= 2; b++) for (let d = -2; d <= 2; d++) a += bl[c + b * n + d]; t2[c] = a / 25; } bl.set(t2.subarray(0), 0); for (let c = 0; c < M; c++) if (!t2[c]) bl[c] = h[c]; } for (let c = 0; c < M; c++) { const cv = h[c] - bl[c]; if (cv > 0) h[c] += (EP.sh ?? 1.3) * cv * sst(ela - 250, ela - 50, h[c]); } }
  { let m2 = 0; for (let c = 0; c < M; c++) m2 = Math.max(m2, h[c]); const k2 = (mtnH - 150) / Math.max(1, m2 - 150); for (let c = 0; c < M; c++) h[c] = 150 + (h[c] - 150) * k2; }
  /* second carve after the last rescale (cirque bowls at the channel heads; trunks only with EP.tt2 lowered: a deeper trunk pass fails the neighbour-drop and lake checks) */
  if (!EP.noGlac) carve(EP.dk2 ?? 1.5, EP.tt2 ?? 1e9);
  /* glacial scour: overdeepen trough floors (big drainage area) in a few places so the later raw-vs-filled test finds closed depressions there (the lakes) */
  { fl = fill(h, .001); acc = accum(fl, n); for (let j = 1; j < n - 1; j++) for (let i = 1; i < n - 1; i++) { const c = j * n + i; if (acc[c] > 300) { const x = i * CELL - HALF, z = j * CELL - HALF; h[c] -= 16 * sst(.66, .82, vn(x / 650, z / 650, s + 340)) * sst(300, 800, acc[c]); } } }
  /* incised V valleys along every stream below the glaciers (a trench of a cell, shoulders half as deep) */
  { const t = Float32Array.from(h), inc = c => 14 * sst(25, 250, acc[c]); for (let j = 1; j < n - 1; j++) for (let i = 1; i < n - 1; i++) { const c = j * n + i, v = inc(c); if (v > 0) { h[c] -= v; for (const q of [c - 1, c + 1, c - n, c + n]) h[q] = Math.min(h[q], t[q] - v * .4); } } }
  for (let c = 0; c < M; c++) h[c] = Math.min(h[c], mtnH);
  return h;
}
