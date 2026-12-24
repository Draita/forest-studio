/* node tools/graph/macro-towerface-look.mjs [outDir] : coloured 900 x 600 crops (old | new) of the real map faces at cameras P, G3 and K, front sun and side sun, and what makes the pattern on a face
   (photo tiling, beds, cracks, facets, relief): the band variance with each part switched off. A node port of the rock tone terms (the rocknet port) plus the towerface rules (crack strength by form, facet colour, snow held by hollows / lee / ledge sheets)
   with the 5 m map standing in for the shader curvature data (cvx = height - mean of 4 at 20 m, over 20; rib = same at 80 m, over 60: scaled so the values spread over about +-1 as the shader's do; the real gs4.z / fs.w scale is NOT known to me); no shadows, a Lambert sun and a flat sky. NOT the GPU picture. */
import fs from 'node:fs';
import zlib from 'node:zlib';
import { execFileSync } from 'node:child_process';
import { macroGrid, HALF } from '../../src/macro/height.js';
import { blur as fblur } from '../../src/macro/fine.js';
import { N as GN, CELL as GCELL } from '../../src/macro/height.js';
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
function sr(a, b, sc, ang, seed, fp) {
  const u = a / sc, v = b / sc, ca = Math.cos(ang), sa = Math.sin(ang), qx = (u * ca + v * sa) / SRC + seed, qy = (v * ca - u * sa) / SRY + seed, ix = Math.floor(qx), iy = Math.floor(qy), fx = qx - ix, fy = qy - iy;
  const tap = (cx, cy) => { const h = H2(cx, cy), o = H2(cx + 5.7, cy + 5.7), g2 = H2(cx + 11.3, cy + 11.3), sx = h[0] < 0.5 ? -1 : 1, sy = g2[0] < 0.5 ? -1 : 1, s2 = g2[1] * 0.3 + 0.85, tu = (u * sx * s2 + o[0]) * sc, tv = (v * sy * s2 + o[1]) * sc; return [tex(MG, tu, tv, sc, fp * s2), tex(MB, tu, tv, sc, fp * s2)]; };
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
  const planes = (R, Pr) => R(Pr ? zr : z, y, 0) , lin3 = (f) => f;
  const rd = (scale, rot, k, seedBase, ang, which) => { /* the three planes: zy (weight wx), xz (wy), xy (wz) */
    const a = rot ? [zr, xr, xr] : [z, x, x], b = rot ? [y, zr, y] : [y, z, y], w = [wx, wy, wz];
    let g = 0, h = 0; for (let p = 0; p < 3; p++) { if (w[p] < 1e-4) continue; const r = nw ? sr(a[p], b[p], scale, ang, seedBase + p * 11.3, fp * k * (p !== 1 ? KV : 1)) : [tex(MG, a[p], b[p], scale, fp * k), tex(MB, a[p], b[p], scale, fp * k)]; g += r[0] * w[p]; h += r[1] * w[p]; }
    return [g - 0.277, h];
  };
  const cA = rd(14, false, 1, 1.7, 0.05, 'A')[0], cB = rd(47, true, kB, 3.1, 0.14)[0], cC = rd(160, false, kB, 5.9, -0.17)[0], cM = nw && d >= 2600 ? 0 : rd(23, true, kB, 8.3, 0.1)[0];
  const cMw = (nw ? ss(150, 450, d) : ss(180, 500, d)) * fd(1000, 2600, d), aw = fd(200, 1400, d);
  const ph = { A: cA * 5.5 * aw, B: cB * 4.2 * fd(1500, 7000, d) * cBw, C: cC * 3.6 * ss(150, 1200, d), M: cM * 3.4 * cMw * (cBw * 0.5 + 0.5) };
  return ph;
}
const NOH = process.env.RN_NOH || '';
const KV = +(process.env.RN_KV || 1);
const OFFS = Object.fromEntries((process.env.RN_OFF || '').split(',').filter(Boolean).map(k => [k, 1]));
const toneOf = (P, N, d, fp, mode, off = OFFS) => { const ph = photo(P, N, d, fp, mode); let q = mode === 'new' ? 1 - 0.006 * ss(40, 300, d) : 1; /* the less blurred reads lift the mean by about 1 % (cracks take some back); taken off from 40 m */ for (const k of 'ABCM') if (!off[k]) q += ph[k]; q = Math.min(2.2, Math.max(0.22, q)); if (mode === 'new') q *= 1 - 0.45 * ss(0.05, 0, Math.abs(noise(P[0] / 9 + P[2] / 13 + 3.7, P[1] / 80 + 3.7, P[2] / 9 - P[0] / 11 + 3.7))) * ss(0.3, 0.6, 1 - N[1]) * ss(-0.1, 0.35, noise(P[0] / 120 + 8.8, P[1] / 120 + 8.8, P[2] / 120 + 8.8)) * fd(60, 1500, d); return off.bed ? q : q * beds(P, N, d, mode); };
/* ---- statistics */
console.log('building the world (seed 1) ...');
const g = macroGrid({ seed: 1, size: 10000, mtnH: 1500, mtnScale: 1, erosion: 0.6 }), pw = pickWindow(g), L0 = sampler(g, pw).alt(0, 0), wx = pw.wx, wz = pw.wz, hf = g.hf, NF = 2001, FC = 5;
const hAt = (xm, zm) => { const u = Math.min(NF - 1.001, Math.max(0, (xm + HALF) / FC)), v = Math.min(NF - 1.001, Math.max(0, (zm + HALF) / FC)), i = u | 0, j = v | 0, fx = u - i, fz = v - j, c = j * NF + i; return (hf[c] * (1 - fx) + hf[c + 1] * fx) * (1 - fz) + (hf[c + NF] * (1 - fx) + hf[c + NF + 1] * fx) * fz; };
const normAt = (xm, zm) => { const e = 8, gx = (hAt(xm + e, zm) - hAt(xm - e, zm)) / (2 * e), gz = (hAt(xm, zm + e) - hAt(xm, zm - e)) / (2 * e), l = Math.hypot(gx, 1, gz); return [-gx / l, 1 / l, -gz / l]; };
const CAMS = { K: { p: [0, 0, 60], look: [-67, -2275], crop: [300, 100] }, G3: { p: [-520, -4900, 150], look: [-540, -4400], crop: [150, 100] }, G10: { p: [-534.67, -4434.28, 44.82], look: [-542.07, -4426.96], tgtY: 7.97, focal: 28, crop: [150, 100] }, P: { p: [1500, -900, 60], look: [2380, -1800], fit85: 1, crop: [150, 100] } }; /* P: the target 60 m below the camera's ground (the brief says 'at -60 m'); a pitch of -120 m over the distance */
let FPX = 1166; const CW = 900, CH = 600, HK = +(process.env.RN_HK || 0.3);
function render(cam) {
  FPX = 600 * (cam.focal || 35) / 18;
  const [cx, cz, up] = [cam.p[0] + wx, cam.p[1] + wz, cam.p[2]], cy = hAt(cx, cz) + up, fx = cam.look[0] - cam.p[0], fz = cam.look[1] - cam.p[1], fl = Math.hypot(fx, fz), pit = cam.tgtY !== undefined ? Math.atan2(hAt(cam.look[0] + wx, cam.look[1] + wz) + cam.tgtY - cy, fl) : cam.fit85 ? (() => { let best = -9; for (let t = 1000; t < 1700; t += 10) for (let s = -80; s <= 80; s += 10) { const x = cx + fx / fl * t - fz / fl * s, z = cz + fz / fl * t + fx / fl * s; best = Math.max(best, Math.atan2(hAt(x, z) - cy, t)); } return best - 85 / FPX; })() : Math.atan2(cam.ly || 0, fl), cp = Math.cos(pit), sp = Math.sin(pit), fwd = [fx / fl * cp, sp, fz / fl * cp], right = [-fz / fl, 0, fx / fl], upv = [-sp * fx / fl, cp, -sp * fz / fl];
  const px = []; for (let j = 0; j < CH; j++) for (let i = 0; i < CW; i++) {
    const u = (cam.crop[0] + i + 0.5 - 600) / FPX, v = (400 - (cam.crop[1] + j + 0.5)) / FPX; let dx = fwd[0] + right[0] * u + upv[0] * v, dy = fwd[1] + upv[1] * v, dz = fwd[2] + right[2] * u + upv[2] * v; const l = Math.hypot(dx, dy, dz); dx /= l; dy /= l; dz /= l;
    let t = 5, hit = -1, tp = 5; for (; t < 7000; ) { const x = cx + dx * t, z = cz + dz * t, y = cy + dy * t; if (y < hAt(x, z)) { let a = tp, b = t; for (let k = 0; k < 8; k++) { const m = (a + b) / 2; if (cy + dy * m < hAt(cx + dx * m, cz + dz * m)) b = m; else a = m; } hit = (a + b) / 2; break; } tp = t; t += Math.max(2, t * 0.003); }
    if (hit < 0) { px.push(null); continue; }
    const x = cx + dx * hit, z = cz + dz * hit; px.push({ P: [x, hAt(x, z) - L0, z], N: normAt(x, z), t: hit });
  }
  return px;
}
const shadeOf = N => 0.35 + 0.65 * Math.max(0, (N[0] * 0.5 + N[1] * 0.6 + N[2] * 0.62) / Math.hypot(0.5, 0.6, 0.62));

/* ---- towerface: the form terms from the 5 m map (stand-ins for the shader's gs4.z / fs.z, fs.w): cvx > 0 convex, rib > 0 on a rib; dd = the downhill direction */
/* the REAL fields, filled as chunks.js fillGrad / fillFine do: fs.z = hf - blur(hf, 2), fs.w = hf - blur(hf, 8) (5 m grid); gs4.z = the 3x3 mean of (mean of the 4 neighbours 80 m away - h) on the 20 m grid */
const FZ = (() => { const b = fblur(hf, 2); return Float32Array.from(hf, (v, i) => v - b[i]); })(), FW = (() => { const b = fblur(hf, 8); return Float32Array.from(hf, (v, i) => v - b[i]); })();
const GZ = (() => { const h = g.h, at = (i, j) => h[Math.min(GN - 1, Math.max(0, j)) * GN + Math.min(GN - 1, Math.max(0, i))], c = new Float32Array(GN * GN), o = new Float32Array(GN * GN); for (let j = 0; j < GN; j++) for (let i = 0; i < GN; i++) c[j * GN + i] = -(at(i, j) * 4 - at(i + 4, j) - at(i - 4, j) - at(i, j + 4) - at(i, j - 4)) / 4; for (let j = 0; j < GN; j++) for (let i = 0; i < GN; i++) { let t = 0; for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) t += c[Math.min(GN - 1, Math.max(0, j + dj)) * GN + Math.min(GN - 1, Math.max(0, i + di))]; o[j * GN + i] = t / 9; } return o; })();
const fAt = (A, x, z) => A[Math.min(NF - 1, Math.max(0, Math.round((z + HALF) / FC))) * NF + Math.min(NF - 1, Math.max(0, Math.round((x + HALF) / FC)))];
const gAt = (x, z) => { const u = Math.min(GN - 1.001, Math.max(0, (x + HALF) / GCELL + 0.5 - 0.5)), v = Math.min(GN - 1.001, Math.max(0, (z + HALF) / GCELL)), i = u | 0, j = v | 0, fx = u - i, fz = v - j, c = j * GN + i; return (GZ[c] * (1 - fx) + GZ[c + 1] * fx) * (1 - fz) + (GZ[c + GN] * (1 - fx) + GZ[c + GN + 1] * fx) * fz; };
const realRib = (x, z) => Math.max(-1.5, Math.min(1.5, fAt(FZ, x, z) / 3 + fAt(FW, x, z) / 11)), realCvx = (x, z) => gAt(x, z) / 22;
const mean4 = (x, z, r) => (hAt(x + r, z) + hAt(x - r, z) + hAt(x, z + r) + hAt(x, z - r)) / 4;
const cvxP = (x, z) => (hAt(x, z) - mean4(x, z, 20)) / 20, ribP = (x, z) => Math.max(-1.5, Math.min(1.5, (hAt(x, z) - mean4(x, z, 80)) / 60));
const thB = 1 - Math.cos(44 * Math.PI / 180), n3 = (x, y, z) => noise(x, y, z);
const ribS = (x, z, fp) => { const s = Math.max(5, fp), k = [-1, 0, 1]; let a = 0; for (const i of k) for (const j of k) a += realRib(x + i * s, z + j * s); return a / 9; }; /* the shader reads fs through mips: averaged over the pixel */
const formQ = (cI, cvx) => 0.12 + 0.88 * Math.max(ss(0.1, -0.5, cI), ss(1.5, 3, Math.abs(cvx)));
function holdOf(P, N, d, cI, mode) {
  if (mode === 'old') return 0; const [x, y, z] = P, dl = Math.hypot(N[0], N[2]) || 1, dd = [N[0] / dl, N[2] / dl];
  const tilt = y + x * n3(x / 60 + 2.2, y / 60 + 2.2, z / 60 + 2.2) * 0.9 - z * 0.3, ledge = (ss(0, 0.7, n3(x / 14 + 5.1, tilt / 3.2 + 5.1, z / 14 + 5.1)) * fd(500, 1100, d) + ss(0, 0.7, n3(x / 44 + 9.3, tilt / 10 + 9.3, z / 44 + 9.3)) * ss(300, 900, d) * fd(2800, 5000, d)) * ss(-0.2, 0.3, n3(x / 30 + 7.7, y / 30 + 7.7, z / 30 + 7.7)) * ss(0.2, -0.4, cI) * 0.4 * (NOH.includes('ledge') ? 0 : 1);
  return Math.min(1, Math.max(0, ss(-0.1, -0.8, cI) * 0.5 * (NOH.includes('hollow') ? 0 : 1) + ss(0.1, 0.8, dd[0] * 0.8 + dd[1] * 0.6) * 0.12 + ledge)) * ss(150, 700, d);
}
function surf(p, mode, off = {}) { /* -> { rockW, alb:[r,g,b], N } */
  const { P, N, t: d } = p, [x, y, z] = P, xm = x, zm = z, cvx = realCvx(x, z), rib = ribS(x, z, d / FPX), cI = rib * 0.2 - cvx * 0.45, N60 = normAt60(x, z), slB = 1 - N60[1], hold = holdOf(P, N60, d, cI, mode);
  const xN0 = slB - thB, xN = xN0 - hold * HK * ss(0, 0.06, xN0), rockW = ss(-0.012, 0.012, xN), fp = d / FPX, fq = mode === 'new' ? formQ(cI, cvx) : 1, qd = ss(700, 1300, d);
  let q = 1; if (!off.photo) { const ph = photo(P, N, d, fp, mode); const lq = (v, k) => mode === 'new' ? Math.max(0, v) * (1 + (fq * 0.4 + 0.6 - 1) * qd) + Math.min(0, v) * ((fq * 0.1 + 0.9) * (1 - qd) + (fq * (1 - k) + k) * qd) : v; q += lq(ph.A, 0.1) + lq(ph.B, 0.08) + lq(ph.C, 0.12) + lq(ph.M, 0.1); if (mode === 'new') q -= 0.006 * ss(40, 300, d); } q = Math.min(2.2, Math.max(0.22, q));
  if (mode === 'new' && !off.crack) q *= 1 - 0.55 * fq * ss(0.05, 0, Math.abs(n3(x / 9 + z / 13 + 3.7, y / 80 + 3.7, z / 9 - x / 11 + 3.7))) * ss(0.3, 0.6, 1 - N[1]) * ss(-0.1, 0.35, n3(x / 120 + 8.8, y / 120 + 8.8, z / 120 + 8.8)) * fd(60, 1500, d);
  if (!off.bed) q *= beds(P, N, d, mode);
  let f = [1, 1, 1];
  if (mode === 'new' && !off.facet) { const facS = N[0] * -0.62 + N[1] * 0.2 + N[2] * 0.76, facN = d < 9000 ? n3(x / 38 + 21.7, y / 22 + 21.7, z / 38 + 21.7) : 0, facT = Math.max(-1, Math.min(1, facS * 1.3 + facN * 0.6)), b = (1 + facS * 0.3 + facN * 0.12) * (1 - ss(0.05, 0.8, -cI) * 0.24) * 1.1; f = [(1 + facT * 0.025) * b, (1 + facT * 0.005) * b, (1 - facT * 0.025) * b].map(v => 1 + (v * 1 - 1) * ss(40, 250, d)); }
  const cvxT = ss(-0.5, 0.5, cvx), tint = [1.02 + (0.98 - 1.02) * cvxT, 1, 0.98 + (1.02 - 0.98) * cvxT], bri = 0.92 + 0.18 * ss(-0.6, 0.7, cvx);
  return { rockW, alb: [0.185 * tint[0] * q * bri * f[0], 0.178 * tint[1] * q * bri * f[1], 0.168 * tint[2] * q * bri * f[2]], N };
}
const normAt60 = (xm, zm) => { const e = 30, gx = (hAt(xm + e, zm) - hAt(xm - e, zm)) / (2 * e), gz = (hAt(xm, zm + e) - hAt(xm, zm - e)) / (2 * e), l = Math.hypot(gx, 1, gz); return [-gx / l, 1 / l, -gz / l]; };
const pngRGB = (w, h, rgb) => { const T = []; for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; T.push(c >>> 0); } const crc = b => { let c = -1; for (const x of b) c = T[(c ^ x) & 255] ^ (c >>> 8); return (c ^ -1) >>> 0; }, ch = (t, d) => { const b = Buffer.alloc(12 + d.length); b.writeUInt32BE(d.length, 0); b.write(t, 4); d.copy(b, 8); b.writeUInt32BE(crc(b.subarray(4, 8 + d.length)), 8 + d.length); return b; }, ih = Buffer.alloc(13); ih.writeUInt32BE(w, 0); ih.writeUInt32BE(h, 4); ih[8] = 8; ih[9] = 2; const rows = Buffer.alloc((w * 3 + 1) * h); for (let j = 0; j < h; j++) rgb.copy(rows, j * (w * 3 + 1) + 1, j * w * 3, (j + 1) * w * 3); return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), ch('IHDR', ih), ch('IDAT', zlib.deflateSync(rows)), ch('IEND', Buffer.alloc(0))]); };
const SNOW = [0.62, 0.65, 0.7], SKY = [0.78, 0.8, 0.84];
function shade(px, mode, sun, off, camDir) { /* -> Buffer rgb, luminance array for rock */
  const out = Buffer.alloc(CW * CH * 3), lum = new Float32Array(CW * CH), rk = new Uint8Array(CW * CH);
  const [fx, fz] = camDir, L = sun === 'front' ? [-fx * 0.82, 0.57, -fz * 0.82] : [-fz * 0.82, 0.45, fx * 0.82];
  px.forEach((p, k) => { let c = SKY; if (p) { const s = surf(p, mode, off), N = p.N, nl = Math.max(0, N[0] * L[0] + N[1] * L[1] + N[2] * L[2]), li = 0.32 + 1.0 * nl, a = s.alb, r = [0, 1, 2].map(i => (a[i] * s.rockW + SNOW[i] * (1 - s.rockW)) * li); const hz = 1 - Math.exp(-p.t / 7000); c = r.map((v, i) => { v = Math.pow(Math.min(1, v * 1.15), 1 / 2.2); return v * (1 - hz) + SKY[i] * hz; }); lum[k] = c[0] * 0.3 + c[1] * 0.59 + c[2] * 0.11; rk[k] = s.rockW > 0.5 ? 1 : 0; } c.forEach((v, i) => out[k * 3 + i] = Math.round(255 * Math.min(1, v))); });
  return { out, lum, rk };
}
const blur = (a, r) => { const o = new Float32Array(CW * CH), t = new Float32Array(CW * CH); for (let j = 0; j < CH; j++) { let s = 0; for (let i = -r; i <= r; i++) s += a[j * CW + Math.min(CW - 1, Math.max(0, i))]; for (let i = 0; i < CW; i++) { t[j * CW + i] = s / (2 * r + 1); s += a[j * CW + Math.min(CW - 1, i + r + 1)] - a[j * CW + Math.max(0, i - r)]; } } for (let i = 0; i < CW; i++) { let s = 0; for (let j = -r; j <= r; j++) s += t[Math.min(CH - 1, Math.max(0, j)) * CW + i]; for (let j = 0; j < CH; j++) { o[j * CW + i] = s / (2 * r + 1); s += t[Math.min(CH - 1, j + r + 1) * CW + i] - t[Math.max(0, j - r) * CW + i]; } } return o; };
const bandSd = (lum, rk, r1, r2) => { const a = blur(lum, r1), b = blur(lum, r2); let q = 0, n = 0; for (let k = 0; k < CW * CH; k++) if (rk[k]) { q += (a[k] - b[k]) ** 2; n++; } return n ? Math.sqrt(q / n) : 0; };
const quiet = (lum, rk) => { const a = blur(lum, 2), b = blur(lum, 6), inner = blur(Float32Array.from(rk), 8); let n = 0, qn = 0; for (let k = 0; k < CW * CH; k++) if (rk[k] && inner[k] > 0.999) { n++; if (Math.abs(a[k] - b[k]) < 0.012) qn++; } return n ? qn / n : 0; };
const octs = (lum, rk) => [2, 4, 8, 16, 32].map(s => { const inner = blur(Float32Array.from(rk), 2 * s), a = blur(lum, Math.max(1, s >> 1)), b = blur(lum, s); let q = 0, n = 0; for (let k = 0; k < CW * CH; k++) if (rk[k] && inner[k] > 0.999) { q += (a[k] - b[k]) ** 2; n++; } return n > 200 ? Math.sqrt(q / n) : NaN; });
const SUNS = ['front', 'side'], only = process.env.RN_CAM;

for (const [name, cam] of Object.entries(CAMS)) {
  if (only && only !== name) continue;
  const px = render(cam), cd = (() => { const fx = cam.look[0] - cam.p[0], fz = cam.look[1] - cam.p[1], l = Math.hypot(fx, fz); return [fx / l, fz / l]; })();
  for (const sun of SUNS) {
    const OF = Object.fromEntries((process.env.RN_OFF || '').split(',').filter(Boolean).map(k => [k, 1])), A = shade(px, 'old', sun, OF, cd), B = shade(px, 'new', sun, OF, cd), both = Buffer.alloc(CW * CH * 6);
    for (let j = 0; j < CH; j++) { A.out.copy(both, j * CW * 6, j * CW * 3, (j + 1) * CW * 3); B.out.copy(both, j * CW * 6 + CW * 3, j * CW * 3, (j + 1) * CW * 3); }
    if (OUT) { fs.mkdirSync(OUT, { recursive: true }); fs.writeFileSync(`${OUT}/tf_${name}_${sun}.png`, pngRGB(2 * CW, CH, both)); }
    const nr = o => o.rk.reduce((a, b) => a + b, 0); if (sun === 'front') { const oa = octs(A.lum, A.rk), ob = octs(B.lum, B.rk); console.log(`${name} contrast per octave (2 4 8 16 32 px) of the rock luminance, new / old: ` + ob.map((v, i) => (v / oa[i]).toFixed(2)).join(' ') + ' (old ' + oa.map(v => v.toFixed(4)).join(' ') + ')'); }
    console.log(`${name} ${sun}: rock pixels old ${nr(A)} new ${nr(B)} (snow on steep ground: rock share new/old ${(nr(B) / Math.max(1, nr(A))).toFixed(2)}); fine band (box 2 - 6 px) sd old ${bandSd(A.lum, A.rk, 2, 6).toFixed(4)} new ${bandSd(B.lum, B.rk, 2, 6).toFixed(4)}; quiet rock share old ${(quiet(A.lum, A.rk) * 100).toFixed(0)} % new ${(quiet(B.lum, B.rk) * 100).toFixed(0)} %`);
    if (sun === 'front' && (name === 'P' || name === 'G3')) { /* what makes the pattern: the band variance with each part of the old and the new tone switched off in turn */
      for (const [mode, offs] of [['old', [{}, { photo: 1 }, { bed: 1 }, { photo: 1, bed: 1 }]], ['new', [{}, { photo: 1 }, { crack: 1 }, { bed: 1 }, { facet: 1 }, { photo: 1, crack: 1, bed: 1, facet: 1 }]]]) for (const o of offs) { const R = shade(px, mode, sun, o, cd); console.log(`   ${name} ${mode} without [${Object.keys(o).join(',') || 'nothing'}]: fine band sd ${bandSd(R.lum, R.rk, 2, 6).toFixed(4)}, mid band (6 - 24 px) sd ${bandSd(R.lum, R.rk, 6, 24).toFixed(4)}, quiet ${(quiet(R.lum, R.rk) * 100).toFixed(0)} %`); }
    }
  }
}
if (process.env.RN_DBG) { const px = render(CAMS.P), v = px.filter(p => p && p.N[1] < 0.6).map(p => cvxP(p.P[0], p.P[2]) + ribP(p.P[0], p.P[2])).sort((a, b) => a - b), c = px.filter(p => p && p.N[1] < 0.6).map(p => cvxP(p.P[0], p.P[2])).sort((a, b) => a - b); const q = (a, f) => a[Math.floor(a.length * f)].toFixed(2); console.log('rib+cvx pct 5/25/50/75/95', [0.05, 0.25, 0.5, 0.75, 0.95].map(f => q(v, f)).join(' '), ' cvx', [0.05, 0.25, 0.5, 0.75, 0.95].map(f => q(c, f)).join(' ')); }
if (process.env.RN_REAL) { const pc = (a, f) => a[Math.floor(a.length * f)].toFixed(2), P5 = [0.05, 0.25, 0.5, 0.75, 0.95]; for (const nm of ['P', 'G3', 'K']) { const px = render(CAMS[nm]).filter(p => p && p.N[1] < 0.6); const col = f => px.map(p => f(p.P[0], p.P[2])).sort((a, b) => a - b); const rr = px.map(p => realRib(p.P[0], p.P[2])), rc = px.map(p => realCvx(p.P[0], p.P[2])); let sa = 0, sb = 0, sab = 0, ma = rr.reduce((a, b) => a + b, 0) / rr.length, mb = rc.reduce((a, b) => a + b, 0) / rc.length; rr.forEach((a, i) => { sa += (a - ma) ** 2; sb += (rc[i] - mb) ** 2; sab += (a - ma) * (rc[i] - mb); }); console.log(`${nm}: real rib ${P5.map(f => pc(col(realRib), f)).join(' ')} | real cvx ${P5.map(f => pc(col(realCvx), f)).join(' ')} | stand-in rib ${P5.map(f => pc(col(ribP), f)).join(' ')} | stand-in cvx ${P5.map(f => pc(col(cvxP), f)).join(' ')} | corr(real rib, real cvx) ${(sab / Math.sqrt(sa * sb)).toFixed(2)}`); } }
