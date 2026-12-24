/* node tools/graph/macro-aerial-look.mjs <out.png> [x0,y0,x1,y1] [root] : the 10 km ground from the air as Live draws it at camera M ((-500, -3800), 1500 m up, looking at (-500, 0), 24 mm, 1200 x 799), without a GPU: the
   shader's own source (tslcpu.mjs, aerialGround.mjs) at the true pixel footprint, plus the impostor trees as cones with their distance fade. x0.. crops to a part of the frame, root = another checkout (a "before"). */
import fs from 'fs';
import path from 'path';
import zlib from 'zlib';
import { world, camera, heights, march, shade, splat, light } from './aerialGround.mjs';
const [out, crop, rootA] = process.argv.slice(2), root = path.resolve(rootA ?? path.join(import.meta.dirname, '../..')), SS = +(process.env.SS ?? 1), W = 1200 * SS, H = 799 * SS;
const [x0, y0, x1, y1] = (crop && crop !== '-' ? crop.split(',').map(Number) : [0, 0, 1200, 799]).map(v => v * SS);
const w = await world(root, { con: process.env.CON?.split(',').map(Number) }), M = heights(w), c = camera(w, [-500, M(-500, -3800) + 1500, -3800], [-500, M(-500, 0), 0], 24, W, H), cw = x1 - x0, ch = y1 - y0, px = [], at = new Int32Array(cw * ch).fill(-1), dep = new Float32Array(cw * ch).fill(1e9), t0 = performance.now();
for (let j = 0; j < ch; j++) for (let i = 0; i < cw; i++) { const x = x0 + i + 0.5, y = y0 + j + 0.5, d = c.ray(x, y), t = march(M, c.o, d); if (!t) continue; at[j * cw + i] = px.length; dep[j * cw + i] = t; px.push([t, d, c.ray(x + 1, y), c.ray(x, y + 1)]); }
const t1 = performance.now(), R = shade(w, c, M, px), img = new Float32Array(cw * ch * 3);
for (let k = 0; k < cw * ch; k++) { const p = at[k]; for (let q = 0; q < 3; q++) img[k * 3 + q] = p < 0 ? 0.6 : R[p * 8 + q] * light(w, [R[p * 8 + 3], R[p * 8 + 4], R[p * 8 + 5]]); }
if (!process.env.NOTREES) { const n = splat(w, c, M, { x0, y0, cw, ch, img, dep }); console.log(n + ' impostors in the crop'); }
if (process.env.DUMP) fs.writeFileSync(process.env.DUMP, Buffer.from(img.buffer));
const crc = (() => { const t = []; for (let n = 0; n < 256; n++) { let v = n; for (let k = 0; k < 8; k++) v = v & 1 ? 0xedb88320 ^ (v >>> 1) : v >>> 1; t[n] = v >>> 0; } return b => { let v = 0xffffffff; for (const x of b) v = t[(v ^ x) & 255] ^ (v >>> 8); return (v ^ 0xffffffff) >>> 0; }; })();
const part = (t, d) => { const b = Buffer.concat([Buffer.from(t), d]), l = Buffer.alloc(4), v = Buffer.alloc(4); l.writeUInt32BE(d.length); v.writeUInt32BE(crc(b)); return Buffer.concat([l, b, v]); };
const pw = cw / SS, ph = ch / SS, rawB = Buffer.alloc((pw * 3 + 1) * ph);
for (let j = 0; j < ph; j++) for (let i = 0; i < pw; i++) for (let q = 0; q < 3; q++) { let v = 0; for (let b = 0; b < SS; b++) for (let a = 0; a < SS; a++) v += img[((j * SS + b) * cw + i * SS + a) * 3 + q]; v = Math.min(1, Math.max(0, v / SS / SS)); rawB[j * (pw * 3 + 1) + 1 + i * 3 + q] = Math.round(255 * (v < 0.0031308 ? 12.92 * v : 1.055 * v ** (1 / 2.4) - 0.055)); }
const ih = Buffer.alloc(13); ih.writeUInt32BE(pw, 0); ih.writeUInt32BE(ph, 4); ih[8] = 8; ih[9] = 2;
fs.mkdirSync(path.dirname(path.resolve(out)), { recursive: true }); fs.writeFileSync(out, Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), part('IHDR', ih), part('IDAT', zlib.deflateSync(rawB)), part('IEND', Buffer.alloc(0))]));
console.log(`${out}: ${px.length} ground pixels, ${w.nodes} nodes, march ${((t1 - t0) / 1000).toFixed(0)} s, all ${((performance.now() - t0) / 1000).toFixed(0)} s`);
