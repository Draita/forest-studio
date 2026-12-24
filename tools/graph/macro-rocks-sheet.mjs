/* Contact sheet of every rock variant (round scans, broken cuts, rubble) by a small software z-buffer with normal shading: node tools/graph/macro-rocks-sheet.mjs <out.png>
   Each cell shows two views (yaw 30 and 200 degrees) lit from the upper left, with the ground plane as a grey line. */
import fs from 'fs';
import zlib from 'zlib';
import { bases } from './rocks-glb.mjs';
import { makeVariants } from '../../src/macro/rockCut.js';
const out = process.argv[2] || 'rocks-sheet.png';
const V = makeVariants(bases), C = 260, cols = 4, rows = Math.ceil(V.length / cols), W = cols * C * 2, H = rows * C, img = new Uint8Array(W * H * 3).fill(232);
const L = [-0.5, 0.75, 0.45], ll = Math.hypot(...L);
function draw(g, ox, oy, yaw, scale) {
 const z = new Float32Array(C * C).fill(1e9), cy = Math.cos(yaw), sy = Math.sin(yaw), cp = Math.cos(0.45), sp = Math.sin(0.45);
 const tr = (x, y, zz) => { const x1 = x * cy + zz * sy, z1 = -x * sy + zz * cy, y2 = y * cp - z1 * sp, z2 = y * sp + z1 * cp; return [C / 2 + x1 * scale, C * 0.78 - y2 * scale, z2]; };
 for (let t = 0; t < g.I.length; t += 3) {
  const ids = [g.I[t], g.I[t + 1], g.I[t + 2]], p = ids.map(i => tr(g.P[i * 3], g.P[i * 3 + 1], g.P[i * 3 + 2])), n = ids.map(i => { const x = g.N[i * 3], y = g.N[i * 3 + 1], zz = g.N[i * 3 + 2]; return [x * cy + zz * sy, y, -x * sy + zz * cy]; });
  const mnx = Math.max(0, Math.floor(Math.min(...p.map(q => q[0])))), mxx = Math.min(C - 1, Math.ceil(Math.max(...p.map(q => q[0])))), mny = Math.max(0, Math.floor(Math.min(...p.map(q => q[1])))), mxy = Math.min(C - 1, Math.ceil(Math.max(...p.map(q => q[1]))));
  const d = (p[1][0] - p[0][0]) * (p[2][1] - p[0][1]) - (p[2][0] - p[0][0]) * (p[1][1] - p[0][1]);
  if (!d) continue;
  for (let y = mny; y <= mxy; y++) for (let x = mnx; x <= mxx; x++) {
   const w0 = ((p[1][0] - x) * (p[2][1] - y) - (p[2][0] - x) * (p[1][1] - y)) / d, w1 = ((p[2][0] - x) * (p[0][1] - y) - (p[0][0] - x) * (p[2][1] - y)) / d, w2 = 1 - w0 - w1;
   if (w0 < 0 || w1 < 0 || w2 < 0) continue;
   const zz = w0 * p[0][2] + w1 * p[1][2] + w2 * p[2][2];
   if (zz >= z[y * C + x]) continue;
   z[y * C + x] = zz;
   const nx = w0 * n[0][0] + w1 * n[1][0] + w2 * n[2][0], ny = w0 * n[0][1] + w1 * n[1][1] + w2 * n[2][1], nz = w0 * n[0][2] + w1 * n[1][2] + w2 * n[2][2], nl = Math.hypot(nx, ny, nz) || 1;
   const sh = Math.max(0, (nx * L[0] + ny * L[1] + nz * L[2]) / nl / ll), v = Math.round(60 + 175 * (0.25 + 0.75 * sh)), top = ny / nl > 0.8 ? 1 : 0, o = ((oy + y) * W + ox + x) * 3;
   img[o] = Math.min(255, v + top * 25); img[o + 1] = Math.min(255, v + top * 28); img[o + 2] = Math.min(255, v + top * 35);
  }
 }
 for (let x = 20; x < C - 20; x++) { const o = ((oy + Math.round(C * 0.78)) * W + ox + x) * 3; img[o] = img[o + 1] = img[o + 2] = 150; }
}
V.forEach((R, i) => {
 const ox = (i % cols) * C * 2, oy = Math.floor(i / cols) * C, sc = R.kind === 'rubble' ? 170 : 170;
 draw(R.lod[0], ox, oy, 0.5, sc); draw(R.lod[0], ox + C, oy, 3.5, sc);
});
const crc = (() => { const t = []; for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return b => { let c = 0xffffffff; for (const x of b) c = t[(c ^ x) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; }; })();
const raw = Buffer.alloc((W * 3 + 1) * H);
for (let y = 0; y < H; y++) Buffer.from(img.buffer, y * W * 3, W * 3).copy(raw, y * (W * 3 + 1) + 1);
const ch = (t, d) => { const b = Buffer.concat([Buffer.from(t), d]), l = Buffer.alloc(4), c = Buffer.alloc(4); l.writeUInt32BE(d.length); c.writeUInt32BE(crc(b)); return Buffer.concat([l, b, c]); };
const ih = Buffer.alloc(13); ih.writeUInt32BE(W, 0); ih.writeUInt32BE(H, 4); ih[8] = 8; ih[9] = 2;
fs.writeFileSync(out, Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), ch('IHDR', ih), ch('IDAT', zlib.deflateSync(raw)), ch('IEND', Buffer.alloc(0))]));
console.log('wrote', out, V.length, 'variants');
