/* Rock tiles (step 3 of the rock plan): within about 80 m of the camera, steep rock gets its own fine mesh, points spaced ALONG THE FACE (0.25 m up to 25 m, 0.5 m up to 80 m), pushed out along the smooth surface normal by
   the measured height of the cliff scan the ground material shows (rockPhoto.js: triplanar at 14 m, the same planes as the shader). Pure (no three.js, no DOM): the chunk workers, the main thread, node checks and later the path tracer all call buildTile and get the same bits.

   Tiles sit on a fixed world grid of 8 m squares: a tile (i, j, tier) is a pure function of its key, whatever the camera did before (the camera only chooses which keys are wanted: tilesWanted).
   Surface: the one the near chunks draw (lakeSurf / bankLimit(S.top at 1.2 m cells)), sampled at the tile's own spacing. A cell is a quad of an n x n grid (n a power of two, 8..128: the spacing along the face is
   8 m * sqrt(1 + slope^2) / n at the rms rock slope of the tile, so tile borders share vertices: a coarser border is a subset of a finer one).
   Rim: g (0..1, from the slope exactly as rockH: .7 to 1.05, away from water, beyond the 520 m window edge) scales the push; cells with g = 0 at every corner are not drawn. At the rim the tile is exactly the base surface.
   Terrain below: the tile is pushed OUTWARD ONLY: offset = g * (LIFT + max(relief, FLOOR)) >= g * (LIFT + FLOOR) > 0, so it lies over the chunk mesh (which is the same surface sampled at 1.2 to 4.9 m) and the chunk never shows
   through a crack; a skirt of SK m (into the rock) closes every open edge: tile borders where a finer neighbour has extra points, and the rim.
   Normals come from the displaced positions at full resolution (cross product of the neighbours, a ring of margin vertices makes border normals the same on both sides). */
import { sstep } from '../lib/util.js';
import { photoRel, planeW, levelFor } from './rockPhoto.js';
import { lakeSurf, bankLimit } from './lakeSurf.js';
import { layerCol, layerN, strataW } from './field.js';

export const TILE = 8, TIERS = [{ h: 0.25, r: 25 }, { h: 0.5, r: 80 }], CAP = 400000, HYST = 4;
export const LIFT = 0.3, FLOOR = -0.3, SK = 0.35;
const GMAX = 1.6, DL = 0.05, CELL_H = 1.2, WIN0 = 520, WIN1 = 600, NS = 0.5, GS = 2, CS = 1;
const key = (i, j, t) => i + ':' + j + ':' + t;
export const tileKey = key;
/* the push, never under FLOOR (soft: no flat bottoms) */
const floorR = r => (r > FLOOR + 0.1 ? r : FLOOR + 0.1 * Math.exp((r - FLOOR - 0.1) / 0.1));

/* the surface the near chunks draw (chunkFill.js Mice), at 1.2 m cells */
const surfOf = E => (x, z) => { const m = E.S.M(x, z), ls = lakeSurf(E, x, z, m); return ls !== m ? ls : bankLimit(E, x, z, m, E.S.top(x, z, CELL_H)); };

/* the 2 m nodes of a tile (index a = 0..8 at X0 + (a - 2) * 2): the rock weight g (slope as S.top, away from water), the convexity, the slope of the rock (rms, weighted by g: one cliff node must not make the whole tile fine) */
function gNodes(E, X0, Z0) {
  const { S } = E, W = 9, g = new Float64Array(W * W), cv = new Float64Array(W * W);
  let sw = 0, s2 = 0, mx = 0, mz = 0;
  for (let b = 0; b < W; b++) for (let a = 0; a < W; a++) {
    const x = X0 + (a - 2) * GS, z = Z0 + (b - 2) * GS, m = S.M(x, z), e = 4, xp = S.M(x + e, z), xm = S.M(x - e, z), zp = S.M(x, z + e), zm = S.M(x, z - e);
    const sl = Math.hypot(xp - xm, zp - zm) / (2 * e), lap = (xp + xm + zp + zm - 4 * m) / 16, d = Math.max(Math.abs(x), Math.abs(z));
    const k = b * W + a;
    g[k] = d > WIN0 - 40 && d < 5100 ? sstep(0.7, 1.05, sl) * sstep(10, 40, S.water(x, z)) : 0;
    cv[k] = sstep(0.004, 0.05, -lap);
    if (g[k] > 0.02) { sw += g[k]; s2 += g[k] * sl * sl; mx -= g[k] * (xp - xm) / (2 * e); mz -= g[k] * (zp - zm) / (2 * e); }
  }
  /* the rim weight is blurred over 3 x 3 nodes (6 m): the push fades in over several metres, not over the 1 m the slope takes to cross 0.7 .. 1.05 */
  const gb = new Float64Array(W * W);
  for (let b = 1; b < W - 1; b++) for (let a = 1; a < W - 1; a++) { let t = 0; for (let q = -1; q <= 1; q++) for (let p = -1; p <= 1; p++) t += g[(b + q) * W + a + p]; gb[b * W + a] = t / 9; }
  /* nrm: the mean face normal (g-weighted), for the selection: tiles facing away from the camera are not built */
  const nl = Math.hypot(mx / (sw || 1), 1, mz / (sw || 1));
  return { g: gb, cv, smax: sw > 0 ? Math.sqrt(s2 / sw) : -1, nrm: [mx / (sw || 1) / nl, 1 / nl, mz / (sw || 1) / nl] };
}
const C8 = 39.0625 / 32; /* the 1.2 m lattice of the level-8 chunks (chunkgrid.js: root 10 km centred on the world): the tiles are built on its triangles */
const TMAX = 16000, TGT_B = 0.5, RAISE = 1, RW = 0.1;
const cnt = v => Math.max(1, Math.ceil(v - 1e-9));

/* The chunk lattice under a tile (8 m square in the world: the cells whose lower corner lies in it), its vertex normals (central differences of the surface at one cell, as the chunk mesh), the kept cells,
   and from the vertices' 3D distances the split level of every cell edge (the number of parts is 2^level and a function of that edge and the target spacing alone, so both sides of an edge agree). */
function plan(E, i, j, nd, surf) {
  const ox = -E.world.wx - 5000, oz = -E.world.wz - 5000, X0 = i * TILE, Z0 = j * TILE;
  const a0 = Math.ceil((X0 - ox) / C8), a1 = Math.ceil((X0 + TILE - ox) / C8), b0 = Math.ceil((Z0 - oz) / C8), b1 = Math.ceil((Z0 + TILE - oz) / C8), NA = a1 - a0, NB = b1 - b0, LW = NA + 1;
  const nv = (NA + 1) * (NB + 1), P = new Float64Array(nv * 3), gc = new Float64Array(nv), HW = NA + 5, HH = new Float64Array(HW * (NB + 5)); /* heights of the lattice points -2..NA+2: a margin of two, so the points on the tile border read the same cells from both tiles */
  /* the lattice heights with a ring of margin: the base surface between them is Catmull-Rom bicubic (C1, passes through the lattice points: the 1.2 m facets are gone, the normal is the central difference at the points) */
  for (let b = -2; b <= NB + 2; b++) for (let a = -2; a <= NA + 2; a++) HH[(b + 2) * HW + a + 2] = surf(ox + (a0 + a) * C8, oz + (b0 + b) * C8);
  for (let b = 0; b <= NB; b++) for (let a = 0; a <= NA; a++) { const k = b * LW + a, x = ox + (a0 + a) * C8, z = oz + (b0 + b) * C8; P[k * 3] = x; P[k * 3 + 1] = HH[(b + 2) * HW + a + 2]; P[k * 3 + 2] = z; gc[k] = Gat(nd, X0, Z0, x, z); }
  /* the chunk of 1.2 m cells under the tile: its triangles (a c b / b c d); the tile never lies under it */
  const facet = (x, z) => { const u = (x - ox) / C8 - a0, v = (z - oz) / C8 - b0, ia = Math.min(NA - 1, Math.max(0, Math.floor(u))), ib = Math.min(NB - 1, Math.max(0, Math.floor(v))), fx = u - ia, fz = v - ib, o = (ib + 2) * HW + ia + 2, A = HH[o], B = HH[o + 1], Cc = HH[o + HW], D = HH[o + HW + 1]; return fx + fz <= 1 ? A + (B - A) * fx + (Cc - A) * fz : D + (Cc - D) * (1 - fx) + (B - D) * (1 - fz); };
  const hOf = (x, z) => { const u = (x - ox) / C8 - a0, v = (z - oz) / C8 - b0, ia = Math.min(NA, Math.max(-1, Math.floor(u))), ib = Math.min(NB, Math.max(-1, Math.floor(v))), fu = u - ia, fv = v - ib, r = [0, 0, 0, 0]; for (let q = 0; q < 4; q++) { const o = (ib + q + 1) * HW + ia + 1; r[q] = cr(HH[o], HH[o + 1], HH[o + 2], HH[o + 3], fu); } return cr(r[0], r[1], r[2], r[3], fv); };
  const kept = new Uint8Array(NA * NB); let nk = 0;
  for (let b = 0; b < NB; b++) for (let a = 0; a < NA; a++) { const k = b * LW + a; if (gc[k] > 0 || gc[k + 1] > 0 || gc[k + LW] > 0 || gc[k + LW + 1] > 0) { kept[b * NA + a] = 1; nk++; } }
  /* edge lengths: H edge (a, b) -> (a + 1, b) at index b * NA + a, V edge (a, b) -> (a, b + 1) at index b * (NA + 1) + a */
  const len = (p, q) => Math.hypot(P[p * 3] - P[q * 3], P[p * 3 + 1] - P[q * 3 + 1], P[p * 3 + 2] - P[q * 3 + 2]);
  const LH = new Float64Array((NB + 1) * NA), LV = new Float64Array(NB * (NA + 1));
  for (let b = 0; b <= NB; b++) for (let a = 0; a < NA; a++) LH[b * NA + a] = len(b * LW + a, b * LW + a + 1);
  for (let b = 0; b < NB; b++) for (let a = 0; a <= NA; a++) LV[b * LW + a] = len(b * LW + a, (b + 1) * LW + a);
  /* levels for a tier: the edges on the border of the tile are split for the coarse target 0.5 m whatever the tier (the neighbour may be in the other tier: both then have the same points there) */
  const levels = h => {
    const lh = new Int16Array((NB + 1) * NA), lv = new Int16Array(NB * (NA + 1));
    for (let b = 0; b <= NB; b++) for (let a = 0; a < NA; a++) lh[b * NA + a] = cnt(LH[b * NA + a] / (0.9 * (b === 0 || b === NB ? TGT_B : h)));
    for (let b = 0; b < NB; b++) for (let a = 0; a <= NA; a++) lv[b * LW + a] = cnt(LV[b * LW + a] / (0.9 * (a === 0 || a === NA ? TGT_B : h)));
    return { lh, lv };
  };
  /* a cell with an edge on the tile border has a multiple of that edge's parts (its points then include every point of the border, whichever tier the neighbour is in) */
  const mult = (n0, p) => (p ? Math.ceil(n0 / p) * p : n0);
  const cellN = (L, a, b) => ({ nu: mult(Math.max(L.lh[b * NA + a], L.lh[(b + 1) * NA + a]), b === 0 ? L.lh[a] : b === NB - 1 ? L.lh[NB * NA + a] : 0), nv: mult(Math.max(L.lv[b * LW + a], L.lv[b * LW + a + 1]), a === 0 ? L.lv[b * LW] : a === NA - 1 ? L.lv[b * LW + NA] : 0) });
  /* the triangles of a tier, skirts included (exact: buildTile makes this many) */
  const isK = (a, b) => a >= 0 && b >= 0 && a < NA && b < NB && kept[b * NA + a] === 1;
  const count = h => { const L = levels(h); let t = 0; for (let b = 0; b < NB; b++) for (let a = 0; a < NA; a++) if (kept[b * NA + a]) { const c = cellN(L, a, b); t += 2 * c.nu * c.nv + 2 * ((isK(a, b - 1) ? 0 : c.nu) + (isK(a, b + 1) ? 0 : c.nu) + (isK(a - 1, b) ? 0 : c.nv) + (isK(a + 1, b) ? 0 : c.nv)); } return t; };
  /* the spacing of a tier in this tile: the fine tier of a huge wall tile (50-70 k triangles, 100-150 ms) is made coarser (up to the coarse tier's 0.5 m) so that it has about TMAX triangles: the build time of the worst tile is bounded; the tile border stays at 0.5 m whatever */
  const hFor = tier => { const h = TIERS[tier].h; if (tier) return h; const c = count(h); return c <= TMAX || h >= TGT_B ? h : Math.min(TGT_B, h * Math.sqrt(c / TMAX)); };
  return { ox, oz, X0, Z0, a0, b0, NA, NB, LW, P, gc, kept, nk, levels, cellN, count, hFor, hOf, facet };
}
/* the rock weight at a position: bilinear in the tile's 2 m nodes, faded in beyond the window edge */
/* the push, closed in smoothly where the base is concave (curvature k): 0.1 / k at most, a tenth of the radius of the hollow (0.04 / k left the bottom of a sharp crease up to 0.3 m under the chunk's facets) */
const soft = (o, k) => o / Math.sqrt(1 + (o * k / 0.1) ** 2);
function Gat(nd, X0, Z0, x, z) { const d = Math.max(Math.abs(x), Math.abs(z)); return d < WIN0 ? 0 : bil(nd.g, 9, (x - X0) / GS + 2, (z - Z0) / GS + 2) * sstep(WIN0, WIN1, d); }

/* null: no rock here; else { smax, nrm: mean face normal, tris: [triangles of tier 0, of tier 1] } */
export function tileInfo(E, i, j) {
  const nd = gNodes(E, i * TILE, j * TILE);
  if (nd.smax < 0) return null;
  const pl = plan(E, i, j, nd, surfOf(E));
  return pl.nk ? { smax: nd.smax, nrm: nd.nrm, tris: [pl.count(pl.hFor(0)), pl.count(TIERS[1].h)] } : null;
}

const cr = (p0, p1, p2, p3, t) => p1 + 0.5 * t * (p2 - p0 + t * (2 * p0 - 5 * p1 + 4 * p2 - p3 + t * (3 * (p1 - p2) + p3 - p0)));
const bil = (A, W, u, v) => { const a = Math.floor(u), b = Math.floor(v), fu = u - a, fv = v - b, k = b * W + a; return (A[k] * (1 - fu) + A[k + 1] * fu) * (1 - fv) + (A[k + W] * (1 - fu) + A[k + W + 1] * fu) * fv; };

/* the tile: { i, j, tier, n, nv, nt, pos, nor, col, uv, idx, lo, hi } or null when no cell is drawn.
   Every cell of the chunk lattice (two triangles a c b / b c d) becomes a grid of nu x nv parts (powers of two from the 3D lengths of its edges, so the parts are about the target spacing h along the face, whatever the slope).
   A grid point is the base surface at that point (Catmull-Rom bicubic through the lattice heights: the 1.2 m facets vanish), then pushed along the interpolated smooth normal by g * (LIFT + relief), the relief a function of
   the measured cliff height at the 3D position (rockPhoto.photoRel, read at the displaced point); its slope along the face is limited (GMAX). Points on cell edges depend on that edge alone (welded between cells and tiles); where a cell has finer parts than an edge's own count the extra points lie on the
   edge's polyline. */
export function buildTile(E, i, j, tier, dbg = false) {
  const X0 = i * TILE, Z0 = j * TILE, surf = surfOf(E);
  const nd = gNodes(E, X0, Z0);
  if (nd.smax < 0) return null;
  const pl = plan(E, i, j, nd, surf);
  if (!pl.nk) return null;
  const { NA, NB, LW, P, Nn, kept, a0, b0 } = pl, h = pl.hFor(tier), L = pl.levels(h);
  /* vertex store (growing) */
  const VX = [], VY = [], VZ = [], BX = [], BY = [], BZ = [], SX = [], SY = [], SZ = [], AX = [], AY = [], AZ = [], VG = [], VR = [], VO = [], VP = [], PA = [], PB = [], PT = [];
  const push = (px, py, pz, bx, by, bz, sx, sy, sz, ax, ay, az, g, rv, off, peri) => { PA.push(-1); PB.push(-1); PT.push(0); VX.push(px); VY.push(py); VZ.push(pz); BX.push(bx); BY.push(by); BZ.push(bz); SX.push(sx); SY.push(sy); SZ.push(sz); AX.push(ax); AY.push(ay); AZ.push(az); VG.push(g); VR.push(rv); VO.push(off); VP.push(peri); return VX.length - 1; };
  /* the shader reads the photo at the map's x and z (chunks.js P: the scene's plus the window's offset) and on the beds' own height (yL there: the one dip of the range, rockH too) */
  const WX = E.world.wx, WZ = E.world.wz, rel = (x, y, z, w, l) => photoRel(x + WX, y + 0.16 * (x + WX) - 0.11 * (z + WZ), z + WZ, w, l);
  /* a point of the surface at (x, z): the bicubic base (dy higher: near a side drawn on its chords, below), its smooth normal, the push */
  const point = (bx, bz, peri, dy = 0) => {
    const hc = pl.hOf(bx, bz), by = hc + dy, fs0 = pl.facet(bx, bz) + 0.02 - by, e = 0.05, hxp = pl.hOf(bx + e, bz), hxm = pl.hOf(bx - e, bz), hzp = pl.hOf(bx, bz + e), hzm = pl.hOf(bx, bz - e), gx = (hxp - hxm) / (2 * e), gz = (hzp - hzm) / (2 * e), nl = Math.hypot(gx, 1, gz), nx = -gx / nl, ny = 1 / nl, nz = -gz / nl;
    /* concave base (a valley or a hollow): an outward push converges and folds the surface where push * curvature > 1: the push is capped at 0.1 / the largest principal curvature (shape operator of the height field), a function of the position; taken over 0.4 m, because the bicubic's curvature jumps at every lattice line and the push with it */
    const rise = RAISE * ny * (fs0 + Math.sqrt(fs0 * fs0 + RW * RW)) / 2; /* where the curved base dips under the chunk facets (a concave crease) the push is larger by that much, along the normal */
    const e2 = 0.4, hxx = (pl.hOf(bx + e2, bz) + pl.hOf(bx - e2, bz) - 2 * hc) / (e2 * e2), hzz = (pl.hOf(bx, bz + e2) + pl.hOf(bx, bz - e2) - 2 * hc) / (e2 * e2), hxz = (pl.hOf(bx + e2, bz + e2) - pl.hOf(bx + e2, bz - e2) - pl.hOf(bx - e2, bz + e2) + pl.hOf(bx - e2, bz - e2)) / (4 * e2 * e2), n2 = nl * nl;
    const m00 = ((1 - gx * gx / n2) * hxx - (gx * gz / n2) * hxz) / nl, m01 = ((1 - gx * gx / n2) * hxz - (gx * gz / n2) * hzz) / nl, m10 = (-(gx * gz / n2) * hxx + (1 - gz * gz / n2) * hxz) / nl, m11 = (-(gx * gz / n2) * hxz + (1 - gz * gz / n2) * hzz) / nl, tr2 = (m00 + m11) / 2, kappa = Math.max(0, tr2 + Math.sqrt(Math.max(0, tr2 * tr2 - (m00 * m11 - m01 * m10))));
    const g = Gat(nd, X0, Z0, bx, bz);
    if (g <= 0) return push(bx, by, bz, bx, by, bz, nx, ny, nz, nx, ny, nz, 0, 0, 0, peri);
    /* the relief: its resolution is the coarse tier's on the tile border lines and eases to this tier's over one cell (the border points are the same whatever the tier) */
    const xa = pl.ox + a0 * C8, xb = pl.ox + (a0 + NA) * C8, za = pl.oz + b0 * C8, zb = pl.oz + (b0 + NB) * C8;
    const dB = Math.min(bx - xa, xb - bx, bz - za, zb - bz), res = TIERS[1].h + (h - TIERS[1].h) * sstep(0, C8, dB);
    /* tangents of the face: along the slope (up projected) and across */
    let ex = -nx * ny, ey = 1 - ny * ny, ez = -nz * ny, el = Math.hypot(ex, ey, ez);
    if (el < 0.3) { ex = 1 - nx * nx; ey = -ny * nx; ez = -nz * nx; el = Math.hypot(ex, ey, ez); }
    ex /= el; ey /= el; ez /= el;
    const fx = ny * ez - nz * ey, fy = nz * ex - nx * ez, fz = nx * ey - ny * ex;
    /* the measured relief (rockPhoto.js) is read where the shader reads the photo: at the point displaced by the smooth push, with the same planes and weights */
    const w = planeW(nx, ny, nz), lv = levelFor(res), o1 = soft(g * (LIFT + rise), kappa), qx = bx + nx * o1, qy = by + ny * o1, qz = bz + nz * o1, r0 = rel(qx, qy, qz, w, lv);
    const d1 = (rel(qx + DL * ex, qy + DL * ey, qz + DL * ez, w, lv) - r0) / DL, d2 = (rel(qx + DL * fx, qy + DL * fy, qz + DL * fz, w, lv) - r0) / DL;
    const psi = Math.min(1, GMAX / (Math.hypot(d1, d2) + 1e-9)), rv = floorR(r0 * psi), /* no fade at the tile border: the relief is a function of the position alone, both sides agree */ off = soft(g * (LIFT + rv + rise), kappa);
    /* the analytic normal (for the tile border points: both sides agree): the smooth normal tilted by the relief's gradient */
    let ax = nx - g * psi * (d1 * ex + d2 * fx), ay = ny - g * psi * (d1 * ey + d2 * fy), az = nz - g * psi * (d1 * ez + d2 * fz); const al = Math.hypot(ax, ay, az); ax /= al; ay /= al; az /= al;
    return push(bx + nx * off, by + ny * off, bz + nz * off, bx, by, bz, nx, ny, nz, ax, ay, az, g, rv, off, peri);
  };
  const cornerV = new Int32Array((NA + 1) * (NB + 1)).fill(-1);
  const corner = (a, b) => { const k = b * LW + a; if (cornerV[k] < 0) cornerV[k] = point(P[k * 3], P[k * 3 + 2], a === 0 || a === NA || b === 0 || b === NB); return cornerV[k]; };
  /* edge points (welded): by edge and index, from the edge's own two corners (the same bits whichever cell asks) */
  const eH = new Map(), eV = new Map();
  const edgeV = (horiz, a, b, lev, m) => {
    const n = lev; if (m === 0) return horiz ? corner(a, b) : corner(a, b); if (m === n) return horiz ? corner(a + 1, b) : corner(a, b + 1);
    const map = horiz ? eH : eV, id = (horiz ? b * NA + a : b * LW + a) * 512 + m; let v = map.get(id);
    if (v === undefined) { const k0 = b * LW + a, k1 = horiz ? k0 + 1 : k0 + LW, t = m / n; map.set(id, v = point(P[k0 * 3] + (P[k1 * 3] - P[k0 * 3]) * t, P[k0 * 3 + 2] + (P[k1 * 3 + 2] - P[k0 * 3 + 2]) * t, horiz ? b === 0 || b === NB : a === 0 || a === NA)); }
    return v;
  };
  /* a point of a finer edge between two coarse points: on the coarse polyline */
  const snap = (v0, v1, t) => {
    const l = (A) => A[v0] + (A[v1] - A[v0]) * t;
    let sx = l(SX), sy = l(SY), sz = l(SZ), sl = Math.hypot(sx, sy, sz), ax = l(AX), ay = l(AY), az = l(AZ), al = Math.hypot(ax, ay, az);
    const o = VX.length;
    push(l(VX), l(VY), l(VZ), l(BX), l(BY), l(BZ), sx / sl, sy / sl, sz / sl, ax / al, ay / al, az / al, l(VG), l(VR), l(VO), VP[v0] && VP[v1]);
    PA[o] = v0; PB[o] = v1; PT[o] = t; return o;
  };
  const idx = [], cellOf = [], sides = []; /* sides: [cell kept-neighbour test, vertex index array] of every open side */
  const isK = (a, b) => a >= 0 && b >= 0 && a < NA && b < NB && kept[b * NA + a] === 1;
  for (let b = 0; b < NB; b++) for (let a = 0; a < NA; a++) {
    if (!kept[b * NA + a]) continue;
    const { nu, nv } = pl.cellN(L, a, b), lb = L.lh[b * NA + a], lt = L.lh[(b + 1) * NA + a], ll = L.lv[b * LW + a], lr = L.lv[b * LW + a + 1], W1 = nu + 1, G = new Int32Array(W1 * (nv + 1));
    const k00 = b * LW + a, k10 = k00 + 1, k01 = k00 + LW, k11 = k01 + 1;
    const alongH = (horiz, ea, eb, lev, nn, set) => { /* the points of one cell side, ordered along it */
      const res = new Int32Array(nn + 1);
      for (let q = 0; q <= nn; q++) { const num = q * lev, m0 = Math.floor(num / nn), r = num - m0 * nn; res[q] = r === 0 ? edgeV(horiz, ea, eb, lev, m0) : snap(edgeV(horiz, ea, eb, lev, m0), edgeV(horiz, ea, eb, lev, m0 + 1), r / nn); }
      return res;
    };
    const bot = alongH(true, a, b, lb, nu), top = alongH(true, a, b + 1, lt, nu), lef = alongH(false, a, b, ll, nv), rig = alongH(false, a + 1, b, lr, nv);
    for (let q = 0; q <= nu; q++) { G[q] = bot[q]; G[nv * W1 + q] = top[q]; }
    for (let q = 0; q <= nv; q++) { G[q * W1] = lef[q]; G[q * W1 + nu] = rig[q]; }
    /* the extra points of a side lie on the chords of its own points, on a steep wall up to 0.3 m off the curved base; the row next to them, a few centimetres on, stood on the curve: a fold no push can take out (all the points at more than
       75 degrees that were left had two such points). The base goes to the chords by as much, easing in over the half cell next to the side */
    const off = sd => Float64Array.from(sd, v => (PA[v] >= 0 ? BY[v] - pl.hOf(BX[v], BZ[v]) : 0)), dBot = off(bot), dTop = off(top), dLef = off(lef), dRig = off(rig), ease = t => Math.max(0, 1 - 2 * t);
    for (let q = 1; q < nv; q++) for (let p = 1; p < nu; p++) {
      const u = p / nu, v = q / nv;
      G[q * W1 + p] = point(P[k00 * 3] + u * C8, P[k00 * 3 + 2] + v * C8, false, dBot[p] * ease(v) + dTop[p] * ease(1 - v) + dLef[q] * ease(u) + dRig[q] * ease(1 - u));
    }
    for (let q = 0; q < nv; q++) for (let p = 0; p < nu; p++) { const v00 = G[q * W1 + p], v10 = v00 + 0, a1 = G[q * W1 + p + 1], c1 = G[(q + 1) * W1 + p], d1 = G[(q + 1) * W1 + p + 1]; idx.push(v00, c1, a1, a1, c1, d1); }
    if (!isK(a, b - 1)) sides.push(bot); if (!isK(a, b + 1)) sides.push(top); if (!isK(a - 1, b)) sides.push(lef); if (!isK(a + 1, b)) sides.push(rig);
  }
  const nreal = VX.length, ncell = idx.length / 3;
  const turn = (p, q, r) => { const ux = VX[q] - VX[p], uy = VY[q] - VY[p], uz = VZ[q] - VZ[p], wx = VX[r] - VX[p], wy = VY[r] - VY[p], wz = VZ[r] - VZ[p], cx = uy * wz - uz * wy, cy = uz * wx - ux * wz, cz = ux * wy - uy * wx, l = Math.hypot(cx, cy, cz), mx = SX[p] + SX[q] + SX[r], my = SY[p] + SY[q] + SY[r], mz = SZ[p] + SZ[q] + SZ[r]; return l > 1e-12 ? (cx * mx + cy * my + cz * mz) / l / Math.hypot(mx, my, mz) : -1; };
  /* the diagonal of every sub-quad is the one that turns its worse triangle least from the smooth normal (a sliver on one diagonal is a good pair on the other) */
  const flip = () => { for (let k = 0; k < idx.length; k += 6) {
    const v00 = idx[k], c1 = idx[k + 1], w = idx[k + 5], old = idx[k + 2] !== w && idx[k + 3] !== v00, a1 = old ? idx[k + 2] : w, d1 = old ? w : idx[k + 2];
    const one = Math.min(turn(v00, c1, a1), turn(a1, c1, d1)), two = Math.min(turn(v00, c1, d1), turn(v00, d1, a1));
    if (one >= two) { idx[k + 2] = a1; idx[k + 3] = a1; idx[k + 4] = c1; idx[k + 5] = d1; } else { idx[k + 2] = d1; idx[k + 3] = v00; idx[k + 4] = d1; idx[k + 5] = a1; }
  } };
  flip();
  /* A triangle turned more than 60 degrees from the smooth normal (a crack or a ledge edge between two points, a sheared sliver, a border point whose push the neighbour tile must see the same) is put right by its free points
     (not on the tile border; a point on a polyline follows its two ends): one at a time, each takes the push, between those of its neighbours, whose worst triangle is turned least. Only the triangles round a moved point are
     looked at again, so a tile with nothing wrong costs one pass. */
  const COSM = Math.cos(60 * Math.PI / 180), bad = [];
  for (let k = 0; k < idx.length; k += 3) if (turn(idx[k], idx[k + 1], idx[k + 2]) < COSM) bad.push(k);
  if (bad.length) {
    const at = Array.from({ length: nreal }, () => []), kids = new Map();
    for (let v = 0; v < nreal; v++) if (PA[v] >= 0) for (const q of [PA[v], PB[v]]) (kids.get(q) ?? kids.set(q, []).get(q)).push(v);
    for (let k = 0; k < idx.length; k++) at[idx[k]].push(k - k % 3);
    const lerp = v => { const a = PA[v], b = PB[v], t = PT[v]; for (const A of [VX, VY, VZ, VO, VR]) A[v] = A[a] + (A[b] - A[a]) * t; };
    const put = (v, o) => { VR[v] += o - VO[v]; VO[v] = o; VX[v] = BX[v] + SX[v] * o; VY[v] = BY[v] + SY[v] * o; VZ[v] = BZ[v] + SZ[v] * o; for (const c of kids.get(v) ?? []) lerp(c); };
    const ring = v => { const R = new Set(at[v]); for (const c of kids.get(v) ?? []) for (const k of at[c]) R.add(k); return [...R]; };
    let todo = new Set(bad);
    for (let it = 0; it < 12 && todo.size; it++) {
      const free = new Set(), next = new Set();
      for (const k of todo) for (let q = 0; q < 3; q++) { const v0 = idx[k + q]; for (const v of PA[v0] >= 0 ? [PA[v0], PB[v0]] : [v0]) if (!VP[v] && PA[v] < 0 && VG[v] > 0) free.add(v); }
      for (const v of free) {
        const R = ring(v), worst = () => { let m = 1; for (const k of R) m = Math.min(m, turn(idx[k], idx[k + 1], idx[k + 2])); return m; }, o0 = VO[v]; let lo = o0, hi = o0, bo = o0, bw = worst();
        if (bw >= COSM) continue;
        for (const k of R) for (let q = 0; q < 3; q++) { const o = VO[idx[k + q]]; if (o < lo) lo = o; if (o > hi) hi = o; }
        for (let q = 0; q <= 12; q++) { const o = lo + (hi - lo) * q / 12; put(v, o); const w = worst(); if (w > bw + 1e-6) { bw = w; bo = o; } }
        put(v, bo);
        if (bo !== o0) for (const k of R) next.add(k);
      }
      todo = new Set(); for (const k of next) if (turn(idx[k], idx[k + 1], idx[k + 2]) < COSM) todo.add(k);
    }
    flip();
  }
  /* normals: the displaced mesh (area weighted); the points on the tile border take the analytic normal (the neighbour tile sees only its half of the triangles) */
  const NX = new Float64Array(nreal), NY = new Float64Array(nreal), NZ = new Float64Array(nreal);
  for (let k = 0; k < idx.length; k += 3) {
    const p = idx[k], q = idx[k + 1], r = idx[k + 2], ux = VX[q] - VX[p], uy = VY[q] - VY[p], uz = VZ[q] - VZ[p], wx = VX[r] - VX[p], wy = VY[r] - VY[p], wz = VZ[r] - VZ[p];
    const cx = uy * wz - uz * wy, cy = uz * wx - ux * wz, cz = ux * wy - uy * wx;
    for (const v of [p, q, r]) { NX[v] += cx; NY[v] += cy; NZ[v] += cz; }
  }
  for (let v = 0; v < nreal; v++) { if (VP[v] || NX[v] * NX[v] + NY[v] * NY[v] + NZ[v] * NZ[v] < 1e-18) { NX[v] = AX[v]; NY[v] = AY[v]; NZ[v] = AZ[v]; } const l = Math.hypot(NX[v], NY[v], NZ[v]) || 1; NX[v] /= l; NY[v] /= l; NZ[v] /= l; if (NX[v] * SX[v] + NY[v] * SY[v] + NZ[v] * SZ[v] < 0) { NX[v] = -NX[v]; NY[v] = -NY[v]; NZ[v] = -NZ[v]; } /* towards the smooth outward normal */ }
  /* skirts along the open sides */
  const sk = new Map(), edges = [];
  for (const sd of sides) for (let q = 0; q < sd.length - 1; q++) { edges.push([sd[q], sd[q + 1]]); for (const v of [sd[q], sd[q + 1]]) if (!sk.has(v)) sk.set(v, nreal + sk.size); }
  const NVt = nreal + sk.size, pos = new Float32Array(NVt * 3), nor = new Float32Array(NVt * 3), col = new Float32Array(NVt * 3), uv = new Float32Array(NVt * 2);
  /* colours on 1 m nodes (a = 0..12 at X0 + (a - 1)), bilinear: the chunks' layer colour of the base surface */
  const CW = 13, C = new Float32Array(CW * CW * 3), Bs = (x, z) => lakeSurf(E, x, z, E.S.M(x, z)), Y = E.lyr;
  for (let b = 0; b < CW; b++) for (let a = 0; a < CW; a++) {
    const x = X0 + (a - 1) * CS, z = Z0 + (b - 1) * CS, e2 = 24, sl2 = Math.hypot(Bs(x + e2, z) - Bs(x - e2, z), Bs(x, z + e2) - Bs(x, z - e2)) / (2 * e2);
    const q = layerCol(Bs(x, z) + Y.L0, sl2, Y.expo(x, z), layerN(x, z), Y, Y.scree ? Y.scree(x, z) : 0, strataW(x, z));
    C.set(q.length > 3 ? [q[0], q[1], q[2]] : q, (b * CW + a) * 3);
  }
  let lo = 1e9, hi = -1e9;
  for (let v = 0; v < nreal; v++) {
    pos[v * 3] = VX[v]; pos[v * 3 + 1] = VY[v]; pos[v * 3 + 2] = VZ[v]; nor[v * 3] = NX[v]; nor[v * 3 + 1] = NY[v]; nor[v * 3 + 2] = NZ[v];
    uv[v * 2] = 0.5 + BX[v] / 900; uv[v * 2 + 1] = 0.5 - BZ[v] / 900;
    const cu = (BX[v] - X0) / CS + 1, cvv = (BZ[v] - Z0) / CS + 1, ci = Math.min(CW - 2, Math.max(0, Math.floor(cu))), cj = Math.min(CW - 2, Math.max(0, Math.floor(cvv))), fu = cu - ci, fv = cvv - cj;
    for (let c = 0; c < 3; c++) {
      const c00 = C[(cj * CW + ci) * 3 + c], c10 = C[(cj * CW + ci + 1) * 3 + c], c01 = C[((cj + 1) * CW + ci) * 3 + c], c11 = C[((cj + 1) * CW + ci + 1) * 3 + c];
      col[v * 3 + c] = (c00 * (1 - fu) + c10 * fu) * (1 - fv) + (c01 * (1 - fu) + c11 * fu) * fv;
    }
    if (VY[v] < lo) lo = VY[v]; if (VY[v] > hi) hi = VY[v];
  }
  for (const [v, o] of sk) {
    pos[o * 3] = pos[v * 3] - nor[v * 3] * SK; pos[o * 3 + 1] = pos[v * 3 + 1] - nor[v * 3 + 1] * SK; pos[o * 3 + 2] = pos[v * 3 + 2] - nor[v * 3 + 2] * SK;
    for (let c = 0; c < 3; c++) { nor[o * 3 + c] = nor[v * 3 + c]; col[o * 3 + c] = col[v * 3 + c]; }
    uv[o * 2] = uv[v * 2]; uv[o * 2 + 1] = uv[v * 2 + 1];
    if (pos[o * 3 + 1] < lo) lo = pos[o * 3 + 1];
  }
  const bse = new Float32Array(NVt * 3); /* the smooth base surface (no push) under every vertex, the skirt hanging from its edge's base: the tile grows from it on screen (rockTileMesh.js) */
  for (let v = 0; v < nreal; v++) { bse[v * 3] = BX[v]; bse[v * 3 + 1] = BY[v]; bse[v * 3 + 2] = BZ[v]; }
  for (const [v, o] of sk) for (let k = 0; k < 3; k++) bse[o * 3 + k] = bse[v * 3 + k] - nor[v * 3 + k] * SK;
  const nt = ncell + edges.length * 2, I = NVt > 65535 ? new Uint32Array(nt * 3) : new Uint16Array(nt * 3);
  I.set(idx); let t = ncell * 3;
  for (const [p, q] of edges) { const c = sk.get(p), d = sk.get(q); I[t++] = p; I[t++] = c; I[t++] = q; I[t++] = q; I[t++] = c; I[t++] = d; }
  const r = { h, i, j, tier, n: 0, nv: NVt, nt, pos, nor, col, uv, bse, idx: I, lo, hi };
  if (dbg) {
    r.nreal = nreal; r.ncell = ncell; r.g = Float32Array.from(VG); r.off = Float32Array.from(VO); r.rel = Float32Array.from(VR); r.peri = Uint8Array.from(VP);
    r.base = new Float32Array(NVt * 3); r.smooth = new Float32Array(NVt * 3);
    for (let v = 0; v < nreal; v++) { r.base.set([BX[v], BY[v], BZ[v]], v * 3); r.smooth.set([SX[v], SY[v], SZ[v]], v * 3); }
  }
  return r;
}

/* chunk selection helper: want(x0, z0, s) is true when a wanted tile (list of { i, j }) lies on the square (with 2.4 m for the lattice cells and the bicubic base beyond the tile) */
export function tileWant(list) {
  const set = new Set(list.map(t => t.i + ':' + t.j));
  return (x0, z0, s) => { if (s > 700) return false; const i0 = Math.floor((x0 - 2.4) / TILE), i1 = Math.floor((x0 + s + 2.4) / TILE), j0 = Math.floor((z0 - 2.4) / TILE), j1 = Math.floor((z0 + s + 2.4) / TILE); for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) if (set.has(i + ':' + j)) return true; return false; };
}

/* ---- which tiles: pure selection. yAt(x, z): the ground height; rockAt(i, j): tileInfo or null (the caller caches it); live: Set of keys on screen (the distances grow by HYST for them, no flicker at a border).
   Sorted: in view first (behind the camera 120 m later), then near. est: triangles to expect. */
export function tilesWanted(px, py, pz, dx, dz, yAt, rockAt, live = null) {
  const R = TIERS[1].r + HYST + TILE, i0 = Math.floor((px - R) / TILE), i1 = Math.floor((px + R) / TILE), j0 = Math.floor((pz - R) / TILE), j1 = Math.floor((pz + R) / TILE), out = [];
  for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
    const x0 = i * TILE, z0 = j * TILE;
    if (Math.max(Math.abs(x0 + TILE / 2), Math.abs(z0 + TILE / 2)) < WIN0 - 40 - TILE) continue;
    const ex = Math.max(0, Math.abs(x0 + TILE / 2 - px) - TILE / 2), ez = Math.max(0, Math.abs(z0 + TILE / 2 - pz) - TILE / 2);
    if (Math.hypot(ex, ez) > R - TILE) continue;
    const yc = yAt(x0 + TILE / 2, z0 + TILE / 2), d = Math.hypot(ex, ez, Math.max(0, Math.abs(py - yc) - TILE / 2));
    const t0 = d < TIERS[0].r + (live && live.has(key(i, j, 0)) ? HYST : 0), t1 = d < TIERS[1].r + (live && (live.has(key(i, j, 1)) || live.has(key(i, j, 0))) ? HYST : 0);
    if (!t1) continue;
    const info = rockAt(i, j);
    if (!info) continue;
    /* where it shows: a tile that faces away (the camera more than a tile behind its plane) or lies behind the camera (beyond 110 degrees from the view direction) is not built; the fine tier only within 72 degrees of the view
       (or within 12 m), and a face seen at a grazing angle counts as farther (its cells are foreshortened): the fine tier where the cell is large on screen. The margins make a turn show tiles at once, not pop them. */
    const cx = x0 + TILE / 2 - px, cz = z0 + TILE / 2 - pz, cy = yc - py, dl = Math.hypot(cx, cy, cz) || 1, nr = info.nrm, dn = -(cx * nr[0] + cy * nr[1] + cz * nr[2]), cosI = dn / dl, ch = (cx * dx + cz * dz) / (Math.hypot(cx, cz) || 1);
    if (d > TILE && dn < -TILE) continue;
    if (d > 2 * TILE && ch < -0.35) continue;
    const near = d < 12, deff = d / Math.max(0.4, Math.min(1, cosI)), tier = (near || ch > 0.3) && (deff < TIERS[0].r + (live && live.has(key(i, j, 0)) ? HYST : 0)) ? 0 : 1;
    if (tier === 1 && !t1) continue;
    out.push({ key: key(i, j, tier), i, j, tier, d, pri: d + (ch < 0.3 ? 40 : 0) + (cosI < 0.2 ? 20 : 0), est: Math.round(info.tris[tier]) });
  }
  return out.sort((a, b) => a.pri - b.pri);
}

/* ---- the bookkeeping (pure, as chunkgrid.js makeBook): live tiles with their triangles, tiles in flight, and the cap.
   retarget(wanted) -> keys to remove now (live tiles no longer wanted; a tile whose other tier of the same place is wanted stays until that one is live);
   next() -> the best wanted tile not live or in flight that still fits; add(tile) -> keys to remove (the other tier of the same place, then the farthest tiles while over the cap). */
export function makeTileBook(cap = CAP) {
  const live = new Map(), fly = new Map();
  let want = [], wk = new Set(), full = false;
  const tris = () => { let s = 0; for (const v of live.values()) s += v.nt; return s; }, flying = () => { let s = 0; for (const v of fly.values()) s += v.est; return s; };
  const place = k => k.slice(0, k.lastIndexOf(':'));
  return {
    live, fly, get want() { return want; }, tris, flying,
    retarget(w) {
      want = w; wk = new Set(w.map(c => c.key)); full = false;
      const wp = new Set(w.filter(c => !live.has(c.key)).map(c => place(c.key))), gone = [];
      for (const k of live.keys()) if (!wk.has(k) && !wp.has(place(k))) gone.push(k);
      for (const k of gone) live.delete(k);
      for (const k of [...fly.keys()]) if (!wk.has(k)) fly.delete(k);
      return gone;
    },
    next() {
      if (full) return null;
      const room = cap - tris() - flying();
      for (const c of want) if (!live.has(c.key) && !fly.has(c.key) && c.est <= room) return c;
      return null;
    },
    send(c) { fly.set(c.key, c); },
    /* an answer: false when the tile is no longer wanted */
    add(t) {
      const k = key(t.i, t.j, t.tier), rm = [];
      fly.delete(k);
      if (!wk.has(k)) return { ok: false, rm };
      for (const o of [0, 1]) if (o !== t.tier && live.has(key(t.i, t.j, o))) { live.delete(key(t.i, t.j, o)); rm.push(key(t.i, t.j, o)); }
      live.set(k, { nt: t.nt, d: want.find(c => c.key === k)?.d ?? 0, i: t.i, j: t.j });
      /* over the cap: the farthest tile goes (the new one too if it is the farthest), and nothing more is started until the next retarget */
      while (tris() > cap) {
        full = true;
        let far = null; for (const [q, v] of live) if (!far || v.d > far[1].d) far = [q, v];
        live.delete(far[0]); rm.push(far[0]);
      }
      return { ok: live.has(k), rm };
    },
    reset() { const a = [...live.keys()]; live.clear(); fly.clear(); want = []; wk = new Set(); return a; },
  };
}

/* the rock weight g at (x, z) for the tile (i, j): null where it has no rock */
export function tileG(E, i, j) { const X0 = i * TILE, Z0 = j * TILE, nd = gNodes(E, X0, Z0); return nd.smax < 0 ? null : (x, z) => Gat(nd, X0, Z0, x, z); }
export const LATTICE = C8;

/* The chunk under finished tiles (chunks.js): a vertex of the 1.2 m chunk goes SINKC m down, or 0.4 of the height to its highest or lowest neighbour (1 m down is nothing on a wall of 10 m a cell), where the tile of each of the four cells round it is on screen
   (live: has(i, j)) and the rock weight at the vertex is at least GSINK: a cell with any weight at a corner is drawn by its tile, so the four cells round the vertex are. The chunk no longer pokes through creases and crests (it did at
   5-6 % of the pixels, median 7 cm, up to 0.8 m; with a weight of 0.999 asked for, still at the rim of the rock). A vertex on the chunk's own border looks at the neighbours on that border alone, which the next chunk has too. The cells of a vertex are the same whichever chunk asks, so two neighbouring chunks agree.
   P: the chunk's positions (NC * NC grid, then the skirt vertices, which follow the grid vertex they hang from), Y0: the heights as built. Returns the number of lowered grid vertices. */
export const SINKC = 1, GSINK = 0.1;
export function chunkSink(c, P, Y0, ox, oz, NCv, live, gOf) {
  const e = c.size / (NCv - 1), ia0 = Math.round((c.x0 - ox) / C8), ib0 = Math.round((c.z0 - oz) / C8), tX = ia => Math.floor((ox + ia * C8) / TILE + 1e-9), tZ = ib => Math.floor((oz + ib * C8) / TILE + 1e-9), flag = new Float32Array(NCv * NCv);
  let n = 0;
  if (Math.abs(e - C8) < 1e-3) for (let j = 0; j < NCv; j++) for (let i = 0; i < NCv; i++) {
    const ia = ia0 + i, ib = ib0 + j;
    if (!(live.has(tX(ia - 1) + ':' + tZ(ib - 1)) && live.has(tX(ia) + ':' + tZ(ib - 1)) && live.has(tX(ia - 1) + ':' + tZ(ib)) && live.has(tX(ia) + ':' + tZ(ib)))) continue;
    const g = gOf(tX(ia), tZ(ib));
    if (g && g(ox + ia * C8, oz + ib * C8) >= GSINK) { const k = j * NCv + i; const ii = i > 0 && i < NCv - 1, jj = j > 0 && j < NCv - 1, nb = [...(ii ? [k - 1, k + 1] : []), ...(jj ? [k - NCv, k + NCv] : [])]; let m = 0; for (const q of nb) m = Math.max(m, Math.abs(Y0[q] - Y0[k])); flag[k] = Math.max(SINKC, m * 0.4); n++; }
  }
  const nv = P.length / 3;
  for (let v = 0; v < nv; v++) {
    let f = 0;
    if (v < NCv * NCv) f = flag[v];
    else { const gi = Math.round((P[v * 3] - c.x0) / e), gj = Math.round((P[v * 3 + 2] - c.z0) / e); if (gi >= 0 && gj >= 0 && gi < NCv && gj < NCv) f = flag[gj * NCv + gi]; }
    P[v * 3 + 1] = Y0[v] - f;
  }
  return n;
}
