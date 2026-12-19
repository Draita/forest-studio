/*
 * sinks/townPrints.js - boot prints in the snow of a town layer. Two instanced meshes of one flat print quad (a soft sole with a pushed-up rim, alpha-tested, lit by the scene):
 *  generated: the seeded trails of lib/townTrails.js (town.trails), static, one draw call;
 *  live: a ring buffer (townLife.json trails.live.cap, 400) the walker fills in walk mode: livePrint(group, x, y, z) stamps every `stride` metres of travel, the oldest print is overwritten.
 * livePrint writes the instance matrix in place (no allocation per frame; a stamp is a handful of float writes plus one buffer upload).
 * Layer-local x/z; y = ground + the lift for the surface (townLife.json trails.lift).
 */
import * as THREE from 'three';
import LIFE from '../../lib/townLife.json' with { type: 'json' };

const T = LIFE.trails;
let TEX = null;
let GEO = null;
let MAT = null;
const sole = () => {
 if (TEX) return TEX;
 const W = 64;
 const H = 128;
 const c = document.createElement('canvas');
 c.width = W;
 c.height = H;
 const g = c.getContext('2d');
 const [r0, r1, r2] = T.look.rim.map(v => Math.round(v * 255));
 const [d0, d1, d2] = T.look.dent.map(v => Math.round(v * 255));
 /* pushed-up rim (light) around a darker dent: a heel and a wider ball joined by a narrow waist, drawn as two ovals and a bridge */
 const shape = (k, f) => {
  g.beginPath();
  g.ellipse(W / 2, H * 0.74, W * 0.3 * k, H * 0.17 * k, 0, 0, 6.2832);
  g.ellipse(W / 2, H * 0.3, W * 0.4 * k, H * 0.26 * k, 0, 0, 6.2832);
  g.rect(W / 2 - W * 0.2 * k, H * 0.4, W * 0.4 * k, H * 0.3);
  g.fillStyle = f;
  g.fill();
 };
 g.clearRect(0, 0, W, H);
 shape(1, `rgba(${r0},${r1},${r2},${T.look.alpha * 0.9})`);
 shape(1 - T.look.rimW, `rgba(${d0},${d1},${d2},${T.look.alpha})`);
 TEX = new THREE.CanvasTexture(c);
 TEX.colorSpace = THREE.SRGBColorSpace;
 TEX.anisotropy = 4;
 return TEX;
};
const geo = () => (GEO ??= new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2));
/* sole texture: toe at +v. PlaneGeometry rotated flat has its v axis along -z, so the toe points to -z; the print's yaw is added to PI in setMat below */
const mat = () =>
 (MAT ??= new THREE.MeshStandardMaterial({ map: sole(), transparent: false, alphaTest: 0.35, roughness: 0.95, metalness: 0, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 }));

/* column-major instance matrix of a flat print: scale (w, 1, l), yaw about y, translation (x, y, z) */
function setMat(a, i, x, y, z, yaw, w, l) {
 const c = Math.cos(yaw + Math.PI);
 const s = Math.sin(yaw + Math.PI);
 const o = i * 16;
 a[o] = w * c;
 a[o + 1] = 0;
 a[o + 2] = -w * s;
 a[o + 3] = 0;
 a[o + 4] = 0;
 a[o + 5] = 1;
 a[o + 6] = 0;
 a[o + 7] = 0;
 a[o + 8] = l * s;
 a[o + 9] = 0;
 a[o + 10] = l * c;
 a[o + 11] = 0;
 a[o + 12] = x;
 a[o + 13] = y;
 a[o + 14] = z;
 a[o + 15] = 1;
}
const inst = n => {
 const m = new THREE.InstancedMesh(geo(), mat(), Math.max(1, n));
 m.frustumCulled = false;
 m.castShadow = false;
 m.receiveShadow = true;
 m.count = 0;
 return m;
};

/* the generated trails: trails = { p: [[x, z, yaw, side, len, wid, kind]..] }; ground(x, z) -> local y. Replaces this layer's earlier mesh. Prints on a modern sidewalk (kind 2) sit on the kerb height */
export function applyPrints(group, trails, ground) {
 const st = (group.userData.prints ??= { gen: null, live: null, last: null });
 if (st.gen) {
  group.remove(st.gen);
  st.gen.dispose();
  st.gen = null;
 }
 const p = trails?.p ?? [];
 if (!p.length) return st;
 const m = inst(p.length);
 const a = m.instanceMatrix.array;
 p.forEach(([x, z, yaw, sd, l, w, k], i) => setMat(a, i, x, ground(x, z) + (k === 2 ? T.lift.modern : k === 1 ? T.lift.old : T.lift.ground), z, yaw, sd * w, l));
 m.count = p.length;
 m.instanceMatrix.needsUpdate = true;
 m.name = 'townPrints';
 group.add(m);
 st.gen = m;
 return st;
}

/* the walker's ring buffer: created on first use, at most one per layer. Returns the state */
export function livePrints(group) {
 const st = (group.userData.prints ??= { gen: null, live: null, last: null });
 if (!st.live) {
  const m = inst(T.live.cap);
  m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  m.name = 'townLivePrints';
  group.add(m);
  st.live = m;
  st.head = 0;
  st.side = 1;
  st.lx = 1e9;
  st.lz = 1e9;
  st.run = 0;
 }
 return st;
}

/* cheap per-frame gate (no allocation): true once the walker is `stride` m from the last print and inside the town (radius R + radiusPad) */
export function liveDue(group, x, z, R) {
 const st = livePrints(group);
 return x * x + z * z < (R + T.live.radiusPad) ** 2 && (x - st.lx) ** 2 + (z - st.lz) ** 2 >= T.live.stride ** 2;
}

/* call every frame the walker moves, with layer-local x/z and the surface lift kind (0 ground, 1 old street, 2 modern sidewalk), ground y local. Allocation-free: numbers only.
   A first call, or a jump over maxStep metres (teleport, new scene), restarts the trail instead of drawing a stride across the gap */
export function livePrint(group, x, z, y, kind) {
 const st = livePrints(group);
 const dx = x - st.lx;
 const dz = z - st.lz;
 const d = Math.hypot(dx, dz);
 if (d < T.live.stride) return false;
 if (d > T.live.maxStep) {
  st.lx = x;
  st.lz = z;
  return false;
 }
 const yaw = Math.atan2(dx, dz);
 st.side = -st.side;
 const px = x - (dz / d) * st.side * T.side;
 const pz = z + (dx / d) * st.side * T.side;
 const m = st.live;
 setMat(m.instanceMatrix.array, st.head, px, y + (kind === 2 ? T.lift.modern : kind === 1 ? T.lift.old : T.lift.ground), pz, yaw + st.side * 0.07, st.side * T.width, T.shoe);
 st.head = (st.head + 1) % T.live.cap;
 if (m.count < T.live.cap) m.count++;
 m.instanceMatrix.needsUpdate = true;
 st.lx = x;
 st.lz = z;
 return true;
}

export function clearPrints(group) {
 const st = group.userData.prints;
 if (!st) return;
 for (const m of [st.gen, st.live]) {
  if (!m) continue;
  group.remove(m);
  m.dispose();
 }
 group.userData.prints = null;
}
