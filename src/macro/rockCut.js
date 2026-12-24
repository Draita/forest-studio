/* Rock variants made from the closed scans, in plain typed arrays (no three, no GPU; node proves them in tools/graph/macro-rocks-open-check.mjs).
   cutRock: a closed mesh { P, N, U, I } cut by a plane, the cut capped by a flat face, so the result is closed again and reads as a broken, angular block.
   The cap's UVs are a planar projection into the largest clean spot of the scan's texture; its normals are the plane's. rubbleRock: a closed, noise-pushed icosphere of 80 triangles (small stones).
   makeVariants: the round scans first, then NBROKEN cut ones (one or two planes each), all normalised like rockMesh does (largest side 1, ground at y 0, foot centred). */
const hash = (a, b = 0, c = 0) => {
 let h = Math.imul(a | 0, 374761393) ^ Math.imul(b | 0, 668265263) ^ Math.imul(c | 0, 2147483647);
 h = Math.imul(h ^ (h >>> 13), 1274126177);
 return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
};
export const NROUND = 3, NBROKEN = 6, NRUBBLE = 3;
const key = (x, y, z) => Math.round(x * 1e5) + ',' + Math.round(y * 1e5) + ',' + Math.round(z * 1e5);

/* the largest clean spot of a scan's texture: [u, v, half size] of the biggest square wholly covered by its triangles. Between the charts of a photogrammetry atlas lies smeared filler, which showed as a star on
   the cut faces */
export function cleanSpot(m, G = 160) {
 const on = new Uint8Array(G * G), D = new Uint16Array(G * G);
 for (let t = 0; t < m.I.length; t += 3) {
  const q = [0, 1, 2].map(k => [m.U[m.I[t + k] * 2] * G, m.U[m.I[t + k] * 2 + 1] * G]), [a, b, e] = q, ar = (b[0] - a[0]) * (e[1] - a[1]) - (e[0] - a[0]) * (b[1] - a[1]);
  if (!ar) continue;
  const x0 = Math.floor(Math.min(...q.map(v => v[0]))), x1 = Math.ceil(Math.max(...q.map(v => v[0]))), y0 = Math.floor(Math.min(...q.map(v => v[1]))), y1 = Math.ceil(Math.max(...q.map(v => v[1])));
  for (let y = Math.max(0, y0); y < Math.min(G, y1); y++)
   for (let x = Math.max(0, x0); x < Math.min(G, x1); x++) {
    const X = x + 0.5, Y = y + 0.5, w0 = ((b[0] - X) * (e[1] - Y) - (e[0] - X) * (b[1] - Y)) / ar, w1 = ((e[0] - X) * (a[1] - Y) - (a[0] - X) * (e[1] - Y)) / ar;
    if (w0 >= -1e-6 && w1 >= -1e-6 && w0 + w1 <= 1 + 1e-6) on[y * G + x] = 1;
   }
 }
 /* D = side of the largest covered square ending at (x, y) */
 let best = 0, at = [0.5, 0.5];
 for (let y = 1; y < G; y++)
  for (let x = 1; x < G; x++) {
   const i = y * G + x;
   if (!on[i]) continue;
   D[i] = 1 + Math.min(D[i - 1], D[i - G], D[i - G - 1]);
   if (D[i] > best) (best = D[i]), (at = [(x + 1 - best / 2) / G, (y + 1 - best / 2) / G]);
  }
 return [...at, best / 2 / G];
}

export function cutRock(m, nx, ny, nz, d, spot = cleanSpot(m)) {
 const P = [], N = [], U = [], I = [], segs = new Map(); // segs: start key -> [end key, end position]
 const vp = new Map(), cutPos = new Map();
 const nv = m.P.length / 3;
 const add = (px, py, pz, ax, ay, az, u, v) => (P.push(px, py, pz), N.push(ax, ay, az), U.push(u, v), P.length / 3 - 1);
 const keepIdx = new Int32Array(nv).fill(-1);
 const old = i => (keepIdx[i] >= 0 ? keepIdx[i] : (keepIdx[i] = add(m.P[i * 3], m.P[i * 3 + 1], m.P[i * 3 + 2], m.N[i * 3], m.N[i * 3 + 1], m.N[i * 3 + 2], m.U[i * 2], m.U[i * 2 + 1])));
 const sd = i => nx * m.P[i * 3] + ny * m.P[i * 3 + 1] + nz * m.P[i * 3 + 2] - d;
 // the intersection of edge (i, j) in a canonical order, so both triangles that share it make the same point to the last bit
 const cross = (i, j) => {
  const ki = key(m.P[i * 3], m.P[i * 3 + 1], m.P[i * 3 + 2]), kj = key(m.P[j * 3], m.P[j * 3 + 1], m.P[j * 3 + 2]);
  if (ki > kj) [i, j] = [j, i];
  const si = sd(i), sj = sd(j), t = si / (si - sj), g = k => m.P[i * 3 + k] + (m.P[j * 3 + k] - m.P[i * 3 + k]) * t;
  const px = g(0), py = g(1), pz = g(2), pk = key(px, py, pz), h = (a, b, k) => m.N[a * 3 + k] + (m.N[b * 3 + k] - m.N[a * 3 + k]) * t;
  const nn = Math.hypot(h(i, j, 0), h(i, j, 1), h(i, j, 2)) || 1;
  return { px, py, pz, pk, ax: h(i, j, 0) / nn, ay: h(i, j, 1) / nn, az: h(i, j, 2) / nn, u: m.U[i * 2] + (m.U[j * 2] - m.U[i * 2]) * t, v: m.U[i * 2 + 1] + (m.U[j * 2 + 1] - m.U[i * 2 + 1]) * t };
 };
 const vert = c => add(c.px, c.py, c.pz, c.ax, c.ay, c.az, c.u, c.v);
 for (let t = 0; t < m.I.length; t += 3) {
  const a = m.I[t], b = m.I[t + 1], c = m.I[t + 2], s = [sd(a), sd(b), sd(c)], idx = [a, b, c], out = s.filter(v => v > 0).length;
  if (out === 0) { I.push(old(a), old(b), old(c)); continue; }
  if (out === 3) continue;
  // Sutherland-Hodgman on the half space: polygon entries are old vertex ids or crossings
  const poly = [];
  let enter = null, leave = null;
  for (let k = 0; k < 3; k++) {
   const i = idx[k], j = idx[(k + 1) % 3], si = s[k], sj = s[(k + 1) % 3];
   if (si <= 0) poly.push({ o: i });
   if ((si <= 0) !== (sj <= 0)) {
    const x = cross(i, j);
    poly.push({ x });
    if (si <= 0) leave = x; else enter = x; // leaving the kept side at i->j, entering at the other
   }
  }
  const ids = poly.map(e => (e.o !== undefined ? old(e.o) : vert(e.x)));
  for (let k = 1; k + 1 < ids.length; k++) I.push(ids[0], ids[k], ids[k + 1]);
  // the new edge runs along the polygon from the leaving crossing to the entering one
  segs.set(leave.pk, { to: enter.pk, a: leave, b: enter });
 }
 // loops of cut edges, following the segments
 const seen = new Set(), loops = [];
 for (const [k0] of segs) {
  if (seen.has(k0)) continue;
  const loop = [];
  let k = k0, ok = true;
  while (!seen.has(k)) {
   seen.add(k);
   const sg = segs.get(k);
   if (!sg) { ok = false; break; }
   loop.push(sg.a);
   k = sg.to;
  }
  if (ok && k === k0 && loop.length >= 3) loops.push(loop);
 }
 // caps: flat fans, their grain from the scan's own texture (depths per vertex folded the face into a star of rays); edges reversed against the mesh's so the surface closes
 const ax = Math.abs(nx) < 0.9 ? [1, 0, 0] : [0, 1, 0], t1 = [ny * ax[2] - nz * ax[1], nz * ax[0] - nx * ax[2], nx * ax[1] - ny * ax[0]], tl = Math.hypot(...t1);
 t1[0] /= tl; t1[1] /= tl; t1[2] /= tl;
 const t2 = [ny * t1[2] - nz * t1[1], nz * t1[0] - nx * t1[2], nx * t1[1] - ny * t1[0]];
 loops.forEach(loop => {
  const n = loop.length, cx = loop.reduce((p, q) => p + q.px, 0) / n, cy = loop.reduce((p, q) => p + q.py, 0) / n, cz = loop.reduce((p, q) => p + q.pz, 0) / n, R = Math.max(...loop.map(q => Math.hypot(q.px - cx, q.py - cy, q.pz - cz))), k = Math.min(0.4, (0.95 * spot[2]) / R);
  const uvOf = (x, y, z) => [spot[0] + ((x - cx) * t1[0] + (y - cy) * t1[1] + (z - cz) * t1[2]) * k, spot[1] + ((x - cx) * t2[0] + (y - cy) * t2[1] + (z - cz) * t2[2]) * k];
  const outer = loop.map(q => { const [u, v] = uvOf(q.px, q.py, q.pz); return add(q.px, q.py, q.pz, nx, ny, nz, u, v); });
  const c0 = add(cx, cy, cz, nx, ny, nz, ...uvOf(cx, cy, cz));
  for (let k = 0; k < n; k++) {
   const k1 = (k + 1) % n;
   I.push(outer[k1], outer[k], c0);
  }
 });
 return { P: Float32Array.from(P), N: Float32Array.from(N), U: Float32Array.from(U), I: P.length / 3 < 65536 ? Uint16Array.from(I) : Uint32Array.from(I) };
}

// plane(s) for a broken variant: normal with y >= -0.1 (the foot stays), cutting 15-32 % of the extent along it
function planes(g, seed, count) {
 const out = [];
 let a0 = hash(seed, 1) * 6.283;
 for (let q = 0; q < count; q++) {
  const e = -0.1 + 0.85 * hash(seed, 2, q), a = a0 + q * (1.2 + 2 * hash(seed, 3, q)), c = Math.cos(e), nx = c * Math.cos(a), ny = Math.sin(e), nz = c * Math.sin(a);
  let mx = -1e9, mn = 1e9;
  for (let i = 0; i < g.P.length; i += 3) { const p = nx * g.P[i] + ny * g.P[i + 1] + nz * g.P[i + 2]; mx = Math.max(mx, p); mn = Math.min(mn, p); }
  out.push([nx, ny, nz, mx - (mx - mn) * (0.15 + 0.17 * hash(seed, 4, q))]);
 }
 return out;
}
function normalise(lods) {
 let mnx = 1e9, mny = 1e9, mnz = 1e9, mxx = -1e9, mxy = -1e9, mxz = -1e9;
 for (let i = 0; i < lods[0].P.length; i += 3) { mnx = Math.min(mnx, lods[0].P[i]); mxx = Math.max(mxx, lods[0].P[i]); mny = Math.min(mny, lods[0].P[i + 1]); mxy = Math.max(mxy, lods[0].P[i + 1]); mnz = Math.min(mnz, lods[0].P[i + 2]); mxz = Math.max(mxz, lods[0].P[i + 2]); }
 const k = 1 / Math.max(mxx - mnx, mxy - mny, mxz - mnz);
 for (const g of lods) for (let i = 0; i < g.P.length; i += 3) { g.P[i] = (g.P[i] - (mnx + mxx) / 2) * k; g.P[i + 1] = (g.P[i + 1] - mny) * k; g.P[i + 2] = (g.P[i + 2] - (mnz + mxz) / 2) * k; }
 return (mxy - mny) * k;
}
export function rubbleRock(seed) {
 const t = (1 + Math.sqrt(5)) / 2, V = [[-1, t, 0], [1, t, 0], [-1, -t, 0], [1, -t, 0], [0, -1, t], [0, 1, t], [0, -1, -t], [0, 1, -t], [t, 0, -1], [t, 0, 1], [-t, 0, -1], [-t, 0, 1]].map(v => { const l = Math.hypot(...v); return v.map(c => c / l); });
 let F = [[0, 11, 5], [0, 5, 1], [0, 1, 7], [0, 7, 10], [0, 10, 11], [1, 5, 9], [5, 11, 4], [11, 10, 2], [10, 7, 6], [7, 1, 8], [3, 9, 4], [3, 4, 2], [3, 2, 6], [3, 6, 8], [3, 8, 9], [4, 9, 5], [2, 4, 11], [6, 2, 10], [8, 6, 7], [9, 8, 1]];
 const mid = new Map(), mp = (a, b) => { const k = a < b ? a + '_' + b : b + '_' + a; if (!mid.has(k)) { const p = V[a].map((c, i) => c + V[b][i]), l = Math.hypot(...p); V.push(p.map(c => c / l)); mid.set(k, V.length - 1); } return mid.get(k); };
 F = F.flatMap(([a, b, c]) => { const ab = mp(a, b), bc = mp(b, c), ca = mp(c, a); return [[a, ab, ca], [b, bc, ab], [c, ca, bc], [ab, bc, ca]]; }); // 80 faces
 const sx = 0.9 + 0.3 * hash(seed, 1), sy = 0.5 + 0.2 * hash(seed, 2), sz = 0.8 + 0.3 * hash(seed, 3);
 const P = V.map((v, i) => { const r = 0.5 * (1 + 0.28 * (hash(seed, 10, i) - 0.5) * 2 + 0.2 * Math.sin(v[0] * 3 + seed) * Math.cos(v[2] * 2.3)); return [v[0] * r * sx, v[1] * r * sy, v[2] * r * sz]; });
 const Pf = Float32Array.from(P.flat()), N = new Float32Array(Pf.length), I = Uint16Array.from(F.flat());
 for (const [a, b, c] of F) { const e1 = [0, 1, 2].map(k => Pf[b * 3 + k] - Pf[a * 3 + k]), e2 = [0, 1, 2].map(k => Pf[c * 3 + k] - Pf[a * 3 + k]), n = [e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]]; for (const i of [a, b, c]) for (let k = 0; k < 3; k++) N[i * 3 + k] += n[k]; }
 for (let i = 0; i < N.length; i += 3) { const l = Math.hypot(N[i], N[i + 1], N[i + 2]) || 1; N[i] /= l; N[i + 1] /= l; N[i + 2] /= l; }
 // box projection onto the atlas' middle: the dominant axis of the normal picks the plane
 const U = new Float32Array(V.length * 2);
 for (let i = 0; i < V.length; i++) { const ax = Math.abs(N[i * 3]), ay = Math.abs(N[i * 3 + 1]), az = Math.abs(N[i * 3 + 2]), x = Pf[i * 3], y = Pf[i * 3 + 1], z = Pf[i * 3 + 2]; const [u, v] = ay >= ax && ay >= az ? [x, z] : ax >= az ? [z, y] : [x, y]; U[i * 2] = 0.5 + u * 0.35; U[i * 2 + 1] = 0.5 + v * 0.35; }
 const g = { P: Pf, N, U, I };
 const hy = normalise([g]);
 return { lod: [g, g], hy };
}
// bases: [{ lod: [{P,N,U,I} lod0, lod1], hy }] (normalised); returns the variants: round scans, broken cuts, rubble. Each cut applies the same planes to both lods.
export function makeVariants(bases) {
 const out = bases.map((b, i) => ({ ...b, base: i, kind: 'round' }));
 for (let q = 0; q < NBROKEN; q++) {
  const bi = q % bases.length, b = bases[bi], pl = planes(b.lod[0], 100 + q * 17, q < 3 ? 1 : 2);
  const spots = b.lod.map(g => cleanSpot(g));
  let lod = b.lod.map(g => ({ P: Float32Array.from(g.P), N: g.N, U: g.U, I: g.I }));
  pl.forEach(([nx, ny, nz, d]) => (lod = lod.map((g, l) => cutRock(g, nx, ny, nz, d, spots[l]))));
  const hy = normalise(lod);
  out.push({ lod, hy, base: bi, kind: 'broken' });
 }
 for (let q = 0; q < NRUBBLE; q++) out.push({ ...rubbleRock(31 + q * 5), base: 0, kind: 'rubble' });
 return out;
}
