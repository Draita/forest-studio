/*
 * bgeo - small geometry accumulator for the buildings: planar polygons / boxes / cones into one buffer per material key (the PM keys of propmats.js).
 * Colours are sRGB in, vertex colours linear out (x ** 2.2, clamped < .9; snow keys stay raw), uv is metric (1 unit = 1 m) and planar per face, so the scanned
 * textures tile per metre exactly like the props'. Frames place local boxes: local x along the wall (right), y up, z out of the wall.
 */
import * as THREE from 'three/webgpu';
import earcut from 'earcut';
import LOOK from './buildingLook.json' with { type: 'json' };

const SNOWK = new Set(['rsnow', 'snow']);
/* albedo floor (buildingLook.json albedoFloor): dark paints never fall below a real paint's reflectance, so shaded walls take the snow bounce instead of reading pitch black */
const AF = LOOK.albedoFloor;
const AFSKIP = new RegExp(AF.skip);
/* the same floor for the vertex colours of any prop geometry (propmats.js propMesh), in place on the (cloned) colour attribute */
export const liftColors = (k, geo) => {
 if (AFSKIP.test(k) || !geo.attributes.color) return geo;
 const c = geo.attributes.color;
 for (let i = 0; i < c.count; i++) {
  const q = albedoLift(k, [c.getX(i), c.getY(i), c.getZ(i)]);
  c.setXYZ(i, q[0], q[1], q[2]);
 }
 return geo;
};
export const albedoLift = (k, q) => {
 if (AFSKIP.test(k)) return q;
 const L = 0.2126 * q[0] + 0.7152 * q[1] + 0.0722 * q[2];
 if (L >= AF.min) return q;
 if (L < 1e-4) return [AF.min, AF.min, AF.min];
 const s = Math.min(AF.lift, AF.min / L);
 return q.map(x => x * s + (AF.min - L * s));
};
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const nrm = v => {
 const l = Math.hypot(v[0], v[1], v[2]) || 1;
 return [v[0] / l, v[1] / l, v[2] / l];
};

/* a frame: origin o, right r (horizontal), out n (horizontal); up is +y */
export const frameOf = (o, rx, rz, nx, nz) => ({ o, r: [rx, 0, rz], n: [nx, 0, nz] });
export const toW = (f, x, y, z) => [f.o[0] + f.r[0] * x + f.n[0] * z, f.o[1] + y, f.o[2] + f.r[2] * x + f.n[2] * z];

export class BGeo {
 constructor() {
  this.G = {};
  /* per material key: added to the uv v of every face (the wall panel joints land on the slabs, buildings.js) */
  this.vOff = {};
 }
 buf(k) {
  /* window panes (wglass*) also carry F = per-vertex frost (amount, pane-local x, y m; 0 = none) for the crystalline frost shader (propmats.js frostMask) */
  return (this.G[k] ??= { P: [], N: [], C: [], U: [], GY: [], I: [], F: k.startsWith('wglass') ? [] : null, T: k === 'rsnow' ? [] : null });
 }
 /* planar polygon (3D points, outward normal n, sRGB colour col or per-vertex fn); triangulated with earcut, winding fixed to n */
 poly(k, pts, n, col, op = {}) {
  if (pts.length < 3) return;
  const b = this.buf(k);
  const nn = nrm(n);
  const ax = Math.abs(nn[0]) > Math.abs(nn[1]) && Math.abs(nn[0]) > Math.abs(nn[2]) ? 0 : Math.abs(nn[1]) > Math.abs(nn[2]) ? 1 : 2;
  const flat = [];
  for (const p of pts) for (let d = 0; d < 3; d++) if (d !== ax) flat.push(p[d]);
  const tri = pts.length === 3 ? [0, 1, 2] : pts.length === 4 && !op.concave ? [0, 1, 2, 0, 2, 3] : earcut(flat);
  /* planar metric uv */
  let T = [-nn[2], 0, nn[0]];
  if (Math.hypot(T[0], T[2]) < 1e-3) T = [1, 0, 0];
  T = nrm(T);
  let V = nrm(cross(nn, T));
  if (V[1] < 0) V = V.map(x => -x);
  const s = op.uvScale || 1;
  const base = b.P.length / 3;
  pts.forEach((p, i) => {
   b.P.push(p[0], p[1], p[2]);
   b.N.push(nn[0], nn[1], nn[2]);
   const c = typeof col === 'function' ? col(p, i) : col;
   const q = SNOWK.has(k) ? c : albedoLift(k, c.map(x => x ** 2.2));
   b.C.push(Math.min(0.9, Math.max(0, q[0])), Math.min(0.9, Math.max(0, q[1])), Math.min(0.9, Math.max(0, q[2])));
   if (b.F) b.F.push(...(op.fr ? op.fr[i] : [0, 0, 0]));
   /* op.uv = explicit per-vertex uv (the 'wroom' window-local uv, roomNode.js) */
   if (op.uv) b.U.push(op.uv[i][0], op.uv[i][1]);
   else b.U.push(dot(p, T) * s + (op.u0 || 0), dot(p, V) * s + (op.v0 || 0) + (this.vOff[k] || 0));
   /* gy: ground height (local y) under this face, set by the builder via this.gyCur (wall weathering foot band) */
   b.GY.push(this.gyCur || 0);
  });
  for (let i = 0; i < tri.length; i += 3) {
   const A = pts[tri[i]];
   const B = pts[tri[i + 1]];
   const C = pts[tri[i + 2]];
   const g = cross([B[0] - A[0], B[1] - A[1], B[2] - A[2]], [C[0] - A[0], C[1] - A[1], C[2] - A[2]]);
   if (dot(g, nn) >= 0) b.I.push(base + tri[i], base + tri[i + 1], base + tri[i + 2]);
   else b.I.push(base + tri[i], base + tri[i + 2], base + tri[i + 1]);
  }
 }
 quad(k, a, b, c, d, n, col, op) {
  this.poly(k, [a, b, c, d], n, col, op);
 }
 /* box in a frame, centre (cx, cy, cz), size w x h x d; `skip` = faces not to emit ('b' back, 'd' down) */
 box(k, f, cx, cy, cz, w, h, d, col, skip = '') {
  const x0 = cx - w / 2;
  const x1 = cx + w / 2;
  const y0 = cy - h / 2;
  const y1 = cy + h / 2;
  const z0 = cz - d / 2;
  const z1 = cz + d / 2;
  const P = (x, y, z) => toW(f, x, y, z);
  const nw = v => [f.r[0] * v[0] + f.n[0] * v[2], v[1], f.r[2] * v[0] + f.n[2] * v[2]];
  this.poly(k, [P(x0, y0, z1), P(x1, y0, z1), P(x1, y1, z1), P(x0, y1, z1)], nw([0, 0, 1]), col);
  this.poly(k, [P(x0, y1, z0), P(x0, y1, z1), P(x1, y1, z1), P(x1, y1, z0)], [0, 1, 0], col);
  this.poly(k, [P(x1, y0, z0), P(x1, y0, z1), P(x1, y1, z1), P(x1, y1, z0)], nw([1, 0, 0]), col);
  this.poly(k, [P(x0, y0, z0), P(x0, y0, z1), P(x0, y1, z1), P(x0, y1, z0)], nw([-1, 0, 0]), col);
  if (!skip.includes('d')) this.poly(k, [P(x0, y0, z0), P(x1, y0, z0), P(x1, y0, z1), P(x0, y0, z1)], [0, -1, 0], col);
  if (!skip.includes('b')) this.poly(k, [P(x0, y0, z0), P(x1, y0, z0), P(x1, y1, z0), P(x0, y1, z0)], nw([0, 0, -1]), col);
 }
 /* n-sided cone / frustum from (x,y,z) base radius r0 up (or down for h < 0) to radius r1 */
 cone(k, p, r0, r1, h, n, col) {
  const ring = (r, y) => [...Array(n)].map((_, i) => [p[0] + Math.cos((i / n) * 6.2832) * r, p[1] + y, p[2] + Math.sin((i / n) * 6.2832) * r]);
  const A = ring(r0, 0);
  const B = ring(r1, h);
  for (let i = 0; i < n; i++) {
   const j = (i + 1) % n;
   const m = (i + 0.5) / n * 6.2832;
   this.poly(k, [A[i], A[j], B[j], B[i]], [Math.cos(m), (r0 - r1) / (Math.abs(h) || 1) * Math.sign(h || 1), Math.sin(m)], col);
  }
  if (r1 > 1e-4) this.poly(k, B, [0, Math.sign(h || 1), 0], col);
 }
 /* icicle: n-sided spike hanging from p down L, radius r0 at the top tapering as (1-t)^0.75 with a little wobble (ph = phase) and a slight sideways bend (bend x, z in m at the tip); ring colours run from
    the milky base colour cb to the clear tip colour ct */
 icicle(k, p, r0, L, n, cb, ct, ph = 0, bend = [0, 0]) {
  const ts = [0, 0.25, 0.55, 0.8, 1];
  const rings = ts.map(t => {
   const r = t >= 1 ? 0.002 : r0 * (1 - t) ** 0.75 * (1 + 0.14 * Math.sin(ph * 6.28 + t * 9));
   const c = [0, 1, 2].map(i => cb[i] + (ct[i] - cb[i]) * Math.min(1, t * 1.6));
   return { r, c, y: -L * t, o: [bend[0] * t * t, bend[1] * t * t] };
  });
  for (let j = 0; j + 1 < rings.length; j++) {
   const A = rings[j];
   const Bq = rings[j + 1];
   const ring = (q, i) => [p[0] + q.o[0] + Math.cos((i / n) * 6.2832 + ph) * q.r, p[1] + q.y, p[2] + q.o[1] + Math.sin((i / n) * 6.2832 + ph) * q.r];
   for (let i = 0; i < n; i++) {
    const m = ((i + 0.5) / n) * 6.2832 + ph;
    const c = [0, 1, 2].map(q => (A.c[q] + Bq.c[q]) / 2);
    this.poly(k, [ring(A, i), ring(A, i + 1), ring(Bq, i + 1), ring(Bq, i)], [Math.cos(m), (A.r - Bq.r) / (L / 4), Math.sin(m)], c);
   }
  }
 }
 geos() {
  const out = {};
  for (const k in this.G) {
   const b = this.G[k];
   if (!b.I.length) continue;
   const g = new THREE.BufferGeometry();
   g.setAttribute('position', new THREE.Float32BufferAttribute(b.P, 3));
   g.setAttribute('normal', new THREE.Float32BufferAttribute(b.N, 3));
   g.setAttribute('color', new THREE.Float32BufferAttribute(b.C, 3));
   g.setAttribute('uv', new THREE.Float32BufferAttribute(b.U, 2));
   if (b.F && b.F.length === b.P.length) g.setAttribute('frost', new THREE.Float32BufferAttribute(b.F, 3));
   /* rsnow: T = sparse per-vertex 'toe' weight (wall-foot drift outer edge, 1 = street snow; 0 elsewhere): the shader fades the normal map to the plain normal there */
   if (b.T) { const t = new Float32Array(b.P.length / 3); for (const i in b.T) t[i] = b.T[i]; g.setAttribute('toe', new THREE.Float32BufferAttribute(t, 1)); }
   if (b.GY.length === b.U.length / 2) g.setAttribute('gy', new THREE.Float32BufferAttribute(b.GY, 1));
   g.setIndex(b.I);
   g.computeBoundingSphere();
   out[k] = g;
  }
  return out;
 }
}
