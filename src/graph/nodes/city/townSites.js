/*
 * city.townSites - Voronoi patches of a town on a spiral of seeds, clipped to a circle (or to a boundary polygon), Lloyd-relaxed.
 * Spiral seeds r_i = R*sqrt(i/n), theta_i = i*golden + jitter, Voronoi from d3-delaunay (ISC, Mike Bostock, https://github.com/d3/d3-delaunay).
 * The patch layout idea follows watabou's Medieval Fantasy City Generator (TownGeneratorOS, GPL-3); no code copied.
 * Output `sites` = { cx, cz, R, verts:[[x,z]], cells:[{ id, v:[vertex index, CCW], c:[x,z], area, r }] }  (r = centre distance / R).
 * Vertices are shared between neighbouring cells and jittered consistently, so cells stay watertight.
 */
import { Delaunay } from 'd3-delaunay';
import { defineNode, num, int } from '../../core/define.js';
import { T } from '../../core/types.js';
import { area, centroid, clipHalf, hull, pip, tagged, ccw } from '../../lib/citygeo.js';

const GOLD = Math.PI * (3 - Math.sqrt(5));
const jit = (x, z, s, k) => {
 let h = Math.imul(Math.round(x * 64) | 0, 0x27d4eb2d) ^ Math.imul(Math.round(z * 64) | 0, 0x165667b1) ^ s;
 h = Math.imul(h ^ h >>> 15, 0x2c1b3c6d);
 h = Math.imul(h ^ h >>> 12, 0x297a2d39);
 h ^= h >>> 15;
 return ((h >>> 0) / 4294967296 - 0.5) * 2 * k;
};

export function cellsFor(pts, clip, relax) {
 let P = pts;
 let cells = [];
 const [x0, z0, x1, z1] = clip.bounds;
 for (let it = 0; it <= relax; it++) {
  const vor = new Delaunay(Float64Array.from(P.flat())).voronoi([x0 - 1, z0 - 1, x1 + 1, z1 + 1]);
  cells = [];
  for (let i = 0; i < P.length; i++) {
   const ring = vor.cellPolygon(i);
   if (!ring) continue;
   let poly = tagged(ccw(ring.slice(0, -1)));
   for (const [nx, nz, c] of clip.planes) {
    poly = clipHalf(poly, nx, nz, c, 0);
    if (poly.p.length < 3) break;
   }
   if (poly.p.length < 3 || area(poly.p) < 1) continue;
   cells.push({ site: i, p: poly.p });
  }
  if (it < relax) P = P.map((q, i) => {
   const c = cells.find(k => k.site === i);
   return c ? centroid(c.p) : q;
  });
 }
 return cells;
}

export default defineNode({
 id: 'city.townSites',
 title: 'Town Sites',
 domain: 'city',
 version: 1,
 cost: 'slow',
 inputs: {
  boundary: T.Any,
  cx: num(0, { min: -2000, max: 2000, unit: 'm' }),
  cz: num(0, { min: -2000, max: 2000, unit: 'm' }),
  radius: num(140, { min: 30, max: 600, unit: 'm' }),
  cells: int(80, { min: 6, max: 400 }),
  relax: int(2, { min: 0, max: 4 }),
  jitter: num(1, { min: 0, max: 4, unit: 'm' })
 },
 outputs: { sites: T.Any },
 examples: [{ params: { cells: 30, radius: 80 }, expect: o => o.sites.cells.length > 15 || 'too few cells' }],
 run(i, ctx) {
  const rng = ctx.rng;
  const seed = (rng() * 4294967296) | 0;
  let bd = Array.isArray(i.boundary) && i.boundary.length >= 3 ? ccw(i.boundary.map(q => [q[0], q[1]])) : null;
  let cx = i.cx;
  let cz = i.cz;
  let R = i.radius;
  let planes;
  if (bd) {
   const hl = hull(bd);
   const c = centroid(bd);
   cx = c[0];
   cz = c[1];
   R = Math.max(10, ...bd.map(q => Math.hypot(q[0] - cx, q[1] - cz)));
   planes = hl.map((a, k) => {
    const b = hl[(k + 1) % hl.length];
    const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    const nx = -(b[1] - a[1]) / l;
    const nz = (b[0] - a[0]) / l;
    return [nx, nz, nx * a[0] + nz * a[1]];
   });
  } else {
   const K = 32;
   planes = [];
   for (let k = 0; k < K; k++) {
    const a0 = k / K * Math.PI * 2;
    const a1 = (k + 1) / K * Math.PI * 2;
    const a = [cx + Math.cos(a0) * R, cz + Math.sin(a0) * R];
    const b = [cx + Math.cos(a1) * R, cz + Math.sin(a1) * R];
    const l = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const nx = -(b[1] - a[1]) / l;
    const nz = (b[0] - a[0]) / l;
    planes.push([nx, nz, nx * a[0] + nz * a[1]]);
   }
  }
  const n = Math.max(3, Math.round(i.cells));
  const pts = [];
  const want = bd ? Math.ceil(n * 1.6) : n;
  for (let k = 0; k < want && pts.length < n; k++) {
   const r = R * Math.sqrt((k + 0.5) / want) * 0.97;
   const th = k * GOLD + (rng() - 0.5) * 0.5;
   const q = [cx + Math.cos(th) * r, cz + Math.sin(th) * r];
   if (bd && !pip(bd, q[0], q[1])) continue;
   pts.push(q);
  }
  if (pts.length < 3) pts.push([cx + 1, cz], [cx, cz + 1], [cx - 1, cz - 1]);
  const raw = cellsFor(pts, { bounds: [cx - R, cz - R, cx + R, cz + R], planes }, Math.round(i.relax));
  /* shared vertices: nearby Voronoi corners are merged (no sliver edges), then jittered; any jitter that makes a patch concave is undone */
  const md = 2;
  const base = [];
  const grid = new Map();
  const gk = (u, v) => u * 73856093 ^ v * 19349663;
  const vertOf = q => {
   const u = Math.floor(q[0] / md);
   const v = Math.floor(q[1] / md);
   for (let du = -1; du <= 1; du++) {
    for (let dv = -1; dv <= 1; dv++) {
     for (const id of grid.get(gk(u + du, v + dv)) || []) if (Math.hypot(base[id][0] - q[0], base[id][1] - q[1]) < md) return id;
    }
   }
   const id = base.length;
   base.push([q[0], q[1]]);
   if (!grid.has(gk(u, v))) grid.set(gk(u, v), []);
   grid.get(gk(u, v)).push(id);
   return id;
  };
  const rings = [];
  for (const c of raw) {
   const v = [];
   for (const q of c.p) {
    const id = vertOf(q);
    if (v[v.length - 1] !== id) v.push(id);
   }
   if (v.length > 1 && v[0] === v[v.length - 1]) v.pop();
   if (new Set(v).size >= 3 && v.length >= 3) rings.push(v);
  }
  const off = base.map(q => [jit(q[0], q[1], seed, i.jitter), jit(q[1], q[0], seed ^ 0x5bd1e995, i.jitter)]);
  const pos = id => [base[id][0] + off[id][0], base[id][1] + off[id][1]];
  for (let pass = 0; pass < 6; pass++) {
   let flips = 0;
   for (const v of rings) {
    for (let k2 = 0; k2 < v.length; k2++) {
     const A = pos(v[k2]);
     const B = pos(v[(k2 + 1) % v.length]);
     const C = pos(v[(k2 + 2) % v.length]);
     if ((B[0] - A[0]) * (C[1] - B[1]) - (B[1] - A[1]) * (C[0] - B[0]) < -1e-6) {
      for (const id of [v[k2], v[(k2 + 1) % v.length], v[(k2 + 2) % v.length]]) off[id] = [0, 0];
      flips++;
     }
    }
   }
   if (!flips) break;
  }
  const verts = base.map((_, id) => pos(id));
  const cellsOut = [];
  for (const v of rings) {
   const p = v.map(j => verts[j]);
   const a = area(p);
   if (a < 1) continue;
   const ce = centroid(p);
   cellsOut.push({ id: 0, v, c: ce, area: a, r: Math.hypot(ce[0] - cx, ce[1] - cz) / R });
  }
  cellsOut.sort((a, b) => a.r - b.r);
  cellsOut.forEach((c, j) => c.id = j);
  return { sites: { cx, cz, R, verts, cells: cellsOut } };
 }
});
