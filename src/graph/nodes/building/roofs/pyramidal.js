/*
 * roofs/pyramidal - four triangles meeting at one apex over the box centre (rectangles; other outlines use the straight skeleton).
 * Apex height = short half-width * tan(pitch), so the long sides keep the pitch. Height rule after OSM2World (tordanik, MIT) PyramidalRoof.
 */
import { RAD, rectBox, toWorld, face, pushFace } from './common.js';
import { skeletonRoof } from './skeleton.js';

export function buildPyramidal(ring, p = {}) {
 const bx = rectBox(ring);
 if (!bx.isRect || bx.b < 0.3) return skeletonRoof(ring, p);
 const pitch = Math.max(8, Math.min(75, p.pitch ?? 40));
 const t = Math.tan(pitch * RAD);
 const ov = Math.max(0, p.overhang ?? 0.4);
 const a2 = bx.a + ov;
 const b2 = bx.b + ov;
 const H = bx.b * t;
 const yo = -ov * t;
 const W = (U, V, y) => toWorld(bx, U, V, y);
 const c = [[-a2, -b2], [a2, -b2], [a2, b2], [-a2, b2]];
 const faces = [];
 const eaves = [];
 for (let i = 0; i < 4; i++) {
  const p0 = c[i];
  const p1 = c[(i + 1) % 4];
  pushFace(faces, face('slope', [W(p0[0], p0[1], yo), W(p1[0], p1[1], yo), W(0, 0, H)]));
  eaves.push([W(p0[0], p0[1], yo), W(p1[0], p1[1], yo)]);
 }
 return { type: 'pyramidal', pitch, overhang: ov, ridgeDir: Math.atan2(bx.uz, bx.ux), faces, eaves, ridges: [], top: H };
}
