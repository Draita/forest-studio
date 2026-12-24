/* node tools/graph/macro-window-edge-check.mjs [--list] : the 450 m window's edge. Walks all four edges at 1 m steps, for the default window and moved ones, and measures
   - Hw: the window ground as drawn (GT.ht ?? Hg, the river ribbon / bank included),
   - Mm: the macro chunk as drawn beside it at LOD sizes 160 / 320 / 640 m (chunkFill.fillMacro on the real Ht, vertices linear between),
   - the skirt's top (Hw), bottom (-10 m) and colour (tCol, the lowest channel),
   and fails when the step at the macro vertices exceeds 0.15 m or a skirt colour channel is under 0.15 (rock tints are 0.17-0.3). Camera for the user's picture is printed for the worst step. */
import './_docstub.mjs';
import * as THREE from 'three';
import { macroGrid, HALF, CELL, N } from '../../src/macro/height.js';
import { sampler, pickWindow } from '../../src/macro/sample.js';
import { windowRiver } from '../../src/macro/rivers.js';
import { MF } from '../../src/macro/field.js';
import { NV, NC } from '../../src/macro/chunkgrid.js';
import { fillMacro } from '../../src/macro/chunkFill.js';
import { makeTerrain, decodeSculpt, TERRAIN_DEF } from '../../src/graph/lib/terrainH.js';
import { createNoise2D } from '../../src/graph/lib/noise.js';
import { mul } from '../../src/lib/util.js';
const { GT } = await import('../../src/gen/terrain.js');
const bad = [], ok = (c, m) => { console.log((c ? 'ok   ' : 'FAIL ') + m); if (!c) bad.push(m); };
const N1 = 301, MAXSTEP = 0.15;
const W = { seed: 1, size: 10000, mtnH: 900, mtnScale: 1, erosion: 0.6 };
const g = macroGrid(W), pw0 = pickWindow(g);
const wins = [{ n: 'default', dx: 0, dz: 0 }, { n: 'moved 1', dx: 1500, dz: -900 }, { n: 'moved 2', dx: -2300, dz: 1700 }, { n: 'moved 3', dx: 640, dz: 2900 }];
let worst = { d: 0 };
for (const w of wins) {
 const wx = pw0.wx + w.dx, wz = pw0.wz + w.dz, L0 = sampler(g, { wx, wz, L0: 0 }).alt(0, 0), S = sampler(g, { wx, wz, L0 }), world = { wx, wz, L0 };
 MF.M = S.M; MF.key = 'edge' + w.n; MF.riv = windowRiver(g, wx, wz); MF.lyr = { treeline: 1150, snowline: 1300, cover: 0.6, L0, expo: () => 1, scree: S.scree };
 const T = { ...TERRAIN_DEF, seed: 5, stream: true, macro: true }, noise = createNoise2D(mul(T.seed * 7919)), SC = decodeSculpt('');
 GT.prep(T, noise, makeTerrain(T, { noise, SC, GT }).Hu);
 const t = makeTerrain(T, { noise, SC, GT }), pos = new Float32Array(N1 * N1 * 3);
 for (let iz = 0, p = 0; iz < N1; iz++) for (let ix = 0; ix < N1; ix++, p++) pos.set([ix * 3 - 450, t.H(ix * 3 - 450, iz * 3 - 450), iz * 3 - 450], p * 3);
 const Hg = t.Hg(pos), tCol = t.tCol(Hg), group = new THREE.Group();
 GT.build({ THREE, group, Hg, tCol, snow: new THREE.MeshBasicMaterial(), base: pos, carve() {} });
 const Ht = (x, z) => GT.ht(x, z, Hg) ?? Hg(x, z);
 const E = { S, grid: g, world, lyr: MF.lyr, Ht };
 const out = { pos: new Float32Array(NV * 3), nor: new Float32Array(NV * 3), col: new Float32Array(NV * 3), uv: new Float32Array(NV * 2) };
 for (const size of (process.env.SIZES || '160,320,640').split(',').map(Number)) {
  let max = 0, at = null, minCol = 9, n = 0, sum = 0, vmax = 0;
  const cache = new Map();
  const col = (cx, cz) => { const k = cx + ',' + cz; if (!cache.has(k)) { fillMacro(E, { x0: cx, z0: cz, size }, out); cache.set(k, { pos: out.pos.slice() }); } return cache.get(k).pos; };
  for (let e = 0; e < 4; e++) for (let s = 0; s < 900; s++) {
   const a = -450 + s; /* along the edge, 1 m steps */
   const [x, z, ox, oz] = e === 0 ? [a, -450, 0, -1] : e === 1 ? [450, a, 1, 0] : e === 2 ? [a, 450, 0, 1] : [-450, a, -1, 0];
   /* the chunk just outside: its vertices on the border line (i or j = 0 / 32), linear between them */
   const x0 = ox > 0 ? 450 : ox < 0 ? -450 - size : Math.floor(x / size) * size, z0 = oz > 0 ? 450 : oz < 0 ? -450 - size : Math.floor(z / size) * size;
   const P = col(x0, z0), c = size / (NC - 1);
   let Mm;
   if (ox !== 0) { const j = (z - z0) / c, j0 = Math.min(NC - 2, Math.floor(j)), i = ox > 0 ? 0 : NC - 1, f = j - j0; Mm = P[(j0 * NC + i) * 3 + 1] * (1 - f) + P[((j0 + 1) * NC + i) * 3 + 1] * f; }
   else { const i = (x - x0) / c, i0 = Math.min(NC - 2, Math.floor(i)), j = oz > 0 ? 0 : NC - 1, f = i - i0; Mm = P[(j * NC + i0) * 3 + 1] * (1 - f) + P[(j * NC + i0 + 1) * 3 + 1] * f; }
   const Hw = Ht(Math.max(-449.999, Math.min(449.999, x)), Math.max(-449.999, Math.min(449.999, z))), d = Mm - Hw, cc = tCol(x, z, Hw);
   minCol = Math.min(minCol, ...cc); n++; sum += Math.abs(d);
   if (Math.abs(((ox ? z - z0 : x - x0) / c) % 1) < 1e-9) vmax = Math.max(vmax, Math.abs(d)); /* a macro vertex itself */
   if (Math.abs(d) > max) { max = Math.abs(d); at = { x, z, Hw, Mm, ox, oz }; }
   if (Math.abs(d) > worst.d) worst = { d: Math.abs(d), w: w.n, size, x, z, Hw, Mm, ox, oz, wx, wz };
  }
  ok(vmax <= MAXSTEP, `${w.n} LOD ${size}: at the macro's own vertices the step is ${vmax.toFixed(3)} m`);
  ok(max <= (size <= 160 ? 1.6 : 99), `${w.n} LOD ${size}: between vertices (the macro's 5-20 m samples against the window's 1 m detail) edge step max ${max.toFixed(2)} m, mean ${(sum / n).toFixed(2)} m` + (at ? ` at (${at.x}, ${at.z}) window ${at.Hw.toFixed(2)} macro ${at.Mm.toFixed(2)}` : '') + `; skirt colour min channel ${minCol.toFixed(2)}`);
  ok(minCol >= 0.15, `${w.n} LOD ${size}: skirt colour not dark (${minCol.toFixed(2)})`);
 }
}
const w = worst, camOut = 12; /* stand inside the window 12 m from the edge, 1.7 m up, look along the edge */
const [ax, az] = [w.ox ? -w.ox : 0, w.oz ? -w.oz : 0];
console.log(`worst step ${w.d.toFixed(2)} m, ${w.w} LOD ${w.size} at (${w.x}, ${w.z}), window origin (${w.wx}, ${w.wz}). camera: ${(w.x + ax * camOut).toFixed(1)} ${(w.Hw + 1.7).toFixed(1)} ${(w.z + az * camOut).toFixed(1)}  target ${(w.x + (w.oz ? 1 : 0) * 40 + ax * camOut).toFixed(1)} ${(w.Hw + 1).toFixed(1)} ${(w.z + (w.ox ? 1 : 0) * 40 + az * camOut).toFixed(1)}  focal 28 (the 1.7 is above the window ground)`);
process.exit(bad.length ? 1 : 0);
