/* node tools/graph/macro-texel-check.mjs : Render mode colour texels against picture pixels over the frame, from the ground and from the air, before (the plan of tracer.js up to 57725bc: sharp 240 m tile, 2.5 km and 10 km
   tiles, four steep tiers [50, 200, 600, open] in the widened frustum) and after (tracerPlan.js groundPlan: footprint bands to 5.2 km, steep tiers by slant distance only for faces that are in view, turned towards the
   camera and not hidden behind a nearer ridge). Cameras: L (3080, 480 at 12 m over the ground, to (3500, 200), 28 mm), K (0, 0, 60 m up to (-67, -2275, y 240), 35 mm), P (1500, -900, 60 up, to (2380, -1800, y -60),
   35 mm) and M (-500, -3800, 1500 m up, to (-500, 0), 24 mm); 36 mm sensor, 1500 px wide. The ground is a 20 m grid of the scene's macro field (the chunks' own 1-8 m cells are finer, so the steep share is a
   little different). Per pixel: the texel of the map that colours the ground there (x its stretch 1 / normal.y on the top tiles) over the metres one pixel covers at that distance; prints median, 90th percentile and worst. */
import { macroGrid } from '../../src/macro/height.js';
import { sampler, pickWindow } from '../../src/macro/sample.js';
import { planSteep, CUT } from '../../src/macro/tracerSteep.js';
import { footprint, planBands, steepTiers, pixelAt, horizonTable, cameraVis, HALF_W } from '../../src/macro/tracerPlan.js';
const fails = [], ok = (c, m) => { console.log((c ? 'ok   ' : 'FAIL ') + m); if (!c) fails.push(m); };
const seed = 1, g = macroGrid({ seed, size: 10000, mtnH: 1500, mtnScale: 1, erosion: 0.6 }), pw = pickWindow(g), L0 = sampler(g, pw).alt(0, 0), S = sampler(g, { wx: pw.wx, wz: pw.wz, L0 }), M = S.M;
const CELL = 20, HALF = 4900, n = (2 * HALF) / CELL + 1, P = new Float32Array(n * n * 3), N = new Float32Array(n * n * 3), I = [];
for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) { const x = -HALF + i * CELL, z = -HALF + j * CELL, k = j * n + i, e = 10, gx = (M(x + e, z) - M(x - e, z)) / (2 * e), gz = (M(x, z + e) - M(x, z - e)) / (2 * e), l = Math.hypot(gx, 1, gz); P.set([x, M(x, z), z], k * 3); N.set([-gx / l, 1 / l, -gz / l], k * 3); if (i < n - 1 && j < n - 1) I.push(k, k + n, k + 1, k + 1, k + n, k + n + 1); }
const Iu = Uint32Array.from(I), nt = Iu.length / 3;
const cams = {
 L: { o: [3080, M(3080, 480) + 12, 480], t: [3500, M(3500, 200), 200], f: 28 },
 K: { o: [0, M(0, 0) + 60, 0], t: [-67, 240, -2275], f: 35 },
 P: { o: [1500, M(1500, -900) + 60, -900], t: [2380, -60, -1800], f: 35 },
 M: { o: [-500, M(-500, -3800) + 1500, -3800], t: [-500, M(-500, 0), 0], f: 24 }
};
const unit = v => { const l = Math.hypot(...v); return v.map(c => c / l); }, cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const basis = c => { const o = { x: c.o[0], y: c.o[1], z: c.o[2] }, fwd = unit([c.t[0] - o.x, c.t[1] - o.y, c.t[2] - o.z]), right = unit(cross(fwd, [0, 1, 0])), up = cross(right, fwd); return { o, B: { fwd, right, up, tanH: 18 / c.f, tanV: 12 / c.f } }; };
const ray = (B, u, v) => unit([0, 1, 2].map(k => B.fwd[k] + B.right[k] * u * B.tanH + B.up[k] * v * B.tanV));
const hit = (o, d) => { let t = 1, y0; for (; t < 9000; t += Math.max(2, t * 0.003)) { const x = o.x + d[0] * t, z = o.z + d[2] * t; if (Math.abs(x) > 4890 || Math.abs(z) > 4890) return null; if (o.y + d[1] * t < M(x, z)) { let a = t - Math.max(2, t * 0.003), b = t; for (let q = 0; q < 14; q++) { const m = (a + b) / 2; if (o.y + d[1] * m < M(o.x + d[0] * m, o.z + d[2] * m)) b = m; else a = m; } return { x: o.x + d[0] * b, y: o.y + d[1] * b, z: o.z + d[2] * b, d: b }; } } return null; };
const triAt = (x, z) => { const fi = (x + HALF) / CELL, fj = (z + HALF) / CELL, i = Math.min(n - 2, Math.floor(fi)), j = Math.min(n - 2, Math.floor(fj)), u = fi - i, v = fj - j; return (j * (n - 1) + i) * 2 + (u + v > 1 ? 1 : 0); }; // a b c = k, k+n, k+1 (u + v < 1) ; k+1, k+n, k+n+1
const GROUND_TIERS = [[50, 24, 40, 2048], [200, 50, 12, 4096], [600, 120, 3.5, 4096], [Infinity, 240, 0.8, 2048]];
const q = (a, f) => a[Math.min(a.length - 1, Math.floor(a.length * f))];
function evaluate(name, c, mode) {
 const { o, B } = basis(c), W = 1500 * HALF_W / basis(c).B.tanH, /* pixelAt assumes a 35 mm lens: scale the width so a pixel is 2 tanH d / 1500 */ t0 = performance.now(), snap = v => Math.round(v / 50) * 50, rays = [];
 for (let j = 0; j <= 32; j++) for (let i = 0; i <= 32; i++) rays.push(ray(B, i / 16 - 1, j / 16 - 1));
 let bands = null, so, mem = 0, memB = 0;
 const vfov = 2 * Math.atan(B.tanV), tanW = Math.tan(Math.min(150 * Math.PI / 180, vfov * 1.6 + 12 * Math.PI / 180) / 2);
 if (mode === 'old') so = { cy: o.y, vis: cameraVis(o, B, null, { widen: tanW / B.tanV }), tiers: GROUND_TIERS };
 else {
  const pts = footprint(o, rays, M, 5200); bands = planBands(pts, { W, dmaxCap: 5200, budget: 32e6 });
  const H = horizonTable(o, M, { maxD: 5200 });
  so = { cy: o.y, back: true, vis: cameraVis(o, B, H, { widen: 1.25 }), tiers: steepTiers(bands ? bands.dmin : 30, { W, n: 4, dmax: 5200, px: [2048, 4096, 4096, 2048] }) };
 }
 const plan = planSteep(P, N, Iu, nt, { cx: o.x, cz: o.z, ...so });
 const dens = new Map(); plan.atlases.forEach((at, ai) => { mem += at.PX * at.PX * 4; at.patches.forEach(p => p.tris.forEach(t => dens.set(t, at.dens))); });
 if (bands) memB = bands.texels * 4;
 const topTexel = (x, z, d) => {
  let tx = 10000 / 4096;
  if (Math.abs(x - o.x) < 1250 && Math.abs(z - o.z) < 1250) tx = Math.min(tx, 2500 / 4096);
  if (mode === 'old' && Math.abs(x - snap(o.x)) < 120 && Math.abs(z - snap(o.z)) < 120) tx = Math.min(tx, 240 / 4096);
  if (bands) for (const b of bands.bands) if (x >= b.x0 && x <= b.x1 && z >= b.z0 && z <= b.z1) tx = Math.min(tx, b.texel);
  return tx;
 };
 const DB = {}, R = [], NX = 150, NY = 100; let steepPx = 0, lost = 0;
 for (let j = 0; j < NY; j++) for (let i = 0; i < NX; i++) {
  const h = hit(o, ray(B, ((i + 0.5) / NX) * 2 - 1, ((j + 0.5) / NY) * 2 - 1)); if (!h) continue;
  const t = triAt(h.x, h.z), ny = plan.F[t * 3 + 1]; let tx;
  if (plan.steep[t]) { tx = 1 / dens.get(t); steepPx++; } else { tx = topTexel(h.x, h.z, h.d) / Math.max(0.2, Math.abs(ny)); if (Math.abs(ny) < CUT) lost++; }
  R.push(tx / pixelAt(h.d, W));
  if (process.env.DEBUG) { const b = (plan.steep[t] ? 'steep ' : 'top   ') + [100, 300, 1000, 2000, 3500, 9e9].find(v => h.d < v); (DB[b] ??= []).push(R.at(-1)); }
 }
 R.sort((a, b) => a - b);
 if (process.env.DEBUG) for (const k of Object.keys(DB).sort()) { const v = DB[k].sort((a, b) => a - b); console.log('    ' + k.padEnd(12), v.length, 'px  med', q(v, 0.5).toFixed(2), 'p90', q(v, 0.9).toFixed(2)); }
 const mb = (mem + memB) / 1048576;
 console.log(`${name} ${mode.padEnd(3)}: median ${q(R, 0.5).toFixed(2)}  p90 ${q(R, 0.9).toFixed(2)}  worst ${R.at(-1).toFixed(2)}  | steep pixels ${(100 * steepPx / R.length).toFixed(0)} %, steep faces left in the top tiles ${(100 * lost / R.length).toFixed(1)} %, atlas dens ${plan.atlases.map(a => a.dens.toFixed(2)).join('/')} px/m | bands ${bands ? bands.bands.length : '-'} | memory ${mb.toFixed(0)} MB (bands ${(memB / 1048576).toFixed(0)}, steep ${(mem / 1048576).toFixed(0)}) | ${((performance.now() - t0) / 1000).toFixed(1)} s`);
 return { p90: q(R, 0.9), mb };
}
const res = {};
for (const [name, c] of Object.entries(cams)) for (const mode of ['old', 'new']) res[name + mode] = evaluate(name, c, mode);
for (const name of Object.keys(cams)) ok(res[name + 'new'].p90 <= 1.5, `camera ${name}: 90 % of the pixels have a texel at most 1.5 pixels (${res[name + 'new'].p90.toFixed(2)}, before ${res[name + 'old'].p90.toFixed(2)})`);
ok(Object.keys(cams).every(k => res[k + 'new'].mb <= 320), 'bands + steep atlases at most 320 MB');
process.exit(fails.length ? 1 : 0);
