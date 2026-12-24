/* Sky view bake (src/macro/skyview.js): known shapes against their analytic value, range, the window seam, worker time and memory on a real world.
   Usage: node tools/graph/macro-skyview-check.mjs */
import { skyView, skyPyramid, skyAt, SKY } from '../../src/macro/skyview.js';
import { macroGrid } from '../../src/macro/height.js';
import { NF, FCELL } from '../../src/macro/fine.js';
const bad = [];
const ok = (c, m) => { console.log((c ? 'ok   ' : 'FAIL ') + m); if (!c) bad.push(m); };
const HALF = 5000, mk = f => { const h = new Float32Array(NF * NF); for (let j = 0; j < NF; j++) for (let i = 0; i < NF; i++) h[j * NF + i] = f(-HALF + i * FCELL, -HALF + j * FCELL); return h; };
const at = (r, x, z) => r.v[Math.round((z + HALF) / r.cell) * r.n + Math.round((x + HALF) / r.cell)] / 255;
const near = (a, b, tol) => Math.abs(a - b) <= tol;
const flat = skyView(mk(() => 100), NF, FCELL);
ok(near(at(flat, 0, 0), 1, 1 / 255) && near(at(flat, -4000, 3000), 1, 1 / 255), `flat plane: ${at(flat, 0, 0).toFixed(3)} (1)`);
const slope = skyView(mk((x, z) => 0.6 * x + 0.3 * z), NF, FCELL);
ok(near(at(slope, 0, 0), 1, 2 / 255) && near(at(slope, 1500, -800), 1, 2 / 255), `planar slope: ${at(slope, 0, 0).toFixed(3)} (1, tilt is not occlusion)`);
const vg = skyView(mk(x => Math.abs(x)), NF, FCELL); /* V gully, 45 degree walls, axis along z */
ok(near(at(vg, 0, 0), Math.SQRT1_2, 0.012), `V gully bottom: ${at(vg, 0, 0).toFixed(3)} (analytic ${Math.SQRT1_2.toFixed(3)})`);
ok(at(vg, 200, 0) > 0.55 && at(vg, 200, 0) < 0.8, `V gully wall: ${at(vg, 200, 0).toFixed(3)} (a point on a 45 degree wall faces the other wall at its own height: darker than open ground, about the bottom's value)`);
const pit = skyView(mk((x, z) => Math.hypot(x, z)), NF, FCELL); /* cone pit, 45 degrees all round */
ok(near(at(pit, 0, 0), 0.5, 0.012), `conical pit bottom: ${at(pit, 0, 0).toFixed(3)} (analytic 0.500)`);
const rg = skyView(mk(x => -Math.abs(x)), NF, FCELL);
ok(near(at(rg, 0, 0), 1, 1 / 255), `ridge crest: ${at(rg, 0, 0).toFixed(3)} (1)`);
const wide = skyView(mk(x => Math.abs(x) * 0.3), NF, FCELL); /* shallow gully: 16.7 degree walls: V = mean 1 / (1 + (0.3 cos a)^2) */
let an = 0; for (let k = 0; k < 3600; k++) an += 1 / (1 + (0.3 * Math.cos(k * Math.PI / 1800)) ** 2); an /= 3600;
ok(near(at(wide, 0, 0), an, 0.012), `shallow gully (0.3): ${at(wide, 0, 0).toFixed(3)} (analytic ${an.toFixed(3)})`);
ok(flat.v.length === flat.n * flat.n && flat.n === 1001 && flat.cell === 10, `grid ${flat.n}^2 of ${flat.cell} m, ${(flat.v.length / 1e6).toFixed(2)} MB at one byte a cell`);
console.log(`worker time on flat ${flat.ms} ms`);
/* the real world */
const t = Date.now(), g = macroGrid({ seed: 1, size: 10000, mtnH: 900, mtnScale: 1, erosion: 0.6 }); console.log(`macroGrid ${Date.now() - t} ms (not part of the bake)`);
const r = skyView(g.hf, NF, FCELL);
let mn = 255, mx = 0, sum = 0; for (const v of r.v) { if (v < mn) mn = v; if (v > mx) mx = v; sum += v; }
ok(mn >= 0 && mx <= 255 && mn / 255 > 0.05, `real world: range ${(mn / 255).toFixed(2)} .. ${(mx / 255).toFixed(2)}, mean ${(sum / r.v.length / 255).toFixed(3)}`);
ok(r.ms < 1500, `bake time ${r.ms} ms (< 1500 under no load; the worker is not the main thread)`);
/* seams: no step across the window's +-450 m square (the window ground and the macro ground read the same grid) and none between any neighbours beyond what the terrain makes */
let seam = 0, all = 0; const steps = [];
for (let j = 0; j < r.n - 1; j++) for (let i = 0; i < r.n - 1; i++) { const a = r.v[j * r.n + i], d = Math.max(Math.abs(a - r.v[j * r.n + i + 1]), Math.abs(a - r.v[(j + 1) * r.n + i])); all = Math.max(all, d); steps.push(d); const x = -HALF + i * r.cell, z = -HALF + j * r.cell; if (Math.abs(Math.max(Math.abs(x), Math.abs(z)) - 450) < 15) seam = Math.max(seam, d); }
steps.sort((a, b) => a - b); const p999 = steps[Math.floor(steps.length * 0.999)];
ok(seam <= p999, `window seam (|x| or |z| = 450 m): largest neighbour step ${seam}/255 against the world's 99.9th percentile ${p999} (largest anywhere ${all})`);
const pyr = skyPyramid(r);
ok(pyr.length >= 4 && pyr.at(-1).n <= 64 && near(skyAt(pyr, 0, 0, 0), r.v[500 * r.n + 500] / 255, 1 / 255), `pyramid ${pyr.map(p => p.n).join(' > ')}, ${(pyr.reduce((s, p) => s + p.v.length, 0) / 1e6).toFixed(2)} MB`);
/* determinism and no dependence on anything but heights */
const r2 = skyView(g.hf, NF, FCELL); let same = true; for (let i = 0; i < r.v.length; i += 997) if (r.v[i] !== r2.v[i]) same = false;
ok(same, 'deterministic');
console.log(`memory: output ${(r.v.length / 1e6).toFixed(2)} MB, transient far lattice ${(SKY.dirs * 501 * 501 * 4 / 1e6).toFixed(1)} MB`);
console.log(bad.length ? `FAILED: ${bad.length}` : 'ALL OK'); process.exit(bad.length ? 1 : 0);
