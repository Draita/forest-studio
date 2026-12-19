/*
 * sinks/city.js - town sink. applyTown(group, town, opts) turns evaluated town data into meshes, diffing by spec.id:
 * only specs whose signature changed are rebuilt, removed ones are disposed. Streets, wall, gate towers and well/stall specials are small merged meshes.
 * Each lot spec goes through the building pipeline (specFromLot) and buildingMesh (src/gen/buildings.js); the placeholder (extruded footprint + gable/hip roof) is only the catch for a thrown error.
 * Facade clutter (gutters, downpipes, house numbers, shop signs and window glow: nodes/building/facadeProps.js) of all houses is merged into one atlas mesh and one glow mesh.
 * Also builds the 4 m grid hash of footprints, wall segments and street edges used by the walk-mode collision (townPush / townStreetAt).
 * Coordinates: group-local x/z, y = world y minus group.position.y (opts.groundY).
 */
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { buildingMesh } from '../../gen/buildings.js';
import { propMesh } from '../../gen/propmats.js';
import { streetProp, propSet } from '../../gen/streetProps.js';
import { townStrings } from '../../lib/streetLights.js';
import { wetRamp } from '../../gen/streets.js';
import { townClutter } from '../../lib/townClutter.js';
import { townPeople } from '../../lib/streetPeople.js';
import { specFromLot, LOT_ROOF, LOT_STYLE } from '../lib/buildingPipeline.js';
import { styleOf } from '../nodes/building/styles/index.js';
import { facadeProps, drawFacadeAtlas, ATLAS } from '../nodes/building/facadeProps.js';
import STRJ from '../../lib/stringLights.json' with { type: 'json' };

let warned = false;
/* roughness through the wet ramp on uv1 (trodden() wetness): puddles and wet slush go glossy for Live's SSR and the tracer */
const streetMat = () => {
 const m = (MAT.street2 ??= new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1, roughnessMap: wetRamp() }));
 m.polygonOffset = true;
 m.polygonOffsetFactor = -2;
 return m;
};
const CELL = 4;
const WALL_H = 3.6;
const WALL_T = 1.2;
const GATE_GAP = 4;
const MAT = {};
const mat = (k, c, rough = 0.9) => (MAT[k] ??= new THREE.MeshStandardMaterial({ color: c, roughness: rough }));
const WALLC = { halfTimber: '#b9a58a', plasterTown: '#c9bfb0', cottage: '#b8a690', barn: '#7d6a58', concreteBlock: '#9a9c9e', brickApartment: '#8a4b3a', curtainWall: '#5f7f8f', church: '#a9a49c', churchTower: '#a9a49c' };
const hash = s => {
 let h = 2166136261;
 for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
 return h >>> 0;
};
/* the whole spec (walls[].party, roof.overhang, floors, plinth, modules...) feeds the cache key */
const sig = s => hash(JSON.stringify(s));

/* placeholder building: walls extruded from the footprint, a prism / pyramid roof over the oriented bounding box */
function placeholder(s, gy) {
 const g = new THREE.Group();
 const fp = s.footprint;
 const shape = new THREE.Shape(fp.map(q => new THREE.Vector2(q[0], -q[1])));
 const eg = new THREE.ExtrudeGeometry(shape, { depth: s.height, bevelEnabled: false });
 eg.rotateX(-Math.PI / 2);
 const wall = new THREE.Mesh(eg, mat(s.style, WALLC[s.style] || '#c9bfb0'));
 wall.position.y = s.base - gy;
 g.add(wall);
 const rd = s.roof.ridgeDir || [1, 0];
 const l = Math.hypot(rd[0], rd[1]) || 1;
 const ux = rd[0] / l;
 const uz = rd[1] / l;
 let u0 = 1e9;
 let u1 = -1e9;
 let v0 = 1e9;
 let v1 = -1e9;
 for (const q of fp) {
  const u = q[0] * ux + q[1] * uz;
  const v = -q[0] * uz + q[1] * ux;
  u0 = Math.min(u0, u);
  u1 = Math.max(u1, u);
  v0 = Math.min(v0, v);
  v1 = Math.max(v1, v);
 }
 if (s.roof.type !== 'flat') {
  const o = s.roof.overhang || 0.3;
  u0 -= o;
  u1 += o;
  v0 -= o;
  v1 += o;
  const hw = (v1 - v0) / 2;
  const rh = Math.tan((s.roof.pitch * Math.PI) / 180) * hw;
  const y = s.base - gy + s.height;
  const P = (u, v, h) => new THREE.Vector3(u * ux - v * uz, y + h, u * uz + v * ux);
  const vm = (v0 + v1) / 2;
  const pyr = s.roof.type === 'pyramidal';
  const hip = s.roof.type === 'hip';
  const um = (u0 + u1) / 2;
  let tri;
  if (pyr) {
   const a = P(u0, v0, 0);
   const b = P(u1, v0, 0);
   const c = P(u1, v1, 0);
   const d = P(u0, v1, 0);
   const t = P(um, vm, rh * 1.6);
   tri = [a, b, t, b, c, t, c, d, t, d, a, t];
  } else {
   const r = hip ? Math.min(hw, (u1 - u0) / 2) * 0.6 : 0;
   const a = P(u0, v0, 0);
   const b = P(u1, v0, 0);
   const c = P(u1, v1, 0);
   const d = P(u0, v1, 0);
   const ra = P(u0 + r, vm, rh);
   const rb = P(u1 - r, vm, rh);
   tri = [a, b, rb, a, rb, ra, d, ra, rb, d, rb, c, a, ra, d, b, c, rb];
  }
  const rg = new THREE.BufferGeometry().setFromPoints(tri);
  rg.computeVertexNormals();
  const roof = new THREE.Mesh(rg, mat('roof', '#e4e8ec', 0.95));
  roof.material.side = THREE.DoubleSide;
  g.add(roof);
 }
 return g;
}

/* evening light on (townLight): modern facades build their lit windows as 'wlit' meshes, switched by emissiveIntensity (a mesh built later starts in this state) */
let winOn = false;

/* the real building: lot spec -> BuildingSpec on the ground under it -> buildingMesh geometry per material key, y = 0 at spec.base */
/* a mixed town's old core: lots of an old style (not era 'modern') get the old town's lit windows, clutter and snow */
const oldLook = id => styleOf(LOT_STYLE[id] || id).era !== 'modern';

function realOne(s, gy, ground, snow, mixed = false) {
 const field = { sample: (x, z) => ground(x, z) + gy };
 const spec = specFromLot(s, field);
 if (!spec) return false; /* degenerate lot: no building */
 /* mixed town: old-core houses light their windows like the pure old town (wglass1..3 carry the warm glow, switched by townLight) */
 if (mixed && oldLook(s.style)) spec.lit = true;
 const G = buildingMesh(spec, snow);
 const g = new THREE.Group();
 for (const k in G.g) {
  const glow = /^wglass[123]$/.test(k);
  const lit = k === 'wlit' || k === 'wroom' || k === 'wshop';
  const m = propMesh(G, k, (lit && winOn) || glow);
  if (lit || glow) m.userData.winLit = true;
  if (glow) {
   m.userData.winGlow = m.material.emissiveIntensity;
   m.material.emissiveIntensity = winOn ? m.userData.winGlow : 0;
  }
  m.position.y = spec.base - gy;
  g.add(m);
 }
 g.userData.props = facadeProps(spec, snow, spec.base - gy);
 g.userData.spec = spec;
 return g;
}

/* facade clutter of every house (facadeProps arrays) merged into one mesh per material: the text atlas (gutters, pipes, plaques, signs) and the shop-window glow */
const propsMats = () => {
 if (!MAT.facadeAtlas) {
  const c = document.createElement('canvas');
  c.width = c.height = ATLAS;
  drawFacadeAtlas(c.getContext('2d'));
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  MAT.facadeAtlas = new THREE.MeshStandardMaterial({ map: t, vertexColors: true, roughness: 0.7, metalness: 0.1 });
  /* shop windows: interior-mapped (oldShop.json, 'wshopold', raster only; cardMats gives the tracer the old flat glow). Plain grey pane by day (vertexColors off, the colour attribute only feeds the node) */
  MAT.facadeGlow = propMesh({ g: { wshopold: new THREE.BufferGeometry() } }, 'wshopold', true).material;
  Object.assign(MAT.facadeGlow, { vertexColors: false, roughness: 0.3 });
  MAT.facadeGlow.color.set('#000000');
 }
 return [MAT.facadeAtlas, MAT.facadeGlow];
};
function propsMesh(list) {
 const g = new THREE.Group();
 const mats = propsMats();
 ['a', 'g'].forEach((k, j) => {
  const L = list.map(p => p && p[k]).filter(A => A && A.I.length);
  if (!L.length) return;
  const P = [];
  const N = [];
  const C = [];
  const U = [];
  const I = [];
  for (const A of L) {
   const o = P.length / 3;
   P.push(...A.P);
   N.push(...A.N);
   C.push(...A.C);
   U.push(...A.U);
   for (const i of A.I) I.push(i + o);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(C, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(U, 2));
  geo.setIndex(I);
  geo.computeBoundingSphere();
  const m = new THREE.Mesh(geo, mats[j]);
  m.userData.oldShop = k === 'g';
  m.castShadow = k === 'a';
  m.receiveShadow = true;
  g.add(m);
 });
 return g;
}

function buildOne(s, gy, ground, snow, mixed) {
 let g = null;
 try {
  g = realOne(s, gy, ground, snow, mixed);
 } catch (e) {
  if (!warned) console.warn('town: buildingMesh failed, using the placeholder for', s.id, e);
  warned = true;
 }
 if (g === false) g = new THREE.Group();
 g ||= placeholder(s, gy);
 g.userData.town = s.id;
 return g;
}

/* per-building materials (propMesh makes fresh ones per mesh) are disposed; the shared mat() cache never is */
const disposeTree = o =>
 o.traverse(c => {
  c.geometry?.dispose();
  for (const m of [].concat(c.material || [])) if (!Object.values(MAT).includes(m)) m.dispose();
 });

const lin3 = c => c.map(x => x ** 2.2);
/* hash 0..1 at a lattice point, and smooth value noise over it (bilinear with smoothstep), so the snow relief is soft lumps, not per-vertex jitter */
const hz = (i, j, n) => {
 const t = Math.sin(i * 127.1 + j * 311.7 + n * 74.7) * 43758.5453;
 return t - Math.floor(t);
};
const nz = (x, z, n) => {
 const i = Math.floor(x);
 const j = Math.floor(z);
 const fx = x - i;
 const fz = z - j;
 const u = fx * fx * (3 - 2 * fx);
 const v = fz * fz * (3 - 2 * fz);
 const a = hz(i, j, n) + (hz(i + 1, j, n) - hz(i, j, n)) * u;
 const b = hz(i, j + 1, n) + (hz(i + 1, j + 1, n) - hz(i, j + 1, n)) * u;
 return a + (b - a) * v;
};
/* boot prints: one jittered oval dent per 0.6 m cell on a random subset of cells; returns depth 0..1 */
const bootPrint = (x, z) => {
 const ci = Math.floor(x / 0.6);
 const cj = Math.floor(z / 0.6);
 let d = 0;
 for (let i = ci - 1; i <= ci + 1; i++) {
  for (let j = cj - 1; j <= cj + 1; j++) {
   if (hz(i, j, 41) < 0.4) continue;
   const px = (i + 0.2 + 0.6 * hz(i, j, 43)) * 0.6;
   const pz = (j + 0.2 + 0.6 * hz(i, j, 47)) * 0.6;
   const a = hz(i, j, 53) * 3.14159;
   const dx = x - px;
   const dz = z - pz;
   const l = dx * Math.cos(a) + dz * Math.sin(a);
   const w = -dx * Math.sin(a) + dz * Math.cos(a);
   d = Math.max(d, Math.exp(-((l / 0.17) ** 2 + (w / 0.08) ** 2)) * (0.6 + 0.4 * hz(i, j, 59)));
  }
 }
 return d;
};
const smooth = (a, b, x) => {
 const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
 return t * t * (3 - 2 * t);
};
const mix3 = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
const SNOWC = [0.84, 0.87, 0.9];
const TROD = [0.56, 0.55, 0.54];
const SLUSH = [0.5, 0.47, 0.44];
/* a trodden-snow vertex: [colour, height offset, wetness] at lateral position t (-1..1) across a street of width w, or a plaza ring (heap 0..1 toward the walls) */
function trodden(x, z, heap, ctr, track) {
 const n = nz(x * 0.6, z * 0.6, 3) * 0.5 + nz(x * 0.13, z * 0.13, 5) * 0.5;
 let c = mix3(SNOWC, [0.93, 0.95, 0.97], heap);
 c = mix3(c, TROD, Math.min(1, ctr * (0.5 + 0.7 * n)) * (1 - heap));
 c = mix3(c, SLUSH, track * 0.55);
 /* dirty slush against the frontages, blue-grey shade patches; 2-3 cm lumps and boot prints on the trodden middle */
 const dirt = smooth(0.35, 0.8, heap) * smooth(0.2, 0.55, nz(x * 0.23, z * 0.23, 19));
 c = mix3(c, [0.6, 0.55, 0.5], 0.4 * dirt);
 c = mix3(c, [0.8, 0.85, 0.93], 0.2 * smooth(-0.2, 0.6, nz(x * 0.4, z * 0.4, 23)) * (1 - dirt));
 const k = 0.97 + 0.06 * nz(x * 2.1, z * 2.1, 9);
 const mic = 0.03 * (nz(x * 2.7, z * 2.7, 13) - 0.5) + 0.016 * (nz(x * 6.8, z * 6.8, 17) - 0.5);
 const bp = bootPrint(x, z) * Math.min(1, ctr * 1.6) * (1 - heap);
 const boot = bp * 0.035 + Math.max(0, nz(x * 1.1, z * 1.1, 29) - 0.6) * 0.04 * ctr * (1 - heap);
 c = mix3(c, SLUSH, 0.25 * bp);
 const slush = smooth(0.55, 0.8, nz(x * 0.17, z * 0.17, 71)) * (1 - heap) * 0.6;
 c = mix3(c, SLUSH, slush * 0.7);
 /* wet: thin puddles in the wheel tracks, melt water along the foot of the wall heap (gutter line), wet slush patches; heaped snow stays matte. Water darkens the slush */
 const foot = smooth(0, 0.12, heap) * (1 - smooth(0.2, 0.45, heap));
 const wet = Math.min(1, Math.max(track * (0.4 + 0.6 * smooth(0.35, 0.65, nz(x * 0.3, z * 0.3, 37))), foot * smooth(0.4, 0.7, nz(x * 0.15, z * 0.15, 39)), slush * 1.2, ctr * 0.5 * smooth(0.55, 0.8, nz(x * 0.4, z * 0.4, 41))) * (1 - smooth(0.3, 0.6, heap)));
 return [lin3(c).map(v => v * k * (1 - 0.45 * wet)), 0.12 * heap * (0.8 + 0.4 * n) - 0.03 * ctr * (1 - heap) - 0.03 * track - 0.015 * slush + mic - boot, wet];
}
/* ribbon along polylines draped on the ground: pts [[x,z]], width w, lift above the ground. Cross-section of 11 columns: snow heaped toward the edges (soft
   edge, no hard polygon rim), a trodden middle, two shallow wheel grooves with slush in wide streets; colours per vertex */
function ribbons(list, ground, lift) {
 const pos = [];
 const col = [];
 const w1 = [];
 const idx = [];
 const T = Array.from({ length: 25 }, (_, i) => -1 + i / 12);
 const NC = T.length;
 for (const [a, b, w] of list) {
  const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
  if (len < 0.01) continue;
  const n = Math.max(1, Math.ceil(len / 0.4));
  const nx = -(b[1] - a[1]) / len;
  const nzv = (b[0] - a[0]) / len;
  const base = pos.length / 3;
  for (let k = 0; k <= n; k++) {
   const cx = a[0] + ((b[0] - a[0]) * k) / n;
   const cz = a[1] + ((b[1] - a[1]) * k) / n;
   const wob = 0.12 * Math.sin(k * 1.7 + a[0] * 0.3);
   for (const t of T) {
    const o = (t * w) / 2;
    const x = cx + nx * o;
    const z = cz + nzv * o;
    const at = Math.abs(t);
    const heap = smooth(0.62, 1.0, at);
    const ctr = Math.exp(-((t / 0.45) ** 2));
    const track = w >= 2.6 ? Math.exp(-(((Math.abs(o + wob) - 0.8) / 0.22) ** 2)) * (1 - heap) * (0.6 + 0.4 * nz(cx * 0.2, cz * 0.2, 1)) : 0;
    const [c, dy, wt] = trodden(x, z, heap, ctr, track);
    pos.push(x, ground(x, z) + lift + dy, z);
    col.push(...c);
    w1.push(wt, 0.5);
   }
   if (k) {
    const i = base + (k - 1) * NC;
    for (let q = 0; q < NC - 1; q++) idx.push(i + q, i + q + NC, i + q + 1, i + q + 1, i + q + NC, i + q + NC + 1);
   }
  }
 }
 const g = new THREE.BufferGeometry();
 g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
 g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
 g.setAttribute('uv1', new THREE.Float32BufferAttribute(w1, 2));
 g.setIndex(idx);
 g.computeVertexNormals();
 return g;
}

/* the market plaza: rings shrunk toward the centroid, snow heaped at the rim, trodden and slushy inside */
function plazaMesh(poly, ground, lift) {
 const n = poly.length;
 if (n < 3) return null;
 let cx = 0;
 let cz = 0;
 for (const q of poly) {
  cx += q[0] / n;
  cz += q[1] / n;
 }
 const F = [1, 0.93, 0.8, 0.6, 0.38, 0.16];
 const pos = [];
 const col = [];
 const w1 = [];
 const idx = [];
 for (const f of F) {
  for (const q of poly) {
   const x = cx + (q[0] - cx) * f;
   const z = cz + (q[1] - cz) * f;
   const heap = smooth(0.8, 1.0, f);
   const patch = smooth(0.1, 0.5, nz(x * 0.11, z * 0.11, 31));
   const ctr = Math.min(1, (1 - smooth(0.2, 0.9, f)) * 1.1 + patch * 0.7);
   const [c, dy, wt] = trodden(x, z, heap, ctr, patch * 0.4 * (1 - heap));
   pos.push(x, ground(x, z) + lift + dy, z);
   col.push(...c);
   w1.push(wt, 0.5);
  }
 }
 for (let r = 0; r + 1 < F.length; r++) {
  for (let i = 0; i < n; i++) {
   const a = r * n + i;
   const b = r * n + ((i + 1) % n);
   idx.push(a, a + n, b, b, a + n, b + n);
  }
 }
 const g = new THREE.BufferGeometry();
 g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
 g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
 g.setAttribute('uv1', new THREE.Float32BufferAttribute(w1, 2));
 g.setIndex(idx);
 g.computeVertexNormals();
 /* make every face point up whichever way the polygon winds */
 const Nn = g.attributes.normal;
 let up = 0;
 for (let i = 0; i < Nn.count; i++) up += Nn.getY(i);
 if (up < 0) {
  const ix = g.index.array;
  for (let i = 0; i < ix.length; i += 3) {
   const t = ix[i + 1];
   ix[i + 1] = ix[i + 2];
   ix[i + 2] = t;
  }
  g.computeVertexNormals();
 }
 return g;
}

const box = (x, y, z, w, h, d, rot) => {
 const g = new THREE.BoxGeometry(w, h, d);
 g.rotateY(rot);
 g.translate(x, y, z);
 return g;
};

function merge(geos) {
 const pos = [];
 const nor = [];
 for (const g of geos) {
  const q = g.index ? g.toNonIndexed() : g;
  pos.push(...q.attributes.position.array);
  nor.push(...(q.attributes.normal?.array ?? []));
  g.dispose();
 }
 const m = new THREE.BufferGeometry();
 m.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
 m.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
 return m;
}

/* wall pieces: [a, b] segments with the gate gaps cut out, plus gate tower centres */
function wallParts(wall) {
 const segs = [];
 const towers = [];
 if (!wall?.enabled || !wall.pts?.length) return { segs, towers };
 const n = wall.pts.length;
 const gate = new Map();
 for (const gt of wall.gates || []) gate.set(wall.ring.indexOf(gt.v), gt);
 for (let k = 0; k < n; k++) {
  let a = wall.pts[k];
  let b = wall.pts[(k + 1) % n];
  const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
  if (len < 0.1) continue;
  const t = Math.min(0.45, GATE_GAP / len);
  const sh = t * len;
  const ux = (b[0] - a[0]) / len;
  const uz = (b[1] - a[1]) / len;
  if (gate.has(k)) {
   a = [a[0] + ux * sh, a[1] + uz * sh];
   towers.push({ p: a, r: Math.atan2(-uz, ux) });
  }
  if (gate.has((k + 1) % n)) {
   b = [b[0] - ux * sh, b[1] - uz * sh];
   towers.push({ p: b, r: Math.atan2(-uz, ux) });
  }
  if (t > 0 && Math.hypot(b[0] - a[0], b[1] - a[1]) > 0.5) segs.push([a, b]);
 }
 return { segs, towers };
}

const cellKey = (i, j) => i * 73856093 ^ j * 19349663;
function gridAdd(grid, x0, z0, x1, z1, item, pad = 0) {
 for (let i = Math.floor((Math.min(x0, x1) - pad) / CELL); i <= Math.floor((Math.max(x0, x1) + pad) / CELL); i++) {
  for (let j = Math.floor((Math.min(z0, z1) - pad) / CELL); j <= Math.floor((Math.max(z0, z1) + pad) / CELL); j++) {
   const k = cellKey(i, j);
   const a = grid.get(k);
   if (a) a.push(item);
   else grid.set(k, [item]);
  }
 }
}
const segPt = (px, pz, a, b) => {
 const dx = b[0] - a[0];
 const dz = b[1] - a[1];
 const l2 = dx * dx + dz * dz || 1;
 const t = Math.max(0, Math.min(1, ((px - a[0]) * dx + (pz - a[1]) * dz) / l2));
 return [a[0] + dx * t, a[1] + dz * t];
};
const inside = (x, z, p) => {
 let c = false;
 for (let i = 0, j = p.length - 1; i < p.length; j = i++) {
  if (p[i][1] > z !== p[j][1] > z && x < ((p[j][0] - p[i][0]) * (z - p[i][1])) / (p[j][1] - p[i][1]) + p[i][0]) c = !c;
 }
 return c;
};

/* town = { specs, streets, wall, specials }; opts = { ground(x, z) -> local y, groundY } */
export function applyTown(group, town, opts = {}) {
 const gy = opts.groundY ?? group.position.y;
 const ground = opts.ground ?? (() => 0);
 const snow = opts.snow ?? 0.6;
 const st = (group.userData.townSink ??= { b: new Map(), misc: null, grid: new Map(), streetGrid: new Map() });
 const specs = town?.specs ?? [];
 const mixed = town?.era === 'mixed';
 const live = new Set();
 for (const s of specs) {
  live.add(s.id);
  const sg = hash(sig(s) + '|' + s.footprint.map(q => Math.round(ground(q[0], q[1]) * 20)).join(',') + '|' + Math.round(gy * 100) + '|' + Math.round(snow * 100) + (mixed ? '|m' : ''));
  const old = st.b.get(s.id);
  if (old?.sig === sg) continue;
  if (old) {
   group.remove(old.g);
   disposeTree(old.g);
  }
  const g = buildOne(s, gy, ground, snow, mixed);
  group.add(g);
  st.b.set(s.id, { sig: sg, g });
 }
 for (const [id, e] of st.b) {
  if (live.has(id)) continue;
  group.remove(e.g);
  disposeTree(e.g);
  st.b.delete(id);
 }
 if (st.props) {
  group.remove(st.props);
  disposeTree(st.props);
 }
 st.props = propsMesh([...st.b.values()].map(e => e.g.userData.props));
 group.add(st.props);
 /* streets, wall, towers, well and stalls: rebuilt whole (small) */
 if (st.misc) {
  group.remove(st.misc);
  disposeTree(st.misc);
 }
 st.misc = new THREE.Group();
 const S = town?.streets;
 /* modern / mixed towns (town.era): the street layer build in main.js draws the carriageways; the ribbons, string lights and clutter are the old town's */
 const oldTown = !town?.era || town.era === 'old';
 if (oldTown && S?.edges?.length) {
  const list = S.edges.map(e => [S.verts[e.a], S.verts[e.b], e.w]);
  const m = new THREE.Mesh(ribbons(list, (x, z) => ground(x, z), 0.07), streetMat());
  m.receiveShadow = true;
  st.misc.add(m);
 }
 if (S?.market?.plaza?.length > 2) {
  const pg = plazaMesh(S.market.plaza, (x, z) => ground(x, z), 0.075);
  if (pg) {
   const m = new THREE.Mesh(pg, streetMat());
   m.receiveShadow = true;
   st.misc.add(m);
  }
 }
 const { segs, towers } = wallParts(town?.wall);
 const parts = [];
 for (const [a, b] of segs) {
  const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
  const n = Math.max(1, Math.ceil(len / 4));
  const rot = Math.atan2(-(b[1] - a[1]), b[0] - a[0]);
  /* short pieces, each seated at its own midpoint, so the wall follows slopes */
  for (let k = 0; k < n; k++) {
   const x = a[0] + ((b[0] - a[0]) * (k + 0.5)) / n;
   const z = a[1] + ((b[1] - a[1]) * (k + 0.5)) / n;
   parts.push(box(x, ground(x, z) + WALL_H / 2 - 0.3, z, len / n + 0.02, WALL_H + 0.6, WALL_T, rot));
  }
 }
 for (const t of towers) parts.push(box(t.p[0], ground(t.p[0], t.p[1]) + 3.5, t.p[1], 3.6, 8, 3.6, t.r));
 if (parts.length) {
  const m = new THREE.Mesh(merge(parts), mat('stone', '#8d8f91', 0.95));
  m.castShadow = true;
  m.receiveShadow = true;
  st.misc.add(m);
 }
 /* market props: stone well with a plank roof, wooden stall booths; real prop geometry, shared by key, tinted per vertex */
 const specials = town?.specials ?? [];
 specials.forEach((sp, i) => {
  const [x, z] = sp.p;
  const kind = sp.type ?? sp.kind;
  const G = streetProp(kind === 'well' ? 'well' : 'stall', (hash(`${i}|${x.toFixed(1)}|${z.toFixed(1)}`) % 97) / 97, 1);
  if (!G) return;
  const y = ground(x, z);
  for (const k in G.g) {
   if (k === 'rune') continue;
   const m = propMesh(G, k, false);
   m.position.set(x, y, z);
   m.rotation.y = sp.rot || 0;
   st.misc.add(m);
  }
 });
 /* Christmas string lights, market swags and overhead wires (lib/streetLights.js): one merged mesh per material key, the bulbs lit */
 const SL = propSet(oldTown ? townStrings(town) : [], ground);
 st.bulbs = [];
 for (const k in SL.g) {
  const m = propMesh(SL, k, k === 'fairy');
  if (k === 'fairy') st.bulbs.push(m.material);
  st.misc.add(m);
 }
 /* parked cars (town.life, lib/oldTownCars.js): the cached car props merged into one mesh per material key */
 const carParts = {};
 const M = new THREE.Matrix4();
 for (const c of town?.life?.cars ?? []) {
  const G = streetProp('car-modern', c.v, 1);
  M.makeRotationY(c.rot).setPosition(c.x, ground(c.x, c.z) + 0.04, c.z);
  for (const k in G.g) (carParts[k] ??= []).push(G.g[k].clone().applyMatrix4(M));
 }
 for (const k in carParts) {
  const g = mergeGeometries(carParts[k].map(x => (x.index ? x.toNonIndexed() : x)));
  carParts[k].forEach(x => x.dispose());
  if (!g) continue;
  st.misc.add(propMesh({ g: { [k]: g } }, k, false));
  g.dispose();
 }
 /* human clutter (lib/townClutter.js): bins, wreaths, garlands, tub firs, bicycles, grit bins, name plaques, the market tree; one mesh per material key, bulbs lit */
 /* sparse pedestrians on the old lanes (lib/streetPeople.js townPeople): standing, mid-stride and talking pairs, the same cached figures as the street layer */
 const folk = oldTown ? townPeople(town).map(o => ({ ...o, y: ground(o.x, o.z) + o.lift })) : [];
 const tiers = new Map();
 for (const o of folk) (tiers.get(o.tier) ?? tiers.set(o.tier, []).get(o.tier)).push(o);
 const TC = propSet(oldTown || mixed ? [...townClutter(town, specs.map(s => st.b.get(s.id)?.g.userData.spec).filter(sp => sp && (oldTown || oldLook(sp.style))), gy)] : [], ground);
 for (const k in TC.g) {
  const m = propMesh(TC, k, k === 'fairy');
  if (k === 'fairy') st.bulbs.push(m.material);
  st.misc.add(m);
  TC.g[k].dispose();
 }
 /* the pedestrians, one merged set per night tier (people.night.bands): main.js setCrowd shows / hides tiers with the sun */
 for (const [t, list] of tiers) {
  const PS = propSet(list, ground);
  for (const k in PS.g) {
   const m = propMesh(PS, k, false);
   m.userData.crowdTier = t;
   st.misc.add(m);
   PS.g[k].dispose();
  }
 }
 group.add(st.misc); st.era = town?.era ?? 'old';
 st.coreR = town?.coreR ?? 0;
 st.plaza = S?.market?.plaza?.length > 2 ? S.market.plaza : null;
 /* collision grids */
 st.grid = new Map();
 st.streetGrid = new Map();
 for (const s of specs) {
  const p = s.footprint;
  const xs = p.map(q => q[0]);
  const zs = p.map(q => q[1]);
  gridAdd(st.grid, Math.min(...xs), Math.min(...zs), Math.max(...xs), Math.max(...zs), { poly: p });
 }
 for (const [a, b] of segs) gridAdd(st.grid, a[0], a[1], b[0], b[1], { seg: [a, b], t: WALL_T / 2 }, WALL_T);
 if (S?.edges) {
  for (const e of S.edges) {
   const a = S.verts[e.a];
   const b = S.verts[e.b];
   gridAdd(st.streetGrid, a[0], a[1], b[0], b[1], { seg: [a, b], t: e.w / 2 }, e.w);
  }
 }
 return st;
}

/* lights on/off without a rebuild: uniforms only (string bulbs 40 or unlit; shop windows warm glow or daytime glass with a faint interior).
   ponytail: the shop-glow material is shared by every town layer, so the last town set wins; per-town clones if towns ever differ */
export function townLight(group, on) {
 const st = group.userData.townSink;
 winOn = !!on;
 group.traverse(o => {
  if (o.userData.winLit) o.material.emissiveIntensity = on ? o.userData.winGlow ?? 2.4 : 0;
 });
 for (const b of st?.bulbs ?? []) b.emissiveIntensity = on ? STRJ.fairyEmissive : 0;
 const g = MAT.facadeGlow;
 if (g) {
  g.color.set(on ? '#000000' : '#2e3338');
  g.emissiveIntensity = on ? (g.userData.ptE != null ? 1.8 : 2.4) : 0.08; /* 1.8 = the tracer's flat glow (main.js cardMats) */
 }
}

export function clearTown(group) {
 const st = group.userData.townSink;
 if (!st) return;
 for (const e of st.b.values()) {
  group.remove(e.g);
  disposeTree(e.g);
 }
 if (st.misc) {
  group.remove(st.misc);
  disposeTree(st.misc);
 }
 if (st.props) {
  group.remove(st.props);
  disposeTree(st.props);
 }
 group.userData.townSink = null;
}

/* walk collision: push a circle (x, z, r), group-local, out of footprints and wall ribbons; returns [dx, dz] to add */
export function townPush(group, x, z, r) {
 const st = group.userData.townSink;
 if (!st) return [0, 0];
 let ox = 0;
 let oz = 0;
 for (let pass = 0; pass < 3; pass++) {
  const seen = new Set();
  let moved = false;
  for (let i = Math.floor((x + ox - r) / CELL); i <= Math.floor((x + ox + r) / CELL); i++) {
   for (let j = Math.floor((z + oz - r) / CELL); j <= Math.floor((z + oz + r) / CELL); j++) {
    for (const it of st.grid.get(cellKey(i, j)) || []) {
     if (seen.has(it)) continue;
     seen.add(it);
     const px = x + ox;
     const pz = z + oz;
     if (it.seg) {
      const q = segPt(px, pz, it.seg[0], it.seg[1]);
      const d = Math.hypot(px - q[0], pz - q[1]);
      const need = r + it.t;
      if (d < need) {
       const k = d > 1e-4 ? (need - d) / d : 0;
       ox += d > 1e-4 ? (px - q[0]) * k : need;
       oz += d > 1e-4 ? (pz - q[1]) * k : 0;
       moved = true;
      }
      continue;
     }
     const p = it.poly;
     const ins = inside(px, pz, p);
     let best = 1e9;
     let bq = null;
     for (let k = 0; k < p.length; k++) {
      const q = segPt(px, pz, p[k], p[(k + 1) % p.length]);
      const d = Math.hypot(px - q[0], pz - q[1]);
      if (d < best) {
       best = d;
       bq = q;
      }
     }
     if (ins || best < r) {
      const dx = px - bq[0];
      const dz = pz - bq[1];
      const l = Math.hypot(dx, dz) || 1;
      /* inside: leave through the nearest edge (toward it); outside but closer than r: step back from it */
      const s = ins ? -(best + r) : r - best;
      ox += (dx / l) * s;
      oz += (dz / l) * s;
      moved = true;
     }
    }
   }
  }
  if (!moved) break;
 }
 return [ox, oz];
}

/* party bits of the rect that specToBuilding makes (edges: 0 = -z side, 1 = +x, 2 = +z, 3 = -x): each party wall of the lot goes to the rect side it faces */
function partyBits(s, c, ux, uz, hw, hd) {
 let mask = 0;
 const fp = s.footprint;
 for (let i = 0; i < fp.length; i++) {
  if (!s.walls?.[i]?.party) continue;
  const a = fp[i];
  const b = fp[(i + 1) % fp.length];
  const mx = (a[0] + b[0]) / 2 - c[0];
  const mz = (a[1] + b[1]) / 2 - c[1];
  const u = (mx * ux + mz * uz) / hw;
  const v = (-mx * uz + mz * ux) / hd;
  if (Math.abs(u) > Math.abs(v)) mask |= u > 0 ? 2 : 8;
  else mask |= v > 0 ? 4 : 1;
 }
 return mask;
}

/* a spec as a single `building` layer (for "Bake to buildings"): oriented box on the ridge axis, centre in group-local x/z, rot = layer yaw, p = KIND.building.p */
export function specToBuilding(s) {
 const rd = s.roof?.ridgeDir || [1, 0];
 const l = Math.hypot(rd[0], rd[1]) || 1;
 const ux = rd[0] / l;
 const uz = rd[1] / l;
 let u0 = 1e9;
 let u1 = -1e9;
 let v0 = 1e9;
 let v1 = -1e9;
 for (const q of s.footprint) {
  const u = q[0] * ux + q[1] * uz;
  const v = -q[0] * uz + q[1] * ux;
  u0 = Math.min(u0, u);
  u1 = Math.max(u1, u);
  v0 = Math.min(v0, v);
  v1 = Math.max(v1, v);
 }
 const um = (u0 + u1) / 2;
 const vm = (v0 + v1) / 2;
 const c = [um * ux - vm * uz, um * uz + vm * ux];
 const w = Math.max(3, u1 - u0);
 const d = Math.max(3, v1 - v0);
 return {
  pos: c,
  rot: Math.atan2(-uz, ux),
  p: {
   style: LOT_STYLE[s.style] || s.style || 'plasterTown',
   seed: (s.seed >>> 0) % 99999,
   shape: 'rect',
   w: +w.toFixed(2),
   d: +d.toFixed(2),
   floors: s.floors.length,
   roof: LOT_ROOF[s.roof?.type] || 'auto',
   pitch: Math.round(s.roof?.pitch || 0),
   overhang: s.roof?.overhang ?? -1,
   party: partyBits(s, c, ux, uz, w / 2, d / 2),
   snow: 0.6
  }
 };
}

/* true when (x, z) (group-local) lies on a street ribbon */
export function townStreetAt(group, x, z) {
 const st = group.userData.townSink;
 if (!st) return false;
 for (const it of st.streetGrid.get(cellKey(Math.floor(x / CELL), Math.floor(z / CELL))) || []) {
  const q = segPt(x, z, it.seg[0], it.seg[1]);
  if (Math.hypot(x - q[0], z - q[1]) < it.t) return true;
 }
 return false;
}

/* what a walker's boots stand on, for the snow prints (sinks/townPrints.js): -1 a modern / mixed carriageway (ploughed, wet: no print), 1 an old street or the plaza (trodden snow ribbon),
   2 a modern sidewalk (shovelled band behind the kerb), 0 plain ground. Called once per stride, not per frame */
export function townSurface(group, x, z) {
 const st = group.userData.townSink;
 if (!st) return 0;
 const old = st.era === 'old' || (st.era === 'mixed' && Math.hypot(x, z) < st.coreR);
 const it = st.streetGrid.get(cellKey(Math.floor(x / CELL), Math.floor(z / CELL)));
 if (it)
  for (let i = 0; i < it.length; i++) {
   const q = segPt(x, z, it[i].seg[0], it[i].seg[1]);
   const d = Math.hypot(x - q[0], z - q[1]);
   if (old) {
    if (d < it[i].t) return 1;
   } else if (d < it[i].t + 0.18) return -1;
   else if (d < it[i].t + 0.18 + 2.5) return 2;
  }
 return st.plaza && inside(x, z, st.plaza) ? 1 : 0;
}
