import * as THREE from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { mul, sstep } from './lib/util.js';
import { sched } from './graph/core/scheduler.js';
import { bld, grassGeo } from './gen/props.js';
import { floorRules } from './gen/floor.js';
import { needleTex, WIND } from './gen/trees.js';
import { isConifer } from './graph/lib/species.js';
import { cardRime, rimeFog } from './gen/frost.js';
import { lodC } from './gen/lod.js';
import { litterAtlas } from './gen/life.js';
import WELLS from './gen/wells.json' with { type: 'json' };
import { S, DEF } from './state.js';
import { pcam, scene, objs } from './view.js';
import { noise, Ht, N1, snDepth, tCol } from './terrainField.js';
import { MF } from './macro/field.js';
import { LK } from './water.js';
import { FEATURES } from './features.js';
import { tool, dirty, snowMat } from './main.js';
// moved out of main.js (tree wells, nature details); main supplies what stays there via init(ctx)
let CX;
export const init = c => (CX = c);
// tree wells: per trunk a snow ring that sinks to bare soil/needles at the trunk (a hollow: the ring rises from terrain level at the trunk to the snow-depth
// plateau, then the berm; the 3 m terrain grid can't be carved under a ≤6 m ring, so the hollow is relative to the surrounding snow), piles into a berm under the crown edge and a drift lobe
// downwind; plus the stand-wide debris below. W = [[x, z, crown radius, height]] in world space, returned geometry in o's space
export const DWM = {};
let WELLM,
 LITM,
 LTRM,
 SPRM;
/* a generator so the layer rebuild can run it in time slices (it yields at every tree once past the deadline WD); wellGeo runs it to the end */
let WD = Infinity;
function* wellGen(W, con, k, seed, inv, dk0 = 1) {
 const Q = WELLS[con ? 'conifer' : 'broadleaf'] /* well shape and debris recipe (gen/wells.json) */,
  r = mul(seed),
  S_ = [],
  L = [],
  TS = [],
  UN = NAT().un,
  wa = Math.atan2(0.87, -0.5),
  RG = 12,
  SG = 40,
  C = new THREE.Color();
 for (const [x, z, cr, h] of W) {
  if (performance.now() > WD) yield;
  const Rw = Math.min(Math.max(cr * Q.rw[0], h * Q.rw[1], Q.rw[2]), Q.rw[3]),
   rt = h / Q.trunkDiv,
   hg = Q.berm[0] * Math.min(1, Q.berm[1] + Rw * Q.berm[2]) * k * (0.7 + r() * 0.6),
   pos = [],
   col = [],
   uv = [],
   id = [],
   bw = r() < Q.bare[0] ? Q.bare[1] + r() * Q.bare[2] : 0; // broadleaf: soft shallow bowl, feathered rim; conifer berm scales with the well (small trees: no hard-edged hump); bw: width of the bare contact band (0: snow right up to the bark)
  const hm = Q.mound * k * (0.7 + r() * 0.6) * Math.min(1.5, 0.6 + Rw * 0.4),
   surf = (px, pz, d, c) =>
    Ht(px, pz) +
    0.006 +
    hm * sstep(0.12, 0.8, d) * (1 - sstep(0.95, 2.2, d)) * (1 + 0.25 * Math.max(0, c)) +
    hg * (1 + 0.5 * Math.max(0, c) ** 2) * sstep(0.22, 0.8, d) * (1 - sstep(1, 2.3, d)) * (1 + 0.3 * noise(px * 0.9 + 17, pz * 0.9)) +
    (bw ? 0 : 0.05 * k) * Math.exp(-(((d * Rw - rt) / 0.08) ** 2)); /* outer flank runs out over ~1.3 Rw (the old .5 Rw ramp stood as a cliff with the texture streaked down it); no melt band: a small collar of snow banked against the bark */
  for (let j = 0; j <= RG; j++)
   for (let s = 0; s < SG; s++) {
    const t = (s / SG) * 6.2832,
     c = Math.cos(t - wa),
     u = (j / RG) ** 1.7,
     rad = rt * 0.7 + u * (Rw * 2.4 - rt * 0.7),
     st = 1 + 1 * Math.max(0, c) ** 2,
     px = x + Math.cos(t) * rad * st,
     pz = z + Math.sin(t) * rad * st,
     d = rad / Rw,
     nz = noise(px * 2.3, pz * 2.3);
    pos.push(px, surf(px, pz, d, c) - (j === RG ? 0.05 : 0), pz);
    uv.push(...CX.uvAt(px, pz)); // outer rim tucks under the terrain: no visible edge where the grid's triangles and Ht disagree
    const e = rad - rt,
     soil = C.setRGB(0.15 + r() * 0.08, 0.11 + r() * 0.03, 0.08),
     m = bw ? Q.soil[0] + Q.soil[1] * sstep(bw * 0.3, bw, e + nz * 0.03) : 1; // snow stays white: only a narrow band of earth/needles right at the trunk (a few cm .. ~30 cm, not on every tree); the bowl reads through shading alone
    C.lerp(new THREE.Color(1, 1, 1), m);
    if (UN) {
     const gy = UN * Q.under * sstep(1.3, 0.4, d);
     C.setRGB(C.r * (1 - gy * 0.85), C.g * (1 - gy * 0.95), C.b * (1 - gy * 1.1));
    }
    if (MF.lyr) {
     /* 10 km world: the terrain under the well takes the world's ground tint (meadow ~.93); the well's own white then stood out as a bright disc round every tree */
     const q = tCol(px, pz);
     C.setRGB(C.r * q[0], C.g * q[1], C.b * q[2]);
    }
    col.push(C.r, C.g, C.b); // nature details: thinner, greyer snow under the crown
    if (j < RG) {
     const a = j * SG + s,
      b = j * SG + ((s + 1) % SG);
     id.push(a, b, a + SG, b, b + SG, a + SG);
    }
   }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(id);
  g.computeVertexNormals();
  S_.push(g);
  TS.push({ x, z, Rw, rt, surf, R: Math.max(Rw * Q.reach[0] + cr * Q.reach[1], 1) });
 }
 // stand-wide debris: litter patches, twigs, fallen sprays, lichen, cones and grass, scattered from every tree's drip line (denser under the crown edge, shifted and stretched
 // downwind) and gated by a world-space patch mask, in clumps; neighbouring trees' litter overlaps, so there are no rings around trunks. Twigs and cones follow the well surfaces
 const wx = Math.cos(wa),
  wz = Math.sin(wa),
  TG = new Map(),
  gk = (a, b) => a + ',' + b;
 for (const t of TS) {
  const q = gk(Math.floor(t.x / 8), Math.floor(t.z / 8));
  (TG.get(q) ?? TG.set(q, []).get(q)).push(t);
 }
 const hAt = (px, pz) => {
  let m = Ht(px, pz) + 0.006;
  const cx = Math.floor(px / 8),
   cz = Math.floor(pz / 8);
  for (let a = -1; a <= 1; a++)
   for (let b = -1; b <= 1; b++)
    for (const t of TG.get(gk(cx + a, cz + b)) ?? []) {
     const dx = px - t.x,
      dz = pz - t.z,
      d = Math.hypot(dx, dz);
     if (d < t.Rw * 2.4) m = Math.max(m, t.surf(px, pz, d / t.Rw, (dx * wx + dz * wz) / (d || 1)));
    }
  return m;
 };
 const mask = (px, pz) => sstep(-0.15, 0.45, noise(px * 0.31 + 5, pz * 0.31) * 0.65 + noise(px * 1.1 + 9, pz * 1.1) * 0.35);
 const drop = (t, reach = 1) => {
  for (let i = 0; i < 12; i++) {
   const a = r() * 6.283,
    d = Math.sqrt(r()) * 2.1 * reach,
    u = d * Math.cos(a) * 1.4 + 0.5,
    v = d * Math.sin(a),
    px = t.x + (u * wx - v * wz) * t.R,
    pz = t.z + (u * wz + v * wx) * t.R;
   if (r() < sstep(0.08, 0.4, d) * (1 - sstep(0.95, 2.1, d)) * mask(px, pz)) return [px, pz];
  }
  return null;
 };
 const near = ([px, pz], s) => [px + (r() - 0.5) * 2 * s, pz + (r() - 0.5) * 2 * s],
  SNC = WELLS.debris.snow,
  sn = Math.min(1, k * 0.8),
  mx3 = (a, b, f) => a.map((v, i) => v + (b[i] - v) * f),
  BARK = WELLS.debris.bark;
 const twig = ([px, pz], len, rad) => {
  const B = bld(),
   col = BARK[(r() * 4) | 0].map(v => v * (0.85 + r() * 0.3)); // curved, forked, tapered; one end often sunk in the snow; snow dusting on the top side
  const limb = (x0, z0, a, Ln, r0, dep) => {
   const n = Math.max(3, Math.round(Ln / 0.06)),
    c = [],
    bur = r() < 0.55 ? r() * 3 : 0,
    bend = (r() - 0.5) * 1.2;
   for (let i = 0; i <= n; i++) {
    const f = i / n;
    if (i) {
     a += bend / n + (r() - 0.5) * 0.3;
     x0 += (Math.cos(a) * Ln) / n;
     z0 += (Math.sin(a) * Ln) / n;
    }
    const rr = r0 * (1 - 0.7 * f) + 0.0008;
    c.push(new THREE.Vector3(x0, hAt(x0, z0) + rr * (0.7 - bur * Math.max(0, 1 - f * 2.5)), z0));
   }
   B.tube(
    c,
    i => r0 * (1 - (0.7 * i) / n) + 0.0008,
    r0 > 0.006 ? 5 : 4,
    (i, nn) =>
     mx3(
      col.map(v => v * (i === n ? 0.8 : 1)),
      SNC,
      sn * sstep(0.4, 0.95, nn.y) * (0.3 + 0.7 * r())
     )
   );
   if (dep < 2)
    for (let i = 1; i < n; i++)
     if (r() < 0.3) limb(c[i].x, c[i].z, a + (r() < 0.5 ? 1 : -1) * (0.4 + r() * 0.7), Ln * (0.2 + r() * 0.35), r0 * (1 - (0.7 * i) / n) * 0.7, dep + 1);
  };
  limb(px, pz, r() * 6.283, len, rad, 0);
  return B.geo();
 };
 const cone = ([px, pz], core) => {
  const s = 0.8 + r() * 0.5,
   e = core
    ? new THREE.CylinderGeometry(0.005, 0.007, 0.05 * s, 5).rotateX(Math.PI / 2)
    : new THREE.SphereGeometry(1, 8, 6).scale(0.021 * s, 0.021 * s, 0.05 * s),
   P = e.attributes.position; // spruce cone (scales jittered) or a squirrel-stripped core
  if (!core)
   for (let i = 0; i < P.count; i++) {
    const f = 1 + (r() - 0.5) * 0.18;
    P.setXYZ(i, P.getX(i) * f, P.getY(i) * f, P.getZ(i));
   }
  e.rotateX((r() - 0.5) * 0.5)
   .rotateY(r() * 6.283)
   .translate(px, hAt(px, pz) + (core ? 0.002 : 0.006 * s), pz);
  delete e.attributes.uv;
  e.computeVertexNormals();
  const N = e.attributes.normal,
   cc = core ? WELLS.debris.coneCore : WELLS.debris.cone.map(v => v * (0.8 + r() * 0.4));
  e.setAttribute(
   'color',
   new THREE.Float32BufferAttribute(Array.from({ length: P.count }, (_, i) => mx3(cc, SNC, core ? 0 : sn * 0.6 * sstep(0.6, 0.95, N.getY(i)))).flat(), 3)
  );
  return e;
 };
 const lichen = ([px, pz]) => {
  const B = bld(),
   y = hAt(px, pz),
   pale = r() < 0.6,
   cc = pale ? [0.55, 0.6, 0.48] : [0.16, 0.15, 0.13]; // fallen beard lichen tuft: a tangle of fine strands (pale Usnea or dark Bryoria)
  for (let s = 0, n = (6 + r() * 6) | 0; s < n; s++) {
   let a = r() * 6.283,
    X = px,
    Z = pz;
   const c = [new THREE.Vector3(X, y + 0.004, Z)];
   for (let i = 0; i < 4; i++) {
    a += (r() - 0.5) * 1.4;
    X += Math.cos(a) * 0.018;
    Z += Math.sin(a) * 0.018;
    c.push(new THREE.Vector3(X, y + 0.004 + r() * 0.012, Z));
   }
   B.tube(
    c,
    () => 0.0012,
    3,
    () => cc.map(v => v * (0.85 + r() * 0.3))
   );
  }
  return B.geo();
 };
 const DP = [],
  DU = [],
  DC = [],
  DT = [],
  DI = [],
  SP = [],
  SU = [],
  SC = [],
  SI = [];
 const patch = ([px, pz], s, q) => {
  const a = r() * 6.283,
   ca = Math.cos(a),
   sa = Math.sin(a),
   sx = s * (0.7 + r() * 0.6),
   v0 = DP.length / 3,
   t = 0.85 + r() * 0.15; // litter patch: 4×4 vertices draped on the well / terrain surface
  for (let j = 0; j < 4; j++)
   for (let i = 0; i < 4; i++) {
    const lx = (i / 3 - 0.5) * sx,
     ly = (j / 3 - 0.5) * s,
     X = px + ca * lx + sa * ly,
     Z = pz + sa * lx - ca * ly;
    DP.push(X, hAt(X, Z) + 0.009, Z);
    DU.push(((q & 3) + i / 3) / 4, 1 - ((q >> 2) + 1 - j / 3) / 4);
    DC.push(t, t, t);
    DT.push(ca, 0, sa, 1);
   }
  for (let j = 0; j < 3; j++)
   for (let i = 0; i < 3; i++) {
    const g = v0 + j * 4 + i;
    DI.push(g, g + 1, g + 4, g + 1, g + 5, g + 4);
   }
 };
 const spray = ([px, pz]) => {
  const a = r() * 6.283,
   d = [Math.cos(a), Math.sin(a)],
   sd = [-d[1], d[0]],
   len = 0.22 + r() * 0.25,
   wid = len * 0.75,
   q = (r() * 4) | 0,
   fl = r() < 0.5 ? 1 : -1,
   v0 = SP.length / 3,
   old = r() < 0.4 ? 0.5 + r() * 0.5 : 0,
   cc = mx3([0.9, 1, 0.9], [1.25, 0.8, 0.45], old); // a spray knocked off by wind: V-folded needle card lying on the snow, the tip lifting a little; older ones gone rusty
  [
   [-0.5, 0],
   [0, 0],
   [0.5, 0],
   [-0.5, 1],
   [0, 1],
   [0.5, 1]
  ].forEach(([x, y]) => {
   const X = px + d[0] * y * len + sd[0] * x * wid,
    Z = pz + d[1] * y * len + sd[1] * x * wid;
   SP.push(X, hAt(X, Z) + 0.006 + (x ? 0 : 0.02 * y) + 0.03 * y * y, Z);
   SU.push((fl * x + 0.5) / 4 + q / 4, y);
   SC.push(...cc);
  });
  SI.push(...[0, 1, 4, 0, 4, 3, 1, 2, 5, 1, 5, 4].map(i => v0 + i));
  L.push(twig([px, pz], len * 0.4, 0.003));
 };
 for (const t of TS) {
  if (performance.now() > WD) yield;
  const A = Math.min(4, t.R / 1.5),
   dk = Math.hypot(t.x - pcam.position.x, t.z - pcam.position.z) < 50 ? 1 : dk0 * dk0; /* forest-studio: big scenes keep full litter near the camera only */
  // conifer: shed needles and twigs heaped right around the trunk, inside the well where the crown kept the snow off (the drop() scatter leaves the trunk itself clear)
  if (Q.heap && k > 0.05) {
   for (let n = 3 + ((r() * 3) | 0); n-- > 0;) {
    const a = r() * 6.283,
     d = t.rt + 0.05 + r() * Math.min(0.6, t.Rw * 0.3);
    patch([t.x + Math.cos(a) * d, t.z + Math.sin(a) * d], 0.3 + r() * 0.3, (r() * 12) | 0);
   }
   for (let n = 2 + ((r() * 3) | 0); n-- > 0;) {
    const a = r() * 6.283,
     d = t.rt + 0.1 + r() * Math.min(0.9, t.Rw * 0.4);
    L.push(twig([t.x + Math.cos(a) * d, t.z + Math.sin(a) * d], 0.08 + r() * 0.25, 0.002 + r() * 0.004));
   }
  }
  if (UN)
   for (let n = Math.round(UN * Q.patches * t.R * t.R * (0.6 + r() * 0.8) * dk); n-- > 0;) {
    const p = drop(t);
    if (p) patch(p, 0.5 + r() * 0.7, Q.cells[0] + ((r() * Q.cells[1]) | 0));
   }
  for (let n = Math.round(k * Q.twigs * A * (0.5 + r()) * dk); n-- > 0;) {
   const p = drop(t, 1.15);
   if (p) for (let m = 1 + ((r() * 3) | 0); m-- > 0;) L.push(twig(near(p, 0.35), 0.1 + r() ** 1.6 * 0.55, 0.003 + r() * 0.006));
  }
  if (Q.cones)
   for (let n = Math.round(k * Q.cones * A * (0.3 + r()) * dk); n-- > 0;) {
    const p = drop(t, 0.8);
    if (p) for (let m = 2 + ((r() * 4) | 0); m-- > 0;) L.push(cone(near(p, 0.25), r() < 0.15));
   }
  if (UN && Q.spray)
   for (let n = Math.round(UN * Q.spray * A * r() * 1.5 * dk); n-- > 0;) {
    const p = drop(t, 1.3);
    if (p) spray(p);
   }
  if (UN && r() < UN * 0.35 * A) {
   const p = drop(t, 1.2);
   if (p) L.push(lichen(p));
  }
  for (let n = Math.round(Q.grass * k * (0.4 + r()) * dk); n-- > 0;) {
   const p = drop(t, 0.9);
   if (p)
    for (let m = 1 + (r() < 0.4); m-- > 0;) {
     const [px, pz] = near(p, 0.3),
      s = 0.7 + r() * 0.6;
     L.push(
      grassGeo(r, r() < 0.6, 0.4, C.setRGB(0.36 + r() * 0.06, 0.3, 0.21))
       .scale(s, s, s)
       .rotateY(r() * 6.2832)
       .translate(px, hAt(px, pz) - 0.01, pz)
     );
    }
  }
 }
 const mk = (P, U, Cc, I, T) => {
  if (!I.length) return null;
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(U, 2));
  g.setAttribute('color', new THREE.Float32BufferAttribute(Cc, 3));
  g.setIndex(I);
  g.computeVertexNormals();
  if (T) g.setAttribute('tangent', new THREE.Float32BufferAttribute(T, 4));
  return g;
 };
 const out = [mergeGeometries(S_), L.length && mergeGeometries(L), mk(DP, DU, DC, DI, DT), mk(SP, SU, SC, SI)].map(g => g && g.applyMatrix4(inv));
 WELLM ??= Object.assign(snowMat.clone(), { vertexColors: true });
 LITM ??= new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9 });
 LTRM ??= new THREE.MeshStandardMaterial({ map: litterAtlas().map, normalMap: litterAtlas().nor, alphaTest: 0.5, vertexColors: true, roughness: 0.92 });
 SPRM ??= new THREE.MeshStandardMaterial({ map: needleTex(), alphaTest: 0.5, side: THREE.DoubleSide, vertexColors: true, roughness: 0.85 });
 return out;
}
function wellGeo(...a) {
 WD = Infinity;
 const it = wellGen(...a);
 let s;
 while (!(s = it.next()).done);
 return s.value;
}
// ---------- nature details: an automatic life layer from what the scene already has (seed, trees, wind, snow, terrain, lakes); S.nature only sets amounts ----------
// tracks and plants live in LIFE (outside objs: never saved, rebuilt ~0.4 s after any change); litter rides on the tree wells (wells), wind plastering on the shared tree geometry's colours (windG)
export const LIFE = new THREE.Group();
scene.add(LIFE);
export let lifeC = null;
let NK = {};
export const NAT = () => {
 const n = S.nature ?? DEF().nature,
  a = n.amount;
 return {
  tr: n.tracks ? a * n.trackN : 0,
  un: n.under ? a * n.underAmt : 0,
  pl: n.plants ? a * n.plantAmt : 0,
  wd: n.wind ? a * n.windAmt : 0,
  ri: a * (n.rime ?? 0.5)
 };
};
const CON = p => isConifer(p.preset);
// forest-studio: litter density falls with the scene's tree count (1 up to ~900 trees, 0.4 at 6k): wells + debris were ~0.12 MB and ~6 ms per tree, the bulk of a big forest's memory and build time
export const sceneTrees = () => {
 let n = 0;
 objs.children.forEach(c => c.userData.kind === 'trees' && (n += c.userData.p.pts?.length ?? c.userData.p.count));
 return Math.max(n, CX.nth());
};
const debrisK = () => Math.max(0.4, Math.min(1, Math.sqrt(900 / Math.max(sceneTrees(), 1))));
// tree wells + litter (wellGeo); with the layer's wells off, conifer stands still get a faint well while Under trees is on
// while a brush stroke is held (and in its closing rebuild) a layer keeps its old wells and the new ones are made in 6 ms slices once the stroke is over: the wells of a 350-tree layer cost ~600 ms per rebuild
export const WJ = new Map();
const WW = [];
let WT = 0;
export const lazyW = () => tool?.type === 'paint' && (tool.on || tool.fin);
export function wellPump() {
 clearTimeout(WT);
 if (lazyW()) return;
 if (!WJ.size) return WW.splice(0).forEach(f => f());
 WT = setTimeout(() => {
  WD = performance.now() + 6;
  for (const [o, j] of WJ) {
   if (!o.parent) WJ.delete(o);
   else {
    const r = j.it.next();
    if (r.done) {
     WJ.delete(o);
     putWells(o, r.value);
     dirty('scene');
    }
   }
   if (performance.now() > WD) break;
  }
  wellPump();
 });
}
export const wellsIdle = () => WJ.size && new Promise(r => (WW.push(r), wellPump()));
const putWells = (o, G) => {
 o.children
  .filter(c => c.userData.well)
  .forEach(c => {
   o.remove(c);
   c.geometry.dispose();
  });
 G?.forEach(
  (g, i) =>
   g && o.add(Object.assign(new THREE.Mesh(g, [WELLM, LITM, LTRM, SPRM][i]), { castShadow: i === 1 || i === 3, receiveShadow: true, userData: { well: 1 } }))
 );
};
export function wells(o) {
 const p = o.userData.wp,
  W = o.userData.W,
  k = (p.well ?? 1) || (CON(p) ? 0.35 * NAT().un : 0);
 WJ.delete(o);
 if (!W?.length || !k || S.world.on) return putWells(o); /* the 10 km map has its own snow surface: a well patch lay on it as a brighter sheet */
 o.updateMatrixWorld(true);
 const a = [W, CON(p), k, p.seed * 31 + 3, o.matrixWorld.clone().invert(), debrisK()];
 if (lazyW() || CX.opening()) (WJ.set(o, { it: wellGen(...a) }), lazyW() || wellPump()); /* a scene opening makes them in slices too */
 else putWells(o, wellGeo(...a));
}
// wind plastering: wet snow stuck to the windward side (WIND, as H()'s drifts) of trunks and limbs, rime brightening the windward sprays; baked into the shared tree geometry's
// vertex colours from a pristine copy (raster and path tracer alike). Snow drives the plaster, fog the rime
const windK = sn => {
 const a = NAT().wd,
  f = rimeFog(S.fog);
 return [a * Math.min(1, sn * 1.6) * (0.8 + 0.4 * f), a * (0.25 * Math.min(1, sn * 2) + 0.75 * f), NAT().ri * f];
}; // + rime (freezing fog, S.nature.rime): feathery windward crown tips (frost.js)
function windCol(g, kind, k, ST, R = 0) {
 const c = g?.attributes.color,
  kk = k + '|' + R;
 if (!c || g.userData.wk === kk) return false;
 const c0 = (g.userData.c0 ??= c.array.slice()),
  P = g.attributes.position,
  N = g.attributes.normal,
  wc = Math.cos(WIND),
  ws = Math.sin(WIND),
  top = (g.boundingBox ?? (g.computeBoundingBox(), g.boundingBox)).max.y || 1,
  bb = g.boundingBox,
  rad = Math.max(bb.max.x, -bb.min.x, bb.max.z, -bb.min.z) || 1;
 for (let i = 0; i < P.count; i++) {
  const x = P.getX(i),
   y = P.getY(i) / top,
   z = P.getZ(i),
   q = i * 3;
  if (kind) {
   const f = 1 + k * 0.35 * sstep(0.05, 0.7, (x * wc + z * ws) / (Math.hypot(x, z) + 0.02 * top)) * sstep(0.1, 0.6, y);
   const rm = R ? Math.min(0.7, R * 0.6 * cardRime(x, y, z, rad, top)) : 0;
   for (let d = 0; d < 3; d++) {
    const v = c0[q + d] * f;
    c.array[q + d] = v + (1.7 - v) * rm;
   }
  } else {
   const w = Math.min(
    0.7,
    k *
     sstep(0.1, 0.7, N.getX(i) * wc + N.getZ(i) * ws) *
     sstep(-0.6, 0.1, N.getY(i)) *
     sstep(0.02, 0.12, y) *
     (0.55 + 0.45 * Math.sin(((x * 9.1) / top) * 10 + y * 23) * Math.sin(((z * 8.7) / top) * 10 - y * 19))
   );
   for (let d = 0; d < 3; d++) c.array[q + d] = c0[q + d] + (ST - c0[q + d]) * w;
  }
 }
 c.needsUpdate = true;
 g.userData.wk = kk;
 lodC.delete(g);
 return true; /* rebaked: windSync redraws only then */
}
export const windG = (G, bc, sn) => {
 const [kb, kr, ri] = windK(sn),
  ST = bc ? 2.3 : 7;
 G.forEach(g => {
  if (g.b) {
   g.b.userData.ws = [0, ST, sn];
   windCol(g.b, 0, kb, ST);
  }
  for (const t of [g.t, g.l])
   if (t) {
    t.userData.ws = [1, 0, sn];
    windCol(t, 1, kr, 0, ri);
   }
 });
};
function windSync() {
 let hit = false; /* a fog commit changes K.w without moving the plaster: no GI rebuild then */
 objs.traverse(m => {
  const L = m.userData.lod,
   w = L?.geo.userData.ws;
  if (!w) return;
  hit = windCol(L.geo, w[0], windK(w[2])[w[0]], w[1], w[0] ? windK(w[2])[2] : 0) || hit;
  L.G = [L.geo];
 });
 if (!hit) return;
 CX.lodKeyReset();
 CX.lodPReset();
 dirty('scene');
}
// water: the lake basin or a painted lake's cells
export const wet = (x, z) => {
 if (S.terrain.lake && Ht(x, z) < -0.65) return true;
 const i = Math.round((x + 450) / 3), j = Math.round((z + 450) / 3);
 return i >= 0 && i < N1 && j >= 0 && j < N1 && LK?.wv?.[j * N1 + i] >= 0; /* off the grid is dry: the row index would wrap to the other edge */
};
// spatial hash over [x, z, ...] rows: q(x, z, f) visits rows in the 3×3 cells around (x, z)
import { hashQ } from './graph/lib/trackPlace.js';
export { hashQ };
export { smooth } from './graph/lib/trackPlace.js';
/* buildLife is the world graph's ground / plant sinks (main.js setLifeSink -> world.life); the pieces they ask the scene for sit here */
export function lifeClear() {
 LIFE.children.slice().forEach(c => {
  LIFE.remove(c);
  c.traverse(m => (m.isInstancedMesh ? m.dispose() : m.isMesh && m.geometry.dispose()));
 });
 lifeC = pcam.position.clone();
}
/* the grown tree layers as stand rows (forest.stands reads them through the host) */
export const lifeRows = () => {
 const ST = [];
 objs.traverse(o => {
  if (o.userData.wp && o.userData.W) ST.push({ W: o.userData.W, con: CON(o.userData.wp), sn: o.userData.wp.snow ?? 0.5, seed: o.userData.wp.seed | 0 });
 });
 return ST;
};
export function lifeStands(a) {
 if (!(a.tr || a.pl || a.un)) return null;
 const TR = [],
  O = [],
  sn = [],
  ST = [];
 objs.traverse(o => {
  if (o.userData.wp && o.userData.W) {
   const c = CON(o.userData.wp);
   sn.push(o.userData.wp.snow ?? 0.5);
   ST.push({ W: o.userData.W, con: c, sn: o.userData.wp.snow ?? 0.5, seed: o.userData.wp.seed | 0 });
   o.userData.W.forEach(w => {
    TR.push([...w, c]);
    O.push([w[0], w[1], 0.45 + w[3] * 0.012]);
   });
  }
 });
 for (const o of objs.children)
  if (['prop', 'building', 'person', 'group', 'model'].includes(o.userData.kind)) {
   const b = new THREE.Box3().setFromObject(o),
    s = b.getSize(new THREE.Vector3()),
    m = b.getCenter(new THREE.Vector3());
   O.push([m.x, m.z, Math.max(s.x, s.z) / 2 + 0.4]);
  }
 const tq = hashQ(TR, 12),
  rho = (x, z) => {
   let s = 0;
   tq(x, z, t => {
    const d2 = (x - t[0]) ** 2 + (z - t[1]) ** 2;
    if (d2 < 144) s += Math.exp(-d2 / 25) * Math.min(1.5, 0.4 + t[2] / 3);
   });
   return s;
  },
  ob = hashQ(O, 8),
  s = sn.length ? sn.reduce((a, b) => a + b) / sn.length : 0.5;
 const t0 = performance.now(),
  R_ = floorRules({ TR, ht: Ht, depth: (x, z) => snDepth(x, z, s), wet, sd: S.terrain.seed * 101 + (S.nature.reroll | 0) * 7919 });
 return { TR, ob, rho, s, R_, ST, t0 };
}
export const lifeDone = () => {
 CX.lodKeyReset();
 dirty('scene');
};
let lifeSink = null;
export const setLifeSink = f => (lifeSink = f);
export function buildLife() {
 lifeSink?.();
}
export const lifeQ = () => sched.request('life', () => (lazyW() ? lifeQ() : CX.opening() ? 0 : buildLife()), 'life'); /* 400 ms; not while a brush stroke is held: it would rebuild the tracks and plants under every pause; nor while a scene opens (main.js runs it after) */
// on commit / undo: re-well, re-plaster or rebuild only what the changed settings touch
export function natSync() {
 const a = NAT(),
  K = {
   u: a.un,
   w: [a.wd, a.ri, S.fog.on, S.fog.density].join(),
   l: JSON.stringify([S.nature, S.snowfall.on, S.snowfall.count, S.snowfall.blow, S.snowfall.drift, S.snowfall.gust, S.snowfall.wind, a.ri * rimeFog(S.fog)]) /* of the fog, LIFE reads only the rime it frosts (features/frost.js, plants.js, frostPlace): a Visibility drag in clear air or without rime rebuilds nothing */
  };
 if (NK.u != null && K.u !== NK.u) {
  objs.traverse(o => o.userData.wp && wells(o));
  dirty('scene');
 }
 if (NK.w != null && K.w !== NK.w) windSync();
 if (K.l !== NK.l) lifeQ();
 NK = K;
}
