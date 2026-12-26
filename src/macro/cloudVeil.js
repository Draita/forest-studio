/* Render's low clouds: what the path tracer needs of the cloud band (macro/cloudLayer.js, the layer Live draws in live/froxel.js and live/pipe.js) as one small map, generated from the same cover, waves and land.
   The map holds, for every direction from the camera, the band's optical depth at 8 distances spread over the part of the ray that can meet the band (nodeT); the kernels (vendor/gpt nodes/clouds.wgsl.js) read it for a camera ray's distance, so the clouds stand in front of the far
   summits and of the sky alike. Not a painted sky: the environment and the editor's sky stay as they are, and turning the camera needs no new map.
   Plain data, no three.js: tools/graph/macro-tracer-cloud-check.mjs draws with it. */
import { clipBand, boundsAt, coverAt, tailOD, FADE0, FADE1 } from './cloudLayer.js';

export const VW = 512, VH = 256, VAL = 128 /* the valley land (atmos.js low-pass) in the last rows: VAL x VAL */, /* directions: azimuth x elevation; two tiles of VH rows above each other hold 4 distances each (RGBA) */
 FARD = 60000, NEARD = 1500 /* the froxel grid's reach: up to here the density itself, past it Live's segments */;
/* the 8 distances of a ray: from where it can first be in the band (s0) to where it last can (s1), close together at the start */
export const nodeT = (s0, s1, k) => s0 + (s1 - s0) * ((k + 1) / 8) ** 2;
/* elevation <-> row: fine at the horizon (0.2 deg), where far cloud is seen edge on, coarse overhead: v = 1/2 +- 1/2 sqrt(|el| / 90 deg) */
export const rowEl = j => { const s = ((j + 0.5) / VH) * 2 - 1; return Math.sign(s) * s * s * Math.PI / 2; };
/* b = the band: { D cover texture, cld extinction, c0, c1 nominal base and top, voAt(x, z) land offset, yr [lowest, highest] height it can have, cmean }.
   The band's density summed along the ray, 5 points between neighbouring distances (40 in all: within 0.006 of 600 in opacity). Live takes 6 segments past its grid, about 0.03 off that in either direction, and what
   it draws is what the clouds are known by: a ray
   above the horizon is scaled to Live's own sum for the sky, so the sky has its patches one for one and a summit in front of them has the same share. Below the horizon (ground at any distance) the exact sum stands */
const SUB = 5;
export const rayOD = (b, cam, d, out = new Float32Array(8)) => {
 const [s0, s1] = clipBand(cam[1], d[1], 0, FARD, b.yr[0], b.yr[1]);
 let od = 0, near = 0, a = s0;
 for (let k = 0; k < 8 * SUB; k++) {
  const e = nodeT(s0, s1, (k + 1) / SUB - 1), m = (a + e) / 2, x = cam[0] + d[0] * m, z = cam[2] + d[2] * m, [b0, b1] = boundsAt(b.D, x, z, b.c0, b.c1, b.voAt(x, z)), q = (cam[1] + d[1] * m - b0) / (b1 - b0);
  if (q > 0 && q < 1) { const v = b.cld * 4 * q * (1 - q) * coverAt(b.D, x, z) * (1 - Math.min(1, Math.max(0, (m - FADE0) / (FADE1 - FADE0)))) * (e - a); (od += v), (near += v * Math.min(1, Math.max(0, (NEARD - a) / (e - a)))); }
  a = e;
  if ((k + 1) % SUB === 0) out[(k + 1) / SUB - 1] = od;
 }
 const w = Math.min(1, Math.max(0, d[1] / 0.03)), live = w && s1 > NEARD ? tailOD(b.D, cam, d, NEARD, FARD, b.c0, b.c1, b.voAt, b.cld, b.yr, false, b.cmean) : 0;
 /* where the two sums differ by more than 2 x (one sample of Live's far segments met a patch the ray hardly touches) only the end of the ray, the sky, takes Live's: scaled up, the patch stood in front of near ground */
 const all = near + live, g = 1 + (Math.min(2, Math.max(0.5, all / Math.max(od, 1e-4))) - 1) * w;
 for (let k = 0; k < 8; k++) out[k] *= g;
 out[7] += (all - out[7]) * w;
 return out;
};
/* row j of the map, a Float32Array VW x (2 VH) x 4. u = atan2(z, x) / 2 pi + 1/2, rows as rowEl (row 0 = straight down) */
const V = new Float32Array(8), T = VW * VH * 4;
const veilRow = (b, cam, j, out) => {
 const el = rowEl(j), c = Math.cos(el), dy = Math.sin(el), [a, e] = clipBand(cam[1], dy, 0, FARD, b.yr[0], b.yr[1]);
 if (e <= a) return;
 const st = c < 0.5 ? 8 : 1; /* straight up and down the columns crowd together: every 8th, held */
 for (let i = 0; i < VW; i++) {
  if (i % st === 0) { const th = ((i + 0.5 * st) / VW - 0.5) * 2 * Math.PI; rayOD(b, cam, [Math.cos(th) * c, dy, Math.sin(th) * c], V); }
  const q = (j * VW + i) * 4;
  for (let k = 0; k < 4; k++) (out[q + k] = V[k]), (out[T + q + k] = V[k + 4]);
 }
};
/* the kernels' read: bilinear in direction, linear in distance (the twin of cloudDepth in clouds.wgsl.js) */
export const veilAt = (map, d, t, camY, yr) => {
 const x = (Math.atan2(d[2], d[0]) / (2 * Math.PI) + 0.5) * VW - 0.5, el = Math.asin(Math.max(-1, Math.min(1, d[1]))), y = Math.min(VH - 1, Math.max(0, (0.5 + 0.5 * Math.sign(el) * Math.sqrt(Math.abs(el) / (Math.PI / 2))) * VH - 0.5));
 const i = Math.floor(x), j = Math.min(VH - 2, Math.floor(y)), fx = x - i, fy = y - j, w = k => ((k % VW) + VW) % VW;
 const at = k => { const o = k > 3 ? T + k - 4 : k, g = (a, c) => map[(c * VW + w(a)) * 4 + o]; return (g(i, j) * (1 - fx) + g(i + 1, j) * fx) * (1 - fy) + (g(i, j + 1) * (1 - fx) + g(i + 1, j + 1) * fx) * fy; };
 const [s0, s1] = clipBand(camY, d[1], 0, FARD, yr[0], yr[1]), q = 8 * Math.sqrt(Math.min(1, Math.max(0, (t - s0) / Math.max(s1 - s0, 1)))), k = Math.min(7, Math.floor(q)), a = k ? at(k - 1) : 0;
 return s1 > s0 ? a + (at(k) - a) * (q - k) : 0;
};
/* the main height fog between two distances of a ray, as clouds.wgsl.js fogDepth: f = { s density at the base, k falloff, y0, y1, amb how much fog above dims the sky, lo, hi the land's reach, voAt(x, z) }.
   Returns [optical depth, the same times the share of the sky's light that gets down to it] */
export const FOGN = 32;
export const fogOD = (f, cam, d, t0, t1, n = FOGN) => {
 const dy = Math.abs(d[1]) < 1e-5 ? (d[1] < 0 ? -1e-5 : 1e-5) : d[1], u0 = (f.y0 + f.lo - cam[1]) / dy, u1 = (f.y1 + f.hi - cam[1]) / dy, a = Math.max(Math.min(u0, u1), t0), e = Math.min(Math.max(u0, u1), t1), H = f.y1 - f.y0, cl = v => Math.min(H, Math.max(0, v));
 if (!(f.s > 0) || e <= a) return [0, 0];
 let od = 0, dim = 0, p = a;
 for (let i = 1; i <= n; i++) {
  const q = a + (e - a) * (i / n) ** 1.5, m = (p + q) / 2, y = cam[1] + d[1] * m, up = f.voAt(cam[0] + d[0] * m, cam[2] + d[2] * m), h = Math.max(Math.abs(d[1]) * (q - p) / 2, 0.5);
  const o = f.s * (Math.exp(-f.k * cl(y - h - up - f.y0)) - Math.exp(-f.k * cl(y + h - up - f.y0))) / (f.k * 2 * h) * (q - p);
  (od += o), (dim += o / (1 + f.amb * f.s * (Math.exp(-f.k * cl(y - f.y0)) - Math.exp(-f.k * H)) / f.k)), (p = q);
 }
 return [od, dim];
};
/* the cloud's own light toward the camera (live/froxel.js L: the sun through its two-lobe phase in three scattering orders, and the sky from all sides) */
const hg = (c, g) => (1 - g * g) / Math.max(1e-3, 1 + g * g - 2 * g * c) ** 1.5 * 0.0795775;
export const phaseMS = c => { let s = 0; for (let i = 0; i < 3; i++) { const f = 0.5 ** i; s += (hg(c, 0.7 * f) * 0.7 + hg(c, -0.3 * f) * 0.3) * f; } return s; };
/* the map in slices: step(ms) works for that long and says whether it is done; out = the finished map */
export const veilJob = (b, cam) => { const out = new Float32Array(VW * VH * 8); let j = 0; return { out, step: ms => { const t = performance.now(); while (j < VH && performance.now() - t < ms) veilRow(b, cam, j++, out); return j >= VH; } }; };
/* its two parts from the settings (froxel.js update: fogA, fogS, ambS, sunS): fogc = the fog colour with its light level (fog.js tintFog), sun = the sun's radiance. Radiance toward the camera = sky + sun x phaseMS(cos to the sun) */
export const cloudLight = ({ fogc, skyI, sunI, glow, env, amb, L, s, sun }) => {
 const g = Math.min(1, glow * 1.4), k = L / Math.max(1e-3, (skyI * 0.8 + sunI * 0.57) * g);
 return { sky: fogc.map(c => c * k * amb * skyI * env * 0.8 * g), sun: fogc.map((c, i) => c * k * s * sun[i]) };
};
