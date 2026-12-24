/* The macro world in Render mode. The raster meshes (chunks.js pool, ring.js) stay out of the tracer: compiled into its kernels, their ground rule (~100 noise calls) took minutes and ran the GPU
   out of memory. While it traces, the same camera quadtree stands in as two plain meshes, with the ground colour (snow, rock, rivers, far canopy) drawn top-down by the rasterizer into two maps:
   NEAR m round the camera and the whole 10 km. The map shares the chunks' uv (0.5 + x / 900, 0.5 - z / 900), which the 450 m window ground also has, so it wears the near map too.
   The far ring (ring.js) gets two maps of its own the same way; the forest is real instanced trees (forestPT.js) to the canopy's edge, forest colour on the ground past it. Not drawn: the rock blocks. Only for a real render: the Live GI build also runs cardMats(true) and must not pay for this. */
import * as THREE from 'three/webgpu';
import { uniform } from 'three/tsl';
import { snowMat } from '../snowmat.js';
import { macro } from './world.js';
import { MF } from './field.js';
import { fillChunk, groundNodes } from './chunks.js';
import { ringPT, ringBake, RSPLIT } from './ring.js';
import { treesOn, treesOff } from './forestPT.js';
import { rocksPT, rocksPTOff } from './rockMesh.js';
import { floorUpdate } from './floor.js';
import { ROOT, NV, chunkIndex, selectChunks } from './chunkgrid.js';

const CAP = 300, NEAR = 2500;
const eye = uniform(new THREE.Vector3()); /* the render camera: the rule's detail fades with the distance to it, not to the top-down bake camera */
let tiles = [], bakeMat = null, ringMat = null, win = null, key = '';
const held = []; /* [mesh, its own material array] */

function geometry(sel) {
 const n = sel.length * NV, ci = chunkIndex(), g = new THREE.BufferGeometry(), I = new Uint32Array(sel.length * ci.length), A = {};
 for (const [k, w] of [['position', 3], ['normal', 3], ['color', 3], ['uv', 2], ['cf', 3]]) g.setAttribute(k, (A[k] = new THREE.BufferAttribute(new Float32Array(n * w), w)));
 sel.forEach((c, s) => {
  const at = k => A[k].array.subarray(s * NV * A[k].itemSize, (s + 1) * NV * A[k].itemSize);
  fillChunk(c, { pos: at('position'), nor: at('normal'), col: at('color'), uv: at('uv') }, at('cf'), true);
  for (let i = 0; i < ci.length; i++) I[s * ci.length + i] = ci[i] + s * NV;
 });
 g.setIndex(new THREE.BufferAttribute(I, 1));
 return g;
}

/* the ground colour of these geometries over the square (x0, z0, size), from above */
function bake(R, geos, x0, z0, size, mat = bakeMat, PX = 4096) {
 const rt = new THREE.RenderTarget(PX, PX, { generateMipmaps: false });
 rt.texture.colorSpace = THREE.SRGBColorSpace;
 const cam = new THREE.OrthographicCamera(-size / 2, size / 2, size / 2, -size / 2, 1, 20000), sc = new THREE.Scene();
 cam.position.set(x0 + size / 2, 10000, z0 + size / 2);
 cam.rotation.x = -Math.PI / 2; /* up = -z */
 cam.updateMatrixWorld();
 geos.forEach(g => {
  const m = new THREE.Mesh(g, mat);
  m.frustumCulled = false;
  sc.add(m);
 });
 const prt = R.getRenderTarget(), pc = R.getClearColor(new THREE.Color()), pa = R.getClearAlpha(), pt = R.toneMapping;
 R.toneMapping = THREE.NoToneMapping;
 R.setClearColor(0xffffff, 1);
 /* in small tiles, each its own submit: one 16 Mpx pass of this rule can outlast the GPU watchdog (device lost) */
 const T = 8, q = PX / T, ac = R.autoClear;
 R.autoClear = false;
 rt.scissorTest = true;
 for (let i = 0; i < T * T; i++) {
  const x = (i % T) * q, y = ((i / T) | 0) * q;
  rt.viewport.set(x, y, q, q);
  rt.scissor.set(x, y, q, q);
  cam.setViewOffset(PX, PX, x, y, q, q);
  R.setRenderTarget(rt);
  if (!i) R.clear();
  R.render(sc, cam);
 }
 R.autoClear = ac;
 R.setRenderTarget(prt);
 R.setClearColor(pc, pa);
 R.toneMapping = pt;
 const t = rt.texture;
 t.repeat.set(900 / size, -900 / size); /* row 0 = z0 (north) */
 t.offset.set((-450 - x0) / size, (450 - z0) / size);
 return rt;
}

function build(R, cam) {
 const p = cam.position, w = macro.world, ox = -w.wx - ROOT / 2, oz = -w.wz - ROOT / 2, nx = p.x - NEAR / 2, nz = p.z - NEAR / 2;
 eye.value.copy(p);
 floorUpdate(p.x, p.z); /* the forest floor round the render camera: its field is in the ground colour the bake below draws, its props are plain meshes the tracer takes as they are */
 bakeMat ??= groundNodes(new THREE.MeshBasicNodeMaterial({ vertexColors: true, color: '#fbfcfd', side: THREE.DoubleSide, fog: false }), false, eye);
 const sel = selectChunks(-w.wx, -w.wz, p.x, p.y, p.z, CAP, macro.S.M(p.x, p.z)), near = c => c.x0 >= nx && c.z0 >= nz && c.x0 + c.size <= nx + NEAR && c.z0 + c.size <= nz + NEAR;
 const gs = [sel.filter(near), sel.filter(c => !near(c))].map(geometry);
 tiles.forEach(t => (t.mesh.geometry.dispose(), t.mesh.material.dispose(), t.rt.dispose()));
 tiles = [[nx, nz, NEAR], [ox, oz, ROOT]].map((q, i) => {
  const rt = bake(R, gs, ...q), mesh = new THREE.Mesh(gs[i], new THREE.MeshPhysicalMaterial({ map: rt.texture, roughness: 0.85, side: THREE.DoubleSide }));
  mesh.name = 'macroTracer' + i;
  return { mesh, rt };
 });
 /* the ring: 8 m texels to 16 km, 29 m past it */
 const c = [macro.world.wx, macro.world.wz].map(v => -v), far = macro.hz ? ringPT() : null;
 ringMat ??= ringBake(eye);
 far?.forEach((g, i) => {
  const h = i ? 60000 : RSPLIT, rt = bake(R, [g], c[0] - h, c[1] - h, 2 * h, ringMat), mesh = new THREE.Mesh(g, new THREE.MeshPhysicalMaterial({ map: rt.texture, roughness: 0.9, side: THREE.DoubleSide }));
  mesh.name = 'horizonTracer' + i;
  tiles.push({ mesh, rt });
 });
 win?.dispose();
 win = new THREE.MeshPhysicalMaterial().copy(snowMat);
 win.map = tiles[0].rt.texture;
 win.color.set('#fff');
 Object.assign(win, { vertexColors: false, sheen: 0, clearcoat: 0, userData: {} }); /* tint and rock are in the map; sheen and coat would whiten the rock, sss (userData) would turn it blue next to the chunks */
}

export function tracerOff(scene) {
 tiles.forEach(t => scene.remove(t.mesh));
 treesOff(scene);
 rocksPTOff(scene);
 held.splice(0).forEach(([o, m, w]) => o.material === w && (o.material = m));
}

export function tracerOn(scene, cam, R) {
 tracerOff(scene);
 if (!MF.M || !macro.S) return;
 const p = cam.position, k = [macro.ver, !!macro.hz, macro.world.wx, macro.world.wz, ...[p.x, p.y, p.z].map(v => Math.round(v / 50))].join();
 if (k !== key) {
  build(R, cam);
  key = k;
 }
 tiles.forEach(t => scene.add(t.mesh));
 macro.ptTrees = treesOn(scene, cam); /* count, for checks */
 macro.ptRocks = rocksPT(scene, cam);
 /* the window ground wears the near map while the camera is close enough for the map to hold all of it */
 if (Math.max(Math.abs(p.x), Math.abs(p.z)) > NEAR / 2 - 450) return;
 scene.traverse(o => {
  if (!Array.isArray(o.material) || !o.material.includes(snowMat)) return;
  const w = o.material.map(m => (m === snowMat ? win : m));
  held.push([o, o.material, w]);
  o.material = w;
 });
}
