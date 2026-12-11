/*
 * roofs/mansard - steep skirt (70 deg, run <= 1.6 m) round the whole outline, then a shallow hipped top over the inset outline.
 * Skirt quads follow edge i of the footprint, so walls[i] and skirt i line up (dormers sit on them). Idea after OSM2World (tordanik, MIT) MansardRoof, own geometry.
 */
import { insetEdges } from '../../../lib/poly.js';
import { RAD, face, pushFace } from './common.js';
import { ridgeRoof } from './ridge.js';

export function buildMansard(ring, p = {}) {
 const n = ring.length;
 let m = 1.6;
 let inner = null;
 while (!inner && m > 0.2) {
  inner = insetEdges(ring, new Array(n).fill(m));
  if (!inner) m *= 0.6;
 }
 if (!inner) return null;
 const hm = m * Math.tan(70 * RAD);
 const faces = [];
 const eaves = [];
 for (let i = 0; i < n; i++) {
  const j = (i + 1) % n;
  const A = [ring[i][0], 0, ring[i][1]];
  const B = [ring[j][0], 0, ring[j][1]];
  pushFace(faces, face('slope', [A, B, [inner[j][0], hm, inner[j][1]], [inner[i][0], hm, inner[i][1]]]));
  eaves.push([A, B]);
 }
 const top = ridgeRoof(inner, { pitch: 20, overhang: 0 }, 'hip');
 if (top) for (const f of top.faces) faces.push({ ...f, poly3d: f.poly3d.map(q => [q[0], q[1] + hm, q[2]]) });
 /* no ridge roof fits the inner ring: close it with a flat cap */
 else pushFace(faces, face('flat', inner.map(q => [q[0], hm, q[1]])));
 return { type: 'mansard', pitch: p.pitch ?? 40, overhang: 0, ridgeDir: top ? top.ridgeDir : 0, faces, eaves, ridges: top ? top.ridges.map(r => r.map(q => [q[0], q[1] + hm, q[2]])) : [], top: hm + (top ? top.top : 0), skirt: hm };
}
