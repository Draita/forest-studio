/* Rock tiles (step 3 of the rock plan): within about 80 m of the camera, steep rock gets its own fine mesh, points spaced ALONG THE FACE (0.25 m up to 25 m, 0.5 m up to 80 m), pushed out along the smooth surface normal by
   detail.js rockFineH (broken blocks, open cracks, chips, small ledges). Pure (no three.js, no DOM): the chunk workers, the main thread, node checks and later the path tracer all call buildTile and get the same bits.

   Tiles sit on a fixed world grid of 8 m squares: a tile (i, j, tier) is a pure function of its key, whatever the camera did before (the camera only chooses which keys are wanted: tilesWanted).
   Surface: the one the near chunks draw (lakeSurf / bankLimit(S.top at 1.2 m cells)), sampled at the tile's own spacing. A cell is a quad of an n x n grid (n a power of two, 8..128: the spacing along the face is
   8 m * sqrt(1 + slope^2) / n at the rms rock slope of the tile, so tile borders share vertices: a coarser border is a subset of a finer one).
   Rim: g (0..1, from the slope exactly as rockH: .7 to 1.05, away from water, beyond the 520 m window edge) scales the push; cells with g = 0 at every corner are not drawn. At the rim the tile is exactly the base surface.
   Terrain below: the tile is pushed OUTWARD ONLY: offset = g * (LIFT + max(relief, FLOOR)) >= g * (LIFT + FLOOR) > 0, so it lies over the chunk mesh (which is the same surface sampled at 1.2 to 4.9 m) and the chunk never shows
   through a crack; a skirt of SK m (into the rock) closes every open edge: tile borders where a finer neighbour has extra points, and the rim.
   Normals come from the displaced positions at full resolution (cross product of the neighbours, a ring of margin vertices makes border normals the same on both sides). */
import { sstep } from '../lib/util.js';
import { rockFineH } from './detail.js';
import { lakeSurf, bankLimit } from './lakeSurf.js';
import { layerCol, layerN, strataW } from './field.js';

export const TILE = 8, TIERS = [{ h: 0.25, r: 25 }, { h: 0.5, r: 80 }], CAP = 400000, NMIN = 16, NMAX = 128, HYST = 4;
export const LIFT = 0.3, FLOOR = -0.3, SK = 0.35;
const TAPER = 0.4, GMAX = 0.5, DL = 0.05, CELL_H = 1.2, WIN0 = 520, WIN1 = 600, NS = 0.5, GS = 2, CS = 1;
const key = (i, j, t) => i + ':' + j + ':' + t;
export const tileKey = key;
/* the push, never under FLOOR (soft: no flat bottoms) */
const floorR = r => (r > FLOOR + 0.1 ? r : FLOOR + 0.1 * Math.exp((r - FLOOR - 0.1) / 0.1));
/* the power of two nearest (in the log) to the cells that give the wanted spacing h along the face: 0.7 to 1.4 of h */
const pow2 = v => Math.min(NMAX, Math.max(NMIN, 2 ** Math.round(Math.log2(v))));
export const nFor = (smax, h) => pow2((TILE * Math.hypot(1, smax)) / h);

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
/* null: no rock here; else { smax, n: [n of tier 0, n of tier 1] } */
export function tileInfo(E, i, j) {
  const nd = gNodes(E, i * TILE, j * TILE);
  return nd.smax < 0 ? null : { smax: nd.smax, nrm: nd.nrm, n: [nFor(nd.smax, TIERS[0].h), nFor(nd.smax, TIERS[1].h)] };
}

const cr = (p0, p1, p2, p3, t) => p1 + 0.5 * t * (p2 - p0 + t * (2 * p0 - 5 * p1 + 4 * p2 - p3 + t * (3 * (p1 - p2) + p3 - p0)));
const bil = (A, W, u, v) => { const a = Math.floor(u), b = Math.floor(v), fu = u - a, fv = v - b, k = b * W + a; return (A[k] * (1 - fu) + A[k + 1] * fu) * (1 - fv) + (A[k + W] * (1 - fu) + A[k + W + 1] * fu) * fv; };

/* the tile: { i, j, tier, n, nv, nt, pos, nor, col, uv, idx, lo, hi } or null when no cell is drawn */
export function buildTile(E, i, j, tier, dbg = false) {
  const { S } = E, h = TIERS[tier].h, X0 = i * TILE, Z0 = j * TILE, seed = E.grid.seed | 0, surf = surfOf(E);
  const nd = gNodes(E, X0, Z0);
  if (nd.smax < 0) return null;
  const n = nFor(nd.smax, h), s = TILE / n, W = n + 3;
  /* the smooth surface on a 1 m lattice (a = 0..14 at X0 + a - 3), Catmull-Rom between the nodes (C1, a pure function of position: tiles agree); its normals on the nodes -1..9 */
  const LW = 15, LO = 3, B = new Float64Array(LW * LW), nx = new Float64Array(LW * LW), ny = new Float64Array(LW * LW), nz = new Float64Array(LW * LW), GX = new Float64Array(LW * LW), GZ = new Float64Array(LW * LW);
  for (let b = 0; b < LW; b++) for (let a = 0; a < LW; a++) B[b * LW + a] = surf(X0 + a - LO, Z0 + b - LO);
  for (let b = 1; b < LW - 1; b++) for (let a = 1; a < LW - 1; a++) { const k = b * LW + a; GX[k] = (B[k + 1] - B[k - 1]) / 2; GZ[k] = (B[k + LW] - B[k - LW]) / 2; }
  /* the push direction is smooth: the gradient averaged over 3 x 3 nodes (a push along a normal that turns every few cm folds the offset surface) */
  for (let b = 2; b < LW - 2; b++) for (let a = 2; a < LW - 2; a++) {
    let gx = 0, gz = 0; for (let q = -1; q <= 1; q++) for (let p = -1; p <= 1; p++) { gx += GX[(b + q) * LW + a + p]; gz += GZ[(b + q) * LW + a + p]; }
    gx /= 9; gz /= 9; const k = b * LW + a, l = Math.hypot(gx, 1, gz);
    nx[k] = -gx / l; ny[k] = 1 / l; nz[k] = -gz / l;
  }
  /* the chunk of 1.2 m cells under the tile (chunkgrid.js: root 10 km centred on the world, level 8 = 39.0625 m / 32 cells, split as chunkIndex does): the tile never lies under it */
  const C8 = 39.0625 / 32, O8x = -E.world.wx - 5000, O8z = -E.world.wz - 5000, h8 = new Map();
  const v8 = (i, j) => { const k = i * 65536 + j; let v = h8.get(k); if (v === undefined) h8.set(k, v = surf(O8x + i * C8, O8z + j * C8)); return v; };
  const c8 = (x, z) => { const u = (x - O8x) / C8, v = (z - O8z) / C8, i = Math.floor(u), j = Math.floor(v), fx = u - i, fz = v - j, a = v8(i, j), b = v8(i + 1, j), c = v8(i, j + 1), d = v8(i + 1, j + 1); return fx + fz <= 1 ? a + (b - a) * fx + (c - a) * fz : d + (c - d) * (1 - fx) + (b - d) * (1 - fz); };
  const bic0 = (x, z) => { const u = x - X0 + LO, v = z - Z0 + LO, ia = Math.floor(u), ib = Math.floor(v), fu = u - ia, fv = v - ib, r = [0, 0, 0, 0]; for (let q = 0; q < 4; q++) { const o = (ib + q - 1) * LW + ia; r[q] = cr(B[o - 1], B[o], B[o + 1], B[o + 2], fu); } return cr(r[0], r[1], r[2], r[3], fv); };
  const bic = (x, z) => Math.max(bic0(x, z), c8(x, z) + 0.02);
  const RV = new Float64Array(W * W), GK = new Float64Array(W * W), BY = new Float64Array(W * W), NX = new Float64Array(W * W), NY = new Float64Array(W * W), NZ = new Float64Array(W * W);
  const NSD = dbg ? new Float32Array(W * W * 3) : null, OFF = new Float64Array(W * W), PX = new Float64Array(W * W), PY = new Float64Array(W * W), PZ = new Float64Array(W * W), G = new Float64Array(W * W), UX = new Float64Array(W * W), UZ = new Float64Array(W * W), CV = new Float64Array(W * W);
  for (let b = 0; b < W; b++) for (let a = 0; a < W; a++) {
    const k = b * W + a, x = X0 + (a - 1) * s, z = Z0 + (b - 1) * s, ug = (x - X0) / GS + 2, vg = (z - Z0) / GS + 2, d = Math.max(Math.abs(x), Math.abs(z));
    UX[k] = x; UZ[k] = z; G[k] = bil(nd.g, 9, ug, vg) * sstep(WIN0, WIN1, d); if (G[k] > 0) CV[k] = bil(nd.cv, 9, ug, vg);
  }
  /* kept cells (vertex a, b = 1..n: the tile's own), and the vertices that need a position: those of kept cells and their neighbours (the normals) */
  const kept = new Uint8Array(n * n), need = new Uint8Array(W * W), map = new Int32Array(W * W).fill(-1);
  let nc = 0;
  for (let b = 0; b < n; b++) for (let a = 0; a < n; a++) {
    const k = (b + 1) * W + a + 1;
    if (G[k] > 0 || G[k + 1] > 0 || G[k + W] > 0 || G[k + W + 1] > 0) { kept[b * n + a] = 1; nc++; for (let q = 0; q < 4; q++) { const v = k + (q & 1) + (q >> 1) * W; for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) need[v + dz * W + dx] = 1; } }
  }
  if (!nc) return null;
  /* tile border lines: every border vertex lies on the straight line between the 0.5 m points of its border (the coarsest tier's vertices), whatever n: a finer neighbour's extra points then lie exactly on the coarser one's edge, no T-junction gap. The 0.5 m points are needed even where no cell of this tile is drawn */
  const ST = n >> 4, bpos = (sd, q) => sd === 0 ? W + q + 1 : sd === 1 ? (n + 1) * W + q + 1 : sd === 2 ? (q + 1) * W + 1 : (q + 1) * W + n + 1;
  for (let sd = 0; sd < 4; sd++) for (let q = 0; q <= n; q++) if (need[bpos(sd, q)] && q % ST) { need[bpos(sd, q - (q % ST))] = 1; need[bpos(sd, q - (q % ST) + ST)] = 1; }
  for (let b = 0; b < W; b++) for (let a = 0; a < W; a++) {
    const k = b * W + a;
    if (!need[k]) continue;
    const x = UX[k], z = UZ[k], u = x - X0 + LO, v = z - Z0 + LO, ia = Math.floor(u), ib = Math.floor(v), fu = u - ia, fv = v - ib;
    const y = bic(x, z), c0 = ib * LW + ia;
    let ax = (nx[c0] * (1 - fu) + nx[c0 + 1] * fu) * (1 - fv) + (nx[c0 + LW] * (1 - fu) + nx[c0 + LW + 1] * fu) * fv, ay = (ny[c0] * (1 - fu) + ny[c0 + 1] * fu) * (1 - fv) + (ny[c0 + LW] * (1 - fu) + ny[c0 + LW + 1] * fu) * fv, az = (nz[c0] * (1 - fu) + nz[c0 + 1] * fu) * (1 - fv) + (nz[c0 + LW] * (1 - fu) + nz[c0 + LW + 1] * fu) * fv;
    const l = Math.hypot(ax, ay, az); ax /= l; ay /= l; az /= l;
    const g = G[k];
    /* the relief's resolution is the coarse tier's (0.5 m) on the tile border lines and eases to this tile's over 0.6 m: whatever tier the neighbour is in, the border vertices are the same bit for bit */
    const fx = x - Math.floor(x / TILE) * TILE, fz = z - Math.floor(z / TILE) * TILE, dB = Math.min(fx, TILE - fx, fz, TILE - fz), res = TIERS[1].h + (h - TIERS[1].h) * sstep(0, 0.6, dB);
    /* the push goes along the smooth normal; where the relief changes faster than the grid steps that would fold the surface, so the relief's slope along the face is limited to GMAX (forward differences at a fixed 5 cm along the base, so the factor is a function of the position alone, whatever the tile's n) */
    let off = 0;
    if (g > 0) {
      const cv = CV[k], r0 = rockFineH(x, z, y, cv, res, seed), yx = bic(x + DL, z), yz = bic(x, z + DL), gr = Math.hypot((rockFineH(x + DL, z, yx, cv, res, seed) - r0) / Math.hypot(DL, yx - y), (rockFineH(x, z + DL, yz, cv, res, seed) - r0) / Math.hypot(DL, yz - y)), psi = Math.min(1, GMAX / (gr + 1e-9));
      RV[k] = floorR(r0 * psi) * sstep(0, TAPER, dB); /* the relief eases in from the tile border lines: there only the smooth push stands (it never folds), so the relax below may take the relief of any other vertex away */
      off = g * (LIFT + RV[k]);
    }
    BY[k] = y; NX[k] = ax; NY[k] = ay; NZ[k] = az;
    GK[k] = g; OFF[k] = off; PX[k] = x + ax * off; PY[k] = y + ay * off; PZ[k] = z + az * off; if (dbg) NSD.set([x, y, z], k * 3);
  }
  for (let sd = 0; sd < 4; sd++) for (let q = 0; q <= n; q++) {
    const m = q % ST, k = bpos(sd, q); if (!m || !need[k]) continue;
    const p0 = bpos(sd, q - m), p1 = bpos(sd, q - m + ST), t = m / ST;
    /* the base, the push direction and the push are interpolated (not the final position): the chord is this tile's base surface, which the relax below measures folds against */
    const L = (A) => A[p0] + (A[p1] - A[p0]) * t;
    BY[k] = L(BY); NX[k] = L(NX); NY[k] = L(NY); NZ[k] = L(NZ); OFF[k] = L(OFF); PX[k] = UX[k] + NX[k] * OFF[k]; PY[k] = BY[k] + NY[k] * OFF[k]; PZ[k] = UZ[k] + NZ[k] * OFF[k]; if (dbg) NSD[k * 3 + 1] = BY[k];
  }
  /* relax: a cell triangle turned over (or squeezed to a tenth) against the same triangle before the push gets its three vertices' push halved, up to 4 rounds. Vertices on the tile border lines keep their value
     (both tiles must agree on them), the others follow the triangles of this tile only */
  const SC = new Float64Array(W * W).fill(1), onB = k => { const a = k % W, b = (k / W) | 0; return a === 1 || a === n + 1 || b === 1 || b === n + 1; };
  for (let it = 0; it < 12; it++) {
    let any = false;
    const tri = (p, q, r) => {
      const u1 = [PX[q] - PX[p], PY[q] - PY[p], PZ[q] - PZ[p]], w1 = [PX[r] - PX[p], PY[r] - PY[p], PZ[r] - PZ[p]], u0 = [UX[q] - UX[p], BY[q] - BY[p], UZ[q] - UZ[p]], w0 = [UX[r] - UX[p], BY[r] - BY[p], UZ[r] - UZ[p]];
      const n1 = [u1[1] * w1[2] - u1[2] * w1[1], u1[2] * w1[0] - u1[0] * w1[2], u1[0] * w1[1] - u1[1] * w1[0]], n0 = [u0[1] * w0[2] - u0[2] * w0[1], u0[2] * w0[0] - u0[0] * w0[2], u0[0] * w0[1] - u0[1] * w0[0]];
      if (n1[0] * n0[0] + n1[1] * n0[1] + n1[2] * n0[2] > 0.01 * Math.hypot(...n0) ** 2) return;
      /* the relief goes first; if the triangle still folds (a concave base: the offset surface closes in) the whole push of the vertex shrinks. Border-line vertices stay (both tiles agree on them) */
      for (const v of [p, q, r]) { if (onB(v)) continue; if (RV[v] !== 0 && it < 6) RV[v] *= 0.5; else { RV[v] = 0; SC[v] *= 0.5; } OFF[v] = GK[v] * (LIFT * SC[v] + RV[v]); PX[v] = UX[v] + NX[v] * OFF[v]; PY[v] = BY[v] + NY[v] * OFF[v]; PZ[v] = UZ[v] + NZ[v] * OFF[v]; any = true; }
    };
    for (let b = 0; b < n; b++) for (let a = 0; a < n; a++) { if (!kept[b * n + a]) continue; const k = (b + 1) * W + a + 1; tri(k, k + W, k + 1); tri(k + 1, k + W, k + W + 1); }
    if (!any) break;
  }
  let nv = 0;
  for (let b = 0; b < n; b++) for (let a = 0; a < n; a++) if (kept[b * n + a]) { const k = (b + 1) * W + a + 1; for (const q of [k, k + 1, k + W, k + W + 1]) if (map[q] < 0) map[q] = nv++; }
  /* skirt edges: a cell side without a kept cell beside it */
  const sk = new Int32Array(W * W).fill(-1), edges = [];
  const isK = (a, b) => a >= 0 && b >= 0 && a < n && b < n && kept[b * n + a] === 1;
  for (let b = 0; b < n; b++) for (let a = 0; a < n; a++) {
    if (!kept[b * n + a]) continue;
    const k = (b + 1) * W + a + 1;
    if (!isK(a, b - 1)) edges.push([k, k + 1]);
    if (!isK(a, b + 1)) edges.push([k + W, k + W + 1]);
    if (!isK(a - 1, b)) edges.push([k, k + W]);
    if (!isK(a + 1, b)) edges.push([k + 1, k + W + 1]);
  }
  let ns = 0; for (const [p, q] of edges) for (const v of [p, q]) if (sk[v] < 0) sk[v] = nv + ns++;
  const NVt = nv + ns, pos = new Float32Array(NVt * 3), nor = new Float32Array(NVt * 3), col = new Float32Array(NVt * 3), uv = new Float32Array(NVt * 2);
  /* colours on 1 m nodes (a = 0..10 at X0 + (a - 1)), bilinear: the chunks' layer colour of the base surface */
  const CW = 11, C = new Float32Array(CW * CW * 3), Bs = (x, z) => lakeSurf(E, x, z, S.M(x, z)), Y = E.lyr;
  for (let b = 0; b < CW; b++) for (let a = 0; a < CW; a++) {
    const x = X0 + (a - 1) * CS, z = Z0 + (b - 1) * CS, e2 = 24, sl2 = Math.hypot(Bs(x + e2, z) - Bs(x - e2, z), Bs(x, z + e2) - Bs(x, z - e2)) / (2 * e2);
    const q = layerCol(Bs(x, z) + Y.L0, sl2, Y.expo(x, z), layerN(x, z), Y, Y.scree ? Y.scree(x, z) : 0, strataW(x, z));
    C.set(q.length > 3 ? [q[0], q[1], q[2]] : q, (b * CW + a) * 3);
  }
  let lo = 1e9, hi = -1e9;
  for (let b = 0; b < W; b++) for (let a = 0; a < W; a++) {
    const k = b * W + a, o = map[k];
    if (o < 0) continue;
    pos[o * 3] = PX[k]; pos[o * 3 + 1] = PY[k]; pos[o * 3 + 2] = PZ[k];
    /* normal: the displaced neighbours (the margin ring gives border vertices theirs) */
    const ax = PX[k + 1] - PX[k - 1], ay = PY[k + 1] - PY[k - 1], az = PZ[k + 1] - PZ[k - 1], bx = PX[k + W] - PX[k - W], by = PY[k + W] - PY[k - W], bz = PZ[k + W] - PZ[k - W];
    let cx = by * az - bz * ay, cy = bz * ax - bx * az, cz = bx * ay - by * ax; const l = Math.hypot(cx, cy, cz) || 1;
    if (cy < 0) { cx = -cx; cy = -cy; cz = -cz; }
    nor[o * 3] = cx / l; nor[o * 3 + 1] = cy / l; nor[o * 3 + 2] = cz / l;
    uv[o * 2] = 0.5 + UX[k] / 900; uv[o * 2 + 1] = 0.5 - UZ[k] / 900;
    const cu = (UX[k] - X0) / CS + 1, cvv = (UZ[k] - Z0) / CS + 1, ci = Math.floor(cu), cj = Math.floor(cvv), fu = cu - ci, fv = cvv - cj;
    for (let c = 0; c < 3; c++) {
      const c00 = C[(cj * CW + ci) * 3 + c], c10 = C[(cj * CW + ci + 1) * 3 + c], c01 = C[((cj + 1) * CW + ci) * 3 + c], c11 = C[((cj + 1) * CW + ci + 1) * 3 + c];
      col[o * 3 + c] = (c00 * (1 - fu) + c10 * fu) * (1 - fv) + (c01 * (1 - fu) + c11 * fu) * fv;
    }
    if (PY[k] < lo) lo = PY[k]; if (PY[k] > hi) hi = PY[k];
  }
  for (let k = 0; k < W * W; k++) {
    const o = sk[k]; if (o < 0) continue;
    const p = map[k];
    pos[o * 3] = pos[p * 3]; pos[o * 3 + 1] = pos[p * 3 + 1]; pos[o * 3 + 2] = pos[p * 3 + 2];
    /* into the rock: against the face normal */
    pos[o * 3] -= nor[p * 3] * SK; pos[o * 3 + 1] -= nor[p * 3 + 1] * SK; pos[o * 3 + 2] -= nor[p * 3 + 2] * SK;
    for (let c = 0; c < 3; c++) { nor[o * 3 + c] = nor[p * 3 + c]; col[o * 3 + c] = col[p * 3 + c]; }
    uv[o * 2] = uv[p * 2]; uv[o * 2 + 1] = uv[p * 2 + 1];
    if (pos[o * 3 + 1] < lo) lo = pos[o * 3 + 1];
  }
  const nt = nc * 2 + edges.length * 2, I = NVt > 65535 ? new Uint32Array(nt * 3) : new Uint16Array(nt * 3);
  let t = 0;
  for (let b = 0; b < n; b++) for (let a = 0; a < n; a++) {
    if (!kept[b * n + a]) continue;
    const k = (b + 1) * W + a + 1, p = map[k], q = map[k + 1], r = map[k + W], u = map[k + W + 1];
    I[t++] = p; I[t++] = r; I[t++] = q; I[t++] = q; I[t++] = r; I[t++] = u;
  }
  for (const [p, q] of edges) { const a = map[p], b = map[q], c = sk[p], d = sk[q]; I[t++] = a; I[t++] = c; I[t++] = b; I[t++] = b; I[t++] = c; I[t++] = d; }
  const r = { i, j, tier, n, nv: NVt, nt, pos, nor, col, uv, idx: I, lo, hi };
  if (dbg) { /* for the checks: the vertex of each border position (W, E, N, S: n + 1 each, -1 where not drawn), the push and the rim weight of every vertex */
    r.bd = [0, 1, 2, 3].map(sd => Int32Array.from({ length: n + 1 }, (_, q) => map[sd === 0 ? (1) * W + q + 1 : sd === 1 ? (n + 1) * W + q + 1 : sd === 2 ? (q + 1) * W + 1 : (q + 1) * W + n + 1]));
    r.base = new Float32Array(NVt * 3); /* the undisplaced vertices */ for (let k = 0; k < W * W; k++) if (map[k] >= 0) r.base.set(NSD.subarray(k * 3, k * 3 + 3), map[k] * 3);
    r.nreal = nv; r.ncell = nc; r.off = new Float32Array(NVt); r.g = new Float32Array(NVt);
    for (let k = 0; k < W * W; k++) if (map[k] >= 0) { r.off[map[k]] = OFF[k]; r.g[map[k]] = G[k]; }
  }
  return r;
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
    out.push({ key: key(i, j, tier), i, j, tier, d, pri: d + (ch < 0.3 ? 40 : 0) + (cosI < 0.2 ? 20 : 0), est: Math.round(info.n[tier] * info.n[tier] * 2.1) });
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
