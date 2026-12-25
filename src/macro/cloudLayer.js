/* The low-cloud layer of the 10 km world as plain data and functions (no three.js), shared by macro/atmos.js (the TSL mirror the froxel grid and the analytic fog
   read) and tools/graph/cloud-edge-check.mjs (the CPU picture). One definition of the cover texture and of the band's place-dependent base and top.
   The band used to be two flat planes: base and top at the same height everywhere, so a ray that grazes them (the camera sits at the layer's height in the
   mountain view) saw its optical depth change along a horizontal line. Now the base and the top wander with place:
     broad waves (1.7 - 4 km across, +-200 m)  + lumps (0.5 - 1.3 km, +-50 m) on the base, a more ragged top (+-250 m waves, +-100 m at 0.25 - 0.6 km),
     and the band follows the broad land: base 1.0 x, top 0.8 x the valley offset vo (m), so it clings to valleys and slopes and thins over ridges. */
import { createNoise2D } from 'simplex-noise';
import { ringH } from './horizon.js';

export const CLN = 128, CLT = 12000, CL0 = -250, CL1 = 250;
export const WAVE = { // [u offset, v offset, tiling multiple, amplitude m]: texture look-ups at xz / CLT * k + offset (the cover itself reads k = 1, no offset)
 b1: [0.31, 0.67, 1, 500], b2: [0.8, 0.2, 3.3, 130],
 t1: [0.57, 0.11, 1, 600], t2: [0.13, 0.51, 7, 250],
 vb: 1.0, vt: 0.8, minThick: 300
};
export const makeCoverData = () => {
 const d = new Float32Array(CLN * CLN);
 const n2 = createNoise2D(((s => () => ((s = (s * 16807) % 2147483647) / 2147483647))(9871)));
 const f = (x, y) => 0.65 * n2(x * 3, y * 3) + 0.35 * n2(x * 7 + 11, y * 7 - 5);
 for (let j = 0; j < CLN; j++) for (let i = 0; i < CLN; i++) {
  const u = i / CLN, v = j / CLN;
  d[j * CLN + i] = 0.5 + 0.5 * (f(u, v) * (1 - u) * (1 - v) + f(u - 1, v) * u * (1 - v) + f(u, v - 1) * (1 - u) * v + f(u - 1, v - 1) * u * v);
 }
 return d;
};
/* bilinear, repeating, texel centres: what the GPU's LinearFilter + RepeatWrapping reads */
export const tex = (d, u, v) => {
 const x = (u - Math.floor(u)) * CLN - 0.5, y = (v - Math.floor(v)) * CLN - 0.5, i = Math.floor(x), j = Math.floor(y), fx = x - i, fy = y - j, w = k => ((k % CLN) + CLN) % CLN;
 const a = d[w(j) * CLN + w(i)], b = d[w(j) * CLN + w(i + 1)], c = d[w(j + 1) * CLN + w(i)], e = d[w(j + 1) * CLN + w(i + 1)];
 return (a * (1 - fx) + b * fx) * (1 - fy) + (c * (1 - fx) + e * fx) * fy;
};
const sstep = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
export const coverAt = (d, x, z) => sstep(0.47, 0.62, tex(d, x / CLT, z / CLT));
/* base and top (scene y) at a scene xz; c0, c1 = the nominal band, vo = the valley offset there; flat = the old two planes */
export const boundsAt = (d, x, z, c0, c1, vo = 0, flat = false) => {
 if (flat) return [c0, c1];
 const w = (_, a) => (tex(d, (x / CLT) * a[2] + a[0], (z / CLT) * a[2] + a[1]) - 0.5) * a[3] * 2;
 const b0 = c0 + w(0, WAVE.b1) + w(0, WAVE.b2) + WAVE.vb * vo, b1 = Math.max(b0 + WAVE.minThick, c1 + w(0, WAVE.t1) + w(0, WAVE.t2) + WAVE.vt * vo);
 return [b0, b1];
};

/* The optical depth of the band along a ray from t = tF to tE (m), by NSEG segments spaced as ((k / n) ^ 1.5): in each, the exact mean profile of a planar band (F(t) = 2t^2 - 4t^3/3 over the segment's height span)
   with the base and top, the cover and the valley offset taken at the segment's middle. No term depends on the ray's elevation alone: where the ray meets the terrain or leaves the band is read from the
   place's own base and top. Far segments fade out over 15 - 60 km (a ray past 60 km carries nothing), so a sky ray has no cap that would show as a line at one elevation. src/live/pipe.js has the TSL twin. */
export const NSEG = 6, FADE0 = 15000, FADE1 = 60000;
const Fc = t => 2 * t * t - (4 / 3) * t * t * t, cl = (v, a, b) => Math.min(b, Math.max(a, v));
export const tailOD = (D, cam, d, tF, tE, c0, c1, voAt, CLD, flat = false) => {
 let od = 0;
 for (let k = 0; k < NSEG; k++) {
  const ta0 = tF + (tE - tF) * Math.pow(k / NSEG, 1.5), tb0 = tF + (tE - tF) * Math.pow((k + 1) / NSEG, 1.5), tm = (ta0 + tb0) / 2, x = cam[0] + d[0] * tm, z = cam[2] + d[2] * tm;
  const ya = cam[1] + d[1] * ta0, yb = cam[1] + d[1] * tb0, m = (ya + yb) / 2, hh = Math.max(Math.abs(yb - ya) / 2, 0.5);
  const [b0, b1] = boundsAt(D, x, z, c0, c1, voAt(x, z), flat), bw = b1 - b0, ta = cl((m - hh - b0) / bw, 0, 1), tb = cl((m + hh - b0) / bw, 0, 1);
  const fade = 1 - cl((tm - FADE0) / (FADE1 - FADE0), 0, 1);
  od += CLD * (Fc(tb) - Fc(ta)) * bw / (hh * 2) * coverAt(D, x, z) * fade * (tb0 - ta0);
 }
 return od;
};

/* The land beyond the 10 km square (the horizon ring, macro/horizon.js ringH) as a low-pass on a coarse grid, so the band clings to the far ranges too (the near valley texture is clamped at the square's edge:
   there the base was a plane again and showed as a level line across every far range). FN^2 texels over +-FH, two box passes of radius 2 (about 4 km). Altitude (not minus L0). */
export const FN = 128, FH = 60000, FB0 = 4500, FB1 = 6000;
export const buildFar = (hz, g, wx, wz) => {
 const o = new Float32Array(FN * FN), t = new Float32Array(FN * FN), c = FH * 2 / FN;
 for (let j = 0; j < FN; j++) for (let i = 0; i < FN; i++) o[j * FN + i] = ringH(hz, g, wx + (i + 0.5) * c - FH, wz + (j + 0.5) * c - FH);
 for (let p = 0; p < 2; p++) for (const [dx, dy] of [[1, 0], [0, 1]]) { for (let j = 0; j < FN; j++) for (let i = 0; i < FN; i++) { let a = 0, n = 0; for (let k = -2; k <= 2; k++) { const x = i + dx * k, y = j + dy * k; if (x >= 0 && y >= 0 && x < FN && y < FN) (a += o[y * FN + x]), n++; } t[j * FN + i] = a / n; } o.set(t); }
 return o;
};
/* bilinear read of the far low-pass at a macro xz (texel centres, clamped) */
export const farAt = (a, X, Z) => { const u = cl(((X + FH) / (2 * FH)) * FN - 0.5, 0, FN - 1), v = cl(((Z + FH) / (2 * FH)) * FN - 0.5, 0, FN - 1), i = Math.min(FN - 2, u | 0), j = Math.min(FN - 2, v | 0), fx = u - i, fz = v - j, q = j * FN + i; return (a[q] * (1 - fx) + a[q + 1] * fx) * (1 - fz) + (a[q + FN] * (1 - fx) + a[q + FN + 1] * fx) * fz; };
export const farW = (X, Z) => { const t = cl((Math.max(Math.abs(X), Math.abs(Z)) - FB0) / (FB1 - FB0), 0, 1); return t * t * (3 - 2 * t); };
