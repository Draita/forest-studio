/* Macro river handover check (plan 3b) on the golden seeds. Usage: node tools/graph/macro-rivers-check.mjs
   Per seed: the window's macro river (rivers.js windowRiver) is deterministic, <= 200 points, and both ends lie on the +-450 window edge;
   the window carves it (graph buildStreams with world.on, the river handed in through field.js MF.riv); its ice surface meets the macro ribbon
   (ribbonGeo, M' + 0.25 m) on the edge within 0.3 m; the ribbons are finite. */
import { macroGrid } from '../../src/macro/height.js';
import { sampler, pickWindow } from '../../src/macro/sample.js';
import { windowRiver, ribbons, ribbonGeo, WIN, EXT } from '../../src/macro/rivers.js';
import { MF } from '../../src/macro/field.js';
import { buildStreams } from '../../src/graph/lib/erode.js';
import { makeTerrain, decodeSculpt, TERRAIN_DEF } from '../../src/graph/lib/terrainH.js';
import { createNoise2D } from '../../src/graph/lib/noise.js';
import { mul } from '../../src/lib/util.js';
import GOLD from './golden-seeds.json' with { type: 'json' };

const bad = [];
const ok = (c, m) => {
 console.log((c ? 'ok   ' : 'FAIL ') + m);
 if (!c) bad.push(m);
};
let withRiver = 0;
for (const seed of GOLD.seeds) {
 const W = { seed, size: 10000, mtnH: 1500, mtnScale: 1, erosion: 0.5 };
 const g = macroGrid(W);
 const pw = pickWindow(g);
 const sm = sampler(g, pw);
 const L0 = sm.alt(0, 0);
 const S2 = sampler(g, { wx: pw.wx, wz: pw.wz, L0 });
 const r = windowRiver(g, pw.wx, pw.wz);
 ok(JSON.stringify(r) === JSON.stringify(windowRiver(g, pw.wx, pw.wz)), `seed ${seed}: window river deterministic`);
 const rib = ribbonGeo(ribbons(g), S2.M, pw.wx, pw.wz);
 /* every strip triangle faces up (counter-clockwise from above): a down-facing ribbon is lit from below and shaded as a cliff */
 const up = t => {
  const [a, b, c] = [0, 1, 2].map(k => rib.I[t + k] * 3);
  return (rib.P[b + 2] - rib.P[a + 2]) * (rib.P[c] - rib.P[a]) - (rib.P[b] - rib.P[a]) * (rib.P[c + 2] - rib.P[a + 2]) > 0;
 };
 let down = 0;
 for (let t = 0; t < rib.I.length; t += 3) if (!up(t)) down++;
 ok(rib.P.every(Number.isFinite) && rib.I.length > 0 && !down, `seed ${seed}: ${g.rivers.length} macro rivers, ribbon ${rib.P.length / 3} vertices, ${rib.I.length / 3} triangles, ${down} facing down`);
 if (!r) {
  console.log(`     seed ${seed}: no macro river crosses the window (wx ${pw.wx}, wz ${pw.wz})`);
  continue;
 }
 withRiver++;
 const e = p => Math.max(Math.abs(p[0]), Math.abs(p[1]));
 const onE = p => Math.abs(e(p) - WIN) < 0.2 || Math.abs(e(p) - WIN - EXT) < 0.2; /* the river runs EXT m on past the border (rivers.js) */
 ok(r.path.length <= 200 && (onE(r.path[0]) || r.src) && onE(r.path.at(-1)), `seed ${seed}: window river ${r.path.length} points (<= 200), ends on the edge or at its source (${e(r.path[0]).toFixed(1)}${r.src ? ' source' : ''}, ${e(r.path.at(-1)).toFixed(1)}), width ${r.w.toFixed(1)} m`);
 /* the window carves it: world.on, M' under the stack, only the handed-in river */
 MF.M = S2.M;
 MF.key = 'rv' + seed;
 MF.riv = r;
 MF.lyr = { treeline: 1150, snowline: 1300, cover: 0.6, L0, expo: () => 1 };
 const T = { ...TERRAIN_DEF, seed: 5, stream: true, macro: true };
 const t = makeTerrain(T, { noise: createNoise2D(mul(T.seed * 7919)), SC: decodeSculpt(''), GT: { dh: () => 0, cut: (x, z, h) => h } });
 const ST = buildStreams(T, t.Hu);
 const s = ST?.str.find(q => q.river);
 ok(!!s && ST.str.length === 1, `seed ${seed}: the window carves the macro river only (${ST?.str.length ?? 0} course, ${s?.n ?? 0} m)`);
 if (s) {
  let worst = 0;
  for (const i of [0, s.n - 1]) {
   const x = s.x[i];
   if (Math.max(Math.abs(x), Math.abs(s.z[i])) < WIN - 15) continue; /* a source inside the window: no ribbon to meet */
   const z = s.z[i];
   const ice = s.bed[i] + 0.09;
   /* the macro ribbon lies .25 over the lowest of the centre and both banks (gen/terrain.js river(), now also what the window carve uses: lib/erode.js is the same function); the centre alone was the old copy's level, 0.9 m off on a sloping bank (seed 7) */
   const hw = s.w[i] / 2, nx = -s.tz[i], nz = s.tx[i], rb = Math.min(S2.M(x, z), S2.M(x + nx * hw, z + nz * hw), S2.M(x - nx * hw, z - nz * hw)) + 0.25;
   worst = Math.max(worst, Math.abs(ice - rb));
  }
  ok(worst < 0.3, `seed ${seed}: window ice meets the macro ribbon on the edge (max step ${worst.toFixed(3)} m < 0.3)`);
 }
 MF.M = MF.lyr = MF.riv = null;
 MF.key = '';
}
ok(withRiver >= GOLD.seeds.length / 2, `${withRiver}/${GOLD.seeds.length} golden windows have a macro river`);
console.log(bad.length ? `FAILED: ${bad.length}` : 'ALL OK');
process.exit(bad.length ? 1 : 0);
