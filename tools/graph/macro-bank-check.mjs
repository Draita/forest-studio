/* River bank ribbon check (gen/terrain.js GT.build): builds the real ribbon mesh in node for a macro window (seed 1, the K frame) and for plain scenes, then measures
   wall triangle slopes, ground vertices poking through the ribbon, the ribbon's outer edge against the ground, and the ribbon against the height H the trees stand on.
   Usage: node tools/graph/macro-bank-check.mjs [--json]    env TERRAIN=path of another terrain.js to measure (the before numbers); a plain scene must build identically in both. */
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
out.poke = { tested, pokes, worst: worstPoke };
console.log(`ground vertices above the ribbon by > 3 cm: ${nearP.length} within 7 m of the water edge (worst ${Math.max(0, ...nearP.map(p => p[1])).toFixed(2)} m), ${pokes} of ${tested} anywhere under the ribbon (the far ones are the 3 m grid against the ribbon's cross rows, worst ${worstPoke.toFixed(2)} m)`);
/* outer edge against the ground */
let edge = 0;
for (let i = 0; i < L; i++) for (const j of [0, M - 1]) { const k = (i * M + j) * 3, g0 = Hg(P[k], P[k + 2]); edge = Math.max(edge, Math.abs(P[k + 1] - g0)); }
out.edge = edge;
console.log(`outer edge vs the ground: max ${edge.toFixed(3)} m`);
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
if (!process.env.TERRAIN) {
 ok(out.slopes.over50 < 0.2, `wall slope above 50 deg on ${(over * 100).toFixed(0)} % of triangles (< 20 %, was 57 %)`);
 ok(nearP.length === 0, 'no ground vertex above the ribbon within 7 m of the water edge');
 ok(edge < 0.03, 'ribbon outer edge meets the ground within 3 cm');
 ok((dFloat + dBury) / dn < 0.05, 'bank ground (tree base) within 50 cm of the ribbon at 95 % of the stations');
}
if (process.argv.includes('--json')) console.log(JSON.stringify(out));
console.log(bad.length ? `FAILED: ${bad.length}` : 'ALL OK'); process.exit(bad.length ? 1 : 0);
