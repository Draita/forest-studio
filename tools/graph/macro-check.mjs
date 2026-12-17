/* Macro terrain check (plan 2f + G). Usage: node tools/graph/macro-check.mjs [--map out.png] */
import { deflateSync } from 'node:zlib';
import { writeFileSync } from 'node:fs';
import { macroGrid, regionAt, N, HALF } from '../../src/macro/height.js';
import { sampler, pickWindow } from '../../src/macro/sample.js';
import { sunShadow, exposure } from '../../src/macro/shadow.js';
const W = { seed: 12345, size: 10000, mtnH: 1500, mtnScale: 1, erosion: .5 }, bad = [];
const ok = (c, m) => { console.log((c ? 'ok   ' : 'FAIL ') + m); if (!c) bad.push(m); };
const g = macroGrid(W), g2 = macroGrid(W);
console.log('per-step ms', g.timings);
ok(g.hash === g2.hash, `determinism: ${g.hash} == ${g2.hash}`);
let mx = -1e9, mn = 1e9; for (const v of g.h) { mx = Math.max(mx, v); mn = Math.min(mn, v); }
ok(mx <= W.mtnH && mx > W.mtnH * .9, `max altitude ${mx.toFixed(0)} m <= mtnH ${W.mtnH} (min ${mn.toFixed(0)})`);
ok(g.lakes.length >= 3 && g.lakes.length <= 12, `lakes ${g.lakes.length} (3-12)`);
ok(g.peaks.length >= 3 && g.peaks.every(p => p.h <= W.mtnH) && g.peaks.filter(p => p.dominant).length >= 1, `peaks ${g.peaks.length}, dominant ${g.peaks.filter(p => p.dominant).length}`);
ok(g.peaks.every((p, i) => g.peaks.every((q, k) => k <= i || Math.hypot(p.x - q.x, p.z - q.z) >= 3000)), 'peaks >= 3 km apart');
ok(g.rivers.length > 0, `rivers ${g.rivers.length}, knolls ${g.knolls.length}`);
ok(!Array.from(g.h).some(v => !isFinite(v)) && [g.masks.scree, g.masks.avalanche, g.masks.rock, g.water, g.flow].every(a => a.every(v => isFinite(v) && v >= (a === g.water ? 0 : 0))), 'no NaN, masks >= 0');
const cov = a => (a.reduce((s, v) => s + (v > .3), 0) / a.length * 100).toFixed(1) + '%';
console.log(`mask coverage: scree ${cov(g.masks.scree)} avalanche ${cov(g.masks.avalanche)} rock ${cov(g.masks.rock)}`);
/* region determinism + neighbour contrast: adjacent grid regions differ in density */
const dens = g.regions.list.filter(r => r.gi >= 0 && r.gi < 7 && r.gj >= 0 && r.gj < 7); let low = 0, cnt = 0;
for (const r of dens) for (const q of dens) if (Math.abs(r.gi - q.gi) + Math.abs(r.gj - q.gj) === 1) { cnt++; if (Math.abs(r.density - q.density) >= .1) low++; }
ok(low === cnt, `neighbour density contrast ${low}/${cnt} pairs differ by >= 0.1`);
ok(JSON.stringify(regionAt(g.regions, 123, -456)) === JSON.stringify(regionAt(g2.regions, 123, -456)), 'region lookup deterministic');
/* seam continuity along three lines: height step and slope step across every 20 m cell edge (curvature on steep cells is real, not a seam) */
const sm = sampler(g, { wx: 0, wz: 0, L0: 0 }); let worst = 0, jump = 0;
for (const z of [-3210.5, 77.3, 1888.9]) for (let e = -4000; e < 4000; e += 20) { const f = x => sm.M(x, z), d2 = Math.abs((f(e + .002) - f(e + .001)) - (f(e - .001) - f(e - .002))) / .001; worst = Math.max(worst, d2); jump = Math.max(jump, Math.abs(f(e + .001) - f(e - .001))); }
ok(worst < .05 && jump < .05, `grid seam: max slope jump across edge ${worst.toFixed(4)}, max step across edge ${jump.toFixed(4)} m (< 0.05)`);
const pw = pickWindow(g), sw = sampler(g, pw); console.log('window', pw, 'M(0,0)=', sw.M(0, 0).toFixed(3), 'alt', sw.alt(0, 0).toFixed(1), 'water', sw.water(0, 0).toFixed(0));
ok(Math.abs(sw.M(0, 0)) < 1.5, 'M at the window centre is ~0 (datum)');
const t0 = performance.now(), sh = sunShadow(g, 200, 15), t1 = performance.now(), ex = exposure(g, 270), t2 = performance.now();
console.log(`sunShadow ${(t1 - t0).toFixed(0)} ms (lit ${(sh.reduce((a, v) => a + v, 0) / sh.length * 100).toFixed(0)}%), exposure ${(t2 - t1).toFixed(0)} ms (mean ${(ex.reduce((a, v) => a + v, 0) / ex.length).toFixed(2)})`);
ok(g.timings.total < 5000, `macroGrid ${g.timings.total} ms < 5000`);

const mi = process.argv.indexOf('--map');
if (mi > 0) {
  const S = 1024, px = Buffer.alloc(S * S * 3), cell = N - 1, shade = (i, j) => { const f = (a, b) => g.h[Math.min(cell, Math.max(0, b)) * N + Math.min(cell, Math.max(0, a))]; return f(i - 1, j) - f(i + 1, j) + f(i, j - 1) - f(i, j + 1); };
  const bil = (a, x, z) => { const u = Math.min(cell - .001, (x + HALF) / 20), v = Math.min(cell - .001, (z + HALF) / 20), i = u | 0, j = v | 0, fx = u - i, fz = v - j, c = j * N + i; return (a[c] * (1 - fx) + a[c + 1] * fx) * (1 - fz) + (a[c + N] * (1 - fx) + a[c + N + 1] * fx) * fz; }, ro = {};
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const X = -HALF + (x + .5) / S * 10000, Z = -HALF + (y + .5) / S * 10000, h = bil(g.h, X, Z), t = Math.min(1, Math.max(0, h / W.mtnH)), sd = Math.max(-.5, Math.min(.5, shade(Math.round((X + HALF) / 20), Math.round((Z + HALF) / 20)) / 40)) + .75;
    regionAt(g.regions, X, Z, ro); const tint = [.9 + .1 * ro.density, 1, .9 + .1 * ro.roughness];
    let c = h < 600 ? [60 + 60 * t, 110 + 60 * t, 50] : h < 1000 ? [110, 130 - 40 * t, 70] : [150 + 100 * t, 145 + 100 * t, 140 + 100 * t];
    c = c.map((v, k) => v * tint[k] * sd);
    const wd = bil(g.water, X, Z); if (wd < 1) c = [30, 80, 190]; else if (wd < 12) c = [60, 120, 200];
    const sc = bil(g.masks.scree, X, Z); if (sc > .3) c = c.map(v => v * .6 + 70 * sc); if (bil(g.masks.avalanche, X, Z) > .8) c = [c[0] * .8, c[1] * .8, c[2] * .8 + 40];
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
