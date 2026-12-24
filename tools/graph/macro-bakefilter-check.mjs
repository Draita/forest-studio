/* Bake prefilter (chunks.js groundNodes tw / toMean, tracer.js texel uniform): in the path tracer's bake a term whose period is under ~2 texels fades to its MEAN, not to zero
   (weight smoothstep(2 tx, 4 tx, period)). The means below are Monte Carlo over a stand-in for MaterialX's noise (improved Perlin x 0.982, F1 worley in 2D) with the shader's own transfer functions:
   what the shader holds must equal them (MEAN in chunks.js), so the mean colour of a texel footprint is unchanged by the fade. Usage: node tools/graph/macro-bakefilter-check.mjs */
import fs from 'node:fs';
const bad = [], ok = (c, m) => (console.log((c ? 'ok   ' : 'FAIL ') + m), c || bad.push(m));
let s = 12345; const rnd = () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296);
const perm = Array.from({ length: 256 }, (_, i) => i); for (let i = 255; i > 0; i--) { const j = (rnd() * (i + 1)) | 0; [perm[i], perm[j]] = [perm[j], perm[i]]; } const p = [...perm, ...perm];
const fade = t => t * t * t * (t * (t * 6 - 15) + 10), lerp = (t, a, b) => a + t * (b - a);
const grad = (h, x, y, z) => { h &= 15; const u = h < 8 ? x : y, v = h < 4 ? y : h === 12 || h === 14 ? x : z; return (h & 1 ? -u : u) + (h & 2 ? -v : v); };
const noise = (x, y, z) => { const X = Math.floor(x) & 255, Y = Math.floor(y) & 255, Z = Math.floor(z) & 255; x -= Math.floor(x); y -= Math.floor(y); z -= Math.floor(z); const u = fade(x), v = fade(y), w = fade(z), A = p[X] + Y, AA = p[A] + Z, AB = p[A + 1] + Z, B = p[X + 1] + Y, BA = p[B] + Z, BB = p[B + 1] + Z;
 return 0.982 * lerp(w, lerp(v, lerp(u, grad(p[AA], x, y, z), grad(p[BA], x - 1, y, z)), lerp(u, grad(p[AB], x, y - 1, z), grad(p[BB], x - 1, y - 1, z))), lerp(v, lerp(u, grad(p[AA + 1], x, y, z - 1), grad(p[BA + 1], x - 1, y, z - 1)), lerp(u, grad(p[AB + 1], x, y - 1, z - 1), grad(p[BB + 1], x - 1, y - 1, z - 1)))); };
const ss = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const N = 400000, mean = f => { let a = 0; for (let i = 0; i < N; i++) a += f(); return a / N; };
const R = () => rnd() * 200;
const M = {
 lich: mean(() => ss(0.35, 0.65, noise(R(), R(), R()))),
 wet: mean(() => ss(0.5, 0.66, noise(R(), R(), R()))),
 jh: mean(() => ss(0.55, 0.8, rnd())),
};
console.log('means (Monte Carlo):', Object.entries(M).map(([k, v]) => k + ' ' + v.toFixed(4)).join(', '));
const src = fs.readFileSync(new URL('../../src/macro/chunks.js', import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const get = k => { const m = src.match(new RegExp('BF_' + k + ' = ([0-9.]+)')); return m ? +m[1] : NaN; };
for (const [k, v] of Object.entries(M)) ok(Math.abs(get(k) - v) < 0.01, `chunks.js BF_${k} = ${get(k)} is the mean ${v.toFixed(4)} (within 0.01)`);
/* mean colour unchanged: E[mean + (v - mean) w] = E[v] for every weight w; the weight at a few texel sizes (periods in m: lich 1.8, wet 7, jh 6) */
const tw = (tx, per) => ss(2 * tx, 4 * tx, per);
for (const tx of [0.25, 0.9, 1.5, 2.4, 5]) console.log(`texel ${tx} m: weights lich ${tw(tx, 1.8).toFixed(2)}  wet ${tw(tx, 7).toFixed(2)}  ledge cells ${tw(tx, 6).toFixed(2)}`);
let worst = 0; for (const [k, per] of [['lich', 1.8], ['wet', 7], ['jh', 6]]) for (const tx of [0.5, 1.5, 2.4]) { const w = tw(tx, per), f = k === 'lich' ? () => ss(0.35, 0.65, noise(R(), R(), R())) : k === 'wet' ? () => ss(0.5, 0.66, noise(R(), R(), R())) : () => ss(0.55, 0.8, rnd()); worst = Math.max(worst, Math.abs(mean(() => get(k) + (f() - get(k)) * w) - M[k])); }
ok(worst < 0.01, `the faded term's mean equals the full term's (largest difference ${worst.toFixed(4)})`);
const n = (src.match(/\btoMean\(/g) || []).length;
console.log(`gated terms: ${n} (rock lichen 1.8 m, wet streaks 7 m, ledge cells 6 m)`);
ok(n === 3, 'three terms are gated');
/* the far crowns keep their share at every size instead (chunks.js cnb, cU): the noise they are cut from is even over 0..1, for one octave alone, two half and half, and with the stand swing (weight 0.7) */
{ let off = 0; const cu = v => ss(-0.557, 0.557, v), o = () => noise(R(), Math.floor(R()) + 0.5, R());
 for (const [t, e] of [[0, 0], [0.5, 0], [0, 0.7], [0.5, 0.7]]) { const a = Float64Array.from({ length: 60000 }, () => cu(((o() * (1 - t) + o() * t) / Math.hypot(t, 1 - t) + o() * e) / Math.hypot(1, e))).sort(); for (let q = 1; q < 10; q++) off = Math.max(off, Math.abs(a[q * 6000] - q / 10)); }
 ok(off < 0.05, `the crowns' share of the ground is the cover at every scale (deciles at most ${off.toFixed(3)} off)`); }
process.exit(bad.length ? 1 : 0);
