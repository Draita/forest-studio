/*
 * citygeo.js - small planar geometry kit for the city nodes (pure, no three.js). Points are [x, z]. Polygons are arrays of points,
 * counter-clockwise when area() > 0. A "tagged polygon" is { p:[[x,z]..], t:[tag per edge i (p[i] -> p[i+1])] }.
 * Convex clipping keeps edge tags, so street / party / back flags survive insets and cuts.
 * Replace with src/graph/lib/poly.js once it has the same helpers.
 */
export const area = p => {
 let s = 0;
 for (let i = 0; i < p.length; i++) {
  const a = p[i];
  const b = p[(i + 1) % p.length];
  s += a[0] * b[1] - b[0] * a[1];
 }
 return s / 2;
};
export const ccw = p => area(p) < 0 ? p.slice().reverse() : p;
export const centroid = p => {
 let a = 0;
 let cx = 0;
 let cz = 0;
 for (let i = 0; i < p.length; i++) {
  const u = p[i];
  const v = p[(i + 1) % p.length];
  const w = u[0] * v[1] - v[0] * u[1];
  a += w;
  cx += (u[0] + v[0]) * w;
  cz += (u[1] + v[1]) * w;
 }
 if (Math.abs(a) < 1e-9) {
  const n = p.length || 1;
  return [p.reduce((s, q) => s + q[0], 0) / n, p.reduce((s, q) => s + q[1], 0) / n];
 }
 return [cx / (3 * a), cz / (3 * a)];
};
export const pip = (p, x, z) => {
 let c = false;
 for (let i = 0, j = p.length - 1; i < p.length; j = i++) {
  const a = p[i];
  const b = p[j];
  if (a[1] > z !== b[1] > z && x < (b[0] - a[0]) * (z - a[1]) / (b[1] - a[1]) + a[0]) c = !c;
 }
 return c;
};
export const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
export const segDist = (p, a, b) => {
 const dx = b[0] - a[0];
 const dz = b[1] - a[1];
 const l = dx * dx + dz * dz;
 const t = l < 1e-12 ? 0 : Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dz) / l));
 return Math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dz);
};
/* segment intersection a-b x c-d -> [x, z, t, u] or null */
export const segX = (a, b, c, d) => {
 const r0 = b[0] - a[0];
 const r1 = b[1] - a[1];
 const s0 = d[0] - c[0];
 const s1 = d[1] - c[1];
 const den = r0 * s1 - r1 * s0;
 if (Math.abs(den) < 1e-12) return null;
 const t = ((c[0] - a[0]) * s1 - (c[1] - a[1]) * s0) / den;
 const u = ((c[0] - a[0]) * r1 - (c[1] - a[1]) * r0) / den;
 if (t < 0 || t > 1 || u < 0 || u > 1) return null;
 return [a[0] + t * r0, a[1] + t * r1, t, u];
};
/* keep the half-plane n.p >= c of a tagged polygon; the new edge on the cut line gets `tag` */
export function clipHalf(poly, nx, nz, c, tag) {
 const P = poly.p;
 const T = poly.t;
 const op = [];
 const ot = [];
 const n = P.length;
 for (let i = 0; i < n; i++) {
  const a = P[i];
  const b = P[(i + 1) % n];
  const da = nx * a[0] + nz * a[1] - c;
  const db = nx * b[0] + nz * b[1] - c;
  const ia = da >= 0;
  const ib = db >= 0;
  if (ia) {
   op.push(a);
   ot.push(T[i]);
  }
  if (ia !== ib) {
   const k = da / (da - db);
   op.push([a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k]);
   ot.push(ia ? tag : T[i]);
  }
 }
 return { p: op, t: ot };
}
/* remove repeated points (and their edge tags) */
export function tidy(poly, eps = 1e-4) {
 const p = [];
 const t = [];
 const n = poly.p.length;
 for (let i = 0; i < n; i++) {
  const a = poly.p[i];
  const b = poly.p[(i + 1) % n];
  if (Math.hypot(a[0] - b[0], a[1] - b[1]) < eps) continue;
  p.push(a);
  t.push(poly.t[i]);
 }
 return { p, t };
}
/* move every edge i of a convex CCW tagged polygon inwards by d[i] (tags are the original edge indices) */
export function insetTagged(poly, d) {
 let r = { p: poly.p.slice(), t: poly.t.slice() };
 const n = poly.p.length;
 for (let i = 0; i < n; i++) {
  const a = poly.p[i];
  const b = poly.p[(i + 1) % n];
  const dx = b[0] - a[0];
  const dz = b[1] - a[1];
  const l = Math.hypot(dx, dz);
  if (l < 1e-9) continue;
  const nx = -dz / l;
  const nz = dx / l;
  r = clipHalf(r, nx, nz, nx * a[0] + nz * a[1] + (d[i] || 0), i);
  if (r.p.length < 3) return null;
 }
 r = tidy(r);
 return r.p.length < 3 || area(r.p) < 0.5 ? null : r;
}
export const tagged = p => ({ p, t: p.map((_, i) => i) });
/* min-area bounding rectangle aligned to an edge: { c, u, v, w, d } (w along u >= d along v) */
export function obb(p) {
 let best = null;
 for (let i = 0; i < p.length; i++) {
  const a = p[i];
  const b = p[(i + 1) % p.length];
  const l = Math.hypot(b[0] - a[0], b[1] - a[1]);
  if (l < 1e-9) continue;
  const ux = (b[0] - a[0]) / l;
  const uz = (b[1] - a[1]) / l;
  let u0 = 1e9;
  let u1 = -1e9;
  let v0 = 1e9;
  let v1 = -1e9;
  for (const q of p) {
   const s = (q[0] - a[0]) * ux + (q[1] - a[1]) * uz;
   const t = -(q[0] - a[0]) * uz + (q[1] - a[1]) * ux;
   u0 = Math.min(u0, s);
   u1 = Math.max(u1, s);
   v0 = Math.min(v0, t);
   v1 = Math.max(v1, t);
  }
  const A = (u1 - u0) * (v1 - v0);
  if (!best || A < best.A) best = { A, a, ux, uz, u0, u1, v0, v1 };
 }
 if (!best) return { c: p[0] || [0, 0], u: [1, 0], v: [0, 1], w: 0, d: 0 };
 const { a, ux, uz, u0, u1, v0, v1 } = best;
 const mu = (u0 + u1) / 2;
 const mv = (v0 + v1) / 2;
 const c = [a[0] + ux * mu - uz * mv, a[1] + uz * mu + ux * mv];
 let w = u1 - u0;
 let d = v1 - v0;
 let u = [ux, uz];
 let v = [-uz, ux];
 if (d > w) {
  [w, d] = [d, w];
  u = [-uz, ux];
  v = [-ux, -uz];
 }
 return { c, u, v, w, d };
}
/* separating-axis overlap of two convex polygons: penetration depth (0 when apart or touching) */
export function overlap(A, B) {
 let min = Infinity;
 for (const P of [A, B]) {
  for (let i = 0; i < P.length; i++) {
   const a = P[i];
   const b = P[(i + 1) % P.length];
   const l = Math.hypot(b[0] - a[0], b[1] - a[1]);
   if (l < 1e-9) continue;
   const nx = -(b[1] - a[1]) / l;
   const nz = (b[0] - a[0]) / l;
   let a0 = 1e9;
   let a1 = -1e9;
   let b0 = 1e9;
   let b1 = -1e9;
   for (const q of A) {
    const s = nx * q[0] + nz * q[1];
    a0 = Math.min(a0, s);
    a1 = Math.max(a1, s);
   }
   for (const q of B) {
    const s = nx * q[0] + nz * q[1];
    b0 = Math.min(b0, s);
    b1 = Math.max(b1, s);
   }
   const o = Math.min(a1, b1) - Math.max(a0, b0);
   if (o <= 0) return 0;
   min = Math.min(min, o);
  }
 }
 return min === Infinity ? 0 : min;
}
export const bbox = p => {
 let x0 = 1e18;
 let z0 = 1e18;
 let x1 = -1e18;
 let z1 = -1e18;
 for (const q of p) {
  x0 = Math.min(x0, q[0]);
  z0 = Math.min(z0, q[1]);
  x1 = Math.max(x1, q[0]);
  z1 = Math.max(z1, q[1]);
 }
 return [x0, z0, x1, z1];
};
/* convex hull (monotone chain), CCW */
export function hull(pts) {
 const s = pts.slice().sort((a, b) => a[0] - b[0] || a[1] - b[1]);
 if (s.length < 3) return s;
 const cr = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
 const lo = [];
 for (const q of s) {
  while (lo.length >= 2 && cr(lo[lo.length - 2], lo[lo.length - 1], q) <= 0) lo.pop();
  lo.push(q);
 }
 const up = [];
 for (let i = s.length - 1; i >= 0; i--) {
  const q = s[i];
  while (up.length >= 2 && cr(up[up.length - 2], up[up.length - 1], q) <= 0) up.pop();
  up.push(q);
 }
 return lo.slice(0, -1).concat(up.slice(0, -1));
}
export const ekey = (a, b) => a < b ? a * 1048576 + b : b * 1048576 + a;
/* Field sample that tolerates the 1x1 default Field and null */
export const isField = f => !!f && typeof f.sample === 'function' && f.nx > 1;
export const fs = (f, x, z) => isField(f) ? f.sample(x, z) : 0;
