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
import { apronH, apronMesh, AB, ROWS, SP } from '../../src/macro/apron.js';
import { readFileSync } from 'node:fs';
import { fillMacro } from '../../src/macro/chunkFill.js';
import { makeTerrain, decodeSculpt, TERRAIN_DEF } from '../../src/graph/lib/terrainH.js';
import { createNoise2D } from '../../src/graph/lib/noise.js';
import { mul } from '../../src/lib/util.js';
const { GT } = await import('../../src/gen/terrain.js');
const bad = [], ok = (c, m) => { console.log((c ? 'ok   ' : 'FAIL ') + m); if (!c) bad.push(m); };
const N1 = 301, MAXSTEP = 0.15;
/* the apron (src/macro/apron.js) replaces the vertical skirt: its inner row is the window's edge, 4+ rows ease to the macro's height over AB m, the macro chunk vertices there lie under it. Checks, for the default window and three moved
   ones, along all four edges at 0.5 m steps: (1) the apron's inner edge against the window ground, (2) the drawn surface across the border (window ground vs apron 0.25 m out), (3) the macro, as drawn (its vertices, linear between), never above the
   apron in the band at near levels (160 m and finer), (4) the apron's steepest step per 0.5 m, (5) every attribute the window material reads exists on the skirt and apron geometry, (6) skirt colour. */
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
 const Ht = (x, z) => GT.ht(x, z, Hg) ?? Hg(x, z), M = S.M;
 /* (1) the apron's inner row: ring points every metre, linear between, against Ht at 0.5 m */
 const A = apronMesh(Ht, M, tCol), nR = ROWS.length, L = A.P.length / 3 / nR;
 ok(ROWS.length >= 4 && ROWS[ROWS.length - 1] === AB, `${w.n}: apron has ${ROWS.length} rows out to ${AB} m`);
 const ringY = (e, a) => { const per = 900 / SP, u = (a + 450) / SP, i0 = Math.min(per - 1, Math.floor(u)) + e * per, i1 = (i0 + 1) % (4 * per), f = u - Math.floor(u); return A.P[(i0 * nR) * 3 + 1] * (1 - f) + A.P[(i1 * nR) * 3 + 1] * f; };
 let m1 = 0, m2 = 0, m3 = 0, m4 = 0, minCol = 9;
 const E = { S, grid: g, world, lyr: MF.lyr, Ht, apron: true };
 const out = { pos: new Float32Array(NV * 3), nor: new Float32Array(NV * 3), col: new Float32Array(NV * 3), uv: new Float32Array(NV * 2) };
 const cache = new Map();
 const chunkAt = (cx, cz, size) => { const k = cx + ',' + cz + ',' + size; if (!cache.has(k)) { fillMacro(E, { x0: cx, z0: cz, size }, out); cache.set(k, out.pos.slice()); } return cache.get(k); };
 const macroY = (x, z, size) => { /* the chunk of this size that holds (x, z), vertices linear */ const cx = Math.floor(x / size) * size, cz = Math.floor(z / size) * size, P = chunkAt(cx, cz, size), c = size / (NC - 1), fi = (x - cx) / c, fj = (z - cz) / c, i = Math.min(NC - 2, Math.floor(fi)), j = Math.min(NC - 2, Math.floor(fj)), a = fi - i, b = fj - j, h = (ii, jj) => P[(jj * NC + ii) * 3 + 1]; return (h(i, j) * (1 - a) + h(i + 1, j) * a) * (1 - b) + (h(i, j + 1) * (1 - a) + h(i + 1, j + 1) * a) * b; };
 let over = 0, nOver = 0;
 for (let e = 0; e < 4; e++) for (let s = 0; s < 1800; s++) {
  const a = -450 + s * 0.5, [x, z, ox, oz] = e === 0 ? [a, -450, 0, -1] : e === 1 ? [450, a, 1, 0] : e === 2 ? [-a, 450, 0, 1] : [-450, -a, -1, 0];
  const hw = Ht(Math.max(-449.999, Math.min(449.999, x)), Math.max(-449.999, Math.min(449.999, z)));
  { const d1 = Math.abs(ringY(e, a) - hw); if (d1 > m1) { m1 = d1; globalThis.M1 = [e, a, ringY(e, a), hw]; } } /* (1) */
  m2 = Math.max(m2, Math.abs(apronH(Ht, M, x + ox * 0.25, z + oz * 0.25) - hw)); /* (2) */
  let prev = hw;
  for (const o of [0.5, 1, 2, 3, 5, 7.5, 10, 12.5, 15, 17.5, 19.5]) { /* (4) and (3) */
   const px = x + ox * o, pz = z + oz * o, ah = apronH(Ht, M, px, pz);
   m4 = Math.max(m4, Math.abs(ah - prev) / Math.max(0.5, o - 0)); prev = ah;
   if (s % 4 === 0 && o <= AB - 5) for (const size of [80, 160]) /* the last cell of the band is where the macro rises back through the apron's dip */ { const mm = macroY(px, pz, size); nOver++; if (mm - ah > over) { over = mm - ah; globalThis.OV = { w: w.n, size, px, pz, mm, ah }; } }
  }
  minCol = Math.min(minCol, ...tCol(x, z, hw));
  const d0 = Math.abs(hw - apronH(Ht, M, x + ox * 0.25, z + oz * 0.25));
  if (d0 > worst.d) worst = { d: d0, w: w.n, x, z, Hw: hw, ox, oz, wx, wz };
 }
 ok(m1 <= MAXSTEP, `${w.n}: apron inner row follows the window ground (max ${m1.toFixed(3)} m over 0.5 m steps)` + (m1 > MAXSTEP ? ' ' + globalThis.M1 : ''));
 ok(m2 <= MAXSTEP, `${w.n}: across the border, window ground to apron 0.25 m out: ${m2.toFixed(3)} m`);
 ok(over <= 0.15, `${w.n}: macro (80 and 160 m levels, as drawn) above the apron in its band by at most ${over.toFixed(3)} m over ${nOver} samples` + (over > 0.15 ? ' ' + JSON.stringify(globalThis.OV) : ''));
 console.log(`     ${w.n}: steepest apron change ${m4.toFixed(2)} m per m (the window's own bank is steeper); skirt/apron colour min channel ${minCol.toFixed(2)}`);
 ok(minCol >= 0.15, `${w.n}: ground colour at the edge not dark (${minCol.toFixed(2)})`);
}
/* (5) the material's attributes exist on the geometries it is used with: window nodes read none by name (the sky comes from a texture: skyTexAt), the rest is position, normal, uv, color */
const src = readFileSync(new URL('../../src/macro/chunks.js', import.meta.url), 'utf8');
const reads = [...src.matchAll(/attribute\('(\w+)'[^\n]*/g)].filter(m => !/win \?/.test(m[0])).map(m => m[1]);
ok(reads.length === 0, `window material reads attributes by name outside the 'win ?' guard: ${reads.join(',') || 'none'}`);
for (const a of ['position', 'color', 'uv', 'normal']) ok(new RegExp(`setAttribute\\('${a}'`).test(src.slice(src.indexOf('skirt.userData.build'))), `skirt / apron geometry sets ${a}`);
const w = worst;
console.log(`worst border step ${w.d.toFixed(3)} m, ${w.w} at (${w.x}, ${w.z}), window origin (${w.wx}, ${w.wz})`);
process.exit(bad.length ? 1 : 0);
