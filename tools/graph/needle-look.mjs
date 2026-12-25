/*
 * needle-look - how a conifer's cards read at 10 to 60 m, on the CPU (no browser, no graphics card). The live path's cards (sinks/groupGeo.js groupVariant, shaded by lib/groupShade.js) are drawn
 * from above-the-card data only: vertex colour, uv cell of the needle atlas (needleSpray.json sprigs as a proxy mask, 45 % needle fill) and the dusted half of the atlas as white. Not the real atlas pixels.
 *   node tools/graph/needle-look.mjs [outdir] [tag]    numbers always; PNGs (tree at 10/20/40/60 m, one branch) when outdir is given
 * Numbers: card-to-card spread (RMS of a card's mean luminance against the mean of the cards within .6 m), snow clumping (share of dusted cards with a dusted neighbour / share expected by chance),
 * and the share of image contrast below 5 cm (variance of luminance after a 5 cm box blur removed, over all variance, on the tree at 20 m).
 */
const ctx = () => new Proxy(function () {}, { get: (t, k) => (k === 'createLinearGradient' || k === 'createRadialGradient' ? () => ({ addColorStop() {} }) : k === 'getImageData' ? (x, y, w, h) => ({ data: new Uint8ClampedArray(w * h * 4) }) : k === 'measureText' ? () => ({ width: 0 }) : () => {}), set: () => true, apply: () => undefined });
const el = () => { const L = {}; return { getContext: ctx, style: {}, width: 0, height: 0, addEventListener: (k, f) => (L[k] = f), removeEventListener() {}, set src(v) { setTimeout(() => L.error?.(new Error('no images')), 0); } }; };
globalThis.document = { createElement: el, createElementNS: el };
globalThis.location = { protocol: 'http:' };
globalThis.window = globalThis;
import { register } from 'node:module';
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { deflateSync } from 'node:zlib';
register('./legacyHook.mjs', import.meta.url);
const { loadNodes } = await import('./loadNodes.mjs');
await loadNodes();
const { REAL } = await import('../../src/gen/trees.js');
const { groupVariant } = await import('../../src/graph/sinks/groupGeo.js');
const SPRAY = JSON.parse(readFileSync(new URL('../../src/gen/needleSpray.json', import.meta.url)));
const out = process.argv[2], tag = process.argv[3] || 'x';
const host = { needleTex: () => ({}), frostTex: () => ({}), twigTex: () => ({ map: {} }) };
const hs = (a, b = 0) => { const n = Math.sin(a * 127.1 + b * 311.7) * 43758.5453; return n - Math.floor(n); };
/* proxy mask of the four cells: 64 x 128 binary, sprigs as pointed ovals with a comb edge, 45 % needle fill */
const MW = 64, MH = 128, MASK = SPRAY.cells.map(c => { const m = new Uint8Array(MW * MH);
 for (let j = 0; j < MH; j++) for (let i = 0; i < MW; i++) { const sx = (i + .5) / MW, v = 1 - (j + .5) / MH, u = (sx - .5) / 1.2048; let on = 0;
  for (const [, x, y, deg, L] of c.sprigs) { const a = deg * Math.PI / 180, dx = u - x, dy = v - y, al = dx * Math.cos(a) - dy * Math.sin(a), ax = dx * Math.sin(a) * -1 + dy * Math.cos(a); /* along, across */
   const t = ((dy * Math.cos(a) + dx * Math.sin(a))) / L, w = (dx * Math.cos(a) - dy * Math.sin(a)); if (t < 0 || t > 1) continue; const hw = .36 * L * Math.sin(Math.PI * Math.min(1, t * 1.15)) ** .7 * (1 + .25 * Math.sin(t * 90 + x * 50)); if (Math.abs(w) < hw && hs(i * 1.7, j * 2.3) < .62) { on = 1; break; } }
  for (let k = 1; k < c.stem.length && !on; k++) { const [x0, y0] = c.stem[k - 1], [x1, y1] = c.stem[k]; if (Math.abs(u - x0) < .006 && v >= y0 && v <= y1) on = 1; }
  m[j * MW + i] = on; }
 return m; });
const SEEDS = [11, 23, 35, 47];
const lumOf = (C, i) => .3 * C[3 * i] + .59 * C[3 * i + 1] + .11 * C[3 * i + 2];
function cardsOf(g) { const P = g.attributes.position.array, U = g.attributes.uv.array, C = g.attributes.color.array, n = g.attributes.position.count / 6, cs = [];
 for (let q = 0; q < n; q++) { let x = 0, y = 0, z = 0, l = 0; for (let e = 0; e < 6; e++) { x += P[3 * (6 * q + e)] / 6; y += P[3 * (6 * q + e) + 1] / 6; z += P[3 * (6 * q + e) + 2] / 6; l += lumOf(C, 6 * q + e) / 6; } cs.push({ q, x, y, z, l, dust: U[12 * q] >= .5 }); }
 return cs; }
function spread(cs) { const cell = .6, G = new Map(), key = (a, b, c) => a + ',' + b + ',' + c; cs.forEach(c => { const k = key(Math.floor(c.x / cell), Math.floor(c.y / cell), Math.floor(c.z / cell)); (G.get(k) ?? G.set(k, []).get(k)).push(c); });
 let s = 0, n = 0, dn = 0, dd = 0, nd = 0;
 for (const c of cs) { let m = 0, k = 0, d = 0; const [a, b, e] = [Math.floor(c.x / cell), Math.floor(c.y / cell), Math.floor(c.z / cell)];
  for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) for (let h = -1; h <= 1; h++) for (const o of G.get(key(a + i, b + j, e + h)) ?? []) if (o !== c && Math.hypot(o.x - c.x, o.y - c.y, o.z - c.z) < cell) { m += o.l; k++; d += o.dust ? 1 : 0; }
  if (k < 3) continue; m /= k; s += (c.l / m - 1) ** 2; n++; if (c.dust) { dn += d / k; dd++; } }
 const pd = cs.filter(c => c.dust).length / cs.length;
 return { spread: Math.sqrt(s / n), clump: dd ? dn / dd / pd : 0, dust: pd }; }
/* orthographic raster from +z: pixel size cm, tree box; returns luminance and coverage maps */
function raster(g, cm, ss = 2) { const P = g.attributes.position.array, U = g.attributes.uv.array, C = g.attributes.color.array, I = g.index.array, px = cm / 100 / ss; g.computeBoundingBox(); const b = g.boundingBox, W = Math.ceil((b.max.x - b.min.x) / px) + 2, H = Math.ceil((b.max.y - b.min.y) / px) + 2;
 const Z = new Float32Array(W * H).fill(-1e9), R = new Float32Array(W * H), G = new Float32Array(W * H), B = new Float32Array(W * H);
 for (let t = 0; t < I.length; t += 3) { const v = [I[t], I[t + 1], I[t + 2]], X = v.map(i => (P[3 * i] - b.min.x) / px), Y = v.map(i => (b.max.y - P[3 * i + 1]) / px), D = v.map(i => P[3 * i + 2]);
  const x0 = Math.max(0, Math.floor(Math.min(...X))), x1 = Math.min(W - 1, Math.ceil(Math.max(...X))), y0 = Math.max(0, Math.floor(Math.min(...Y))), y1 = Math.min(H - 1, Math.ceil(Math.max(...Y))), den = (Y[1] - Y[2]) * (X[0] - X[2]) + (X[2] - X[1]) * (Y[0] - Y[2]); if (Math.abs(den) < 1e-9) continue;
  const dust = U[2 * v[0]] >= .5;
  for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) { const l0 = ((Y[1] - Y[2]) * (x + .5 - X[2]) + (X[2] - X[1]) * (y + .5 - Y[2])) / den, l1 = ((Y[2] - Y[0]) * (x + .5 - X[2]) + (X[0] - X[2]) * (y + .5 - Y[2])) / den, l2 = 1 - l0 - l1; if (l0 < 0 || l1 < 0 || l2 < 0) continue;
   const z = l0 * D[0] + l1 * D[1] + l2 * D[2]; if (z <= Z[y * W + x]) continue;
   const u = ((l0 * U[2 * v[0]] + l1 * U[2 * v[1]] + l2 * U[2 * v[2]]) - (dust ? .5 : 0)) * 2, vv = l0 * U[2 * v[0] + 1] + l1 * U[2 * v[1] + 1] + l2 * U[2 * v[2] + 1], cell = Math.min(3, Math.max(0, Math.floor(u * 4 - 1e-6))), sx = u * 4 - cell;
   if (!MASK[cell][Math.min(MH - 1, Math.max(0, Math.floor((1 - vv) * MH))) * MW + Math.min(MW - 1, Math.max(0, Math.floor(sx * MW)))]) continue;
   Z[y * W + x] = z; const i = y * W + x; let r = l0 * C[3 * v[0]] + l1 * C[3 * v[1]] + l2 * C[3 * v[2]], gg = l0 * C[3 * v[0] + 1] + l1 * C[3 * v[1] + 1] + l2 * C[3 * v[2] + 1], bb = l0 * C[3 * v[0] + 2] + l1 * C[3 * v[1] + 2] + l2 * C[3 * v[2] + 2];
   if (dust && vv > .35) { const f = .5 * Math.min(1, (vv - .35) * 3); r += (.92 - r) * f; gg += (.95 - gg) * f; bb += (1 - bb) * f; }
   R[i] = r; G[i] = gg; B[i] = bb; } }
 const w = Math.floor(W / ss), h = Math.floor(H / ss), lum = new Float32Array(w * h), cov = new Float32Array(w * h), rgb = new Float32Array(w * h * 3);
 for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { let c = 0, r = 0, gg = 0, bb = 0; for (let j = 0; j < ss; j++) for (let i = 0; i < ss; i++) { const k = (y * ss + j) * W + x * ss + i; if (Z[k] > -1e8) { c++; r += R[k]; gg += G[k]; bb += B[k]; } } const o = y * w + x; cov[o] = c / ss / ss; if (c) { rgb[3 * o] = r / c; rgb[3 * o + 1] = gg / c; rgb[3 * o + 2] = bb / c; lum[o] = .3 * rgb[3 * o] + .59 * rgb[3 * o + 1] + .11 * rgb[3 * o + 2]; } }
 return { w, h, lum, cov, rgb }; }
/* share of luminance variance (covered pixels) that a box blur of `rad` cm removes: the contrast finer than the blur */
function fine(R, cm, rad = 5) { const { w, h, lum, cov } = R, k = Math.max(1, Math.round(rad / cm / 2)), bl = new Float32Array(w * h);
 for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { let s = 0, n = 0; for (let j = -k; j <= k; j++) for (let i = -k; i <= k; i++) { const xx = x + i, yy = y + j; if (xx < 0 || yy < 0 || xx >= w || yy >= h) continue; const o = yy * w + xx; if (cov[o] > .5) { s += lum[o]; n++; } } bl[y * w + x] = n ? s / n : 0; }
 let m = 0, n = 0; for (let i = 0; i < w * h; i++) if (cov[i] > .5) { m += lum[i]; n++; } m /= n; let vt = 0, vf = 0; for (let i = 0; i < w * h; i++) if (cov[i] > .5) { vt += (lum[i] - m) ** 2; vf += (lum[i] - bl[i]) ** 2; } return vf / vt; }
function png(R, file, bg = [.62, .72, .84]) { const { w, h, rgb, cov } = R, raw = Buffer.alloc((w * 3 + 1) * h); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) for (let c = 0; c < 3; c++) { const o = y * w + x, a = Math.min(1, cov[o] * 1.0), v = rgb[3 * o + c] * a + bg[c] * (1 - a); raw[y * (w * 3 + 1) + 1 + x * 3 + c] = Math.max(0, Math.min(255, Math.round(255 * Math.pow(v, 1 / 1.6)))); }
 const crc = (() => { const T = new Int32Array(256).map((_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c; }); return b => { let c = -1; for (const x of b) c = T[(c ^ x) & 255] ^ (c >>> 8); return (c ^ -1) >>> 0; }; })();
 const ch = (t, d) => { const l = Buffer.alloc(4); l.writeUInt32BE(d.length); const td = Buffer.concat([Buffer.from(t), d]), c = Buffer.alloc(4); c.writeUInt32BE(crc(td)); return Buffer.concat([l, td, c]); }, hd = Buffer.alloc(13); hd.writeUInt32BE(w, 0); hd.writeUInt32BE(h, 4); hd[8] = 8; hd[9] = 2;
 writeFileSync(file, Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), ch('IHDR', hd), ch('IDAT', deflateSync(raw)), ch('IEND', Buffer.alloc(0))])); }
const preset = 'Pine Large', rows = [];
for (const seed of SEEDS) { const v = groupVariant({ preset, snow: .5, twigs: 1.3, branches: 1, leaves: true, scale: 1 }, seed, REAL[preset], null, host); if (!v?.l) continue; const cs = cardsOf(v.l), sp = spread(cs), f20 = fine(raster(v.l, 1.55), 1.55); rows.push({ ...sp, f20, n: cs.length });
 if (out && seed === SEEDS[0]) { mkdirSync(out, { recursive: true }); for (const d of [10, 20, 40, 60]) { const cm = 2 * d * Math.tan(25 * Math.PI / 180) / 1200 * 100; png(raster(v.l, cm), `${out}/${tag}_tree_${d}m.png`); }
  /* one branch: the cards within 1.2 m of the densest card of the lower crown, at 10 m */ const P = v.l.attributes.position.array, I = v.l.index.array, c0 = cs.filter(c => c.y > 4 && c.y < 9).sort((a, b) => b.x - a.x)[0], keep = []; for (let t = 0; t < I.length; t += 12) { const q = Math.floor(I[t] / 6), c = cs[q]; if (Math.hypot(c.x - c0.x, c.y - c0.y, c.z - c0.z) < 1.6) for (let k = 0; k < 12; k++) keep.push(I[t + k]); }
  const bg = v.l.clone(); bg.setIndex(keep); for (const d of [10, 20]) png(raster(bg, 2 * d * Math.tan(25 * Math.PI / 180) / 1200 * 100 / 3, 2), `${out}/${tag}_branch_${d}m_x3.png`); } }
const mean = k => rows.reduce((a, r) => a + r[k], 0) / rows.length;
console.log(`needle-look ${tag}: cards ${Math.round(mean('n'))}  card-to-card spread ${mean('spread').toFixed(3)}  dusted ${(100 * mean('dust')).toFixed(1)} %  snow clumping ${mean('clump').toFixed(2)} (1 = chance)  fine contrast share at 20 m ${mean('f20').toFixed(3)}`);
