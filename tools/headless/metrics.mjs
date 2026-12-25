/*
 * metrics - pure CPU picture checks for the Live stability hunt (tools/headless/hunt.mjs). No dependencies.
 *   node tools/headless/metrics.mjs --selftest
 * A picture is {width, height, data: RGBA bytes}. Luminance is on the sRGB bytes as they are, 0..1.
 */
/* luminance of every pixel, 0..1 */
/* frame scaled to w x h (bilinear): the moving picture is drawn at half size and stretched by the page */
export function fit(img, w, h) {
 if (img.width === w && img.height === h) return img;
 const d = new Uint8ClampedArray(w * h * 4), s = img.data, sw = img.width, sh = img.height;
 for (let y = 0; y < h; y++) {
  const fy = Math.min(sh - 1, Math.max(0, (y + 0.5) * sh / h - 0.5)), y0 = fy | 0, y1 = Math.min(sh - 1, y0 + 1), ty = fy - y0;
  for (let x = 0; x < w; x++) {
   const fx = Math.min(sw - 1, Math.max(0, (x + 0.5) * sw / w - 0.5)), x0 = fx | 0, x1 = Math.min(sw - 1, x0 + 1), tx = fx - x0;
   const a = (y0 * sw + x0) * 4, b = (y0 * sw + x1) * 4, c = (y1 * sw + x0) * 4, e = (y1 * sw + x1) * 4, o = (y * w + x) * 4;
   for (let k = 0; k < 4; k++) d[o + k] = (s[a + k] * (1 - tx) + s[b + k] * tx) * (1 - ty) + (s[c + k] * (1 - tx) + s[e + k] * tx) * ty;
  }
 }
 return { width: w, height: h, data: d, from: [sw, sh] };
}
export function lum(img) {
 const n = img.width * img.height, d = img.data, o = new Float32Array(n);
 for (let i = 0; i < n; i++) o[i] = (0.2126 * d[i * 4] + 0.7152 * d[i * 4 + 1] + 0.0722 * d[i * 4 + 2]) / 255;
 return o;
}
/* box downsample by f (edge cells average what they have) */
export function down(a, w, h, f = 16) {
 const W = Math.ceil(w / f), H = Math.ceil(h / f), d = new Float32Array(W * H);
 for (let y = 0; y < H; y++)
  for (let x = 0; x < W; x++) {
   let s = 0, c = 0;
   for (let j = y * f; j < Math.min(h, y * f + f); j++) for (let i = x * f; i < Math.min(w, x * f + f); i++) (s += a[j * w + i]), c++;
   d[y * W + x] = s / c;
  }
 return { w: W, h: H, d };
}
const q99 = v => { const s = Float32Array.from(v).sort(); return s[Math.min(s.length - 1, Math.floor(s.length * 0.99))]; };
/* stats of |diff| on a coarse grid; sub = the global shift removed first */
function cells(A, B, sub, f = 16) {
 const n = A.d.length;
 let sh = 0;
 if (sub) { for (let i = 0; i < n; i++) sh += A.d[i] - B.d[i]; sh /= n; }
 const v = new Float32Array(n);
 let mx = 0, at = 0, m = 0;
 for (let i = 0; i < n; i++) { v[i] = Math.abs(A.d[i] - B.d[i] - sh); m += v[i]; if (v[i] > mx) (mx = v[i]), (at = i); }
 return { max: mx, p99: q99(v), mean: m / n, at: [(at % A.w) * f + f / 2, Math.floor(at / A.w) * f + f / 2], shift: sh };
}
const grid = (a, b, f = 16) => {
 if (a.width !== b.width || a.height !== b.height) throw new Error('frame sizes differ');
 return [down(lum(a), a.width, a.height, f), down(lum(b), b.width, b.height, f)];
};
/* low-frequency difference of two frames with the overall exposure offset removed: blotches */
/* cells of 1/20 of the width (>= 16 px): a blotch is larger than an edge that sits a few pixels off */
export function blotch(a, b) { const f = Math.max(16, Math.round(a.width / 20)); const [A, B] = grid(a, b, f); return cells(A, B, true, f); }
/* frame to frame change on the same grid, nothing removed */
export function flicker(prev, cur) { const [A, B] = grid(prev, cur); const r = cells(A, B, false); return { max: r.max, p99: r.p99, mean: r.mean, at: r.at }; }
const meanL = img => { const l = lum(img); let s = 0; for (let i = 0; i < l.length; i++) s += l[i]; return s / l.length; };
/* jump of the mean brightness */
export function flash(a, b) { return Math.abs(meanL(a) - meanL(b)); }
/* stray pixels: black / white dots in lit / dark areas, fireflies */
export function bad(img) {
 const { width: w, height: h, data: d } = img, L = lum(img);
 let black = 0, white = 0, fire = 0;
 for (let y = 2; y < h - 2; y++)
  for (let x = 2; x < w - 2; x++) {
   const i = y * w + x, p = i * 4, r = d[p], g = d[p + 1], b = d[p + 2];
   const hot = L[i] > 0.5, blk = !r && !g && !b, wht = r === 255 && g === 255 && b === 255;
   if (!hot && !blk && !wht) continue;
   let s = 0, s8 = 0;
   for (let j = -2; j <= 2; j++) for (let k = -2; k <= 2; k++) if (j || k) s += L[i + j * w + k];
   const m24 = s / 24; /* 5x5 neighbourhood without the centre */
   for (let j = -1; j <= 1; j++) for (let k = -1; k <= 1; k++) if (j || k) s8 += L[i + j * w + k];
   if (blk && m24 > 0.08) black++;
   if (wht && m24 < 0.92) white++; /* isolated: its surroundings are not white */
   if (hot && L[i] > 8 * (s8 / 8)) fire++;
  }
 return { black, white, fire };
}
/* heat picture of |a-b|: gain times the difference, red-yellow */
export function diffImage(a, b, gain = 4) {
 const n = a.width * a.height, o = new Uint8ClampedArray(n * 4);
 for (let i = 0; i < n; i++) {
  let m = 0;
  for (let c = 0; c < 3; c++) m = Math.max(m, Math.abs(a.data[i * 4 + c] - b.data[i * 4 + c]));
  const v = Math.min(1, (m / 255) * gain);
  o[i * 4] = Math.min(255, v * 2 * 255); o[i * 4 + 1] = Math.max(0, v * 2 - 1) * 255; o[i * 4 + 2] = v < 0.05 ? 40 : 0; o[i * 4 + 3] = 255;
 }
 return o;
}
/* a synthetic frame: gradient + fine texture, mid-grey so +0.15 and fireflies have room */
const synth = (w, h, f = (x, y) => 0) => {
 const data = new Uint8ClampedArray(w * h * 4);
 for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
  const v = Math.max(0, Math.min(1, 0.25 + 0.3 * (x / w) + 0.1 * (y / h) + 0.02 * Math.sin(x * 0.7) * Math.cos(y * 0.9) + f(x, y))), p = (y * w + x) * 4;
  data[p] = data[p + 1] = data[p + 2] = Math.round(v * 255); data[p + 3] = 255;
 }
 return { width: w, height: h, data };
};
export function selfTest() {
 const w = 320, h = 200, r = {}, ok = (c, m) => { if (!c) throw new Error('selftest: ' + m); };
 const base = synth(w, h);
 const blot = synth(w, h, (x, y) => 0.15 * Math.max(0, 1 - Math.hypot(x - 160, y - 100) / 48)); /* soft 48 px blotch */
 r.same = blotch(base, synth(w, h)); r.blot = blotch(blot, base); r.offset = blotch(synth(w, h, () => 0.05), base);
 ok(r.same.max < 1e-6, 'identical frame fired');
 ok(r.blot.max > 0.04 && Math.abs(r.blot.at[0] - 160) <= 32 && Math.abs(r.blot.at[1] - 100) <= 32, 'blotch not found where put');
 ok(r.offset.max < 0.01, 'global offset counted as blotch');
 r.flash = flash(base, synth(w, h, () => 0.1)); ok(Math.abs(r.flash - 0.1) < 0.01, 'flash wrong');
 r.flick = flicker(base, blot); ok(r.flick.max > 0.04, 'flicker missed');
 const ff = synth(w, h, () => -0.2); for (const [x, y] of [[20, 50], [40, 20], [30, 60]]) { const p = (y * w + x) * 4; ff.data[p] = ff.data[p + 1] = ff.data[p + 2] = 255; }
 r.bad = bad(ff); ok(r.bad.fire === 3, 'fireflies ' + r.bad.fire + ' of 3');
 ok(bad(base).fire === 0 && bad(base).black === 0, 'false alarms on a clean frame');
 return r;
}
if (process.argv[1]?.endsWith('metrics.mjs') && process.argv.includes('--selftest')) {
 const r = selfTest();
 process.stdout.write('selftest ok ' + JSON.stringify(r, (k, v) => (typeof v === 'number' ? +v.toFixed(4) : v)) + '\n');
}
