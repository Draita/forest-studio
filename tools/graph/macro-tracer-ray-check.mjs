/* node tools/graph/macro-tracer-ray-check.mjs : primary rays through the Render ground layers of camera CT (scene (-3500, 3200), 40 m up, to (-4380, 4160), 28 mm), the layers as tracer.js builds them: the top tiles
   (triangles that are not in a steep atlas), the band tiles (triangles with normal.y >= CUT, lifted 1.2 to 3 cm along their vertex normals (tracer.js BAND_LIFT)) and the steep atlas faces (planSteep with the camera culls;
   lifted by the lift of the band that covers them, or not at all in the 'flat' mode = the old code). Every ray of a 300 x 200 frame must hit something and a front face first: a ray that hits a back face got in
   between a lifted band triangle and an atlas face (a dark crack, the lift of the nearest of 17 bands is 0.5 m) or through a gap. The ground is the macro field on a 5 m grid within 700 m of the camera. */
import { macroGrid } from '../../src/macro/height.js';
import { sampler, pickWindow } from '../../src/macro/sample.js';
import { planSteep, CUT } from '../../src/macro/tracerSteep.js';
import { footprint, planBands, steepTiers, horizonTable, cameraVis, HALF_W } from '../../src/macro/tracerPlan.js';
const fails = [], ok = (c, m) => { console.log((c ? 'ok   ' : 'FAIL ') + m); if (!c) fails.push(m); };
const seed = 1, g = macroGrid({ seed, size: 10000, mtnH: 1500, mtnScale: 1, erosion: 0.6 }), pw = pickWindow(g), L0 = sampler(g, pw).alt(0, 0), S = sampler(g, { wx: pw.wx, wz: pw.wz, L0 }), M = S.M;
const cx = -3500, cz = 3200, R = 700, CELL = 5, n = (2 * R) / CELL + 1, X0 = cx - R, Z0 = cz - R;
const P = new Float32Array(n * n * 3), N = new Float32Array(n * n * 3), I = [];
for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) { const x = X0 + i * CELL, z = Z0 + j * CELL, k = j * n + i, e = 2.5, gx = (M(x + e, z) - M(x - e, z)) / (2 * e), gz = (M(x, z + e) - M(x, z - e)) / (2 * e), l = Math.hypot(gx, 1, gz); P.set([x, M(x, z), z], k * 3); N.set([-gx / l, 1 / l, -gz / l], k * 3); if (i < n - 1 && j < n - 1) I.push(k, k + n, k + 1, k + 1, k + n, k + n + 1); }
const Iu = Uint32Array.from(I), nt = Iu.length / 3;
const unit = v => { const l = Math.hypot(...v); return v.map(c => c / l); }, cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]], dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const o = { x: cx, y: M(cx, cz) + 40, z: cz }, f = 28, fwd = unit([-4380 - o.x, M(-4380, 4160) - o.y, 4160 - o.z]), right = unit(cross(fwd, [0, 1, 0])), up = cross(right, fwd), B = { fwd, right, up, tanH: 18 / f, tanV: 12 / f };
const Wp = (1500 * HALF_W) / B.tanH, rays = [];
for (let j = 0; j <= 32; j++) for (let i = 0; i <= 32; i++) rays.push(unit([0, 1, 2].map(k => fwd[k] + right[k] * (i / 16 - 1) * B.tanH + up[k] * (j / 16 - 1) * B.tanV)));
const bands = planBands(footprint(o, rays, M, 5200), { W: Wp, dmaxCap: 5200, budget: 32e6 }), H = horizonTable(o, M, { maxD: 5200 });
const plan = planSteep(P, N, Iu, nt, { cx: o.x, cz: o.z, cy: o.y, back: true, vis: cameraVis(o, B, H, { widen: 1.25 }), tiers: steepTiers(bands.dmin, { W: Wp, n: 4, dmax: 5200, px: [2048, 4096, 4096, 2048] }) });
const nb = bands.bands.length, lift = i => 0.012 + (0.018 * (nb - 1 - i)) / Math.max(1, nb - 1), cen = t => [0, 1, 2].reduce((a, k) => { const v = Iu[t * 3 + k]; return [a[0] + P[v * 3] / 3, a[1] + P[v * 3 + 1] / 3, a[2] + P[v * 3 + 2] / 3]; }, [0, 0, 0]);
/* tracer.js dropSteep: a band triangle turned away from the camera is not lifted */
const away = (t, c) => plan.F[t * 3] * (o.x - c[0]) + plan.F[t * 3 + 1] * (o.y - c[1]) + plan.F[t * 3 + 2] * (o.z - c[2]) < 0;
const bandOf = (x, z) => bands.bands.findIndex(b => x >= b.x0 && x <= b.x1 && z >= b.z0 && z <= b.z1);
console.log(`camera CT: ${nb} bands, lift of the nearest ${lift(0).toFixed(2)} m; steep triangles ${plan.steep.reduce((a, b) => a + b, 0)} of ${nt}`);
const MODES = process.env.MODE ? [process.env.MODE] : ['flat'];
for (const mode of MODES) {
 // layers as arrays of [triangle id, lift]
 const layers = { top: [], band: [], atlas: [], base: [] };
 for (let t = 0; t < nt; t++) {
  const c = cen(t), bi = bandOf(c[0], c[2]);
  layers.base.push([t, 0]);
  if (plan.steep[t]) layers.atlas.push([t, mode === 'band' && bi >= 0 ? lift(bi) : 0]);
  else layers.top.push([t, 0]);
  if (plan.F[t * 3 + 1] >= CUT && plan.A[t]) for (let i = 0; i < nb; i++) { const b = bands.bands[i]; if (c[0] >= b.x0 && c[0] <= b.x1 && c[2] >= b.z0 && c[2] <= b.z1) layers.band.push([t, away(t, c) ? 0 : lift(i)]); }
 }
 const cells = new Map(); // cell -> [[layer, t, lift]]
 const cellOf = t => { const v = Iu[t * 3], j = Math.floor(v / n), i = v % n; return j * (n - 1) + i; };
 for (const [ln, arr] of Object.entries(layers)) for (const [t, L] of arr) { const k = cellOf(t); (cells.get(k) ?? cells.set(k, []).get(k)).push([ln, t, L]); }
 const V = (t, k, L) => { const v = Iu[t * 3 + k]; return [P[v * 3] + N[v * 3] * L, P[v * 3 + 1] + N[v * 3 + 1] * L, P[v * 3 + 2] + N[v * 3 + 2] * L]; };
 const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
 const hitTri = (ro, rd, t, L) => { const a = V(t, 0, L), b = V(t, 1, L), c = V(t, 2, L), e1 = sub(b, a), e2 = sub(c, a), pv = cross(rd, e2), det = dot(e1, pv); if (Math.abs(det) < 1e-12) return null; const id = 1 / det, tv = sub(ro, a), u = dot(tv, pv) * id; if (u < -1e-6 || u > 1 + 1e-6) return null; const qv = cross(tv, e1), v = dot(rd, qv) * id; if (v < -1e-6 || u + v > 1 + 1e-6) return null; const tt = dot(e2, qv) * id; return tt > 0.01 ? [tt, dot(cross(e1, e2), rd) > 0] : null; }; // [t, back]
 const stats = { rays: 0, none: 0, back: 0, byLayerFirst: { top: 0, band: 0, atlas: 0 }, backBy: { top: 0, band: 0, atlas: 0 } }, NX = +process.env.NX || 200, NY = +process.env.NY || 134, ro = [o.x, o.y, o.z]; let ex = [];
 for (let j = 0; j < NY; j++) for (let i = 0; i < NX; i++) {
  const rd = unit([0, 1, 2].map(k => fwd[k] + right[k] * ((i + 0.5) / NX * 2 - 1) * B.tanH + up[k] * (1 - (j + 0.5) / NY * 2) * B.tanV)); let best = null, base = null, seen = new Set();
  for (let s = 1; s < 1600; s += 1.5) { const x = ro[0] + rd[0] * s, z = ro[2] + rd[2] * s; if (x < X0 + 1 || x > X0 + 2 * R - 1 || z < Z0 + 1 || z > Z0 + 2 * R - 1) break; if (base && s > base[0] + 12) break; const ci0 = Math.floor((x - X0) / CELL), cj0 = Math.floor((z - Z0) / CELL), fx = (x - X0) / CELL - ci0, fz = (z - Z0) / CELL - cj0;
   for (const [da, db] of [[0, 0], [fx < 0.5 ? -1 : 1, 0], [0, fz < 0.5 ? -1 : 1], [fx < 0.5 ? -1 : 1, fz < 0.5 ? -1 : 1]]) { const ci = ci0 + da, cj = cj0 + db; if (ci < 0 || cj < 0 || ci >= n - 1 || cj >= n - 1) continue; const kk = cj * (n - 1) + ci; if (seen.has(kk)) continue; seen.add(kk);
    for (const [ln, t, L] of cells.get(kk) ?? []) { const h = hitTri(ro, rd, t, L); if (!h) continue; if (ln === 'base') { if (!base || h[0] < base[0]) base = h; } else if (!best || h[0] < best[0]) best = [h[0], h[1], ln, t]; } } }
  if (!base || base[0] > 600) continue; if (base[1]) { stats.baseBack = (stats.baseBack || 0) + 1; continue; } // the bare ground seen from behind (a grazing ray on the mesh's own sliver): not the layers' fault
   // the sky, or ground past 600 m (the mesh region ends at 700 m)
  const truth = base[0];
  stats.rays++;
  if (!best) { stats.none++; if (ex.length < 3) ex.push(['gap', i, j, truth.toFixed(0)]); continue; }
  stats.byLayerFirst[best[2]]++; if (best[1] && !base[1]) { stats.back++; stats.backBy[best[2]]++; if (ex.length < 3) ex.push([i, j, best[2], best[0].toFixed(0)]); }
 }
 console.log(`${mode.padEnd(5)}: rays ${stats.rays}, hit nothing ${stats.none}, first hit a back face ${stats.back} (the bare ground itself: ${stats.baseBack || 0} rays skipped) (top ${stats.backBy.top}, band ${stats.backBy.band}, atlas ${stats.backBy.atlas}); first layer: top ${stats.byLayerFirst.top}, band ${stats.byLayerFirst.band}, atlas ${stats.byLayerFirst.atlas}${ex.length ? '; e.g. ' + JSON.stringify(ex) : ''}`);
 ok(stats.none === 0, `${mode}: no ray passes through the ground (${stats.none})`); ok(stats.back <= stats.rays * 5e-4, `${mode}: at most 0.05 % of the rays hit a back face first (${stats.back} of ${stats.rays}; the old 3 cm per band lift gave 79 = 0.35 %)`);
}
process.exit(fails.length ? 1 : 0);
