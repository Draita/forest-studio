/* node tools/graph/macro-app-window-check.mjs  (DUMP=<export dir>): builds the app's own window (fixtures/app-window.json: terrain settings and world of the app export) and prints the largest difference of the window grid to the exported grid */

globalThis.LIPPASS = process.env.LIPPASS ? +process.env.LIPPASS : undefined;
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
import { readFileSync } from 'node:fs';
const FX = JSON.parse(readFileSync(new URL('./fixtures/app-window.json', import.meta.url)));
const wx = FX.world.wx, wz = FX.world.wz, L0 = FX.world.L0, S = sampler(g, { wx, wz, L0 });
console.log('window', wx, wz, 'L0 app', L0, 'L0 node', sampler(g, { wx, wz, L0: 0 }).alt(0, 0));
MF.M = S.M; MF.key = 'app'; MF.riv = windowRiver(g, wx, wz); MF.rivs = windowRivers(g, wx, wz); MF.lyr = { treeline: FX.world.treeline, snowline: FX.world.snowline, cover: FX.world.cover, L0, expo: () => 1, scree: S.scree };
const T = { ...TERRAIN_DEF, ...FX.terrain, macro: true }, noise = createNoise2D(mul(T.seed * 7919)), SC = decodeSculpt('');
GT.prep(T, noise, makeTerrain(T, { noise, SC, GT }).Hu);
const t = makeTerrain(T, { noise, SC, GT }), pos = new Float32Array(N1 * N1 * 3);
for (let iz = 0, p = 0; iz < N1; iz++) for (let ix = 0; ix < N1; ix++, p++) pos.set([ix * 3 - 450, t.H(ix * 3 - 450, iz * 3 - 450), iz * 3 - 450], p * 3);
const Hg = t.Hg(pos), tCol = t.tCol(Hg), group = new THREE.Group(), snowM = new THREE.MeshBasicMaterial();
GT.build({ THREE, group, Hg, tCol, snow: snowM, base: pos, carve() {} });
const D = process.env.DUMP; let mx = 0, at = '', n = 0, big = 0;
const buf = readFileSync(D + '/1.pos.f32'), dump = new Float32Array(buf.buffer, buf.byteOffset, buf.length / 4);
const sk = new Set(GT.snk ?? []);
for (let i = 0; i < N1 * N1; i++) { const dy = dump[i * 3 + 1] - (pos[i * 3 + 1] - (sk.has(i) ? 3 : 0)); n++; if (Math.abs(dy) > Math.abs(mx)) { mx = dy; at = `${dump[i * 3]},${dump[i * 3 + 2]}`; } if (Math.abs(dy) > 0.01) big++; }
console.log('grid vs dump: largest difference', mx.toFixed(3), 'm at', at, '; vertices over 1 cm:', big, 'of', n);
const off = []; for (let i = 0; i < N1 * N1; i += 997) off.push((dump[i * 3 + 1] - (pos[i * 3 + 1] - (sk.has(i) ? 3 : 0))).toFixed(2)); console.log('sample diffs', off.slice(0, 20).join(' '));
if (process.env.MAP) { const B = 30, nb = Math.ceil(900 / B); const m = Array.from({ length: nb }, () => new Array(nb).fill(0)); for (let k = 0; k < N1; k++) for (let i = 0; i < N1; i++) { const q = k * N1 + i, dy = dump[q * 3 + 1] - (pos[q * 3 + 1] - (sk.has(q) ? 3 : 0)); const bi = Math.min(nb - 1, Math.floor(i * 3 / B)), bk = Math.min(nb - 1, Math.floor(k * 3 / B)); if (Math.abs(dy) > Math.abs(m[bk][bi])) m[bk][bi] = dy; } console.log('MAP (rows z -450..450 by 30 m, cols x), max diff in m'); for (const r of m) console.log(r.map(v => (Math.abs(v) < .02 ? '  .' : String(Math.round(v)).padStart(3))).join('')); }
if (process.env.PT) for (const p of process.env.PT.split(';')) { const [x, z] = p.split(',').map(Number), i = Math.round((z + 450) / 3) * N1 + Math.round((x + 450) / 3); console.log('PT', x, z, 'dump grid', dump[i * 3 + 1].toFixed(2), 'node pos', pos[i * 3 + 1].toFixed(2), 'sunk', sk.has(i), 'H', t.H(x, z).toFixed(2), 'Hu', t.Hu(x, z).toFixed(2), 'macro M', S.M(x, z).toFixed(2), 'dh', GT.dh(x, z).toFixed(2), 'cut', GT.cut(x, z, t.Hu(x, z)).toFixed(2)); }
if (process.env.COMP) { const { detailH, gulleyH } = await import('../../src/macro/detail.js'); const { sstep } = await import('../../src/lib/util.js');
 for (const p of process.env.COMP.split(';')) { const [x, z] = p.split(',').map(Number), M = MF.M, m = M(x, z), e = 4, gx = (M(x + e, z) - M(x - e, z)) / 8, gz = (M(x, z + e) - M(x, z - e)) / 8, sl = Math.hypot(gx, gz), sd = T.seed | 0, gm = (px, pz) => [(M(px + 8, pz) - M(px - 8, pz)) / 16, (M(px, pz + 8) - M(px, pz - 8)) / 16];
  const d1 = detailH(x, z, m, sl, sd, gx, gz, 8, 0.6, (px, pz) => gm(px, pz)), dm = detailH(x, z, m, sl, sd + 5, gx, gz, 8, 1, gm, 120, 30, 0.08, 0.4), gen = 1 - sstep(.3, .5, sl), dmc = dm + gen * (4.2 * Math.tanh(dm / 4.2) - dm), gu = gulleyH(x, z, sl, sd + 11, gm, 50, 3), rb = MF.bank ? MF.bank(x, z) : 1;
  const cv = m - (M(x + 24, z) + M(x - 24, z) + M(x, z + 24) + M(x, z - 24)) / 4, shape = cv > 0 ? Math.min(10, 1.3 * cv * sstep(MF.lyr.treeline, MF.lyr.treeline + 150, m + MF.lyr.L0)) : 0;
  console.log('COMP', x, z, 'M', m.toFixed(2), 'slope', sl.toFixed(2), 'rockDetail', d1.toFixed(2), 'spurs(dm)', dm.toFixed(2), 'spurs capped', dmc.toFixed(2), 'gulley', gu.toFixed(2), 'bank factor', rb.toFixed(2), 'arete shape', shape.toFixed(2), 'H', t.H(x, z).toFixed(2)); } }
{ const M = MF.M, B = [0, .3, .5, .7, 1, 99], cntB = B.slice(0, -1).map(() => [0, 0, 0]); let worst = [0, 0, 0], list = [];
 for (let k = 0; k < N1; k++) for (let i = 0; i < N1; i++) { const x = i * 3 - 450, z = k * 3 - 450; if (Math.max(Math.abs(x), Math.abs(z)) > 400) continue; const q = k * N1 + i, d = pos[q * 3 + 1] - M(x, z), sl = Math.hypot((M(x + 4, z) - M(x - 4, z)) / 8, (M(x, z + 4) - M(x, z - 4)) / 8), b = B.findIndex((v, j) => sl >= v && sl < B[j + 1]); cntB[b][0]++; if (d > 3) cntB[b][1]++; if (d < -3) cntB[b][2]++; if (Math.abs(d) > Math.abs(worst[0])) worst = [d, x, z]; if (d > 3) list.push([d, x, z]); }
 console.log('AGREE window grid above the macro height by over 3 m (|x|,|z| < 400), by macro slope tan [0-.3,.3-.5,.5-.7,.7-1,>1]:', cntB.map(c => `${c[1]}/${c[0]} (below ${c[2]})`).join('  '), '| worst', worst.map(v => v.toFixed(1)).join(','));
 list.sort((a, b) => b[0] - a[0]); console.log('AGREE top places:', list.slice(0, 6).map(p => `(${p[1]},${p[2]}) +${p[0].toFixed(1)}`).join(' ')); }
if (process.env.TIME) { const N = 200000; const xs = new Float64Array(N), zs = new Float64Array(N); for (let i = 0; i < N; i++) { xs[i] = ((i * 7919) % 8000) / 10 - 400; zs[i] = ((i * 104729) % 8000) / 10 - 400; } let a = 0; const t0 = performance.now(); for (let i = 0; i < N; i++) a += GT.ht(xs[i], zs[i], Hg) ?? Hg(xs[i], zs[i]); const t1 = performance.now(); for (let i = 0; i < 20000; i++) a += t.H(xs[i], zs[i]); const t2 = performance.now(); console.log('TIME Ht', ((t1 - t0) / N * 1000).toFixed(2), 'us per call; analytic H', ((t2 - t1) / 20000 * 1000).toFixed(2), 'us per call', a > 1e99 ? '' : ''); }
if (process.env.EDGE) { const { readdirSync } = await import('node:fs'); const idx = JSON.parse(readFileSync(D + '/meshes.json')); const tris = []; const cellsE = new Map();
 for (const m of idx) { if (m.n === 1 && false) continue; let pb, ib; try { pb = readFileSync(`${D}/${m.n}.pos.f32`); ib = readFileSync(`${D}/${m.n}.idx.u32`); } catch { continue; } const P = new Float32Array(pb.buffer, pb.byteOffset, pb.length / 4), I = new Uint32Array(ib.buffer, ib.byteOffset, ib.length / 4);
  for (let k = 0; k < I.length; k += 3) { const a = I[k] * 3, b = I[k + 1] * 3, c = I[k + 2] * 3, q = [P[a], P[a + 1], P[a + 2], P[b], P[b + 1], P[b + 2], P[c], P[c + 1], P[c + 2], m.n]; const x0 = Math.min(q[0], q[3], q[6]), x1 = Math.max(q[0], q[3], q[6]), z0 = Math.min(q[2], q[5], q[8]), z1 = Math.max(q[2], q[5], q[8]); if (x1 < -520 || x0 > 520 || z1 < -520 || z0 > 520) continue; const id = tris.length; tris.push(q); for (let u = Math.floor(x0 / 4); u <= Math.floor(x1 / 4); u++) for (let v = Math.floor(z0 / 4); v <= Math.floor(z1 / 4); v++) { const key = u * 4096 + v; (cellsE.get(key) ?? cellsE.set(key, []).get(key)).push(id); } } }
 const hits = (x, z) => { const o = []; for (const id of cellsE.get(Math.floor(x / 4) * 4096 + Math.floor(z / 4)) ?? []) { const q = tris[id], d = (q[5] - q[8]) * (q[0] - q[6]) + (q[6] - q[3]) * (q[2] - q[8]); if (!d) continue; const l1 = ((q[5] - q[8]) * (x - q[6]) + (q[6] - q[3]) * (z - q[8])) / d, l2 = ((q[8] - q[2]) * (x - q[6]) + (q[0] - q[6]) * (z - q[8])) / d, l3 = 1 - l1 - l2; if (l1 >= -1e-9 && l2 >= -1e-9 && l3 >= -1e-9) o.push([l1 * q[1] + l2 * q[4] + l3 * q[7], q[9]]); } return o.sort((a, b) => b[0] - a[0]); };
 for (const r of GT.rivers()) { for (let i = 0; i < r.n; i += 3) { const ch = Math.max(Math.abs(r.x[i]), Math.abs(r.z[i])); if (ch < 436 || ch > 486) continue; console.log('EDGE river', r.x[i].toFixed(1), r.z[i].toFixed(1), 'cheb', ch.toFixed(0), 'w', r.w[i].toFixed(1), hits(r.x[i], r.z[i]).slice(0, 5).map(h => `m${h[1]}:${h[0].toFixed(2)}`).join(' ')); } } }
if (process.env.EDGE2) { const ms = group.children.map((m, n) => ({ n, P: m.geometry.attributes.position.array, I: m.geometry.index.array, mat: m.material === snowM ? 'snow' : 'water' }));
 const top = (x, z) => { const o = []; for (const m of ms) for (let k = 0; k < m.I.length; k += 3) { const a = m.I[k] * 3, b = m.I[k + 1] * 3, c = m.I[k + 2] * 3; const x0 = Math.min(m.P[a], m.P[b], m.P[c]), x1 = Math.max(m.P[a], m.P[b], m.P[c]); if (x < x0 || x > x1) continue; const q = [m.P[a], m.P[a + 1], m.P[a + 2], m.P[b], m.P[b + 1], m.P[b + 2], m.P[c], m.P[c + 1], m.P[c + 2]], d = (q[5] - q[8]) * (q[0] - q[6]) + (q[6] - q[3]) * (q[2] - q[8]); if (!d) continue; const l1 = ((q[5] - q[8]) * (x - q[6]) + (q[6] - q[3]) * (z - q[8])) / d, l2 = ((q[8] - q[2]) * (x - q[6]) + (q[0] - q[6]) * (z - q[8])) / d, l3 = 1 - l1 - l2; if (l1 >= -1e-9 && l2 >= -1e-9 && l3 >= -1e-9) o.push([l1 * q[1] + l2 * q[4] + l3 * q[7], m.mat + m.n]); } return o.sort((a, b) => b[0] - a[0]).slice(0, 3).map(h => `${h[1]}:${h[0].toFixed(2)}`).join(' '); };
 for (const r of GT.rivers()) { for (let i = 0; i < r.n; i += 4) { const ch = Math.max(Math.abs(r.x[i]), Math.abs(r.z[i])); if (ch < 455 || ch > 478 || r.x[i] < 0 || r.z[i] < 0 && false) continue; console.log('EDGE2 river', r.x[i].toFixed(1), r.z[i].toFixed(1), 'cheb', ch.toFixed(0), top(r.x[i], r.z[i])); } break; } }
if (process.env.LIP) { const M = 31, C0 = 15; let n = 0, big = 0, mx = 0, sum = 0; for (const m of group.children) { const N = m.geometry.attributes.normal?.array, L = N ? N.length / 3 / M : 0; if (!N || m.geometry.attributes.position.count % M || L < 20) continue; for (let i = 0; i < L; i++) for (const sn of [-1, 1]) for (let k = 3; k <= 8; k++) { const a = (i * M + C0 + sn * k) * 3, b = (i * M + C0 + sn * (k + 1)) * 3, ang = Math.acos(Math.max(-1, Math.min(1, N[a] * N[b] + N[a + 1] * N[b + 1] + N[a + 2] * N[b + 2]))) * 180 / Math.PI; n++; sum += ang; if (ang > 30) big++; mx = Math.max(mx, ang); } } console.log('LIP normal angle between neighbouring lip columns: mean', (sum / n).toFixed(1), 'deg, max', mx.toFixed(0), ', over 30 deg:', big, 'of', n); }
