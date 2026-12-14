/*
 * streetProps.js - lamps and street furniture for the street layer: plain BufferGeometry, merged per material key (the same keys as PM in propmats.js, so propMesh builds
 * them and the path tracer reads plain materials). Every maker returns a prop in the shape propMake uses: { g: { key: BufferGeometry }, r: radius, lt: bulb position | null, lk: 'warm'|'cool' }.
 * Local frame: y = 0 on the ground, front = +z (the sink yaws it to face the street).
 *
 * Credits: the instanced post + arm + luminaire builder pattern of three.js r187 examples/jsm/generators/city/StreetlightGenerator.js, BenchGenerator.js, HydrantGenerator.js,
 * CarGenerator.js (MIT), reduced to our box / lathe parts; the lathe profiles for barrels, bollards and fountain basins follow Infinigen's tableware/jar.py, can.py, bottle.py
 * profile approach (princeton-vl/infinigen, BSD-3-Clause). The old-town lantern posts, wall lanterns, hanging lamps and the fountain are our own profiles (no open-source
 * code exists for them). Bench, woodpile, sled and signpost reuse the existing props (props.js propMake).
 */
import * as THREE from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { propMake } from './props.js';
import { mul } from '../lib/util.js';

const V3 = THREE.Vector3;
const lin = c => c.map(x => x ** 2.2);
const KEEP = ['position', 'normal', 'uv', 'color'];
/* a part: geometry g into key k, scaled s, rotated rx / rz / ry, moved to p; colour c is sRGB 0..1 (not for snow, which is tinted in the sink) */
const put = (G, k, g, { p = [0, 0, 0], ry = 0, rx = 0, rz = 0, s = [1, 1, 1], c = [1, 1, 1] } = {}) => {
 for (const a in g.attributes) if (!KEEP.includes(a)) g.deleteAttribute(a);
 if (g.index) g = g.toNonIndexed();
 if (!g.attributes.normal) g.computeVertexNormals();
 g.scale(...s);
 if (rx) g.rotateX(rx);
 if (rz) g.rotateZ(rz);
 if (ry) g.rotateY(ry);
 g.translate(...p);
 g.computeVertexNormals();
 const P = g.attributes.position;
 const N = g.attributes.normal;
 const n = P.count;
 const col = new Float32Array(n * 3);
 const cc = k === 'rsnow' ? c : lin(c);
 for (let i = 0; i < n; i++) col.set(cc, i * 3);
 g.setAttribute('color', new THREE.BufferAttribute(col, 3));
 {
  const U = new Float32Array(n * 2);
  for (let i = 0; i < n; i++) {
   const ax = Math.abs(N.getX(i));
   const ay = Math.abs(N.getY(i));
   const az = Math.abs(N.getZ(i));
   const q = ay > ax && ay > az ? [P.getX(i), P.getZ(i)] : ax > az ? [P.getZ(i), P.getY(i)] : [P.getX(i), P.getY(i)];
   U.set(q, i * 2);
  }
  g.setAttribute('uv', new THREE.BufferAttribute(U, 2));
 }
 (G.parts[k] ??= []).push(g);
 return g;
};
const fin = G => {
 for (const k in G.parts) G.g[k] = mergeGeometries(G.parts[k]);
 delete G.parts;
 return G;
};
const newG = (r = 1) => ({ g: {}, parts: {}, r, lt: null, lk: 'warm' });
const cyl = (r0, r1, h, seg = 12, open = false) => new THREE.CylinderGeometry(r1, r0, h, seg, 1, open).translate(0, h / 2, 0);
const box = (w, h, d) => new THREE.BoxGeometry(w, h, d).translate(0, h / 2, 0);
const lathe = (pts, seg = 16) =>
 new THREE.LatheGeometry(
  pts.map(([r, y]) => new THREE.Vector2(r, y)),
  seg
 );
const tube = (pts, r, seg = 20, rad = 6) =>
 new THREE.TubeGeometry(
  new THREE.CatmullRomCurve3(pts.map(p => new V3(...p))),
  seg,
  r,
  rad,
  false
 );
const ball = (r, ws = 10, hs = 8) => new THREE.SphereGeometry(r, ws, hs);
/* a flattened lump of snow, centre p, half-sizes (w, h, d) */
const snow = (G, p, w, h, d, ry = 0) => put(G, 'rsnow', ball(1, 10, 6), { p, ry, s: [w, h, d] });
const IRON = [0.62, 0.68, 0.62];
const DARK = [0.16, 0.17, 0.18];
const BLACK = [0.07, 0.07, 0.08];

/* ---------- old lamps ---------- */
/* a lantern: four glass panes round a frosted bulb on a tapered cap, with a snow cap; (x, y, z) = bulb centre, k = scale */
function lantern(G, x, y, z, k = 1, snowOn = true) {
 const q4 = g => g.rotateY(Math.PI / 4);
 put(G, 'glass', q4(new THREE.CylinderGeometry(0.16 * k, 0.11 * k, 0.34 * k, 4, 1, true)), { p: [x, y + 0.05 * k, z] });
 for (const [a, b] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) {
  const t = tube([[x + 0.11 * k * a * 0.707, y - 0.12 * k, z + 0.11 * k * b * 0.707], [x + 0.16 * k * a * 0.707, y + 0.22 * k, z + 0.16 * k * b * 0.707]], 0.012 * k, 2, 4);
  put(G, 'paint', t, { c: IRON });
 }
 put(G, 'paint', q4(new THREE.CylinderGeometry(0.19 * k, 0.17 * k, 0.03 * k, 4)), { p: [x, y + 0.235 * k, z], c: IRON });
 put(G, 'paint', q4(new THREE.CylinderGeometry(0.02 * k, 0.25 * k, 0.17 * k, 4)), { p: [x, y + 0.335 * k, z], c: IRON });
 put(G, 'paint', ball(0.03 * k, 8, 6), { p: [x, y + 0.45 * k, z], c: IRON });
 put(G, 'paint', q4(new THREE.CylinderGeometry(0.14 * k, 0.17 * k, 0.03 * k, 4)), { p: [x, y - 0.14 * k, z], c: IRON });
 put(G, 'steel', cyl(0.026 * k, 0.022 * k, 0.05 * k, 10), { p: [x, y - 0.12 * k, z], c: [0.45, 0.45, 0.45] });
 put(G, 'bulb', ball(0.045 * k, 14, 10), { p: [x, y, z], s: [1, 1.35, 1], c: [1, 0.97, 0.9] });
 if (snowOn) snow(G, [x, y + 0.3 * k, z], 0.17 * k, 0.05 * k, 0.17 * k);
}
function lanternPost(seed) {
 const r = mul(seed * 77 + 3);
 const G = newG(0.3);
 const H = 3.1 + r() * 0.6;
 /* cast-iron profile: stepped plinth, ogee base, collar rings, tapering shaft, bracket-cup under the lantern */
 put(G, 'paint', lathe([[0.2, 0], [0.2, 0.12], [0.16, 0.16], [0.15, 0.3], [0.1, 0.38], [0.085, 0.55], [0.095, 0.6], [0.07, 0.66], [0.05, 0.75], [0.045, H - 0.2], [0.065, H - 0.14], [0.065, H - 0.08], [0.04, H - 0.02], [0.12, H + 0.05], [0.0, H + 0.1]], 12), { c: IRON });
 put(G, 'paint', cyl(0.07, 0.07, 0.025, 12), { p: [0, 1.4, 0], c: IRON });
 /* ladder bar and scrolled brackets */
 put(G, 'paint', box(0.6, 0.025, 0.025), { p: [0, H - 0.55, 0], c: IRON });
 for (const sd of [-1, 1]) put(G, 'paint', tube([[sd * 0.04, H - 0.7, 0], [sd * 0.16, H - 0.6, 0], [sd * 0.2, H - 0.45, 0]], 0.011, 6, 4), { c: IRON });
 const y0 = H + 0.22;
 lantern(G, 0, y0, 0, 1, true);
 G.lt = [0, y0, 0];
 return fin(G);
}
function wallLantern(seed) {
 const G = newG(0.4);
 const y = 2.7;
 put(G, 'paint', box(0.12, 0.34, 0.025), { p: [0, y - 0.28, 0.0125], c: IRON });
 put(G, 'paint', tube([[0, y - 0.2, 0.02], [0, y - 0.18, 0.24], [0, y - 0.05, 0.3]], 0.016, 8, 5), { c: IRON });
 put(G, 'paint', tube([[0, y - 0.3, 0.02], [0, y - 0.28, 0.14], [0, y - 0.1, 0.27]], 0.011, 8, 4), { c: IRON });
 lantern(G, 0, y + 0.05, 0.36, 0.7, true);
 G.lt = [0, y + 0.05, 0.36];
 return fin(G);
}
/* a wire across a lane with a lantern hanging at its middle; local x = across the lane, span = wire length */
function hangingLamp(span) {
 const G = newG(span / 2);
 const h = 5.1;
 const sag = Math.min(0.55, 0.06 * span);
 const wire = [...Array(9)].map((_, i) => {
  const t = i / 8;
  return [(t - 0.5) * span, h - sag * 4 * t * (1 - t), 0];
 });
 put(G, 'steel', tube(wire, 0.007, 16, 4), { c: [0.2, 0.2, 0.22] });
 for (const sd of [-1, 1]) put(G, 'paint', box(0.1, 0.1, 0.04), { p: [sd * span * 0.5, h - 0.05, 0], c: IRON });
 const hy = h - sag - 0.12;
 put(G, 'steel', cyl(0.006, 0.006, 0.34, 4), { p: [0, hy - 0.34, 0], c: [0.2, 0.2, 0.22] });
 put(G, 'steel', tube([[0, hy - 0.05, 0.0], [0.0, hy + 0.0, 0.0]], 0.01, 2, 4), { c: DARK });
 lantern(G, 0, hy - 0.58, 0, 0.8, true);
 G.lt = [0, hy - 0.58, 0];
 return fin(G);
}
/* ---------- modern lights ---------- */
function ledPole(seed) {
 const G = newG(0.5);
 const H = 8;
 put(G, 'steel', lathe([[0.16, 0], [0.16, 0.05], [0.1, 0.12], [0.075, 0.2], [0.05, H - 0.3], [0.045, H]], 10), { c: [0.55, 0.56, 0.58] });
 const arm = [[0, H - 0.1, 0], [0, H + 0.45, 0.5], [0, H + 0.5, 1.4], [0, H + 0.3, 2.1]];
 put(G, 'steel', tube(arm, 0.04, 20, 6), { c: [0.55, 0.56, 0.58] });
 put(G, 'steel', ball(1, 12, 8), { p: [0, H + 0.2, 2.2], s: [0.28, 0.1, 0.55], c: [0.5, 0.5, 0.52] });
 put(G, 'led', box(0.4, 0.02, 0.8), { p: [0, H + 0.09, 2.2], c: [1, 1, 1] });
 snow(G, [0, H + 0.34, 2.2], 0.26, 0.03, 0.5);
 G.lt = [0, H + 0.05, 2.2];
 G.lk = 'cool';
 return fin(G);
}
function plazaLamp() {
 const G = newG(0.4);
 put(G, 'steel', lathe([[0.14, 0], [0.14, 0.08], [0.07, 0.2], [0.05, 4.1], [0.1, 4.2]], 10), { c: [0.2, 0.21, 0.22] });
 put(G, 'led', ball(0.26, 14, 10), { p: [0, 4.5, 0], c: [1, 1, 1] });
 put(G, 'steel', cyl(0.16, 0.2, 0.06, 12), { p: [0, 4.78, 0], c: [0.2, 0.21, 0.22] });
 snow(G, [0, 4.84, 0], 0.2, 0.04, 0.2);
 G.lt = [0, 4.5, 0];
 G.lk = 'cool';
 return fin(G);
}
function trafficLight() {
 const G = newG(0.5);
 put(G, 'steel', lathe([[0.15, 0], [0.15, 0.06], [0.07, 0.15], [0.055, 4.8]], 10), { c: [0.45, 0.46, 0.48] });
 put(G, 'steel', tube([[0, 4.6, 0], [0, 5.1, 0.5], [0, 5.15, 1.6]], 0.035, 12, 6), { c: [0.45, 0.46, 0.48] });
 const head = (x, y, z) => {
  put(G, 'plain', box(0.34, 0.95, 0.28), { p: [x, y, z], c: [0.05, 0.05, 0.05] });
  [['tred', 0.31], ['tamber', 0], ['tgreen', -0.31]].forEach(([k, dy]) => {
   put(G, k, cyl(0.1, 0.1, 0.03, 14), { p: [x, y + 0.475 + dy, z + 0.14], rx: Math.PI / 2, c: [1, 1, 1] });
   put(G, 'plain', cyl(0.14, 0.14, 0.12, 12, true), { p: [x, y + 0.475 + dy, z + 0.2], rx: Math.PI / 2, c: [0.05, 0.05, 0.05] });
  });
  snow(G, [x, y + 0.97, z], 0.18, 0.03, 0.15);
 };
 head(0, 4.1, 1.4);
 head(0, 2.4, 0.2);
 G.lt = [0, 4.6, 1.5];
 G.lk = 'cool';
 return fin(G);
}
/* ---------- furniture ---------- */
function bollard(modern) {
 const G = newG(0.3);
 if (modern) {
  put(G, 'steel', cyl(0.09, 0.09, 0.95, 12), { c: [0.25, 0.26, 0.28] });
  put(G, 'plain', cyl(0.095, 0.095, 0.1, 12), { p: [0, 0.7, 0], c: [0.85, 0.82, 0.2] });
  snow(G, [0, 0.96, 0], 0.09, 0.03, 0.09);
 } else {
  put(G, 'rock', lathe([[0.2, 0], [0.18, 0.1], [0.16, 0.7], [0.17, 0.74], [0.12, 0.82], [0.0, 0.86]], 14), { c: [0.75, 0.74, 0.72] });
  snow(G, [0, 0.82, 0], 0.13, 0.04, 0.13);
 }
 return fin(G);
}
function fountain() {
 const G = newG(2.4);
 /* octagonal stone basin: outer wall, rim, inner wall, frozen water, central column with two bowls, icicles under the upper bowl rim */
 put(G, 'rock', lathe([[2.0, 0], [2.05, 0.1], [2.0, 0.55], [2.12, 0.6], [2.12, 0.72], [1.9, 0.74], [1.85, 0.5], [1.7, 0.45]], 16), { c: [0.78, 0.77, 0.75] });
 put(G, 'ice', cyl(1.86, 1.86, 0.04, 24), { p: [0, 0.48, 0], c: [0.62, 0.78, 0.88] });
 put(G, 'rock', lathe([[0.4, 0], [0.3, 0.1], [0.22, 0.6], [0.3, 0.7], [0.3, 1.2], [0.2, 1.4], [0.55, 1.5], [0.85, 1.7], [0.8, 1.8], [0.5, 1.72], [0.1, 1.62], [0.1, 1.9], [0.14, 2.1], [0.0, 2.25]], 16), { p: [0, 0.5, 0], c: [0.78, 0.77, 0.75] });
 for (let i = 0; i < 14; i++) {
  const a = (i / 14) * 6.2832;
  const L = 0.12 + 0.26 * Math.abs(Math.sin(i * 12.9898));
  put(G, 'ice', new THREE.ConeGeometry(0.035, L, 5).rotateX(Math.PI), { p: [Math.cos(a) * 0.8, 2.18 - L / 2 - 0.05, Math.sin(a) * 0.8], c: [0.7, 0.85, 0.95] });
 }
 put(G, 'rsnow', new THREE.TorusGeometry(2.0, 0.1, 6, 28).rotateX(Math.PI / 2), { p: [0, 1.28, 0], s: [1.0, 0.5, 1.0] });
 put(G, 'rsnow', ball(1, 14, 6), { p: [0, 2.34, 0], s: [0.78, 0.09, 0.78] });
 put(G, 'rsnow', ball(1, 14, 6), { p: [0, 1.04, 0], s: [1.2, 0.11, 1.2] });
 put(G, 'ice', cyl(0.78, 0.78, 0.03, 18), { p: [0, 2.28, 0], c: [0.62, 0.78, 0.88] });
 return fin(G);
}
function barrel(seed) {
 const r = mul(seed * 31 + 5);
 const G = newG(0.5);
 const H = 0.85 + r() * 0.1;
 put(G, 'plank', lathe([[0.0, 0], [0.26, 0], [0.31, H * 0.5], [0.26, H], [0.0, H]], 14), { c: [0.85, 0.72, 0.55] });
 for (const y of [0.08, 0.28, H - 0.28, H - 0.08]) put(G, 'steel', lathe([[0.265 + 0.05 * Math.sin((y / H) * 3.14), y - 0.015], [0.275 + 0.05 * Math.sin((y / H) * 3.14), y + 0.015]], 14).scale(1.03, 1, 1.03), { c: [0.18, 0.18, 0.2] });
 snow(G, [0, H + 0.01, 0], 0.23, 0.045, 0.23);
 return fin(G);
}
function crate(seed) {
 const r = mul(seed * 53 + 9);
 const G = newG(0.5);
 const w = 0.6 + r() * 0.2;
 put(G, 'plank', box(w, 0.5, w * 0.8), { c: [0.82, 0.7, 0.55], ry: (r() - 0.5) * 0.3 });
 put(G, 'plank', box(w * 0.8, 0.4, w * 0.7), { p: [0.05, 0.5, 0.0], c: [0.76, 0.65, 0.5], ry: 0.4 + r() * 0.3 });
 snow(G, [0.05, 0.9, 0], w * 0.38, 0.05, w * 0.33);
 return fin(G);
}
function handcart() {
 const G = newG(1);
 put(G, 'plank', box(1.3, 0.1, 0.8), { p: [0, 0.5, 0], c: [0.7, 0.58, 0.45] });
 for (const sd of [-1, 1]) {
  put(G, 'plank', box(1.3, 0.3, 0.05), { p: [0, 0.6, sd * 0.4], c: [0.7, 0.58, 0.45] });
  put(G, 'plank', cyl(0.5, 0.5, 0.06, 16), { p: [0, 0.5, sd * 0.47], rx: Math.PI / 2, c: [0.55, 0.45, 0.35] });
  put(G, 'plank', box(1.2, 0.04, 0.04), { p: [-1.2, 0.8, sd * 0.3], rz: 0.1, c: [0.6, 0.5, 0.4] });
 }
 snow(G, [0, 0.62, 0], 0.55, 0.12, 0.34);
 return fin(G);
}
function stall(seed) {
 const r = mul(seed * 17 + 1);
 const G = newG(1.8);
 const [w, d, H] = [2.6, 1.6, 2.35];
 const wood = [0.55 + 0.08 * r(), 0.43 + 0.06 * r(), 0.32];
 const plank = [0.62, 0.5, 0.38];
 /* wooden frame: four posts (front ones taller), a back wall of boards, a counter board on a plank front, cross braces */
 for (const [x, z] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) put(G, 'plank', box(0.09, H - (z < 0 ? 0.3 : 0), 0.09), { p: [(x * w) / 2, 0, (z * d) / 2], c: wood });
 for (let i = 0; i < 7; i++) put(G, 'plank', box(w / 7 - 0.01, H - 0.55, 0.03), { p: [-w / 2 + (i + 0.5) * (w / 7), 0.2, -d / 2], c: [wood[0] * (0.85 + 0.2 * r()), wood[1] * (0.85 + 0.2 * r()), wood[2]] });
 for (const sd of [-1, 1]) put(G, 'plank', box(0.05, 0.06, d), { p: [sd * (w / 2), 1.0, 0], c: wood });
 put(G, 'plank', box(w + 0.1, 0.07, 0.55), { p: [0, 0.95, d / 2 - 0.05], c: plank });
 put(G, 'plank', box(w, 0.92, 0.05), { p: [0, 0, d / 2 + 0.2], c: wood });
 put(G, 'plank', box(w, 0.06, d - 0.1), { p: [0, 0.0, 0], c: wood });
 /* pitched roof, ridge along x: two panels, canvas stripes or planks, with snow loaded on each */
 const ha = 0.3;
 const ov = d / 2 + 0.28;
 const Hr = H + 0.3;
 const canvas = r() < 0.65;
 const stripe = r() < 0.5 ? [0.66, 0.17, 0.14] : [0.2, 0.34, 0.48];
 const L = ov / Math.cos(ha);
 for (const sd of [1, -1]) {
  const yc = Hr - (Math.tan(ha) * ov) / 2;
  const zc = (sd * ov) / 2;
  if (canvas) {
   for (let i = 0; i < 8; i++) {
    const x = -w / 2 - 0.1 + (i + 0.5) * ((w + 0.2) / 8);
    put(G, 'plain', new THREE.BoxGeometry((w + 0.2) / 8, 0.025, L), { p: [x, yc, zc], rx: sd * ha, c: i % 2 ? [0.88, 0.85, 0.78] : stripe });
   }
  } else {
   for (let i = 0; i < 6; i++) {
    const x = -w / 2 - 0.1 + (i + 0.5) * ((w + 0.2) / 6);
    put(G, 'plank', new THREE.BoxGeometry((w + 0.2) / 6 - 0.012, 0.04, L), { p: [x, yc, zc], rx: sd * ha, c: [0.5 + 0.1 * r(), 0.4 + 0.06 * r(), 0.3] });
   }
  }
  put(G, 'rsnow', ball(1, 12, 6), { p: [0, yc + 0.045, zc], rx: sd * ha, s: [w * 0.55, 0.08 + 0.04 * r(), L * 0.47] });
 }
 put(G, 'plank', box(w + 0.2, 0.06, 0.08), { p: [0, Hr - 0.03, 0], c: wood });
 /* goods on the counter, something hanging from the front beam */
 for (const c of [[-0.8, 0.0], [-0.1, 0.1], [0.7, -0.05]]) put(G, 'plank', box(0.34, 0.2, 0.3), { p: [c[0], 0.98, d / 2 + c[1]], c: [0.8, 0.68, 0.5], ry: (r() - 0.5) * 0.5 });
 for (let i = 0; i < 3; i++) put(G, 'plain', cyl(0.03, 0.05, 0.22, 8), { p: [-0.8 + i * 0.8, H - 0.45, d / 2 + 0.1], c: [0.55, 0.3 + 0.15 * r(), 0.2] });
 return fin(G);
}
/* a stone well: round curb, inner ice, two posts with a winch, rope and bucket, a small plank roof carrying snow */
function well() {
 const G = newG(1.4);
 put(G, 'rock', lathe([[0.0, 0], [1.0, 0], [1.02, 0.12], [0.95, 0.88], [1.0, 0.92], [1.0, 1.0], [0.62, 1.0], [0.6, 0.9], [0.0, 0.5]], 20), { c: [0.66, 0.65, 0.63] });
 put(G, 'ice', cyl(0.58, 0.58, 0.03, 16), { p: [0, 0.55, 0], c: [0.45, 0.55, 0.6] });
 for (let i = 0; i < 12; i++) {
  const a = (i / 12) * 6.2832;
  put(G, 'rock', box(0.34, 0.1, 0.26), { p: [Math.cos(a) * 0.82, 1.0, Math.sin(a) * 0.82], ry: -a + 0.1 * Math.sin(i * 7.3), c: [0.7 - 0.05 * (i % 3), 0.69 - 0.04 * (i % 3), 0.66] });
 }
 for (const sd of [-1, 1]) put(G, 'plank', box(0.13, 2.1, 0.13), { p: [sd * 0.78, 1.0, 0], c: [0.5, 0.4, 0.3] });
 put(G, 'plank', cyl(0.07, 0.07, 1.7, 8), { p: [0, 2.0, 0], rz: Math.PI / 2, c: [0.45, 0.36, 0.27] });
 put(G, 'steel', box(0.04, 0.04, 0.3), { p: [0.95, 2.0, 0.12], c: [0.2, 0.2, 0.22] });
 put(G, 'plain', cyl(0.008, 0.008, 0.95, 4), { p: [0.0, 1.1, 0.0], c: [0.5, 0.42, 0.3] });
 put(G, 'plank', cyl(0.15, 0.12, 0.2, 10), { p: [0, 0.95, 0], c: [0.55, 0.45, 0.33] });
 const ha = 0.5;
 for (const sd of [1, -1]) {
  put(G, 'plank', new THREE.BoxGeometry(2.0, 0.05, 0.95 / Math.cos(ha)), { p: [0, 3.0 - 0.18 - 0.23, sd * 0.37], rx: sd * ha, c: [0.45, 0.36, 0.27] });
  put(G, 'rsnow', ball(1, 12, 6), { p: [0, 3.0 - 0.18 - 0.23 + 0.05, sd * 0.37], rx: sd * ha, s: [1.0, 0.1, 0.5] });
 }
 put(G, 'plank', box(2.0, 0.07, 0.07), { p: [0, 2.9, 0], c: [0.45, 0.36, 0.27] });
 return fin(G);
}
/* a doorstep: a worn stone slab with a boot scraper at its side; the local back (-z) is the wall */
function doorstep() {
 const G = newG(0.8);
 put(G, 'rock', box(1.1, 0.16, 0.5), { p: [0, 0, -0.05], c: [0.62, 0.61, 0.58] });
 put(G, 'rock', box(1.2, 0.08, 0.35), { p: [0, 0, 0.3], c: [0.58, 0.57, 0.55] });
 for (const sd of [-1, 1]) put(G, 'paint', box(0.02, 0.22, 0.02), { p: [0.78 + sd * 0.1, 0.0, -0.18], c: IRON });
 put(G, 'paint', box(0.22, 0.05, 0.03), { p: [0.78, 0.2, -0.18], c: IRON });
 snow(G, [-0.05, 0.17, -0.05], 0.4, 0.05, 0.18);
 snow(G, [0.1, 0.09, 0.32], 0.5, 0.04, 0.14);
 return fin(G);
}
/* a bicycle leaning against the wall (-z): wheels and frame in the x-y plane, tilted back */
function bicycle() {
 const G = newG(1);
 const T = 0.22;
 const tp = ([x, y, z]) => [x, y * Math.cos(T) - z * Math.sin(T), y * Math.sin(T) + z * Math.cos(T)];
 for (const x of [-0.5, 0.5]) {
  put(G, 'steel', new THREE.TorusGeometry(0.34, 0.016, 5, 20), { p: tp([x, 0.35, 0.1]), rx: T, c: [0.12, 0.12, 0.13] });
  put(G, 'steel', new THREE.TorusGeometry(0.3, 0.005, 4, 16), { p: tp([x, 0.35, 0.1]), rx: T, c: [0.5, 0.5, 0.52] });
 }
 const fr = [[-0.5, 0.35], [-0.12, 0.35], [0.1, 0.8], [-0.2, 0.84], [-0.12, 0.35], [0.1, 0.8], [0.38, 0.85], [0.5, 0.35], [0.1, 0.8]];
 put(G, 'paint', tube(fr.map(([x, y]) => tp([x, y, 0.1])), 0.014, 18, 5), { c: [0.2, 0.28, 0.2] });
 put(G, 'paint', tube([tp([0.38, 0.85, 0.1]), tp([0.4, 0.98, 0.1])], 0.012, 2, 4), { c: IRON });
 put(G, 'paint', tube([tp([0.4, 0.98, -0.1]), tp([0.4, 0.98, 0.3])], 0.012, 2, 4), { c: IRON });
 put(G, 'plain', box(0.26, 0.05, 0.1), { p: tp([-0.2, 0.86, 0.1]), rx: T, c: [0.08, 0.06, 0.05] });
 snow(G, tp([-0.2, 0.9, 0.1]), 0.12, 0.03, 0.05);
 return fin(G);
}
/* a snow shovel leaning on the wall: ash handle with a T grip, wide tin blade */
function shovel() {
 const G = newG(0.5);
 const T = 0.2;
 const tp = ([x, y, z]) => [x, y * Math.cos(T) - z * Math.sin(T), y * Math.sin(T) + z * Math.cos(T)];
 put(G, 'plank', cyl(0.016, 0.016, 1.25, 6), { p: tp([0, 0.25, 0.04]), rx: T, c: [0.7, 0.58, 0.42] });
 put(G, 'plank', cyl(0.016, 0.016, 0.22, 6), { p: tp([0, 1.5, 0.04]), rz: Math.PI / 2, c: [0.7, 0.58, 0.42] });
 put(G, 'steel', box(0.36, 0.01, 0.3), { p: tp([0, 0.03, 0.12]), rx: T - 0.25, c: [0.5, 0.52, 0.55] });
 snow(G, tp([0, 0.07, 0.14]), 0.12, 0.04, 0.08);
 return fin(G);
}
function benchModern() {
 const G = newG(1);
 for (let i = 0; i < 4; i++) put(G, 'plank', box(1.8, 0.04, 0.09), { p: [0, 0.44, -0.2 + i * 0.12], c: [0.7, 0.5, 0.32] });
 for (let i = 0; i < 3; i++) put(G, 'plank', box(1.8, 0.03, 0.1), { p: [0, 0.62 + i * 0.13, -0.27], rx: -0.15, c: [0.7, 0.5, 0.32] });
 for (const x of [-0.8, 0.8]) put(G, 'steel', box(0.05, 0.44, 0.5), { p: [x, 0, -0.05], c: [0.2, 0.2, 0.22] });
 snow(G, [0, 0.5, 0.0], 0.85, 0.05, 0.28);
 return fin(G);
}
function bin() {
 const G = newG(0.4);
 put(G, 'plain', cyl(0.27, 0.3, 0.85, 14), { c: [0.1, 0.22, 0.14] });
 put(G, 'plain', cyl(0.31, 0.31, 0.06, 14), { p: [0, 0.85, 0], c: [0.08, 0.08, 0.09] });
 snow(G, [0, 0.93, 0], 0.27, 0.04, 0.27);
 return fin(G);
}
function hydrant() {
 const G = newG(0.4);
 put(G, 'plain', lathe([[0.17, 0], [0.17, 0.08], [0.12, 0.12], [0.12, 0.62], [0.15, 0.66], [0.15, 0.7], [0.09, 0.78], [0.0, 0.8]], 12), { c: [0.75, 0.1, 0.08] });
 put(G, 'plain', cyl(0.07, 0.07, 0.3, 8), { p: [0, 0.38, 0], rz: Math.PI / 2, c: [0.7, 0.1, 0.08], s: [1, 1, 1] });
 put(G, 'steel', cyl(0.045, 0.045, 0.07, 8), { p: [0, 0.8, 0], c: [0.5, 0.5, 0.5] });
 snow(G, [0, 0.82, 0], 0.1, 0.03, 0.1);
 return fin(G);
}
function bikeRack() {
 const G = newG(1);
 for (let i = 0; i < 4; i++) put(G, 'steel', new THREE.TorusGeometry(0.28, 0.018, 6, 14, Math.PI), { p: [-0.6 + i * 0.4, 0.0, 0], c: [0.45, 0.46, 0.5] });
 return fin(G);
}
function streetSign() {
 const G = newG(0.5);
 put(G, 'steel', cyl(0.035, 0.035, 2.7, 8), { c: [0.5, 0.5, 0.52] });
 put(G, 'plain', box(0.7, 0.16, 0.02), { p: [0, 2.4, 0.04], c: [0.05, 0.25, 0.5] });
 put(G, 'plain', box(0.6, 0.02, 0.025), { p: [0, 2.5, 0.04], c: [0.9, 0.9, 0.92] });
 snow(G, [0, 2.57, 0.04], 0.36, 0.025, 0.04);
 return fin(G);
}
function busShelter() {
 const G = newG(2);
 const [w, d] = [3.2, 1.3];
 put(G, 'steel', box(w + 0.2, 0.08, d + 0.3), { p: [0, 2.5, 0], c: [0.3, 0.32, 0.34] });
 for (const x of [-1, 1]) for (const z of [-1, 1]) put(G, 'steel', cyl(0.035, 0.035, 2.5, 8), { p: [(x * w) / 2, 0, (z * d) / 2], c: [0.3, 0.32, 0.34] });
 put(G, 'glass', new THREE.BoxGeometry(w, 2.1, 0.02).translate(0, 1.3, -d / 2), {});
 put(G, 'plank', box(1.6, 0.05, 0.4), { p: [0, 0.45, -d / 2 + 0.3], c: [0.6, 0.5, 0.4] });
 snow(G, [0, 2.6, 0], (w + 0.2) * 0.52, 0.09, (d + 0.3) * 0.55);
 return fin(G);
}
function car(seed) {
 const r = mul(seed * 97 + 11);
 const G = newG(2.5);
 const cols = [[0.55, 0.57, 0.6], [0.8, 0.8, 0.8], [0.12, 0.13, 0.16], [0.5, 0.12, 0.12], [0.15, 0.25, 0.4], [0.3, 0.33, 0.3]];
 const c = cols[Math.floor(r() * cols.length)];
 const L = 4.2 + r() * 0.5;
 put(G, 'plain', new THREE.BoxGeometry(1.75, 0.65, L).translate(0, 0.62, 0), { c });
 put(G, 'plain', new THREE.BoxGeometry(1.6, 0.55, L * 0.5).translate(0, 1.2, -0.1), { c, rx: 0 });
 put(G, 'glass', new THREE.BoxGeometry(1.62, 0.45, L * 0.47).translate(0, 1.2, -0.1), { s: [1.01, 0.9, 1.01] });
 for (const x of [-0.85, 0.85]) for (const z of [-1.35, 1.35]) put(G, 'plain', cyl(0.33, 0.33, 0.22, 14), { p: [x, 0.33, z], rz: Math.PI / 2, c: [0.04, 0.04, 0.04] });
 snow(G, [0, 1.5, -0.1], 0.78, 0.07, L * 0.24);
 snow(G, [0, 0.96, L * 0.33], 0.82, 0.04, L * 0.15);
 snow(G, [0, 0.96, -L * 0.37], 0.82, 0.04, L * 0.1);
 return fin(G);
}
function manhole() {
 const G = newG(0.4);
 put(G, 'plain', cyl(0.38, 0.38, 0.012, 20), { p: [0, 0.0, 0], c: [0.1, 0.1, 0.11] });
 put(G, 'steel', cyl(0.4, 0.4, 0.008, 20), { p: [0, 0.0, 0], c: [0.2, 0.2, 0.21] });
 return fin(G);
}
const reuse = (type, seed) => {
 const o = propMake(type, seed, 0.6);
 const G = newG(o.r);
 for (const k in o.g) {
  const g = o.g[k].clone();
  G.g[k] = g;
 }
 G.reused = true;
 return G;
};
const MAKE = {
 'lantern-post': s => lanternPost(s),
 'wall-lantern': s => wallLantern(s),
 'led-pole': s => ledPole(s),
 'plaza-lamp': () => plazaLamp(),
 'traffic-light': () => trafficLight(),
 bollard: () => bollard(false),
 'bollard-modern': () => bollard(true),
 fountain: () => fountain(),
 barrel: s => barrel(s),
 crate: s => crate(s),
 handcart: () => handcart(),
 stall: s => stall(s),
 well: () => well(),
 doorstep: () => doorstep(),
 bicycle: () => bicycle(),
 shovel: () => shovel(),
 'bench-modern': () => benchModern(),
 bin: () => bin(),
 hydrant: () => hydrant(),
 'bike-rack': () => bikeRack(),
 'street-sign': () => streetSign(),
 'bus-shelter': () => busShelter(),
 car: s => car(s),
 manhole: () => manhole(),
 bench: s => reuse('bench', s),
 woodpile: s => reuse('woodpile', s),
 sled: s => reuse('sled', s),
 signpost: s => reuse('signpost', s)
};
export const PROP_TYPES = [...Object.keys(MAKE), 'hanging-lamp'];
const VARIANTS = { 'lantern-post': 3, 'led-pole': 1, barrel: 4, crate: 4, car: 6, stall: 4, bench: 3, woodpile: 3, sled: 2, signpost: 3 };
const CACHE = new Map();
/* a prop: type, variant seed v (0..1 from the Points attribute), scale (hanging-lamp: span in m). Cached per type + variant. */
export function streetProp(type, v = 0, scale = 1) {
 const nv = VARIANTS[type] ?? 1;
 const vi = Math.floor(v * nv) % nv;
 const key = type === 'hanging-lamp' ? `${type}|${Math.round(scale * 2) / 2}` : `${type}|${vi}`;
 let G = CACHE.get(key);
 if (!G) {
  G = type === 'hanging-lamp' ? hangingLamp(Math.max(1.5, Math.round(scale * 2) / 2)) : MAKE[type]?.(vi + 1);
  if (G) CACHE.set(key, G);
 }
 return G;
}
export const clearPropCache = () => {
 CACHE.forEach(G => Object.values(G.g).forEach(g => g.dispose()));
 CACHE.clear();
};
