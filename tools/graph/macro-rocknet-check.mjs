/* Rock net (chunks.js groundNodes: the cliff photo repeating every 23 / 47 / 160 m drew its joint network as an even net of dark lines at 0.5-3 km). Node port of the rock tone terms for a vertical slab facing the camera at the pixel footprint of camera K
   (1200 px, 35 mm: a pixel is d / 1157 m), before (mtn-light) and after (warped lookups, wider blur, shorter near tile): the autocorrelation peak of the tone beyond its first lobe (1 = a perfect repeat), across and along the beds,
   the mean tone, and the terms switched off one at a time. The cliff photo's G channel is read with Pillow (python3). Usage: node tools/graph/macro-rocknet-check.mjs [cropsDir] */
import fs from 'node:fs';
import zlib from 'node:zlib';
import { execFileSync } from 'node:child_process';
const bad = [], ok = (c, m) => (console.log((c ? 'ok   ' : 'FAIL ') + m), c || bad.push(m));
const raw = execFileSync('python3', ['-c', "import sys;from PIL import Image;im=Image.open('assets/textures/rock_cliff_pack_2k.jpg').convert('RGB').getchannel('G');sys.stdout.buffer.write(im.tobytes())"], { maxBuffer: 1 << 26 });
const W = 2048, lin = v => { v /= 255; return v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); };
const mips = [Float32Array.from(raw, lin)]; for (let w = W; w > 1; w >>= 1) { const s = mips[mips.length - 1], n = w >> 1, o = new Float32Array(n * n); for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) o[j * n + i] = (s[2 * j * w + 2 * i] + s[2 * j * w + 2 * i + 1] + s[(2 * j + 1) * w + 2 * i] + s[(2 * j + 1) * w + 2 * i + 1]) / 4; mips.push(o); }
const bil = (L, u, v) => { const w = W >> L, a = mips[L]; u = (((u % 1) + 1) % 1) * w - 0.5; v = (((v % 1) + 1) % 1) * w - 0.5; const i = Math.floor(u), j = Math.floor(v), fx = u - i, fy = v - j, g = (x, y) => a[(((y % w) + w) % w) * w + (((x % w) + w) % w)]; return (g(i, j) * (1 - fx) + g(i + 1, j) * fx) * (1 - fy) + (g(i, j + 1) * (1 - fx) + g(i + 1, j + 1) * fx) * fy; };
const tex = (a, b, sc, fp) => { const lv = Math.max(0, Math.min(10.99, Math.log2(Math.max(1e-9, (fp / sc) * W)))), l0 = Math.floor(lv), f = lv - l0; return bil(l0, a / sc, b / sc) * (1 - f) + bil(l0 + 1, a / sc, b / sc) * f; };
let s = 12345; const rnd = () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296);
const perm = Array.from({ length: 256 }, (_, i) => i); for (let i = 255; i > 0; i--) { const j = (rnd() * (i + 1)) | 0; [perm[i], perm[j]] = [perm[j], perm[i]]; } const p = [...perm, ...perm];
const fade = t => t * t * t * (t * (t * 6 - 15) + 10), lerp = (t, a, b) => a + t * (b - a);
const grad = (h, x, y, z) => { h &= 15; const u = h < 8 ? x : y, v = h < 4 ? y : h === 12 || h === 14 ? x : z; return (h & 1 ? -u : u) + (h & 2 ? -v : v); };
const noise = (x, y, z) => { const X = Math.floor(x) & 255, Y = Math.floor(y) & 255, Z = Math.floor(z) & 255; x -= Math.floor(x); y -= Math.floor(y); z -= Math.floor(z); const u = fade(x), v = fade(y), w = fade(z), A = p[X] + Y, AA = p[A] + Z, AB = p[A + 1] + Z, B = p[X + 1] + Y, BA = p[B] + Z, BB = p[B + 1] + Z;
 return 0.982 * lerp(w, lerp(v, lerp(u, grad(p[AA], x, y, z), grad(p[BA], x - 1, y, z)), lerp(u, grad(p[AB], x, y - 1, z), grad(p[BB], x - 1, y - 1, z))), lerp(v, lerp(u, grad(p[AA + 1], x, y, z - 1), grad(p[BA + 1], x - 1, y, z - 1)), lerp(u, grad(p[AB + 1], x, y - 1, z - 1), grad(p[BB + 1], x - 1, y - 1, z - 1)))); };
const ss = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); }, fract = x => x - Math.floor(x), jh = (a, b, c) => fract(Math.sin(a * 12.9898 + b * 78.233 + c * 37.719) * 43758.5453), fd = (a, b, d) => 1 - ss(a, b, d);
const beds = (P, d) => { const [x, y, z] = P, flt = ss(0.5, 0.53, noise(x / 430, 1.7, z / 430)) * 6, yb = y + x * 0.16 - z * 0.11 + noise(x / 120 + 4.7, y / 120 + 4.7, z / 120 + 4.7) * 4 + flt * 0.5, wd = noise(x / 260 + 1.9, y / 260 + 1.9, z / 260 + 1.9) * 1.5;
 const bedc = (yb + noise(x / 5 + 1.3, y / 5 + 1.3, z / 5 + 1.3) * 1.2) / 13, bedL = yb / 46, uS = bedc + Math.sin(bedc * 0.9 + wd) * 0.22, uL = bedL + Math.sin(bedL * 1.3 + wd) * 0.3, bf = fract(uS), bfL = fract(uL);
 const bh2 = jh(Math.floor(uS), 9.3, 1.9), bhL = jh(Math.floor(uL), 4.4, 2.2), bm2 = ss(-0.25, 0.25, noise(x / 17 + 2.2, y / 17 + 2.2, z / 17 + 2.2)), bmL = ss(-0.05, 0.4, noise(x / 55 + 5.5, y / 55 + 5.5, z / 55 + 5.5));
 return (1 - (ss(0.3, 0, bf) * 0.42 - ss(0.88, 1, bf) * 0.2) * ss(0.45, 0.95, bh2) * bm2 * fd(120, 1500, d)) * (1 - (ss(0.3, 0, bfL) * 0.4 - ss(0.9, 1, bfL) * 0.25) * ss(0.3, 0.85, bhL) * bmL * fd(250, 6000, d)); };
const wr = (a, b, z, sc, o, am) => { const f = sc * 2.3; return [a + sc * 0.45 * am * noise(a / f + o, b / f + o, z / f + o), b + sc * 0.45 * am * noise(a / f + o + 7.7, b / f + o + 3.1, z / f + o + 5.3)]; };
/* mode: 'old' = mtn-light, 'new' = this commit; off: terms left out */
const tone = (P, d, fp, mode, off = {}) => {
  const [x, y, z] = P, nw = mode === 'new', kBm = nw ? 2.6 : 1.8, kB = 1 + (kBm - 1) * ss(300, 1500, d), cBw = (ss(-0.45, 0.4, noise(x / 85 + 4.9, y / 85 + 4.9, z / 85 + 4.9)) * 0.75 + 0.25) * (0.55 + 0.45 * ss(40, 300, d));
  const Pr = [x * 0.8 - z * 0.6 + 17.3, y, x * 0.6 + z * 0.8 + 41.1], am = nw ? ss(100, 450, d) : 0, g = (a, b, c, sc, k, o) => { const [u, v] = am ? wr(a, b, c, sc, o, am) : [a, b]; return tex(u, v, sc, fp * k) - 0.277; };
  const cA = tex(x, y, 14, fp) - 0.277, cB = g(Pr[0], Pr[1], Pr[2], 47, kB, 2.2), cC = g(x, y, z, 160, kB, 3.3), cM = g(Pr[0], Pr[1], Pr[2], 23, kB, 4.4);
  const cMw = (nw ? ss(150, 450, d) : ss(180, 500, d)) * fd(1000, 2600, d), aw = nw ? fd(150, 450, d) : fd(200, 1400, d);
  const ph = { A: cA * 5.5 * aw, B: cB * 4.2 * fd(1500, 7000, d) * cBw, C: cC * 3.6 * ss(150, 1200, d), M: cM * 3.4 * cMw * (cBw * 0.5 + 0.5) };
  let q = 1; for (const k of 'ABCM') if (!off[k]) q += ph[k]; q = Math.min(2.2, Math.max(0.22, q));
  return off.bed ? q : q * beds(P, d);
};
const N = 512, T = 6;
const acf = a => { const n = a.length, m = a.reduce((q, v) => q + v, 0) / n, c = a.map(v => v - m), v0 = c.reduce((q, v) => q + v * v, 0); if (v0 < 1e-12) return [0, m, 0]; let best = 0, falling = true; for (let l = 1; l <= 150; l++) { let q = 0; for (let i = 0; i + l < n; i++) q += c[i] * c[i + l]; const r = (q / v0) * (n / (n - l)); if (falling && r < 0.05) falling = false; if (!falling && r > best) best = r; } return [best, m, Math.sqrt(v0 / n)]; };
const measure = (mode, off) => [500, 1000, 3000].map(d => { const fp = d / 1157; let pv = 0, ph = 0, m = 0, sd = 0; for (let t = 0; t < T; t++) { const x0 = -300 + t * 140, y0 = 900 + t * 37, col = [], row = []; for (let i = 0; i < N; i++) { col.push(tone([x0, y0 - i * fp, -d], d, fp, mode, off)); row.push(tone([x0 + i * fp, y0, -d], d, fp, mode, off)); } const A = acf(col), B = acf(row); pv += A[0]; ph += B[0]; m += A[1]; sd += A[2]; } return { d, across: pv / T, along: ph / T, mean: m / T, sd: sd / T }; });
const fmt = r => r.map(v => `${v.d} m: ${v.across.toFixed(2)}/${v.along.toFixed(2)} mean ${v.mean.toFixed(3)} sd ${v.sd.toFixed(3)}`).join(' | ');
const old = measure('old'), nw = measure('new');
console.log('autocorrelation peak (1 = a perfect repeat) across / along the beds\n  before: ' + fmt(old) + '\n  after:  ' + fmt(nw));
for (const [k, o] of [['beds only', { A: 1, B: 1, C: 1, M: 1 }], ['photo only', { bed: 1 }], ['A (14 m) only', { B: 1, C: 1, M: 1, bed: 1 }], ['M (23 m) only', { A: 1, B: 1, C: 1, bed: 1 }], ['B (47 m) only', { A: 1, M: 1, C: 1, bed: 1 }], ['C (160 m) only', { A: 1, B: 1, M: 1, bed: 1 }]]) console.log(`  only ${k}: before ${fmt(measure('old', o))}\n  ${' '.repeat(k.length + 1)} after  ${fmt(measure('new', o))}`);
ok(nw.every((v, i) => v.across < 0.35 && v.along < 0.35), `after: the regularity peak is below 0.35 at 0.5, 1 and 3 km (worst ${Math.max(...nw.map(v => Math.max(v.across, v.along))).toFixed(2)})`);
ok(nw.every((v, i) => v.across < old[i].across * 0.9 && v.along < old[i].along * 0.9), 'after: lower than before at every distance, across and along');
ok(nw.every((v, i) => Math.abs(v.mean / old[i].mean - 1) < 0.02), `the mean tone within 2 % (worst ${(Math.max(...nw.map((v, i) => Math.abs(v.mean / old[i].mean - 1))) * 100).toFixed(2)} %)`);
const src = fs.readFileSync(new URL('../../src/macro/chunks.js', import.meta.url), 'utf8').replace(/\r\n/g, '\n');
ok(/kB = mix\(1, 2\.6,/.test(src) && /mx_noise_vec3\(Pr\.div\(47 \* 2\.3\)/.test(src) && /mx_noise_vec3\(P\.div\(160 \* 2\.3\)/.test(src) && /mx_noise_vec3\(Pr\.div\(23 \* 2\.3\)/.test(src) && /mul\(5\.5\)\.mul\(fd\(150, 450\)\)/.test(src), 'chunks.js holds the parameters this port uses (blur 2.6, warps 2.3 / 0.45 tiles, near tile to 450 m)');
ok(!/gv\(dist|gv\(float/.test(src) && (src.match(/gv\(rockFar\.greaterThan\(0\)/g) || []).length === 2 && /wM = gv\(cMC/.test(src), 'the warp noise runs only where rock shows (gv on rockFar / cMC): no noise on snow');
/* crops: the slab tone at the pixel grid of camera K, 1 km and 3 km, before and after (PNG, 8 bit grey) */
if (process.argv[2]) {
  const png = (w, h, g) => { const crc = (b => { const t = new Int32Array(256).map((_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c; }); let c = -1; for (const x of b) c = t[(c ^ x) & 255] ^ (c >>> 8); return (c ^ -1) >>> 0; }), ch = (t, d) => { const b = Buffer.alloc(12 + d.length); b.writeUInt32BE(d.length, 0); b.write(t, 4); d.copy(b, 8); b.writeUInt32BE(crc(b.subarray(4, 8 + d.length)), 8 + d.length); return b; }, ih = Buffer.alloc(13); ih.writeUInt32BE(w, 0); ih.writeUInt32BE(h, 4); ih[8] = 8; ih[9] = 0; const rows = Buffer.alloc((w + 1) * h); for (let j = 0; j < h; j++) g.copy(rows, j * (w + 1) + 1, j * w, (j + 1) * w); return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), ch('IHDR', ih), ch('IDAT', zlib.deflateSync(rows)), ch('IEND', Buffer.alloc(0))]); };
  fs.mkdirSync(process.argv[2], { recursive: true });
  for (const d of [500, 1000, 3000]) { const fp = d / 1157, w = 300, h = 200; for (const mode of ['old', 'new']) { const g = Buffer.alloc(w * h); for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) g[j * w + i] = Math.max(0, Math.min(255, Math.round(255 * 0.62 * tone([-300 + i * fp, 1000 - j * fp, -d], d, fp, mode)))); fs.writeFileSync(`${process.argv[2]}/slab_${d}_${mode}.png`, png(w, h, g)); } }
}
process.exit(bad.length ? 1 : 0);
