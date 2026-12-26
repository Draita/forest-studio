/* The far ring (src/macro/ring.js, past 5 km) in a crop of the 1200 x 800 picture of a camera, without a graphics card: the ring's own source run on the processor, as Live draws it and as Render mode reads its maps (ringPlan.js), beside the state before (two maps of 4096 px round the
   whole circle, no normal, no pre-filter). Light: the sun with the mesh's own shade in Render, the sky; no fog, no clouds. Used by macro-tracer-ring-check.mjs.
   node tools/graph/ringPicture.mjs <view | scene.json> <x0,y0,x1,y1> <out.png> : Live, before, now, one under the other */
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';
import * as THREE from 'three';
import { world, agx } from './aerialGround.mjs';
import { tsl, compile } from './tslcpu.mjs';
import { ptGround, CAMS, NEAR_CAMS } from './ptGround.mjs';
import { horizonGrid } from '../../src/macro/horizon.js';
import { ringPlan } from '../../src/macro/ringPlan.js';
import { sharpRule } from '../../src/macro/bakeSharp.js';
import { input } from './tslcpu.mjs';
const W = 1200, H = 800, SS = 2, P1 = 1040, SIDE = 260, BN = 1024, unit = v => { const l = Math.hypot(...v) || 1; return v.map(c => c / l); }, dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
/* the state before: the relief's light on rock in the sun as a factor of the colour */
export const OLD = [['float(1), sh.mul(smoothstep(0, 0.12, nl))', 'g.mul(nW.dot(sunU).max(0)).add(1).div(g.mul(nl.max(0)).add(1)), sh.mul(smoothstep(0, 0.12, nl))']];
export async function ringPicture(cam, [x0, y0, x1, y1], { scene = null, modes = ['live', 'old', 'new'] } = {}) {
 const root = path.resolve(import.meta.dirname, '../..'), G = ptGround(...cam), { B, p, wx, wz } = G, o = [p.x, p.y, p.z], w = await world(root, { scene, photo: true, view: { tanV: B.tanV, h: H } }), hz = horizonGrid({ seed: 1 }, w.g, wx, wz), cw = x1 - x0, ch = y1 - y0;
 w.camP.value.set(...o);
 const eye = tsl.uniform(new THREE.Vector3(...o)), R0 = await w.ring(hz), geo = R0.made(), R1 = await w.ring(hz, OLD), g1 = R1.made(), A = Object.fromEntries(['position', 'normal', 'amp', 'fw', 'shade'].map(k => [k, geo.attributes[k].array])), I = geo.index.array, RAD = R0.RAD, plan = ringPlan(A.position, A.normal, I, p, G.vis, G.Wp, { split: 16000, cx: -wx, cz: -wz, fwd: B.fwd });
 const mk = (R, tr) => { const m = R.ringLook(tr); return compile({ col: m.colorNode, ...((m.normalNode ?? m.bakeNormalView) && { nrm: m.normalNode ?? m.bakeNormalView }) }); }, runs = { live: mk(R0), new: mk(R0, eye), old: mk(R1, eye) };
 /* what every sample of the crop shows: the ring's triangle, or nothing where nearer ground stands in front */
 const sw = cw * SS, sh = ch * SS, zb = new Float32Array(sw * sh).fill(1e9), hit = new Int32Array(sw * sh).fill(-1), bar = new Float32Array(sw * sh * 2);
 const draw = (P, I, n0, n1, ring) => {
  for (let k = n0; k < n1; k++) {
   const v = [0, 1, 2].map(i => { const e = I[k * 3 + i] * 3, d = [P[e] - o[0], P[e + 1] - o[1], P[e + 2] - o[2]], z = dot(d, B.fwd); return [(((dot(d, B.right) / z / B.tanH + 1) * W) / 2 - x0) * SS, (((1 - dot(d, B.up) / z / B.tanV) * H) / 2 - y0) * SS, z]; }); if (v.some(q => q[2] < 1)) continue;
   const [X, Y] = [0, 1].map(c => v.map(q => q[c])), ar = (X[1] - X[0]) * (Y[2] - Y[0]) - (X[2] - X[0]) * (Y[1] - Y[0]); if (!ar) continue;
   for (let j = Math.max(0, Math.floor(Math.min(...Y))); j <= Math.min(sh - 1, Math.max(...Y)); j++) for (let i = Math.max(0, Math.floor(Math.min(...X))); i <= Math.min(sw - 1, Math.max(...X)); i++) {
    const a = i + 0.5, b = j + 0.5, w1 = ((a - X[0]) * (Y[2] - Y[0]) - (X[2] - X[0]) * (b - Y[0])) / ar, w2 = ((X[1] - X[0]) * (b - Y[0]) - (a - X[0]) * (Y[1] - Y[0])) / ar, w0 = 1 - w1 - w2; if (w0 < 0 || w1 < 0 || w2 < 0) continue;
    const z = 1 / (w0 / v[0][2] + w1 / v[1][2] + w2 / v[2][2]), n = j * sw + i; if (z >= zb[n]) continue; zb[n] = z; hit[n] = ring ? k : -1; bar[n * 2] = (z * w1) / v[1][2]; bar[n * 2 + 1] = (z * w2) / v[2][2];
   }
  }
 };
 draw(G.P, G.I, 0, G.nC, false); draw(A.position, I, 0, I.length / 3, true);
 const mix = (a, w, k, b1, b2) => { const [i, j, l] = [I[k * 3], I[k * 3 + 1], I[k * 3 + 2]]; return Array.from({ length: w }, (_, c) => a[i * w + c] * (1 - b1 - b2) + a[j * w + c] * b1 + a[l * w + c] * b2); }, face = k => { const [a, b, c] = [0, 1, 2].map(i => mix(A.position, 3, k, +(i === 1), +(i === 2))), u = b.map((v, i) => v - a[i]), v = c.map((q, i) => q - a[i]); return unit([u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]]); };
 /* the ring's rule at a list of { pos: [3 places: here, right, down], k, b1, b2 } */
 const rule = (run, list) => {
  const out = [];
  for (let s = 0; s < list.length; s += BN) {
   const ins = Object.fromEntries([['p', 3], ['nw', 3], ['amp', 4], ['fw', 1], ['shade', 1]].map(([k, n]) => [k, Array.from({ length: n }, () => new Float64Array(3 * BN))]));
   for (let i = 0; i < BN; i++) { const q = list[Math.min(list.length - 1, s + i)], a = { nw: unit(mix(A.normal, 3, q.k, q.b1, q.b2)), amp: mix(A.amp, 4, q.k, q.b1, q.b2), fw: mix(A.fw, 1, q.k, q.b1, q.b2), shade: mix(A.shade, 1, q.k, q.b1, q.b2) }; for (let l = 0; l < 3; l++) { for (let c = 0; c < 3; c++) ins.p[c][i + l * BN] = q.pos[l][c]; for (const k in a) a[k].forEach((v, c) => (ins[k][c][i + l * BN] = v)); } }
   const r = run(ins, BN), get = (a, i) => [0, 1, 2].map(c => (a[c] ?? a[0])[i]); for (let i = 0; i < Math.min(BN, list.length - s); i++) out.push({ col: get(r.col, i), nrm: r.nrm ? unit(get(r.nrm, i)) : null });
  }
  return out;
 };
 /* the ring's face over (x, z): the quads lie on squares of radius RAD */
 const at = (x, z) => {
  const X = x + wx, Z = z + wz, r = Math.max(Math.abs(X), Math.abs(Z)); let k0 = 0, k1 = RAD.length - 2; while (k0 < k1) { const m = (k0 + k1 + 1) >> 1; if (RAD[m] <= r) k0 = m; else k1 = m - 1; }
  const s = Z <= -r + 1e-6 ? 0 : X >= r - 1e-6 ? 1 : Z >= r - 1e-6 ? 2 : 3, t = (s === 0 ? X : s === 1 ? Z : s === 2 ? -X : -Z) / r, c0 = s * SIDE + Math.floor(((t + 1) / 2) * SIDE); let best = null;
  for (let e = -1; e <= 1; e++) for (let h = 0; h < 2; h++) { const k = (k0 * P1 + ((c0 + e + P1) % P1)) * 2 + h, V = [0, 1, 2].map(i => I[k * 3 + i] * 3), [a, b, c] = V.map(i => [A.position[i], A.position[i + 2]]), ar = (b[0] - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (b[1] - a[1]), b1 = ((x - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (z - a[1])) / ar, b2 = ((b[0] - a[0]) * (z - a[1]) - (x - a[0]) * (b[1] - a[1])) / ar, m = Math.min(b1, b2, 1 - b1 - b2); if (!best || m > best.m) best = { m, k, b1, b2 }; }
  return best;
 };
 const bandOf = new Map(); plan.bands.forEach((b, i) => { for (let t = 0; t < b.index.length; t += 3) bandOf.set(b.index[t] + ',' + b.index[t + 1] + ',' + b.index[t + 2], i); });
 const RESTS = [{ x0: -wx - 16000, z0: -wz - 16000, texel: 32000 / 2048 }, { x0: -wx - 60000, z0: -wz - 60000, texel: 120000 / 1024 }], OLDS = [{ x0: -wx - 16000, z0: -wz - 16000, texel: 32000 / 4096 }, { x0: -wx - 60000, z0: -wz - 60000, texel: 120000 / 4096 }];
 const sharp = compile(sharpRule(...['c', 'n'].map(q => input(q, 3)), [0, 1, 2, 3].map(i => [input('c' + i, 3), input('n' + i, 3)]))), res = {}, sun = w.sun, sky = n => 0.3 * (0.6 + 0.4 * n[1]);
 const samples = []; for (let n = 0; n < sw * sh; n++) if (hit[n] >= 0) { const k = hit[n]; samples.push({ n, k, b1: bar[n * 2], b2: bar[n * 2 + 1], p: mix(A.position, 3, k, bar[n * 2], bar[n * 2 + 1]) }); }
 for (const mode of modes) {
  const pic = new Float32Array(cw * ch * 3), cnt = new Uint8Array(cw * ch), add = (n, c) => { const i = (((n / sw / SS) | 0) * cw + (((n % sw) / SS) | 0)); cnt[i]++; for (let m = 0; m < 3; m++) pic[i * 3 + m] += c[m]; };
  if (mode === 'live') {
   const L = samples.filter(s => !(s.n % SS) && !(((s.n / sw) | 0) % SS)).map(s => { const f = face(s.k), X = x0 + (s.n % sw) / SS, Y = y0 + ((s.n / sw) | 0) / SS, to = (dx, dy) => { const a = ((2 * (X + dx + 0.5)) / W - 1) * B.tanH, b = (1 - (2 * (Y + dy + 0.5)) / H) * B.tanV, r = B.fwd.map((c, m) => c + B.right[m] * a + B.up[m] * b), t = dot(s.p.map((c, m) => c - o[m]), f) / (dot(r, f) || 1e-6); return r.map((c, m) => o[m] + c * t); }; return { ...s, pos: [s.p, to(1, 0), to(0, 1)] }; }), r = rule(runs.live, L);
   L.forEach((s, i) => { const l = 1.9 * Math.max(0, dot(r[i].nrm, sun)) + sky(r[i].nrm); add(s.n, r[i].col.map(c => c * l)); });
  } else {
   const texs = new Map(), list = [], want = (m, mi, i, j) => { const key = mi + ',' + i + ',' + j; let t = texs.get(key); if (!t) { const x = m.x0 + (i + 0.5) * m.texel, z = m.z0 + (j + 0.5) * m.texel, f = at(x, z), q = mix(A.position, 3, f.k, f.b1, f.b2), n = face(f.k), px = [x, q[1], z], e = m.texel; t = { k: f.k, b1: f.b1, b2: f.b2, m, mi, i, j, id: list.length, pos: [px, [x + e, q[1] - (n[0] / n[1]) * e, z], [x, q[1] - (n[2] / n[1]) * e, z + e]] }; texs.set(key, t); list.push(t); } return t; };
   const reads = samples.map(s => { const k = s.k * 3, far = [I[k], I[k + 1], I[k + 2]].some(i => Math.max(Math.abs(A.position[i * 3] + wx), Math.abs(A.position[i * 3 + 2] + wz)) > 16000), b = mode === 'new' ? bandOf.get(I[k] + ',' + I[k + 1] + ',' + I[k + 2]) : undefined, m = mode === 'old' ? OLDS[+far] : b === undefined ? RESTS[+far] : plan.bands[b], mi = b ?? 100 + far, u = (s.p[0] - m.x0) / m.texel - 0.5, v = (s.p[2] - m.z0) / m.texel - 0.5, i = Math.floor(u), j = Math.floor(v), fu = u - i, fv = v - j; return { s, q: [[0, 0, (1 - fu) * (1 - fv)], [1, 0, fu * (1 - fv)], [0, 1, (1 - fu) * fv], [1, 1, fu * fv]].map(([a, c, w]) => [want(m, mi, i + a, j + c), w]), b }; });
   const first = list.slice(); if (mode === 'new') for (const t of first) if (t.mi < 100) t.nb = [[1, 0], [-1, 0], [0, 1], [0, -1]].map(([a, c]) => want(t.m, t.mi, t.i + a, t.j + c));
   const r = rule(runs[mode], list), S = first.filter(t => t.nb), done = r.slice();
   for (let s = 0; s < S.length; s += BN) { const ins = {}, put = (name, f) => { ins['c' + name] = [0, 1, 2].map(() => new Float64Array(3 * BN)); ins['n' + name] = [0, 1, 2].map(() => new Float64Array(3 * BN)); for (let i = 0; i < BN; i++) { const q = r[f(S[Math.min(S.length - 1, s + i)]).id]; for (let c = 0; c < 3; c++) { ins['c' + name][c][i] = q.col[c]; ins['n' + name][c][i] = q.nrm[c]; } } }; put('', t => t); for (let e = 0; e < 4; e++) put(e, t => t.nb[e]); const a = sharp(ins, BN); for (let i = 0; i < Math.min(BN, S.length - s); i++) done[S[s + i].id] = { col: [0, 1, 2].map(c => a.color[c][i]), nrm: [0, 1, 2].map(c => a.normal[c][i]) }; }
   for (const { s, q, b } of reads) { const col = [0, 0, 0], nn = [0, 0, 0]; for (const [t, wt] of q) { const e = done[t.id]; for (let c = 0; c < 3; c++) { col[c] += wt * Math.min(1, e.col[c]); if (e.nrm) nn[c] += wt * e.nrm[c]; } } const mn = unit(mix(A.normal, 3, s.k, s.b1, s.b2)), n = b === undefined ? mn : unit(nn), lit = dot(face(s.k), sun) > 0 ? mix(A.shade, 1, s.k, s.b1, s.b2)[0] : 0, l = 1.9 * lit * Math.max(0, dot(n, sun)) + sky(n); add(s.n, col.map(c => c * l)); }
  }
  for (let i = 0; i < cw * ch; i++) for (let c = 0; c < 3; c++) pic[i * 3 + c] = cnt[i] ? pic[i * 3 + c] / cnt[i] : NaN;
  res[mode] = pic;
 }
 return { res, cw, ch, plan, w, geo };
}
/* the detail of a picture: the logarithm of its brightness less the mean of the (2 r + 1) x (2 r + 1) pixels round it; NaN near anything that is not the ring */
export function detail(pic, cw, ch, r = 3) {
 const L = Float64Array.from({ length: cw * ch }, (_, i) => Math.log(pic[i * 3] * 0.2126 + pic[i * 3 + 1] * 0.7152 + pic[i * 3 + 2] * 0.0722 + 0.01)), o = new Float64Array(cw * ch).fill(NaN);
 for (let y = r; y < ch - r; y++) for (let x = r; x < cw - r; x++) { let s = 0; for (let b = -r; b <= r; b++) for (let a = -r; a <= r; a++) s += L[(y + b) * cw + x + a]; o[y * cw + x] = L[y * cw + x] - s / (2 * r + 1) ** 2; }
 return o;
}
export const compare = (a, b) => { let n = 0, aa = 0, bb = 0, ab = 0; a.forEach((v, i) => { if (Number.isNaN(v) || Number.isNaN(b[i])) return; n++; aa += v * v; bb += b[i] * b[i]; ab += v * b[i]; }); return { n, ratio: Math.sqrt(bb / aa), r: ab / Math.sqrt(aa * bb) }; };
if (process.argv[1] === fileURLToPath(import.meta.url)) {
 const [sf, crop, out] = process.argv.slice(2), scene = sf.endsWith('.json') ? JSON.parse(fs.readFileSync(sf, 'utf8')) : null, cam = scene ? [scene.cam.slice(0, 3), scene.cam.slice(3), scene.s.cam.focal] : { ...CAMS, ...NEAR_CAMS }[sf], { res, cw, ch, plan } = await ringPicture(cam, crop.split(',').map(Number), { scene });
 const live = detail(res.live, cw, ch); for (const m of ['old', 'new']) { const c = compare(live, detail(res[m], cw, ch)); console.log(`${m}: detail ${c.ratio.toFixed(2)} of Live's, r = ${c.r.toFixed(2)}, ${c.n} pixels`); }
 const Z = Math.max(1, Math.floor(1000 / cw)), IW = cw * Z, IH = (ch * Z + 6) * 3, raw = Buffer.alloc((IW * 3 + 1) * IH, 90), srgb = v => 255 * (v <= 0.0031308 ? 12.92 * v : 1.055 * v ** (1 / 2.4) - 0.055), hd = Buffer.alloc(13);
 ['live', 'old', 'new'].forEach((m, q) => { for (let y = 0; y < ch * Z; y++) for (let x = 0; x < IW; x++) { const i = ((y / Z) | 0) * cw + ((x / Z) | 0), c = [0, 1, 2].map(k => res[m][i * 3 + k]); if (!Number.isNaN(c[0])) agx(c).map(srgb).forEach((v, k) => (raw[(y + q * (ch * Z + 6)) * (IW * 3 + 1) + 1 + x * 3 + k] = Math.min(255, Math.max(0, v)))); } });
 for (let y = 0; y < IH; y++) raw[y * (IW * 3 + 1)] = 0;
 const chunk = (t, d) => { const b = Buffer.concat([Buffer.from(t), d]), l = Buffer.alloc(4), c = Buffer.alloc(4); l.writeUInt32BE(d.length); c.writeUInt32BE(zlib.crc32(b) >>> 0); return Buffer.concat([l, b, c]); }; hd.writeUInt32BE(IW, 0); hd.writeUInt32BE(IH, 4); hd.set([8, 2, 0, 0, 0], 8);
 fs.writeFileSync(out, Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', hd), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))])); console.log(out);
}
