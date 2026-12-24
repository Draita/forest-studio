// Bark relief: the path tracer reads no displacement map, so the trunk's furrows are real geometry. A height map (Poly Haven bark_brown_02 disp, CC0;
// pine_bark disp for spruce) is decoded once; ring vertices move along the radius by height x amplitude, with the
// same UVs as the colour / normal maps. Per-trunk hashed offset and scale keep the 1 m vertical streaks from repeating.
import { sstep, catmull } from '../lib/util.js';
import BARKP from './bark.json' with { type: 'json' };
export { BARKP };
// one bark.json field per species ({ species: value }, species without it left out)
export const barkOf = k => Object.fromEntries(Object.entries(BARKP.species).filter(([, v]) => k in v).map(([s, v]) => [s, v[k]]));
const HM = {};
export const BARK_Z = 3.2, BARK_DX = 78; // relief zone (m above the foot) and the extra rings the trunk gets there (~4 cm apart)
const AMP = barkOf('relief'); // peak-to-peak depth (m) before the radius cap: oak furrows ~1 cm deep, spruce plates a bit more
export const barkOn = sp => !!HM[sp];
export async function loadBark(sp, url, lum) { // decode once to a normalised Float32 height field (1024 x 1024 at most)
 const im = await new Promise((ok, no) => Object.assign(new Image(), { onload() { ok(this); }, onerror: no, src: url })), w = Math.min(1024, im.width), h = Math.min(1024, im.height), c = Object.assign(document.createElement('canvas'), { width: w, height: h }), x = c.getContext('2d', { willReadFrequently: true });
 x.drawImage(im, 0, 0, w, h);
 const px = x.getImageData(0, 0, w, h).data, d = new Float32Array(w * h);
 let m = 0, q = 0;
 for (let i = 0; i < d.length; i++) { d[i] = lum ? (.3 * px[i * 4] + .59 * px[i * 4 + 1] + .11 * px[i * 4 + 2]) / 255 : px[i * 4] / 255; m += d[i]; }
 m /= d.length; for (let i = 0; i < d.length; i++) q += (d[i] - m) ** 2; q = Math.sqrt(q / d.length) || 1;
 for (let i = 0; i < d.length; i++) d[i] = Math.min(1, Math.max(0, .5 + (d[i] - m) / (3.4 * q))); // stretch to the full range, mean .5
 for (const k of [].concat(sp)) HM[k] = { d, w, h }; // sp: one species or several sharing a scan
}
export function barkH(sp, U, V, ry = BARKP.default.ry) { // bilinear height 0..1 at the texture coordinate the sampler sees (repeat 1 x ry, image row 0 at the top)
 const { d, w, h } = HM[sp], fx = (((U % 1) + 1) % 1) * w - .5, fy = (1 - ((((V * ry) % 1) + 1) % 1)) * h - .5, x0 = Math.floor(fx), y0 = Math.floor(fy), tx = fx - x0, ty = fy - y0, g = (x, y) => d[(((y % h) + h) % h) * w + (((x % w) + w) % w)];
 return (g(x0, y0) * (1 - tx) + g(x0 + 1, y0) * tx) * (1 - ty) + (g(x0, y0 + 1) * (1 - tx) + g(x0 + 1, y0 + 1) * tx) * ty;
}
const hh = (a, b) => { let x = Math.imul(a | 0, 374761393) ^ Math.imul(b | 0, 668265263); x = Math.imul(x ^ x >>> 13, 1274126177); return ((x ^ x >>> 16) >>> 0) / 4294967296; };
// UV for one tube: (u around, v along) -> texture (U, V), with a hashed per-tube offset and length scale.
export function barkUV(seed, ri) {
 const q = i => hh(seed * 7 + 13, ri * 31 + i), sv = .85 + .35 * q(3);
 return (u, v) => [u + q(1), v * sv + q(2) * 8]; // offset + scale only: a sideways wave along v drew chevrons and swirled the plates
}
// amplitude in metres at ring radius T, arc length s from the foot: capped by the radius, fading out above the relief zone
export const barkAmp = (sp, T, s) => Math.min(AMP[sp] ?? BARKP.default.relief, .12 * T) * (1 - sstep(BARK_Z, BARK_Z * 2, s));
// extra rings for the trunk (lv 0) so the bottom metres are dense enough to carry the relief; Catmull-Rom through the original nodes
export function barkDense(b, sp) {
 if (!barkOn(sp) || b.lv) return;
 const P = b.pts, R = b.rr, n = P.length - 1, m = n + BARK_DX, np = [], nr = [];
 for (let i = 0; i <= m; i++) {
  const f = i / m * n, k = Math.min(n - 1, f | 0), t = f - k;
  np.push(catmull(P[Math.max(k - 1, 0)], P[k], P[k + 1], P[Math.min(k + 2, n)], t));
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
