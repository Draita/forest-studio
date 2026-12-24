/* node tools/graph/macro-farforest-look.mjs [outDir] [tag]: the macro forest from above, 2 x 2 km round scene (-700, 700) and (600, 300) (seed 1, mtnH 1500, erosion 0.6, treeline 1000, snowline 1150, cover 0.6, the window
   pickWindow): one dot per tree on a hill-shaded ground (2 m a pixel), and the stems per ha per class: 100 m cells by altitude under the treeline (more than 450 m, 150-450 m, under 150 m) and by slope (< 0.3, 0.3-0.55, > 0.55),
   the share of cells empty / loose (1-150 a ha) / closed (> 150), the mean of the closed ones, and the ms per chunk and the trees in all. Picture: forest_<tag>_<area>.png in outDir (default the system temp folder). */
import fs from 'fs';
import os from 'os';
import path from 'path';
import zlib from 'zlib';
import { macroGrid } from '../../src/macro/height.js';
import { sampler, pickWindow } from '../../src/macro/sample.js';
import { chunkTrees, ROW } from '../../src/macro/trees.js';
import { CHUNK } from '../../src/macro/forestCore.js';
const out = process.argv[2] || path.join(os.tmpdir(), 'macro-farforest'), tag = process.argv[3] || 'now';
fs.mkdirSync(out, { recursive: true });
const seed = 1, TL = 1000, g = macroGrid({ seed, size: 10000, mtnH: 1500, mtnScale: 1, erosion: 0.6 }), pw = pickWindow(g), L0 = sampler(g, pw).alt(0, 0), S = sampler(g, { wx: pw.wx, wz: pw.wz, L0 });
const world = { seed, cover: 0.6, treeline: TL, snowline: 1150, windDir: 0, wx: pw.wx, wz: pw.wz, fill: false };
const crc = (() => { const t = []; for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return b => { let c = 0xffffffff; for (const x of b) c = t[(c ^ x) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; }; })();
const ch = (t, d) => { const b = Buffer.concat([Buffer.from(t), d]), l = Buffer.alloc(4), c = Buffer.alloc(4); l.writeUInt32BE(d.length); c.writeUInt32BE(crc(b)); return Buffer.concat([l, b, c]); };
const png = (f, w, h, img) => { const raw = Buffer.alloc((w * 3 + 1) * h); for (let y = 0; y < h; y++) Buffer.from(img.buffer, y * w * 3, w * 3).copy(raw, y * (w * 3 + 1) + 1); const ih = Buffer.alloc(13); ih.writeUInt32BE(w, 0); ih.writeUInt32BE(h, 4); ih[8] = 8; ih[9] = 2; fs.writeFileSync(f, Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), ch('IHDR', ih), ch('IDAT', zlib.deflateSync(raw)), ch('IEND', Buffer.alloc(0))])); };
const stat = {};
for (const [name, cx, cz] of [['A', -700, 700], ['B', 600, 300]]) {
 const x0 = cx - 1000, z0 = cz - 1000, trees = [];
 let ms = 0, nch = 0;
 for (let ix = Math.floor(x0 / CHUNK); ix <= Math.floor((x0 + 2000) / CHUNK); ix++) for (let iz = Math.floor(z0 / CHUNK); iz <= Math.floor((z0 + 2000) / CHUNK); iz++) {
  const t0 = performance.now(), r = chunkTrees(world, S, ix * CHUNK, iz * CHUNK, CHUNK); ms += performance.now() - t0; nch++;
  for (let i = 0; i < r.length / ROW; i++) { const x = r[i * ROW], z = r[i * ROW + 2]; if (x >= x0 && x < x0 + 2000 && z >= z0 && z < z0 + 2000) trees.push([x, z, r[i * ROW + 6]]); }
 }
 // cells of 100 m
 const NC = 20, cnt = new Float32Array(NC * NC);
 for (const [x, z] of trees) cnt[Math.floor((z - z0) / 100) * NC + Math.floor((x - x0) / 100)]++;
 const cls = {}, add = (k, v) => { (cls[k] ??= []).push(v); };
 let empty = 0, loose = 0, closed = 0;
 for (let j = 0; j < NC; j++) for (let i = 0; i < NC; i++) {
  const x = x0 + i * 100 + 50, z = z0 + j * 100 + 50, n = cnt[j * NC + i], alt = S.alt(x, z), sl = S.slope(x, z), ha = n; // 100 m cell = 1 ha
  if (alt > TL + 40 || S.rock(x, z) > 0.5) continue; // above the forest or bare rock
  const ab = alt < TL - 450 ? 'low' : alt < TL - 150 ? 'mid' : 'tl', sb = sl < 0.3 ? 'flat' : sl < 0.55 ? 'steep' : 'wall';
  add(ab, ha); add(sb, ha); add('all', ha);
  if (ha === 0) empty++; else if (ha < 150) loose++; else closed++;
 }
 const sum = Object.entries(cls).map(([k, v]) => { const c = v.filter(a => a >= 150), so = [...v].sort((a, b) => a - b), q = f => so[Math.min(so.length - 1, Math.floor(f * so.length))]; return `${k}: ${v.length} ha, mean ${(v.reduce((a, b) => a + b, 0) / v.length).toFixed(0)} a ha, closed ${(100 * c.length / v.length).toFixed(0)} % (mean ${c.length ? (c.reduce((a, b) => a + b, 0) / c.length).toFixed(0) : '-'}), p50 ${q(0.5)} p90 ${q(0.9)} p97 ${q(0.97)} max ${so.at(-1)}`; });
 console.log(`${tag} area ${name} scene (${cx}, ${cz}): ${trees.length} trees, ${(ms / nch).toFixed(0)} ms a chunk; cells empty ${empty} / loose ${loose} / closed ${closed}`);
 for (const l of sum) console.log('   ' + l);
 stat[name] = { n: trees.length, ms: ms / nch };
 // picture: 2 m a pixel, hill shade by M, dots by shape colour
 const P = 1000, img = new Uint8Array(P * P * 3);
 for (let j = 0; j < P; j++) for (let i = 0; i < P; i++) {
  const x = x0 + i * 2, z = z0 + j * 2, e = 6, dx = (S.M(x + e, z) - S.M(x - e, z)) / (2 * e), dz = (S.M(x, z + e) - S.M(x, z - e)) / (2 * e), sh = Math.min(1, Math.max(0, 0.7 + 0.9 * (-dx * 0.6 - dz * 0.4))), a = S.alt(x, z), snow = a > 1150 ? 1 : 0.85;
  const v = Math.round(255 * (0.5 + 0.5 * sh) * snow); img.set([v, v, Math.round(v * 1.02)], (j * P + i) * 3);
 }
 for (const [x, z, sh] of trees) for (let a = 0; a < 2; a++) for (let b = 0; b < 2; b++) { const i = Math.floor((x - x0) / 2) + a, j = Math.floor((z - z0) / 2) + b; if (i >= 0 && j >= 0 && i < P && j < P) img.set(sh > 8 && sh < 12 ? [150, 150, 50] : [20, 60, 30], (j * P + i) * 3); }
 png(path.join(out, `forest_${tag}_${name}.png`), P, P, img);
}
console.log('trees', stat.A.n + stat.B.n, 'ms a chunk', ((stat.A.ms + stat.B.ms) / 2).toFixed(0));
