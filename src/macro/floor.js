/* The forest floor of the 10 km map near the camera (plan: what stands on the ground under and between the trees). Two parts, neither a flat mesh:
   1 the ground shader (chunks.js groundNodes, floorNodes below): two baked nearest-feature fields over 128 m round the camera (floorField.js: the nearest trunk, the nearest dent) give each ground pixel a hollow in the
     snow round a trunk and the dents of snow dropped from boughs and of paw prints (through the normal, a slight darkening) and dark needle and bark litter near trunks (through the colour, broken up by noise).
     Inside the field a pixel pays 2 texture reads and 2 noise calls; outside it, none (the test is a branch).
   2 instanced meshes within 60 m (floorProps.js): fallen twigs (plain vertex-coloured) and the studio's own pine as seedlings, logs and stumps (forest.js pineKit), standing on the drawn ground (S.top, the window's Ht where the
     window carries the forest), sunk into the snow, never in a trunk's hollow nor in an object's reach (the rocks' winOpt: forest.js scanObjs's rule), not in the river, on rock, steep or over the treeline.
   The trunks are the forest's own: forestCore.buildChunk with the same world and river clearance. Live and Render mode use the same meshes (plain materials, traced as they are) and the same fields (tracer.js bakes
   groundNodes: the litter and the hollows' shade are in its colour; the relief is the raster's). */
import * as THREE from 'three/webgpu';
import { Fn, If, vec2, vec3, vec4, float, mix, smoothstep, texture, uniform, mx_noise_float, sqrt, cameraPosition, normalWorld, positionWorld, vertexColor, materialColor } from 'three/tsl';
import { macro, onMacro } from './world.js';
import { CHUNK, buildChunk } from './forestCore.js';
import { riverEdge } from './riverNear.js';
import { S as AS } from '../state.js';
import { Ht } from '../terrainField.js';
import { winOpt } from './rockMesh.js';
import { FS, FN, HOLLOW, DENT_R, buildField, trunkOf, dentsOf, tracksIn } from './floorField.js';
import { SHAPES, floorSites, trunkPiece } from './floorProps.js';
import { pineKit } from './forest.js';
import { snowAmt, SNOW } from './spruce.js';

const root = new THREE.Group();
root.name = 'macroFloor';
/* logs and stumps wear node materials the path tracer cannot build: their group carries noTrace itself, as main.js only takes the scene's direct children out for a render */
const kitRoot = new THREE.Group();
kitRoot.name = 'macroFloorKit';
kitRoot.userData.noTrace = true;
const R_PROPS = 60, R_TREES = 90, MOVE = 24, WIN = 450, MAXI = 1500;
let at = null, ver = -1, E = null, meshes = null, cache = new Map(), cacheKey = '', counts = { tris: 0, inst: 0 };
const mkTex = () => {
 const t = new THREE.DataTexture(new Uint8Array(FN * FN * 4), FN, FN, THREE.RGBAFormat, THREE.UnsignedByteType);
 t.minFilter = t.magFilter = THREE.NearestFilter; /* nearest: read without a sampler. A shader may hold 16 and the window ground is close to that; over it the ground is not drawn at all */
 t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping;
 t.generateMipmaps = false;
 t.needsUpdate = true;
 return t;
};
const texA = mkTex(), texB = mkTex(), floorC = uniform(new THREE.Vector2(1e9, 1e9));

/* bilinear by hand from four texels (see mkTex) */
const bil = (t, uv) => {
 const p = uv.mul(FN).sub(0.5), i = p.floor(), f = p.sub(i), at4 = (x, y) => texture(t, i.add(vec2(x + 0.5, y + 0.5)).div(FN)).level(0);
 return mix(mix(at4(0, 0), at4(1, 0), f.x), mix(at4(0, 1), at4(1, 1), f.x), f.y);
};
/* the ground shader's part: { rel: the world-space tilt of the normal (x, 0, z) the hollows and dents make, dk: darkening 0..1, lit: litter weight 0..1 }. Away from the field all three are 0. */
export const floorNodes = (P, eye = cameraPosition) => {
 /* in an Fn: If needs a shader function round it (groundNodes builds its graph outside one: without it the whole ground material failed) */
 const f = Fn(() => {
 const uv = P.xz.sub(floorC).div(FS).add(0.5), inside = uv.x.greaterThan(0.01).and(uv.x.lessThan(0.99)).and(uv.y.greaterThan(0.01)).and(uv.y.lessThan(0.99));
 const rel = vec3(0, 0, 0).toVar(), dk = float(0).toVar(), lit = float(0).toVar();
 If(inside, () => {
  const a = bil(texA, uv).toVar(), b = bil(texB, uv).toVar();
  /* the hollow round a trunk: 0.2 m deep over the hollow radius Rh, a smooth bowl; the surface tilts toward the trunk */
  const d = a.r.mul(4), Rh = a.a.mul(HOLLOW[1] - HOLLOW[0]).add(HOLLOW[0]), u = d.div(Rh).clamp(0, 1), s = smoothstep(0, 1, u),
   dT = vec2(a.g, a.b).mul(2).sub(1),
   slope = sqrt(float(1).sub(s).max(0)).mul(u.mul(float(1).sub(u))).mul(1.8).div(Rh);
  /* a dent: a bowl of radius rd, depth min(rd / 2, 9 cm), the same tilt toward its centre */
  const ub = b.r.mul(1.3), rd = b.a.mul(DENT_R).max(0.03), inD = float(1).sub(smoothstep(0.7, 1, ub)), dD = vec2(b.g, b.b).mul(2).sub(1),
   slopeD = ub.mul(float(0.18).div(rd).min(1)).mul(inD);
  const t = dT.mul(slope).add(dD.mul(slopeD));
  rel.assign(vec3(t.x, 0, t.y));
  /* litter: single dark needles and bark crumbs, dense at the trunk and thinning out to nothing (never a filled disc) */
  const lw = float(1).sub(smoothstep(0, 1, d.div(Rh.mul(0.55)))), n1 = mx_noise_float(vec3(P.x.div(0.16), 1.3, P.z.div(0.16))), n2 = mx_noise_float(vec3(P.x.div(0.012), 4.1, P.z.div(0.012))), nr = float(1).sub(smoothstep(3, 9, P.xz.sub(eye.xz).length())); /* single needles only where a pixel can show them; further off their mean, a faint grey-brown tone */
  const speck = smoothstep(0.3, 0.45, n2.add(n1.mul(0.4)).add(lw.mul(0.22)).sub(0.1)).mul(0.6), mean = lw.mul(lw).mul(n1.mul(0.6).add(0.7)).mul(0.13);
  lit.assign(mix(mean, speck, nr).mul(smoothstep(0, 0.3, lw)));
  dk.assign(float(1).sub(s).mul(0.1).add(inD.mul(0.06)).add(inD.mul(smoothstep(0.1, 0.05, rd)).mul(0.1)));
 });
 return vec4(rel.x, rel.z, dk, lit);
 })();
 return { rel: vec3(f.x, 0, f.y), dk: f.z, lit: f.w };
};

const gen = () => {
 /* rebuilt on a new world / window state */
 const gw = winOpt(), key = macro.ver + '|' + !!gw;
 if (key !== cacheKey) { cache = new Map(); cacheKey = key; }
 return gw;
};
function treesNear(cx, cz, R, gw) {
 const w = macro.world, world = { ...w, fill: !!gw, windDir: ((AS.wind?.dir ?? 0) * Math.PI) / 180 }, out = [];
 for (let ix = Math.floor((cx - R) / CHUNK); ix <= Math.floor((cx + R) / CHUNK); ix++)
  for (let iz = Math.floor((cz - R) / CHUNK); iz <= Math.floor((cz + R) / CHUNK); iz++) {
   const k = ix + ',' + iz;
   let c = cache.get(k);
   if (!c) { c = buildChunk(world, macro.S, ix, iz, E); cache.set(k, c); if (cache.size > 24) cache.delete(cache.keys().next().value); }
   for (let i = 0; i < c.n; i++) {
    const x = c.data[i * 4], z = c.data[i * 4 + 2], kk = Math.floor(c.data[i * 4 + 3] / 512) / 600;
    if (Math.abs(x - cx) < R && Math.abs(z - cz) < R && (!gw || !gw.keep.some(([a, b, r]) => (x - a) ** 2 + (z - b) ** 2 < r * r))) out.push([x, z, kk]);
   }
  }
 return out;
}
const USE = ['twig']; /* the other shapes of floorProps.js (seedling, bush, log, stump) looked like paper cones and prisms up close: off until they are the studio's own models */
const mats = () => new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.92, metalness: 0, side: THREE.DoubleSide });
/* seedlings, logs and stumps are the studio's own grown pine (forest.js pineKit): seedlings its foliage (LOD 2, every third card) and trunk at 0.6-1.5 m, half buried; logs and stumps the trunk of its bark
   mesh (floorProps.js trunkPiece) laid down / cut off, in a bark material with the pine's snow rule (spruce.js snowAmt) on top. Raster only (the pine's node materials are not traced). Built once the kit exists. */
const KMAX = { seedling: 70, log: 40, stump: 60 };
let kit = null;
function makeKit() {
 const K = pineKit();
 if (!K) return null;
 const geoOf = (t, base) => { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(t.P, 3)); g.setAttribute('normal', new THREE.BufferAttribute(t.N, 3)); g.setAttribute('color', new THREE.BufferAttribute(t.C, 3)); g.setIndex(new THREE.BufferAttribute(t.I, 1)); g.computeBoundingSphere(); return g; };
 const B = K.bark.G[0], piece = y => { const t = trunkPiece(B.attributes.position.array, B.attributes.normal.array, B.attributes.color.array, B.index.array, y); return t && { geo: geoOf(t), h: t.h, r: t.r }; };
 const stem = piece(15), logP = piece(8), stP = piece(0.8);
 if (!stem || !logP || !stP) return null;
 const F = K.fol.G[2], I = F.index.array, o = [];
 for (let i = 0; i + 5 < I.length; i += 6) if (((i / 6) | 0) % 3 === 0) o.push(I[i], I[i + 1], I[i + 2], I[i + 3], I[i + 4], I[i + 5]);
 const fol = new THREE.BufferGeometry();
 for (const a in F.attributes) fol.setAttribute(a, F.attributes[a]);
 fol.setIndex(o);
 fol.computeBoundingSphere();
 const bm = K.bark.mat.clone();
 bm.colorNode = vec4(mix(materialColor.rgb, SNOW.div(vertexColor().rgb.max(0.05)), snowAmt(normalWorld.y, positionWorld)), 1); /* the pine's snow rule; the vertex colour multiplies afterwards, so it is divided out of the snow */
 const mk = (geo, mat, n, name, tris) => {
  const m = new THREE.InstancedMesh(geo, mat, n);
  m.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(n * 3).fill(1), 3);
  m.count = 0;
  m.frustumCulled = false;
  m.receiveShadow = true;
  m.name = 'macroFloor-' + name;
  m.userData.tris = tris;
  kitRoot.add(m);
  return m;
 };
 return {
  H: K.H, logH: logP.h, stH: stP.h,
  seedFol: mk(fol, K.fol.mat, KMAX.seedling, 'seedling-fol', o.length / 3),
  seedBark: mk(stem.geo, K.bark.mat, KMAX.seedling, 'seedling-bark', stem.geo.index.count / 3),
  log: mk(logP.geo, bm, KMAX.log, 'log', logP.geo.index.count / 3),
  stump: mk(stP.geo, bm, KMAX.stump, 'stump', stP.geo.index.count / 3)
 };
}
function make() {
 const sh = SHAPES(), M = mats(), o = {};
 for (const [k, g] of Object.entries(sh).filter(([k]) => USE.includes(k))) {
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(g.P, 3));
  geo.setAttribute('normal', new THREE.BufferAttribute(g.N, 3));
  geo.setAttribute('color', new THREE.BufferAttribute(g.C, 3));
  geo.setIndex(new THREE.BufferAttribute(g.I, 1));
  geo.computeBoundingSphere();
  const m = new THREE.InstancedMesh(geo, M, MAXI);
  m.count = 0;
  m.frustumCulled = false;
  m.name = 'macroFloor-' + k;
  m.userData.tris = g.I.length / 3;
  root.add(m);
  o[k] = m;
 }
 return o;
}
const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), q2 = new THREE.Quaternion(), p = new THREE.Vector3(), sc = new THREE.Vector3(), Y = new THREE.Vector3(0, 1, 0), Z = new THREE.Vector3(0, 0, 1);
const lay = new THREE.Quaternion().setFromAxisAngle(Z, Math.PI / 2); /* the geometry's +y turned to +x: lying */

/* the field and the props round (cx, cz) (scene coordinates). Call when the camera has moved MOVE m, the world changed, or Render mode starts. */
export function floorUpdate(cx, cz) {
 const S = macro.S;
 if (!S || !macro.world?.on) return void (root.visible = kitRoot.visible = false);
 root.visible = kitRoot.visible = true;
 meshes ??= make();
 if (ver !== macro.ver) { ver = macro.ver; E = riverEdge(macro.grid?.rl, macro.world.wx, macro.world.wz); }
 const gw = gen(), top = S.top ?? S.M, TL = macro.world.treeline ?? 1800;
 cx = Math.round(cx / 8) * 8;
 cz = Math.round(cz / 8) * 8;
 at = [cx, cz];
 const trees = treesNear(cx, cz, R_TREES, gw), trunks = trees.map(([x, z, k]) => trunkOf(x, z, k)), dents = [];
 for (const [x, z, k] of trees) if (Math.abs(x - cx) < FS / 2 + 3 && Math.abs(z - cz) < FS / 2 + 3) dents.push(...dentsOf(x, z, k));
 dents.push(...tracksIn(cx - FS / 2, cz - FS / 2, cx + FS / 2, cz + FS / 2));
 const f = buildField(trunks.filter(t => Math.abs(t[0] - cx) < FS / 2 + 5 && Math.abs(t[1] - cz) < FS / 2 + 5), dents, cx, cz);
 texA.image.data.set(f.A);
 texB.image.data.set(f.B);
 texA.needsUpdate = texB.needsUpdate = true;
 floorC.value.set(cx + macro.world.wx, cz + macro.world.wz);
 /* where a prop may stand: the drawn ground's height, or NaN */
 const accept = (x, z) => {
  const inWin = Math.max(Math.abs(x), Math.abs(z)) < WIN;
  if (inWin && (!gw || gw.keep.some(([a, b, r]) => (x - a) ** 2 + (z - b) ** 2 < r * r))) return NaN;
  if (E(x, z) < 4) return NaN;
  if (Math.hypot(S.M(x + 2, z) - S.M(x - 2, z), S.M(x, z + 2) - S.M(x, z - 2)) / 4 > 0.55) return NaN;
  if (S.alt(x, z) > TL - 30) return NaN;
  if (S.rock && S.rock(x, z) > 0.4) return NaN;
  return inWin ? Ht(x, z) : top(x, z);
 };
 const sites = floorSites(trunks, cx, cz, R_PROPS, accept, 1);
 let tris = 0, inst = 0;
 const putK = (m, list, fn) => {
  for (let i = 0; i < list.length; i++) m.setMatrixAt(i, fn(list[i]));
  m.count = list.length;
  m.instanceMatrix.needsUpdate = true;
  tris += list.length * m.userData.tris;
  inst += list.length;
 };
 const put = (name, list, fn) => {
  const m = meshes[name];
  if (!m) return;
  const n = Math.min(MAXI, list.length);
  for (let i = 0; i < n; i++) m.setMatrixAt(i, fn(list[i]));
  m.count = n;
  m.instanceMatrix.needsUpdate = true;
  tris += n * m.userData.tris;
  inst += n;
 };
 put('twig', sites.twig, ([x, y, z, yaw, len]) => (q.setFromAxisAngle(Y, yaw).multiply(lay), m4.compose(p.set(x - Math.cos(yaw) * len * 0.5, y + 0.01, z + Math.sin(yaw) * len * 0.5), q, sc.set(0.018, len, 0.018))));
 kit ??= makeKit();
 if (kit) {
  const near = list => list.map(a => [a, (a[0] - cx) ** 2 + (a[2] - cz) ** 2]).sort((a, b) => a[1] - b[1]).map(a => a[0]);
  putK(kit.seedFol, near(sites.seedling).slice(0, KMAX.seedling), ([x, y, z, yaw, hh]) => (q.setFromAxisAngle(Y, yaw), m4.compose(p.set(x, y - 0.45 * hh, z), q, sc.setScalar(hh / kit.H))));
  putK(kit.seedBark, near(sites.seedling).slice(0, KMAX.seedling), ([x, y, z, yaw, hh]) => (q.setFromAxisAngle(Y, yaw), m4.compose(p.set(x, y - 0.45 * hh, z), q, sc.setScalar(hh / kit.H))));
  putK(kit.log, near(sites.log).slice(0, KMAX.log), ([x, y, z, yaw, len, r]) => (q.setFromAxisAngle(Y, yaw).multiply(lay), m4.compose(p.set(x - Math.cos(yaw) * len * 0.5, y + r * 0.5, z + Math.sin(yaw) * len * 0.5), q, sc.set(r / 0.31, len / kit.logH, r / 0.31))));
  putK(kit.stump, near(sites.stump).slice(0, KMAX.stump), ([x, y, z, yaw, hh, r]) => (q.setFromAxisAngle(Y, yaw), m4.compose(p.set(x, y - 0.15 * hh, z), q, sc.set(r / 0.31, hh / kit.stH, r / 0.31))));
 }
 counts = { tris, inst, trunks: trunks.length, dents: dents.length };
 macro.floorStats = counts;
 void q2;
}
/* per frame (chunks.js updateChunks): true when the floor was rebuilt */
export function floorFollow(cam) {
 if (!macro.S || !macro.world?.on) return false;
 const { x, z } = cam.position;
 if (at && ver === macro.ver && Math.hypot(x - at[0], z - at[1]) <= MOVE && (kit || !pineKit())) return false;
 floorUpdate(x, z);
 return true;
}
export const initFloor = scene => {
 scene.add(root, kitRoot);
 root.visible = kitRoot.visible = false;
 onMacro(() => ((at = null), (root.visible = kitRoot.visible = !!macro.S && !!macro.world?.on)));
};
