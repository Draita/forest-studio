// The macro forest's own spruce (round 41): built from limbs, not from the editor's grown trees, so the near mesh and the baked impostors are the same tree by construction.
// Tapered trunk, whorls every 0.4-0.7 m of 4-6 limbs (a fifth missing, azimuth jitter), limb length following a narrow cone, upper limbs rising, lower ones drooping with tips
// turning up. Each limb carries 3-7 crossed / rolled cards of ONE scanned fir spray (Poly Haven fir_twigs, CC0, assets/textures/fir_twigs_1k.webp + normal; see CREDITS.md),
// the stem lying along the limb, overlapping like shingles. Vertex normals bend outward from the crown axis, vertex colours carry the AO (dark toward the trunk).
// Pure geometry here (tree-local metres, ground at y 0); forest.js instances it and bakes the impostors from the same meshes.
import * as THREE from 'three/webgpu';
import { materialColor, normalWorld, positionWorld, attribute, float, vec2, vec3, vec4, fract, sin, mix, smoothstep, texture } from 'three/tsl';
import { coverTex, AS } from '../lib/tex.js';

export const SPRUCE_H = 16; // natural height of the built tree, m
export const NV = 4; // variants
// pixel rects [x, y, w, h] of the four big sprays in fir_twigs_1k (stem base at the bottom centre)
const FIRR = [[310, 405, 352, 392], [646, 459, 337, 394], [190, 44, 252, 279], [664, 38, 299, 344]];
const CW = 384, CH = 448; // one atlas cell
const img = f => new THREE.ImageLoader().loadAsync(`${AS}textures/${f}`).catch(() => null);

// the four sprays side by side in one alpha atlas (coverage-preserving mips, cut .35) + a matching tangent normal atlas. Null until the image is there.
export async function sprayAtlas() {
 const [I, N] = await Promise.all([img('fir_twigs_1k.webp'), img('fir_twigs_nor_gl_1k.jpg')]);
 if (!I) return null;
 const mk = () => Object.assign(document.createElement('canvas'), { width: CW * 4, height: CH }),
  c = mk(),
  x = c.getContext('2d'),
  cn = mk(),
  xn = cn.getContext('2d');
 xn.fillStyle = 'rgb(128,128,255)';
 xn.fillRect(0, 0, cn.width, cn.height);
 FIRR.forEach(([ax, ay, aw, ah], q) => {
  const s = Math.min((CH - 6) / ah, (CW - 6) / aw),
   dw = aw * s,
   dh = ah * s,
   x0 = q * CW + (CW - dw) / 2,
   y0 = CH - dh;
  x.drawImage(I, ax, ay, aw, ah, x0, y0, dw, dh);
  if (N) xn.drawImage(N, ax, ay, aw, ah, x0, y0, dw, dh);
 });
 const t = coverTex(c, 0.35);
 t.userData.nor = new THREE.CanvasTexture(cn);
 return t;
}

const hash = (a, b = 0, c = 0) => {
 const v = Math.sin(a * 127.1 + b * 311.7 + c * 74.7) * 43758.5453;
 return v - Math.floor(v);
};
const sm = (a, b, x) => {
 const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
 return t * t * (3 - 2 * t);
};

// one tree. lod 0 all cards, 1 ~45 % of them a little larger, 2 ~20 % larger still (same limbs and cards, a subset, so the shape holds). Returns { fol, bark } BufferGeometries.
export function buildSpruce(seed, lod = 0) {
 const H = SPRUCE_H,
  keep = [1, 0.45, 0.2][lod],
  grow = [1, 1.3, 1.75][lod],
  r = (a, b = 0, c = 0) => hash(seed * 17.31 + a, b, c),
  FP = [], FU = [], FC = [], FN = [], FI = [], // foliage cards
  BP = [], BC = [], BI = []; // bark: trunk and limbs
 const V = (x, y, z) => new THREE.Vector3(x, y, z),
  axisR = y => H * 0.14 * Math.max(0, 1 - (y - 0.12 * H) / (0.88 * H)) ** 0.85 + 0.1; // crown radius at y (cards included), for AO and the bent normals
 // ---- trunk: tapered, slightly wandering
 const SEG = 14,
  SIDE = 7,
  tw = y => V(Math.sin(y * 0.31 + seed) * 0.06 * (y / H), y, Math.cos(y * 0.27 + seed * 2) * 0.06 * (y / H)),
  tr = y => 0.2 * (1 - y / H) ** 0.9 * (1 + 0.5 * Math.max(0, 1 - y / 1.2) ** 2) + 0.012;
 for (let i = 0; i <= SEG; i++) {
  const y = (i / SEG) ** 1.15 * H,
   c = tw(y),
   rad = tr(y),
   dk = 0.5 + 0.2 * hash(i, seed);
  for (let k = 0; k < SIDE; k++) {
   const a = (k / SIDE) * Math.PI * 2;
   BP.push(c.x + Math.cos(a) * rad, y, c.z + Math.sin(a) * rad);
   BC.push(0.1 * dk, 0.075 * dk, 0.055 * dk);
  }
  if (i) for (let k = 0; k < SIDE; k++) { const a = (i - 1) * SIDE + k, b = (i - 1) * SIDE + ((k + 1) % SIDE); BI.push(a, b, a + SIDE, b, b + SIDE, a + SIDE); }
 }
 // ---- limbs and cards
 const limbTube = (pts, r0, r1) => {
  const o = BP.length / 3;
  pts.forEach((p, i) => {
   const f = i / (pts.length - 1),
    rad = r0 + (r1 - r0) * f,
    t = (pts[Math.min(pts.length - 1, i + 1)].clone().sub(pts[Math.max(0, i - 1)])).normalize(),
    s = new THREE.Vector3().crossVectors(t, V(0, 1, 0)).normalize(),
    u = new THREE.Vector3().crossVectors(s, t);
   for (let k = 0; k < 3; k++) {
    const a = (k / 3) * Math.PI * 2,
     q = p.clone().addScaledVector(s, Math.cos(a) * rad).addScaledVector(u, Math.sin(a) * rad);
    BP.push(q.x, q.y, q.z);
    BC.push(0.09, 0.07, 0.05);
   }
  });
  for (let i = 0; i < pts.length - 1; i++) for (let k = 0; k < 3; k++) { const a = o + i * 3 + k, b = o + i * 3 + ((k + 1) % 3); BI.push(a, b, a + 3, b, b + 3, a + 3); }
 };
 const card = (base, T, n0, roll, len, spray, ao, tint, y) => {
  // base: where the stem starts, T: along the limb, n0: the limb's "up" perpendicular, roll: about T
  const s0 = new THREE.Vector3().crossVectors(T, n0),
   cr = Math.cos(roll),
   sr = Math.sin(roll),
   nn = n0.clone().multiplyScalar(cr).addScaledVector(s0, sr), // card face normal
   side = s0.clone().multiplyScalar(cr).addScaledVector(n0, -sr),
   w = len * 1.1, // the spray is ~0.9 as wide as it is long
   o = FP.length / 3;
  const bp = base.clone(),
   tp = base.clone().addScaledVector(T, len);
  // the tips sag a touch (weight of snow, needles) and lift at the very end: a slight fold along the stem comes from the roll differences
  const sag = Math.max(0, 0.3 - 0.22 * (y / H)) * len;
  tp.y -= sag;
  const q = [bp.clone().addScaledVector(side, -w / 2 * 0.55), bp.clone().addScaledVector(side, w / 2 * 0.55), tp.clone().addScaledVector(side, w / 2), tp.clone().addScaledVector(side, -w / 2)];
  const u0 = spray / 4,
   uu = [u0, u0 + 0.25, u0 + 0.25, u0],
   vv = [0, 0, 1, 1];
  // bent normal: outward from the crown axis, lifted, blended with the card's own (flipped up) normal
  const cx = base.x + T.x * len * 0.5,
   cz = base.z + T.z * len * 0.5,
   rd = Math.hypot(cx, cz) + 1e-4,
   up = nn.y >= 0 ? nn : nn.clone().negate(),
   nb = V((cx / rd) * 0.55, 0.62, (cz / rd) * 0.55).addScaledVector(up, 0.55).normalize();
  for (let k = 0; k < 4; k++) {
   FP.push(q[k].x, q[k].y, q[k].z);
   FU.push(uu[k], vv[k]);
   FN.push(nb.x, nb.y, nb.z);
   const g = ao * (k < 2 ? 0.85 : 1.0) * tint;
   FC.push(g, g, g);
  }
  FI.push(o, o + 1, o + 2, o, o + 2, o + 3);
 };

 const y0 = 0.13 * H,
  yTop = 0.985 * H,
  lead = [];
 let y = y0 + r(1) * 0.3,
  wi = 0;
 while (y < yTop) {
  const t = (y - y0) / (yTop - y0),
   nl = 4 + Math.floor(r(2, wi) * 3), // 4-6
   a0 = r(3, wi) * 6.2832,
   Lc = H * 0.2 * Math.max(0.1, 1 - t) ** 1.05 * (0.85 + 0.3 * r(4, wi)); // limb length: narrow cone, base ~0.135 H (the cards add ~0.05 H)
  for (let l = 0; l < nl; l++) {
   if (r(5, wi, l) < 0.15) continue; // a fifth of the limbs missing
   const az = a0 + (l / nl) * 6.2832 + (r(6, wi, l) - 0.5) * (0.55 + 0.5 * t),
    L = Lc * (0.75 + 0.5 * r(7, wi, l)) * (t > 0.5 && r(5, wi, l) < 0.35 ? 0.6 : 1),
    // elevation at the base: upper third rises 20-30 deg, middle level, lower droops 15-30 deg
    e0 = t > 0.62 ? 0.22 + 0.4 * r(8, wi, l) : t > 0.33 ? 0.05 + (r(8, wi, l) - 0.5) * 0.3 : -(0.26 + 0.26 * r(8, wi, l)),
    droop = t < 0.62 ? 0.3 : 0.14,
    curl = t > 0.62 ? 0 : 0.6 + 0.3 * r(9, wi, l); // lower limbs: the tips turn up
   const ca = Math.cos(az),
    sa = Math.sin(az),
    b = tw(y);
   // limb centre line: 6 segments, direction turning with s
   const pts = [b.clone()],
    dirs = [],
    NS = 6;
   let p = b.clone();
   for (let i = 0; i < NS; i++) {
    const s = (i + 0.5) / NS,
     e = e0 - droop * s + curl * s ** 3,
     d = V(Math.cos(e) * ca, Math.sin(e), Math.cos(e) * sa);
    p = p.clone().addScaledVector(d, L / NS);
    pts.push(p);
    dirs.push(d);
   }
   limbTube(pts, 0.012 + 0.03 * (1 - t) * (L / (H * 0.2)), 0.003);
   // cards: 2-4 positions along the limb, 1-2 cards each (3-7 in all)
   const np = 11 + Math.floor(r(10, wi, l) * 6.99), // twigs 12-30 cm wide, many per limb: the needle texture is gone by 14 m
    ao0 = 0.42 + 0.58 * Math.min(1, L / (H * 0.12));
   let made = 0;
   for (let j = 0; j < np; j++) {
    const f = 0.06 + 0.88 * (j / (np - 1)) * (0.9 + 0.2 * r(11, wi, l, j)),
     seg = Math.min(NS - 1, Math.floor(f * NS)),
     T = dirs[seg].clone().normalize(),
     P = pts[seg].clone().lerp(pts[seg + 1], f * NS - seg),
     n0 = V(0, 1, 0).addScaledVector(T, -T.y).normalize(),
     len = Math.min(0.8, Math.max(0.38, 0.2 * L + 0.3)) * (0.8 + 0.4 * r(12, wi, l, j)),
     rad = Math.hypot(P.x, P.z),
     ao = 0.62 + 0.38 * sm(0.0, 1, rad / Math.max(0.5, axisR(P.y))),
     nc = r(13, wi, l, j) < 0.65 ? 3 : 2;
    for (let c = 0; c < nc; c++) {
     const pri = r(14, wi, l, j * 2 + c);
     if (!(c === 0 && j === 0) && pri > keep) continue; // LOD: the first card of every limb always stays
     const roll = (c ? (c === 2 ? -1 : 1) * (0.9 + 0.7 * r(15, wi, l, j)) : (r(16, wi, l, j) < 0.45 ? (r(16, wi, l, j + 9) - 0.5) * 2.4 : (r(16, wi, l, j) - 0.5) * 0.9)) * (c === 1 && r(17, wi, l, j) < 0.5 ? -1 : 1),
      sz = grow * (c ? 0.85 : 1) * (1 + 0.15 * (r(18, wi, l, j) - 0.5));
     // twigs leave the limb sideways (45-65 deg left / right / near straight on) and hang a little, like a spruce's side shoots: not a chain of sprays along the limb
     const ang = (c === 0 ? 1 : c === 1 ? -1 : 0.25) * (0.75 + 0.45 * r(22, wi, l, j * 2 + c)) * (j % 2 ? -1 : 1),
      Tc = T.clone().applyAxisAngle(V(0, 1, 0), ang),
      nT = (Tc.y -= 0.22, Tc.normalize()),
      nn0 = V(0, 1, 0).addScaledVector(nT, -nT.y).normalize();
     card(P.clone().addScaledVector(T, -0.04 * len), nT, nn0, roll * 0.7, len * sz, Math.floor(r(19, wi, l, j * 2 + c) * 4), ao, 0.9 + 0.2 * r(20, wi, l) , P.y);
     made++;
    }
   }
  }
  y += (0.4 - 0.14 * t) + 0.22 * r(21, wi); // tighter whorls toward the top
  wi++;
 }
 // ---- the leader: a thin spire with a few upright cards around it
 for (let k = 0; k < 6; k++) {
  const az = k * 1.047 + r(30, k),
   T = V(Math.cos(az) * 0.16, 1, Math.sin(az) * 0.16).normalize(),
   n0 = V(Math.cos(az), 0, Math.sin(az)),
   by = H * (0.9 + 0.012 * k),
   b = tw(by);
  if (k > 0 && k % 2 && lod > 1) continue;
  card(b, T, n0, (r(31, k) - 0.5) * 0.8, H * (0.095 - 0.008 * k) * grow, Math.floor(r(32, k) * 4), 0.95, 1, by);
 }
 const top = tw(H * 0.9),
  tipP = [top, tw(H * 0.94), tw(H * 0.975), V(0, H * 1.005, 0).add(tw(H * 0.97)).setY(H * 1.005)];
 limbTube(tipP, 0.02, 0.003);

 const mkG = (P, U, C, N, I) => {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
  if (U) g.setAttribute('uv', new THREE.Float32BufferAttribute(U, 2));
  g.setAttribute('color', new THREE.Float32BufferAttribute(C, 3));
  if (N) g.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3));
  g.setIndex(I);
  if (!N) g.computeVertexNormals();
  g.computeBoundingBox();
  g.computeBoundingSphere();
  return g;
 };
 return { fol: mkG(FP, FU, FC, FN, FI), bark: mkG(BP, null, BC, null, BI) };
}

// smooth value noise (no per-texel hash): snow patches are low frequency
const h2 = p => fract(sin(p.x.mul(127.1).add(p.y.mul(311.7))).mul(43758.5453));
export const vnoise = p => {
 const i = p.floor(),
  f = p.sub(i),
  u = f.mul(f).mul(float(3).sub(f.mul(2)));
 return mix(mix(h2(i), h2(i.add(vec2(1, 0))), u.x), mix(h2(i.add(vec2(0, 1))), h2(i.add(vec2(1, 1))), u.x), u.y);
};

// the shared spruce materials over the spray atlas: foliage (alpha-tested, vertex AO, snow on the upward cards) and bark
// snow amount from a world normal and a world position: up-facing x low-frequency noise (no per-texel pattern), shared by the near cards and the impostors
export const snowAmt = (nUp, p) => {
 const q = vec2(p.x.add(p.y.mul(0.7)), p.z.add(p.y.mul(0.4))),
  pad = vnoise(q.mul(1.3)), // pads 0.5-1 m across
  brk = vnoise(vec2(p.x.add(p.z.mul(0.3)), p.y.add(p.z.mul(0.5))).mul(4.5)); // holes inside a pad, 15-25 cm: green shows through
 return smoothstep(0.83, 0.93, nUp.mul(0.55).add(pad.mul(0.5)).add(brk.mul(0.25))).mul(0.95); // broken pads on the upper side of the boughs only
};
export const SNOW = vec3(0.9, 0.93, 0.97);
export function spruceMats(map) {
 const fol = new THREE.MeshStandardNodeMaterial({ map, color: new THREE.Color(0.8, 1.0, 1.6), vertexColors: true, alphaTest: 0.35, side: THREE.DoubleSide, roughness: 0.85, metalness: 0 }),
  b = materialColor,
  sn = snowAmt(normalWorld.y, positionWorld); // the bent normals: snow on the card tops, white and soft-edged
 fol.colorNode = vec4(mix(b.rgb, SNOW, sn), b.a);
 // translucency: needles and snow glow a little from the light behind and from the sky (nothing is pure black)
 fol.emissiveNode = fol.colorNode.rgb.mul(0.22);
 fol.userData.soft = true;
 fol.name = 'macroSpruceFol';
 const bark = new THREE.MeshStandardNodeMaterial({ color: new THREE.Color(1, 1, 1), vertexColors: true, roughness: 0.95, metalness: 0, side: THREE.DoubleSide });
 bark.name = 'macroSpruceBark';
 return { fol, bark };
}
