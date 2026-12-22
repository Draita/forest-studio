/* Macro cliffs and outcrops (plan 3d). Pure: no DOM, no three.js. Rock blocks on ground steeper than 40 degrees within R (400 m) of the camera, outside the
   detail window (it places its own outcrops and boulders, gen/forest.js), plus a cluster on the steep end of every knoll flagged outcrop (G8).
   Sites come from a fixed 12 m lattice in macro coordinates, each cell hashed from the world seed and its index, so a block never moves or changes as
   the camera walks: only which cells are in reach changes. Nothing here is saved; rockMesh.js draws the list instanced. */
import { mul, sstep } from '../lib/util.js';

export const CELL = 12;
export const STEEP = Math.tan((40 * Math.PI) / 180);
export const VARIANTS = 3; /* the scanned rocks of assets/models (rock_07, rock_09, rock_face_01) */
const WIN = 460; /* window half size + 10 m, so no block pokes into the window */
const cellRnd = (seed, ix, iz) => mul((Math.imul(seed + 1, 73856093) ^ Math.imul(ix, 19349663) ^ Math.imul(iz, 83492791)) >>> 0);

/* sites [{ x, y, z, v (variant), s: [sx, sy, sz], ry, kind }] in scene (window) coordinates. S = macro sampler (M', slope, grad), cx, cz = camera */
export function rockSites(g, S, wx, wz, cx, cz, R = 400) {
 const out = [];
 const far = (x, z) => Math.max(Math.abs(x), Math.abs(z)) < WIN || (x - cx) ** 2 + (z - cz) ** 2 > R * R;
 const i0 = Math.floor((cx + wx - R) / CELL);
 const i1 = Math.floor((cx + wx + R) / CELL);
 const k0 = Math.floor((cz + wz - R) / CELL);
 const k1 = Math.floor((cz + wz + R) / CELL);
 for (let iz = k0; iz <= k1; iz++)
  for (let ix = i0; ix <= i1; ix++) {
   const r = cellRnd(g.seed, ix, iz);
   const x = (ix + r()) * CELL - wx;
   const z = (iz + r()) * CELL - wz;
   if (far(x, z)) continue;
   const e = 3;
   const hx = (S.M(x + e, z) - S.M(x - e, z)) / (2 * e);
   const hz = (S.M(x, z + e) - S.M(x, z - e)) / (2 * e);
   const sl = Math.hypot(hx, hz);
   /* clusters: a coarse 72 m cell either holds talus (dense) or almost none; its own hash, no draw from the cell stream */
   const cl = cellRnd(g.seed ^ 0x2545f491, Math.floor(x / 72), Math.floor(z / 72))();
   if (sl < STEEP || r() > (0.1 + 0.2 * sstep(STEEP, 1.6, sl)) * (cl > 0.55 ? 1.3 : 0.08)) continue;
   /* a scanned rock: s = [size, size, size] (its longest side in metres; rockMesh.js scales it uniformly, at most 20 % apart per axis). y is the ground at the site: rockMesh sinks the foot and tilts it with slope sl */
   const L = 2.5 + 6 * r() ** 1.6;
   out.push({ x, y: S.M(x, z), z, v: (r() * VARIANTS) | 0, s: [L, L, L], ry: Math.atan2(hx, hz) + (r() - 0.5) * 1.2, sl, kind: 'cliff' });
  }
 /* G8 knolls flagged outcrop: 3-5 blocks on the steep (lee) end, along the grain */
 for (const k of g.knolls) {
  if (!k.outcrop) continue;
  const r = cellRnd(g.seed ^ 0x5bd1e995, Math.round(k.x), Math.round(k.z));
  const n = 3 + ((r() * 3) | 0);
  for (let i = 0; i < n; i++) {
   const t = 0.25 + 0.2 * r();
   const o = (r() - 0.5) * k.len * 0.25;
   const x = k.x + Math.cos(k.a) * k.len * t - Math.sin(k.a) * o - wx;
   const z = k.z + Math.sin(k.a) * k.len * t + Math.cos(k.a) * o - wz;
   if (far(x, z)) continue;
   const s0 = (i ? 1.5 : 3) + k.h * 0.4 * r();
   const sl = Math.hypot(S.M(x + 3, z) - S.M(x - 3, z), S.M(x, z + 3) - S.M(x, z - 3)) / 6;
   out.push({ x, y: S.M(x, z), z, v: (r() * VARIANTS) | 0, s: [s0, s0, s0], ry: r() * 6.283, sl, kind: 'knoll' });
  }
 }
 return out;
}
