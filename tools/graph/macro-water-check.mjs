/* node tools/graph/macro-water-check.mjs : the ground where it meets water. Lakes (src/macro/lakeSurf.js): the drawn surface of every lake has no spike on its shore (no vertex stands over its 4 neighbours where the sheet
   lifted it), makes no cliff the terrain does not have, and is one flat level over the lake cells. Rivers: spikes along every river bank of the final ground (S.top, as the chunks draw it), counted over the whole map.
   Spike = a vertex more than SPK m over the mean of its 4 neighbours (step m away) and over the highest of them by more than 0.5 SPK. The old rule (max(m, level) over the 4-cell lake mask) is kept here to show the before. */
import { macroGrid, N, HALF, CELL } from '../../src/macro/height.js';
import { sampler, pickWindow } from '../../src/macro/sample.js';
import { lakeAt, bankLimit } from '../../src/macro/lakeSurf.js';
import { lakeLevel, fillMacro, inWindow } from '../../src/macro/chunkFill.js';
import { NV } from '../../src/macro/chunkgrid.js';
const fails = [], ok = (c, m) => { console.log((c ? 'ok   ' : 'FAIL ') + m); if (!c) fails.push(m); };
/* g: the grid as it is now (the frozen sheet is IN the height fields, lakeFill); g0: the same code without the sheet (the lake beds, as 9b88257 drew them: the old rule max(m, level) applied per vertex on top) */
const seed = +process.env.SEED || 1, W = { seed, size: 10000, mtnH: 1500, mtnScale: 1, erosion: 0.6 }, g = macroGrid(W), g0 = macroGrid({ ...W, lakeFill: false }), pw = pickWindow(g);
const L0 = sampler(g, pw).alt(0, 0), S = sampler(g, { wx: pw.wx, wz: pw.wz, L0 }), L00 = sampler(g0, pw).alt(0, 0), S0 = sampler(g0, { wx: pw.wx, wz: pw.wz, L0: L00 });
const E = { S, grid: g, world: { wx: pw.wx, wz: pw.wz, L0 } }, E0 = { S: S0, grid: g0, world: { wx: pw.wx, wz: pw.wz, L0: L00 } };
const oldSurf = (x, z, m) => { const lv = lakeLevel(E0, x, z); return lv != null ? Math.max(m, lv) : m; };
const SPK = 1.5;
console.log('seed', seed, g.lakes.length, 'lakes');
/* lakes at the chunk cells 4.9 m and 19.5 m */
const res = { old: { spikes: 0, cliffs: 0 }, now: { spikes: 0, cliffs: 0 } };
for (const st of [4.9, 19.5]) for (const l of g.lakes) {
 const R = l.r * 1.8, cx = l.x - pw.wx, cz = l.z - pw.wz, n = Math.ceil(2 * R / st), M = new Float32Array(n * n), H = { old: new Float32Array(n * n), now: new Float32Array(n * n) };
 for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) { const x = cx - R + i * st, z = cz - R + j * st, m = S0.M(x, z), c = j * n + i; M[c] = m; H.old[c] = oldSurf(x, z, m); H.now[c] = S.M(x, z) + L0 - L00; }
 for (const k of ['old', 'now']) {
  const h = H[k];
  for (let j = 1; j < n - 1; j++) for (let i = 1; i < n - 1; i++) {
   const c = j * n + i;
   if (h[c] - M[c] > SPK) { let s = 0, mx = -1e9; for (const d of [-1, 1, -n, n]) (s += h[c + d], mx = Math.max(mx, h[c + d])); if (h[c] - s / 4 > SPK && h[c] - mx > 0.5 * SPK) res[k].spikes++; }
   for (const d of [1, n]) if (Math.abs(h[c + d] - h[c]) / st > 1.2 && Math.abs(M[c + d] - M[c]) / st < 0.8) res[k].cliffs++; /* a steep edge where the terrain itself is not */
  }
 }
}
console.log('lake shores: spikes before', res.old.spikes, 'after', res.now.spikes, '; cliffs the terrain lacks before', res.old.cliffs, 'after', res.now.cliffs);
ok(res.old.spikes > 0, 'the old rule does spike (the check sees the fault)');
ok(res.now.spikes === 0, 'no spike on any lake shore');
ok(res.now.cliffs === 0, 'no cliff the terrain does not have');
/* one ground truth: where the sheet is whole (w = 1) and the bed was below the level, the height field S.M, the drawn ground S.top (1.2 m cells) and the chunk vertices (outside the window; inside it Ht reads S.M, main.js, not run here) are all the level within 0.3 m */
let flat = 0, bad = 0, badTop = 0, ch = 0, badCh = 0, lakesIn = 0;
const TOL = 0.3, lyr = { treeline: 1000, snowline: 1150, cover: 0.6, L0, expo: () => 0.5, scree: S.scree };
for (const l of g.lakes) {
 const cx = l.x - pw.wx, cz = l.z - pw.wz;
 if (Math.max(Math.abs(cx), Math.abs(cz)) < 450 + l.r) lakesIn++;
 for (let k = 0; k < 4000; k++) { const a = (k * 2.399) % (2 * Math.PI), r = Math.sqrt(k / 4000) * l.r * 1.2, x = cx + r * Math.cos(a), z = cz + r * Math.sin(a), m = S0.M(x, z), q = lakeAt(E, x, z); if (q && q.k > 1 - 1e-6 && m < q.level) { flat++; if (Math.abs(S.M(x, z) - q.level) > TOL) bad++; if (Math.abs(S.top(x, z, 1.2) - q.level) > TOL) badTop++; } }
 if (!inWindow({ x0: cx - 80, z0: cz - 80, size: 160 })) {
  const o = { pos: new Float32Array(NV * 3), nor: new Float32Array(NV * 3), col: new Float32Array(NV * 3), uv: new Float32Array(NV * 2) };
  fillMacro({ ...E, lyr }, { x0: cx - 80, z0: cz - 80, size: 160 }, o);
  for (let p = 0; p < 33 * 33; p++) { const q = lakeAt(E, o.pos[p * 3], o.pos[p * 3 + 2]); if (q && q.k > 1 - 1e-6 && S0.M(o.pos[p * 3], o.pos[p * 3 + 2]) < q.level) { ch++; if (Math.abs(o.pos[p * 3 + 1] - q.level) > TOL) badCh++; } }
 }
}
ok(flat > 100 && bad === 0 && badTop === 0, `${flat} sheet points: S.M and S.top are the level within ${TOL} m (${bad}, ${badTop} off)`);
ok(ch > 30 && badCh === 0, `${ch} chunk vertices on far lakes: the drawn chunk height is the level within ${TOL} m (${badCh} off); ${lakesIn} lakes reach the 450 m window and read the same S.M`);
/* the banks round the window lakes are no steeper than they were at 9b88257 (steepest 5 m slope 0.7 to 1.7 lake radii out, inside the window; measured on that commit's grid, seed 1) */
if (seed === 1) {
 const base = { '814,-633': 0.94, '530,-217': 1.4 };
 for (const l of g.lakes) {
  const cx = l.x - pw.wx, cz = l.z - pw.wz, b0 = base[Math.round(l.x) + ',' + Math.round(l.z)];
  if (b0 === undefined) continue;
  let mx = 0;
  for (let k = 0; k < 6000; k++) { const a = k * 2.399, r = l.r * (0.7 + ((k * 0.618) % 1)), x = cx + r * Math.cos(a), z = cz + r * Math.sin(a); if (Math.max(Math.abs(x), Math.abs(z)) > 445) continue; mx = Math.max(mx, Math.hypot(S.M(x + 2.5, z) - S.M(x - 2.5, z), S.M(x, z + 2.5) - S.M(x, z - 2.5)) / 5); }
  ok(mx <= b0 + 0.02, `window lake at ${cx | 0}, ${cz | 0}: steepest bank ${mx.toFixed(2)} (9b88257: ${b0})`);
 }
}
/* rivers: every bank, the final ground as the chunks draw it */
let pts = 0, rs = 0, rm = 0, rb = 0; const worst = [];
const sp = 4.9;
for (const line of g.rl) {
 for (let i = 1; i < line.length - 1; i++) {
  const [x0, z0, w] = line[i], dx = line[i + 1][0] - line[i - 1][0], dz = line[i + 1][1] - line[i - 1][1], L = Math.hypot(dx, dz) || 1, nx = -dz / L, nz = dx / L;
  for (const side of [-1, 1]) for (let o = w / 2 + 3; o < w / 2 + 45; o += 12) {
   const x = x0 + side * nx * o - pw.wx, z = z0 + side * nz * o - pw.wz;
   if (Math.max(Math.abs(x), Math.abs(z)) < 450) continue;
   const f = (a, b) => bankLimit(E, a, b, S.M(a, b), S.top(a, b, sp)), h = f(x, z); pts++;
   { const fo = (a, b) => { const m = S0.M(a, b), q = oldSurf(a, b, m); return q !== m ? q : S0.top(a, b, sp); }, ho = fo(x, z); let s = 0, mx = -1e9; for (const [a, b] of [[sp, 0], [-sp, 0], [0, sp], [0, -sp]]) { const v = fo(x + a, z + b); s += v; mx = Math.max(mx, v); } if (ho - s / 4 > 2.5 && ho - mx > 1.25) rb++; }
   { const fm = (a, b) => S.M(a, b), hm = fm(x, z); let s = 0, mx = -1e9; for (const [a, b] of [[sp, 0], [-sp, 0], [0, sp], [0, -sp]]) { const v = fm(x + a, z + b); s += v; mx = Math.max(mx, v); } if (hm - s / 4 > 2.5 && hm - mx > 1.25) { rm++; if (process.env.V) console.log("M spike", Math.round(x + pw.wx - 500), Math.round(z + pw.wz + 200), (hm - s / 4).toFixed(1), "water", S.water(x, z).toFixed(0)); } }
   let s = 0, mx = -1e9; for (const [a, b] of [[sp, 0], [-sp, 0], [0, sp], [0, -sp]]) { const v = f(x + a, z + b); s += v; mx = Math.max(mx, v); }
   if (h - s / 4 > 2.5 && h - mx > 1.25) { rs++; if (worst.length < 400) worst.push([Math.round(x + pw.wx - 500), Math.round(z + pw.wz + 200), +(h - s / 4).toFixed(1)]); }
  }
 }
}
console.log('before (old lake rule, unlimited rock detail):', rb, 'spikes; the height field M alone (fine.js, no detail) has', rm);
console.log(`river banks: ${pts} bank points over ${g.rl.length} rivers, ${rs} spikes over 2.5 m (scene x, z, m):`, worst.map(w => w.join(',')).join(' ; '));
ok(rs <= rm + 1 && rs < rb / 10, `river banks: the rock detail adds no spike (${rb} before, ${rs} now, ${rm} of them in the height field itself)`);
console.log(fails.length ? fails.length + ' failures' : 'macro water ok');
process.exit(fails.length ? 1 : 0);
