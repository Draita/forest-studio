/* The macro world in Render mode. The raster meshes (chunks.js pool, ring.js) stay out of the tracer: compiled into its kernels, their ground rule (~100 noise calls) took minutes and ran the GPU
   out of memory. While it traces, the same camera quadtree stands in as two plain meshes, with the ground colour (snow, rock, rivers, far canopy) drawn top-down by the rasterizer into two maps:
   NEAR m round the camera and the whole 10 km. The same pass writes the ground rule's normal into a second map (packNormal, tracerNormal.js), so the beds, joints and snow forms of Live reach the tracer too. The maps share the chunks' uv (0.5 + x / 900, 0.5 - z / 900), which the window ground and the river's banks also have: they are cut along the bands' borders and wear the same maps (tracerWindow.js).
   The far ring (ring.js) gets maps of its own the same way, by distance where it is seen (ringPlan.js); the forest is real instanced trees (forestPT.js) to the canopy's edge, forest colour on the ground past it. Not drawn: the rock blocks. Only for a real render: the Live GI build also runs cardMats(true) and must not pay for this. */
import * as THREE from 'three/webgpu';
import { uniform, attribute, cameraViewMatrix, cameraWorldMatrix, faceDirection, mrt, normalWorld, normalWorldGeometry, output, texture, uv, vec2, vec3, vec4 } from 'three/tsl';
import { snowMat, sunU } from '../snowmat.js';
import { S } from '../state.js';
import { macro, onShade } from './world.js';
import { MF } from './field.js';
import { fillChunk, groundNodes, chunkEnv, windowHt } from './chunks.js';
import { photoReady } from './rockPhoto.js';
import { tileWant } from './rockTiles.js';
import { buildTileSet, sinkChunks, tileTiers, tileBytes, TILE_ATLAS_PX, TILE_PAGES, TILE_VIS_R } from './tracerTiles.js';
import { tangents, clipSquare, shareVerts } from './tracerGround.js';
import { CAP, PIC_W, DMAX, GROUND_TIERS, nrmBudget, halves } from './tracerNormal.js';
import { viewPlan, splitRects, joinMeshes, meshHash, underWindow, WIN } from './tracerWindow.js';
import { splitSeen } from './tracerCells.js';
import { sharpRule } from './bakeSharp.js';
import { planSteep, faceData, growPositions, CUT, PAD } from './tracerSteep.js';
import { ringPT, ringBake, RSPLIT } from './ring.js';
import { ringPlan, REST_PX } from './ringPlan.js';
import { treesOn, treesOff } from './forestPT.js';
import { rocksPT, rocksPTOff } from './rockMesh.js';
import { floorUpdate } from './floor.js';
import { ROOT, NV, NC, chunkIndex, selectChunks } from './chunkgrid.js';
import LOOK from './presets/look.json' with { type: 'json' };
import { horizonTable, cameraVis, HALF_W } from './tracerPlan.js';

/* the lift of band i of n (nearest first) along its normals: 3 cm for the nearest down to 1.2 cm for the farthest. A band must lie above the coarser ones (and the top tiles), but its edge over a steep face (unlifted atlas) opens a slit as wide as the lift, which Render shows as a dark crack: 0.5 m with 3 cm a band over 17 bands */
export const BAND_LIFT = (i, n) => 0.012 + (0.018 * (n - 1 - i)) / Math.max(1, n - 1);
const NEAR = 2500, SMALL = 240; /* SMALL: the sharp tile round the camera, 240 m in 4096 px = 5.9 cm a texel */
const texel = uniform(1); /* the bake's texel size in m: groundNodes fades terms finer than ~2 texels to their mean (chunks.js toMean) */
const eye = uniform(new THREE.Vector3()); /* the render camera: the rule's detail fades with the distance to it, not to the top-down bake camera */
const pix = uniform(0.001); /* what one pixel of a PIC_W wide picture covers at 1 m of distance */
let shadeN = 0;
onShade(() => shadeN++); /* the mountains' sun shadow was made anew */
let tiles = [], bakeMat = null, winMat = null, ringMat = null, key = '', step = 50; /* step: how far (m) the camera may move before the maps are baked anew: a share of the nearest ground's distance */
const held = []; /* what puts the window's meshes back (tracerOff) */

/* a bake target with a depth buffer of its own, freed with free() after the bake: the tracer reads only the colour, and 4096 px of depth is 64 MB. nrm: a second texture for the normal, written by the same pass (bakeMat.mrtNode) */
function target(w, h, nrm) {
 const rt = new THREE.RenderTarget(w, h, { generateMipmaps: false, count: nrm ? 2 : 1 }), z = (rt.depthTexture = new THREE.DepthTexture(w, h));
 rt.texture.colorSpace = THREE.SRGBColorSpace;
 rt.texture.name = 'output';
 if (nrm) rt.textures[1].name = 'bakeNormal';
 return { rt, free: () => z.dispose() };
}

/* the ground rule's normal (m.bakeNormalView, in the bake camera's space) in the frame of the vertex tangent and normal, as the path tracer reads a normal map (tracerNormal.js encode, checked there against the tracer's own decoding) */
function packNormal(m) {
 const n = cameraWorldMatrix.mul(vec4(m.bakeNormalView, 0)).xyz.mul(faceDirection).normalize(), N = normalWorldGeometry, T = attribute('tangent', 'vec4').xyz.normalize(), B = N.cross(T).negate().normalize();
 const d = N.dot(T), a = n.dot(T), b = n.dot(N), k = d.mul(d).oneMinus().max(0.05).reciprocal(), c = vec3(a.sub(d.mul(b)).mul(k), n.dot(B), b.sub(d.mul(a)).mul(k)).normalize();
 m.mrtNode = mrt({ output, bakeNormal: vec4(c.mul(0.5).add(0.5), 1) });
 return m;
}

/* three.js frees a target's textures only with the target: the second one alone, by its own (private) function */
function dropNormal(R, rt) {
 const [t] = rt.textures.splice(1);
 if (t && R._textures?._destroyTexture) R._textures._destroyTexture(t);
 else if (t) rt.textures.push(t); /* it stays until rt goes */
}

/* a baked target (colour and normal) pre-filtered against the tracer's bilinear read (bakeSharp.js), into a new one; the old one is freed. The depth texture must be gone already */
let sharpQuad = null;
function sharpened(R, rt) {
 const o = new THREE.RenderTarget(rt.width, rt.height, { generateMipmaps: false, count: 2, depthBuffer: false }), prt = R.getRenderTarget(), pt = R.toneMapping;
 o.texture.colorSpace = THREE.SRGBColorSpace;
 o.texture.name = 'output';
 o.textures[1].name = 'bakeNormal';
 if (!sharpQuad) {
  const c = texture(rt.textures[0]), n = texture(rt.textures[1]), px = uniform(new THREE.Vector2()), at = (t, x, y) => t.sample(uv().add(px.mul(vec2(x, y)))).level(0).xyz, get = (x, y) => [at(c, x, y), at(n, x, y).mul(2).sub(1)], m = new THREE.MeshBasicNodeMaterial({ blending: THREE.NoBlending, depthTest: false, depthWrite: false });
  const r = sharpRule(...get(0, 0), [get(1, 0), get(-1, 0), get(0, 1), get(0, -1)]);
  m.colorNode = vec4(r.color, 1);
  m.mrtNode = mrt({ output, bakeNormal: vec4(r.normal.mul(0.5).add(0.5), 1) });
  sharpQuad = Object.assign(new THREE.QuadMesh(m), { c, n, px });
 }
 sharpQuad.c.value = rt.textures[0];
 sharpQuad.n.value = rt.textures[1];
 sharpQuad.px.value.set(1 / rt.width, 1 / rt.height);
 R.toneMapping = THREE.NoToneMapping;
 R.setRenderTarget(o);
 sharpQuad.render(R);
 R.setRenderTarget(prt);
 R.toneMapping = pt;
 rt.dispose();
 return o;
}

/* the baked normal of a target as the tracer's normal map. half: averaged 2 x 2 into a target of half the size, and the full one freed (tracerNormal.js halves) */
/* the ground's surface reflection: a full dielectric one adds about 0.05 of all light round it, without any drawing, on top of a rock albedo of 0.09: over half as much again, and the joints and tone bands went under in it. The albedos are those of photographs, which hold it already */
const SPEC = 0.2;
let quad = null;
function normalOf(R, rt, half) {
 const t = rt.textures[1];
 if (!half) return { tex: t, dispose() {} }; /* goes with rt */
 const h = new THREE.RenderTarget(rt.width / 2, rt.height / 2, { depthBuffer: false, generateMipmaps: false }), prt = R.getRenderTarget(), pt = R.toneMapping;
 quad ??= new THREE.QuadMesh(new THREE.MeshBasicMaterial({ blending: THREE.NoBlending }));
 quad.material.map = t;
 quad.material.needsUpdate = true;
 R.toneMapping = THREE.NoToneMapping;
 R.setRenderTarget(h);
 quad.render(R);
 R.setRenderTarget(prt);
 R.toneMapping = pt;
 quad.material.map = null;
 dropNormal(R, rt);
 return { tex: h.texture, dispose: () => h.dispose() };
}

/* the baked colour maps and their meshes: only while Render needs them. key goes with them, so the next Render builds anew */
export function tracerFree(scene) {
 tracerOff(scene);
 freeTiles();
}
function freeTiles() {
 tiles.forEach(t => (t.mesh.geometry.dispose(), t.mesh.material.dispose(), t.nm?.dispose(), t.rt?.dispose())); /* rt: null for the window's pieces, which wear another tile's maps */
 tiles = [];
 key = '';
}

function geometry(sel) {
 const n = sel.length * NV, ci = chunkIndex(), g = new THREE.BufferGeometry(), I = new Uint32Array(sel.length * ci.length), A = {};
 for (const [k, w] of [['position', 3], ['normal', 3], ['color', 3], ['uv', 2], ['cf', 3]]) g.setAttribute(k, (A[k] = new THREE.BufferAttribute(new Float32Array(n * w), w)));
 sel.forEach((c, s) => {
  const at = k => A[k].array.subarray(s * NV * A[k].itemSize, (s + 1) * NV * A[k].itemSize);
  fillChunk(c, { pos: at('position'), nor: at('normal'), col: at('color'), uv: at('uv') }, at('cf'), true, true);
  for (let i = 0; i < ci.length; i++) I[s * ci.length + i] = ci[i] + s * NV;
 });
 g.setIndex(new THREE.BufferAttribute(I, 1));
 g.setAttribute('tangent', new THREE.BufferAttribute(tangents(A.position.array, A.normal.array, n, -1, true), 4));
 return g;
}

/* the bake material of a geometry. The window ground and the river's banks take the rule's window form with the snow's own colour and normal map, as Live's snowMat does: the normal map in the frame three.js makes from the uv (u along +x, v along -z) */
const bakeOf = g => {
 if (!g.userData.window) return bakeMat;
 const k = [snowMat.map?.uuid, snowMat.normalMap?.uuid, snowMat.normalScale.x].join();
 if (winMat?.userData.k !== k) {
  winMat?.dispose();
  const s = snowMat.normalMap && texture(snowMat.normalMap).xyz.mul(2).sub(1), N = normalWorld, T = attribute('tangent', 'vec4').xyz.normalize(), q = snowMat.normalScale.x, n = s ? T.mul(s.x.mul(q)).add(N.cross(T).normalize().mul(s.y.mul(q))).add(N.mul(s.z)).normalize() : N;
  winMat = packNormal(groundNodes(new THREE.MeshBasicNodeMaterial({ vertexColors: true, color: snowMat.color, map: snowMat.map, side: THREE.DoubleSide, fog: false }), { normal: cameraViewMatrix.mul(vec4(n, 0)).xyz }, eye, texel, pix));
  winMat.userData.k = k;
 }
 return winMat;
};

/* the window ground and the river's bank ribbons, as they stand in the scene: { list: [{ o, position, normal, color, index }], hash } or null */
function windowMeshes(scene) {
 const list = [];
 scene.traverse(o => {
  const g = o.geometry, a = g?.attributes, own = Array.isArray(o.material) && o.material.includes(snowMat);
  if (!(own || o.userData.ptMat) || !a?.position?.count || !a.normal || !g.index) return;
  const I = g.index.array, on = own ? g.groups.filter(q => o.material[q.materialIndex] === snowMat) : [{ start: 0, count: I.length }], index = new Uint32Array(on.reduce((q, r) => q + r.count, 0));
  let i = 0;
  for (const r of on) (index.set(I.subarray(r.start, r.start + r.count), i), (i += r.count));
  if (i) list.push({ o, own, position: a.position.array, normal: a.normal.array, color: a.color?.array, index });
 });
 return list.length ? { list, hash: meshHash(list) } : null;
}
function windowGeometry(W) {
 const J = joinMeshes(W.list), n = J.position.length / 3, g = new THREE.BufferGeometry();
 for (const [k, w] of [['position', 3], ['normal', 3], ['color', 3], ['uv', 2]]) g.setAttribute(k, new THREE.BufferAttribute(J[k], w));
 g.setAttribute('cf', new THREE.BufferAttribute(new Float32Array(n * 3), 3));
 g.setAttribute('tangent', new THREE.BufferAttribute(tangents(J.position, J.normal, n, -1, true), 4));
 g.setIndex(new THREE.BufferAttribute(J.index, 1));
 g.userData.window = true;
 return g;
}
/* the tracer gets the pieces instead: a mesh keeps what is not the window's ground (the lake bed), or one grain of a triangle 5 m under itself (the tracer's scene pass walks hidden and empty meshes too). A ray for the mouse or the focus still hits the mesh as it was */
function standIn(W) {
 for (const m of W.list) {
  const { o } = m, g0 = o.geometry, mat0 = o.material, bed = m.own ? g0.groups.filter(q => mat0[q.materialIndex] !== snowMat && q.count) : [], g = new THREE.BufferGeometry();
  if (bed.length) {
   for (const k of Object.keys(g0.attributes)) g.setAttribute(k, g0.attributes[k]);
   const I = new Uint32Array(bed.reduce((q, r) => q + r.count, 0));
   let i = 0;
   for (const r of bed) (I.set(g0.index.array.subarray(r.start, r.start + r.count), i), g.addGroup(i, r.count, r.materialIndex), (i += r.count));
   g.setIndex(new THREE.BufferAttribute(I, 1));
   o.material = mat0.map(q => (q === snowMat ? mat0[bed[0].materialIndex] : q));
  } else {
   const [x, y, z] = m.position.subarray(m.index[0] * 3, m.index[0] * 3 + 3), P = [x, y - 5, z, x + 0.001, y - 5, z, x, y - 5, z + 0.001];
   g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
   g.setAttribute('normal', new THREE.Float32BufferAttribute([0, 1, 0, 0, 1, 0, 0, 1, 0], 3));
   g.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 0, 0, 0, 0], 2));
   g.setIndex([0, 2, 1]);
   o.material = new THREE.MeshStandardMaterial();
  }
  g.userData = g0.userData;
  o.geometry = g;
  const mat = o.material;
  o.raycast = (ray, hits) => { (o.geometry = g0), (o.material = mat0); THREE.Mesh.prototype.raycast.call(o, ray, hits); (o.geometry = g), (o.material = mat); };
  held.push(() => {
   delete o.raycast;
   if (o.material === mat) o.material = mat0;
   if (o.geometry === g) o.geometry = g0;
   if (o.geometry !== g0 || !o.parent) g0.dispose(); /* the ground was rebuilt meanwhile */
  });
 }
}

/* the same triangles in the same order, equal vertices one (tracerGround.js shareVerts) */
function shared(g) {
 const keys = Object.keys(g.attributes), n = g.attributes.position.count, { from, index } = shareVerts(keys.map(k => [g.attributes[k].array, g.attributes[k].itemSize]), g.index?.array ?? Uint32Array.from({ length: n }, (_, i) => i)), o = new THREE.BufferGeometry();
 for (const k of keys) { const { array: A, itemSize: w } = g.attributes[k], B = new Float32Array(from.length * w); for (let i = 0; i < from.length; i++) for (let c = 0; c < w; c++) B[i * w + c] = A[from[i] * w + c]; o.setAttribute(k, new THREE.BufferAttribute(B, w)); }
 o.setIndex(new THREE.BufferAttribute(index, 1));
 o.userData = g.userData;
 return o;
}

/* the near tile's triangles cut to a square (see tracerGround.js clipSquare), lifted 3 cm so they lie over the big tile */
function clipped(gs, x0, z0, size, z1 = z0 + size, lift = 0.03, x1 = x0 + size) {
 const parts = gs.filter(g => !g.userData.window).map(g => {
  const a = g.attributes, A = {};
  for (const k of ['position', 'normal', 'color', 'uv', 'cf']) A[k] = [a[k].array, a[k].itemSize];
  return clipSquare(A, g.userData.clip ?? g.index.array, x0, z0, x1, z1, lift);
 }).filter(r => r.n), n = parts.reduce((q, r) => q + r.n, 0), g = new THREE.BufferGeometry();
 if (!n) return null;
 for (const k of ['position', 'normal', 'color', 'uv', 'cf']) {
  const w = parts[0].A[k][1], arr = new Float32Array(n * w);
  let o = 0;
  for (const r of parts) (arr.set(r.A[k][0], o), (o += r.A[k][0].length));
  g.setAttribute(k, new THREE.BufferAttribute(arr, w));
 }
 const N = g.attributes.normal.array;
 for (let i = 0; i < n; i++) { const l = Math.hypot(N[i * 3], N[i * 3 + 1], N[i * 3 + 2]) || 1; N[i * 3] /= l; N[i * 3 + 1] /= l; N[i * 3 + 2] /= l; }
 g.setAttribute('tangent', new THREE.BufferAttribute(tangents(g.attributes.position.array, N, n, -1, true), 4));
 return g;
}

/* Steep ground (normal.y < CUT) leaves the top tiles: the triangles of all the tile geometries are merged, planned into patches (tracerSteep.js) and drawn from two atlases, each patch baked by an orthographic
   camera looking along the patch's own normal with the same bakeMat (groundNodes works in world position, so the colour at a point equals the top bake's). Returns the top-only geometries (same attributes,
   fewer indices) and the steep meshes. Only plain materials are traced; the bakes run in one small submit per patch. */
function steepSplit(R, gs, p, so = {}) {
 const parts = gs.map(g => ({ g, nv: g.attributes.position.count, nt: g.index.count / 3 })), NVt = parts.reduce((q, x) => q + x.nv, 0), NT = parts.reduce((q, x) => q + x.nt, 0), K = ['position', 'normal', 'color', 'uv', 'cf'];
 const M = {}, I = new Uint32Array(NT * 3);
 for (const k of K) { const w = gs[0].attributes[k].itemSize; M[k] = new Float32Array(NVt * w); let o = 0; for (const x of parts) (M[k].set(x.g.attributes[k].array, o), (o += x.g.attributes[k].array.length)); }
 { let vo = 0, to = 0; for (const x of parts) { for (let i = 0; i < x.nt * 3; i++) I[to * 3 + i] = x.g.index.array[i] + vo; x.to = to; vo += x.nv; to += x.nt; } }
 const tS = so.tile ? parts.at(-1).to : NT, wp = parts.find(x => x.g.userData.window), kind = wp && (t => (t >= wp.to && t < wp.to + wp.nt ? 'w' : '')); /* the last part is the rock tiles, when there are any: every triangle of it is patched (tracerSteep.js tile). The window's ground has patches of its own: its bake is another form of the rule */
 const plan = planSteep(M.position, M.normal, I, NT, { cx: p.x, cz: p.z, kind, ...so, ...(so.tile && { tile: { ...so.tile, force: t => t >= tS } }) });
 so.sized?.(plan.atlases.filter(a => !a.tile && a.nv));
 const tops = parts.map(x => {
  const keep = []; for (let t = x.to; t < x.to + x.nt; t++) if (!plan.steep[t]) keep.push(I[t * 3] - (x.to ? 0 : 0), I[t * 3 + 1], I[t * 3 + 2]);
  const off = parts.slice(0, parts.indexOf(x)).reduce((q, y) => q + y.nv, 0), g = new THREE.BufferGeometry();
  for (const k of [...K, 'tangent']) if (x.g.attributes[k]) g.setAttribute(k, x.g.attributes[k]);
  g.setIndex(new THREE.BufferAttribute(Uint32Array.from(keep, v => v - off), 1));
  g.userData = x.g.userData;
  return g;
 });
 const col = new THREE.Color(), acc = [0, 0, 0]; let na = 0;
 const meshes = plan.atlases.map((at, ai) => {
  if (!at.nv) return null;
  const g = new THREE.BufferGeometry(), b = new THREE.BufferGeometry();
  for (const k of K) { const w = M[k].length / NVt, arr = new Float32Array(at.nv * w); for (let i = 0; i < at.nv; i++) for (let c = 0; c < w; c++) arr[i * w + c] = M[k][at.src[i] * w + c]; b.setAttribute(k, new THREE.BufferAttribute(arr, w)); if (k !== 'uv') g.setAttribute(k, b.attributes[k]); }
  g.setAttribute('uv', new THREE.BufferAttribute(at.uv, 2));
  g.setAttribute('tangent', new THREE.BufferAttribute(at.tan, 4));
  b.setAttribute('tangent', g.attributes.tangent); /* the bake writes the normal in this frame */
  const C = b.attributes.color.array; for (let i = 0; i < at.nv; i += 7) { acc[0] += C[i * 3]; acc[1] += C[i * 3 + 1]; acc[2] += C[i * 3 + 2]; na++; }
  return { at, g, b };
 });
 if (na) col.setRGB(acc[0] / na, acc[1] / na, acc[2] / na);
 const out = meshes.map((m, ai) => {
  if (!m) return null;
  const { at, g, b } = m, tg = target(at.PX, at.PX, true), { free } = tg, cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 1, 10), sc = new THREE.Scene(), me = new THREE.Mesh(b, bakeMat), pad = new THREE.BufferGeometry();
  let { rt } = tg;
  for (const k of [...K, 'tangent']) pad.setAttribute(k, k === 'position' ? new THREE.BufferAttribute(growPositions(at, b.attributes.position.array), 3) : b.attributes[k]);
  me.frustumCulled = false;
  sc.add(me);
  const prt = R.getRenderTarget(), pc = R.getClearColor(new THREE.Color()), pa = R.getClearAlpha(), pt = R.toneMapping, ac = R.autoClear;
  R.toneMapping = THREE.NoToneMapping;
  R.autoClear = false;
  R.setClearColor(col, 1); /* the pad texels outside a patch's triangles: the average ground colour (a clear cannot be scissored) */
  R.setRenderTarget(rt);
  R.clear();
  rt.scissorTest = true;
  const d = at.dens;
  for (const q of at.patches) {
   me.material = q.kind ? bakeOf(wp.g) : bakeMat;
   const dq = d * (q.k || 1), dr = dq * q.fr, du = dq * q.fu, r = q.rect, o = q.origin, L = q.maxD + 10; /* the tile atlas: each patch has its own texels per metre (q.k; q.fr and q.fu of them along its axes, fewer where the face is seen at a grazing angle) */
   cam.left = q.minR - PAD / dr; cam.right = cam.left + r.w / dr; cam.top = q.maxU + PAD / du; cam.bottom = cam.top - r.h / du; cam.near = 1; cam.far = L - q.minD + 10;
   texel.value = 1 / Math.sqrt(dr * du);
   cam.up.set(...q.up);
   cam.position.set(o[0] + q.dir[0] * L, o[1] + q.dir[1] * L, o[2] + q.dir[2] * L);
   cam.lookAt(o[0], o[1], o[2]);
   cam.updateProjectionMatrix();
   cam.updateMatrixWorld();
   rt.viewport.set(r.x, r.y, r.w, r.h);
   rt.scissor.set(r.x, r.y, r.w, r.h);
   R.setRenderTarget(rt);
   /* first the faces grown by the pad width (growPositions), so every texel a bilinear read can touch holds the face's own colour (the average ground colour there showed as white lines), then the faces in place */
   for (const bb of [pad, b]) {
    me.geometry = bb;
    bb.setDrawRange(q.start * 3, q.count * 3);
    R.clearDepth();
    R.render(sc, cam);
   }
  }
  pad.dispose();
  b.dispose();
  free();
  rt.scissorTest = false;
  rt = sharpened(R, rt);
  R.autoClear = ac;
  R.setRenderTarget(prt);
  R.setClearColor(pc, pa);
  R.toneMapping = pt;
  if (at.tile) dropNormal(R, rt); /* the rock tiles' relief is in their mesh, and two pages more of 4096 px are too much memory (written all the same: one shader for every bake) */
  const nm = at.tile ? null : normalOf(R, rt, at.half), mesh = new THREE.Mesh(g, new THREE.MeshPhysicalMaterial({ map: rt.texture, roughness: 0.85, specularIntensity: SPEC, side: THREE.DoubleSide, normalMap: nm && nm.tex }));
  mesh.name = at.tile ? 'macroTracerRockTiles' + ai : 'macroTracerSteep' + ai;
  return { mesh, rt, nm };
 }).filter(Boolean);
 return { tops, out, plan };
}

/* a non-indexed geometry (the clipped sharp tile) without its steep triangles */
/* a band triangle turned away from the camera is not lifted (lift L, camera cam): a ray grazing a crest by less than the lift hit the lifted far side from behind (a back face first). It cannot be seen from the front anyway, and the top tile lies under it. */
function dropSteep(g, cam = null, L = 0) {
 const a = g.attributes, nt = a.position.count / 3, { F, A } = faceData(a.position.array, a.normal.array, null, nt), keep = [];
 for (let t = 0; t < nt; t++) if (A[t] && F[t * 3 + 1] >= CUT) keep.push(t);
 if (cam && L) { const P = a.position.array, Nn = a.normal.array; for (const t of keep) { const q = t * 9, f = F.subarray(t * 3, t * 3 + 3), mx = (P[q] + P[q + 3] + P[q + 6]) / 3, my = (P[q + 1] + P[q + 4] + P[q + 7]) / 3, mz = (P[q + 2] + P[q + 5] + P[q + 8]) / 3; if (f[0] * (cam.x - mx) + f[1] * (cam.y - my) + f[2] * (cam.z - mz) < 0) for (let k = 0; k < 3; k++) for (let d = 0; d < 3; d++) P[q + k * 3 + d] -= Nn[q + k * 3 + d] * L; } }
 const o = new THREE.BufferGeometry();
 for (const k of Object.keys(a)) { const w = a[k].itemSize, arr = new Float32Array(keep.length * 3 * w); keep.forEach((t, j) => arr.set(a[k].array.subarray(t * 3 * w, t * 3 * w + 3 * w), j * 3 * w)); o.setAttribute(k, new THREE.BufferAttribute(arr, w)); }
 return o;
}

/* the ground colour of these geometries over the square (x0, z0, size), from above */
function bake(R, geos, x0, z0, size, mat = bakeMat, PX = 4096, sizeZ = size, PXz = PX, half = false, sharp = false) { /* half: the normal at half the size, null: none is kept; sharp: the maps of what is in the picture (sharpened) */
 texel.value = size / PX;
 const tg = target(PX, PXz, true), { free } = tg;
 let { rt } = tg;
 const cam = new THREE.OrthographicCamera(-size / 2, size / 2, sizeZ / 2, -sizeZ / 2, 1, 20000), sc = new THREE.Scene();
 cam.position.set(x0 + size / 2, 10000, z0 + sizeZ / 2);
 cam.rotation.x = -Math.PI / 2; /* up = -z */
 cam.updateMatrixWorld();
 geos.forEach(g => {
  const m = new THREE.Mesh(g, mat === bakeMat ? bakeOf(g) : mat);
  m.frustumCulled = false;
  sc.add(m);
 });
 const prt = R.getRenderTarget(), pc = R.getClearColor(new THREE.Color()), pa = R.getClearAlpha(), pt = R.toneMapping;
 R.toneMapping = THREE.NoToneMapping;
 R.setClearColor(0xffffff, 1);
 /* in small tiles, each its own submit: one 16 Mpx pass of this rule can outlast the GPU watchdog (device lost) */
 const T = [1, 2, 4].find(t => PX * PXz <= t * t * 262144) ?? 8, q = PX / T, qz = PXz / T, ac = R.autoClear;
 R.autoClear = false;
 rt.scissorTest = true;
 for (let i = 0; i < T * T; i++) {
  const x = (i % T) * q, y = ((i / T) | 0) * qz;
  rt.viewport.set(x, y, q, qz);
  rt.scissor.set(x, y, q, qz);
  cam.setViewOffset(PX, PXz, x, y, q, qz);
  R.setRenderTarget(rt);
  if (!i) R.clear();
  R.render(sc, cam);
 }
 R.autoClear = ac;
 R.setRenderTarget(prt);
 R.setClearColor(pc, pa);
 R.toneMapping = pt;
 free();
 if (sharp) rt = sharpened(R, rt);
 if (half === null) dropNormal(R, rt);
 const nm = half === null ? null : normalOf(R, rt, half);
 for (const t of [rt.texture, nm?.tex]) if (t) (t.repeat.set(900 / size, -900 / sizeZ) /* row 0 = z0 (north) */, t.offset.set((-450 - x0) / size, (450 - z0) / sizeZ));
 return { rt, nm };
}

function build(R, cam, W) {
 const t0 = performance.now(), p = cam.position, w = macro.world, ox = -w.wx - ROOT / 2, oz = -w.wz - ROOT / 2, nx = p.x - NEAR / 2, nz = p.z - NEAR / 2;
 eye.value.copy(p);
 floorUpdate(p.x, p.z, true); /* the forest floor round the render camera: its field is in the ground colour the bake below draws, its props are plain meshes the tracer takes as they are */
 bakeMat ??= packNormal(groundNodes(new THREE.MeshBasicNodeMaterial({ vertexColors: true, color: '#fbfcfd', side: THREE.DoubleSide, fog: false }), false, eye, texel, pix));
  /* the rock tiles within 80 m (tracerTiles.js): built first, the 1.2 m chunks follow them as in Live */
  let ts = null;
  if (photoReady() && !localStorage.getItem('noRockTiles')) { cam.updateMatrixWorld(); const e = cam.matrixWorld.elements, dl = Math.hypot(e[8], e[10]) || 1; ts = buildTileSet(chunkEnv(), p, { x: -e[8] / dl, z: -e[10] / dl }); if (!ts.tiles) ts = null; }
  /* the camera's frame and what a ridge hides from it */
  cam.updateMatrixWorld();
  const E = cam.matrixWorld.elements, tanV = Math.tan((cam.fov * Math.PI) / 360), B = { fwd: [-E[8], -E[9], -E[10]], right: [E[0], E[1], E[2]], up: [E[4], E[5], E[6]], tanV, tanH: tanV * cam.aspect }, Wp = (PIC_W * HALF_W) / B.tanH /* pixelAt assumes a 35 mm lens */, hz = horizonTable(p, macro.S.M, { maxD: DMAX }), vis = cameraVis(p, B, hz, { widen: 1.25 });
  pix.value = (2 * B.tanH) / PIC_W;
  const split = splitSeen(selectChunks(-w.wx, -w.wz, p.x, p.y, p.z, CAP, macro.S.M(p.x, p.z), ts ? tileWant(ts.list) : null), { cx: -w.wx, cz: -w.wz, M: macro.S.M, p, vis, pix: pix.value }), sel = split.sel, near = c => c.x0 >= nx && c.z0 >= nz && c.x0 + c.size <= nx + NEAR && c.z0 + c.size <= nz + NEAR;
 const lists = [sel.filter(near), sel.filter(c => !near(c))], gs = lists.map(geometry);
 const sunk = [];
 if (ts) lists.forEach((l, i) => { const P = gs[i].attributes.position.array, y = Float32Array.from({ length: P.length / 3 }, (_, v) => P[v * 3 + 1]); sinkChunks(ts, l, P, NV, NC, ox, oz); sunk.push(y.map((h, v) => h - P[v * 3 + 1] > 0.5)); }); /* the chunk under a tile goes 1 m down, as in Live */
 freeTiles();
 /* from anywhere the colour texels go by distance inside the frustum (tracerPlan.js): bands of the footprint (marched against the ground, so what a nearer ridge hides is not baked) instead of the sharp tile, and steep atlases
    by slant distance only for faces that are in view, turned towards the camera and not hidden behind a nearer ridge (a horizon table): about one picture pixel (PIC_W wide) a texel to 5.2 km. Without a plan (the
    footprint does not fit its memory) the fixed tiers of the ground view stay. */
 let bands = null, so = {};
 const vp = viewPlan(p, B, Wp, (x, z) => (Math.max(Math.abs(x), Math.abs(z)) < WIN ? windowHt(x, z) : macro.S.M(x, z)));
 bands = vp.bands;
 step = bands ? Math.min(50, Math.max(0.25, bands.dmin * 0.15)) : 50;
 so = { cy: p.y, back: true, vis, tiers: vp.tiers ?? GROUND_TIERS };
 let tg = null;
 if (ts) { tg = new THREE.BufferGeometry(); for (const [k, w2] of [['position', 3], ['normal', 3], ['color', 3], ['uv', 2], ['cf', 3]]) tg.setAttribute(k, new THREE.BufferAttribute(ts[k === 'position' ? 'pos' : k === 'normal' ? 'nor' : k === 'color' ? 'col' : k], w2)); tg.setIndex(new THREE.BufferAttribute(ts.idx, 1)); so.tile = { tiers: tileTiers(ts.dmin, Wp), px: TILE_ATLAS_PX, pages: TILE_PAGES, vis: cameraVis(p, B, hz, { widen: 1.25, r: TILE_VIS_R }) }; const a = sunk[0], b = sunk[1], I0 = gs[0].index.array, I1 = gs[1].index.array, n0 = I0.length / 3; so.skip = t => (t < n0 ? a[I0[t * 3]] && a[I0[t * 3 + 1]] && a[I0[t * 3 + 2]] : b[I1[(t - n0) * 3]] && b[I1[(t - n0) * 3 + 1]] && b[I1[(t - n0) * 3 + 2]]); /* what lies under a tile needs no patch */ }
 /* the window ground: a part of its own. The chunks under it are hidden: no patch and no band for them, the wide maps' meshes keep them */
 const wg = W && windowGeometry(W);
 if (wg) {
  const under = gs.map(g => { const P = g.attributes.position.array, I = g.index.array; return Uint8Array.from({ length: I.length / 3 }, (_, t) => underWindow(P, I[t * 3], I[t * 3 + 1], I[t * 3 + 2])); }), n0 = under[0].length, n1 = n0 + under[1].length, sk = so.skip;
  so.skip = t => (t < n1 && !!(t < n0 ? under[0][t] : under[1][t - n0])) || (t < n1 && !!sk?.(t));
  gs.forEach((g, i) => (g.userData.clip = g.index.array.filter((_, k) => !under[i][(k / 3) | 0])));
  gs.push(wg);
 }
 /* which normals are kept at half the size, so that all of them stay in their memory */
 let nrm = null;
 so.sized = ats => {
  const maps = [{ n: 4096 * 4096, kind: 'wide' }, { n: 4096 * 4096, kind: 'wide' }, ...(bands ? bands.bands.map(b => ({ n: b.pw * b.ph, kind: 'band' })) : [{ n: 4096 * 4096, kind: 'band' }]), ...ats.map(a => ({ n: a.PX * a.PX, kind: 'steep' }))];
  nrm = halves(maps, nrmBudget(bands?.dmin));
  ats.forEach((a, i) => (a.half = nrm.half[maps.length - ats.length + i]));
 };
 const sp = steepSplit(R, tg ? [...gs, tg] : gs, p, so), pages = sp.plan.atlases.filter(a => a.tile && a.nv).length;
 macro.ptTiles = ts && { tiles: ts.tiles, triangles: ts.nt, pages, geometryMB: ts.bytes / 1048576, atlasMB: tileBytes(pages) / 1048576 }; /* atlasMB: the baked pages and the tracer's own copies of them */
 tiles = [[nx, nz, NEAR], [ox, oz, ROOT]].map((q, i) => {
  const { rt, nm } = bake(R, gs, ...q, bakeMat, 4096, q[2], 4096, true), mesh = new THREE.Mesh(sp.tops[i], new THREE.MeshPhysicalMaterial({ map: rt.texture, roughness: 0.85, specularIntensity: SPEC, side: THREE.DoubleSide, normalMap: nm.tex }));
  mesh.name = 'macroTracer' + i;
  return { mesh, rt, nm };
 });
 const rects = [], maps = []; /* where the window's ground takes which maps, the nearest first */
 const skin = (rt, nm) => Object.assign(new THREE.MeshPhysicalMaterial().copy(snowMat), { color: new THREE.Color('#fff'), map: rt.texture, normalMap: nm.tex, normalScale: new THREE.Vector2(1, 1), vertexColors: false, sheen: 0, clearcoat: 0, specularIntensity: SPEC, side: THREE.DoubleSide, userData: {} }); /* the window's ground: tint and rock are in the map; sheen and coat would whiten the rock, sss (userData) would turn it blue next to the chunks */
 /* the sharp tile: 240 m round the camera (snapped to 50 m, like the rebuild key) in 4096 px, its own cut of the near geometry */
 {
  const sx = Math.round(p.x / 50) * 50 - SMALL / 2, sz = Math.round(p.z / 50) * 50 - SMALL / 2, cg = bands ? null : clipped(gs, sx, sz, SMALL);
  if (cg || (!bands && wg)) {
   const { rt, nm } = bake(R, gs, sx, sz, SMALL, bakeMat, 4096, SMALL, 4096, nrm.half[2], true), mesh = cg && new THREE.Mesh(dropSteep(cg), new THREE.MeshPhysicalMaterial({ map: rt.texture, roughness: 0.85, specularIntensity: SPEC, side: THREE.DoubleSide, normalMap: nm.tex }));
   rects.push({ x0: sx, z0: sz, x1: sx + SMALL, z1: sz + SMALL });
   maps.push({ rt, nm, mesh, name: 'macroTracerSharp' });
  }
 }
 bands?.bands.forEach((b, i, all) => {
  const cg = clipped(gs, b.x0, b.z0, b.x1 - b.x0, b.z1, BAND_LIFT(i, all.length)); /* the finer, nearer band lies above the coarser one */
  if (!cg && !(wg && b.x0 < WIN && b.x1 > -WIN && b.z0 < WIN && b.z1 > -WIN)) return;
  const { rt, nm } = bake(R, gs, b.x0, b.z0, b.x1 - b.x0, bakeMat, b.pw, b.z1 - b.z0, b.ph, nrm.half[2 + i], true), mesh = cg && new THREE.Mesh(dropSteep(cg, p, BAND_LIFT(i, all.length)), new THREE.MeshPhysicalMaterial({ map: rt.texture, roughness: 0.85, specularIntensity: SPEC, side: THREE.DoubleSide, normalMap: nm.tex }));
  rects.push(b);
  maps.push({ rt, nm, mesh, name: 'macroTracerBand' + i });
 });
 {
  const top = wg && sp.tops[gs.indexOf(wg)], cut = wg && splitRects(Object.fromEntries(['position', 'normal', 'uv'].map(k => [k, [top.attributes[k].array, top.attributes[k].itemSize]])), top.index.array, rects), one = (q, m, name) => {
   if (!q) return null;
   const g = new THREE.BufferGeometry();
   for (const k of ['position', 'normal', 'uv']) g.setAttribute(k, new THREE.BufferAttribute(...q.A[k]));
   g.setAttribute('tangent', new THREE.BufferAttribute(tangents(q.A.position[0], q.A.normal[0], q.n, -1, true), 4));
   const mesh = new THREE.Mesh(g, skin(m.rt, m.nm));
   mesh.name = name;
   return mesh;
  };
  maps.forEach((m, i) => {
   const w = one(cut?.parts[i], m, m.name + 'Window');
   if (m.mesh) m.mesh.name = m.name;
   if (m.mesh || w) tiles.push({ mesh: m.mesh ?? w, rt: m.rt, nm: m.nm });
   else (m.nm.dispose(), m.rt.dispose());
   if (m.mesh && w) tiles.push({ mesh: w });
  });
  const far = one(cut?.rest, tiles[Math.max(Math.abs(p.x), Math.abs(p.z)) <= NEAR / 2 - WIN ? 0 : 1], 'macroTracerWindow'); /* what no band holds is out of the picture: the near map, or the wide one where the near map does not reach */
  if (far) tiles.push({ mesh: far });
 }
 tiles.push(...sp.out); /* the steep patches */
 /* the ring past 5 km: what is seen in bands of distance with a normal and about a texel a pixel, the rest in two small maps (ringPlan.js) */
 const rg = macro.hz ? ringPT() : null, cx = -macro.world.wx, cz = -macro.world.wz;
 let ringT = null;
 if (rg) {
  ringMat ??= packNormal(ringBake(eye));
  const P = rg.attributes.position.array, rp = (ringT = ringPlan(P, rg.attributes.normal.array, rg.index.array, p, vis, Wp, { split: RSPLIT, cx, cz, fwd: B.fwd })), add = (index, q, name) => {
   const g = new THREE.BufferGeometry();
   for (const k of ['position', 'normal', 'uv', 'tangent']) g.setAttribute(k, rg.attributes[k]);
   g.setIndex(new THREE.BufferAttribute(index, 1));
   const mesh = new THREE.Mesh(g, new THREE.MeshPhysicalMaterial({ map: q.rt.texture, normalMap: q.nm?.tex ?? null, roughness: 0.9, specularIntensity: SPEC, side: THREE.DoubleSide }));
   mesh.name = name;
   tiles.push({ mesh, ...q });
  };
  rp.bands.forEach((b, i) => add(b.index, bake(R, [rg], b.x0, b.z0, b.x1 - b.x0, ringMat, b.pw, b.z1 - b.z0, b.ph, false, true), 'horizonTracerBand' + i));
  rp.rest.forEach((ix, i) => { const h = i ? 60000 : RSPLIT; if (ix.length) add(ix, bake(R, [rg], cx - h, cz - h, 2 * h, ringMat, REST_PX[i], 2 * h, REST_PX[i], null), 'horizonTracer' + i); });
 }
 for (const { mesh } of tiles) mesh.geometry = shared(mesh.geometry); /* the tracer keeps 48 bytes a vertex: the bands, the window's ground and the steep patches had three to a triangle */
 gs.forEach(g => g.dispose()); /* the bakes are done: their vertex buffers on the graphics card go, the tracer reads the arrays */
 /* for the checks and the log: the colour texels, the normals' memory with the tracer's own copy of them, and the time the call took (the card works on after it) */
 macro.ptPlan = { ...(bands ? { bands: bands.bands.length, texels: bands.texels, mb: (bands.texels * 4) / 1048576, ratio: bands.ratio, k: bands.k } : { bands: 0 }), normalMB: (nrm.texels * 8) / 1048576, halved: nrm.half.filter(Boolean).length, chunks: sel.length, splits: split.splits, ring: ringT && { bands: ringT.bands.length, mb: (ringT.texels * 16) / 1048576, k: ringT.k }, ms: performance.now() - t0 };
 console.info(`macro render ground: ${sel.length} chunks (${split.splits} split for steep rock in view), ${macro.ptPlan.bands} bands, normals ${macro.ptPlan.normalMB.toFixed(0)} MB with the tracer's copy (${macro.ptPlan.halved} at half size), ${(macro.ptPlan.ms / 1000).toFixed(1)} s`);
}

export function tracerOff(scene) {
 tiles.forEach(t => scene.remove(t.mesh));
 treesOff(scene);
 rocksPTOff(scene);
 held.splice(0).forEach(f => f());
}

export function tracerOn(scene, cam, R) {
 tracerOff(scene);
 if (!MF.M || !macro.S) return freeTiles(); /* the world is off */
 const p = cam.position, W = windowMeshes(scene), keyOf = () => [macro.ver, W?.hash, snowMat.map?.uuid, snowMat.normalMap?.uuid, snowMat.normalScale.x, ...[sunU.value.x, sunU.value.y, sunU.value.z, Math.min(1, S.sun?.intensity ?? 1)].map(v => Math.round(v * 50)), shadeN /* the far rock's relief light (chunks.js reliefK) goes with the sun and the mountains' shadow */, !!macro.hz, macro.world.wx, macro.world.wz, ...[p.x, p.y, p.z].map(v => Math.round(v / (macro.ptTiles ? Math.min(10, step) : step))), ...[cam.quaternion.x, cam.quaternion.y, cam.quaternion.z, cam.quaternion.w, cam.fov].map(v => Math.round(v * 40))].join(); /* the bands and the steep atlases follow where the camera looks (about 3 degrees a step) */
 if (keyOf() !== key) {
  build(R, cam, W);
  key = keyOf(); /* after the build: with rock tiles near the camera the step is 10 m, their texels go by the distance and the view */
 }
 tiles.forEach(t => scene.add(t.mesh));
 macro.ptTrees = treesOn(scene, cam); /* count, for checks */
 macro.ptRocks = rocksPT(scene, cam);
 if (W) standIn(W);
}
