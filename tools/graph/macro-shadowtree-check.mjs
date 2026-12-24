/* node tools/graph/macro-shadowtree-check.mjs: the light shadow casters of the grown conifers (src/macro/shadowTree.js) against the full trees, for the five templates of the 10 km forest (gen/treeForms.json) at sun heights of 10, 25 and
   45 degrees, four sides each. Both are drawn along the light by a rasteriser of this file, on the texels of the sun's shadow map (120 m over 4096) and read through its filter (radius 3 texels), as the renderer reads it.
   Area: the caster's shadow area against the full tree's. Overlap: the share of the full tree's shadow that the caster's covers too. IoU: common over joined area; its ceiling is far below 1: the full tree moved by half a texel is printed
   beside it, and the coarsest LOD that cast before.
   Self-shadow: the light (0..1, read through the filter) at points of the full tree's surface: the first surface the sun meets, up to 1 m behind it, deeper. The mean must stay the full tree's; behind the ~: the rms difference point by
   point, which is the speckle. The caster stands OFFSET m away from the sun, as forest.js puts it.
   firAlpha.bin: the alpha of the needle atlas (assets/textures/fir_twigs_1k.webp laid out as gen/trees.js needleTex does) at mip 3 (public domain, Poly Haven), 4 cells, 256 x 128 bytes, bottom row first. The dusted half is taken as the clean one. Made by tools/graph/firAlpha.py (python, PIL): rerun it when the webp or coverTex changes. */
import { register } from 'node:module';
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import path from 'node:path';
const ctx = () => new Proxy(function () {}, { get: (t, k) => (k === 'createLinearGradient' || k === 'createRadialGradient' ? () => ({ addColorStop() {} }) : k === 'getImageData' ? (x, y, w, h) => ({ data: new Uint8ClampedArray(w * h * 4) }) : ctx()), set: () => true, apply: () => ctx() });
const el = () => { const L = {}; return { getContext: ctx, style: {}, width: 0, height: 0, addEventListener: (k, f) => (L[k] = f), removeEventListener() {}, set src(v) { setTimeout(() => L.error?.(new Error('no images'))) } }; };
globalThis.document = { createElement: el, createElementNS: el }; globalThis.location = { protocol: 'http:' }; globalThis.window = globalThis;
register('./legacyHook.mjs', import.meta.url);
const { loadNodes, rootDir } = await import('./loadNodes.mjs');
await loadNodes();
const imp = p => import(pathToFileURL(path.join(rootDir, p)).href), { MeshoptSimplifier } = await import('three/addons/libs/meshopt_simplifier.module.js');
await MeshoptSimplifier.ready;
const { shadowTree, OFFSET, MAX_TRI, cutAt } = await imp('src/macro/shadowTree.js'), { groupVariant } = await imp('src/graph/sinks/groupGeo.js'), { noFoot, woodLOD, cardLOD, lodGeo, LODK } = await imp('src/gen/lod.js'), F = (await import('../../src/gen/treeForms.json', { with: { type: 'json' } })).default;
let bad = 0; const ok = (c, m) => { console.log((c ? 'ok   ' : 'FAIL ') + m); if (!c) bad++; };
const CUT = 0.35, PX = 120 / 4096, RAD = Math.PI / 180, pc = v => (v * 100).toFixed(1);
/* the atlas' mips from level 3, both halves; each level keeps the share of texels that pass the cut (lib/tex.js coverTex) */
const alpha = (() => {
 const raw = readFileSync(new URL('./firAlpha.bin', import.meta.url)); let w = 512, h = 128, d = new Uint8Array(w * h); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) d[y * w + x] = raw[y * 256 + (x % 256)];
 const c0 = d.filter(v => v > CUT * 255).length / d.length, out = [{ d, w, h, l: 3 }];
 while (out.length < 6) { const W = w >> 1, H = h >> 1, b = new Float32Array(W * H); for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) b[y * W + x] = (d[2 * y * w + 2 * x] + d[2 * y * w + 2 * x + 1] + d[(2 * y + 1) * w + 2 * x] + d[(2 * y + 1) * w + 2 * x + 1]) / 4; { const lv = out.length + 3; for (let i = 0; i < b.length; i++) { const x = (i % W) * 12.9898 + Math.floor(i / W) * 78.233 + lv * 37.719, n = Math.sin(x) * 43758.5453; b[i] *= 1 + 0.7 * (2 * (n - Math.floor(n)) - 1); } } /* ragged mips, as coverTex(.., .7) */ let lo = 1, hi = 16; for (let i = 0; i < 14; i++) { const m = (lo + hi) / 2; b.filter(v => v * m > CUT * 255).length / b.length < c0 ? (lo = m) : (hi = m); } d = Uint8Array.from(b, v => Math.min(255, v * hi)); w = W; h = H; out.push({ d, w, h, l: out.length + 3 }); }
 return out;
})();
const host = { needleTex: () => ({}), frostTex: () => ({}), twigTex: () => ({ map: {} }) };
const tree = v => { const f = v < 3 ? { gp: { ...F.stand.gp, silhouette: { ...F.stand.gp.silhouette, ...F.stand.byVariant[v].silhouette } } } : v === 3 ? F.open : F.young; return groupVariant({ preset: 'Pine Large', snow: 0.5, twigs: 1, branches: 1, leaves: true, scale: 1, gp: f.gp }, 8 + 17 * v, f.height || 0, null, host); };
const part = (g, U, W) => ({ P: g.attributes.position.array, I: g.index?.array ?? Uint32Array.from({ length: g.attributes.position.count }, (_, i) => i), U: U ? g.attributes.uv.array : null, W, cut: CUT });
const partsOf = q => [part(q.b, 0, q.b.userData.wl), part(q.l, 1), q.s && part(q.s), q.co && part(q.co)].filter(Boolean);
/* the view along the light: right, up, towards the sun */
const viewOf = (e, a, R, top) => { const ce = Math.cos(e), se = Math.sin(e), ca = Math.cos(a), sa = Math.sin(a); return { r: [-sa, 0, ca], u: [-ca * se, ce, -sa * se], d: [ca * ce, se, sa * ce], x0: -R, y0: -R * se - 1, W: Math.ceil((2 * R) / PX), H: Math.ceil((top * ce + 2 * R * se + 2) / PX) }; };
const at = (m, u, v) => { const x = u * m.w - 0.5, y = v * m.h - 0.5, i = Math.floor(x), j = Math.floor(y), f = x - i, g = y - j, X = q => ((q % m.w) + m.w) % m.w, Y = q => Math.max(0, Math.min(m.h - 1, q)) * m.w; return ((m.d[Y(j) + X(i)] * (1 - f) + m.d[Y(j) + X(i + 1)] * f) * (1 - g) + (m.d[Y(j + 1) + X(i)] * (1 - f) + m.d[Y(j + 1) + X(i + 1)] * f) * g) / 255; };
/* Z: per texel how far towards the sun the first surface lies (-1e9: none); hits: every surface point met, for the self-shadow test */
function draw(parts, V, mips, hits, dx = 0) {
 const Z = new Float32Array(V.W * V.H).fill(-1e9), dot = (P, i, q) => P[i] * q[0] + P[i + 1] * q[1] + P[i + 2] * q[2];
 for (const { P, I, U, cut } of parts) for (let t = 0; t < I.length; t += 3) {
  const q = [0, 1, 2].map(j => { const i = I[t + j] * 3; return [(dot(P, i, V.r) - V.x0) / PX + dx, (dot(P, i, V.u) - V.y0) / PX + dx, dot(P, i, V.d)]; }), [a, b, c] = q, A = (b[0] - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (b[1] - a[1]); if (Math.abs(A) < 1e-6) continue;
  let m = null; const T = U && [0, 1, 2].map(j => [U[I[t + j] * 2], U[I[t + j] * 2 + 1]]);
  if (T) { const s = mips[0].w * 2 ** mips[0].l, h = mips[0].h * 2 ** mips[0].l, gx = [0, 1].map(k => ((T[1][k] - T[0][k]) * (c[1] - a[1]) - (T[2][k] - T[0][k]) * (b[1] - a[1])) / A), gy = [0, 1].map(k => ((T[2][k] - T[0][k]) * (b[0] - a[0]) - (T[1][k] - T[0][k]) * (c[0] - a[0])) / A), l1 = Math.hypot(gx[0] * s, gx[1] * h), l2 = Math.hypot(gy[0] * s, gy[1] * h), l = Math.round(Math.log2(Math.max(1, Math.min(l1, l2), Math.max(l1, l2) / 8))); m = mips[Math.max(0, Math.min(mips.length - 1, l - mips[0].l))]; }
  const x1 = Math.min(V.W - 1, Math.floor(Math.max(a[0], b[0], c[0]) - 0.5)), y1 = Math.min(V.H - 1, Math.floor(Math.max(a[1], b[1], c[1]) - 0.5));
  for (let y = Math.max(0, Math.ceil(Math.min(a[1], b[1], c[1]) - 0.5)); y <= y1; y++) for (let x = Math.max(0, Math.ceil(Math.min(a[0], b[0], c[0]) - 0.5)); x <= x1; x++) {
   const w1 = ((x + 0.5 - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (y + 0.5 - a[1])) / A, w2 = ((b[0] - a[0]) * (y + 0.5 - a[1]) - (x + 0.5 - a[0]) * (b[1] - a[1])) / A, w0 = 1 - w1 - w2; if (w0 < 0 || w1 < 0 || w2 < 0) continue;
   if (T && at(m, w0 * T[0][0] + w1 * T[1][0] + w2 * T[2][0], w0 * T[0][1] + w1 * T[1][1] + w2 * T[2][1]) < cut) continue;
   const o = y * V.W + x, z = w0 * a[2] + w1 * b[2] + w2 * c[2]; if (z > Z[o]) Z[o] = z; if (hits && (o * 31 + t) % 7 === 0) hits.push(o, z);
  }
 }
 return Z;
}
const DISC = []; for (let y = -3; y <= 3; y++) for (let x = -3; x <= 3; x++) if (x * x + y * y <= 10) DISC.push([x, y]);
const soft = (Z, V) => { const o = new Float32Array(Z.length); for (let y = 3; y < V.H - 3; y++) for (let x = 3; x < V.W - 3; x++) { let n = 0; for (const [i, j] of DISC) n += Z[(y + j) * V.W + x + i] > -1e8; o[y * V.W + x] = n / DISC.length; } return o; };
const light = (hits, Z, M, off, V) => {
 const q = [[0, 0, 0], [0, 0, 0], [0, 0, 0]], L = (o, z, D, f) => { let n = 0; for (const [i, j] of DISC) n += !(D[o + j * V.W + i] - f > z + 0.06); return n / DISC.length; };
 for (let i = 0; i < hits.length; i += 14) { const o = hits[i], z = hits[i + 1], d = Z[o] - z, k = d < 0.06 ? 0 : d < 1 ? 1 : 2, l = L(o, z, M, off), r = L(o, z, Z, 0); q[k][0]++; q[k][1] += l; q[k][2] += (l - r) ** 2; }
 return q.map(([n, l, e]) => ({ l: l / n, e: Math.sqrt(e / n) }));
};
const cmp = (A, B) => { let a = 0, b = 0, i = 0; for (let k = 0; k < A.length; k++) (a += A[k]), (b += B[k]), (i += Math.min(A[k], B[k])); return { area: b / a - 1, over: i / a, iou: i / (a + b - i) }; };
const NAME = ['stand, shaded edge', 'stand, inside', 'stand, deep inside', 'open grown', 'young, 9 m'], worst = { area: 0, over: 1 }; const self = { off: 0, rms: -1 };
for (let v = 0; v < 5; v++) {
 const g = tree(v), q = { b: g.b, l: g.l, s: g.s && noFoot(g.s), co: g.co }, full = partsOf(q), k = LODK[2], n3 = x => x.index.count, geoAt = (x, lod) => { const y = lod(x, k); return n3(y) > 6000 && n3(y) > 0.6 * n3(x) ? lodGeo(x, k, true) : y; } /* as forest.js */, low = partsOf({ b: geoAt(g.b, woodLOD), l: geoAt(g.l, cardLOD), s: q.s && geoAt(q.s, lodGeo), co: g.co && geoAt(g.co, lodGeo) }), tri = p => p.reduce((s, x) => s + x.I.length / 3, 0);
 const t0 = performance.now(), c = shadowTree({ parts: full, alpha }), ms = performance.now() - t0; let R = 0, top = 0; for (const { P } of full) for (let i = 0; i < P.length; i += 3) (R = Math.max(R, Math.hypot(P[i], P[i + 2]))), (top = Math.max(top, P[i + 1])); R += 0.5;
 const d2 = shadowTree({ parts: full, alpha }), mip = [{ d: c.tex, w: c.w, h: c.h, l: 0 }], cast = [{ P: c.pos, I: c.idx, U: c.uv, cut: 0 }];
 console.log(`${NAME[v]}: full tree ${tri(full)} triangles, coarsest LOD ${tri(low)}, caster ${c.tri}, ${c.w} x ${c.h} bytes, cuts ${c.cuts.map(x => x.toFixed(2)).join('/')}, ${ms.toFixed(0)} ms in the worker`);
 ok(c.tri <= MAX_TRI && c.idx.every(i => i < c.pos.length / 3) && c.uv.every(x => x >= 0 && x <= 1), 'at most ' + MAX_TRI + ' triangles, every index and uv in range');
 ok(d2.cuts.join() === c.cuts.join() && d2.pos.every((x, i) => x === c.pos[i]) && d2.tex.every((x, i) => x === c.tex[i]), 'the same tree gives the same caster');
 let step = 0; for (let e = 15; e < 60; e += 0.5) step = Math.max(step, Math.abs(cutAt(c.cuts, e + 0.5) - cutAt(c.cuts, e)));
 ok(step < 0.02, `the cut changes by at most 0.02 per half degree of sun height (${step.toFixed(3)})`);
 for (const e of [15, 25, 40, 50, 60]) {
  const S = { area: [], over: [], iou: [], half: [], lod: [], sp: [], leak: [] };
  for (const a of [0.4, 1.7, 3.3, 5.1]) {
   const V = viewOf(e * RAD, a, R, top), hits = [], Z = draw(full, V, alpha, a < 1 ? hits : null), C = draw([{ ...cast[0], cut: cutAt(c.cuts, e) }], V, mip), A = soft(Z, V), r = cmp(A, soft(C, V)); S.area.push(r.area); S.over.push(r.over); S.iou.push(r.iou);
   if (a < 1) { S.half.push(cmp(A, soft(draw(full, V, alpha, null, 0.5), V)).iou); S.lod.push(cmp(A, soft(draw(low, V, alpha), V)).iou);
    S.self = [[Z, 0], [draw(low, V, alpha), 0], [C, OFFSET]].map(([M, o]) => light(hits, Z, M, o, V)); }
  }
  const txt = q => q.map(p => p.l.toFixed(2) + '~' + p.e.toFixed(2)).join(' '), [F0, F1, F2] = S.self; self.off = Math.max(self.off, ...F0.map((p, k) => (p.l === p.l && F2[k].l === F2[k].l ? Math.max(0, Math.abs(F2[k].l - p.l) - Math.max(0, Math.abs(F1[k].l - p.l) - 0.03)) : 0)) /* a small tree's classes hold few points: what the coarsest LOD is off by, less 0.03, is not held against the caster */ /* a class with no points (a 9 m tree has no deeper one) is NaN */); self.rms = Math.max(self.rms, ...F2.map((p, k) => (p.e === p.e && F1[k].e === F1[k].e ? p.e - F1[k].e : -1)));
  const mean = x => x.reduce((s, y) => s + y, 0) / x.length; worst.area = Math.max(worst.area, ...S.area.map(Math.abs)); worst.over = Math.min(worst.over, ...S.over);
  console.log(`  sun ${e}: area ${S.area.map(x => pc(x)).join(' / ')} %, overlap ${S.over.map(x => pc(x)).join(' / ')} %, IoU ${mean(S.iou).toFixed(2)} (LOD ${S.lod[0].toFixed(2)}, full tree half a texel over ${S.half[0].toFixed(2)}); light at the first surface / to 1 m / deeper: full ${txt(S.self[0])}, LOD ${txt(S.self[1])}, caster ${txt(S.self[2])}`);
 }
}
ok(worst.area < 0.05, `shadow area within 5 % of the full tree's at every sun height (worst side ${pc(worst.area)} %)`);
ok(worst.over > 0.85, `more than 85 % of the full tree's shadow is covered (worst side ${pc(worst.over)} %)`);
ok(self.off < 0.12, `the light on the tree itself stays the full tree's (worst class mean ${self.off.toFixed(2)} off)`);
ok(self.rms < 0.08, `no more speckle than the coarsest LOD as a caster gave, by at most 0.08 (${self.rms.toFixed(2)})`);
console.log(bad ? bad + ' failures' : 'macro shadowtree ok');
process.exit(bad ? 1 : 0);
