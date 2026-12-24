/* node tools/graph/macro-crest-look.mjs [outDir, default the system temp folder]: the snow / rock rule of chunks.js groundNodes on a crest of the real ground (seed 1, mtnH 1500, erosion 0.6), before and after the sawtooth fix, drawn from above.
   The CPU twin keeps the parts of the rule that decide the border: the slope from the 5 m texture (gf = 0.3 x the 120 m gradient + 0.7 x the 5 m one, sl = 1 - 1 / sqrt(1 + |gf|^2)), the crest term, the rock photo's offset of the line (brk: three
   projections of three photo-like noise fields at 11, 45 and 230 m, weighted by the normal's cube: the mesh face normal (a 16 m triangle mesh, as the chunks near 1 km) before, the 5 m texture's normal after), t = 1.08 sl - 0.008 + brk, and
   rockD = smoothstep(0.338 -+ bw, t). Left: before. Right: after. White snow, grey rock, hill-shaded. It prints the length of the border, its tortuosity and the share of its points where it follows a mesh triangle edge. */
import fs from 'fs';
import os from 'os';
import path from 'path';
import zlib from 'zlib';
import { macroGrid } from '../../src/macro/height.js';
const out = process.argv[2] || path.join(os.tmpdir(), 'macro-crest');
fs.mkdirSync(out, { recursive: true });
const g = macroGrid({ seed: 1, size: 10000, mtnH: 1500, mtnScale: 1, erosion: 0.6 }), NF = Math.round((2 * g.half) / 5) + 1, HALF = g.half, hf = g.hf, N = g.n, CELL = g.cell, h20 = g.h;
const cl = (v, a, b) => Math.min(b, Math.max(a, v)), ss = (a, b, x) => { const t = cl((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const hsh = (i, j, s) => { let h = Math.imul(i, 374761393) ^ Math.imul(j, 668265263) ^ Math.imul(s, 2147483647); h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };
const vn = (x, z, s) => { const i = Math.floor(x), j = Math.floor(z), a = x - i, b = z - j, u = a * a * (3 - 2 * a), v = b * b * (3 - 2 * b); return ((hsh(i, j, s) * (1 - u) + hsh(i + 1, j, s) * u) * (1 - v) + (hsh(i, j + 1, s) * (1 - u) + hsh(i + 1, j + 1, s) * u) * v) * 2 - 1; };
const blur = (a, n, r) => { const t = new Float32Array(n * n), o = new Float32Array(n * n); for (let j = 0; j < n; j++) { let s = 0; for (let k = -r; k <= r; k++) s += a[j * n + cl(k, 0, n - 1)]; for (let i = 0; i < n; i++) { t[j * n + i] = s / (2 * r + 1); s += a[j * n + cl(i + r + 1, 0, n - 1)] - a[j * n + cl(i - r, 0, n - 1)]; } } for (let i = 0; i < n; i++) { let s = 0; for (let k = -r; k <= r; k++) s += t[cl(k, 0, n - 1) * n + i]; for (let j = 0; j < n; j++) { o[j * n + i] = s / (2 * r + 1); s += t[cl(j + r + 1, 0, n - 1) * n + i] - t[cl(j - r, 0, n - 1) * n + i]; } } return o; };
const b1 = blur(hf, NF, 2), b2 = blur(hf, NF, 8);
const bil = (A, n, cell, x, z) => { const u = cl((x + HALF) / cell, 0, n - 1.001), v = cl((z + HALF) / cell, 0, n - 1.001), i = u | 0, j = v | 0, a = u - i, b = v - j, c = j * n + i; return (A[c] * (1 - a) + A[c + 1] * a) * (1 - b) + (A[c + n] * (1 - a) + A[c + n + 1] * a) * b; };
const H5 = (x, z) => bil(hf, NF, 5, x, z);
const gx5 = (x, z) => { const u = cl((x + HALF) / 5, 1, NF - 2.001), v = cl((z + HALF) / 5, 1, NF - 2.001), i = u | 0, j = v | 0, a = u - i, b = v - j, f = (ii, jj) => (hf[jj * NF + ii + 1] - hf[jj * NF + ii - 1]) / 10, f2 = (ii, jj) => (hf[(jj + 1) * NF + ii] - hf[(jj - 1) * NF + ii]) / 10; return [(f(i, j) * (1 - a) + f(i + 1, j) * a) * (1 - b) + (f(i, j + 1) * (1 - a) + f(i + 1, j + 1) * a) * b, (f2(i, j) * (1 - a) + f2(i + 1, j) * a) * (1 - b) + (f2(i, j + 1) * (1 - a) + f2(i + 1, j + 1) * a) * b]; };
const rib = (A, x, z) => bil(hf, NF, 5, x, z) - bil(A, NF, 5, x, z);
const gr = (x, z) => { const K = 6, f = (xx, zz) => bil(h20, N, CELL, xx, zz); return [(f(x + K * CELL, z) - f(x - K * CELL, z)) / (2 * K * CELL), (f(x, z + K * CELL) - f(x, z - K * CELL)) / (2 * K * CELL)]; };
// the crest: the strongest ridge in the region of the audit's view (scene (-500..-100, 100..500), window (500, -200) -> macro = scene + (500, -200))
let best = [0, 0, 0];
for (let z = -100; z < 500; z += 5) for (let x = -100; x < 500; x += 5) { const r1 = rib(b1, x, z), r2 = rib(b2, x, z), [gx, gz] = gx5(x, z), s = Math.min(1, r1 / 2) * ss(1, 6, r2) * (Math.hypot(gx, gz) < 0.6 ? 1 : 0.2); if (s > best[0]) best = [s, x, z]; }
const [, cx, cz] = best;
console.log('crest at macro', cx, cz, 'scene', cx - 500, cz + 200, 'altitude', H5(cx, cz).toFixed(0));
// photo-like noise fields (r channel of the rock photo: mean 0.2773), 3 projections
const photo = (k, u, v, sc) => 0.2773 + 0.09 * (0.6 * vn(u / sc, v / sc, 10 + k) + 0.4 * vn((u * 3.1) / sc, (v * 3.1) / sc, 20 + k));
const MESH = 16, dist = 1000;
const rule = (x, z, after) => {
 const g5 = gx5(x, z), g1 = gr(x, z), gf = [0.3 * g1[0] + 0.7 * g5[0], 0.3 * g1[1] + 0.7 * g5[1]], r1 = rib(b1, x, z), r2 = rib(b2, x, z);
 let m2 = gf[0] * gf[0] + gf[1] * gf[1];
 if (after) { const crest = Math.max(0, r1) * 0.15 * ss(0.5, 3, r2); m2 = Math.max(m2, crest * crest); }
 const sl = 1 - 1 / Math.sqrt(1 + m2);
 let n;
 if (after) n = [-g5[0], 1, -g5[1]];
 else { // the face normal of the mesh triangle under the point
  const gi = Math.floor(x / MESH), gj = Math.floor(z / MESH), fx = x / MESH - gi, fz = z / MESH - gj, X0 = gi * MESH, Z0 = gj * MESH, y = (a, b) => H5(X0 + a * MESH, Z0 + b * MESH);
  n = fx + fz <= 1 ? [-(y(1, 0) - y(0, 0)) / MESH, 1, -(y(0, 1) - y(0, 0)) / MESH] : [-(y(1, 1) - y(0, 1)) / MESH, 1, -(y(1, 1) - y(1, 0)) / MESH];
 }
 const l = Math.hypot(...n), w = n.map(c => (Math.abs(c) / l) ** 4), ws = w[0] + w[1] + w[2], nw = w.map(c => c / ws);
 const tq = sc => nw[0] * photo(0, z, 0.0 + H5(x, z), sc) + nw[1] * photo(1, x, z, sc) + nw[2] * photo(2, x, H5(x, z), sc); // zy, xz, xy projections
 const fdv = 1 - ss(500, 3000, dist), brk = (tq(11) - 0.2773) * fdv * 0.6 * 0.579 + (tq(45) - 0.2773) * 0.579 + (tq(230) - 0.2773) * (0.35 + 1.15 * ss(80, 700, dist)), bw = 0.012 + 0.038 * ss(300, 5000, dist);
 const t = sl * 1.08 - 0.008 + brk;
 return ss(0.338 - bw, 0.338 + bw, t);
};
const SZ = 240, PX = 400, img = new Uint8Array(PX * 2 * PX * 3), masks = [new Float32Array(PX * PX), new Float32Array(PX * PX)];
for (const [m, after] of [[0, false], [1, true]])
 for (let j = 0; j < PX; j++) for (let i = 0; i < PX; i++) {
  const x = cx - SZ / 2 + ((i + 0.5) * SZ) / PX, z = cz - SZ / 2 + ((j + 0.5) * SZ) / PX, rk = rule(x, z, after), e = 3, gxx = (H5(x + e, z) - H5(x - e, z)) / (2 * e), gzz = (H5(x, z + e) - H5(x, z - e)) / (2 * e), sh = cl((0.5 * gxx + 0.8 + 0.4 * gzz) / Math.hypot(gxx, 1, gzz), 0, 1);
  masks[m][j * PX + i] = rk;
  const snow = 0.62 + 0.4 * sh, rock = 0.12 + 0.3 * sh, v = snow + (rock - snow) * rk;
  const c = Math.round(255 * Math.pow(cl(v, 0, 1), 1 / 2.2)), o = (j * PX * 2 + m * PX + i) * 3;
  img[o] = c; img[o + 1] = Math.round(c * 0.99); img[o + 2] = Math.min(255, Math.round(c * (rk < 0.5 ? 1.03 : 1)));
 }
// the border: marching squares-ish: cells where the mask crosses 0.5; tortuosity = border pixel count / the straight extent; mesh-edge following: the share of border cells within 0.6 m of a 16 m grid line (x or z) or its diagonal
for (const [m, name] of [[0, 'before'], [1, 'after']]) {
 let n = 0, onEdge = 0;
 for (let j = 0; j < PX - 1; j++) for (let i = 0; i < PX - 1; i++) {
  const a = masks[m][j * PX + i] > 0.5, b = masks[m][j * PX + i + 1] > 0.5, c = masks[m][(j + 1) * PX + i] > 0.5;
  if (a === b && a === c) continue;
  n++;
  const x = cx - SZ / 2 + ((i + 0.5) * SZ) / PX, z = cz - SZ / 2 + ((j + 0.5) * SZ) / PX, fx = ((x % MESH) + MESH) % MESH, fz = ((z % MESH) + MESH) % MESH, d = Math.min(fx, MESH - fx, fz, MESH - fz, Math.abs(fx + fz - MESH) / Math.SQRT2);
  if (d < 0.6) onEdge++;
 }
 console.log(`${name}: border ${n} px (${(n * SZ) / PX} m long), ${((100 * onEdge) / Math.max(1, n)).toFixed(1)} % of it within 0.6 m of a 16 m mesh line (a line following none would show about ${((100 * 3 * 1.2) / MESH).toFixed(0)} %)`);
}
const crc = (() => { const t = []; for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return b => { let c = 0xffffffff; for (const x of b) c = t[(c ^ x) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; }; })();
const W = PX * 2, raw = Buffer.alloc((W * 3 + 1) * PX);
for (let y = 0; y < PX; y++) Buffer.from(img.buffer, y * W * 3, W * 3).copy(raw, y * (W * 3 + 1) + 1);
const ch = (t, d) => { const b = Buffer.concat([Buffer.from(t), d]), l = Buffer.alloc(4), c = Buffer.alloc(4); l.writeUInt32BE(d.length); c.writeUInt32BE(crc(b)); return Buffer.concat([l, b, c]); };
const ih = Buffer.alloc(13); ih.writeUInt32BE(W, 0); ih.writeUInt32BE(PX, 4); ih[8] = 8; ih[9] = 2;
fs.writeFileSync(path.join(out, 'crest_before_after.png'), Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), ch('IHDR', ih), ch('IDAT', zlib.deflateSync(raw)), ch('IEND', Buffer.alloc(0))]));
console.log('picture', path.join(out, 'crest_before_after.png'));
