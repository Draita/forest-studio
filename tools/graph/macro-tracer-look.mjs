/* node tools/graph/macro-tracer-look.mjs <view | scene.json> <x0,y0,x1,y1> <out.png> [root] : Render mode's ground beside Live's, without a graphics card (tracerPicture.mjs): left as Live draws it (no light terms of its own), right as the bake writes it; the same sun
   (with the mountains' shadow), sky and display curve on both. Trees, water and bounced light are missing.
   Env: TERMS=a,b more pictures of those nodes of groundNodes (left / right), STEP=2 every second pixel, IDS=1 which mesh a pixel shows (chunk grey, window blue, river bank orange, rock tile green), JSON=file the numbers, SPLITS=0 without the finer cells on steep rock (tracerCells.js). */
import fs from 'node:fs';
import zlib from 'node:zlib';
import { march, agx } from './aerialGround.mjs';
import { CAMS, NEAR_CAMS } from './ptGround.mjs';
import { picture } from './tracerPicture.mjs';
const [sf, crop, out, root] = process.argv.slice(2), scene = sf.endsWith('.json') ? JSON.parse(fs.readFileSync(sf, 'utf8')) : null, cam = scene ? [scene.cam.slice(0, 3), scene.cam.slice(3), scene.s.cam.focal] : { ...CAMS, ...NEAR_CAMS }[sf], ST = +(process.env.STEP || 1), terms = (process.env.TERMS || '').split(',').filter(Boolean);
const unit = v => { const l = Math.hypot(...v) || 1; return v.map(c => c / l); }, dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], { G, w, M, res, cw, ch } = await picture(cam, crop.split(',').map(Number), { root, scene, step: ST, terms, splits: process.env.SPLITS ? +process.env.SPLITS : undefined }), { N, I } = G, IDC = { chunk: [130, 130, 130], window: [90, 130, 220], bank: [230, 140, 50], tile: [80, 180, 90] };
/* light: the sun with the mountains' own shadow, the sky, a share thrown back by the snow around */
const srgb = v => 255 * (v <= 0.0031308 ? 12.92 * v : 1.055 * v ** (1 / 2.4) - 0.055), rowW = Math.ceil(cw / ST), rowH = Math.ceil(ch / ST), Z = Math.max(1, Math.floor(700 / rowW)), LX = rowW * Z, LY = rowH * Z, rows = 1 + terms.length + !!process.env.IDS, img = new Uint8Array((2 * LX + 6) * (LY + 6) * rows * 3).fill(140), IW = 2 * LX + 6;
const put = (row, side, n, c) => { const X = ((n % cw) / ST) * Z + side * (LX + 6), Y = (((n / cw) | 0) / ST) * Z + row * (LY + 6); for (let b = 0; b < Z; b++) for (let a = 0; a < Z; a++) for (let m = 0; m < 3; m++) img[((Y + b) * IW + X + a) * 3 + m] = Math.min(255, Math.max(0, c[m])); };
for (const [n, q] of res) {
 const lit = dot(w.sun, unit([0, 1, 2].map(m => N[I[q.k * 3] * 3 + m]))) > 0 && !march(M, q.p.map((c, m) => c + (m === 1 ? 2 : 0)), w.sun, 2500, 6) ? 1 : 0;
 q.show = [0, 1].map(s => agx(q.col[s].map(c => c * (1.9 * lit * Math.max(0, dot(q.nrm[s], w.sun)) + 0.3 * (0.6 + 0.4 * q.nrm[s][1])))).map(srgb));
 q.show.forEach((c, s) => put(0, s, n, c)); q.T.forEach((t, r) => t.forEach((c, s) => put(1 + r, s, n, c.map(v => v * 255))));
 if (process.env.IDS) put(rows - 1, 0, n, IDC[q.kind]);
}
const crcT = Array.from({ length: 256 }, (_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1; return n >>> 0; }), chunk = (t, d) => { const b = Buffer.concat([Buffer.from(t), d]), l = Buffer.alloc(4), c = Buffer.alloc(4); l.writeUInt32BE(d.length); let r = ~0 >>> 0; for (const v of b) r = crcT[(r ^ v) & 255] ^ (r >>> 8); c.writeUInt32BE(~r >>> 0); return Buffer.concat([l, b, c]); }, IH = img.length / 3 / IW, raw = Buffer.alloc((IW * 3 + 1) * IH), hd = Buffer.alloc(13);
for (let y = 0; y < IH; y++) Buffer.from(img.buffer, y * IW * 3, IW * 3).copy(raw, y * (IW * 3 + 1) + 1); hd.writeUInt32BE(IW, 0); hd.writeUInt32BE(IH, 4); hd.set([8, 2, 0, 0, 0], 8);
fs.writeFileSync(out, Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', hd), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]));
if (process.env.JSON) fs.writeFileSync(process.env.JSON, JSON.stringify([...res.values()]));
console.log(`${out}: ${res.size} pixels`);
