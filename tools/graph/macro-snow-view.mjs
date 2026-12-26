/* node tools/graph/macro-window-river-draw.mjs [out.png] [cx cz tx tz h] : a flat-shaded software drawing (z-buffer, no lights, no graphics card) of the window's river across the border, at the e1 view
   (camera (-15, 440) 3 m up, looking at (60, 456), focal 24 mm on a 36 mm frame, 3:2). Everything is the real data of the app, in the app's order: the window ground (301 x 301 grid, vertices under a ribbon sunk 3 m),
   the ribbons GT.build makes (snow banks, water or ice, rocks), the apron (apron.js, sunk under the ribbon), and the macro chunks as chunkFill makes them (the band under the apron). Colours: window snow white,
   bank ribbon cream, water blue, apron orange, macro grey-green. It judges geometry only (gaps, steps, poke-through), never light or texture. */
import './_docstub.mjs';
import * as THREE from 'three';
import zlib from 'node:zlib';
import { writeFileSync } from 'node:fs';
import { macroGrid } from '../../src/macro/height.js';
import { sampler, pickWindow } from '../../src/macro/sample.js';
import { windowRiver, windowRivers } from '../../src/macro/rivers.js';
import { MF } from '../../src/macro/field.js';
import { NV, NC, selectChunks } from '../../src/macro/chunkgrid.js';
import { apronMesh, APRON } from '../../src/macro/apron.js';
import { fillMacro } from '../../src/macro/chunkFill.js';
import { makeTerrain, decodeSculpt, TERRAIN_DEF } from '../../src/graph/lib/terrainH.js';
import { createNoise2D } from '../../src/graph/lib/noise.js';
import { mul } from '../../src/lib/util.js';
const { GT } = await import('../../src/gen/terrain.js');
const args = process.argv.slice(2), OUT = args.find(a => a.endsWith('.png')) || 'river.png', nums = args.filter(a => !a.endsWith('.png')).map(Number);
const [CX, CZ, UP] = nums.length >= 3 ? nums : [0, 0, 2];
const N1 = 301, W = { seed: 1, size: 10000, mtnH: 1500, mtnScale: 1, erosion: 0.6 };
const g = macroGrid(W), pw = pickWindow(g), wx = pw.wx, wz = pw.wz, L0 = sampler(g, { wx, wz, L0: 0 }).alt(0, 0), S = sampler(g, { wx, wz, L0 }), world = { wx, wz, L0 };
MF.M = S.M; MF.key = 'draw'; MF.riv = windowRiver(g, wx, wz); MF.rivs = windowRivers(g, wx, wz); MF.lyr = { treeline: 1150, snowline: 1300, cover: 0.6, L0, expo: () => 1, scree: S.scree };
const T = { ...TERRAIN_DEF, seed: 5, stream: true, macro: true }, noise = createNoise2D(mul(T.seed * 7919)), SC = decodeSculpt('');
GT.prep(T, noise, makeTerrain(T, { noise, SC, GT }).Hu);
const t = makeTerrain(T, { noise, SC, GT }), pos = new Float32Array(N1 * N1 * 3);
for (let iz = 0, p = 0; iz < N1; iz++) for (let ix = 0; ix < N1; ix++, p++) pos.set([ix * 3 - 450, t.H(ix * 3 - 450, iz * 3 - 450), iz * 3 - 450], p * 3);
GT.fairBanks(pos); /* as graph/sinks/terrain.js does on the app's grid */
const Hg = t.Hg(pos), tCol = t.tCol(Hg), group = new THREE.Group(), snowM = new THREE.MeshBasicMaterial();
GT.build({ THREE, group, Hg, tCol, snow: snowM, base: pos, carve() {} });
APRON.sink = GT.sink;
const Ht = (x, z) => GT.ht(x, z, Hg) ?? Hg(x, z);
const tris = [];
let KD = 'grid'; const add = (P, I, col) => { for (let k = 0; k < I.length; k += 3) { const a = I[k] * 3, b = I[k + 1] * 3, c = I[k + 2] * 3; tris.push([P[a], P[a + 1], P[a + 2], P[b], P[b + 1], P[b + 2], P[c], P[c + 1], P[c + 2], ...col, KD]); } };
const gp = pos.slice(); for (const i of GT.snk ?? []) gp[i * 3 + 1] -= 3;
const gi = []; for (let j = 0; j < N1 - 1; j++) for (let i = 0; i < N1 - 1; i++) { const a = j * N1 + i; gi.push(a, a + N1, a + 1, a + 1, a + N1, a + N1 + 1); }
add(gp, gi, [0.93, 0.95, 0.98]); KD = 'ribbon';
for (const m of group.children) { const P = m.geometry.attributes.position.array, I = m.geometry.index ? m.geometry.index.array : [...Array(P.length / 3).keys()]; add(P, I, m.material === snowM ? [0.95, 0.92, 0.82] : [0.12, 0.3, 0.55]); }
KD = 'apron'; const A = apronMesh(Ht, S.M, tCol); add(A.P, A.I, [0.95, 0.6, 0.25]);
const cam = [CX, Ht(CX, CZ) + UP, CZ];
console.log('ground at camera', Ht(CX, CZ).toFixed(2));
const PIT = +(process.env.PITCH ?? 4.81) * Math.PI / 180, YAW = +(process.env.YAW ?? 1.69) * Math.PI / 180, tgt = [cam[0] - Math.sin(YAW) * Math.cos(PIT), cam[1] + Math.sin(PIT), cam[2] - Math.cos(YAW) * Math.cos(PIT)];
const E = { S, grid: g, world, lyr: MF.lyr, Ht, apron: true };
const sel = selectChunks(-wx, -wz, cam[0], cam[1], cam[2], 320, S.M(cam[0], cam[2])).filter(c => c.d < 900);
const out = { pos: new Float32Array(NV * 3), nor: new Float32Array(NV * 3), col: new Float32Array(NV * 3), uv: new Float32Array(NV * 2) };
const ci = []; for (let j = 0; j < NC - 1; j++) for (let i = 0; i < NC - 1; i++) { const a = j * NC + i; ci.push(a, a + NC, a + 1, a + 1, a + NC, a + NC + 1); }
KD = 'macro'; for (const c of sel) { fillMacro(E, c, out); add(out.pos, ci, [0.55, 0.65, 0.55]); }
const pk = [], ps = new Float32Array(1200 * 800), pm = [], WD = 1200, HT = 800, tanH = 18 / 35, tanV = tanH * HT / WD, zb = new Float32Array(WD * HT).fill(1e9), img = Buffer.alloc(WD * HT * 3);
const f = tgt.map((v, i) => v - cam[i]), fl = Math.hypot(...f); f.forEach((v, i) => (f[i] = v / fl));
const r = [-f[2], 0, f[0]], rl = Math.hypot(...r); r.forEach((v, i) => (r[i] = v / rl));
const u = [r[1] * f[2] - r[2] * f[1], r[2] * f[0] - r[0] * f[2], r[0] * f[1] - r[1] * f[0]];
for (let i = 0; i < WD * HT; i++) { img[i * 3] = 200; img[i * 3 + 1] = 215; img[i * 3 + 2] = 235; }
const L = [0.45, 0.8, 0.3], ll = Math.hypot(...L); L.forEach((v, i) => (L[i] = v / ll));
const proj = (x, y, z) => { const d = [x - cam[0], y - cam[1], z - cam[2]], zc = d[0] * f[0] + d[1] * f[1] + d[2] * f[2]; return [(d[0] * r[0] + d[1] * r[1] + d[2] * r[2]) / zc / tanH * (WD / 2) + WD / 2, -(d[0] * u[0] + d[1] * u[1] + d[2] * u[2]) / zc / tanV * (HT / 2) + HT / 2, zc]; };
for (const tr of tris) {
 const a = proj(tr[0], tr[1], tr[2]), b = proj(tr[3], tr[4], tr[5]), c = proj(tr[6], tr[7], tr[8]);
 if (a[2] < 0.3 || b[2] < 0.3 || c[2] < 0.3) continue;
 const e1 = [tr[3] - tr[0], tr[4] - tr[1], tr[5] - tr[2]], e2 = [tr[6] - tr[0], tr[7] - tr[1], tr[8] - tr[2]];
 let n = [e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]]; const nl = Math.hypot(...n) || 1; n = n.map(v => v / nl); if (n[1] < 0) n = n.map(v => -v);
 const sh = 0.45 + 0.55 * Math.max(0, n[0] * L[0] + n[1] * L[1] + n[2] * L[2]);
 const x0 = Math.max(0, Math.floor(Math.min(a[0], b[0], c[0]))), x1 = Math.min(WD - 1, Math.ceil(Math.max(a[0], b[0], c[0]))), y0 = Math.max(0, Math.floor(Math.min(a[1], b[1], c[1]))), y1 = Math.min(HT - 1, Math.ceil(Math.max(a[1], b[1], c[1])));
 const den = (b[1] - c[1]) * (a[0] - c[0]) + (c[0] - b[0]) * (a[1] - c[1]); if (!den) continue;
 for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
  const l1 = ((b[1] - c[1]) * (x + 0.5 - c[0]) + (c[0] - b[0]) * (y + 0.5 - c[1])) / den, l2 = ((c[1] - a[1]) * (x + 0.5 - c[0]) + (a[0] - c[0]) * (y + 0.5 - c[1])) / den, l3 = 1 - l1 - l2;
  if (l1 < 0 || l2 < 0 || l3 < 0) continue;
  const z = l1 * a[2] + l2 * b[2] + l3 * c[2], k = y * WD + x; if (z >= zb[k]) continue; zb[k] = z; pk[k] = tr[12]; ps[k] = Math.acos(Math.min(1, n[1])) * 180 / Math.PI; pm[k] = tr[12] === 'ribbon' ? (tr[9] < 0.5 ? 'water' : 'bank') : tr[12];
  if (process.env.SLOPECOL) { const sl = ps[k]; const q = sl > 60 ? [1, 0, 1] : sl > 45 ? [1, 0, 0] : sl > 35 ? [1, .7, 0] : [sh, sh, sh]; img[k * 3] = q[0] * 255; img[k * 3 + 1] = q[1] * 255; img[k * 3 + 2] = q[2] * 255; continue; }
  img[k * 3] = Math.min(255, tr[9] * sh * 255); img[k * 3 + 1] = Math.min(255, tr[10] * sh * 255); img[k * 3 + 2] = Math.min(255, tr[11] * sh * 255);
 }
}
const crcT = new Int32Array(256).map((_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c; });
const crc = b => { let c = -1; for (const v of b) c = crcT[(c ^ v) & 255] ^ (c >>> 8); return (c ^ -1) >>> 0; };
const chunk = (ty, d) => { const l = Buffer.alloc(4); l.writeUInt32BE(d.length); const td = Buffer.concat([Buffer.from(ty), d]), cr = Buffer.alloc(4); cr.writeUInt32BE(crc(td)); return Buffer.concat([l, td, cr]); };
const raw = Buffer.alloc((WD * 3 + 1) * HT); for (let y = 0; y < HT; y++) { raw[y * (WD * 3 + 1)] = 0; img.copy(raw, y * (WD * 3 + 1) + 1, y * WD * 3, (y + 1) * WD * 3); }
const ih = Buffer.alloc(13); ih.writeUInt32BE(WD, 0); ih.writeUInt32BE(HT, 4); ih[8] = 8; ih[9] = 2;
writeFileSync(OUT, Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ih), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]));

/* slope distribution within 60 m of the river (area weighted, per mesh kind), and the largest connected steep places */
{ const cen = []; for (const m of group.children) { const P = m.geometry.attributes.position.array; if (P.length / 3 % 31 === 0 && P.length / 3 / 31 > 20 && m.material === snowM) for (let i = 0; i < P.length / 3 / 31; i += 2) cen.push([P[(i * 31 + 15) * 3], P[(i * 31 + 15) * 3 + 2]]); }
 const cell = new Map(); cen.forEach(([x, z]) => { const k = Math.floor(x / 20) * 4096 + Math.floor(z / 20); (cell.get(k) ?? cell.set(k, []).get(k)).push([x, z]); });
 const near = (x, z) => { let b = 1e9; const cx = Math.floor(x / 20), cz = Math.floor(z / 20); for (let dx = -3; dx <= 3; dx++) for (let dz = -3; dz <= 3; dz++) for (const [px, pz] of cell.get((cx + dx) * 4096 + cz + dz) ?? []) b = Math.min(b, Math.hypot(px - x, pz - z)); return b; };
 const BD = [], H = {}, steep = []; const BK = [0, 15, 25, 35, 45, 55, 65, 90];
 for (const tr of tris) { if (tr[12] === 'macro' || tr[12] === 'apron') continue; const cx = (tr[0] + tr[3] + tr[6]) / 3, cz = (tr[2] + tr[5] + tr[8]) / 3, d = near(cx, cz); if (d > 60) continue; const e1 = [tr[3] - tr[0], tr[4] - tr[1], tr[5] - tr[2]], e2 = [tr[6] - tr[0], tr[7] - tr[1], tr[8] - tr[2]], n = [e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]], nl = Math.hypot(...n), ar = nl / 2, sl = Math.acos(Math.abs(n[1]) / nl) * 180 / Math.PI; const kd = tr[12] === 'ribbon' ? (tr[9] < 0.5 ? 'water' : 'bank') : 'grid'; if (kd === 'water') continue; const b = BK.findIndex((v, i) => sl >= v && sl < BK[i + 1]); (H[kd] ??= new Array(BK.length - 1).fill(0))[b] += ar; if (sl > 45) steep.push([cx, cz, ar, sl, kd, d]); const bd = d < 8 ? 0 : d < 15 ? 1 : d < 30 ? 2 : 3; if (kd === 'grid') { (BD[bd] ??= [0, 0, 0]); BD[bd][0] += ar; if (sl > 45) BD[bd][1] += ar; if (sl > 60) BD[bd][2] += ar; } }
 console.log('GRID steep by distance from river [area m2, >45 deg %, >60 deg %]:', ['0-8', '8-15', '15-30', '30-60'].map((n, i) => `${n} m: ${BD[i][0].toFixed(0)} ${(BD[i][1] / BD[i][0] * 100).toFixed(1)}% ${(BD[i][2] / BD[i][0] * 100).toFixed(1)}%`).join(' | '));
 for (const kd in H) { const t = H[kd].reduce((a, b) => a + b, 0); console.log('SLOPES', kd, 'area', t.toFixed(0), 'm2;', BK.slice(0, -1).map((v, i) => `${v}-${BK[i + 1]}: ${(H[kd][i] / t * 100).toFixed(1)}%`).join('  ')); }
 const cl = new Map(); for (const p of steep) { const k = Math.floor(p[0] / 6) * 4096 + Math.floor(p[1] / 6); const c = cl.get(k) ?? cl.set(k, { x: p[0], z: p[1], a: 0, kd: p[4], d: p[5], mx: 0 }).get(k); c.a += p[2]; c.mx = Math.max(c.mx, p[3]); } const top = [...cl.values()].filter(c => c.d < (+process.env.DMAX || 999)).sort((a, b) => b.a - a.a).slice(0, 8); console.log('STEEP clusters (>45 deg, 6 m cells):', top.map(c => `(${c.x.toFixed(0)},${c.z.toFixed(0)}) ${c.kd} ${c.a.toFixed(0)} m2 max ${c.mx.toFixed(0)} deg ${c.d.toFixed(0)} m from river`).join(' | ')); }
const REG = (process.env.REGIONS ?? '530,680,680,790;760,690,1060,790;1060,700,1130,745').split(';').map(q => q.split(',').map(Number));
for (const [x0, y0, x1, y1] of REG) { const c = {}, sl = []; for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) { const k = y * WD + x; c[pm[k]] = (c[pm[k]] ?? 0) + 1; sl.push(ps[k]); } sl.sort((a, b) => a - b); console.log('region', x0, y0, x1, y1, JSON.stringify(c), 'slope p50', sl[sl.length >> 1].toFixed(0), 'p90', sl[Math.floor(sl.length * .9)].toFixed(0), 'max', sl[sl.length - 1].toFixed(0)); }
console.log('wrote', OUT, tris.length, 'triangles; camera', cam.map(v => v.toFixed(1)).join(' '), 'target', tgt.map(v => v.toFixed(1)).join(' '), 'chunks', sel.length);
