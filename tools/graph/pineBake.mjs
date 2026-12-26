/* node tools/graph/pineBake.mjs <out file> <preset> <scale> : the grown pines of a window layer baked as forest.js bakeHemi does it, on the processor: the app's own trees (needleReal.mjs: real geometry, real needle atlas), its baked snow, needle cut, colours, blending, 4 samples a texel and texels
   a metre, seen from the frames of the 8 x 8 hemisphere that farStands.js composes from. Written with v8.serialize: [{ hw, hh, yc, h, cw, ch, frames: { 'i,j': [colour, normal] (premultiplied linear rgba, row 0 = the top) } }], the pines the forest's shapes take
   (forest.js pick: the first and the sixth lightest of twelve). standCards.mjs runs it once and keeps the file in the temp folder. Left out: the bark photo (its mean) and the grown snow's own texture */
import fs from 'node:fs';
import v8 from 'node:v8';
import { loadReal } from './needleReal.mjs';
import { potential, thresholdFor, thresholdAt, SHARE, SNOW_LIN, cover } from '../../src/macro/pineSnow.js';
import { elevFrames, HG } from './standCards.mjs';
const [out, preset, scale] = process.argv.slice(2), { frostTex, REAL, groupVariant } = await loadReal(), { noFoot } = await import('../../src/gen/lod.js');
const LEAF = [0x56, 0x60, 0x4a].map(v => ((v / 255 + 0.055) / 1.055) ** 2.4), LIFT = [5, 5, 4.9], BARK = [0.16, 0.14, 0.12].map(v => v * 0.6), SNOW = [0.8, 0.83, 0.88]; /* leaf: main.js KIND.trees; LIFT, BARK: forest.js LIFT, PINE_BARK over the fir scan's mean */
const lin = Float32Array.from({ length: 256 }, (_, i) => { const v = i / 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }), ss = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
/* the needle atlas and the snow's cover, both as linear float mips: level 0 to 7 */
const M0 = frostTex().mipmaps, pot = potential(M0[0].data, M0[0].width, M0[0].height), THR = thresholdAt(thresholdFor(pot, SHARE[0]), thresholdFor(pot, SHARE[1]), 0.5);
const covMips = (() => { let w = M0[0].width, h = M0[0].height, d = new Float32Array(w * h); for (let i = 0; i < d.length; i++) d[i] = pot.al[i] >= 0.5 ? cover(pot.P[i], THR) : 0; const l = [{ w, h, d }]; while (w > 4 && h > 4) { const W = w >> 1, H = h >> 1, e = new Float32Array(W * H); for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) e[y * W + x] = (d[2 * y * w + 2 * x] + d[2 * y * w + 2 * x + 1] + d[(2 * y + 1) * w + 2 * x] + d[(2 * y + 1) * w + 2 * x + 1]) / 4; l.push({ w: (w = W), h: (h = H), d: (d = e) }); } return l; })();
const o5 = new Float32Array(5);
const tap = (l, u, v, k) => { const m = M0[l], c = covMips[l], x = u * m.width - 0.5, y = v * m.height - 0.5, i = Math.floor(x), j = Math.floor(y), a = x - i, b = y - j;
 for (const [X, Y, g] of [[i, j, (1 - a) * (1 - b)], [i + 1, j, a * (1 - b)], [i, j + 1, (1 - a) * b], [i + 1, j + 1, a * b]]) { const q = Math.min(m.height - 1, Math.max(0, Y)) * m.width + (((X % m.width) + m.width) % m.width); for (let n = 0; n < 3; n++) o5[n] += k * g * lin[m.data[q * 4 + n]]; o5[3] += (k * g * m.data[q * 4 + 3]) / 255; o5[4] += k * g * (c?.d[q] ?? 0); } };
const SS = 2; /* 2 x 2 = the bake's 4 samples a texel (its texture is read once a texel: the level is the texel's) */
function bake(v) {
 const parts = [[v.b, 'bark'], [v.s && noFoot(v.s), 'snow'], [v.co, 'cone'], [v.l, 'leaf']].filter(([g]) => g?.attributes.position.count);
 let y0 = 1e9, y1 = -1e9, rm = 0;
 for (const [g] of parts) { const a = g.attributes.position.array; for (let i = 0; i < a.length; i += 3) (y0 = Math.min(y0, a[i + 1])), (y1 = Math.max(y1, a[i + 1])), (rm = Math.max(rm, Math.hypot(a[i], a[i + 2]))); }
 const h = y1 - y0, yc = y0 + h / 2, hw = rm * 1.08, hh = Math.hypot(h / 2, hw) * 1.02, ppm = Math.min(12, Math.sqrt(1.7e6 / (HG * HG * 4 * hw * hh))), cw = Math.max(8, Math.round(2 * hw * ppm)), ch = Math.max(8, Math.round(2 * hh * ppm)), frames = {}, W = cw * SS, H = ch * SS;
 for (const [i, j, d] of elevFrames().flat()) {
  if (frames[i + ',' + j]) continue;
  const l = Math.hypot(d[2], d[0]) || 1, r = [d[2] / l, 0, -d[0] / l], u = [d[1] * r[2] - d[2] * r[1], d[2] * r[0] - d[0] * r[2], d[0] * r[1] - d[1] * r[0]], C = new Float32Array(W * H * 4), N = new Float32Array(W * H * 4), Z = new Float32Array(W * H).fill(-1e9);
  const dot = (a, o, q) => a[o] * q[0] + a[o + 1] * q[1] + a[o + 2] * q[2];
  for (const [g, kind] of parts) {
   const P = g.attributes.position.array, Q = g.attributes.normal.array, U = g.attributes.uv?.array, K = g.attributes.color?.array, I = g.index?.array ?? Uint32Array.from({ length: P.length / 3 }, (_, i) => i), leaf = kind === 'leaf', cs = g.attributes.color?.itemSize ?? 3;
   for (let t = 0; t < I.length; t += 3) {
    const v3 = [I[t], I[t + 1], I[t + 2]], X = v3.map(n => (dot(P, n * 3, r) / hw / 2 + 0.5) * W), Y = v3.map(n => (0.5 - ((P[n * 3] * u[0] + (P[n * 3 + 1] - yc) * u[1] + P[n * 3 + 2] * u[2]) / hh / 2)) * H), D = v3.map(n => dot(P, n * 3, d));
    const den = (Y[1] - Y[2]) * (X[0] - X[2]) + (X[2] - X[1]) * (Y[0] - Y[2]); if (Math.abs(den) < 1e-9) continue;
    let lod = 0; if (leaf) { const df = k => { const a = v3.map(n => U[n * 2 + k]); return [((Y[1] - Y[2]) * a[0] + (Y[2] - Y[0]) * a[1] + (Y[0] - Y[1]) * a[2]) / den, ((X[2] - X[1]) * a[0] + (X[0] - X[2]) * a[1] + (X[1] - X[0]) * a[2]) / den]; }, [ux, uy] = df(0), [vx, vy] = df(1), a = Math.hypot(ux * M0[0].width, vx * M0[0].height) * SS, b = Math.hypot(uy * M0[0].width, vy * M0[0].height) * SS; lod = Math.min(M0.length - 1, Math.max(0, Math.log2(Math.max(Math.min(a, b), Math.max(a, b) / 8, 1e-6)))); }
    const x0 = Math.max(0, Math.floor(Math.min(...X))), x1 = Math.min(W - 1, Math.ceil(Math.max(...X))), ya = Math.max(0, Math.floor(Math.min(...Y))), yb = Math.min(H - 1, Math.ceil(Math.max(...Y)));
    for (let y = ya; y <= yb; y++) for (let x = x0; x <= x1; x++) {
     const l0 = ((Y[1] - Y[2]) * (x + 0.5 - X[2]) + (X[2] - X[1]) * (y + 0.5 - Y[2])) / den, l1 = ((Y[2] - Y[0]) * (x + 0.5 - X[2]) + (X[0] - X[2]) * (y + 0.5 - Y[2])) / den, l2 = 1 - l0 - l1; if (l0 < 0 || l1 < 0 || l2 < 0) continue;
     const o = y * W + x, z = l0 * D[0] + l1 * D[1] + l2 * D[2]; if (z < Z[o]) continue;
     const at = (A, k, n = 3) => l0 * A[v3[0] * n + k] + l1 * A[v3[1] * n + k] + l2 * A[v3[2] * n + k];
     let a = 1, c;
     if (leaf) {
      o5.fill(0); const uu = at(U, 0, 2), vv = at(U, 1, 2), f = Math.floor(lod), e = lod - f; tap(f, uu, vv, 1 - e); if (e) tap(Math.min(M0.length - 1, f + 1), uu, vv, e);
      a = ss(0.1, 0.32, o5[3]); if (a < 0.004) continue;
      const vc = [0, 1, 2].map(k => Math.max(0.02, at(K, k, cs))), g3 = 0.2126 * vc[0] + 0.7152 * vc[1] + 0.0722 * vc[2], s = o5[4]; 
      c = [0, 1, 2].map(k => { const b = LEAF[k] * LIFT[k] * vc[k] * o5[k]; return b + (SNOW_LIN[k] * g3 - b) * s; });
     } else { c = kind === 'snow' ? SNOW : BARK; if (kind === 'bark' && K) c = c.map((q, k) => q * at(K, k, cs)); Z[o] = z; }
     let n = [at(Q, 0), at(Q, 1), at(Q, 2)]; n = [dot(n, 0, r), dot(n, 0, u), dot(n, 0, d)]; const q = (n[2] < 0 ? -1 : 1) / (Math.hypot(...n) || 1);
     for (let k = 0; k < 3; k++) (C[o * 4 + k] = C[o * 4 + k] * (1 - a) + c[k] * a), (N[o * 4 + k] = N[o * 4 + k] * (1 - a) + (n[k] * q * 0.5 + 0.5) * a);
     C[o * 4 + 3] = N[o * 4 + 3] = C[o * 4 + 3] * (1 - a) + a;
    }
   }
  }
  const down = A => { const q = new Float32Array(cw * ch * 4); for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) for (let k = 0; k < 4; k++) q[(Math.floor(y / SS) * cw + Math.floor(x / SS)) * 4 + k] += A[(y * W + x) * 4 + k] / SS / SS; return q; };
  frames[i + ',' + j] = [down(C), down(N)];
 }
 return { hw, hh, yc: yc - y0, h, cw, ch, frames };
}
const real = REAL[preset] ?? 12, hw = real * +scale, q = hw < 3 ? 10 : 2, hh = Math.abs(+scale - 1) > 0.15 ? Math.round(hw * q) / q : 0, host = { needleTex: () => ({}), frostTex, twigTex: () => ({ map: {} }) };
const trees = Array.from({ length: 12 }, (_, i) => groupVariant({ preset, snow: 0.5, twigs: 1.3, branches: 1, leaves: true, scale: +scale }, 1 + 17 * i, hh, null, host)).filter(v => v?.l), n = g => g?.index?.count ?? g?.attributes.position.count ?? 0, tri = v => n(v.b) + n(v.l) + n(v.s) + n(v.co);
trees.sort((a, b) => tri(a) - tri(b));
fs.writeFileSync(out, v8.serialize([trees[0], trees[5]].map(bake)));
