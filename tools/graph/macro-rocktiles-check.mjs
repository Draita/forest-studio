/* node tools/graph/macro-rocktiles-check.mjs : the rock tiles (src/macro/rockTiles.js, rockTileMesh.js). Around camera C (scene (-3500, 3200)) and the opening spot K (0, 0):
   - no cracks: tile borders of equal resolution are bit for bit the same vertices; a coarser border is a subset of the finer one and the extra points of the finer lie within the skirt depth of the coarse edge;
   - the rim: every vertex with rim weight 0 is not pushed at all (offset exactly 0), the push grows without a step (largest push change per metre along an edge), and the pop when a tile appears is measured against the chunk
     mesh under it (1.2, 2.4, 4.9 m cells): how much of the tile lies under the chunk;
   - no folded triangle (a cell triangle turned against its vertex normals), none degenerate;
   - the triangle cap (400 000) holds along a camera walk, with the counts of tiles and triangles at rest at C and K;
   - the worker (chunkWorker.js through its onmessage on a structured clone, as a real one gets it) builds the same bits as the main thread; a tile is the same after other tiles were built (no dependence on the camera path);
   - build time per tile (median, 90 %, worst) for both tiers. */
import { macroGrid, plain, N, HALF, CELL } from '../../src/macro/height.js';
import { sampler, pickWindow } from '../../src/macro/sample.js';
import { buildChunk, selectChunks, NV, NC } from '../../src/macro/chunkgrid.js';
import { fillMacro } from '../../src/macro/chunkFill.js';
import { TILE, TIERS, CAP, SK, LIFT, tileInfo, buildTile, tilesWanted, makeTileBook, tileKey } from '../../src/macro/rockTiles.js';
const fails = [], ok = (c, m) => { console.log((c ? 'ok   ' : 'FAIL ') + m); if (!c) fails.push(m); };
const seed = 1, g = macroGrid({ seed, size: 10000, mtnH: 1500, mtnScale: 1, erosion: 0.6 }), pw = pickWindow(g), L0 = sampler(g, pw).alt(0, 0), wx = pw.wx, wz = pw.wz;
const S = sampler(g, { wx, wz, L0 }), world = { wx, wz, L0 };
const expo = new Float32Array(N * N); for (let i = 0; i < expo.length; i++) expo[i] = 0.5 + 0.5 * Math.sin(i * 0.37) * Math.cos(i * 0.011);
const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);
const bilG = (a, x, z) => { const u = clamp((x + HALF) / CELL, 0, N - 1.001), v = clamp((z + HALF) / CELL, 0, N - 1.001), i = u | 0, j = v | 0, fx = u - i, fz = v - j, c = j * N + i; return (a[c] * (1 - fx) + a[c + 1] * fx) * (1 - fz) + (a[c + N] * (1 - fx) + a[c + N + 1] * fx) * fz; };
const lyrIn = { treeline: 1000, snowline: 1150, cover: 0.6 };
const E = { S, grid: g, world, lyr: { ...lyrIn, L0, expo: (x, z) => bilG(expo, x + wx, z + wz), scree: S.scree } };
const same = (a, b) => a.length === b.length && a.every((v, i) => Object.is(v, b[i]));
const sameT = (a, b) => ['pos', 'nor', 'col', 'uv', 'idx'].every(k => same(a[k], b[k])) && a.nt === b.nt && a.nv === b.nv && a.n === b.n;
const CX = -3500, CZ = 3200;
/* the rock tiles within 100 m of C, steepest cluster first */
const near = [];
for (let j = -13; j <= 13; j++) for (let i = -13; i <= 13; i++) { const I = Math.floor(CX / TILE) + i, J = Math.floor(CZ / TILE) + j, f = tileInfo(E, I, J); if (f) near.push({ I, J, f }); }
console.log(`${near.length} rock tiles of ${27 * 27} within 108 m of C; n (tier 0) from ${Math.min(...near.map(t => t.f.n[0]))} to ${Math.max(...near.map(t => t.f.n[0]))}`);
ok(near.length > 100, 'camera C has rock around it');

/* 1. build time */
for (const tier of [0, 1]) {
 const ms = []; let tris = 0;
 for (const { I, J } of near) { const t0 = performance.now(), r = buildTile(E, I, J, tier); ms.push(performance.now() - t0); tris += r ? r.nt : 0; }
 ms.sort((a, b) => a - b);
 const med = ms[ms.length >> 1];
 console.log(`tier ${tier} (${TIERS[tier].h} m along the face): ${ms.length} tiles, ${(tris / ms.length) | 0} triangles each; build ms: median ${med.toFixed(1)}, 90% ${ms[Math.floor(ms.length * 0.9)].toFixed(1)}, worst ${ms[ms.length - 1].toFixed(1)}`);
 ok(med < 15, `tier ${tier}: median build time ${med.toFixed(1)} ms < 15`);
}

/* 2. a block of 6 x 6 tiles around the steepest rock, mixed tiers */
near.sort((a, b) => b.f.smax - a.f.smax);
const I0 = near[0].I - 3, J0 = near[0].J - 3, blk = new Map();
for (let j = 0; j < 6; j++) for (let i = 0; i < 6; i++) { const I = I0 + i, J = J0 + j, t = buildTile(E, I, J, (i + j) % 3 === 0 ? 1 : 0, true); if (t) blk.set(I + ':' + J, t); }
console.log(`block of 6 x 6 tiles at ${I0 * TILE}, ${J0 * TILE}: ${blk.size} drawn, n:`, [...blk.values()].map(t => t.n).join(' '));
{
 let pairs = 0, exact = 0, subset = 0, bad = 0, gapMax = 0, eqBad = 0;
 const P = (t, v) => [t.pos[v * 3], t.pos[v * 3 + 1], t.pos[v * 3 + 2]];
 const segD = (p, a, b) => { const ab = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], ap = [p[0] - a[0], p[1] - a[1], p[2] - a[2]], u = Math.max(0, Math.min(1, (ab[0] * ap[0] + ab[1] * ap[1] + ab[2] * ap[2]) / (ab[0] ** 2 + ab[1] ** 2 + ab[2] ** 2 || 1))); return Math.hypot(p[0] - a[0] - ab[0] * u, p[1] - a[1] - ab[1] * u, p[2] - a[2] - ab[2] * u); };
 const join = (A, sa, B, sb) => {
  pairs++;
  const fine = A.n >= B.n ? [A, sa] : [B, sb], coarse = A.n >= B.n ? [B, sb] : [A, sa], r = fine[0].n / coarse[0].n;
  let eq = true;
  for (let q = 0; q <= coarse[0].n; q++) {
   const vf = fine[0].bd[fine[1]][q * r], vc = coarse[0].bd[coarse[1]][q];
   if (vf < 0 || vc < 0) continue;
   if (!same(P(fine[0], vf), P(coarse[0], vc))) { bad++; eq = false; }
   if (q < coarse[0].n) { const c1 = coarse[0].bd[coarse[1]][q + 1];
    for (let m = 1; m < r && c1 >= 0; m++) { const v = fine[0].bd[fine[1]][q * r + m]; if (v < 0) continue; gapMax = Math.max(gapMax, segD(P(fine[0], v), P(coarse[0], vc), P(coarse[0], c1))); } }
  }
  if (r === 1) (eq ? exact++ : eqBad++); else subset++;
 };
 for (let j = 0; j < 6; j++) for (let i = 0; i < 6; i++) {
  const A = blk.get(I0 + i + ':' + (J0 + j)), Bx = blk.get(I0 + i + 1 + ':' + (J0 + j)), By = blk.get(I0 + i + ':' + (J0 + j + 1));
  if (A && Bx) join(A, 3, Bx, 2);
  if (A && By) join(A, 1, By, 0);
 }
 console.log(`borders: ${pairs} tile pairs, ${exact} of equal resolution (identical), ${subset} of unequal (coarse subset of fine); largest gap between a fine point and the coarse edge ${gapMax.toFixed(3)} m (skirt ${SK} m)`);
 ok(pairs > 20 && bad === 0 && eqBad === 0, `no crack at tile borders: shared vertices are bit for bit the same (${bad} differ)`);
 ok(gapMax < SK * 0.5, `the T-junction gap (${gapMax.toFixed(3)} m) is under half the skirt`);
}

/* 3. rim: pushes, folds. The block, plus up to 60 tiles from the whole area that have a rim in them (cells with weight 0 at the edge of the rock) */
{
 const rimTiles = [...blk.values()];
 for (const { I, J } of near) { if (rimTiles.length > 100) break; const t = buildTile(E, I, J, 0, true); if (t && t.g.some((v, i) => i < t.nreal && v === 0)) rimTiles.push(t); }
 console.log(`${rimTiles.length - blk.size} extra tiles with a rim`);
 let liftGrad = 0, rimGrad = 0, offBad = 0, offMax = 0, offSum = 0, offN = 0, gradMax = 0, folds = 0, degen = 0, tris = 0, rimV = 0, edgesN = 0;
 for (const t of rimTiles) {
  for (let v = 0; v < t.nreal; v++) { if (t.g[v] === 0) { rimV++; if (t.off[v] !== 0) offBad++; } else { offMax = Math.max(offMax, t.off[v]); offSum += t.off[v]; offN++; } }
  const V = i => [t.pos[i * 3], t.pos[i * 3 + 1], t.pos[i * 3 + 2]], N3 = i => [t.nor[i * 3], t.nor[i * 3 + 1], t.nor[i * 3 + 2]];
  for (let k = 0; k < t.ncell * 6; k += 3) {
   const [a, b, c] = [t.idx[k], t.idx[k + 1], t.idx[k + 2]], A = V(a), B = V(b), C = V(c), u = B.map((x, i) => x - A[i]), w = C.map((x, i) => x - A[i]);
   const n = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]], L = Math.hypot(...n);
   tris++;
   if (L < 1e-9) { degen++; continue; }
   const Bs = i => [t.base[i * 3], t.base[i * 3 + 1], t.base[i * 3 + 2]], A0 = Bs(a), u0 = Bs(b).map((x, i) => x - A0[i]), w0 = Bs(c).map((x, i) => x - A0[i]), n0 = [u0[1] * w0[2] - u0[2] * w0[1], u0[2] * w0[0] - u0[0] * w0[2], u0[0] * w0[1] - u0[1] * w0[0]];
   if (n[0] * n0[0] + n[1] * n0[1] + n[2] * n0[2] < 0) { folds++; if (process.env.FD) { const bb = [A, B, C].map(P => { const fx = ((P[0] % 8) + 8) % 8, fz = ((P[2] % 8) + 8) % 8; return Math.min(fx, 8 - fx, fz, 8 - fz); }); console.log("fold", t.i, t.j, "n", t.n, "dB", bb.map(v => v.toFixed(2)).join(" "), "off", [a, b, c].map(v => t.off[v].toFixed(2)).join(" "), "cos", ((n[0] * n0[0] + n[1] * n0[1] + n[2] * n0[2]) / L / Math.hypot(...n0)).toFixed(2)); } } /* turned over against the same triangle before the push: folded */
   for (const [p, q] of [[a, b], [b, c], [c, a]]) { const l = Math.hypot(...[0, 1, 2].map(i => t.base[p * 3 + i] - t.base[q * 3 + i])); /* along the undisplaced surface */ if (l > 1e-4) { const gd = Math.abs(t.off[p] - t.off[q]) / l; gradMax = Math.max(gradMax, gd); if (Math.min(t.g[p], t.g[q]) < 0.5) rimGrad = Math.max(rimGrad, gd); liftGrad = Math.max(liftGrad, LIFT * Math.abs(t.g[p] - t.g[q]) / l); edgesN++; } }
  }
 }
 console.log(`push: ${offN} drawn vertices with weight > 0, mean ${(offSum / offN).toFixed(3)} m, max ${offMax.toFixed(3)} m; ${rimV} vertices at the rim (weight 0); largest push change per metre of the undisplaced surface along a cell edge ${gradMax.toFixed(2)} (${edgesN} edges)`);
 ok(rimV > 50 && offBad === 0, `at the rim (${rimV} vertices of weight 0) the push is exactly 0: the tile is the base surface there`);
 ok(degen === 0 && folds === 0, `no folded or degenerate cell triangle (${tris} checked, ${folds} folded, ${degen} degenerate)`);
 console.log(`largest push change per metre of surface: anywhere ${gradMax.toFixed(2)} (the relax takes the relief of a vertex away where it would fold), within the rim zone (weight < 0.5) ${rimGrad.toFixed(2)}`);
 console.log(`the rim ramp alone (0.3 m x the weight): at most ${liftGrad.toFixed(2)} m per m of surface`);
 ok(liftGrad < 0.15 && rimGrad < 1.5, `the push meets the terrain without a step: the ramp climbs at most ${liftGrad.toFixed(2)} m per m (a 5 degree ramp), with the relief ${rimGrad.toFixed(2)} where the weight is under 0.5`);
}
/* 4. the chunk under a tile: the tile is pushed outward only, so it should lie over the chunk mesh; measured along the tile's normal against the chunk of 1.2, 2.4 and 4.9 m cells (the three that can be under it) */
{
 const ROOT = 10000, cache = new Map();
 const chunkAt = (lv, x, z) => {
  const s = ROOT / (1 << lv), i = Math.floor((x - (-wx - ROOT / 2)) / s), j = Math.floor((z - (-wz - ROOT / 2)) / s), key = lv + ':' + i + ':' + j;
  let c = cache.get(key);
  if (!c) { const o = { pos: new Float32Array(NV * 3), nor: new Float32Array(NV * 3), col: new Float32Array(NV * 3), uv: new Float32Array(NV * 2) }; c = { o, x0: -wx - ROOT / 2 + i * s, z0: -wz - ROOT / 2 + j * s, s }; fillMacro(E, { x0: c.x0, z0: c.z0, size: s }, o); cache.set(key, c); }
  return c;
 };
 const hAt = (c, x, z) => { const e = c.s / (NC - 1), u = (x - c.x0) / e, v = (z - c.z0) / e, i = Math.min(NC - 2, Math.max(0, u | 0)), j = Math.min(NC - 2, Math.max(0, v | 0)), fx = u - i, fz = v - j, h = (a, b) => c.o.pos[((j + b) * NC + i + a) * 3 + 1];
  return fx + fz <= 1 ? h(0, 0) + (h(1, 0) - h(0, 0)) * fx + (h(0, 1) - h(0, 0)) * fz : h(1, 1) + (h(0, 1) - h(1, 1)) * (1 - fx) + (h(1, 0) - h(1, 1)) * (1 - fz); };
 const res = {};
 for (const lv of [8, 7, 6]) {
  let n = 0, under = 0, under5 = 0, sum = 0, mn = 1e9;
  for (const t of blk.values()) for (let v = 0; v < t.nreal; v += 3) {
   if (t.g[v] < 0.5) continue;
   const x = t.pos[v * 3], z = t.pos[v * 3 + 2], ch = chunkAt(lv, x, z), h0 = hAt(ch, x, z), sx = (hAt(ch, x + 1, z) - hAt(ch, x - 1, z)) / 2, sz = (hAt(ch, x, z + 1) - hAt(ch, x, z - 1)) / 2, gap = (t.pos[v * 3 + 1] - h0) / Math.hypot(1, sx, sz); /* distance of the tile over the chunk surface along the chunk's normal */
   n++; sum += gap; mn = Math.min(mn, gap); if (gap < 0) under++; if (gap < -0.05) under5++;
  }
  res[lv] = { n, under, under5, mean: sum / n, mn };
  console.log(`under a chunk of ${(ROOT / (1 << lv) / 32).toFixed(2)} m cells: ${n} tile vertices, mean ${(sum / n).toFixed(2)} m over the chunk (along the normal), ${(100 * under / n).toFixed(1)} % under it, ${(100 * under5 / n).toFixed(1)} % more than 5 cm under, deepest ${mn.toFixed(2)} m`);
 }
 globalThis.__poke = res;
}

/* 5. the cap along a walk, the counts at rest, and the same tile whatever came before */
{
 const info = new Map(), built = new Map();
 const rockAt = (i, j) => { const k = i + ':' + j; let v = info.get(k); if (v === undefined) info.set(k, v = tileInfo(E, i, j)); return v; };
 const nt = t => { const k = t.key; let r = built.get(k); if (!r) built.set(k, r = buildTile(E, t.i, t.j, t.tier)); return r; };
 const settle = (book, cam, dir) => {
  const live = new Set(book.live.keys()), w = tilesWanted(cam.x, cam.y, cam.z, dir.x, dir.z, (x, z) => S.M(x, z), rockAt, live);
  book.retarget(w);
  let t, guard = 0; while ((t = book.next()) && guard++ < 4000) { book.send(t); const r = nt(t); book.add({ i: t.i, j: t.j, tier: t.tier, nt: r ? r.nt : 0 }); if (book.tris() > CAP) return false; }
  return book.tris() <= CAP;
 };
 const stats = book => { const by = [0, 0]; for (const k of book.live.keys()) by[+k.slice(-1)]++; return by; };
 const unit = (a, b) => { const l = Math.hypot(a, b); return { x: a / l, z: b / l }; };
 const foldsOf = t => { let fo = 0, dg = 0, rimBad = 0; const V = (A, i) => [A[i * 3], A[i * 3 + 1], A[i * 3 + 2]];
  for (let v = 0; v < t.nreal; v++) if (t.g[v] === 0 && t.off[v] !== 0) rimBad++;
  for (let k = 0; k < t.ncell * 6; k += 3) { const [p, q, r] = [t.idx[k], t.idx[k + 1], t.idx[k + 2]], A = V(t.pos, p), u = V(t.pos, q).map((x, i) => x - A[i]), w = V(t.pos, r).map((x, i) => x - A[i]), n = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]];
   if (Math.hypot(...n) < 1e-9) { dg++; continue; } const A0 = V(t.base, p), u0 = V(t.base, q).map((x, i) => x - A0[i]), w0 = V(t.base, r).map((x, i) => x - A0[i]), n0 = [u0[1] * w0[2] - u0[2] * w0[1], u0[2] * w0[0] - u0[0] * w0[2], u0[0] * w0[1] - u0[1] * w0[0]]; if (n[0] * n0[0] + n[1] * n0[1] + n[2] * n0[2] < 0) fo++; }
  return [fo, dg, rimBad]; };
 const cams = [['C', CX, CZ, 40, -880, 960], ['G3', -520, -4900, 150, -20, 500], ['P', 1500, -900, 8, -1500, 900], ['T', 2420, 3120, 8, -720, -160], ['G3 wall', -540, -4450, 20, -20, 500], ['K', 0, 0, 60, -67, -2275]];
 for (const [name, x, z, up, dx, dz] of cams) {
  const dir = unit(dx, dz), y0 = S.M(x, z), cam = { x, y: y0 + up, z };
  /* at rest: a fresh book, everything the selection wants is built (real triangle counts) and as much as the cap allows is let in */
  const want = tilesWanted(cam.x, cam.y, cam.z, dir.x, dir.z, (a, b) => S.M(a, b), rockAt, null);
  let real = 0, wantEst = 0, fo = 0, dg = 0, rb = 0; for (const c of want) { const r = nt(c); real += r ? r.nt : 0; wantEst += c.est; }
  for (const c of want.slice(0, 40)) { const t = buildTile(E, c.i, c.j, c.tier, true); if (t) { const q = foldsOf(t); fo += q[0]; dg += q[1]; rb += q[2]; } }
  const book = makeTileBook(); settle(book, cam, dir);
  const by = stats(book), oldWant = tilesWanted(cam.x, cam.y, cam.z, 0, 0, (a, b) => S.M(a, b), rockAt, null).length;
  console.log(`camera ${name} (${x}, ${z}, ${up} m up, looking (${dx}, ${dz})): wants ${want.length} tiles (${real} triangles built, estimate ${wantEst}); at rest ${book.live.size} fit (${by[0]} fine, ${by[1]} coarse), ${book.tris()} triangles, ${want.length ? (100 * book.live.size / want.length).toFixed(0) : 100} % of the wanted`);
  ok(book.tris() <= CAP, `camera ${name}: at rest within the ${CAP} cap`);
  ok(fo === 0 && dg === 0 && rb === 0, `camera ${name}: the first ${Math.min(40, want.length)} wanted tiles have no fold, no degenerate triangle, push exactly 0 at the rim (${fo}, ${dg}, ${rb})`);
 }
 { /* the walk from C along the view direction: the cap at every step */
  const [name, x, z, up, dx, dz] = cams[0], book = makeTileBook(), dir = unit(dx, dz); let capOk = true, maxT = 0;
  for (let s = 0; s <= 30; s++) { const cam = { x: x + dir.x * s * 8, y: S.M(x + dir.x * s * 8, z + dir.z * s * 8) + up, z: z + dir.z * s * 8 }; if (!settle(book, cam, dir)) capOk = false; maxT = Math.max(maxT, book.tris()); }
  ok(capOk && maxT <= CAP, `camera C: the ${CAP} triangle cap holds at every step of a 31-step walk (most ${maxT})`);
 }
 /* the same tile after other tiles were built, built twice */
 const keys = [...built.keys()].filter(k => built.get(k)).slice(0, 400), pick = [keys[3], keys[len(keys) >> 1], keys[keys.length - 5]];
 function len(a) { return a.length; }
 let diff = 0;
 for (const k of pick) { const [i, j, t] = k.split(':').map(Number), a = built.get(k), b = buildTile(E, i, j, t); if (!sameT(a, b)) diff++; }
 ok(diff === 0, `a tile built after hundreds of others (a walk of 31 steps and back) equals the one built first: ${pick.length} tiles bit for bit`);
}

/* 6. the chunk worker builds the same bits */
{
 const posted = [];
 globalThis.self = { postMessage: m => posted.push(m) };
 await import('../../src/macro/chunkWorker.js');
 self.onmessage({ data: structuredClone({ grid: plain(g), world, lyr: lyrIn, expo }) });
 let eq = 0, tot = 0;
 for (const { I, J } of near.slice(0, 12)) for (const tier of [0, 1]) {
  posted.length = 0; self.onmessage({ data: { tile: { i: I, j: J, tier }, tg: 7 } });
  const r = posted[0].r, m = buildTile(E, I, J, tier);
  tot++; if (r && m ? sameT(r, m) : r === m) eq++;
  if (posted[0].gen !== -1 || posted[0].tg !== 7) ok(false, 'the reply carries gen -1 (chunks.js skips it) and the job tag');
 }
 ok(eq === tot, `the worker's tiles equal the main thread's bit for bit (${eq} of ${tot})`);
}


/* 7. what makes the chunk under a tile the 1.2 m one: chunkgrid.js selectChunks splits down to the 39 m chunks (level 8) within 1.1 x 78 m of the camera, so every tile point within 84 m (tile range 80 m + the hysteresis 4) lies over one */
{
 let worst = 0, leaves = 0;
 for (const [x, z, up] of [[CX, CZ, 2], [CX, CZ, 10], [CX, CZ, 40], [CX + 300, CZ - 200, 10], [0, 0, 60]]) {
  const gy = S.M(x, z), sel = selectChunks(-wx, -wz, x, gy + up, z, 300, gy), y = gy + up;
  leaves = Math.max(leaves, sel.filter(c => c.size < 40).length);
  for (let k = 0; k < 3000; k++) { const a = k * 2.399, r = Math.sqrt(84 * 84 - up * up) * Math.sqrt((k % 997) / 997), px = x + r * Math.cos(a), pz = z + r * Math.sin(a), c = sel.find(c => px >= c.x0 && px < c.x0 + c.size && pz >= c.z0 && pz < c.z0 + c.size); if (!c || c.size > 40) worst++; }
 }
 ok(worst === 0, `the selection has a 1.2 m chunk under every point within 84 m (3D, as the tiles reckon) of the camera (${worst} points without; up to ${leaves} chunks of 39 m)`);
}
{ const r = globalThis.__poke[8]; ok(r.under5 / r.n < 0.01, `the tile lies over the 1.2 m chunk: ${(100 * r.under5 / r.n).toFixed(2)} % of its vertices are more than 5 cm under it (deepest ${r.mn.toFixed(2)} m)`); }

console.log(fails.length ? fails.length + ' failures' : 'macro rocktiles ok');
process.exit(fails.length ? 1 : 0);
