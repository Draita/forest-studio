/* Render-mode ground detail (tracer.js), pure arrays so node proves it (tools/graph/macro-tracer-ground-check.mjs); plain materials only, no node graphs.
   - tangents: the path tracer reads a normal map only where the vertex has a tangent. The tiles' uv is planar (u = 0.5 + x / 900, v = 0.5 - z / 900), so the tangent is +x projected onto the surface; it is zeroed on faces
     steeper than STEEP (a tiled map projected from above would only stretch there), which switches the normal map off, unless all is set: a baked normal (tracerNormal.js) belongs to its face.
   - clipSquare: the triangles of a tile geometry cut to a square (Sutherland-Hodgman against the four sides), every attribute interpolated, the ground lifted a little along its normal so the small, sharp tile lies
     over the 2500 m one without z-fighting. */
export const STEEP = 0.75; // normal.y under this: no relief

export function tangents(P, N, nv, w, all = false) {
 const T = new Float32Array(nv * 4);
 for (let i = 0; i < nv; i++) {
  const nx = N[i * 3], ny = N[i * 3 + 1], nz = N[i * 3 + 2];
  if (!all && ny < STEEP) continue;
  const d = nx; // (1, 0, 0) . n
  let tx = 1 - nx * d, ty = -ny * d, tz = -nz * d;
  const l = Math.hypot(tx, ty, tz) || 1;
  T[i * 4] = tx / l; T[i * 4 + 1] = ty / l; T[i * 4 + 2] = tz / l; T[i * 4 + 3] = w;
 }
 return T;
}

/* A: { name: [array, itemSize] } for position, normal, ... ; I: index array. Returns { A: same names, n vertices } with the triangles clipped to [x0, x1] x [z0, z1] (xz of 'position') */
export function clipSquare(A, I, x0, z0, x1, z1, lift = 0) {
 const names = Object.keys(A), P = A.position[0], out = Object.fromEntries(names.map(k => [k, []]));
 let n = 0;
 const vert = i => names.map(k => { const [a, s] = A[k]; return Array.from(a.subarray(i * s, i * s + s)); });
 const lerp = (u, v, t) => u.map((arr, k) => arr.map((x, j) => x + (v[k][j] - x) * t));
 const pi = names.indexOf('position');
 // inside when >= 0
 const side = [(p) => p[pi][0] - x0, (p) => x1 - p[pi][0], (p) => p[pi][2] - z0, (p) => z1 - p[pi][2]];
 for (let t = 0; t < I.length; t += 3) {
  const a = I[t], b = I[t + 1], c = I[t + 2];
  const ax = P[a * 3], bx = P[b * 3], cx = P[c * 3], az = P[a * 3 + 2], bz = P[b * 3 + 2], cz = P[c * 3 + 2];
  if (Math.max(ax, bx, cx) < x0 || Math.min(ax, bx, cx) > x1 || Math.max(az, bz, cz) < z0 || Math.min(az, bz, cz) > z1) continue;
  let poly = [vert(a), vert(b), vert(c)];
  for (const f of side) {
   const o = [];
   for (let i = 0; i < poly.length; i++) {
    const p = poly[i], q = poly[(i + 1) % poly.length], fp = f(p), fq = f(q);
    if (fp >= 0) o.push(p);
    if (fp >= 0 !== fq >= 0) o.push(lerp(p, q, fp / (fp - fq)));
   }
   poly = o;
   if (poly.length < 3) break;
  }
  if (poly.length < 3) continue;
  for (let k = 1; k + 1 < poly.length; k++)
   for (const p of [poly[0], poly[k], poly[k + 1]]) {
    names.forEach((nm, j) => out[nm].push(...p[j]));
    n++;
   }
 }
 const R = {};
 for (const k of names) R[k] = [Float32Array.from(out[k]), A[k][1]];
 if (lift && n) {
  const Q = R.position[0], M = R.normal?.[0];
  for (let i = 0; i < n; i++) for (let k = 0; k < 3; k++) Q[i * 3 + k] += (M ? M[i * 3 + k] : k === 1 ? 1 : 0) * lift;
 }
 return { A: R, n };
}
