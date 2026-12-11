/* frozen copy of src/gen/floor.js before the placement moved to src/graph/lib/floorPlace.js (only the util import path changed). ground-floor-check runs it as the reference. Do not edit. */
import * as THREE from 'three/webgpu';
import { mergeGeometries, mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';
import { createNoise2D } from 'simplex-noise';
import { mul, sstep } from '../../../src/lib/util.js';
import { bld, propMake } from './props.js';

// forest floor: fallen logs, stumps, moss, mushrooms, evergreen ferns, after Infinigen's tree-floor scatter (Princeton, BSD-3, https://github.com/princeton-vl/infinigen):
// every scatter type gets a density from slope, crown cover (shade), distance to trunks, snow depth, hollows and a noise mask, and a spatial hash keeps the types apart.
// Pure: main.js hands in the trees, terrain height, snow depth and water test; logs and stumps reuse props.js's (scanned bark, snow capped) meshes, the rest is instanced.
const V3 = THREE.Vector3, M4 = THREE.Matrix4, Y = new V3(0, 1, 0), clamp = (v, a, b) => Math.min(b, Math.max(a, v)), trunkR = t => t[3] / (t[4] ? 70 : 60);

// per type: sl slope (rise/run) fade-out [from, to]; sh crown-cover ramp-in; td distance-to-trunk band [in0, in1, out0, out1]; sn snow-depth fade-out; hl weight of hollows; nz [freq, lo, hi] noise mask
const RULES = {
 log: { sl: [.4, .8], nz: [.04, -.9, -.4] }, stump: { sl: [.4, .8], nz: [.04, -.9, -.4] },
 moss: { sl: [.5, 1], sh: [.15, .8], sn: [.4, 1], hl: .4, nz: [.12, -.6, .1] },
 mush: { sl: [.4, .9], sh: [.3, 1], sn: [.3, .8], hl: .6, nz: [.15, -.4, .2] },
 fern: { sl: [.35, .8], sh: [.2, 1], td: [.5, 1.2, 5, 10], sn: [.12, .42], hl: .5, nz: [.1, -.5, .3] },
 plant: { sl: [.5, 1], nz: [.2, -.9, -.3] }
};
export function floorRules({ TR, ht, depth, wet, sd }) {
 const CS = 12, tm = new Map(), nz = {}, sp = new Map(), SC = 4;
 TR.forEach(t => { const k = Math.floor(t[0] / CS) * 7919 + Math.floor(t[1] / CS); (tm.get(k) ?? tm.set(k, []).get(k)).push(t); });
 const eachT = (x, z, f) => { const i = Math.floor(x / CS), j = Math.floor(z / CS); for (let a = i - 1; a <= i + 1; a++) for (let b = j - 1; b <= j + 1; b++) tm.get(a * 7919 + b)?.forEach(f); };
 const near = (x, z) => { let d = 1e9; eachT(x, z, t => { d = Math.min(d, Math.hypot(x - t[0], z - t[1]) - trunkR(t)); }); return d; };
 const cover = (x, z) => { let s = 0; eachT(x, z, t => { s += 1 - sstep(.35, 1.1, Math.hypot(x - t[0], z - t[1]) / Math.max(1, t[2])); }); return Math.min(1, s); };
 const slope = (x, z) => Math.hypot(ht(x + .75, z) - ht(x - .75, z), ht(x, z + .75) - ht(x, z - .75)) / 1.5;
 const hollow = (x, z) => { const h = ht(x, z); return sstep(-.02, .12, (ht(x + 2, z) + ht(x - 2, z) + ht(x, z + 2) + ht(x, z - 2)) / 4 - h); };
 const N = k => nz[k] ??= createNoise2D(mul(sd + k.length * 977 + k.charCodeAt(0) * 31 + k.charCodeAt(1) * 7));
 // density 0..1 of a scatter type at (x, z); cheap tests first so most rejected points cost one noise and a hash lookup
 const dens = (type, x, z) => {
  const q = RULES[type]; if (!q || wet(x, z)) return 0; let d = q.nz ? sstep(q.nz[1], q.nz[2], N(type)(x * q.nz[0], z * q.nz[0])) : 1; if (d < .02) return 0;
  const cv = q.sh || q.sn ? cover(x, z) : 0; if (q.sh) d *= sstep(q.sh[0], q.sh[1], cv); if (d < .02) return 0;
  if (q.td) { const e = near(x, z); d *= sstep(q.td[0], q.td[1], e) * (1 - sstep(q.td[2], q.td[3], e)); if (d < .02) return 0; }
  if (q.sl) { d *= 1 - sstep(q.sl[0], q.sl[1], slope(x, z)); if (d < .02) return 0; }
  if (q.sn) d *= 1 - sstep(q.sn[0], q.sn[1], depth(x, z) * (1 - .45 * cv));
  if (q.hl && d > .02) d *= 1 - q.hl + q.hl * hollow(x, z); return d;
 };
 // spatial hash of discs [x, z, r]: free() tests a disc against everything placed so far, take() places it (types keep apart because they share the hash)
 const key = (x, z) => Math.floor(x / SC) * 7919 + Math.floor(z / SC);
 const free = (x, z, r) => { let ok = true; const i = Math.floor(x / SC), j = Math.floor(z / SC); for (let a = i - 1; a <= i + 1 && ok; a++) for (let b = j - 1; b <= j + 1 && ok; b++) sp.get(a * 7919 + b)?.forEach(o => { if (Math.hypot(x - o[0], z - o[1]) < r + o[2]) ok = false; }); return ok; };
 const take = (x, z, r) => { (sp.get(key(x, z)) ?? sp.set(key(x, z), []).get(key(x, z))).push([x, z, r]); };
 const put = (x, z, r) => free(x, z, r) && (take(x, z, r), true);
 return { dens, near, cover, free, take, put, slope };
}

// ---------- geometry templates (cached, vertex colours = albedo detail, hue per instance) ----------
const colorize = (g, f) => { const P = g.attributes.position, Nn = g.attributes.normal, c = new Float32Array(P.count * 3), t = new V3(), n = new V3(); for (let i = 0; i < P.count; i++) { t.fromBufferAttribute(P, i); n.fromBufferAttribute(Nn, i); c.set(f(t, n), i * 3); } g.setAttribute('color', new THREE.BufferAttribute(c, 3)); g.deleteAttribute('uv'); return g; };
const clean = g => { for (const a of Object.keys(g.attributes)) if (!['position', 'normal', 'color'].includes(a)) g.deleteAttribute(a); return g; };
let TPL;
const tpl = () => TPL ??= (() => {
 const mix = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);
 // moss carpet patch (~110 tris, smooth indexed, normals from the true thin shape so instancing keeps them clean): an irregular soft-edged pad, 1 unit = radius, ~0.3 thick at the middle and sunk below the bark at the rim.
 // s = 0 round, 1 and 2 elongated (strips); dark winter olive, tiny hue and value patchwork (no pale tops)
 const moss = [0, 1, 2].map(s => {
  const rr = mul(s * 31 + 5)
  const nz = createNoise2D(mul(s * 17 + 3))
  const nc = createNoise2D(mul(s * 29 + 11))
  const SEG = 16
  const RING = 4
  const el = [1, 1.7, 2.6][s]
  const pos = [0, .3, 0]
  const idx = []
  for (let k = 1; k <= RING; k++) {
   for (let j = 0; j < SEG; j++) {
    const th = j / SEG * 6.2832
    const rho = k / RING
    const edge = 1 + .22 * nz(Math.cos(th) * 1.2 + s * 5, Math.sin(th) * 1.2) + (rr() - .5) * .06 * rho
    const x = Math.cos(th) * rho * edge * el
    const z = Math.sin(th) * rho * edge
    const y = .3 * (1 - rho ** 2.2) - .22 * rho ** 5 + .06 * nz(x * 3.1 + s * 7, z * 3.1) * (1 - rho)
    pos.push(x, y, z)
   }
  }
  for (let j = 0; j < SEG; j++) {
   idx.push(0, 1 + (j + 1) % SEG, 1 + j)
  }
  for (let k = 1; k < RING; k++) {
   for (let j = 0; j < SEG; j++) {
    const a = 1 + (k - 1) * SEG + j
    const b = 1 + (k - 1) * SEG + (j + 1) % SEG
    idx.push(a, b, a + SEG, b, b + SEG, a + SEG)
   }
  }
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
  g.setIndex(idx)
  g.computeVertexNormals()
  return colorize(g, (p, n) => {
   const t = sstep(-.5, .5, nc(p.x * 9 + s, p.z * 9))
   const e = .8 + .2 * sstep(-.1, .25, p.y)
   return mix([.042, .056, .019], [.1, .12, .034], t).map((v, i) => v * e * (i === 0 ? 1 + .12 * (1 - t) : 1))
  })
 })
 // mushroom cluster: 3-5 small caps on stems (stem pale, cap per instance tint via vertex colour), tiny (cap 1-3.5 cm)
 const mush = [0, 1, 2].map(s => { const r = mul(s * 17 + 3), parts = [], cap = [[.55, .38, .26], [.8, .55, .3], [.62, .6, .55]][s], n = 3 + (r() * 3 | 0);
  for (let i = 0; i < n; i++) { const R = .012 + r() * .024, H = .02 + r() * .05, x = (r() - .5) * .08, z = (r() - .5) * .08, lean = (r() - .5) * .3;
   const st = new THREE.CylinderGeometry(R * .35, R * .45, H, 5, 1), cp = new THREE.SphereGeometry(R, 7, 3, 0, 6.2832, 0, 1.45); cp.scale(1, .6, 1); cp.translate(0, H / 2, 0); st.translate(0, H / 2, 0);
   for (const [g, c] of [[st, [.82, .78, .68]], [cp, mix(cap, [.9, .88, .8], r() * .25)]]) { g.rotateZ(lean); g.translate(x, 0, z); clean(g); colorize(g, (p, nn) => c.map(v => v * (.85 + .15 * nn.y))); parts.push(g.index ? g.toNonIndexed() : g); } }
  return mergeGeometries(parts); });
 // bracket fungus: 1-3 stacked half-disc shelves (+x outward from the bark, +y up), buff-brown banded top, pale underside; ~30 tris
 const brk = [0, 1].map(s => { const r = mul(s * 13 + 9), parts = [], c0 = [[.5, .36, .22], [.62, .56, .5]][s], n = 1 + (r() * 3 | 0);
  for (let i = 0; i < n; i++) { const R = .05 + r() * .05, g = new THREE.CylinderGeometry(R, R * .9, .018, 9, 1, false, 0, Math.PI); g.scale(1, 1, .8 + r() * .4); g.rotateZ(-.12 - r() * .12); g.translate(0, i * (.035 + r() * .02), (r() - .5) * .03); clean(g);
   colorize(g, (p, nn) => nn.y < -.3 ? [.8, .76, .66] : mix(c0, [c0[0] * 1.6, c0[1] * 1.5, c0[2] * 1.3], sstep(.3, 1, Math.hypot(p.x, p.z) / R) * (.5 + .5 * Math.sin(Math.hypot(p.x, p.z) / R * 18)))); parts.push(g.toNonIndexed()); }
  return mergeGeometries(parts); });
 // evergreen fern clump (~450 tris): 7-10 arching fronds with pinnae pairs, dark green with pale new growth at the tips
 const fern = [0, 1, 2].map(s => { const r = mul(s * 71 + 19), B = bld(), n = 7 + (r() * 4 | 0), cb = [.06, .13, .035];
  for (let f = 0; f < n; f++) { const a = f / n * 6.283 + r() * .5, H = .35 + r() * .3, bend = .8 + r() * .5, c = [], m = 6, sd = new V3(-Math.sin(a), 0, Math.cos(a)), up = Math.min(1, .4 + r() * .6);
   for (let k = 0; k <= m; k++) { const t = k / m, out = Math.sin(t * bend * 1.5) * H * .75, y = H * (Math.sin(t * Math.PI * .5 * Math.min(1.4, up + .5)) * (1 - .4 * t * t * bend)); c.push(new V3(Math.cos(a) * out, Math.max(.01, y), Math.sin(a) * out)); }
   B.rib(c, () => sd.clone(), k => .008 * (1 - k / m) + .002, k => mix(cb, [.15, .28, .08], k / m));
   for (let k = 1; k < m; k++) { const p = c[k], t = c[k + 1].clone().sub(c[k - 1]).normalize(), L = .1 * Math.sin(Math.PI * (k + .3) / (m + .6)) + .02;
    for (const sg of [-1, 1]) { const d = sd.clone().multiplyScalar(sg).addScaledVector(t, .35).add(new V3(0, -.15 - r() * .15, 0)).normalize(), q = [p, p.clone().addScaledVector(d, L * .5), p.clone().addScaledVector(d, L)]; q.forEach(v => v.y = Math.max(.01, v.y));
     const cc = mix(mix(cb, [.15, .3, .08], k / m), [.3, .42, .2], k > m - 2 ? .5 : 0); B.rib(q, () => t.clone(), j => j === 2 ? 0 : .03 * (1 - j * .3), () => cc, .3); } } }
  return B.geo(); });
 return { moss, mush, brk, fern };
})();

// ---------- logs and stumps: variants of props.js's meshes per snow level ----------
const VC = new Map();
const NV = { log: 4, stump: 3 }, SEED = { log: [101, 7, 'fallen log'], stump: [211, 5, 'tree stump'] };
// built on first use (a propMake is ~40 ms, so only the variants a scene actually places are paid for), cached per snow level
const variants = snow => { const k = Math.round(snow * 4) / 4; let v = VC.get(k); if (v) return v;
 const C = { log: [], stump: [] }; v = { get: (t, i) => C[t][i] ??= (([a, b, ty]) => { const G = propMake(ty, a + i * b, k), s = G.g.scan; s.computeBoundingBox(); return { G, L: s.boundingBox.max.x - s.boundingBox.min.x }; })(SEED[t]) };
 VC.set(k, v); if (VC.size > 5) VC.delete(VC.keys().next().value); return v; };

const FM = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .95, side: THREE.DoubleSide });
const bas = (x, y, z) => new M4().makeBasis(x, y, z);

// ctx: { R (floorRules), stands [{ W: [[x, z, crown, h]], con, sn, seed }], TR, amt { un, pl }, cam, ht, depth, sd, out (Group), wood (group key, variant G -> material), reach }
export function buildFloor(ctx) {
 const { R, stands, TR, amt, cam, ht, sd, out, wood } = ctx, T = tpl(), reach = ctx.reach ?? 60, rnd = mul(sd + 4321), q = new THREE.Quaternion(), e = new THREE.Euler(), sc = new V3(), pv = new V3(), nv = new V3(), hv = new V3();
 const IM = new Map(), LI = new Map(), add = (k, i, m, col) => { const g = T[k][i]; (IM.get(g) ?? IM.set(g, []).get(g)).push([m, col]); }, add2 = (v, m) => (LI.get(v) ?? LI.set(v, []).get(v)).push(m);
 const col = (r, a, b) => new THREE.Color().setRGB(a + (b - a) * r(), a + (b - a) * r() * .5 + .05, a + (b - a) * r() * .4);
 const mossCol = r => { const v = .8 + r() * .35; return new THREE.Color(v, v * (.94 + r() * .1), v * (.88 + r() * .2)); }
 const mkTrans = (p, qq, s) => new M4().compose(p, qq, sc.setScalar(s));
 // surface point sampler on a placed log/stump scan mesh: random vertex, world position + normal
 const surf = (g, p0, qq, s, f) => { const P = g.attributes.position, N = g.attributes.normal, i = rnd() * P.count | 0; pv.fromBufferAttribute(P, i).multiplyScalar(s).applyQuaternion(qq).add(p0); nv.fromBufferAttribute(N, i).applyQuaternion(qq); if (pv.y > ht(pv.x, pv.z) + .03) f(pv, nv); };
 const decorate = (v, p0, qq, s, rot, sn) => { const g = v.G.g.scan, uu = amt.un, L = v.L * s;
  for (let n = 0, t = 0, N = Math.round(L * (rot ? 14 : 10) * uu * (1 - .35 * sn)) + 1; n < N && t < N * 12; t++) {
   surf(g, p0, qq, s, (p, nn) => {
    if (rnd() > sstep(-.1, .6, -nn.z) * (1 - sstep(.45, .8, nn.y))) return
    n++
    const y = nv.clone()
    const x = new V3().crossVectors(y, Math.abs(y.y) < .95 ? Y : new V3(1, 0, 0)).normalize()
    const z = new V3().crossVectors(x, y)
    const m = bas(x, y, z).multiply(new M4().makeRotationY(rot ? rnd() * 6.283 : (rnd() - .5) * .8))
    const r = (.035 + rnd() * .05) * Math.sqrt(s) * (rot ? 1.3 : 1)
    m.scale(sc.setScalar(r)).setPosition(p.clone().addScaledVector(y, -.012))
    add('moss', rnd() * 3 | 0, m, mossCol(rnd))
   })
  }
  for (let n = 0, t = 0, N = Math.floor(rnd() * (1.2 + L * (rot ? .9 : .4)) * uu * (rot ? 2 : 1)); n < N && t < N * 20; t++) surf(g, p0, qq, s, (p, nn) => { if (nn.y > .55 || nn.y < -.3 || Math.hypot(nn.x, nn.z) < .5) return; n++;
   hv.set(nn.x, 0, nn.z).normalize(); const m = bas(hv.clone(), Y, new V3().crossVectors(hv, Y)).setPosition(p.clone().addScaledVector(hv, -.012)), r = Math.sqrt(s) * (.7 + rnd() * .8); m.scale(sc.set(r, r, r)); add('brk', rnd() * 2 | 0, m, new THREE.Color().setScalar(.8 + rnd() * .25)); }); };
 // ---- logs fall away from a stand, stumps stand in it and at its edge
 for (const st of stands) {
  const W = st.W, n = W.length; if (!n) continue; const r = mul(sd + st.seed * 131 + n * 17), V = variants(st.sn ?? .5), cx = W.reduce((a, t) => a + t[0], 0) / n, cz = W.reduce((a, t) => a + t[1], 0) / n, mh = W.reduce((a, t) => a + t[3], 0) / n;
  const pick = outer => { let b = W[r() * n | 0]; if (outer) for (let k = 0; k < 4; k++) { const t = W[r() * n | 0]; if (Math.hypot(t[0] - cx, t[1] - cz) > Math.hypot(b[0] - cx, b[1] - cz)) b = t; } return b; };
  for (let i = 0, N = Math.min(8, Math.floor(amt.un * (.4 + .4 * Math.sqrt(n)) + r())); i < N; i++) for (let tr = 0; tr < 6; tr++) {
   const t = pick(true), vi = r() * NV.log | 0, v = V.get('log', vi), s = clamp(mh / 13, .5, 2.2) * (.75 + r() * .5), L = v.L * s, away = Math.atan2(t[1] - cz, t[0] - cx) + (r() - .5) * (n < 3 ? 6.283 : 1.3), dx = Math.cos(away), dz = Math.sin(away), D = trunkR(t) + L / 2 + .1 + r() * t[3] * .2;
   const x = t[0] + dx * D, z = t[1] + dz * D; if (R.dens('log', x, z) < r()) continue; const pts = [-.5, -.25, 0, .25, .5].map(f => [x + dx * L * f, z + dz * L * f]); if (pts.some(p => R.near(...p) < .12 || (R.slope(...p) > .8))) continue;
   const rad = .35 + .25 * s; if (!pts.every(p => R.free(p[0], p[1], rad))) continue; pts.forEach(p => R.take(p[0], p[1], rad));
   const h0 = ht(pts[0][0], pts[0][1]), h1 = ht(pts[4][0], pts[4][1]), hm = Math.max(ht(x, z), ht(pts[1][0], pts[1][1]), ht(pts[3][0], pts[3][1])), chord = (h0 + h1) / 2, phi = clamp(Math.atan2(h1 - h0, L), -.35, .35);
   q.setFromEuler(e.set(0, -away, phi)); const p0 = new V3(x, chord + .5 * Math.max(0, hm - chord) - .03, z); add2(v, mkTrans(p0, q, s)); decorate(v, p0, q.clone(), s, false, st.sn ?? .5); break;
  }
  for (let i = 0, N = Math.min(8, Math.floor(amt.un * (.15 + n / 30) + r())); i < N; i++) for (let tr = 0; tr < 6; tr++) {
   const t = pick(r() < .5), a = r() * 6.283, s = clamp(mh / 14, .55, 1.7) * (.8 + r() * .5), D = trunkR(t) + .9 + r() * (1.5 + t[3] * .15), x = t[0] + Math.cos(a) * D, z = t[1] + Math.sin(a) * D;
   if (R.dens('stump', x, z) < r() || R.near(x, z) < .5 * s || !R.put(x, z, .4 + .3 * s)) continue;
   const vi = r() * NV.stump | 0, v = V.get('stump', vi); q.setFromAxisAngle(Y, r() * 6.283); const p0 = new V3(x, ht(x, z) - .02, z); add2(v, mkTrans(p0, q, s)); decorate(v, p0, q.clone(), s, r() < .5, st.sn ?? .5); break;
  }
 }
 // ---- trunk bases within reach: moss cushions on the north side (-z, away from the sun in the northern forest), small mushrooms
 for (const t of TR) {
  const dx = t[0] - cam.x, dz = t[1] - cam.z; if (dx * dx + dz * dz > reach * reach || t[3] < 3) continue; const r = mul((t[0] * 7919 | 0) ^ (t[1] * 104729 | 0) ^ sd), rt = trunkR(t), sz = Math.min(1.6, t[3] / 12);
  for (let i = 0, N = Math.floor(amt.un * (.6 + r() * 1.4) + r() * .5); i < N; i++) { const a = -1.5708 + (r() + r() - 1) * 1.1, D = rt * (1.1 + r() * .5), x = t[0] + Math.cos(a) * D, z = t[1] + Math.sin(a) * D, rr = (.04 + r() * .06) * (.5 + sz * .6);
   if (r() > R.dens('moss', x, z) * 1.6 || !R.put(x, z, rr * 1.2)) continue; const m = bas(new V3(1, 0, 0), Y, new V3(0, 0, 1)).multiply(new M4().makeRotationY(r() * 6.283)); m.scale(sc.setScalar(rr)).setPosition(x, ht(x, z) - .01, z); add('moss', r() * 3 | 0, m, mossCol(r)); }
  for (let i = 0, N = Math.floor(amt.pl * (.25 + r() * .5) + r() * .3); i < N; i++) { const a = -1.5708 + (r() + r() - 1) * 1.9, D = rt + .12 + r() * .9 * sz, x = t[0] + Math.cos(a) * D, z = t[1] + Math.sin(a) * D;
   if (r() > R.dens('mush', x, z) * 1.4 || !R.put(x, z, .18)) continue; const m = new M4().makeRotationY(r() * 6.283).setPosition(x, ht(x, z) - .005, z); m.scale(sc.set(1, 1, 1).multiplyScalar(.7 + r() * .7)); m.setPosition(x, ht(x, z) - .005, z); add('mush', r() * 3 | 0, m, new THREE.Color().setScalar(.85 + r() * .15)); }
 }
 // ---- evergreen fern clumps where the snow is thin: 2.4 m cells in front of the camera, clustered by the noise mask
 const fw = ctx.fw, CS = 2.4; let nf = 0;
 if (amt.pl > .01) for (let iz = Math.floor((cam.z - reach) / CS); iz <= (cam.z + reach) / CS && nf < 260; iz++) for (let ix = Math.floor((cam.x - reach) / CS); ix <= (cam.x + reach) / CS && nf < 260; ix++) {
  const dx = ix * CS - cam.x, dz = iz * CS - cam.z; if (dx * dx + dz * dz > reach * reach || (fw && dx * fw.x + dz * fw.z < -8)) continue; const r = mul(((ix * 73856093 ^ iz * 19349663 ^ sd * 83492791) ^ 55) | 0), x = (ix + r()) * CS, z = (iz + r()) * CS, u = r();
  if (u > .8 * Math.min(1, amt.pl) || u > R.dens('fern', x, z) * .9 || !R.put(x, z, .5)) continue; nf++;
  const s = .7 + r() * .6, m = new M4().compose(pv.set(x, ht(x, z) - Math.min(.12, ctx.depth(x, z) * .3), z), q.setFromEuler(e.set((r() - .5) * .2, r() * 6.283, (r() - .5) * .2)), sc.setScalar(s)); add('fern', r() * 3 | 0, m, col(r, .75, 1));
 }
 // ---- meshes: logs/stumps (props.js materials per group) cast shadows; the small stuff is instanced vertex-coloured geometry
 const inst = (g, mat, L, cast) => { const im = new THREE.InstancedMesh(g, mat, L.length); L.forEach((m, i) => im.setMatrixAt(i, m)); im.castShadow = cast; im.receiveShadow = true; im.instanceMatrix.needsUpdate = true; out.add(im); return im; };
 for (const [v, M] of LI) for (const k in v.G.g) inst(v.G.g[k], wood(k, v.G), M, true);
 for (const [g, L] of IM) { const im = inst(g, FM, L.map(a => a[0]), false); L.forEach((a, i) => im.setColorAt(i, a[1])); im.instanceColor.needsUpdate = true; }
 return { logs: [...LI.values()].reduce((a, b) => a + b.length, 0), small: [...IM.values()].reduce((a, b) => a + b.length, 0) };
}
