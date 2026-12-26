/* Render mode's noise filter on the processor, for checks: the network of Intel Open Image Denoise (rt_hdr_alb_nrm, 9 inputs) as node_modules/oidn-webgpu runs it, with the app's own weights (tools/headless/shims.mjs fetches them once). About 3 s for 96 x 96 pixels.
   color: linear rgb, albedo 0..1, normal -1..1 (0 = no surface), Float32Array of w * h * 3; w and h multiples of 16. */
import { readFileSync } from 'node:fs';
import { oidnWeights } from '../headless/shims.mjs';
const film = readFileSync(new URL('../../src/film.js', import.meta.url), 'utf8'), url = /OIDNW = '([^']+)'/.exec(film)[1] + 'rt_hdr_alb_nrm.tza';
const half = h => { const s = h & 0x8000 ? -1 : 1, e = (h >> 10) & 31, m = h & 1023; return e ? s * (1 + m / 1024) * 2 ** (e - 15) : (s * m) / 2 ** 24; };
const tza = b => {
 const T = {}, v = new DataView(b.buffer, b.byteOffset, b.length); let o = Number(v.getBigUint64(4, true)), n = v.getUint32(o, true); o += 4;
 while (n--) { const l = v.getUint16(o, true), name = b.toString('latin1', o + 2, o + 2 + l), d = b[o + 2 + l], s = []; o += 3 + l; for (let i = 0; i < d; i++, o += 4) s.push(v.getUint32(o, true)); o += d; const f = b[o] === 102, q = Number(v.getBigUint64(o + 1, true)); o += 9; T[name] = { s, d: Float32Array.from({ length: s.reduce((a, x) => a * x, 1) }, (_, i) => (f ? v.getFloat32(q + i * 4, true) : half(v.getUint16(q + i * 2, true)))) }; }
 return T;
};
const fw = y => (y <= 1.5794576e-6 ? 1412.83765 * y : y <= 0.0322087631 ? 1.64593172 * y ** 0.431384981 - 0.00294139609 : 0.192653254 * Math.log(y + 0.00626026094) + 0.998620152), iv = x => (x <= 0.00223151711 ? x / 1412.83765 : x <= 0.370974749 ? ((x + 0.00294139609) / 1.64593172) ** (1 / 0.431384981) : Math.exp((x - 0.998620152) / 0.192653254) - 0.00626026094), K = 1 / fw(65504);
export const denoiseCpu = async (color, albedo, normal, w, h) => {
 const W = tza(await oidnWeights(url, fetch)), n = w * h; let L = 0; for (let i = 0; i < n; i++) L += Math.log2(0.212671 * color[i * 3] + 0.71516 * color[i * 3 + 1] + 0.072169 * color[i * 3 + 2] + 1e-4) / n;
 const S = 0.18 / 2 ** L, conv = (name, { c, w, h, d }) => {
  const k = W[name + '.weight'], b = W[name + '.bias'].d, C = k.s[0], o = new Float32Array(C * w * h); if (k.s[1] !== c) throw new Error(name + ': ' + k.s[1] + ' channels, got ' + c);
  for (let q = 0; q < C; q++) { const O = o.subarray(q * w * h, (q + 1) * w * h).fill(b[q]); for (let p = 0; p < c; p++) for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) { const f = k.d[(q * c + p) * 9 + (j + 1) * 3 + i + 1]; for (let y = Math.max(0, -j); y < Math.min(h, h - j); y++) for (let x = Math.max(0, -i), e = Math.min(w, w - i), t = y * w, u = (p * h + y + j) * w + i; x < e; x++) O[t + x] += f * d[u + x]; } for (let i = 0; i < O.length; i++) if (O[i] < 0) O[i] = 0; }
  return { c: C, w, h, d: o };
 }, pool = ({ c, w, h, d }) => { const o = new Float32Array(c * w * h / 4), u = w / 2; for (let q = 0, i = 0; q < c; q++) for (let y = 0; y < h; y += 2) for (let x = 0; x < w; x += 2) { const p = (q * h + y) * w + x; o[i++] = Math.max(d[p], d[p + 1], d[p + w], d[p + w + 1]); } return { c, w: u, h: h / 2, d: o }; },
  up = ({ c, w, h, d }, s) => { const o = new Float32Array((c + s.c) * w * h * 4); for (let q = 0, i = 0; q < c; q++) for (let y = 0; y < h * 2; y++) for (let x = 0; x < w * 2; x++) o[i++] = d[(q * h + (y >> 1)) * w + (x >> 1)]; o.set(s.d, c * w * h * 4); return { c: c + s.c, w: w * 2, h: h * 2, d: o }; };
 const x = { c: 9, w, h, d: new Float32Array(9 * n) }; for (let i = 0; i < n; i++) for (let c = 0; c < 3; c++) x.d[c * n + i] = fw(Math.max(0, color[i * 3 + c]) * S) * K, x.d[(3 + c) * n + i] = albedo[i * 3 + c], x.d[(6 + c) * n + i] = normal[i * 3 + c] * 0.5 + 0.5;
 const p1 = pool(conv('enc_conv1', conv('enc_conv0', x))), p2 = pool(conv('enc_conv2', p1)), p3 = pool(conv('enc_conv3', p2)); let v = conv('enc_conv5b', conv('enc_conv5a', pool(conv('enc_conv4', p3))));
 [p3, p2, p1, x].forEach((s, i) => { v = conv(`dec_conv${4 - i}b`, conv(`dec_conv${4 - i}a`, up(v, s))); }); v = conv('dec_conv0', v);
 return Float32Array.from({ length: n * 3 }, (_, i) => iv(v.d[(i % 3) * n + Math.floor(i / 3)] / K) / S);
};
