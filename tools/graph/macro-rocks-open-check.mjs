/* The placed scanned rocks (assets/models/*.glb through src/macro/rockPose.js): no open mesh edge above the ground, and the whole base ring under it, on slopes from 0 to 50 degrees. Prints the counts. */
import * as THREE from 'three';
import { bases, openVerts } from './rocks-glb.mjs';
import { rockPose } from '../../src/macro/rockPose.js';
import { makeVariants } from '../../src/macro/rockCut.js';
const rocks = makeVariants(bases);
for (const [i, R] of rocks.entries()) console.log('variant', i, R.kind, 'tris', R.lod.map(g => g.I.length / 3).join('/'), 'open edges', R.lod.map(g => openVerts(g).length / 2).join('/'), 'hy', R.hy.toFixed(2));
const R0size = i => (rocks[i % rocks.length].kind === 'rubble' ? [0.1, 0.2, 0.3][i % 3] : [0.3, 0.8, 1.2, 2.5, 4][i % 5]);
let skipped = 0, open = 0, base = 0, n = 0, worst = 0;
const v = new THREE.Vector3(), m4 = new THREE.Matrix4();
for (const deg of [0, 5, 10, 20, 30, 40, 50]) {
 const sl = Math.tan((deg * Math.PI) / 180), ang = (deg * 7) % 6.28, M = (x, z) => sl * (x * Math.cos(ang) + z * Math.sin(ang)) + 0.3 * Math.sin(x * 0.7) * Math.sin(z * 0.9) * Math.min(1, sl * 4);
 for (let i = 0; i < 180; i++) {
  const x = 100 + i * 13.7, z = -50 + i * 7.3, vi = i % rocks.length, size = R0size(i), s = { x, z, y: M(x, z), s: [size, size, size], v: vi, ry: i * 0.9, sl, kind: 'talus' }, R = rocks[vi];
  if (!rockPose(s, M, R.hy, m4)) { skipped++; continue; }
  for (const lod of R.lod) {
   n++;
   for (const i0 of openVerts(lod)) { v.set(lod.P[i0 * 3], lod.P[i0 * 3 + 1], lod.P[i0 * 3 + 2]).applyMatrix4(m4); if (v.y > M(v.x, v.z) + 0.01) open++; }
   for (let i0 = 0; i0 < lod.P.length; i0 += 3) {
    if (lod.P[i0 + 1] > 0.04 * R.hy) continue;
    v.set(lod.P[i0], lod.P[i0 + 1], lod.P[i0 + 2]).applyMatrix4(m4);
    const above = v.y - M(v.x, v.z);
    if (above > 0.02) (base++, globalThis.DBG = (globalThis.DBG || new Set()).add(deg + "deg size " + size));
    worst = Math.max(worst, above);
   }
  }
 }
}

console.log(`${n} placed meshes on 0-50 degree slopes (${skipped} too steep for their size, skipped): open edges above the ground ${open}, base vertices above the ground ${base} (worst ${worst.toFixed(3)} m)`);
if (open || base || rocks.some(R => R.lod.some(g => openVerts(g).length))) { console.log('FAILED'); process.exit(1); }
console.log('ALL OK');
