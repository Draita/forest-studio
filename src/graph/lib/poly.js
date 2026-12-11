/*
 * poly.js - pure 2D polygon helpers for the City Generator (no three.js, no DOM). Runs in Node and the browser.
 *
 * A ring is an array of [x, z] pairs, no repeated closing point. "CCW" here means a POSITIVE shoelace area in (x, z):
 * area = 1/2 * sum(x_i * z_j - x_j * z_i). For a CCW ring the OUTWARD normal of edge (dx, dz) is (dz, -dx).
 * (Seen from above in three.js, +x right and +z towards the viewer, that is visually clockwise. Everything here is consistent with it.)
 * Flat form (Float32Array x,z,x,z..) is used in the Polygons socket type: toFlat(ring) / fromFlat(arr).
 *
 * Functions (all pure, inputs never mutated):
 *   area(r) signed, ccw(r) -> copy oriented CCW, cw(r), perimeter(r), centroid(r), bbox(r) -> {x0,z0,x1,z1}, isConvex(r)
 *   pointIn(r, x, z)  nearestOnRing(r, x, z) -> { d, i, t, x, z }
 *   edgeDir(r, i) -> { x, z, len, nx, nz }   (unit direction and outward normal of edge i -> i+1, CCW rings)
 *   longestEdge(r) -> index   obb(r) -> { cx, cz, ux, uz, w, d, ang }   minimum-area oriented box (rotating over edge directions)
 *   rectRing(w, d, cx, cz, ang)  simplify(r, eps)  rotate(r, ang, cx, cz)  translate(r, dx, dz)
 *   splitByLine(r, px, pz, dx, dz) -> [ring, ring] | [r]     (convex or concave, one cut)
 *   inset(r, d) -> ring | null   miter inset (d > 0 shrinks, d < 0 grows), null when the ring collapses
 *   insetEdges(r, ds[]) -> ring | null  per-edge distances (used for blank party walls and jetties)
 *   triangulate(r, holes?) -> { verts: [[x,z]..], tris: Uint32Array }   (earcut, ISC)
 *   initClipper() async, then offsetClip(rings, delta, join) / unionRings(rings) / clipRings(subj, clip, op) - js-angusj-clipper (MIT)
 *     for general lot / block work; asm.js build, no wasm file to ship.
 *
 * Credits: earcut (Mapbox, ISC), js-angusj-clipper (MIT, Clipper by Angus Johnson, Boost licence). See CREDITS.md.
 */
import earcut from 'earcut';

const EPS = 1e-9;

export const toFlat = r => {
 const a = new Float32Array(r.length * 2);
 for (let i = 0; i < r.length; i++) {
  a[2 * i] = r[i][0];
  a[2 * i + 1] = r[i][1];
 }
 return a;
};
export const fromFlat = a => {
 const r = [];
 for (let i = 0; i + 1 < a.length; i += 2) r.push([a[i], a[i + 1]]);
 return r;
};

export const area = r => {
 let s = 0;
 for (let i = 0, n = r.length; i < n; i++) {
  const a = r[i];
  const b = r[(i + 1) % n];
  s += a[0] * b[1] - b[0] * a[1];
 }
 return s / 2;
};
export const ccw = r => (area(r) >= 0 ? r.map(p => [p[0], p[1]]) : r.map(p => [p[0], p[1]]).reverse());
export const cw = r => ccw(r).reverse();

export const perimeter = r => {
 let s = 0;
 for (let i = 0, n = r.length; i < n; i++) s += Math.hypot(r[(i + 1) % n][0] - r[i][0], r[(i + 1) % n][1] - r[i][1]);
 return s;
};

export const centroid = r => {
 let a = 0;
 let cx = 0;
 let cz = 0;
 for (let i = 0, n = r.length; i < n; i++) {
  const p = r[i];
  const q = r[(i + 1) % n];
  const k = p[0] * q[1] - q[0] * p[1];
  a += k;
  cx += (p[0] + q[0]) * k;
  cz += (p[1] + q[1]) * k;
 }
 if (Math.abs(a) < EPS) {
  const b = bbox(r);
  return [(b.x0 + b.x1) / 2, (b.z0 + b.z1) / 2];
 }
 return [cx / (3 * a), cz / (3 * a)];
};

export const bbox = r => {
 let x0 = Infinity;
 let z0 = Infinity;
 let x1 = -Infinity;
 let z1 = -Infinity;
 for (const p of r) {
  x0 = Math.min(x0, p[0]);
  x1 = Math.max(x1, p[0]);
  z0 = Math.min(z0, p[1]);
  z1 = Math.max(z1, p[1]);
 }
 return { x0, z0, x1, z1 };
};

export const isConvex = r => {
 const s = Math.sign(area(r)) || 1;
 for (let i = 0, n = r.length; i < n; i++) {
  const a = r[i];
  const b = r[(i + 1) % n];
  const c = r[(i + 2) % n];
  if (s * ((b[0] - a[0]) * (c[1] - b[1]) - (b[1] - a[1]) * (c[0] - b[0])) < -1e-9) return false;
 }
 return true;
};

/* even-odd point in polygon */
export const pointIn = (r, x, z) => {
 let c = false;
 for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
  const a = r[i];
  const b = r[j];
  if (a[1] > z !== b[1] > z && x < (b[0] - a[0]) * (z - a[1]) / (b[1] - a[1]) + a[0]) c = !c;
 }
 return c;
};

export const nearestOnRing = (r, x, z) => {
 let best = { d: Infinity, i: 0, t: 0, x: 0, z: 0 };
 for (let i = 0, n = r.length; i < n; i++) {
  const a = r[i];
  const b = r[(i + 1) % n];
  const dx = b[0] - a[0];
  const dz = b[1] - a[1];
  const l2 = dx * dx + dz * dz;
  const t = l2 < EPS ? 0 : Math.max(0, Math.min(1, ((x - a[0]) * dx + (z - a[1]) * dz) / l2));
  const px = a[0] + dx * t;
  const pz = a[1] + dz * t;
  const d = Math.hypot(x - px, z - pz);
  if (d < best.d) best = { d, i, t, x: px, z: pz };
 }
 return best;
};

/* unit direction and OUTWARD normal of edge i -> i+1 of a CCW ring */
export const edgeDir = (r, i) => {
 const a = r[i];
 const b = r[(i + 1) % r.length];
 const dx = b[0] - a[0];
 const dz = b[1] - a[1];
 const len = Math.hypot(dx, dz) || 1;
 return { x: dx / len, z: dz / len, len: Math.hypot(dx, dz), nx: dz / len, nz: -dx / len };
};

export const longestEdge = r => {
 let bi = 0;
 let bl = -1;
 for (let i = 0; i < r.length; i++) {
  const l = edgeDir(r, i).len;
  if (l > bl) {
   bl = l;
   bi = i;
  }
 }
 return bi;
};

/* minimum-area oriented bounding box: the box is flush with one polygon edge (rotating-calipers shortcut) */
export const obb = r => {
 let best = null;
 for (let i = 0, n = r.length; i < n; i++) {
  const e = edgeDir(r, i);
  if (e.len < EPS) continue;
  let u0 = Infinity;
  let u1 = -Infinity;
  let v0 = Infinity;
  let v1 = -Infinity;
  for (const p of r) {
   const u = p[0] * e.x + p[1] * e.z;
   const v = -p[0] * e.z + p[1] * e.x;
   u0 = Math.min(u0, u);
   u1 = Math.max(u1, u);
   v0 = Math.min(v0, v);
   v1 = Math.max(v1, v);
  }
  const a = (u1 - u0) * (v1 - v0);
  if (!best || a < best.a - 1e-9) best = { a, e, u0, u1, v0, v1 };
 }
 if (!best) return { cx: 0, cz: 0, ux: 1, uz: 0, w: 0, d: 0, ang: 0 };
 const { e, u0, u1, v0, v1 } = best;
 const cu = (u0 + u1) / 2;
 const cv = (v0 + v1) / 2;
 return { cx: cu * e.x - cv * e.z, cz: cu * e.z + cv * e.x, ux: e.x, uz: e.z, w: u1 - u0, d: v1 - v0, ang: Math.atan2(e.z, e.x) };
};

export const rotate = (r, ang, cx = 0, cz = 0) => {
 const c = Math.cos(ang);
 const s = Math.sin(ang);
 return r.map(p => [cx + (p[0] - cx) * c - (p[1] - cz) * s, cz + (p[0] - cx) * s + (p[1] - cz) * c]);
};
export const translate = (r, dx, dz) => r.map(p => [p[0] + dx, p[1] + dz]);

/* centred w x d rectangle (CCW), rotated by ang (radians) about its centre */
export const rectRing = (w, d, cx = 0, cz = 0, ang = 0) => rotate([[cx - w / 2, cz - d / 2], [cx + w / 2, cz - d / 2], [cx + w / 2, cz + d / 2], [cx - w / 2, cz + d / 2]], ang, cx, cz);

/* drop duplicate and (nearly) collinear points */
export const simplify = (r, eps = 1e-4) => {
 let o = r.slice();
 let changed = true;
 while (changed && o.length > 3) {
  changed = false;
  for (let i = 0; i < o.length; i++) {
   const a = o[(i + o.length - 1) % o.length];
   const b = o[i];
   const c = o[(i + 1) % o.length];
   const dup = Math.hypot(b[0] - a[0], b[1] - a[1]) < eps;
   const col = Math.abs((b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])) < eps * Math.max(1, Math.hypot(c[0] - a[0], c[1] - a[1]));
   if (dup || col) {
    o.splice(i, 1);
    changed = true;
    break;
   }
  }
 }
 return o;
};

/* split by the infinite line through (px,pz) with direction (dx,dz): returns the pieces left and right of it */
export const splitByLine = (r, px, pz, dx, dz) => {
 const n = r.length;
 const side = r.map(p => dx * (p[1] - pz) - dz * (p[0] - px));
 if (side.every(s => s >= -1e-9) || side.every(s => s <= 1e-9)) return [r.map(p => [p[0], p[1]])];
 const L = [];
 const R = [];
 for (let i = 0; i < n; i++) {
  const a = r[i];
  const b = r[(i + 1) % n];
  const sa = side[i];
  const sb = side[(i + 1) % n];
  if (sa >= 0) L.push([a[0], a[1]]);
  if (sa <= 0) R.push([a[0], a[1]]);
  if (sa * sb < 0) {
   const t = sa / (sa - sb);
   const q = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
   L.push(q);
   R.push([q[0], q[1]]);
  }
 }
 const out = [simplify(L), simplify(R)].filter(p => p.length >= 3 && Math.abs(area(p)) > 1e-6);
 return out.length ? out : [r.map(p => [p[0], p[1]])];
};

/* per-edge miter inset of a CCW ring: ds[i] is the inward distance of edge i -> i+1 (negative grows it) */
export const insetEdges = (ring, ds) => {
 const r = ring;
 const n = r.length;
 if (n < 3) return null;
 const lines = [];
 for (let i = 0; i < n; i++) {
  const e = edgeDir(r, i);
  const d = ds[i];
  /* inward normal is -(nx,nz) */
  lines.push({ px: r[i][0] - e.nx * d, pz: r[i][1] - e.nz * d, dx: e.x, dz: e.z });
 }
 const out = [];
 for (let i = 0; i < n; i++) {
  const a = lines[(i + n - 1) % n];
  const b = lines[i];
  const den = a.dx * b.dz - a.dz * b.dx;
  if (Math.abs(den) < 1e-9) {
   out.push([b.px, b.pz]);
   continue;
  }
  const t = ((b.px - a.px) * b.dz - (b.pz - a.pz) * b.dx) / den;
  let x = a.px + a.dx * t;
  let z = a.pz + a.dz * t;
  /* limit extreme miters at very sharp corners */
  const lim = 4 * Math.max(...ds.map(Math.abs), 0.01);
  const m = Math.hypot(x - r[i][0], z - r[i][1]);
  if (m > lim) {
   x = r[i][0] + (x - r[i][0]) * lim / m;
   z = r[i][1] + (z - r[i][1]) * lim / m;
  }
  out.push([x, z]);
 }
 const A0 = area(r);
 const A1 = area(out);
 if (A1 * A0 <= 0 || Math.abs(A1) < 1e-6) return null;
 return out;
};

export const inset = (r, d) => insetEdges(ccw(r), new Array(r.length).fill(d));

export const triangulate = (r, holes = []) => {
 const verts = [...r];
 const flat = [];
 for (const p of r) flat.push(p[0], p[1]);
 const hi = [];
 for (const h of holes) {
  hi.push(flat.length / 2);
  for (const p of h) {
   verts.push(p);
   flat.push(p[0], p[1]);
  }
 }
 const idx = earcut(flat, hi, 2);
 return { verts, tris: Uint32Array.from(idx) };
};

/* ---- clipper (optional, async init): general offset / union / clip for lots and blocks ---- */
let CL = null;
let clipperLib = null;
const SCALE = 1000;
export const initClipper = async () => {
 if (CL) return CL;
 clipperLib = await import('js-angusj-clipper');
 CL = await clipperLib.loadNativeClipperLibInstanceAsync(clipperLib.NativeClipperLibRequestedFormat.AsmJsOnly);
 return CL;
};
const toPath = r => r.map(p => ({ x: Math.round(p[0] * SCALE), y: Math.round(p[1] * SCALE) }));
const fromPath = p => p.map(q => [q.x / SCALE, q.y / SCALE]);
const need = () => {
 if (!CL) throw new Error('poly: call await initClipper() first');
};
/* delta > 0 grows, < 0 shrinks (metres); join 'miter' | 'round' | 'square' */
export const offsetClip = (rings, delta, join = 'miter') => {
 need();
 const jt = { miter: clipperLib.JoinType.Miter, round: clipperLib.JoinType.Round, square: clipperLib.JoinType.Square }[join];
 const res = CL.offsetToPaths({ delta: delta * SCALE, offsetInputs: [{ data: rings.map(toPath), joinType: jt, endType: clipperLib.EndType.ClosedPolygon }], miterLimit: 3 });
 return (res || []).map(fromPath);
};
export const unionRings = rings => {
 need();
 const res = CL.clipToPaths({ clipType: clipperLib.ClipType.Union, subjectInputs: [{ data: rings.map(toPath), closed: true }], subjectFillType: clipperLib.PolyFillType.NonZero });
 return (res || []).map(fromPath);
};
export const clipRings = (subj, clip, op = 'intersection') => {
 need();
 const ct = { intersection: clipperLib.ClipType.Intersection, union: clipperLib.ClipType.Union, difference: clipperLib.ClipType.Difference, xor: clipperLib.ClipType.Xor }[op];
 const res = CL.clipToPaths({ clipType: ct, subjectInputs: [{ data: subj.map(toPath), closed: true }], clipInputs: [{ data: clip.map(toPath) }], subjectFillType: clipperLib.PolyFillType.NonZero, clipFillType: clipperLib.PolyFillType.NonZero });
 return (res || []).map(fromPath);
};
