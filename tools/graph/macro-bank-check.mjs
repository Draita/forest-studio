/* River bank ribbon check (gen/terrain.js GT.build): builds the real ribbon mesh in node for a macro window (seed 1, the K frame) and for plain scenes, then measures
   wall triangle slopes, ground vertices poking through the ribbon, the ribbon's outer edge against the ground, and the ribbon against the height H the trees stand on.
   Usage: node tools/graph/macro-bank-check.mjs [--json]    env TERRAIN=path of another terrain.js to measure (the before numbers); a plain scene must build identically in both. */
import { ribbonGround } from '../../src/macro/apron.js';
import './_docstub.mjs';
import * as THREE from 'three';
import { macroGrid } from '../../src/macro/height.js';
import { sampler, pickWindow } from '../../src/macro/sample.js';
import { windowRiver } from '../../src/macro/rivers.js';
import { MF } from '../../src/macro/field.js';
import { makeTerrain, decodeSculpt, TERRAIN_DEF } from '../../src/graph/lib/terrainH.js';
import { createNoise2D } from '../../src/graph/lib/noise.js';
import { mul } from '../../src/lib/util.js';
const { GT } = await import(process.env.TERRAIN ? 'file:///' + process.env.TERRAIN.replace(/\\/g, '/') : '../../src/gen/terrain.js');
const bad = [], out = {};
const ok = (c, m) => { console.log((c ? 'ok   ' : 'FAIL ') + m); if (!c) bad.push(m); };
const q = (a, p) => { const s = [...a].sort((x, y) => x - y); return s[Math.min(s.length - 1, Math.floor(s.length * p))]; };
const N1 = 301;

function build(T) {
 const noise = createNoise2D(mul(T.seed * 7919)), SC = decodeSculpt('');
 GT.prep(T, noise, makeTerrain(T, { noise, SC, GT }).Hu);
 const t = makeTerrain(T, { noise, SC, GT });
 const pos = new Float32Array(N1 * N1 * 3);
 for (let iz = 0, p = 0; iz < N1; iz++) for (let ix = 0; ix < N1; ix++, p++) { const x = ix * 3 - 450, z = iz * 3 - 450; pos.set([x, t.H(x, z), z], p * 3); }
 GT.fairBanks(pos); /* as graph/sinks/terrain.js does on the app's grid */
 const Hg = t.Hg(pos), tCol = t.tCol(Hg), group = new THREE.Group();
 GT.build({ THREE, group, Hg, tCol: tCol, snow: new THREE.MeshBasicMaterial(), base: pos, carve() {} });
 return { t, pos, Hg, group, snk: GT.snk ?? [] };
}
const hash = g => { let h = 0; for (const m of g.children) for (const v of m.geometry.attributes.position.array) h = (h * 31 + Math.round(v * 1000)) | 0; return h; };

/* 1. plain scenes (no macro world): stream and river, three seeds each, built once per terrain.js; compare the hash between the two runs */
const plain = [];
for (const seed of [3, 5, 8]) for (const river of [false, true]) {
 const T = { ...TERRAIN_DEF, seed, stream: !river, river, macro: false };
 let b; try { b = build(T); } catch (e) { plain.push(`${seed}${river ? 'r' : 's'}:err ${e.message.slice(0, 40)}`); continue; }
 plain.push(`${seed}${river ? 'r' : 's'}:${b.group.children.length}:${hash(b.group)}`);
}
out.plain = plain.join(' ');
console.log('plain scenes (seed, kind: meshes: hash)', out.plain);

/* 2. the K window: macro seed 1, default world (mtnH 900) */
const W = { seed: 1, size: 10000, mtnH: 900, mtnScale: 1, erosion: 0.6 };
const g = macroGrid(W), pw = pickWindow(g), sm = sampler(g, pw), L0 = sm.alt(0, 0), S2 = sampler(g, { wx: pw.wx, wz: pw.wz, L0 });
MF.M = S2.M; MF.key = 'bank'; MF.riv = windowRiver(g, pw.wx, pw.wz); MF.lyr = { treeline: 1150, snowline: 1300, cover: 0.6, L0, expo: () => 1 };
const T = { ...TERRAIN_DEF, seed: 5, stream: true, macro: true };
const { t, pos, Hg, group, snk } = build(T);
if (process.env.BLK) { /* list the steep faces in a box: BLK=x0,x1,z0,z1 */
 const [bx0, bx1, bz0, bz1] = process.env.BLK.split(',').map(Number), sk = new Set(snk);
 const tri = (name, a, b, c) => { const cx = (a[0] + b[0] + c[0]) / 3, cz = (a[2] + b[2] + c[2]) / 3; if (cx < bx0 || cx > bx1 || cz < bz0 || cz > bz1) return; const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], w = [c[0] - a[0], c[1] - a[1], c[2] - a[2]], n = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]], l = Math.hypot(...n), ang = Math.acos(Math.abs(n[1]) / (l || 1)) * 180 / Math.PI; if (ang > 55) (globalThis.BT ??= []).push([name, +cx.toFixed(0), +cz.toFixed(0), +(a[1] + b[1] + c[1]) / 3 | 0, +ang.toFixed(0), +(l / 2).toFixed(1)]); };
 group.children.forEach((m, mi) => { const P2 = m.geometry.attributes.position.array, I2 = m.geometry.index.array; for (let k = 0; k < I2.length; k += 3) tri('mesh' + mi + (m.geometry.attributes.color ? 'c' : ''), [0, 1, 2].map(q => P2[I2[k] * 3 + q]), [0, 1, 2].map(q => P2[I2[k + 1] * 3 + q]), [0, 1, 2].map(q => P2[I2[k + 2] * 3 + q])); });
 const bp = (ix, iz) => { const p = iz * N1 + ix; return [pos[p * 3], pos[p * 3 + 1] - (sk.has(p) ? 3 : 0), pos[p * 3 + 2]]; };
 for (let iz = 0; iz < N1 - 1; iz++) for (let ix = 0; ix < N1 - 1; ix++) { tri('base', bp(ix, iz), bp(ix, iz + 1), bp(ix + 1, iz)); tri('base', bp(ix + 1, iz), bp(ix, iz + 1), bp(ix + 1, iz + 1)); }
 const S = {}; for (const r of globalThis.BT ?? []) { const k = r[0]; (S[k] ??= []).push(r); } for (const k in S) if (k === 'mesh0c') { const B = {}; for (const r of S[k]) { const kk = r[1] + ',' + Math.floor(r[2] / 10) * 10; B[kk] = (B[kk] ?? 0) + r[5]; } console.log('BLKBIN', JSON.stringify(Object.entries(B).filter(e => e[1] > 4).map(e => e[0] + ':' + e[1].toFixed(0)))); }
 console.log('BLK', k, S[k].length, 'tris >55 deg, total area', S[k].reduce((s, r) => s + r[5], 0).toFixed(0), JSON.stringify(S[k].slice(0, 8)));
}
const rib = group.children[0].geometry, P = rib.attributes.position.array, I = rib.index.array;
const L = P.length / 3 / 31, M = 31;
/* wall triangles: rows 1..5 (toe up to the lip row) of both sides */
const ang = [];
let walls = 0;
const quad = (i, j) => {
 const A = i * M + j, B = (i + 1) * M + j;
 for (const [a, b, c] of [[A, A + 1, B], [B, A + 1, B + 1]]) {
  const v = [a, b, c].map(k => [P[k * 3], P[k * 3 + 1], P[k * 3 + 2]]);
  const u = [v[1][0] - v[0][0], v[1][1] - v[0][1], v[1][2] - v[0][2]], w = [v[2][0] - v[0][0], v[2][1] - v[0][1], v[2][2] - v[0][2]];
  const n = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]], l = Math.hypot(...n) || 1;
  const hrel = Math.max(v[0][1], v[1][1], v[2][1]) - Math.min(v[0][1], v[1][1], v[2][1]);
  if (hrel > 0.12) ang.push(Math.acos(Math.min(1, Math.abs(n[1]) / l)) * 180 / Math.PI);
 }
};
for (let i = 0; i < L - 1; i++) { for (let j = 17; j <= 21; j++) quad(i, j); for (let j = 8; j <= 12; j++) quad(i, j); }
if (process.env.RIBZ) { const [z0, z1] = process.env.RIBZ.split(',').map(Number), rows = []; for (let k = 0; k < I.length; k += 3) { const a = I[k], b = I[k + 1], c = I[k + 2], vv = [a, b, c].map(q => [P[q * 3], P[q * 3 + 1], P[q * 3 + 2]]), cz = (vv[0][2] + vv[1][2] + vv[2][2]) / 3; if (cz < z0 || cz > z1) continue; const u = [vv[1][0] - vv[0][0], vv[1][1] - vv[0][1], vv[1][2] - vv[0][2]], w = [vv[2][0] - vv[0][0], vv[2][1] - vv[0][1], vv[2][2] - vv[0][2]], n = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]], l = Math.hypot(...n), an = Math.acos(Math.abs(n[1]) / (l || 1)) * 180 / Math.PI; if (an > 60) rows.push([Math.floor(a / M), a % M, +(vv[0][0]).toFixed(0), +cz.toFixed(0), +vv[0][1].toFixed(1), +an.toFixed(0), +(l / 2).toFixed(1)]); } console.log('RIBZ', rows.length, JSON.stringify(rows.slice(0, 40))); }
const over = ang.filter(a => a > 50).length / ang.length;
out.slopes = { n: ang.length, p10: q(ang, .1), p50: q(ang, .5), p90: q(ang, .9), over50: over };
console.log(`wall triangles ${ang.length}: slope p10 ${out.slopes.p10.toFixed(0)}  p50 ${out.slopes.p50.toFixed(0)}  p90 ${out.slopes.p90.toFixed(0)} deg, ${(over * 100).toFixed(0)} % above 50 deg`);

/* ribbon height lookup: 4 m buckets of triangles, barycentric */
const BK = new Map(), key = (x, z) => Math.floor(x / 4) + ',' + Math.floor(z / 4);
for (let k = 0; k < I.length; k += 3) {
 const a = I[k] * 3, b = I[k + 1] * 3, c = I[k + 2] * 3, x0 = Math.min(P[a], P[b], P[c]), x1 = Math.max(P[a], P[b], P[c]), z0 = Math.min(P[a + 2], P[b + 2], P[c + 2]), z1 = Math.max(P[a + 2], P[b + 2], P[c + 2]);
 for (let bx = Math.floor(x0 / 4); bx <= Math.floor(x1 / 4); bx++) for (let bz = Math.floor(z0 / 4); bz <= Math.floor(z1 / 4); bz++) { const kk = bx + ',' + bz; (BK.get(kk) ?? BK.set(kk, []).get(kk)).push(k); }
}
const ribY = (x, z) => {
 let best = null;
 for (const k of BK.get(key(x, z)) ?? []) {
  const a = I[k] * 3, b = I[k + 1] * 3, c = I[k + 2] * 3, d = (P[b + 2] - P[c + 2]) * (P[a] - P[c]) + (P[c] - P[b]) * (P[a + 2] - P[c + 2]); if (!d) continue;
  const l1 = ((P[b + 2] - P[c + 2]) * (x - P[c]) + (P[c] - P[b]) * (z - P[c + 2])) / d, l2 = ((P[c + 2] - P[a + 2]) * (x - P[c]) + (P[a] - P[c]) * (z - P[c + 2])) / d, l3 = 1 - l1 - l2;
  if (l1 < -1e-6 || l2 < -1e-6 || l3 < -1e-6) continue;
  const y = l1 * P[a + 1] + l2 * P[b + 1] + l3 * P[c + 1]; if (best === null || y > best) best = y;
 }
 return best;
};
/* poke: the base mesh with the sunk vertices (3 m down) sampled 4 x 4 per cell against the ribbon */
const sunk = new Set(snk), y3 = (ix, iz) => { const p = iz * N1 + ix; return pos[p * 3 + 1] - (sunk.has(p) ? 3 : 0); };
let pokes = 0, tested = 0, worstPoke = 0;
for (let iz = 0; iz < N1; iz++) for (let ix = 0; ix < N1; ix++) { /* base vertices: the ones not sunk are drawn at their height, the ribbon must not lie under them */
 const p = iz * N1 + ix; if (sunk.has(p)) continue;
 const x = ix * 3 - 450, z = iz * 3 - 450, y = pos[p * 3 + 1], r = ribY(x, z); if (r === null) continue; tested++;
 if (y - r > 0.03) { let bd = 1e9, bi = 0; for (let i = 0; i < L; i++) { const k = (i * M + 15) * 3, d = Math.hypot(P[k] - x, P[k + 2] - z); if (d < bd) { bd = d; bi = i; } } const kk = (bi * M + 16) * 3, aw = Math.hypot(P[kk] - P[(bi * M + 15) * 3], P[kk + 2] - P[(bi * M + 15) * 3 + 2]); (globalThis.HS ??= []).push([bd, y - r, aw * 2]); }
 if (y - r > 0.03) { pokes++; if (y - r > worstPoke) { worstPoke = y - r; globalThis.WP = [x, z, y, r]; } }
}
if (process.env.DBG) { const B = {}; for (const [d, dy, w] of globalThis.HS ?? []) { const k = Math.floor((d - w / 2) / 2) * 2 + (dy > 0.3 ? ':>0.3' : ':<=0.3'); B[k] = (B[k] ?? 0) + 1; } console.log('BANDS', JSON.stringify(B)); }
if (process.env.DBG) console.log('worst', globalThis.WP, 'big', (globalThis.BIG ?? []).length, JSON.stringify((globalThis.BIG ?? []).slice(0, 12)));
const nearP = (globalThis.HS ?? []).filter(([d, , w]) => d - w / 2 < 7);
out.nearPokes = nearP.length;
/* triangle test: every base triangle touching a sunk vertex, sampled at 15 points, against the ribbon: the part of it standing above the ribbon is visible ground, steep faces of it are the cut cubes */
let tv = 0, tvSteep = 0, tvArea = 0, tvWorst = 0; const tvList = [];
{ const bp = (ix, iz) => { const p = iz * N1 + ix; return [ix * 3 - 450, pos[p * 3 + 1] - (sunk.has(p) ? 3 : 0), iz * 3 - 450, sunk.has(p)]; };
 const test = (a, b, c) => {
  if (!(a[3] || b[3] || c[3])) return;
  const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], w = [c[0] - a[0], c[1] - a[1], c[2] - a[2]], n = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]], l = Math.hypot(...n) || 1, ang = Math.acos(Math.abs(n[1]) / l) * 180 / Math.PI, ar = l / 2;
  let vis = 0, n0 = 0, worst = 0;
  for (let i = 0; i <= 4; i++) for (let j = 0; j <= 4 - i; j++) { const l1 = (i + .5) / 5.5, l2 = (j + .5) / 5.5, l3 = 1 - l1 - l2; if (l3 < 0) continue; const x = a[0] * l1 + b[0] * l2 + c[0] * l3, z = a[2] * l1 + b[2] * l2 + c[2] * l3, y = a[1] * l1 + b[1] * l2 + c[1] * l3, r = ribY(x, z); if (r === null) continue; n0++; if (y - r > 0.03) { vis++; worst = Math.max(worst, y - r); } }
  if (!n0) return; const share = vis / n0; if (share > 0) { tv++; tvArea += ar * share; tvWorst = Math.max(tvWorst, worst); if (ang > 60) { tvSteep += ar * share; if (ar * share > 0.5) tvList.push([+((a[0] + b[0] + c[0]) / 3).toFixed(0), +((a[2] + b[2] + c[2]) / 3).toFixed(0), +ang.toFixed(0), +(ar * share).toFixed(1), +worst.toFixed(2)]); } }
 };
 for (let iz = 0; iz < N1 - 1; iz++) for (let ix = 0; ix < N1 - 1; ix++) { test(bp(ix, iz), bp(ix, iz + 1), bp(ix + 1, iz)); test(bp(ix + 1, iz), bp(ix, iz + 1), bp(ix + 1, iz + 1)); } }
out.tri = { tv, tvArea, tvSteep, tvWorst };
console.log(`base triangles at the sunk edge standing above the ribbon: ${tv}, ${tvArea.toFixed(0)} m2 visible, ${tvSteep.toFixed(0)} m2 of it on faces steeper than 60 degrees (worst ${tvWorst.toFixed(2)} m above); biggest: ${JSON.stringify(tvList.sort((p, q) => q[3] - p[3]).slice(0, 6))}`);
/* steep faces: connected groups of triangles steeper than 60 degrees, by visible area (the ribbon's triangles, the base grid's not hidden under it); the K bend had a 6 m cube of them */
{ const par = new Map(), find = k => { let r = k; while (par.get(r) !== r) r = par.get(r); par.set(k, r); return r; }, uni = (a, b) => { for (const k of [a, b]) if (!par.has(k)) par.set(k, k); par.set(find(a), find(b)); }, area = new Map();
 const RB = new Map(); for (let i = 0; i < L; i++) { const k = (i * M + 15) * 3, kk = Math.floor(P[k] / 8) + ',' + Math.floor(P[k + 2] / 8); (RB.get(kk) ?? RB.set(kk, []).get(kk)).push(i); }
 const nearRiv = (x, z) => { for (let dx = -4; dx <= 4; dx++) for (let dz = -4; dz <= 4; dz++) for (const i of RB.get((Math.floor(x / 8) + dx) + ',' + (Math.floor(z / 8) + dz)) ?? []) if (Math.hypot(P[(i * M + 15) * 3] - x, P[(i * M + 15) * 3 + 2] - z)< 14) return true; return false; }; /* the bank itself (up to ~6 m past the water edge, where the carve makes the ground): rock faces further out are the terrain's own */
 const add = (keys, ar, x, z) => { if (Math.max(Math.abs(x), Math.abs(z)) > 450 || !nearRiv(x, z)) return; /* past 450 m the ribbon lies on the apron / the macro's valley (apron.js ribbonGround): macro-window-seam-check.mjs judges it */ for (const k of keys) if (!par.has(k)) par.set(k, k); for (let q = 1; q < keys.length; q++) uni(keys[0], keys[q]); area.set(keys[0], (area.get(keys[0]) ?? 0) + ar); };
 for (let k = 0; k < I.length; k += 3) { const v = [0, 1, 2].map(q => I[k + q]), p = v.map(q => [P[q * 3], P[q * 3 + 1], P[q * 3 + 2]]), u = [p[1][0] - p[0][0], p[1][1] - p[0][1], p[1][2] - p[0][2]], w = [p[2][0] - p[0][0], p[2][1] - p[0][1], p[2][2] - p[0][2]], n = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]], l = Math.hypot(...n) || 1; if (Math.acos(Math.abs(n[1]) / l) * 180 / Math.PI > 60) add(v.map(q => 'r' + q), l / 2, p[0][0], p[0][2]); }
 const bq = (ix, iz) => { const p = iz * N1 + ix; return [ix * 3 - 450, pos[p * 3 + 1] - (sunk.has(p) ? 3 : 0), iz * 3 - 450, sunk.has(p), 'b' + p]; };
 const bt = (a, b, c) => { const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], w = [c[0] - a[0], c[1] - a[1], c[2] - a[2]], n = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]], l = Math.hypot(...n) || 1; if (Math.acos(Math.abs(n[1]) / l) * 180 / Math.PI <= 60) return; let share = 1; if (a[3] || b[3] || c[3]) { let vis = 0, n0 = 0; for (let i = 0; i <= 4; i++) for (let j = 0; j <= 4 - i; j++) { const l1 = (i + .5) / 5.5, l2 = (j + .5) / 5.5, l3 = 1 - l1 - l2; if (l3 < 0) continue; const x = a[0] * l1 + b[0] * l2 + c[0] * l3, z = a[2] * l1 + b[2] * l2 + c[2] * l3, y = a[1] * l1 + b[1] * l2 + c[1] * l3, r = ribY(x, z); n0++; if (r === null || y - r > 0.03) vis++; } share = vis / n0; } if (share > 0) add([a[4], b[4], c[4]], l / 2 * share, a[0], a[2]); };
 for (let iz = 0; iz < N1 - 1; iz++) for (let ix = 0; ix < N1 - 1; ix++) { bt(bq(ix, iz), bq(ix, iz + 1), bq(ix + 1, iz)); bt(bq(ix + 1, iz), bq(ix, iz + 1), bq(ix + 1, iz + 1)); }
 const tot = new Map(); for (const [k, a] of area) { const r = find(k); tot.set(r, (tot.get(r) ?? 0) + a); }
 let big = 0, bigK = null; for (const [r, a] of tot) if (a > big) { big = a; bigK = r; }
 out.steep = { biggest: big, groups: tot.size };
 let where = ''; if (bigK) { const k = bigK[0] === 'r' ? +bigK.slice(1) * 3 : null; where = k !== null ? ` at ribbon (${P[k].toFixed(0)}, ${P[k + 2].toFixed(0)})` : ' on the base grid (' + (((+bigK.slice(1)) % N1) * 3 - 450) + ', ' + ((Math.floor(+bigK.slice(1) / N1)) * 3 - 450) + ')'; }
 console.log(`faces steeper than 60 degrees: ${tot.size} groups, the largest ${big.toFixed(1)} m2${where}`); }
out.poke = { tested, pokes, worst: worstPoke };
console.log(`ground vertices above the ribbon by > 3 cm: ${nearP.length} within 7 m of the water edge (worst ${Math.max(0, ...nearP.map(p => p[1])).toFixed(2)} m), ${pokes} of ${tested} anywhere under the ribbon (the far ones are the 3 m grid against the ribbon's cross rows, worst ${worstPoke.toFixed(2)} m)`);
/* outer edge against the ground */
let edge = -1, under = 0;
for (let i = 0; i < L; i++) for (const j of [0, M - 1]) { const k = (i * M + j) * 3, g0 = Math.max(Math.abs(P[k]), Math.abs(P[k + 2])) > 450 ? ribbonGround(Hg, MF.M, P[k], P[k + 2]) : Hg(P[k], P[k + 2]); edge = Math.max(edge, P[k + 1] - g0); under = Math.max(under, g0 - P[k + 1]); }
out.edge = edge;
console.log(`outer edge vs the ground: at most ${edge.toFixed(3)} m above, ${under.toFixed(3)} m under`);
/* trees stand on H: bank ground between the water edge and 10 m out, ribbon height against H */
const PC = {}; for (let i = 3; i < L - 3; i += 2) for (let j = 0; j < 31; j++) { const k = (i * M + j) * 3, d = t.H(P[k], P[k + 2]) - P[k + 1]; (PC[j] ??= []).push(d); }
if (process.env.DBG) console.log('COLS', Object.entries(PC).map(([j, a]) => j + ':' + q(a, .1).toFixed(2) + '/' + q(a, .5).toFixed(2) + '/' + q(a, .9).toFixed(2)).join(' '));
if (process.env.DBG) { let c = 0; for (let i = 3; i < L - 3; i += 2) { const k = (i * M + 21) * 3, d = t.H(P[k], P[k + 2]) - P[k + 1]; if (d > 0.5 && c++ < 6) { const b = (i * M + 15) * 3, w = (i * M + 16) * 3, e = (i * M + 17) * 3, f2 = (i * M + 22) * 3, f3 = (i * M + 24) * 3; const rr = j => { const k2 = (i * M + j) * 3; return [+Math.hypot(P[k2] - P[b], P[k2 + 2] - P[b + 2]).toFixed(1), +(P[k2 + 1] - P[b + 1]).toFixed(2), +(t.H(P[k2], P[k2 + 2]) - P[b + 1]).toFixed(2)]; }; console.log('ST', i, 'cols(dist,ribY-bed,H-bed)', JSON.stringify([16, 17, 18, 19, 20, 21, 22, 23, 24, 26].map(rr))); } } }
let skipFold = 0, dMax = 0, dn = 0, dFloat = 0, dBury = 0;
for (let i = 3; i < L - 3; i += 2) for (const j of [18, 19, 20, 21, 22, 24, 26]) for (const side of [1, -1]) { if (Math.max(Math.abs(P[(i * M + 15) * 3]), Math.abs(P[(i * M + 15) * 3 + 2])) > 400) continue; /* the last 50 m blend into the macro ribbon */ const j2 = side > 0 ? j : 30 - j;
 const k = (i * M + j2) * 3, x = P[k], z = P[k + 2], c0 = (i * M + 15) * 3, off = Math.hypot(x - P[c0], z - P[c0 + 2]); let near = 1e9; for (let s = Math.max(0, i - 60); s < Math.min(L, i + 60); s++) near = Math.min(near, Math.hypot(x - P[(s * M + 15) * 3], z - P[(s * M + 15) * 3 + 2])); if (near < 0.85 * off) { skipFold++; continue; }
 const kt = (i * M + (side > 0 ? 24 : 6)) * 3; if (t.H(P[kt], P[kt + 2]) < P[c0 + 1] - 0.5) { skipFold++; continue; } /* a perched river: the ground beside it lies under the water level, a wall cannot go down */ /* the offset curve folds on the inside of a tight bend: another reach lies under it */
 const d = t.H(x, z) - P[k + 1]; dn++; if (Math.abs(d) > Math.abs(dMax)) dMax = d; if (process.env.DBG && Math.abs(d) > 1.5) (globalThis.BD ??= new Set()).add(i + ":" + j2 + ":" + d.toFixed(1) + "@" + (x | 0) + "," + (z | 0)); if (d > 0.5) dFloat++; if (d < -0.5) dBury++;
}
out.treeGap = { max: dMax, floating: dFloat, buried: dBury, n: dn };
if (process.env.DBG) console.log('BD', [...(globalThis.BD ?? [])].slice(0, 25).join(' '));
console.log(`H against the ribbon on the bank (what a tree stands on): worst ${dMax.toFixed(2)} m, ${dFloat}/${dn} floating > 50 cm, ${dBury}/${dn} buried > 50 cm (${skipFold} stations on a folded bend or beside a perched reach left out)`);
if (process.env.STN) { const i = +process.env.STN; let s = ''; for (let j = 0; j < 31; j++) { const k = (i * M + j) * 3; s += `${j}:(${Math.hypot(P[k] - P[(i * M + 15) * 3], P[k + 2] - P[(i * M + 15) * 3 + 2]).toFixed(1)},${(P[k + 1] - P[(i * M + 15) * 3 + 1]).toFixed(1)},H${(t.H(P[k], P[k + 2]) - P[(i * M + 15) * 3 + 1]).toFixed(1)}) `; } console.log('STN', s); }
if (process.env.STN) { const i = +process.env.STN, k = (i * M + 12) * 3, x = P[k], z = P[k + 2]; console.log('DBGCUT', x.toFixed(1), z.toFixed(1), 'Hu', t.Hu(x, z).toFixed(2), 'H', t.H(x, z).toFixed(2), 'cut(Hu+dh)', GT.cut(x, z, t.Hu(x, z)).toFixed(2), 'dh', GT.dh(x, z).toFixed(2)); }
if (process.env.STN) { const i = +process.env.STN; let s = ''; for (const j of [4, 5, 6, 7, 8]) { const k = (i * M + j) * 3, x = P[k], z = P[k + 2]; const hu = t.Hu(x, z); s += `\n col${j} (${x.toFixed(1)},${z.toFixed(1)}) ribY ${P[k + 1].toFixed(2)} Hu ${hu.toFixed(2)} cut ${GT.cut(x, z, hu).toFixed(2)} dh ${GT.dh(x, z).toFixed(2)} H ${t.H(x, z).toFixed(2)} bank ${(MF.bank ? MF.bank(x, z) : -1).toFixed(2)}`; } console.log('DBG2' + s); }
if (process.env.HPROF) { const z = +process.env.HPROF; let s = ''; for (let x = -16; x <= 12; x += 1) s += t.H(x, z).toFixed(1).padStart(5); console.log('HPROF z', z, s); let q = ''; for (let x = -16; x <= 12; x += 1) q += (ribY(x, z) ?? NaN).toFixed(1).padStart(5); console.log('RIBPROF', q); }
if (!process.env.TERRAIN) {
 ok(out.slopes.over50 < 0.2, `wall slope above 50 deg on ${(over * 100).toFixed(0)} % of triangles (< 20 %, was 57 %)`);
 ok(nearP.length === 0, 'no ground vertex above the ribbon within 7 m of the water edge');
 ok(edge < 0.03 && under <= 0.16, 'ribbon outer edge never ends above the ground (3 cm) and ends at most 16 cm under it: it crosses the ground');
 ok(out.steep.biggest <= 4, `no connected face steeper than 60 degrees over 4 m2 (largest ${out.steep.biggest.toFixed(1)} m2)`);
 ok((dFloat + dBury) / dn < 0.05, 'bank ground (tree base) within 50 cm of the ribbon at 95 % of the stations');
}
if (process.argv.includes('--json')) console.log(JSON.stringify(out));
console.log(bad.length ? `FAILED: ${bad.length}` : 'ALL OK'); process.exit(bad.length ? 1 : 0);
