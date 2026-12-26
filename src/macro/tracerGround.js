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
 const names = Object.keys(A), P = A.position[0], src = names.map(k => A[k][0]), wd = names.map(k => A[k][1]), W = wd.reduce((q, w) => q + w, 0);
 const at = []; wd.reduce((q, w) => (at.push(q), q + w), 0);
 const ip = at[names.indexOf('position')], lim = [x0, x1, z0, z1];
 /* flat numbers, no object per vertex: some hundred thousand triangles go through here for each band */
 let out = new Float32Array(W * 3 * 4096), n = 0, p = new Float64Array(W * 16), q = new Float64Array(W * 16);
 const inside = (A, o, f) => (f === 0 ? A[o + ip] - x0 : f === 1 ? x1 - A[o + ip] : f === 2 ? A[o + ip + 2] - z0 : z1 - A[o + ip + 2]); /* inside when >= 0 */
 for (let t = 0; t < I.length; t += 3) {
  const a = I[t], b = I[t + 1], c = I[t + 2];
  const ax = P[a * 3], bx = P[b * 3], cx = P[c * 3], az = P[a * 3 + 2], bz = P[b * 3 + 2], cz = P[c * 3 + 2];
  const xa = Math.min(ax, bx, cx), xb = Math.max(ax, bx, cx), za = Math.min(az, bz, cz), zb = Math.max(az, bz, cz);
  if (xb < x0 || xa > x1 || zb < z0 || za > z1) continue;
  for (let k = 0; k < 3; k++) { const v = I[t + k]; for (let j = 0; j < src.length; j++) { const S = src[j], w = wd[j], o = k * W + at[j]; for (let d = 0; d < w; d++) p[o + d] = S[v * w + d]; } }
  let m = 3;
  if (!(xa >= lim[0] && xb <= lim[1] && za >= lim[2] && zb <= lim[3])) for (let f = 0; f < 4 && m >= 3; f++) {
   let r = 0;
   for (let i = 0; i < m; i++) {
    const u = i * W, v = ((i + 1) % m) * W, fp = inside(p, u, f), fq = inside(p, v, f);
    if (fp >= 0) { for (let d = 0; d < W; d++) q[r * W + d] = p[u + d]; r++; }
    if (fp >= 0 !== fq >= 0) { const s = fp / (fp - fq); for (let d = 0; d < W; d++) q[r * W + d] = p[u + d] + (p[v + d] - p[u + d]) * s; r++; }
   }
   [p, q] = [q, p]; m = r;
  }
  if (m < 3) continue;
  if ((n + 3 * m) * W > out.length) { const o = new Float32Array(out.length * 2); o.set(out); out = o; }
  for (let k = 1; k + 1 < m; k++) for (const i of [0, k, k + 1]) { const u = i * W, o = n++ * W; for (let d = 0; d < W; d++) out[o + d] = p[u + d]; }
 }
 const R = {};
 names.forEach((k, j) => { const w = wd[j], B = new Float32Array(n * w); for (let i = 0; i < n; i++) for (let d = 0; d < w; d++) B[i * w + d] = out[i * W + at[j] + d]; R[k] = [B, w]; });
 if (lift && n) {
  const Q = R.position[0], M = R.normal?.[0];
  for (let i = 0; i < n; i++) for (let k = 0; k < 3; k++) Q[i * 3 + k] += (M ? M[i * 3 + k] : k === 1 ? 1 : 0) * lift;
 }
 return { A: R, n };
}

/* Vertices that are equal bit for bit in every array ([Float32Array, numbers a vertex]) become one, and those no triangle uses go: { from: per new vertex an old one, index }. The triangles and their order stay as they are. */
export function shareVerts(arrays, I) {
 const V = arrays.map(([A, w]) => [new Uint32Array(A.buffer, A.byteOffset, A.length), w]), nv = V[0][0].length / V[0][1], size = 2 << Math.ceil(Math.log2(Math.max(8, Math.min(nv, I.length)))), slot = new Int32Array(size).fill(-1), to = new Int32Array(nv).fill(-1), from = new Int32Array(Math.min(nv, I.length)), index = new Uint32Array(I.length);
 let n = 0;
 for (let i = 0; i < I.length; i++) {
  const v = I[i];
  if (to[v] < 0) {
   let h = 2166136261;
   for (const [A, w] of V) for (let c = v * w, e = c + w; c < e; c++) (h = Math.imul(h ^ A[c], 16777619)), (h ^= h >>> 15);
   for (h = (h >>> 0) & (size - 1); ; h = (h + 1) & (size - 1)) {
    const o = slot[h];
    if (o < 0) { slot[h] = n; from[n] = v; to[v] = n++; break; }
    const q = from[o];
    if (V.every(([A, w]) => { for (let c = 0; c < w; c++) if (A[v * w + c] !== A[q * w + c]) return false; return true; })) { to[v] = o; break; }
   }
  }
  index[i] = to[v];
 }
 return { from: from.subarray(0, n), index };
}
