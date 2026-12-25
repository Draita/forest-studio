/* node tools/graph/macro-mirror-check.mjs : the trees the planar mirror (live/planar.js) needs and the main camera's view does not select (forest.js update: plan() culls chunks against the main frustum, pickNear takes the trees in it).
   The mirror camera is the main camera reflected in the water's plane, so its view is the main frustum reflected: [nx, ny, nz, c] -> [nx, -ny, nz, c + 2 h ny]. Per camera (rB: scene (10, 1.5 up, 372) to (28, 355), 24 mm; K, V, C as in
   macro-forest-load-check) with the water level h = the ground at the nearest water within 250 m: every tree of the chunks round the camera is projected through both frusta (+-48 m slack as pickNear, 10 m up for the crown):
   the trees only the mirror sees, then what plan() / pickNear select with and without the mirror set: instances and triangles (an impostor card 2; a near level-2 mesh about 8 % of a 3 000 triangle tree). */
import { macroGrid } from '../../src/macro/height.js';
import { sampler, pickWindow } from '../../src/macro/sample.js';
import { buildChunk, order, plan, keyOf, CHUNK, MID } from '../../src/macro/forestCore.js';
import { pickNear } from '../../src/macro/nearPick.js';
const seed = 1, g = macroGrid({ seed, size: 10000, mtnH: 1500, mtnScale: 1, erosion: 0.6 }), pw = pickWindow(g), L0 = sampler(g, pw).alt(0, 0), S = sampler(g, { wx: pw.wx, wz: pw.wz, L0 });
const world = { seed, cover: 0.6, treeline: 1000, snowline: 1150, windDir: 0, wx: pw.wx, wz: pw.wz, fill: false, L0 };
const unit = v => { const l = Math.hypot(...v); return v.map(c => c / l); }, cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]], dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cams = { rB: [[10, S.M(10, 372) + 1.5, 372], [28, S.M(28, 355), 355], 24], K: [[0, S.M(0, 0) + 60, 0], [-67, 240, -2275], 35], V: [[0, S.M(0, 0) + 420, 0], [-800, S.M(-800, 680), 680], 35], C: [[-3500, S.M(-3500, 3200) + 40, 3200], [-4380, S.M(-4380, 4160), 4160], 28] };
const waterLevel = (x, z) => { let best = null; for (let b = -250; b <= 250; b += 10) for (let a = -250; a <= 250; a += 10) { const d = Math.hypot(a, b); if (S.water(x + a, z + b) < 1 && (!best || d < best[0])) best = [d, S.M(x + a, z + b)]; } return best; };
const bad = [], ok = (c, m) => (console.log((c ? 'ok   ' : 'FAIL ') + m), c || bad.push(m));
const BUD = 100000;
for (const [name, [o, t, f]] of Object.entries(cams)) {
 const fwd = unit([t[0] - o[0], t[1] - o[1], t[2] - o[2]]), right = unit(cross(fwd, [0, 1, 0])), up = cross(right, fwd), tH = 18 / f, tV = 12 / f, pl = (n, p) => [n[0], n[1], n[2], -dot(n, p)];
 const planes = [unit([0, 1, 2].map(k => right[k] + fwd[k] * tH)), unit([0, 1, 2].map(k => -right[k] + fwd[k] * tH)), unit([0, 1, 2].map(k => up[k] + fwd[k] * tV)), unit([0, 1, 2].map(k => -up[k] + fwd[k] * tV)), fwd].map(n => pl(n, o));
 const wl = waterLevel(o[0], o[2]);
 if (!wl) { console.log(`${name}: no water within 250 m`); continue; }
 const h = wl[1], mir = [planes.map(([a, b, c, d]) => [a, -b, c, d + 2 * h * b])];
 const recs = new Map(); for (const c of order(o[0], o[2], 0, 1, { has: () => false }, MID + CHUNK)) { const k = keyOf(c.ix, c.iz); if (!recs.has(k)) recs.set(k, buildChunk(world, S, c.ix, c.iz)); }
 const ins = (P, x, y, z) => P.every(p => p[0] * x + p[1] * (y + 10) + p[2] * z + p[3] >= -48);
 let only = 0, onlyNear = 0, nearAll = 0, both = 0;
 for (const rec of recs.values()) for (let i = 0; i < rec.n; i++) { const x = rec.data[i * 4], y = rec.data[i * 4 + 1], z = rec.data[i * 4 + 2], d = Math.hypot(x - o[0], z - o[2]); if (d > MID) continue; const m = ins(mir[0], x, y, z), a = ins(planes, x, y, z); if (a) both++; if (m && !a) { only++; if (d < 85) onlyNear++; } if (d < 85) nearAll++; }
 const cp = { x: o[0], z: o[2] }, p0 = plan(recs.values(), cp, planes, BUD), p1 = plan(recs.values(), cp, planes, BUD, mir), sum = P => { let n = 0; for (const { rec, frac } of P.values()) n += rec.n * frac; return Math.round(n); };
 const shapes = [...recs.values()].filter(r => Math.hypot((r.bb[0] + r.bb[3]) / 2 - o[0], (r.bb[2] + r.bb[5]) / 2 - o[2]) < 85 + CHUNK).map(r => ({ s: 0, b: r.data, end: r.n, h: () => 20, light: false }));
 const nA = pickNear(shapes, { x: o[0], z: o[2], R: 85, near: 30, planes, sun: null, max: 700, maxCast: 0 }), nB = pickNear(shapes, { x: o[0], z: o[2], R: 85, near: 30, planes, mirror: mir, sun: null, max: 700, maxCast: 0 });
 const farMain = sum(p0), farMir = sum(p1), extraNear = nB.list.length - nA.list.length;
 console.log(`${name}: water level ${h.toFixed(1)} m at ${wl[0].toFixed(0)} m; trees within ${MID} m seen by the main view ${both}, only by the mirror ${only} (of those within 85 m: ${onlyNear} of ${nearAll})`);
 console.log(`     far (impostors): ${farMain} -> ${farMir} instances (+${farMir - farMain}, +${2 * (farMir - farMain)} triangles); near meshes: ${nA.list.length} -> ${nB.list.length} (+${extraNear}, level 2 at about 240 triangles: +${extraNear * 240})`);
 ok(farMir >= farMain && nB.list.length >= nA.list.length, `${name}: the mirror sets only add`);
 ok(sum(plan(recs.values(), cp, planes, BUD, null)) === farMain, `${name}: no mirror set (no water in view): the selection is the main view's`);
}
console.log(bad.length ? 'FAILED' : 'all ok'); process.exit(bad.length ? 1 : 0);
