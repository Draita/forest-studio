// Macro forest (plan 4b-4c): mid-tier impostors outside the window, streamed per 312 m chunk from workers, one instanced draw per tree shape.
// Pure logic lives in forestCore.js (tested by tools/graph/macro-forest-check.mjs); this file is the three.js, worker and shape-growing side.
// Main-thread work per frame is capped at BUDGET_MS: result intake, one shape-growing / bake step, then the culling plan (a diff against the active set).
import * as THREE from 'three/webgpu';
import { attribute, vec3, vec4, cameraPosition, cameraViewMatrix, positionLocal, sin, cos, atan } from 'three/tsl';
import FW from './forestWorker.js?worker&inline';
import { macro, onMacro } from './world.js';
import { S as AS } from '../state.js';
import { impostor, impMat, IMPN } from '../gen/impostor.js';
import { REAL, treeGeo, needleTex, frostTex } from '../gen/trees.js';
import { twigTex } from '../gen/barktex.js';
import { groupShape, treeNeed } from '../graph/sinks/groupGeo.js';
import { kindOf } from '../graph/lib/treeGroups.js';
import { SP, SPECIES } from '../gen/forest.js';
import { plain } from './height.js';
import { NS, keyOf, order, plan, LRU, Streamer, freezeWindowTrees as freeze } from './forestCore.js';

const CAP = 48000, // instances per shape buffer (16 B each)
 BUDGET_MS = 4,
 TAU = Math.PI * 2;
const worldOf = () => ({ ...macro.world, windDir: ((AS.wind?.dir ?? 0) * Math.PI) / 180 });
// the GUI's "Generate world": objs in, objs out (unedited frozen layers replaced, everything else kept). The app applies the list.
export const freezeWindowTrees = (objs = [], cap = 6000) => freeze(worldOf(), macro.S, objs, cap);

const bufs = [...Array(NS)].map(() => new Float32Array(CAP * 4)),
 shapes = [...Array(NS)].map(() => ({ st: 'new' })), // st: new -> growing -> baking -> ready | bad
 dirty = new Set(),
 lru = new LRU(512),
 ST = { gen: 0, scene: null, R: null, workers: [], inflight: new Map(), q: [], qAt: -1e9, done: [], ms: 0, last: { x: 1e9, z: 1e9 }, snags: 0 };
const sm = new Streamer(CAP, {
 write: (s, o, a) => (bufs[s].set(a, o * 4), dirty.add(s)),
 clear: (s, o, n) => (bufs[s].fill(0, o * 4, (o + n) * 4), dirty.add(s))
});

// ---- shapes: shape s = species * 3 + 0..2, 15 / 16 snags. Same preset, seed and params as the window layers (freezeWindowTrees), so a cached grown shape is reused.
const pOf = (sp, seed) => ({ preset: SP[SPECIES[sp]].preset, count: 1, width: 0, depth: 0, seed, scale: 1, vary: 0.25, lean: 5, twigs: 1.3, branches: 1, snow: SPECIES[sp] === 'spruce' ? 0.6 : 0.5, well: 0.6, bark: '#4b4640', leaves: SPECIES[sp] === 'spruce', leaf: '#56604a' });
const seedOf = sp => 1 + ((macro.world.seed * 7 + sp * 131) % 9000);
const host = { needleTex, frostTex, twigTex };
function shapeParts(s) {
 let g, hn;
 if (s < 15) {
  const sp = (s / 3) | 0,
   p = pOf(sp, seedOf(sp)),
   sd = p.seed + (s % 3) * 17;
  if (kindOf(p)) {
   const w = treeNeed(p, sd, 0);
   if (w) return (shapes[s].st = 'growing'), w.then(() => (shapes[s].st = 'new'), () => (shapes[s].st = 'bad')), null;
  }
  g = (kindOf(p) && groupShape(p, sd, 0, null, host)) || treeGeo(p.preset, sd, p.twigs, p.snow, null, 0, 0, undefined, 1);
  hn = REAL[p.preset] ?? 12;
 } else {
  const sp = s === 15 ? 0 : 1,
   p = pOf(sp, seedOf(sp)); // snags: bare, snapped top (legacy treeGeo, twigs < 0), 0 / 1 as the window's 100 / 101
  g = treeGeo(p.preset, p.seed + (3 + s - 15) * 17, -1.3, p.snow, null, 0, 0, undefined, 1);
  hn = 0;
 }
 if (!g?.b) return (shapes[s].st = 'bad'), null;
 g.b.boundingBox ?? g.b.computeBoundingBox();
 const bark = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95 }),
  fol = f => new THREE.MeshStandardMaterial({ map: g.map, alphaTest: 0.5, side: THREE.DoubleSide, roughness: 0.85, vertexColors: !!f.attributes.color }),
  f = g.t || g.l,
  parts = [[g.b, bark], f?.attributes.position.count && [f, fol(f)], g.s?.attributes.position.count && [g.s, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9 })]].filter(Boolean);
 shapes[s].HN = hn ? hn / g.b.boundingBox.max.y : 1;
 return parts;
}
// the shape's instanced draw: yaw and scale come from inst.w, the view index (1 of IMPN) from the camera direction, here in the shader (impostor.js bill() does the same on the CPU)
function makeMesh(s, I) {
 const inst = attribute('inst', 'vec4'),
  w = inst.w,
  yaw = w.mod(512).mul(TAU / 512),
  sc = w.div(512).floor().div(600).mul(shapes[s].HN),
  d = cameraPosition.sub(inst.xyz),
  step = TAU / IMPN,
  k = atan(d.x, d.z).sub(yaw).div(step).add(0.5).floor().mod(IMPN),
  th = yaw.add(k.mul(step)),
  Z = cameraViewMatrix.mul(vec4(sin(th), 0, cos(th), 0)).xyz.normalize(),
  mat = impMat(I.tex[0], I.tex[1], I.dim[0], I.dim[1], k, Z);
 mat.positionNode = vec3(positionLocal.x.mul(cos(th)), positionLocal.y, positionLocal.x.mul(sin(th)).negate()).mul(sc).add(inst.xyz);
 mat.name = 'macroImpostor';
 mat.alphaHash = false; /* three r187 node materials have no alphaHash: without a cut the quads draw opaque */
 mat.alphaTest = 0.5;
 const g = new THREE.InstancedBufferGeometry(),
  a = new THREE.InstancedBufferAttribute(bufs[s], 4).setUsage(THREE.DynamicDrawUsage);
 for (const n of ['position', 'uv', 'normal']) g.setAttribute(n, I.geo.attributes[n]);
 g.setIndex(I.geo.index);
 g.setAttribute('inst', a);
 g.instanceCount = sm.slots[s].end;
 const m = new THREE.Mesh(g, mat);
 m.frustumCulled = false; // culling is per chunk, on the CPU
 m.userData.noTrace = true; // raster only: the path tracer never sees macro impostors
 m.name = 'macro-trees-' + s;
 ST.scene.add(m);
 return (shapes[s].mesh = m);
}
// one growing / baking step per frame: the most used shape that is not ready yet. Bake through impostor.js's budget, then drop the grown geometry (the atlas stays: I.keep).
function shapeStep() {
 if (shapes.some(h => h.st === 'growing' || h.st === 'baking')) return;
 const use = new Float64Array(NS);
 for (const r of lru.values()) for (let s = 0; s < NS; s++) use[s] += r.counts[s];
 const s = [...use.keys()].filter(s => use[s] && shapes[s].st === 'new').sort((a, b) => use[b] - use[a])[0];
 if (s === undefined) return;
 const parts = shapeParts(s);
 if (!parts) return;
 shapes[s].parts = parts;
 shapes[s].imp = impostor(parts);
 shapes[s].st = 'baking';
}
function bakeStep() {
 if (ST.tracing) return; /* a mesh made now would join the scene the tracer is reading */
 shapes.forEach((h, s) => {
  if (h.st !== 'baking') return;
  const I = h.imp.get(ST.R);
  if (!I) return;
  I.keep = true;
  h.parts.forEach(([g, m]) => (g.dispose(), m.dispose()));
  h.parts = h.imp = null;
  makeMesh(s, I);
  h.st = 'ready';
  dirty.add(s);
 });
}

// ---- streaming
function reset() {
 ST.on = false;
 ST.gen++;
 ST.inflight.clear();
 ST.q = [];
 ST.qAt = -1e9;
 ST.done = [];
 for (const k of [...sm.act.keys()]) sm.drop(k);
 lru.clear();
 const S = macro.S;
 if (!S || !macro.world?.on) return;
 if (!ST.workers.length) {
  /* first world publish: the workers start now, not at init */
  const n = Math.max(1, Math.min(3, (navigator.hardwareConcurrency || 4) - 2));
  ST.workers = [...Array(n)].map(() => {
   const w = new FW();
   w.onmessage = ({ data }) => (ST.done.push(data), (w.busy = false));
   return w;
  });
 }
 const m = { grid: plain(macro.grid), world: worldOf(), wx: macro.world.wx, wz: macro.world.wz, L0: S.alt(0, 0) - S.M(0, 0) };
 ST.workers.forEach(w => ((w.busy = false), w.postMessage(m)));
 ST.on = true;
}
const fr = new THREE.Frustum(),
 pm = new THREE.Matrix4(),
 dir = new THREE.Vector3();
export const macroForest = {
 ms: 0, // main-thread ms of the last update()
 init(scene, renderer) {
  ST.scene = scene;
  ST.R = renderer;
  onMacro(reset);
  reset();
 },
 update(camera) {
  if (!ST.on || !macro.S) return false;
  const t0 = performance.now(),
   cp = camera.position;
  let busy = ST.done.length > 0;
  // 1 results -> LRU
  while (ST.done.length && performance.now() - t0 < BUDGET_MS) {
   const r = ST.done.shift(),
    k = keyOf(r.ix, r.iz);
   if (ST.inflight.get(k) === r.gen) (ST.inflight.delete(k), lru.set(k, r, q => sm.act.has(q)));
  }
  // 2 requests: re-order when the camera moved 60 m, keep every worker busy
  camera.getWorldDirection(dir);
  if (Math.hypot(cp.x - ST.last.x, cp.z - ST.last.z) > 60 || ST.q.length === 0) {
   ST.last = { x: cp.x, z: cp.z };
   ST.q = order(cp.x, cp.z, dir.x, dir.z, { has: k => lru.has(k) || ST.inflight.has(k) });
  }
  for (const w of ST.workers) {
   if (w.busy || !ST.q.length) continue;
   const c = ST.q.shift();
   ST.inflight.set(keyOf(c.ix, c.iz), ST.gen);
   w.busy = true;
   w.postMessage({ ix: c.ix, iz: c.iz, gen: ST.gen });
  }
  // 3 shapes
  /* a step that took over 30 ms is paid back with skipped frames */
  if (ST.skip > 0) ST.skip--;
  else if (performance.now() - t0 < BUDGET_MS) {
   const t1 = performance.now();
   shapeStep();
   bakeStep();
   const d = performance.now() - t1;
   if (d > 30) ST.skip = Math.min(30, Math.ceil(d / 16));
  }
  busy ||= ST.inflight.size > 0 || ST.q.length > 0 || shapes.some(h => h.st === 'growing' || h.st === 'baking');
  // 4 culling plan -> slot diff -> GPU
  camera.updateMatrixWorld();
  fr.setFromProjectionMatrix(pm.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse), ST.R.coordinateSystem);
  const sy = sm.sync(plan(lru.values(), cp, fr.planes.map(p => [p.normal.x, p.normal.y, p.normal.z, p.constant])));
  busy ||= sy.written + sy.freed > 0 || sy.compacted;
  for (const s of dirty) {
   const h = shapes[s];
   if (!h.mesh) continue;
   h.mesh.geometry.attributes.inst.needsUpdate = true;
   h.mesh.geometry.instanceCount = sm.slots[s].end;
   h.mesh.visible = !ST.tracing && sm.slots[s].end > 0;
  }
  dirty.clear();
  this.ms = performance.now() - t0;
  return busy;
 },
 /* the path tracer walks the scene: impostors stay out of its BVH (hidden while it builds) */
 trace(on) {
  ST.tracing = on;
  shapes.forEach((h, s) => h.mesh && (h.mesh.visible = !on && sm.slots[s].end > 0));
 }
};
