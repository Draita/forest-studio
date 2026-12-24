/* node tools/graph/macro-floor-check.mjs [outDir, default the system temp folder]: the forest floor (src/macro/floorField.js, floorProps.js) in node.
   Synthetic: the nearest-trunk field (distance, direction, class), the dents, the shapes (closed index ranges, unit normals, snow only on upward faces), the sites (never in a hollow, only in a forest, deterministic, accept() honoured).
   The real scene (seed 1, mtnH 1500, erosion 0.6, treeline 1000, snowline 1150, cover 0.6, the window pickWindow): the trunks of the forest round the densest spot of the window, the field, the sites, the triangle and instance
   counts, and two pictures (top-down 128 m: hollow, litter, dents and the props; and the count per kind). */
import fs from 'fs';
import os from 'os';
import path from 'path';
import zlib from 'zlib';
import { FS, FN, buildField, trunkOf, dentsOf, tracksIn, HOLLOW } from '../../src/macro/floorField.js';
import { SHAPES, floorSites, trunkPiece } from '../../src/macro/floorProps.js';
globalThis.location = { protocol: 'http:' };
const { buildSpruce } = await import('../../src/macro/spruce.js'); // the grown pine's own meshes (pure geometry in node)
import { macroGrid } from '../../src/macro/height.js';
import { sampler, pickWindow } from '../../src/macro/sample.js';
import { buildChunk, CHUNK } from '../../src/macro/forestCore.js';
import { riverEdge } from '../../src/macro/riverNear.js';
const out = process.argv[2] || path.join(os.tmpdir(), 'macro-floor');
fs.mkdirSync(out, { recursive: true });
const fails = [], ok = (c, m) => { console.log((c ? 'ok   ' : 'FAIL ') + m); if (!c) fails.push(m); };
// 1 the field
{
 const tr = [[0, 0, 0.4, 1.6], [10, 0, 0.3, 1.2]], { A } = buildField(tr, [], 0, 0), px = (x, z) => ((Math.floor((z + FS / 2) / (FS / FN)) * FN + Math.floor((x + FS / 2) / (FS / FN))) * 4);
 const o = px(2.5, 0.05);
 ok(Math.abs((A[o] / 255) * 4 - (2.5 - 0.4)) < 0.1, `field A: distance to the trunk surface at 2.5 m is ${((A[o] / 255) * 4).toFixed(2)} m (2.1)`);
 ok(A[o + 1] < 40 && Math.abs(A[o + 2] - 128) < 6, 'field A: the direction points toward the trunk (-x)');
 const o2 = px(7.5, 0.05);
 ok(A[o2 + 1] > 215, 'field A: nearer the second trunk the direction flips');
 ok(A[px(40, 40)] === 255, 'field A: 255 (>= 4 m) away from any trunk');
 const cls = A[o + 3] / 255 * (HOLLOW[1] - HOLLOW[0]) + HOLLOW[0];
 ok(Math.abs(cls - 1.6) < 0.02, `field A: the hollow radius class survives (${cls.toFixed(2)} m for 1.6)`);
 const B = buildField([], [[5, 5, 0.3]], 0, 0).B, ob = px(5.1, 5);
 ok(B[ob] < 90 && B[ob + 3] > 100, 'field B: a dent: small distance in its radii, its radius class');
}
// 2 shapes
{
 const S = SHAPES();
 for (const [k, g] of Object.entries(S)) {
  const nv = g.P.length / 3, tris = g.I.length / 3;
  let good = g.I.every(i => i < nv), un = true, col = true;
  for (let i = 0; i < nv; i++) { if (Math.abs(Math.hypot(g.N[i * 3], g.N[i * 3 + 1], g.N[i * 3 + 2]) - 1) > 1e-3) un = false; for (let c = 0; c < 3; c++) if (g.C[i * 3 + c] < 0 || g.C[i * 3 + c] > 1) col = false; }
  ok(good && un && col && tris > 0 && tris <= 80 && Object.keys(S).join() === 'twig', `shape ${k}: ${tris} triangles, ${nv} vertices, indices in range, normals unit, colours 0..1`);
 }
}
// 2b the pine kit: logs and stumps are cut out of the grown pine's bark mesh
let KIT = { log: 0, stump: 0, seedling: 0 };
{
 const B = buildSpruce(1, 0).bark, pa = B.attributes.position.array, na = B.attributes.normal.array, ca = B.attributes.color.array, ia = B.index.array;
 for (const [name, y] of [['log', 8], ['stump', 0.8], ['seedling', 15]]) {
  const t = trunkPiece(pa, na, ca, ia, y), nv = t.P.length / 3;
  let un = true, rmax = 0, ymax = 0;
  for (let i = 0; i < nv; i++) { if (Math.abs(Math.hypot(t.N[i * 3], t.N[i * 3 + 1], t.N[i * 3 + 2]) - 1) > 0.02) un = false; rmax = Math.max(rmax, Math.hypot(t.P[i * 3], t.P[i * 3 + 2])); ymax = Math.max(ymax, t.P[i * 3 + 1]); }
  KIT[name] = t.I.length / 3;
  const edges = new Map(); for (let i = 0; i < t.I.length; i += 3) for (let k = 0; k < 3; k++) { const a = t.I[i + k], b = t.I[i + (k + 1) % 3], key = a < b ? a + '_' + b : b + '_' + a; edges.set(key, (edges.get(key) || 0) + 1); }
  ok(t.I.every(i => i < nv) && un && rmax < 0.33 && Math.abs(ymax - t.h) < 1e-4 && t.h <= y + 1e-3 && t.h > y * 0.5, `pine ${name}: ${t.I.length / 3} triangles, trunk only (radius <= ${rmax.toFixed(2)} m), closed end at ${t.h.toFixed(2)} m, foot ${t.r.toFixed(2)} m`);
 }
}
// 3 sites on a synthetic forest
{
 const tr = []; for (let i = 0; i < 300; i++) tr.push([((i * 37) % 97) - 48 + (i % 7) * 0.3, ((i * 53) % 89) - 44 + (i % 5) * 0.2, 0.3, 1.6]);
 const acc = (x, z) => (x > 40 ? NaN : 1 + 0.01 * x), a = floorSites(tr, 0, 0, 60, acc), b = floorSites(tr, 0, 0, 60, acc);
 ok(JSON.stringify(a) === JSON.stringify(b), 'sites are deterministic');
 let inHollow = 0, off = 0, n = 0;
 for (const k of Object.keys(a)) for (const s of a[k]) { n++; if (s[0] > 40) off++; for (const t of tr) if (Math.hypot(t[0] - s[0], t[2 - 1] - s[2]) < t[2] + 0.4) inHollow++; }
 ok(n > 50 && !inHollow && !off, `sites: ${n} (${Object.entries(a).map(([k, v]) => k + ' ' + v.length)}), none within a trunk's reach (${inHollow}) or where accept() said no (${off})`);
 ok(floorSites([], 0, 0, 60, acc).seedling.length === 0, 'no trunks, no forest, no props');
}
// 4 the real scene
{
 const seed = 1, g = macroGrid({ seed, size: 10000, mtnH: 1500, mtnScale: 1, erosion: 0.6 }), pw = pickWindow(g), L0 = sampler(g, pw).alt(0, 0), S = sampler(g, { wx: pw.wx, wz: pw.wz, L0 });
 const world = { seed, cover: 0.6, treeline: 1000, snowline: 1150, windDir: 0, wx: pw.wx, wz: pw.wz, fill: true }, E = riverEdge(g.rl, pw.wx, pw.wz);
 console.log('window', pw.wx, pw.wz);
 // the trunks of the 3 x 3 chunks round the window's middle
 const chunks = [], T = [];
 for (let ix = Math.floor(-450 / CHUNK); ix <= Math.floor(450 / CHUNK); ix++) for (let iz = Math.floor(-450 / CHUNK); iz <= Math.floor(450 / CHUNK); iz++) { const c = buildChunk(world, S, ix, iz, E); for (let i = 0; i < c.n; i++) T.push([c.data[i * 4], c.data[i * 4 + 2], Math.floor(c.data[i * 4 + 3] / 512) / 600]); chunks.push(c.n); }
 const win = T.filter(t => Math.abs(t[0]) < 440 && Math.abs(t[1]) < 440);
 console.log('trees in the window chunks', T.length, 'inside +-440', win.length);
 // the densest 128 m square (cells of 32 m)
 const cnt = new Map(); for (const t of win) { const k = Math.floor(t[0] / 32) + ',' + Math.floor(t[1] / 32); cnt.set(k, (cnt.get(k) || 0) + 1); }
 let best = [0, 0, 0]; for (let i = -14; i < 10; i++) for (let j = -14; j < 10; j++) { let s = 0; for (let a = 0; a < 4; a++) for (let b = 0; b < 4; b++) s += cnt.get(i + a + ',' + (j + b)) || 0; if (s > best[0]) best = [s, i * 32 + 64, j * 32 + 64]; }
 if (!best[0]) { console.log('no forest in the window of this scene'); ok(false, 'the window holds a forest'); }
 else {
  const [n, cx, cz] = best, trunks = win.map(([x, z, k]) => trunkOf(x, z, k)), dents = [];
  for (const [x, z, k] of win) if (Math.abs(x - cx) < FS / 2 + 3 && Math.abs(z - cz) < FS / 2 + 3) dents.push(...dentsOf(x, z, k));
  dents.push(...tracksIn(cx - FS / 2, cz - FS / 2, cx + FS / 2, cz + FS / 2));
  const t0 = performance.now(), f = buildField(trunks.filter(t => Math.abs(t[0] - cx) < FS / 2 + 5 && Math.abs(t[1] - cz) < FS / 2 + 5), dents, cx, cz), ms = performance.now() - t0;
  const top = S.top ?? S.M, acc = (x, z) => (E(x, z) < 4 || Math.hypot(S.M(x + 2, z) - S.M(x - 2, z), S.M(x, z + 2) - S.M(x, z - 2)) / 4 > 0.55 ? NaN : top(x, z));
  const t1 = performance.now(), sites = floorSites(trunks, cx, cz, 60, acc, 1), ms2 = performance.now() - t1, sh = SHAPES();
  const FOL = (() => { const F = buildSpruce(1, 2).fol.index.count / 6; return Math.ceil(F / 3) * 2; })(); // the thinned seedling foliage, triangles
  const cap = { seedling: 70, log: 40, stump: 60 }; let tris = 0, inst = 0; for (const [k, v] of Object.entries(sites)) { const n = Math.min(v.length, cap[k] ?? 1500); tris += n * (k === 'twig' ? sh.twig.I.length / 3 : k === 'seedling' ? FOL + KIT.seedling : KIT[k]); inst += n; }
  console.log(`densest 128 m square: ${n} trees, centre (${cx}, ${cz}) scene coordinates; field ${ms.toFixed(0)} ms, ${dents.length} dents/prints; sites ${ms2.toFixed(0)} ms:`, Object.entries(sites).map(([k, v]) => k + ' ' + v.length).join(', '));
  console.log(`props: ${inst} instances, ${tris} triangles (budget 150000); ground: 2 texture reads inside the 128 m field, 0 outside`);
  ok(tris <= 150000 && inst > 20, 'the props stay inside the triangle budget and exist');
  // picture: R of field A as tone, litter ring, dents, props
  const img = new Uint8Array(FN * FN * 3);
  for (let i = 0; i < FN * FN; i++) { const d = (f.A[i * 4] / 255) * 4, Rh = (f.A[i * 4 + 3] / 255) * (HOLLOW[1] - HOLLOW[0]) + HOLLOW[0], u = Math.min(1, d / Rh), lit = Math.max(0, 1 - d / (Rh * 0.55)), bd = f.B[i * 4] / 255 * 1.3; let c = [236, 240, 246].map(v => v * (1 - 0.22 * (1 - u * u * (3 - 2 * u)))); if (lit > 0.3) c = [34, 28, 22]; if (bd < 0.7) c = c.map(v => v * 0.8); img.set(c.map(Math.round), i * 3); }
  const dot = (x, z, r, c) => { const ci = Math.round(((x - (cx - FS / 2)) / FS) * FN), cj = Math.round(((z - (cz - FS / 2)) / FS) * FN), pr = Math.max(1, Math.round((r / FS) * FN)); for (let j = -pr; j <= pr; j++) for (let i = -pr; i <= pr; i++) if (i * i + j * j <= pr * pr) { const x2 = ci + i, z2 = cj + j; if (x2 >= 0 && z2 >= 0 && x2 < FN && z2 < FN) img.set(c, (z2 * FN + x2) * 3); } };
  for (const t of trunks) dot(t[0], t[1], t[2], [70, 45, 30]);
  const cols = { seedling: [30, 110, 50], twig: [90, 60, 30], log: [150, 90, 40], stump: [200, 120, 40] }, rs = { seedling: 0.35, twig: 0.12, log: 0.4, stump: 0.3 };
  for (const [k, v] of Object.entries(sites)) for (const s of v) dot(s[0], s[2], rs[k], cols[k]);
  const crc = (() => { const t = []; for (let n2 = 0; n2 < 256; n2++) { let c = n2; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n2] = c >>> 0; } return b => { let c = 0xffffffff; for (const x of b) c = t[(c ^ x) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; }; })();
  const raw = Buffer.alloc((FN * 3 + 1) * FN); for (let y = 0; y < FN; y++) Buffer.from(img.buffer, y * FN * 3, FN * 3).copy(raw, y * (FN * 3 + 1) + 1);
  const ch = (t, d) => { const b = Buffer.concat([Buffer.from(t), d]), l = Buffer.alloc(4), c = Buffer.alloc(4); l.writeUInt32BE(d.length); c.writeUInt32BE(crc(b)); return Buffer.concat([l, b, c]); };
  const ih = Buffer.alloc(13); ih.writeUInt32BE(FN, 0); ih.writeUInt32BE(FN, 4); ih[8] = 8; ih[9] = 2;
  fs.writeFileSync(path.join(out, 'floor_topdown.png'), Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), ch('IHDR', ih), ch('IDAT', zlib.deflateSync(raw)), ch('IEND', Buffer.alloc(0))]));
  // three camera spots: the densest square's middle and two more dense squares at least 150 m apart
  const spots = [[cx, cz]]; const ranked = [...cnt.entries()].sort((a, b) => b[1] - a[1]); for (const [k] of ranked) { const [i, j] = k.split(',').map(Number), x = i * 32 + 16, z = j * 32 + 16; if (spots.every(s => Math.hypot(s[0] - x, s[1] - z) > 150) && Math.abs(x) < 400 && Math.abs(z) < 400) spots.push([x, z]); if (spots.length === 3) break; }
  console.log('camera spots (scene x, z, ground y from S.top, eye 1.7 m above):', spots.map(([x, z]) => `(${x.toFixed(0)}, ${z.toFixed(0)}, y ${top(x, z).toFixed(1)})`).join('  '));
 }
}
console.log('pictures in', out);
console.log(fails.length ? 'FAILED: ' + fails.length : 'ALL OK');
process.exit(fails.length ? 1 : 0);
