/* The low-cloud layer of the 10 km world as plain data and functions (no three.js), shared by macro/atmos.js (the TSL mirror the froxel grid and the analytic fog
   read) and tools/graph/cloud-edge-check.mjs (the CPU picture). One definition of the cover texture and of the band's place-dependent base and top.
   The band used to be two flat planes: base and top at the same height everywhere, so a ray that grazes them (the camera sits at the layer's height in the
   mountain view) saw its optical depth change along a horizontal line. Now the base and the top wander with place:
     broad waves (1.7 - 4 km across, +-200 m)  + lumps (0.5 - 1.3 km, +-50 m) on the base, a more ragged top (+-250 m waves, +-100 m at 0.25 - 0.6 km),
     and the band follows the broad land: base 0.6 x, top 0.4 x the valley offset vo (m), so it clings to valleys and slopes and thins over ridges. */
import { createNoise2D } from 'simplex-noise';

export const CLN = 128, CLT = 12000, CL0 = -250, CL1 = 250;
export const WAVE = { // [u offset, v offset, tiling multiple, amplitude m]: texture look-ups at xz / CLT * k + offset (the cover itself reads k = 1, no offset)
 b1: [0.31, 0.67, 1, 500], b2: [0.8, 0.2, 3.3, 130],
 t1: [0.57, 0.11, 1, 600], t2: [0.13, 0.51, 7, 250],
 vb: 0.6, vt: 0.4, minThick: 300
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
