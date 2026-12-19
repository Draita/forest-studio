// Macro forest (plan 4b-4c): mid-tier impostors outside the window, streamed per 312 m chunk from workers, one instanced draw per tree shape, drawn as shader silhouettes.
// Pure logic lives in forestCore.js (tested by tools/graph/macro-forest-check.mjs); this file is the three.js and worker side.
// Main-thread work per frame is capped at BUDGET_MS: result intake, then the culling plan (a diff against the active set).
import * as THREE from 'three/webgpu';
import { attribute, uv, vec2, vec3, vec4, float, fract, sin, mix, smoothstep, cameraPosition, cameraViewMatrix, positionLocal, positionWorld, atan, clamp } from 'three/tsl';
import FW from './forestWorker.js?worker&inline';
import { macro, onMacro } from './world.js';
import { S as AS } from '../state.js';
import { REAL } from '../gen/trees.js';
import { SP, SPECIES } from '../gen/forest.js';
import { plain } from './height.js';
import { NS, keyOf, order, plan, LRU, Streamer, freezeWindowTrees as freeze } from './forestCore.js';

const CAP = 48000, // instances per shape buffer (16 B each)
 BUDGET_MS = 4;
const worldOf = () => ({ ...macro.world, windDir: ((AS.wind?.dir ?? 0) * Math.PI) / 180 });
// the GUI's "Generate world": objs in, objs out (unedited frozen layers replaced, everything else kept). The app applies the list.
export const freezeWindowTrees = (objs = [], cap = 6000) => freeze(worldOf(), macro.S, objs, cap);

const bufs = [], /* shape s's instance buffer, 768 KB, made on first use: the 17 of them (13 MB) were allocated at boot, also when the 10 km world is never turned on */
 buf = s => (bufs[s] ??= new Float32Array(CAP * 4)),
 shapes = [], // shape s's mesh, made when its first instances arrive
 dirty = new Set(),
 lru = new LRU(512),
 ST = { gen: 0, scene: null, R: null, workers: [], inflight: new Map(), q: [], qAt: -1e9, done: [], ms: 0, last: { x: 1e9, z: 1e9 }, snags: 0 };
const sm = new Streamer(CAP, {
 write: (s, o, a) => (buf(s).set(a, o * 4), dirty.add(s)),
 clear: (s, o, n) => (buf(s).fill(0, o * 4, (o + n) * 4), dirty.add(s))
});

// ---- far trees: one camera-facing quad per instance, the silhouette is drawn in the fragment shader (no bakes, no grown shapes).
// shape s = species * 3 + 0..2, 15 / 16 snags. Quad height = scale x the species' real height, width 0.6 x height.
const HT = s => REAL[SP[SPECIES[s < 15 ? (s / 3) | 0 : s - 15]].preset] ?? 12;
const nz = x => fract(sin(x.mul(12.9898)).mul(43758.5453));
const FIG = [[0.045, 0.065, 0.05], [0.3, 0.26, 0.22], [0.27, 0.2, 0.22], [0.12, 0.1, 0.09]]; // spruce, broadleaf, birch, snag (dark, as the window trees)
// kind: 0 conifer, 1 broadleaf, 2 birch, 3 snag. Returns the material: the mask is the alphaTest, the colour comes from the silhouette
function makeMat(kind) {
 const w = attribute('inst', 'vec4').w,
  r = nz(w.mod(512)), // per-instance seed from the yaw bits
  r2 = nz(w.div(512).floor()),
  x = uv().x.sub(0.5),
  v = uv().y,
  ax = x.abs(),
  rag = nz(v.mul(22).floor().add(r.mul(50))).sub(0.5),
  px = nz(x.mul(61).floor().add(v.mul(97).floor().mul(57.3)).add(r.mul(40))), // per-cell noise for dither and twigs
  dist = positionWorld.sub(cameraPosition).length();
 let m,
  inner = float(1), // 0 at the silhouette edge, 1 deeper than ~15 % in
  snow = float(0),
  tr = float(0); // trunk
 if (kind === 0) {
  const N = r.mul(4).floor().add(5), // 5-8 drooping tiers
   f = fract(v.add(ax.mul(0.14)).mul(N)),
   hw = float(0.46).mul(float(1).sub(v)).mul(float(0.55).add(float(0.45).mul(float(1).sub(f)))).mul(rag.mul(0.2).add(1));
  m = ax.lessThan(hw).and(v.greaterThan(0.04)).or(ax.lessThan(0.012).and(v.lessThan(0.1)));
  inner = smoothstep(0, 0.15, hw.sub(ax).div(hw.max(0.02)));
  /* patches on the upper face of each tier, inside the silhouette only */
  snow = smoothstep(0.5, 0.75, f).mul(smoothstep(0.3, 0.7, px.add(r2.mul(0.3)))).mul(smoothstep(0.1, 0.3, v)).mul(inner).mul(0.75);
 } else if (kind === 3) {
  m = ax.lessThan(float(0.02).mul(float(1).sub(v.mul(0.5)))).and(v.lessThan(float(0.8).add(r.mul(0.15))));
 } else {
  const R = kind === 1 ? vec2(0.46, 0.3) : vec2(0.28, 0.33),
   e = vec2(x, v.sub(kind === 1 ? 0.68 : 0.66)).div(R),
   edge = e.length().mul(rag.mul(0.25).add(1)),
   tk = ax.lessThan(float(0.016).mul(float(1).sub(v))).and(v.lessThan(0.5));
  inner = smoothstep(1, 0.8, edge);
  tr = tk.select(1, 0);
  /* leafless crown: dithered twig mass, sparser toward the rim, sky shows through */
  m = edge.lessThan(1).and(px.greaterThan(float(0.3).add(edge.mul(0.35)))).or(tk);
 }
 m = m.and(dist.greaterThan(px.mul(150).add(150))); // dithered fade-in 150-300 m
 const base = vec3(...FIG[kind]).mul(r.mul(0.4).add(0.8)).mul(vec3(r2.mul(0.2).add(0.9), 1, float(1.1).sub(r2.mul(0.2)))),
  c0 = tr.greaterThan(0.5).select(vec3(...(kind === 2 ? [0.62, 0.6, 0.56] : [0.1, 0.08, 0.07])), base),
  side = r2.greaterThan(0.5).select(1, -1),
  lit = smoothstep(-0.4, 0.4, x.mul(side)).mul(0.3).add(0.7), // fixed left-right gradient, side keyed per instance
  vert = smoothstep(0, 0.7, v).mul(0.4).add(0.6),
  c = c0.mul(lit).mul(vert).mul(inner.mul(0.5).add(0.5)), // darkest at the rim
  mat = new THREE.MeshStandardNodeMaterial({ roughness: 0.9, metalness: 0, side: THREE.DoubleSide });
 mat.colorNode = mix(c, vec3(0.8, 0.84, 0.9), snow);
 mat.opacityNode = m.select(1, 0);
 mat.alphaTest = 0.5; /* three r187 node materials ignore alphaHash */
 mat.normalNode = cameraViewMatrix.mul(vec4(0, 1, 0, 0)).xyz; /* fixed up-facing normal: sun and sky from above */
 return mat;
}
const quad = new THREE.PlaneGeometry(1, 1).translate(0, 0.5, 0),
 mats = [0, 1, 2, 3].map(makeMat);
function makeMesh(s) {
 const inst = attribute('inst', 'vec4'),
  w = inst.w,
  k = w.div(512).floor().div(600).mul(HT(s)), // height in m
  d = cameraPosition.sub(inst.xyz),
  right = vec3(d.z, 0, d.x.negate()).normalize(),
  hd = vec2(d.x, d.z).length().max(0.01),
  tilt = clamp(atan(d.y, hd).mul(0.5), 0, 0.6), // top leans away from a high camera, pivot at the base
  away = vec3(d.x.negate(), 0, d.z.negate()).div(hd),
  asp = nz(w.mod(512)).mul(0.4).add(0.8), // width / height ratio per instance
  y = positionLocal.y,
  lean = nz(w.div(512).floor()).sub(0.5).mul(0.16).mul(y), // the top leans up to 8 % of the height
  mat = mats[s > 14 ? 3 : { 0: 0, 3: 2 }[(s / 3) | 0] ?? 1].clone();
 mat.positionNode = inst.xyz.add(right.mul(positionLocal.x.mul(asp).mul(0.6).add(lean).mul(k))).add(away.mul(y.mul(tilt.sin()).mul(k))).add(vec3(0, y.mul(tilt.cos()).mul(k), 0));
 mat.name = 'macroTrees';
 const g = new THREE.InstancedBufferGeometry(),
  a = new THREE.InstancedBufferAttribute(buf(s), 4).setUsage(THREE.DynamicDrawUsage);
 for (const n of ['position', 'uv', 'normal']) g.setAttribute(n, quad.attributes[n]);
 g.setIndex(quad.index);
 g.setAttribute('inst', a);
 g.instanceCount = 0;
 const m = new THREE.Mesh(g, mat);
 m.frustumCulled = false; // culling is per chunk, on the CPU
 m.userData.noTrace = true; // raster only: the path tracer never sees macro trees
 m.name = 'macro-trees-' + s;
 ST.scene.add(m);
 return (shapes[s] = m);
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
 if (!S || !macro.world?.on) {
  /* world off: the workers (each holds a sampler over the grid) go; the next publish starts new ones */
  ST.workers.forEach(w => w.terminate());
  ST.workers = [];
  return;
 }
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
 /* noCull: no frustum culling (every pane draws the same instances, e.g. several views at once) */
 update(camera, noCull = false) {
  if (!ST.on || !macro.S) {
   this.flush();
   return false;
  }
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
  // 4 culling plan -> slot diff -> GPU
  camera.updateMatrixWorld();
  fr.setFromProjectionMatrix(pm.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse), ST.R.coordinateSystem);
  const planes = noCull ? null : fr.planes.map(p => [p.normal.x, p.normal.y, p.normal.z, p.constant]);
  const sy = sm.sync(plan(lru.values(), cp, planes));
  busy ||= sy.written + sy.freed > 0 || sy.compacted;
  busy ||= dirty.size > 0;
  this.flush();
  this.ms = performance.now() - t0;
  return busy || ST.inflight.size > 0 || ST.q.length > 0;
 },
 flush() {
  if (!ST.scene) return;
  for (const s of dirty) {
   const h = shapes[s] ?? makeMesh(s);
   h.geometry.attributes.inst.needsUpdate = true;
   h.geometry.instanceCount = sm.slots[s].end;
   h.visible = !ST.tracing && sm.slots[s].end > 0;
  }
  dirty.clear();
 },
 /* the path tracer walks the scene: impostors stay out of its BVH (hidden while it builds) */
 trace(on) {
  ST.tracing = on;
  shapes.forEach((h, s) => (h.visible = !on && sm.slots[s].end > 0));
 }
};
