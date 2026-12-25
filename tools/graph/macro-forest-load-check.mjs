/* node tools/graph/macro-forest-load-check.mjs : the load of the mid-tier impostors in node. Real scene (seed 1, mtnH 1500, erosion 0.6, treeline 1000), chunks from forestCore.buildChunk, plan() as forest.js runs it.
   View K (scene (0, 0), 60 m up, looking at (-67, -2275, y 240), 35 mm lens, 1920 x 1080) and the macro-forest-check's three spots (looking along +z, 90 degree frustum, 1.7 m up). Prints per view: the trees drawn
   (the budget step included), the pixels they fill (every tree a quad 0.5 H wide, H = 22 m x its scale, summed over the screen: the fill the GPU pays) and the overdraw (that fill over the pixels any quad covers,
   counted on a 240 x 135 grid), and how many drawn trees stand more than 60 m inside a closed stand (neighbour cover on 30 m cells). */
import { macroGrid } from '../../src/macro/height.js';
import { sampler, pickWindow } from '../../src/macro/sample.js';
import { BELT } from '../../src/macro/trees.js';
if (process.env.NOBELT) BELT.on = false;
import { buildChunk, order, plan, keyOf, CHUNK, MID } from '../../src/macro/forestCore.js';
const seed = 1, g = macroGrid({ seed, size: 10000, mtnH: 1500, mtnScale: 1, erosion: 0.6 }), pw = pickWindow(g), L0 = sampler(g, pw).alt(0, 0), S = sampler(g, { wx: pw.wx, wz: pw.wz, L0 });
const world = { seed, cover: 0.6, treeline: 1000, snowline: 1150, windDir: 0, wx: pw.wx, wz: pw.wz, fill: false, L0 };
const recs = new Map(), need = (cx, cz) => { for (const c of order(cx, cz, 0, 1, { has: () => false }, MID + CHUNK)) { const k = keyOf(c.ix, c.iz); if (!recs.has(k)) recs.set(k, buildChunk(world, S, c.ix, c.iz)); } };
const unit = v => { const l = Math.hypot(...v); return v.map(c => c / l); }, cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]], dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
function view(name, o, t, f) {
 const fwd = unit([t[0] - o[0], t[1] - o[1], t[2] - o[2]]), right = unit(cross(fwd, [0, 1, 0])), up = cross(right, fwd), tH = 18 / f, tV = 12 / f;
 const pl = (n, p) => [n[0], n[1], n[2], -dot(n, p)], sides = [[1, 0], [-1, 0], [0, 1], [0, -1]].map(([a, b]) => { const n = unit([0, 1, 2].map(k => a * right[k] / tH * -1 * -1 + b * up[k] / tV + fwd[k] * 0)); return n; });
 // inside planes: n . (p - o) >= 0 with n = fwd * tan + side: (right * 1 + fwd * tH) etc.
 const planes = [unit([0, 1, 2].map(k => right[k] + fwd[k] * tH)), unit([0, 1, 2].map(k => -right[k] + fwd[k] * tH)), unit([0, 1, 2].map(k => up[k] + fwd[k] * tV)), unit([0, 1, 2].map(k => -up[k] + fwd[k] * tV)), fwd].map(n => pl(n, o));
 need(o[0], o[2]);
 const w = plan(recs.values(), { x: o[0], z: o[2] }, planes), fpx = 1920 / (2 * tH), GW = 240, GH = 135, cnt = new Uint16Array(GW * GH);
 let drawn = 0, fill = 0, interior = 0, cells = new Map();
 for (const { rec, frac } of w.values()) for (let s = 0; s < rec.counts.length; s++) { const n = Math.floor(rec.counts[s] * frac); for (let i = 0; i < n; i++) {
  const r = (rec.start[s] + i) * 4, x = rec.data[r], y = rec.data[r + 1], z = rec.data[r + 2], k = Math.floor(rec.data[r + 3] / 512) / 600, dx = [x - o[0], y - o[1], z - o[2]], zc = dot(dx, fwd);
  drawn++; if (zc < 1) continue;
  const H = 22 * k, hp = (H * fpx) / zc, wp = 0.5 * hp, cx = 960 + (dot(dx, right) * fpx) / zc, cy = 540 - (dot(dx, up) * fpx) / zc - hp / 2;
  fill += Math.min(1920 * 1080, wp * hp);
  const x0 = Math.max(0, Math.floor((cx - wp / 2) / 8)), x1 = Math.min(GW - 1, Math.floor((cx + wp / 2) / 8)), y0 = Math.max(0, Math.floor(cy / 8)), y1 = Math.min(GH - 1, Math.floor((cy + hp) / 8));
  for (let yy = y0; yy <= y1; yy++) for (let xx = x0; xx <= x1; xx++) cnt[yy * GW + xx]++;
 } }
 let cov = 0, layers = 0; for (const c of cnt) if (c) { cov++; layers += c; }
 { let ti = 0, tn = 0; for (const { rec } of w.values()) (ti += rec.interior, tn += rec.n); console.log(`  interior trees ${(100 * ti / tn).toFixed(0)} % of the chunks in view`); }
 console.log(`${name.padEnd(8)} drawn ${String(drawn).padStart(6)}  fill ${(fill / 1e6).toFixed(1)} Mpx  covered ${(cov * 64 / 1e6).toFixed(2)} Mpx  quads per covered 8 x 8 block ${(layers / Math.max(1, cov)).toFixed(1)}`);
 return { drawn, fill, over: layers / Math.max(1, cov) };
}
const R = { K: view('K', [0, S.M(0, 0) + 60, 0], [-67, 240, -2275], 35), V: view('V', [0, S.M(0, 0) + 420, 0], [-800, S.M(-800, 680), 680], 35), C: view('C', [-3500, S.M(-3500, 3200) + 40, 3200], [-4380, S.M(-4380, 4160), 4160], 28) };
for (const [x, z] of [[0, -900], [900, 0], [-600, 700]]) R[x + ',' + z] = view(x + ',' + z, [x, S.M(x, z) + 1.7, z], [x, S.M(x, z) + 1.7, z + 100], 18 / 1);
const lim = +process.env.DRAWN || 75000; let bad = 0;
for (const [k, r] of Object.entries(R)) if (r.drawn > lim) (console.log(`FAIL ${k}: ${r.drawn} drawn > ${lim}`), bad++);
console.log(bad ? 'FAILED' : 'all ok'); process.exit(bad ? 1 : 0);
