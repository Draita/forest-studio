/* node tools/graph/macro-belt-check.mjs [step m]: the large-scale structure of the forest on the 10 km map, from canopyAt (the same density the trees and the shader follow): over the ground under the
   treeline outside the flat floors (slope < 0.1): the share with cover > 0.5 (closed), the share of the closed ground that lies in belts at least 200 m wide (still closed after an erosion by 100 m),
   the share by aspect (north / south) and by altitude band, and the mean cover over the 60 m opening view's disc (scene (0,0), 600 m). Same world as macro-canopy-look. */
import { macroGrid } from '../../src/macro/height.js';
import { sampler, pickWindow } from '../../src/macro/sample.js';
import { canopyAt } from '../../src/macro/canopy.js';
import { BELT, beltAt } from '../../src/macro/trees.js';
if (process.env.NOBELT) BELT.on = false;
const seed = 1, TL = 1000, g = macroGrid({ seed, size: 10000, mtnH: 1500, mtnScale: 1, erosion: 0.6 }), pw = pickWindow(g), L0 = sampler(g, pw).alt(0, 0), S = sampler(g, { wx: pw.wx, wz: pw.wz, L0 });
const world = { seed, cover: 0.6, treeline: TL, snowline: 1150, windDir: 0, wx: pw.wx, wz: pw.wz, fill: false, L0 };
const step = +process.argv[2] || 50, H = 4800, n = Math.floor((2 * H) / step) + 1, fails = [], ok = (c, m) => { console.log((c ? 'ok   ' : 'FAIL ') + m); if (!c) fails.push(m); };
const cov = new Float32Array(n * n), und = new Uint8Array(n * n), cls = new Uint8Array(n * n), asp = new Float32Array(n * n), alt = new Float32Array(n * n);
const t0 = performance.now();
for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
 const x = -H + i * step, z = -H + j * step, k = j * n + i, a = S.alt(x, z), sl = S.slope(x, z);
 alt[k] = a; asp[k] = Math.cos((S.aspect(x, z) * Math.PI) / 180);
 und[k] = a < TL - 30 && sl >= 0.1 && S.M(x, z) > -1e8 ? 1 : 0;
 cov[k] = und[k] || sl < 0.1 && a < TL - 30 ? canopyAt(world, S, x, z).cover : 0;
 cls[k] = cov[k] > 0.5 ? 1 : 0;
}
const morph = (m, r, want) => { const o = new Uint8Array(n * n); for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) { let hit = want ? 0 : 1; for (let b = -r; b <= r; b++) for (let a = -r; a <= r; a++) { if (a * a + b * b > r * r) continue; const x = i + a, y = j + b, v = x >= 0 && y >= 0 && x < n && y < n && m[y * n + x]; if (want ? v : !v) { hit = want ? 1 : 0; } } o[j * n + i] = hit; } return o; };
const R = Math.round(100 / step), cls0 = cls.slice(); /* gaps under 120 m (glades, tracks, streams inside a belt) do not end it: close by 60 m, then belts are what an opening by 100 m keeps */
{ const dil = morph(cls, Math.round(60 / step), true), clo = morph(dil, Math.round(60 / step), false); for (let k = 0; k < n * n; k++) cls[k] = clo[k] | cls[k]; }
const er = new Uint8Array(n * n);
for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) { let all = 1; for (let b = -R; b <= R && all; b++) for (let a = -R; a <= R; a++) { if (a * a + b * b > R * R) continue; const x = i + a, y = j + b; if (x < 0 || y < 0 || x >= n || y >= n || !cls[y * n + x]) { all = 0; break; } } er[j * n + i] = all; }
let F = 0, FC = 0; for (let k = 0; k < n * n; k++) if (und[k]) { const x = -H + (k % n) * step, z = -H + Math.floor(k / n) * step; if (S.slope(x, z) < 0.9 && S.rock(x, z) < 0.7) { F++; FC += cls[k]; } }
let U = 0, C = 0, E = 0, Cn = 0, Un = 0, Cs = 0, Us = 0; const band = [0, 0, 0, 0], bandU = [0, 0, 0, 0];
for (let k = 0; k < n * n; k++) if (und[k]) { U++; C += cls[k]; if (er[k]) E++; const b = Math.min(3, Math.max(0, Math.floor((alt[k] - (TL - 600)) / 150))); bandU[b]++; band[b] += cls[k]; if (asp[k] > 0.3) (Un++, Cn += cls[k]); if (asp[k] < -0.3) (Us++, Cs += cls[k]); }
const pc = v => (100 * v).toFixed(1) + ' %';
{ const fm = new Uint8Array(n * n); for (let k = 0; k < n * n; k++) if (und[k]) { const x = -H + (k % n) * step, z = -H + Math.floor(k / n) * step; fm[k] = S.slope(x, z) < 0.9 && S.rock(x, z) < 0.7 ? 1 : 0; }
 const e2 = morph(fm, R, false); let a = 0, b = 0; for (let k = 0; k < n * n; k++) { a += fm[k]; b += e2[k] & fm[k]; }
 console.log(`for comparison: of the forestable ground itself ${pc(b / a)} lies in patches at least 200 m wide (the most a forest on it could have)`); }
console.log(`${(performance.now() - t0).toFixed(0)} ms; ground under the treeline, slope >= 0.1: ${U * step * step / 1e6} km2`);
console.log(`forestable ground (slope < 0.9, rock < 0.7): ${pc(F / U)} of it, closed on ${pc(FC / F)} of that`);
console.log(`closed (cover > 0.5): ${pc(C / U)}; in belts >= 200 m wide: ${pc(E / Math.max(1, C))} of the closed (${pc(E / U)} of the ground)`);
console.log(`faces towards one side: aspect cos > 0.3 closed ${pc(Cn / Math.max(1, Un))}, < -0.3 closed ${pc(Cs / Math.max(1, Us))}`);
console.log('by altitude, treeline - 600 .. TL in 150 m bands: ' + band.map((c, i) => pc(c / Math.max(1, bandU[i]))).join('  '));
let m = 0, q = 0; for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) { const x = -H + i * step, z = -H + j * step; if (Math.hypot(x, z) < 600) { m += canopyAt(world, S, x, z).cover; q++; } }
console.log(`mean cover within 600 m of the origin (view K): ${(m / q).toFixed(3)}`);
let mk = 0, qk = 0; for (let t = 0; t <= 2275; t += 50) for (let w = -400; w <= 400; w += 50) { mk += canopyAt(world, S, -67 * t / 2275 + w, -t).cover; qk++; }
console.log(`mean cover along the opening view K (a 800 m wide strip from (0,0) to (-67,-2275)): ${(mk / qk).toFixed(3)}`);
let bs = 0; for (let k = 0; k < n * n; k++) if (und[k]) { const x = -H + (k % n) * step, z = -H + Math.floor(k / n) * step; bs += beltAt(x, z, seed & 0xffff, asp[k]) > 0.5 ? 1 : 0; }
console.log(`belt mask > 0.5 on ${pc(bs / U)} of that ground`);
const lo = +process.env.LO || 0.25, hi = +process.env.HI || 0.35;
ok(C / U >= lo && C / U <= hi, `closed share ${pc(C / U)} within ${pc(lo)}..${pc(hi)}`);
ok(E / Math.max(1, C) >= 0.25, `a good share of the closed ground lies in belts at least 200 m wide (${pc(E / Math.max(1, C))})`);
process.exit(fails.length ? 1 : 0);
