/*
 * plasterBake.js - the pure maths of sinks/wind.js windCol (no three.js): wet snow stuck to the windward side of trunks and limbs, rime on the windward sprays,
 * as vertex colours from a pristine copy. The atmosphere.windPlaster node computes the strengths (k, ST, R per tree layer); the sink only writes the result into the colour attribute.
 *
 * plasterInto(out, c0, P, N, kind, k, ST, R, bb)
 *   out  colour array to write (flat r,g,b); c0 pristine colours; P positions; N normals (kind 0 only)
 *   kind 0 trunk / limbs (strength k, snow colour ST), 1 twigs / leaves (strength k, rime R); bb = { minX, maxX, minY, maxY, minZ, maxZ } of the geometry
 */
import { sstep } from '../../lib/util.js';
import { WIND, cardRime } from './frostPlace.js';

export function plasterInto(out, c0, P, N, kind, k, ST, R, bb) {
 const wc = Math.cos(WIND);
 const ws = Math.sin(WIND);
 const top = bb.maxY || 1;
 const rad = Math.max(bb.maxX, -bb.minX, bb.maxZ, -bb.minZ) || 1;
 const n = P.length / 3;
 for (let i = 0; i < n; i++) {
  const q = i * 3;
  const x = P[q];
  const y = P[q + 1] / top;
  const z = P[q + 2];
  if (kind) {
   const f = 1 + k * 0.35 * sstep(0.05, 0.7, (x * wc + z * ws) / (Math.hypot(x, z) + 0.02 * top)) * sstep(0.1, 0.6, y);
   const rm = R ? Math.min(0.7, R * 0.6 * cardRime(x, y, z, rad, top)) : 0;
   for (let d = 0; d < 3; d++) {
    const v = c0[q + d] * f;
    out[q + d] = v + (1.7 - v) * rm;
   }
  } else {
   const w = Math.min(0.7, k * sstep(0.1, 0.7, N[q] * wc + N[q + 2] * ws) * sstep(-0.6, 0.1, N[q + 1]) * sstep(0.02, 0.12, y) * (0.55 + 0.45 * Math.sin(((x * 9.1) / top) * 10 + y * 23) * Math.sin(((z * 8.7) / top) * 10 - y * 19)));
   for (let d = 0; d < 3; d++) out[q + d] = c0[q + d] + (ST - c0[q + d]) * w;
  }
 }
}
