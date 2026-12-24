/* Macro sampler (plan 'How the heights combine', 3a). Pure. M(x, z) = grid(x + wx, z + wz) - L0 + 2 analytic octaves + knolls. */
import { vn, regionAt, los, N, CELL, HALF } from './height.js';
import { sstep } from '../lib/util.js';
import { NF, FCELL } from './fine.js';
import { detailH, freshDirs, rockH } from './detail.js';
export const DRES = 2.9; /* the detail's finest spacing (its 55 and 25 m gullies in full, the 11 m ones off): every chunk with cells up to 5 m draws the same detail, so tiles meet and what stands on the ground knows its height */
const clamp = (x, a, b) => x < a ? a : x > b ? b : x;
const cr = (p0, p1, p2, p3, t) => p1 + .5 * t * (p2 - p0 + t * (2 * p0 - 5 * p1 + 4 * p2 - p3 + t * (3 * (p1 - p2) + p3 - p0)));
const bicubic = (a, x, z, N, CELL) => { const u = clamp((x + HALF) / CELL, 0, N - 1.0001), v = clamp((z + HALF) / CELL, 0, N - 1.0001), i = u | 0, j = v | 0, fx = u - i, fz = v - j, r = [0, 0, 0, 0]; for (let b = 0; b < 4; b++) { const row = clamp(j + b - 1, 0, N - 1) * N, g = k => a[row + clamp(i + k, 0, N - 1)]; r[b] = cr(g(-1), g(0), g(1), g(2), fx); } return cr(r[0], r[1], r[2], r[3], fz); };
const bil = (a, x, z) => { const u = clamp((x + HALF) / CELL, 0, N - 1.0001), v = clamp((z + HALF) / CELL, 0, N - 1.0001), i = u | 0, j = v | 0, fx = u - i, fz = v - j, c = j * N + i; return (a[c] * (1 - fx) + a[c + 1] * fx) * (1 - fz) + (a[c + N] * (1 - fx) + a[c + N + 1] * fx) * fz; };
const BK = 128;
/* cells wider than this (m) draw the low-passed grid */
export const COARSE = 6.5;
const lowpass = (a, n) => { let s = a; for (let p = 0; p < 4; p++) { const o = new Float32Array(n * n); if (p & 1) { for (let j = 0; j < n; j++) { const r = j * n, u = Math.max(0, j - 1) * n, d = Math.min(n - 1, j + 1) * n; for (let i = 0; i < n; i++) o[r + i] = (s[u + i] + 2 * s[r + i] + s[d + i]) * .25; } } else for (let j = 0; j < n; j++) { const r = j * n; for (let i = 0; i < n; i++) o[r + i] = (s[r + Math.max(0, i - 1)] + 2 * s[r + i] + s[r + Math.min(n - 1, i + 1)]) * .25; } s = o; } return s; };

export function sampler(g, { wx = 0, wz = 0, L0 = 0 } = {}) {
  const idx = new Map(); for (const k of g.knolls) { const key = Math.floor(k.x / BK) * 4096 + Math.floor(k.z / BK); (idx.get(key) || idx.set(key, []).get(key)).push(k); }
  const ro = {};
  const knollH = (x, z) => { let t = 0; const bx = Math.floor(x / BK), bz = Math.floor(z / BK); for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) { const l = idx.get((bx + a) * 4096 + bz + b); if (!l) continue; for (const k of l) { const dx = x - k.x, dz = z - k.z; if (dx * dx + dz * dz > k.len * k.len) continue; const co = Math.cos(k.a), si = Math.sin(k.a), u = dx * co + dz * si, v = -dx * si + dz * co, rho = Math.hypot(u / (u > 0 ? k.len * .22 : k.len * .5), v / (k.len * .25)) * (1 + .2 * (vn(x * .1, z * .1, 5) - .5)), w = 1 - rho; if (w > 0) t += k.h * w * w * (3 - 2 * w); } } return t; };
  /* two analytic octaves under the 20 m cell; amplitudes kept small so the grid stays the landform */
  const oct = (x, z) => (vn(x / 16, z / 16, 71) - .5) * .3 + (vn(x / 8 + 3.3, z / 8 - 1.1, 72) - .5) * .1;
  const [gh, gn, gc] = g.hf ? [g.hf, NF, FCELL] : [g.h, N, CELL]; /* the 5 m eroded grid (fine.js) when there is one */
  /* a mesh with cells of 6 m or more samples the 5 m grid every second or third point: a crest one cell wide then reads top, side, top, side (teeth of 10-15 m). Those meshes read this copy instead,
     the grid low-passed by two binomial passes twice (sigma about 5 m, period 10 m down to 1 %): built on first use */
  let gsm = null; const smooth = () => (gsm ||= g.hf ? lowpass(g.hf, NF) : g.h);
  const Ac = (x, z) => bicubic(smooth(), x + wx, z + wz, gn, gc) + oct(x + wx, z + wz) + knollH(x + wx, z + wz);
  const A = (x, z) => bicubic(gh, x + wx, z + wz, gn, gc) + oct(x + wx, z + wz) + knollH(x + wx, z + wz);
  const M = (x, z) => A(x, z) - L0, Mc = (x, z) => Ac(x, z) - L0, alt = (x, z) => A(x, z);
  const grad = (x, z) => { const e = 5, hx = (A(x + e, z) - A(x - e, z)) / (2 * e), hz = (A(x, z + e) - A(x, z - e)) / (2 * e); return [hx, hz]; };
  /* the macro ground as it is drawn (chunks.js Mice): M plus the rock detail of steep faces outside the window. Trees, rocks and the walking camera stand on this, M alone was metres off on a slope */
  const dg = (x, z) => [(M(x + 8, z) - M(x - 8, z)) / 16, (M(x, z + 8) - M(x, z - 8)) / 16];
  freshDirs(g.seed | 0);
  const top = (x, z, cell = 5) => {
    const m = cell > COARSE ? Mc(x, z) : M(x, z), d = Math.max(Math.abs(x), Math.abs(z));
    if (d <= 450 || d > 5100) return m; /* the world ends at 5000 m; the old 4200 m limit (chunks.js, no reason given) kept G3 and the whole outer belt without the near detail */
    const e = 4, mxp = M(x + e, z), mxm = M(x - e, z), mzp = M(x, z + e), mzm = M(x, z - e), gx = (mxp - mxm) / (2 * e), gz = (mzp - mzm) / (2 * e);
    const sl = Math.hypot(gx, gz), res = Math.max(DRES, cell * 0.69), win = sstep(450, 520, d);
    let r = 0;
    if (cell < 20 && sl > 0.7 && !globalThis.NOROCKH) { const lap = (mxp + mxm + mzp + mzm - 4 * m) / 16; r = rockH(x, z, m, sl, sstep(0.004, 0.05, -lap), Math.max(1, cell * 0.69), g.seed | 0); }
    return m + win * (detailH(x, z, m, sl, g.seed | 0, gx, gz, res, 1, dg) + r);
  };
  return {
    M, Mc, top, alt, knollH: (x, z) => knollH(x + wx, z + wz),
    slope: (x, z) => { const [a, b] = grad(x, z); return Math.hypot(a, b); },
    aspect: (x, z) => { const [a, b] = grad(x, z); return (Math.atan2(-a, b) * 180 / Math.PI + 360) % 360; }, /* compass deg the slope faces (0 = north = -z) */
    flow: (x, z) => g.flow[clamp(Math.round((z + wz + HALF) / CELL), 0, N - 1) * N + clamp(Math.round((x + wx + HALF) / CELL), 0, N - 1)],
    region: (x, z) => { const r = regionAt(g.regions, x + wx, z + wz, ro); return { density: r.density, roughness: r.roughness, peak: r.peak, disturbance: r.disturbance, kind: r.kind }; },
    water: (x, z) => bil(g.water, x + wx, z + wz),
    rock: (x, z) => bil(g.masks.rock, x + wx, z + wz), avalanche: (x, z) => bil(g.masks.avalanche, x + wx, z + wz), scree: (x, z) => bil(g.masks.scree, x + wx, z + wz),
  };
}

/* the datum: the ground the sampler draws there (the 5 m grid can lie metres off the 20 m one) */
const datum = (g, x, z) => g.hf ? bicubic(g.hf, x, z, NF, FCELL) : bil(g.h, x, z);
/* 3a: score candidate spots (valley floor, slope < 15 deg, open view to peaks, water within 1 km) */
export function pickWindow(g) {
  if (g.trunk) { const x = Math.round(g.trunk.x / 100) * 100, z = Math.round(g.trunk.z / 100) * 100; return { wx: x, wz: z, L0: datum(g, x, z), score: 9 }; }
  let best = null; const lim = HALF - 650;
  for (let z = -lim; z <= lim; z += 100) for (let x = -lim; x <= lim; x += 100) {
    const h0 = bil(g.h, x, z), wd = bil(g.water, x, z); if (wd < 1) continue;
    let sl = 0, m = 0; for (let b = -2; b <= 2; b++) for (let a = -2; a <= 2; a++) { sl += bil(g.slope, x + a * 225, z + b * 225); m++; } sl /= m;
    let ring = 0; for (let k = 0; k < 8; k++) ring += bil(g.h, clamp(x + Math.cos(k * .785) * 1500, -HALF, HALF), clamp(z + Math.sin(k * .785) * 1500, -HALF, HALF)); ring /= 8;
    let view = 0; for (const p of g.peaks) { const d = Math.hypot(p.x - x, p.z - z); if (d < 7000 && los(g.h, x, z, h0 + 20, p.x, p.z, p.h)) view++; }
    let wmin = wd; for (const [a, b] of [[500, 0], [-500, 0], [0, 500], [0, -500]]) wmin = Math.min(wmin, bil(g.water, clamp(x + a, -HALF, HALF), clamp(z + b, -HALF, HALF)));
    const score = 1.5 * (1 - sstep(.12, .27, sl)) + sstep(0, 250, ring - h0) + (1 - sstep(300, 1000, wmin)) + Math.min(1, view / 2) + (sl > .268 ? -2 : 0);
    if (!best || score > best.score) best = { score, wx: x, wz: z };
  }
  return { wx: best.wx, wz: best.wz, L0: datum(g, best.wx, best.wz), score: best.score };
}
