/* node tools/graph/macro-tracer-sharp-check.mjs : the pre-filter of Render mode's baked ground (bakeSharp.js, the real node code on the processor): what a wave of the bake keeps of its height after the tracer's bilinear read, with and without it, and what it does at an edge. */
import { compile, input } from './tslcpu.mjs';
import { sharpRule, LIMIT } from '../../src/macro/bakeSharp.js';
let bad = 0; const ok = (c, m) => { console.log((c ? 'ok   ' : 'FAIL ') + m); if (!c) bad++; };
const BN = 512, nm = [...'cnabdefghj'].map(q => 's' + q), s = nm.map(q => input(q, 3)), run = compile(sharpRule(s[0], s[1], [2, 4, 6, 8].map(i => [s[i], s[i + 1]])));
/* a row of texels: col(i) grey, tilt(i) the normal's x; the rows above and below are the same */
const filter = (col, tilt) => {
 const I = {}; nm.forEach((q, m) => { I[q] = [0, 1, 2].map(() => new Float64Array(3 * BN)); for (let i = 0; i < 3 * BN; i++) { const j = i + (m < 2 ? 0 : [1, -1, 0, 0][(m - 2) >> 1]), t = tilt(j), v = m % 2 ? [t, 0, Math.sqrt(1 - t * t)] : [col(j), col(j), col(j)]; v.forEach((x, k) => (I[q][k][i] = x)); } });
 const r = run(I, BN); return { col: Float64Array.from({ length: BN }, (_, i) => (r.color[0] ?? r.color)[i]), tilt: Float64Array.from({ length: BN }, (_, i) => r.normal[0][i]) };
};
/* the rms height of a row read bilinearly at even places, against the wave's own */
const kept = (A, mean, amp) => { let q = 0, n = 0; for (let x = 20; x < BN - 20; x += 0.13) { const i = Math.floor(x), f = x - i; q += (A[i] * (1 - f) + A[i + 1] * f - mean) ** 2; n++; } return Math.sqrt((2 * q) / n) / amp; };
for (const T of [2.6, 3.3, 4.7, 9.1]) {
 const w = a => i => a * Math.sin((i * 2 * Math.PI) / T + 0.4), c = i => 0.2 + w(0.03)(i), r = filter(c, w(0.1)), raw = kept(Float64Array.from({ length: BN }, (_, i) => c(i)), 0.2, 0.03), a = kept(r.col, 0.2, 0.03), b = kept(r.tilt, 0, 0.1);
 ok(a > 0.8 && a < 1.15 && b > 0.8 && b < 1.15, `a wave of ${T} texels keeps ${a.toFixed(2)} of the colour's height and ${b.toFixed(2)} of the normal's (0.8 to 1.15; without the filter ${raw.toFixed(2)})`);
 if (T < 4) ok(raw < 0.77, 'the check sees the old state');
}
const e = filter(i => (i < 256 ? 0.08 : 0.8), () => 0), lo = Math.min(...e.col.slice(5, -5)), hi = Math.max(...e.col.slice(5, -5));
ok(lo >= 0.08 * (1 - LIMIT) - 1e-6 && hi <= 1, `rock beside snow stays rock: ${lo.toFixed(3)} from 0.08, snow ${hi.toFixed(2)} from 0.80`);
const f = filter(() => 0.3, () => 0.2); ok(Math.abs(f.col[50] - 0.3) < 1e-6 && Math.abs(f.tilt[50] - 0.2) < 1e-6, 'an even ground stays as it is');
console.log(bad ? `macro-tracer-sharp-check: ${bad} failed` : 'macro-tracer-sharp-check: ok'); process.exit(bad ? 1 : 0);
