/*
 * sinks/tree.js - turns the tree.treeOutput geometry into three.js meshes on a tree layer. The only place a tree graph touches three.js.
 *
 *   applyTree(o, geo, o2)   geo = treeOutput { position, normal, uv, index, attrs:{ part } }  (part 0 bark, 1 needles, 2 leaves)
 *     o2 = { mats: { bark, needles, leaves }, bc (Color|null: bark tint), snow (0..1), leaves (bool) }
 *   One mesh per part (sharing the vertex buffers) so the layer's clear() sees ordinary single-material meshes. Snow is a white tint on upward facing vertices.
 *   disposeTree(o) frees the geometries of the last apply (a trees layer's clear() leaves geometry alone).
 */
import * as THREE from 'three/webgpu';

const sst = (a, b, x) => {
 const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
 return t * t * (3 - 2 * t);
};

export function disposeTree(o) {
 (o.userData.tdG || []).forEach(g => g.dispose());
 o.userData.tdG = [];
}

export function applyTree(o, geo, o2) {
 disposeTree(o);
 const { mats, bc, snow = 0, leaves = false } = o2;
 const n = geo.position.length / 3;
 const part = geo.attrs.part;
 const col = new Float32Array(n * 3);
 const tint = bc ? [bc.r, bc.g, bc.b] : [1, 1, 1];
 for (let i = 0; i < n; i++) {
  const ny = geo.normal[3 * i + 1];
  const w = snow * sst(0.2, 0.75, ny) * (part[i] === 0 ? 0.85 : 0.7);
  for (let d = 0; d < 3; d++) col[3 * i + d] = (part[i] === 0 ? tint[d] : 1) * (1 - w) + w;
 }
 const attr = {
  position: new THREE.BufferAttribute(geo.position, 3),
  normal: new THREE.BufferAttribute(geo.normal, 3),
  uv: new THREE.BufferAttribute(geo.uv, 2),
  color: new THREE.BufferAttribute(col, 3)
 };
 const idx = [[], [], []];
 for (let k = 0; k < geo.index.length; k += 3) idx[part[geo.index[k]] | 0]?.push(geo.index[k], geo.index[k + 1], geo.index[k + 2]); /* parts 3 (snow) and 4 (cones) are the layer builder's (groupGeo.js) */
 const made = [];
 idx.forEach((I, q) => {
  const mat = [mats.bark, mats.needles, mats.leaves][q];
  if (!I.length || !mat || (q === 2 && !leaves)) return;
  const g = new THREE.BufferGeometry();
  for (const k in attr) g.setAttribute(k, attr[k]);
  g.setIndex(new THREE.BufferAttribute(Uint32Array.from(I), 1));
  g.computeBoundingBox();
  g.computeBoundingSphere();
  const m = new THREE.Mesh(g, mat);
  m.castShadow = m.receiveShadow = true;
  o.add(m);
  made.push(g);
 });
 o.userData.tdG = made;
 let bb = null;
 for (const g of made) bb = bb ? bb.union(g.boundingBox) : g.boundingBox.clone();
 return bb;
}
