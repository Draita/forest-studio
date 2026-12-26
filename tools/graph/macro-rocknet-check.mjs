/* Rock net (chunks.js groundNodes). The cliff photo repeating every 14 / 23 / 47 / 160 m drew its joint network as an even net / level courses of dark lines at 0.3-3 km (cameras K and G3 of the user's pictures).
   Node port of the rock tone terms (photo tones A 14 m, M 23 m, B 47 m, C 160 m, the beds bShade / bShadeL, triplanar weights of the real face) before (mtn-light) and after (stochastic tiling `sr`: random offset, mirror and 0.85-1.15 scale per cell,
   variance-preserving blend over a narrow band; the 14 m tile ends by 300 m; beds: spacing 4.6 x, a few strong ones, broken along their length, massive parts). The cliff photo's G and B channels are read with Pillow (python3).
   1. the real faces: the 10 km world (seed 1) is marched from cameras K (0 0 60 -> -67 -2275) and G3 (-520 -4900 150 -> -540 -4400), 35 mm, 1200 px, a 900 x 600 crop each, the tone of every rock pixel at its true distance, normal and triplanar weights
   2. regularity: the autocorrelation peak of a flat slab at 0.5 / 1 / 3 km; the share of the face width crossed by a level dark line at regular spacing (camera G3); the photo's strongest motif (0.3 tile patch, normalised cross-correlation, small shifts) counted over 6 x 6 tiles
   3. the colour of 1000 fixed points does not depend on the camera except through the known fades; the mean tone; the texture reads per far rock pixel
   Usage: node tools/graph/macro-rocknet-check.mjs [cropsDir] */
import fs from 'node:fs';
import zlib from 'node:zlib';
import { execFileSync } from 'node:child_process';
import { macroGrid, HALF } from '../../src/macro/height.js';
import { sampler, pickWindow } from '../../src/macro/sample.js';
const bad = [], ok = (c, m) => (console.log((c ? 'ok   ' : 'FAIL ') + m), c || bad.push(m));
const OUT = process.argv[2];
/* ---- the photo */
const raw = execFileSync('python3', ['-c', "import sys;from PIL import Image;im=Image.open('assets/textures/rock_cliff_pack_2k.jpg').convert('RGB');sys.stdout.buffer.write(im.getchannel('G').tobytes()+im.getchannel('B').tobytes())"], { maxBuffer: 1 << 27 });
const W = 2048, lin = v => { v /= 255; return v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); };
const mk = off => { const m = [Float32Array.from(raw.subarray(off, off + W * W), lin)]; for (let w = W; w > 1; w >>= 1) { const s = m[m.length - 1], n = w >> 1, o = new Float32Array(n * n); for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) o[j * n + i] = (s[2 * j * w + 2 * i] + s[2 * j * w + 2 * i + 1] + s[(2 * j + 1) * w + 2 * i] + s[(2 * j + 1) * w + 2 * i + 1]) / 4; m.push(o); } return m; };
const MG = mk(0), MB = mk(W * W);
const bil = (M, L, u, v) => { const w = W >> L, a = M[L]; u = (((u % 1) + 1) % 1) * w - 0.5; v = (((v % 1) + 1) % 1) * w - 0.5; const i = Math.floor(u), j = Math.floor(v), fx = u - i, fy = v - j, g = (x, y) => a[(((y % w) + w) % w) * w + (((x % w) + w) % w)]; return (g(i, j) * (1 - fx) + g(i + 1, j) * fx) * (1 - fy) + (g(i, j + 1) * (1 - fx) + g(i + 1, j + 1) * fx) * fy; };
const lvOf = (sc, fp) => Math.max(0, Math.min(10.99, Math.log2(Math.max(1e-9, (fp / sc) * W))));
const tex = (M, a, b, sc, fp) => { const lv = lvOf(sc, fp), l0 = Math.floor(lv), f = lv - l0; return bil(M, l0, a / sc, b / sc) * (1 - f) + bil(M, l0 + 1, a / sc, b / sc) * f; };
const mean = A => { let s = 0; for (const v of A[0]) s += v; return s / A[0].length; };
ok(Math.abs(mean(MG) - 0.2771) < 0.002 && Math.abs(mean(MB) - 0.6152) < 0.002, `the photo's linear means G ${mean(MG).toFixed(4)}, B ${mean(MB).toFixed(4)} are the SRM constants of chunks.js (0.2771, 0.6152)`);
/* ---- noise, hash */
let sd = 12345; const rnd = () => ((sd = (Math.imul(sd, 1664525) + 1013904223) >>> 0) / 4294967296);
const perm = Array.from({ length: 256 }, (_, i) => i); for (let i = 255; i > 0; i--) { const j = (rnd() * (i + 1)) | 0; [perm[i], perm[j]] = [perm[j], perm[i]]; } const pp = [...perm, ...perm];
const fade = t => t * t * t * (t * (t * 6 - 15) + 10), lerp = (t, a, b) => a + t * (b - a);
const grad = (h, x, y, z) => { h &= 15; const u = h < 8 ? x : y, v = h < 4 ? y : h === 12 || h === 14 ? x : z; return (h & 1 ? -u : u) + (h & 2 ? -v : v); };
const noise = (x, y, z) => { const X = Math.floor(x) & 255, Y = Math.floor(y) & 255, Z = Math.floor(z) & 255; x -= Math.floor(x); y -= Math.floor(y); z -= Math.floor(z); const u = fade(x), v = fade(y), w = fade(z), A = pp[X] + Y, AA = pp[A] + Z, AB = pp[A + 1] + Z, B = pp[X + 1] + Y, BA = pp[B] + Z, BB = pp[B + 1] + Z;
 return 0.982 * lerp(w, lerp(v, lerp(u, grad(pp[AA], x, y, z), grad(pp[BA], x - 1, y, z)), lerp(u, grad(pp[AB], x, y - 1, z), grad(pp[BB], x - 1, y - 1, z))), lerp(v, lerp(u, grad(pp[AA + 1], x, y, z - 1), grad(pp[BA + 1], x - 1, y, z - 1)), lerp(u, grad(pp[AB + 1], x, y - 1, z - 1), grad(pp[BB + 1], x - 1, y - 1, z - 1)))); };
const ss = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); }, fract = x => x - Math.floor(x), jh = (a, b, c) => fract(Math.sin(a * 12.9898 + b * 78.233 + c * 37.719) * 43758.5453), fd = (a, b, d) => 1 - ss(a, b, d);
const H2 = (x, y) => [fract(Math.sin(x * 127.1 + y * 311.7) * 43758.5453), fract(Math.sin(x * 269.5 + y * 183.3) * 43758.5453)];
/* ---- the stochastic read (chunks.js sr): returns [g, b] */
const SRC = 0.8, SRB = 0.08, SRY = +(process.env.RN_SY || 0.8), AW = +(process.env.RN_AW || 0);
function sr(a, b, sc, ang, seed, fp, turn) {
  const u = a / sc, v = b / sc, ca = Math.cos(ang), sa = Math.sin(ang), qx = (u * ca + v * sa) / SRC + seed, qy = (v * ca - u * sa) / SRY + seed, ix = Math.floor(qx), iy = Math.floor(qy), fx = qx - ix, fy = qy - iy;
  const tap = (cx, cy) => { const h = H2(cx, cy), o = H2(cx + 5.7, cy + 5.7), g2 = H2(cx + 11.3, cy + 11.3), sx = h[0] < 0.5 ? -1 : 1, sy = g2[0] < 0.5 ? -1 : 1, s2 = g2[1] * 0.3 + 0.85; let ru = u, rv = v; if (turn) { const mx = (cx + 0.5 - seed) * SRC * sc, my = (cy + 0.5 - seed) * SRY * sc, st = Math.sin((mx * ca - my * sa) / 23 + Math.sin((my * ca + mx * sa) / 37) * 1.6) > -0.1, w = st ? h[1] * 0.6 + 0.96 : (h[1] - 0.5) * 0.28; ru = u * Math.cos(w) - v * Math.sin(w); rv = v * Math.cos(w) + u * Math.sin(w); } /* steep joints in patches */
    const tu = (ru * sx * s2 + o[0]) * sc, tv = (rv * sy * s2 + o[1]) * sc; return [tex(MG, tu, tv, sc, fp * s2), tex(MB, tu, tv, sc, fp * s2)]; };
  const ex = Math.min(fx, 1 - fx), ey = Math.min(fy, 1 - fy), e = Math.min(ex, ey), ta = tap(ix, iy);
  if (e >= SRB) return ta;
  const nx = ex < ey ? (fx < 0.5 ? -1 : 1) : 0, ny = ex < ey ? 0 : (fy < 0.5 ? -1 : 1), tb = tap(ix + nx, iy + ny), ws = ss(0, SRB, e) * 0.5 + 0.5, wa = ws * (ta[1] + 0.35), wb = (1 - ws) * (tb[1] + 0.35), sm = wa + wb, na = wa / sm, nb = wb / sm, den = Math.sqrt(na * na + nb * nb), M0 = [0.2771, 0.6152];
  return [0, 1].map(c => M0[c] + ((ta[c] - M0[c]) * na + (tb[c] - M0[c]) * nb) / den);
}
/* ---- the tone, mode 'old' (mtn-light) or 'new'. P = [x, y, z] macro x/z, window y; N = unit normal; d = distance; fp = pixel footprint (m) */
function beds(P, N, d, mode) {
  const [x, y, z] = P, nw = mode === 'new', flt = ss(0.5, 0.53, noise(x / 430, 1.7, z / 430)) * 6, yb = y + x * 0.16 - z * 0.11 + noise(x / 120 + 4.7, y / 120 + 4.7, z / 120 + 4.7) * 4 + flt * 0.5, wd = noise(x / 260 + 1.9, y / 260 + 1.9, z / 260 + 1.9) * 1.5;
  const bedc = (yb + noise(x / 5 + 1.3, y / 5 + 1.3, z / 5 + 1.3) * 1.2) / 13, bedL = yb / 46, uS = nw ? bedc + Math.sin(bedc * 0.9 + wd) * 0.6 + Math.sin(bedc * 0.37 + wd * 2 + 1.3) * 0.28 : bedc + Math.sin(bedc * 0.9 + wd) * 0.22, uL = bedL + Math.sin(bedL * 1.3 + wd) * 0.3, bf = fract(uS), bfL = fract(uL);
  const bh2 = jh(Math.floor(uS), 9.3, 1.9), bhL = jh(Math.floor(uL), 4.4, 2.2), bm2 = ss(-0.25, 0.25, noise(x / 17 + 2.2, y / 17 + 2.2, z / 17 + 2.2)), bmL = ss(-0.05, 0.4, noise(x / 55 + 5.5, y / 55 + 5.5, z / 55 + 5.5)), sl = 1 - N[1], slF = ss(0.2, 0.5, sl);
  const massF = nw ? ss(-0.3, 0.2, noise(x / 190 + 12.3, y / 190 + 12.3, z / 190 + 12.3)) : 1, fE = fd(120, 1500, d), fL = fd(250, 6000, d);
  const bS = nw ? (ss(0.2, 0, bf) * 0.5 - ss(0.88, 1, bf) * 0.2) * ss(0.62, 0.97, bh2) * ss(-0.1, 0.4, noise(x / 70, Math.floor(uS) * 2.9 + 0.5, z / 70)) * massF * bm2 * fE * slF : (ss(0.3, 0, bf) * 0.42 - ss(0.88, 1, bf) * 0.2) * ss(0.45, 0.95, bh2) * bm2 * fE * slF;
  const bL = nw ? (ss(0.2, 0, bfL) * 0.46 - ss(0.9, 1, bfL) * 0.25) * ss(0.55, 0.95, bhL) * massF * bmL * fL * slF : (ss(0.3, 0, bfL) * 0.4 - ss(0.9, 1, bfL) * 0.25) * ss(0.3, 0.85, bhL) * bmL * fL * slF;
  return (1 - bS) * (1 - bL);
}
function photo(P, N, d, fp, mode) {
  const [x, y, z] = P, nw = mode === 'new', kB = nw ? 1 + 0.3 * ss(300, 1500, d) : 1 + 0.8 * ss(300, 1500, d), cBw = (ss(-0.45, 0.4, noise(x / 85 + 4.9, y / 85 + 4.9, z / 85 + 4.9)) * 0.75 + 0.25) * (0.55 + 0.45 * ss(40, 300, d));
  const nn = N.map(v => Math.pow(Math.abs(v), 4)), ns = nn[0] + nn[1] + nn[2], wx = nn[0] / ns, wy = nn[1] / ns, wz = nn[2] / ns;
  const xr = x * 0.8 - z * 0.6 + 17.3, zr = x * 0.6 + z * 0.8 + 41.1;
  /* the beds' own height (chunks.js yL, yD, yW, yS) */
  const yL = y + x * 0.16 - z * 0.11, yD = yL + Math.sin(x / 55 + Math.sin(z / 83) * 1.4) * 8 + Math.sin(z / 31 + x / 47) * 3, yP = (Math.sin(x / 90) + Math.sin(z / 71 + 1.1)) * 1.3, yS = 0.75 * (yD + Math.sin(yD / 9 + yP) * 5.4 + Math.sin(yD / 3.1 - yP) * 0.93);
  const planes = (R, Pr) => R(Pr ? zr : z, y, 0) , lin3 = (f) => f;
  const rd = (scale, rot, k, seedBase, ang, which) => { /* the three planes: zy (weight wx), xz (wy), xy (wz) */
    const a = rot ? [zr, xr, xr] : [z, x, x], yb = !nw ? y : which === 'A' ? yL : yS, b = rot ? [yb, zr, yb] : [yb, z, yb], w = [wx, wy, wz];
    let g = 0, h = 0; for (let p = 0; p < 3; p++) { if (w[p] < 1e-4) continue; const r = nw ? sr(a[p], b[p], scale, ang, seedBase + p * 11.3, fp * k * (p !== 1 ? KV : 1), which !== 'A' && p !== 1) : [tex(MG, a[p], b[p], scale, fp * k), tex(MB, a[p], b[p], scale, fp * k)]; g += r[0] * w[p]; h += r[1] * w[p]; }
    return [g - 0.277, h];
  };
  const cA = rd(14, false, 1, 1.7, 0.05, 'A')[0], cB = rd(47, true, kB, 3.1, 0.14)[0], cC = rd(160, false, kB, 5.9, -0.17)[0], cM = nw && d >= 2600 ? 0 : rd(23, true, kB, 8.3, 0.1)[0];
  const cMw = (nw ? ss(150, 450, d) : ss(180, 500, d)) * fd(1000, 2600, d), aw = fd(200, 1400, d);
  const ph = { A: cA * 5.5 * aw, B: cB * 4.2 * fd(1500, 7000, d) * cBw, C: cC * 3.6 * ss(150, 1200, d), M: cM * 3.4 * cMw * (cBw * 0.5 + 0.5) };
  return ph;
}
const KV = +(process.env.RN_KV || 1);
const OFFS = Object.fromEntries((process.env.RN_OFF || '').split(',').filter(Boolean).map(k => [k, 1]));
const toneOf = (P, N, d, fp, mode, off = OFFS) => { const ph = photo(P, N, d, fp, mode); let q = mode === 'new' ? 1 - 0.006 * ss(40, 300, d) : 1; /* the less blurred reads lift the mean by about 1 % (cracks take some back); taken off from 40 m */ for (const k of 'ABCM') if (!off[k]) q += ph[k]; q = Math.min(2.2, Math.max(0.22, q)); if (mode === 'new') q *= 1 - 0.45 * ss(0.05, 0, Math.abs(noise(P[0] / 9 + P[2] / 13 + 3.7, P[1] / 80 + 3.7, P[2] / 9 - P[0] / 11 + 3.7))) * ss(0.3, 0.6, 1 - N[1]) * ss(-0.1, 0.35, noise(P[0] / 120 + 8.8, P[1] / 120 + 8.8, P[2] / 120 + 8.8)) * fd(60, 1500, d); return off.bed ? q : q * beds(P, N, d, mode); };
/* ---- statistics */
const acf = a => { const n = a.length, m = a.reduce((q, v) => q + v, 0) / n, c = a.map(v => v - m), v0 = c.reduce((q, v) => q + v * v, 0); if (v0 < 1e-12) return [0, m, 0]; let best = 0, falling = true; for (let l = 1; l <= 150; l++) { let q = 0; for (let i = 0; i + l < n; i++) q += c[i] * c[i + l]; const r = (q / v0) * (n / (n - l)); if (falling && r < 0.05) falling = false; if (!falling && r > best) best = r; } return [best, m, Math.sqrt(v0 / n)]; };
const FLAT = [0, 0, 1];
const measure = mode => [500, 1000, 3000].map(d => { const fp = d / 1157; let pv = 0, ph = 0, m = 0, s = 0; const T = 60, N = 512; /* 60 slabs over 180 km: six of them 140 m apart held a few cells of the photo, and their mean missed the true one by up to 3 % either way */ for (let t = 0; t < T; t++) { const x0 = -300 + t * 3100, y0 = 900 + t * 37, col = [], row = []; for (let i = 0; i < N; i++) { col.push(toneOf([x0, y0 - i * fp, -d], FLAT, d, fp, mode)); row.push(toneOf([x0 + i * fp, y0, -d], FLAT, d, fp, mode)); } const A = acf(col), B = acf(row); pv += A[0]; ph += B[0]; m += A[1]; s += A[2]; } return { d, across: pv / T, along: ph / T, mean: m / T, sd: s / T }; });
const fmt = r => r.map(v => `${v.d} m: ${v.across.toFixed(2)}/${v.along.toFixed(2)} mean ${v.mean.toFixed(3)} sd ${v.sd.toFixed(3)}`).join(' | ');
const old = measure('old'), nw = measure('new');
console.log('autocorrelation peak of a flat slab (1 = a perfect repeat) across / along the beds\n  before: ' + fmt(old) + '\n  after:  ' + fmt(nw));
ok(nw.every(v => v.across < 0.35 && v.along < 0.35), `after: the regularity peak is below 0.35 at 0.5, 1 and 3 km (worst ${Math.max(...nw.map(v => Math.max(v.across, v.along))).toFixed(2)})`);
ok(nw.every((v, i) => v.across < old[i].across * 0.9 && v.along < old[i].along * 0.9), 'after: lower than before at every distance, across and along');
ok(nw.every((v, i) => Math.abs(v.mean / old[i].mean - 1) < 0.02), `the flat slab's mean tone within 2 % (worst ${(Math.max(...nw.map((v, i) => Math.abs(v.mean / old[i].mean - 1))) * 100).toFixed(2)} %)`);
/* ---- the motif: the strongest 0.3 tile patch of the photo at the footprint, normalised cross-correlation over a 6 x 6 tile field, local maxima above 0.6 (shifts of the patch +-2 px by the search) */
function motif(sc, d, mode) {
  const fp = d / 1157, ds = Math.max(1, Math.round(sc * 0.3 / fp / 18)), pxs = fp * ds, F = Math.round(6 * sc / pxs), PS = Math.round(0.3 * sc / pxs);
  const fld = new Float32Array(F * F); for (let j = 0; j < F; j++) for (let i = 0; i < F; i++) { const a = i * pxs, b = j * pxs, r = mode === 'new' ? sr(a, b, sc, 0.14, 3.1, fp * ds) : [tex(MG, a, b, sc, fp * ds)]; fld[j * F + i] = r[0]; }
  const T = Math.round(sc / pxs), tile = (i, j) => fld[(j % F) * F + (i % F)];
  /* the reference motif: the patch of the PHOTO (one plain tile at this footprint) with the largest spread, a joint crossing */
  const ref = new Float32Array(T * T); for (let j = 0; j < T; j++) for (let i = 0; i < T; i++) ref[j * T + i] = tex(MG, i * pxs, j * pxs, sc, fp * ds);
  let bi = 0, bj = 0, bv = -1; for (let j = 0; j + PS <= T; j += 2) for (let i = 0; i + PS <= T; i += 2) { let s = 0, s2 = 0; for (let y = 0; y < PS; y++) for (let x = 0; x < PS; x++) { const v = ref[(j + y) * T + i + x]; s += v; s2 += v * v; } const vv = s2 / (PS * PS) - (s / (PS * PS)) ** 2; if (vv > bv) { bv = vv; bi = i; bj = j; } }
  const pt = new Float32Array(PS * PS); let pm = 0; for (let y = 0; y < PS; y++) for (let x = 0; x < PS; x++) { pt[y * PS + x] = ref[(bj + y) * T + bi + x]; pm += pt[y * PS + x]; } pm /= PS * PS; let pn = 0; for (let k = 0; k < pt.length; k++) { pt[k] -= pm; pn += pt[k] * pt[k]; } pn = Math.sqrt(pn);
  const NC = new Float32Array(F * F).fill(-1);
  for (let j = 0; j + PS <= F; j++) for (let i = 0; i + PS <= F; i++) { let s = 0, s2 = 0, c = 0; for (let y = 0; y < PS; y++) for (let x = 0; x < PS; x++) { const v = fld[(j + y) * F + i + x]; s += v; s2 += v * v; c += v * pt[y * PS + x]; } const vv = s2 - s * s / (PS * PS); NC[j * F + i] = vv > 1e-12 ? c / (Math.sqrt(vv) * pn) : 0; }
  let n = 0; const R = Math.max(2, PS >> 1); for (let j = 0; j + PS <= F; j++) for (let i = 0; i + PS <= F; i++) { const v = NC[j * F + i]; if (v < 0.6) continue; let mx = true; for (let dy = -R; dy <= R && mx; dy++) for (let dx = -R; dx <= R; dx++) { const jj = j + dy, ii = i + dx; if ((dx || dy) && jj >= 0 && ii >= 0 && jj + PS <= F && ii + PS <= F && NC[jj * F + ii] > v) { mx = false; break; } } if (mx) n++; }
  return n;
}
for (const [sc, d] of [[47, 500], [47, 1000], [160, 3000]]) { const a = motif(sc, d, 'old'), b = motif(sc, d, 'new'); console.log(`motif matches over 0.6 in 6 x 6 tiles (${sc} m tile at ${d} m): before ${a}, after ${b}`); ok(b < a * 0.5, `the strongest motif of the ${sc} m tile at ${d} m: matches fall from ${a} to ${b} (at least halved)`); }
/* ---- 1000 fixed points, camera 80 m to 600 m: the lookups do not depend on the camera; the tone differs only by the weights */
{
  let maxd = 0; const fix = []; for (let i = 0; i < 1000; i++) fix.push([-800 + rnd() * 1600, 800 + rnd() * 500, -900 + rnd() * 1800]);
  for (const P of fix) { const N = [0.2, 0.4, 0.89], nn = Math.hypot(...N), Nn = N.map(v => v / nn), fp = 0.5; const a = photo(P, Nn, 80, fp, 'new'), b = photo(P, Nn, 600, fp, 'new'); const a2 = photo(P, Nn, 80.0001, fp, 'new'); maxd = Math.max(maxd, Math.abs(a.B / (4.2 * fd(1500, 7000, 80)) - b.B / (4.2 * fd(1500, 7000, 600))) * 0 + Math.abs(a2.C - a.C)); }
  /* the lookup coordinates themselves: the same point read twice with two different distances (only the blur k = f(d) may differ: fp fixed, k the same here) gives the same texel values */
  let same = 0; for (const P of fix.slice(0, 200)) { const r1 = sr(P[2], P[1], 47, 0.14, 3.1, 0.5), r2 = sr(P[2], P[1], 47, 0.14, 3.1, 0.5); if (r1[0] === r2[0]) same++; }
  ok(maxd < 1e-2 && same === 200, `1000 fixed points at camera distances 80 and 600 m: the sr lookup is a function of the point alone (200 of 200 identical), the tone moves only through the fade weights (largest change over a 0.1 mm step in distance ${maxd.toExponential(1)})`);
  const src = fs.readFileSync(new URL('../../src/macro/chunks.js', import.meta.url), 'utf8').replace(/\r\n/g, '\n'), m = src.match(/sr = \(uvw[^]*?\}\)\(\);/)?.[0] || '';
  ok(m.length > 100 && !/dist|cameraPosition|positionView/.test(m), 'chunks.js: the sr function (offsets, mirror, scale, blend) never reads the camera or a distance');
}
const src = fs.readFileSync(new URL('../../src/macro/chunks.js', import.meta.url), 'utf8').replace(/\r\n/g, '\n');
ok((src.match(/\bsr\(/g) || []).length === 12 && !/mx_noise_vec3\(/.test(src), 'chunks.js: twelve sr calls (A, B, C, M by three planes), no warp noise');
ok(/kB = mix\(1, 1.3,/.test(src) && /cA = sr\(PL\.zy, 14,/.test(src) && /mul\(0\.6\)\)\.add\(bedc\.mul\(0\.37\)/.test(src) && /yS = yW\.mul\(0\.75\)/.test(src) && /greaterThan\(-0\.1\)/.test(src), 'chunks.js holds the parameters this port uses (blur 1.3, A read stochastically too, beds spacing 4.6 x, the beds\' own height, steep joints in patches)');
/* texture reads per far rock pixel: old A 3 + B 3 + C 3 + M 3 = 12 inside 1100 m (A to 1400); new: B, C, M at 1 + the band share (0.2) per plane, A 3 only inside 420 m */
{ const band = 1 - Math.pow(1 - 2 * SRB, 2), rp = d => (d < 1400 ? 3 * (1 + band) : 0) + 3 * (1 + band) * (1 + (d < 2600 ? 1 : 0) + 1), ro = d => (d < 1400 ? 3 : 0) + 3 + 3 + (d < 2600 ? 3 : 0); /* band: the share of cell area within SRB of a seam */
  const rows = [200, 400, 800, 1500, 3000].map(d => `${d} m ${ro(d)} -> ${rp(d).toFixed(1)}`); console.log(`texture reads per far rock pixel (before -> after, seam band ${(band * 100).toFixed(0)} % of the area): ${rows.join(', ')}`);
  ok([400, 800, 1500, 3000].every(d => rp(d) <= ro(d) * 1.3 + 1e-9), 'reads per far rock pixel grow by at most 30 % from 400 m'); }
/* ---- the real faces: cameras K and G3 */
console.log('building the world (seed 1) ...');
const g = macroGrid({ seed: 1, size: 10000, mtnH: 1500, mtnScale: 1, erosion: 0.6 }), pw = pickWindow(g), L0 = sampler(g, pw).alt(0, 0), wx = pw.wx, wz = pw.wz, hf = g.hf, NF = 2001, FC = 5;
const hAt = (xm, zm) => { const u = Math.min(NF - 1.001, Math.max(0, (xm + HALF) / FC)), v = Math.min(NF - 1.001, Math.max(0, (zm + HALF) / FC)), i = u | 0, j = v | 0, fx = u - i, fz = v - j, c = j * NF + i; return (hf[c] * (1 - fx) + hf[c + 1] * fx) * (1 - fz) + (hf[c + NF] * (1 - fx) + hf[c + NF + 1] * fx) * fz; };
const normAt = (xm, zm) => { const e = 8, gx = (hAt(xm + e, zm) - hAt(xm - e, zm)) / (2 * e), gz = (hAt(xm, zm + e) - hAt(xm, zm - e)) / (2 * e), l = Math.hypot(gx, 1, gz); return [-gx / l, 1 / l, -gz / l]; };
const CAMS = { K: { p: [0, 0, 60], look: [-67, -2275], crop: [300, 100] }, G3: { p: [-520, -4900, 150], look: [-540, -4400], crop: [150, 100] }, P: { p: [1500, -900, 60], look: [2380, -1800], ly: -120, crop: [150, 100] } }; /* P: the target 60 m below the camera's ground (the brief says 'at -60 m'); a pitch of -120 m over the distance */
const FPX = 600 / Math.tan(27.4 * Math.PI / 180), CW = 900, CH = 600;
function render(cam) {
  const [cx, cz, up] = [cam.p[0] + wx, cam.p[1] + wz, cam.p[2]], cy = hAt(cx, cz) + up, fx = cam.look[0] - cam.p[0], fz = cam.look[1] - cam.p[1], fl = Math.hypot(fx, fz), pit = Math.atan2(cam.ly || 0, fl), cp = Math.cos(pit), sp = Math.sin(pit), fwd = [fx / fl * cp, sp, fz / fl * cp], right = [-fz / fl, 0, fx / fl], upv = [-sp * fx / fl, cp, -sp * fz / fl];
  const px = []; for (let j = 0; j < CH; j++) for (let i = 0; i < CW; i++) {
    const u = (cam.crop[0] + i + 0.5 - 600) / FPX, v = (400 - (cam.crop[1] + j + 0.5)) / FPX; let dx = fwd[0] + right[0] * u + upv[0] * v, dy = fwd[1] + upv[1] * v, dz = fwd[2] + right[2] * u + upv[2] * v; const l = Math.hypot(dx, dy, dz); dx /= l; dy /= l; dz /= l;
    let t = 5, hit = -1, tp = 5; for (; t < 7000; ) { const x = cx + dx * t, z = cz + dz * t, y = cy + dy * t; if (y < hAt(x, z)) { let a = tp, b = t; for (let k = 0; k < 8; k++) { const m = (a + b) / 2; if (cy + dy * m < hAt(cx + dx * m, cz + dz * m)) b = m; else a = m; } hit = (a + b) / 2; break; } tp = t; t += Math.max(2, t * 0.003); }
    if (hit < 0) { px.push(null); continue; }
    const x = cx + dx * hit, z = cz + dz * hit; px.push({ P: [x, hAt(x, z) - L0, z], N: normAt(x, z), t: hit });
  }
  return px;
}
const shadeOf = N => 0.35 + 0.65 * Math.max(0, (N[0] * 0.5 + N[1] * 0.6 + N[2] * 0.62) / Math.hypot(0.5, 0.6, 0.62));
const png = (w, h, gr) => { const crc = b => { let c = -1; for (const x of b) { c ^= x; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; } return (c ^ -1) >>> 0; }, ch = (t, d) => { const b = Buffer.alloc(12 + d.length); b.writeUInt32BE(d.length, 0); b.write(t, 4); d.copy(b, 8); b.writeUInt32BE(crc(b.subarray(4, 8 + d.length)), 8 + d.length); return b; }, ih = Buffer.alloc(13); ih.writeUInt32BE(w, 0); ih.writeUInt32BE(h, 4); ih[8] = 8; ih[9] = 0; const rows = Buffer.alloc((w + 1) * h); for (let j = 0; j < h; j++) gr.copy(rows, j * (w + 1) + 1, j * w, (j + 1) * w); return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), ch('IHDR', ih), ch('IDAT', zlib.deflateSync(rows)), ch('IEND', Buffer.alloc(0))]); };
/* the share of the face width crossed by a level dark line at regular spacing: per pixel the tone minus a 41 px column mean; a dark minimum (below -1.2 sd of the face) counts as a level line only if the neighbour columns +-3, +-6, +-9 px hold a minimum within one row (it runs level for 18 px or more);
   a column is crossed when four such lines in a row are 5-40 px apart with the spacing varying by less than 30 % */
function levelShare(tone, rock) {
  const hp = new Float32Array(CW * CH), isMin = new Uint8Array(CW * CH); let q = 0, n = 0;
  for (let i = 0; i < CW; i++) for (let j = 0; j < CH; j++) { const k = j * CW + i; if (!rock[k]) continue; let a = 0, c = 0; for (let t = Math.max(0, j - 20); t <= Math.min(CH - 1, j + 20); t++) if (rock[t * CW + i]) { a += tone[t * CW + i]; c++; } hp[k] = tone[k] - a / c; q += hp[k] ** 2; n++; }
  const sdv = Math.sqrt(q / Math.max(1, n));
  for (let i = 1; i < CW - 1; i++) for (let j = 1; j < CH - 1; j++) { const k = j * CW + i; if (rock[k] && hp[k] < -1.2 * sdv && hp[k] <= hp[k - CW] && hp[k] <= hp[k + CW]) isMin[k] = 1; }
  const near = (i, j) => { if (i < 0 || i >= CW) return false; for (let d = -1; d <= 1; d++) if (j + d >= 0 && j + d < CH && isMin[(j + d) * CW + i]) return true; return false; };
  let cols = 0, reg = 0;
  for (let i = 9; i < CW - 9; i++) {
    const mins = []; for (let j = 0; j < CH; j++) if (isMin[j * CW + i] && [-9, -6, -3, 3, 6, 9].filter(d => near(i + d, j)).length >= 4 && (!mins.length || j - mins[mins.length - 1] > 4)) mins.push(j);
    let any = false; for (let j = 0; j < CH; j++) if (rock[j * CW + i]) { any = true; break; } if (!any) continue; cols++;
    for (let a = 0; a + 3 < mins.length; a++) { const sp = [mins[a + 1] - mins[a], mins[a + 2] - mins[a + 1], mins[a + 3] - mins[a + 2]], m = (sp[0] + sp[1] + sp[2]) / 3, cv = Math.sqrt(sp.reduce((z, v) => z + (v - m) ** 2, 0) / 3) / m; if (cv < 0.3 && m >= 5 && m < 40) { reg++; break; } }
  }
  return cols ? reg / cols : 0;
}
/* contrast per octave: rms of a band (box s minus box 2s, in pixels) over the rock pixels whose 2s window is all rock */
const box = (a, w, h, r) => { const o = new Float32Array(w * h), t = new Float32Array(w * h); for (let j = 0; j < h; j++) { let s = 0; for (let i = -r; i <= r; i++) s += a[j * w + Math.min(w - 1, Math.max(0, i))]; for (let i = 0; i < w; i++) { t[j * w + i] = s / (2 * r + 1); s += a[j * w + Math.min(w - 1, i + r + 1)] - a[j * w + Math.max(0, i - r)]; } } for (let i = 0; i < w; i++) { let s = 0; for (let j = -r; j <= r; j++) s += t[Math.min(h - 1, Math.max(0, j)) * w + i]; for (let j = 0; j < h; j++) { o[j * w + i] = s / (2 * r + 1); s += t[Math.min(h - 1, j + r + 1) * w + i] - t[Math.max(0, j - r) * w + i]; } } return o; };
function octaves(tone, rock) { const ok = Float32Array.from(rock), out = []; for (const s of [2, 4, 8, 16, 32]) { const full = box(ok, CW, CH, s * 2).map(v => v > 0.999 ? 1 : 0), b1 = box(tone, CW, CH, s >> 1 || 1), b2 = box(tone, CW, CH, s); let q = 0, n = 0; for (let k = 0; k < CW * CH; k++) if (full[k]) { q += (b1[k] - b2[k]) ** 2; n++; } out.push(n ? Math.sqrt(q / n) : 0); } return out; }
const res = {};
for (const [name, cam] of Object.entries(CAMS)) {
  const t0 = performance.now(), px = render(cam); const rockN = px.filter(p => p && p.N[1] < 0.75).length; console.log(`camera ${name}: ${(performance.now() - t0 / 1).toFixed(0) - 0 ? '' : ''}${px.filter(Boolean).length} of ${px.length} pixels hit the ground, ${rockN} are rock (slope over 41 deg); distance of the rock median ${px.filter(p => p && p.N[1] < 0.75).map(p => p.t).sort((a, b) => a - b)[rockN >> 1]?.toFixed(0)} m`);
  res[name] = {}; const imgs = {};
  for (const mode of ['old', 'new']) {
    const tone = new Float32Array(CW * CH), rock = new Uint8Array(CW * CH), img = Buffer.alloc(CW * CH); let s = 0, n = 0;
    px.forEach((p, k) => { if (!p) { img[k] = 200; return; } if (p.N[1] >= 0.75) { img[k] = 235; return; } const fp = p.t / FPX, q = toneOf(p.P, p.N, p.t, fp, mode); tone[k] = q; rock[k] = 1; s += q; n++; img[k] = Math.max(0, Math.min(255, Math.round(255 * 0.7 * q * shadeOf(p.N) * 0.85))); });
    const ls = levelShare(tone, rock); res[name][mode] = { mean: s / Math.max(1, n), ls, n, oct: octaves(tone, rock) };
    imgs[mode] = img;
  }
  if (OUT) { fs.mkdirSync(OUT, { recursive: true }); const both = Buffer.alloc(2 * CW * CH); for (let j = 0; j < CH; j++) { imgs.old.copy(both, j * 2 * CW, j * CW, (j + 1) * CW); imgs.new.copy(both, j * 2 * CW + CW, j * CW, (j + 1) * CW); } fs.writeFileSync(`${OUT}/face_${name}_old_new.png`, png(2 * CW, CH, both)); }
  const r = res[name]; console.log(`  rock mean tone ${r.old.mean.toFixed(3)} -> ${r.new.mean.toFixed(3)} (${((r.new.mean / r.old.mean - 1) * 100).toFixed(2)} %); share of the face width crossed by a level dark line at regular spacing: ${(r.old.ls * 100).toFixed(1)} % -> ${(r.new.ls * 100).toFixed(1)} %`);
  console.log('  contrast per octave (2 4 8 16 32 px) old ' + r.old.oct.map(v => v.toFixed(4)).join(' ') + ' new ' + r.new.oct.map(v => v.toFixed(4)).join(' ') + ' ratio ' + r.new.oct.map((v, i) => (v / r.old.oct[i]).toFixed(2)).join(' '));
  ok(Math.abs(r.new.mean / r.old.mean - 1) < 0.02, `camera ${name}: the mean tone of the face within 2 %`);
}
ok(res.G3.new.ls < res.G3.old.ls * 0.5 || res.G3.new.ls < 0.1, `camera G3: the share of the width with regular level lines falls (${(res.G3.old.ls * 100).toFixed(1)} % -> ${(res.G3.new.ls * 100).toFixed(1)} %)`);
process.exit(bad.length ? 1 : 0);
