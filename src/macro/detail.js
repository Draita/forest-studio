/* Near-chunk rock detail (r8 stage B): metres to add to the macro height at (x, z) on steep faces only, deterministic (hash noise of the world position).
   Gullies are derivative-damped ridged noise (the fall-line branching erosion leaves: a gully's own slope suppresses finer cuts on its walls, the idea of Inigo Quilez's
   "Elevated" erosion fbm), ledges are a noisy staircase of altitude (strata), both weighted by the slope so floors, snowfields and scree stay as they are. */
import { vn } from './height.js';
import { sstep } from '../lib/util.js';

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
  dirsBy.delete(seed + 77);
  const hc = Float32Array.from(h), at = (i, j) => hc[Math.min(n - 1, Math.max(0, j)) * n + Math.min(n - 1, Math.max(0, i))];
  const G = (x, z) => { const i = Math.round((x + HALF) / CELL), j = Math.round((z + HALF) / CELL); return [at(i + 2, j) - at(i - 2, j), at(i, j + 2) - at(i, j - 2)]; };
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    const gx = (at(i + 2, j) - at(i - 2, j)) / (4 * CELL), gz = (at(i, j + 2) - at(i, j - 2)) / (4 * CELL);
    h[j * n + i] += detailH(i * CELL - HALF, j * CELL - HALF, 0, Math.hypot(gx, gz), seed + 77, gx, gz, CELL, 1, G, wl0, amp, lo, hi);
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
