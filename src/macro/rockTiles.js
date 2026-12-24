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

export const TILE = 8, TIERS = [{ h: 0.25, r: 25 }, { h: 0.5, r: 80 }], CAP = 400000, NMIN = 8, NMAX = 128, HYST = 8;
export const LIFT = 0.45, FLOOR = -0.4, SK = 0.35;
const CELL_H = 1.2, WIN0 = 520, WIN1 = 600, NS = 0.5, GS = 2, CS = 1;
const key = (i, j, t) => i + ':' + j + ':' + t;
export const tileKey = key;
/* the push, never under FLOOR (soft: no flat bottoms) */
const floorR = r => (r > FLOOR + 0.1 ? r : FLOOR + 0.1 * Math.exp((r - FLOOR - 0.1) / 0.1));
const pow2 = v => { let n = NMIN; while (n < v && n < NMAX) n *= 2; return n; };
export const nFor = (smax, h) => pow2((TILE * Math.hypot(1, 1.15 * smax)) / (1.3 * h));

/* the surface the near chunks draw (chunkFill.js Mice), at 1.2 m cells */
const surfOf = E => (x, z) => { const m = E.S.M(x, z), ls = lakeSurf(E, x, z, m); return ls !== m ? ls : bankLimit(E, x, z, m, E.S.top(x, z, CELL_H)); };

/* the 2 m nodes of a tile (index a = 0..6 at X0 + (a - 1) * 2): the rock weight g (slope as S.top, away from water), the convexity, the slope of the rock (rms, weighted by g: one cliff node must not make the whole tile fine) */
function gNodes(E, X0, Z0) {
  const { S } = E, W = 7, g = new Float64Array(W * W), cv = new Float64Array(W * W);
  let sw = 0, s2 = 0;
  for (let b = 0; b < W; b++) for (let a = 0; a < W; a++) {
    const x = X0 + (a - 1) * GS, z = Z0 + (b - 1) * GS, m = S.M(x, z), e = 4, xp = S.M(x + e, z), xm = S.M(x - e, z), zp = S.M(x, z + e), zm = S.M(x, z - e);
    const sl = Math.hypot(xp - xm, zp - zm) / (2 * e), lap = (xp + xm + zp + zm - 4 * m) / 16, d = Math.max(Math.abs(x), Math.abs(z));
    const k = b * W + a;
    g[k] = d > WIN0 - 40 && d < 5100 ? sstep(0.7, 1.05, sl) * sstep(10, 40, S.water(x, z)) : 0;
    cv[k] = sstep(0.004, 0.05, -lap);
    if (g[k] > 0.02) { sw += g[k]; s2 += g[k] * sl * sl; }
  }
  return { g, cv, smax: sw > 0 ? Math.sqrt(s2 / sw) : -1 };
}
/* null: no rock here; else { smax, n: [n of tier 0, n of tier 1] } */
export function tileInfo(E, i, j) {
  const nd = gNodes(E, i * TILE, j * TILE);
  return nd.smax < 0 ? null : { smax: nd.smax, n: [nFor(nd.smax, TIERS[0].h), nFor(nd.smax, TIERS[1].h)] };
}

const bil = (A, W, u, v) => { const a = Math.floor(u), b = Math.floor(v), fu = u - a, fv = v - b, k = b * W + a; return (A[k] * (1 - fu) + A[k + 1] * fu) * (1 - fv) + (A[k + W] * (1 - fu) + A[k + W + 1] * fu) * fv; };

/* the tile: { i, j, tier, n, nv, nt, pos, nor, col, uv, idx, lo, hi } or null when no cell is drawn */
export function buildTile(E, i, j, tier) {
  const { S } = E, h = TIERS[tier].h, X0 = i * TILE, Z0 = j * TILE, seed = E.grid.seed | 0, surf = surfOf(E);
  const nd = gNodes(E, X0, Z0);
  if (nd.smax < 0) return null;
  const n = nFor(nd.smax, h), s = TILE / n, W = n + 3;
  /* 0.5 m nodes (a = 0..20 at X0 + (a - 2) * .5) of the base height, and from them the smooth normal of every node 1..19 */
  const NW = 21, B = new Float64Array(NW * NW), nx = new Float64Array(NW * NW), ny = new Float64Array(NW * NW), nz = new Float64Array(NW * NW);
  for (let b = 0; b < NW; b++) for (let a = 0; a < NW; a++) B[b * NW + a] = surf(X0 + (a - 2) * NS, Z0 + (b - 2) * NS);
  for (let b = 1; b < NW - 1; b++) for (let a = 1; a < NW - 1; a++) {
    const k = b * NW + a, gx = (B[k + 1] - B[k - 1]) / (2 * NS), gz = (B[k + NW] - B[k - NW]) / (2 * NS), l = Math.hypot(gx, 1, gz);
    nx[k] = -gx / l; ny[k] = 1 / l; nz[k] = -gz / l;
  }
  const PX = new Float64Array(W * W), PY = new Float64Array(W * W), PZ = new Float64Array(W * W), G = new Float64Array(W * W), UX = new Float64Array(W * W), UZ = new Float64Array(W * W);
  for (let b = 0; b < W; b++) for (let a = 0; a < W; a++) {
    const x = X0 + (a - 1) * s, z = Z0 + (b - 1) * s, k = b * W + a, y = surf(x, z), un = (x - X0) / NS + 2, vn = (z - Z0) / NS + 2;
    let ax = bil(nx, NW, un, vn), ay = bil(ny, NW, un, vn), az = bil(nz, NW, un, vn);
    const l = Math.hypot(ax, ay, az); ax /= l; ay /= l; az /= l;
    const ug = (x - X0) / GS + 1, vg = (z - Z0) / GS + 1, d = Math.max(Math.abs(x), Math.abs(z));
    const g = bil(nd.g, 7, ug, vg) * sstep(WIN0, WIN1, d);
    G[k] = g; UX[k] = x; UZ[k] = z;
    let off = 0;
    if (g > 0) off = g * (LIFT + floorR(rockFineH(x, z, y, bil(nd.cv, 7, ug, vg), h, seed)));
    PX[k] = x + ax * off; PY[k] = y + ay * off; PZ[k] = z + az * off;
  }
  /* kept cells (vertex a, b = 1..n: the tile's own), compacted vertices */
  const kept = new Uint8Array(n * n), map = new Int32Array(W * W).fill(-1);
  let nv = 0, nc = 0;
  for (let b = 0; b < n; b++) for (let a = 0; a < n; a++) {
    const k = (b + 1) * W + a + 1;
    if (G[k] > 0 || G[k + 1] > 0 || G[k + W] > 0 || G[k + W + 1] > 0) {
      kept[b * n + a] = 1; nc++;
      for (const q of [k, k + 1, k + W, k + W + 1]) if (map[q] < 0) map[q] = nv++;
    }
  }
  if (!nc) return null;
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
  return { i, j, tier, n, nv: NVt, nt, pos, nor, col, uv, idx: I, lo, hi };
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
    const tier = t0 ? 0 : 1, cx = x0 + TILE / 2 - px, cz = z0 + TILE / 2 - pz;
    out.push({ key: key(i, j, tier), i, j, tier, d, pri: d + (d > TILE && cx * dx + cz * dz < 0 ? 120 : 0), est: Math.round(info.n[tier] * info.n[tier] * 1.2) });
  }
  return out.sort((a, b) => a.pri - b.pri);
}

/* ---- the bookkeeping (pure, as chunkgrid.js makeBook): live tiles with their triangles, tiles in flight, and the cap.
   retarget(wanted) -> keys to remove now (live tiles no longer wanted; a tile whose other tier of the same place is wanted stays until that one is live);
   next() -> the best wanted tile not live or in flight that still fits; add(tile) -> keys to remove (the other tier of the same place, then the farthest tiles while over the cap). */
export function makeTileBook(cap = CAP) {
  const live = new Map(), fly = new Map();
  let want = [], wk = new Set();
  const tris = () => { let s = 0; for (const v of live.values()) s += v.nt; return s; }, flying = () => { let s = 0; for (const v of fly.values()) s += v.est; return s; };
  const place = k => k.slice(0, k.lastIndexOf(':'));
  return {
    live, fly, get want() { return want; }, tris, flying,
    retarget(w) {
      want = w; wk = new Set(w.map(c => c.key));
      const wp = new Set(w.filter(c => !live.has(c.key)).map(c => place(c.key))), gone = [];
      for (const k of live.keys()) if (!wk.has(k) && !wp.has(place(k))) gone.push(k);
      for (const k of gone) live.delete(k);
      for (const k of [...fly.keys()]) if (!wk.has(k)) fly.delete(k);
      return gone;
    },
    next() {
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
      while (tris() > cap) {
        let far = null; for (const [q, v] of live) if (q !== k && (!far || v.d > far[1].d)) far = [q, v];
        if (!far) { live.delete(k); rm.push(k); break; }
        live.delete(far[0]); rm.push(far[0]);
      }
      return { ok: live.has(k), rm };
    },
    reset() { const a = [...live.keys()]; live.clear(); fly.clear(); want = []; wk = new Set(); return a; },
  };
}
