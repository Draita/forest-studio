/* Forest pattern judged in node, no GPU: node tools/graph/macro-forest-maps.mjs <outDir> [trees module, default ../../src/macro/trees.js] [seed]
   Writes PNGs: whole-map density, a 2500 m window density and height map (0,-1200), a 600 m top-down close-up (trees as discs coloured by height), and a side elevation of the
   treeline (trees within 60 m of the downhill path from the highest tree). Prints tree counts, height statistics and the density variation at 60 m (a carpet has a low one). */
import fs from 'fs';
import zlib from 'zlib';
import path from 'path';
import { pathToFileURL } from 'url';
import { macroGrid } from '../../src/macro/height.js';
import { sampler, pickWindow } from '../../src/macro/sample.js';
const out = process.argv[2], mod = process.argv[3] ? pathToFileURL(path.resolve(process.argv[3])).href : '../../src/macro/trees.js', seed = +(process.argv[4] ?? 1234);
fs.mkdirSync(out, { recursive: true });
const { chunkTrees, ROW } = await import(mod);
const crc = (() => { const t = []; for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return b => { let c = 0xffffffff; for (const x of b) c = t[(c ^ x) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; }; })();
function png(file, w, h, rgb) {
 const raw = Buffer.alloc((w * 3 + 1) * h);
 for (let y = 0; y < h; y++) { raw[y * (w * 3 + 1)] = 0; Buffer.from(rgb.buffer, rgb.byteOffset + y * w * 3, w * 3).copy(raw, y * (w * 3 + 1) + 1); }
 const ch = (t, d) => { const b = Buffer.concat([Buffer.from(t), d]), l = Buffer.alloc(4), c = Buffer.alloc(4); l.writeUInt32BE(d.length); c.writeUInt32BE(crc(b)); return Buffer.concat([l, b, c]); };
 const ih = Buffer.alloc(13); ih.writeUInt32BE(w, 0); ih.writeUInt32BE(h, 4); ih[8] = 8; ih[9] = 2;
 fs.writeFileSync(path.join(out, file), Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), ch('IHDR', ih), ch('IDAT', zlib.deflateSync(raw)), ch('IEND', Buffer.alloc(0))]));
}
const g = macroGrid({ seed, size: 10000, mtnH: 1500, mtnScale: 1, erosion: 0.6 }), pw = pickWindow(g), L0 = sampler(g, pw).alt(0, 0), S = sampler(g, { wx: pw.wx, wz: pw.wz, L0 });
const W = { seed, cover: 0.7, treeline: 1000, snowline: 1150, windDir: 0.5 };
const CH = 312;
const trees = (x0, z0, x1, z1) => { const a = []; for (let i = Math.floor(x0 / CH); i * CH < x1; i++) for (let j = Math.floor(z0 / CH); j * CH < z1; j++) { const r = chunkTrees(W, S, i * CH, j * CH, CH); for (let k = 0; k < r.length; k += ROW) a.push([r[k], r[k + 2], r[k + 4], r[k + 5], r[k + 7], r[k + 1]]); } return a; }; // x, z, scale, shape, flags, y
const ramp = (v, a, b) => { const t = Math.min(1, Math.max(0, (v - a) / (b - a))); return [Math.round(20 + 60 * (1 - t) + 180 * t * t), Math.round(40 + 190 * t * (1 - 0.35 * t)), Math.round(30 + 40 * (1 - t))]; };
function grid(a, x0, z0, size, cell, f) { const n = Math.ceil(size / cell), c = new Float32Array(n * n), m = new Float32Array(n * n); for (const t of a) { const i = Math.floor((t[0] - x0) / cell), j = Math.floor((t[1] - z0) / cell); if (i < 0 || j < 0 || i >= n || j >= n) continue; c[j * n + i]++; m[j * n + i] += t[2]; } return { n, c, m }; }
const stats = (name, a, x0, z0, size) => {
 const k = a.map(t => t[2]).sort((p, q) => p - q), G = grid(a, x0, z0, size, 60), fo = [...G.c].filter(v => v > 0), mean = fo.reduce((p, q) => p + q, 0) / fo.length, sd = Math.sqrt(fo.reduce((p, q) => p + (q - mean) ** 2, 0) / fo.length);
 const sn = a.filter(t => t[4] & 2).length;
 console.log(`${name}: ${a.length} trees, scale p10 ${k[Math.floor(k.length * 0.1)]?.toFixed(2)} median ${k[k.length >> 1]?.toFixed(2)} p90 ${k[Math.floor(k.length * 0.9)]?.toFixed(2)}, 60 m cells with trees ${fo.length}, density CV ${(sd / mean).toFixed(2)}, snags ${sn}`);
};
// 1 whole map
let t0 = performance.now();
const all = trees(-5000, -5000, 5000, 5000);
console.log('whole map trees', all.length, ((performance.now() - t0) / 1000).toFixed(1) + ' s');
{
 const N = 250, cell = 40, G = grid(all, -5000, -5000, 10000, cell), im = new Uint8Array(N * N * 3);
 for (let i = 0; i < N * N; i++) { const v = Math.min(1, G.c[i] / 12); const c = G.c[i] ? [30 + 40 * (1 - v), 70 + 150 * v, 40] : [200, 200, 205]; im.set(c.map(Math.round), i * 3); }
 png('map_whole_density.png', N, N, im);
}
// 2 window 2500 m
const bx = -1250, bz = -2450, bs = 2500, box = all.filter(t => t[0] >= bx && t[0] < bx + bs && t[1] >= bz && t[1] < bz + bs);
stats('2500 m window', box, bx, bz, bs);
{
 const cell = 10, G = grid(box, bx, bz, bs, cell), N = G.n, im = new Uint8Array(N * N * 3), hm = new Uint8Array(N * N * 3);
 for (let i = 0; i < N * N; i++) { const v = Math.min(1, G.c[i] / 4); im.set((G.c[i] ? [30 + 30 * (1 - v), 60 + 160 * v, 40] : [210, 210, 214]).map(Math.round), i * 3); hm.set(G.c[i] ? ramp(G.m[i] / G.c[i], 0.1, 1.1) : [210, 210, 214], i * 3); }
 png('win_density.png', N, N, im); png('win_height.png', N, N, hm);
}
// 3 close-up 600 m: the densest 600 m square of the window
{
 const G = grid(box, bx, bz, bs, 100); let best = 0, bi = 0, bj = 0;
 for (let j = 0; j + 6 <= G.n; j++) for (let i = 0; i + 6 <= G.n; i++) { let s = 0; for (let q = 0; q < 6; q++) for (let p = 0; p < 6; p++) s += G.c[(j + q) * G.n + i + p]; if (s > best) (best = s, bi = i, bj = j); }
 const cx = bx + bi * 100, cz = bz + bj * 100, sub = box.filter(t => t[0] >= cx && t[0] < cx + 600 && t[1] >= cz && t[1] < cz + 600), N = 1200, im = new Uint8Array(N * N * 3).fill(225);
 console.log('close-up at', cx, cz, 'trees', sub.length);
 for (const t of sub.sort((p, q) => p[5] - q[5])) { const px = ((t[0] - cx) / 600) * N, pz = ((t[1] - cz) / 600) * N, r = Math.max(2, 14 * t[2] * 0.5 * (N / 1200)), c = t[4] & 2 ? [120, 90, 60] : ramp(t[2], 0.1, 1.1); for (let y = Math.floor(pz - r); y <= pz + r; y++) for (let x = Math.floor(px - r); x <= px + r; x++) if (x >= 0 && y >= 0 && x < N && y < N && (x - px) ** 2 + (y - pz) ** 2 <= r * r) im.set(c, (y * N + x) * 3); }
 png('closeup_600.png', N, N, im);
 stats('600 m close-up', sub, cx, cz, 600);
}
// 4 treeline elevation on a synthetic 0.3 slope (altitude 650 m at x = 0 to 1100 m at x = 1500, treeline 1000): a 300 m wide strip, side view, trees as bars of their real height
{
 const { vn } = await import('../../src/gen/forest.js');
 const Hh = (x, z) => 0.3 * x + 7 * vn(x / 70, z / 70, 4) + 3 * vn(x / 23, z / 23, 5), Sx = { ...S, M: Hh, alt: (x, z) => 650 + Hh(x, z), slope: () => 0.35, aspect: () => 1.2, water: () => 40, rock: () => 0, avalanche: () => 0, region: () => ({ density: 1, roughness: 0.5, peak: 0, disturbance: 0, kind: null }) };
 const a = []; for (let i = 0; i * CH < 1500; i++) for (let j = 0; j < 2; j++) { const r = chunkTrees(W, Sx, i * CH, j * CH, CH); for (let k = 0; k < r.length; k += ROW) if (r[k + 2] < 300) a.push([r[k], r[k + 2], r[k + 4], r[k + 5], r[k + 7], r[k + 1]]); }
 const Wd = 1500, Ht = 520, im = new Uint8Array(Wd * Ht * 3).fill(235), ay = y => Ht - 1 - Math.round((y - 600) * 0.9);
 for (let x = 0; x < Wd; x++) for (let y = ay(650 + Hh(x, 150)); y < Ht; y++) im.set([150, 140, 130], (y * Wd + x) * 3);
 for (const t of a) { const y0 = ay(650 + t[5]), hh = Math.round(t[2] * 38 * 0.9), c = t[4] & 2 ? [120, 90, 60] : [30, 90, 45]; for (let y = y0 - hh; y <= y0; y++) for (let x = Math.round(t[0]) - 1; x <= Math.round(t[0]) + 1; x++) if (x >= 0 && x < Wd && y >= 0 && y < Ht) im.set(c, (y * Wd + x) * 3); }
 for (let x = 0; x < Wd; x++) im.set([220, 40, 40], (ay(1000) * Wd + x) * 3);
 png('treeline_side.png', Wd, Ht, im);
 const bandN = (lo, hi) => a.filter(t => 650 + t[5] >= lo && 650 + t[5] < hi), m = l => l.reduce((p, q) => p + q[2], 0) / (l.length || 1);
 console.log('treeline strip (red line = 1000 m): ' + [[650, 750], [750, 850], [850, 900], [900, 950], [950, 1000], [1000, 1100]].map(([lo, hi]) => `${lo}-${hi} m: ${bandN(lo, hi).length} trees, mean scale ${m(bandN(lo, hi)).toFixed(2)}`).join('; '));
}
