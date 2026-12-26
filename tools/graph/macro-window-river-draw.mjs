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
const [CX, CZ, TX, TZ, UP] = nums.length >= 5 ? nums : [-15, 440, 60, 456, 3];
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
APRON.sink = GT.sinkApron ?? GT.sink;
const Ht = (x, z) => GT.ht(x, z, Hg) ?? Hg(x, z);
const tris = [];
const add = (P, I, col) => { for (let k = 0; k < I.length; k += 3) { const a = I[k] * 3, b = I[k + 1] * 3, c = I[k + 2] * 3; tris.push([P[a], P[a + 1], P[a + 2], P[b], P[b + 1], P[b + 2], P[c], P[c + 1], P[c + 2], ...col]); } };
const gp = pos.slice(); for (const i of GT.snk ?? []) gp[i * 3 + 1] -= 3;
const gi = []; for (let j = 0; j < N1 - 1; j++) for (let i = 0; i < N1 - 1; i++) { const a = j * N1 + i; gi.push(a, a + N1, a + 1, a + 1, a + N1, a + N1 + 1); }
add(gp, gi, [0.93, 0.95, 0.98]);
for (const m of group.children) { const P = m.geometry.attributes.position.array, I = m.geometry.index ? m.geometry.index.array : [...Array(P.length / 3).keys()]; add(P, I, m.material === snowM ? [0.95, 0.92, 0.82] : [0.12, 0.3, 0.55]); }
const A = apronMesh(Ht, S.M, tCol); add(A.P, A.I, [0.95, 0.6, 0.25]);
const cam = [CX, Ht(CX, CZ) + UP, CZ], tgt = [TX, Ht(TX, TZ) + 1, TZ];
const E = { S, grid: g, world, lyr: MF.lyr, Ht, apron: true };
const sel = selectChunks(-wx, -wz, cam[0], cam[1], cam[2], 320, S.M(cam[0], cam[2])).filter(c => c.d < 900);
const out = { pos: new Float32Array(NV * 3), nor: new Float32Array(NV * 3), col: new Float32Array(NV * 3), uv: new Float32Array(NV * 2) };
const ci = []; for (let j = 0; j < NC - 1; j++) for (let i = 0; i < NC - 1; i++) { const a = j * NC + i; ci.push(a, a + NC, a + 1, a + 1, a + NC, a + NC + 1); }
for (const c of sel) { fillMacro(E, c, out); add(out.pos, ci, [0.55, 0.65, 0.55]); }
const WD = 900, HT = 600, tanH = 18 / 24, tanV = tanH * HT / WD, zb = new Float32Array(WD * HT).fill(1e9), img = Buffer.alloc(WD * HT * 3);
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
  const z = l1 * a[2] + l2 * b[2] + l3 * c[2], k = y * WD + x; if (z >= zb[k]) continue; zb[k] = z;
  img[k * 3] = Math.min(255, tr[9] * sh * 255); img[k * 3 + 1] = Math.min(255, tr[10] * sh * 255); img[k * 3 + 2] = Math.min(255, tr[11] * sh * 255);
 }
}
const crcT = new Int32Array(256).map((_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c; });
const crc = b => { let c = -1; for (const v of b) c = crcT[(c ^ v) & 255] ^ (c >>> 8); return (c ^ -1) >>> 0; };
const chunk = (ty, d) => { const l = Buffer.alloc(4); l.writeUInt32BE(d.length); const td = Buffer.concat([Buffer.from(ty), d]), cr = Buffer.alloc(4); cr.writeUInt32BE(crc(td)); return Buffer.concat([l, td, cr]); };
const raw = Buffer.alloc((WD * 3 + 1) * HT); for (let y = 0; y < HT; y++) { raw[y * (WD * 3 + 1)] = 0; img.copy(raw, y * (WD * 3 + 1) + 1, y * WD * 3, (y + 1) * WD * 3); }
const ih = Buffer.alloc(13); ih.writeUInt32BE(WD, 0); ih.writeUInt32BE(HT, 4); ih[8] = 8; ih[9] = 2;
writeFileSync(OUT, Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ih), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]));
console.log('wrote', OUT, tris.length, 'triangles; camera', cam.map(v => v.toFixed(1)).join(' '), 'target', tgt.map(v => v.toFixed(1)).join(' '), 'chunks', sel.length);
