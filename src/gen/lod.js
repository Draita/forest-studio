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
 const I = g.index?.array, P = g.attributes.position, Q = g.userData.cardV ?? 4, kk = Math.min(1, .45 * (k / .08) ** .35), ni = []; if (!I || P.count % Q) return lodGeo(g, k, true); // ~45% of the cards at LOD2, ~70% at LOD1: a thinner crown, not a blob
 // keep the crown periphery (the grey twig haze on the silhouette) over the hidden interior: keep odds ~ ellipsoidal radius of the card centre, mean kept at kk
 const A0 = P.array, nC = P.count / Q, cm = new Float32Array(nC * 3), w = new Float32Array(nC); let y0 = 1e9, y1 = -1e9, rx = 1e-6, wm = 0;
 for (let q = 0; q < nC; q++) { for (let e = 0; e < Q; e++) for (let d = 0; d < 3; d++) cm[q * 3 + d] += A0[(q * Q + e) * 3 + d] / Q; y0 = Math.min(y0, cm[q * 3 + 1]); y1 = Math.max(y1, cm[q * 3 + 1]); rx = Math.max(rx, Math.hypot(cm[q * 3], cm[q * 3 + 2])); }
 for (let q = 0; q < nC; q++) { const e = Math.min(1, Math.hypot(cm[q * 3] / rx, (cm[q * 3 + 1] - (y0 + y1) / 2) / ((y1 - y0) / 2 || 1), cm[q * 3 + 2] / rx)); wm += w[q] = .35 + e * e * 1.3; } wm /= nC || 1;
 for (let t = 0; t < I.length; t += 3) { const q = I[t] / Q | 0; if ((I[t + 1] / Q | 0) !== q || (I[t + 2] / Q | 0) !== q) return lodGeo(g, k, true); if (((q * 2654435761) >>> 0) / 4294967296 < Math.min(1, kk * w[q] / wm)) ni.push(I[t], I[t + 1], I[t + 2]); }
 const out = g.clone(), A = out.attributes.position.array, s = Math.min(1.35, 1 / Math.sqrt(kk)), C = out.attributes.color?.array;
 for (let v = 0; v < A.length; v += Q * 3) for (let d = 0; d < 3; d++) { let m = 0; for (let e = 0; e < Q * 3; e += 3) m += A[v + e + d] / Q; for (let e = 0; e < Q * 3; e += 3) A[v + e + d] = m + (A[v + e + d] - m) * s; }
 if (C && Q === 4) for (let i = 0; i < C.length; i++) C[i] *= .88; // grown far sprays read as a slightly darker, sparser haze, not a pale blob
 out.setIndex(ni); out.userData = { cardV: Q }; out.computeBoundingSphere(); c.set('c' + k, out); return out;
}
// tree wood LOD: userData.wl per vertex = branch level + a per-tube hash in [0,1). Trunk/limbs (level <= 2) are kept, whole level 3+ tubes thinned by hash first,
// then meshopt trims the rest to a wood ratio of max(k, .2): the limb skeleton still reads through the crown far off
export function woodLOD(g, k) {
 const c = lodC.get(g) ?? lodC.set(g, new Map()).get(g), W = g.userData.wl, I = g.index?.array; if (c.has('w' + k)) return c.get('w' + k); if (!W || !I) return lodGeo(g, k);
 const tri = I.length / 3, kw = Math.max(k, .2), ni = []; let n3 = 0; for (let t = 0; t < I.length; t += 3) n3 += W[I[t]] >= 3;
 const keep = Math.max(.25, Math.min(1, (kw * tri - (tri - n3)) / (n3 || 1))); for (let t = 0; t < I.length; t += 3) { const w = W[I[t]]; if (w < 3 || w % 1 < keep) ni.push(I[t], I[t + 1], I[t + 2]); }
 const s = new THREE.BufferGeometry(); for (const nm in g.attributes) s.setAttribute(nm, g.attributes[nm]); s.setIndex(ni); s.computeBoundingSphere();
 const out = lodGeo(s, Math.min(1, kw * tri / (ni.length / 3 || 1))); c.set('w' + k, out); return out;
}
