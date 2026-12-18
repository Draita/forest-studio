/* Horizon ring check (plan 2g). Usage: node tools/graph/macro-horizon-check.mjs */
import { macroGrid, N, CELL, HALF } from '../../src/macro/height.js';
import { horizonGrid, ringH, HN, HC, HH } from '../../src/macro/horizon.js';
const W = { seed: 12345, size: 10000, mtnH: 1500, mtnScale: 1, erosion: 0.5, horizonH: 2800 };
const bad = [];
const ok = (c, m) => (console.log((c ? 'ok   ' : 'FAIL ') + m), c || bad.push(m));
const g = macroGrid(W);
const t0 = performance.now();
const hz = horizonGrid(W, g, 300, -200);
const ms = performance.now() - t0;
ok(ms < 500, `build ${ms.toFixed(0)} ms (< 500)`);
ok(hz.length === HN * HN && hz.every(Number.isFinite), `grid ${HN}^2 finite`);
ok(horizonGrid({ ...W, horizonH: 0 }, g) === null, 'horizonH 0 = no ring');
const macroAt = (x, z) => {
 const u = Math.min(Math.max((x + HALF) / CELL, 0), N - 1.001);
 const v = Math.min(Math.max((z + HALF) / CELL, 0), N - 1.001);
 const i = u | 0;
 const j = v | 0;
 const fx = u - i;
 const fz = v - j;
 const c = j * N + i;
 const a = g.h;
 return (a[c] * (1 - fx) + a[c + 1] * fx) * (1 - fz) + (a[c + N] * (1 - fx) + a[c + N + 1] * fx) * fz;
};
/* ring mesh height just outside the 5 km square against the macro grid edge */
let step = 0;
for (let k = 0; k < 2000; k++) {
 const t = -5000 + (k / 1999) * 10000;
 for (const [x, z] of [[t, 5001], [t, -5001], [5001, t], [-5001, t]]) step = Math.max(step, Math.abs(ringH(hz, g, x, z) - macroAt(x, z)));
}
ok(step < 30, `ring vs macro edge at 5 km: max step ${step.toFixed(1)} m (< 30)`);
/* radial walk through the 5-7 km band: largest height change per 100 m of radius (info: real slopes of the macro edge show here) */
let jump = 0;
for (let a = 0; a < 40; a++) {
 let p = null;
 for (let r = 5000; r <= 7000; r += 100) {
  const h = ringH(hz, g, Math.cos(a * 0.157) * r, Math.sin(a * 0.157) * r);
  if (p != null) jump = Math.max(jump, Math.abs(h - p));
  p = h;
 }
}
console.log(`band step per 100 m: max ${jump.toFixed(0)} m (info)`);
let peak = 0;
let far = 0;
for (let j = 0; j < HN; j++) {
 for (let i = 0; i < HN; i++) {
  const r = Math.max(Math.abs(i * HC - HH), Math.abs(j * HC - HH));
  if (r < 7000) continue;
  peak = Math.max(peak, hz[j * HN + i]);
  if (hz[j * HN + i] > 2000) far++;
 }
}
ok(peak > 2000 && far > 50, `peaks ${peak.toFixed(0)} m, ${far} cells over 2000 m beyond 7 km`);
process.exit(bad.length ? 1 : 0);
