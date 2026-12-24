/* the shipped boulder scans, read and normalised like src/macro/rockMesh.js does (largest side 1, ground y 0, foot centred): shared by the rock checks and the contact sheet */
import fs from 'fs';
import * as THREE from 'three';
export const FILES = ['namaqualand_boulder_03', 'namaqualand_boulder_04', 'namaqualand_boulder_05'];
function glb(f) {
 const b = fs.readFileSync(f), jl = b.readUInt32LE(12), j = JSON.parse(b.slice(20, 20 + jl).toString()), bo = 20 + jl + 8;
 const rd = (ai, T, n) => { const a = j.accessors[ai], v = j.bufferViews[a.bufferView], o = bo + v.byteOffset; return new T(b.buffer.slice(b.byteOffset + o, b.byteOffset + o + a.count * n * T.BYTES_PER_ELEMENT)); };
 return j.meshes.map(m => ({ P: rd(m.primitives[0].attributes.POSITION, Float32Array, 3), N: rd(m.primitives[0].attributes.NORMAL, Float32Array, 3), U: rd(m.primitives[0].attributes.TEXCOORD_0, Float32Array, 2), I: rd(m.primitives[0].indices, Uint16Array, 1) }));
}
export function openVerts(m) {
 const key = new Map(), W = [], id = i => { const k = [...m.P.subarray(i * 3, i * 3 + 3)].map(v => Math.round(v * 1e5)).join(','); let r = key.get(k); if (r === undefined) (r = W.length, key.set(k, r), W.push(i)); return r; }, E = new Map();
 for (let t = 0; t < m.I.length; t += 3) for (let k = 0; k < 3; k++) { const a = id(m.I[t + k]), c = id(m.I[t + (k + 1) % 3]), kk = a < c ? a + '_' + c : c + '_' + a; E.set(kk, (E.get(kk) || 0) + 1); }
 const o = [];
 for (const [k, n] of E) if (n !== 2) { const [a, c] = k.split('_').map(Number); o.push(W[a], W[c]); }
 return o;
}
const bases = FILES.map(f => {
 const ms = glb('assets/models/' + f + '.glb').sort((a, b) => b.P.length - a.P.length);
 const bb = new THREE.Box3().setFromArray(ms[0].P), sz = bb.getSize(new THREE.Vector3()), k = 1 / Math.max(sz.x, sz.y, sz.z), cx = (bb.min.x + bb.max.x) / 2, cz = (bb.min.z + bb.max.z) / 2;
 const norm = m => ({ ...m, P: Float32Array.from(m.P, (v, i) => (i % 3 === 0 ? v - cx : i % 3 === 1 ? v - bb.min.y : v - cz) * k) });
 return { lod: ms.map(norm), hy: sz.y * k };
});
export { bases };
