/* The forest floor of the 10 km map near the camera (plan: what stands on the ground under and between the trees). One part, no mesh:
   1 the ground shader (chunks.js groundNodes, floorNodes below): two baked nearest-feature fields over 128 m round the camera (floorField.js: the nearest trunk, the nearest dent) give each ground pixel a hollow in the
     snow round a trunk and the dents of snow dropped from boughs and of paw prints (through the normal, a slight darkening) and dark needle and bark litter near trunks (through the colour, broken up by noise).
     Inside the field a pixel pays 2 texture reads and 2 noise calls; outside it, none (the test is a branch).
   The trunks are the forest's own: forestCore.buildChunk with the same world and river clearance. Live and Render mode use the same fields (tracer.js bakes
   groundNodes: the litter and the hollows' shade are in its colour; the relief is the raster's). */
import * as THREE from 'three/webgpu';
import { Fn, If, vec2, vec3, vec4, float, mix, smoothstep, texture, uniform, mx_noise_float, sqrt, cameraPosition, normalWorld, positionWorld, vertexColor, materialColor } from 'three/tsl';
import { macro, onMacro } from './world.js';
import { buildChunk, treesFrom } from './forestCore.js';
import { riverEdge } from './riverNear.js';
import { S as AS } from '../state.js';
import { winOpt } from './rockMesh.js';
import { FS, FN, HOLLOW, DENT_R, buildFieldG, trunkOf, dentsOf, tracksIn } from './floorField.js';

const R_TREES = 90, MOVE = 24;
let at = null, ver = -1, E = null, cache = new Map(), cacheKey = '', counts = { trunks: 0, dents: 0 };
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
/* the forest's own loaded chunks (forest.js floorTrees hands them over): the litter reads the trees from them and never plants a chunk on the main thread. A chunk the forest's workers have not delivered yet
   is left out and kept in `lacks`: floorFollow rebuilds the field when one of those has arrived, at most every 300 ms. Render mode (full) cannot wait and plants them itself (same result as the planting once all of them are in: the same buildChunk, the worker's, before the window fit) */
let src = null, lacks = [], tryAt = 0;
export const floorTrees = (get, has) => (src = get ? { get, has } : null);
export function treesNear(cx, cz, R, gw, full) {
 const w = macro.world, world = { ...w, fill: !!gw, windDir: ((AS.wind?.dir ?? 0) * Math.PI) / 180 };
 const get = (ix, iz) => {
  const r = src?.get(ix, iz);
  if (r) return { n: r.n, data: r.o ?? r.data };
  if (src && !full) return null;
  const k = ix + ',' + iz;
  let c = cache.get(k);
  if (!c) { c = buildChunk(world, macro.S, ix, iz, E); cache.set(k, c); if (cache.size > 24) cache.delete(cache.keys().next().value); }
  return c;
 };
 const out = treesFrom(get, cx, cz, R, gw?.keep);
 lacks = out.lack;
 tryAt = performance.now();
 return out;
}
/* the field round (cx, cz) (scene coordinates). Call when the camera has moved MOVE m, the world changed, or Render mode starts. */
export function floorUpdate(cx, cz, full) {
 job = null;
 const g = floorBuild(cx, cz, full);
 while (!g.next().done);
}
let job = null; /* the field under way (floorFollow); the old one stays on the ground until it is done */
function* floorBuild(cx, cz, full) {
 const S = macro.S;
 if (!S || !macro.world?.on) return;
 if (ver !== macro.ver) { ver = macro.ver; E = riverEdge(macro.grid?.rl, macro.world.wx, macro.world.wz); }
 const gw = gen();
 cx = Math.round(cx / 8) * 8;
 cz = Math.round(cz / 8) * 8;
 at = [cx, cz];
 const trees = treesNear(cx, cz, R_TREES, gw, full), trunks = trees.map(([x, z, k]) => trunkOf(x, z, k)), dents = [];
 for (const [x, z, k] of trees) if (Math.abs(x - cx) < FS / 2 + 3 && Math.abs(z - cz) < FS / 2 + 3) dents.push(...dentsOf(x, z, k));
 dents.push(...tracksIn(cx - FS / 2, cz - FS / 2, cx + FS / 2, cz + FS / 2));
 const f = yield* buildFieldG(trunks.filter(t => Math.abs(t[0] - cx) < FS / 2 + 5 && Math.abs(t[1] - cz) < FS / 2 + 5), dents, cx, cz);
 texA.image.data.set(f.A);
 texB.image.data.set(f.B);
 texA.needsUpdate = texB.needsUpdate = true;
 floorC.value.set(cx + macro.world.wx, cz + macro.world.wz);
 counts = { trunks: trunks.length, dents: dents.length };
 macro.floorStats = counts;
}
const FLOOR_MS = 4;
/* per frame (chunks.js updateChunks), at most FLOOR_MS: true when a new floor is in place */
export function floorFollow(cam) {
 if (!macro.S || !macro.world?.on) return false;
 const { x, z } = cam.position;
 if (job && job.ver !== macro.ver) job = null;
 if (!job && at && ver === macro.ver && Math.hypot(x - at[0], z - at[1]) <= MOVE && !(lacks.length && src && performance.now() - tryAt > 300 && lacks.some(([ix, iz]) => src.has(ix, iz)))) return false;
 job ??= { ver: macro.ver, g: floorBuild(x, z) };
 const t0 = performance.now();
 while (performance.now() - t0 < FLOOR_MS) if (job.g.next().done) { job = null; return true; }
 return false;
}
export const initFloor = () => onMacro(() => (at = null));
