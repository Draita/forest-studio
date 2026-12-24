/* node tools/graph/macro-rocktiles-check.mjs : the rock tiles (rockTiles.js, rockTileMesh.js): built on the triangles of the 1.2 m chunk lattice, split in 3D by edge length, Phong curved, pushed by a 3D relief.
   Checks: build time; no triangle turned over 75 degrees from the smooth base normal; edge lengths on the face 0.5 to 2 times the target; the relief size; borders without gaps; the rim; the tile over the 1.2 m chunk; the cap and the counts at rest at the cameras; worker bits. */
import { macroGrid, plain, N, HALF, CELL } from '../../src/macro/height.js';
import { sampler, pickWindow } from '../../src/macro/sample.js';
import { buildChunk, selectChunks, NV, NC } from '../../src/macro/chunkgrid.js';
import { fillMacro } from '../../src/macro/chunkFill.js';
import fs from 'node:fs';
import { setRockPhoto, photoRel, planeW, levelFor, REL_AMP, photoReady } from '../../src/macro/rockPhoto.js';
import { tileWant, tileG, chunkSink, TILE, TIERS, CAP, SK, tileInfo, buildTile, tilesWanted, makeTileBook } from '../../src/macro/rockTiles.js';
const fails = [], ok = (c, m) => { console.log((c ? 'ok   ' : 'FAIL ') + m); if (!c) fails.push(m); };
const PHOTO = fs.readFileSync('assets/textures/rock_cliff_height_512.bin'); setRockPhoto(new Uint8Array(PHOTO));
/* 0. the photo's orientation, in numbers: the shader reads rock_cliff_pack_2k.jpg with flipY (v = 1 at the top row of the file), uv = P.zy / 14 (x faces), P.xz / 14 (y), P.xy / 14 (z), repeat. At the centre of file texel (row r, column c) the z plane (u = x / 14, v = y / 14)
   must give exactly that texel; x plane: u = z, v = y; y plane: u = x, v = z; a whole tile (14 m) further along the repeat the same. Level 0 only (no blur). */
{
 let bad = 0, n = 0; const med = [...PHOTO].sort((a, b) => a - b)[PHOTO.length >> 1], q = [...PHOTO].sort((a, b) => a - b), sc = REL_AMP / (q[Math.floor(q.length * 0.95)] - q[Math.floor(q.length * 0.05)]);
 for (const [r, c] of [[0, 0], [0, 511], [511, 0], [100, 300], [300, 100], [257, 31], [31, 257], [400, 480]]) {
  const u = (c + 0.5) / 512, v = 1 - (r + 0.5) / 512, want = (PHOTO[r * 512 + c] - med) * sc;
  for (const [x, y, z, w, name] of [[u * 14 + 14, v * 14, 5, [0, 0, 1], 'z'], [3, v * 14, u * 14 - 28, [1, 0, 0], 'x'], [u * 14, 9, v * 14 + 14, [0, 1, 0], 'y']]) { const got = photoRel(x, y, z, w, 0); n++; if (Math.abs(got - want) > 1e-5) { bad++; console.log('orientation', name, r, c, got, want); } }
 }
 ok(bad === 0 && photoReady(), `photo orientation: ${n} reads at texel centres of the three planes equal the file's texels with flipY (row 0 = v 1) and repeat`);
}
const seed = 1, g = macroGrid({ seed, size: 10000, mtnH: 1500, mtnScale: 1, erosion: 0.6 }), pw = pickWindow(g), L0 = sampler(g, pw).alt(0, 0), wx = pw.wx, wz = pw.wz;
const S = sampler(g, { wx, wz, L0 }), world = { wx, wz, L0 };
const expo = new Float32Array(N * N); for (let i = 0; i < expo.length; i++) expo[i] = 0.5 + 0.5 * Math.sin(i * 0.37) * Math.cos(i * 0.011);
const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);
const bilG = (a, x, z) => { const u = clamp((x + HALF) / CELL, 0, N - 1.001), v = clamp((z + HALF) / CELL, 0, N - 1.001), i = u | 0, j = v | 0, fx = u - i, fz = v - j, c = j * N + i; return (a[c] * (1 - fx) + a[c + 1] * fx) * (1 - fz) + (a[c + N] * (1 - fx) + a[c + N + 1] * fx) * fz; };
const lyrIn = { treeline: 1000, snowline: 1150, cover: 0.6 };
const E = { S, grid: g, world, lyr: { ...lyrIn, L0, expo: (x, z) => bilG(expo, x + wx, z + wz), scree: S.scree } };
const same = (a, b) => a.length === b.length && a.every((v, i) => Object.is(v, b[i]));
const sameT = (a, b) => ['pos', 'nor', 'col', 'uv', 'idx'].every(k => same(a[k], b[k])) && a.nt === b.nt && a.nv === b.nv && a.n === b.n;
const CX = -3500, CZ = 3200, unit = (a, b) => { const l = Math.hypot(a, b); return { x: a / l, z: b / l }; };
const topY = (x, z) => S.top(x, z, 1.2);
const info = new Map(), built = new Map();
const rockAt = (i, j) => { const k = i + ':' + j; let v = info.get(k); if (v === undefined) info.set(k, v = tileInfo(E, i, j)); return v; };
const nt = t => { let r = built.get(t.key); if (!r) built.set(t.key, r = buildTile(E, t.i, t.j, t.tier)); return r; };
const near = [];
for (let j = -13; j <= 13; j++) for (let i = -13; i <= 13; i++) { const I = Math.floor(CX / TILE) + i, J = Math.floor(CZ / TILE) + j; if (rockAt(I, J)) near.push({ I, J }); }
console.log(`${near.length} rock tiles of ${27 * 27} within 108 m of C`);
ok(near.length > 100, 'camera C has rock around it');

/* 1. build time */
for (const tier of [0, 1]) {
 const ms = []; let tris = 0;
 for (const { I, J } of near) { const t0 = performance.now(), r = buildTile(E, I, J, tier); ms.push(performance.now() - t0); tris += r ? r.nt : 0; }
 ms.sort((a, b) => a - b); const med = ms[ms.length >> 1];
 console.log(`tier ${tier} (${TIERS[tier].h} m along the face): ${ms.length} tiles, ${(tris / ms.length) | 0} triangles each; build ms: median ${med.toFixed(1)}, 90% ${ms[Math.floor(ms.length * 0.9)].toFixed(1)}, worst ${ms[ms.length - 1].toFixed(1)}`);
 ok(med < 15, `tier ${tier}: median build time ${med.toFixed(1)} ms < 15`);
 if (tier === 0) { const w4 = ms.slice(-4); ok(w4[0] < 60 && w4[3] < 60, `tier 0: the four worst tiles build in ${w4.map(v => v.toFixed(0)).join(', ')} ms (< 60 ms each; a first run of a worker is slower: the median of these is not)`); }
}

/* the quality of the drawn tiles of one camera: turn against the smooth base normal, edge length against the target, relief size */
const COS75 = Math.cos(75 * Math.PI / 180);
function quality(tiles) {
 let tri = 0, bad = 0, worst = 0, fold = 0, rim = 0, rimBad = 0; const rat = [], ratB = [], ang = []; let s2 = 0, sn = 0;
 for (const t of tiles) {
  const h = t.h, P = i => [t.pos[i * 3], t.pos[i * 3 + 1], t.pos[i * 3 + 2]];
  for (let v = 0; v < t.nreal; v++) { if (t.g[v] === 0) { rim++; if (t.off[v] !== 0) rimBad++; } else if (t.g[v] > 0.9 && !t.peri[v]) { s2 += t.rel[v] ** 2; sn++; } }
  for (let k = 0; k < t.ncell * 3; k += 3) {
   const ia = t.idx[k], ib = t.idx[k + 1], ic = t.idx[k + 2], a = P(ia), b = P(ib), c = P(ic), u = b.map((v, i) => v - a[i]), w = c.map((v, i) => v - a[i]);
   const n = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]], L = Math.hypot(...n);
   tri++; if (L < 1e-12) { fold++; continue; }
   const sm = [0, 1, 2].map(i => (t.smooth[ia * 3 + i] + t.smooth[ib * 3 + i] + t.smooth[ic * 3 + i]) / 3), sl = Math.hypot(...sm), cs = (n[0] * sm[0] + n[1] * sm[1] + n[2] * sm[2]) / L / sl;
   const an = Math.acos(Math.max(-1, Math.min(1, cs))) * 180 / Math.PI; ang.push(an); if (cs < COS75) bad++; worst = Math.max(worst, an);
   for (const [p, q] of [[ia, ib], [ib, ic], [ic, ia]]) { const l = Math.hypot(...P(p).map((v, i) => v - P(q)[i])); (t.peri[p] && t.peri[q] ? ratB : rat).push(l / h); }
  }
 }
 const pc = (A, f) => { A.sort((a, b) => a - b); return A[Math.min(A.length - 1, Math.floor(A.length * f))]; };
 const angs = Float32Array.from(ang).sort(), ap = f => angs[Math.min(angs.length - 1, Math.floor(angs.length * f))];
 return { ap: [0.5, 0.9, 0.99, 0.999].map(ap), tri, bad, worst, fold, rim, rimBad, med: pc(rat, 0.5), p1: pc(rat, 0.01), p99: pc(rat, 0.99), rms: sn ? Math.sqrt(s2 / sn) : 0, sn };
}
const report = (name, q) => console.log(`${name}: ${q.tri} triangles; turned more than 75 degrees from the smooth normal ${q.bad} (worst ${q.worst.toFixed(0)} deg); edge length / target median ${q.med.toFixed(2)}, 1 % ${q.p1.toFixed(2)}, 99 % ${q.p99.toFixed(2)}; relief rms ${q.rms.toFixed(3)} m over ${q.sn} points; slope of the relief (angle of each triangle to the smooth surface) median ${q.ap[0].toFixed(0)}, 90 % ${q.ap[1].toFixed(0)}, 99 % ${q.ap[2].toFixed(0)}, 99.9 % ${q.ap[3].toFixed(0)} deg`);
const camOf = (x, z, up, lx, lz) => ({ x, z, y: topY(x, z) + up, dir: unit(lx - x, lz - z) });
const wantAt = (c, live = null) => tilesWanted(c.x, c.y, c.z, c.dir.x, c.dir.z, (x, z) => S.M(x, z), rockAt, live);
const dbgTiles = want => want.map(c => buildTile(E, c.i, c.j, c.tier, true)).filter(Boolean);

/* 2. the picture of the geometry at the cameras the user looks from (G3 is where the lattice teeth showed) */
const G3 = camOf(-534.67, -4434.28, 44.82, -542.07, -4426.96), C2 = camOf(-3504.46, 3208.05, 7.2, -3505.83, 3209.49), C10 = camOf(-3501.4, 3201.24, 38.34, -3508.21, 3208.42);
for (const [name, c] of [['G3', G3], ['C2', C2], ['C10', C10]]) {
 const want = wantAt(c), tiles = dbgTiles(want), q = quality(tiles);
 report(`camera ${name} (${want.length} tiles)`, q);
 ok(q.bad <= q.tri * 1e-5 && q.worst < 90 && q.fold === 0, `camera ${name}: at most 0.001 % of the triangles turned more than 75 degrees from the smooth base normal (${q.bad} of ${q.tri}, worst ${q.worst.toFixed(0)} deg: slivers at a tile border that no relief can fix), none degenerate (${q.fold})`);
 ok(q.med >= 0.5 && q.med <= 2 && q.p99 <= 2, `camera ${name}: edge lengths on the face within 0.5 to 2 times the target at the median and the 99 % (median ${q.med.toFixed(2)}, 99 % ${q.p99.toFixed(2)}; the 1 % is ${q.p1.toFixed(2)}: sheared cells)`);
 ok(q.rms > 0.04 && q.rms < 0.2, `camera ${name}: the relief rms ${q.rms.toFixed(3)} m is in 0.04 .. 0.20 m`);
 ok(q.rim > 20 && q.rimBad === 0 || q.rim <= 20, `camera ${name}: at the rim (${q.rim} points of weight 0) the push is exactly 0`);
}

/* 3. borders: a block of tiles in mixed tiers; points of a border equal bit for bit, or (the finer side) on the coarser side's polyline */
{
 const steep = near.map(({ I, J }) => ({ I, J, f: rockAt(I, J) })).sort((a, b) => b.f.smax - a.f.smax)[0], blk = new Map();
 for (let dj = 0; dj < 5; dj++) for (let di = 0; di < 5; di++) { const I = steep.I + di - 2, J = steep.J + dj - 2, tier = ((di * 7 + dj * 3) & 1); const t = buildTile(E, I, J, tier, true); if (t) blk.set(I + ':' + J, t); }
 const key3 = (x, y, z) => Math.round(x * 1e4) + ',' + Math.round(y * 1e4) + ',' + Math.round(z * 1e4);
 let pairs = 0, same = 0, snapped = 0, shared = 0, gapMax = 0;
 /* the shared border is a lattice line: all border points of both tiles with that base coordinate; a point one side lacks must lie on the other side's polyline (the points sorted along the line) */
 const line = (t, ax, val) => { const L = []; for (let v = 0; v < t.nreal; v++) if (t.peri[v] && Math.abs(t.base[v * 3 + ax] - val) < 1e-6) L.push({ s: t.base[v * 3 + 2 - ax], p: [t.pos[v * 3], t.pos[v * 3 + 1], t.pos[v * 3 + 2]] }); return L.sort((a, b) => a.s - b.s); };
 for (const [k, A] of blk) { const [I, J] = k.split(':').map(Number); for (const [Bt, ax] of [[blk.get((I + 1) + ':' + J), 0], [blk.get(I + ':' + (J + 1)), 2]]) {
  if (!Bt) continue; pairs++; if (A.tier === Bt.tier) same++;
  let val = 1e9; for (let v = 0; v < Bt.nreal; v++) if (Bt.peri[v]) val = Math.min(val, Bt.base[v * 3 + ax]);
  const LA = line(A, ax, val), LB = line(Bt, ax, val); if (process.env.GD2 && pairs === 3) { console.log("A tier", A.tier, "B tier", Bt.tier, "val", val); console.log("A", LA.map(q => q.s.toFixed(3) + ":" + q.p[1].toFixed(2)).join(" ")); console.log("B", LB.map(q => q.s.toFixed(3) + ":" + q.p[1].toFixed(2)).join(" ")); } const kb = new Set(LB.map(q => key3(...q.p)));
  for (const [P1, P2] of [[LA, LB], [LB, LA]]) for (const q of P1) { if ((P2 === LB ? kb : new Set(LA.map(r => key3(...r.p)))).has(key3(...q.p))) { if (P1 === LA) shared++; continue; }
   let i = 0; while (i < P2.length - 2 && P2[i + 1].s < q.s) i++; const u = P2[i].p, w = P2[i + 1].p; if (Math.hypot(w[0] - u[0], w[1] - u[1], w[2] - u[2]) > 0.8 || q.s < P2[i].s - 1e-6 || q.s > P2[i + 1].s + 1e-6) continue; const e = w.map((x, n) => x - u[n]), r = q.p.map((x, n) => x - u[n]), t = Math.max(0, Math.min(1, (e[0] * r[0] + e[1] * r[1] + e[2] * r[2]) / (e[0] ** 2 + e[1] ** 2 + e[2] ** 2 || 1)));
   { const dg = Math.hypot(r[0] - e[0] * t, r[1] - e[1] * t, r[2] - e[2] * t); if (dg > 0.1 && process.env.GD) console.log("gap", dg.toFixed(3), "tiers", A.tier, Bt.tier, "ax", ax, "seg len", Math.hypot(...e).toFixed(3), "t", t.toFixed(2), "q", q.p.map(v => v.toFixed(2)).join(","), "u", u.map(v => v.toFixed(2)).join(","), "w", w.map(v => v.toFixed(2)).join(",")); gapMax = Math.max(gapMax, dg); } snapped++; }
 } }
 console.log(`borders: ${pairs} neighbouring tiles (${same} of the same tier), ${shared} shared border points bit for bit, ${snapped} points of one side that the other lacks; the largest distance of such a point from the other side's polyline ${gapMax.toFixed(5)} m`);
 ok(shared > 100 && gapMax < SK * 0.5, `no T-junction gap: ${gapMax.toFixed(5)} m < half the skirt (${SK * 0.5} m)`);
}

/* 4. the tile over the chunk of 1.2 m cells under it (the chunk is what shows through a hole) */
{
 const ROOT = 10000, lv = 8; let cache = new Map(), sinkLive = null; const gC = new Map(), gOf = (i, j) => { const k = i + ':' + j; if (!gC.has(k)) gC.set(k, tileG(E, i, j)); return gC.get(k); };
 const chunkAt = (x, z) => { const s = ROOT / (1 << lv), i = Math.floor((x - (-wx - ROOT / 2)) / s), j = Math.floor((z - (-wz - ROOT / 2)) / s), key = i + ':' + j; let c = cache.get(key); if (!c) { const o = { pos: new Float32Array(NV * 3), nor: new Float32Array(NV * 3), col: new Float32Array(NV * 3), uv: new Float32Array(NV * 2) }; c = { o, x0: -wx - ROOT / 2 + i * s, z0: -wz - ROOT / 2 + j * s, s }; fillMacro(E, { x0: c.x0, z0: c.z0, size: s }, o); if (sinkLive) { const y0 = new Float32Array(NV); for (let v = 0; v < NV; v++) y0[v] = o.pos[v * 3 + 1]; chunkSink({ x0: c.x0, z0: c.z0, size: s }, o.pos, y0, -wx - ROOT / 2, -wz - ROOT / 2, NC, sinkLive, gOf); } cache.set(key, c); } return c; };
 const hAt = (c, x, z) => { const e = c.s / (NC - 1), u = (x - c.x0) / e, v = (z - c.z0) / e, i = Math.min(NC - 2, Math.max(0, u | 0)), j = Math.min(NC - 2, Math.max(0, v | 0)), fx = u - i, fz = v - j, h = (a, b) => c.o.pos[((j + b) * NC + i + a) * 3 + 1]; return fx + fz <= 1 ? h(0, 0) + (h(1, 0) - h(0, 0)) * fx + (h(0, 1) - h(0, 0)) * fz : h(1, 1) + (h(0, 1) - h(1, 1)) * (1 - fx) + (h(1, 0) - h(1, 1)) * (1 - fz); };
const measure = () => {
 let n = 0, under5 = 0, mn = 1e9, sum = 0, nF = 0, underF = 0, mnF = 1e9;
 for (const { I, J } of near.slice(0, 40)) { const t = buildTile(E, I, J, 0, true); if (!t) continue; for (let v = 0; v < t.nreal; v += 3) { if (t.g[v] < 0.5) continue; const x = t.pos[v * 3], z = t.pos[v * 3 + 2], ch = chunkAt(x, z), sx = (hAt(ch, x + 1, z) - hAt(ch, x - 1, z)) / 2, sz = (hAt(ch, x, z + 1) - hAt(ch, x, z - 1)) / 2, gap = (t.pos[v * 3 + 1] - hAt(ch, x, z)) / Math.hypot(1, sx, sz); n++; sum += gap; mn = Math.min(mn, gap); if (gap < -0.05) under5++; if (t.g[v] >= 0.999) { nF++; mnF = Math.min(mnF, gap); if (gap < -0.05) underF++; } } }
 console.log(`over the 1.2 m chunk: ${n} tile points, mean ${(sum / n).toFixed(2)} m over it, ${(100 * under5 / n).toFixed(2)} % more than 5 cm under, deepest ${mn.toFixed(2)} m`);
 return { n, under5, mn, sum, nF, underF, mnF };
 };
 const before = measure();
 console.log(`over the 1.2 m chunk, chunk as built: ${(100 * before.under5 / before.n).toFixed(2)} % of ${before.n} tile points more than 5 cm under it, deepest ${before.mn.toFixed(2)} m`);
 sinkLive = new Set(near.slice(0, 40).filter(({ I, J }) => rockAt(I, J)).map(({ I, J }) => I + ':' + J)); cache = new Map();
 const { n, under5, mn, sum, nF, underF, mnF } = measure();
 console.log(`over the 1.2 m chunk, sunk under the live tiles (chunkSink): ${n} tile points, mean ${(sum / n).toFixed(2)} m over it, ${(100 * under5 / n).toFixed(2)} % more than 5 cm under, deepest ${mn.toFixed(2)} m`);
 console.log(`  full-weight points (g >= 0.999; the chunk is sunk from GSINK on): ${nF}, ${(100 * underF / nF).toFixed(2)} % more than 5 cm under the chunk, deepest ${mnF.toFixed(2)} m; as built ${(100 * before.underF / before.nF).toFixed(2)} %, ${before.mnF.toFixed(2)} m`);
 ok(underF / nF < 0.005 && mnF > -0.2, `at full weight the tile lies over the sunk 1.2 m chunk: ${(100 * underF / nF).toFixed(2)} % of ${nF} points more than 5 cm under it (< 0.5 %), deepest ${mnF.toFixed(2)} m (> -0.2 m); as built ${(100 * before.underF / before.nF).toFixed(2)} %, ${before.mnF.toFixed(2)} m`);
 ok(under5 / n < 0.08 && mn > -0.8, `the rim (weight 0.5 to 1, the chunk stays) lies over the chunk except in concave creases: ${(100 * under5 / n).toFixed(2)} % of all points over 5 cm under (< 8 %), deepest ${mn.toFixed(2)} m (> -0.8 m)`);
 /* the selection: 1.2 m chunks (size < 40) under every wanted tile (the tile's 8 m square), and the chunk count: with the tile rule against 1.2 m chunks everywhere (before) */
 let worst = 0, pts = 0;
 const camsS = [['C 2 m', camOf(CX, CZ, 2, CX - 880, CZ + 960)], ['C 40 m', camOf(CX, CZ, 40, CX - 880, CZ + 960)], ['C2', C2], ['C10', C10], ['G3', G3], ['T', camOf(2420, 3120, 8, 1700, 2960)], ['P', camOf(1500, -900, 8, 0, 0)], ['K', camOf(0, 0, 60, -67, -2275)], ['G3 old', camOf(-520, -4900, 150, -540, -4400)]];
 for (const [name, c] of camsS) {
  const gy = S.M(c.x, c.z), want = wantAt(c), sel = selectChunks(-wx, -wz, c.x, c.y, c.z, 300, gy, tileWant(want)), all = selectChunks(-wx, -wz, c.x, c.y, c.z, 300, gy, () => true), none = selectChunks(-wx, -wz, c.x, c.y, c.z, 300, gy);
  let bad = 0; for (const t of want) for (let k = 0; k < 64; k++) { const px = (t.i + ((k & 7) + 0.5) / 8) * TILE, pz = (t.j + ((k >> 3) + 0.5) / 8) * TILE, ch = sel.find(q => px >= q.x0 && px < q.x0 + q.size && pz >= q.z0 && pz < q.z0 + q.size); pts++; if (!ch || ch.size > 40) bad++; }
  worst += bad; console.log(`camera ${name}: ${want.length} tiles wanted; chunks ${sel.length} (1.2 m chunks everywhere within 84 m: ${all.length}; without the tile rule: ${none.length}); points under tiles without a 1.2 m chunk ${bad}`);
  ok(sel.length >= none.length && (want.length || sel.length === none.length), `camera ${name}: the chunk count is at least the old ranges' and, without tiles, equal to it (${sel.length} against ${none.length})`);
  ok(JSON.stringify(sel.map(q => q.k)) === JSON.stringify(selectChunks(-wx, -wz, c.x, c.y, c.z, 300, gy, tileWant(wantAt(c))).map(q => q.k)), `camera ${name}: the selection is deterministic`);
 }
 ok(worst === 0, `a tile always lies on 1.2 m chunks: ${worst} of ${pts} points under the wanted tiles of ${camsS.length} cameras on a bigger chunk`);
}

/* 5. the cap, the counts at rest, a walk, the same bits after other tiles */
{
 const settle = (book, cam) => { const live = new Set(book.live.keys()); book.retarget(wantAt(cam, live)); let t, guard = 0; while ((t = book.next()) && guard++ < 4000) { book.send(t); const r = nt(t); book.add({ i: t.i, j: t.j, tier: t.tier, nt: r ? r.nt : 0 }); if (book.tris() > CAP) return false; } return book.tris() <= CAP; };
 const cams = [['C', camOf(CX, CZ, 40, CX - 880, CZ + 960)], ['C2', C2], ['C10', C10], ['G3', G3], ['G3 old', camOf(-520, -4900, 150, -540, -4400)], ['P', camOf(1500, -900, 8, 0, 0)], ['T', camOf(2420, 3120, 8, 1700, 2960)], ['K', camOf(0, 0, 60, -67, -2275)]];
 for (const [name, c] of cams) {
  const want = wantAt(c); let real = 0, est = 0; for (const w of want) { const r = nt(w); real += r ? r.nt : 0; est += w.est; }
  const book = makeTileBook(); settle(book, c); const by = [0, 0]; for (const k of book.live.keys()) by[+k.slice(-1)]++;
  console.log(`camera ${name}: wants ${want.length} tiles (${real} triangles built, estimate ${est}); at rest ${book.live.size} fit (${by[0]} fine, ${by[1]} coarse), ${book.tris()} triangles, ${want.length ? (100 * book.live.size / want.length).toFixed(0) : 100} % of the wanted`);
  ok(book.tris() <= CAP && Math.abs(real - est) <= 0.02 * Math.max(1, real) + 8 * want.length * 0, `camera ${name}: at rest within the ${CAP} cap`);
 }
 { const c0 = cams[0][1], book = makeTileBook(); let capOk = true, maxT = 0;
  for (let s = 0; s <= 30; s++) { const x = c0.x + c0.dir.x * s * 8, z = c0.z + c0.dir.z * s * 8, cam = { x, z, y: topY(x, z) + 40, dir: c0.dir }; if (!settle(book, cam)) capOk = false; maxT = Math.max(maxT, book.tris()); }
  ok(capOk && maxT <= CAP, `camera C: the ${CAP} triangle cap holds at every step of a 31-step walk (most ${maxT})`); }
 const keys = [...built.keys()].filter(k => built.get(k)), pick = [keys[3], keys[keys.length >> 1], keys[keys.length - 5]];
 let diff = 0; for (const k of pick) { const [i, j, t] = k.split(':').map(Number); if (!sameT(built.get(k), buildTile(E, i, j, t))) diff++; }
 ok(diff === 0, `a tile built after hundreds of others equals the one built first (${pick.length} tiles bit for bit)`);
}

/* 5b. the meshes (rockTileMesh.js, with a worker that answers at once): a new tile grows out of the ground, a change of detail takes over at full height, and nothing is kept of tiles that are gone */
{
 const { updateRockTiles, rockTileStats, rockLive } = await import('../../src/macro/rockTileMesh.js'), THREE = await import('three/webgpu');
 const root = new THREE.Group(), L = [], w = { n: 0, addEventListener: (k, f) => L.push(f), postMessage(m) { this.n--; const r = buildTile(E, m.tile.i, m.tile.j, m.tile.tier); L.forEach(f => f({ data: { tile: 1, tg: m.tg, t: m.tile, ms: 0, r } })); } };
 const cam = new THREE.PerspectiveCamera(), wait = ms => new Promise(r => setTimeout(r, ms)), pick = { x: -0.676, z: 0.737 };
 const go = (x, z) => { const y = topY(x, z) + 5; cam.position.set(x, y, z); cam.lookAt(x + pick.x, y, z + pick.z); cam.updateMatrixWorld(); }, step = () => updateRockTiles(cam, { root, mat: null, workers: [w], ver: 1, env: E });
 const tiles = () => new Map(root.children.map(m => { const b = m.geometry.boundingSphere.center; return [Math.floor(b.x / TILE) + ':' + Math.floor(b.z / TILE), m]; }));
 let seen = new Map(), fresh = 0, freshLow = 0, swap = 0, swapLow = 0, most = 0;
 const look = () => { const now = tiles(); for (const [k, m] of now) { const o = seen.get(k); if (o === m) continue; if (!o) { fresh++; if (m.userData.grow) freshLow++; } else { swap++; if (m.userData.grow && !o.userData.grow) swapLow++; } } seen = now; };
 const near0 = near.map(({ I, J }) => ({ x: (I + 0.5) * TILE, z: (J + 0.5) * TILE })), t0 = near0[0];
 for (const back of [45, 20, 6, 20, 45, 200]) {
  go(t0.x - pick.x * back, t0.z - pick.z * back);
  for (let n = 0; n < 400; n++) { step(); look(); const s = rockTileStats(); if (!s.inflight && n > 60) break; }
  await wait(750); step(); look();
  const s = rockTileStats(), gl = rockLive(); for (const k of seen.keys()) gl.gOf(...k.split(':').map(Number)); most = Math.max(most, rockTileStats().cached - s.tiles);
 }
 ok(fresh > 0 && freshLow === fresh, `a new tile grows out of the ground (${freshLow} of ${fresh})`);
 ok(swap > 0 && swapLow === 0, `a tile that changes its detail does not fall back to the ground and grow again (${swapLow} of ${swap} changes)`);
 ok(most <= 0, `the cache of rock weights holds no tile that is gone (${most} more than on screen)`);
}

/* 6. the chunk worker builds the same bits */
{
 const posted = [];
 globalThis.self = { postMessage: m => posted.push(m) };
 await import('../../src/macro/chunkWorker.js');
 self.onmessage({ data: structuredClone({ grid: plain(g), world, lyr: lyrIn, expo }) });
 self.onmessage({ data: { photo: PHOTO.buffer.slice(PHOTO.byteOffset, PHOTO.byteOffset + PHOTO.length) } }); /* the photo's message, as chunks.js sends it */
 let eq = 0, tot = 0;
 for (const { I, J } of near.slice(0, 12)) for (const tier of [0, 1]) {
  posted.length = 0; self.onmessage({ data: { tile: { i: I, j: J, tier }, tg: 7 } });
  const r = posted[0].r, m = buildTile(E, I, J, tier); tot++; if (r && m ? sameT(r, m) : r === m) eq++;
  if (posted[0].gen !== -1 || posted[0].tg !== 7) ok(false, 'the reply carries gen -1 and the job tag');
 }
 ok(eq === tot, `the worker's tiles equal the main thread's bit for bit (${eq} of ${tot})`);
}
console.log(fails.length ? fails.length + ' failures' : 'macro rocktiles ok');
process.exit(fails.length ? 1 : 0);
