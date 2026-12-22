/* The placed scanned rocks (assets/models/*.glb through src/macro/rockPose.js): no open mesh edge above the ground, and the whole base ring under it, on slopes from 0 to 50 degrees. Prints the counts. */
import fs from 'fs';
import * as THREE from 'three';
import { rockPose } from '../../src/macro/rockPose.js';
const FILES = ['namaqualand_boulder_03', 'namaqualand_boulder_04', 'namaqualand_boulder_05'];
function glb(f) {
 const b = fs.readFileSync(f), jl = b.readUInt32LE(12), j = JSON.parse(b.slice(20, 20 + jl).toString()), bo = 20 + jl + 8;
 const rd = (ai, T, n) => { const a = j.accessors[ai], v = j.bufferViews[a.bufferView], o = bo + v.byteOffset; return new T(b.buffer.slice(b.byteOffset + o, b.byteOffset + o + a.count * n * T.BYTES_PER_ELEMENT)); };
 return j.meshes.map(m => ({ P: rd(m.primitives[0].attributes.POSITION, Float32Array, 3), I: rd(m.primitives[0].indices, Uint16Array, 1) }));
}
function openVerts(m) {
 const key = new Map(), W = [], id = i => { const k = [...m.P.subarray(i * 3, i * 3 + 3)].map(v => Math.round(v * 1e5)).join(','); let r = key.get(k); if (r === undefined) (r = W.length, key.set(k, r), W.push(i)); return r; }, E = new Map();
 for (let t = 0; t < m.I.length; t += 3) for (let k = 0; k < 3; k++) { const a = id(m.I[t + k]), c = id(m.I[t + (k + 1) % 3]), kk = a < c ? a + '_' + c : c + '_' + a; E.set(kk, (E.get(kk) || 0) + 1); }
 const o = [];
 for (const [k, n] of E) if (n !== 2) { const [a, c] = k.split('_').map(Number); o.push(W[a], W[c]); }
 return o;
}
const rocks = FILES.map(f => {
 const ms = glb('assets/models/' + f + '.glb').sort((a, b) => b.P.length - a.P.length);
 const bb = new THREE.Box3().setFromArray(ms[0].P), sz = bb.getSize(new THREE.Vector3()), k = 1 / Math.max(sz.x, sz.y, sz.z), cx = (bb.min.x + bb.max.x) / 2, cz = (bb.min.z + bb.max.z) / 2;
 const norm = m => ({ ...m, P: Float32Array.from(m.P, (v, i) => (i % 3 === 0 ? v - cx : i % 3 === 1 ? v - bb.min.y : v - cz) * k) });
 return { lod: ms.map(norm), hy: sz.y * k };
});
let skipped = 0, open = 0, base = 0, n = 0, worst = 0;
const v = new THREE.Vector3(), m4 = new THREE.Matrix4();
for (const deg of [0, 5, 10, 20, 30, 40, 50]) {
 const sl = Math.tan((deg * Math.PI) / 180), ang = (deg * 7) % 6.28, M = (x, z) => sl * (x * Math.cos(ang) + z * Math.sin(ang)) + 0.3 * Math.sin(x * 0.7) * Math.sin(z * 0.9) * Math.min(1, sl * 4);
 for (let i = 0; i < 60; i++) {
  const x = 100 + i * 13.7, z = -50 + i * 7.3, vi = i % rocks.length, size = [0.3, 0.8, 1.2, 2.5, 4][i % 5], s = { x, z, y: M(x, z), s: [size, size, size], v: vi, ry: i * 0.9, sl, kind: 'talus' }, R = rocks[vi];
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
console.log([...(globalThis.DBG || [])].join("; "));
console.log(`${n} placed meshes on 0-50 degree slopes (${skipped} too steep for their size, skipped): open edges above the ground ${open}, base vertices above the ground ${base} (worst ${worst.toFixed(3)} m)`);
if (open || base) { console.log('FAILED'); process.exit(1); }
console.log('ALL OK');
