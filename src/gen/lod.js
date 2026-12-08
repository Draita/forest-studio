import * as THREE from 'three/webgpu';
import { mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';
import { MeshoptSimplifier } from 'three/addons/libs/meshopt_simplifier.module.js';

export const LODK = [1, .3, .08], lodC = new WeakMap(), lodV = new THREE.Vector3();
// open = thin ribbons (grass blades): unlock borders, or nothing can collapse
export function lodGeo(g, k, open) {
 const c = lodC.get(g) ?? lodC.set(g, new Map()).get(g), key = k + (open ? 'o' : ''); if (c.has(key)) return c.get(key);
 const s = g.index ? g : mergeVertices(g.clone()), I = s.index.array, P = s.attributes.position, tri = I.length / 3; let out = g;
 if (tri > 40) {
  const [ni] = MeshoptSimplifier.simplify(I, P.array, 3, Math.max(3, Math.floor(tri * k) * 3), open ? .2 : .1, open ? [] : ['LockBorder']), rm = new Int32Array(P.count).fill(-1); let n = 0;
  if (ni.length < I.length * .9) {
   const idx = Uint32Array.from(ni, v => rm[v] < 0 ? (rm[v] = n++) : rm[v]); out = new THREE.BufferGeometry();
   for (const nm in s.attributes) { const a = s.attributes[nm], z = a.itemSize, arr = new a.array.constructor(n * z); for (let v = 0; v < rm.length; v++) if (rm[v] >= 0) arr.set(a.array.subarray(v * z, v * z + z), rm[v] * z); out.setAttribute(nm, new THREE.BufferAttribute(arr, z, a.normalized)); }
   out.setIndex(new THREE.BufferAttribute(n > 65535 ? idx : Uint16Array.from(idx), 1)); out.computeBoundingSphere();
  }
 }
 c.set(key, out); return out;
}
// foliage LOD, like a tree impostor's thinned card set: a hashed subset of the cards (4 vertices, or userData.cardV) (found by vertex id, so the BVH's triangle
// reordering doesn't matter), each grown about its centre so the crown keeps its cover. Falls back to meshopt for other leaf meshes
export function cardLOD(g, k) {
 const c = lodC.get(g) ?? lodC.set(g, new Map()).get(g); if (c.has('c' + k)) return c.get('c' + k);
 const I = g.index?.array, P = g.attributes.position, Q = g.userData.cardV ?? 4, kk = k ** .7, ni = []; if (!I || P.count % Q) return lodGeo(g, k, true);
 for (let t = 0; t < I.length; t += 3) { const q = I[t] / Q | 0; if ((I[t + 1] / Q | 0) !== q || (I[t + 2] / Q | 0) !== q) return lodGeo(g, k, true); if (((q * 2654435761) >>> 0) / 4294967296 < kk) ni.push(I[t], I[t + 1], I[t + 2]); }
 const out = g.clone(), A = out.attributes.position.array, s = 1 / Math.sqrt(kk);
 for (let v = 0; v < A.length; v += Q * 3) for (let d = 0; d < 3; d++) { let m = 0; for (let e = 0; e < Q * 3; e += 3) m += A[v + e + d] / Q; for (let e = 0; e < Q * 3; e += 3) A[v + e + d] = m + (A[v + e + d] - m) * s; }
 out.setIndex(ni); out.userData = { cardV: Q }; out.computeBoundingSphere(); c.set('c' + k, out); return out;
}
