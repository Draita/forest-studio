/* The macro forest in Render mode: real instanced trees for the path tracer, put in the scene only while it builds (tracer.js). The conifers are the scene's own grown pines
   (forest.js grown), the full mesh near the camera and their light LOD further off; the bare broadleaves are the limb meshes (forest.js limbGeo).
   Positions come from the loaded forest chunks, not from the raster's culled buffers, so any render camera sees them. Instancing: the BVH holds each tree shape once. */
import * as THREE from 'three/webgpu';
import { LODK, lodGeo } from '../gen/lod.js';
import { pickTrees } from './tracerPlan.js';
import LOD from './presets/lod.json' with { type: 'json' };
import { grown, chunksPT, limbGeo, kindOf, leafy, snowCardPT, LIFT, PINE_BARK, HT, HCAP } from './forest.js';

const FULL = 70, ROUND = 60, MAX = 40000, KINDS = 4; /* instances are cheap in the BVH (a 64 byte matrix and a node each, the shapes once): 40000 is 4 MB */
const ss = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
/* the share of the forest's trees traced at distance d: all of them (Live thins them to half past LOD.far for its raster budget; instances are cheap here), fading out over 2.6-3.3 km, where the painted canopy
   of the ground bake (LOD.canopy 1.5-2.8 km) is complete */
const KEEP = d => 1 - ss(LOD.fade[1], LOD.fade[1] + 700, d);
let meshes = [];
const LG = [], barkM = new THREE.MeshPhysicalMaterial({ color: new THREE.Color(0.13, 0.115, 0.105), roughness: 0.95, side: THREE.DoubleSide });
const limb = v => (LG[v] ??= ((g) => (g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(g.attributes.position.count * 2), 2)), g))(limbGeo(v + 1)));

export function treesOff(scene) {
 meshes.forEach(m => (scene.remove(m), m.dispose()));
 meshes = [];
}
export function treesOn(scene, cam) {
 treesOff(scene);
 /* the lightest of the grown pines (grown sorts them): each shape costs its triangles twice (full and far) in the BVH */
 const G = grown().slice(0, KINDS);
 const cp = cam.position, W = new THREE.PerspectiveCamera().copy(cam);
 W.fov = Math.min(150, cam.fov * 1.2);
 W.updateProjectionMatrix();
 W.updateMatrixWorld();
 const F = new THREE.Frustum().setFromProjectionMatrix(new THREE.Matrix4().multiplyMatrices(W.projectionMatrix, W.matrixWorldInverse)), s = new THREE.Sphere(new THREE.Vector3(), 16);
 const T = pickTrees(chunksPT(), cp, (x, y, z) => (s.center.set(x, y + 10, z), F.intersectsSphere(s)), { max: MAX, near: 700, keep: KEEP, round: ROUND });
 const L = new Map(), m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), p = new THREE.Vector3(), c = new THREE.Vector3(), Y = new THREE.Vector3(0, 1, 0);
 const top = G.map(e => Math.max(...e.parts.map(L => (L.geo.boundingBox ?? (L.geo.computeBoundingBox(), L.geo.boundingBox)).max.y)));
 T.forEach(([d, k, x, y, z, w]) => {
  const con = kindOf(k) === 0 && G.length, v = con ? (w * 7 + k) % G.length | 0 : (w * 7) & 3, h = Math.min((Math.floor(w / 512) / 600) * HT(k), HCAP(k)), sc = con ? h / top[v] : h, key = (con ? (d < FULL ? 'n' : 'f') : 'b') + v;
  m4.compose(p.set(x, y, z), q.setFromAxisAngle(Y, ((w % 512) / 512) * Math.PI * 2), c.setScalar(sc));
  L.has(key) || L.set(key, []);
  L.get(key).push(m4.clone());
 });
 const add = (g, mat, M, tint) => {
  const im = new THREE.InstancedMesh(g, mat, M.length);
  M.forEach((m, i) => (im.setMatrixAt(i, m), tint && im.setColorAt(i, tint)));
  im.name = 'macroTreesPT';
  im.frustumCulled = false;
  scene.add(im);
  meshes.push(im);
 };
 for (const [key, M] of L) {
  const v = +key.slice(1);
  if (key[0] === 'b') add(limb(v), barkM, M);
  else G[v].parts.forEach(P => add(key[0] === 'n' ? P.geo : (P.G[2] ??= (P.lod ?? lodGeo)(P.geo, LODK[2], P.thin)), leafy(P) && !P.own ? snowCardPT(P.mat, P.geo) : P.mat, M, leafy(P) ? LIFT : P.vox?.d && PINE_BARK));
 }
 return T.length;
}
