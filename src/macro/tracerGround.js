/* Render-mode ground detail (tracer.js), pure arrays so node proves it (tools/graph/macro-tracer-ground-check.mjs); plain materials only, no node graphs.
   - tangents: the path tracer reads a normal map only where the vertex has a tangent. The tiles' uv is planar (u = 0.5 + x / 900, v = 0.5 - z / 900), so the tangent is +x projected onto the surface; it is zeroed on faces
     steeper than STEEP (the map is projected from above: on a steep face it would only stretch), which switches the normal map off there.
   - clipSquare: the triangles of a tile geometry cut to a square (Sutherland-Hodgman against the four sides), every attribute interpolated, the ground lifted a little along its normal so the small, sharp tile lies
     over the 2500 m one without z-fighting.
   - snowNear: the snow normal texture (Poly Haven snow_field_aerial, 80 m) combined with a copy turned a quarter and at 20 m, as Live adds its two layers (chunks.js sN1 x 2 and sN2 x ~1): one texture
     of an 80 m period, to be used with a normalScale of 2. */
export const STEEP = 0.75; // normal.y under this: no relief

export function tangents(P, N, nv, w) {
 const T = new Float32Array(nv * 4);
 for (let i = 0; i < nv; i++) {
  const nx = N[i * 3], ny = N[i * 3 + 1], nz = N[i * 3 + 2];
  if (ny < STEEP) continue;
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

/* src: RGBA8 pixels of the snow normal map (w x h, OpenGL convention), out: a w x h RGBA8; the combined xy is  A.xy + 0.5 B.xy  (A the map, B the map turned a quarter and tiled 4 x),
   stored for a normalScale of 2 with z = 1: the normal comes out as normalize(2 A + B, 1), what Live's two layers add up to near the camera */
export function snowNear(src, w, h) {
 const out = new Uint8ClampedArray(w * h * 4), dec = v => v / 127.5 - 1;
 const at = (x, y) => { x = ((x % w) + w) % w; y = ((y % h) + h) % h; const i = (y * w + x) * 4; return [dec(src[i]), dec(src[i + 1])]; };
 const bil = (u, v) => { const x = u * w - 0.5, y = v * h - 0.5, i = Math.floor(x), j = Math.floor(y), fx = x - i, fy = y - j, a = at(i, j), b = at(i + 1, j), c = at(i, j + 1), d = at(i + 1, j + 1); return [0, 1].map(k => (a[k] * (1 - fx) + b[k] * fx) * (1 - fy) + (c[k] * (1 - fx) + d[k] * fx) * fy); };
 for (let y = 0; y < h; y++)
  for (let x = 0; x < w; x++) {
   const u = (x + 0.5) / w, v = (y + 0.5) / h, A = at(x, y), ub = (u * 4) % 1, vb = (v * 4) % 1, Bq = bil(vb, 1 - ub); // B: the map turned a quarter: (u, v) -> (v, 1 - u)
   const B = [-Bq[1], Bq[0]]; // its vectors turned with it (+90 degrees)
   const i = (y * w + x) * 4, cx = Math.max(-1, Math.min(1, A[0] + 0.5 * B[0])), cy = Math.max(-1, Math.min(1, A[1] + 0.5 * B[1]));
   out[i] = Math.round((cx + 1) * 127.5);
   out[i + 1] = Math.round((cy + 1) * 127.5);
   out[i + 2] = 255;
   out[i + 3] = 255;
  }
 return out;
}
