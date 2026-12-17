/* points.js - Points helpers (struct of arrays, see core/types.js). Pure, never mutate the inputs. */
import { makePoints } from '../core/types.js';

export { makePoints };
/* copy of p keeping only the indices in `idx` (in that order); every named attr is gathered too */
export function pick(p, idx) {
 const n = idx.length;
 const o = makePoints(n);
 for (let k = 0; k < n; k++) {
  const i = idx[k];
  for (let c = 0; c < 3; c++) {
   o.P[3 * k + c] = p.P[3 * i + c];
   o.N[3 * k + c] = p.N[3 * i + c];
  }
  o.rot[k] = p.rot[i];
  o.scale[k] = p.scale[i];
  o.id[k] = p.id[i];
 }
 for (const [name, a] of Object.entries(p.attrs || {})) {
  const w = p.n ? a.length / p.n : 1;
  const b = new a.constructor(n * w);
  for (let k = 0; k < n; k++) for (let c = 0; c < w; c++) b[k * w + c] = a[idx[k] * w + c];
  o.attrs[name] = b;
 }
 return o;
}
/* deep copy */
export const copy = p => pick(p, Array.from({ length: p.n }, (_, i) => i));
/* optional attr as a plain getter: attr(p, 'mat', 1) -> i => value (the fallback when the attr is missing) */
export const attr = (p, name, fallback = 0) => {
 const a = p.attrs && p.attrs[name];
 return a ? i => a[i] : () => fallback;
};
/* [x0, z0, x1, z1] bounds of a Points (null when empty) */
export function bounds(p) {
 if (!p.n) return null;
 let x0 = Infinity;
 let z0 = Infinity;
 let x1 = -Infinity;
 let z1 = -Infinity;
 for (let i = 0; i < p.n; i++) {
  x0 = Math.min(x0, p.P[3 * i]);
  x1 = Math.max(x1, p.P[3 * i]);
  z0 = Math.min(z0, p.P[3 * i + 2]);
  z1 = Math.max(z1, p.P[3 * i + 2]);
 }
 return [x0, z0, x1, z1];
}
/* 2D spatial hash over indices; near(x, z, r, f) calls f(i) for every stored index in the cells the disc touches (f returning false stops) */
export class Hash2 {
 constructor(cell = 4) {
  this.c = Math.max(cell, 1e-3);
  this.m = new Map();
 }
 key(i, j) {
  return i * 73856093 ^ j * 19349663;
 }
 add(i, x, z) {
  const k = this.key(Math.floor(x / this.c), Math.floor(z / this.c));
  const l = this.m.get(k);
  if (l) l.push(i);
  else this.m.set(k, [i]);
 }
 near(x, z, r, f) {
  const a = Math.floor((x - r) / this.c);
  const b = Math.floor((x + r) / this.c);
  const c = Math.floor((z - r) / this.c);
  const d = Math.floor((z + r) / this.c);
  for (let i = a; i <= b; i++) {
   for (let j = c; j <= d; j++) {
    const l = this.m.get(this.key(i, j));
    if (l) for (const q of l) if (f(q) === false) return;
   }
  }
 }
}
