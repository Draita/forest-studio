/* The forest floor, pure arrays (floor.js is the GPU side; tools/graph/macro-floor-check.mjs proves this in node).
   Two nearest-feature fields over a square of FS metres round the camera, FN x FN RGBA8:
   A: the nearest trunk. R metres from its surface (0..4 m), G B the unit direction from the texel toward it, A its hollow radius class. The ground shader makes the snow hollow and the litter round it from it.
   B: the nearest dent (a bough's snow drop or a paw print). R the distance in dent radii (0..1.3), G B the direction toward its centre, A its radius (0.04..0.6 m).
   Both are stamped feature by feature (the nearer one wins) so the cost is the features' areas, not the texture's. */
export const FS = 128;
export const FN = 1024;
export const HOLLOW = [0.5, 3.0]; // hollow radius range encoded in A of field A: 0.5 + A / 255 x 2.5
export const DENT_R = 0.6;
const cell = FS / FN;

/* trunks: [x, z, r, hollowR]; dents: [x, z, radius]; (cx, cz) the field's centre. Returns { A, B } Uint8Array(FN * FN * 4) */
export function buildField(...a) {
 for (const g = buildFieldG(...a); ;) { const r = g.next(); if (r.done) return r.value; }
}
/* the same, a generator that yields between trunks and between dents: floor.js builds it a few ms per frame (a dense stand takes 40 ms and more in one go) */
export function* buildFieldG(trunks, dents, cx, cz) {
 const A = new Uint8Array(FN * FN * 4), B = new Uint8Array(FN * FN * 4), x0 = cx - FS / 2, z0 = cz - FS / 2;
 const bestA = new Float32Array(FN * FN).fill(1e9), bestB = new Float32Array(FN * FN).fill(1e9);
 for (let i = 0; i < FN * FN; i++) { A[i * 4] = 255; A[i * 4 + 1] = 128; A[i * 4 + 2] = 128; B[i * 4] = 255; B[i * 4 + 1] = 128; B[i * 4 + 2] = 128; }
 const stamp = (X, Z, reach, best, out, fn) => {
  const i0 = Math.max(0, Math.floor((X - reach - x0) / cell)), i1 = Math.min(FN - 1, Math.ceil((X + reach - x0) / cell)), j0 = Math.max(0, Math.floor((Z - reach - z0) / cell)), j1 = Math.min(FN - 1, Math.ceil((Z + reach - z0) / cell));
  for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
   const px = x0 + (i + 0.5) * cell, pz = z0 + (j + 0.5) * cell, dx = X - px, dz = Z - pz, d = Math.hypot(dx, dz);
   if (d > reach) continue;
   const c = j * FN + i, v = fn(d);
   if (v >= best[c]) continue;
   best[c] = v;
   const l = d || 1, o = c * 4;
   out[o + 1] = Math.round((dx / l * 0.5 + 0.5) * 255);
   out[o + 2] = Math.round((dz / l * 0.5 + 0.5) * 255);
   fn.write(out, o, d);
  }
 };
 for (const [X, Z, r, Rh] of trunks) {
  const reach = r + 4;
  const fn = d => Math.max(0, d - r);
  fn.write = (out, o, d) => { out[o] = Math.min(255, Math.round((Math.max(0, d - r) / 4) * 255)); out[o + 3] = Math.round(((Rh - HOLLOW[0]) / (HOLLOW[1] - HOLLOW[0])) * 255); };
  stamp(X, Z, reach, bestA, A, fn);
  yield;
 }
 for (const [X, Z, rd] of dents) {
  const fn = d => d / rd;
  fn.write = (out, o, d) => { out[o] = Math.min(255, Math.round((Math.min(1.3, d / rd) / 1.3) * 255)); out[o + 3] = Math.round((rd / DENT_R) * 255); };
  stamp(X, Z, rd * 1.3, bestB, B, fn);
  yield;
 }
 return { A, B };
}
const hash = (a, b, s) => { let h = Math.imul(a | 0, 374761393) ^ Math.imul(b | 0, 668265263) ^ Math.imul(s | 0, 2147483647); h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };
export const hash3 = hash;
/* trunk record from a tree: the trunk's radius at the ground and the hollow round it from the tree's scale k (1 = a full-size tree) */
export const trunkOf = (x, z, k) => [x, z, 0.3 + 0.25 * Math.min(k, 1.3), HOLLOW[0] + 0.9 + 1.6 * Math.min(1, k)];
/* a tree's bough drops: 2-4 dents on its drip line */
export function dentsOf(x, z, k) {
 const out = [], n = 2 + Math.floor(hash(Math.round(x * 10), Math.round(z * 10), 1) * 3), Rc = 0.8 + 2.0 * Math.min(k, 1.3);
 for (let q = 0; q < n; q++) {
  const a = hash(Math.round(x * 10), Math.round(z * 10), 10 + q) * 6.283, r = Rc * (0.55 + 0.4 * hash(Math.round(x * 10), Math.round(z * 10), 20 + q));
  out.push([x + Math.cos(a) * r, z + Math.sin(a) * r, 0.16 + 0.26 * hash(Math.round(x * 10), Math.round(z * 10), 30 + q)]);
 }
 return out;
}
/* animal tracks: one trail per 160 m cell with a chance, a wandering line of paired prints every 45 cm, 70 m long; only the prints inside (x0..x1, z0..z1) are returned */
export function tracksIn(x0, z0, x1, z1) {
 const out = [], C = 160;
 for (let ci = Math.floor((x0 - 70) / C); ci <= Math.floor((x1 + 70) / C); ci++) for (let cj = Math.floor((z0 - 70) / C); cj <= Math.floor((z1 + 70) / C); cj++) {
  if (hash(ci, cj, 91) > 0.55) continue;
  let x = (ci + hash(ci, cj, 92)) * C, z = (cj + hash(ci, cj, 93)) * C, a = hash(ci, cj, 94) * 6.283, side = 1;
  for (let s = 0; s < 155; s++) {
   a += (hash(ci, cj, 100 + (s >> 3)) - 0.5) * 0.12 * (s % 8 === 0 ? 1 : 0.2);
   x += Math.cos(a) * 0.45; z += Math.sin(a) * 0.45; side = -side;
   const px = x - Math.sin(a) * 0.09 * side, pz = z + Math.cos(a) * 0.09 * side;
   if (px >= x0 && px <= x1 && pz >= z0 && pz <= z1) out.push([px, pz, 0.055 + 0.03 * hash(ci, cj, 200 + s)]);
  }
 }
 return out;
}
