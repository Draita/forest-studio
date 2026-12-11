/*
 * sinks/shutter - motion blurred path traced trees: pose keyframes baked into the traced geometry.
 * The tracer draws one time sample per path and lets its rays hit only the copy whose slot holds it (vendor/gpt hitOutsideTimeSlot, materials carrying userData.tslot = K * 16 + i + 1; birds.js does this for flocks).
 * shutterPT(on, objs, keys, shutter) is called from main.js cardMats (the tracer's scene prep): every swaying mesh (material with the sway positionNode, wind attributes baked)
 * is replaced for the tracer by K static copies, copy i posed at windTime + ((i + .5) / K - .5) * shutter with the same analytic sway as the shader (lib/windkeys.js swayPose).
 * keys = 1 (the default), shutter 0 or sway 0 change nothing. A vertex budget (MAXV over all copies) cuts K down, down to 1 = off, so a big forest never explodes the traced buffers.
 * Instanced meshes are baked per instance (the sway phase follows the world position); instance colours and material arrays are left as the static pose.
 * on = false (back to the editor) removes the copies and shows the originals again.
 */
import * as THREE from 'three/webgpu';
import { windNow } from '../lib/windstate.js';
import { windTime, windH, swayValue } from './windsway.js';
import { slotTimes, fitKeys, swayPose } from '../lib/windkeys.js';

export const MAXV = 6e6;
let group = null;
let hidden = [];
let mats = [];

function clear() {
 for (const o of hidden) o.visible = true;
 hidden = [];
 if (group) {
  group.removeFromParent();
  group.children.forEach(m => m.geometry.dispose());
  group = null;
 }
 mats.forEach(m => m.dispose());
 mats = [];
}

const shown = o => {
 for (let p = o; p; p = p.parent) if (!p.visible) return false;
 return true;
};

/* swaying meshes in the scene: sway node on the material, wind attributes baked, plain interleaved position, no instance colour */
function swayers(objs) {
 const L = [];
 objs.traverse(o => {
  const g = o.geometry;
  if (!o.isMesh || o.userData.shutterCopy || Array.isArray(o.material) || !o.material?.positionNode || !g?.attributes.windA || !g.attributes.windA.data) return;
  if (o.instanceColor || g.attributes.position.isInterleavedBufferAttribute || !shown(o)) return;
  L.push(o);
 });
 return L;
}

/* one mesh's shared parts: normals, uvs, colours and the index of n instances (they do not change with time) */
function shared(o, M, W, n) {
 const g = o.geometry;
 const V = g.attributes.position.count;
 const nrm = g.attributes.normal;
 const N = nrm ? new Float32Array(n * V * 3) : null;
 const m4 = new THREE.Matrix4();
 const m3 = new THREE.Matrix3();
 const v = new THREE.Vector3();
 for (let j = 0; j < n; j++) {
  if (!N) break;
  m4.fromArray(M, j * 16).premultiply(W);
  m3.getNormalMatrix(m4);
  for (let k = 0; k < V; k++) {
   v.fromBufferAttribute(nrm, k).applyMatrix3(m3).normalize();
   v.toArray(N, (j * V + k) * 3);
  }
 }
 const rep = a => {
  if (!a || a.isInterleavedBufferAttribute) return null;
  const s = a.itemSize;
  const r = new Float32Array(n * V * s);
  for (let j = 0; j < n; j++) r.set(a.array.subarray(0, V * s), j * V * s);
  return new THREE.BufferAttribute(r, s);
 };
 const ix = g.index ? g.index.array : null;
 const T = ix ? ix.length : V;
 const I = new Uint32Array(n * T);
 for (let j = 0; j < n; j++) for (let k = 0; k < T; k++) I[j * T + k] = (ix ? ix[k] : k) + j * V;
 return { N: N && new THREE.BufferAttribute(N, 3), uv: rep(g.attributes.uv), color: rep(g.attributes.color), index: new THREE.BufferAttribute(I, 1), V };
}

/* K static posed copies of every swaying mesh, hidden originals. Returns the K used (1 = nothing baked). */
export function shutterPT(on, objs, keys = 1, shutter = 0) {
 clear();
 if (!on || !(keys > 1) || !(shutter > 0) || !(swayValue() > 0)) return 1;
 const list = swayers(objs);
 const count = o => (o.isInstancedMesh ? o.count : 1);
 const verts = list.reduce((s, o) => s + count(o) * o.geometry.attributes.position.count, 0);
 const K = fitKeys(keys, verts, MAXV);
 if (K < 2) {
  if (verts) console.warn(`wind keyframes: ${verts} swaying vertices are too many for ${keys} poses (budget ${MAXV}); rendering the static pose`);
  return 1;
 }
 const w = windNow();
 const H = windH();
 const sway = swayValue();
 const times = slotTimes(windTime.value, shutter, K);
 group = new THREE.Group();
 group.name = 'wind keyframes';
 const I = new Float32Array(16);
 new THREE.Matrix4().toArray(I);
 for (const o of list) {
  const g = o.geometry;
  const n = count(o);
  const M = o.isInstancedMesh ? o.instanceMatrix.array.subarray(0, n * 16) : I;
  const W = o.matrixWorld;
  const S = shared(o, M, W, n);
  const wind = g.attributes.windA.data.array;
  const base = { pos: g.attributes.position.array, wind, mats: o.isInstancedMesh ? M : null, n };
  const src = o.material;
  const ud = src.userData;
  for (let i = 0; i < K; i++) {
   const P = swayPose(base, w, sway, times[i], H);
   const v = new THREE.Vector3();
   for (let k = 0; k < P.length; k += 3) {
    v.set(P[k], P[k + 1], P[k + 2]).applyMatrix4(W);
    v.toArray(P, k);
   }
   const geo = new THREE.BufferGeometry();
   geo.setAttribute('position', new THREE.BufferAttribute(P, 3));
   if (S.N) geo.setAttribute('normal', S.N);
   if (S.uv) geo.setAttribute('uv', S.uv);
   if (S.color) geo.setAttribute('color', S.color);
   geo.setIndex(S.index);
   src.userData = {};
   const m = src.clone();
   src.userData = ud;
   m.positionNode = null;
   m.userData = { thin: ud.thin, leaf: ud.leaf, at: ud.at, tslot: K * 16 + i + 1 };
   mats.push(m);
   const mesh = new THREE.Mesh(geo, m);
   mesh.castShadow = i === K >> 1;
   mesh.receiveShadow = o.receiveShadow;
   mesh.frustumCulled = false;
   mesh.userData.shutterCopy = true;
   group.add(mesh);
  }
  o.visible = false;
  hidden.push(o);
 }
 objs.add(group);
 return K;
}
