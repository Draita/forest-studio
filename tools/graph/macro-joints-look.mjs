/* node tools/graph/macro-joints-look.mjs [outDir]: CPU twin of the rock rule of chunks.js groundNodes (joint sets, block tones, strata, photo reads, mid scale, wet streaks, lichen, relief by a grazing light) on a
   300 x 200 m vertical face (facing +z at x 4000..4300, y 600..800), in three versions side by side: old (the rule before the joints work), cur (9424a0a), new. Two pictures at the pixel size of a 35 mm view (1920 px wide, 54 degrees)
   from 200 m (0.106 m a pixel, a 96 x 64 m cut of the face) and from 500 m (0.265 m a pixel, the whole face). The photo and the noise are hash stand-ins (mx_noise and the rock photo cannot run in node), so it judges
   the pattern, the spacing, the scale of the tone steps and the relief, not the final colour. Prints the blank share and the spacing spread of the cracks. */
import fs from 'fs';
import os from 'os';
import path from 'path';
import zlib from 'zlib';
const out = process.argv[2] || path.join(os.tmpdir(), 'macro-joints');
fs.mkdirSync(out, { recursive: true });
const cl = (v, a, b) => Math.min(b, Math.max(a, v)), ss = (a, b, x) => { const t = cl((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); }, mix = (a, b, t) => a + (b - a) * t;
const jh = (a, b, c) => { const x = Math.sin(a * 12.9898 + b * 78.233 + c * 37.719) * 43758.5453; return x - Math.floor(x); };
const hs = (i, j, k, s) => jh(i + s * 0.37, j * 1.11 + k * 0.53, s);
const vn = (x, y, z, o = 0) => { x += o; y += o * 1.3; z += o * 0.7; const i = Math.floor(x), j = Math.floor(y), k = Math.floor(z), a = x - i, b = y - j, c = z - k, f = t => t * t * (3 - 2 * t); let r = 0; for (let di = 0; di < 2; di++) for (let dj = 0; dj < 2; dj++) for (let dk = 0; dk < 2; dk++) r += hs(i + di, j + dj, k + dk, 7) * (di ? f(a) : 1 - f(a)) * (dj ? f(b) : 1 - f(b)) * (dk ? f(c) : 1 - f(c)); return (r - 0.5) * 1.5; };
const nrm = v => { const l = Math.hypot(...v); return v.map(c => c / l); };
const OLDN = [nrm([0.82, 0.18, 0.54]), nrm([-0.45, 0.25, 0.86]), nrm([0.12, 0.96, -0.25])];
const V = {
 old: { keep: false, zone: null, bandK: 1, tA: 0.1, tB: 0.12, bA: 0.3, bB: 0.4, fine: false, mid: false, wet: 0.55, base: 0.15, merged: false },
 cur: { keep: true, zone: [-0.12, 0.08], bandK: 0.2, tA: 0.05, tB: 0.06, bA: 0.15, bB: 0.2, fine: false, mid: false, wet: 0.55, base: 0.185, merged: false },
 new: { keep: true, zone: [-0.5, -0.3], bandK: 0.2, tA: 0.08, tB: 0.1, bA: 0.24, bB: 0.32, fine: true, mid: true, wet: 0.75, base: 0.185, merged: true }
};
const jth = (x, y, z, o, sc) => mix(0.15, 0.8, ss(-0.25, 0.3, vn(x / sc, y / sc, z / sc, o)));
function sets(x, y, z, v, dist) {
 let n = OLDN;
 if (v.keep) {
  const dx = Math.floor(x / 700), dz = Math.floor(z / 700), tl = jh(dx, dz, 2.2) * 0.43 + 0.17, ps = (jh(dx, dz, 5.5) - 0.5) * 1.6, c = Math.cos(ps), s = Math.sin(ps), rot = a => nrm([a[0] * c - a[2] * s, a[1], a[0] * s + a[2] * c]);
  n = [rot([Math.cos(tl) * 0.82, Math.sin(tl), Math.cos(tl) * 0.54]), rot([Math.cos(tl) * -0.45, Math.sin(tl) * -0.8, Math.cos(tl) * 0.86]), rot([0.12, 0.96, -0.25])];
 }
 const wA = [vn(x / 8, y / 8, z / 8, 2.9) * 0.5, vn(x / 8, y / 8, z / 8, 3.9) * 0.5, vn(x / 8, y / 8, z / 8, 4.9) * 0.5], wB = [vn(x / 40, y / 40, z / 40, 6.1) * 3, vn(x / 40, y / 40, z / 40, 7.1) * 3, vn(x / 40, y / 40, z / 40, 8.1) * 3];
 const coord = (s, o, w, sc3) => [0, 1, 2].map(k => ((x + w[0]) * n[k][0] + (y + w[1]) * n[k][1] + (z + w[2]) * n[k][2]) / (k === 2 ? s * (sc3 ?? 0.7) : s) + o * [1, 1.7, 2.3][k]);
 const A = coord(5, 3.3, wA), B = coord(24, 9.1, wB), C = v.fine ? coord(3.2, 1.7, wA.map(c => c * 0.6)) : null;
 return { A, B, C };
}
const near = j => j.map(u => Math.round(u));
function lines(J, th, o, v, keepFn) {
 // distance to the nearest kept line (in cells) and the block id
 let e = 9;
 for (let k = 0; k < 3; k++) { const m = Math.round(J[k]); if (v.keep && jh(m, o, [1.3, 2.4, 3.5][k]) < th) continue; e = Math.min(e, Math.abs(J[k] - m)); }
 return e;
}
function bid(J, th, o, v) {
 const ids = [];
 for (let k = 0; k < 3; k++) {
  let b = Math.floor(J[k]);
  if (!v.merged) { ids.push(b); continue; }
  const kp = n2 => (jh(n2, o, [1.3, 2.4, 3.5][k]) >= th ? 1 : 0);
  ids.push(kp(b) ? b : kp(b - 1) ? b - 1 : kp(b - 2) ? b - 2 : b - 3);
 }
 return ids;
}
const hid = (ids, o) => jh(ids[0] + o, ids[1] * 1.7, ids[2] * 2.3 + o);
function rule(x, y, z, v, dist) {
 const fd = (a, b) => 1 - ss(a, b, dist), { A, B, C } = sets(x, y, z, v, dist), thA = jth(x, y, z, 4.1, 45), thB = jth(x, y, z, 8.3, 160);
 const eA = lines(A, thA, 4.1, v) * 5, eB = lines(B, thB, 8.3, v) * 24;
 const jm = ss(-0.15, 0.3, vn(x / 2.6, y / 2.6, z / 2.6, 8.8)), jzA = v.zone ? ss(v.zone[0], v.zone[1], vn(x / 34, y / 34, z / 34, 8.8)) : 1, jzB = v.zone ? ss(v.zone[0], v.zone[1], vn(x / 95, y / 95, z / 95, 2.3)) : 1;
 const fA = fd(60, 420), fB = fd(400, 3600);
 const crackA = ss(0.16, 0.02, eA) * fA * jm * jzA, crackB = ss(1.0, 0.15, eB) * fB * jzB * ss(0, 0.4, vn(x / 15, y / 15, z / 15, 3.4));
 let crackC = 0;
 if (C) { const thC = mix(0.5, 0.95, ss(-0.25, 0.3, vn(x / 9, y / 9, z / 9, 2.9))); crackC = ss(0.1, 0.015, lines(C, thC, 2.9, v) * 3.2) * fd(40, 320) * ss(0.05, 0.35, vn(x / 1.4, y / 1.4, z / 1.4, 5.2)) * 0.6; }
 var C_ = C;
 const iA = bid(A, thA, 4.1, v), iB = bid(B, thB, 8.3, v), hA = hid(iA, 0), hB = hid(iB, 41);
 const ph = 0.2773 + 0.06 * (0.3 * vn(x / 3.1, y / 3.1, z / 3.1, 1.1) + 0.4 * vn(x / 9, y / 9, z / 9, 2.2) + 0.3 * vn(x / 31, y / 31, z / 31, 3.3)) / 0.3, phc = cl((ph - 0.277) * mix(8.5, 4.5, ss(150, 900, dist)) + 1, 0.3, 2.2);
 // strata band
 const bf = (((y + x * 0.16 + vn(x / 120, y / 120, z / 120, 4.7) * 4) / 13) % 1 + 1) % 1, bm2 = ss(-0.25, 0.25, vn(x / 17, y / 17, z / 17, 2.2));
 const band = (ss(0.3, 0, bf) * 0.5 - ss(0.88, 1, bf) * 0.3) * v.bandK * bm2 * fd(120, 1500);
 // mid scale: the photo again at 52 m, turned and offset
 const xr = x * 0.8 - z * 0.6 + 17.3, zr = x * 0.6 + z * 0.8 + 41.1, mph = 0.2773 + 0.06 * vn(xr / 52, y / 52, zr / 52, 6.6) / 0.3 + 0.03 * vn(xr / 23, y / 23, zr / 23, 1.5) / 0.3;
 const midTone = v.mid ? cl((mph - 0.2773) * 2.2 + 1, 0.8, 1.2) : 1;
 const lich = v.mid ? ss(0.5, 0.75, 0.3 + 0.7 * ss(-0.3, 0.6, vn(x / 40, y / 40, z / 40, 9.1))) * ss(0.35, 0.65, vn(x / 1.8, y / 1.8, z / 1.8, 6.2)) * fd(30, 700) * 0.5 : 0;
 const wet = ss(0.5, 0.66, vn(x / 7, y / 46, z / 7, 3.3)) * ss(0.1, 0.5, vn(x / 30, y / 90, z / 30, 9.9)) * fd(25, 2500);
 const tone = v.base * phc * (hA * v.tA + 1 - v.tA * 0.5) * (hB * v.tB + 1 - v.tB * 0.5) * (1 - crackA * 0.3) * (1 - crackB * 0.15) * (1 - crackC * 0.22) * (1 - band) * midTone * (1 + 0.22 * lich) * (1 - v.wet * wet);
 // height: photo relief + block steps + cracks (+ the mid read)
 const h = 0.25 * vn(x / 3.1, y / 3.1, z / 3.1, 3.7) * ss(900, 150, dist) + 2.5 * vn(x / 45, y / 45, z / 45, 5.1) * fd(500, 3000) + (v.mid ? 2.2 * vn(xr / 52, y / 52, zr / 52, 8.8) * fd(700, 3500) : 0)
  + (hA - 0.5) * v.bA * fA + (hB - 0.5) * v.bB * fB - 0.4 * crackA - 0.5 * crackB - 0.15 * crackC;
 return { tone, h, crack: Math.max(crackA, crackB * 0.6, crackC) };
}
function render(v, x0, y0, wm, hm, pxm, dist) {
 const w = Math.round(wm / pxm), h = Math.round(hm / pxm), T = new Float32Array(w * h), H = new Float32Array(w * h), K = new Float32Array(w * h);
 for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) { const r = rule(x0 + (i + 0.5) * pxm, y0 + (h - 1 - j + 0.5) * pxm, 100, v, dist); T[j * w + i] = r.tone; H[j * w + i] = r.h; K[j * w + i] = r.crack; }
 const img = new Uint8Array(w * h * 3), L = nrm([-0.55, 0.5, 0.67]), kk = 3;
 for (let j = 1; j < h - 1; j++) for (let i = 1; i < w - 1; i++) {
  const dx = (H[j * w + i + 1] - H[j * w + i - 1]) / (2 * pxm), dy = -(H[(j + 1) * w + i] - H[(j - 1) * w + i]) / (2 * pxm), n = nrm([-kk * dx, -kk * dy, 1]), lam = cl(n[0] * L[0] + n[1] * L[1] + n[2] * L[2], 0, 1), l0 = L[2];
  const c = cl(T[j * w + i] * 2.5 * (0.35 + 0.65 * lam / l0), 0, 1), g = Math.round(255 * Math.pow(c, 1 / 2.2)), o = (j * w + i) * 3;
  img[o] = Math.min(255, g * 1.02); img[o + 1] = g; img[o + 2] = Math.round(g * 0.97);
 }
 return { w, h, img, K };
}
const crc = (() => { const t = []; for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return b => { let c = 0xffffffff; for (const x of b) c = t[(c ^ x) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; }; })();
const ch = (t, d) => { const b = Buffer.concat([Buffer.from(t), d]), l = Buffer.alloc(4), c = Buffer.alloc(4); l.writeUInt32BE(d.length); c.writeUInt32BE(crc(b)); return Buffer.concat([l, b, c]); };
function png(f, tiles) {
 const w = tiles.reduce((s, t) => s + t.w, 0), h = tiles[0].h, raw = Buffer.alloc((w * 3 + 1) * h);
 for (let y = 0; y < h; y++) { let o = y * (w * 3 + 1) + 1; for (const t of tiles) { Buffer.from(t.img.buffer, y * t.w * 3, t.w * 3).copy(raw, o); o += t.w * 3; } }
 const ih = Buffer.alloc(13); ih.writeUInt32BE(w, 0); ih.writeUInt32BE(h, 4); ih[8] = 8; ih[9] = 2;
 fs.writeFileSync(f, Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), ch('IHDR', ih), ch('IDAT', zlib.deflateSync(raw)), ch('IEND', Buffer.alloc(0))]));
 console.log('picture', f);
}
const X0 = 4000, Y0 = 600, VIEW = process.argv[3] || 'both';
const shots = [['200m', 4100, 650, 96, 64, 0.106, 200], ['500m', X0, Y0, 300, 200, 0.265, 500]];
for (const [name, x0, y0, wm, hm, pxm, dist] of shots) {
 if (VIEW !== 'both' && VIEW !== name) continue;
 const tiles = [];
 for (const k of ['old', 'cur', 'new']) { const r = render(V[k], x0, y0, wm, hm, pxm, dist); tiles.push(r); const crackPx = r.K.reduce((a, c) => a + (c > 0.3 ? 1 : 0), 0) / r.K.length; console.log(name, k, `crack pixels ${(100 * crackPx).toFixed(1)} %`); }
 png(path.join(out, `face_${name}_old_cur_new.png`), tiles);
}
// blank share and spacing along vertical lines, per version (the cracks at 200 m)
for (const k of ['old', 'cur', 'new']) {
 let blank = 0, nn = 0;
 for (let cj = 0; cj < 20; cj++) for (let ci = 0; ci < 30; ci++) { let any = 0; for (let a = 0; a < 10; a += 1) for (let b = 0; b < 10; b += 1) { const r = rule(X0 + ci * 10 + a, Y0 + cj * 10 + b, 100, V[k], 200); if (r.crack > 0.3) any = 1; } blank += 1 - any; nn++; }
 console.log(k, `blank 10 m cells ${(100 * blank / nn).toFixed(0)} %`);
}
