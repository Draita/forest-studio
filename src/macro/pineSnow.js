/* Snow on the grown pines of the 10 km map, one rule for the near mesh, the cutout bake and Render mode (forest.js, forestPT.js).
   The rule lives in the card texture: every opaque texel gets a SNOW POTENTIAL 0..1 = how much it is a lighter texel (the needle sprays are drawn dark green with light highlights and the dusted half
   of the atlas already carries white) + how much it sits in the spray's middle (a blurred alpha: dense needles, the tips and the rim are thin) + a 2-octave noise that breaks the edge. Snow covers the texels whose
   potential is over a threshold, with a soft step of COVER_W; the threshold is the quantile that gives the wanted share of the opaque texels (SHARE, per tree through the instance), so the needle tips and
   the dark inner needles always stay green and no card turns white. The CPU side (potential, quantile, baked colour texture) is pure arrays: tools/graph/macro-pine-snow-check.mjs proves it in node;
   the near mesh's material reads the same potential from a texture and the same threshold through TSL (pineSnowNodes in forest.js). */
export const SHARE = [0.16, 0.08]; // snow share of the opaque texels for the most and the least snowed tree: a dusting, the needles stay green (25-40 % read as white leaves)
export const CLUMP = 0.05; // how far the clumps of the tree's own metres (-1..1) move the threshold: more snow on some boughs. 0.34 went below nearly every texel and turned whole boughs white, tips included
export const COVER_W = 0.08; // the soft step, in potential units
export const SNOW_LIN = [0.82, 0.86, 0.92]; // snow colour as it should come out (linear, after the card material's LIFT)

const cl = (v, a, b) => Math.min(b, Math.max(a, v));
const hs = (a, b) => { const n = Math.sin(a * 127.1 + b * 311.7) * 43758.5453; return n - Math.floor(n); };
const vnoise = (a, b) => { const i = Math.floor(a), j = Math.floor(b), fa = a - i, fb = b - j, u = fa * fa * (3 - 2 * fa), v = fb * fb * (3 - 2 * fb); return (hs(i, j) * (1 - u) + hs(i + 1, j) * u) * (1 - v) + (hs(i, j + 1) * (1 - u) + hs(i + 1, j + 1) * u) * v; };
export const smooth = (a, b, x) => { const t = cl((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
export const cover = (p, thr) => smooth(thr, thr + COVER_W, p); // the one cover function (the TSL material repeats exactly this)
/* a pixel that covers many texels sees the MEAN cover of them, not the cover of one texel (a hard threshold on one texel of a minified potential is one white pixel in every 3 to 6). So the potential texture
   keeps, per mip, the mean cover at four thresholds (KNOTS, from the most snowed tree's threshold minus KNOT_PAD to the least snowed one's plus KNOT_PAD: the clumps move a tree's threshold by CLUMP), one per channel, as
   sqrt (a few per cent of cover would fall below one 8-bit step otherwise). A tree's threshold is read between its two nearest knots. Mip 0 is the cover of one texel, as before, so close up nothing changes */
export const KNOT_PAD = 0.05;
export const knots = (hi, lo) => [0, 1, 2, 3].map(i => hi - KNOT_PAD + ((lo + KNOT_PAD - (hi - KNOT_PAD)) * i) / 3);
export const coverKnots = (q, thr, T) => { const t = cl(((thr - T[0]) / (T[3] - T[0])) * 3, 0, 3); let c = 0; for (let i = 0; i < 4; i++) c += q[i] * Math.max(0, 1 - Math.abs(t - i)); return c * c; }; // q: the four decoded channels 0..1
export function potMips(P, al, w, h, T) {
 const lv = [];
 let m = new Float32Array(w * h * 4);
 for (let i = 0; i < w * h; i++) if (al[i] >= 0.5) for (let k = 0; k < 4; k++) m[i * 4 + k] = cover(P[i], T[k]);
 const q = (m, W, H) => { const d = new Uint8Array(W * H * 4); for (let i = 0; i < W * H * 4; i++) d[i] = Math.round(Math.sqrt(cl(m[i], 0, 1)) * 255); return { data: d, width: W, height: H }; };
 let W = w, H = h;
 lv.push(q(m, W, H));
 while (W > 1 || H > 1) {
  const nW = Math.max(1, W >> 1), nH = Math.max(1, H >> 1), nm = new Float32Array(nW * nH * 4);
  for (let y = 0; y < nH; y++) for (let x = 0; x < nW; x++) for (let k = 0; k < 4; k++) { let a = 0; for (const [i, j] of [[0, 0], [1, 0], [0, 1], [1, 1]]) a += m[(Math.min(H - 1, 2 * y + j) * W + Math.min(W - 1, 2 * x + i)) * 4 + k]; nm[(y * nW + x) * 4 + k] = a / 4; }
  m = nm; W = nW; H = nH;
  lv.push(q(m, W, H));
 }
 return lv;
}
const dec = v => ((v /= 255), v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
const enc = v => Math.round(255 * (v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055));

/* potential of every texel of an RGBA8 image (sRGB colours); 0 on transparent texels */
export function potential(d, w, h) {
 const n = w * h, lum = new Float32Array(n), al = new Float32Array(n), P = new Float32Array(n);
 let ls = 0, lc = 0;
 for (let i = 0; i < n; i++) {
  const a = d[i * 4 + 3] / 255;
  al[i] = a;
  lum[i] = 0.2126 * dec(d[i * 4]) + 0.7152 * dec(d[i * 4 + 1]) + 0.0722 * dec(d[i * 4 + 2]);
  if (a > 0.5) (ls += lum[i]), lc++;
 }
 const lm = ls / Math.max(1, lc) || 1;
 // blurred alpha: two separable box passes of radius R (the density of needles round a texel)
 const R = Math.max(3, Math.round(w / 90)), tmp = new Float32Array(n), den = new Float32Array(n);
 for (let y = 0; y < h; y++) {
  let s = 0;
  for (let k = -R; k <= R; k++) s += al[y * w + cl(k, 0, w - 1)];
  for (let x = 0; x < w; x++) { tmp[y * w + x] = s / (2 * R + 1); s += al[y * w + cl(x + R + 1, 0, w - 1)] - al[y * w + cl(x - R, 0, w - 1)]; }
 }
 for (let x = 0; x < w; x++) {
  let s = 0;
  for (let k = -R; k <= R; k++) s += tmp[cl(k, 0, h - 1) * w + x];
  for (let y = 0; y < h; y++) { den[y * w + x] = s / (2 * R + 1); s += tmp[cl(y + R + 1, 0, h - 1) * w + x] - tmp[cl(y - R, 0, h - 1) * w + x]; }
 }
 const sc = w / 256;
 for (let y = 0; y < h; y++)
  for (let x = 0; x < w; x++) {
   const i = y * w + x;
   if (al[i] < 0.5) continue;
   const light = smooth(0.8, 2.2, lum[i] / lm), mid = smooth(0.3, 0.85, den[i]), nz = 0.65 * vnoise(x / (9 * sc), y / (9 * sc)) + 0.35 * vnoise(x / (3 * sc) + 7, y / (3 * sc));
   P[i] = cl(0.5 * light + 0.38 * mid + 0.42 * (nz - 0.5) + 0.06, 0, 1);
  }
 return { P, al };
}
/* the threshold at which a share of the opaque texels is covered */
export function thresholdFor(pot, share) {
 const v = [];
 for (let i = 0; i < pot.P.length; i++) if (pot.al[i] >= 0.5) v.push(pot.P[i]);
 if (!v.length) return 2;
 v.sort((a, b) => a - b);
 return v[Math.min(v.length - 1, Math.floor((1 - share) * v.length))] - COVER_W / 2; // the cover is half at thr + COVER_W / 2
}
export const thresholdAt = (thrHi, thrLo, k) => thrHi + (thrLo - thrHi) * k; // k 0 = most snowed tree .. 1 = least
/* the card texture with snow baked in at one threshold (for the cutout bake and Render mode): RGBA8 copy; lift = the multiplier the card material applies later, divided out of the snow colour */
/* Render mode's card: the snow stored as plain white, the material colour carrying its brightness (lift = the instance tint x the crown's mean tint). Dividing the green card colour out of the snow instead needed
   texels up to 5 times white: they clipped, and the snow came out as light green needles. mul = the needles' factor that keeps their colour */
export const snowCard = (color, lift) => {
 const c = SNOW_LIN.map((s, k) => s / lift[k]);
 return { color: c, mul: color.map((v, k) => v / c[k]) };
};
/* mul = a factor on the needles (snowCard), 1 = as they are */
export function bakeSnow(d, pot, thr, lift, mul = null) {
 const o = new Uint8ClampedArray(d), n = pot.P.length;
 for (let i = 0; i < n; i++) {
  if (pot.al[i] < 0.5) continue;
  const c = cover(pot.P[i], thr);
  if (c <= 0 && !mul) continue;
  for (let k = 0; k < 3; k++) {
   const base = dec(d[i * 4 + k]) * (mul ? mul[k] : 1), snow = SNOW_LIN[k] / lift[k];
   o[i * 4 + k] = enc(base + (snow - base) * c);
  }
 }
 return o;
}
/* Render mode's mips. The path tracer copies each texture into its own atlas and reads the full size texels of it whatever the distance (vendor/gpt sampleTexel), so mip levels on the texture are never looked at: a ray
   to a far tree hits one texel, white or dark, and few rays a pixel leave white specks. So the far trees' card (forestPT.js, past FULL) carries what a mip would hold: every n x n texels the mean of their
   linear colour, weighted by alpha. Alpha itself stays as it is, so the crown keeps its outline, and the mean colour is the same */
export const FAR_TX = 16; /* texels averaged each way: a needle atlas texel is 0.3-0.7 mm on the tree, so 1 cm, a fraction of a pixel at 70 m */
export function meanTexels(d, w, h, n) {
 const o = new Uint8ClampedArray(d);
 for (let y0 = 0; y0 < h; y0 += n) for (let x0 = 0; x0 < w; x0 += n) {
  const s = [0, 0, 0], x1 = Math.min(w, x0 + n), y1 = Math.min(h, y0 + n);
  let a = 0;
  for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) { const i = (y * w + x) * 4, q = d[i + 3]; if (q) { a += q; for (let k = 0; k < 3; k++) s[k] += dec(d[i + k]) * q; } }
  if (!a) continue;
  const m = s.map(v => enc(v / a));
  for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) { const i = (y * w + x) * 4; if (d[i + 3]) for (let k = 0; k < 3; k++) o[i + k] = m[k]; }
 }
 return o;
}
/* share of the opaque texels that carry snow over half (the measure the node check prints) */
export const shareOf = (pot, thr) => { let a = 0, s = 0; for (let i = 0; i < pot.P.length; i++) if (pot.al[i] >= 0.5) (a++, cover(pot.P[i], thr) > 0.5 && s++); return a ? s / a : 0; };
