/* macro-tracer-cloud-check - Render's low clouds (macro/cloudVeil.js map + vendor/gpt nodes/clouds.wgsl.js) against Live's, over the real 10 km terrain, without a graphics card:
     node tools/graph/macro-tracer-cloud-check.mjs [--png out.png] [--w 240]
   Reference: cloud-edge-check.mjs view(), Live's own sum (froxel slices to 1500 m + the tail pipe.js carries on) for every pixel, sky and ground. The map must give the same opacity at the pixel's distance,
   as far as Live's sum itself is exact (its 6 segments are 0.027 - 0.033 off a sum of 600 points, correlation 0.92 - 0.96; no clouds at all: 0.09 - 0.22 off, correlation 0).
   Fails when the clouds are missing (Render before this: a flat sky), in another place, thicker or thinner, or when the kernels do not read them. */
import './_docstub.mjs';
import * as THREE from 'three';
import { readFileSync } from 'node:fs';
import { view, png } from './cloud-edge-check.mjs';
import { veilJob, veilAt, phaseMS, cloudLight, VW, VH } from '../../src/macro/cloudVeil.js';
import { balance } from '../../src/skyBalance.js';
import { apply as skySink } from '../../src/graph/sinks/sky.js';
const arg = k => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : null; }, W = Number(arg('--w') ?? 240), H = Math.round(W * 2 / 3);
let bad = 0; const ok = (c, m) => { console.log((c ? 'ok   ' : 'FAIL ') + m); if (!c) bad++; }, q = (a, p) => { const s = Float64Array.from(a).sort(); return s[Math.min(s.length - 1, Math.floor(p * s.length))]; };
/* pixel -> direction, as view() */
const dirOf = (px, py, ya, pi) => { const y = ya * Math.PI / 180, p = pi * Math.PI / 180, fx = W * 35 / 36, a = (px + 0.5 - W / 2) / fx, b = (H / 2 - py - 0.5) / fx, d = [Math.sin(y) * Math.cos(p) + Math.cos(y) * a - Math.sin(y) * Math.sin(p) * b, Math.sin(p) + Math.cos(p) * b, -Math.cos(y) * Math.cos(p) + Math.sin(y) * a + Math.cos(y) * Math.sin(p) * b], l = Math.hypot(...d); return d.map(v => v / l); };
const cams = [['k', [0, 60, 0], -1.7, 4.5], ['v', [0, 420, 0], -130.3, -6], ['above', [0, 1700, 0], 40, -6]], keep = {};
for (const [n, cam, ya, pi] of cams) {
 const r = view(cam, ya, pi, W, H), t = performance.now(), J = veilJob(r.band, cam); J.step(Infinity); const ms = performance.now() - t, o = new Float32Array(W * H), e = [], g = [];
 for (let y = 0, i = 0; y < H; y++) for (let x = 0; x < W; x++, i++) { o[i] = 1 - Math.exp(-veilAt(J.out, dirOf(x, y, ya, pi), r.dist[i], cam[1], r.band.yr)); (r.mask[i] ? g : e).push(Math.abs(o[i] - r.img[i])); }
 keep[n] = { r, o, ya, pi, J };
 const live = q(r.img, 0.9), all = [...e, ...g], sx = [0, 0, 0, 0, 0]; r.img.forEach((a, i) => { const b = o[i]; sx[0] += a; sx[1] += b; sx[2] += a * a; sx[3] += b * b; sx[4] += a * b; }); const N = W * H, cor = (sx[4] - sx[0] * sx[1] / N) / Math.sqrt((sx[2] - sx[0] ** 2 / N) * (sx[3] - sx[1] ** 2 / N));
 const m = all.reduce((a, b) => a + b, 0) / N, old = r.img.reduce((a, b) => a + b, 0) / N; /* without clouds the error is Live's opacity itself */
 console.log(`     ${n}: Live's opacity p50 ${q(r.img, 0.5).toFixed(2)} p90 ${live.toFixed(2)}; difference sky p95 ${e.length ? q(e, 0.95).toFixed(3) : '-'}, ground p95 ${g.length ? q(g, 0.95).toFixed(3) : '-'}; map in ${ms.toFixed(0)} ms`);
 ok(m < 0.04 && m < old * 0.3, `${n}: mean difference in opacity ${m.toFixed(4)} (limit 0.04 and 0.3 x that of no clouds at all, ${old.toFixed(3)})`);
 ok(cor > 0.9, `${n}: the clouds stand where Live's do: correlation ${cor.toFixed(3)} (limit 0.9)`);
}
/* the light: view k's sun and sky (sun 40 deg up, intensity 2, fog off), the sky's own texture and the clouds' law, as Live and Render put them on the clouds */
const lin = h => new THREE.Color(h).toArray(), S = { skyI: 1, sunI: 2, glow: 1.7 }, B = balance(2, 40), az = 200 * Math.PI / 180, el = 40 * Math.PI / 180, sd = [Math.sin(az) * Math.cos(el), Math.sin(el), Math.cos(az) * Math.cos(el)];
const sc = lin('#fff3e2'), bt = lin('#f6f3ec').map((v, i) => v + sc[i] * 0.35), bl = bt[0] * 0.2126 + bt[1] * 0.7152 + bt[2] * 0.0722, lev = S.skyI * 0.8 + S.sunI * 0.57, fogc = lin('#e3e8ee').map((v, i) => v * (bt[i] / bl * 0.6 + 0.4) * lev); /* fog.js fogCol, tintFog */
const Lc = cloudLight({ fogc, ...S, env: B.sky, amb: 0.75, L: 1, s: 1, sun: sc.map(v => v * S.sunI * B.sun) });
let sky; { const C = () => ({ value: new THREE.Color() }), sun = { userData: {}, color: new THREE.Color() }, ctx = { sky: { update() {} }, sun, bounce: { groundColor: new THREE.Color() }, scene: {}, BGI: {}, LQSKY: { zenith: new THREE.Color(), horizon: new THREE.Color() }, sunU: { value: new THREE.Vector3() }, sunC: C(), aimSun() {}, tintFog() {}, dirty() {} };
 skySink({ env: { sky: { top: '#dde4ea', bottom: '#f6f3ec', exponent: 1.5, intensity: 1 }, sunParams: { elev: 40, azim: 200, intensity: 2, color: '#fff3e2', visible: true, castShadow: true }, sun: sd } }, ctx); const c = new THREE.Color(); sky = d => { ctx.sky.generationCallback({ phi: Math.acos(d[1]), theta: Math.atan2(d[2], d[0]) }, null, null, c); return c.toArray(); }; }
const cloud = d => { const p = phaseMS(d[0] * sd[0] + d[1] * sd[1] + d[2] * sd[2]); return Lc.sky.map((v, i) => v + Lc.sun[i] * p); }, lum = c => c[0] * 0.2126 + c[1] * 0.7152 + c[2] * 0.0722, { r, o, ya, pi } = keep.k;
const FC = fogc.map(v => v * (S.skyI * 0.8 * 0.75 + S.sunI * 0.57) / lev), /* pipe.js fcK */ stepL = o => +(o > 0.05), soft = o => { const t = Math.min(1, Math.max(0, (o - 0.02) / 0.06)); return t * t * (3 - 2 * t); };
/* f = opacity, n = the part of it within 1500 m, w = which light the far part has: Live's hard hand-over, the kernels' soft one */
const pic = (f, n, w) => { const a = new Float32Array(W * H); for (let y = 0, i = 0; y < H; y++) for (let x = 0; x < W; x++, i++) { const d = dirOf(x, y, ya, pi), k = f[i], u = w(n[i]); a[i] = (r.mask[i] ? 0.05 : lum(sky(d))) * (1 - k) + (lum(cloud(d)) * u + lum(FC) * (1 - u)) * k; } return a; };
const zero = new Float32Array(W * H), nl = r.img.map((v, i) => 1 - (1 - v) / (1 - r.tl[i])), nr = zero.map((_, i) => 1 - Math.exp(-veilAt(keep.k.J.out, dirOf(i % W, Math.floor(i / W), ya, pi), 1500, 60, r.band.yr)));
const P = { live: pic(r.img, nl, stepL), now: pic(o, nr, soft), old: pic(zero, zero, stepL) }, box = (a, x0, y0, x1, y1) => { const v = []; for (let y = Math.round(y0 * W / 1200); y < y1 * W / 1200; y++) for (let x = Math.round(x0 * W / 1200); x < x1 * W / 1200; x++) v.push(a[y * W + x]); return q(v, 0.5); };
const err = a => { const v = []; a.forEach((x, i) => r.mask[i] || v.push(Math.abs(x - P.live[i]) / P.live[i])); return q(v, 0.9); }, er = [err(P.now), err(P.old)];
for (const [n, b] of Object.entries({ 'upper left': [100, 20, 500, 150], 'low right': [700, 230, 900, 320] })) console.log(`     sky ${n}: Live ${box(P.live, ...b).toFixed(3)}, Render ${box(P.now, ...b).toFixed(3)}, before ${box(P.old, ...b).toFixed(3)}`);
ok(er[0] < 0.08 && er[1] > 0.3, `k: brightness of the sky against Live, error p90 ${(er[0] * 100).toFixed(1)} % (limit 8 %), before ${(er[1] * 100).toFixed(0)} %`);
const spread = a => { const v = []; a.forEach((x, i) => r.mask[i] || v.push(x)); return q(v, 0.95) / q(v, 0.05); }, sp = [spread(P.live), spread(P.now), spread(P.old)];
ok(Math.abs(Math.log(sp[1] / sp[0])) < 0.1, `k: light to dark in the sky (p95 / p5): Live ${sp[0].toFixed(2)}, Render ${sp[1].toFixed(2)} (within 10 %), before ${sp[2].toFixed(2)}`);
/* the kernels read it, for camera rays, on ground and sky, and the shader's sizes are the map's */
const src = f => readFileSync(new URL('../../' + f, import.meta.url), 'utf8'), w = src('vendor/gpt/webgpu/nodes/clouds.wgsl.js');
for (const f of ['wavefront/LogicKernel.js', 'PathTracerMegaKernel.js']) ok((src('vendor/gpt/webgpu/compute/' + f).match(/getCloudVeilFn \}\(/g) ?? []).length === 2, f + ' adds the clouds before the ground and before the background');
ok(w.includes(`const W = ${VW};`) && w.includes(`const H = ${VH};`) && (src('src/main.js').match(/cloudSync\(pt, pcam\)/g) ?? []).length === 2, 'the map in the shader has the size cloudVeil.js fills, and every rendered sample is preceded by cloudSync');
if (arg('--png')) { const s = new Float32Array(W * H * 3), tone = a => a.map(v => Math.min(1, v * 0.75) ** (1 / 2.2)); [P.live, P.now, P.old].forEach((a, k) => s.set(tone(a), k * W * H)); png(arg('--png'), { img: s, W, H: H * 3 }); }
if (bad) { console.error('macro-tracer-cloud-check: ' + bad + ' failure(s)'); process.exit(1); }
console.log('macro-tracer-cloud-check: ok');
