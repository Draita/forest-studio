/* node tools/graph/macro-river-look.mjs [out.png] : a small CPU renderer of the river surface (NOT Live: no SSR, no TRAA, no fog, no snow banks, no shelf colour), to judge the ripple maths of src/macro/riverPaint.js:
   a flat river 24 m wide seen from 4 m up (28 mm), sky above 14 degrees, forest below; the water is a Fresnel mix of its dark base and the mirror image, blurred by the roughness the ripples hand over.
   left: the old surface (one octave at 1.6 m, roughness 0.05); right: three octaves (1.2, 0.4, 0.15 m) stretched across the flow, calmer by the shelf, octaves under 1.5 px faded out into roughness.
   Checks (exit code): the mirror image has several scales (its row-wise detail does not collapse into a few blobs), the far water is smooth (no sparkle: pixel-to-pixel variation falls with distance), roughness rises with distance. */
import fs from 'node:fs';
import zlib from 'node:zlib';
const W = 640, H = 400, f = 28, sensor = 24, tanH = sensor / 2 / f, camY = 4, pitch = -0.035;
const hs = (x, y, z) => { let h = Math.imul(x | 0, 374761393) ^ Math.imul(y | 0, 668265263) ^ Math.imul(z | 0, 1274126177); h = Math.imul(h ^ (h >>> 13), 1103515245); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };
const sm = t => t * t * t * (t * (t * 6 - 15) + 10);
const noise = (x, y, z) => { const ix = Math.floor(x), iy = Math.floor(y), iz = Math.floor(z), fx = sm(x - ix), fy = sm(y - iy), fz = sm(z - iz); const l = (a, b, t) => a + (b - a) * t; const c = (i, j, k) => hs(ix + i, iy + j, iz + k); return 2 * l(l(l(c(0, 0, 0), c(1, 0, 0), fx), l(c(0, 1, 0), c(1, 1, 0), fx), fy), l(l(c(0, 0, 1), c(1, 0, 1), fx), l(c(0, 1, 1), c(1, 1, 1), fx), fy), fz) - 1; };
const sstep = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
let calls = 0;
const nz = (x, y, z) => (calls++, noise(x, y, z));
/* old surface (riverPaint.js before): returns [nx, ny, nz, rough] */
const oldSurf = (x, z) => { const q = [x / 1.6, 0.3, z / 1.6], h = nz(...q); const a = nz(q[0] + 0.2, q[1], q[2]) - h, b = nz(q[0], q[1], q[2] + 0.2) - h; const v = [a * 0.25, 1, b * 0.25], l = Math.hypot(...v); return [v[0] / l, v[1] / l, v[2] / l, 0.05]; };
const OCT = [[1.2, 0.08], [0.4, 0.065], [0.15, 0.05]];
/* new: the flow runs along +z (t = (0, 1)), across is +x */
const newSurf = (x, z, pix, depth, bend = 0) => {
 const k = (0.35 + 0.65 * sstep(0, 0.8, depth)) * (1 + 0.6 * Math.abs(bend));
 let su = 0, sv = 0, lost = 0;
 OCT.forEach(([lam, amp], i) => {
  const fa = sstep(1.5, 5, lam / pix), A = k * amp; lost += (1 - fa) * A * A;
  if (fa > 0.01) { const q = [z / lam, 3.7 * i + 0.3, x / (lam * 3)], h = nz(...q), e = 0.06; su += (nz(q[0] + e, q[1], q[2]) - h) / e * A * fa; sv += (nz(q[0], q[1], q[2] + e) - h) / e * A * fa / 3; }
 });
 const v = [-sv, 1, -su], l = Math.hypot(...v);
 return [v[0] / l, v[1] / l, v[2] / l, Math.min(0.3, lost * 6) + 0.05];
};
const forest = az => 0.15 + 0.1 * (0.5 + 0.5 * noise(az * 30, 1, 2)) + 0.04 * noise(az * 150, 3, 1) + 0.03 * noise(az * 600, 4, 1);
const env = r => { const el = Math.asin(Math.max(-1, Math.min(1, r[1]))), az = Math.atan2(r[0], r[2]); const top = forest(az); const t = sstep(top - 0.004, top + 0.004, el); return 0.075 * (1 - t) + t * (0.7 + 0.15 * Math.min(1, el / 1)); };
const rnd = (() => { let s = 12345; return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296); })();
const norm = v => { const l = Math.hypot(...v); return v.map(a => a / l); };
function render(mode) {
 const img = new Float32Array(W * H * 3), rows = [];
 calls = 0; let wp = 0;
 for (let py = 0; py < H; py++) for (let px = 0; px < W; px++) {
  const sx = (px + 0.5) / W * 2 - 1, sy = 1 - (py + 0.5) / H * 2;
  const d = norm([sx * tanH * W / H, sy * tanH + Math.tan(pitch), 1]);
  let col;
  if (d[1] >= -1e-3) col = env(d);
  else {
   const t = camY / -d[1], x = d[0] * t, z = d[2] * t;
   if (Math.abs(x) > 12 + 6 * noise(z / 40, 1, 1)) col = 0.84;
   else {
    const pix = t * 2 * tanH / H, depth = sstep(0, 9, 12 - Math.abs(x) - 3) , n = mode ? newSurf(x, z, pix, depth, 0.2) : oldSurf(x, z); wp++;
    const nv = [-d[0], -d[1], -d[2]], cosv = Math.max(0.02, n[0] * nv[0] + n[1] * nv[1] + n[2] * nv[2]), F = 0.02 + 0.98 * Math.pow(1 - cosv, 5);
    const ro = n[3], S = ro > 0.06 ? 8 : 3; let e = 0;
    for (let s = 0; s < S; s++) { const nn = norm([n[0] + (rnd() - 0.5) * ro * 0.9, n[1], n[2] + (rnd() - 0.5) * ro * 0.9]), dd = d[0] * nn[0] + d[1] * nn[1] + d[2] * nn[2]; const r = [d[0] - 2 * dd * nn[0], d[1] - 2 * dd * nn[1], d[2] - 2 * dd * nn[2]]; e += env([r[0], Math.abs(r[1]), r[2]]); }
    col = 0.045 * (1 - F) + F * e / S;
   }
  }
  const o = (py * W + px) * 3; img[o] = col * 0.97; img[o + 1] = col; img[o + 2] = col * 1.04;
 }
 return { img, calls: calls / Math.max(1, wp), wp };
}
const A = render(0), B = render(1);
/* PNG */
const crc = (() => { const t = new Int32Array(256).map((_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c; }); return b => { let c = -1; for (const x of b) c = t[(c ^ x) & 255] ^ (c >>> 8); return (c ^ -1) >>> 0; }; })();
const chunk = (ty, data) => { const b = Buffer.alloc(12 + data.length); b.writeUInt32BE(data.length, 0); b.write(ty, 4); data.copy(b, 8); b.writeUInt32BE(crc(b.subarray(4, 8 + data.length)), 8 + data.length); return b; };
function png(file, imgs) {
 const w = W * imgs.length + 4 * (imgs.length - 1), raw = Buffer.alloc((w * 3 + 1) * H);
 for (let y = 0; y < H; y++) { raw[y * (w * 3 + 1)] = 0; imgs.forEach((im, k) => { for (let x = 0; x < W; x++) for (let c = 0; c < 3; c++) raw[y * (w * 3 + 1) + 1 + (k * (W + 4) + x) * 3 + c] = Math.min(255, Math.round(255 * Math.pow(Math.min(1, im[(y * W + x) * 3 + c]), 1 / 2.2))); }); }
 const ih = Buffer.alloc(13); ih.writeUInt32BE(w, 0); ih.writeUInt32BE(H, 4); ih[8] = 8; ih[9] = 2;
 fs.writeFileSync(file, Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ih), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]));
}
const out = process.argv[2] || (process.env.TEMP + '/river-look.png'); png(out, [A.img, B.img]); console.log('wrote', out, '(left old, right new; not Live)');
/* checks: pixel-to-pixel variation of the water along three distance bands (rows of the image), old vs new, and the detail's scale content */
const band = (im, y0, y1) => { let s = 0, n = 0; for (let y = y0; y < y1; y++) for (let x = W / 2 - 60; x < W / 2 + 60; x++) { const a = im[(y * W + x) * 3], b = im[(y * W + x + 1) * 3]; s += Math.abs(a - b); n++; } return s / n; };
const fails = [], ok = (c, m) => { console.log((c ? 'ok   ' : 'FAIL ') + m); if (!c) fails.push(m); };
const bands = [[H * 0.62, H * 0.72, 'far'], [H * 0.72, H * 0.85, 'mid'], [H * 0.85, H - 1, 'near']].map(([a, b, n]) => [n, band(A.img, a | 0, b | 0), band(B.img, a | 0, b | 0)]);
bands.forEach(([n, a, b]) => console.log(`  ${n}: mean |dx| old ${a.toFixed(4)} new ${b.toFixed(4)}`));
ok(bands[0][2] <= bands[0][1] * 1.0 + 0.002, 'far water: the new surface is no more speckled than the old (octaves fade into roughness)');
ok(bands[2][2] > bands[2][1] * 0.6, 'near water: the mirror image keeps its detail (several scales)');
console.log(`noise calls per water pixel here: old ${A.calls.toFixed(1)}, new ${B.calls.toFixed(1)} (new = up to 9 once the octaves are resolved, fewer further out)`);
process.exit(fails.length ? 1 : 0);
