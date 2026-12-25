/* The drawn course of every macro river, ONE line for everything that touches it: the painted water (riverPaint.js), the carved bed (riverBed.js), the tree clearance (riverNear.js riverEdge), the window's river
   (rivers.js windowRiver). Pure (no DOM, no three.js), runs in the main thread, the grid worker and the tree worker.
   A raw river is a D8 course on the 20 m grid, [[x, z, width], ...] in macro coordinates, its width the accumulated flow (1.6 m at a spring, about 30 m at the outlet). Here it becomes
   - a smooth line: three moving-average passes (the staircase), then a Catmull-Rom spline sampled every 5 m;
   - meanders: where the valley floor is flat the line is pushed sideways by a smooth 2D noise field of wavelength 12 widths (a spatial field, not an arc-length one, so a tributary meets its river at the
     same point whatever line it is on), 2.8 band widths in amplitude at most, never up the banks: a sample whose displaced ground is more than 2.5 m above the old one gives the displacement up in halves;
   - a width that follows the drainage (the raw width) and swells and narrows by +-20 % on a 90 m noise; 3.6-30 m;
   - braid 0..1: how much the reach is a wide river on flat ground (a gravel-bar, split-channel stretch).
   Points: [x, z, full width, braid, place on the raw course (point number + fraction)]. */
const ds = 5;
const cl = (v, a, b) => Math.min(b, Math.max(a, v));
const ss = (a, b, x) => { const t = cl((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const hs = (i, j, s) => { let h = Math.imul(i, 374761393) ^ Math.imul(j, 668265263) ^ Math.imul(s, 2147483647); h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };
const vn = (x, z, s) => { const i = Math.floor(x), j = Math.floor(z), a = x - i, b = z - j, u = a * a * (3 - 2 * a), v = b * b * (3 - 2 * b); return ((hs(i, j, s) * (1 - u) + hs(i + 1, j, s) * u) * (1 - v) + (hs(i, j + 1, s) * (1 - u) + hs(i + 1, j + 1, s) * u) * v) * 2 - 1; };

/* the 20 m grid's ground, bilinear, macro coordinates */
export const makeHAt = (h, n, cell, half) => (x, z) => {
 const u = cl((x + half) / cell, 0, n - 1.001), v = cl((z + half) / cell, 0, n - 1.001), i = u | 0, j = v | 0, a = u - i, b = v - j, c = j * n + i;
 return (h[c] * (1 - a) + h[c + 1] * a) * (1 - b) + (h[c + n] * (1 - a) + h[c + n + 1] * a) * b;
};

const crPoint = (p0, p1, p2, p3, t) => {
 const t2 = t * t, t3 = t2 * t;
 return [0, 1].map(k => 0.5 * (2 * p1[k] + (-p0[k] + p2[k]) * t + (2 * p0[k] - 5 * p1[k] + 4 * p2[k] - p3[k]) * t2 + (-p0[k] + 3 * p1[k] - 3 * p2[k] + p3[k]) * t3));
};
export function riverLine(raw, hAt) {
 // 1 the staircase out, ends pinned
 let P = raw.map(p => [p[0], p[1], p[2]]);
 for (let k = 0; k < 3; k++) P = P.map((p, i) => (i === 0 || i === P.length - 1 ? p : p.map((v, d) => 0.25 * P[i - 1][d] + 0.5 * v + 0.25 * P[i + 1][d])));
 // 2 the spline, every ds metres
 const S = [];
 for (let i = 0; i < P.length - 1; i++) {
  const p0 = P[Math.max(0, i - 1)], p1 = P[i], p2 = P[i + 1], p3 = P[Math.min(P.length - 1, i + 2)], L = Math.hypot(p2[0] - p1[0], p2[1] - p1[1]), m = Math.max(1, Math.round(L / ds));
  for (let q = 0; q < m; q++) { const t = q / m, c = crPoint(p0, p1, p2, p3, t); S.push([c[0], c[1], p1[2] + (p2[2] - p1[2]) * t, i + t]); }
 }
 S.push([...P[P.length - 1], P.length - 1]);
 // 3 width and meanders, from position alone
 const out = S.map(([x, z, w, at]) => {
  const e = 40, gx = (hAt(x + e, z) - hAt(x - e, z)) / (2 * e), gz = (hAt(x, z + e) - hAt(x, z - e)) / (2 * e), sl = Math.hypot(gx, gz);
  const flat = ss(0.2, 0.05, sl), wd = cl(w, 3.6, 30) * (0.8 + 0.2 * (vn(x / 90, z / 90, 5) + 1) * 0.5 * 2 - 0.0);
  // meanders: three bands by width, wavelength 12 widths of the band
  const bands = [4, 10, 24]; // band centres in widths (metres): the wavelength is 12 of them, the amplitude 1.8 of them
  let dx = 0, dz = 0;
  for (const [i, wb] of bands.entries()) {
   const r = Math.abs(Math.log(Math.max(w, 1) / wb)) / Math.log(2.5), k = i === 0 && w < wb ? 1 : i === 2 && w > wb ? 1 : Math.max(0, 1 - r), lam = 12 * wb;
   if (k <= 0.001) continue;
   dx += k * 2.8 * wb * vn(x / lam + 3.1 * i, z / lam, 11 + i);
   dz += k * 2.8 * wb * vn(x / lam, z / lam + 5.7 * i, 17 + i);
  }
  dx *= flat; dz *= flat;
  let s = 1;
  for (let q = 0; q < 3; q++) { if (hAt(x + dx * s, z + dz * s) - hAt(x, z) <= 2.5) break; s *= 0.5; }
  return [x + dx * s, z + dz * s, wd, flat * ss(9, 20, wd), at];
 });
 // the displacement is smoothed along the line, the ends stay
 const sm = out.map(p => [p[0], p[1]]);
 for (let k = 0; k < 3; k++) for (let i = 1; i < out.length - 1; i++) { out[i][0] = 0.25 * sm[i - 1][0] + 0.5 * sm[i][0] + 0.25 * sm[i + 1][0]; out[i][1] = 0.25 * sm[i - 1][1] + 0.5 * sm[i][1] + 0.25 * sm[i + 1][1]; sm[i] = [out[i][0], out[i][1]]; }
 // a bend never tighter than 2.4 half widths of radius (else the banks fold into a hairpin): the offending stretch is relaxed until it is not
 for (let pass = 0; pass < 120; pass++) {
  const K = curvatures(out);
  let any = false;
  const nx = out.map(p => [p[0], p[1]]);
  for (let i = 1; i < out.length - 1; i++) {
   const d1x = out[i][0] - out[i - 1][0], d1z = out[i][1] - out[i - 1][1], d2x = out[i + 1][0] - out[i][0], d2z = out[i + 1][1] - out[i][1], k1 = Math.abs(Math.atan2(d1x * d2z - d1z * d2x, d1x * d2x + d1z * d2z)) / (0.5 * (Math.hypot(d1x, d1z) + Math.hypot(d2x, d2z)) || 1); // the turn over one sample (the strip's folding scale)
   if (Math.abs(K[i]) * 2.4 * (out[i][2] / 2) <= 1 && k1 * 2.4 * (out[i][2] / 2) <= 1) continue;
   any = true;
   for (const j of [i - 2, i - 1, i, i + 1, i + 2]) if (j > 0 && j < out.length - 1) { nx[j][0] = 0.2 * (out[j - 1][0] + out[j + 1][0]) + 0.6 * out[j][0]; nx[j][1] = 0.2 * (out[j - 1][1] + out[j + 1][1]) + 0.6 * out[j][1]; }
  }
  if (!any) break;
  for (let i = 0; i < out.length; i++) (out[i][0] = nx[i][0]), (out[i][1] = nx[i][1]);
 }
 // points that bunch up (a spline kink where the course doubles back) fold the banks: points closer than 1.5 m to the last kept one go
 for (let i = out.length - 2, last = out.length - 1; i > 0; i--) { if (Math.hypot(out[i][0] - out[last][0], out[i][1] - out[last][1]) < 1.5) { out.splice(i, 1); last = i; } else last = i; }
 return out;
}
export const riverLines = (rivers, hAt) => (rivers ?? []).filter(l => l.length > 2).map(l => riverLine(l, hAt));
/* signed curvature (1 / m) of a line at each sample, over 3 samples each way (positive: turning toward +, the centre of the bend on the side where cross(direction, offset) > 0) */
export function curvatures(l) {
 const n = l.length, k = new Float32Array(n), o = 3;
 for (let i = 0; i < n; i++) {
  const a = l[Math.max(0, i - o)], b = l[i], c = l[Math.min(n - 1, i + o)], d1x = b[0] - a[0], d1z = b[1] - a[1], d2x = c[0] - b[0], d2z = c[1] - b[1], L = Math.hypot(d1x, d1z) + Math.hypot(d2x, d2z);
  if (L < 1e-6) continue;
  k[i] = (2 * Math.atan2(d1x * d2z - d1z * d2x, d1x * d2x + d1z * d2z)) / L;
 }
 return k;
}

/* the baked field of riverPaint.js, pure: per cell of an nf x nf grid (cell metres, centred on 0 +-half) the metres from the nearest drawn edge d (FAR where none within), the signed centre offset o, the curvature x 100 kc
   and the braid bd of the line that wins */
export function bakeField(lines, nf, cell, half, FAR = 40) {
 const d = new Float32Array(nf * nf).fill(FAR), o = new Float32Array(nf * nf), kc = new Float32Array(nf * nf), bd = new Float32Array(nf * nf);
 for (const line of lines) {
  const K = curvatures(line);
  for (let s = 0; s < line.length - 1; s++) {
   const a = line[s], b = line[s + 1], ra = a[2] / 2, rb = b[2] / 2, R = Math.max(ra, rb) + FAR;
   const i0 = Math.max(0, Math.floor((Math.min(a[0], b[0]) - R + half) / cell)), i1 = Math.min(nf - 1, Math.ceil((Math.max(a[0], b[0]) + R + half) / cell));
   const j0 = Math.max(0, Math.floor((Math.min(a[1], b[1]) - R + half) / cell)), j1 = Math.min(nf - 1, Math.ceil((Math.max(a[1], b[1]) + R + half) / cell));
   const dx = b[0] - a[0], dz = b[1] - a[1], l2 = dx * dx + dz * dz || 1, il = 1 / Math.sqrt(l2);
   for (let j = j0; j <= j1; j++) {
    const pz = j * cell - half;
    for (let i = i0; i <= i1; i++) {
     const px = i * cell - half, u = Math.min(1, Math.max(0, ((px - a[0]) * dx + (pz - a[1]) * dz) / l2)), ex = px - a[0] - u * dx, ez = pz - a[1] - u * dz, v = Math.hypot(ex, ez) - (ra + (rb - ra) * u), c = j * nf + i;
     if (v < d[c]) {
      d[c] = v;
      o[c] = Math.max(-60, Math.min(60, (dx * ez - dz * ex) * il)); // + on the left of the flow
      kc[c] = (K[s] + (K[s + 1] - K[s]) * u) * 100;
      bd[c] = a[3] + (b[3] - a[3]) * u;
     }
    }
   }
  }
 }
 return { d, o, kc, bd };
}
