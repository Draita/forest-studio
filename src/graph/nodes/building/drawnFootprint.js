/*
 * building.drawnFootprint - first stage for a drawn house: the outline the player clicked on the ground (ring.pts = [[x, z], ...] in house-local metres, the layer's p.fp)
 * instead of building.footprint's style rectangle / L / T / U. The ring is made CCW and cleaned (repeated and collinear corners dropped); edge i stays edge i for the later stages.
 * Hand-clicked corners are squared up (snapRing): walls within SNAP_DEG of the house's main axis or its right angle become exactly parallel / square, so roofs and their snow meet cleanly; real diagonals stay.
 * Fewer than 3 usable corners or a tiny area: the style's own footprint (so a half-drawn outline still gives a house).
 */
import { defineNode, int, enumOf, stroke } from '../../core/define.js';
import { T, makeSpec } from '../../core/types.js';
import { area } from '../../lib/poly.js';
import { mul } from './common.js';
import { STYLE_IDS } from './styles/index.js';
import { buildFootprint } from './footprint.js';

export const SNAP_DEG = 12;
/* square up a hand-drawn ring: main axis = the longest wall; every wall within SNAP_DEG of that axis or its right angle is made exactly axis-aligned
   (in the axis frame a near-horizontal wall gives both its corners the wall's mean z, a near-vertical one their mean x; a corner between two snapped walls gets both) */
export function snapRing(P, deg = SNAP_DEG) {
 const n = P.length;
 if (n < 3 || !(deg > 0)) return P;
 let ax = 0, best = -1;
 for (let i = 0; i < n; i++) {
  const a = P[i], b = P[(i + 1) % n], l = Math.hypot(b[0] - a[0], b[1] - a[1]);
  if (l > best) ((best = l), (ax = Math.atan2(b[1] - a[1], b[0] - a[0])));
 }
 const c = Math.cos(ax), s = Math.sin(ax), tol = Math.sin((deg * Math.PI) / 180);
 const Q = P.map(([x, z]) => [x * c + z * s, -x * s + z * c]);
 const R = Q.map(q => q.slice());
 for (let i = 0; i < n; i++) {
  const a = Q[i], b = Q[(i + 1) % n], dx = b[0] - a[0], dz = b[1] - a[1], l = Math.hypot(dx, dz) || 1;
  if (Math.abs(dz) / l < tol) R[i][1] = R[(i + 1) % n][1] = (a[1] + b[1]) / 2;
  else if (Math.abs(dx) / l < tol) R[i][0] = R[(i + 1) % n][0] = (a[0] + b[0]) / 2;
 }
 return R.map(([x, z]) => [+(x * c - z * s).toFixed(3), +(x * s + z * c).toFixed(3)]);
}

/* drop corners closer than 0.3 m to the last kept one and corners on a straight line (< ~3 deg turn) */
export function cleanRing(pts) {
 const P = [];
 for (const q of pts || []) if (Array.isArray(q) && Number.isFinite(q[0]) && Number.isFinite(q[1]) && !(P.length && Math.hypot(q[0] - P.at(-1)[0], q[1] - P.at(-1)[1]) < 0.3)) P.push([q[0], q[1]]);
 if (P.length > 2 && Math.hypot(P[0][0] - P.at(-1)[0], P[0][1] - P.at(-1)[1]) < 0.3) P.pop();
 P.splice(0, P.length, ...snapRing(P));
 for (let i = 0; P.length > 3 && i < P.length; ) {
  const a = P[(i + P.length - 1) % P.length], b = P[i], c = P[(i + 1) % P.length];
  const cr = (b[0] - a[0]) * (c[1] - b[1]) - (b[1] - a[1]) * (c[0] - b[0]);
  const l = Math.hypot(b[0] - a[0], b[1] - a[1]) * Math.hypot(c[0] - b[0], c[1] - b[1]);
  if (Math.abs(cr) < 0.05 * l) P.splice(i, 1);
  else i++;
 }
 return P.length >= 3 && Math.abs(area(P)) > 4 ? (area(P) < 0 ? P.reverse() : P) : null;
}

export function drawnStage(i) {
 const ring = cleanRing(i.ring?.pts);
 if (!ring) return buildFootprint({ style: i.style, shape: 'auto', w: 0, d: 0, x: 0, z: 0, rot: 0, seed: i.seed }, mul((i.seed | 0) ^ 0x4f31));
 const walls = ring.map((_, k) => ({ a: k, b: (k + 1) % ring.length, party: false, street: k === 0, bands: [] }));
 return makeSpec({ id: '', seed: i.seed | 0, style: i.style, footprint: ring, walls });
}

export default defineNode({
 id: 'building.drawnFootprint',
 title: 'Drawn Footprint',
 domain: 'building',
 version: 1,
 cost: 'fast',
 inputs: {
  style: enumOf(STYLE_IDS, 'plasterTown'),
  ring: stroke(),
  seed: int(1, { min: 0, max: 99999 })
 },
 outputs: { spec: T.BuildingSpec },
 run(i) {
  return { spec: drawnStage(i) };
 },
 examples: [
  {
   params: { style: 'cottage', seed: 2, ring: { pts: [[0, 0], [8, 0], [8, 0.02], [8, 5], [4, 5], [4, 9], [0, 9], [0, 4.5]] } },
   expect(o) {
    const f = o.spec.footprint;
    return f.length === 6 || `corners ${f.length}`;
   }
  }
 ]
});
