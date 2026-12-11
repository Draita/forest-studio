/*
 * roofs/ridge - analytic ridge roofs over a rectangle: gabled (hip run 0), half-hipped (short hip run) and hipped (hip run = half width).
 * One construction covers all three: the ridge runs along the long axis u, a main slope on each side, and a hip triangle at each end when the
 * hip run r > 0; r = 0 leaves a vertical gable wall, 0 < r < b a clipped gable wall (half-hip). Height rules after OSM2World (tordanik, MIT)
 * GabledRoof / HalfHippedRoof / HippedRoof; the geometry here is our own derivation (all faces are planar: each is a piece of one pitch plane).
 * Non-rectangular outlines fall back to the straight skeleton (roofs/skeleton.js), which is a hipped roof.
 * Local frame: U along the ridge, V across; (a, b) half extents; t = tan(pitch); ridge height H = b t; overhang ov grows the eaves and verges.
 */
import { RAD, rectBox, toWorld, face, pushFace } from './common.js';
import { skeletonRoof } from './skeleton.js';

const HIP = { gable: 0, half: 0.42, hip: 1 };

export function ridgeRoof(ring, p = {}, mode = 'gable') {
 const bx = rectBox(ring, p.ridgeDir);
 if (!bx.isRect || bx.b < 0.3) return skeletonRoof(ring, p);
 const { a, b } = bx;
 const pitch = Math.max(8, Math.min(75, p.pitch ?? 40));
 const t = Math.tan(pitch * RAD);
 const ov = Math.max(0, p.overhang ?? 0.4);
 const H = b * t;
 const r = Math.min(b, HIP[mode] * b);
 const hg = (b - r) * t;
 const a2 = a + ov;
 const b2 = b + ov;
 const yo = -ov * t;
 const W = (U, V, y) => toWorld(bx, U, V, y);
 const faces = [];
 const eaves = [];
 for (const s of [-1, 1]) {
  if (r < 1e-3) pushFace(faces, face('slope', [W(-a2, s * b2, yo), W(a2, s * b2, yo), W(a2, 0, H), W(-a2, 0, H)]));
  else pushFace(faces, face('slope', [W(-a2, s * b2, yo), W(a2, s * b2, yo), W(a2, s * (r + ov), hg + yo), W(a - r, 0, H), W(-(a - r), 0, H), W(-a2, s * (r + ov), hg + yo)]));
  eaves.push([W(-a2, s * b2, yo), W(a2, s * b2, yo)]);
 }
 for (const e of [-1, 1]) {
  const out = [e * bx.ux, 0, e * bx.uz];
  if (r > 1e-3) {
   pushFace(faces, face('slope', [W(e * (a - r), 0, H), W(e * a2, -(r + ov), hg + yo), W(e * a2, r + ov, hg + yo)]));
   if (r > b - 1e-3) eaves.push([W(e * a2, -b2, yo), W(e * a2, b2, yo)]);
  }
  if (r < b - 1e-3) pushFace(faces, face('gable', r < 1e-3 ? [W(e * a, -b, 0), W(e * a, b, 0), W(e * a, 0, H)] : [W(e * a, -b, 0), W(e * a, b, 0), W(e * a, r, hg), W(e * a, -r, hg)], out));
 }
 const ra = r < 1e-3 ? a2 : a - r;
 return { type: mode === 'gable' ? 'gabled' : mode === 'half' ? 'halfHipped' : 'hipped', pitch, overhang: ov, ridgeDir: Math.atan2(bx.uz, bx.ux), faces, eaves, ridges: [[W(-ra, 0, H), W(ra, 0, H)]], top: H };
}
