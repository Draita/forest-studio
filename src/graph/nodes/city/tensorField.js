/*
 * city.tensorField - street direction field on a raster (phase 2a). Idea after probabletrain/MapGenerator (Chen et al., "Interactive Procedural
 * Street Modeling", SIGGRAPH 2008; LGPL-3, re-implemented from the description, no code copied): basis fields (a grid at `angle`, a radial field
 * around the centre, a boundary field that runs parallel to the river bank, a contour field that follows the terrain slope) are blended as
 * tensors T = sum w_i * (cos 2t_i, sin 2t_i). Grid weight is constant, radial decays as 1/(1+(d/s)^2), river and terrain weights fade with
 * distance to the bank / with flat ground, so the grid bends around the river and terrain.
 * Output `tensor` = { x0, z0, cell, n, A:Float32Array(n*n), B:Float32Array(n*n), W:Uint8Array(n*n) (1 = water) }
 */
import { defineNode, num, int } from '../../core/define.js';
import { T } from '../../core/types.js';
import { fs, isField } from '../../lib/citygeo.js';

export const tensorAt = (t, x, z) => {
 const u = (x - t.x0) / t.cell - 0.5;
 const v = (z - t.z0) / t.cell - 0.5;
 const n = t.n;
 const ix = Math.max(0, Math.min(n - 2, Math.floor(u)));
 const iz = Math.max(0, Math.min(n - 2, Math.floor(v)));
 const fx = Math.max(0, Math.min(1, u - ix));
 const fz = Math.max(0, Math.min(1, v - iz));
 const g = (a, i, j) => a[j * n + i];
 const lerp = a => (g(a, ix, iz) * (1 - fx) + g(a, ix + 1, iz) * fx) * (1 - fz) + (g(a, ix, iz + 1) * (1 - fx) + g(a, ix + 1, iz + 1) * fx) * fz;
 return [lerp(t.A), lerp(t.B)];
};
/* major direction unit vector at a point (minor = perpendicular) */
export const majorAt = (t, x, z) => {
 const [a, b] = tensorAt(t, x, z);
 const th = Math.atan2(b, a) / 2;
 return [Math.cos(th), Math.sin(th), Math.hypot(a, b)];
};
export const waterAt = (t, x, z) => {
 const ix = Math.floor((x - t.x0) / t.cell);
 const iz = Math.floor((z - t.z0) / t.cell);
 if (ix < 0 || iz < 0 || ix >= t.n || iz >= t.n) return false;
 return t.W[iz * t.n + ix] === 1;
};

export default defineNode({
 id: 'city.tensorField',
 title: 'Tensor Field',
 domain: 'city',
 version: 1,
 cost: 'slow',
 inputs: {
  height: T.Field,
  river: T.Field,
  cx: num(0, { min: -2000, max: 2000, unit: 'm' }),
  cz: num(0, { min: -2000, max: 2000, unit: 'm' }),
  size: num(400, { min: 100, max: 1500, unit: 'm' }),
  res: int(96, { min: 24, max: 192 }),
  angle: num(15, { min: -90, max: 90, unit: '°' }),
  radial: num(0.6, { min: 0, max: 4 }),
  riverW: num(6, { min: 0, max: 20 }),
  reach: num(40, { min: 8, max: 150, unit: 'm' }),
  terrainW: num(3, { min: 0, max: 20 })
 },
 outputs: { tensor: T.Any },
 run(i) {
  const n = Math.max(8, Math.round(i.res));
  const cell = i.size / n;
  const x0 = i.cx - i.size / 2;
  const z0 = i.cz - i.size / 2;
  const A = new Float32Array(n * n);
  const B = new Float32Array(n * n);
  const W = new Uint8Array(n * n);
  const th0 = i.angle * Math.PI / 180;
  const hasR = isField(i.river);
  const hasH = isField(i.height);
  /* water mask and chamfer distance to water (metres) */
  let D = null;
  if (hasR) {
   for (let jz = 0; jz < n; jz++) for (let jx = 0; jx < n; jx++) W[jz * n + jx] = fs(i.river, x0 + (jx + 0.5) * cell, z0 + (jz + 0.5) * cell) > 0.5 ? 1 : 0;
   D = new Float32Array(n * n);
   for (let k = 0; k < n * n; k++) D[k] = W[k] ? 0 : 1e9;
   const rel = (k, o, c) => {
    if (D[o] + c < D[k]) D[k] = D[o] + c;
   };
   const dg = cell * Math.SQRT2;
   for (let jz = 0; jz < n; jz++) for (let jx = 0; jx < n; jx++) {
    const k = jz * n + jx;
    if (jx > 0) rel(k, k - 1, cell);
    if (jz > 0) rel(k, k - n, cell);
    if (jx > 0 && jz > 0) rel(k, k - n - 1, dg);
    if (jx < n - 1 && jz > 0) rel(k, k - n + 1, dg);
   }
   for (let jz = n - 1; jz >= 0; jz--) for (let jx = n - 1; jx >= 0; jx--) {
    const k = jz * n + jx;
    if (jx < n - 1) rel(k, k + 1, cell);
    if (jz < n - 1) rel(k, k + n, cell);
    if (jx < n - 1 && jz < n - 1) rel(k, k + n + 1, dg);
    if (jx > 0 && jz < n - 1) rel(k, k + n - 1, dg);
   }
  }
  const dH = Math.max(8, cell);
  const s2 = i.size / 4;
  for (let jz = 0; jz < n; jz++) {
   for (let jx = 0; jx < n; jx++) {
    const x = x0 + (jx + 0.5) * cell;
    const z = z0 + (jz + 0.5) * cell;
    let a = Math.cos(2 * th0);
    let b = Math.sin(2 * th0);
    if (i.radial > 0) {
     const dx = x - i.cx;
     const dz = z - i.cz;
     const d = Math.hypot(dx, dz);
     const w = i.radial / (1 + (d / s2) * (d / s2));
     const t = Math.atan2(dz, dx) + Math.PI / 2;
     a += w * Math.cos(2 * t);
     b += w * Math.sin(2 * t);
    }
    if (hasR && D) {
     const dd = D[jz * n + jx];
     if (dd < i.reach && dd > 0) {
      const at = (u, v) => D[Math.max(0, Math.min(n - 1, v)) * n + Math.max(0, Math.min(n - 1, u))];
      const gx = at(jx + 1, jz) - at(jx - 1, jz);
      const gz = at(jx, jz + 1) - at(jx, jz - 1);
      if (Math.hypot(gx, gz) > 1e-6) {
       const k = 1 - dd / i.reach;
       const w = i.riverW * k * k * (3 - 2 * k);
       const t = Math.atan2(gz, gx) + Math.PI / 2;
       a += w * Math.cos(2 * t);
       b += w * Math.sin(2 * t);
      }
     }
    }
    if (hasH && i.terrainW > 0) {
     const gx = (fs(i.height, x + dH, z) - fs(i.height, x - dH, z)) / (2 * dH);
     const gz = (fs(i.height, x, z + dH) - fs(i.height, x, z - dH)) / (2 * dH);
     const sl = Math.hypot(gx, gz);
     if (sl > 0.04) {
      const w = i.terrainW * Math.min(1, (sl - 0.04) / 0.25);
      const t = Math.atan2(gz, gx) + Math.PI / 2;
      a += w * Math.cos(2 * t);
      b += w * Math.sin(2 * t);
     }
    }
    A[jz * n + jx] = a;
    B[jz * n + jx] = b;
   }
  }
  return { tensor: { x0, z0, cell, n, A, B, W } };
 }
});
