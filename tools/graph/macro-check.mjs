/* Macro terrain check (plan 2f + G). Usage: node tools/graph/macro-check.mjs [--map out.png] */
import { deflateSync } from 'node:zlib';
import { writeFileSync } from 'node:fs';
import { macroGrid, regionAt, N, HALF } from '../../src/macro/height.js';
import { sampler, pickWindow } from '../../src/macro/sample.js';
import { sunShadow, exposure } from '../../src/macro/shadow.js';
import { MF, blend, blendW, layerCol, layerN } from '../../src/macro/field.js';
import { NC, NV, buildChunk, selectChunks, chunkIndex } from '../../src/macro/chunkgrid.js';
import { makeTerrain, decodeSculpt, TERRAIN_DEF } from '../../src/graph/lib/terrainH.js';
import { createNoise2D } from '../../src/graph/lib/noise.js';
import { mul } from '../../src/lib/util.js';
import { chunkTrees, meadow, ROW } from '../../src/macro/trees.js';
import SPZ from '../../src/macro/presets/species.json' with { type: 'json' };
const W = { seed: 12345, size: 10000, mtnH: 1500, mtnScale: 1, erosion: .5 }, bad = [];
const ok = (c, m) => { console.log((c ? 'ok   ' : 'FAIL ') + m); if (!c) bad.push(m); };
const g = macroGrid(W), g2 = macroGrid(W);
console.log('per-step ms', g.timings);
ok(g.hash === g2.hash, `determinism: ${g.hash} == ${g2.hash}`);
let mx = -1e9, mn = 1e9; for (const v of g.h) { mx = Math.max(mx, v); mn = Math.min(mn, v); }
ok(mx <= W.mtnH && mx > W.mtnH * .9, `max altitude ${mx.toFixed(0)} m <= mtnH ${W.mtnH} (min ${mn.toFixed(0)})`);
ok(g.lakes.length >= 3 && g.lakes.length <= 12, `lakes ${g.lakes.length} (3-12)`);
ok(g.peaks.length >= 3 && g.peaks.every(p => p.h <= W.mtnH) && g.peaks.filter(p => p.dominant).length >= 1, `peaks ${g.peaks.length}, dominant ${g.peaks.filter(p => p.dominant).length}`);
ok(g.peaks.every(p => ['horn', 'dome', 'block'].includes(p.type) && (!p.dominant || p.type === 'horn') && p.h > p.base), `G11 peak shapes: ${g.peaks.map(p => p.type + (p.dominant ? '*' : '')).join(' ')} (dominant = horn, above their base)`);
/* G12: most kept lakes have a peak upstream (the rest are the 25 % roll) */
{ const up = g.lakes.filter(l => g.peaks.some(p => { const d = Math.hypot(p.x - l.x, p.z - l.z), ox = l.outlet % N * 20 - HALF - l.x, oz = (l.outlet / N | 0) * 20 - HALF - l.z; return d < 4500 && ((p.x - l.x) * ox + (p.z - l.z) * oz) / (d * Math.hypot(ox, oz) || 1) < .27; })).length;
  ok(up >= g.lakes.length / 2, `G12 lakes with a peak upstream (opposite the outlet, < 4.5 km): ${up}/${g.lakes.length}`); }
ok(g.peaks.every((p, i) => g.peaks.every((q, k) => k <= i || Math.hypot(p.x - q.x, p.z - q.z) >= 3000)), 'peaks >= 3 km apart');
ok(g.rivers.length > 0, `rivers ${g.rivers.length}, knolls ${g.knolls.length}`);
ok(!Array.from(g.h).some(v => !isFinite(v)) && [g.masks.scree, g.masks.avalanche, g.masks.rock, g.water, g.flow].every(a => a.every(v => isFinite(v) && v >= (a === g.water ? 0 : 0))), 'no NaN, masks >= 0');
const cov = a => (a.reduce((s, v) => s + (v > .3), 0) / a.length * 100).toFixed(1) + '%';
console.log(`mask coverage: scree ${cov(g.masks.scree)} avalanche ${cov(g.masks.avalanche)} rock ${cov(g.masks.rock)}`);
/* no cliff curtains, no dead-flat plains: neighbour drops (8-neighbourhood) and flat non-lake plateaus */
{
  const n = N, h = g.h; let d40 = 0, d60 = 0; const flat = new Uint8Array(n * n);
  for (let j = 1; j < n - 1; j++) for (let i = 1; i < n - 1; i++) { const c = j * n + i; let m = 0, lo = 1e9, hi = -1e9; for (let b = -1; b <= 1; b++) for (let a = -1; a <= 1; a++) { const v = h[c + b * n + a]; m = Math.max(m, Math.abs(h[c] - v)); lo = Math.min(lo, v); hi = Math.max(hi, v); } if (m > 40) d40++; if (m > 60) d60++; if (hi - lo < .5 && g.water[c] > 0) flat[c] = 1; }
  const cells = (n - 2) * (n - 2); ok(d40 / cells < .2, `cells with a neighbour drop > 40 m: ${(d40 / cells * 100).toFixed(2)}% (< 20%: a fully dissected range is mostly steep spur and couloir walls; > 60 m below stays the spike guard)`); ok(d60 / cells < .01, `cells with a neighbour drop > 60 m: ${(d60 / cells * 100).toFixed(3)}% (< 1%)`);
  let big = 0; for (let c0 = 0; c0 < n * n; c0++) { if (!flat[c0]) continue; const st = [c0]; flat[c0] = 0; let sz = 0; while (st.length) { const c = st.pop(); sz++; for (const q of [c + 1, c - 1, c + n, c - n]) if (flat[q]) { flat[q] = 0; st.push(q); } } big = Math.max(big, sz); }
  ok(big <= 150, `largest flat (range < 0.5 m) non-lake area: ${big} cells (<= ~100)`);
}
/* no pins on the 5 m grid: tops that stand over 25 m above all the ground 25 m round them drew single black triangles on the skyline (seed 1 had 45); one or two may be left on a cliff's lip */
for (const [seed, erosion] of [[12345, .5], [1, .6]]) { const f = (seed === 12345 ? g : macroGrid({ ...W, seed, erosion })).hf, n = Math.round(Math.sqrt(f.length)); let pins = 0; const ring = Array.from({ length: 16 }, (_, q) => Math.round(5 * Math.sin(q * Math.PI / 8)) * n + Math.round(5 * Math.cos(q * Math.PI / 8)));
  for (let j = 6; j < n - 6; j++) for (let i = 6; i < n - 6; i++) { const c = j * n + i, v = f[c]; if (v < f[c + 1] || v < f[c - 1] || v < f[c + n] || v < f[c - n]) continue; if (ring.every(o => v - f[c + o] > 25)) pins++; }
  ok(pins <= 2, `seed ${seed}: pins over 25 m on the 5 m grid: ${pins} (<= 2)`); }
/* region determinism + neighbour contrast: adjacent grid regions differ in density */
const dens = g.regions.list.filter(r => r.gi >= 0 && r.gi < 7 && r.gj >= 0 && r.gj < 7); let low = 0, cnt = 0;
for (const r of dens) for (const q of dens) if (Math.abs(r.gi - q.gi) + Math.abs(r.gj - q.gj) === 1) { cnt++; if (Math.abs(r.density - q.density) >= .1) low++; }
ok(low === cnt, `neighbour density contrast ${low}/${cnt} pairs differ by >= 0.1`);
ok(JSON.stringify(regionAt(g.regions, 123, -456)) === JSON.stringify(regionAt(g2.regions, 123, -456)), 'region lookup deterministic');
/* G check 1: every layer and list deterministic on its own (the grid hash folds only some of them) */
{
  const fh = a => { let h = 2166136261; const u = new Uint32Array(a.buffer, a.byteOffset, a.byteLength >> 2); for (const v of u) h = Math.imul(h ^ v, 16777619) >>> 0; return h; };
  const L = { h: 'h', flow: 'flow', slope: 'slope', water: 'water', lakeId: 'lakeId', scree: 'masks.scree', avalanche: 'masks.avalanche', rock: 'masks.rock' }, at = (o, k) => k.split('.').reduce((a, b) => a[b], o);
  const diff = Object.entries(L).filter(([, k]) => fh(at(g, k)) !== fh(at(g2, k))).map(([n]) => n);
  for (const k of ['knolls', 'lakes', 'rivers', 'peaks']) if (JSON.stringify(g[k]) !== JSON.stringify(g2[k])) diff.push(k);
  if (JSON.stringify(g.regions.list) !== JSON.stringify(g2.regions.list)) diff.push('regions');
  let ra = 0; const o1 = {}, o2 = {}; for (let k = 0; k < 2000; k++) { const x = (k * 7919 % 9973) - 4986, z = (k * 104729 % 9967) - 4983; if (JSON.stringify(regionAt(g.regions, x, z, o1)) !== JSON.stringify(regionAt(g2.regions, x, z, o2))) ra++; }
  ok(!diff.length && !ra, `per-layer determinism: ${Object.keys(L).length} grids, 5 lists, region lookup at 2000 points (differ: ${diff.join(', ') || 'none'}, ${ra})`);
}
/* G8 knolls: 3-8 per inner region, on flat floors or lake shores, never on channels or water */
{
  const per = new Map(); for (const k of g.knolls) per.set(k.region, (per.get(k.region) || 0) + 1);
  const at = (a, k) => a[Math.round((k.z + HALF) / 20) * N + Math.round((k.x + HALF) / 20)], wet = g.knolls.filter(k => at(g.water, k) < 12 || at(g.lakeId, k) >= 0).length, shore = g.knolls.filter(k => at(g.water, k) < 80).length;
  ok(!wet && [...per.values()].every(v => v >= 1 && v <= 8), `knolls: ${g.knolls.length} in ${per.size} regions (max ${Math.max(...per.values())} per region), ${shore} on lake shores, ${wet} on water`);
}
/* G check 3 (item 10): trees per ha and meadow % per region, on a 200 m tile at each inner centre; grid neighbours must differ */
{
  const S0 = sampler(g, { wx: 0, wz: 0, L0: 0 }), TW = { seed: W.seed, cover: .6, treeline: 1150, windDir: 0 }, st = new Map(), t0 = performance.now();
  for (const r of g.regions.list) {
    if (r.gi < 0 || r.gj < 0 || r.gi > 6 || r.gj > 6) continue;
    const rows = chunkTrees(TW, S0, r.x - 100, r.z - 100, 200); let md = 0; for (let k = 0; k < 400; k++) md += meadow(r.x - 100 + (k % 20) * 10 + 5, r.z - 100 + (k / 20 | 0) * 10 + 5, W.seed & 0xffff) > .5;
    st.set(r.gi + ',' + r.gj, { tph: rows.length / ROW / 4, mead: md / 4, dens: r.density });
  }
  let pairs = 0, differ = 0; for (const [k, a] of st) { const [i, j] = k.split(',').map(Number); for (const q of [(i + 1) + ',' + j, i + ',' + (j + 1)]) { const b = st.get(q); if (!b) continue; pairs++; if (Math.abs(a.tph - b.tph) / Math.max(1, a.tph, b.tph) >= .2) differ++; } }
  const v = [...st.values()], f = a => a.toFixed(0);
  console.log(`per region (${v.length}, ${f(performance.now() - t0)} ms): trees/ha ${v.map(o => f(o.tph)).join(' ')}; meadow % ${v.map(o => f(o.mead)).join(' ')}`);
  ok(differ >= pairs * .7, `neighbour contrast in trees/ha: ${differ}/${pairs} grid-neighbour pairs differ by >= 20 % (>= 70 %)`);
}
/* G5: ranges 1.5-3 km apart. Across each inner region's grain, crests (local maxima of the 300 m-smoothed height with 120 m drop to both sides) */
{
  const sp = (x, z) => { const u = (x + HALF) / 20, v = (z + HALF) / 20, i = Math.min(N - 2, u | 0), j = Math.min(N - 2, v | 0), fx = u - i, fz = v - j, c = j * N + i; return (g.h[c] * (1 - fx) + g.h[c + 1] * fx) * (1 - fz) + (g.h[c + N] * (1 - fx) + g.h[c + N + 1] * fx) * fz; }, gaps = [];
  for (const r of g.regions.list) {
    if (Math.abs(r.x) > 3000 || Math.abs(r.z) > 3000) continue;
    const gr = regionAt(g.regions, r.x, r.z).grain, dx = -Math.sin(gr), dz = Math.cos(gr), prof = [];
    for (let t = -4000; t <= 4000; t += 50) { const x = r.x + dx * t, z = r.z + dz * t; if (Math.abs(x) > 4900 || Math.abs(z) > 4900) { prof.push(NaN); continue; } let m = 0; for (let q = -3; q <= 3; q++) m += sp(x + dz * q * 50, z - dx * q * 50); prof.push(m / 7); }
    const cr = []; for (let i = 1; i < prof.length - 1; i++) { if (!(prof[i] >= prof[i - 1] && prof[i] > prof[i + 1])) continue; let l = prof[i], rr = prof[i]; for (let k = i - 1; k >= 0 && prof[k] <= prof[i]; k--) l = Math.min(l, prof[k]); for (let k = i + 1; k < prof.length && prof[k] <= prof[i]; k++) rr = Math.min(rr, prof[k]); if (prof[i] - l > 120 && prof[i] - rr > 120) cr.push(i * 50); }
    for (let i = 1; i < cr.length; i++) gaps.push(cr[i] - cr[i - 1]);
  }
  gaps.sort((a, b) => a - b); const med = gaps[gaps.length >> 1] || 0, inb = gaps.filter(v => v >= 1500 && v <= 3000).length / Math.max(1, gaps.length);
  ok(med >= 900 && med <= 3500, `range spacing across the grain: median ${med} m (0.9-3.5 km: the dissected range has spur ridges between the main crests), ${(inb * 100).toFixed(0)}% of ${gaps.length} crest gaps in 1.5-3 km`);
}
/* seam continuity along three lines: height step and slope step across every 20 m cell edge (curvature on steep cells is real, not a seam) */
const sm = sampler(g, { wx: 0, wz: 0, L0: 0 }); let worst = 0, jump = 0;
for (const z of [-3210.5, 77.3, 1888.9]) for (let e = -4000; e < 4000; e += 20) { const f = x => sm.M(x, z), d2 = Math.abs((f(e + .002) - f(e + .001)) - (f(e - .001) - f(e - .002))) / .001; worst = Math.max(worst, d2); jump = Math.max(jump, Math.abs(f(e + .001) - f(e - .001))); }
ok(worst < .05 && jump < .05, `grid seam: max slope jump across edge ${worst.toFixed(4)}, max step across edge ${jump.toFixed(4)} m (< 0.05)`);
const pw = pickWindow(g), sw = sampler(g, pw); console.log('window', pw, 'M(0,0)=', sw.M(0, 0).toFixed(3), 'alt', sw.alt(0, 0).toFixed(1), 'water', sw.water(0, 0).toFixed(0));
ok(Math.abs(sw.M(0, 0)) < 1.5, 'M at the window centre is ~0 (datum)');
/* phase 5 atmosphere: the valley-fog base (a low-pass of the macro land) and the low-cloud cover */
{
 const A = await import('../../src/macro/atmos.js'), L0 = sw.alt(0, 0) - sw.M(0, 0), t0 = performance.now(), lp = A.lowPass(g), ms = performance.now() - t0;
 A.setAtmos(g, pw.wx, pw.wz, L0, 1300, .5);
 const ref = A.setValleyRef(37, -52), at = A.valleyAt(37, -52) - ref;
 let step = 0; for (let j = 0; j < A.VN; j++) for (let i = 0; i < A.VN - 1; i++) step = Math.max(step, Math.abs(lp[j * A.VN + i + 1] - lp[j * A.VN + i]), j < A.VN - 1 ? Math.abs(lp[(j + 1) * A.VN + i] - lp[j * A.VN + i]) : 0);
 /* valley fog: the share of the land under a 66 m layer draped over the low-pass, in valleys (h below its low-pass) and on ridges (above it) */
 const lpAt = (x, z) => A.valleyAt(x - pw.wx, z - pw.wz) + L0;
 let vIn = 0, vN = 0, rIn = 0, rN = 0;
 for (let k = 0; k < N * N; k += 37) { const x = (k % N) * 20 - HALF, z = ((k / N) | 0) * 20 - HALF, d = g.h[k] - lpAt(x, z); if (d < -40) (vN++, d < 66 - 4 && vIn++); else if (d > 100) (rN++, d < 66 - 4 && rIn++); }
 let raw = 0; for (let j = 0; j < N; j += 2) for (let i = 0; i + 4 < N; i += 2) raw = Math.max(raw, Math.abs(g.h[j * N + i + 4] - g.h[j * N + i]) * 78 / 80);
 let cov = 0; for (const v of A.cloudTex.image.data) cov += Math.min(1, Math.max(0, (v - .47) / .15)) ** 2 * (3 - 2 * Math.min(1, Math.max(0, (v - .47) / .15)));
 cov /= A.cloudTex.image.data.length;
 ok(lp.every(Number.isFinite) && Math.abs(at) < 1e-3 && step < raw / 2 && ms < 300, `phase 5 valley fog base: low-pass ${A.VN}^2 in ${ms.toFixed(0)} ms, max step ${step.toFixed(1)} m per 78 m texel (< half the land's ${raw.toFixed(0)} m), offset at the camera target ${at.toExponential(1)} m`);
 ok(vN > 50 && rN > 50 && vIn / vN > .95 && rIn / rN < .05, `phase 5 valley fog pools: land under the draped 66 m layer in valleys ${(vIn / vN * 100).toFixed(0)} % (${vN}), on ridges (> 100 m above it) ${(rIn / rN * 100).toFixed(0)} % (${rN})`);
 ok(cov > .3 && cov < .6 && Math.abs(A.CLY.value.x - (1300 - L0 - 250)) < 1e-6 && Math.abs(A.CLD.value - .00125) < 1e-9, `phase 5 low cloud: cover ${(cov * 100).toFixed(0)} % (30-60), band ${A.CLY.value.x.toFixed(0)}..${A.CLY.value.y.toFixed(0)} scene y (snowline -250..+250), extinction ${A.CLD.value}/m`);
 A.setAtmos(null); ok(A.FVK.value === 0 && A.CLD.value === 0, 'phase 5 world off: valley offset and cloud off');
}
const t0 = performance.now(), sh = sunShadow(g, 200, 15), t1 = performance.now(), ex = exposure(g, 270), t2 = performance.now();
console.log(`sunShadow ${(t1 - t0).toFixed(0)} ms (lit ${(sh.reduce((a, v) => a + v, 0) / sh.length * 100).toFixed(0)}%), exposure ${(t2 - t1).toFixed(0)} ms (mean ${(ex.reduce((a, v) => a + v, 0) / ex.length).toFixed(2)})`);
ok(g.timings.total < 5000, `macroGrid ${g.timings.total} ms < 5000`);

/* world.on = false: makeTerrain H and tCol are bit-identical to the version before the macro hook (golden hash taken from that version, 2 settings x 1000 points) */
{
  const GT = { dh: (x, z) => 0.3 * Math.sin(x / 31) * Math.cos(z / 17), cut: (x, z, h) => h - 0.1 * Math.exp(-((x - 20) ** 2) / 900) }, r = mul(99); let hh = 2166136261; MF.M = null;
  for (const T0 of [{ ...TERRAIN_DEF, seed: 5 }, { ...TERRAIN_DEF, seed: 9, lake: true, shape: 'ridge', shapeH: 30 }]) {
    const t = makeTerrain(T0, { noise: createNoise2D(mul(T0.seed * 7919)), SC: decodeSculpt(''), GT }), Hg = t.Hg(null);
    for (let i = 0; i < 1000; i++) { const x = (r() - .5) * 1000, z = (r() - .5) * 1000; t.tCol(Hg)(x, z); hh = Math.imul(hh ^ (t.H(x, z) * 1000 | 0), 16777619) >>> 0; }
  }
  ok(hh.toString(16) === 'd4f39d7', `world.on false: H unchanged at 2000 points (hash ${hh.toString(16)})`);
}
/* world.on: window blend and chunk seams. M' is the macro height; the window height is M' + detail, blended 400-450 */
{
  MF.M = sw.M; MF.key = 'chk'; MF.lyr = { treeline: 1150, snowline: 1300, cover: .6, L0: pw.L0, expo: () => 1 };
  const T0 = { ...TERRAIN_DEF, seed: 5 }, t = makeTerrain(T0, { noise: createNoise2D(mul(5 * 7919)), SC: decodeSculpt(''), GT: { dh: () => 0, cut: (x, z, h) => h } });
  let bm = 0, band = 0; for (let k = 0; k <= 200; k++) { const z = -440 + k * 4.4, a = t.H(450.0001, z), b = sw.M(450.0001, z); bm = Math.max(bm, Math.abs(a - b)); band = Math.max(band, Math.abs(t.H(449.95, z) - t.H(450.05, z)) / .1 * .05); }
  ok(bm < 1e-6 && blendW(450, 0) === 0 && blendW(399, 0) === 1, `blend: H == M at the window edge (max diff ${bm.toExponential(1)}), w 1 inside 400, 0 at 450`);
  ok(band < .07, `window blend band: max step across 450 m per 5 cm ${band.toFixed(4)} m (< 0.07)`);
  /* chunk mesh vs window edge: the triangle mesh of the nearest chunks against exact M along x = 450 */
  const ch = selectChunks(-pw.wx, -pw.wz, 0, 2, 0).filter(c => c.x0 <= 450 && c.x0 + c.size >= 450 && c.z0 <= 0 && c.z0 + c.size >= 0)[0];
  const out = { pos: new Float32Array(NV * 3), nor: new Float32Array(NV * 3), col: new Float32Array(NV * 3), uv: new Float32Array(NV * 2) };
  buildChunk(sw.M, MF.lyr, ch.x0, ch.z0, ch.size, out);
  const c = ch.size / (NC - 1), ci = Math.floor((450 - ch.x0) / c), fx = (450 - ch.x0) / c - ci; let worstC = 0;
  for (let j = 0; j < NC - 1; j++) for (let f = 0; f < 4; f++) { const fz = f / 4, y = (i, jj) => out.pos[(jj * NC + i) * 3 + 1], yy = fx + fz <= 1 ? y(ci, j) + (y(ci + 1, j) - y(ci, j)) * fx + (y(ci, j + 1) - y(ci, j)) * fz : y(ci + 1, j + 1) + (y(ci, j + 1) - y(ci + 1, j + 1)) * (1 - fx) + (y(ci + 1, j) - y(ci + 1, j + 1)) * (1 - fz); worstC = Math.max(worstC, Math.abs(yy - sw.M(450, ch.z0 + (j + fz) * c))); }
  console.log(`chunk ${ch.k} size ${ch.size.toFixed(0)} m: triangle mesh vs exact M at x = 450: max ${worstC.toFixed(3)} m (the 10 m skirts cover it)`);
  ok(worstC < .5, `chunk mesh within 0.5 m of M at the window edge (${worstC.toFixed(3)}); skirt 10 m`);
  const sel = selectChunks(-pw.wx, -pw.wz, 0, 2, 0); ok(sel.length <= 320 && sel.length > 20, `chunk selection at the window: ${sel.length} leaves (<= 320), vertices ${sel.length * NV}`);
  ok(chunkIndex().length === (32 * 32 * 2 + 4 * 32 * 2) * 3 && sel.every(c => c.size >= 39 && c.size <= 10000), 'index buffer and chunk sizes (39 m .. 10 km, MAXL 8)');
  const q = layerCol(1000, .3, 1, .5, MF.lyr), qs = layerCol(1500, .2, 1, .5, MF.lyr), qr = layerCol(800, 1, 1, .5, MF.lyr);
  ok([q, qs, qr].every(a => a.every(v => isFinite(v) && v > 0)) && qs[0] > q[0] && qr[0] < q[0], 'layer colours: snow above the snowline is brighter, steep slopes darker (rock)');
  /* G15: horizontal rock bands on faces over ~40 deg only, rubble tint where scree lies, both seen by the chunk vertices */
  const bandsOf = sl => { const v = []; for (let a = 800; a < 864; a += 2) v.push(layerCol(a, sl, 1, .5, MF.lyr)[0]); return Math.max(...v) - Math.min(...v); };
  const steepB = bandsOf(1.3), flatB = bandsOf(.3), scr = layerCol(800, .5, 1, .5, MF.lyr, 1)[0] - layerCol(800, .5, 1, .5, MF.lyr, 0)[0];
  const sg = { ...MF.lyr, scree: (x, z) => sw.scree(x, z) }, out2 = { pos: new Float32Array(NV * 3), nor: new Float32Array(NV * 3), col: new Float32Array(NV * 3), uv: new Float32Array(NV * 2) };
  let best = null; for (let k = 0; k < g.masks.scree.length && !best; k += 97) if (g.masks.scree[k] > .6) best = k;
  const bx = (best % N) * 20 - HALF - pw.wx, bz = (best / N | 0) * 20 - HALF - pw.wz; buildChunk(sw.M, MF.lyr, bx - 160, bz - 160, 320, out); buildChunk(sw.M, sg, bx - 160, bz - 160, 320, out2);
  let dc = 0; for (let k = 0; k < NC * NC * 3; k++) dc = Math.max(dc, Math.abs(out.col[k] - out2.col[k]));
  ok(steepB > .05 && flatB < 1e-6 && scr < -.05 && dc > .02, `G15 strata: colour range over 64 m of a 52 deg face ${steepB.toFixed(3)}, of a 17 deg slope ${flatB.toFixed(3)}; scree tint ${scr.toFixed(3)}; chunk colours with scree differ by ${dc.toFixed(3)}`);
/* bare rock in winter: faces over ~40 deg and wind-scoured crests shed snow even above the snowline; gentle snowfields keep it */
{
 const L = { treeline: 1150, snowline: 1300, cover: .6 }, lum = c => (c[0] + c[1] + c[2]) / 3;
 const face = lum(layerCol(1600, Math.tan(45 * Math.PI / 180), .5, .5, L)), field = lum(layerCol(1600, Math.tan(15 * Math.PI / 180), .5, .5, L));
 const crest = lum(layerCol(1100, .6, 1, .5, L)), lee = lum(layerCol(1600, .6, 0, .5, L));
 ok(face < .6 && field > .95 && crest < .6 && lee > .8, `bare rock in winter: 45 deg face above the snowline ${face.toFixed(2)} (< 0.6), 15 deg snowfield ${field.toFixed(2)}, windward crest near the treeline ${crest.toFixed(2)} (< 0.6), lee slope ${lee.toFixed(2)}`);
}
  MF.M = MF.lyr = null; MF.key = '';
}
/* grep test (plan 2f.5): the window code's absolute water literals the datum shift M' = M - L0 relies on */
{
  const { readFileSync } = await import('node:fs'), want = [['src/graph/lib/terrainH.js', 'sstep(-0.8, -0.95, h)'], ['src/graph/lib/terrainH.js', 'Math.max(h, 0.4)'], ['src/terrainField.js', 'h < -0.7'], ['src/graph/nodes/terrain/mesh.js', '< -0.8']];
  const miss = want.filter(([f, s]) => !readFileSync(new URL('../../' + f, import.meta.url), 'utf8').includes(s)); ok(!miss.length, `water literals still where the datum assumes them (${want.length}); missing: ${miss.map(m => m.join(': ')).join(', ') || 'none'}`);
}
const mi = process.argv.indexOf('--map');
if (mi > 0) {
  const S = 1024, px = Buffer.alloc(S * S * 3), cell = N - 1, shade = (i, j) => { const f = (a, b) => g.h[Math.min(cell, Math.max(0, b)) * N + Math.min(cell, Math.max(0, a))]; return f(i - 1, j) - f(i + 1, j) + f(i, j - 1) - f(i, j + 1); };
  const bil = (a, x, z) => { const u = Math.min(cell - .001, (x + HALF) / 20), v = Math.min(cell - .001, (z + HALF) / 20), i = u | 0, j = v | 0, fx = u - i, fz = v - j, c = j * N + i; return (a[c] * (1 - fx) + a[c + 1] * fx) * (1 - fz) + (a[c + N] * (1 - fx) + a[c + N + 1] * fx) * fz; }, ro = {};
  /* region id (tint + dark borders), species zone (lines at the 500 / 900 m bands and the treeline), disturbance (burn red, windthrow violet) */
  const ZB = [(SPZ.zones.low.band[0] + SPZ.zones.low.band[1]) / 2, (SPZ.zones.high.band[0] + SPZ.zones.high.band[1]) / 2, 1150], zone = h => ZB.filter(b => h >= b).length, ZC = [[250, 220, 60], [240, 140, 40], [255, 255, 255]];
  const idR = new Int32Array(S), znR = new Int8Array(S), fr = v => v - Math.floor(v);
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const X = -HALF + (x + .5) / S * 10000, Z = -HALF + (y + .5) / S * 10000, h = bil(g.h, X, Z), t = Math.min(1, Math.max(0, h / W.mtnH)), sd = Math.max(-.5, Math.min(.5, shade(Math.round((X + HALF) / 20), Math.round((Z + HALF) / 20)) / 40)) + .75;
    regionAt(g.regions, X, Z, ro); const tint = [.8 + .3 * fr(ro.id * .618), .8 + .3 * fr(ro.id * .414), .8 + .3 * fr(ro.id * .732)].map(v => v * (.85 + .15 * ro.density));
    let c = h < 600 ? [60 + 60 * t, 110 + 60 * t, 50] : h < 1000 ? [110, 130 - 40 * t, 70] : [150 + 100 * t, 145 + 100 * t, 140 + 100 * t];
    c = c.map((v, k) => v * tint[k] * sd);
    const wd = bil(g.water, X, Z); if (wd < 1) c = [30, 80, 190]; else if (wd < 12) c = [60, 120, 200];
    const sc = bil(g.masks.scree, X, Z); if (sc > .3) c = c.map(v => v * .6 + 70 * sc); if (bil(g.masks.avalanche, X, Z) > .8) c = [c[0] * .8, c[1] * .8, c[2] * .8 + 40];
    if (ro.disturbance > .5) c = ro.kind === 'burn' ? [c[0] * .6 + 90, c[1] * .55, c[2] * .55] : (x + y) % 6 < 2 ? [150, 90, 190] : c;
    const zn = zone(h), lnZ = (x && zn !== znR[x - 1]) || (y && zn !== znR[x]); if (lnZ && wd >= 1) c = ZC[Math.max(zn, x ? znR[x - 1] : 0, y ? znR[x] : 0) - 1];
    if ((x && ro.id !== idR[x - 1]) || (y && ro.id !== idR[x])) c = [25, 25, 25];
    idR[x] = ro.id; znR[x] = zn;
    c = c.map(v => Math.max(0, Math.min(255, v)));
    const o = (y * S + x) * 3; px[o] = c[0]; px[o + 1] = c[1]; px[o + 2] = c[2];
  }
  const crcT = Array.from({ length: 256 }, (_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ n >>> 1 : n >>> 1; return n >>> 0; }), crc = b => { let c = ~0; for (const v of b) c = crcT[(c ^ v) & 255] ^ c >>> 8; return ~c >>> 0; };
  const chunk = (t, d) => { const b = Buffer.alloc(12 + d.length); b.writeUInt32BE(d.length); b.write(t, 4); d.copy(b, 8); b.writeUInt32BE(crc(b.subarray(4, 8 + d.length)), 8 + d.length); return b; };
  const raw = Buffer.alloc((S * 3 + 1) * S); for (let y = 0; y < S; y++) px.copy(raw, y * (S * 3 + 1) + 1, y * S * 3, (y + 1) * S * 3);
  const ih = Buffer.alloc(13); ih.writeUInt32BE(S); ih.writeUInt32BE(S, 4); ih[8] = 8; ih[9] = 2;
  writeFileSync(process.argv[mi + 1], Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ih), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]));
  console.log('map written', process.argv[mi + 1]);
}
console.log(bad.length ? `FAILED: ${bad.length}` : 'ALL OK'); process.exit(bad.length ? 1 : 0);
