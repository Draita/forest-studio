/* The pose of a placed scanned rock (rockMesh.js), kept pure (three only, no GPU) so tools/graph/macro-rocks-open-check.mjs can prove it in node.
   Uniform-ish size (0.8-1.2 per axis, never mirrored: a negative scale flips the winding and the normals point inward), free yaw, a tilt of at most 35 % toward the slope normal,
   and a sink that puts the whole base ring below the ground at its own spot (sampled on the ground, so the downhill edge is always buried). */
import * as THREE from 'three';

const up = new THREE.Vector3(0, 1, 0), nrm = new THREE.Vector3(), p = new THREE.Vector3(), sc = new THREE.Vector3(), v = new THREE.Vector3();
const q = new THREE.Quaternion(), q2 = new THREE.Quaternion(), qi = new THREE.Quaternion(), m = new THREE.Matrix4();
export const hash = (s, k) => (((Math.sin((s.x * 12.9898 + s.z * 78.233) * k) * 43758.5453) % 1) + 1) % 1;

/* null when it does not stand. s: a site of rocks.js, M(x, z): the ground height (the window's Ht or the macro M, as the site's y was made from), hy: the rock's height at size 1, out: a Matrix4 */
export function rockPose(s, M, hy, out) {
 const h = k => hash(s, k), size = s.s[0], e = 1.5;
 sc.set(size * (0.8 + 0.4 * h(1.3)), size * (0.8 + 0.4 * h(2.1)), size * (0.8 + 0.4 * h(3.7)));
 sc.y = Math.min(sc.y, Math.max(sc.x, sc.z) * 1.2); /* the vertical never more than 20 % over the footprint */
 const hx = (M(s.x + e, s.z) - M(s.x - e, s.z)) / (2 * e), hz = (M(s.x, s.z + e) - M(s.x, s.z - e)) / (2 * e);
 nrm.set(-hx, 1, -hz).normalize();
 q2.setFromUnitVectors(up, nrm);
 q2.slerp(qi.identity(), 1 - 0.35 * h(7.7)); /* 0-35 % of the way to the slope normal */
 q.setFromAxisAngle(up, s.ry + (h(4.9) - 0.5) * 3.2 * (h(8.3) < 0.5 ? 1 : 0.2));
 q2.multiply(q);
 /* sink: the base ring (local y at 6 % of the height, radius the footprint) must lie under the ground everywhere, plus a margin */
 const hh = hy * sc.y, r = 0.72 * Math.max(sc.x, sc.z);
 let sink = 0;
 for (let i = 0; i < 24; i++) {
  const a = (i / 24) * Math.PI * 2;
  for (const f of [0, 0.04, 0.1]) {
   v.set(Math.cos(a) * r, f * hh, Math.sin(a) * r).applyQuaternion(q2);
   sink = Math.max(sink, v.y + s.y - M(s.x + v.x, s.z + v.z));
  }
 }
 sink = Math.max(sink + 0.05 * hh, hh * (s.deep ? 0.45 : 0.25));
 if (sink > hh * 0.8) return null; /* the slope is too steep for this size: it would be buried, or its downhill edge would show */
 p.set(s.x, s.y - sink, s.z);
 return out.compose(p, q2, sc);
}
export const _m = m;
