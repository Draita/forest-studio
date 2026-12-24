import * as THREE from 'three/webgpu';
import { mergeGeometries, mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';
import { createNoise2D } from 'simplex-noise';
import { mul, sstep } from '../lib/util.js';
import { bld, propMake } from './props.js';
import { registerGrassSway } from '../graph/sinks/windsway.js';
import { floorRules, placeFloor } from '../graph/lib/floorPlace.js';
import FLOOR from '../graph/lib/floorRules.json' with { type: 'json' };

// forest floor: fallen logs, stumps, moss, mushrooms, evergreen ferns, after Infinigen's tree-floor scatter (Princeton, BSD-3, https://github.com/princeton-vl/infinigen).
// The placement (densities, spatial hash, matrices, colours) is pure and lives in graph/lib/floorPlace.js (the ground.floorPlace node runs the same code); this file keeps the three.js half:
// the geometry templates, the log / stump variants (props.js's scanned bark, snow capped meshes) and the instanced meshes made from the placement lists.
export { floorRules };
const V3 = THREE.Vector3, M4 = THREE.Matrix4;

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
 const mush = [0, 1, 2].map(s => { const r = mul(s * 17 + 3), parts = [], cap = FLOOR.mushCaps[s], n = 3 + (r() * 3 | 0);
  for (let i = 0; i < n; i++) { const R = .012 + r() * .024, H = .02 + r() * .05, x = (r() - .5) * .08, z = (r() - .5) * .08, lean = (r() - .5) * .3;
   const st = new THREE.CylinderGeometry(R * .35, R * .45, H, 5, 1), cp = new THREE.SphereGeometry(R, 7, 3, 0, 6.2832, 0, 1.45); cp.scale(1, .6, 1); cp.translate(0, H / 2, 0); st.translate(0, H / 2, 0);
   for (const [g, c] of [[st, [.82, .78, .68]], [cp, mix(cap, [.9, .88, .8], r() * .25)]]) { g.rotateZ(lean); g.translate(x, 0, z); clean(g); colorize(g, (p, nn) => c.map(v => v * (.85 + .15 * nn.y))); parts.push(g.index ? g.toNonIndexed() : g); } }
  return mergeGeometries(parts); });
 // bracket fungus: 1-3 stacked half-disc shelves (+x outward from the bark, +y up), buff-brown banded top, pale underside; ~30 tris
 const brk = [0, 1].map(s => { const r = mul(s * 13 + 9), parts = [], c0 = FLOOR.bracketTops[s], n = 1 + (r() * 3 | 0);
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
const SEED = FLOOR.props; /* [first seed, seed step, props.js type] per log / stump */
// built on first use (a propMake is ~40 ms, so only the variants a scene actually places are paid for), cached per snow level
const variants = snow => { const k = Math.round(snow * 4) / 4; let v = VC.get(k); if (v) return v;
 const C = { log: [], stump: [] }; v = { get: (t, i) => C[t][i] ??= (([a, b, ty]) => { const G = propMake(ty, a + i * b, k), s = G.g.scan; s.computeBoundingBox(); return { G, L: s.boundingBox.max.x - s.boundingBox.min.x }; })(SEED[t]) };
 VC.set(k, v); if (VC.size > 5) VC.delete(VC.keys().next().value); return v; };

const FM = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .95, side: THREE.DoubleSide });
registerGrassSway(FM);
const bas = (x, y, z) => new M4().makeBasis(x, y, z);

// ctx: { R (floorRules), stands [{ W: [[x, z, crown, h]], con, sn, seed }], TR, amt { un, pl }, cam, ht, depth, sd, out (Group), wood (group key, variant G -> material), reach }
// scan mesh of a variant as flat arrays (placeFloor picks surface spots from them): the host's `scans` for the ground.floorPlace node
export const floorScan = (type, vi, sn) => { const v = variants(sn).get(type, vi), g = v.G.g.scan, P = g.attributes.position, N = g.attributes.normal, n = P.count, pa = new Float32Array(n * 3), na = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) { pa[3 * i] = P.getX(i); pa[3 * i + 1] = P.getY(i); pa[3 * i + 2] = P.getZ(i); na[3 * i] = N.getX(i); na[3 * i + 1] = N.getY(i); na[3 * i + 2] = N.getZ(i); }
  return { L: v.L, n, P: pa, N: na }; };
// the original entry: place, then build
export const buildFloor = ctx => floorMeshes(placeFloor({ ...ctx, scan: floorScan }), ctx);
// the meshes of a placement (ground.floorPlace output / placeFloor result): `out` group, `wood(k, G)` material maker
export function floorMeshes(pl, { out, wood }) {
 const T = tpl();
 // ---- meshes: logs/stumps (props.js materials per group) cast shadows; the small stuff is instanced vertex-coloured geometry
 const mat = a => new M4().fromArray(a);
 const inst = (g, mat_, L, cast) => { const im = new THREE.InstancedMesh(g, mat_, L.length); L.forEach((m, i) => im.setMatrixAt(i, mat(m))); im.castShadow = cast; im.receiveShadow = true; im.instanceMatrix.needsUpdate = true; out.add(im); return im; };
 for (const l of pl.logs) { const v = variants(l.sn).get(l.type, l.vi); for (const k in v.G.g) inst(v.G.g[k], wood(k, v.G), l.items, true); }
 for (const s of pl.small) { const im = inst(T[s.k][s.i], FM, s.items.map(a => a[0]), false); s.items.forEach((a, i) => im.setColorAt(i, new THREE.Color(a[1][0], a[1][1], a[1][2]))); im.instanceColor.needsUpdate = true; }
 return { logs: pl.nLogs, small: pl.nSmall };
}
