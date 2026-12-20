/* Macro cliffs and outcrops (plan 3d). Pure: no DOM, no three.js. Rock blocks on ground steeper than 40 degrees within R (400 m) of the camera, outside the
   detail window (it places its own outcrops and boulders, gen/forest.js), plus a cluster on the steep end of every knoll flagged outcrop (G8).
   Sites come from a fixed 12 m lattice in macro coordinates, each cell hashed from the world seed and its index, so a block never moves or changes as
   the camera walks: only which cells are in reach changes. Nothing here is saved; rockMesh.js draws the list instanced. */
import { mul, sstep } from '../lib/util.js';

export const CELL = 12;
export const STEEP = Math.tan((40 * Math.PI) / 180);
export const VARIANTS = 6;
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
   if (sl < STEEP || r() > (0.2 + 0.4 * sstep(STEEP, 1.6, sl)) * (cl > 0.55 ? 1.3 : 0.12)) continue;
   /* long side along the contour, short side into the slope: a ledge of the cliff band, 4-12 m long. s = box metres (the mesh is a unit box,
      base at y 0). The flat base sits slope x half the depth below the centre ground, so the downhill edge is buried and the block steps out of the hill as a face */
   const L = 4 + 8 * r() ** 1.5;
   const d = L * (0.4 + 0.2 * r());
   const h = L * (0.5 + 0.35 * r());
   out.push({ x, y: S.M(x, z) - sl * d * 0.5 - 0.4 * h, z, v: (r() * VARIANTS) | 0, s: [L, h, d], ry: Math.atan2(hx, hz) + (r() - 0.5) * 0.4, kind: 'cliff' });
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
   const sh = s0 * (0.55 + 0.4 * r());
   const sl = Math.hypot(S.M(x + 3, z) - S.M(x - 3, z), S.M(x, z + 3) - S.M(x, z - 3)) / 6;
   out.push({ x, y: S.M(x, z) - sl * s0 * 0.5 - 0.1 * sh, z, v: (r() * VARIANTS) | 0, s: [s0, sh, s0], ry: r() * 6.283, kind: 'knoll' });
  }
 }
 return out;
}
