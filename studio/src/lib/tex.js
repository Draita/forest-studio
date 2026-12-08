import * as THREE from 'three/webgpu';
import { createNoise4D } from 'simplex-noise';
import { mul, sstep } from './util.js';

export function normTex(N, f, k = 2) {
 const n4 = createNoise4D(mul(N + k * 97)), h = new Float32Array(N * N), T = 6.2832, c = Object.assign(document.createElement('canvas'), { width: N, height: N }), x = c.getContext('2d'), id = x.createImageData(N, N);
 for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) { const a = i / N * T, b = j / N * T; h[j * N + i] = f((u, v, s = 1) => n4(Math.cos(a) * u * s, Math.sin(a) * u * s, Math.cos(b) * v * s, Math.sin(b) * v * s), i / N, j / N); }
 return hNorm(N, h, k);
}
export function hNorm(N, h, k) {
 const c = Object.assign(document.createElement('canvas'), { width: N, height: N }), x = c.getContext('2d'), id = x.createImageData(N, N);
 for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
  const H_ = (a, b) => h[((b + N) % N) * N + (a + N) % N], dx = (H_(i - 1, j) - H_(i + 1, j)) * k, dy = (H_(i, j - 1) - H_(i, j + 1)) * k, l = Math.hypot(dx, dy, 1), o = (j * N + i) * 4;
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
  for (let y = -3; y <= 3; y++) for (let x = -w / 2; x <= w / 2; x++) { const f = (1 - (2 * x / w) ** 6) * Math.exp(-(((y - x * sl) / t) ** 2) * 2); if (f > .02) ink(Math.round(cx + x), Math.round(cy + y), [.3, .27, .25], f * dk, .35); }
 }
 for (let k = 0; k < 22; k++) { // black patches: wide, thin, jagged but crisp-edged
  const cx = r() * N, cy = r() * N, w = 25 + r() ** 1.5 * 120, t = 3 + r() * 10, s = r() * 50;
  for (let y = -t * 1.6; y <= t * 1.6; y++) for (let x = -w; x <= w; x++) { const i = Math.round(cx + x), j = Math.round(cy + y), d = (x / w) ** 2 * 4 + (y / t) ** 2 * 1.5 + .6 * nz(W(i), W(j), 10 + s % 9, 6) + .12 * nz(W(i), W(j), 30, 25); if (d < 1) ink(i, j, [.07, .065, .06], sstep(1, .93, d), .5 + .4 * nz(W(i), W(j), 50, 90)); }
 }
 const c = Object.assign(document.createElement('canvas'), { width: N, height: N }), x = c.getContext('2d'), id = x.createImageData(N, N);
 for (let q = 0; q < N * N; q++) id.data.set([...[0, 1, 2].map(d => Math.min(255, C[q * 3 + d] * 255) | 0), 255], q * 4);
 x.putImageData(id, 0, 0); const t = new THREE.CanvasTexture(c), nt = hNorm(N, h, 3);
 for (const z of [t, nt]) { z.wrapS = z.wrapT = THREE.RepeatWrapping; z.repeat.set(2, 1.5); } t.colorSpace = THREE.NoColorSpace; return { n: nt, c: t, s: .8 };
}
