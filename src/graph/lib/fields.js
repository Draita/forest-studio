/* fields.js - small Field helpers shared by graph nodes (pure, no three.js). */
import { TiledField } from '../core/tiles.js';

export const clamp = (v, a, b) => v < a ? a : v > b ? b : v;
export const sstep = (a, b, x) => {
 if (b === a) return x < a ? 0 : 1;
 const t = clamp((x - a) / (b - a), 0, 1);
 return t * t * (3 - 2 * t);
};
/* an unlinked Field socket is the 1x1 default */
export const isUnset = f => !f || (f.nx === 1 && f.nz === 1);
/* an empty Field with the grid of `like`, or a square size x size grid centred on the origin when `like` is unset */
export const makeLike = (like, size = 100, res = 32, tile = 32) => {
 if (!isUnset(like)) return new TiledField({ nx: like.nx, nz: like.nz, x0: like.x0, z0: like.z0, cell: like.cell, tile: like.tile });
 const n = Math.max(1, Math.round(res));
 return new TiledField({ nx: n, nz: n, x0: -size / 2, z0: -size / 2, cell: size / n, tile });
};
/* the first set Field of the list (grid donor), else null */
export const firstSet = (...fs) => fs.find(f => !isUnset(f)) || null;
export const extent = f => ({ x0: f.x0, z0: f.z0, x1: f.x0 + f.nx * f.cell, z1: f.z0 + f.nz * f.cell });
/* slope as rise / run from central differences of a height Field */
export const slopeOf = (h, x, z, d = 0.75) => Math.hypot(h.sample(x + d, z) - h.sample(x - d, z), h.sample(x, z + d) - h.sample(x, z - d)) / (2 * d);
/* unit normal of a height Field at (x, z), [nx, ny, nz] */
export const normalOf = (h, x, z, d = 0.75) => {
 const gx = (h.sample(x + d, z) - h.sample(x - d, z)) / (2 * d);
 const gz = (h.sample(x, z + d) - h.sample(x, z - d)) / (2 * d);
 const l = Math.hypot(gx, 1, gz);
 return [-gx / l, 1 / l, -gz / l];
};
/* distance from (px, pz) to segment (ax, az)-(bx, bz) */
export const segDist = (px, pz, ax, az, bx, bz) => {
 const dx = bx - ax;
 const dz = bz - az;
 const l2 = dx * dx + dz * dz;
 const t = l2 > 1e-12 ? clamp(((px - ax) * dx + (pz - az) * dz) / l2, 0, 1) : 0;
 return Math.hypot(px - (ax + dx * t), pz - (az + dz * t));
};
