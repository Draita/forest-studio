/*
 * roofs/gambrel - barn roof: a steep lower slope (68 deg) and a shallower upper slope on each side of the ridge (rectangles; others hipped by skeleton).
 * The break sits at 62% of the half width; the upper slope pitch is the node pitch * .6. Idea after OSM2World (tordanik, MIT) GambrelRoof, own geometry.
 */
import { RAD, rectBox, toWorld, face, pushFace } from './common.js';
import { skeletonRoof } from './skeleton.js';

export function buildGambrel(ring, p = {}) {
 const bx = rectBox(ring, p.ridgeDir);
 if (!bx.isRect || bx.b < 0.6) return skeletonRoof(ring, p);
 const { a, b } = bx;
 const ov = Math.max(0, p.overhang ?? 0.4);
 const tl = Math.tan(68 * RAD);
 const tu = Math.tan(Math.max(14, Math.min(40, (p.pitch ?? 40) * 0.6)) * RAD);
 const V1 = b * 0.62;
 const h1 = (b - V1) * tl;
 const H = h1 + V1 * tu;
 const a2 = a + ov;
 const yo = -ov * tl;
 const W = (U, V, y) => toWorld(bx, U, V, y);
 const faces = [];
 const eaves = [];
 for (const s of [-1, 1]) {
  pushFace(faces, face('slope', [W(-a2, s * (b + ov), yo), W(a2, s * (b + ov), yo), W(a2, s * V1, h1), W(-a2, s * V1, h1)]));
  pushFace(faces, face('slope', [W(-a2, s * V1, h1), W(a2, s * V1, h1), W(a2, 0, H), W(-a2, 0, H)]));
  eaves.push([W(-a2, s * (b + ov), yo), W(a2, s * (b + ov), yo)]);
 }
 for (const e of [-1, 1]) pushFace(faces, face('gable', [W(e * a, -b, 0), W(e * a, b, 0), W(e * a, V1, h1), W(e * a, 0, H), W(e * a, -V1, h1)], [e * bx.ux, 0, e * bx.uz]));
 return { type: 'gambrel', pitch: p.pitch ?? 40, overhang: ov, ridgeDir: Math.atan2(bx.uz, bx.ux), faces, eaves, ridges: [[W(-a2, 0, H), W(a2, 0, H)]], top: H };
}
