/*
 * dart.js - density-driven dart throwing shared by scatter.scatterOnField and scatter.filter (pure).
 *   thin(S, count, tol, iters, rng) -> accepted indices (acceptance order)
 *     S = { x, z, rho, u, d }  arrays: position, density, per-candidate random threshold, spacing (min distance = mean of the two spacings)
 *   A candidate is accepted when min(1, lam * rho) > u and no accepted point is closer than (d_a + d_b) / 2. Candidates are visited in a
 *   shuffled order. With count > 0, lam is retuned (max `iters` times) until the count is within `tol` of it, then trimmed to count.
 *   This is the rule gen/forest.js uses for trees (tol .04, iters 4).
 */
import { Hash2 } from './points.js';

export function shuffle(n, rng) {
 const ord = Array.from({ length: n }, (_, i) => i);
 for (let i = n - 1; i > 0; i--) {
  const j = (rng() * (i + 1)) | 0;
  [ord[i], ord[j]] = [ord[j], ord[i]];
 }
 return ord;
}
export function dartRun(S, ord, lam) {
 let dmax = 0;
 for (let i = 0; i < S.d.length; i++) dmax = Math.max(dmax, S.d[i]);
 const hash = new Hash2(Math.max(dmax, 1));
 const out = [];
 for (const i of ord) {
  if (Math.min(1, lam * S.rho[i]) <= S.u[i]) continue;
  let ok = true;
  if (dmax > 0) {
   hash.near(S.x[i], S.z[i], dmax, q => {
    const m = (S.d[i] + S.d[q]) / 2;
    if ((S.x[i] - S.x[q]) ** 2 + (S.z[i] - S.z[q]) ** 2 < m * m) ok = false;
    return ok;
   });
  }
  if (!ok) continue;
  hash.add(i, S.x[i], S.z[i]);
  out.push(i);
 }
 return out;
}
export function thin(S, count, tol, iters, rng) {
 const ord = shuffle(S.x.length, rng);
 let sum = 0;
 for (let i = 0; i < S.rho.length; i++) sum += S.rho[i];
 let lam = (1.3 * Math.max(count, 1)) / Math.max(sum, 1e-6);
 let out = dartRun(S, ord, lam);
 if (count > 0) {
  for (let it = 0; it < iters && Math.abs(out.length - count) > tol * count; it++) {
   lam *= count / Math.max(out.length, 1);
   out = dartRun(S, ord, lam);
  }
  if (out.length > count) out = out.slice(0, count);
 }
 return out;
}
