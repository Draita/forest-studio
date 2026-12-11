// Bark relief: the path tracer reads no displacement map, so the trunk's furrows are real geometry. A height map (Poly Haven bark_brown_02 disp, CC0;
// spruce: the fir_bark diffuse luminance, which has no disp scan) is decoded once; ring vertices move along the radius by height x amplitude, with the
// same UVs as the colour / normal maps. Per-trunk hashed offset, scale and a meandering shear keep the 1 m vertical streaks from repeating.
const HM = {}, S2 = (a, b, x) => { x = Math.min(1, Math.max(0, (x - a) / (b - a))); return x * x * (3 - 2 * x); };
export const BARK_Z = 3.2, BARK_DX = 92; // relief zone (m above the foot) and the extra rings the trunk gets there (~3.5 cm apart)
const AMP = { Oak: .026, Ash: .022, Pine: .032 }; // peak-to-peak depth (m) before the radius cap: oak furrows ~1 cm deep, spruce plates a bit more
export const barkOn = sp => !!HM[sp];
export async function loadBark(sp, url, lum) { // decode once to a normalised Float32 height field (1024 x 1024 at most)
 const im = await new Promise((ok, no) => Object.assign(new Image(), { onload() { ok(this); }, onerror: no, src: url })), w = Math.min(1024, im.width), h = Math.min(1024, im.height), c = Object.assign(document.createElement('canvas'), { width: w, height: h }), x = c.getContext('2d', { willReadFrequently: true });
 x.drawImage(im, 0, 0, w, h);
 const px = x.getImageData(0, 0, w, h).data, d = new Float32Array(w * h);
 let m = 0, q = 0;
 for (let i = 0; i < d.length; i++) { d[i] = lum ? (.3 * px[i * 4] + .59 * px[i * 4 + 1] + .11 * px[i * 4 + 2]) / 255 : px[i * 4] / 255; m += d[i]; }
 m /= d.length; for (let i = 0; i < d.length; i++) q += (d[i] - m) ** 2; q = Math.sqrt(q / d.length) || 1;
 for (let i = 0; i < d.length; i++) d[i] = Math.min(1, Math.max(0, .5 + (d[i] - m) / (4.5 * q))); // stretch to the full range, mean .5
 for (const k of [].concat(sp)) HM[k] = { d, w, h }; // sp: one species or several sharing a scan
}
export function barkH(sp, U, V, ry = .7) { // bilinear height 0..1 at the texture coordinate the sampler sees (repeat 1 x ry, image row 0 at the top)
 const { d, w, h } = HM[sp], fx = (((U % 1) + 1) % 1) * w - .5, fy = (1 - ((((V * ry) % 1) + 1) % 1)) * h - .5, x0 = Math.floor(fx), y0 = Math.floor(fy), tx = fx - x0, ty = fy - y0, g = (x, y) => d[(((y % h) + h) % h) * w + (((x % w) + w) % w)];
 return (g(x0, y0) * (1 - tx) + g(x0 + 1, y0) * tx) * (1 - ty) + (g(x0, y0 + 1) * (1 - tx) + g(x0 + 1, y0 + 1) * tx) * ty;
}
const hh = (a, b) => { let x = Math.imul(a | 0, 374761393) ^ Math.imul(b | 0, 668265263); x = Math.imul(x ^ x >>> 13, 1274126177); return ((x ^ x >>> 16) >>> 0) / 4294967296; };
// UV warp for one tube: (u around, v along) -> texture (U, V). Seamless: the u shift depends on v only, the v warp on integer harmonics of u.
export function barkUV(seed, ri) {
 const q = i => hh(seed * 7 + 13, ri * 31 + i), p = i => q(i) * 6.283, sv = .85 + .35 * q(3), fv = 1 + .6 * q(4);
 return (u, v) => [
  u + q(1) + .25 * Math.sin(v * 1.1 * fv + p(5)) + .1 * Math.sin(v * 2.9 + p(6)),
  v * sv + q(2) * 8 + .12 * Math.sin(v * .8 + p(7)) + .05 * Math.sin(6.283 * u + p(8)) + .03 * Math.sin(12.566 * u + p(9))
 ];
}
// amplitude in metres at ring radius T, arc length s from the foot: capped by the radius, fading out above the relief zone
export const barkAmp = (sp, T, s) => Math.min(AMP[sp] ?? .02, .09 * T) * (1 - S2(BARK_Z, BARK_Z * 2, s));
// extra rings for the trunk (lv 0) so the bottom metres are dense enough to carry the relief; Catmull-Rom through the original nodes
export function barkDense(b, sp) {
 if (!barkOn(sp) || b.lv) return;
 const P = b.pts, R = b.rr, n = P.length - 1, m = n + BARK_DX, np = [], nr = [];
 for (let i = 0; i <= m; i++) {
  const f = i / m * n, k = Math.min(n - 1, f | 0), t = f - k, a = P[Math.max(k - 1, 0)], c = P[k], d = P[k + 1], e = P[Math.min(k + 2, n)], t2 = t * t, t3 = t2 * t;
  np.push(c.map((_, j) => .5 * (2 * c[j] + (d[j] - a[j]) * t + (2 * a[j] - 5 * c[j] + 4 * d[j] - e[j]) * t2 + (3 * c[j] - a[j] - 3 * d[j] + e[j]) * t3)));
  nr.push(R[k] * (1 - t) + R[k + 1] * t);
 }
 b.pts = np; b.rr = nr;
}
// ring position along the arc: dense in the relief zone, spread evenly above it (other tubes: the old packing toward the base)
export function barkSt(Lb, n, k, p, relief) {
 if (!relief || n < 8) return Lb * (k / n) ** p;
 const nd = Math.min(BARK_DX, n - 4), Z = Math.min(BARK_Z, Lb * .35);
 return k <= nd ? Z * k / nd : Z + (Lb - Z) * (k - nd) / (n - nd);
}
export const barkRelief = (sp, U, V, ry, T, s, ri) => (barkH(sp, U, V, ry) - .5) * barkAmp(sp, T, s) / ri;
