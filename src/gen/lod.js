import * as THREE from 'three/webgpu';
import { mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';
import { MeshoptSimplifier } from 'three/addons/libs/meshopt_simplifier.module.js';
import { sstep } from '../lib/util.js';

export const LODK = [1, .3, .08], lodC = new WeakMap(), lodV = new THREE.Vector3(), lc = g => lodC.get(g) ?? lodC.set(g, new Map()).get(g); // lc: the per-geometry LOD cache
/* cp: n vertices of attribute a from vertex v into arr at o; an InterleavedBufferAttribute (wind windA / windB) is read per element, its .array is the whole interleaved buffer */
const cp = (a, v, n, arr, o) => {
 const z = a.itemSize;
 if (!a.isInterleavedBufferAttribute) return arr.set(a.array.subarray(v * z, (v + n) * z), o);
 const D = a.data.array, st = a.data.stride;
 for (let i = 0; i < n; i++) for (let c = 0; c < z; c++) arr[o + i * z + c] = D[(v + i) * st + a.offset + c];
};
// the vertices (Q per group) of src whose map entry is >= 0, copied to slot map[i] (cnt slots) of a new geometry
const pick = (src, map, cnt, Q = 1) => {
 const out = new THREE.BufferGeometry();
 for (const nm in src.attributes) { const a = src.attributes[nm], z = a.itemSize * Q, arr = new a.array.constructor(cnt * z); for (let q = 0; q < map.length; q++) if (map[q] >= 0) cp(a, q * Q, Q, arr, map[q] * z); out.setAttribute(nm, new THREE.BufferAttribute(arr, a.itemSize, a.normalized)); }
 return out;
};
/* a tree's snow without the flat ring round its foot (gen/trees.js "snow well"): made for level ground, on the 10 km map's slopes it stood out of the snow as a jagged white sheet. The coarser sets in
   userData.lo lose it too; cached per geometry, attributes shared */
const NOFOOT = new WeakMap();
export function noFoot(g) {
 let b = NOFOOT.get(g);
 if (b) return b;
 const P = g.attributes.position, I = g.index?.array ?? Uint32Array.from({ length: P.count }, (_, i) => i), low = i => P.getY(i) < 0.9, o = [];
 for (let i = 0; i < I.length; i += 3) if (!(low(I[i]) && low(I[i + 1]) && low(I[i + 2]))) o.push(I[i], I[i + 1], I[i + 2]);
 b = new THREE.BufferGeometry();
 for (const k in g.attributes) b.setAttribute(k, g.attributes[k]);
 b.setIndex(o);
 b.computeBoundingBox();
 b.computeBoundingSphere();
 b.userData = { ...g.userData, ...(g.userData.lo && { lo: g.userData.lo.map(noFoot) }) };
 NOFOOT.set(g, b);
 NOFOOT.set(b, b);
 return b;
}
/* the trunk's foot stays as grown: the grown pines' root flare (the group's pipe radius, ~1.5 x the girth at the snow, easing out by 2 m) is real and must show above the snow. It used to be
   narrowed to half at the ground (the old 1.2 m bell foot); the callers keep the call */
export const slimFoot = g => g;
// open = thin ribbons (grass blades): unlock borders, or nothing can collapse
// err: allowed deviation as a fraction of the mesh size (default .1; wood passes far less, or a 0.6 m trunk on a 20 m tree collapses into a flat 3-sided prism)
export function lodGeo(g, k, open, err) {
 const c = lc(g), key = k + (open ? 'o' : '') + (err ?? ''); if (c.has(key)) return c.get(key);
 const s = g.index ? g : mergeVertices(g.clone()), I = s.index.array, P = s.attributes.position, tri = I.length / 3; let out = g;
 if (tri > 40) {
  const [ni] = MeshoptSimplifier.simplify(I, P.array, 3, Math.max(3, Math.floor(tri * k) * 3), err ?? (open ? .2 : .1), open ? [] : ['LockBorder']), rm = new Int32Array(P.count).fill(-1); let n = 0;
  if (ni.length < I.length * .9) {
   const idx = Uint32Array.from(ni, v => rm[v] < 0 ? (rm[v] = n++) : rm[v]); out = pick(s, rm, n);
   out.setIndex(new THREE.BufferAttribute(n > 65535 ? idx : Uint16Array.from(idx), 1)); out.computeBoundingSphere();
  }
 }
 c.set(key, out); return out;
}
/* limb snow LOD: made of tufts (connected pieces of ~80 triangles). Simplifying the whole mesh at 8 % collapsed single tufts into 2-4 triangle flat plates with straight edges (white squares floating on the limbs).
   Each tuft is simplified on its own, never below 14 triangles (a closed blob); where the share asks for fewer than that, a hashed share of the tufts is kept instead. Cached per geometry like lodGeo. */
export function snowLOD(g, k) {
 const c = lc(g), key = 's' + k; if (c.has(key)) return c.get(key);
 const s = g.index ? g : mergeVertices(g.clone()), I = s.index.array, P = s.attributes.position, n = P.count, par = new Int32Array(n);
 for (let i = 0; i < n; i++) par[i] = i;
 const f = x => { while (par[x] !== x) x = par[x] = par[par[x]]; return x; };
 for (let i = 0; i < I.length; i += 3) { par[f(I[i + 1])] = f(I[i]); par[f(I[i + 2])] = f(I[i]); }
 const by = new Map();
 for (let i = 0; i < I.length; i += 3) { const r = f(I[i]); (by.get(r) ?? by.set(r, []).get(r)).push(I[i], I[i + 1], I[i + 2]); }
 let out = g;
 if (by.size >= 20) {
  const MIN = 14, keep = [];
  for (const ix of by.values()) {
   const t = ix.length / 3, p = Math.min(1, (t * k) / MIN), a = ix[0], h = Math.abs(Math.sin(P.array[a * 3] * 127.1 + P.array[a * 3 + 1] * 311.7 + P.array[a * 3 + 2] * 74.7) * 43758.5453) % 1;
   if (h >= p) continue;
   const want = Math.max(MIN, Math.round(t * k));
   if (t <= want) for (const v of ix) keep.push(v);
   else for (const v of MeshoptSimplifier.simplify(Uint32Array.from(ix), P.array, 3, want * 3, 0.2, [])[0]) keep.push(v);
  }
  const rm = new Int32Array(n).fill(-1); let m = 0;
  const idx = Uint32Array.from(keep, v => rm[v] < 0 ? (rm[v] = m++) : rm[v]);
  out = pick(s, rm, m);
  out.setIndex(new THREE.BufferAttribute(m > 65535 ? idx : Uint16Array.from(idx), 1)); out.computeBoundingSphere();
 } else out = lodGeo(g, k, true);
 c.set(key, out); return out;
}
// wood geometry -> the card geometry hanging on it (set by sinks/groupGeo.js), cardLOD's kept cards per k (card index -> slot, -1 dropped)
export const woodCards = new WeakMap(), cardKept = new WeakMap();
const HOST_R = .3, ghash = (x, y, z) => x * 73856093 ^ y * 19349663 ^ z * 83492791;
// the cards cardLOD keeps at k that have no wood of the LOD'd wood `out` within HOST_R (woodLOD thins and collapses twigs, which left them in the air): the original triangles of `g` near those cards are added back, so a card keeps the twig it hangs on
function keepHosts(g, out, cg, k) {
 cardLOD(cg, k); const kp = cardKept.get(cg)?.get(k); if (!kp) return out;
 const Q = cg.userData.cardV ?? 4, A = cg.attributes.position.array, cs = HOST_R, G = new Map(), put = (M, x, y, z) => { const q = ghash(Math.floor(x / cs), Math.floor(y / cs), Math.floor(z / cs)); (M.get(q) ?? M.set(q, []).get(q)).push(x, y, z); }, near = (M, x, y, z) => { const cx = Math.floor(x / cs), cy = Math.floor(y / cs), cz = Math.floor(z / cs); for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) for (let l = -1; l <= 1; l++) { const a = M.get(ghash(cx + i, cy + j, cz + l)); if (a) for (let m = 0; m < a.length; m += 3) if ((a[m] - x) ** 2 + (a[m + 1] - y) ** 2 + (a[m + 2] - z) ** 2 < cs * cs) return true; } return false; };
 const P = out.attributes.position.array, I = out.index.array;
 for (let t = 0; t < I.length; t += 3) for (let e = 0; e < 3; e++) { const a = I[t + e] * 3, b = I[t + (e + 1) % 3] * 3, n = Math.max(1, Math.ceil(Math.hypot(P[b] - P[a], P[b + 1] - P[a + 1], P[b + 2] - P[a + 2]) / (cs / 3))); for (let i = 0; i <= n; i++) put(G, P[a] + (P[b] - P[a]) * i / n, P[a + 1] + (P[b + 1] - P[a + 1]) * i / n, P[a + 2] + (P[b + 2] - P[a + 2]) * i / n); }
 const U = new Map(); let nu = 0;
 for (let q = 0; q < kp.length; q++) { if (kp[q] < 0) continue; const o = q * Q * 3, x = Q === 6 ? A[o + 3] : (A[o] + A[o + 3]) / 2, y = Q === 6 ? A[o + 4] : (A[o + 1] + A[o + 4]) / 2, z = Q === 6 ? A[o + 5] : (A[o + 2] + A[o + 5]) / 2; if (!near(G, x, y, z)) (put(U, x, y, z), nu++); }
 if (!nu) return out;
 const gi = g.index.array, gp = g.attributes.position.array, add = [], map = new Map();
 for (let t = 0; t < gi.length; t += 3) if ([0, 1, 2].some(e => near(U, gp[gi[t + e] * 3], gp[gi[t + e] * 3 + 1], gp[gi[t + e] * 3 + 2]))) for (let e = 0; e < 3; e++) { if (!map.has(gi[t + e])) map.set(gi[t + e], map.size); add.push(map.get(gi[t + e])); }
 if (!add.length) return out;
 const n0 = P.length / 3, res = new THREE.BufferGeometry();
 for (const nm in out.attributes) { const a = out.attributes[nm], z = a.itemSize, src = g.attributes[nm]; if (!src) continue; const arr = new a.array.constructor(a.count * z + map.size * z); cp(a, 0, a.count, arr, 0); for (const [v, i] of map) cp(src, v, 1, arr, a.count * z + i * z); res.setAttribute(nm, new THREE.BufferAttribute(arr, z, a.normalized)); }
 const ni = new Uint32Array(I.length + add.length); ni.set(I); for (let i = 0; i < add.length; i++) ni[I.length + i] = n0 + add[i];
 res.setIndex(new THREE.BufferAttribute(ni, 1)); res.userData = out.userData; res.computeBoundingSphere(); return res;
}
// foliage LOD, like a tree impostor's thinned card set: a hashed subset of the cards (4 vertices, or userData.cardV) (found by vertex id, so the BVH's triangle
// reordering doesn't matter), each grown about its centre so the crown keeps its cover. Falls back to meshopt for other leaf meshes
export function cardLOD(g, k) {
 const c = lc(g); if (c.has('c' + k)) return c.get('c' + k);
 const I = g.index?.array, P = g.attributes.position, Q = g.userData.cardV ?? 4, kk = Math.min(1, .45 * (k / .08) ** .35) * (Q === 4 ? .75 : 1), ni = []; if (!I || P.count % Q) return lodGeo(g, k, true); // ~45% of the cards at LOD2, ~70% at LOD1: a thinner crown, not a blob
 // keep the crown periphery (the grey twig haze on the silhouette) over the hidden interior: keep odds ~ ellipsoidal radius of the card centre, mean kept at kk
 const A0 = P.array, nC = P.count / Q, cm = new Float32Array(nC * 3), w = new Float32Array(nC), ec = new Float32Array(nC); let y0 = 1e9, y1 = -1e9, rx = 1e-6, wm = 0;
 for (let q = 0; q < nC; q++) { for (let e = 0; e < Q; e++) for (let d = 0; d < 3; d++) cm[q * 3 + d] += A0[(q * Q + e) * 3 + d] / Q; y0 = Math.min(y0, cm[q * 3 + 1]); y1 = Math.max(y1, cm[q * 3 + 1]); rx = Math.max(rx, Math.hypot(cm[q * 3], cm[q * 3 + 2])); }
 for (let q = 0; q < nC; q++) { const e = Math.min(1, Math.hypot(cm[q * 3] / rx, (cm[q * 3 + 1] - (y0 + y1) / 2) / ((y1 - y0) / 2 || 1), cm[q * 3 + 2] / rx)); ec[q] = e; wm += w[q] = Q === 4 ? .5 + 1.8 * e * (1 - e) : .35 + e * e * 1.3; } wm /= nC || 1; /* quad twig cards (broadleaf haze): densest mid-crown, thinning toward the edge; conifer shelves keep the periphery bias */
 for (let t = 0; t < I.length; t += 3) { const q = I[t] / Q | 0; if ((I[t + 1] / Q | 0) !== q || (I[t + 2] / Q | 0) !== q) return lodGeo(g, k, true); if (((q * 2654435761) >>> 0) / 4294967296 < Math.min(1, kk * w[q] / wm)) ni.push(I[t], I[t + 1], I[t + 2]); }
 const kp = new Int32Array(nC).fill(-1); let nk = 0; for (const i of ni) { const q = i / Q | 0; if (kp[q] < 0) kp[q] = nk++; } // forest-studio: compact to the kept cards (clone() kept every vertex: LOD1/LOD2 weighed as much as LOD0)
 const out = pick(g, kp, nk, Q); (cardKept.get(g) ?? cardKept.set(g, new Map()).get(g)).set(k, kp);
 const A = out.attributes.position.array, s0 = Math.min(1.35, 1 / Math.sqrt(kk)), C = out.attributes.color?.array, ek = new Float32Array(nk);
 for (let q = 0; q < nC; q++) if (kp[q] >= 0) ek[kp[q]] = ec[q];
 for (let v = 0, c = 0; v < A.length; v += Q * 3, c++) {
  /* quad cards: growth fades to nothing (and a slight shrink) at the crown edge, so the silhouette keeps its fine twig tips instead of a ring of enlarged sprays */
  const s = Q === 4 ? 1 + (s0 - 1) * (1 - ek[c]) ** 2 - .2 * ek[c] ** 3 : s0
  for (let d = 0; d < 3; d++) {
   let m = 0
   for (let e = 0; e < Q * 3; e += 3) m += A[v + e + d] / Q
   for (let e = 0; e < Q * 3; e += 3) A[v + e + d] = m + (A[v + e + d] - m) * s
  }
 }
 if (C && Q === 4) for (let i = 0; i < C.length; i++) C[i] *= .88; // grown far sprays read as a slightly darker, sparser haze, not a pale blob
 out.setIndex(ni.map(i => kp[i / Q | 0] * Q + i % Q)); out.userData = { cardV: Q }; out.computeBoundingSphere(); c.set('c' + k, out); return out;
}
// tree wood LOD: userData.wl per vertex = branch level + a per-tube hash in [0,1). Trunk/limbs (level <= 2) are kept, whole level 3+ tubes thinned by hash first,
// then meshopt trims the rest to a wood ratio of max(k, .2): the limb skeleton still reads through the crown far off
export function woodLOD(g, k) {
 const c = lc(g), W = g.userData.wl, I = g.index?.array; if (c.has('w' + k)) return c.get('w' + k); if (!W || !I) return lodGeo(g, k);
 const tri = I.length / 3, far = k < .2, kw = far ? .07 : Math.max(k, .2), ni = []; let n3 = 0; for (let t = 0; t < I.length; t += 3) n3 += W[I[t]] >= 3;
 const keep = Math.max(.25, Math.min(1, (kw * tri - (tri - n3)) / (n3 || 1))); for (let t = 0; t < I.length; t += 3) { const w = W[I[t]]; if (w < 3 || w % 1 < keep) ni.push(I[t], I[t + 1], I[t + 2]); }
 const s = new THREE.BufferGeometry(); for (const nm in g.attributes) s.setAttribute(nm, g.attributes[nm]); s.setIndex(ni); s.computeBoundingSphere();
 let out = lodGeo(s, Math.min(1, kw * tri / (ni.length / 3 || 1)), far, far ? .012 : .001); const cg = woodCards.get(g); if (cg && out.index) out = keepHosts(g, out, cg, k); c.set('w' + k, out); /* forest-studio: far wood unlocks borders, or LOD2 stays ~LOD1 (tube seams are borders) */ return out;
}
// texture read back box-averaged down to ~w columns: per cell [sum rgb*a (sRGB bytes), sum a], so empty texels don't pull the colour; null until loaded
const texRd = (t, w) => { const im = t?.image; if (!(im?.width > 1) || im.complete === false) return null; const W = im.width, H = im.height; let d = im.data?.length === W * H * 4 && im.data; // DataTexture: raw RGBA
 if (!d) try { const x = Object.assign(document.createElement('canvas'), { width: W, height: H }).getContext('2d', { willReadFrequently: true }); x.drawImage(im, 0, 0); d = x.getImageData(0, 0, W, H).data; } catch { return null; }
 const f = Math.max(1, W / w | 0), cw = Math.ceil(W / f), ch = Math.ceil(H / f), o = new Float64Array(cw * ch * 4);
 for (let y = 0; y < H; y++) for (let X = 0, r = (y / f | 0) * cw; X < W; X++) { const i = (y * W + X) * 4, a = d[i + 3] / 255, k = (r + (X / f | 0)) * 4; o[k] += d[i] * a; o[k + 1] += d[i + 1] * a; o[k + 2] += d[i + 2] * a; o[k + 3] += a; } return { o, cw, ch, n: f * f }; };
const AVG = new WeakMap(), BLR = new WeakMap(), sum = o => { const s = [0, 0, 0, 0]; for (let k = 0; k < o.length; k++) s[k & 3] += o[k]; return s; };
// mean texel colour (linear, alpha-weighted) and mean coverage of a card texture
const texAvg = t => { if (!t || AVG.has(t)) return AVG.get(t); const r = texRd(t, 16), s = r && sum(r.o); if (r && !s[3]) s[3] = 1; if (r) AVG.set(t, { c: new THREE.Color().setRGB(s[0] / s[3] / 255, s[1] / s[3] / 255, s[2] / s[3] / 255, THREE.SRGBColorSpace), a: s[3] / (r.o.length / 4 * r.n) });
 else if (t.image?.width > 1 && t.image.complete !== false) AVG.set(t, null); return AVG.get(t); }; // undefined: not loaded yet, null: unreadable
// trace-only twin of a twig card material for far trees: alpha box-filtered to ~256 px, then contrast-curved (.04-.7 -> 0-1) so shoots and the gaps between them stay crisp
// instead of averaging into an even translucent haze (the far stand read soft and rubbery at the fog edge) (fractional coverage, colour un-premultiplied, empty cells get the mean colour so
// bilinear taps don't bleed dark). The tracer treats transparent alpha as a pass-through probability, so a far crown converges to its true coverage instead of
// hundreds of hard needle cutouts per pixel that the denoiser smears into grain. Built fresh, not cloned: cardMats tags materials through userData
export function blurMat(m) { if (BLR.has(m)) return BLR.get(m); const r = texRd(m.map, 256); if (!r) return null; const { o, cw, ch, n } = r, s = sum(o), c = Object.assign(document.createElement('canvas'), { width: cw, height: ch }), x = c.getContext('2d'), D = x.createImageData(cw, ch);
 for (let k = 0; k < o.length; k += 4) { const a = o[k + 3], e = a > n * .004, q = e ? a : s[3]; D.data.set([(e ? o[k] : s[0]) / q, (e ? o[k + 1] : s[1]) / q, (e ? o[k + 2] : s[2]) / q, Math.round(sstep(.04, .7, a / n) * 255)], k); }
 x.putImageData(D, 0, 0); const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.wrapS = m.map.wrapS; t.wrapT = m.map.wrapT;
 const b = new THREE.MeshStandardMaterial({ vertexColors: m.vertexColors, color: m.color, side: m.side, roughness: m.roughness, map: t, transparent: true }); BLR.set(m, b); return b; }
export const VOXM = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1, alphaHash: true });
// editor-only far stand-in for a whole tree (cached per bark geometry): crown cards splatted into a ~12-cell grid as optical depth (card area x mean texture coverage
// per cell face area); every cell past ~6% opacity becomes a box carrying that opacity as hashed vertex alpha (an opaque blob read as a black brick, the crown is a
// see-through haze); faces only culled against near-opaque neighbours. Colour = each set's mean texel colour x vertex colour (snowy sets stay pale), darker where
// denser. Trunk: one thin box from the base vertices of the bark
export function voxTree(b, parts) {
 const c = lc(b); if (c.has('v')) return c.get('v'); let ok = true;
 const bb = new THREE.Box3(); parts.forEach(([g]) => bb.union((g.boundingBox ?? g.computeBoundingBox(), g.boundingBox))); const sz = bb.getSize(new THREE.Vector3()), cs = Math.max(sz.x, sz.y, sz.z, .1) / 12, n = [0, 1, 2].map(a => Math.max(1, Math.ceil(sz.getComponent(a) / cs))), G = new Float32Array(n[0] * n[1] * n[2] * 4), id = (x, y, z) => (z * n[1] + y) * n[0] + x;
 for (const [g, m] of parts) { const t0 = texAvg(m.map), av = t0 ?? (m.map && t0 === undefined && (ok = false), m.map ? { c: new THREE.Color(.35, .33, .3), a: .3 } : { c: new THREE.Color(1, 1, 1), a: 1 }), P = g.attributes.position.array, CA = g.attributes.color, I = g.index?.array, nt = I ? I.length / 3 : P.length / 9, v = [0, 0, 0].map(() => new THREE.Vector3()), e = new THREE.Vector3(), u = new THREE.Vector3();
  for (let t = 0; t < nt; t++) { const ix = [0, 1, 2].map(j => I ? I[t * 3 + j] : t * 3 + j); ix.forEach((q, j) => v[j].fromArray(P, q * 3)); const w = e.subVectors(v[1], v[0]).cross(u.subVectors(v[2], v[0])).length() / 2 * av.a / cs / cs / 4;
   const vc = CA ? [CA.getX(ix[0]), CA.getY(ix[0]), CA.getZ(ix[0])] : [1, 1, 1]; for (let s = 0; s < 4; s++) { e.copy(v[0]).add(v[1]).add(v[2]).multiplyScalar(1 / 3); if (s < 3) e.lerp(v[s], .6); // centroid + 3 points toward the corners: big cards spread over their cells
    const k = id(...[0, 1, 2].map(a => Math.min(n[a] - 1, (e.getComponent(a) - bb.min.getComponent(a)) / cs | 0))) * 4; G[k] += w; G[k + 1] += w * vc[0] * av.c.r * m.color.r; G[k + 2] += w * vc[1] * av.c.g * m.color.g; G[k + 3] += w * vc[2] * av.c.b * m.color.b; } } }
 const on = (x, y, z) => x >= 0 && y >= 0 && z >= 0 && x < n[0] && y < n[1] && z < n[2] && G[id(x, y, z) * 4] > .15, op = (x, y, z) => on(x, y, z) && G[id(x, y, z) * 4] > 5, pos = [], nor = [], col = [], quad = (o, a, b2, N, C) => { for (const [s, t] of [[0, 0], [1, 0], [1, 1], [0, 0], [1, 1], [0, 1]]) { pos.push(o[0] + a[0] * s + b2[0] * t, o[1] + a[1] * s + b2[1] * t, o[2] + a[2] * s + b2[2] * t); nor.push(...N); col.push(...C); } };
 const box = (p0, p1, C, skip) => [[0, 1], [0, -1], [1, 1], [1, -1], [2, 1], [2, -1]].forEach(([a, s], f) => { if (skip?.(a, s)) return; const b1 = (a + 1) % 3, b2 = (a + 2) % 3, o = [...p0], A = [0, 0, 0], B2 = [0, 0, 0], N = [0, 0, 0]; N[a] = s; if (s > 0) o[a] = p1[a]; A[b1] = p1[b1] - p0[b1]; B2[b2] = p1[b2] - p0[b2]; s > 0 ? quad(o, A, B2, N, C) : quad(o, B2, A, N, C); });
 for (let z = 0; z < n[2]; z++) for (let y = 0; y < n[1]; y++) for (let x = 0; x < n[0]; x++) { if (!on(x, y, z)) continue; const k = id(x, y, z) * 4, od = G[k], dk = .8 + .2 * Math.exp(-od * .5), p0 = [x, y, z].map((q, a) => bb.min.getComponent(a) + q * cs);
  box(p0, p0.map(q => q + cs), [1, 2, 3].map(j => G[k + j] / od * dk).concat(1 - Math.exp(-od * .35)), (a, s) => op(x, y, z) && op(...[x, y, z].map((q, j) => q + (j === a ? s : 0)))); }
 // trunk: base ring (lowest 8% of the bark) gives centre and radius; up to mid-crown, where the voxels hide it
 const BP = b.attributes.position, bbb = b.boundingBox ?? (b.computeBoundingBox(), b.boundingBox), y8 = bbb.min.y + (bbb.max.y - bbb.min.y) * .08; let cx = 0, cz = 0, m = 0, r = 0;
 for (let i = 0; i < BP.count; i++) if (BP.getY(i) < y8) { cx += BP.getX(i); cz += BP.getZ(i); m++; } cx /= m || 1; cz /= m || 1; for (let i = 0; i < BP.count; i++) if (BP.getY(i) < y8) r += Math.hypot(BP.getX(i) - cx, BP.getZ(i) - cz) / m;
 const bc = b.attributes.color, tc = [.3, .27, .24].map((q, j) => q * (bc ? [bc.getX(0), bc.getY(0), bc.getZ(0)][j] : 1)).concat(1), ty = parts.length ? bb.min.y + sz.y * .55 : bbb.max.y * .9, rr = Math.max(r * .9, .03);
 if (m) box([cx - rr, bbb.min.y, cz - rr], [cx + rr, ty, cz + rr], tc, a => a === 1);
 const out = new THREE.BufferGeometry(); out.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); out.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); out.setAttribute('color', new THREE.Float32BufferAttribute(col, 4)); out.computeBoundingSphere();
 if (ok) c.set('v', out); return out;
}
