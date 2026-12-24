/* Near-chunk rock detail (r8 stage B): metres to add to the macro height at (x, z) on steep faces only, deterministic (hash noise of the world position).
   Gullies are derivative-damped ridged noise (the fall-line branching erosion leaves: a gully's own slope suppresses finer cuts on its walls, the idea of Inigo Quilez's
   "Elevated" erosion fbm), ledges are a noisy staircase of altitude (strata), both weighted by the slope so floors, snowfields and scree stay as they are. */
import { vn } from './height.js';
import { sstep, hyp } from '../lib/util.js';

/* res = vertex spacing of the mesh being built: each octave fades out between 4 and 8 vertices per wavelength (a hard skip made neighbouring LODs differ and the coarse parent poked through the fine child); k scales the amplitude.
   Crests are smooth (sqrt-rounded abs), the mean is removed, so no spikes and no net rise or sink. */
const rid = u => { const d = Math.abs(2 * u - 1), c = Math.sqrt(0.05); return 1 - (Math.sqrt(d * d + 0.05) - c) / (Math.sqrt(1.05) - c); };
/* The fall-line direction rotates the noise about the origin, so a per-vertex direction moved the pattern by radius*dtheta (metres at 1.7 km): adjacent vertices got unrelated heights (the white slabs and fangs).
   Instead each of the 4 corners of a 96 m cell carries one fixed direction (cached), the noise is evaluated per corner (smooth in space) and the four results are blended. */
const PV = 96, dirsBy = new Map();
export const freshDirs = seed => dirsBy.delete(seed); /* the cached directions belong to one window origin: a new sampler starts clean */
const dirAt = (i, j, G, seed) => { let dirs = dirsBy.get(seed); if (!dirs) dirsBy.set(seed, dirs = new Map()); const key = i * 65536 + j; let d = dirs.get(key); if (!d) { const [gx, gz] = G(i * PV, j * PV), l = Math.hypot(gx, gz) || 1; d = [gx / l, gz / l]; if (dirs.size > 40000) dirs.clear(); dirs.set(key, d); } return d; };
const gul = (x, z, ux, uz, seed, res, wl0, amp0) => {
  const q = x * -uz + z * ux, a = x * ux + z * uz;
  let g = 0, amp = amp0, fq = q / wl0, fa = a / (wl0 * 4.7), wl = wl0;
  for (let o = 0; o < 4; o++) {
    const w = sstep(4 * res, 8 * res, wl);
    if (w > 0) { const r = rid(vn(fq, fa, seed + 500 + o * 5)); g += w * amp * (r * r - 0.34); }
    amp *= 0.5; fq = fq * 2.2 + 5.1; fa = fa * 1.8 - 3.3; wl /= 2.2;
  }
  return g;
};
export function detailH(x, z, y, slope, seed = 0, gx = 0, gz = 0, res = 3, k = 1, G = null, wl0 = 55, amp0 = 9, lo = 0.3, hi = 0.9) {
  const st = sstep(lo, hi, slope);
  if (st <= 0) return 0;
  let g;
  if (G) {
    const i = Math.floor(x / PV), j = Math.floor(z / PV), fx = sstep(0, 1, x / PV - i), fz = sstep(0, 1, z / PV - j);
    const c = (di, dj) => { const d = dirAt(i + di, j + dj, G, seed); return gul(x, z, d[0], d[1], seed, res, wl0, amp0); };
    g = (c(0, 0) * (1 - fx) + c(1, 0) * fx) * (1 - fz) + (c(0, 1) * (1 - fx) + c(1, 1) * fx) * fz;
  } else { const gl = Math.hypot(gx, gz) || 1; g = gul(x, z, gx / gl, gz / gl, seed, res, wl0, amp0); }
  return k * st * (0.5 + Math.min(slope, 1.6) * 0.6) * g;
}
/* Erosion-scale couloirs for the 20 m grid itself (so every LOD, 2 km and beyond included, carries them): fall-line ridged gullies of 240 m wavelength on steep faces. Adds in place. */
export function ridgeGrid(h, n, CELL, HALF, seed, amp = 24, wl0 = 240, lo = 0.3, hi = 0.9) {
  const hc = Float32Array.from(h), at = (i, j) => hc[Math.min(n - 1, Math.max(0, j)) * n + Math.min(n - 1, Math.max(0, i))], sd = seed + 77;
  /* detailH with res = CELL written out for a whole grid: the directions of all pivot corners first, then only the octaves the grid can hold */
  const p0 = Math.floor(-HALF / PV), np = Math.floor(HALF / PV) - p0 + 2, UX = new Float64Array(np * np), UZ = new Float64Array(np * np);
  for (let b = 0; b < np; b++) for (let a = 0; a < np; a++) {
    const i = Math.round(((a + p0) * PV + HALF) / CELL), j = Math.round(((b + p0) * PV + HALF) / CELL), gx = at(i + 2, j) - at(i - 2, j), gz = at(i, j + 2) - at(i, j - 2), l = hyp(gx, gz) || 1;
    UX[b * np + a] = gx / l; UZ[b * np + a] = gz / l;
  }
  const OW = []; for (let o = 0, wl = wl0, a = amp; o < 4; o++, wl /= 2.2, a *= 0.5) { const w = sstep(4 * CELL, 8 * CELL, wl); if (w <= 0) break; OW.push(w * a); }
  const no = OW.length, A = Float64Array.from({ length: n }, (_, i) => i * CELL - HALF), P = Int32Array.from(A, x => Math.floor(x / PV)), F = Float64Array.from(A, (x, i) => sstep(0, 1, x / PV - P[i]));
  const corner = (o, x, z) => {
    const ux = UX[o], uz = UZ[o]; let g = 0, fq = (x * -uz + z * ux) / wl0, fa = (x * ux + z * uz) / (wl0 * 4.7);
    for (let k = 0; k < no; k++) { const r = rid(vn(fq, fa, sd + 500 + k * 5)); g += OW[k] * (r * r - 0.34); fq = fq * 2.2 + 5.1; fa = fa * 1.8 - 3.3; }
    return g;
  };
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    const gx = (at(i + 2, j) - at(i - 2, j)) / (4 * CELL), gz = (at(i, j + 2) - at(i, j - 2)) / (4 * CELL), slope = Math.sqrt(gx * gx + gz * gz);
    if (slope < lo * 0.999) continue;
    const sl = hyp(gx, gz), st = sstep(lo, hi, sl); if (st <= 0) continue;
    const x = A[i], z = A[j], fx = F[i], fz = F[j], o = (P[j] - p0) * np + P[i] - p0;
    const g = (corner(o, x, z) * (1 - fx) + corner(o + 1, x, z) * fx) * (1 - fz) + (corner(o + np, x, z) * (1 - fx) + corner(o + np + 1, x, z) * fx) * fz;
    h[j * n + i] += st * (0.5 + Math.min(sl, 1.6) * 0.6) * g;
  }
}

/* Window gullies (only ever lower the ground): V-section channels along the macro fall line, spaced sp m across it with jittered positions, floors sharp, shoulders rounded,
   depth varies slowly along the line and fades on flat ground. Per pivot corner like detailH (smooth in space); a lowering-only carve along the flow cannot close a pit. */
const gulq = (x, z, ux, uz, seed, sp, depth) => {
  const q = x * -uz + z * ux, a = x * ux + z * uz, k = Math.floor(q / sp);
  let r = 0;
  for (let o = -1; o <= 1; o++) {
    const n = vn((k + o) * 3.7, a / 260, seed + 900), c = (k + o + 0.5 + 0.7 * (vn((k + o) * 5.1, a / 140, seed + 910) - 0.5)) * sp;
    const d = Math.abs(q - c) / (0.3 * sp), s = Math.max(0, 1 - d);
    r = Math.max(r, depth * sstep(0.3, 0.7, n) * s * s);
  }
  return r;
};
export function gulleyH(x, z, slope, seed, G, sp = 60, depth = 7, lo = 0.03, hi = 0.2) {
  const st = sstep(lo, hi, slope);
  if (st <= 0) return 0;
  const i = Math.floor(x / PV), j = Math.floor(z / PV), fx = sstep(0, 1, x / PV - i), fz = sstep(0, 1, z / PV - j);
  const c = (di, dj) => { const d = dirAt(i + di, j + dj, G, seed); return gulq(x, z, d[0], d[1], seed, sp, depth); };
  const g = (c(0, 0) * (1 - fx) + c(1, 0) * fx) * (1 - fz) + (c(0, 1) * (1 - fx) + c(1, 1) * fx) * fz;
  return -st * g;
}

/* Near rock, 1 to 8 m scale (sample.js top, cells under 20 m): what the 5 m grid cannot hold. A pure function of the position (hash and value noise), so the workers, the main thread and the tracer agree.
   1. bedding steps in the texture's tilt (chunks.js yb = y + .16 x - .11 z): the ground is moved up by a sawtooth of yb, ramping up over 80 % of a bed and falling back over the last 20 %: where the rise
      equals the fall the ground goes flat, a bench, and a little more makes an overhang-like lip. Beds of 13 m (benches 2-3 m deep) and of 4.3 m, each only while the mesh resolves it;
   2. jointed blocks: two crossing joint sets (spacing 4.2 and 5.6 m), every block a random height of up to about a metre, the block edges steep (not blended over more than 25 % of the block);
   3. grooves along the joints (a shadow line of 0.3 m depth);
   all stronger on convex edges (conv 0..1: the outline against the sky is jagged) and only on rock (slope .7 to 1.05, never on snow or forest floor). */
const hsh = (i, j, s) => { let h = Math.imul(i, 374761393) ^ Math.imul(j, 668265263) ^ Math.imul(s, 2147483647); h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };
const saw = u => { const f = u - Math.floor(u); return (f < 0.8 ? f / 0.8 : (1 - f) / 0.2) - 0.5; };
const J1 = [Math.cos(0.55), Math.sin(0.55)], J2 = [Math.cos(1.85), Math.sin(1.85)];
export function rockH(x, z, y, slope, conv, res, seed = 0) {
  const rk = sstep(0.7, 1.05, slope);
  if (rk <= 0) return 0;
  const cv = 0.55 + 0.9 * conv;
  const yb = y + 0.16 * x - 0.11 * z + 3 * vn(x / 70, z / 70, seed + 3000);
  let d = 0;
  const w13 = sstep(1.5 * res, 4 * res, 13), w4 = sstep(1.5 * res, 4 * res, 4.3);
  d += w13 * 3.7 * saw(yb / 13 + 0.2 * vn(x / 35, z / 35, seed + 3001)) + w4 * 1.4 * saw(yb / 4.3 + 0.3 * vn(x / 17, z / 17, seed + 3002) + 0.37);
  const S1 = 4.2, S2 = 5.6, u = (x * J1[0] + z * J1[1]) / S1 - 0.5, v = (x * J2[0] + z * J2[1]) / S2 - 0.5;
  const ia = Math.floor(u), ib = Math.floor(v), fu = u - ia, fv = v - ib, tu = sstep(0.38, 0.62, fu), tv = sstep(0.38, 0.62, fv);
  const bh = (a, b) => hsh(a, b, seed + 3003) - 0.5;
  const blk = (bh(ia, ib) * (1 - tu) + bh(ia + 1, ib) * tu) * (1 - tv) + (bh(ia, ib + 1) * (1 - tu) + bh(ia + 1, ib + 1) * tu) * tv;
  const wb = sstep(1.2 * res, 3 * res, S1);
  d += wb * 2.8 * blk * cv;
  const gj = Math.max(0, 1 - Math.abs(fu - 0.5) * 2 * S1 / 0.45), gk = Math.max(0, 1 - Math.abs(fv - 0.5) * 2 * S2 / 0.45);
  d -= sstep(0.3 * res, 0.9 * res, 0.45) * 0.7 * cv * Math.max(gj, gk) * (hsh(ia, ib, seed + 3004) > 0.35 ? 1 : 0.4);
  return d * rk * (0.45 + 0.55 * cv);
}
