/*
 * curves.js - Curves helpers (core/types.js Curves: offsets, P, radius, parent, t). Pure, no three.js.
 *   curveLen(c, i)                         arc length of curve i
 *   sampleCurve(c, i, s)                   { p:[x,y,z], t:[tx,ty,tz] unit tangent, r } at arc length s of curve i
 *   forSegments(c, f)                      f(curveIndex, ax, ay, az, bx, by, bz) for every segment
 *   pointsAlong(c, mode, count, spacing, offsetDeg, rng, max)   Points on curves: rings | spiral | tips | random
 */
import { makePoints } from '../core/types.js';

const range = (c, i) => [c.offsets[i], c.offsets[i + 1]];
export function curveLen(c, i) {
 const [a, b] = range(c, i);
 let s = 0;
 for (let k = a + 1; k < b; k++) s += Math.hypot(c.P[3 * k] - c.P[3 * k - 3], c.P[3 * k + 1] - c.P[3 * k - 2], c.P[3 * k + 2] - c.P[3 * k - 1]);
 return s;
}
export function forSegments(c, f) {
 for (let i = 0; i < c.count; i++) {
  const [a, b] = range(c, i);
  for (let k = a + 1; k < b; k++) f(i, c.P[3 * k - 3], c.P[3 * k - 2], c.P[3 * k - 1], c.P[3 * k], c.P[3 * k + 1], c.P[3 * k + 2]);
 }
}
export function sampleCurve(c, i, s) {
 const [a, b] = range(c, i);
 const out = { p: [0, 0, 0], t: [0, 1, 0], r: 0 };
 if (b <= a) return out;
 out.p = [c.P[3 * a], c.P[3 * a + 1], c.P[3 * a + 2]];
 out.r = c.radius[a] || 0;
 let acc = 0;
 for (let k = a + 1; k < b; k++) {
  const dx = c.P[3 * k] - c.P[3 * k - 3];
  const dy = c.P[3 * k + 1] - c.P[3 * k - 2];
  const dz = c.P[3 * k + 2] - c.P[3 * k - 1];
  const l = Math.hypot(dx, dy, dz);
  if (l > 1e-9) out.t = [dx / l, dy / l, dz / l];
  if (s <= acc + l || k === b - 1) {
   const f = l > 1e-9 ? Math.min(1, Math.max(0, (s - acc) / l)) : 0;
   out.p = [c.P[3 * k - 3] + dx * f, c.P[3 * k - 2] + dy * f, c.P[3 * k - 1] + dz * f];
   out.r = (c.radius[k - 1] || 0) + ((c.radius[k] || 0) - (c.radius[k - 1] || 0)) * f;
   return out;
  }
  acc += l;
 }
 return out;
}
/* unit vector around axis t at azimuth a */
const around = (t, a) => {
 const up = Math.abs(t[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0];
 let ux = t[1] * up[2] - t[2] * up[1];
 let uy = t[2] * up[0] - t[0] * up[2];
 let uz = t[0] * up[1] - t[1] * up[0];
 const ul = Math.hypot(ux, uy, uz) || 1;
 ux /= ul;
 uy /= ul;
 uz /= ul;
 const vx = t[1] * uz - t[2] * uy;
 const vy = t[2] * ux - t[0] * uz;
 const vz = t[0] * uy - t[1] * ux;
 const c = Math.cos(a);
 const s = Math.sin(a);
 return [ux * c + vx * s, uy * c + vy * s, uz * c + vz * s];
};

export function pointsAlong(c, mode, count, spacing, offsetDeg, rng, max = 1e9) {
 const rows = [];
 const off = offsetDeg * Math.PI / 180;
 const step = Math.max(spacing, 0.01);
 const n = Math.max(1, Math.round(count));
 const add = (ci, s, total, a, radial) => {
  if (rows.length >= max) return;
  const q = sampleCurve(c, ci, s);
  const dir = radial ? around(q.t, a) : q.t;
  const rr = radial ? q.r : 0;
  rows.push([q.p[0] + dir[0] * rr, q.p[1] + dir[1] * rr, q.p[2] + dir[2] * rr, dir[0], dir[1], dir[2], a, ci, total > 1e-9 ? s / total : 0, q.r]);
 };
 for (let ci = 0; ci < c.count && rows.length < max; ci++) {
  const total = curveLen(c, ci);
  if (c.offsets[ci + 1] <= c.offsets[ci]) continue;
  if (mode === 'tips') add(ci, total, total, 0, false);
  else if (mode === 'random') {
   for (let k = 0; k < n; k++) add(ci, rng() * total, total, rng() * Math.PI * 2, true);
  } else {
   const steps = Math.min(Math.floor(total / step) + 1, 100000);
   for (let k = 0; k < steps; k++) {
    if (mode === 'spiral') add(ci, k * step, total, k * off, true);
    else for (let j = 0; j < n; j++) add(ci, k * step, total, k * off + j * Math.PI * 2 / n, true);
   }
  }
 }
 const p = makePoints(rows.length);
 const cv = new Uint32Array(rows.length);
 const tt = new Float32Array(rows.length);
 const rad = new Float32Array(rows.length);
 rows.forEach((r, k) => {
  p.P.set([r[0], r[1], r[2]], 3 * k);
  p.N.set([r[3], r[4], r[5]], 3 * k);
  p.rot[k] = r[6];
  p.id[k] = k;
  cv[k] = r[7];
  tt[k] = r[8];
  rad[k] = r[9];
 });
 p.attrs = { curve: cv, t: tt, radius: rad };
 return p;
}
