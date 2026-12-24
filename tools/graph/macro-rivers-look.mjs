/* The look of the macro rivers drawn from above in node: node tools/graph/macro-rivers-look.mjs <outDir> <repo root with the code to draw> <old|new> [seed] [cx,cz of the whole-valley view]
   old: riverNear.js smooth + the 2-7 m half widths + the old channel (riverPaint.js of 9243d3f); new: g.rl + the new channel. The channel formulas are the CPU twins of riverPaint.js' shader
   (value noise stands in for mx_noise_float, so the look is the same kind, not pixel for pixel). Ground: a hill-shaded snow surface from the 5 m eroded grid, the ice tint and the river painted over it as chunks.js does.
   Writes valley.png (4000 m, 4 m a pixel), close_flat.png and close_bend.png (600 m, 0.5 m a pixel). The close-ups are chosen on the new lines (widest braided reach, sharpest bend) and used for both. */
import fs from 'fs';
import zlib from 'zlib';
import path from 'path';
import { pathToFileURL } from 'url';
const [out, root, mode, seedArg, ctrArg] = process.argv.slice(2), seed = +(seedArg ?? 1234), U = f => pathToFileURL(path.resolve(root, 'src/macro', f)).href;
fs.mkdirSync(out, { recursive: true });
const { macroGrid } = await import(U('height.js'));
const NEWROOT = path.resolve(process.argv[1], '../../..');
const { curvatures, bakeField } = await import(pathToFileURL(path.join(NEWROOT, 'src/macro/riverLine.js')).href);
const g = macroGrid({ seed, size: 10000, mtnH: 1500, mtnScale: 1, erosion: 0.6 });
const NF = Math.round((2 * g.half) / 5) + 1, HALF = g.half, FC = 5;
let lines, field;
if (mode === 'old') {
 const { smooth } = await import(U('riverNear.js'));
 lines = g.rivers.filter(l => l.length > 2).map(l => smooth(l).map(p => [p[0], p[1], Math.min(7, Math.max(2, p[2] / 2)) * 2, 0]));
} else lines = g.rl;
field = bakeField(lines, NF, FC, HALF, 40);
const hf = g.hf ?? g.h;
const hfN = g.hf ? NF : g.n, hfCell = g.hf ? FC : g.cell;
const hAt = (x, z) => { const u = Math.min(hfN - 1.001, Math.max(0, (x + HALF) / hfCell)), v = Math.min(hfN - 1.001, Math.max(0, (z + HALF) / hfCell)), i = u | 0, j = v | 0, a = u - i, b = v - j, c = j * hfN + i; return (hf[c] * (1 - a) + hf[c + 1] * a) * (1 - b) + (hf[c + hfN] * (1 - a) + hf[c + hfN + 1] * b * 0 + hf[c + hfN + 1] * a) * b; };
const cl = (v, a, b) => Math.min(b, Math.max(a, v)), ss = (a, b, x) => { const t = cl((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const hs = (i, j, s) => { let h = Math.imul(i, 374761393) ^ Math.imul(j, 668265263) ^ Math.imul(s, 2147483647); h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };
const vn = (x, z, s) => { const i = Math.floor(x), j = Math.floor(z), a = x - i, b = z - j, u = a * a * (3 - 2 * a), v = b * b * (3 - 2 * b); return (((hs(i, j, s) * (1 - u) + hs(i + 1, j, s) * u) * (1 - v) + (hs(i, j + 1, s) * (1 - u) + hs(i + 1, j + 1, s) * u) * v) * 2 - 1) * 0.8; };
const mix = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);
const bil = (A, x, z) => { const u = cl((x + HALF) / FC, 0, NF - 1.001), v = cl((z + HALF) / FC, 0, NF - 1.001), i = u | 0, j = v | 0, a = u - i, b = v - j, c = j * NF + i; return (A[c] * (1 - a) + A[c + 1] * a) * (1 - b) + (A[c + NF] * (1 - a) + A[c + NF + 1] * a) * b; };
const SNOW = [0.93, 0.95, 0.98];
// the channel: [water, ice, depth, bar] (new) or [water, ice] (old)
function channel(x, z) {
 const e = bil(field.d, x, z);
 if (e >= 9) return [0, 0, 0, 0];
 const n = (k, y) => vn(x / k + y * 7.3, z / k + y * 3.1, 3);
 if (mode === 'old') {
  const dd = e + n(97, 3.1) * 3.2 + n(41, 8.3) * 1.8 + n(13, 5.7) * 1.2 + n(5, 1.9) * 0.7 + n(1.7, 6.4) * 0.35, br = n(83, 11.3) + n(29, 2.2) * 0.25 + n(6, 4.4) * 0.12 + n(2, 9.1) * 0.05, water = ss(-0.7, -1.1, dd) * ss(0.05, 0.02, br);
  return [water, ss(1.2, -0.2, dd) * (1 - water), cl(-dd / 4, 0, 1), 0];
 }
 const o = bil(field.o, x, z), kc = bil(field.kc, x, z), bw = bil(field.bd, x, z), hw = Math.max(Math.abs(o) - e, 1.2);
 const wob = n(97, 3.1) * 2.4 + n(41, 8.3) * 1.5 + n(13, 5.7) + n(5, 1.9) * 0.6 + n(1.7, 6.4) * 0.3, m = -(e + wob * Math.min(1, hw / 12)), bend = cl(kc / 1.5, -1, 1), sideIn = cl(o / hw, -1, 1) * bend;
 const shelf = cl(hw * (0.2 + Math.max(sideIn, 0) * 0.16 + n(37, 2.2) * 0.06), 0.5, hw * 0.5);
 const br = n(83, 11.3) + n(29, 2.2) * 0.25 + n(11, 3.3) * 0.18 + n(4.5, 4.4) * 0.12 + n(2, 9.1) * 0.05, bb = ss(0.35, 0.7, bw), isl = n(31, 4.1) + n(11, 6.2) * 0.4, island = bb * ss(0.25, 0.45, isl) * ss(0.75, 0.25, Math.abs(o) / hw), kb = ss(3, 8, hw);
 const water = ss(shelf - 0.3, shelf + 0.6, m) * ss(0.6 + (0.05 - 0.6) * kb, 0.55 + (-0.02 - 0.55) * kb, br) * (1 - island);
 const lump = n(9, 7.7) * 0.6 + n(3.3, 1.3) * 0.4, dust = ss(0, 0.5, n(2.1, 3.3) + n(0.7, 5.5) * 0.3), bar = ss(0, 0.4, sideIn) * ss(-0.3, 0.2, lump) * ss(0.3, 1.5, m) * (1 - water) * (1 - island) * (1 - dust * 0.7);
 return [water, ss(-0.6, 0.8, m) * (1 - water) * (1 - island), ss(shelf, hw, m), bar];
}
function colour(x, z) {
 const sx = 1, h0 = hAt(x, z), e = 3, gx = (hAt(x + e, z) - hAt(x - e, z)) / (2 * e), gz = (hAt(x, z + e) - hAt(x, z - e)) / (2 * e), l = Math.hypot(gx, 1, gz), sh = cl((-gx * -0.4 + 1 * 0.8 + -gz * 0.45) / l, 0, 1);
 let col = SNOW.map(v => v * (0.62 + 0.4 * sh) * (0.97 + 0.03 * vn(x / 6, z / 6, 9)));
 const c = channel(x, z);
 col = mix(col, col.map((v, i) => v * [0.8, 0.86, 0.92][i]), c[1]);
 const paint = Math.max(c[0], c[3] * 0.9);
 if (paint > 0.001) {
  const w = vn(x / 0.75, z / 0.75, 4), t = vn(x / 3.1, z / 3.1, 5);
  let wc;
  if (mode === 'old') wc = mix([0.115, 0.1, 0.078], [0.022, 0.04, 0.045], ss(0.7, 4.2, c[2] * 4 + t * 0.9));
  else {
   const bed = mix([0.125, 0.112, 0.092], [0.18, 0.168, 0.145], t * 0.5 + 0.5).map(v => v * (0.55 + 0.8 * ss(0.75, 0.2, w))), deep = [0.034, 0.058, 0.068];
   wc = mix(bed, deep, ss(0, 0.9, c[2] + t * 0.15));
   const gravel = mix([0.17, 0.162, 0.15], [0.26, 0.25, 0.235], t * 0.5 + 0.5).map(v => v * (0.6 + 0.7 * ss(0.7, 0.15, w)));
   wc = mix(gravel, wc, c[0] / Math.max(c[0], c[3], 1e-3));
  }
  col = mix(col, wc.map(v => v * 1.0), paint);
 }
 return col;
}
const crc = (() => { const t = []; for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return b => { let c = 0xffffffff; for (const x of b) c = t[(c ^ x) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; }; })();
function png(file, w, h, rgb) {
 const raw = Buffer.alloc((w * 3 + 1) * h);
 for (let y = 0; y < h; y++) Buffer.from(rgb.buffer, y * w * 3, w * 3).copy(raw, y * (w * 3 + 1) + 1);
 const ch = (t, d) => { const b = Buffer.concat([Buffer.from(t), d]), l = Buffer.alloc(4), c = Buffer.alloc(4); l.writeUInt32BE(d.length); c.writeUInt32BE(crc(b)); return Buffer.concat([l, b, c]); };
 const ih = Buffer.alloc(13); ih.writeUInt32BE(w, 0); ih.writeUInt32BE(h, 4); ih[8] = 8; ih[9] = 2;
 fs.writeFileSync(path.join(out, file), Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), ch('IHDR', ih), ch('IDAT', zlib.deflateSync(raw)), ch('IEND', Buffer.alloc(0))]));
}
const draw = (file, cx, cz, size, px) => { const img = new Uint8Array(px * px * 3); for (let j = 0; j < px; j++) for (let i = 0; i < px; i++) { const c = colour(cx - size / 2 + ((i + 0.5) * size) / px, cz - size / 2 + ((j + 0.5) * size) / px); img.set(c.map(v => Math.round(255 * Math.pow(cl(v, 0, 1), 1 / 2.2))), (j * px + i) * 3); } png(file, px, px, img); };
// the places, from the new lines
const L = (await import(pathToFileURL(path.join(NEWROOT, 'src/macro/riverLine.js')).href)), gNew = process.env.PLACES ? JSON.parse(process.env.PLACES) : null;
let places = gNew;
if (!places) {
 const newLines = mode === 'new' ? g.rl : null;
 if (newLines) {
  let best = [-1, null], bend = [-1, null], main = [-1, null];
  for (const l of newLines) { const K = L.curvatures(l); for (let i = 5; i < l.length - 5; i += 3) { const p = l[i]; if (Math.abs(p[0]) > 2600 || Math.abs(p[1]) > 2600) continue; const sc = p[3] * p[2]; if (sc > best[0]) best = [sc, p]; const bs = Math.abs(K[i]) * p[2] * p[2]; if (p[2] > 14 && bs > bend[0]) bend = [bs, p]; if (p[2] > main[0]) main = [p[2], p]; } }
  places = { flat: best[1].slice(0, 2), bend: bend[1].slice(0, 2), valley: main[1].slice(0, 2) };
  console.log('places', JSON.stringify(places), 'widths: flat', best[1][2].toFixed(1), 'bend', bend[1][2].toFixed(1));
  fs.writeFileSync(path.join(out, 'places.json'), JSON.stringify(places));
 } else places = JSON.parse(fs.readFileSync(ctrArg));
}
draw('valley.png', places.valley[0], places.valley[1], 4000, 1000);
draw('close_flat.png', places.flat[0], places.flat[1], 600, 1200);
draw('close_bend.png', places.bend[0], places.bend[1], 600, 1200);
console.log('wrote', out);
