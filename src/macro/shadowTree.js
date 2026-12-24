/* One light shadow caster for a grown conifer (3,000 triangles at most, against 27,000 to 181,000 of the full tree and 8,000 to 57,000 of its coarsest LOD): the trunk as a six-sided tube, and the crown as billboard clusters. Pure and
   deterministic, no three.js: shadowWorker.js runs it off the main thread, tools/graph/macro-shadowtree-check.mjs in node.
   - Every triangle but the trunk's (cards, twigs, limbs, snow, cones) is split into clusters of neighbours, the thickest and best seen cluster first, until the triangles are used up. A cluster is drawn flat into its own plane: one quad with
     a tile of coverage, 3 cm a texel (the 120 m, 4096 texel sun map has 2.9 cm). So the holes between the needles are the tree's own, only moved by the cluster's thickness.
   - The coverage at which a texel counts (cut) is chosen per tree, so that the area of the shadow equals the full tree's at sun heights of 15, 40 and 60 degrees as nearly as one number can.
   shadowTree({ parts: [{ P, I, U, W, cut }], alpha }) -> { pos, uv, idx, tex, w, h, cut, tri } | null. P, I: positions and index; U: uv of an alpha-tested part (alpha: its texture's alpha mips [{ d, w, h, l }], l the level); W: the
   wood's branch level per vertex (below 1: the trunk). */
export const MAX_TRI = 3000, TEXEL = 0.03, ELS = [15, 40, 60];
const SIDES = 6, RINGS = 14, SUB = 2, RAD = Math.PI / 180;

/* eigenvalues (ascending) and vectors of the symmetric [xx, xy, xz, yy, yz, zz] (Jacobi) */
function eig(m) {
 const a = [[m[0], m[1], m[2]], [m[1], m[3], m[4]], [m[2], m[4], m[5]]], v = [[1, 0, 0], [0, 1, 0], [0, 0, 1]];
 for (let s = 0; s < 8; s++)
  for (const [p, q] of [[0, 1], [0, 2], [1, 2]]) {
   if (Math.abs(a[p][q]) < 1e-14) continue;
   const th = (a[q][q] - a[p][p]) / (2 * a[p][q]), t = Math.sign(th || 1) / (Math.abs(th) + Math.sqrt(th * th + 1)), c = 1 / Math.sqrt(t * t + 1), n = t * c;
   for (let k = 0; k < 3; k++) { const x = a[k][p], y = a[k][q]; a[k][p] = c * x - n * y; a[k][q] = n * x + c * y; }
   for (let k = 0; k < 3; k++) { const x = a[p][k], y = a[q][k]; a[p][k] = c * x - n * y; a[q][k] = n * x + c * y; }
   for (let k = 0; k < 3; k++) { const x = v[k][p], y = v[k][q]; v[k][p] = c * x - n * y; v[k][q] = n * x + c * y; }
  }
 const o = [0, 1, 2].sort((i, j) => a[i][i] - a[j][j]);
 return [o.map(i => Math.max(0, a[i][i])), o.map(i => [v[0][i], v[1][i], v[2][i]])];
}
/* the alpha (0..1) of a mip at u, v: bilinear, u repeats */
const sample = ({ d, w, h }, u, v) => {
 const x = u * w - 0.5, y = v * h - 0.5, i = Math.floor(x), j = Math.floor(y), f = x - i, g = y - j, a = ((i % w) + w) % w, b = (a + 1) % w, r = Math.min(h - 1, Math.max(0, j)) * w, s = Math.min(h - 1, Math.max(0, j + 1)) * w;
 return ((d[r + a] * (1 - f) + d[r + b] * f) * (1 - g) + (d[s + a] * (1 - f) + d[s + b] * f) * g) / 255;
};
/* draws triangles (X, Y in texels, three corners each; U: uv or NaN) into out (W x H): the highest value per texel, 1 for a solid one. An alpha part is solid where its mip passes its cut; keep: its value itself */
function fill(n, X, Y, U, mips, cut, W, H, out, keep) {
 for (let t = 0; t < n; t++) {
  const a = t * 3, ax = X[a], ay = Y[a], bx = X[a + 1], by = Y[a + 1], cx = X[a + 2], cy = Y[a + 2], A = (bx - ax) * (cy - ay) - (cx - ax) * (by - ay);
  if (Math.abs(A) < 1e-6) continue;
  const x0 = Math.max(0, Math.ceil(Math.min(ax, bx, cx) - 0.5)), x1 = Math.min(W - 1, Math.floor(Math.max(ax, bx, cx) - 0.5)), y0 = Math.max(0, Math.ceil(Math.min(ay, by, cy) - 0.5)), y1 = Math.min(H - 1, Math.floor(Math.max(ay, by, cy) - 0.5));
  if (x0 > x1 || y0 > y1) continue;
  const e = 1 / A, q = t * 6, card = U && U[q] === U[q];
  let m, u0, v0, ux, uy, vx, vy;
  if (card) {
   const p = U[q + 2] - U[q], r = U[q + 3] - U[q + 1], s = U[q + 4] - U[q], z = U[q + 5] - U[q + 1];
   ux = (p * (cy - ay) - s * (by - ay)) * e; uy = (s * (bx - ax) - p * (cx - ax)) * e; vx = (r * (cy - ay) - z * (by - ay)) * e; vy = (z * (bx - ax) - r * (cx - ax)) * e;
   u0 = U[q] - ux * ax - uy * ay; v0 = U[q + 1] - vx * ax - vy * ay;
   if (keep) m = mips[0];
   else { /* the mip the card is read at: anisotropy 8, as the texture has */
    const f = mips[0], k = 2 ** f.l, l1 = Math.hypot(ux * f.w, vx * f.h) * k, l2 = Math.hypot(uy * f.w, vy * f.h) * k, l = Math.round(Math.log2(Math.max(1, Math.min(l1, l2), Math.max(l1, l2) / 8)));
    m = mips[Math.max(0, Math.min(mips.length - 1, l - f.l))];
   }
  }
  for (let y = y0; y <= y1; y++)
   for (let x = x0; x <= x1; x++) {
    const o = y * W + x;
    if (out[o] >= 1) continue;
    const p = x + 0.5, r = y + 0.5, w1 = ((p - ax) * (cy - ay) - (cx - ax) * (r - ay)) * e, w2 = ((bx - ax) * (r - ay) - (p - ax) * (by - ay)) * e;
    if (w1 < 0 || w2 < 0 || w1 + w2 > 1) continue;
    if (!card) out[o] = 1;
    else { const s = sample(m, u0 + ux * p + uy * r, v0 + vx * p + vy * r); if (keep) out[o] = Math.max(out[o], s); else if (s >= cut) out[o] = 1; }
   }
 }
}
/* the trunk: a tube through the rings of the wood of level 0, closer rings at the root flare */
function trunkOf(P, W) {
 let top = 0;
 const V = [], pos = [], idx = [];
 for (let i = 0; i < W.length; i++) if (W[i] < 1) V.push(i), (top = Math.max(top, P[i * 3 + 1]));
 if (V.length < 8) return null;
 const ys = Array.from({ length: RINGS + 1 }, (_, k) => top * (k / RINGS) ** 1.6);
 ys.forEach((y, k) => {
  const h = Math.max(0.35, (ys[Math.min(RINGS, k + 1)] - ys[Math.max(0, k - 1)]) / 4);
  let x = 0, z = 0, n = 0, r = 0;
  for (const i of V) if (Math.abs(P[i * 3 + 1] - y) < h) (x += P[i * 3]), (z += P[i * 3 + 2]), n++;
  x /= n || 1; z /= n || 1;
  for (const i of V) if (Math.abs(P[i * 3 + 1] - y) < h) r += Math.hypot(P[i * 3] - x, P[i * 3 + 2] - z) / n;
  r *= 1.05; // six sides: the mean width of the hexagon is the ring's
  for (let q = 0; q < SIDES; q++) pos.push(x + Math.cos((q / SIDES) * 2 * Math.PI) * r, y, z + Math.sin((q / SIDES) * 2 * Math.PI) * r);
  if (k) for (let q = 0; q < SIDES; q++) { const a = (k - 1) * SIDES + q, b = (k - 1) * SIDES + ((q + 1) % SIDES); idx.push(a, a + SIDES, b, b, a + SIDES, b + SIDES); }
 });
 return { pos, idx };
}
/* every triangle but the trunk's, loose: P 9 and U 6 numbers each (NaN: solid) */
function loose(parts) {
 let n = 0, cut = 0.35;
 for (const p of parts) n += p.I.length / 3;
 const P = new Float32Array(n * 9), U = new Float32Array(n * 6).fill(NaN);
 n = 0;
 for (const p of parts) {
  if (p.U) cut = p.cut;
  for (let t = 0; t < p.I.length; t += 3) {
   if (p.W && p.W[p.I[t]] < 1) continue;
   for (let j = 0; j < 3; j++) {
    const i = p.I[t + j];
    for (let k = 0; k < 3; k++) P[n * 9 + j * 3 + k] = p.P[i * 3 + k];
    if (p.U) (U[n * 6 + j * 2] = p.U[i * 2]), (U[n * 6 + j * 2 + 1] = p.U[i * 2 + 1]);
   }
   n++;
  }
 }
 return { P, U, n, cut };
}
/* clusters of neighbouring triangles: { s, e: their range in ix, c: the middle, v: normal, short and long axis of the plane } */
function clusters({ P, U, n }, count) {
 const C = new Float32Array(n * 3), N = new Float32Array(n * 3), A = new Float32Array(n), see = new Float32Array(n);
 for (let t = 0; t < n; t++) {
  const q = t * 9, a = P[q + 3] - P[q], b = P[q + 4] - P[q + 1], c = P[q + 5] - P[q + 2], d = P[q + 6] - P[q], e = P[q + 7] - P[q + 1], f = P[q + 8] - P[q + 2];
  for (let k = 0; k < 3; k++) C[t * 3 + k] = (P[q + k] + P[q + 3 + k] + P[q + 6 + k]) / 3;
  N[t * 3] = (b * f - c * e) / 2; N[t * 3 + 1] = (c * d - a * f) / 2; N[t * 3 + 2] = (a * e - b * d) / 2;
  A[t] = Math.hypot(N[t * 3], N[t * 3 + 1], N[t * 3 + 2]) + 1e-9;
 }
 /* see: the share of light that gets past the rest of the crown on the triangle's line, over 12 directions: the inside of a dense crown is one dark area, its detail is not worth quads */
 const cs = 0.12, D = 400, G = new Float32Array(D * D), K = new Uint32Array(n), B = new Float32Array(n);
 for (const el of ELS)
  for (let k = 0; k < 4; k++) {
   const a = ((k + el / 60) * Math.PI) / 2, E = el * RAD, ca = Math.cos(a), sa = Math.sin(a), ce = Math.cos(E), se = Math.sin(E), lim = v => Math.max(0, Math.min(D - 1, Math.floor(v)));
   G.fill(0);
   for (let t = 0; t < n; t++) {
    const x = C[t * 3], y = C[t * 3 + 1], z = C[t * 3 + 2];
    K[t] = lim((y * ce - (x * ca + z * sa) * se) / cs + 100) * D + lim((z * ca - x * sa) / cs + D / 2);
    B[t] = (Math.abs(N[t * 3] * ca * ce + N[t * 3 + 1] * se + N[t * 3 + 2] * sa * ce) * (U[t * 6] === U[t * 6] ? 0.4 : 1)) / cs / cs;
    G[K[t]] += B[t];
   }
   for (let t = 0; t < n; t++) see[t] += Math.exp(B[t] - G[K[t]]) / 12;
  }
 const ix = Uint32Array.from({ length: n }, (_, i) => i);
 const make = (s, e) => {
  let w = 0, vis = 0, x = 0, y = 0, z = 0;
  const m = [0, 0, 0, 0, 0, 0];
  for (let i = s; i < e; i++) {
   const t = ix[i], a = A[t] / 3;
   vis += A[t] * see[t];
   for (let j = t * 9; j < t * 9 + 9; j += 3) {
    const X = P[j], Y = P[j + 1], Z = P[j + 2];
    w += a; x += a * X; y += a * Y; z += a * Z;
    m[0] += a * X * X; m[1] += a * X * Y; m[2] += a * X * Z; m[3] += a * Y * Y; m[4] += a * Y * Z; m[5] += a * Z * Z;
   }
  }
  x /= w; y /= w; z /= w;
  let [l, v] = eig([m[0] / w - x * x, m[1] / w - x * y, m[2] / w - x * z, m[3] / w - y * y, m[4] / w - y * z, m[5] / w - z * z]);
  /* the plane whose flattening shows least from a low sun: an upright one shows less of the same thickness */
  const f = q => 1 - 0.4 * (q[0] * q[0] + q[2] * q[2]) - 0.19 * q[1] * q[1];
  let b = 0;
  for (let q = 1; q < 3; q++) if (l[q] * f(v[q]) < l[b] * f(v[b])) b = q;
  const thick = l[b] * f(v[b]), rest = [0, 1, 2].filter(q => q !== b);
  return { s, e, c: [x, y, z], v: [v[b], v[rest[0]], v[rest[1]]], cost: e - s > 1 ? (vis + 0.02 * w) * Math.sqrt(thick) + 1e-6 * w : 0 };
 };
 const H = [], push = x => { let i = H.length; H.push(x); while (i && H[(i - 1) >> 1].cost < x.cost) (H[i] = H[(i - 1) >> 1]), (i = (i - 1) >> 1); H[i] = x; };
 const pop = () => {
  const r = H[0], x = H.pop();
  if (H.length) { let i = 0; for (;;) { let c = 2 * i + 1; if (c >= H.length) break; if (c + 1 < H.length && H[c + 1].cost > H[c].cost) c++; if (H[c].cost <= x.cost) break; H[i] = H[c]; i = c; } H[i] = x; }
  return r;
 };
 push(make(0, n));
 while (H.length < count && H[0].cost > 0) {
  const k = pop(), d = k.v[2], m = d[0] * k.c[0] + d[1] * k.c[1] + d[2] * k.c[2];
  let i = k.s, j = k.e - 1;
  while (i <= j) { const t = ix[i] * 3; if (d[0] * C[t] + d[1] * C[t + 1] + d[2] * C[t + 2] < m) i++; else { const q = ix[i]; ix[i] = ix[j]; ix[j--] = q; } }
  if (i === k.s || i === k.e) i = (k.s + k.e) >> 1;
  push(make(k.s, i)); push(make(i, k.e));
 }
 return { ix, H };
}
/* positions projected along the light of height el, azimuth az (radians), in texels of px m */
const project = (P, el, az, px, R) => {
 const n = P.length / 3, X = new Float32Array(n), Y = new Float32Array(n), ca = Math.cos(az), sa = Math.sin(az), ce = Math.cos(el), se = Math.sin(el);
 for (let i = 0; i < n; i++) (X[i] = (P[i * 3 + 2] * ca - P[i * 3] * sa + R) / px), (Y[i] = (P[i * 3 + 1] * ce - (P[i * 3] * ca + P[i * 3 + 2] * sa) * se + R * se) / px);
 return [X, Y];
};
export function shadowTree({ parts, alpha, max = MAX_TRI }) {
 const wood = parts.find(p => p.W), trunk = wood && trunkOf(wood.P, wood.W);
 if (!trunk || parts.some(p => p.U && !alpha?.length)) return null;
 const L = loose(parts), { P, U } = L;
 if (!L.n) return null;
 const { ix, H } = clusters(L, ((max - trunk.idx.length / 3) / 2) | 0), tiles = [];
 for (const k of H) {
  const m = k.e - k.s, [, vv, uu] = k.v, X = new Float32Array(m * 3), Y = new Float32Array(m * 3), Q = new Float32Array(m * 6);
  let a0 = 1e9, a1 = -1e9, b0 = 1e9, b1 = -1e9;
  for (let i = 0; i < m; i++) {
   const t = ix[k.s + i];
   for (let j = 0; j < 3; j++) {
    const x = P[t * 9 + j * 3] - k.c[0], y = P[t * 9 + j * 3 + 1] - k.c[1], z = P[t * 9 + j * 3 + 2] - k.c[2], a = x * uu[0] + y * uu[1] + z * uu[2], b = x * vv[0] + y * vv[1] + z * vv[2];
    X[i * 3 + j] = a; Y[i * 3 + j] = b; a0 = Math.min(a0, a); a1 = Math.max(a1, a); b0 = Math.min(b0, b); b1 = Math.max(b1, b);
   }
   for (let j = 0; j < 6; j++) Q[i * 6 + j] = U[t * 6 + j];
  }
  const w = Math.max(1, Math.ceil((a1 - a0) / TEXEL)), h = Math.max(1, Math.ceil((b1 - b0) / TEXEL)), M = new Uint8Array(w * h * SUB * SUB), T = new Uint8Array(w * h);
  for (let i = 0; i < m * 3; i++) (X[i] = ((X[i] - a0) / TEXEL) * SUB), (Y[i] = ((Y[i] - b0) / TEXEL) * SUB);
  fill(m, X, Y, Q, alpha, L.cut, w * SUB, h * SUB, M);
  for (let y = 0; y < h * SUB; y++) for (let x = 0; x < w * SUB; x++) if (M[y * w * SUB + x]) T[((y / SUB) | 0) * w + ((x / SUB) | 0)] += Math.floor(255 / (SUB * SUB));
  tiles.push({ k, w, h, T, a0, b0 });
 }
 /* the tiles on shelves, a free texel round each; a solid corner for the trunk */
 const area = tiles.reduce((a, t) => a + (t.w + 2) * (t.h + 2), 16), W = Math.max(64, 2 ** Math.ceil(Math.log2(Math.max(Math.sqrt(area), ...tiles.map(t => t.w + 2)))));
 let sx = 4, sy = 0, sh = 4;
 for (const t of tiles.sort((a, b) => b.h - a.h)) { if (sx + t.w + 2 > W) (sx = 0), (sy += sh), (sh = 0); t.x = sx + 1; t.y = sy + 1; sx += t.w + 2; sh = Math.max(sh, t.h + 2); }
 const Ht = (sy + sh + 3) & ~3, tex = new Uint8Array(W * Ht), nt = trunk.pos.length / 3, pos = new Float32Array(trunk.pos.length + tiles.length * 12), uv = new Float32Array(nt * 2 + tiles.length * 8), idx = new Uint16Array(trunk.idx.length + tiles.length * 6);
 for (let y = 0; y < 4; y++) for (let x = 0; x < 4; x++) tex[y * W + x] = 255;
 pos.set(trunk.pos); idx.set(trunk.idx);
 for (let i = 0; i < nt; i++) (uv[i * 2] = 1.5 / W), (uv[i * 2 + 1] = 1.5 / Ht);
 tiles.forEach((t, n) => {
  for (let y = 0; y < t.h; y++) tex.set(t.T.subarray(y * t.w, (y + 1) * t.w), (t.y + y) * W + t.x);
  const o = nt + n * 4, { c, v: [, vv, uu] } = t.k;
  [[0, 0], [1, 0], [1, 1], [0, 1]].forEach(([i, j], q) => {
   const a = t.a0 + i * t.w * TEXEL, b = t.b0 + j * t.h * TEXEL;
   for (let k = 0; k < 3; k++) pos[(o + q) * 3 + k] = c[k] + uu[k] * a + vv[k] * b;
   uv[(o + q) * 2] = (t.x + i * t.w) / W; uv[(o + q) * 2 + 1] = (t.y + j * t.h) / Ht;
  });
  idx.set([o, o + 1, o + 2, o, o + 2, o + 3], trunk.idx.length + n * 6);
 });
 return { pos, uv, idx, tex, w: W, h: Ht, cuts: cutOf(L, trunk, { pos, uv, idx, tex, w: W, h: Ht }, alpha), tri: idx.length / 3 };
}
/* the coverage cuts (one per sun height of ELS) that give the shadow the full tree's area at it, the worst of its four sides made as small as it can be */
function cutOf(L, trunk, g, alpha) {
 const px = 0.0293, m = g.idx.length, P = new Float32Array(m * 3), U = new Float32Array(m * 2), TP = Float32Array.from(trunk.idx.flatMap(i => trunk.pos.slice(i * 3, i * 3 + 3)));
 let R = 0, top = 0;
 for (const Q of [L.P, TP]) for (let i = 0; i < Q.length; i += 3) (R = Math.max(R, Math.hypot(Q[i], Q[i + 2]))), (top = Math.max(top, Q[i + 1]));
 R += 0.2;
 for (let i = 0; i < m; i++) { const v = g.idx[i]; P.set(g.pos.subarray(v * 3, v * 3 + 3), i * 3); U[i * 2] = g.uv[v * 2]; U[i * 2 + 1] = g.uv[v * 2 + 1]; }
 const mip = [{ d: g.tex, w: g.w, h: g.h, l: 0 }], views = ELS.flatMap((e, k) => [0, 1, 2, 3].map(j => [e, k * 0.7 + 0.8 + j * 1.5708])).map(([e, az]) => {
  const el = e * RAD, W = Math.ceil((2 * R) / px), H = Math.ceil((top * Math.cos(el) + 2 * R * Math.sin(el)) / px), A = new Uint8Array(W * H), B = new Float32Array(W * H), h = new Uint32Array(101);
  for (const [Q, V] of [[TP, null], [L.P, L.U]]) { const [X, Y] = project(Q, el, az, px, R); fill(Q.length / 9, X, Y, V, alpha, L.cut, W, H, A); }
  const [X, Y] = project(P, el, az, px, R);
  fill(m / 3, X, Y, U, mip, 0, W, H, B, true);
  for (const b of B) if (b > 0) h[Math.floor(b * 100)]++;
  return { a: A.reduce((s, v) => s + v, 0), h };
 });
 const best = ELS.map((_, k) => { // one cut per sun height, fitted on its four sides
  let bc = 0.3, err = 1e9;
  for (let c = 5; c <= 80; c++) {
   const e = Math.max(...views.slice(k * 4, k * 4 + 4).map(({ a, h }) => { let s = 0; for (let i = c; i < 101; i++) s += h[i]; return Math.abs(s / a - 1); }));
   if (e < err) (err = e), (bc = c / 100);
  }
  return bc;
 });
 return best;
}
/* how far (m) a caster stands off from its tree, away from the sun. Along the light its outline does not move, so the shadow on the ground is the same. Needles lie a few cm before or behind the plane they were flattened into and the bark on
   either side of the six-sided trunk: with 4 cm the lit side of the tree gets as much light as it gets from its own full mesh. More (0.2 m and up) leaves the first metre of the crown lit (macro-shadowtree-check.mjs) */
export const OFFSET = 0.04;
/* the cut for a sun at el degrees: linear between the fitted heights, the nearest one outside them */
export const cutAt = (cuts, el) => {
 if (el <= ELS[0]) return cuts[0];
 for (let k = 1; k < ELS.length; k++) if (el <= ELS[k]) { const t = (el - ELS[k - 1]) / (ELS[k] - ELS[k - 1]); return cuts[k - 1] + (cuts[k] - cuts[k - 1]) * t; }
 return cuts[ELS.length - 1];
};
