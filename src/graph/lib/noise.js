/*
 * noise.js - pure noise helpers shared by graph nodes (no three.js).
 *   vn(x, z, s)          value noise in -1..1 (identical to gen/forest.js vn, so forest groups match the legacy generator)
 *   fbm(x, z, s)         two-octave vn blend used by the forest (same as gen/forest.js)
 *   createNoise2D(rng)   2D simplex noise, same table and gradients as simplex-noise 4.0.3 so seeded masks match gen/floor.js
 * createNoise2D follows simplex-noise 4.0.3 by Jonas Wagner (MIT, https://github.com/jwagner/simplex-noise.js); credited in CREDITS.md.
 */
const hs = (i, j, s) => {
 let h = (Math.imul(i, 374761393) + Math.imul(j, 668265263) + Math.imul(s, 1274126177)) | 0;
 h = Math.imul(h ^ (h >>> 13), 1274126177);
 return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
};
export const vn = (x, z, s = 0) => {
 const i = Math.floor(x);
 const j = Math.floor(z);
 const u = x - i;
 const v = z - j;
 const a = u * u * (3 - 2 * u);
 const b = v * v * (3 - 2 * v);
 const m = (p, q) => hs(i + p, j + q, s) * 2 - 1;
 return (m(0, 0) * (1 - a) + m(1, 0) * a) * (1 - b) + (m(0, 1) * (1 - a) + m(1, 1) * a) * b;
};
export const fbm = (x, z, s) => vn(x, z, s) * 0.65 + vn(x * 2.1 + 7, z * 2.1, s + 1) * 0.35;

const F2 = 0.5 * (Math.sqrt(3) - 1);
const G2 = (3 - Math.sqrt(3)) / 6;
const GRAD2 = new Float32Array([1, 1, -1, 1, 1, -1, -1, -1, 1, 0, -1, 0, 1, 0, -1, 0, 0, 1, 0, -1, 0, 1, 0, -1]);
const permTable = random => {
 const p = new Uint8Array(512);
 for (let i = 0; i < 256; i++) p[i] = i;
 for (let i = 0; i < 255; i++) {
  const r = i + ~~(random() * (256 - i));
  const aux = p[i];
  p[i] = p[r];
  p[r] = aux;
 }
 for (let i = 256; i < 512; i++) p[i] = p[i - 256];
 return p;
};
export function createNoise2D(random = Math.random, scale = 70.14805770653952) {
 const perm = permTable(random);
 const gx = new Float64Array(perm).map(v => GRAD2[(v % 12) * 2]);
 const gy = new Float64Array(perm).map(v => GRAD2[(v % 12) * 2 + 1]);
 return (x, y) => {
  let n0 = 0;
  let n1 = 0;
  let n2 = 0;
  const s = (x + y) * F2;
  const i = Math.floor(x + s);
  const j = Math.floor(y + s);
  const t = (i + j) * G2;
  const x0 = x - (i - t);
  const y0 = y - (j - t);
  const i1 = x0 > y0 ? 1 : 0;
  const j1 = x0 > y0 ? 0 : 1;
  const x1 = x0 - i1 + G2;
  const y1 = y0 - j1 + G2;
  const x2 = x0 - 1 + 2 * G2;
  const y2 = y0 - 1 + 2 * G2;
  const ii = i & 255;
  const jj = j & 255;
  let t0 = 0.5 - x0 * x0 - y0 * y0;
  if (t0 >= 0) {
   const g = ii + perm[jj];
   t0 *= t0;
   n0 = t0 * t0 * (gx[g] * x0 + gy[g] * y0);
  }
  let t1 = 0.5 - x1 * x1 - y1 * y1;
  if (t1 >= 0) {
   const g = ii + i1 + perm[jj + j1];
   t1 *= t1;
   n1 = t1 * t1 * (gx[g] * x1 + gy[g] * y1);
  }
  let t2 = 0.5 - x2 * x2 - y2 * y2;
  if (t2 >= 0) {
   const g = ii + 1 + perm[jj + 1];
   t2 *= t2;
   n2 = t2 * t2 * (gx[g] * x2 + gy[g] * y2);
  }
  return scale * (n0 + n1 + n2);
 };
}

/* simplex-noise 4.0.3 itself (scale 70.0, not the exact 70.148 above, which is 0.2 % louder): what the terrain height, gen/terrain.js and main.js use, so the graph terrain stands on the same ground as the legacy H beside it */
export const createSimplex2D = random => createNoise2D(random, 70);
