/*
 * sinks/townPrints.js - boot prints in the snow of a town layer. Two instanced meshes of one flat print quad (a soft sole with a pushed-up rim, alpha-tested, lit by the scene):
 *  generated: the seeded trails of lib/townTrails.js (town.trails), static, one draw call;
 *  live: a ring buffer (townLife.json trails.live.cap, 400) the walker fills in walk mode: livePrint(group, x, y, z) stamps every `stride` metres of travel, the oldest print is overwritten.
 * livePrint writes the instance matrix in place (no allocation per frame; a stamp is a handful of float writes plus one buffer upload).
 * Layer-local x/z; y = ground + the lift for the surface (townLife.json trails.lift).
 */
import * as THREE from 'three';
import { snowMat } from '../../snowmat.js';
import LIFE from '../../lib/townLife.json' with { type: 'json' };

const T = LIFE.trails;
let TEX = null;
let GEO = null;
let MAT = null;
let BAND = null;
const W = 64;
const H = 128;
/* separable box blur, `r` px, two passes (a soft bell); in place on a W x H field */
function blur(f, r) {
 const t = new Float32Array(f.length);
 for (let pass = 0; pass < 2; pass++) {
  for (let y = 0; y < H; y++)
   for (let x = 0; x < W; x++) {
    let a = 0;
    for (let k = -r; k <= r; k++) a += f[y * W + Math.min(W - 1, Math.max(0, x + k))];
    t[y * W + x] = a / (2 * r + 1);
   }
  for (let y = 0; y < H; y++)
   for (let x = 0; x < W; x++) {
    let a = 0;
    for (let k = -r; k <= r; k++) a += t[Math.min(H - 1, Math.max(0, y + k)) * W + x];
    f[y * W + x] = a / (2 * r + 1);
   }
 }
}
/* a sole as a 0..1 field: heel and ball full, the arch lighter (a heel / toe darker than the arch), k grows the outline for the pushed-up rim */
function soleField(k) {
 const c = document.createElement('canvas');
 c.width = W;
 c.height = H;
 const g = c.getContext('2d');
 g.fillStyle = '#000';
 g.fillRect(0, 0, W, H);
 const part = (cx, cy, rx, ry, v) => {
  g.fillStyle = `rgb(${v},${v},${v})`;
  g.beginPath();
  g.ellipse(W / 2 + cx, H * cy, W * rx * k, H * ry * k, 0, 0, 6.2832);
  g.fill();
 };
 const arch = Math.round(255 * T.look.arch);
 g.fillStyle = `rgb(${arch},${arch},${arch})`;
 const S = T.look.sole;
 g.fillRect(W / 2 - W * S.waist * k, H * 0.4, W * 2 * S.waist * k, H * 0.3);
 part(0, S.heel[0], S.heel[1], S.heel[2], 255);
 part(0, S.ball[0], S.ball[1], S.ball[2], 255);
 const d = g.getImageData(0, 0, W, H).data;
 const f = new Float32Array(W * H);
 for (let i = 0; i < f.length; i++) f[i] = d[i * 4] / 255;
 return f;
}
/* the baked print: one dent in packed snow. A heightfield (dent minus a lifted rim) gives a tangent-space normal map, so the dent walls shade with the real sun and sky;
   colour = rim (snow) -> dent (compressed, blue) with an ambient-occlusion darkening toward the centre; roughness is lower inside (packed snow). Alpha = the soft outline */
function bake() {
 const L = T.look;
 const s = soleField(1);
 blur(s, L.blur);
 const r = soleField(1 + L.rimW);
 blur(r, L.blur + 1);
 const mk = () => {
  const c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  return c;
 };
 const cc = mk();
 const cn = mk();
 const cr = mk();
 const gc = cc.getContext('2d');
 const gn = cn.getContext('2d');
 const gr = cr.getContext('2d');
 const ic = gc.createImageData(W, H);
 const inn = gn.createImageData(W, H);
 const ir = gr.createImageData(W, H);
 const h = new Float32Array(W * H);
 for (let i = 0; i < h.length; i++) h[i] = -s[i] + L.rimH * Math.max(0, r[i] - s[i]);
 const hh = (x, y) => h[Math.min(H - 1, Math.max(0, y)) * W + Math.min(W - 1, Math.max(0, x))];
 for (let y = 0; y < H; y++)
  for (let x = 0; x < W; x++) {
   const i = y * W + x;
   const o = i * 4;
   const d = s[i];
   const ao = 1 - L.ao * d * d;
   for (let q = 0; q < 3; q++) ic.data[o + q] = Math.round(255 * (L.rim[q] + (L.dent[q] - L.rim[q]) * d) * ao);
   ic.data[o + 3] = Math.round(255 * Math.min(1, r[i] * L.alpha * 1.8));
   /* canvas rows run down, v runs up: the green (v) slope flips */
   const nx = -(hh(x + 1, y) - hh(x - 1, y)) * L.normal;
   const ny = (hh(x, y + 1) - hh(x, y - 1)) * L.normal;
   const nl = Math.hypot(nx, ny, 1);
   inn.data[o] = Math.round(255 * (0.5 + (0.5 * nx) / nl));
   inn.data[o + 1] = Math.round(255 * (0.5 + (0.5 * ny) / nl));
   inn.data[o + 2] = Math.round(255 * (0.5 + 0.5 / nl));
   inn.data[o + 3] = 255;
   const ro = Math.round(255 * (L.rough[0] + (L.rough[1] - L.rough[0]) * d));
   ir.data[o] = ir.data[o + 1] = ir.data[o + 2] = ro;
   ir.data[o + 3] = 255;
  }
 gc.putImageData(ic, 0, 0);
 gn.putImageData(inn, 0, 0);
 gr.putImageData(ir, 0, 0);
 const tex = (c, srgb) => {
  const t = new THREE.CanvasTexture(c);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
 };
 TEX = { map: tex(cc, true), normalMap: tex(cn, false), roughnessMap: tex(cr, false) };
 return TEX;
}
/* the trodden band under a trail: a soft grey strip, faded across its width and at both ends */
function bandTex() {
 const c = document.createElement('canvas');
 c.width = 16;
 c.height = 64;
 const g = c.getContext('2d');
 const d = g.createImageData(16, 64);
 const B = T.band;
 for (let y = 0; y < 64; y++)
  for (let x = 0; x < 16; x++) {
   const u = Math.abs((x + 0.5) / 8 - 1);
   const v = Math.abs((y + 0.5) / 32 - 1);
   const a = Math.min(1, (1 - u) * 2.2) * Math.min(1, (1 - v) * 4);
   const o = (y * 16 + x) * 4;
   d.data[o] = Math.round(B.color[0] * 255);
   d.data[o + 1] = Math.round(B.color[1] * 255);
   d.data[o + 2] = Math.round(B.color[2] * 255);
   d.data[o + 3] = Math.round(255 * B.alpha * a * a);
  }
 g.putImageData(d, 0, 0);
 const t = new THREE.CanvasTexture(c);
 t.colorSpace = THREE.SRGBColorSpace;
 return t;
}
const geo = () => (GEO ??= new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2));
/* the sole's toe is at the top of the texture = -z on the flat plane; the print's yaw is added to PI in setMat */
/* Snow, not a plain standard material: Live lights the ground snow through snowMat's sss emissive and sparkle nodes, so a MeshStandardMaterial decal with the same albedo read near black.
   The clone (snowmat.js) keeps that look; our maps replace the snow's; the colour maps are ratios of the snow (rim 1 = the snow itself); snowW gives it Live's prop glint (main.js lqMats) */
const snowDecal = maps => {
 const m = snowMat.clone();
 Object.assign(m, { vertexColors: false, map: null, normalMap: null, clearcoat: 0, clearcoatMap: null, clearcoatRoughnessMap: null, clearcoatNormalMap: null, roughness: 1, alphaTest: 0.02, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4, ...maps });
 m.alphaHash = true;
 m.userData.snowW = true;
 return m;
};
const mat = () => {
 if (MAT) return MAT;
 const t = TEX ?? bake();
 return (MAT = snowDecal({ map: t.map, normalMap: t.normalMap, roughnessMap: t.roughnessMap }));
};
const bandMat = () => (BAND ??= snowDecal({ map: bandTex(), polygonOffsetFactor: -3, polygonOffsetUnits: -3 }));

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
const inst = (n, mt = mat()) => {
 const m = new THREE.InstancedMesh(geo(), mt, Math.max(1, n));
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
 if (st.bands) {
  group.remove(st.bands);
  st.bands.dispose();
  st.bands = null;
 }
 const bd = T.band.on ? trails?.bands ?? [] : [];
 if (bd.length) {
  const bm = inst(bd.length, bandMat());
  /* [x, z, yaw, len, kind]: width T.band.width, one lift step under the prints */
  bd.forEach(([x, z, yaw, l, k], i) => setMat(bm.instanceMatrix.array, i, x, ground(x, z) + (k === 2 ? T.lift.modern : k === 1 ? T.lift.old : T.lift.ground) - T.band.below, z, yaw + Math.PI, T.band.width, l));
  bm.count = bd.length;
  bm.instanceMatrix.needsUpdate = true;
  bm.name = 'townPrintBands';
  group.add(bm);
  st.bands = bm;
 }
 if (!p.length) return st;
 const m = inst(p.length);
 const a = m.instanceMatrix.array;
 p.forEach(([x, z, yaw, sd, l, w, k], i) => setMat(a, i, x, ground(x, z) + (k === 2 ? T.lift.modern : k === 1 ? T.lift.old : T.lift.ground), z, yaw, w, l));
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
 setMat(m.instanceMatrix.array, st.head, px, y + (kind === 2 ? T.lift.modern : kind === 1 ? T.lift.old : T.lift.ground), pz, yaw + st.side * 0.07, T.width, T.shoe);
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
 for (const m of [st.gen, st.live, st.bands]) {
  if (!m) continue;
  group.remove(m);
  m.dispose();
 }
 group.userData.prints = null;
}
