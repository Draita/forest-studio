/* node tools/graph/macro-ground-agree-check.mjs : the drawn top surface (window grid with the sunk vertices, bank ribbon without the water and the boulders) against Ht, the height the walker and everything placed on the ground (trees, stones, shadows) uses:
   within 5 cm everywhere outside the water, for every point within 30 m of the river centre line. ALL=1 adds the moved window. */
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
 GT.fairBanks(pos); /* as graph/sinks/terrain.js does on the app's grid */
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
 for (const m of group.children) { const P = m.geometry.attributes.position.array, I = m.geometry.index ? m.geometry.index.array : [...Array(P.length / 3).keys()]; if (m.material === snowM && !(P.length / 3 % MC === 0 && P.length / 3 / MC > 20)) continue; /* the river rocks (boulders on the bank) are objects, not seams */ KD = m.material === snowM ? 'ribbon' : 'water'; add(P, I);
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
 /* river centre line: the middle column of every bank ribbon */
 const cen = []; for (const m of group.children) { if (m.material !== snowM) continue; const P = m.geometry.attributes.position.array; if (!(P.length / 3 % MC === 0 && P.length / 3 / MC > 20)) continue; for (let i = 0; i < P.length / 3 / MC; i++) cen.push([P[(i * MC + 15) * 3], P[(i * MC + 15) * 3 + 2], P[(i * MC + 16) * 3] - P[(i * MC + 14) * 3], P[(i * MC + 16) * 3 + 2] - P[(i * MC + 14) * 3 + 2]]); }
 const topKind = (x, z) => { let y = -Infinity, wy = -Infinity; for (const id of cells.get(Math.floor(x / CSZ) * 4096 + Math.floor(z / CSZ)) ?? []) { const h = inTri(tri[id], x, z); if (h === null) continue; if (kind[id] === 'water') wy = Math.max(wy, h); else if (kind[id] === 'grid' || kind[id] === 'ribbon') y = Math.max(y, h); } return [y, wy]; };
 if (process.env.PT) for (const p of process.env.PT.split(';')) { const [px, pz] = p.split(',').map(Number), [y, wy] = topKind(px, pz); console.log('PT', px, pz, 'drawn', y.toFixed(3), 'water', wy.toFixed(3), 'Ht', Ht(px, pz).toFixed(3), 'Hg', Hg(px, pz).toFixed(3), 'H', t.H(px, pz).toFixed(3)); }
 if (process.env.PT) { const [px, pz] = process.env.PT.split(';')[0].split(',').map(Number); group.children.forEach((m, mi) => { const P = m.geometry.attributes.position.array, I = m.geometry.index ? m.geometry.index.array : null; let mx = -1e9, mn = 1e9, n = 0; const nt = I ? I.length : P.length / 3; for (let k = 0; k < nt; k += 3) { const ids = [0, 1, 2].map(d => (I ? I[k + d] : k + d) * 3), cx = (P[ids[0]] + P[ids[1]] + P[ids[2]]) / 3, cz = (P[ids[0] + 2] + P[ids[1] + 2] + P[ids[2] + 2]) / 3; if (Math.hypot(cx - px, cz - pz) < 3) { n++; for (const q of ids) { mx = Math.max(mx, P[q + 1]); mn = Math.min(mn, P[q + 1]); } } } console.log('MESH', mi, m.material === snowM ? 'snow' : 'other', 'tris within 3 m', n, 'y', mn.toFixed(2), '..', mx.toFixed(2), 'verts', P.length / 3); }); }
 const st = { n: 0, bad: 0, worst: 0, at: '', up: 0, down: 0 }, seen = new Set();
 for (let i = 0; i < cen.length; i += 3) { const [cx, cz, tx, tz] = cen[i], l = Math.hypot(tx, tz) || 1, nx = -tz / l, nz = tx / l;
  for (let o = -30; o <= 30; o += 1.5) { const x = cx + nx * o, z = cz + nz * o; if (Math.max(Math.abs(x), Math.abs(z)) > 440) continue; const key = Math.round(x * 2) + ',' + Math.round(z * 2); if (seen.has(key)) continue; seen.add(key);
   const [y, wy] = topKind(x, z); if (!Number.isFinite(y)) continue; if (wy > -Infinity && wy > y - 0.35) continue; /* over the water */
   const h = Ht(x, z), d = y - h; (st.hist ??= {})[Math.min(5, Math.floor(Math.abs(o) / 6)) + (d > 0 ? 'u' : 'd') + (Math.abs(d) < .05 ? '<5' : Math.abs(d) < .15 ? '<15' : Math.abs(d) < .5 ? '<50' : '>50')] = ((st.hist ??= {})[Math.min(5, Math.floor(Math.abs(o) / 6)) + (d > 0 ? 'u' : 'd') + (Math.abs(d) < .05 ? '<5' : Math.abs(d) < .15 ? '<15' : Math.abs(d) < .5 ? '<50' : '>50')] ?? 0) + 1; st.n++; if (process.env.EX && Math.abs(d) > (+process.env.EXT || .15) && Math.abs(o) >= (+process.env.OMIN || 18) && (st.ex = (st.ex ?? 0) + 1) < 9) { let kk = []; for (const id of cells.get(Math.floor(x / CSZ) * 4096 + Math.floor(z / CSZ)) ?? []) { const hh = inTri(tri[id], x, z); if (hh !== null) kk.push(kind[id] + ':' + hh.toFixed(2)); } console.log('EX', x.toFixed(1), z.toFixed(1), 'o', o, 'drawn', y.toFixed(2), 'Ht', h.toFixed(2), 'Hg', Hg(x, z).toFixed(2), 'GT.ht', GT.ht(x, z, Hg)?.toFixed(2), kk.join(' ')); } if (Math.abs(d) > 0.05) { st.bad++; if (d > 0) st.up++; else st.down++; } if (Math.abs(d) > st.worst) { st.worst = Math.abs(d); st.at = `(${x.toFixed(1)}, ${z.toFixed(1)}) drawn ${y.toFixed(2)} Ht ${h.toFixed(2)}`; } } }
 if (process.env.HIST) console.log('HIST dist band(6 m)/sign/size', JSON.stringify(Object.fromEntries(Object.entries(st.hist ?? {}).sort())));
 ok(st.n > 0 && st.bad === 0, `${w.n}: drawn surface within 5 cm of Ht at ${st.n} points within 30 m of the river: ${st.bad} off (${st.up} drawn above, ${st.down} below), worst ${st.worst.toFixed(2)} m ${st.at}`);
}
if (bad.length) { console.log('FAILED: ' + bad.length); process.exit(1); } else console.log('ALL OK');
