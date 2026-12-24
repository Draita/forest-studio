/* node tools/graph/macro-joints-look.mjs [outDir]: CPU twin of the joint and strata rule of chunks.js groundNodes on a 300 x 200 m vertical face (facing +z at x 4000..4300, y 600..800),
   before (three sets on a fixed 5 m grid, strong strata bands) left, after (kept lines with clusters, slanted sets by 700 m domain, blank zones, weak bands) right.
   Prints the share of the face with no crack within 3 m and the spacing spread (std / mean of the gaps between cracks along a vertical line). */
import fs from 'fs';
import os from 'os';
import path from 'path';
import zlib from 'zlib';
const out = process.argv[2] || path.join(os.tmpdir(), 'macro-joints');
fs.mkdirSync(out, { recursive: true });
const cl = (v, a, b) => Math.min(b, Math.max(a, v)), ss = (a, b, x) => { const t = cl((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); }, mix = (a, b, t) => a + (b - a) * t;
const jh = (a, b, c) => { const x = Math.sin(a * 12.9898 + b * 78.233 + c * 37.719) * 43758.5453; return x - Math.floor(x); };
const hs = (i, j, k, s) => jh(i + s * 0.37, j * 1.11 + k * 0.53, s);
const vn = (x, y, z, o) => { x += o; y += o * 1.3; z += o * 0.7; const i = Math.floor(x), j = Math.floor(y), k = Math.floor(z), a = x - i, b = y - j, c = z - k, f = t => t * t * (3 - 2 * t); let r = 0; for (let di = 0; di < 2; di++) for (let dj = 0; dj < 2; dj++) for (let dk = 0; dk < 2; dk++) r += hs(i + di, j + dj, k + dk, 7) * (di ? f(a) : 1 - f(a)) * (dj ? f(b) : 1 - f(b)) * (dk ? f(c) : 1 - f(c)); return r * 1.4 - 0.7; };
const nrm = v => { const l = Math.hypot(...v); return v.map(c => c / l); };
const OLD = [nrm([0.82, 0.18, 0.54]), nrm([-0.45, 0.25, 0.86]), nrm([0.12, 0.96, -0.25])];
function rule(x, y, z, after) {
 let n = OLD;
 if (after) {
  const dx = Math.floor(x / 700), dz = Math.floor(z / 700), tl = jh(dx, dz, 2.2) * 0.43 + 0.17, ps = (jh(dx, dz, 5.5) - 0.5) * 1.6, c = Math.cos(ps), s = Math.sin(ps);
  const rot = v => nrm([v[0] * c - v[2] * s, v[1], v[0] * s + v[2] * c]);
  n = [rot([Math.cos(tl) * 0.82, Math.sin(tl), Math.cos(tl) * 0.54]), rot([Math.cos(tl) * -0.45, Math.sin(tl) * -0.8, Math.cos(tl) * 0.86]), rot([0.12, 0.96, -0.25])];
 }
 const sc = [5, 5, 5 / 0.7], off = [3.3, 3.3 * 1.7, 3.3 * 2.3];
 let e = 9;
 for (let k = 0; k < 3; k++) {
  const j = (x * n[k][0] + y * n[k][1] + z * n[k][2]) / sc[k] + off[k], m = Math.floor(j + 0.5);
  if (after) { const th = mix(0.3, 0.93, ss(-0.25, 0.3, vn(x / 17, y / 17, z / 17, 4.1))); if (jh(m, 4.1, k + 1.3) < th) continue; }
  e = Math.min(e, Math.abs(j - m) * 5);
 }
 const jm = ss(-0.15, 0.3, vn(x / 2.6, y / 2.6, z / 2.6, 8.8)), jz = after ? ss(-0.12, 0.08, vn(x / 34, y / 34, z / 34, 8.8)) : 1;
 const crack = ss(0.16, 0.02, e) * jm * jz;
 // strata bands (horizontal, a ledge every ~37 m of phase ... as chunks.js bShade): amplitude before 0.5 / 0.3, after 0.1 / 0.06
 const bf = ((y + x * 0.16 + vn(x / 120, y / 120, z / 120, 4.7) * 4) / 13) % 1, bf2 = bf < 0 ? bf + 1 : bf, bm2 = ss(-0.25, 0.25, vn(x / 17, y / 17, z / 17, 2.2));
 const band = (ss(0.3, 0, bf2) * (after ? 0.1 : 0.5) - ss(0.88, 1, bf2) * (after ? 0.06 : 0.3)) * bm2;
 const base = after ? 0.185 : 0.15, ph = 0.9 + 0.2 * vn(x / 3.1, y / 3.1, z / 3.1, 1.1);
 return [Math.max(0, base * ph * (1 - band) * (1 - crack * 0.5)), crack];
}
const W = 300, H = 200, PX = 3, X0 = 4000, Y0 = 600, Z0 = 100;
const w = W * PX, h = H * PX, raw = Buffer.alloc((w * 2 * 3 + 1) * h);
const stats = [];
for (const after of [false, true]) {
 let blank = 0, nn = 0;
 for (let j = 0; j < h; j++) { if (!after) raw[j * (w * 6 + 1)] = 0; for (let i = 0; i < w; i++) {
  const [v, c] = rule(X0 + i / PX, Y0 + (h - 1 - j) / PX, Z0, after), g = Math.round(255 * Math.pow(cl(v * 3.2, 0, 1), 1 / 2.2)), o = j * (w * 6 + 1) + 1 + ((after ? w : 0) + i) * 3;
  raw[o] = g; raw[o + 1] = g; raw[o + 2] = g; } }
 // blank share: 10 m cells with no crack > 0.3 anywhere
 for (let cj = 0; cj < H / 10; cj++) for (let ci = 0; ci < W / 10; ci++) { let any = 0; for (let a = 0; a < 10; a += 1) for (let b = 0; b < 10; b += 1) if (rule(X0 + ci * 10 + a, Y0 + cj * 10 + b, Z0, after)[1] > 0.3) any = 1; blank += 1 - any; nn++; }
 // gaps along a vertical line
 const gaps = []; let last = null; const hit = [];
 for (let col = 0; col < 6; col++) { last = null; for (let y = 0; y < H; y += 0.25) if (rule(X0 + 20 + col * 45, Y0 + y, Z0, after)[1] > 0.5) { if (last !== null && y - last > 0.6) gaps.push(y - last); last = y; } }
 const mu = gaps.reduce((a, b) => a + b, 0) / Math.max(1, gaps.length), sd = Math.sqrt(gaps.reduce((a, b) => a + (b - mu) ** 2, 0) / Math.max(1, gaps.length));
 console.log(after ? 'after ' : 'before', `blank 10 m cells ${(100 * blank / nn).toFixed(0)} %, gaps along vertical lines: n ${gaps.length}, mean ${mu.toFixed(1)} m, std/mean ${(sd / mu).toFixed(2)}`);
}
const crc = (() => { const t = []; for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return b => { let c = 0xffffffff; for (const x of b) c = t[(c ^ x) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; }; })();
const ch = (t, d) => { const b = Buffer.concat([Buffer.from(t), d]), l = Buffer.alloc(4), c = Buffer.alloc(4); l.writeUInt32BE(d.length); c.writeUInt32BE(crc(b)); return Buffer.concat([l, b, c]); };
const ih = Buffer.alloc(13); ih.writeUInt32BE(w * 2, 0); ih.writeUInt32BE(h, 4); ih[8] = 8; ih[9] = 2;
const f = path.join(out, 'joints_before_after.png');
fs.writeFileSync(f, Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), ch('IHDR', ih), ch('IDAT', zlib.deflateSync(raw)), ch('IEND', Buffer.alloc(0))]));
console.log('picture', f);
