import * as THREE from 'three/webgpu';
import { createNoise4D } from 'simplex-noise';
import { mul, sstep, normH } from './util.js';

export function normTex(N, f, k = 2) {
 return hNorm(N, normH(createNoise4D, N, f, k), k);
}
/* flip: the texture uploads flipped (CanvasTexture's default), so canvas rows run against v and the green slope is h[j+1] - h[j-1]; pass false for flipY = false maps (birds.js) */
export function hNorm(N, h, k, flip = true) {
 const c = Object.assign(document.createElement('canvas'), { width: N, height: N }), x = c.getContext('2d'), id = x.createImageData(N, N);
 for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
  const H_ = (a, b) => h[((b + N) % N) * N + (a + N) % N], dx = (H_(i - 1, j) - H_(i + 1, j)) * k, dy = (H_(i, j - 1) - H_(i, j + 1)) * (flip ? -k : k), l = Math.hypot(dx, dy, 1), o = (j * N + i) * 4;
  id.data[o] = (dx / l * .5 + .5) * 255; id.data[o + 1] = (dy / l * .5 + .5) * 255; id.data[o + 2] = (1 / l * .5 + .5) * 255; id.data[o + 3] = 255;
 }
 x.putImageData(id, 0, 0); const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.NoColorSpace; t.userData.h = h; return t;
}
// bark per species (u around the branch, v along it), built on first use; the same heights drive a linear colour multiplier.
// ash: narrow interlaced ridges; oak: deep furrows cut into blocks; aspen: smooth with dark horizontal lenticels; pine: flaky plates between deep cracks
// white bark (aspen/birch): painted, not noise: off-white with faint horizontal banding, warm peel bands, sharp thin horizontal lenticel dashes, ragged black patches. u = around (x), v = along (y)
export function whiteBark() {
 const N = 512, r = mul(4242), n4 = createNoise4D(mul(77)), T = 6.2832, h = new Float32Array(N * N), C = new Float32Array(N * N * 3), W = q => (q % N + N) % N;
 const nz = (i, j, u, v) => { const a = i / N * T, b = j / N * T; return n4(Math.cos(a) * u, Math.sin(a) * u, Math.cos(b) * v, Math.sin(b) * v); };
 for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
  const q = j * N + i, v = .84 + .04 * nz(i, j, 3, 2) + .03 * nz(i, j, 6, 40), pl = sstep(.45, .7, nz(i, j, 2, 9)) * .6, g = .04 * sstep(.3, .8, nz(i, j, 4, 3));
  C.set([v * (1 - .02 * pl), v * (.985 - .07 * pl - g * .3), v * (.96 - .13 * pl - g), ], q * 3); h[q] = .5 + .04 * nz(i, j, 24, 80) - .05 * pl;
 }
 const ink = (i, j, c, f, dh) => { const q = W(j) * N + W(i); for (let d = 0; d < 3; d++) C[q * 3 + d] += (c[d] - C[q * 3 + d]) * f; h[q] -= dh * f; };
 for (let k = 0; k < 420; k++) { // lenticels: 1-6 cm wide, 1-3 mm tall, mostly faint grey, a few dark
  const cx = r() * N, cy = r() * N, w = 6 + r() ** 2.5 * 60, t = .7 + r() * 1.3, dk = .15 + r() ** 2 * .6, sl = (r() - .5) * .04;
  for (let y = -3; y <= 3; y++) for (let x = -w / 2; x <= w / 2; x++) { const f = (1 - (2 * x / w) ** 6) * Math.exp(-(((y - x * sl) / t) ** 2) * 2); if (f > .02) ink(Math.round(cx + x), Math.round(cy + y), [.12, .1, .09], f * Math.min(1, dk * 1.3), .5); }
 }
 // after Infinigen (Princeton, BSD-3) shader_bark: very sharp ramp on fine high-detail noise -> crisp near-black fissures (sparse on white bark: higher threshold, mostly short vertical cracks)
 for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) { let a = 0, w = 1, Ws = 0; for (let o = 0; o < 4; o++, w *= .62) a += nz(i, j, 20 << o, 4 << o) * w, Ws += w; const f = sstep(.727, .73, .5 + .9 * a / Ws) * sstep(.1, .5, nz(i, j, 3, 5)); if (f > 0) ink(i, j, [.05, .045, .04], f, .7); }
 for (let k = 0; k < 22; k++) { // black patches: wide, thin, jagged but crisp-edged
  const cx = r() * N, cy = r() * N, w = 25 + r() ** 1.5 * 120, t = 3 + r() * 10, s = r() * 50;
  for (let y = -t * 1.6; y <= t * 1.6; y++) for (let x = -w; x <= w; x++) { const i = Math.round(cx + x), j = Math.round(cy + y), d = (x / w) ** 2 * 4 + (y / t) ** 2 * 1.5 + .6 * nz(W(i), W(j), 10 + s % 9, 6) + .12 * nz(W(i), W(j), 30, 25); if (d < 1) ink(i, j, [.07, .065, .06], sstep(1, .93, d), .5 + .4 * nz(W(i), W(j), 50, 90)); }
 }
 const c = Object.assign(document.createElement('canvas'), { width: N, height: N }), x = c.getContext('2d'), id = x.createImageData(N, N);
 for (let q = 0; q < N * N; q++) id.data.set([...[0, 1, 2].map(d => Math.min(255, C[q * 3 + d] * 255) | 0), 255], q * 4);
 x.putImageData(id, 0, 0); const t = new THREE.CanvasTexture(c), nt = hNorm(N, h, 3);
 for (const z of [t, nt]) { z.wrapS = z.wrapT = THREE.RepeatWrapping; z.repeat.set(2, 1.5); } t.colorSpace = THREE.NoColorSpace; return { n: nt, c: t, s: .8 };
}
// alpha-tested sprite with coverage-preserving mips: each level's alpha is rescaled so the same share of texels passes `cut` as at full size
// (plain box mips average thin needles to low alpha, so the cutoff erases foliage far off). WebGPU takes hand-made mips only on DataTexture
export function coverTex(cv, cut, aniso = 8, ragged = 0) {
 let w = cv.width, h = cv.height; const src = cv.getContext('2d').getImageData(0, 0, w, h).data, d = new Uint8Array(w * h * 4), A = cut * 255;
 for (let y = 0; y < h; y++) d.set(src.subarray((h - 1 - y) * w * 4, (h - y) * w * 4), y * w * 4); // canvas rows top-down, data bottom-up (no flipY)
 const c0 = d.reduce((n, v, i) => n + ((i & 3) == 3 && v > A), 0) / (w * h), mips = [{ data: d, width: w, height: h }];
 for (let p = d, lv = 0; w > 1 || h > 1;) {
  lv++;
  const W = Math.max(1, w >> 1), H = Math.max(1, h >> 1), q = new Uint8Array(W * H * 4), b = new Float32Array(W * H);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { let r = 0, g = 0, bl = 0, a = 0; for (const [i, j] of [[0, 0], [1, 0], [0, 1], [1, 1]]) { const o = (Math.min(h - 1, 2 * y + j) * w + Math.min(w - 1, 2 * x + i)) * 4, k = p[o + 3]; r += p[o] * k; g += p[o + 1] * k; bl += p[o + 2] * k; a += k; }
   const o = (y * W + x) * 4; if (a) { q[o] = r / a; q[o + 1] = g / a; q[o + 2] = bl / a; } b[y * W + x] = a / 4; } // colour weighted by alpha: no dark fringe from empty texels
  /* ragged (needle sprays): from the 3rd mip on, the alpha is scaled by a fixed per-texel noise before the cut. The coverage-kept mips alone leave only the densest texels (the stems), which grew into a few broad blades; with the noise the share that passes is scattered along the twigs, a brush of needles with gaps, at the same coverage */
  if (ragged && lv >= 2) for (let i = 0; i < b.length; i++) { const x = (i % W) * 12.9898 + Math.floor(i / W) * 78.233 + lv * 37.719, n = Math.sin(x) * 43758.5453; b[i] *= 1 + ragged * (2 * (n - Math.floor(n)) - 1); }
  let lo = 1, hi = 16; for (let i = 0; i < 14; i++) { const m = (lo + hi) / 2; let n = 0; for (const v of b) n += v * m > A; n / b.length < c0 ? lo = m : hi = m; }
  for (let i = 0; i < b.length; i++) q[i * 4 + 3] = Math.min(255, b[i] * hi); mips.push({ data: q, width: W, height: H }); p = q; w = W; h = H;
 }
 const t = new THREE.DataTexture(d, cv.width, cv.height); Object.assign(t, { mipmaps: mips, generateMipmaps: false, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter, colorSpace: THREE.SRGBColorSpace, anisotropy: aniso, needsUpdate: true });
 t.userData.cv = cv; return t;
}
// opened straight from disk (file://) the browser blocks fetching assets/, so they come from the public repo on jsDelivr instead
export const AS = (location.protocol === 'file:' ? 'https://cdn.jsdelivr.net/gh/Draita/forest-studio@main/' : '') + 'assets/';
