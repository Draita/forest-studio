/* frozen copy of src/gen/frost.js before the pure half moved to src/graph/lib/frostPlace.js (imports re-pointed to a stub). ground-frost check runs it as the reference. Do not edit. */
// Hoarfrost, rime and icicles. Everything is plain vertex colours / meshes / one physical material, so the raster view and the path tracer agree.
// Rime: feathery ice that grows into the wind (WIND) in freezing fog. cardRime() whitens windward crown tips (called from main.js windCol, on the pristine colour copy);
// frostTints() whitens grass / reed tips and the windward faces of fences and benches. Icicles: tapered wavy cones with drip bulbs hung from overhang edges found by
// sampling prop / rock meshes (downward faces over open air) and from water banks (lip over a drop); one merged mesh, clear ice with milky roots.
import * as THREE from 'three';
import { mul, sstep } from '../../../src/lib/util.js';
import { WIND, SNOW, lodC } from './frost.deps.js';
const wc = Math.cos(WIND), ws = Math.sin(WIND), hx = (a, b) => Math.sin(a * 12.9898 + b * 78.233) * 43758.5453 % 1;
// crown rime 0..1: windward side, outer crown (tips / card edges), upper two thirds; ragged. x, z: tree-local; y: height / tree height; rad: crown radius
export const cardRime = (x, y, z, rad, top) => { const r = Math.hypot(x, z); return sstep(.05, .7, (x * wc + z * ws) / (r + .02 * top)) * sstep(.4, .95, r / rad) * sstep(.08, .5, y) * (.55 + .45 * Math.abs(hx(x * 40 / top, z * 40 / top + y * 9))); };
// white crystal tips from a pristine colour copy. kind 0: grass / reed blade tips (top 45%); kind 1: props, windward-facing surfaces (rot: the object's y rotation); k: strength 0..1
export function frostTint(g, k, kind, rot = 0) {
 const c = g?.attributes.color, key = k + '|' + rot; if (!c || g.userData.fk === key) return false;
 const c0 = g.userData.c0f ??= c.array.slice(), P = g.attributes.position, N = g.attributes.normal, bb = g.boundingBox ?? (g.computeBoundingBox(), g.boundingBox), top = bb.max.y - bb.min.y || 1, ca = Math.cos(WIND + rot), sa = Math.sin(WIND + rot);
 for (let i = 0; i < P.count; i++) { const q = i * 3, y = (P.getY(i) - bb.min.y) / top, n = .5 + .5 * Math.abs(hx(P.getX(i) * 53 + i, P.getZ(i) * 31 + y * 17));
  const w = Math.min(.85, k * n * (kind ? (N ? sstep(.1, .7, N.getX(i) * ca + N.getZ(i) * sa) : .3) * (.4 + .6 * sstep(.05, .7, y)) : sstep(.55, .95, y)));
  for (let d = 0; d < 3; d++) c.array[q + d] = c0[q + d] + (Math.max(c0[q + d], SNOW[d]) - c0[q + d]) * w; }
 c.needsUpdate = true; g.userData.fk = key; lodC.delete(g); return true;
}
// tint the scene's grass / reed scatters and prop meshes (fences, benches ... anything with vertex colours); k = rime strength; returns nothing, resets the LOD records
export function frostTints(objs, k) {
 objs.children.forEach(o => { const t = o.userData.kind, p = o.userData.p;
  if (t === 'prop') o.children.forEach(m => m.isMesh && m.material.vertexColors && !m.material.transmission && frostTint(m.geometry, k, 1, o.rotation.y));
  else if (t === 'scatter' && (p.type === 'dry grass' || p.type === 'reeds')) o.traverse(m => { const L = m.userData.lod; if (L && L.mat.vertexColors && frostTint(L.geo, k, 0)) L.G = [L.geo]; }); });
}
// clear ice, vertex colour for milky roots; the tracer gets real transmission (render only: raster would pay for a transmission pass)
export const ICEM = new THREE.MeshPhysicalMaterial({ vertexColors: true, color: '#e4f0f6', roughness: .2, ior: 1.31, clearcoat: .5, clearcoatRoughness: .1 });
export const frostPT = on => { const t = on ? .9 : 0; if (ICEM.transmission === t) return; Object.assign(ICEM, { transmission: t, thickness: on ? .03 : 0, attenuationDistance: on ? .15 : Infinity, roughness: on ? .08 : .2 }); ICEM.attenuationColor.set('#cfe6f2'); ICEM.needsUpdate = true; };
// voxel cloud of mesh surfaces (6 cm) so a candidate point can ask "is there air below / beside me"
const VS = .06, vk = (x, y, z) => (Math.floor(x / VS) * 73856093 ^ Math.floor(y / VS) * 19349663 ^ Math.floor(z / VS) * 83492791) | 0;
// overhang edge points of one job [[geo, matrix], ...] (world space): downward faces >= 10 cm above the ground, open air for 30 cm below, and air beside them (an edge)
function overhangs(job, Ht, rnd, cap) {
 const T = [], V = new Set(), a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3(), e1 = new THREE.Vector3(), e2 = new THREE.Vector3(), nn = new THREE.Vector3();
 for (const [g, M] of job) { const P = g.attributes.position, I = g.index?.array, n = I ? I.length : P.count;
  for (let t = 0; t < n; t += 3) { a.fromBufferAttribute(P, I ? I[t] : t).applyMatrix4(M); b.fromBufferAttribute(P, I ? I[t + 1] : t + 1).applyMatrix4(M); c.fromBufferAttribute(P, I ? I[t + 2] : t + 2).applyMatrix4(M);
   e1.subVectors(b, a); e2.subVectors(c, a); nn.crossVectors(e1, e2); const ar = nn.length() / 2, m = Math.min(16, Math.ceil(Math.sqrt(Math.max(e1.lengthSq(), e2.lengthSq())) / .05));
   for (let i = 0; i <= m; i++) for (let j = 0; i + j <= m; j++) V.add(vk(a.x + (e1.x * i + e2.x * j) / m, a.y + (e1.y * i + e2.y * j) / m, a.z + (e1.z * i + e2.z * j) / m));
   if (ar > 1e-6 && nn.y / (2 * ar) < -.55) T.push(a.clone(), b.clone(), c.clone(), ar); } }
 const out = [], D = [[1, 0], [-1, 0], [0, 1], [0, -1]]; let tries = 0;
 for (let t = 0; t < T.length && out.length < cap && tries < 4000; t += 4) { const ar = T[t + 3]; for (let s = Math.floor(ar * 600 + rnd()); s > 0 && out.length < cap && tries < 4000; s--, tries++) {
  let u = rnd(), v = rnd(); if (u + v > 1) { u = 1 - u; v = 1 - v; } const x = T[t].x + (T[t + 1].x - T[t].x) * u + (T[t + 2].x - T[t].x) * v, y = T[t].y + (T[t + 1].y - T[t].y) * u + (T[t + 2].y - T[t].y) * v, z = T[t].z + (T[t + 1].z - T[t].z) * u + (T[t + 2].z - T[t].z) * v;
  if (y - Ht(x, z) < .1) continue; let air = true; for (let d = .1; d <= .3 && air; d += .06) air = !V.has(vk(x, y - d, z));
  if (!air || !D.some(([dx, dz]) => !V.has(vk(x + dx * .09, y - .03, z + dz * .09)) && !V.has(vk(x + dx * .09, y + .03, z + dz * .09))) || out.some(o => (o[0] - x) ** 2 + (o[2] - z) ** 2 + (o[1] - y) ** 2 < .02)) continue;
  out.push([x, y - .005, z, Math.min(.4, (y - Ht(x, z)) * .9)]); } }
 out.V = V; return out;
}
// water banks within R of the camera: dry cells beside water where the ground drops away across the lip (undercut snow lip); [x, y, z, hang limit]
function banks(cam, wet, Ht, rnd, R) {
 const out = [], D = [[1, 0], [-1, 0], [0, 1], [0, -1]], S = 2;
 for (let iz = Math.floor((cam.z - R) / S); iz <= (cam.z + R) / S; iz++) for (let ix = Math.floor((cam.x - R) / S); ix <= (cam.x + R) / S; ix++) {
  const x = (ix + rnd()) * S, z = (iz + rnd()) * S; if (wet(x, z)) continue; const d = D.find(([dx, dz]) => wet(x + dx * 1.2, z + dz * 1.2)); if (!d) continue;
  let t = 0; while (t < 1.2 && !wet(x + d[0] * (t + .2), z + d[1] * (t + .2))) t += .2; const lx = x + d[0] * t, lz = z + d[1] * t, drop = Ht(lx, lz) - Ht(lx + d[0] * .5, lz + d[1] * .5);
  if (drop > .1) out.push([lx + d[0] * .05, Ht(lx, lz) - .02, lz + d[1] * .05, Math.min(.4, drop * .9)]); }
 return out;
}
// the geometry: pts [x, y, z, maxLen, seed]; radius profile with a drip bulb at the tip, wavy axis, a few degrees of lean
const PR = [[0, 1], [.2, .78], [.4, .58], [.6, .42], [.8, .26], [.93, .14], [.975, .17]], NS = 5;
function icicleGeo(pts) {
 const P = [], C = [], I = [];
 for (const [x, y, z, len, sd] of pts) { const r = mul(sd), R = Math.max(.003, len * .06 + .003), ph = r() * 6.28, lx = (r() - .5) * .08 * len, lz = (r() - .5) * .08 * len, b = P.length / 3;
  PR.forEach(([t, k], row) => { const cx = x + lx * t + Math.sin(t * 5 + ph) * len * .025 * t, cz = z + lz * t + Math.cos(t * 4 + ph) * len * .025 * t, cy = y - len * t, rr = R * k * (.9 + .2 * ((row * 7 + sd) % 3) / 3), milk = 1 - sstep(.05, .45, t) * .8;
   for (let s = 0; s < NS; s++) { const a = s / NS * 6.2832 + ph; P.push(cx + Math.cos(a) * rr, cy, cz + Math.sin(a) * rr); C.push(.55 + .45 * milk, .72 + .28 * milk, .85 + .15 * milk); } });
  P.push(x + lx + Math.sin(5 + ph) * len * .025, y - len * 1.01, z + lz + Math.cos(4 + ph) * len * .025); C.push(.7, .85, .95);
  const tip = b + PR.length * NS; for (let row = 0; row < PR.length; row++) for (let s = 0; s < NS; s++) { const a = b + row * NS + s, n = b + row * NS + (s + 1) % NS;
   if (row < PR.length - 1) I.push(a, a + NS, n, n, a + NS, n + NS); else I.push(a, tip, n); } }
 const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(C, 3)); g.setIndex(I); g.computeVertexNormals(); return g;
}
// icicle mesh for the scene: jobs = props and rock instances near the camera, plus banks; amt scales how many edges grow icicles; null when there is nothing
export function iceLife({ objs, cam, Ht, wet, amt, seed }) {
 const E = [], near = (m, R) => m.getWorldPosition(new THREE.Vector3()).distanceTo(cam) < R; objs.updateMatrixWorld(true);
 const jobs = []; objs.children.forEach(o => { const t = o.userData.kind, p = o.userData.p;
  if (t === 'prop' && near(o, 80)) jobs.push([o.children.filter(m => m.isMesh && !m.material.transmission).map(m => [m.geometry, m.matrixWorld]), 18]);
  else if (t === 'scatter' && p.type === 'rocks') o.traverse(m => { const L = m.userData.lod; if (L) L.M.map(M => new THREE.Matrix4().multiplyMatrices(o.matrixWorld, M)).filter(M => new THREE.Vector3().setFromMatrixPosition(M).distanceTo(cam) < 50).slice(0, 30).forEach(M => jobs.push([[[L.geo, M]], 6])); }); });
 jobs.forEach(([j, cap], i) => { const rnd = mul(seed + i * 131), o = overhangs(j, Ht, rnd, cap); o.forEach(q => E.push([...q, rnd(), o.V])); });
 const rb = mul(seed + 77); banks(cam, wet, Ht, rb, 60).forEach(q => E.push([q[0], q[1], q[2], q[3], rb()]));
 const pts = [], r = mul(seed + 5);
 E.forEach(([x, y, z, lim, s0, V]) => { if (r() > Math.min(1, amt)) return; for (let k = 0, n = 2 + r() * 4 | 0; k < n; k++) { const len = Math.min(lim, .02 + .38 * r() ** 2.2); if (len < .02) continue; let px = x + (r() - .5) * .14, pz = z + (r() - .5) * .14; // anchor: the jittered root must still touch the overhang surface, else hang from the edge point itself
   if (V && ![.015, .045].some(d => V.has(vk(px, y + d, pz)))) { px = x; pz = z; } pts.push([px, y + .01, pz, len, (s0 * 1e6 + k * 17 + pts.length) | 0]); } });
 if (!pts.length) return null; const m = new THREE.Mesh(icicleGeo(pts), ICEM); m.name = 'icicles'; m.castShadow = true; return m;
}
