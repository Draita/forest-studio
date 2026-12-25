/* node tools/graph/macro-stand-stats.mjs [pngDir]: how the macro forest's stands look in numbers (the 10 km map, seed 1, the corridor of view K and the valley: x -1500..1500, z -2800..600, conifers of the spruce species).
   Per local density class (alone: no tree within 15 m; edge: a tree-free gap of 90 degrees at 15 m; inside): trees, the form mix (stand variants 0-2 by crown base, open grown, young), height mean / p10 / p90 / cv, the crown base
   (share of the height below the live branches: the p10 of the form, treeForms.json via cb below), and the share of trees whose crown starts under a quarter of the height.
   Within 30 m: for every 30 m cell with 8+ conifers the p90 / p10 of the heights, and the trunk width spread (a trunk's width goes with its height and form: k x the form's girth, below); median over cells.
   Spacing: the nearest-neighbour mean and median, Clark-Evans R (mean NN over 0.5 / sqrt(density): 1 random, above 1 regular, below 1 clumped) and the variance / mean of the counts in 10 m quadrats (1 random, above 1 clumped, below 1 regular),
   in the same closed 240 x 240 m squares, against a random pattern and a clumped one (Thomas process) of the same number of trees. PNG (optional folder): a 300 x 60 m side view (trees as crown shapes by form) and a plan of 300 x 300 m.
   Where it comes from: trees.js chunkTrees (density p from stand strength, glades, Matern II hard core with the clumped spacing; heights hgt from the stand age and the forms in treeForms.json pick), forest.js shapes (SHAPE_OPEN, SHAPE_YOUNG, shape % 3 the stand variant). */
import fs from 'fs';
import path from 'path';
import zlib from 'zlib';
import { macroGrid } from '../../src/macro/height.js';
import { sampler, pickWindow } from '../../src/macro/sample.js';
import { chunkTrees, ROW } from '../../src/macro/trees.js';
const seed = 1, g = macroGrid({ seed, size: 10000, mtnH: 1500, mtnScale: 1, erosion: 0.6 }), pw = pickWindow(g), L0 = sampler(g, pw).alt(0, 0), S = sampler(g, { wx: pw.wx, wz: pw.wz, L0 });
const world = { seed, cover: 0.6, treeline: 1000, snowline: 1150, windDir: 0, wx: pw.wx, wz: pw.wz, fill: false, L0 };
const T = [], C = 312, X0 = -1500, X1 = 1500, Z0 = -2800, Z1 = 600, base = 26;
for (let cz = Math.floor(Z0 / C); cz * C < Z1; cz++) for (let cx = Math.floor(X0 / C); cx * C < X1; cx++) { const r = chunkTrees(world, S, cx * C, cz * C, C); for (let i = 0; i < r.length / ROW; i++) T.push({ x: r[i * ROW], z: r[i * ROW + 2], k: r[i * ROW + 4], shape: r[i * ROW + 5], sp: r[i * ROW + 6], flags: r[i * ROW + 7] }); }
const con = T.filter(t => (t.sp === 0 && !(t.flags & 1) && t.shape < 15) || t.shape === 17 || t.shape === 18);
/* the form's crown base (the p10 of the live crown over the height) and its trunk girth against the stand tree: from treeForms.json byVariant and the grown templates (tools/graph/macro-edge-look.mjs) */
const CB = { v0: 0.19, v1: process.env.OLDV1 ? 0.45 : 0.34, v2: 0.56, open: 0.09, young: 0.07 }, GIRTH = { v0: 1, v1: 1, v2: 1, open: 1.25, young: 0.8 };
const form = t => (t.shape === 17 ? 'open' : t.shape === 18 ? 'young' : 'v' + (t.shape % 3));
const CS = 8, gr = new Map(), key = (a, b) => a * 100003 + b;
for (const t of con) { const k = key(Math.floor(t.x / CS), Math.floor(t.z / CS)); (gr.get(k) ?? gr.set(k, []).get(k)).push(t); }
const near = (x, z, r, self) => { let n = 0, nn = 1e9; for (let i = Math.floor((x - r) / CS); i <= Math.floor((x + r) / CS); i++) for (let j = Math.floor((z - r) / CS); j <= Math.floor((z + r) / CS); j++) for (const t of gr.get(key(i, j)) ?? []) { if (t === self) continue; const d = Math.hypot(t.x - x, t.z - z); if (d < r) n++; nn = Math.min(nn, d); } return [n, nn]; };
const q = (a, p) => { const s = [...a].sort((x, y) => x - y); return s.length ? s[Math.floor(p * (s.length - 1))] : NaN; }, mean = a => a.reduce((x, y) => x + y, 0) / (a.length || 1);
const cls = { alone: [], edge: [], inside: [] };
for (const t of con) {
 if (t.x < X0 + 40 || t.x > X1 - 40 || t.z < Z0 + 40 || t.z > Z1 - 40) continue;
 const [n15] = near(t.x, t.z, 15, t); let c = 'inside';
 if (n15 === 0) c = 'alone';
 else for (let a = 0; a < 8; a++) { const px = t.x + Math.cos(a * 0.785) * 12, pz = t.z + Math.sin(a * 0.785) * 12; if (near(px, pz, 6, null)[0] === 0) { c = 'edge'; break; } }
 t.cls = c; cls[c].push(t);
}
const out = {};
for (const [c, a] of Object.entries(cls)) {
 const sh = {}; for (const t of a) sh[form(t)] = (sh[form(t)] ?? 0) + 1;
 const H = a.map(t => t.k * base), cb = a.map(t => CB[form(t)]);
 out[c] = { n: a.length, forms: Object.fromEntries(Object.entries(sh).sort().map(([k, v]) => [k, +(100 * v / a.length).toFixed(0)])), h: [+mean(H).toFixed(1), +q(H, 0.1).toFixed(1), +q(H, 0.9).toFixed(1), +(Math.sqrt(mean(H.map(v => (v - mean(H)) ** 2))) / mean(H)).toFixed(2)], cb: +mean(cb).toFixed(2), under25: +(100 * cb.filter(v => v < 0.25).length / a.length).toFixed(0) };
  console.log(`${c.padEnd(7)} n ${String(a.length).padStart(6)}  forms % ${JSON.stringify(out[c].forms)}  height m mean ${out[c].h[0]} p10 ${out[c].h[1]} p90 ${out[c].h[2]} cv ${out[c].h[3]}  crown base mean ${out[c].cb}  crown from under 25 % of the height: ${out[c].under25} %`);
}
/* within 30 m: height spread and girth spread per cell */
{ const cells = new Map(); for (const t of con) { const k = key(Math.floor(t.x / 30), Math.floor(t.z / 30)); (cells.get(k) ?? cells.set(k, []).get(k)).push(t); }
 const r = [], w = [], yo = []; for (const a of cells.values()) if (a.length >= 8) { const H = a.map(t => t.k * base), Wd = a.map(t => t.k * GIRTH[form(t)]); r.push(q(H, 0.9) / q(H, 0.1)); w.push(q(Wd, 0.9) / q(Wd, 0.1)); yo.push(a.filter(t => t.shape === 18).length / a.length); }
 console.log(`within 30 m (${r.length} cells with 8+ trees): height p90 / p10 median ${q(r, 0.5).toFixed(2)} (p10 ${q(r, 0.1).toFixed(2)}, p90 ${q(r, 0.9).toFixed(2)}), trunk width p90 / p10 median ${q(w, 0.5).toFixed(2)}, young share median ${(100 * q(yo, 0.5)).toFixed(0)} %`); out.cell = { h: +q(r, 0.5).toFixed(2), w: +q(w, 0.5).toFixed(2), young: +q(yo, 0.5).toFixed(3) }; }
/* spacing in closed 240 m squares: those with the most trees */
const SQ = 240, sq = new Map(); for (const t of con) { const k = key(Math.floor(t.x / SQ), Math.floor(t.z / SQ)); (sq.get(k) ?? sq.set(k, []).get(k)).push(t); }
const dense = [...sq.values()].filter(a => a.length > 900).sort((a, b) => b.length - a.length).slice(0, 12);
const rng = (() => { let s = 12345; return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296); })();
const stat = (P, x0, z0) => { // P [[x, z]] in the square: NN, Clark-Evans R, VMR on 10 m quadrats
 const gq = new Map(), K = (a, b) => a * 1000 + b; for (const [x, z] of P) { const k = K(Math.floor(x / 4), Math.floor(z / 4)); (gq.get(k) ?? gq.set(k, []).get(k)).push([x, z]); }
 const nn = P.map(([x, z]) => { let m = 1e9; for (let i = Math.floor(x / 4) - 2; i <= Math.floor(x / 4) + 2; i++) for (let j = Math.floor(z / 4) - 2; j <= Math.floor(z / 4) + 2; j++) for (const [a, b] of gq.get(K(i, j)) ?? []) { const d = Math.hypot(a - x, b - z); if (d > 0) m = Math.min(m, d); } return m; }).filter(v => v < 1e8);
 const lam = P.length / (SQ * SQ), cnt = new Float32Array(24 * 24); for (const [x, z] of P) cnt[Math.min(23, Math.floor(z / 10)) * 24 + Math.min(23, Math.floor(x / 10))]++;
 const m = mean(cnt), v = mean([...cnt].map(c => (c - m) ** 2));
 return { nn: mean(nn), med: q(nn, 0.5), R: mean(nn) / (0.5 / Math.sqrt(lam)), vmr: v / m };
};
const res = { real: [], poisson: [], thomas: [] };
for (const a of dense) {
 const x0 = Math.floor(a[0].x / SQ) * SQ, z0 = Math.floor(a[0].z / SQ) * SQ, P = a.map(t => [t.x - x0, t.z - z0]), n = P.length;
 res.real.push(stat(P, 0, 0));
 res.poisson.push(stat(Array.from({ length: n }, () => [rng() * SQ, rng() * SQ]), 0, 0));
 const par = Math.round(n / 14), cen = Array.from({ length: par }, () => [rng() * SQ, rng() * SQ]), pts = []; // Thomas: 14 trees round a parent, sigma 5 m
 while (pts.length < n) { const [cx, cz] = cen[Math.floor(rng() * par)], r = Math.sqrt(-2 * Math.log(rng() + 1e-9)) * 5, a2 = rng() * 6.2832, x = cx + r * Math.cos(a2), z = cz + r * Math.sin(a2); if (x >= 0 && x < SQ && z >= 0 && z < SQ) pts.push([x, z]); }
 res.thomas.push(stat(pts, 0, 0));
}
for (const [k, a] of Object.entries(res)) console.log(`spacing ${k.padEnd(8)} NN mean ${mean(a.map(s => s.nn)).toFixed(2)} m median ${mean(a.map(s => s.med)).toFixed(2)}  Clark-Evans R ${mean(a.map(s => s.R)).toFixed(2)}  quadrat variance / mean ${mean(a.map(s => s.vmr)).toFixed(2)}  (${a.length} squares)`);
out.spacing = Object.fromEntries(Object.entries(res).map(([k, a]) => [k, { R: +mean(a.map(s => s.R)).toFixed(2), vmr: +mean(a.map(s => s.vmr)).toFixed(2), nn: +mean(a.map(s => s.nn)).toFixed(2) }]));
const tot = con.length, young = con.filter(t => t.shape === 18).length, open = con.filter(t => t.shape === 17).length, dead = T.filter(t => t.shape === 15 || t.shape === 16).length;
console.log(`all conifers ${tot}: young ${(100 * young / tot).toFixed(1)} %, open grown ${(100 * open / tot).toFixed(1)} %, snags ${dead} (${(100 * dead / (tot + dead)).toFixed(1)} %)`);
out.all = { n: tot, young: +(100 * young / tot).toFixed(1), open: +(100 * open / tot).toFixed(1), snags: dead };
if (process.env.JSON) fs.writeFileSync(process.env.JSON, JSON.stringify(out));
if (process.argv[2]) {
 const dir = process.argv[2], tag = process.env.TAG || 'now'; fs.mkdirSync(dir, { recursive: true });
 const crc = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return b => { let c = ~0; for (const v of b) c = t[(c ^ v) & 255] ^ (c >>> 8); return ~c >>> 0; }; })();
 const chunk = (t, d) => { const b = Buffer.alloc(12 + d.length); b.writeUInt32BE(d.length, 0); b.write(t, 4); d.copy(b, 8); b.writeUInt32BE(crc(b.subarray(4, 8 + d.length)), 8 + d.length); return b; };
 const png = (file, W, H, px) => { const raw = Buffer.alloc((W * 3 + 1) * H); for (let y = 0; y < H; y++) px.copy(raw, y * (W * 3 + 1) + 1, y * W * 3, (y + 1) * W * 3); const ih = Buffer.alloc(13); ih.writeUInt32BE(W, 0); ih.writeUInt32BE(H, 4); ih[8] = 8; ih[9] = 2; fs.writeFileSync(file, Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ih), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))])); };
 /* the stand with the most trees: a 300 x 300 m plan (2 px a metre) and a side view of a 300 x 40 m strip (3 px a metre, nearest trees in front) */
 const sq0 = dense[0], px0 = Math.floor(sq0[0].x / SQ) * SQ, pz0 = Math.floor(sq0[0].z / SQ) * SQ, trees = con.filter(t => t.x >= px0 && t.x < px0 + SQ && t.z >= pz0 && t.z < pz0 + SQ);
 const COL = { v0: [30, 90, 40], v1: [20, 70, 45], v2: [15, 55, 50], open: [60, 130, 50], young: [140, 190, 70] };
 { const W = SQ * 3, H = SQ * 3, px = Buffer.alloc(W * H * 3, 235); for (const t of trees) { const f = form(t), c = COL[f], r = Math.max(2, Math.round(t.k * base * (f === 'young' ? 0.14 : f === 'open' ? 0.16 : 0.1) * 1.5)); for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) if (dx * dx + dy * dy <= r * r) { const x = Math.round((t.x - px0) * 3) + dx, y = Math.round((t.z - pz0) * 3) + dy; if (x >= 0 && y >= 0 && x < W && y < H) px.set(c, (y * W + x) * 3); } } png(path.join(dir, `stand_plan_${tag}.png`), W, H, px); }
 { const SW = 240, SD = 40, W = SW * 4, H = 38 * 4 + 8, px = Buffer.alloc(W * H * 3, 225), strip = trees.filter(t => t.z >= pz0 + 100 && t.z < pz0 + 100 + SD).sort((a, b) => b.z - a.z);
  for (const t of strip) { const f = form(t), Ht = t.k * base, b = CB[f], cx = Math.round((t.x - px0) * 4), tw = Math.max(1, Math.round(0.011 * Ht * GIRTH[f] * 4 * 1.5)), tone = 0.8 + 0.2 * (1 - (t.z - pz0 - 100) / SD), c = COL[f].map(v => v * tone), cw = Math.round(Ht * (f === 'open' ? 0.17 : f === 'young' ? 0.2 : 0.11) * 4), y0 = H - 4;
   for (let y = 0; y < Ht * 4; y++) { const hh = y / (Ht * 4), w = hh < b ? tw : Math.max(tw, Math.round(cw * (1 - hh) ** 0.7 * Math.min(1, (hh - b) * 6 + 0.3))), col = hh < b ? [80, 65, 55] : c; for (let x = -w; x <= w; x++) { const xx = cx + x, yy = y0 - y; if (xx >= 0 && xx < W && yy >= 0 && yy < H) px.set(col, (yy * W + xx) * 3); } } }
  png(path.join(dir, `stand_side_${tag}.png`), W, H, px); }

 /* perspective view from camera K (60 m up at the origin, looking at (-67, 240, -2275), 35 mm on a 36 mm wide frame, 1200 x 800): every conifer a simple outline (trunk to the crown base, crown a pointed shape of its width), far to near, haze with distance */
 { const W = 1200, H = 800, f = 600 / (18 / 35), o = [0, S.M(0, 0) + 60, 0], t = [-67, 240, -2275];
  const un = v => { const l = Math.hypot(...v); return v.map(c => c / l); }, fw = un([t[0] - o[0], t[1] - o[1], t[2] - o[2]]), rt = un([-fw[2], 0, fw[0]]), up = [rt[1] * fw[2] - rt[2] * fw[1], rt[2] * fw[0] - rt[0] * fw[2], rt[0] * fw[1] - rt[1] * fw[0]];
  const img = Buffer.alloc(W * H * 3); for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) img.set(y < H * 0.4 ? [200, 205, 212] : [236, 240, 244], (y * W + x) * 3);
  const pr = (p, h) => { const d = [p[0] - o[0], p[1] + h - o[1], p[2] - o[2]], z = d[0] * fw[0] + d[1] * fw[1] + d[2] * fw[2]; return z < 3 ? null : [W / 2 + (f * (d[0] * rt[0] + d[1] * rt[1] + d[2] * rt[2])) / z, H / 2 - (f * (d[0] * up[0] + d[1] * up[1] + d[2] * up[2])) / z, z]; };
  const vis = []; for (const tr of con) { const p = [tr.x, S.M(tr.x, tr.z), tr.z], b = pr(p, 0); if (!b || b[2] > 1800) continue; vis.push({ tr, p, z: b[2] }); }
  vis.sort((a, b) => b.z - a.z);
  const span = (y, x0, x1, c) => { if (y < 0 || y >= H) return; x0 = Math.max(0, Math.round(x0)); x1 = Math.min(W - 1, Math.round(x1)); for (let x = x0; x <= x1; x++) img.set(c, (y * W + x) * 3); };
  for (const { tr, p, z } of vis) {
   const f0 = form(tr), Ht = tr.k * base, cb = CB[f0], cw = Ht * (f0 === 'open' ? 0.17 : f0 === 'young' ? 0.2 : f0 === 'v1' ? 0.15 : 0.11), gt = GIRTH[f0] * 0.011 * Ht * 1.5;
   const hz = Math.min(1, z / 1800) ** 0.7, mix = (c, tone) => c.map((v, i) => Math.round(v * tone * (1 - hz * 0.8) + [215, 222, 230][i] * hz * 0.8));
   const a = pr(p, 0), tp = pr(p, Ht); if (!a || !tp) continue;
   const pxm = f / z, tone = 0.85 + 0.15 * Math.sin(tr.x * 12.9 + tr.z * 7.1);
   for (let y = Math.round(tp[1]); y <= Math.round(a[1]); y++) { const hh = (a[1] - y) / Math.max(1, a[1] - tp[1]), w = hh < cb ? gt * pxm : Math.max(gt * pxm, cw * pxm * ((1 - hh) / (1 - cb)) ** 0.8 * Math.min(1, (hh - cb) * 8 + 0.35)); span(y, a[0] - w, a[0] + w, mix(hh < cb ? [85, 70, 60] : COL[f0], tone)); }
  }
  png(path.join(dir, `view_k_${tag}.png`), W, H, img); }
 console.log('written', dir);
}
