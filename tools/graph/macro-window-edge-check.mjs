/* node tools/graph/macro-window-edge-check.mjs [--list] : the 450 m window's edge. Walks all four edges at 1 m steps, for the default window and moved ones, and measures
   - Hw: the window ground as drawn (GT.ht ?? Hg, the river ribbon / bank included),
   - Mm: the macro chunk as drawn beside it at LOD sizes 160 / 320 / 640 m (chunkFill.fillMacro on the real Ht, vertices linear between),
   - the skirt's top (Hw), bottom (-10 m) and colour (tCol, the lowest channel),
   and fails when the step at the macro vertices exceeds 0.15 m or a skirt colour channel is under 0.15 (rock tints are 0.17-0.3). Camera for the user's picture is printed for the worst step. */
import './_docstub.mjs';
import * as THREE from 'three';
import { macroGrid, HALF, CELL, N } from '../../src/macro/height.js';
import { sampler, pickWindow } from '../../src/macro/sample.js';
import { windowRiver, windowRivers } from '../../src/macro/rivers.js';
import { MF } from '../../src/macro/field.js';
import { NV, NC } from '../../src/macro/chunkgrid.js';
import { apronH, apronMesh, APRON, AB, ROWS, SP } from '../../src/macro/apron.js';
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
const W = { seed: 1, size: 10000, mtnH: 1500, mtnScale: 1, erosion: 0.6 };
const g = macroGrid(W), pw0 = pickWindow(g);
const wins = [{ n: 'default', dx: 0, dz: 0 }, { n: 'moved 1', dx: 1500, dz: -900 }, { n: 'moved 2', dx: -2300, dz: 1700 }, { n: 'moved 3', dx: 640, dz: 2900 }];
let worst = { d: 0 };
for (const w of wins) {
 const wx = pw0.wx + w.dx, wz = pw0.wz + w.dz, L0 = sampler(g, { wx, wz, L0: 0 }).alt(0, 0), S = sampler(g, { wx, wz, L0 }), world = { wx, wz, L0 };
 MF.M = S.M; MF.key = 'edge' + w.n; MF.riv = windowRiver(g, wx, wz); MF.rivs = windowRivers(g, wx, wz); MF.rivs = windowRivers(g, wx, wz); MF.lyr = { treeline: 1150, snowline: 1300, cover: 0.6, L0, expo: () => 1, scree: S.scree };
 const T = { ...TERRAIN_DEF, seed: 5, stream: true, macro: true }, noise = createNoise2D(mul(T.seed * 7919)), SC = decodeSculpt('');
 GT.prep(T, noise, makeTerrain(T, { noise, SC, GT }).Hu);
 const t = makeTerrain(T, { noise, SC, GT }), pos = new Float32Array(N1 * N1 * 3);
 for (let iz = 0, p = 0; iz < N1; iz++) for (let ix = 0; ix < N1; ix++, p++) pos.set([ix * 3 - 450, t.H(ix * 3 - 450, iz * 3 - 450), iz * 3 - 450], p * 3);
 GT.fairBanks(pos); /* as graph/sinks/terrain.js does on the app's grid */
 const Hg = t.Hg(pos), tCol = t.tCol(Hg), group = new THREE.Group();
 GT.build({ THREE, group, Hg, tCol, snow: new THREE.MeshBasicMaterial(), base: pos, carve() {} });
 APRON.sink = GT.sinkApron; /* chunks.js sets this when it builds the apron */
 const Ht = (x, z) => GT.ht(x, z, Hg) ?? Hg(x, z), M = S.M;
 /* (1) the apron's inner row: ring points every metre, linear between, against Ht at 0.5 m */
 const A = apronMesh(Ht, M, tCol), nR = ROWS.length, L = A.P.length / 3 / nR;
 ok(ROWS.length >= 4 && ROWS[ROWS.length - 1] === AB, `${w.n}: apron has ${ROWS.length} rows out to ${AB} m`);
 const ringY = (e, a) => { const per = 900 / SP, u = (a + 450) / SP, i0 = Math.min(per - 1, Math.floor(u)) + e * per, i1 = (i0 + 1) % (4 * per), f = u - Math.floor(u); return A.P[(i0 * nR + 1) * 3 + 1] * (1 - f) + A.P[(i1 * nR + 1) * 3 + 1] * f; /* row 0 is the overlap strip 6 cm inside the window, 5 cm under it; row 1 is the border */ };
 let m1 = 0, m2 = 0, m3 = 0, m4 = 0, minCol = 9;
 const E = { S, grid: g, world, lyr: MF.lyr, Ht, apron: true };
 const out = { pos: new Float32Array(NV * 3), nor: new Float32Array(NV * 3), col: new Float32Array(NV * 3), uv: new Float32Array(NV * 2) };
 const cache = new Map();
 const chunkAt = (cx, cz, size) => { const k = cx + ',' + cz + ',' + size; if (!cache.has(k)) { fillMacro(E, { x0: cx, z0: cz, size }, out); cache.set(k, out.pos.slice()); } return cache.get(k); };
 const macroY = (x, z, size) => { /* the chunk of this size that holds (x, z), vertices linear */ const cx = Math.floor(x / size) * size, cz = Math.floor(z / size) * size, P = chunkAt(cx, cz, size), c = size / (NC - 1), fi = (x - cx) / c, fj = (z - cz) / c, i = Math.min(NC - 2, Math.floor(fi)), j = Math.min(NC - 2, Math.floor(fj)), a = fi - i, b = fj - j, h = (ii, jj) => P[(jj * NC + ii) * 3 + 1]; return (h(i, j) * (1 - a) + h(i + 1, j) * a) * (1 - b) + (h(i, j + 1) * (1 - a) + h(i + 1, j + 1) * a) * b; };
 let over = 0, nOver = 0;
 /* under a river's ribbon the apron and the band are sunk 3 m on purpose (apron.js APRON.sink): those samples are checked by the river block, not here */
 const sk = (x, z, r = 0) => GT.sinkApron(x, z) > 0 || (r > 0 && [[r, 0], [-r, 0], [0, r], [0, -r]].some(([a, b]) => GT.sinkApron(x + a, z + b) > 0));
 if (process.env.DBG && w.n === 'default') { const Pm = chunkAt(-480, 240, 80), c = 2.5; for (const px of [-450, -452.5, -455, -457.5]) { const i = Math.round((px + 480) / c), j = Math.round((246 - 240) / c); console.log('DBG', px, 'vertex y', Pm[(j * NC + i) * 3 + 1], 'apron', apronH(Ht, M, px, 240 + j * c), 'M', M(px, 240 + j * c)); } }
 for (let e = 0; e < 4; e++) for (let s = 0; s < 1800; s++) {
  const a = -450 + s * 0.5, [x, z, ox, oz] = e === 0 ? [a, -450, 0, -1] : e === 1 ? [450, a, 1, 0] : e === 2 ? [-a, 450, 0, 1] : [-450, -a, -1, 0];
  const hw = Ht(Math.max(-449.999, Math.min(449.999, x)), Math.max(-449.999, Math.min(449.999, z)));
  if (!sk(x, z, 1)) { const d1 = Math.abs(ringY(e, a) - hw); if (d1 > m1) { m1 = d1; globalThis.M1 = [e, a, ringY(e, a), hw]; } } /* (1) */
  if (!sk(x + ox * 0.25, z + oz * 0.25, 1)) m2 = Math.max(m2, Math.abs(apronH(Ht, M, x + ox * 0.25, z + oz * 0.25) - hw)); /* (2) */
  let prev = hw;
  for (const o of [0.5, 1, 2, 3, 5, 7.5, 10, 12.5, 15, 17.5, 19.5]) { /* (4) and (3) */
   const px = x + ox * o, pz = z + oz * o, ah = apronH(Ht, M, px, pz);
   if (!sk(px, pz, 3)) m4 = Math.max(m4, Math.abs(ah - prev) / Math.max(0.5, o - 0)); prev = ah;
   if (s % 4 === 0 && o <= AB - 5 && !sk(px, pz, 4)) for (const size of [80, 160]) /* the last cell of the band is where the macro rises back through the apron's dip */ { const mm = macroY(px, pz, size); nOver++; if (mm - ah > over) { over = mm - ah; globalThis.OV = { w: w.n, size, px, pz, mm, ah }; } }
  }
  minCol = Math.min(minCol, ...tCol(x, z, hw));
  const d0 = sk(x, z, 2) ? 0 : Math.abs(hw - apronH(Ht, M, x + ox * 0.25, z + oz * 0.25));
  if (d0 > worst.d) worst = { d: d0, w: w.n, x, z, Hw: hw, ox, oz, wx, wz };
 }
 ok(m1 <= MAXSTEP, `${w.n}: apron inner row follows the window ground (max ${m1.toFixed(3)} m over 0.5 m steps)` + (m1 > MAXSTEP ? ' ' + globalThis.M1 : ''));
 ok(m2 <= MAXSTEP, `${w.n}: across the border, window ground to apron 0.25 m out: ${m2.toFixed(3)} m`);
 ok(over <= 0.15, `${w.n}: macro (80 and 160 m levels, as drawn) above the apron in its band by at most ${over.toFixed(3)} m over ${nOver} samples` + (over > 0.15 ? ' ' + JSON.stringify(globalThis.OV) : ''));
 console.log(`     ${w.n}: steepest apron change ${m4.toFixed(2)} m per m (the window's own bank is steeper); skirt/apron colour min channel ${minCol.toFixed(2)}`);
 ok(minCol >= 0.15, `${w.n}: ground colour at the edge not dark (${minCol.toFixed(2)})`);

 /* river continuity: every river of the window where it meets the border, the window's river 3 m inside against the macro's drawn line g.rl: centre line within 0.5 m, width within 10 %, water level
    within 0.1 m (the window's ice / water surface, bed + 0.09 / 0.75, against the macro ribbon: the lowest M of centre and banks + 0.25) */
 {
  let nCross = 0, mc = 0, mw = 0, ml = 0;
  const rl = g.rl ?? [];
  const nearest = (gx, gz) => { let b = null, bd = 1e9; for (const l of rl) for (let i = 0; i + 1 < l.length; i++) { const a = l[i], c = l[i + 1], dx = c[0] - a[0], dz = c[1] - a[1], t = Math.max(0, Math.min(1, ((gx - a[0]) * dx + (gz - a[1]) * dz) / (dx * dx + dz * dz || 1))), d = Math.hypot(gx - a[0] - dx * t, gz - a[1] - dz * t); if (d < bd) { bd = d; b = [a[0] + dx * t, a[1] + dz * t, a[2] + (c[2] - a[2]) * t]; } } return b && { q: b, d: bd }; };
  for (const s of GT.rivers()) for (const end of [0, s.n - 1]) {
   const X = s.x[end], Z = s.z[end]; /* the river now runs on 26 m past the border: the crossing is where it leaves 450 */ if (Math.max(Math.abs(X), Math.abs(Z)) < 449) continue; /* an end that stops inside (a junction) is not a crossing */
   nCross++;
   let km = end; while (km > 0 && km < s.n - 1 && Math.max(Math.abs(s.x[km]), Math.abs(s.z[km])) >= 450) km += end === 0 ? 1 : -1; const k = Math.max(0, Math.min(s.n - 1, km + (end === 0 ? 3 : -3))), cx = s.x[k], cz = s.z[k], m = nearest(cx + wx, cz + wz);
   if (!m) { ok(false, `${w.n}: a window river crossing at (${X.toFixed(0)}, ${Z.toFixed(0)}) has no macro river line`); continue; }
   const wM = m.q[2], rel = Math.abs(s.w[k] - wM) / wM, lvW = s.bed[k] + (s.open ? 0.75 : 0.09), nx = -s.tz[k], nz = s.tx[k], hw = wM / 2;
   const lvM = Math.min(M(cx, cz), M(cx + nx * hw, cz + nz * hw), M(cx - nx * hw, cz - nz * hw)) + 0.25, dl = Math.abs(lvW - lvM);
   mc = Math.max(mc, m.d); mw = Math.max(mw, rel); ml = Math.max(ml, dl);
   if (process.env.DBG && m.d > 0.5) for (const kk of [0, 1, 3, 6, 10, 20, 40]) { const j = end === 0 ? kk : s.n - 1 - kk, mm = nearest(s.x[j] + wx, s.z[j] + wz); console.log('DBGR', end, kk, s.x[j].toFixed(1), s.z[j].toFixed(1), 'dist to macro line', mm.d.toFixed(2)); }
   if (m.d > 0.5 || rel > 0.1 || dl > 0.1) console.log(`     crossing (${X.toFixed(0)}, ${Z.toFixed(0)}): centre ${m.d.toFixed(2)} m, width window ${s.w[k].toFixed(1)} macro ${wM.toFixed(1)}, level window ${lvW.toFixed(2)} macro ${lvM.toFixed(2)}`);
  }
  ok(nCross > 0, `${w.n}: ${nCross} river crossings of the border built in the window`);
  ok(mc <= 0.5 && mw <= 0.1 && ml <= 0.1, `${w.n}: river continuity: centre ${mc.toFixed(2)} m, width ${(mw * 100).toFixed(1)} %, level ${ml.toFixed(2)} m`);
  const inN = windowRivers(g, wx, wz).length + (MF.riv ? 1 : 0), strN = GT.rivers().length;
  ok(strN >= inN, `${w.n}: ${strN} window rivers for ${inN} macro courses or runs in the window`);
  /* the river across the border, 60 m inside to 60 m outside: the ribbon (stations, 1 m apart) runs on EXT m past 450 and the macro's own ribbon takes over there. Walks each river's stations; the macro side is
     the macro level (lowest of centre and banks of M, + 0.25) and the drawn line's width. Water surface = bed + 0.75 (open) or 0.09 (ice). Fails on a gap in the stations (> 2 m), a level step over 5 cm between neighbours
     or at the hand-over, a width change over 10 % per metre, or a ground, apron or macro-band vertex standing above the water inside the channel. */
  for (const s of GT.rivers()) {
   const cheb = i => Math.max(Math.abs(s.x[i]), Math.abs(s.z[i])), lvl = i => s.bed[i] + (s.open ? 0.75 : 0.09);
   const ci = []; for (let i = 0; i + 1 < s.n; i++) if ((cheb(i) < 450) !== (cheb(i + 1) < 450)) ci.push(i);
   for (const c of ci) {
    const dir = cheb(c) < 450 ? 1 : -1; /* +1: the river leaves the window with growing index */
    let gap = 0, step = 0, dw = 0, reach = 0;
    for (let i = Math.max(0, c - 60); i < Math.min(s.n - 1, c + 60); i++) {
     const d = Math.hypot(s.x[i + 1] - s.x[i], s.z[i + 1] - s.z[i]); gap = Math.max(gap, d);
     if (i > Math.max(0, c - 60) && cheb(i + 1) < 466) step = Math.max(step, /* the last 10 m take the macro's own 1 m jitter (the hand-over is checked below) */ Math.abs(lvl(i + 1) - 2 * lvl(i) + lvl(i - 1))); /* a step is a jump in the slope, not the slope itself */ dw = Math.max(dw, Math.abs(s.w[i + 1] - s.w[i]) / s.w[i] / Math.max(d, 1e-3));
    }
    for (let i = 0; i < s.n; i++) if (cheb(i) > 450 && Math.abs(i - c) < 200) reach = Math.max(reach, cheb(i) - 450);
    /* the hand-over: the last station against the macro ribbon there */
    const e = dir > 0 ? s.n - 1 : 0, hw = s.w[e] / 2, nx = -s.tz[e], nz = s.tx[e], fm = (x, z) => M(x, z), lvM = Math.min(fm(s.x[e], s.z[e]), fm(s.x[e] + nx * hw, s.z[e] + nz * hw), fm(s.x[e] - nx * hw, s.z[e] - nz * hw)) + 0.25;
    const out = cheb(e) > 450, hand = out ? Math.abs(lvl(e) - lvM) : 0, rel = out ? (() => { const m = nearest(s.x[e] + wx, s.z[e] + wz); return m ? Math.abs(s.w[e] - m.q[2]) / m.q[2] : 0; })() : 0;
    const endsNear = (rl => rl.some(l => [l[0], l.at(-1)].some(q => Math.hypot(q[0] - wx - s.x[e], q[1] - wz - s.z[e]) < 12)))(g.rl ?? []); /* a line that ends (a junction, a source) just beyond the border stops there */
    if (process.env.DBG) console.log('DBGE', w.n, s.x[c].toFixed(0), s.z[c].toFixed(0), 'dir', dir, 'end', s.x[e].toFixed(1), s.z[e].toFixed(1), 'n', s.n, 'c', c);
    const o = ci[ci.indexOf(c) + dir], comesBack = o !== undefined && Array.from({ length: Math.abs(o - c) }, (_, k) => Math.min(o, c) + 1 + k).every(i => cheb(i) >= 450 && cheb(i) < 484); /* a bend that leaves and returns within the 34 m strip hands nothing over to the macro: this river's own stations carry it all the way */
    ok(reach >= 20 || endsNear || comesBack, `${w.n}: river at (${s.x[c].toFixed(0)}, ${s.z[c].toFixed(0)}) runs ${reach.toFixed(0)} m past the border (>= 20)`);
    ok(gap <= 2 && step <= 0.05 && dw <= 0.1 && hand <= 0.05 && rel <= 0.1, `${w.n}: river across (${s.x[c].toFixed(0)}, ${s.z[c].toFixed(0)}): station gap ${gap.toFixed(2)} m, level step ${(step * 100).toFixed(1)} cm, width change ${(dw * 100).toFixed(1)} %/m, hand-over level ${(hand * 100).toFixed(1)} cm width ${(rel * 100).toFixed(1)} %`);
   }
   /* no drawn ground above the water in the channel: apron vertices and window grid vertices (sunk where GT.snk says) within the half-width of a station within 60 m of the border */
   let up = 0, worstV = null; const sunk = new Set(GT.snk ?? []);
   const near60 = []; for (let i = 0; i < s.n; i++) if (Math.abs(cheb(i) - 450) < 60) near60.push(i);
   const test = (x, z, y, tag) => { let bi = -1, bd = 1e9; for (const i of near60) { const d = Math.hypot(x - s.x[i], z - s.z[i]); if (d < bd) { bd = d; bi = i; } } for (const i of bi < 0 ? [] : [bi]) { if (Math.max(Math.abs(x), Math.abs(z)) < 466 /* from 466 m the water dives under the ground on purpose (the end fade) */ && bd < s.w[i] / 2 - 0.3 && y > lvl(i) + 0.005) { up++; if (process.env.DBGE) console.log('DBGE', tag, x.toFixed(1), z.toFixed(1), 'y', y.toFixed(3), 'lvl', lvl(i).toFixed(3), 'w', s.w[i].toFixed(2), 'bd', bd.toFixed(2), 'sink', GT.sinkApron(x, z).toFixed(2)); worstV = worstV ?? `${tag} (${x.toFixed(1)}, ${z.toFixed(1)}) ${(y - lvl(i)).toFixed(2)} m above`; } } };
   for (let v = 0; v < A.P.length / 3; v++) { const x = A.P[v * 3], z = A.P[v * 3 + 2]; if (Math.max(Math.abs(x), Math.abs(z)) > 450.01) test(x, z, A.P[v * 3 + 1], 'apron'); }
   for (let v = 0; v < N1 * N1; v++) { const x = pos[v * 3], z = pos[v * 3 + 2]; if (Math.max(Math.abs(x), Math.abs(z)) > 380) test(x, z, pos[v * 3 + 1] - (sunk.has(v) ? 3 : 0), 'window'); }
   ok(up === 0, `${w.n}: no ground or apron vertex above the water inside the channel (${up}${worstV ? ', first: ' + worstV : ''})`);
  }
 }
}
/* (5) the material's attributes exist on the geometries it is used with: window nodes read none by name (the sky comes from a texture: skyTexAt), the rest is position, normal, uv, color */
const src = readFileSync(new URL('../../src/macro/chunks.js', import.meta.url), 'utf8');
const reads = [...src.matchAll(/attribute\('(\w+)'[^\n]*/g)].filter(m => !/win \?/.test(m[0])).map(m => m[1]);
ok(reads.length === 0, `window material reads attributes by name outside the 'win ?' guard: ${reads.join(',') || 'none'}`);
ok(!/\[x \/ 8, z \/ 8, x \/ 8, z \/ 8\]/.test(src), 'skirt uv differs between its top and bottom vertex (a zero derivative makes the normal map frame NaN: the black wall)');
for (const a of ['position', 'color', 'uv', 'normal']) ok(new RegExp(`setAttribute\\('${a}'`).test(src.slice(src.indexOf('skirt.userData.build'))), `skirt / apron geometry sets ${a}`);
const w = worst;
console.log(`worst border step ${w.d.toFixed(3)} m, ${w.w} at (${w.x}, ${w.z}), window origin (${w.wx}, ${w.wz})`);
process.exit(bad.length ? 1 : 0);
