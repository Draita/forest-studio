/*
 * roofs/common - shared bits of the roof builders (plain functions, no run(): the node registry ignores this file).
 * A roof object (heights are metres above the eave level roof.y0, which the roof node sets; spec.base + y0 is the wall top):
 *   { type, pitch (deg), overhang, ridgeDir (rad), faces:[{ kind, poly3d:[[x,y,z]..], normal:[x,y,z] }], eaves:[[a3,b3]..], ridges:[[a3,b3]..] }
 * face kinds: 'slope' (takes snow + roof material), 'flat', 'gable' (wall material), 'glazing', 'parapetOuter|Inner', 'coping' (see roofs/parapetFlat.js).
 */
import { obb, area } from '../../../lib/poly.js';

export const RAD = Math.PI / 180;

/* long-axis box of a ring: local (U along the long side, V across) -> world; isRect true when the ring fills its box */
export function rectBox(ring, dir = null) {
 const o = obb(ring);
 let ux = o.ux;
 let uz = o.uz;
 let a = o.w / 2;
 let b = o.d / 2;
 if (b > a) {
  [a, b] = [b, a];
  [ux, uz] = [-o.uz, o.ux];
 }
 /* optional wanted ridge direction [x, z]: use the box axis closest to it as U (the ridge) */
 if (Array.isArray(dir) && Math.hypot(dir[0], dir[1]) > 1e-6 && Math.abs(dir[0] * -uz + dir[1] * ux) > Math.abs(dir[0] * ux + dir[1] * uz)) {
  [a, b] = [b, a];
  [ux, uz] = [-uz, ux];
 }
 const A = Math.abs(area(ring));
 return { cx: o.cx, cz: o.cz, ux, uz, vx: -uz, vz: ux, a, b, isRect: ring.length === 4 && A > 1e-6 && Math.abs(A - 4 * a * b) < 0.02 * A };
}
export const toWorld = (bx, U, V, y) => [bx.cx + U * bx.ux + V * bx.vx, y, bx.cz + U * bx.uz + V * bx.vz];

/* drop consecutive duplicate 3D points */
export const dedupe = pts => pts.filter((p, i) => {
 const q = pts[(i + 1) % pts.length];
 return Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]) > 1e-4;
});

/* Newell normal of a 3D polygon, flipped to point along `hint` */
export function face(kind, pts, hint = [0, 1, 0]) {
 const p = dedupe(pts);
 if (p.length < 3) return null;
 let nx = 0;
 let ny = 0;
 let nz = 0;
 for (let i = 0; i < p.length; i++) {
  const a = p[i];
  const b = p[(i + 1) % p.length];
  nx += (a[1] - b[1]) * (a[2] + b[2]);
  ny += (a[2] - b[2]) * (a[0] + b[0]);
  nz += (a[0] - b[0]) * (a[1] + b[1]);
 }
 const l = Math.hypot(nx, ny, nz);
 if (l < 1e-8) return null;
 const s = nx * hint[0] + ny * hint[1] + nz * hint[2] < 0 ? -1 : 1;
 return { kind, poly3d: p, normal: [s * nx / l, s * ny / l, s * nz / l] };
}

export const pushFace = (faces, f) => {
 if (f) faces.push(f);
};

/* a roof with nothing on it (used when the footprint is degenerate) */
export const emptyRoof = type => ({ type, pitch: 0, overhang: 0, ridgeDir: 0, faces: [], eaves: [], ridges: [] });
