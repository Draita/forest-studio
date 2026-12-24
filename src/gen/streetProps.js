/*
 * streetProps.js - lamps and street furniture for the street layer: plain BufferGeometry, merged per material key (the same keys as PM in propmats.js, so propMesh builds
 * them and the path tracer reads plain materials). Every maker returns a prop in the shape propMake uses: { g: { key: BufferGeometry }, r: radius, lt: bulb position | null, lk: 'warm'|'cool' }.
 * Local frame: y = 0 on the ground, front = +z (the sink yaws it to face the street).
 *
 * Credits: an instanced post + arm + luminaire builder of box / lathe parts; the lathe profiles for barrels, bollards and fountain basins follow Infinigen's tableware/jar.py, can.py, bottle.py
 * profile approach (princeton-vl/infinigen, BSD-3-Clause). The old-town lantern posts, wall lanterns, hanging lamps and the fountain are our own profiles (no open-source
 * code exists for them). Bench, woodpile, sled and signpost reuse the existing props (props.js propMake).
 */
import * as THREE from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { propMake } from './props.js';
import { albedoLift } from './bgeo.js';
import { mul } from '../lib/util.js';
import { createNoise3D } from 'simplex-noise';
import { driftEdge, lump } from './snow.js';
import { SPAN_H } from '../lib/streetLights.js';
import CATALOG from './propCatalog.json' with { type: 'json' };
import CAR_KIT from './carKit.json' with { type: 'json' };
import STREET_KIT from '../lib/streetKit.json' with { type: 'json' };
import LAMP_KIT from '../lib/lampKits.json' with { type: 'json' };
import { lampState } from './poolLight.js';
import { makeCar } from './carModel.js';
import { pedestrian } from './pedestrian.js';

const V3 = THREE.Vector3;
const lin = c => c.map(x => x ** 2.2);
const KEEP = ['position', 'normal', 'uv', 'color'];
/* a part: geometry g into key k, scaled s, rotated rx / rz / ry, moved to p; colour c is sRGB 0..1 (not for snow, which is tinted in the sink) */
const put = (G, k, g, { p = [0, 0, 0], ry = 0, rx = 0, rz = 0, s = [1, 1, 1], c = [1, 1, 1], flat = false, gl = null } = {}) => {
 for (const a in g.attributes) if (!KEEP.includes(a)) g.deleteAttribute(a);
 /* normals come from the primitive (smooth round shafts, flat box faces) and ride along the transforms; flat = faceted on purpose (lantern panes) */
 if (g.index) g = g.toNonIndexed();
 if (!g.attributes.normal || flat) g.computeVertexNormals();
 g.scale(...s);
 if (rx) g.rotateX(rx);
 if (rz) g.rotateZ(rz);
 if (ry) g.rotateY(ry);
 /* gl = [sides, corner phase, height]: 'gl' attribute (vec2) for the lantern glass glow: x = 0 bottom .. 1 top, y = 0 at a pane centre .. 1 at a corner */
 if (gl) {
  const Q = g.attributes.position;
  const A = new Float32Array(Q.count * 2);
  const st = (Math.PI * 2) / gl[0];
  for (let i = 0; i < Q.count; i++) {
   const f = (Math.atan2(Q.getX(i), Q.getZ(i)) - gl[1]) / st;
   A.set([Q.getY(i) / gl[2] + 0.5, Math.abs(f - Math.round(f)) * 2], i * 2);
  }
  g.setAttribute('gl', new THREE.BufferAttribute(A, 2));
 }
 g.translate(...p);
 const P = g.attributes.position;
 const N = g.attributes.normal;
 const n = P.count;
 const col = new Float32Array(n * 3);
 const cc = k === 'rsnow' ? c : albedoLift(k, lin(c));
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
/* one soft snow collar round a foot (streetKit.json snowCollar): a single raised ring with a melt dip against the metal, deeper and wider on the windward side, smooth normals, same matte 'rsnow' material as the ground. r0 = radius of the iron, seed = noise phase */
const snowCollar = (G, r0, seed = 0) => {
 const K = STREET_KIT.snowCollar;
 const nA = K.segs;
 const nR = 7;
 const P = [];
 const UV = [];
 const I = [];
 const ss = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
 for (let i = 0; i < nA; i++) {
  const a = (i / nA) * Math.PI * 2;
  const wd = 0.5 + 0.5 * Math.cos(a - K.windAz);
  const nz = 0.5 + 0.5 * Math.sin(a * 3 + seed) * Math.cos(a * 5 - seed * 1.7);
  const reach = r0 + (K.reach + K.windReach * wd) * (1 - K.noise * nz * 0.5);
  const hh = (K.rise + K.windRise * wd) * (1 - K.noise * (1 - nz) * 0.5);
  for (let j = 0; j <= nR; j++) {
   const u = j / nR;
   const r = r0 + (reach - r0) * u;
   const env = 1 - ss(K.crest, 1, u);
   const dip = K.dip + (1 - K.dip) * ss(0, K.crest, u);
   const y = K.sink + hh * env * env * dip;
   P.push(Math.cos(a) * r, y, Math.sin(a) * r);
   UV.push(Math.cos(a) * r, Math.sin(a) * r);
  }
 }
 for (let i = 0; i < nA; i++)
  for (let j = 0; j < nR; j++) {
   const a = i * (nR + 1) + j;
   const b = ((i + 1) % nA) * (nR + 1) + j;
   I.push(a, a + 1, b, b, a + 1, b + 1);
  }
 const g = new THREE.BufferGeometry();
 g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
 g.setAttribute('uv', new THREE.Float32BufferAttribute(UV, 2));
 g.setIndex(I);
 g.computeVertexNormals();
 for (let k = 0; k < g.attributes.normal.count; k++) if (g.attributes.normal.getY(k) < 0) g.attributes.normal.setXYZ(k, -g.attributes.normal.getX(k), -g.attributes.normal.getY(k), -g.attributes.normal.getZ(k));
 return put(G, 'rsnow', g);
};
const snow = (G, p, w, h, d, ry = 0) => put(G, 'rsnow', ball(1, 10, 6), { p, ry, s: [w, h, d] });
/* snow slab on one pitched roof panel (streetKit.json roofSlab), built in the panel's own frame: x across (W wide), z along the slope (L long, ridge end at -sd * L / 2, eave at +sd * L / 2), y = normal.
   Thick-ish on shallow roofs, thin on steep ones, a lip at the eave, thin / broken at the ridge, rolled edges, noise-broken patches; ph = noise phase. */
const roofSlab = (W, L, sd, pitch, ph) => {
 const K = STREET_KIT.roofSlab;
 const ss = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
 const nz = (x, z) => 0.5 + 0.25 * (Math.sin(x * 5.3 + ph) * Math.cos(z * 6.1 - ph * 1.7) + Math.sin(x * 11.7 - z * 9.3 + ph * 2.3));
 const base = K.thick - (K.thick - K.thin) * Math.min(1, pitch / K.steep);
 const g = t => Math.sign(t) * Math.abs(t) ** 0.65;
 const nu = Math.max(10, Math.round(W / 0.2));
 const nv = Math.max(7, Math.round(L / 0.2));
 const hx = W / 2 - K.inset;
 const v1 = 1 + K.hang / L;
 const P = [];
 const I = [];
 for (let b = 0; b <= nv; b++) {
  for (let a = 0; a <= nu; a++) {
   const x = g((a / nu) * 2 - 1) * hx;
   const v = ((1 + g((b / nv) * 2 - 1)) / 2) * v1;
   const e = Math.min(hx - Math.abs(x), v * L, (v1 - v) * L);
   const rr = Math.min(1, Math.max(0, e / K.roll));
   const prof = Math.sqrt(Math.max(0, 1 - (1 - rr) ** 2));
   const n = nz(x, v * L);
   let T = base * (1 - K.noise + 2 * K.noise * n);
   T *= 1 + (K.lip - 1) * ss(1 - K.lipW, 1, Math.min(v, 1));
   T *= 1 - (1 - K.ridgeK) * (1 - ss(0, K.ridgeW, v));
   T *= 1 - ss(0.55 - K.bare, 0.62 - K.bare * 0.6, 1 - nz(x * 1.7 + 3, v * L * 1.7)) * 0.9;
   const y = K.floor + Math.max(0, T - K.floor) * prof;
   P.push(x, y, sd * (v - 0.5) * L);
  }
 }
 const m = nu + 1;
 for (let b = 0; b < nv; b++) for (let a = 0; a < nu; a++) {
  const i = b * m + a;
  I.push(i, i + m, i + 1, i + 1, i + m, i + m + 1);
 }
 const geo = new THREE.BufferGeometry();
 geo.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
 geo.setIndex(I);
 geo.computeVertexNormals();
 let sy = 0;
 for (let i = 0; i < geo.attributes.normal.count; i++) sy += geo.attributes.normal.getY(i);
 if (sy < 0) {
  for (let i = 0; i < I.length; i += 3) [I[i + 1], I[i + 2]] = [I[i + 2], I[i + 1]];
  geo.setIndex(I);
  geo.computeVertexNormals();
 }
 return geo;
};
const IRON = [0.62, 0.68, 0.62];
const DARK = [0.16, 0.17, 0.18];
const BLACK = [0.07, 0.07, 0.08];

/* ---------- old lamps ---------- */
/* cast iron, green-black: darker than the old IRON so the paint map reads as aged cast iron, not grey paint */
const CAST = [0.3, 0.38, 0.33];
/* painted cast iron of the lanterns: dark bottle green, light enough that the texture and a slight sheen read (streetKit.json lantern.paint* sets the material) */
/* old-town lantern posts: dark green-black cast iron, lighter green highlight on the mouldings and the lantern frame */
const POST = [0.62, 0.8, 0.68];
const POST_HI = [0.8, 0.92, 0.82];
/* a torus ring lying flat at height y: a turned moulding on a post (r ring radius, t tube radius) */
const ring = (G, r, t, y, c = CAST, x = 0, z = 0) => put(G, 'lpaint', new THREE.TorusGeometry(r, t, 8, 24).rotateX(Math.PI / 2), { p: [x, y, z], c });
/* a spiral scroll in the plane spanned by u (unit, in xz) and y, from p0: n turns, ending radius r1 */
const scroll = (G, p0, u, r0, r1, turns, t, c = CAST) => {
 const pts = [];
 for (let i = 0; i <= 14; i++) {
  const f = i / 14;
  const a = f * turns * 6.2832;
  const r = r0 + (r1 - r0) * f;
  pts.push([p0[0] + u[0] * (Math.sin(a) * r), p0[1] + (1 - Math.cos(a)) * r, p0[2] + u[1] * (Math.sin(a) * r)]);
 }
 put(G, 'lpaint', tube(pts, t, 28, 5), { c });
};
/* dirty lamp glass (streetKit.json streetLight.grime): a yellowed-dark band over the lower share of a tapered pane (top radius rT, bottom rB, height hh, `sides` sides, centre (x, y, z), rot = pane rotation), plus a few dark specks (dead insects) on the lower part */
function lanternGrime(G, x, y, z, sides, rT, rB, hh, rot = 0) {
 const K = STREET_KIT.streetLight.grime;
 const f = K.band;
 const rM = rB + (rT - rB) * f;
 put(G, 'lgrime', new THREE.CylinderGeometry(rM * 1.012, rB * 1.012, hh * f, sides, 1, true).rotateY(rot), { p: [x, y - hh / 2 + (hh * f) / 2, z], c: K.col, flat: true });
 const ap = Math.cos(Math.PI / sides);
 for (let i = 0; i < K.specks; i++) {
  const a = i * 2.399 + 0.7;
  const t = ((i * 0.6180339) % 1) * 0.75;
  const r = (rB + (rT - rB) * t) * ap * 1.016;
  put(G, 'plain', ball(K.speck, 5, 4), { p: [x + Math.cos(a) * r, y - hh / 2 + hh * t, z + Math.sin(a) * r], s: [1, 1, 0.6], c: [0.03, 0.025, 0.02] });
 }
}
/* a lantern: six glass panes between glazing bars on a tapered cage, a pyramid cap with finial and a snow cap; (x, y, z) = bulb centre, k = scale */
function lantern(G, x, y, z, k = 1, snowOn = true) {
 const r0 = 0.115 * k;
 const r1 = 0.17 * k;
 const hh = 0.34 * k;
 put(G, 'lglass', new THREE.CylinderGeometry(r1, r0, hh, 6, 1, true), { p: [x, y + 0.05 * k, z], flat: true, gl: [6, 0, hh] });
 lanternGrime(G, x, y + 0.05 * k, z, 6, r1, r0, hh, 0);
 /* glazing bars at the six corners, top ring and bottom ring */
 for (let i = 0; i < 6; i++) {
  const a = (i / 6) * 6.2832;
  const sa = Math.sin(a);
  const ca = Math.cos(a);
  const bar = tube([[x + sa * r0, y - 0.12 * k, z + ca * r0], [x + sa * r1, y + 0.22 * k, z + ca * r1]], 0.0085 * k, 2, 5);
  put(G, 'lpaint', bar, { c: CAST });
 }
 put(G, 'lpaint', new THREE.CylinderGeometry(r1 + 0.012 * k, r1 + 0.012 * k, 0.025 * k, 6), { p: [x, y + 0.215 * k, z], c: CAST, flat: true });
 put(G, 'lpaint', new THREE.CylinderGeometry(r0 + 0.012 * k, r0 + 0.02 * k, 0.04 * k, 6), { p: [x, y - 0.155 * k, z], c: CAST, flat: true });
 /* roof: flared eave, pyramid, neck, finial ball and spike */
 put(G, 'lpaint', new THREE.CylinderGeometry(0.19 * k, 0.2 * k, 0.015 * k, 6), { p: [x, y + 0.235 * k, z], c: CAST, flat: true });
 put(G, 'lpaint', new THREE.CylinderGeometry(0.02 * k, 0.2 * k, 0.17 * k, 6), { p: [x, y + 0.335 * k, z], c: CAST, flat: true });
 put(G, 'lpaint', cyl(0.022 * k, 0.014 * k, 0.05 * k, 10), { p: [x, y + 0.415 * k, z], c: CAST });
 put(G, 'lpaint', ball(0.03 * k, 12, 9), { p: [x, y + 0.455 * k, z], c: CAST });
 put(G, 'lpaint', cyl(0.012 * k, 0.002 * k, 0.07 * k, 6), { p: [x, y + 0.475 * k, z], c: CAST });
 put(G, 'steel', cyl(0.026 * k, 0.022 * k, 0.05 * k, 12), { p: [x, y - 0.12 * k, z], c: [0.45, 0.45, 0.45] });
 put(G, 'bulb', ball(STREET_KIT.lantern.bulbR * k, 14, 10), { p: [x, y, z], s: [1, 1.35, 1], c: [1, 0.97, 0.9] });
 if (snowOn) {
  snow(G, [x, y + 0.31 * k, z], 0.14 * k, 0.045 * k, 0.14 * k);
  snow(G, [x + 0.03 * k, y + 0.255 * k, z - 0.02 * k], 0.17 * k, 0.03 * k, 0.16 * k);
 }
}
function lanternPost(seed) {
 const r = mul(seed * 77 + 3);
 const G = newG(0.3);
 const H = 3.1 + r() * 0.6;
 const C = POST;
 const HI = POST_HI;
 /* decorative foot: a broad stepped base under the plinth */
 put(G, 'lpaint', cyl(0.3, 0.27, 0.07, 8), { c: C, flat: true });
 put(G, 'lpaint', cyl(0.26, 0.22, 0.08, 8), { p: [0, 0.07, 0], c: HI, flat: true });
 /* turned cast-iron post: stepped octagonal plinth, fluted tapering base with mouldings, collar, tapering 24-sided shaft, bracket cup under the lantern */
 put(G, 'lpaint', cyl(0.22, 0.22, 0.2, 8), { p: [0, -0.06, 0], c: C, flat: true }); /* the plinth runs 16 cm into the ground: trodden snow dips below the terrain, so a shallow one hovered over the notch */
 put(G, 'lpaint', cyl(0.19, 0.17, 0.1, 8), { p: [0, 0.08, 0], c: C, flat: true });
 put(G, 'lpaint', lathe([[0.0, 0.18], [0.165, 0.18], [0.16, 0.22], [0.145, 0.3], [0.125, 0.5], [0.105, 0.72], [0.1, 0.78], [0.0, 0.78]], 24), { c: C });
 for (let i = 0; i < 10; i++) {
  const a = (i / 10) * 6.2832;
  const f = put(G, 'lpaint', cyl(0.02, 0.014, 0.52, 6), { p: [Math.cos(a) * 0.122, 0.24, Math.sin(a) * 0.122], c: C });
  void f;
 }
 ring(G, 0.168, 0.02, 0.2, HI);
 ring(G, 0.145, 0.018, 0.34, HI);
 ring(G, 0.104, 0.022, 0.78, HI);
 ring(G, 0.092, 0.016, 0.84, HI);
 put(G, 'lpaint', lathe([[0.0, 0.8], [0.088, 0.8], [0.078, 0.9], [0.072, 1.0], [0.062, 1.7], [0.058, H - 0.3], [0.05, H - 0.25], [0.0, H - 0.25]], 24), { c: C });
 /* decorative collar: swelling bead pair, mid-height */
 put(G, 'lpaint', lathe([[0.0, 1.32], [0.07, 1.32], [0.1, 1.36], [0.105, 1.4], [0.1, 1.44], [0.07, 1.48], [0.0, 1.48]], 24), { c: C });
 ring(G, 0.075, 0.014, 1.5, HI);
 ring(G, 0.07, 0.012, 1.3, HI);
 /* upper collar and lantern cup */
 ring(G, 0.07, 0.016, H - 0.28, HI);
 put(G, 'lpaint', lathe([[0.0, H - 0.24], [0.055, H - 0.24], [0.075, H - 0.15], [0.07, H - 0.1], [0.11, H - 0.02], [0.13, H + 0.04], [0.125, H + 0.08], [0.0, H + 0.08]], 24), { c: C });
 ring(G, 0.12, 0.014, H + 0.075, HI);
 /* ladder bar with knobbed ends, and scrolled brackets */
 put(G, 'lpaint', new THREE.CylinderGeometry(0.011, 0.011, 0.64, 8), { p: [0, H - 0.55, 0], rz: Math.PI / 2, c: C });
 for (const sd of [-1, 1]) {
  put(G, 'lpaint', ball(0.026, 10, 8), { p: [sd * 0.33, H - 0.55 + 0.0, 0], c: C });
  put(G, 'lpaint', tube([[sd * 0.04, H - 0.72, 0], [sd * 0.14, H - 0.64, 0], [sd * 0.18, H - 0.5, 0], [sd * 0.14, H - 0.4, 0]], 0.011, 14, 5), { c: C });
  scroll(G, [sd * 0.04, H - 0.9, 0], [sd, 0], 0.07, 0.025, 1.1, 0.008);
 }
 /* snow on the ledges: the lantern cup, the ladder bar and its knobs, the collars, the plinth steps */
 snow(G, [0, H + 0.085, 0], 0.115, 0.022, 0.115);
 snow(G, [0, H - 0.55 + 0.014, 0], 0.3, 0.014, 0.022);
 for (const sd of [-1, 1]) snow(G, [sd * 0.33, H - 0.55 + 0.026, 0], 0.024, 0.012, 0.024);
 for (const [yy, rr] of [[1.5, 0.08], [1.3, 0.075], [0.84, 0.095], [0.34, 0.15]]) snow(G, [0.0, yy + 0.014, 0], rr, 0.012, rr * 0.9, yy * 3);
 snow(G, [0, 0.19, 0], 0.13, 0.016, 0.13);
 const y0 = H + 0.22;
 lanternHead(G, 0, y0, 0);
 snowCollar(G, 0.2, seed);
 /* chipped paint and rust toward the foot: below 1 m, noise-picked patches turn rust brown, others darken (streetKit.json lantern.paint.rust) */
 const RU = STREET_KIT.lantern.paint.rust;
 for (const g of G.parts.lpaint) {
  const P = g.attributes.position;
  const C = g.attributes.color;
  for (let i = 0; i < P.count; i++) {
   const y = P.getY(i);
   const w = Math.max(0, 1 - y / RU.height);
   if (w <= 0) continue;
   const n = 0.5 + 0.5 * Math.sin(P.getX(i) * 41 + P.getZ(i) * 37 + y * 23 + seed) * Math.sin(P.getZ(i) * 29 - y * 31 + seed * 2);
   const q = Math.min(1, Math.max(0, (n - RU.thresh) / 0.15)) * w * RU.amount;
   const d = 1 - RU.dark * w * (1 - q);
   const rc = lin(RU.col);
   for (let c = 0; c < 3; c++) C.array[i * 3 + c] = C.array[i * 3 + c] * d + (rc[c] - C.array[i * 3 + c] * d) * q;
  }
 }
 G.lt = [0, y0, 0];
 return fin(G);
}
function wallLantern(seed) {
 const G = newG(0.4);
 const y = 2.7;
 put(G, 'lpaint', box(0.1, 0.4, 0.02), { p: [0, y - 0.32, 0.01], c: CAST });
 put(G, 'lpaint', ball(0.03, 8, 6), { p: [0, y - 0.32, 0.03], c: CAST });
 put(G, 'lpaint', tube([[0, y - 0.2, 0.02], [0, y - 0.19, 0.2], [0, y - 0.1, 0.3], [0, y - 0.0, 0.33]], 0.016, 14, 8), { c: CAST });
 /* curly bracket: a scroll under the arm and a flourish at the wall */
 scroll(G, [0, y - 0.34, 0.03], [0, 1], 0.1, 0.03, 1.3, 0.011);
 scroll(G, [0, y - 0.12, 0.03], [0, 1], 0.07, 0.02, 1.0, 0.008);
 put(G, 'lpaint', tube([[0, y - 0.3, 0.02], [0, y - 0.27, 0.14], [0, y - 0.1, 0.28]], 0.011, 10, 6), { c: CAST });
 lantern(G, 0, y + 0.05, 0.36, 0.7, true);
 G.lt = [0, y + 0.05, 0.36];
 return fin(G);
}
/* a street signpost: turned post with a ball finial, carved boards with pointed ends and small dark lettering strokes */
function signpost(seed) {
 const r = mul(seed * 61 + 13);
 const G = newG(0.8);
 const H = 2.7;
 put(G, 'plank', lathe([[0.0, 0], [0.1, 0], [0.1, 0.05], [0.075, 0.09], [0.065, 0.2], [0.058, H - 0.15], [0.065, H - 0.1], [0.05, H - 0.05], [0.0, H - 0.05]], 16), { c: [0.45, 0.35, 0.26] });
 put(G, 'plank', ball(0.06, 12, 9), { p: [0, H + 0.0, 0], c: [0.45, 0.35, 0.26] });
 ring(G, 0.07, 0.012, H - 0.14, [0.3, 0.3, 0.3]);
 const nb = 2 + Math.floor(r() * 2);
 for (let b = 0; b < nb; b++) {
  const dir = b % 2 ? -1 : 1;
  const len = 0.85 + 0.25 * r();
  const hgt = 0.2;
  const yb = H - 0.38 - b * 0.3;
  const ry = (r() - 0.5) * 0.7 + (b % 2 ? 0.0 : 0.0);
  const sh = new THREE.Shape();
  const th = hgt / 2;
  sh.moveTo(0, -th);
  sh.lineTo(len - 0.16, -th);
  sh.lineTo(len, 0);
  sh.lineTo(len - 0.16, th);
  sh.lineTo(0, th);
  sh.lineTo(0, -th);
  const board = new THREE.ExtrudeGeometry(sh, { depth: 0.03, bevelEnabled: true, bevelSize: 0.008, bevelThickness: 0.008, bevelSegments: 2 });
  board.translate(0, 0, -0.015);
  const pl = [0.58 + 0.08 * r(), 0.45 + 0.06 * r(), 0.32];
  const O = { p: [0, yb, 0], ry: ry + (dir > 0 ? 0 : Math.PI), c: pl };
  put(G, 'plank', board, O);
  snow(G, [Math.cos(O.ry) * len * 0.48, yb + hgt / 2 + 0.008, -Math.sin(O.ry) * len * 0.48], len * 0.46, 0.022, 0.032, O.ry);
  /* lettering strokes along the board on both faces; each letter 2-3 of five segments */
  const nl = 4 + Math.floor(r() * 4);
  const cw = Math.min(0.085, (len - 0.3) / nl);
  const ink = [0.06, 0.045, 0.035];
  for (let i = 0; i < nl; i++) {
   const x0 = 0.1 + i * cw;
   const segs = [[0, 0.5, 0.012, 0.075], [1, 0.5, 0.012, 0.075], [0.5, 1, 0.055, 0.012], [0.5, 0.5, 0.055, 0.012], [0.5, 0, 0.055, 0.012]];
   const pick = segs.filter(() => r() < 0.55);
   if (pick.length < 2) pick.push(segs[0], segs[2]);
   for (const [fx, fy, w, h] of pick) {
    for (const face of [1, -1]) {
     const m = new THREE.BoxGeometry(w, h, 0.006).translate(x0 + fx * 0.05, (fy - 0.5) * 0.09, face * 0.024);
     put(G, 'plain', m, { p: [0, yb, 0], ry: O.ry, c: ink });
    }
   }
  }
 }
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
 /* one old cobra head: a cast housing and, under it, a shallow glass refractor bowl that glows (mercury era), not a flat LED panel; the snow sits on the housing so the head reads as one piece */
 put(G, 'steel', ball(1, 14, 8), { p: [0, H + 0.2, 2.2], s: [0.26, 0.11, 0.55], c: [0.42, 0.43, 0.45] });
 put(G, 'led', ball(1, 14, 8), { p: [0, H + 0.14, 2.22], s: [0.2, 0.09, 0.42], c: [0.45, 0.45, 0.45] });
 snow(G, [0, H + 0.29, 2.2], 0.18, 0.025, 0.38);
 G.lt = [0, H + 0.05, 2.2];
 G.lk = 'cool';
 return fin(G);
}
function plazaLamp() {
 const G = newG(0.4);
 put(G, 'steel', lathe([[0.14, 0], [0.14, 0.08], [0.07, 0.2], [0.05, 4.1], [0.1, 4.2]], 10), { c: [0.2, 0.21, 0.22] });
 /* modern-only prop: a small globe at ~12 emissive (colour 0.4 x led 30), like the LED poles' 13.5; the old full-white 0.26 m ball read as a huge glare sphere */
 put(G, 'led', ball(0.18, 14, 10), { p: [0, 4.5, 0], c: [0.4, 0.4, 0.4] });
 put(G, 'steel', cyl(0.16, 0.2, 0.06, 12), { p: [0, 4.78, 0], c: [0.2, 0.21, 0.22] });
 snow(G, [0, 4.84, 0], 0.2, 0.04, 0.2);
 G.lt = [0, 4.5, 0];
 G.lk = 'cool';
 return fin(G);
}
/* pole at the kerb (+z faces the oncoming traffic); the mast arm reaches -x, over the lane, with a second head low on the pole */
function trafficLight() {
 const G = newG(0.5);
 put(G, 'steel', lathe([[0.15, 0], [0.15, 0.06], [0.07, 0.15], [0.055, 4.8]], 10), { c: [0.45, 0.46, 0.48] });
 put(G, 'steel', tube([[0, 4.6, 0], [-0.5, 5.1, 0], [-1.6, 5.15, 0]], 0.035, 12, 6), { c: [0.45, 0.46, 0.48] });
 const head = (x, y, z) => {
  const HD = STREET_KIT.signals.head;
  put(G, 'plain', box(HD.w, HD.h, HD.d), { p: [x, y, z], c: [0.05, 0.05, 0.05] });
  [['tred', HD.pitch], ['tamber', 0], ['tgreen', -HD.pitch]].forEach(([k, dy]) => {
   put(G, k, ball(HD.lens, 14, 10), { p: [x, y + HD.h / 2 + dy, z + HD.d / 2 - 0.02], s: [1, 1, STREET_KIT.streetLight.traffic.dome], c: [1, 1, 1] });
   put(G, 'plain', cyl(HD.lens * 1.3, HD.lens * 1.3, 0.1, 12, true), { p: [x, y + HD.h / 2 + dy, z + HD.d / 2 + 0.04], rx: Math.PI / 2, c: [0.05, 0.05, 0.05] });
  });
  snow(G, [x, y + HD.h + 0.02, z], HD.w / 2, 0.03, HD.d / 2);
 };
 /* the mast head hangs from the arm: its top sits headDrop under the arm centreline (a short steel hanger bridges it), not in the air below it */
 const SG = STREET_KIT.signals;
 const hy = SG.armY - SG.headDrop - SG.head.h;
 put(G, 'steel', box(SG.hanger, SG.headDrop + 0.04, SG.hanger), { p: [-1.4, SG.armY - SG.headDrop, 0], c: [0.45, 0.46, 0.48] });
 head(-1.4, hy, 0);
 G.lt = [-1.4, hy + SG.head.h / 2, 0.1];
 G.lk = 'cool';
 return fin(G);
}
/* ---------- furniture ---------- */
function bollard(modern) {
 const G = newG(0.3);
 if (modern) {
  put(G, 'steel', cyl(0.09, 0.09, 0.95, 12), { c: [0.25, 0.26, 0.28] });
  snowCollar(G, 0.09, 1);
  put(G, 'plain', cyl(0.095, 0.095, 0.1, 12), { p: [0, 0.7, 0], c: [0.85, 0.82, 0.2] });
  snow(G, [0, 0.96, 0], 0.09, 0.03, 0.09);
 } else {
  snowCollar(G, 0.2, 2);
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
/* market stall (streetKit.json stall): plank hut with an open serving front (counter, raised flap or closed shutter), goods, a signed fascia, warm string lights, a plinth with banked snow.
   The roof, its dimensions and its roofSlab snow are fixed (street-kit-check measures them); everything else varies with the seed. G.stat counts the parts the check asserts. */
function stall(seed) {
 const K = STREET_KIT.stall;
 const r = mul(seed * 17 + 1);
 const G = newG(1.8);
 const stat = (G.stat = { counter: 0, goods: 0, bulbs: 0, boards: 0, closed: false });
 const [w, d, H] = [2.6, 1.6, 2.35];
 const mx = r() < 0.5 ? 1 : -1;
 const tone = K.wood[Math.floor(r() * K.wood.length)];
 const wood = tone.map((x, i) => x * (0.94 + 0.12 * r()) * (i === 2 ? 1 : 1));
 const plank = [wood[0] * 1.08, wood[1] * 1.08, wood[2] * 1.08];
 const dark = wood.map(x => x * K.postDark);
 const bd = (c, a = K.boardVar) => c.map(x => x * (1 - a + 2 * a * r()));
 /* plinth on short pallet runners, and snow banked against it (key 'snow', so the roof-slab snow stays its own part) */
 put(G, 'plank', box(w + 0.16, K.plinth, d + 0.5), { p: [0, 0, 0.15], c: dark });
 /* the old blob banks drew 1 + 5 * bankLumps rng values; burn them so the goods, signs and bulbs below keep their seeds */
 for (let i = 0; i < 1 + 5 * K.bankLumps; i++) r();
 /* wind drifts along the four plinth edges (lee face at the wall, long windward slope out to the feather) and shovelled lumps against the front */
 const n3 = createNoise3D(mul(seed * 29 + 5));
 const px = w / 2 + 0.06;
 const pz0 = -d / 2 - 0.08;
 const pz1 = d / 2 + 0.38;
 for (const [A, B, N, hm, lm] of [
  [[-px, pz1], [px, pz1], [0, 1], 1, 1],
  [[px, pz1], [px, pz0], [1, 0], 0.8, 0.7],
  [[-px, pz0], [-px, pz1], [-1, 0], 0.8, 0.7],
  [[-px, pz0 - 0.0], [-w * 0.1, pz0], [0, -1], 0.7, 0.8]
 ])
  put(G, 'snow', driftEdge(A, B, N, { n3, o: seed * 3.1, hMul: hm, lenMul: lm }).g, { c: [1, 1, 1] });
 for (let i = 0; i < K.bankLumps; i++) {
  if (i % 3) continue;
  const side = 1;
  put(G, 'snow', lump(n3, new V3((i / K.bankLumps - 0.5) * (w + 0.4), K.plinth * 0.2, pz1 + 0.35 + 0.2 * n3(i, 1, 2)), 0.1 + 0.07 * (n3(i, 5, 3) * 0.5 + 0.5) + 0.02 * side, seed + i), { c: [1, 1, 1] });
 }
 const Y0 = K.plinth;
 /* posts (front ones full height), vertical plank back wall and half-closed sides, each board its own tone with a dark seam behind */
 for (const [x, z] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) put(G, 'plank', box(0.1, H - (z < 0 ? 0.3 : 0) - Y0, 0.1), { p: [(x * w) / 2, Y0, (z * d) / 2], c: dark });
 put(G, 'plank', box(w - 0.05, H - 0.6, 0.02), { p: [0, Y0 + 0.1, -d / 2 + 0.01], c: dark.map(x => x * 0.6) });
 const nb = K.boards;
 for (let i = 0; i < nb; i++) {
  put(G, 'plank', box(w / nb - K.seam, H - 0.6, 0.03), { p: [-w / 2 + (i + 0.5) * (w / nb), Y0 + 0.1, -d / 2 + 0.03], c: bd(plank) });
  stat.boards++;
 }
 for (const sd of [-1, 1]) {
  put(G, 'plank', box(0.02, H - 1.1, d / 2 - 0.05), { p: [sd * (w / 2 - 0.01), Y0 + 0.2, -d / 4 - 0.02], c: dark.map(x => x * 0.6) });
  for (let i = 0; i < 4; i++) put(G, 'plank', box(0.03, H - 1.1, d / 8 - K.seam), { p: [sd * (w / 2 + 0.01), Y0 + 0.2, -d / 2 + 0.06 + (i + 0.5) * (d / 8) * 2 * 0.5 * 1], c: bd(plank) });
  put(G, 'plank', box(0.06, 0.06, d), { p: [sd * (w / 2), 1.0, 0], c: dark });
 }
 /* serving front: skirt of vertical boards under the counter, a counter board that overhangs, a front beam */
 const ns = 9;
 for (let i = 0; i < ns; i++) put(G, 'plank', box(w / ns - K.seam, 0.95 - Y0, 0.035), { p: [-w / 2 + (i + 0.5) * (w / ns), Y0, d / 2 + 0.2], c: bd(plank) });
 put(G, 'plank', box(w + 0.14, 0.06, 0.6), { p: [0, 0.94, d / 2 + 0.0], c: bd(plank, 0.04) });
 stat.counter++;
 put(G, 'plank', box(w + 0.1, 0.1, 0.1), { p: [0, H - 0.12, d / 2], c: dark });
 /* pitched roof, ridge along x: two panels, canvas stripes or planks, with snow loaded on each */
 const ha = 0.3;
 const ov = d / 2 + 0.28;
 const Hr = H + 0.3;
 const canvas = r() < 0.65;
 const stripe = K.canvas[Math.floor(r() * K.canvas.length)];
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
    put(G, 'plank', new THREE.BoxGeometry((w + 0.2) / 6 - 0.012, 0.04, L), { p: [x, yc, zc], rx: sd * ha, c: bd(wood.map(x => x * 0.9), 0.1) });
   }
  }
  put(G, 'rsnow', roofSlab(w + 0.2, L, sd, ha, r() * 40), { p: [0, yc, zc], rx: sd * ha });
 }
 put(G, 'plank', box(w + 0.2, 0.06, 0.08), { p: [0, Hr - 0.03, 0], c: dark });
 /* fascia board under the front eave with a coloured sign (letters as pale blocks) */
 const sc = K.sign[Math.floor(r() * K.sign.length)];
 const fy = H - 0.58;
 put(G, 'plank', box(w - 0.1, 0.34, 0.04), { p: [0, fy, d / 2 + 0.09], c: bd(wood, 0.04) });
 const sw = 1.3 + 0.3 * r();
 put(G, 'plain', box(sw, 0.26, 0.03), { p: [mx * (w / 2 - sw / 2 - 0.12), fy + 0.04, d / 2 + 0.12], c: sc });
 const nl = 4 + Math.floor(r() * 4);
 for (let i = 0; i < nl; i++) put(G, 'plain', box(sw / (nl + 1) * 0.6, 0.11, 0.015), { p: [mx * (w / 2 - sw - 0.12) + mx * ((i + 0.7) * (sw / (nl + 0.4))) * 1, fy + 0.11, d / 2 + 0.14], c: K.letters });
 /* open front (flap propped up on two sticks, shop goods behind) or closed shutter (about closedOdds of the stalls) */
 stat.closed = r() < K.closedOdds;
 if (stat.closed) {
  const nsh = 10;
  for (let i = 0; i < nsh; i++) put(G, 'plank', box(w / nsh - K.seam, H - 0.58 - 0.34 / 2 - 1.0, 0.03), { p: [-w / 2 + (i + 0.5) * (w / nsh), 1.0, d / 2 + 0.07], c: bd(plank) });
  put(G, 'steel', box(0.5, 0.05, 0.03), { p: [mx * 0.3, 1.45, d / 2 + 0.1], c: [0.15, 0.15, 0.16] });
 } else {
  const fw = w * 0.72;
  const fx = -mx * (w / 2 - fw / 2 - 0.1);
  put(G, 'plank', box(fw, 0.04, 0.55), { p: [fx, H - 0.72, d / 2 + 0.3], rx: -0.5, c: bd(plank, 0.05) });
  for (const sx of [-1, 1]) put(G, 'plank', cyl(0.015, 0.015, 0.9, 5), { p: [fx + sx * (fw / 2 - 0.1), 0.95, d / 2 + 0.55], rx: 0.0, c: dark });
  if (r() < K.awningOdds) put(G, 'plain', box(fw, 0.015, 0.3), { p: [fx, H - 0.32, d / 2 + 0.3], rx: 0.3, c: stripe });
  /* goods on the counter */
  const mix = K.goods[Math.floor(r() * K.goods.length)];
  const good = (x, y, z) => {
   const t = mix.kinds[Math.floor(r() * mix.kinds.length)];
   const c = mix.cols[Math.floor(r() * mix.cols.length)];
   if (t === 'jar') put(G, 'plain', cyl(0.05, 0.05, 0.14, 8), { p: [x, y, z], c });
   else if (t === 'mug') put(G, 'plain', cyl(0.045, 0.04, 0.09, 8), { p: [x, y, z], c });
   else if (t === 'candle') put(G, 'plain', cyl(0.025, 0.025, 0.18, 6), { p: [x, y, z], c });
   else if (t === 'cookie') put(G, 'plain', cyl(0.07, 0.07, 0.025, 8), { p: [x, y, z], c, ry: r() });
   else if (t === 'textile') {
    put(G, 'knit', box(0.3, 0.05, 0.22), { p: [x, y, z], c, ry: (r() - 0.5) * 0.3 });
    put(G, 'knit', box(0.28, 0.05, 0.2), { p: [x, y + 0.05, z], c: c.map(v => v * 0.8), ry: (r() - 0.5) * 0.3 });
   } else put(G, 'plain', box(0.13 + 0.07 * r(), 0.1 + 0.1 * r(), 0.12), { p: [x, y, z], c, ry: (r() - 0.5) * 0.6 });
   stat.goods++;
  };
  const nx = 7;
  for (let i = 0; i < nx; i++) if (r() < K.fill) good(-w / 2 + 0.25 + (i * (w - 0.5)) / (nx - 1), 0.97, d / 2 - 0.05 + 0.18 * (r() - 0.5));
  for (const [y, z] of [[1.45, -d / 2 + 0.2], [1.95, -d / 2 + 0.2]]) {
   put(G, 'plank', box(w - 0.2, 0.035, 0.3), { p: [0, y - 0.035, z], c: dark });
   for (let i = 0; i < 6; i++) if (r() < K.fill) good(-w / 2 + 0.3 + (i * (w - 0.6)) / 5, y, z);
  }
 }
 /* warm lights under the eave: a sagging string of small bulbs along the front beam, a lantern at one post */
 const nbulb = K.bulbs;
 const sag = [];
 for (let i = 0; i < nbulb; i++) {
  const t = i / (nbulb - 1);
  const x = -w / 2 + 0.05 + t * (w - 0.1);
  const y = H - 0.2 - K.sag * 4 * t * (1 - t);
  sag.push([x, y + 0.0, d / 2 + 0.3]);
  put(G, 'stallbulb', new THREE.OctahedronGeometry(0.03), { p: [x, y - 0.03, d / 2 + 0.3], c: [1, 0.85, 0.6] });
  stat.bulbs++;
 }
 put(G, 'plain', tube(sag.map(p => [p[0], p[1] + 0.0, p[2]]), 0.004, 14, 3), { c: BLACK });
 const lx = mx * (w / 2 - 0.12);
 put(G, 'plain', box(0.12, 0.02, 0.12), { p: [lx, H - 0.5, d / 2 + 0.3], c: BLACK });
 put(G, 'stallbulb', box(0.09, 0.14, 0.09), { p: [lx, H - 0.66, d / 2 + 0.3], c: [1, 0.8, 0.5] });
 stat.bulbs++;
 /* something hanging from the front beam */
 for (let i = 0; i < 2; i++) put(G, 'plain', cyl(0.03, 0.05, 0.2, 8), { p: [-0.4 + i * 0.8 + 0.2 * mx, H - 0.5, d / 2 + 0.2], c: [0.55, 0.3 + 0.15 * r(), 0.2] });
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
  put(G, 'rsnow', roofSlab(2.0, 0.95 / Math.cos(ha), sd, ha, 7 + sd * 3), { p: [0, 3.0 - 0.18 - 0.23, sd * 0.37], rx: sd * ha });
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
 snowCollar(G, 0.3, 3);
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
 put(G, 'rsnow', roofSlab(w + 0.2, d + 0.3, 1, 0, 2.5), { p: [0, 2.58, 0] });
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
/* the modern parked car (gen/carModel.js, variants in carKit.json); the old-town car above stays as it was */
const carModern = (vi, state = null) => makeCar(CAR_KIT, vi - 1, { THREE, put, newG, fin, box, ball }, state);
/* the bare rectangle of asphalt where a parked car just left (lib/modernParking.js): a thin dark slab, the road's own wetness shows round it */
function bareBay() {
 const B = CAR_KIT.states.bare;
 const G = newG(B.L / 2 + B.margin);
 put(G, 'plain', box(B.W + 2 * B.margin, B.h, B.L + 2 * B.margin), { p: [0, 0, 0], c: B.colour });
 return fin(G);
}
function manhole() {
 const G = newG(0.4);
 put(G, 'plain', cyl(0.38, 0.38, 0.012, 20), { p: [0, 0.0, 0], c: [0.1, 0.1, 0.11] });
 put(G, 'steel', cyl(0.4, 0.4, 0.008, 20), { p: [0, 0.0, 0], c: [0.2, 0.2, 0.21] });
 return fin(G);
}
/* ---------- Christmas and household clutter (placement: lib/townClutter.js); low-poly, they come by the dozen ---------- */
const FIR = [0.1, 0.22, 0.13];
/* a thin flat snow pad on a top (box, 12 tris) */
const pad = (G, p, w, d, t = 0.03) => put(G, 'rsnow', box(w, t, d), { p });
/* a two-wheel kerbside bin; v picks the body colour (green rest waste, grey, blue paper, brown compost); back (-z) to the wall */
function wheelieBin(seed) {
 const G = newG(0.5);
 const c = [[0.12, 0.3, 0.16], [0.3, 0.31, 0.32], [0.12, 0.25, 0.5], [0.33, 0.22, 0.13]][(seed - 1) % 4];
 put(G, 'plain', box(0.56, 0.92, 0.66), { p: [0, 0.06, 0], c });
 put(G, 'plain', box(0.6, 0.05, 0.74), { p: [0, 0.98, 0.02], c: c.map(x => x * 0.8) });
 put(G, 'plain', box(0.5, 0.04, 0.04), { p: [0, 0.94, -0.36], c: BLACK });
 for (const sd of [-1, 1]) put(G, 'plain', cyl(0.1, 0.1, 0.05, 8), { p: [sd * 0.3, 0.1, -0.28], rz: Math.PI / 2, c: BLACK });
 pad(G, [0, 1.03, 0.02], 0.56, 0.68);
 return fin(G);
}
/* a 1100 l four-wheel recycling container, curved lid; blue (paper) or yellow (packaging) */
function recycleBin(seed) {
 const G = newG(0.8);
 const c = seed % 2 ? [0.14, 0.3, 0.6] : [0.82, 0.66, 0.12];
 put(G, 'plain', box(1.24, 0.95, 0.98), { p: [0, 0.14, 0], c });
 put(G, 'plain', cyl(0.5, 0.5, 1.26, 8).rotateZ(Math.PI / 2).translate(0.63, 0, 0), { p: [0, 1.0, 0], s: [1, 0.3, 1], c: c.map(x => x * 0.85) });
 for (const x of [-0.5, 0.5]) for (const z of [-0.38, 0.38]) put(G, 'plain', cyl(0.07, 0.07, 0.05, 6), { p: [x, 0.07, z], rz: Math.PI / 2, c: BLACK });
 put(G, 'rsnow', ball(1, 8, 4), { p: [0, 1.12, 0], s: [0.6, 0.06, 0.46] });
 return fin(G);
}
/* a yellow grit / sand bin with a sloping lid */
function gritBin() {
 const G = newG(0.6);
 const c = [0.85, 0.68, 0.1];
 put(G, 'plain', box(1.0, 0.62, 0.62), { c });
 put(G, 'plain', box(1.06, 0.05, 0.72), { p: [0, 0.64, 0], rx: -0.12, c: c.map(x => x * 0.85) });
 put(G, 'rsnow', box(0.98, 0.04, 0.66), { p: [0, 0.69, 0], rx: -0.12 });
 return fin(G);
}
/* a besom broom leaning on the wall (-z) */
function broom() {
 const G = newG(0.4);
 const T = 0.18;
 put(G, 'plank', cyl(0.014, 0.014, 1.2, 5), { p: [0, 0.32, -0.05], rx: -T, c: [0.62, 0.5, 0.36] });
 put(G, 'plain', cyl(0.12, 0.04, 0.34, 7), { p: [0, 0, 0], rx: -T, c: [0.6, 0.48, 0.26] });
 return fin(G);
}
/* a door wreath (faces +z): fir ring, red bow, a few berries, a line of snow on top */
function wreath(seed) {
 const G = newG(0.3);
 put(G, 'plain', new THREE.TorusGeometry(0.2, 0.06, 5, 12), { s: [1, 1, 0.8], c: FIR });
 const bow = seed % 2 ? [0.62, 0.08, 0.07] : [0.75, 0.6, 0.2];
 for (const sd of [-1, 1]) put(G, 'plain', new THREE.OctahedronGeometry(0.05), { p: [sd * 0.05, -0.2, 0.05], s: [1.3, 0.7, 0.4], c: bow });
 for (let i = 0; i < 4; i++) put(G, 'plain', new THREE.OctahedronGeometry(0.022), { p: [0.2 * Math.cos(0.6 + i * 1.5), 0.2 * Math.sin(0.6 + i * 1.5), 0.05], c: [0.7, 0.05, 0.05] });
 put(G, 'rsnow', box(0.24, 0.025, 0.08), { p: [0, 0.255, 0] });
 return fin(G);
}
/* a fir in a wooden tub with a few lit bulbs and snow on its tiers; front (+z) to the street */
function firTub(seed) {
 const r = mul(seed * 41 + 3);
 const G = newG(0.5);
 put(G, 'plank', lathe([[0, 0], [0.24, 0], [0.28, 0.42], [0, 0.42]], 8), { c: [0.62, 0.48, 0.34] });
 for (const [y, rr, h] of [[0.4, 0.36, 0.55], [0.72, 0.28, 0.5], [1.02, 0.18, 0.42]]) {
  put(G, 'plain', cyl(rr, 0, h, 8), { p: [0, y, 0], ry: r(), c: FIR });
  put(G, 'rsnow', cyl(rr * 0.6, 0, h * 0.35, 6), { p: [0, y + h * 0.55, 0] });
 }
 for (let i = 0; i < 10; i++) {
  const t = i / 10;
  const a = i * 2.4 + r();
  const y = 0.48 + t * 0.85;
  const rr = 0.32 * (1 - t) + 0.04;
  put(G, 'fairy', new THREE.OctahedronGeometry(0.022), { p: [Math.cos(a) * rr, y, Math.sin(a) * rr], c: [1, 0.9, 0.7] });
 }
 return fin(G);
}
/* the market Christmas tree: 9 m, seven fir tiers with snow, spiral strings of lit bulbs (emissive only, no lights), a star; a plank fence ring at the foot */
function xmasTree() {
 const G = newG(4);
 put(G, 'plank', cyl(0.22, 0.16, 1.4, 8), { c: [0.4, 0.3, 0.22] });
 const T = 7;
 for (let i = 0; i < T; i++) {
  const t = i / T;
  const y = 0.8 + t * 7.2;
  const rr = 2.6 * (1 - t) + 0.35;
  const h = 2.2 - t * 0.9;
  put(G, 'plain', cyl(rr, 0, h, 14), { p: [0, y, 0], ry: i * 0.7, c: FIR.map(x => x * (0.9 + 0.2 * ((i * 37) % 5) / 5)) });
  put(G, 'rsnow', cyl(rr * 0.55, 0, h * 0.3, 10), { p: [0, y + h * 0.62, 0], ry: i * 0.7 });
 }
 for (let i = 0; i < 190; i++) {
  const t = i / 190;
  const a = t * 6.2832 * 9;
  const y = 1.1 + t * 7.6;
  const rr = (2.75 * (1 - (y - 0.8) / 7.2) + 0.2) * 0.86;
  put(G, 'fairy', new THREE.OctahedronGeometry(0.045), { p: [Math.cos(a) * rr, y, Math.sin(a) * rr], c: i % 3 ? [1, 0.9, 0.7] : [1, 0.75, 0.5] });
 }
 put(G, 'fairy', new THREE.OctahedronGeometry(0.28), { p: [0, 9.35, 0], s: [1, 1.2, 0.35], c: [1, 0.95, 0.8] });
 for (let i = 0; i < 12; i++) {
  const a = (i / 12) * 6.2832;
  put(G, 'plank', box(1.6, 0.5, 0.05), { p: [Math.cos(a) * 3, 0, Math.sin(a) * 3], ry: -a + Math.PI / 2, c: [0.55, 0.42, 0.3] });
  pad(G, [Math.cos(a) * 3, 0.5, Math.sin(a) * 3], 1.5, 0.07, 0.025);
 }
 return fin(G);
}
/* an enamel street-name plaque on a corner wall (back -z): the front reads row seed - 1 of the 'plaque' atlas (propmats.js, lib/townClutter.js STREET_NAMES) */
function namePlaque(seed) {
 const G = newG(0.4);
 const g = put(G, 'plaque', box(0.62, 0.17, 0.02), { p: [0, -0.085, 0.01] });
 const P = g.attributes.position;
 const N = g.attributes.normal;
 const U = g.attributes.uv;
 const R = 16;
 for (let i = 0; i < P.count; i++) {
  const front = N.getZ(i) > 0.5;
  U.setXY(i, front ? (P.getX(i) + 0.31) / 0.62 : 0.004, 1 - (seed - (front ? (P.getY(i) + 0.085) / 0.17 : 0.5)) / R);
 }
 pad(G, [0, 0.085, 0.01], 0.6, 0.02, 0.012);
 return fin(G);
}
/* a pine garland swagged across a shop front (local x, span L), bulbs along it, bows at the ends; scale = span */
function garland(span, k) {
 const G = newG(span / 2);
 const pts = sagWire(span, 0, 0.18);
 put(G, 'plain', tube(pts.map(([x, y]) => [x, y, 0.04]), 0.07, Math.min(14, Math.ceil(span * 2)), 5), { c: FIR });
 for (let i = 1; i < 10; i++) {
  const t = i / 10;
  put(G, 'fairy', new THREE.OctahedronGeometry(0.025), { p: [(t - 0.5) * span, -0.72 * t * (1 - t) - 0.05, 0.1], c: [1, 0.9, 0.7] });
 }
 const bow = k % 2 ? [0.62, 0.08, 0.07] : [0.75, 0.6, 0.2];
 for (const sd of [-1, 1]) put(G, 'plain', new THREE.OctahedronGeometry(0.07), { p: [sd * span * 0.5, 0, 0.08], s: [1.3, 0.8, 0.4], c: bow });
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
 'car-modern': s => carModern(s),
 'car-capped': s => carModern(s, 'capped'),
 'car-dusted': s => carModern(s, 'dusted'),
 'bare-bay': () => bareBay(),
 manhole: () => manhole(),
 bench: s => reuse('bench', s),
 woodpile: s => reuse('woodpile', s),
 sled: s => reuse('sled', s),
 signpost: s => signpost(s),
 'wheelie-bin': s => wheelieBin(s),
 'recycle-bin': s => recycleBin(s),
 'grit-bin': () => gritBin(),
 broom: () => broom(),
 wreath: s => wreath(s),
 'fir-tub': s => firTub(s),
 'xmas-tree': () => xmasTree(),
 'name-plaque': s => namePlaque(s),
 'person-stand': s => pedestrian('stand', s),
 'person-walk': s => pedestrian('walk', s),
 'person-pair': s => pedestrian('pair', s),
 'person-trio': s => pedestrian('trio', s),
 'bench-snow': s => benchSnow(s),
 planter: s => planter(s),
 'flower-box': s => flowerBox(s),
 'a-frame': s => aFrame(s),
 'shop-sign': s => shopSign(s),
 'cast-bollard': () => castBollard(),
 'parking-meter': () => parkingMeter(),
 'news-box': s => newsBox(s),
 'bike-stand': s => bikeStand(s)
};
const SPANS = { 'hanging-lamp': hangingLamp, 'string-lights': (L, k) => stringLights(L, k, false), swag: (L, k) => stringLights(L, k, true), 'wire-span': wireSpan, garland };
/* the street prop catalogue (propCatalog.json street: type -> variant count, MAKE types then SPANS types); every type there has a builder above */
export const PROP_TYPES = Object.keys(CATALOG.street);
const VARIANTS = CATALOG.street;
const CACHE = new Map();
/* a prop: type, variant seed v (0..1 from the Points attribute), scale (span types: span in m). Cached per type + variant (+ span, to 0.5 m for hanging lamps, 0.25 m for strings). */
export function streetProp(type, v = 0, scale = 1) {
 const nv = VARIANTS[type] ?? 1;
 const vi = Math.floor(v * nv) % nv;
 const Q = type === 'hanging-lamp' ? 2 : 4;
 const L = Math.max(1.5, Math.round(scale * Q) / Q);
 const key = type === 'hanging-lamp' ? `${type}|${L}` : SPANS[type] ? `${type}|${vi}|${L}` : `${type}|${vi}`;
 let G = CACHE.get(key);
 if (!G) {
  G = SPANS[type] ? SPANS[type](L, vi + 1) : MAKE[type]?.(vi + 1);
  if (G) CACHE.set(key, G);
 }
 return G;
}
export const clearPropCache = () => {
 CACHE.forEach(G => Object.values(G.g).forEach(g => g.dispose()));
 CACHE.clear();
};

/* ---------- string lights and overhead wires (placement: lib/streetLights.js) ---------- */
/* a sagging wire across local x, centred, ends at height h */
const sagWire = (span, h, sag, z = 0) =>
 [...Array(9)].map((_, i) => {
  const t = i / 8;
  return [(t - 0.5) * span, h - sag * 4 * t * (1 - t), z];
 });
/* Christmas string: a thin dark flex with small warm bulbs every ~0.42 m (the 'fairy' key: emissive when lit, no light per bulb), hooks at both ends; post = a cast-iron post at the -x end (market swags). k = SPAN_H index + 1 */
function stringLights(span, k, post) {
 const G = newG(span / 2);
 const h = SPAN_H[k - 1];
 const sag = 0.22 + 0.045 * span;
 put(G, 'steel', tube(sagWire(span, h, sag), 0.006, Math.min(16, Math.max(6, Math.ceil(span * 1.2))), 3), { c: [0.08, 0.09, 0.08] });
 const nb = Math.max(3, Math.round(span / 0.42));
 for (let i = 1; i < nb; i++) {
  const t = i / nb;
  put(G, 'fairy', new THREE.OctahedronGeometry(0.028), { p: [(t - 0.5) * span, h - sag * 4 * t * (1 - t) - 0.04, 0], s: [1, 1.4, 1], c: [1, 0.93, 0.78] });
 }
 for (const sd of [-1, 1]) put(G, 'paint', box(0.05, 0.05, 0.05), { p: [sd * span * 0.5, h - 0.03, 0], c: DARK });
 if (post) put(G, 'paint', cyl(0.06, 0.045, h + 0.08, 6), { p: [-span * 0.5, 0, 0], c: CAST });
 return fin(G);
}
/* plain overhead wires: two thin dark cables between L-brackets on the facing walls, slight sag. k = SPAN_H index + 1 */
function wireSpan(span, k) {
 const G = newG(span / 2);
 const h = SPAN_H[k - 1] + 0.35;
 const w = Math.max(0.5, span - 0.7);
 for (const z of [-0.12, 0.12]) put(G, 'steel', tube(sagWire(w, h, 0.08 + 0.022 * span, z), 0.008, Math.min(12, Math.max(6, Math.ceil(span))), 3), { c: [0.1, 0.1, 0.11] });
 for (const sd of [-1, 1]) {
  put(G, 'paint', box(0.4, 0.05, 0.05), { p: [sd * (span * 0.5 - 0.2), h + 0.02, 0], c: DARK });
  put(G, 'paint', box(0.05, 0.3, 0.05), { p: [sd * (span * 0.5 - 0.03), h - 0.22, 0], c: DARK });
  for (const z of [-0.12, 0.12]) put(G, 'paint', cyl(0.025, 0.02, 0.07, 6), { p: [sd * w * 0.5, h - 0.02, z], c: [0.55, 0.42, 0.3] });
 }
 return fin(G);
}
/* per-lamp variety of a warm lantern bulb: a little dimmer (rgb scale, never above 1.0 .. 0.78), a few warmer (blue and green pulled down), and a photocell threshold 'th' (0..lampKits.json vary.th) so the lamps of one street switch on one after another at dusk and off one after another at dawn */
export function lanternBulbVar(g, x, z) {
 const V = LAMP_KIT.vary;
 const h = i => {
  const v = Math.sin(x * 12.9898 + z * 78.233 + i * 37.719) * 43758.5453;
  return v - Math.floor(v);
 };
 const b = 1 - V.dim * h(1);
 const w = h(2) < V.warmOdds ? V.warm : 0;
 const C = g.attributes.color;
 for (let i = 0; i < C.count; i++) C.setXYZ(i, C.getX(i) * b, C.getY(i) * b * (1 - 0.15 * w), C.getZ(i) * b * (1 - 0.45 * w));
 g.setAttribute('th', new THREE.BufferAttribute(new Float32Array(C.count).fill(V.th * h(3)), 1));
 return g;
}
/* merged meshes for a prop list (the town sink): one geometry per material key, each prop on the ground at its midpoint (or at o.y: wall-mounted) */
export function propSet(list, ground) {
 const parts = {};
 const M = new THREE.Matrix4();
 for (const o of list) {
  const G = streetProp(o.type, o.v ?? 0, o.scale ?? 1);
  if (!G) continue;
  M.makeRotationY(o.rot).setPosition(o.x, o.y ?? ground(o.x, o.z), o.z);
  const stK = LAMP_KIT.bulbTypes.includes(o.type) ? lampState(o) : 'mercury';
  for (const k in G.g) (parts[k === 'bulb' ? (stK !== 'mercury' ? LAMP_KIT.bulbMat[stK] : LAMP_KIT.typeBulb[o.type] ?? k) : k] ??= []).push(k === 'bulb' && stK === 'mercury' && LAMP_KIT.typeBulb[o.type] ? lanternBulbVar(G.g[k].clone(), o.x, o.z).applyMatrix4(M) : G.g[k].clone().applyMatrix4(M));
 }
 const S = newG(1);
 for (const k in parts) S.g[k] = mergeGeometries(parts[k]);
 return S;
}

/* ---------- street clutter (placement: lib/townClutter.js, lib/streetPlace.js; tuning: streetKit.json clutter) ---------- */
/* the lantern head of the old-town posts: a ~0.35 x 0.6 m glass box (four tapering panes, lit core), bottom plate, corner frame in the highlight green, eave plate, pyramid cap and finial, snow on top; (x, y, z) = centre of the glass */
function lanternHead(G, x, y, z) {
 const w0 = 0.2;
 const w1 = 0.25;
 const hh = 0.34;
 put(G, 'lglass', new THREE.CylinderGeometry(w1, w0, hh, 4, 1, true).rotateY(Math.PI / 4), { p: [x, y, z], flat: true, gl: [4, Math.PI / 4, hh] });
 lanternGrime(G, x, y, z, 4, w1, w0, hh, Math.PI / 4);
 /* small bulb in the middle of the pane (streetKit.json lantern.headBulbR), not a lit box filling it */
 put(G, 'bulb', ball(STREET_KIT.lantern.headBulbR, 12, 9), { p: [x, y, z], s: [1, 1.3, 1], c: [1, 0.97, 0.9] });
 for (let i = 0; i < 4; i++) {
  const a = Math.PI / 4 + (i * Math.PI) / 2;
  put(G, 'lpaint', tube([[x + Math.cos(a) * w0, y - hh / 2, z + Math.sin(a) * w0], [x + Math.cos(a) * w1, y + hh / 2, z + Math.sin(a) * w1]], 0.014, 2, 5), { c: POST_HI });
 }
 put(G, 'lpaint', box(0.34, 0.05, 0.34), { p: [x, y - hh / 2 - 0.05, z], c: POST, ry: 0.0 });
 put(G, 'lpaint', cyl(0.1, 0.05, 0.08, 8), { p: [x, y - hh / 2 - 0.12, z], c: POST });
 put(G, 'lpaint', box(0.42, 0.03, 0.42), { p: [x, y + hh / 2, z], c: POST_HI });
 put(G, 'lpaint', new THREE.CylinderGeometry(0.03, 0.27, 0.15, 4).rotateY(Math.PI / 4), { p: [x, y + hh / 2 + 0.105, z], c: POST, flat: true });
 put(G, 'lpaint', ball(0.035, 10, 8), { p: [x, y + hh / 2 + 0.2, z], c: POST_HI });
 put(G, 'lpaint', cyl(0.012, 0.002, 0.07, 6), { p: [x, y + hh / 2 + 0.22, z], c: POST });
 snow(G, [x, y + hh / 2 + 0.07, z], 0.2, 0.05, 0.2);
}
/* a wooden bench with cast-iron ends and a cap of snow on the seat and the back rail */
function benchSnow(seed) {
 const r = mul(seed * 53 + 5);
 const G = newG(1);
 const wood = [0.42 + r() * 0.1, 0.3, 0.2];
 for (let i = 0; i < 4; i++) put(G, 'plank', box(1.6, 0.04, 0.08), { p: [0, 0.44, -0.16 + i * 0.1], c: wood });
 for (let i = 0; i < 2; i++) put(G, 'plank', box(1.6, 0.08, 0.03), { p: [0, 0.68 + i * 0.14, -0.24], rx: -0.12, c: wood });
 for (const sd of [-1, 1]) {
  put(G, 'paint', box(0.05, 0.44, 0.44), { p: [sd * 0.72, 0, -0.04], c: POST });
  put(G, 'paint', box(0.05, 0.5, 0.04), { p: [sd * 0.72, 0.44, -0.26], rx: -0.12, c: POST });
  put(G, 'paint', box(0.07, 0.04, 0.5), { p: [sd * 0.72, 0.58, -0.02], c: POST_HI });
 }
 snow(G, [0, 0.49, -0.02], 0.78, 0.05, 0.19);
 snow(G, [0, 0.9, -0.25], 0.75, 0.025, 0.05);
 return fin(G);
}
/* a dead stem with a cap of snow: a thin bent tube from p up and out, snow lump on its tip */
const stem = (G, p, h, lean, c = [0.32, 0.25, 0.17]) => {
 const tip = [p[0] + lean[0], p[1] + h, p[2] + lean[1]];
 put(G, 'plain', tube([p, [p[0] + lean[0] * 0.3, p[1] + h * 0.55, p[2] + lean[1] * 0.3], tip], 0.007, 4, 3), { c });
 snow(G, [tip[0], tip[1] + 0.012, tip[2]], 0.035, 0.022, 0.035);
};
/* a wooden / stone planter box on the ground: soil under a snow cover, dead stems with snow caps, a dusting of fir twigs */
function planter(seed) {
 const r = mul(seed * 71 + 9);
 const G = newG(0.5);
 const w = 0.6 + r() * 0.3;
 const stone = seed % 2 === 0;
 const c = stone ? [0.55, 0.54, 0.5] : [0.36, 0.26, 0.17];
 put(G, stone ? 'rock' : 'plank', box(w, 0.36, 0.34), { p: [0, 0, 0], c });
 put(G, stone ? 'rock' : 'plank', box(w + 0.06, 0.04, 0.4), { p: [0, 0.36, 0], c: c.map(x => x * 0.85) });
 snow(G, [0, 0.4, 0], w / 2 - 0.02, 0.05, 0.16);
 const n = 7 + Math.floor(r() * 5);
 for (let i = 0; i < n; i++) stem(G, [(r() - 0.5) * (w - 0.1), 0.42, (r() - 0.5) * 0.2], 0.3 + r() * 0.35, [(r() - 0.5) * 0.25, (r() - 0.5) * 0.15]);
 return fin(G);
}
/* a window box on the wall (back -z, mounted at its own y): planks, snow, dead stems with caps */
function flowerBox(seed) {
 const r = mul(seed * 37 + 11);
 const G = newG(0.5);
 const w = 0.8 + r() * 0.3;
 const c = [0.34, 0.22, 0.14];
 put(G, 'plank', box(w, 0.16, 0.16), { p: [0, -0.16, 0.1], c });
 for (const sd of [-1, 1]) put(G, 'paint', box(0.02, 0.1, 0.1), { p: [sd * (w / 2 - 0.1), -0.28, 0.04], c: POST });
 snow(G, [0, 0.02, 0.1], w / 2 - 0.02, 0.045, 0.07);
 for (let i = 0; i < 6; i++) stem(G, [(r() - 0.5) * (w - 0.1), 0.0, 0.1 + (r() - 0.5) * 0.06], 0.14 + r() * 0.2, [(r() - 0.5) * 0.15, 0.04 + r() * 0.08]);
 return fin(G);
}
/* a sandwich board (A-frame): two chalkboard leaves on hinges, a painted border and a line of snow on the ridge */
function aFrame(seed) {
 const G = newG(0.5);
 const T = 0.2;
 const frame = [0.4, 0.28, 0.16];
 const board = seed % 2 ? [0.1, 0.12, 0.11] : [0.55, 0.12, 0.1];
 for (const sd of [-1, 1]) {
  const z = sd * 0.2;
  put(G, 'plank', box(0.62, 0.92, 0.035), { p: [0, 0.0, z], rx: sd * T, c: frame });
  put(G, 'plain', box(0.52, 0.72, 0.012), { p: [0, 0.09, z + sd * 0.022], rx: sd * T, c: board });
  for (let i = 0; i < 4; i++) put(G, 'plain', box(0.36 - i * 0.04, 0.025, 0.006), { p: [0, 0.62 - i * 0.13, z + sd * 0.03], rx: sd * T, c: [0.9, 0.88, 0.8] });
 }
 snow(G, [0, 0.9, 0], 0.3, 0.025, 0.04);
 return fin(G);
}
/* a hanging shop sign on a scrolled bracket (back -z, mounted at its own y): arm, hanging board with a plain coloured face and a pale emblem */
function shopSign(seed) {
 const r = mul(seed * 29 + 3);
 const G = newG(0.6);
 put(G, 'paint', box(0.06, 0.3, 0.02), { p: [0, -0.15, 0.01], c: POST });
 put(G, 'paint', tube([[0, 0, 0.02], [0, 0, 0.5], [0, -0.05, 0.62]], 0.012, 6, 5), { c: POST });
 scroll(G, [0, -0.2, 0.03], [0, 1], 0.14, 0.04, 1.0, 0.009, POST);
 const col = [[0.5, 0.12, 0.1], [0.1, 0.3, 0.22], [0.16, 0.2, 0.4], [0.62, 0.45, 0.12]][Math.floor(r() * 4) % 4];
 for (const sd of [-0.18, 0.18]) put(G, 'steel', tube([[0, 0, sd + 0.3], [0, -0.14, sd + 0.3]], 0.004, 2, 3), { c: [0.1, 0.1, 0.1] });
 put(G, 'plank', box(0.04, 0.5, 0.5), { p: [0, -0.64, 0.3], c: col });
 put(G, 'plain', ball(0.11, 10, 8), { p: [0.03, -0.4, 0.3], s: [0.2, 1, 1], c: [0.92, 0.85, 0.65] });
 snow(G, [0, -0.13, 0.3], 0.04, 0.025, 0.26);
 return fin(G);
}
/* a cast-iron bollard: turned dark-green body with highlight rings and a domed cap */
function castBollard() {
 const G = newG(0.3);
 put(G, 'paint', lathe([[0.0, 0], [0.13, 0], [0.12, 0.08], [0.085, 0.14], [0.08, 0.6], [0.1, 0.64], [0.1, 0.7], [0.07, 0.76], [0.0, 0.8]], 14), { c: POST });
 ring(G, 0.088, 0.014, 0.16, POST_HI);
 ring(G, 0.104, 0.014, 0.66, POST_HI);
 snow(G, [0, 0.8, 0], 0.07, 0.03, 0.07);
 return fin(G);
}
/* a pay-and-display parking meter on a steel post (display facing +z) */
function parkingMeter() {
 const G = newG(0.3);
 put(G, 'steel', cyl(0.035, 0.03, 1.1, 8), { c: [0.35, 0.36, 0.38] });
 put(G, 'plain', box(0.24, 0.3, 0.12), { p: [0, 1.1, 0], c: [0.12, 0.2, 0.34] });
 put(G, 'plain', box(0.16, 0.08, 0.01), { p: [0, 1.28, 0.062], c: [0.7, 0.85, 0.7] });
 put(G, 'steel', box(0.1, 0.05, 0.012), { p: [0, 1.17, 0.063], c: [0.7, 0.7, 0.72] });
 snow(G, [0, 1.41, 0], 0.13, 0.03, 0.07);
 return fin(G);
}
/* a free-newspaper box on a pavement: coloured body, window, snow on the lid */
function newsBox(seed) {
 const G = newG(0.4);
 const c = [[0.75, 0.15, 0.1], [0.1, 0.25, 0.6], [0.9, 0.7, 0.1]][seed % 3];
 put(G, 'steel', box(0.1, 0.18, 0.1), { p: [0, 0, 0], c: [0.3, 0.3, 0.32] });
 put(G, 'plain', box(0.42, 0.9, 0.38), { p: [0, 0.18, 0], c });
 put(G, 'glass', box(0.3, 0.3, 0.01), { p: [0, 0.6, 0.195], c: [0.7, 0.8, 0.85] });
 put(G, 'plain', box(0.14, 0.05, 0.012), { p: [0, 0.4, 0.195], c: [0.1, 0.1, 0.1] });
 snow(G, [0, 1.09, 0], 0.22, 0.04, 0.2);
 return fin(G);
}
/* a bike stand: a row of hoops with two to three parked bicycles standing in it (low-poly: wheels, frame, bars; local x along the row) */
function bikeStand(seed) {
 const r = mul(seed * 61 + 7);
 const G = newG(1.3);
 const n = 5;
 for (let i = 0; i < n; i++) put(G, 'steel', new THREE.TorusGeometry(0.28, 0.018, 6, 14, Math.PI), { p: [-0.8 + i * 0.4, 0.0, 0], c: [0.45, 0.46, 0.5] });
 const cols = [[0.2, 0.28, 0.2], [0.6, 0.12, 0.1], [0.15, 0.2, 0.4], [0.15, 0.15, 0.16]];
 const bikes = 2 + (r() < 0.5 ? 1 : 0);
 for (let b = 0; b < bikes; b++) {
  const x = -0.6 + b * 0.4 + (bikes === 2 ? 0.2 : 0);
  const col = cols[Math.floor(r() * cols.length)];
  for (const z of [-0.36, 0.36]) put(G, 'steel', new THREE.TorusGeometry(0.33, 0.016, 5, 18), { p: [x, 0.35, z], ry: Math.PI / 2, c: [0.12, 0.12, 0.13] });
  put(G, 'paint', tube([[x, 0.35, -0.36], [x, 0.36, -0.05], [x, 0.78, 0.12], [x, 0.8, -0.14], [x, 0.36, -0.05], [x, 0.78, 0.12], [x, 0.82, 0.3], [x, 0.35, 0.36]], 0.014, 18, 5), { c: col });
  put(G, 'steel', tube([[x - 0.2, 0.9, 0.3], [x + 0.2, 0.9, 0.3]], 0.011, 2, 4), { c: [0.5, 0.5, 0.52] });
  put(G, 'plain', box(0.06, 0.04, 0.2), { p: [x, 0.82, -0.18], c: [0.08, 0.06, 0.05] });
  snow(G, [x, 0.86, -0.18], 0.04, 0.025, 0.08);
 }
 return fin(G);
}
