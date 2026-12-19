/*
 * pedestrian.js - sparse low-poly pedestrians in winter clothes for the street layer and the old town (placement: lib/streetPeople.js, numbers: lib/townLife.json "people").
 * pedestrian(kind, variant) -> { g: { plain: BufferGeometry }, r, lt: null, lk, meta: [{ h, head, shoulder, tris.. }] }, local frame as every street prop: y = 0 on the ground, front = +z.
 *  kind 'stand' (arms down, weight on one leg), 'walk' (mid-stride, arms swinging) or 'pair' (two figures facing each other along local x, one gesturing).
 *  Each figure ~400-600 triangles: tapered legs and boots, an A-line coat lofted from elliptical rings, sleeves, gloved hands, a head (height = body height / 7.5) with a beanie or hair,
 *  an optional scarf and an optional shoulder bag. Heights, colours, hats and bags come from the variant's own seeded stream, so the same variant is always the same person.
 * Vertex colours only (the 'plain' material key); sRGB values are linearised like every street prop. All code here is our own (no external source).
 */
import * as THREE from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { mul } from '../lib/util.js';
import LIFE from '../lib/townLife.json' with { type: 'json' };

const LK = LIFE.people.look;
const lin = c => c.map(x => x ** 2.2);
const pickW = (tab, r) => {
 const sum = tab.reduce((a, e) => a + e[1], 0);
 let a = r * sum;
 for (const e of tab) if ((a -= e[1]) <= 0) return e[0];
 return tab[tab.length - 1][0];
};
const tint = (c, r, k) => c.map(x => Math.min(1, Math.max(0, x * (1 + (r - 0.5) * k))));

/* one part into the list: geometry g (any), transform m, colour c (sRGB) */
function add(list, g, m, c) {
 if (g.index) g = g.toNonIndexed();
 g.applyMatrix4(m);
 for (const a of Object.keys(g.attributes)) if (!['position', 'normal'].includes(a)) g.deleteAttribute(a);
 g.computeVertexNormals();
 const n = g.attributes.position.count;
 const col = new Float32Array(n * 3);
 const cc = lin(c);
 for (let i = 0; i < n; i++) col.set(cc, i * 3);
 g.setAttribute('color', new THREE.BufferAttribute(col, 3));
 g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(n * 2), 2));
 list.push(g);
}
const T = (x, y, z) => new THREE.Matrix4().makeTranslation(x, y, z);
const RX = a => new THREE.Matrix4().makeRotationX(a);
const RZ = a => new THREE.Matrix4().makeRotationZ(a);
const RY = a => new THREE.Matrix4().makeRotationY(a);
const S = (x, y, z) => new THREE.Matrix4().makeScale(x, y, z);
const mm = (...ms) => ms.reduce((a, b) => a.multiply(b), new THREE.Matrix4());
/* a tapered limb hanging from its top: radius r0 at the top, r1 at the bottom, length L, 6 sides; pivot at the top so a rotation swings it */
const limb = (r0, r1, L, seg = 6) => new THREE.CylinderGeometry(r0, r1, L, seg, 1).translate(0, -L / 2, 0);
/* a loft through rings [y, rx, rz, cz] (8 sides, front = +z), closed at both ends */
function loft(rings, seg = 8) {
 const pos = [];
 const idx = [];
 for (const [y, rx, rz, cz] of rings) for (let i = 0; i < seg; i++) pos.push(Math.sin((i / seg) * 6.2832) * rx, y, cz + Math.cos((i / seg) * 6.2832) * rz);
 for (let k = 0; k < rings.length - 1; k++)
  for (let i = 0; i < seg; i++) {
   const a = k * seg + i;
   const b = k * seg + ((i + 1) % seg);
   idx.push(a, a + seg, b, b, a + seg, b + seg);
  }
 for (const [k, up] of [[0, 0], [rings.length - 1, 1]]) {
  const c = pos.length / 3;
  pos.push(0, rings[k][0], rings[k][3]);
  for (let i = 0; i < seg; i++) {
   const a = k * seg + i;
   const b = k * seg + ((i + 1) % seg);
   idx.push(c, up ? a : b, up ? b : a);
  }
 }
 const g = new THREE.BufferGeometry();
 g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
 g.setIndex(idx);
 return g;
}

/* the look of one person from a seed: height, colours, hat, scarf, bag */
export function personLook(r, kind) {
 const tall = LK.height[0] + (LK.height[1] - LK.height[0]) * ((r() + r()) / 2);
 const coat = tint(pickW(LK.coat, r()), r(), 0.18);
 const skin = tint(pickW(LK.skin, r()), r(), 0.08);
 const L = {
  h: Math.round(tall * 100) / 100,
  slim: 0.92 + 0.16 * r(),
  coat,
  skin,
  trousers: tint(pickW(LK.trousers, r()), r(), 0.2),
  boots: pickW(LK.boots, r()),
  hat: r() < LK.hatOdds ? tint(pickW(LK.hat, r()), r(), 0.2) : null,
  hair: pickW(LK.hair, r()),
  scarf: r() < LK.scarfOdds ? pickW(LK.scarf, r()) : null,
  gloves: pickW(LK.gloves, r()),
  bag: r() < LK.bagOdds ? pickW(LK.bag, r()) : null,
  coatLen: LK.coatHem[0] + (LK.coatHem[1] - LK.coatHem[0]) * r(),
  bobble: r() < 0.3,
  lean: (r() - 0.5) * 0.06,
  sway: r() < 0.5 ? 1 : -1
 };
 return L;
}

/* one figure into the list, at x offset ox, facing yaw `yaw`; pose 'stand' | 'walk' | 'talk' (one arm raised toward the partner) */
function figure(list, L, pose, ox = 0, yaw = 0, phase = 1) {
 const h = L.h;
 const k = h / 1.75;
 const hd = h / LK.headRatio;
 const W = mm(T(ox, 0, 0), RY(yaw));
 const sh = LK.shoulder * h * L.slim;
 const hipY = 0.5 * h;
 const hipX = 0.055 * h;
 const sw = pose === 'walk' ? 0.42 * phase : 0;
 /* legs: pivot at the hip, the walking pair swings opposite; boots ride the shin */
 for (const s of [1, -1]) {
  const a = pose === 'walk' ? sw * s : pose === 'stand' ? (s === L.sway ? 0.04 : -0.03) : 0;
  const lift = pose === 'walk' && s * phase < 0 ? 0.12 : 0;
  const M = mm(W, T(s * hipX, hipY, 0), RX(a));
  add(list, limb(0.056 * h * L.slim, 0.032 * h, hipY - 0.05 * h), M, L.trousers);
  add(list, new THREE.BoxGeometry(0.075 * h, 0.05 * h, 0.15 * h).translate(0, -0.025 * h, 0.04 * h), mm(M, T(0, -(hipY - 0.05 * h) - lift * 0.2, 0)), L.boots);
 }
 /* coat: A-line from the shoulders to a hem flaring out, leaning a little */
 const hem = L.coatLen * h;
 const cz = L.lean;
 add(
  list,
  loft([
   [hem, 0.138 * h * L.slim, 0.09 * h, cz],
   [0.62 * h, 0.108 * h * L.slim, 0.07 * h, cz],
   [0.74 * h, 0.118 * h * L.slim, 0.078 * h, cz],
   [0.815 * h, 0.125 * h * L.slim, 0.066 * h, cz * 0.5],
   [0.84 * h, 0.06 * h, 0.05 * h, cz * 0.4]
  ]),
  W,
  L.coat
 );
 /* arms: upper arm from the shoulder, forearm bent slightly forward; hands in gloves */
 for (const s of [1, -1]) {
  const ax = s * (sh * 0.5 + 0.012 * h);
  const swing = pose === 'walk' ? -sw * s * 0.9 : 0;
  const talk = pose === 'talk' && s === L.sway;
  const up = talk ? -1.0 : swing;
  const bend = talk ? -1.2 : pose === 'walk' ? -0.25 - Math.abs(swing) * 0.4 : -0.12;
  const M = mm(W, T(ax, 0.805 * h, 0), RZ(s * -0.07), RX(up));
  const Lu = 0.19 * h;
  const Lf = 0.17 * h;
  add(list, limb(0.036 * h, 0.03 * h, Lu), M, L.coat);
  const M2 = mm(M, T(0, -Lu, 0), RX(bend));
  add(list, limb(0.03 * h, 0.024 * h, Lf), M2, L.coat);
  add(list, new THREE.OctahedronGeometry(0.03 * h), mm(M2, T(0, -Lf - 0.015 * h, 0), S(1, 1.2, 0.8)), L.gloves);
 }
 /* neck, head, and hair or beanie */
 const headY = h - hd * 0.5;
 add(list, limb(0.032 * h, 0.034 * h, 0.05 * h), mm(W, T(0, 0.865 * h, cz * 0.3)), L.skin);
 add(list, new THREE.SphereGeometry(0.5, 8, 5), mm(W, T(0, headY - hd * 0.05, cz * 0.3 + 0.01 * h), S(hd * 0.74, hd * 0.9, hd * 0.86)), L.skin);
 if (L.hat) {
  add(list, new THREE.SphereGeometry(0.5, 8, 3, 0, 6.2832, 0, 1.5708), mm(W, T(0, headY + hd * 0.1, cz * 0.3 + 0.004 * h), S(hd * 0.84, hd * 0.62, hd * 0.96)), L.hat);
  add(list, new THREE.CylinderGeometry(0.5, 0.5, 1, 8, 1, true), mm(W, T(0, headY + hd * 0.1, cz * 0.3 + 0.004 * h), S(hd * 0.85, hd * 0.2, hd * 0.97)), tint(L.hat, 0.3, 0.2));
  if (L.bobble) add(list, new THREE.OctahedronGeometry(hd * 0.1), mm(W, T(0, h - hd * 0.02, cz * 0.3)), tint(L.hat, 0.9, 0.5));
 } else add(list, new THREE.SphereGeometry(0.5, 8, 3, 0, 6.2832, 0, 1.5708), mm(W, T(0, headY + hd * 0.02, cz * 0.3 - 0.006 * h), S(hd * 0.8, hd * 0.55, hd * 0.98)), L.hair);
 /* scarf: a loop round the neck and a tail down the front */
 if (L.scarf) {
  add(list, new THREE.TorusGeometry(0.058 * h, 0.022 * h, 4, 8).rotateX(Math.PI / 2), mm(W, T(0, 0.845 * h, cz * 0.4)), L.scarf);
  add(list, new THREE.BoxGeometry(0.05 * h, 0.17 * h, 0.018 * h), mm(W, T(0.02 * h, 0.76 * h, cz + 0.075 * h), RX(-0.06)), L.scarf);
 }
 /* shoulder bag on the hip, strap across the chest */
 if (L.bag) {
  const s = L.sway;
  add(list, new THREE.BoxGeometry(0.075 * h, 0.13 * h, 0.2 * h), mm(W, T(s * (sh * 0.5 + 0.075 * h), 0.5 * h, 0)), L.bag);
  add(list, new THREE.BoxGeometry(0.014 * h, 0.014 * h, 0.2 * h).translate(0, 0, 0), mm(W, T(s * sh * 0.5, 0.78 * h, 0), RZ(s * 0.9)), tint(L.bag, 0.3, 0.3));
 }
}

function build(kind, variant) {
 const r = mul(variant * 7919 + { stand: 11, walk: 29, pair: 47 }[kind]);
 const list = [];
 const meta = [];
 const A = personLook(r, kind);
 if (kind === 'pair') {
  const B = personLook(r, kind);
  figure(list, A, 'talk', -0.45, Math.PI / 2 + 0.12, 1);
  figure(list, B, 'stand', 0.45, -Math.PI / 2 - 0.1, 1);
  meta.push(A, B);
 } else {
  const stand = kind === 'stand';
  figure(list, A, stand ? 'stand' : 'walk', 0, 0, r() < 0.5 ? 1 : -1);
  meta.push(A);
 }
 const g = mergeGeometries(list);
 list.forEach(x => x.dispose());
 return {
  g: { plain: g },
  r: kind === 'pair' ? 1 : 0.6,
  lt: null,
  lk: 'warm',
  meta: meta.map(m => ({ h: m.h, head: m.h / LK.headRatio, shoulder: LK.shoulder * m.h * m.slim, coat: m.coat, hat: !!m.hat, scarf: !!m.scarf, bag: !!m.bag }))
 };
}
export const pedestrian = (kind, variant) => build(kind, variant);
