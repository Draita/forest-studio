/* Macro cliffs and outcrops (plan 3d): the rocks.js sites drawn as instanced SCANNED rocks. assets/models/rock_07.glb, rock_09.glb, rock_face_01.glb are Poly Haven (CC0)
   scans decimated to ~3500 triangles (lod0, up to LOD0_D m from the camera) and 450 (lod1) with their 1k diffuse map (CREDITS.md). Loaded lazily, the first time the 10 km world
   is on, and nothing is drawn until they are in. Each rock is scaled uniformly (at most 20 % apart per axis), yawed, tilted 55 % with the slope and sunk 25-40 % so no
   underside shows from downhill. The tone is matched to the ground's rock (chunks.js rockCol), snow lies on the upward faces by world normal and noise (no shell geometry).
   The site list follows the camera (rocksFollow, called per frame by chunks.js updateChunks): rebuilt when it has moved 30 m from the last build.
   World on only, never inside the window, not saved, userData.noTrace and hidden while the path tracer walks the scene; rocksPT puts plain-material copies in it instead. */
import * as THREE from 'three/webgpu';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { texture, uv, vec3, float, mix, smoothstep, normalWorld, positionLocal } from 'three/tsl';
import { mul } from '../lib/util.js';
import { macro, onMacro } from './world.js';
import { rockSites, VARIANTS } from './rocks.js';
import { Ht } from '../terrainField.js';
import { macroLit } from './chunks.js';
import { AS } from '../lib/tex.js';

const FILES = ['rock_07', 'rock_09', 'rock_face_01'];
const MAX = 1500; /* instances per variant and LOD */
const LOD0_D = 80;
const root = new THREE.Group();
root.name = 'macroRocks';
root.userData.noTrace = true;
let rocks = null; /* [{ lod: [geo0, geo1], map, tone, hy }] once loaded */
let loading = null;
let meshes = null; /* [v][lod] */
let at = null;
let tracing = false;
let ptMeshes = [];
const m4 = new THREE.Matrix4();
const q = new THREE.Quaternion();
const q2 = new THREE.Quaternion();
const up = new THREE.Vector3(0, 1, 0);
const nrm = new THREE.Vector3();
const p = new THREE.Vector3();
const sc = new THREE.Vector3();

/* the scan's lightness (relative to its mean) at a uv, for the vertex-colour snow edge of Render mode */
const lumAt = (R, u, v) => {
 const l = R.map.userData.lum;
 if (!l) return 1;
 const x = Math.min(l.w - 1, Math.max(0, Math.floor((((u % 1) + 1) % 1) * l.w))), y = Math.min(l.h - 1, Math.max(0, Math.floor(((l.flip ? 1 - (((v % 1) + 1) % 1) : ((v % 1) + 1) % 1)) * l.h)));
 return l.L[y * l.w + x] / l.m;
};
/* the map pulled 78 % to grey, for the plain materials of Render mode (the raster's node material does the same in the shader) */
function greyMap(map) {
 try {
  const c = document.createElement('canvas'), im = map.image;
  c.width = im.width;
  c.height = im.height;
  const g = c.getContext('2d', { willReadFrequently: true });
  g.drawImage(im, 0, 0);
  const d = g.getImageData(0, 0, c.width, c.height);
  const L = new Float32Array(c.width * c.height);
  let ls = 0;
  for (let i = 0; i < d.data.length; i += 4) {
   const l = 0.2126 * d.data[i] + 0.7152 * d.data[i + 1] + 0.0722 * d.data[i + 2];
   L[i / 4] = l;
   ls += l;
   for (let k = 0; k < 3; k++) d.data[i + k] = l + (d.data[i + k] - l) * 0.22;
  }
  map.userData.lum = { w: c.width, h: c.height, L, m: ls / L.length, flip: map.flipY };
  g.putImageData(d, 0, 0);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = map.colorSpace;
  t.flipY = map.flipY;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
 } catch {
  return map;
 }
}

/* mean linear luminance of the diffuse map, to bring the scan to the terrain's rock tone */
function meanLin(img) {
 try {
  const c = document.createElement('canvas');
  c.width = c.height = 16;
  const g = c.getContext('2d', { willReadFrequently: true });
  g.drawImage(img, 0, 0, 16, 16);
  const d = g.getImageData(0, 0, 16, 16).data;
  let s = 0;
  for (let i = 0; i < d.length; i += 4) s += (0.2126 * (d[i] / 255) ** 2.2 + 0.7152 * (d[i + 1] / 255) ** 2.2 + 0.0722 * (d[i + 2] / 255) ** 2.2);
  return s / 256;
 } catch {
  return 0.2;
 }
}

function load() {
 return (loading ??= Promise.all(
  FILES.map(f =>
   fetch(AS + 'models/' + f + '.glb')
    .then(r => (r.ok ? r.arrayBuffer() : Promise.reject(new Error(f))))
    .then(b => new GLTFLoader().parseAsync(b, ''))
    .then(g => {
     const ms = [];
     g.scene.traverse(c => c.isMesh && ms.push(c));
     ms.sort((a, b) => b.geometry.attributes.position.count - a.geometry.attributes.position.count);
     const lod = ms.map(m => m.geometry);
     lod[0].computeBoundingBox();
     const b = lod[0].boundingBox, sz = new THREE.Vector3().subVectors(b.max, b.min), k = 1 / Math.max(sz.x, sz.y, sz.z);
     /* the largest side 1, the foot centre at the origin, ground at y 0 */
     lod.forEach(geo => (geo.translate(-(b.min.x + b.max.x) / 2, -b.min.y, -(b.min.z + b.max.z) / 2), geo.scale(k, k, k), geo.computeBoundingSphere()));
     const map = ms[0].material.map, nmap = ms[0].material.normalMap;
     return { lod, map, nmap, mean: meanLin(map.image), tone: Math.min(3, 0.17 / Math.max(0.02, meanLin(map.image))), hy: sz.y * k };
    })
  )
 ).then(r => {
  rocks = r;
  at = null;
  if (macro.S) meshes = build();
 }).catch(() => (loading = null)));
}

function build() {
 return rocks.map((R, v) => {
  const mat = new THREE.MeshStandardNodeMaterial({ roughness: 0.95, metalness: 0, side: THREE.DoubleSide });
  const t0 = texture(R.map, uv()).rgb, lum = t0.dot(vec3(0.2126, 0.7152, 0.0722));
  mat.normalMap = R.nmap;
  mat.normalScale.set(1, 1);
  const rock = mix(vec3(lum), t0, 0.22).mul(R.tone).mul(vec3(0.97, 1, 1.04)); /* the scans are rust-brown: pulled to the ground's cool grey rock */
  /* snow on faces whose world normal y is over ~0.75 (about a third of a rock seen from the side), its edge cut by the scan's own light/dark detail, so it breaks along the cracks */
  const sn = smoothstep(0.015, 0.04, normalWorld.y.sub(0.75).add(lum.div(R.mean).sub(1).mul(0.12)));
  /* contact: the part that shows above the sunk foot is blended into the ground's snow, so the rock grows out of it instead of sitting on it */
  const snowCol = vec3(0.8, 0.84, 0.9), bank = float(1).sub(smoothstep(0.3, 0.7, positionLocal.y.div(R.hy))).mul(0.8);
  mat.colorNode = mix(mix(rock, snowCol.mul(lum.div(R.mean).mul(0.12).add(0.9)), sn), snowCol, bank).mul(macroLit());
  mat.roughnessNode = mix(float(0.95), float(0.7), sn);
  return R.lod.map(geo => {
   const m = new THREE.InstancedMesh(geo, mat, MAX);
   m.count = 0;
   m.frustumCulled = false;
   m.userData.noTrace = true;
   root.add(m);
   return m;
  });
 });
}

/* the window holds rocks too while it has no generated layers (forest.js scanObjs: the same rule), none within an object's reach */
function winOpt() {
 const keep = [];
 let gen = false;
 root.parent?.traverse(o => {
  const k = o.userData?.kind, p = o.userData?.p;
  if (!k) return;
  if (p?.gen) gen = true;
  else if (k !== 'trees') keep.push([o.position.x, o.position.z, 3 + Math.max(p?.radius ?? 0, p?.width ?? 0, p?.depth ?? 0, p?.length ?? 0, p?.size ?? 0) * (o.scale?.x ?? 1)]);
 });
 return gen ? null : { Ht, keep };
}
/* the instance matrix of a site: uniform size (+-20 % per axis at most), yaw, a 55 % tilt toward the slope normal, the foot sunk. false when it does not stand */
function matrixOf(s, out) {
 const R = rocks[s.v % rocks.length], h = k => ((Math.sin((s.x * 12.9898 + s.z * 78.233) * k) * 43758.5453) % 1 + 1) % 1;
 const size = s.s[0], e = 3, S = macro.S;
 sc.set(size * (0.8 + 0.4 * h(1.3)) * (h(6.1) < 0.5 ? -1 : 1), size * (0.8 + 0.4 * h(2.1)), size * (0.8 + 0.4 * h(3.7))); /* half of them mirrored on x (the materials are double sided), so three scans read as many */
 sc.y = Math.min(sc.y, Math.max(Math.abs(sc.x), sc.z) * 1.2); /* the vertical never more than 20 % over the footprint */
 const hx = (S.M(s.x + e, s.z) - S.M(s.x - e, s.z)) / (2 * e), hz = (S.M(s.x, s.z + e) - S.M(s.x, s.z - e)) / (2 * e);
 nrm.set(-hx, 1, -hz).normalize();
 q2.setFromUnitVectors(up, nrm);
 q2.slerp(q.identity(), 0.25 + 0.5 * h(7.7)); /* 55 % of the way to the slope normal */
 q.setFromAxisAngle(up, s.ry + (h(4.9) - 0.5) * 3.2 * (h(8.3) < 0.5 ? 1 : 0.2));
 q2.multiply(q);
 const hh = R.hy * sc.y, run = 0.5 * Math.max(Math.abs(sc.x), sc.z) * 0.5;
 const sink = hh * ((s.deep ? 0.45 : 0.35) + 0.15 * h(5.3)) + s.sl * run * 0.6; /* the foot 25-40 % under, deeper where the slope would lift the downhill edge */
 p.set(s.x, s.y - sink, s.z);
 return out.compose(p, q2, sc);
}

function place(cx, cz) {
 at = [cx, cz];
 const n = meshes.map(() => [0, 0]);
 for (const s of rockSites(macro.grid, macro.S, macro.world.wx, macro.world.wz, cx, cz, 400, winOpt())) {
  const v = s.v % rocks.length, l = (s.x - cx) ** 2 + (s.z - cz) ** 2 < LOD0_D * LOD0_D ? 0 : 1;
  if (n[v][l] >= MAX) continue;
  meshes[v][l].setMatrixAt(n[v][l]++, matrixOf(s, m4));
 }
 meshes.forEach((ms, v) =>
  ms.forEach((m, l) => {
   m.count = n[v][l];
   m.instanceMatrix.needsUpdate = true;
  })
 );
}

export function initRocks(scene) {
 scene.add(root);
 root.visible = false;
 onMacro(() => {
  at = null;
  root.visible = !!macro.S && !tracing;
  if (macro.S && !meshes) rocks ? (meshes = build()) : load();
 });
}
/* per frame from chunks.js updateChunks: true when the blocks were re-placed */
export function rocksFollow(cam) {
 if (!macro.S || !meshes) return false;
 const { x, z } = cam.position;
 if (at && Math.hypot(x - at[0], z - at[1]) <= 30) return false;
 place(x, z);
 return true;
}
export const rockTrace = t => {
 tracing = t;
 root.visible = !t && !!macro.S;
};

/* Render mode: the same rocks as plain materials (the tracer takes no node materials). Snow is in the vertex colours, from the rock's own normal and position. */
export function rocksPTOff(scene) {
 ptMeshes.forEach(m => (scene.remove(m), m.geometry.dispose(), m.dispose()));
 ptMeshes = [];
}
export function rocksPT(scene, cam) {
 rocksPTOff(scene);
 if (!rocks || !macro.S) return 0;
 const cp = cam.position, B = rocks.map(() => [[], []]), mats = rocks.map(R => new THREE.MeshStandardMaterial({ map: (R.mapPT ??= greyMap(R.map)), normalMap: R.nmap, color: new THREE.Color().setScalar(R.tone), vertexColors: true, roughness: 0.95, metalness: 0, side: THREE.DoubleSide }));
 let n = 0;
 for (const s of rockSites(macro.grid, macro.S, macro.world.wx, macro.world.wz, cp.x, cp.z, 700, winOpt())) {
  const d = Math.hypot(s.x - cp.x, s.z - cp.z), l = d < 120 ? 0 : 1, v = s.v % rocks.length;
  B[v][l].push(matrixOf(s, new THREE.Matrix4()));
  n++;
 }
 B.forEach((ls, v) =>
  ls.forEach((M, l) => {
   if (!M.length) return;
   const g = rocks[v].lod[l].clone(), P = g.attributes.position, N = g.attributes.normal, C = new Float32Array(P.count * 3);
   for (let i = 0; i < P.count; i++) {
    const bank = 0.8 * (1 - Math.min(1, Math.max(0, (P.getY(i) / rocks[v].hy - 0.3) / 0.4))), t0 = Math.min(1, Math.max(0, (N.getY(i) - 0.8 + (lumAt(rocks[v], g.attributes.uv.getX(i), g.attributes.uv.getY(i)) - 1) * 0.12) / 0.03)), t = Math.max(t0, bank), k = 1 / (rocks[v].tone * rocks[v].mean);
    C[i * 3] = 1 + t * (0.6 * k - 1);
    C[i * 3 + 1] = 1 + t * (0.63 * k - 1);
    C[i * 3 + 2] = 1 + t * (0.67 * k - 1);
   }
   g.setAttribute('color', new THREE.BufferAttribute(C, 3));
   const m = new THREE.InstancedMesh(g, mats[v], M.length);
   M.forEach((x, i) => m.setMatrixAt(i, x));
   m.name = 'macroRocksPT';
   m.frustumCulled = false;
   scene.add(m);
   ptMeshes.push(m);
  })
 );
 return n;
}
