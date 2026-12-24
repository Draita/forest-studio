/* Macro cliffs and outcrops (plan 3d). Pure: no DOM, no three.js. Scanned rocks below the rock faces within R (400 m) of the camera, outside the
   detail window (it places its own outcrops and boulders, gen/forest.js). Sites come from a fixed 64 m lattice in macro coordinates, each cell hashed from the world seed and its index, so a block never moves or changes as
   the camera walks: only which cells are in reach changes. Nothing here is saved; rockMesh.js draws the list instanced. */
import { mul, sstep } from '../lib/util.js';

export const CELL = 12;
export const STEEP = Math.tan((40 * Math.PI) / 180);
export const NROCK = 9; /* round scans (3) and broken cuts of them (6): src/macro/rockCut.js */
export const NRUBBLE = 3; /* small stones of 80 triangles */
export const VARIANTS = NROCK + NRUBBLE;
const hr = (x, z, k) => (((Math.sin(x * 12.9898 + z * 78.233 + k * 37.719) * 43758.5453) % 1) + 1) % 1; /* a hash of the rock's place: the rubble does not use the cell's stream, which the camera's far() skips change */
const WIN = 460; /* window half size + 10 m, so no block pokes into the window */
const cellRnd = (seed, ix, iz) => mul((Math.imul(seed + 1, 73856093) ^ Math.imul(ix, 19349663) ^ Math.imul(iz, 83492791)) >>> 0);

/* sites [{ x, y, z, v (variant), s: [size, size, size], ry, sl, kind }] in scene (window) coordinates. S = macro sampler (M', slope, grad), cx, cz = camera.
   Rocks lie only where the ground itself shows rock or just below it: talus groups of 5-20 at the foot of a rock face (slope over STEEP within 45 m uphill),
   many 0.5-1.5 m and few 3-6 m, the bigger ones further downhill, and a few stuck in the face. A site on a crest (ground falling away uphill too) is skipped. */
const GC = 64; /* group cell, m */
export function rockSites(g, S, wx, wz, cx, cz, R = 400, win = null) {
 const out = [];
 const inW = (x, z) => Math.max(Math.abs(x), Math.abs(z)) < WIN,
  /* in the window only when it is filled (win.Ht = its ground), and not within an object's reach */
  blocked = (x, z) => inW(x, z) && (!win || win.keep.some(([a, c, r]) => (x - a) ** 2 + (z - c) ** 2 < r * r)),
  gy = (x, z) => (win && inW(x, z) ? win.Ht(x, z) : S.M(x, z)),
  far = (x, z) => blocked(x, z) || (x - cx) ** 2 + (z - cz) ** 2 > R * R;
 const grad = (x, z) => {
  const e = 3, hx = (S.M(x + e, z) - S.M(x - e, z)) / (2 * e), hz = (S.M(x, z + e) - S.M(x, z - e)) / (2 * e);
  return [hx, hz, Math.hypot(hx, hz)];
 };
 const i0 = Math.floor((cx + wx - R - 30) / GC), i1 = Math.floor((cx + wx + R + 30) / GC);
 const k0 = Math.floor((cz + wz - R - 30) / GC), k1 = Math.floor((cz + wz + R + 30) / GC);
 for (let iz = k0; iz <= k1; iz++)
  for (let ix = i0; ix <= i1; ix++) {
   const r = cellRnd(g.seed, ix, iz);
   const gx = (ix + r()) * GC - wx, gz = (iz + r()) * GC - wz;
   if (far(gx, gz) && (gx - cx) ** 2 + (gz - cz) ** 2 > (R + 30) ** 2) continue;
   const [hx, hz, sl0] = grad(gx, gz);
   if (sl0 < 0.3 || sl0 > STEEP * 1.3) continue; /* the foot of a face, not the face or the flat */
   const ux = hx / sl0, uz = hz / sl0; /* uphill */
   let face = 0;
   for (const d of [15, 30, 45]) face = Math.max(face, grad(gx + ux * d, gz + uz * d)[2]);
   if (face < STEEP || r() > 0.9) continue;
   const n = 8 + ((r() * 20) | 0), spread = 7 + 3 * r();
   for (let i = 0; i < n; i++) {
    const a = r() * 6.283, rr = spread * Math.sqrt(r());
    /* talus runs downhill: stretch along the fall line, bigger rocks further down */
    const la = Math.cos(a) * rr * 1.1, dn = Math.sin(a) * rr * 1.4, px = gx + uz * la - ux * dn, pz = gz - ux * la - uz * dn; /* across and down the slope: a fan, not a row */
    const t = Math.max(0, Math.min(1, 0.5 - (((px - gx) * ux + (pz - gz) * uz) / (2 * spread)))); /* 0 uphill .. 1 downhill */
    /* 80 % between 0.3 and 1.2 m, a few up to 4 m, the big ones more likely downhill */
    const big = r() < 0.05 + 0.2 * t, size = big ? 1.2 + 2.8 * r() ** 1.6 : 0.3 + 0.9 * r();
    const rv = r(), ryj = r();
    if (far(px, pz)) continue;
    const [qx, qz, sl] = grad(px, pz);
    if (S.M(px + (qx / (sl || 1)) * 8, pz + (qz / (sl || 1)) * 8) < S.M(px, pz) - 0.3) continue; /* crest: falls away uphill as well */
    out.push({ x: px, y: gy(px, pz), z: pz, v: (rv * NROCK) | 0, s: [size, size, size], ry: Math.atan2(qx, qz) + (ryj - 0.5) * 1.6, sl, kind: 'talus' });
    /* rubble round the larger rocks: 2-4 stones of 0.1-0.3 m, a little more downhill */
    if (size > 0.7)
     for (let k = 0, nk = 2 + ((hr(px, pz, 9) * 3) | 0); k < nk; k++) {
      const aa = hr(px, pz, k * 5) * 6.283, rd = size * (0.5 + 0.9 * hr(px, pz, k * 5 + 1)), bx = px + Math.cos(aa) * rd - ux * rd * 0.4, bz = pz + Math.sin(aa) * rd - uz * rd * 0.4, sz2 = 0.1 + 0.2 * hr(px, pz, k * 5 + 2);
      if (far(bx, bz)) continue;
      out.push({ x: bx, y: gy(bx, bz), z: bz, v: NROCK + ((hr(px, pz, k * 5 + 3) * NRUBBLE) | 0), s: [sz2, sz2, sz2], ry: hr(px, pz, k * 5 + 4) * 6.283, sl: grad(bx, bz)[2], kind: 'rubble' });
     }
   }
   /* two or three stuck in the face above, sunk deep */
   for (let i = 0, m = (r() * 3) | 0; i < m; i++) {
    const d = 12 + 28 * r(), px = gx + ux * d + (r() - 0.5) * 16, pz = gz + uz * d + (r() - 0.5) * 16, size = 1 + 3 * r() ** 1.5, rv = r(), ryj = r();
    if (far(px, pz)) continue;
    const [qx, qz, sl] = grad(px, pz);
    if (sl < STEEP) continue;
    out.push({ x: px, y: gy(px, pz), z: pz, v: (rv * NROCK) | 0, s: [size, size, size], ry: Math.atan2(qx, qz) + (ryj - 0.5) * 0.8, sl, kind: 'cliff', deep: 1 });
   }
  }
 return out;
}
