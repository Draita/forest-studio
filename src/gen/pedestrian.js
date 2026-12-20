/*
 * pedestrian.js - sparse low-poly pedestrians in winter clothes for the street layer and the old town (placement: lib/streetPeople.js, numbers: lib/townLife.json "people").
 * pedestrian(kind, variant) -> { g: { plain: BufferGeometry }, r, lt: null, lk, meta: [{ h, head, shoulder, tris.. }] }, local frame as every street prop: y = 0 on the ground, front = +z.
 *  kind 'trio' (three on a ring facing the middle), 'stand' (arms down, weight on one leg), 'walk' (mid-stride, arms swinging) or 'pair' (two figures facing each other along local x, one gesturing).
 *  Each figure ~600-800 triangles: two tapered legs with knees and boots, a rounded 8-sided winter coat (collar, flared hem, sloped shoulders), arms hanging at the sides with gloved hands, a rounded head (height = body height / 7.5) on a neck with a beanie or hair,
 *  an optional scarf and an optional hand-carried bag. Proportions are data (townLife.json people.look.build). Heights, colours, hats and bags come from the variant's own seeded stream, so the same variant is always the same person.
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
 g.applyMatrix4(m);
 for (const a of Object.keys(g.attributes)) if (!['position', 'normal'].includes(a)) g.deleteAttribute(a);
 g.computeVertexNormals(); /* smooth on the shared vertices (coat loft, limbs, head): soft cloth shading; boxes keep hard edges (their faces own their vertices) */
 if (g.index) g = g.toNonIndexed();
 const n = g.attributes.position.count;
 const col = new Float32Array(n * 3);
 const cc = lin(c);
 for (let i = 0; i < n; i++) col.set(cc, i * 3);
 g.setAttribute('color', new THREE.BufferAttribute(col, 3));
 g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(n * 2), 2));
 list.push(g);
 g.computeBoundingBox();
 return g.boundingBox.clone();
}
const T = (x, y, z) => new THREE.Matrix4().makeTranslation(x, y, z);
const RX = a => new THREE.Matrix4().makeRotationX(a);
const RZ = a => new THREE.Matrix4().makeRotationZ(a);
const RY = a => new THREE.Matrix4().makeRotationY(a);
const S = (x, y, z) => new THREE.Matrix4().makeScale(x, y, z);
const mm = (...ms) => ms.reduce((a, b) => a.multiply(b), new THREE.Matrix4());
/* a tapered limb hanging from its top: radius r0 at the top, r1 at the bottom, length L, 6 sides; pivot at the top so a rotation swings it */
const limb = (r0, r1, L, seg = 7) => new THREE.CylinderGeometry(r0, r1, L, seg, 1).translate(0, -L / 2, 0);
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
  slim: LK.slim[0] + (LK.slim[1] - LK.slim[0]) * r(),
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
  sway: r() < 0.5 ? 1 : -1,
  bulk: LK.bulk[0] + (LK.bulk[1] - LK.bulk[0]) * r(),
  brim: r() < LK.brimOdds
 };
 return L;
}

/* one figure into the list, at x offset ox, facing yaw `yaw`; pose 'stand' | 'walk' | 'talk' (one arm raised toward the partner).
 * Returns the part boxes (world frame) so the checks can prove nothing floats: torso, armL/armR (with hand), legL/legR (with boot), head, and accessories (collar, scarf, hat, hair, bag + handle, nose). */
function figure(list, L, pose, ox = 0, yaw = 0, phase = 1, oz = 0) {
 const h = L.h;
 const hd = h / LK.headRatio;
 const B = LK.build;
 const parts = {};
 const put = (name, g, m, c) => {
  const bb = add(list, g, m, c);
  if (parts[name]) parts[name].union(bb);
  else parts[name] = bb;
 };
 const sh = LK.shoulder * h * L.slim;
 const hipY = B.hipY * h;
 const hipX = B.hipX * h;
 const sw = pose === 'walk' ? B.stride * phase : 0;
 /* leg angles first: lower the figure so the lowest ankle is at ankleY */
 const leg = {};
 let low = 1e9;
 for (const s of [1, -1]) {
  const a = pose === 'walk' ? sw * s : pose === 'stand' ? (s === L.sway ? 0.05 : -0.03) : 0;
  const kb = pose === 'walk' ? (a > 0 ? 0.55 * a + 0.05 : 0.06) : s === L.sway ? 0.02 : 0.09;
  const Mh = mm(T(s * hipX, hipY, 0), RX(a));
  const Mk = mm(Mh, T(0, -B.thigh * h, 0), RX(kb));
  const ank = new THREE.Vector3(0, -B.shin * h, 0).applyMatrix4(Mk);
  leg[s] = { Mh, Mk, ank };
  low = Math.min(low, ank.y);
 }
 const W = mm(T(ox, -(low - B.ankleY * h), oz), RY(yaw));
 const Wi = W.clone().invert();
 /* legs: thigh, shin, a boot shaft that widens to the foot, and a foot kept flat on the ground */
 for (const s of [1, -1]) {
  const { Mh, Mk, ank } = leg[s];
  const nm = s > 0 ? 'legL' : 'legR';
  put(nm, limb(B.thighR[0] * h * L.slim, B.thighR[1] * h, B.thigh * h), mm(W, Mh), L.trousers);
  put(nm, limb(B.shinR[0] * h, B.shinR[1] * h, B.shin * h), mm(W, Mk), L.trousers);
  put(nm, limb(B.bootR[0] * h, B.bootR[1] * h, B.bootLen * h), mm(W, Mk, T(0, -(B.shin - B.bootLen) * h, 0)), L.boots);
  put(nm, new THREE.BoxGeometry(B.foot[0] * h, B.foot[1] * h, B.foot[2] * h).translate(0, -B.foot[1] * h * 0.5 + 0.004 * h, B.foot[2] * h * 0.28), mm(W, T(ank.x, ank.y, ank.z)), L.boots);
 }
 /* coat: rounded 8-sided loft, chest wider than waist, hem flaring to mid-thigh, shoulders sloping to the neck */
 const hem = L.coatLen * h;
 const cz = L.lean;
 const rings = B.coatRings.map(([y, rx, rz], i) => [i === 0 ? hem : y * h, i === 5 ? rx * h : i === 4 ? sh * 0.5 - B.shoulderInset * h : rx * h * L.slim * (i < 3 ? L.bulk : 1 + (L.bulk - 1) * 0.5), rz * h * L.bulk, cz * (i >= 4 ? 0.5 : 1)]);
 put('torso', loft(rings, B.sides), W, L.coat);
 /* collar: a short upturned ring round the neck (the scarf, when there is one, sits over it) */
 put('collar', limb(0.058 * h, 0.052 * h, 0.04 * h, B.sides).translate(0, 0.04 * h, 0), mm(W, T(0, 0.845 * h, cz * 0.45)), tint(L.coat, 0.2, 0.3));
 /* arms: sloped from the shoulder, hanging along the body (slightly out), elbow a little forward, swinging against the legs; gloved hands */
 let hand = null;
 for (const s of [1, -1]) {
  const ax = s * (sh * 0.5 - B.shoulderInset * h * 0.5);
  const swing = pose === 'walk' ? -sw * s * B.armSwing : 0;
  const talk = pose === 'talk' && s === L.sway;
  const up = talk ? -B.talk[0] : swing;
  const bend = talk ? -B.talk[1] : pose === 'walk' ? -B.walkBend - Math.abs(swing) * 0.4 : -B.standBend;
  const M = mm(W, T(ax, B.shoulderY * h, cz * 0.4), RZ(s * B.splay), RX(up));
  const Lu = B.upperArm * h;
  const Lf = B.foreArm * h;
  const nm = s > 0 ? 'armL' : 'armR';
  put(nm, limb(B.armR[0] * h, B.armR[1] * h, Lu), M, L.coat);
  const M2 = mm(M, T(0, -Lu, 0), RX(bend));
  put(nm, limb(B.armR[2] * h, B.armR[3] * h, Lf), M2, L.coat);
  const hp = new THREE.Vector3(0, -Lf - B.hand * 0.4 * h, 0).applyMatrix4(M2).applyMatrix4(Wi);
  put(nm, new THREE.OctahedronGeometry(B.hand * h), mm(M2, T(0, -Lf - B.hand * 0.4 * h, 0), S(1, 1.25, 0.8)), L.gloves);
  parts[nm].raised = talk;
  if (L.bag && s === L.sway && !talk) hand = hp;
 }
 /* neck, head, nose, and hair or beanie */
 const cy = h - hd * 0.55;
 const hz = cz * 0.4 + 0.008 * h;
 put('neck', limb(B.neck[0] * h, B.neck[1] * h, B.neck[2] * h).translate(0, B.neck[2] * h * 0.3, 0), mm(W, T(0, 0.872 * h, cz * 0.4)), L.skin);
 put('head', new THREE.SphereGeometry(0.5, 10, 7), mm(W, T(0, cy, hz), S(hd * B.headW, hd * 0.92, hd * B.headD)), L.skin);
 put('nose', new THREE.BoxGeometry(0.016 * h, 0.022 * h, 0.02 * h), mm(W, T(0, cy - hd * 0.04, hz + hd * B.headD * 0.5)), tint(L.skin, 0.2, 0.15));
 if (L.hat) {
  put('hat', new THREE.SphereGeometry(0.5, 10, 4, 0, 6.2832, 0, 1.5708), mm(W, T(0, cy + hd * 0.02, hz - 0.004 * h), S(hd * 0.9, hd * 0.98, hd * 1.02)), L.hat);
  put('hat', new THREE.CylinderGeometry(0.5, 0.5, 1, 10, 1, true), mm(W, T(0, cy + hd * 0.0, hz - 0.004 * h), S(hd * 0.91, hd * 0.2, hd * 1.03)), tint(L.hat, 0.3, 0.2));
  if (L.brim) put('hat', new THREE.BoxGeometry(hd * 0.8, hd * 0.05, hd * 0.55), mm(W, T(0, cy + hd * 0.1, hz + hd * 0.62), RX(0.12)), tint(L.hat, 0.3, 0.2));
  else if (L.bobble) put('hat', new THREE.OctahedronGeometry(hd * 0.1), mm(W, T(0, cy + hd * 0.5, hz - 0.004 * h)), tint(L.hat, 0.9, 0.5));
 } else {
  put('hair', new THREE.SphereGeometry(0.5, 10, 4, 0, 6.2832, 0, 1.5708), mm(W, T(0, cy + hd * 0.03, hz - 0.008 * h), S(hd * 0.84, hd * 0.92, hd * 1.0)), L.hair);
  put('hair', new THREE.SphereGeometry(0.5, 8, 4), mm(W, T(0, cy - hd * 0.08, hz - hd * 0.3), S(hd * 0.74, hd * 0.6, hd * 0.5)), L.hair);
 }
 /* scarf: a thick loop round the neck and a tail down the chest */
 if (L.scarf) {
  put('scarf', new THREE.TorusGeometry(B.scarfR[0] * h, B.scarfR[1] * h, 5, 10).rotateX(Math.PI / 2), mm(W, T(0, 0.85 * h, cz * 0.45)), L.scarf);
  put('scarf', new THREE.BoxGeometry(0.05 * h, 0.17 * h, 0.018 * h), mm(W, T(0.025 * h, 0.77 * h, cz + 0.082 * h), RX(-0.05)), L.scarf);
 }
 /* bag: carried by the hand on the sway side, hanging from a short handle against the hip */
 if (L.bag && hand) {
  const [bw, bh, bd] = B.bag;
  put('handle', new THREE.BoxGeometry(0.012 * h, 0.07 * h, 0.012 * h), mm(W, T(hand.x, hand.y - 0.03 * h, hand.z)), tint(L.bag, 0.3, 0.3));
  put('bag', new THREE.BoxGeometry(bw * h, bh * h, bd * h), mm(W, T(hand.x, hand.y - 0.055 * h - bh * h * 0.5, hand.z)), L.bag);
 }
 return { pose, parts: Object.fromEntries(Object.entries(parts).map(([k, v]) => [k, { lo: v.min.toArray(), hi: v.max.toArray(), raised: !!v.raised }])) };
}

function build(kind, variant) {
 const r = mul(variant * 7919 + { stand: 11, walk: 29, pair: 47, trio: 61 }[kind]);
 const list = [];
 const meta = [];
 const figs = [];
 const A = personLook(r, kind);
 if (kind === 'pair') {
  const B = personLook(r, kind);
  figs.push(figure(list, A, 'talk', -0.45, Math.PI / 2 + 0.12, 1));
  figs.push(figure(list, B, 'stand', 0.45, -Math.PI / 2 - 0.1, 1));
  meta.push(A, B);
 } else if (kind === 'trio') {
  /* three on a ring of 0.55 m, each turned to the middle; one gestures */
  const M = [A, personLook(r, kind), personLook(r, kind)];
  const a0 = r() * 6.2832;
  M.forEach((m, i) => {
   const a = a0 + (i * 6.2832) / 3;
   figs.push(figure(list, m, i === 0 ? 'talk' : 'stand', Math.sin(a) * 0.55, Math.atan2(-Math.sin(a), -Math.cos(a)) + (r() - 0.5) * 0.3, 1, Math.cos(a) * 0.55));
  });
  meta.push(...M);
 } else {
  const stand = kind === 'stand';
  figs.push(figure(list, A, stand ? 'stand' : 'walk', 0, 0, r() < 0.5 ? 1 : -1));
  meta.push(A);
 }
 const g = mergeGeometries(list);
 list.forEach(x => x.dispose());
 return {
  g: { plain: g },
  r: kind === 'pair' || kind === 'trio' ? 1 : 0.6,
  lt: null,
  lk: 'warm',
  meta: meta.map((m, i) => ({ pose: figs[i].pose, parts: figs[i].parts, h: m.h, head: m.h / LK.headRatio, shoulder: LK.shoulder * m.h * m.slim, coat: m.coat, hat: !!m.hat, scarf: !!m.scarf, bag: !!figs[i].parts.bag }))
 };
}
export const pedestrian = (kind, variant) => build(kind, variant);
