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
import { apronMesh, APRON } from '../../src/macro/apron.js';
import { makeTerrain, decodeSculpt, TERRAIN_DEF } from '../../src/graph/lib/terrainH.js';
import { createNoise2D } from '../../src/graph/lib/noise.js';
import { mul } from '../../src/lib/util.js';
const { GT } = await import('../../src/gen/terrain.js');
const bad = [], ok = (c, m) => { console.log((c ? 'ok   ' : 'FAIL ') + m); if (!c) bad.push(m); };
const N1 = 301, MC = 31, STEP = 0.02, TOL = 0.02;
const W = { seed: 1, size: 10000, mtnH: 1500, mtnScale: 1, erosion: 0.6 };
const g = macroGrid(W), pw0 = pickWindow(g);
for (const w of [{ n: 'default', dx: 0, dz: 0 }, { n: 'moved 3', dx: 640, dz: 2900 }]) {
 const wx = pw0.wx + w.dx, wz = pw0.wz + w.dz, L0 = sampler(g, { wx, wz, L0: 0 }).alt(0, 0), S = sampler(g, { wx, wz, L0 });
 MF.M = S.M; MF.key = 'seam' + w.n; MF.riv = windowRiver(g, wx, wz); MF.rivs = windowRivers(g, wx, wz); MF.lyr = { treeline: 1150, snowline: 1300, cover: 0.6, L0, expo: () => 1, scree: S.scree };
 const T = { ...TERRAIN_DEF, seed: 5, stream: true, macro: true }, noise = createNoise2D(mul(T.seed * 7919)), SC = decodeSculpt('');
 GT.prep(T, noise, makeTerrain(T, { noise, SC, GT }).Hu);
 const t = makeTerrain(T, { noise, SC, GT }), pos = new Float32Array(N1 * N1 * 3);
 for (let iz = 0, p = 0; iz < N1; iz++) for (let ix = 0; ix < N1; ix++, p++) pos.set([ix * 3 - 450, t.H(ix * 3 - 450, iz * 3 - 450), iz * 3 - 450], p * 3);
 const Hg = t.Hg(pos), tCol = t.tCol(Hg), group = new THREE.Group(), snowM = new THREE.MeshBasicMaterial();
 GT.build({ THREE, group, Hg, tCol, snow: snowM, base: pos, carve() {} });
 APRON.sink = GT.sinkApron;
 const Ht = (x, z) => GT.ht(x, z, Hg) ?? Hg(x, z);
 /* the scene: triangles in a 2 m cell hash */
 const tri = []; const cells = new Map(); const CSZ = 2;
 const add = (P, I) => { for (let k = 0; k < I.length; k += 3) { const a = I[k] * 3, b = I[k + 1] * 3, c = I[k + 2] * 3, q = [P[a], P[a + 1], P[a + 2], P[b], P[b + 1], P[b + 2], P[c], P[c + 1], P[c + 2]], id = tri.length; tri.push(q);
  const x0 = Math.floor(Math.min(q[0], q[3], q[6]) / CSZ), x1 = Math.floor(Math.max(q[0], q[3], q[6]) / CSZ), z0 = Math.floor(Math.min(q[2], q[5], q[8]) / CSZ), z1 = Math.floor(Math.max(q[2], q[5], q[8]) / CSZ);
  for (let i = x0; i <= x1; i++) for (let j = z0; j <= z1; j++) { const key = i * 4096 + j; let l = cells.get(key); if (!l) cells.set(key, (l = [])); l.push(id); } } };
 const gp = pos.slice(); for (const i of GT.snk ?? []) gp[i * 3 + 1] -= 3;
 const gi = []; for (let j = 0; j < N1 - 1; j++) for (let i = 0; i < N1 - 1; i++) { const a = j * N1 + i; gi.push(a, a + N1, a + 1, a + 1, a + N1, a + N1 + 1); }
 add(gp, gi);
 const rims = []; /* [x, z, tx, tz] outer rim points of the bank ribbons */
 for (const m of group.children) { const P = m.geometry.attributes.position.array, I = m.geometry.index ? m.geometry.index.array : [...Array(P.length / 3).keys()]; add(P, I);
  if (m.material === snowM && P.length / 3 % MC === 0 && P.length / 3 / MC > 20) for (let i = 0; i < P.length / 3 / MC - 1; i++) for (const j of [0, MC - 1]) { const q = (i * MC + j) * 3, q2 = ((i + 1) * MC + j) * 3, dx = P[q2] - P[q], dz = P[q2 + 2] - P[q + 2], l = Math.hypot(dx, dz) || 1; for (const f of [0, 0.5]) rims.push([P[q] + dx * f, P[q + 2] + dz * f, dx / l, dz / l]); } }
 const A = apronMesh(Ht, S.M, tCol); add(A.P, A.I);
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
 if (process.env.DBGP && w.n === 'default') for (const [px, pz] of [[-149.75, -449.97], [-149.75, -449.93], [-149.75, -450.03]]) { console.log('DBGP', px, pz); for (const id of cells.get(Math.floor(px / CSZ) * 4096 + Math.floor(pz / CSZ)) ?? []) { const h = inTri(tri[id], px, pz); if (h !== null) console.log('   tri', id, id < gi.length / 3 ? 'grid' : id >= tri.length - A.I.length / 3 ? 'apron' : 'ribbon', h.toFixed(3), tri[id].map(v => v.toFixed(2)).join(' ')); } }
 const stat = { border: { gap: 0, step: 0, leak: 0, n: 0, worst: null }, rim: { gap: 0, step: 0, leak: 0, n: 0, worst: null } };
 let ri = 0;
 for (const [x, z, nx, nz, kind] of seam) {
  const S0 = stat[kind]; S0.n++;
  const hs = []; for (let k = -10; k <= 10; k++) hs.push(topAt(x + nx * k * STEP, z + nz * k * STEP));
  if (hs.some(h => h === -Infinity)) { S0.gap++; S0.worst ??= `gap at (${x.toFixed(1)}, ${z.toFixed(1)})`; continue; }
  const sl = (hs[20] - hs[0]) / 0.4, st = Math.abs(hs[11] - hs[9] - 0.02 * sl); /* the jump across the seam (+-1 cm) beyond what the slope gives: a kink has none, a lip or a slit's lower floor has */
  if (st > TOL && process.env.DBG && S0.step < 4) console.log('DBGS', kind, x.toFixed(2), z.toFixed(2), st.toFixed(3), hs.map(h => h.toFixed(3)).join(' '));
  if (st > TOL) { S0.step++; S0.worst ??= `step ${(st * 100).toFixed(1)} cm at (${x.toFixed(1)}, ${z.toFixed(1)})`; }
  if (ri++ % 4 === 0) for (const side of [-1, 1]) for (const az of [-40, 0, 40]) {
   const dl0 = 25.18, ang = Math.atan2(nz * side, nx * side) + az * Math.PI / 180, dx = Math.cos(ang), dz = Math.sin(ang), tx = x + nx * 0.037 * side, tz = z + nz * 0.037 * side, y = topAt(tx, tz), o = [tx - dx * 25, y + 3, tz - dz * 25]; if (Math.max(Math.abs(o[0]), Math.abs(o[2])) > 468) continue; /* the origin is over ground the scene does not hold */
   const d = [dx * 25, -3, dz * 25], tt = rayHit(o, d.map(v => v / Math.hypot(...d)));
   const dl = Math.hypot(...d), hit = tt === Infinity ? null : [o[0] + d[0] / dl * tt, o[1] + d[1] / dl * tt, o[2] + d[2] / dl * tt];
   if (tt !== Infinity && tt < dl0 - 3) continue; /* the ray meets nearer ground first (a rise in front of the seam): it never reaches the seam */
   if (!hit || Math.abs(hit[1] - topAt(hit[0], hit[2])) > TOL || Math.hypot(hit[0] - x, hit[2] - z) > 3) { S0.leak++; if (process.env.DBG && S0.leak < 6) console.log('DBGL', kind, x.toFixed(2), z.toFixed(2), 'side', side, 'az', az, 'tt', tt, 'dl0', dl0, hit && hit.map(v => v.toFixed(3)).join(','), 'top', hit && topAt(hit[0], hit[2]), 'y', y); S0.worst ??= `ray leak at (${x.toFixed(1)}, ${z.toFixed(1)})`; }
  }
 }
 for (const k of ['border', 'rim']) { const q = stat[k]; ok(q.n > 0 && q.gap === 0 && q.step === 0 && q.leak === 0, `${w.n}: ${k} seam ${q.n} points: ${q.gap} gaps, ${q.step} steps over ${TOL * 100} cm, ${q.leak} grazing rays through${q.worst ? ' (first: ' + q.worst + ')' : ''}`); }
}
if (bad.length) { console.log('FAILED: ' + bad.length); process.exit(1); } else console.log('ALL OK');
