/* A crop of the 1200 x 800 picture of a camera from the meshes Render mode's tracer gets (ptGround.mjs), every pixel coloured by the ground rule on the CPU, without a graphics card: as Live draws it (index 0) and as the bake writes it at the texel of its place
   (index 1). Used by macro-tracer-look.mjs (the picture) and macro-tracer-river-check.mjs. */
import path from 'node:path';
import * as THREE from 'three';
import { world } from './aerialGround.mjs';
import { tsl, compile, input } from './tslcpu.mjs';
import { ptGround } from './ptGround.mjs';
const unit = v => { const l = Math.hypot(...v) || 1; return v.map(c => c / l); }, dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], W = 1200, H = 800;
/* cam = [eye, target (heights over the ground), focal]; crop = [x0, y0, x1, y1]; step 2: every second pixel; texel = the bake's texel in pixels of the 1500 px picture; terms = nodes of groundNodes to put out (T). Returns { G, w, M, res: Map(pixel -> { n, p, k: triangle, kind, vc, fn, z, col, nrm, T }) } */
export async function picture(cam, [x0, y0, x1, y1], { root = path.resolve(import.meta.dirname, '../..'), scene = null, step: ST = 1, terms = [], live = true, patch = [], splits, texel = 1 } = {}) {
const cw = x1 - x0, ch = y1 - y0;
const G = ptGround(...cam, { splits }), { P, N, I, B, p } = G, o = [p.x, p.y, p.z], w = await world(root, { scene, terms, photo: true, vc: true, patch, view: { tanV: B.tanV, h: H } }), eye = tsl.uniform(new THREE.Vector3(...o)), px = tsl.uniform((2 * B.tanH) / 1500), txn = input('tx', 1);
w.camP.value.set(...o);
const mk = (win, ...a) => { const m = { color: { set() {} }, sheenColor: { r: 0, g: 0, b: 0 }, sheen: 0 }; w.ground(m, win, ...a); return compile({ col: m.colorNode, nrm: a.length ? m.bakeNormalView : m.normalNode, ...Object.fromEntries(Object.entries(m.T ?? {}).map(([k, v]) => [k, v ?? tsl.float(0)])) }); /* a node only Live has is 0 in the bake */ }, runs = [[mk(false), mk(false, eye, txn, px)], [mk(true), mk({ normal: input('nw', 3) }, eye, txn, px)]];
/* the pixels */
const zb = new Float32Array(cw * ch).fill(1e9), hit = new Int32Array(cw * ch).fill(-1), bar = new Float32Array(cw * ch * 2), pr = v => { const d = v.map((c, i) => c - o[i]), z = dot(d, B.fwd); return [((dot(d, B.right) / z / B.tanH + 1) * W) / 2 - x0, ((1 - dot(d, B.up) / z / B.tanV) * H) / 2 - y0, z]; }, at = i => [P[i * 3], P[i * 3 + 1], P[i * 3 + 2]], NEAR = 0.3;
for (let k = 0; k < G.nt; k++) {
 if (k < G.nC && Math.max(...[0, 1, 2].flatMap(i => [Math.abs(P[I[k * 3 + i] * 3]), Math.abs(P[I[k * 3 + i] * 3 + 2])])) < 438) continue; /* under the window */
 let poly = [0, 1, 2].map(i => ({ v: at(I[k * 3 + i]), b: [+(i === 1), +(i === 2)] })); const dz = poly.map(q => dot(q.v.map((c, i) => c - o[i]), B.fwd));
 if (dz.every(z => z < NEAR)) continue;
 if (dz.some(z => z < NEAR)) { const r = []; for (let i = 0; i < 3; i++) { const a = poly[i], b = poly[(i + 1) % 3], za = dz[i], zc = dz[(i + 1) % 3]; if (za >= NEAR) r.push(a); if (za >= NEAR !== zc >= NEAR) { const t = (NEAR - za) / (zc - za); r.push({ v: a.v.map((c, j) => c + (b.v[j] - c) * t), b: a.b.map((c, j) => c + (b.b[j] - c) * t) }); } } poly = r; }
 for (let f = 1; f + 1 < poly.length; f++) {
  const T = [poly[0], poly[f], poly[f + 1]], q = T.map(e => pr(e.v)), X = q.map(e => e[0]), Y = q.map(e => e[1]), ar = (X[1] - X[0]) * (Y[2] - Y[0]) - (X[2] - X[0]) * (Y[1] - Y[0]); if (!ar) continue;
  for (let j = Math.max(0, Math.floor(Math.min(...Y))); j <= Math.min(ch - 1, Math.max(...Y)); j++) for (let i = Math.max(0, Math.floor(Math.min(...X))); i <= Math.min(cw - 1, Math.max(...X)); i++) {
   if (i % ST || j % ST) continue;
   const a = i + 0.5, b = j + 0.5, w1 = ((a - X[0]) * (Y[2] - Y[0]) - (X[2] - X[0]) * (b - Y[0])) / ar, w2 = ((X[1] - X[0]) * (b - Y[0]) - (a - X[0]) * (Y[1] - Y[0])) / ar, w0 = 1 - w1 - w2; if (w0 < 0 || w1 < 0 || w2 < 0) continue;
   const z = 1 / (w0 / q[0][2] + w1 / q[1][2] + w2 / q[2][2]), n = j * cw + i; if (z >= zb[n]) continue; zb[n] = z; hit[n] = k; for (let c = 0; c < 2; c++) bar[n * 2 + c] = z * (w0 / q[0][2] * T[0].b[c] + w1 / q[1][2] * T[1].b[c] + w2 / q[2][2] * T[2].b[c]);
  }
 }
}
/* the rule at every pixel, both forms */
const BN = 512, sets = [[], []], gridT = G.nC + G.gridTris; hit.forEach((k, n) => k >= 0 && sets[+(k >= G.nC && k < G.nK)].push(n));
const res = new Map(), M = (x, z) => G.S.M(x, z);
for (const f of [0, 1]) for (let s = 0; s < sets[f].length; s += BN) {
 const A = () => [0, 1, 2].map(() => new Float64Array(3 * BN)), PL = A(), PB = A(), Q = A(), C = A(), TX = [new Float64Array(3 * BN)], info = [];
 for (let i = 0; i < BN; i++) {
  const n = sets[f][Math.min(sets[f].length - 1, s + i)], k = hit[n], v = [0, 1, 2].map(m => I[k * 3 + m]), W3 = [1 - bar[n * 2] - bar[n * 2 + 1], bar[n * 2], bar[n * 2 + 1]], mix = a => [0, 1, 2].map(c => v.reduce((q, e, m) => q + W3[m] * a[e * 3 + c], 0)), pp = mix(P), nn = unit(mix(N)), e1 = [0, 1, 2].map(c => P[v[1] * 3 + c] - P[v[0] * 3 + c]), e2 = [0, 1, 2].map(c => P[v[2] * 3 + c] - P[v[0] * 3 + c]), fn = unit([e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]]), vc = mix(G.C);
  const d = Math.hypot(...pp.map((q, m) => q - o[m])), tx = d * px.value * texel, st = Math.abs(fn[1]) < 0.64, hl = Math.hypot(fn[0], fn[2]) || 1, rt = st ? [fn[2] / hl, 0, -fn[0] / hl] : [1, -fn[0] / fn[1], 0], dn = st ? [fn[1] * rt[2], fn[2] * rt[0] - fn[0] * rt[2], -fn[1] * rt[0]] : [0, -fn[2] / fn[1], 1], X = x0 + (n % cw) + 0.5, Y = y0 + ((n / cw) | 0) + 0.5;
  info.push({ n, p: pp, k, vc, fn, mesh: nn, kind: k < G.nC ? 'chunk' : k < gridT ? 'window' : k < G.nK ? 'bank' : 'tile' });
  for (let l = 0; l < 3; l++) {
   let q = pp; if (l) { const a = (2 * (X + (l === 1)) / W - 1) * B.tanH, b = (1 - 2 * (Y + (l === 2)) / H) * B.tanV, r = B.fwd.map((c, m) => c + B.right[m] * a + B.up[m] * b), t = dot(pp.map((c, m) => c - o[m]), fn) / (dot(r, fn) || 1e-6); q = r.map((c, m) => o[m] + c * t); }
   TX[0][i + l * BN] = tx; for (let m = 0; m < 3; m++) { PL[m][i + l * BN] = q[m]; PB[m][i + l * BN] = pp[m] + (l === 1 ? rt[m] * tx : l === 2 ? dn[m] * tx : 0); Q[m][i + l * BN] = nn[m]; C[m][i + l * BN] = vc[m]; }
  }
 }
 const r = [PL, PB].map((q, m) => runs[f][live ? m : 1]({ p: q, nw: Q, vc: C, tx: TX }, BN)), get = (a, i) => [0, 1, 2].map(m => (a[m] ?? a[0])[i]);
 for (let i = 0; i < Math.min(BN, sets[f].length - s); i++) res.set(info[i].n, { ...info[i], z: zb[info[i].n], col: r.map(q => get(q.col, i).map((c, m) => c * info[i].vc[m])), /* three.js multiplies the vertex colour in after the node */ nrm: r.map(q => unit(get(q.nrm, i))), T: terms.map(t => r.map(q => get(q[t], i))) });
}
return { G, w, M, res, cw, ch };
}
