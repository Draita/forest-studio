/* Macro cliffs and outcrops (plan 3d): the rocks.js sites drawn as instanced SCANNED rocks. assets/models/namaqualand_boulder_03|04|05.glb are Poly Haven (CC0), closed meshes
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
import { rockPose } from './rockPose.js';
import { makeVariants } from './rockCut.js';
import { Ht } from '../terrainField.js';
import { macroLit } from './chunks.js';
import { AS } from '../lib/tex.js';

const FILES = ['namaqualand_boulder_03', 'namaqualand_boulder_04', 'namaqualand_boulder_05'];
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

/* the three scans plus broken cuts of them (rockCut.js) and rubble: BufferGeometries over the same texture and normal map */
function variantsOf(R) {
 const arr = g => ({ P: g.attributes.position.array, N: g.attributes.normal.array, U: g.attributes.uv.array, I: g.index.array }),
  geo = a => {
   const g = new THREE.BufferGeometry();
   g.setAttribute('position', new THREE.BufferAttribute(a.P, 3));
   g.setAttribute('normal', new THREE.BufferAttribute(a.N, 3));
   g.setAttribute('uv', new THREE.BufferAttribute(a.U, 2));
   g.setIndex(new THREE.BufferAttribute(a.I, 1));
   g.computeBoundingSphere();
   return g;
  };
 return makeVariants(R.map(r => ({ lod: r.lod.map(arr), hy: r.hy }))).map(v => {
  const b = R[v.base];
  return { lod: v.kind === 'round' ? b.lod : [geo(v.lod[0]), v.lod[1] === v.lod[0] ? null : geo(v.lod[1])].map((g, i, a) => g ?? a[0]), map: b.map, nmap: b.nmap, mean: b.mean, tone: b.tone, hy: v.hy, kind: v.kind };
 });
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
  rocks = variantsOf(r);
  at = null;
  if (macro.S) meshes = build();
 }).catch(() => (loading = null)));
}

function build() {
 const bm = new THREE.MeshStandardNodeMaterial({ roughness: 0.85, metalness: 0 });
 bm.colorNode = vec3(0.82, 0.86, 0.92).mul(macroLit());
 bm.polygonOffset = true;
 bm.polygonOffsetFactor = -1;
 bm.polygonOffsetUnits = -1;
 bankMesh = new THREE.Mesh(new THREE.BufferGeometry(), bm);
 bankMesh.frustumCulled = false;
 bankMesh.userData.noTrace = true;
 bankMesh.visible = false;
 root.add(bankMesh);
 return rocks.map((R, v) => {
  const mat = new THREE.MeshStandardNodeMaterial({ roughness: 0.95, metalness: 0 });
  const t0 = texture(R.map, uv()).rgb, lum = t0.dot(vec3(0.2126, 0.7152, 0.0722));
  mat.normalMap = R.nmap;
  mat.normalScale.set(1, 1);
  const rock = mix(vec3(lum), t0, 0.22).mul(R.tone).mul(vec3(0.97, 1, 1.04)); /* the scans are rust-brown: pulled to the ground's cool grey rock */
  /* snow on faces whose world normal y is over ~0.75 (about a third of a rock seen from the side), its edge cut by the scan's own light/dark detail, so it breaks along the cracks */
  const sn = smoothstep(0.015, 0.04, normalWorld.y.sub(0.8).add(lum.div(R.mean).sub(1).mul(0.12)));
  /* contact: the part that shows above the sunk foot is blended into the ground's snow, so the rock grows out of it instead of sitting on it */
  const snowCol = vec3(0.8, 0.84, 0.9), bank = float(1).sub(smoothstep(0.1, 0.22, positionLocal.y.div(R.hy))).mul(0.6);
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
/* a low bank of snow on the uphill side of a rock over 0.8 m: a sector of ground patches (5 rings x 9 rays) lifted by a profile that is 0 at its outer rim and sides, so it grows out of the ground's snow;
   its heights follow the ground (macro.S.top, or the window's Ht) at every vertex, its normals come from the patch itself */
const BR = 4, BA = 8;
function bankGeo(list) {
 const nv = (BR + 1) * (BA + 1), P = new Float32Array(list.length * nv * 3), N = new Float32Array(list.length * nv * 3), I = new Uint32Array(list.length * BR * BA * 6);
 list.forEach(([s, hy], b) => {
  const e = 2, gx = ground(s.x + e, s.z) - ground(s.x - e, s.z), gz = ground(s.x, s.z + e) - ground(s.x, s.z - e), gl = Math.hypot(gx, gz) || 1, ux = gx / gl, uz = gz / gl, R0 = 0.5 * s.s[0], hb = Math.min(0.6, 0.22 * hy * s.s[0]);
  const base = b * nv, at = (j, i) => (base + j * (BA + 1) + i) * 3;
  for (let j = 0; j <= BR; j++)
   for (let i = 0; i <= BA; i++) {
    const t = j / BR, a = (i / BA) * 2 - 1, ang = a * 1.3, rho = R0 * (0.55 + 1.2 * t), dx = ux * Math.cos(ang) - uz * Math.sin(ang), dz = uz * Math.cos(ang) + ux * Math.sin(ang), x = s.x + dx * rho, z = s.z + dz * rho;
    const h = hb * (1 - t) ** 1.4 * (1 - Math.abs(a) ** 2.5), o = at(j, i);
    P[o] = x;
    P[o + 1] = ground(x, z) + h + 0.012;
    P[o + 2] = z;
   }
  for (let j = 0; j <= BR; j++)
   for (let i = 0; i <= BA; i++) {
    const o = at(j, i), a = at(Math.min(BR, j + 1), i), c = at(Math.max(0, j - 1), i), d = at(j, Math.min(BA, i + 1)), f = at(j, Math.max(0, i - 1));
    const ax = P[a] - P[c], ay = P[a + 1] - P[c + 1], az = P[a + 2] - P[c + 2], bx = P[d] - P[f], by = P[d + 1] - P[f + 1], bz = P[d + 2] - P[f + 2];
    let nx = ay * bz - az * by, ny = az * bx - ax * bz, nz = ax * by - ay * bx;
    const l = Math.hypot(nx, ny, nz) || 1;
    if (ny < 0) (nx = -nx, ny = -ny, nz = -nz);
    N[o] = nx / l;
    N[o + 1] = ny / l;
    N[o + 2] = nz / l;
   }
  for (let j = 0; j < BR; j++)
   for (let i = 0; i < BA; i++) {
    const k = (b * BR * BA + j * BA + i) * 6, v0 = base + j * (BA + 1) + i, v1 = v0 + 1, v2 = v0 + BA + 1, v3 = v2 + 1;
    I.set([v0, v1, v2, v1, v3, v2], k);
   }
 });
 const g = new THREE.BufferGeometry();
 g.setAttribute('position', new THREE.BufferAttribute(P, 3));
 g.setAttribute('normal', new THREE.BufferAttribute(N, 3));
 g.setIndex(new THREE.BufferAttribute(I, 1));
 return g;
}
let bankMesh = null;
const bankList = (sites, cx, cz, R) => sites.filter(s => s.kind === 'talus' && s.s[0] >= 0.8 && (s.x - cx) ** 2 + (s.z - cz) ** 2 < R * R && s.sl > 0.08).slice(0, 700).map(s => [s, rocks[s.v % rocks.length].hy]);
const setBank = list => {
 bankMesh.geometry.dispose();
 bankMesh.geometry = bankGeo(list);
 bankMesh.visible = list.length > 0;
};
let gw = null; /* the window's ground (Ht) while rocks stand in it */
const ground = (x, z) => (gw && Math.max(Math.abs(x), Math.abs(z)) < 460 ? gw.Ht(x, z) : macro.S.top(x, z));
const matrixOf = (s, out) => rockPose(s, ground, rocks[s.v % rocks.length].hy, out);

function place(cx, cz) {
 at = [cx, cz];
 const n = meshes.map(() => [0, 0]);
const sites = rockSites(macro.grid, { ...macro.S, M: macro.S.top }, macro.world.wx, macro.world.wz, cx, cz, 400, (gw = winOpt()));
 setBank(bankList(sites, cx, cz, 150));
 for (const s of sites) {
  const v = s.v % rocks.length, l = (s.x - cx) ** 2 + (s.z - cz) ** 2 < LOD0_D * LOD0_D ? 0 : 1;
  if (n[v][l] >= MAX) continue;
  if (matrixOf(s, m4)) meshes[v][l].setMatrixAt(n[v][l]++, m4);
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
 const cp = cam.position, B = rocks.map(() => [[], []]), mats = rocks.map(R => new THREE.MeshStandardMaterial({ map: (R.map.userData.pt ??= greyMap(R.map)), normalMap: R.nmap, color: new THREE.Color().setScalar(R.tone), vertexColors: true, roughness: 0.95, metalness: 0 }));
 let n = 0;
const sites = rockSites(macro.grid, { ...macro.S, M: macro.S.top }, macro.world.wx, macro.world.wz, cp.x, cp.z, 700, (gw = winOpt())), bl = bankList(sites, cp.x, cp.z, 250);
 if (bl.length) {
  const bmesh = new THREE.Mesh(bankGeo(bl), new THREE.MeshStandardMaterial({ color: new THREE.Color(0.86, 0.89, 0.94), roughness: 0.9, metalness: 0, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 }));
  bmesh.name = 'macroRocksPT';
  bmesh.frustumCulled = false;
  scene.add(bmesh);
  ptMeshes.push(bmesh);
 }
 for (const s of sites) {
  const d = Math.hypot(s.x - cp.x, s.z - cp.z), l = d < 120 ? 0 : 1, v = s.v % rocks.length;
  const mx = matrixOf(s, new THREE.Matrix4());
  if (mx) B[v][l].push(mx);
  n++;
 }
 B.forEach((ls, v) =>
  ls.forEach((M, l) => {
   if (!M.length) return;
   const g = rocks[v].lod[l].clone(), P = g.attributes.position, N = g.attributes.normal, C = new Float32Array(P.count * 3);
   for (let i = 0; i < P.count; i++) {
    const bank = 0.6 * (1 - Math.min(1, Math.max(0, (P.getY(i) / rocks[v].hy - 0.1) / 0.12))), t0 = Math.min(1, Math.max(0, (N.getY(i) - 0.8 + (lumAt(rocks[v], g.attributes.uv.getX(i), g.attributes.uv.getY(i)) - 1) * 0.12) / 0.03)), t = Math.max(t0, bank), k = 1 / (rocks[v].tone * rocks[v].mean);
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
