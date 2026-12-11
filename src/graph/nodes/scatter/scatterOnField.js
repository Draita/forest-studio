/*
 * scatter/scatterOnField - points whose local density follows a Field.
 * Candidates sit on a jittered grid (cell from the area and the count), a candidate survives when density * LMAX > u (a stable random draw),
 * then dart throwing (min distance, density as acceptance, count retuned) picks the final points. thin=false returns the candidates
 * (attrs rho, u) for later stages such as forest.speciesMix + scatter.filter. Same placement rule as gen/forest.js.
 * cell > 0 fixes the grid cell, lmax > 0 fixes the acceptance scale (accept when density * lmax > u), e.g. cell 2.4 + lmax 1.11 + thin off = one fern
 * per 2.4 m cell with chance .9 * density, as the floor does.
 * tiled: with ctx.tile set only the part of the field inside the tile rect is scattered (count scaled by the area share, rng per tile), and only the density /
 * height inside tile + halo reaches the cache key, so a sculpt re-scatters just the tiles it touched.
 */
import { defineNode, num, int, bool } from '../../core/define.js';
import { T, makePoints, hashStr, tileKey } from '../../core/types.js';
import { mul } from '../../../lib/util.js';
import { clamp, extent, normalOf, isUnset } from '../../lib/fields.js';
import { thin } from '../../lib/dart.js';

export default defineNode({
 id: 'scatter.scatterOnField',
 title: 'Scatter on Field',
 domain: 'scatter',
 version: 1,
 cost: 'slow',
 tiled: 2,
 inputs: {
  density: T.Field,
  height: T.Field,
  count: int(500, { min: 1, max: 6000 }),
  minDist: num(0, { min: 0, max: 20, unit: 'm' }),
  thin: bool(true),
  oversample: num(3, { min: 1, max: 8 }),
  keep: num(2.5, { min: 1, max: 8 }),
  cell: num(0, { min: 0, max: 20, unit: 'm' }),
  lmax: num(0, { min: 0, max: 100 }),
  minCell: num(0.1, { min: 0.05, max: 5, unit: 'm' }),
  tolerance: num(0.015, { min: 0.005, max: 0.2 }),
  seed: int(0, { min: 0, max: 2000000000 })
 },
 outputs: { points: T.Points },
 examples: [{
  params: { count: 200, thin: true },
  inputs: { density: (() => {
   const f = T.Field.random(() => 0.5);
   return f;
  })() },
  expect: o => o.points.n > 150 && o.points.n <= 200 || `expected about 200 points, got ${o.points.n}`
 }],
 run(i, ctx) {
  const rng = i.seed ? mul(ctx.tile ? (i.seed ^ hashStr(tileKey(ctx.tile))) >>> 0 : i.seed) : ctx.rng;
  const d = i.density;
  const e = extent(d);
  const full = (e.x1 - e.x0) * (e.z1 - e.z0);
  if (ctx.tile) {
   e.x0 = Math.max(e.x0, ctx.tile.x0);
   e.z0 = Math.max(e.z0, ctx.tile.z0);
   e.x1 = Math.min(e.x1, ctx.tile.x1);
   e.z1 = Math.min(e.z1, ctx.tile.z1);
  }
  const w = Math.max(0, e.x1 - e.x0);
  const h = Math.max(0, e.z1 - e.z0);
  if (!(w > 0 && h > 0)) return { points: makePoints(0) };
  const count = Math.max(1, Math.round(ctx.tile ? i.count * w * h / full : i.count));
  /* never more than 400k candidate cells */
  const cs = Math.max(i.cell > 0 ? i.cell : clamp(Math.sqrt(w * h / (i.oversample * count)), i.minCell, Math.max(5, i.minCell)), Math.sqrt(w * h / 400000), 0.01);
  const nx = Math.ceil(w / cs);
  const nz = Math.ceil(h / cs);
  const X = [];
  const Z = [];
  const U = [];
  const R = [];
  let sum = 0;
  for (let j = 0; j < nz; j++) {
   for (let k = 0; k < nx; k++) {
    const x = e.x0 + (k + rng()) * cs;
    const z = e.z0 + (j + rng()) * cs;
    const u = rng();
    if (x > e.x1 || z > e.z1) continue;
    const rho = Math.max(0, d.sample(x, z));
    sum += rho;
    X.push(x);
    Z.push(z);
    U.push(u);
    R.push(rho);
   }
  }
  const lmax = i.lmax > 0 ? i.lmax : i.keep * count / Math.max(sum, 1e-6);
  const K = [];
  for (let q = 0; q < X.length; q++) if (R[q] * lmax > U[q]) K.push(q);
  const S = { x: Float64Array.from(K, q => X[q]), z: Float64Array.from(K, q => Z[q]), rho: Float64Array.from(K, q => R[q]), u: Float64Array.from(K, q => U[q]), d: new Float64Array(K.length).fill(i.minDist) };
  const idx = i.thin ? thin(S, count, i.tolerance, 6, rng) : Array.from({ length: K.length }, (_, q) => q);
  const n = ctx.budget.take(idx.length);
  const p = makePoints(n);
  const rho = new Float32Array(n);
  const uu = new Float32Array(n);
  const hasH = !isUnset(i.height);
  for (let k = 0; k < n; k++) {
   const q = idx[k];
   p.P[3 * k] = S.x[q];
   p.P[3 * k + 1] = hasH ? i.height.sample(S.x[q], S.z[q]) : 0;
   p.P[3 * k + 2] = S.z[q];
   const nn = hasH ? normalOf(i.height, S.x[q], S.z[q]) : [0, 1, 0];
   p.N.set(nn, 3 * k);
   p.rot[k] = rng() * Math.PI * 2;
   p.id[k] = k;
   rho[k] = S.rho[q];
   uu[k] = S.u[q];
  }
  p.attrs = { rho, u: uu };
  return { points: p };
 }
});
