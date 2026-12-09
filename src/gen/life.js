import * as THREE from 'three/webgpu';
import { mul, sstep, nrm3, add3, cross3 } from '../lib/util.js';
import { CARDV, CARDI } from './trees.js';
import { ropeSnow } from './snow.js';
import { bld } from './props.js';
import { createNoise2D } from 'simplex-noise';

// "nature details": textures and small plant meshes for the automatic life layer (animal tracks, litter under trees, plants poking through the snow).
// Placement lives in main.js (it needs the terrain); everything here is pure and cached.

// height field (N², metres) -> canvas normal map (tangent space, +v up as three expects with flipY)
const norCanvas = (N, Hf, px, k = 1) => { const c = Object.assign(document.createElement('canvas'), { width: N, height: N }), x = c.getContext('2d'), im = x.createImageData(N, N), d = im.data;
 for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) { const h = (a, b) => Hf[Math.min(N - 1, Math.max(0, b)) * N + Math.min(N - 1, Math.max(0, a))], dx = (h(i + 1, j) - h(i - 1, j)) / (2 * px) * k, dy = -(h(i, j + 1) - h(i, j - 1)) / (2 * px) * k, l = 1 / Math.hypot(dx, dy, 1), q = (j * N + i) * 4;
  d[q] = (-dx * l * .5 + .5) * 255; d[q + 1] = (-dy * l * .5 + .5) * 255; d[q + 2] = l * 255; d[q + 3] = 255; }
 x.putImageData(im, 0, 0); return c; };
const blur = (F, N, n) => { const t = new Float32Array(F.length); for (let p = 0; p < n; p++) for (const [a, b] of [[1, 0], [0, 1]]) { t.set(F); for (let j = 1; j < N - 1; j++) for (let i = 1; i < N - 1; i++) { const q = j * N + i, o = a + b * N; F[q] = (t[q - o] + t[q] * 2 + t[q + o]) / 4; } } };
const tex = (c, srgb) => { const t = new THREE.CanvasTexture(c); t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace; t.anisotropy = 8; return t; };
// cutout map: the canvas's transparent texels take snow colour (canvas alpha 0 stores black, which bleeds into the mips and turns distant cutouts black); rows flipped as CanvasTexture would
const cut = c => { const W = c.width, H = c.height, d = c.getContext('2d').getImageData(0, 0, W, H).data, o = new Uint8Array(W * H * 4); for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const i = (y * W + x) * 4, j = ((H - 1 - y) * W + x) * 4, a = d[i + 3]; o[j] = a ? d[i] : 232; o[j + 1] = a ? d[i + 1] : 236; o[j + 2] = a ? d[i + 2] : 242; o[j + 3] = a; }
 const t = new THREE.DataTexture(o, W, H); t.colorSpace = THREE.SRGBColorSpace; t.generateMipmaps = true; t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter; t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping; t.anisotropy = 8; t.needsUpdate = true; return t; };

// animal prints, 3 species (columns: fox, deer, hare) × 3 ages (rows: crisp, softened, half snowed in); a cell spans the quad PRINT[sp].q metres, forward = +v
// fox: one oval print (4 toes + pad) on a straight dotted line; deer: a slot pair (hind foot registering in the fore), cloven halves; hare: the 4-print group, long hind feet ahead side by side, fore feet behind in line
export const PRINT = { fox: { c: 0, q: .14, step: .33 }, deer: { c: 1, q: .2, step: .56 }, hare: { c: 2, q: .44, step: 1.35 } };
let PA; export const printAtlas = () => PA ??= (() => {
 const N = 128, A = 3 * N, cv = Object.assign(document.createElement('canvas'), { width: A, height: A }), ncv = Object.assign(document.createElement('canvas'), { width: A, height: A }), cx = cv.getContext('2d'), nx = ncv.getContext('2d'), r = mul(77);
 const ell = (X, Y, x0, y0, rx, ry, a = 0) => { const u = X - x0, v = Y - y0, c = Math.cos(a), s = Math.sin(a); return Math.hypot((u * c + v * s) / rx, (v * c - u * s) / ry); };
 const shapes = { // [x, y, rx, ry, depth, rot] in cell units (-1..1)
  fox: () => [[0, -.18, .3, .26, 1], [-.2, .2, .12, .15, .8], [.2, .2, .12, .15, .8], [-.08, .45, .11, .14, .85], [.08, .45, .11, .14, .85]],
  deer: () => [[-.13, .1, .13, .42, 1, -.08], [.13, .1, .13, .42, 1, .08], [-.11, -.2, .12, .36, .7, -.1], [.15, -.15, .12, .36, .7, .1]],
  hare: () => [[-.2, .42, .1, .32, 1], [.2, .38, .1, .3, 1], [.02, -.25, .1, .12, .8], [-.04, -.62, .1, .12, .8]] };
 Object.entries(shapes).forEach(([sp, f], col) => { const P = f();
  for (let row = 0; row < 3; row++) { const age = row / 2, Hf = new Float32Array(N * N);
   for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) { const X = (i + .5) / N * 2 - 1, Y = 1 - (j + .5) / N * 2; let h = 0;
    for (const [x0, y0, rx, ry, dp, a = 0] of P) { const e = ell(X, Y, x0, y0, rx * (1 + age * .25), ry * (1 + age * .2), a) + (r() - .5) * .08 * (1 - age); h = Math.min(h, -dp * (1 - age * .55) * sstep(1.05, .55 - age * .3, e)); h = Math.max(h, h < -1e-3 ? h : .22 * dp * (1 - age * .7) * Math.exp(-(((e - 1.2) / .18) ** 2))); }
    Hf[j * N + i] = h * .03; } // ~3 cm deep fresh
   blur(Hf, N, 1 + row * 4);
   const c = norCanvas(N, Hf, PRINT[sp].q / N, 1); nx.drawImage(c, col * N, row * N);
   const im = cx.createImageData(N, N), d = im.data, mx = Math.max(1e-6, ...Hf.map(v => -v));
   for (let q = 0; q < N * N; q++) { const t = Math.max(0, -Hf[q]) / mx, o = 1 - .4 * t ** .7 * (1 - age * .4); d[q * 4] = o * 235; d[q * 4 + 1] = o * 243; d[q * 4 + 2] = Math.min(255, o * 255 + 8); d[q * 4 + 3] = Math.abs(Hf[q]) > mx * .05 ? 255 : 0; }
   cx.putImageData(im, col * N, row * N); } });
 return { map: cut(cv), nor: tex(ncv) };
})();

// ground litter patches, 4×4 atlas of 256 px cells (~0.8 m, 320 px/m): each an irregular noisy blob whose items thin out toward its ragged rim (no disc, no square), so patches
// laid over each other read as one uneven litter layer. Cells 0-11 conifer (needle sprinkles, twigs, bark flakes, a few drop pits), 12-15 broadleaf (leaf bits, twigs, seeds)
let LA; export const litterAtlas = () => LA ??= (() => {
 const N = 256, A = 4 * N, cv = Object.assign(document.createElement('canvas'), { width: A, height: A }), x = cv.getContext('2d'), Hf = new Float32Array(A * A), r = mul(4711), n2 = createNoise2D(mul(4712));
 for (let q = 0; q < 16; q++) { const ox = (q & 3) * N, oy = (q >> 2) * N, bl = q >= 12, ty = q % 4, o = r() * 99, sk = .7 + r() * .6;
  const den = (px, py) => { const u = (px - ox) / N * 2 - 1, v = (py - oy) / N * 2 - 1; return sstep(0, .45, 1 - Math.hypot(u * sk, v / sk) / .92 + .5 * n2(u * 1.6 + o, v * 1.6) + .25 * n2(u * 4 + o, v * 4 - o)); };
  const dot = (n, f) => { for (let k = 0; k < n; k++) { const px = ox + 8 + r() * (N - 16), py = oy + 8 + r() * (N - 16), d = den(px, py); if (r() < d) f(px, py, d); } };
  x.save(); x.beginPath(); x.rect(ox, oy, N, N); x.clip();
  if (!bl && ty === 3) for (let k = 0; k < 2; k++) { const px = ox + N / 2 + (r() - .5) * N * .4, py = oy + N / 2 + (r() - .5) * N * .4, R = 14 + r() * 14; // drop pits: snow-coloured, depth in the normal map
   x.fillStyle = 'rgb(232,236,242)'; x.beginPath(); x.arc(px, py, R * 1.25, 0, 6.283); x.fill();
   for (let j = -R * 1.3 | 0; j <= R * 1.3; j++) for (let i = -R * 1.3 | 0; i <= R * 1.3; i++) { const e = Math.hypot(i, j) / R, X = px + i | 0, Y = py + j | 0; if (X >= 0 && Y >= 0 && X < A && Y < A) Hf[Y * A + X] = Math.min(Hf[Y * A + X], -.03 * Math.max(0, 1 - e * e) + .004 * Math.exp(-(((e - 1.1) / .12) ** 2))); } }
  dot(bl ? 250 : [2400, 1300, 900, 700][ty], (px, py) => { const a = r() * 6.283, L = 4 + r() * 4, t = .3 + r() * .5, g = r() < .15; x.strokeStyle = g ? `rgb(${60 * t + 30 | 0},${80 * t + 30 | 0},${50 * t + 20 | 0})` : `rgb(${(.38 + r() * .2) * t * 255 | 0},${(.26 + r() * .1) * t * 255 | 0},${.14 * t * 255 | 0})`; x.lineWidth = 1.4; x.beginPath(); x.moveTo(px, py); x.lineTo(px + Math.cos(a) * L, py + Math.sin(a) * L); x.stroke(); }); // needles (a few still green)
  dot([30, 110, 40, 25][ty] * (bl ? 1.4 : 1), (px, py) => { let a = r() * 6.283, X = px, Y = py; const st = 3 + r() * 5; x.strokeStyle = `rgb(${50 + r() * 35 | 0},${40 + r() * 22 | 0},${32 + r() * 14 | 0})`; x.lineWidth = 1.2 + r() * 2.2; x.beginPath(); x.moveTo(X, Y); for (let s = 0, n = 2 + r() * 6 | 0; s < n; s++) { a += (r() - .5) * .7; X += Math.cos(a) * st; Y += Math.sin(a) * st; x.lineTo(X, Y); if (r() < .3) { x.moveTo(X, Y); x.lineTo(X + Math.cos(a + 1) * st * .8, Y + Math.sin(a + 1) * st * .8); x.moveTo(X, Y); } } x.stroke(); }); // twigs
  dot(bl ? 260 : [80, 120, 420, 60][ty], (px, py) => { const R = 2 + r() * (bl ? 6 : 4), a = r() * 6.283; x.fillStyle = bl ? `rgb(${105 + r() * 50 | 0},${70 + r() * 30 | 0},${40 + r() * 10 | 0})` : `rgb(${80 + r() * 45 | 0},${46 + r() * 20 | 0},${28 + r() * 12 | 0})`; x.beginPath(); for (let v = 0; v < 6; v++) { const b = a + v * 1.047, rr = R * (.5 + r() * .7); x.lineTo(px + Math.cos(b) * rr * 1.5, py + Math.sin(b) * rr); } x.fill(); }); // bark flakes / leaf bits
  if (bl) dot(80, (px, py) => { x.fillStyle = `rgb(${120 + r() * 30 | 0},${95 + r() * 20 | 0},${60 | 0})`; x.beginPath(); x.ellipse(px, py, 1.5, 3, r() * 3, 0, 6.283); x.fill(); }); // seeds, catkin scales
  x.restore(); }
 blur(Hf, A, 2); return { map: cut(cv), nor: tex(norCanvas(A, Hf, 1 / 320, 1)) };
})();

const V3 = THREE.Vector3, SN = [.8, .82, .85], mix = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);
// bent-over dead bracken frond: a stalk arching out and down, fronds of pinnae (flat ribbons) rusty brown, the tip lying on the snow (≈150-250 tris)
export function fernGeo(seed) {
 const r = mul(seed * 97 + 3), B = bld();
 for (let s = 0, n = 2 + r() * 3 | 0; s < n; s++) {
  const a = r() * 6.283, H = .35 + r() * .35, bend = .6 + r() * .5, c = [], m = 7, cb = [.3 + r() * .08, .17 + r() * .04, .08];
  for (let k = 0; k <= m; k++) { const t = k / m, out = Math.sin(t * bend * 1.9) * H * .9, up = H * Math.sin(Math.PI * .5 * Math.min(1, t * 1.6)) * (1 - t * t * bend * .9); c.push(new V3(Math.cos(a) * out, Math.max(.02, up), Math.sin(a) * out)); }
  B.rib(c, () => new V3(-Math.sin(a), 0, Math.cos(a)), k => .006 * (1 - k / m) + .002, () => cb.map(v => v * .8));
  for (let k = 2; k < m; k++) { const p = c[k], t = c[k + 1].clone().sub(c[k - 1]).normalize(), sd = new V3(-Math.sin(a), 0, Math.cos(a)), L = .11 * (1 - (k - 2) / m) + .03;
   for (const sg of [-1, 1]) { const d = sd.clone().multiplyScalar(sg).addScaledVector(t, .4).add(new V3(0, -.35 - r() * .3, 0)).normalize(), q = [p, p.clone().addScaledVector(d, L * .5), p.clone().addScaledVector(d, L).add(new V3(0, -.02, 0))]; q.forEach(v => v.y = Math.max(.01, v.y));
    const cc = mix(cb, [.42, .3, .18], r() * .5); B.rib(q, () => t.clone(), j => j === 2 ? 0 : .035 * (1 - j * .35), j => mix(cc, SN, j === 0 && r() < .3 ? .6 : 0), .3); } }
 }
 return B.geo();
}
// bramble: a few arching stems (thin purple-brown tubes) curving back down into the snow, a couple of hanging dead leaves (≈200 tris)
export function brambleGeo(seed) {
 const r = mul(seed * 131 + 7), B = bld();
 for (let s = 0, n = 2 + r() * 3 | 0; s < n; s++) { const a = r() * 6.283, L = .6 + r() * .9, H = .25 + r() * .3, c = [], m = 8, cc = [.2 + r() * .06, .08 + r() * .03, .1 + r() * .04];
  for (let k = 0; k <= m; k++) { const t = k / m; c.push(new V3(Math.cos(a) * L * t, Math.max(.0, H * Math.sin(Math.PI * t) * (1.1 - t * .4) - .03), Math.sin(a) * L * t)); }
  B.tube(c, k => .005 * (1 - k / m * .6), 3, (k, nn) => mix(cc, SN, sstep(.6, 1, nn.y) * .5));
  for (let k = 2; k < m; k += 2) if (r() < .5) { const p = c[k], d = new V3(r() - .5, -1, r() - .5).normalize(); B.rib([p, p.clone().addScaledVector(d, .03), p.clone().addScaledVector(d, .06)], () => new V3(Math.cos(a), 0, Math.sin(a)), j => [.02, .03, 0][j], () => [.25, .14, .07], .3); }
 }
 return B.geo();
}
// young spruce (0.8-1.6 m, base at y 0, to be sunk into the snow): leader + whorls of drooping shoots as dark needle ribbons, snow loading their upper side (≈300-450 tris)
// small spruce poking through the snow: thin wood, the conifer needle atlas on small V-folded cards (alternating along each branch, angled forward and pitched up so
// they shingle instead of cutting through each other), rounded snow pillows (ropeSnow) on the upper faces scaled by the snow amount sn. Returns { c: cards, w: wood, s: snow }
export function spruceGeo(seed, sn = 0) {
 const r = mul(seed * 173 + 11), B = bld(), H = .9 + r() * .7, nw = 6 + r() * 3 | 0, top = new V3(0, H, 0), Y = [0, 1, 0], CP = [], CU = [], CI = [], SN_ = { P: [], I: [], U: [] };
 const card = (p, d, len) => {
  const s = nrm3(Math.abs(d[1]) > .95 ? [1, 0, 0] : cross3(d, Y)), wid = len * .83, vm = (r() * 4 | 0) / 4, m = r() < .5 ? 1 : -1, g = CP.length / 3;
  let n = nrm3(cross3(s, d)); if (n[1] < 0) n = n.map(v => -v);
  for (const [x, y] of [[-.5, 0], [0, 0], [.5, 0], [-.5, 1], [0, 1], [.5, 1]]) { CP.push(...add3(add3(add3(add3(p, s, x * wid), d, y * len), n, x ? 0 : y * wid * .12), Y, -y * len * .05)); CU.push((m * x + .5) / 4 + vm, y); }
  CI.push(...CARDI.map(i => g + i));
 };
 B.tube([new V3(0, 0, 0), new V3(0, H * .5, 0), top], k => .025 * (1 - k * .45), 4, () => [.15, .11, .08]);
 for (let w = 0; w < nw; w++) { const t = (w + .5 + (r() - .5) * .7) / nw, y = H * (.15 + .8 * t), L = ((1 - t) * H * .45 + .08) * (.7 + .6 * r()), nb = 4 + r() * 3 | 0, a0 = r() * 6.283; // uneven whorl spacing and length; some shoots missing or browsed short
  for (let b = 0; b < nb; b++) {
   if (r() < .12) continue;
   const a = a0 + b / nb * 6.283 + (r() - .5) * .7, d = [Math.cos(a), 0, Math.sin(a)], sd = [-d[2], 0, d[0]], Lq = L * (r() < .15 ? .5 : .75 + .4 * r()), dr = .6 + .8 * r(), P = q => [d[0] * Lq * q, y - Lq * (.15 * q + .2 * q * q) * dr, d[2] * Lq * q], T = q => nrm3(add3(d, Y, -(.15 + .4 * q)));
   B.tube([0, .5, 1].map(q => new V3(...P(q))), k => .008 * (1 - k * .7), 3, () => [.15, .11, .08]);
   const cl = .18 + .06 * r(); let side = r() < .5 ? 1 : -1, lift = 0;
   for (let q = .15; q < .98; q += cl * .4 / Lq) { const tq = T(q); for (const sg of [side, -side]) { card(add3(P(q), Y, lift), nrm3(add3(add3(tq, sd, sg * (.6 + .3 * r())), Y, .2)), cl * (1.05 - .3 * q)); lift += .002; } side = -side; } // a pair per step, the two diverge from a shared base: no crossing
   card(add3(P(.95), Y, lift), nrm3(add3(T(1), Y, .15)), cl);
   if (sn > .05) ropeSnow([0, .33, .66, 1].map(q => { const W = sn * (.025 + .02 * (1 - q)) * (Lq / .3 + .3) * (q > 0 && q < 1) * (.6 + .6 * r()); return [...add3(P(q), Y, .025), T(q), W, W * (.5 + .3 * sn), .01]; }), [0, 1.2, 1.94, 3.14, 4.71], sstep(.3, 1, sn), SN_);
  } }
 card(top.toArray(), Y, .2);
 const mk = (P, U, I) => { if (!I.length) return null; const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(U, 2)); g.setIndex(I); g.computeVertexNormals(); return g; };
 const c = mk(CP, CU, CI); c.userData.cardV = CARDV;
 return { c, w: B.geo(), s: mk(SN_.P, SN_.U, SN_.I) };
}
