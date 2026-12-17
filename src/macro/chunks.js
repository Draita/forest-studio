/* Macro terrain chunks (plan 2b, 2d). Quadtree over the 10 km macro grid: 33^2 chunks, split while dist < 2.5 * size, 10 m skirts,
   a fixed pool of meshes sharing one index buffer (vertex buffers are rewritten in place), built on the main thread, one chunk per frame at most (<= 4 ms budget).
   macroMat = snowMat's look (snow textures, sheen, sss) with altitude / slope / wind layers as vertex tint (field.js layerCol, the same function the window tCol uses),
   the sun-shadow grid as a texture, and a discard where max(|x|, |z|) < 450 (the window draws there). Not built for the tracer: userData.noTrace, hidden while it walks the scene. */
import * as THREE from 'three/webgpu';
import { texture, vec2, uniform, positionWorld, cameraPosition, materialColor, float, smoothstep, mix, abs, max, step, length } from 'three/tsl';
import { snowMat } from '../snowmat.js';
import { macro, mx, onMacro, onShade } from './world.js';
import { MF } from './field.js';
import { N, HALF } from './height.js';
import { NC, NV, chunkIndex, buildChunk, selectChunks, ROOT } from './chunkgrid.js';

const POOL = 240; /* a weak iGPU: fewer live chunk meshes (each holds 3 vertex arrays) */
const root = new THREE.Group();
root.name = 'macroTerrain';
root.userData.noTrace = true;
root.visible = false;
const wxu = uniform(0);
const wzu = uniform(0);
let shTex = null;
let mat = null;
let skirt = null;
const slots = [];
const live = new Map();
let free = [];
let want = [];
let wantKeys = new Set();
let ver = -1;
let lastSel = '';

const fillShadow = a => (mx.shadow ? a.forEach((_, i) => (a[i] = Math.round(mx.shadow[i] * 255))) : a.fill(255));
const shadowTex = () => {
 const a = new Uint8Array(N * N);
 fillShadow(a);
 const t = new THREE.DataTexture(a, N, N, THREE.RedFormat, THREE.UnsignedByteType);
 t.minFilter = t.magFilter = THREE.LinearFilter;
 t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping;
 t.needsUpdate = true;
 return t;
};
/* sun shadow factor for a world xz: 1 in the sun, 0.45 in the mountains' shadow; k = 1 macro, ramps in over 70-130 m from the camera on the window (its own Â±60 m shadow map covers the near ground) */
const shade = (near, sh) => {
 const g = sh.sample(vec2(positionWorld.x.add(wxu).add(HALF).div(2 * HALF), positionWorld.z.add(wzu).add(HALF).div(2 * HALF))).r;
 const f = mix(float(0.45), float(1), g);
 return near ? mix(float(1), f, smoothstep(70, 130, length(positionWorld.xz.sub(cameraPosition.xz)))) : f;
};

const mkMat = () => {
 const m = snowMat.clone();
 m.side = THREE.DoubleSide;
 m.vertexColors = true;
 /* the window's normal map tiles per 900 m of uv; macro uv runs to 5000 m, so it aliases to near-black: slopes come from the vertex normals only */
 m.normalMap = null;
 m.colorNode = materialColor.mul(shade(false, shTex ? texture(shTex) : texture(shadowTex())));
 /* the window draws max(|x|, |z|) < 450: discard it here (alphaTest on a step opacity) */
 m.opacityNode = step(450, max(abs(positionWorld.x), abs(positionWorld.z)));
 m.alphaTest = 0.5;
 return m;
};

export function initMacro({ scene, Ht, tCol }) {
 scene.add(root);
 const idx = new THREE.BufferAttribute(chunkIndex(), 1);
 shTex = shadowTex();
 mat = mkMat();
 for (let s = 0; s < POOL; s++) {
  const g = new THREE.BufferGeometry();
  const a = (n, c) => new THREE.BufferAttribute(new Float32Array(NV * c), c);
  g.setAttribute('position', a(0, 3));
  g.setAttribute('normal', a(0, 3));
  g.setAttribute('color', a(0, 3));
  g.setAttribute('uv', a(0, 2));
  g.setIndex(idx);
  g.boundingSphere = new THREE.Sphere();
  const m = new THREE.Mesh(g, mat);
  m.visible = false;
  m.frustumCulled = true;
  m.userData.noTrace = true;
  m.receiveShadow = true;
  root.add(m);
  slots.push(m);
  free.push(m);
 }
 /* window skirt: a 10 m wall around the Â±450 edge (heights Ht at the border, tint tCol), so a crack to the macro ring never shows sky */
 /* empty position and uv: the tracer's BVH pass reads geometry.attributes.position.count, snowMat reads uv */
 const g0 = new THREE.BufferGeometry();
 g0.setAttribute('position', new THREE.Float32BufferAttribute([], 3));
 g0.setAttribute('uv', new THREE.Float32BufferAttribute([], 2));
 skirt = new THREE.Mesh(g0, snowMat.clone());
 skirt.material.vertexColors = true;
 skirt.material.side = THREE.DoubleSide;
 skirt.visible = false;
 skirt.userData.noTrace = true;
 scene.add(skirt);
 skirt.userData.build = () => {
  const P = [];
  const C = [];
  const I = [];
  const n = 300;
  const ring = [];
  for (let s = 0; s < 4; s++) for (let i = 0; i < n; i++) { const t = -450 + (900 * i) / n; ring.push(s === 0 ? [t, -450] : s === 1 ? [450, t] : s === 2 ? [-t, 450] : [-450, -t]); }
  ring.forEach(([x, z]) => {
   const y = Ht(x, z);
   const c = tCol(x, z, y);
   P.push(x, y, z, x, y - 10, z);
   C.push(...c, ...c);
  });
  const L = ring.length;
  for (let i = 0; i < L; i++) { const a = i * 2, b = ((i + 1) % L) * 2; I.push(a, a + 1, b, b, a + 1, b + 1); }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(C, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(ring.flatMap(([x, z]) => [x / 8, z / 8, x / 8, z / 8]), 2));
  g.setIndex(I);
  g.computeVertexNormals();
  skirt.geometry.dispose();
  skirt.geometry = g;
 };
 onMacro(on);
 /* sun / wind only: rewrite the shadow texture in place, no chunk rebuild */
 onShade(() => {
  if (!shTex) return;
  fillShadow(shTex.image.data);
  shTex.needsUpdate = true;
 });
}

/* a rebuilt world: new heights everywhere, so every chunk is rebuilt; the window gets the shadow factor and its skirt */
function on() {
 const w = !!MF.M;
 root.visible = w;
 if (!skirt) return;
 skirt.visible = w;
 if (!w) {
  live.forEach(m => ((m.visible = false), free.push(m)));
  live.clear();
  windowShade(false);
  return;
 }
 wxu.value = macro.world.wx;
 wzu.value = macro.world.wz;
 shTex?.dispose();
 shTex = shadowTex();
 mat.colorNode = materialColor.mul(shade(false, texture(shTex)));
 mat.needsUpdate = true;
 windowShade(true);
 ver = -1;
}

/* the window material samples the same shadow grid (its own sun shadow only reaches Â±60 m); off restores snowMat exactly */
function windowShade(onn) {
 if (onn) snowMat.colorNode = materialColor.mul(shade(true, texture(shTex)));
 else if (snowMat.colorNode) snowMat.colorNode = null;
 else return;
 snowMat.needsUpdate = true;
}

const out = { pos: null, nor: null, col: null, uv: null };
function place(c) {
 const m = free.pop();
 if (!m) return false;
 const g = m.geometry;
 out.pos = g.attributes.position.array;
 out.nor = g.attributes.normal.array;
 out.col = g.attributes.color.array;
 out.uv = g.attributes.uv.array;
 const [lo, hi] = buildChunk(macro.S.M, MF.lyr, c.x0, c.z0, c.size, out);
 for (const k of ['position', 'normal', 'color', 'uv']) g.attributes[k].needsUpdate = true;
 g.boundingSphere.center.set(c.x0 + c.size / 2, (lo + hi) / 2, c.z0 + c.size / 2);
 g.boundingSphere.radius = Math.hypot(c.size / 2 * 1.42, (hi - lo) / 2) + 1;
 m.userData.c = c;
 m.position.y = 0;
 m.visible = true;
 live.set(c.k, m);
 return true;
}
const overlap = (a, b) => a.x0 < b.x0 + b.size && b.x0 < a.x0 + a.size && a.z0 < b.z0 + b.size && b.z0 < a.z0 + a.size;

/* per frame: reselect when the camera moved, build the nearest missing chunk, release meshes whose replacement is complete (placeholders sink 3 m so they never z-fight) */
export function updateChunks(cam) {
 if (!MF.M || !macro.S || !skirt) return false;
 let changed = false;
 if (ver !== macro.ver) {
  ver = macro.ver;
  live.forEach(m => ((m.visible = false), free.push(m)));
  live.clear();
  skirt.userData.build();
  lastSel = '';
  changed = true;
 }
 const p = cam.position;
 const key = [p.x >> 4, p.y >> 4, p.z >> 4].join();
 if (key !== lastSel) {
  lastSel = key;
  want = selectChunks(-macro.world.wx, -macro.world.wz, p.x, p.y, p.z, POOL - 20);
  wantKeys = new Set(want.map(c => c.k));
  for (const [k, m] of live) {
   if (wantKeys.has(k)) continue;
   const c = m.userData.c;
   m.position.y = -3;
   m.userData.old = true;
   if (!want.some(w => overlap(w, c) && !live.has(w.k))) (m.visible = false), free.push(m), live.delete(k);
  }
 }
 const t0 = performance.now();
 for (const c of want) {
  if (live.has(c.k)) continue;
  changed = true;
  if (!place(c) || performance.now() - t0 > 4) break; /* at least one chunk, then until 4 ms are used */
 }
 /* placeholders whose cover is done */
 for (const [k, m] of live) if (!wantKeys.has(k) && !want.some(w => overlap(w, m.userData.c) && !live.has(w.k))) (m.visible = false), free.push(m), live.delete(k), (changed = true);
 return changed;
}

/* the path tracer walks the scene: macro meshes stay out of its BVH (plan phase 6 rule) */
export const macroTrace = tracing => {
 root.userData.hid = tracing;
 root.visible = !tracing && !!MF.M;
 if (skirt) skirt.visible = !tracing && !!MF.M;
};
export const macroOn = () => !!MF.M;
export { ROOT, NC };
