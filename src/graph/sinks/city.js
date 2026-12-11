/*
 * sinks/city.js - town sink. applyTown(group, town, opts) turns evaluated town data into meshes, diffing by spec.id:
 * only specs whose signature changed are rebuilt, removed ones are disposed. Streets, wall, gate towers and well/stall specials are small merged meshes.
 * Each lot spec goes through the building pipeline (specFromLot) and buildingMesh (src/gen/buildings.js); the placeholder (extruded footprint + gable/hip roof) is only the catch for a thrown error.
 * Also builds the 4 m grid hash of footprints, wall segments and street edges used by the walk-mode collision (townPush / townStreetAt).
 * Coordinates: group-local x/z, y = world y minus group.position.y (opts.groundY).
 */
import * as THREE from 'three';
import { buildingMesh } from '../../gen/buildings.js';
import { propMesh } from '../../gen/propmats.js';
import { specFromLot, LOT_ROOF, LOT_STYLE } from '../lib/buildingPipeline.js';

let warned = false;
const CELL = 4;
const WALL_H = 3.6;
const WALL_T = 1.2;
const GATE_GAP = 4;
const MAT = {};
const mat = (k, c, rough = 0.9) => (MAT[k] ??= new THREE.MeshStandardMaterial({ color: c, roughness: rough }));
const WALLC = { halfTimber: '#b9a58a', plasterTown: '#c9bfb0', cottage: '#b8a690', barn: '#7d6a58', concreteBlock: '#9a9c9e', church: '#a9a49c', churchTower: '#a9a49c' };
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

/* the real building: lot spec -> BuildingSpec on the ground under it -> buildingMesh geometry per material key, y = 0 at spec.base */
function realOne(s, gy, ground, snow) {
 const field = { sample: (x, z) => ground(x, z) + gy };
 const spec = specFromLot(s, field);
 if (!spec) return false; /* degenerate lot: no building */
 const G = buildingMesh(spec, snow);
 const g = new THREE.Group();
 for (const k in G.g) {
  const m = propMesh(G, k, false);
  m.position.y = spec.base - gy;
  g.add(m);
 }
 return g;
}

function buildOne(s, gy, ground, snow) {
 let g = null;
 try {
  g = realOne(s, gy, ground, snow);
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

/* ribbon along polylines draped on the ground: pts [[x,z]], width w, lift above the ground */
function ribbons(list, ground, lift) {
 const pos = [];
 const idx = [];
 for (const [a, b, w] of list) {
  const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
  if (len < 0.01) continue;
  const n = Math.max(1, Math.ceil(len / 4));
  const nx = (-(b[1] - a[1]) / len) * (w / 2);
  const nz = ((b[0] - a[0]) / len) * (w / 2);
  const base = pos.length / 3;
  for (let k = 0; k <= n; k++) {
   const x = a[0] + ((b[0] - a[0]) * k) / n;
   const z = a[1] + ((b[1] - a[1]) * k) / n;
   pos.push(x + nx, ground(x + nx, z + nz) + lift, z + nz, x - nx, ground(x - nx, z - nz) + lift, z - nz);
   if (k) {
    const i = base + (k - 1) * 2;
    idx.push(i, i + 2, i + 1, i + 1, i + 2, i + 3);
   }
  }
 }
 const g = new THREE.BufferGeometry();
 g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
 g.setIndex(idx);
 g.computeVertexNormals();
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
 const live = new Set();
 for (const s of specs) {
  live.add(s.id);
  const sg = hash(sig(s) + '|' + s.footprint.map(q => Math.round(ground(q[0], q[1]) * 20)).join(',') + '|' + Math.round(gy * 100) + '|' + Math.round(snow * 100));
  const old = st.b.get(s.id);
  if (old?.sig === sg) continue;
  if (old) {
   group.remove(old.g);
   disposeTree(old.g);
  }
  const g = buildOne(s, gy, ground, snow);
  group.add(g);
  st.b.set(s.id, { sig: sg, g });
 }
 for (const [id, e] of st.b) {
  if (live.has(id)) continue;
  group.remove(e.g);
  disposeTree(e.g);
  st.b.delete(id);
 }
 /* streets, wall, towers, well and stalls: rebuilt whole (small) */
 if (st.misc) {
  group.remove(st.misc);
  disposeTree(st.misc);
 }
 st.misc = new THREE.Group();
 const S = town?.streets;
 if (S?.edges?.length) {
  const list = S.edges.map(e => [S.verts[e.a], S.verts[e.b], e.w]);
  const m = new THREE.Mesh(ribbons(list, (x, z) => ground(x, z), 0.07), mat('street', '#aeb6bd', 1));
  m.material.polygonOffset = true;
  m.material.polygonOffsetFactor = -2;
  m.receiveShadow = true;
  st.misc.add(m);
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
 for (const sp of town?.specials ?? []) {
  const [x, z] = sp.p;
  const y = ground(x, z);
  if (sp.kind === 'well') parts.push(box(x, y + 0.5, z, 1.6, 1, 1.6, 0));
  else parts.push(box(x, y + 1, z, 2.2, 2, 1.6, sp.rot || 0));
 }
 if (parts.length) {
  const m = new THREE.Mesh(merge(parts), mat('stone', '#8d8f91', 0.95));
  m.castShadow = true;
  m.receiveShadow = true;
  st.misc.add(m);
 }
 group.add(st.misc);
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
