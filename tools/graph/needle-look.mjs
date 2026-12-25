/*
 * needle-look - how a conifer (live path groupVariant) reads at 15, 25 and 40 m on the CPU: the REAL needle atlas (tools/graph/needleReal.mjs, real canvas, no browser, no graphics card), mips and alpha cut as the app (LIVE=1: the Live band of needleCut.json as soft cover; LIT=1: a lambert term from the card normals).
 * from above-the-card data only: vertex colour, uv cell of the needle atlas (needleSpray.json sprigs as a proxy mask, 45 % needle fill) and the dusted half of the atlas as white. Not the real atlas pixels.
 *   node tools/graph/needle-look.mjs [outdir] [tag]    numbers always; PNGs (tree at 10/20/40/60 m, one branch) when outdir is given
 * Numbers: card-to-card spread (RMS of a card's mean luminance against the mean of the cards within .6 m), snow clumping (share of dusted cards with a dusted neighbour / share expected by chance),
 * and the share of image contrast below 5 cm (variance of luminance after a 5 cm box blur removed, over all variance, on the tree at 20 m).
 */
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { deflateSync } from 'node:zlib';
import { loadReal } from './needleReal.mjs';
const { frostTex, REAL, groupVariant } = await loadReal();
const NC = JSON.parse(readFileSync(new URL('../../src/live/needleCut.json', import.meta.url)));
const out = process.argv[2], tag = process.argv[3] || 'x', CUT = NC.cut ?? .35;
const host = { needleTex: () => ({}), frostTex, twigTex: () => ({ map: {} }) };
const hs = (a, b = 0) => { const n = Math.sin(a * 127.1 + b * 311.7) * 43758.5453; return n - Math.floor(n); };
const MIPS = frostTex().mipmaps;
/* the atlas as the shader reads it: trilinear over the coverage-kept mips (hand made, tex.js coverTex), the level from the pixel's uv footprint with 8x anisotropy */
const tap = (m, u, v) => { const W = m.width, H = m.height, x = u * W - .5, y = v * H - .5, i = Math.floor(x), j = Math.floor(y), fx = x - i, fy = y - j, g = (a, b, c) => m.data[(Math.min(H - 1, Math.max(0, b)) * W + Math.min(W - 1, Math.max(0, a))) * 4 + c];
 const o = [0, 0, 0, 0]; for (let c = 0; c < 4; c++) o[c] = (g(i, j, c) * (1 - fx) + g(i + 1, j, c) * fx) * (1 - fy) + (g(i, j + 1, c) * (1 - fx) + g(i + 1, j + 1, c) * fx) * fy; return o; };
const sample = (u, v, lod) => { lod = Math.min(MIPS.length - 1, Math.max(0, lod)); const l0 = Math.floor(lod), l1 = Math.min(MIPS.length - 1, l0 + 1), f = lod - l0, a = tap(MIPS[l0], u, v); if (!f) return a; const b = tap(MIPS[l1], u, v); return a.map((x, i) => x + (b[i] - x) * f); };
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
/* orthographic raster from +z at cm per pixel, one sample per pixel: real atlas, mip by uv footprint, alpha test at the app's cut */
const LIVE = process.env.LIVE ? 1 : 0;
function raster(g, cm, dist = 25) { const P = g.attributes.position.array, N = g.attributes.normal.array, U = g.attributes.uv.array, C = g.attributes.color.array, I = g.index.array, px = cm / 100, SUN = [.45, .6, .66], LIT = process.env.LIT ? 1 : 0, lam = i => LIT ? .3 + .9 * Math.max(0, N[3 * i] * SUN[0] + N[3 * i + 1] * SUN[1] + N[3 * i + 2] * SUN[2]) : 1; g.computeBoundingBox(); const b = g.boundingBox, W = Math.ceil((b.max.x - b.min.x) / px) + 2, H = Math.ceil((b.max.y - b.min.y) / px) + 2, TW = MIPS[0].width, TH = MIPS[0].height;
 const Z = new Float32Array(W * H).fill(-1e9), COV = new Float32Array(W * H), R = new Float32Array(W * H * 3);
 for (let t = 0; t < I.length; t += 3) { const v = [I[t], I[t + 1], I[t + 2]], X = v.map(i => (P[3 * i] - b.min.x) / px), Y = v.map(i => (b.max.y - P[3 * i + 1]) / px), D = v.map(i => P[3 * i + 2]);
  const den = (Y[1] - Y[2]) * (X[0] - X[2]) + (X[2] - X[1]) * (Y[0] - Y[2]); if (Math.abs(den) < 1e-9) continue;
  const uu = v.map(i => U[2 * i]), vv = v.map(i => U[2 * i + 1]), d = (a, k) => [((Y[1] - Y[2]) * a[0] + (Y[2] - Y[0]) * a[1] + (Y[0] - Y[1]) * a[2]) / den, ((X[2] - X[1]) * a[0] + (X[0] - X[2]) * a[1] + (X[1] - X[0]) * a[2]) / den],
   [dux, duy] = d(uu), [dvx, dvy] = d(vv), lx = Math.hypot(dux * TW, dvx * TH), ly = Math.hypot(duy * TW, dvy * TH), lod = Math.log2(Math.max(Math.min(lx, ly), Math.max(lx, ly) / 8, 1e-6));
  const x0 = Math.max(0, Math.floor(Math.min(...X))), x1 = Math.min(W - 1, Math.ceil(Math.max(...X))), y0 = Math.max(0, Math.floor(Math.min(...Y))), y1 = Math.min(H - 1, Math.ceil(Math.max(...Y)));
  for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) { const l0 = ((Y[1] - Y[2]) * (x + .5 - X[2]) + (X[2] - X[1]) * (y + .5 - Y[2])) / den, l1 = ((Y[2] - Y[0]) * (x + .5 - X[2]) + (X[0] - X[2]) * (y + .5 - Y[2])) / den, l2 = 1 - l0 - l1; if (l0 < 0 || l1 < 0 || l2 < 0) continue;
   const z = l0 * D[0] + l1 * D[1] + l2 * D[2]; if (z <= Z[y * W + x]) continue;
   const s = sample(l0 * uu[0] + l1 * uu[1] + l2 * uu[2], l0 * vv[0] + l1 * vv[1] + l2 * vv[2], lod + (LIVE ? NC.bias : 0)); let cv = 1; if (LIVE) { const f = Math.min(1, Math.max(0, (dist - NC.far[0]) / (NC.far[1] - NC.far[0]))), lo = NC.near[0] + (NC.near[1] - NC.near[0]) * f, hi = NC.near[2] + (NC.near[3] - NC.near[2]) * f; cv = Math.min(1, Math.max(0, (s[3] / 255 - lo) / (hi - lo))); if (cv < .02) continue; } else if (s[3] / 255 < CUT) continue;
   if (cv > .5) Z[y * W + x] = z; COV[y * W + x] = Math.max(COV[y * W + x], cv); const i = y * W + x; for (let c = 0; c < 3; c++) R[3 * i + c] = R[3 * i + c] * (1 - cv) * (COV[i] > cv ? 0 : 0) + (l0 * C[3 * v[0] + c] + l1 * C[3 * v[1] + c] + l2 * C[3 * v[2] + c]) * (l0 * lam(v[0]) + l1 * lam(v[1]) + l2 * lam(v[2])) * Math.pow(s[c] / 255, 2.2) * 5; } }
 const lum = new Float32Array(W * H), cov = new Float32Array(W * H); for (let i = 0; i < W * H; i++) if (COV[i] > 0) { cov[i] = COV[i]; lum[i] = .3 * R[3 * i] + .59 * R[3 * i + 1] + .11 * R[3 * i + 2]; }
 return { w: W, h: H, lum, cov, rgb: R }; }
/* share of luminance variance (covered pixels) that a box blur of `rad` cm removes: the contrast finer than the blur */
function fine(R, cm, rad = 5) { const { w, h, lum, cov } = R, k = Math.max(1, Math.round(rad / cm / 2)), bl = new Float32Array(w * h);
 for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { let s = 0, n = 0; for (let j = -k; j <= k; j++) for (let i = -k; i <= k; i++) { const xx = x + i, yy = y + j; if (xx < 0 || yy < 0 || xx >= w || yy >= h) continue; const o = yy * w + xx; if (cov[o] > .5) { s += lum[o]; n++; } } bl[y * w + x] = n ? s / n : 0; }
 let m = 0, n = 0; for (let i = 0; i < w * h; i++) if (cov[i] > .5) { m += lum[i]; n++; } m /= n; let vt = 0, vf = 0; for (let i = 0; i < w * h; i++) if (cov[i] > .5) { vt += (lum[i] - m) ** 2; vf += (lum[i] - bl[i]) ** 2; } return vf / vt; }
function png(R0, file, sc = 1, size = 0, bg = [.62, .72, .84]) { const { w, h, rgb, cov } = R0, X0 = size ? Math.max(0, Math.floor((w - size) / 2)) : 0, Y0 = size ? Math.max(0, Math.floor(h * .6 - size / 2)) : 0, cw = Math.min(w - X0, size || w), chh = Math.min(h - Y0, size || h), W = cw * sc, H = chh * sc, raw = Buffer.alloc((W * 3 + 1) * H);
 for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) for (let c = 0; c < 3; c++) { const o = (Y0 + (y / sc | 0)) * w + X0 + (x / sc | 0), v = rgb[3 * o + c] * cov[o] + bg[c] * (1 - cov[o]); raw[y * (W * 3 + 1) + 1 + x * 3 + c] = Math.max(0, Math.min(255, Math.round(255 * Math.pow(Math.min(1, v), 1 / 2.2)))); }
 const hd = Buffer.alloc(13); hd.writeUInt32BE(W, 0); hd.writeUInt32BE(H, 4); hd[8] = 8; hd[9] = 2;
 const crc = (() => { const T = new Int32Array(256).map((_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c; }); return b => { let c = -1; for (const x of b) c = T[(c ^ x) & 255] ^ (c >>> 8); return (c ^ -1) >>> 0; }; })();
 const ch = (t, d) => { const l = Buffer.alloc(4); l.writeUInt32BE(d.length); const td = Buffer.concat([Buffer.from(t), d]), c = Buffer.alloc(4); c.writeUInt32BE(crc(td)); return Buffer.concat([l, td, c]); };
 writeFileSync(file, Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), ch('IHDR', hd), ch('IDAT', deflateSync(raw)), ch('IEND', Buffer.alloc(0))])); }
const preset = 'Pine Medium', rows = [], cmAt = d => 2 * d * Math.tan(25 * Math.PI / 180) / 1200 * 100;
for (const seed of SEEDS) { const v = groupVariant({ preset, snow: .5, twigs: 1.3, branches: 1, leaves: true, scale: 1 }, seed, REAL[preset], null, host); if (!v?.l) continue; const cs = cardsOf(v.l), sp = spread(cs), f20 = fine(raster(v.l, cmAt(20)), cmAt(20)); rows.push({ ...sp, f20, n: cs.length });
 if (out && seed === SEEDS[0]) { mkdirSync(out, { recursive: true }); for (const d of [15, 25, 40]) { const R = raster(v.l, cmAt(d), d); png(R, `${out}/${tag}_tree_${d}m.png`, 2, 700); } } }
const mean = k => rows.reduce((a, r) => a + r[k], 0) / rows.length;
console.log(`needle-look ${tag}: cards ${Math.round(mean('n'))}  card-to-card spread ${mean('spread').toFixed(3)}  dusted ${(100 * mean('dust')).toFixed(1)} %  snow clumping ${mean('clump').toFixed(2)} (1 = chance)  fine contrast share at 20 m ${mean('f20').toFixed(3)}`);
