/*
 * modernpoly.js - pure polygon helpers for the modern building nodes (phase 2b). No three.js, no DOM.
 * Polygons are arrays of [x, z] pairs. "CCW" means a positive shoelace sum in (x, z); the inside is LEFT of each edge direction.
 * Kept separate from poly.js (city 1a) so the two do not conflict; swap to poly.js later if it grows the same helpers.
 *
 *   area(p) signedArea(p) ensureCCW(p) centroid(p) bounds(p) isConvex(p) pointIn(p, x, z)
 *   inset(p, d) -> polygon | null   miter offset to the inside; null when it collapses or flips (convex and mild concave shapes)
 *   maxInset(p, minArea) -> largest d for which inset() still works
 *   obb(p) -> { ux, uz, vx, vz, minU, maxU, minV, maxV, w, d }   minimum-area box; u is the long axis; point = U*u + V*v (absolute coords)
 *   obbPoint(box, U, V) -> [x, z]
 *   clipConvex(subject, clip) -> polygon | null   Sutherland-Hodgman, `clip` must be convex
 *   edges(p) -> [{ i, a, b, len, dx, dz, nx, nz }]   (nx, nz) = outward unit normal
 *   BuildingSpec helpers (shape from docs/city-generator.md section 2): topFootprint(spec) floorTops(spec) wallsOf(spec, k) fallbackSpec(rng, o)
 */
const EPS = 1e-9;

export const signedArea = p => {
 let s = 0;
 for (let i = 0; i < p.length; i++) {
  const a = p[i];
  const b = p[(i + 1) % p.length];
  s += a[0] * b[1] - b[0] * a[1];
 }
 return s / 2;
};
export const area = p => Math.abs(signedArea(p));
export const ensureCCW = p => signedArea(p) < 0 ? p.slice().reverse().map(q => [q[0], q[1]]) : p.map(q => [q[0], q[1]]);

export const centroid = p => {
 let x = 0;
 let z = 0;
 for (const q of p) {
  x += q[0];
  z += q[1];
 }
 return [x / (p.length || 1), z / (p.length || 1)];
};

export const bounds = p => {
 let x0 = Infinity;
 let z0 = Infinity;
 let x1 = -Infinity;
 let z1 = -Infinity;
 for (const q of p) {
  x0 = Math.min(x0, q[0]);
  x1 = Math.max(x1, q[0]);
  z0 = Math.min(z0, q[1]);
  z1 = Math.max(z1, q[1]);
 }
 return { x0, z0, x1, z1 };
};

export const edges = p => p.map((a, i) => {
 const b = p[(i + 1) % p.length];
 const dx = b[0] - a[0];
 const dz = b[1] - a[1];
 const len = Math.hypot(dx, dz);
 const k = len > EPS ? 1 / len : 0;
 return { i, a, b, len, dx: dx * k, dz: dz * k, nx: dz * k, nz: -dx * k };
});

export const isConvex = p => {
 for (let i = 0; i < p.length; i++) {
  const a = p[i];
  const b = p[(i + 1) % p.length];
  const c = p[(i + 2) % p.length];
  if ((b[0] - a[0]) * (c[1] - b[1]) - (b[1] - a[1]) * (c[0] - b[0]) < -1e-7) return false;
 }
 return true;
};

export const pointIn = (p, x, z) => {
 let c = false;
 for (let i = 0, j = p.length - 1; i < p.length; j = i++) {
  const a = p[i];
  const b = p[j];
  if (a[1] > z !== b[1] > z && x < (b[0] - a[0]) * (z - a[1]) / (b[1] - a[1]) + a[0]) c = !c;
 }
 return c;
};

/* inward miter offset of a polygon by d metres (result is CCW) */
export function inset(poly, d) {
 const p = ensureCCW(poly);
 const n = p.length;
 if (n < 3) return null;
 if (d <= 0) return p;
 const es = edges(p);
 const out = [];
 for (let i = 0; i < n; i++) {
  const e0 = es[(i + n - 1) % n];
  const e1 = es[i];
  if (e0.len < EPS || e1.len < EPS) return null;
  /* offset lines: point + left normal * d, left normal = -outward */
  const p0x = e0.a[0] - e0.nx * d;
  const p0z = e0.a[1] - e0.nz * d;
  const p1x = e1.a[0] - e1.nx * d;
  const p1z = e1.a[1] - e1.nz * d;
  const den = e0.dx * e1.dz - e0.dz * e1.dx;
  if (Math.abs(den) < 1e-6) {
   out.push([p1x, p1z]);
   continue;
  }
  const t = ((p1x - p0x) * e1.dz - (p1z - p0z) * e1.dx) / den;
  out.push([p0x + e0.dx * t, p0z + e0.dz * t]);
 }
 const a1 = signedArea(out);
 if (!(a1 > 0.05) || a1 >= area(p)) return null;
 /* every edge must keep its direction, else the offset flipped it */
 const eo = edges(out);
 for (let i = 0; i < n; i++) if (eo[i].len < 1e-3 || eo[i].dx * es[i].dx + eo[i].dz * es[i].dz < 0.999) return null;
 return out;
}

export function maxInset(poly, minArea = 1) {
 let lo = 0;
 let hi = Math.max(1, Math.sqrt(area(poly)));
 for (let k = 0; k < 14; k++) {
  const mid = (lo + hi) / 2;
  const r = inset(poly, mid);
  if (r && area(r) >= minArea) lo = mid;
  else hi = mid;
 }
 return lo;
}

export function obb(poly) {
 const p = ensureCCW(poly);
 let best = null;
 for (const e of edges(p)) {
  if (e.len < EPS) continue;
  let u0 = Infinity;
  let u1 = -Infinity;
  let v0 = Infinity;
  let v1 = -Infinity;
  for (const q of p) {
   const u = q[0] * e.dx + q[1] * e.dz;
   const v = -q[0] * e.dz + q[1] * e.dx;
   u0 = Math.min(u0, u);
   u1 = Math.max(u1, u);
   v0 = Math.min(v0, v);
   v1 = Math.max(v1, v);
  }
  const a = (u1 - u0) * (v1 - v0);
  if (!best || a < best.a) best = { a, e, u0, u1, v0, v1 };
 }
 if (!best) return { ux: 1, uz: 0, vx: 0, vz: 1, minU: -0.5, maxU: 0.5, minV: -0.5, maxV: 0.5, w: 1, d: 1 };
 const { e } = best;
 let { u0, u1, v0, v1 } = best;
 let ux = e.dx;
 let uz = e.dz;
 /* make u the long axis: the new u is the old v axis, the new v is minus the old u axis */
 if (v1 - v0 > u1 - u0) {
  ux = -e.dz;
  uz = e.dx;
  [u0, u1, v0, v1] = [v0, v1, -u1, -u0];
 }
 return { ux, uz, vx: -uz, vz: ux, minU: u0, maxU: u1, minV: v0, maxV: v1, w: u1 - u0, d: v1 - v0 };
}
export const obbPoint = (b, U, V) => [U * b.ux + V * b.vx, U * b.uz + V * b.vz];

export function clipConvex(subject, clip) {
 let out = subject;
 for (const e of edges(ensureCCW(clip))) {
  if (!out.length) return null;
  const inp = out;
  out = [];
  const side = q => (q[0] - e.a[0]) * -e.nx + (q[1] - e.a[1]) * -e.nz;
  for (let i = 0; i < inp.length; i++) {
   const a = inp[i];
   const b = inp[(i + 1) % inp.length];
   const sa = side(a);
   const sb = side(b);
   if (sa >= 0) out.push(a);
   if (sa >= 0 !== sb >= 0) {
    const t = sa / (sa - sb);
    out.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]);
   }
  }
 }
 return out.length >= 3 && area(out) > 1e-4 ? out : null;
}

/* ---- BuildingSpec helpers ---- */

/* outline of the top storey (building.setbacks writes per-floor outlines to floors[k].footprint) */
export const topFootprint = spec => {
 const fl = spec.floors || [];
 const top = fl[fl.length - 1];
 return top && top.footprint ? top.footprint : spec.footprint;
};

/* y (relative to spec.base) of the bottom of every floor, and the roof level as the last entry */
export const floorTops = spec => {
 const ys = [];
 let y = spec.plinth || 0;
 for (const f of spec.floors || []) {
  ys.push(y);
  y += f.h;
 }
 ys.push(y);
 return ys;
};

/* walls of floor k. inset() keeps edge i at index i, so these indices match spec.walls. */
/* is a party wall open (glazed) at floor bottom y? style.partyFrom enables it; with the neighbour's height known (wall.nbH, city.lotSpecs) from that roof up, else from floor partyFrom */
export const partyOpenAt = (style, wall, k, y) => !!wall.party && style.partyFrom >= 0 && (wall.nbH > 0 ? y >= wall.nbH + 0.3 : k >= style.partyFrom);
export const wallsOf = (spec, k = 0) => {
 const f = (spec.floors || [])[k];
 const fp = f && f.footprint ? f.footprint : spec.footprint;
 return edges(fp).map(e => {
  const w = (spec.walls || [])[e.i] || {};
  return { ...e, party: !!w.party, street: !!w.street, nbH: w.nbH || 0 };
 });
};

export function fallbackSpec(rng, o = {}) {
 const w = 14 + rng() * 16;
 const d = 10 + rng() * 10;
 const footprint = [[-w / 2, -d / 2], [w / 2, -d / 2], [w / 2, d / 2], [-w / 2, d / 2]];
 const n = o.floors || 4 + Math.floor(rng() * 10);
 const h = o.storeyH || 3.2;
 return {
  id: 'fallback',
  seed: Math.floor(rng() * 1e6),
  style: o.style || 'concreteBlock',
  footprint,
  base: 0,
  plinth: 0.4,
  floors: Array.from({ length: n }, () => ({ h, inset: 0, jetty: 0 })),
  roof: { type: 'flat', pitch: 0, overhang: 0, ridgeDir: 0, faces: [], eaves: [], ridges: [] },
  walls: footprint.map((_, i) => ({ a: i, b: (i + 1) % 4, party: false, street: i === 0, bands: [] })),
  modules: []
 };
}
