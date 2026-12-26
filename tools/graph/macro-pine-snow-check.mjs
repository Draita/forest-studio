/* node tools/graph/macro-pine-snow-check.mjs [outDir, default the system temp folder]: the pine snow rule (src/macro/pineSnow.js) on a synthetic needle atlas and a synthetic pine, projected from the side with a software z-buffer.
   Prints the snow share of the visible crown pixels for the near mesh (three trees: most, middle and least snowed), the cutout bake and Render mode (both: the baked texture at the middle threshold), before (no rule) and after,
   and writes PNGs: the atlas before/after and the pine for each path. The real atlas is a canvas drawing made in the browser (gen/trees.js needleTex), so this uses a stand-in with the same kind of content:
   dark needle strokes with a few light ones, a clean half and a dusted half with white tufts. */
import fs from 'fs';
import zlib from 'zlib';
import path from 'path';
import os from 'os';
import { potential, thresholdFor, thresholdAt, bakeSnow, cover, shareOf, SHARE, CLUMP, SNOW_LIN, snowCard, meanTexels, FAR_TX } from '../../src/macro/pineSnow.js';
const out = process.argv[2] || path.join(os.tmpdir(), 'macro-pine-snow'); /* never the working directory */
fs.mkdirSync(out, { recursive: true });
const rnd = (() => { let s = 12345; return () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296); })();
const W = 512, H = 256, A = new Uint8ClampedArray(W * H * 4);
const px = (x, y, r, g, b, a) => { x |= 0; y |= 0; if (x < 0 || y < 0 || x >= W || y >= H) return; const i = (y * W + x) * 4; A[i] = r; A[i + 1] = g; A[i + 2] = b; A[i + 3] = a; };
const line = (x0, y0, x1, y1, r, g, b, t) => { const L = Math.hypot(x1 - x0, y1 - y0); for (let k = 0; k <= L; k++) for (let o = 0; o < t; o++) px(x0 + ((x1 - x0) * k) / L + o * 0.7, y0 + ((y1 - y0) * k) / L, r, g, b, 255); };
for (let cell = 0; cell < 8; cell++) { // 8 cells of 128 x 128: 4 clean, 4 dusted
 const cx0 = (cell % 4) * 128, cy0 = Math.floor(cell / 4) * 128;
 for (let tw = 0; tw < 7; tw++) { // twigs from the base up
  const ax = cx0 + 64 + (rnd() - 0.5) * 30, ang = -1.57 + (rnd() - 0.5) * 1.6, L = 60 + rnd() * 40;
  for (let d = 0; d < L; d += 2.2) {
   const x = ax + Math.cos(ang) * d, y = cy0 + 124 + Math.sin(ang) * d;
   for (const sd of [-1, 1]) {
    const a2 = ang + sd * (0.6 + rnd() * 0.5), l = 9 + rnd() * 10, g = 60 + rnd() * 60, lite = rnd() < 0.12;
    line(x, y, x + Math.cos(a2) * l, y + Math.sin(a2) * l, lite ? g * 0.9 : g * 0.35, lite ? g * 1.25 : g * 0.8, lite ? g * 0.9 : g * 0.5, 2);
   }
  }
 }
 if (cell >= 4) for (let t = 0; t < 9; t++) { // white tufts of the dusted half
  const cx = cx0 + 20 + rnd() * 90, cy = cy0 + 20 + rnd() * 80, R = 6 + rnd() * 12;
  for (let y = -R; y <= R; y++) for (let x = -R * 1.4; x <= R * 1.4; x++) if ((x / 1.4) ** 2 + y ** 2 < R * R && rnd() < 0.8) { const i = (((cy + y) | 0) * W + ((cx + x) | 0)) * 4; if (A[i + 3] > 0) { A[i] = 236; A[i + 1] = 243; A[i + 2] = 250; } }
 }
}
const crc = (() => { const t = []; for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return b => { let c = 0xffffffff; for (const x of b) c = t[(c ^ x) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; }; })();
function png(file, w, h, rgb) {
 const raw = Buffer.alloc((w * 3 + 1) * h);
 for (let y = 0; y < h; y++) Buffer.from(rgb.buffer, y * w * 3, w * 3).copy(raw, y * (w * 3 + 1) + 1);
 const ch = (t, d) => { const b = Buffer.concat([Buffer.from(t), d]), l = Buffer.alloc(4), c = Buffer.alloc(4); l.writeUInt32BE(d.length); c.writeUInt32BE(crc(b)); return Buffer.concat([l, b, c]); };
 const ih = Buffer.alloc(13); ih.writeUInt32BE(w, 0); ih.writeUInt32BE(h, 4); ih[8] = 8; ih[9] = 2;
 fs.writeFileSync(path.join(out, file), Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), ch('IHDR', ih), ch('IDAT', zlib.deflateSync(raw)), ch('IEND', Buffer.alloc(0))]));
}
const LIFT = [5, 5, 4.9], pot = potential(A, W, H);
const thrHi = thresholdFor(pot, SHARE[0]), thrLo = thresholdFor(pot, SHARE[1]), thrMid = thresholdAt(thrHi, thrLo, 0.5);
console.log(`atlas texels: opaque ${[...pot.al].filter(a => a >= 0.5).length}; thresholds snowed ${thrHi.toFixed(3)} / middle ${thrMid.toFixed(3)} / least ${thrLo.toFixed(3)}; texel share at those: ${shareOf(pot, thrHi).toFixed(3)} / ${shareOf(pot, thrMid).toFixed(3)} / ${shareOf(pot, thrLo).toFixed(3)}`);
const baked = k => bakeSnow(A, pot, thresholdAt(thrHi, thrLo, k), LIFT);
const sheet = new Uint8Array(W * H * 2 * 3).fill(60); // before | after (middle tree) on grey; colours show as the card is lit after LIFT
const show = (d, ox) => { for (let i = 0; i < W * H; i++) { const a = d[i * 4 + 3] / 255; for (let k = 0; k < 3; k++) { const lin = Math.min(1, (((d[i * 4 + k] / 255) ** 2.2) * LIFT[k])); sheet[(Math.floor(i / W) * W * 2 + ox + (i % W)) * 3 + k] = Math.round(255 * (lin ** (1 / 2.2) * a + 0.24 * (1 - a))); } } };
show(A, 0); show(baked(0.5), W);
png('atlas_before_after.png', W * 2, H, sheet);
// the pine: 16 tiers of 9 cards (a card is a quad 3.2 x 2.0 m tilted 28 degrees down), seen from the side, orthographic, nearest texel
const PW = 560, PH = 900, tex = d => (u, v) => { const x = Math.min(W - 1, Math.floor(u * W)), y = Math.min(H - 1, Math.floor((1 - v) * H)), i = (y * W + x) * 4; return [d[i], d[i + 1], d[i + 2], d[i + 3]]; };
function pine(treeSeed, tx) {
 const z = new Float32Array(PW * PH).fill(1e9), img = new Uint8Array(PW * PH * 3).fill(232), r = (() => { let s = treeSeed; return () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296); })();
 const cards = [];
 for (let t = 0; t < 16; t++) { const y0 = 1.2 + t * 0.78, R = 2.6 * (1 - t / 17) + 0.3; for (let c = 0; c < 9; c++) cards.push({ y: y0, a: (c / 9) * 6.283 + t * 0.7 + r() * 0.4, R, cell: Math.floor(r() * 8) }); }
 const sc = 30; let vis = 0, snow = 0, white = 0;
 for (const cd of cards) {
  const ca = Math.cos(cd.a), sa = Math.sin(cd.a), len = cd.R + 0.6, drop = len * 0.55, T = tx;
  const cellu = (cd.cell % 4) / 4, cellv = 1 - Math.floor(cd.cell / 4) / 2;
  const P = [[0, 0], [len, -drop], [len, -drop], [0, 0]]; // spine from the trunk outward
  const half = 1.0, pts = [[0, 0, -half], [0, 0, half], [len, -drop, half], [len, -drop, -half]].map(([r2, yy, ww]) => { const x = ca * r2 - sa * ww, zz = sa * r2 + ca * ww; return [x, cd.y + yy, zz]; });
  const uvs = [[cellu, cellv - 0.5], [cellu + 0.25, cellv - 0.5], [cellu + 0.25, cellv], [cellu, cellv]];
  for (const tri of [[0, 1, 2], [0, 2, 3]]) {
   const p = tri.map(i => [PW / 2 + pts[i][0] * sc, PH - 30 - (pts[i][1] * Math.cos(0.5) - pts[i][2] * Math.sin(0.5)) * sc, pts[i][1] * Math.sin(0.5) + pts[i][2] * Math.cos(0.5)]), uv = tri.map(i => uvs[i]);
   const mnx = Math.max(0, Math.floor(Math.min(...p.map(q => q[0])))), mxx = Math.min(PW - 1, Math.ceil(Math.max(...p.map(q => q[0])))), mny = Math.max(0, Math.floor(Math.min(...p.map(q => q[1])))), mxy = Math.min(PH - 1, Math.ceil(Math.max(...p.map(q => q[1]))));
   const dd = (p[1][0] - p[0][0]) * (p[2][1] - p[0][1]) - (p[2][0] - p[0][0]) * (p[1][1] - p[0][1]);
   if (Math.abs(dd) < 1e-6) continue;
   for (let y = mny; y <= mxy; y++) for (let x = mnx; x <= mxx; x++) {
    const w0 = ((p[1][0] - x) * (p[2][1] - y) - (p[2][0] - x) * (p[1][1] - y)) / dd, w1 = ((p[2][0] - x) * (p[0][1] - y) - (p[0][0] - x) * (p[2][1] - y)) / dd, w2 = 1 - w0 - w1;
    if (w0 < 0 || w1 < 0 || w2 < 0) continue;
    const zz = w0 * p[0][2] + w1 * p[1][2] + w2 * p[2][2];
    if (zz > z[y * PW + x]) continue;
    const c = T(w0 * uv[0][0] + w1 * uv[1][0] + w2 * uv[2][0], w0 * uv[0][1] + w1 * uv[1][1] + w2 * uv[2][1]);
    if (c[3] < 128) continue;
    z[y * PW + x] = zz;
    for (let k = 0; k < 3; k++) img[(y * PW + x) * 3 + k] = Math.round(255 * Math.min(1, (c[k] / 255) ** 2.2 * LIFT[k]) ** (1 / 2.2));
   }
  }
 }
 for (let i = 0; i < PW * PH; i++) if (z[i] < 1e8) { vis++; const l = (0.2126 * img[i * 3] + 0.7152 * img[i * 3 + 1] + 0.0722 * img[i * 3 + 2]) / 255, mx = Math.max(img[i * 3], img[i * 3 + 1], img[i * 3 + 2]), mn = Math.min(img[i * 3], img[i * 3 + 1], img[i * 3 + 2]); if (l > 0.6 && (mx - mn) / (mx || 1) < 0.2) white++; }
 return { img, vis, white };
}
const rows = [['before (no rule)', A], ['near, most snowed tree', baked(0)], ['near, middle tree', baked(0.5)], ['near, least snowed tree', baked(1)], ['cutout bake (middle threshold)', baked(0.5)], ['Render (middle threshold)', baked(0.5)]];
const res = rows.map(([name, d], i) => { const p = pine(777, tex(d)); console.log(`${name}: ${((p.white / p.vis) * 100).toFixed(1)} % of the visible crown pixels are snow-white (${p.white} of ${p.vis})`); return p; });
const tile = Buffer.alloc(0), sheet2 = new Uint8Array(PW * rows.length * PH * 3);
res.forEach((p, i) => { for (let y = 0; y < PH; y++) sheet2.set(p.img.subarray(y * PW * 3, (y + 1) * PW * 3), (y * PW * rows.length + i * PW) * 3); });
png('pine_side.png', PW * rows.length, PH, sheet2);
const mid = (res[2].white / res[2].vis) * 100, hi = (res[1].white / res[1].vis) * 100, lo = (res[3].white / res[3].vis) * 100;
console.log(`share range ${lo.toFixed(1)} - ${hi.toFixed(1)} % (middle ${mid.toFixed(1)}), the near, cutout and Render middle values are the same texture`);
const eq = res[2].white === res[4].white && res[4].white === res[5].white;
/* Render mode with the scene's real card colour (dark green, x LIFT): a fully snowed texel must come out as snow and a bare one as the needles' own colour (dividing the green out of the snow clipped it to light green) */
const lin8 = v => ((v /= 255) <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4), CARD = [0.093, 0.117, 0.068], sc = snowCard(CARD, LIFT), rd = bakeSnow(A, pot, thrMid, SNOW_LIN, sc.mul);
let eS = 0, eN = 0, nS = 0;
for (let i = 0; i < W * H; i++) {
 if (pot.al[i] < 0.5) continue;
 const c = cover(pot.P[i], thrMid);
 if (c > 0 && c < 1) continue;
 if (c) nS++;
 for (let k = 0; k < 3; k++) {
  const got = lin8(rd[i * 4 + k]) * sc.color[k] * LIFT[k], want = c ? SNOW_LIN[k] : Math.min(sc.color[k], lin8(A[i * 4 + k]) * CARD[k]) * LIFT[k];
  if (c) eS = Math.max(eS, Math.abs(got - want)); else eN = Math.max(eN, Math.abs(got - want));
 }
}
const pt = nS > 100 && eS < 0.01 && eN < 0.01;
console.log(`${pt ? 'ok  ' : 'FAIL'} Render card: ${nS} snowed texels, snow off by at most ${eS.toFixed(4)}, needles by ${eN.toFixed(4)} (linear)`);
/* the snowiest bough (clump 1) of the most snowed tree: the needles must still show (whole boughs once turned white) */
const bough = shareOf(pot, thrHi - CLUMP), green = bough < 0.45;
console.log(`${green ? 'ok  ' : 'FAIL'} snowiest bough: ${(bough * 100).toFixed(0)} % of its needle texels are white (limit 45; the clump at 0.34 gave ${(shareOf(pot, thresholdFor(pot, 0.4) - 0.34) * 100).toFixed(0)})`);
/* Render mode's far card (meanTexels): a pixel on a far tree covers S x S texels and gets n random rays, each reading one full size texel, as the path tracer does. A speck = a pixel at least 0.2 (linear) brighter than what
   the same pixel converges to. Same mean colour and same alpha, fewer specks */
const fd = meanTexels(rd, W, H, FAR_TX), lum = (d, i) => 0.2126 * lin8(d[i * 4]) * sc.color[0] * LIFT[0] + 0.7152 * lin8(d[i * 4 + 1]) * sc.color[1] * LIFT[1] + 0.0722 * lin8(d[i * 4 + 2]) * sc.color[2] * LIFT[2];
let same = true; for (let i = 0; i < W * H; i++) if (fd[i * 4 + 3] !== rd[i * 4 + 3]) same = false;
const meanOf = d => { let a = 0, s = 0; for (let i = 0; i < W * H; i++) { const q = d[i * 4 + 3]; a += q; s += lum(d, i) * q; } return s / a; }, m0 = meanOf(rd), m1 = meanOf(fd);
const specks = (d, S, n) => { let c = 0, t = 0; const r = (() => { let s = 99; return () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296); })();
 for (let y = 0; y + S <= H; y += S) for (let x = 0; x + S <= W; x += S) { const op = []; for (let j = 0; j < S; j++) for (let i = 0; i < S; i++) { const p = (y + j) * W + x + i; if (d[p * 4 + 3] > 127) op.push(p); } if (op.length < S * S * 0.3) continue;
  let ref = 0; for (const p of op) ref += lum(rd, p); ref /= op.length;
  for (let k = 0; k < 64; k++) { let v = 0; for (let q = 0; q < n; q++) v += lum(d, op[Math.floor(r() * op.length)]); t++; v / n - ref > 0.2 && c++; } }
 return (100 * c) / t; };
let better = true;
for (const S of [16, 32]) for (const n of [1, 4, 16, 64]) { const a = specks(rd, S, n), b = specks(fd, S, n); if (b > a) better = false; console.log(`     pixel of ${S} x ${S} texels, ${n} rays: specks ${a.toFixed(2)} % -> ${b.toFixed(2)} % of the pixels`); }
const farOk = same && better && Math.abs(m1 / m0 - 1) < 0.01;
console.log(`${farOk ? 'ok  ' : 'FAIL'} Render far card: mean ${m0.toFixed(4)} -> ${m1.toFixed(4)} (linear), alpha ${same ? 'unchanged' : 'CHANGED'}`);
const all = farOk && eq && pt && green && hi < 60 && lo > 5;
console.log(all ? 'ALL OK' : 'FAILED');
process.exit(all ? 0 : 1);
