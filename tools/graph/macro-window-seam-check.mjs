/* node tools/graph/macro-window-seam-check.mjs : no slit and no step where window ground, apron and river ribbon meet, on the real geometry (the 301 x 301 grid with the vertices under ribbons sunk, the ribbons GT.build makes,
   the apron apron.js makes). Two tests, for the default window and a moved one:
   1. coverage and steps: along the whole border (every 0.25 m, 4 edges) and along both outer rims of every river ribbon (every 0.5 m), the top surface is read at 0.02 m steps across the seam (+-0.2 m): a point with
      no triangle is a gap, a second difference over 0.02 m above 2 cm (a backward or forward step; a slope has none) fails.
   2. grazing rays: from 3 m up, 25 m away, at three azimuths (-40, 0, +40 degrees) and from both sides, a ray aimed at a seam point must first hit the top surface there (within 2 cm). A ray that slips through
      a slit lands on the lower ground or on nothing and fails.
   Triangles are tested exactly (no tolerance), so a sub-millimetre crack counts as a gap. The macro chunks are not in the scene: a slit would show them (or the sky) below the top surface, which is the failure. */
import './_docstub.mjs';
import * as THREE from 'three';
import { macroGrid } from '../../src/macro/height.js';
import { sampler, pickWindow } from '../../src/macro/sample.js';
import { windowRiver, windowRivers } from '../../src/macro/rivers.js';
import { MF } from '../../src/macro/field.js';
import * as AP from '../../src/macro/apron.js';
const { apronMesh, apronAt, APRON } = AP;
import { fillMacro } from '../../src/macro/chunkFill.js';
import { NV, NC } from '../../src/macro/chunkgrid.js';
import { makeTerrain, decodeSculpt, TERRAIN_DEF } from '../../src/graph/lib/terrainH.js';
import { createNoise2D } from '../../src/graph/lib/noise.js';
import { mul } from '../../src/lib/util.js';
const { GT } = await import('../../src/gen/terrain.js');
const bad = [], ok = (c, m) => { console.log((c ? 'ok   ' : 'FAIL ') + m); if (!c) bad.push(m); };
const N1 = 301, MC = 31 + 0, STEP = 0.02, TOL = 0.02;
const W = { seed: 1, size: 10000, mtnH: 1500, mtnScale: 1, erosion: 0.6 };
const g = macroGrid(W), pw0 = pickWindow(g);
for (const w of (process.env.ALL ? [{ n: "default", dx: 0, dz: 0 }, { n: "moved 3", dx: 640, dz: 2900 }] : [{ n: "default", dx: 0, dz: 0 }])) {
 const wx = pw0.wx + w.dx, wz = pw0.wz + w.dz, L0 = sampler(g, { wx, wz, L0: 0 }).alt(0, 0), S = sampler(g, { wx, wz, L0 });
 MF.M = S.M; MF.key = 'seam' + w.n; MF.riv = windowRiver(g, wx, wz); MF.rivs = windowRivers(g, wx, wz); MF.lyr = { treeline: 1150, snowline: 1300, cover: 0.6, L0, expo: () => 1, scree: S.scree };
 const T = { ...TERRAIN_DEF, seed: 5, stream: true, macro: true }, noise = createNoise2D(mul(T.seed * 7919)), SC = decodeSculpt('');
 GT.prep(T, noise, makeTerrain(T, { noise, SC, GT }).Hu);
 const t = makeTerrain(T, { noise, SC, GT }), pos = new Float32Array(N1 * N1 * 3);
 for (let iz = 0, p = 0; iz < N1; iz++) for (let ix = 0; ix < N1; ix++, p++) pos.set([ix * 3 - 450, t.H(ix * 3 - 450, iz * 3 - 450), iz * 3 - 450], p * 3);
 const Hg = t.Hg(pos), tCol = t.tCol(Hg), group = new THREE.Group(), snowM = new THREE.MeshBasicMaterial();
 GT.build({ THREE, group, Hg, tCol, snow: snowM, base: pos, carve() {} });
 APRON.sink = GT.sinkApron ?? GT.sink;
 const Ht = (x, z) => GT.ht(x, z, Hg) ?? Hg(x, z);
 /* the scene: triangles in a 2 m cell hash */
 const tri = [], kind = []; let KD = 'grid'; const cells = new Map(); const CSZ = 2;
 const add = (P, I) => { for (let k = 0; k < I.length; k += 3) { const a = I[k] * 3, b = I[k + 1] * 3, c = I[k + 2] * 3, q = [P[a], P[a + 1], P[a + 2], P[b], P[b + 1], P[b + 2], P[c], P[c + 1], P[c + 2]], id = tri.length; tri.push(q); kind.push(KD);
  const x0 = Math.floor(Math.min(q[0], q[3], q[6]) / CSZ), x1 = Math.floor(Math.max(q[0], q[3], q[6]) / CSZ), z0 = Math.floor(Math.min(q[2], q[5], q[8]) / CSZ), z1 = Math.floor(Math.max(q[2], q[5], q[8]) / CSZ);
  for (let i = x0; i <= x1; i++) for (let j = z0; j <= z1; j++) { const key = i * 4096 + j; let l = cells.get(key); if (!l) cells.set(key, (l = [])); l.push(id); } } };
 const gp = pos.slice(); for (const i of GT.snk ?? []) gp[i * 3 + 1] -= 3;
 const gi = []; for (let j = 0; j < N1 - 1; j++) for (let i = 0; i < N1 - 1; i++) { const a = j * N1 + i; gi.push(a, a + N1, a + 1, a + 1, a + N1, a + N1 + 1); }
 KD = 'grid'; add(gp, gi); KD = 'ribbon';
 const gridAt = (x, z) => { const gx = (x + 450) / 3, gz = (z + 450) / 3, ix = Math.floor(gx), iz = Math.floor(gz), fx = gx - ix, fz = gz - iz, h = (i, k) => gp[(k * N1 + i) * 3 + 1]; return fx + fz <= 1 ? h(ix, iz) + (h(ix + 1, iz) - h(ix, iz)) * fx + (h(ix, iz + 1) - h(ix, iz)) * fz : h(ix + 1, iz + 1) + (h(ix, iz + 1) - h(ix + 1, iz + 1)) * (1 - fx) + (h(ix + 1, iz) - h(ix + 1, iz + 1)) * (1 - fz); };
 const rims = []; /* [x, z, tx, tz] outer rim points of the bank ribbons */
 for (const m of group.children) { const P = m.geometry.attributes.position.array, I = m.geometry.index ? m.geometry.index.array : [...Array(P.length / 3).keys()]; if (m.material === snowM && !(P.length / 3 % MC === 0 && P.length / 3 / MC > 20)) continue; /* the river rocks (boulders on the bank) are objects, not seams */ add(P, I);
  if (process.env.SHADE && m.material === snowM && P.length / 3 % MC === 0 && P.length / 3 / MC > 20) { const Nn = m.geometry.attributes.normal.array, Cc = m.geometry.attributes.color.array; let n = 0, mx = 0, sum = 0, cm = 0; for (let i = 0; i < P.length / 3 / MC; i++) for (const j of [0, MC - 1]) { const q = (i * MC + j) * 3, x = P[q], z = P[q + 2]; if (Math.max(Math.abs(x), Math.abs(z)) > 449 || (process.env.SHADE === 'line' && !(x > 0 && x < 30 && z > 360 && z < 400))) continue; const hx = (gridAt(x + 1.5, z) - gridAt(x - 1.5, z)) / 3, hz = (gridAt(x, z + 1.5) - gridAt(x, z - 1.5)) / 3, l = Math.hypot(hx, 1, hz), d = (-hx * Nn[q] + Nn[q + 1] - hz * Nn[q + 2]) / l, ang = Math.acos(Math.min(1, Math.max(-1, d))) * 180 / Math.PI, gc = tCol(x, z, P[q + 1]), cd = Math.max(...[0, 1, 2].map(k => Math.abs(Cc[q + k] - gc[k]) / (gc[k] || 1))); n++; sum += ang; mx = Math.max(mx, ang); cm = Math.max(cm, cd); } console.log('SHADE rim vertices', n, 'normal diff mean', (sum / n).toFixed(2), 'max', mx.toFixed(2), 'deg; colour diff max', (cm * 100).toFixed(1), '%'); }
  if (process.env.DBGS && m.material === snowM && P.length / 3 % MC === 0 && P.length / 3 / MC > 20) { const [qx, qz] = process.env.DBGS.split(',').map(Number); for (let gx = qx - 9; gx <= qx + 9; gx += 3) console.log('DBGS', gx, qz, 'sink', GT.sink(gx, qz).toFixed(1), 'row-1', GT.sink(gx, qz + 3).toFixed(1), 'sinkApron', GT.sinkApron(gx, qz).toFixed(2), GT.sinkApron(gx, qz + 3).toFixed(2), GT.sinkApron(gx, qz - 3).toFixed(2), 'Hg', Hg(gx, qz).toFixed(3), 'gridAt', gridAt(gx, qz).toFixed(3)); }
  if (process.env.DBGR2 && m.material === snowM && P.length / 3 % MC === 0 && P.length / 3 / MC > 20) { const [qx, qz] = process.env.DBGR2.split(',').map(Number); let bi = -1, bj0 = 0, bd = 1e9; for (let i = 0; i < P.length / 3 / MC; i++) for (const j of [0, MC - 1]) { const q = (i * MC + j) * 3, d = Math.hypot(P[q] - qx, P[q + 2] - qz); if (d < bd) { bd = d; bi = i; bj0 = j; } } { const g3 = [-3, 0, 3, 6].map(dx => [-3, 0, 3, 6].map(dz => { const gx = Math.round(4.08 / 3) * 3 + dx, gz = Math.round(380 / 3) * 3 + dz; return `${gx},${gz}:${GT.sink(gx, gz).toFixed(1)}`; }).join(' ')); console.log('SINKS', g3.join(' | ')); }
  console.log('DBGR2 station', bi, 'side j', bj0, 'dist', bd.toFixed(2)); const js = bj0 ? [15, 20, 22, 24, 26, 27, 28, 29, 30] : [0, 1, 2, 3, 4, 5, 6, 7, 8]; for (const j of js) { const q = (bi * MC + j) * 3; console.log('   j', j, P[q].toFixed(2), P[q + 2].toFixed(2), 'y', P[q + 1].toFixed(3), 'grid', gridAt(P[q], P[q + 2]).toFixed(3), 'Hg', Hg(P[q], P[q + 2]).toFixed(3)); } }
  if (process.env.DBGR && m.material === snowM && P.length / 3 % MC === 0 && P.length / 3 / MC > 20) { const [qx, qz] = process.env.DBGR.split(',').map(Number); let bi = -1, bd = 1e9; for (let i = 0; i < P.length / 3 / MC; i++) { const q = (i * MC + 0) * 3, d = Math.hypot(P[q] - qx, P[q + 2] - qz); if (d < bd) { bd = d; bi = i; } } console.log('DBGR station', bi, 'rows (j x z y apronAt)'); for (const bj of [bi - 3, bi - 2, bi - 1]) for (const j of [29, 30]) { const q = (bj * MC + j) * 3; console.log('   st', bj, j, P[q].toFixed(2), P[q + 2].toFixed(2), P[q + 1].toFixed(3), 'grid', gridAt(P[q], P[q + 2]).toFixed(3), 'plain', Hg(P[q], P[q + 2]).toFixed(3)); }
 for (let j = 0; j < 0; j += 1) { const q = (bi * MC + j) * 3; console.log('   ', j, P[q].toFixed(2), P[q + 2].toFixed(2), P[q + 1].toFixed(3), Math.max(Math.abs(P[q]), Math.abs(P[q + 2])) > 450 ? apronAt(Hg, S.M, P[q], P[q + 2], false).toFixed(3) : 'grid ' + gridAt(P[q], P[q + 2]).toFixed(3) + ' plain ' + Hg(P[q], P[q + 2]).toFixed(3)); } }
  if (m.material === snowM && P.length / 3 % MC === 0 && P.length / 3 / MC > 20) for (let i = 0; i < P.length / 3 / MC - 1; i++) for (const j of [0, MC - 1]) { const q = (i * MC + j) * 3, q2 = ((i + 1) * MC + j) * 3, dx = P[q2] - P[q], dz = P[q2 + 2] - P[q + 2], l = Math.hypot(dx, dz) || 1; for (const f of [0, 0.5]) rims.push([P[q] + dx * f, P[q + 2] + dz * f, dx / l, dz / l, P[q + 1] + (P[q2 + 1] - P[q + 1]) * f]); } }
 const A = apronMesh(Hg, S.M, tCol); KD = 'apron'; add(A.P, A.I); KD = 'macro';
 /* the macro chunks of the band, as chunkFill draws them (160 m chunks, 5 m cells, the apron variant with the band sunk under the strip) */
 { const E = { S, grid: g, world: { wx, wz, L0 }, lyr: MF.lyr, Ht, apron: true }, out = { pos: new Float32Array(NV * 3), nor: new Float32Array(NV * 3), col: new Float32Array(NV * 3), uv: new Float32Array(NV * 2) }, ci = []; for (let j = 0; j < NC - 1; j++) for (let i = 0; i < NC - 1; i++) { const a = j * NC + i; ci.push(a, a + NC, a + 1, a + 1, a + NC, a + NC + 1); }
  for (let cx = -640; cx < 640; cx += 160) for (let cz = -640; cz < 640; cz += 160) { const nearBand = Math.max(Math.abs(cx + 80), Math.abs(cz + 80)) > 380 || false; if (!nearBand || (cx > -450 && cx + 160 < 450 && cz > -450 && cz + 160 < 450)) continue; fillMacro(E, { x0: cx, z0: cz, size: 160 }, out); add(out.pos, ci); } }
 const inTri = (q, x, z) => { const d = (q[5] - q[8]) * (q[0] - q[6]) + (q[6] - q[3]) * (q[2] - q[8]); if (!d) return null; const l1 = ((q[5] - q[8]) * (x - q[6]) + (q[6] - q[3]) * (z - q[8])) / d, l2 = ((q[8] - q[2]) * (x - q[6]) + (q[0] - q[6]) * (z - q[8])) / d, l3 = 1 - l1 - l2; return l1 < -1e-9 || l2 < -1e-9 || l3 < -1e-9 ? null : l1 * q[1] + l2 * q[4] + l3 * q[7]; };
 const topAt = (x, z) => { let y = -Infinity; for (const id of cells.get(Math.floor(x / CSZ) * 4096 + Math.floor(z / CSZ)) ?? []) { const h = inTri(tri[id], x, z); if (h !== null && h > y) y = h; } return y; };
 const rayHit = (o, d) => { /* nearest hit of a ray: marched through the cells in 1 m steps (the triangles are small) */ let best = Infinity; const seen = new Set(); const hl = Math.hypot(d[0], d[2]);
  for (let s = 0; s <= 80; s += 0.5) { const x = o[0] + d[0] / hl * s, z = o[2] + d[2] / hl * s, key = Math.floor(x / CSZ) * 4096 + Math.floor(z / CSZ); if (seen.has(key)) continue; seen.add(key);
   for (const id of cells.get(key) ?? []) { const q = tri[id], e1 = [q[3] - q[0], q[4] - q[1], q[5] - q[2]], e2 = [q[6] - q[0], q[7] - q[1], q[8] - q[2]], p = [d[1] * e2[2] - d[2] * e2[1], d[2] * e2[0] - d[0] * e2[2], d[0] * e2[1] - d[1] * e2[0]], det = e1[0] * p[0] + e1[1] * p[1] + e1[2] * p[2]; if (Math.abs(det) < 1e-12) continue;
    const tv = [o[0] - q[0], o[1] - q[1], o[2] - q[2]], u = (tv[0] * p[0] + tv[1] * p[1] + tv[2] * p[2]) / det; if (u < -1e-7 || u > 1 + 1e-7) continue; const qv = [tv[1] * e1[2] - tv[2] * e1[1], tv[2] * e1[0] - tv[0] * e1[2], tv[0] * e1[1] - tv[1] * e1[0]], v = (d[0] * qv[0] + d[1] * qv[1] + d[2] * qv[2]) / det; if (v < -1e-7 || u + v > 1 + 1e-7) continue;
    const tt = (e2[0] * qv[0] + e2[1] * qv[1] + e2[2] * qv[2]) / det; if (tt > 0 && tt < best) best = tt; } }
  return best; };
 /* seam points: [x, z, nx, nz] (nx, nz: across the seam) */
 const seam = []; for (let e = 0; e < 4; e++) for (let i = 0; i < 3600; i++) { const a = -450 + i * 0.25, [x, z, nx, nz] = e === 0 ? [a, -450, 0, -1] : e === 1 ? [450, a, 1, 0] : e === 2 ? [-a, 450, 0, 1] : [-450, -a, -1, 0]; seam.push([x, z, nx, nz, 'border']); }
 for (const [x, z, tx, tz] of rims) if (Math.max(Math.abs(x), Math.abs(z)) < 469) seam.push([x, z, -tz, tx, 'rim']);
 if (process.env.DBGP) for (const [px, pz] of process.env.DBGP.split(';').map(v => v.split(',').map(Number))) { console.log('DBGP', px, pz); for (const id of cells.get(Math.floor(px / CSZ) * 4096 + Math.floor(pz / CSZ)) ?? []) { const h = inTri(tri[id], px, pz); if (h !== null) console.log('   tri', kind[id], h.toFixed(3)); } }
 if (process.env.DBGR) { const [qx, qz] = process.env.DBGR.split(',').map(Number); let best = null; for (const [x, z, tx, tz, y] of rims) { const d = Math.hypot(x - qx, z - qz); if (!best || d < best[0]) best = [d, x, z, y]; } console.log('DBGR nearest rim', best.map(v => v.toFixed(3)).join(' '), 'apronAt', apronAt(Hg, S.M, best[1], best[2], false).toFixed(3), 'ns', apronAt(Hg, S.M, best[1], best[2], true).toFixed(3), 'sinkApron', GT.sinkApron(best[1], best[2])); }
 const KINDS = kind, stat = { border: { gap: 0, step: 0, leak: 0, n: 0, worst: null }, rim: { gap: 0, step: 0, leak: 0, n: 0, worst: null } };
 let ri = 0;
 for (const [x, z, nx, nz, kind] of seam) {
  const S0 = stat[kind]; S0.n++;
  const hs = []; for (let k = -10; k <= 10; k++) hs.push(topAt(x + nx * k * STEP, z + nz * k * STEP));
  if (hs.some(h => h === -Infinity)) { S0.gap++; S0.worst ??= `gap at (${x.toFixed(1)}, ${z.toFixed(1)})`; continue; }
  const sL = (hs[10] - hs[0]) / 0.2, sR = (hs[20] - hs[10]) / 0.2, st = Math.abs(hs[11] - hs[9] - 0.02 * (sL + sR)); /* the jump across the seam (+-1 cm) beyond what the slopes on both sides give: a kink has none, a lip or a slit's lower floor has */
  const topKind = (px, pz) => { let y = -Infinity, k = ''; for (const id of cells.get(Math.floor(px / CSZ) * 4096 + Math.floor(pz / CSZ)) ?? []) { const h = inTri(tri[id], px, pz); if (h !== null && h > y) { y = h; k = KINDS[id]; } } return k; };
  if (topKind(x - nx * STEP, z - nz * STEP) === 'ribbon' && topKind(x + nx * STEP, z + nz * STEP) === 'ribbon') continue; /* one continuous ribbon mesh runs across here: its own shape is not a seam */
  if (st > TOL && process.env.DBGI && (process.env.DBGI === 'b' ? kind === 'border' : kind === 'rim' && Math.max(Math.abs(x), Math.abs(z)) < 430) && (S0.dbgi = (S0.dbgi ?? 0) + 1) < 40) console.log('DBGI', x.toFixed(2), z.toFixed(2), st.toFixed(3), hs.map(h => h.toFixed(3)).join(' ')); if (st > (process.env.DBGI === 'b' ? 0.02 : 0.1)) for (const k of [-10, -1, 1, 10]) { const px = x + nx * k * STEP, pz = z + nz * k * STEP; console.log('    at', k, px.toFixed(3), pz.toFixed(3), (cells.get(Math.floor(px / CSZ) * 4096 + Math.floor(pz / CSZ)) ?? []).map(id => [KINDS[id], inTri(tri[id], px, pz)]).filter(v => v[1] !== null).map(v => v[0] + ' ' + v[1].toFixed(3)).join(' | ')); }
  if (st > TOL && process.env.DBG && S0.step < 4) console.log('DBGS', kind, x.toFixed(2), z.toFixed(2), st.toFixed(3), hs.map(h => h.toFixed(3)).join(' '));
  if (st > TOL && process.env.HIST) { const b = Math.floor((Math.max(Math.abs(x), Math.abs(z)) - 380) / 20); (globalThis.HST ??= {})[kind + b] = [((globalThis.HST ?? {})[kind + b]?.[0] ?? 0) + 1, Math.max(st, (globalThis.HST[kind + b]?.[1] ?? 0))]; }
  if (st > TOL) { S0.step++; S0.worst ??= `step ${(st * 100).toFixed(1)} cm at (${x.toFixed(1)}, ${z.toFixed(1)})`; }
  if (ri++ % 4 === 0) for (const side of [-1, 1]) for (const az of [-40, 0, 40]) {
   const dl0 = 25.18, ang = Math.atan2(nz * side, nx * side) + az * Math.PI / 180, dx = Math.cos(ang), dz = Math.sin(ang), tx = x + nx * 0.037 * side, tz = z + nz * 0.037 * side, y = topAt(tx, tz), o = [tx - dx * 25, topAt(tx - dx * 25, tz - dz * 25) + 3, tz - dz * 25]; if (!Number.isFinite(o[1]) || Math.max(Math.abs(o[0]), Math.abs(o[2])) > 468) continue; /* the origin is 3 m over the ground 25 m away (the ground there can be much higher or lower than at the seam), over ground the scene holds */
   const d = [dx * 25, y - o[1], dz * 25], tt = rayHit(o, d.map(v => v / Math.hypot(...d)));
   if (process.env.DBGRAY && `${x.toFixed(0)},${z.toFixed(0)},${side},${az}` === process.env.DBGRAY) { console.log('DBGRAY origin', o.map(v => v.toFixed(3)).join(' '), 'dir', d.map(v => v.toFixed(3)).join(' '), 'target', tx.toFixed(3), tz.toFixed(3), y.toFixed(3)); const dn = d.map(v => v / Math.hypot(...d)); const all = []; for (let st = 0; st <= 40; st += 0.25) { const px = o[0] + dn[0] * st, pz = o[2] + dn[2] * st; for (const id of cells.get(Math.floor(px / CSZ) * 4096 + Math.floor(pz / CSZ)) ?? []) { const q = tri[id]; const e1 = [q[3] - q[0], q[4] - q[1], q[5] - q[2]], e2 = [q[6] - q[0], q[7] - q[1], q[8] - q[2]], p = [dn[1] * e2[2] - dn[2] * e2[1], dn[2] * e2[0] - dn[0] * e2[2], dn[0] * e2[1] - dn[1] * e2[0]], det = e1[0] * p[0] + e1[1] * p[1] + e1[2] * p[2]; if (Math.abs(det) < 1e-12) continue; const tv = [o[0] - q[0], o[1] - q[1], o[2] - q[2]], u = (tv[0] * p[0] + tv[1] * p[1] + tv[2] * p[2]) / det, qv = [tv[1] * e1[2] - tv[2] * e1[1], tv[2] * e1[0] - tv[0] * e1[2], tv[0] * e1[1] - tv[1] * e1[0]], v = (dn[0] * qv[0] + dn[1] * qv[1] + dn[2] * qv[2]) / det, tt2 = (e2[0] * qv[0] + e2[1] * qv[1] + e2[2] * qv[2]) / det; if (u >= -1e-7 && v >= -1e-7 && u + v <= 1 + 1e-7 && tt2 > 0) all.push([tt2, KINDS[id], u, v]); } } const seen = new Set(); for (const h of all.sort((a, b) => a[0] - b[0])) { const k = h[0].toFixed(5) + h[1]; if (seen.has(k)) continue; seen.add(k); if (seen.size < 8) console.log('   hit t', h[0].toFixed(4), h[1], 'at', (o[0] + dn[0] * h[0]).toFixed(3), (o[1] + dn[1] * h[0]).toFixed(3), (o[2] + dn[2] * h[0]).toFixed(3)); } }
   const dl = Math.hypot(...d), hit = tt === Infinity ? null : [o[0] + d[0] / dl * tt, o[1] + d[1] / dl * tt, o[2] + d[2] / dl * tt];
   if (tt !== Infinity && tt < dl - 3) continue; /* the ray meets nearer ground first (a rise in front of the seam): it never reaches the seam */
   if (hit && (GT.sink(hit[0], hit[2]) > 0 || (GT.sinkApron ?? GT.sink)(hit[0], hit[2]) > 0)) continue; /* over the water and the snow lip that overhangs it: a ray passes under the cornice by design */
   if (!hit || Math.abs(hit[1] - topAt(hit[0], hit[2])) > TOL || Math.hypot(hit[0] - x, hit[2] - z) > 3) { S0.leak++; if (process.env.DBG && S0.leak < 6) console.log('DBGL', kind, x.toFixed(2), z.toFixed(2), 'side', side, 'az', az, 'tt', tt, 'dl0', dl0, hit && hit.map(v => v.toFixed(3)).join(','), 'top', hit && topAt(hit[0], hit[2]), 'y', y); S0.worst ??= `ray leak at (${x.toFixed(1)}, ${z.toFixed(1)})`; }
  }
 }
 for (const k of ['border', 'rim']) { const q = stat[k]; ok(q.n > 0 && q.gap === 0 && q.step === 0 && q.leak === 0, `${w.n}: ${k} seam ${q.n} points: ${q.gap} gaps, ${q.step} steps over ${TOL * 100} cm, ${q.leak} grazing rays through${q.worst ? ' (first: ' + q.worst + ')' : ''}`); }
}
if (process.env.HIST) console.log('HIST (bucket = (cheb-380)/20)', JSON.stringify(globalThis.HST));
if (bad.length) { console.log('FAILED: ' + bad.length); process.exit(1); } else console.log('ALL OK');
