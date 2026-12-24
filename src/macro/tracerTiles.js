/* The rock tiles in Render mode (tracer.js): pure arrays, so node proves it (tools/graph/macro-tracer-tiles-check.mjs).
   Within 80 m of the render camera the same tiles as Live (rockTiles.js: 0.25 m spacing along the face to 25 m, 0.5 m to 80 m, the view and facing cull of tilesWanted, nearest first up to TRI_CAP triangles) are built
   (buildTile, the same bits as the workers') and merged into one geometry. The 1.2 m chunk under them is sunk (sinkChunks), as in Live. */
import { TILE, tileInfo, buildTile, tilesWanted, tileG } from './rockTiles.js';
export const TRI_CAP = 900000; /* triangles of the tile geometry at most (about 700 k are wanted at the worst camera) */
/* the tiles' colour goes on at most TILE_PAGES atlases of TILE_ATLAS_PX (RGBA8, 64 MB each). 4096 and not more: the tracer copies every texture into pages as large as the largest texture (vendor/gpt AtlasTexture), so one 8192 map made
   all its pages 256 MB. TILE_VIS_R: the margin round the frame (m) in which a tile triangle still counts as seen: with the 40 m of the far ground everything near the camera did, and two thirds of the texels lay out of the picture */
export const TILE_ATLAS_PX = 4096, TILE_PAGES = 2, TILE_VIS_R = 4;
/* bytes on the graphics card while Render runs: the baked pages and the tracer's copies of them (the depth buffer of a bake is freed after it) */
export const tileBytes = pages => 2 * pages * TILE_ATLAS_PX * TILE_ATLAS_PX * 4;

/* E: { S, grid, world, lyr }; p: the render camera { x, y, z }; dir: { x, z } its unit heading */
export function buildTileSet(E, p, dir, cap = TRI_CAP) {
  const info = new Map(), rockAt = (i, j) => { const k = i + ':' + j; let v = info.get(k); if (v === undefined) info.set(k, v = tileInfo(E, i, j)); return v; };
  const want = tilesWanted(p.x, p.y, p.z, dir.x, dir.z, (x, z) => E.S.M(x, z), rockAt, null), dd = t => Math.hypot((t.i + 0.5) * TILE - p.x, (t.j + 0.5) * TILE - p.z);
  want.sort((a, b) => dd(a) - dd(b));
  const built = [];
  let nt = 0, nv = 0;
  for (const t of want) { const r = buildTile(E, t.i, t.j, t.tier); if (!r) continue; if (nt + r.nt > cap) break; built.push(r); nt += r.nt; nv += r.nv; }
  const pos = new Float32Array(nv * 3), nor = new Float32Array(nv * 3), col = new Float32Array(nv * 3), uv = new Float32Array(nv * 2), cf = new Float32Array(nv * 3), idx = new Uint32Array(nt * 3);
  let vo = 0, to = 0;
  for (const r of built) { pos.set(r.pos.subarray(0, r.nv * 3), vo * 3); nor.set(r.nor.subarray(0, r.nv * 3), vo * 3); col.set(r.col.subarray(0, r.nv * 3), vo * 3); uv.set(r.uv.subarray(0, r.nv * 2), vo * 2); for (let k = 0; k < r.nt * 3; k++) idx[to * 3 + k] = r.idx[k] + vo; vo += r.nv; to += r.nt; }
  const have = new Set(built.map(r => r.i + ':' + r.j)), gf = new Map();
  for (const r of built) gf.set(r.i + ':' + r.j, tileG(E, r.i, r.j));
  let dmin = 1e9; for (let v = 0; v < nv; v++) dmin = Math.min(dmin, Math.hypot(pos[v * 3] - p.x, pos[v * 3 + 1] - p.y, pos[v * 3 + 2] - p.z));
  return { dmin, pos, nor, col, uv, cf, idx, nt, nv, tiles: built.length, want: want.length, have, gf, list: built.map(r => ({ i: r.i, j: r.j, tier: r.tier })), bytes: pos.byteLength + nor.byteLength + col.byteLength + uv.byteLength + cf.byteLength + idx.byteLength };
}

/* The chunk under the tiles goes down (rockTiles.js chunkSink, the same rule as Live): for the 1.2 m chunks of the list (chunk s has its NV vertices at s * NV in pos) every vertex with a built tile and a weight of GSINK or more on all four cells round
   it drops SINKC m or more (further on tall cells). Triangles are not dropped (dropping the vertical riser of a cliff step left rays a gap: 1.5 % of the rays at G3 went through into the back of the next wall): the sunk chunk lies under the tile, it never z-fights
   with it and never pokes through. Returns the number of lowered grid vertices. */
import { chunkSink } from './rockTiles.js';
export function sinkChunks(ts, chunks, pos, NVc, NCc, ox, oz) {
  let n = 0;
  if (!ts || !ts.tiles) return n;
  const gOf = (i, j) => ts.gf.get(i + ':' + j) ?? null;
  chunks.forEach((c, s) => { if (c.size > 40) return; const P = pos.subarray(s * NVc * 3, (s + 1) * NVc * 3), Y0 = new Float32Array(NVc); for (let v = 0; v < NVc; v++) Y0[v] = P[v * 3 + 1]; n += chunkSink(c, P, Y0, ox, oz, NCc, ts.have, gOf); });
  return n;
}

/* the tiles' own atlas tiers (planSteep option tile.tiers): [slant reach m, patch cell m, texels per metre]. Seen triangles: 18 geometric tiers from the nearest rock to 90 m, each at the density of one picture pixel at its NEAR edge
   (1 / pixelAt(edge, W), at most 600 a metre), the patch cell 0.35 of the reach so a patch spans little more than a factor 1.35 in distance (the waste of a patch is the square of that); out of view: one coarse tier (4 a metre).
   W: the picture width in pixels at a 35 mm lens (tracer.js Wp). */
import { pixelAt } from './tracerPlan.js';
export function tileTiers(dmin, W, dmax = 90, n = 18) {
  const e0 = Math.max(0.6, dmin), R = Math.pow(dmax / e0, 1 / n), t = [];
  for (let i = 0, e = e0; i < n; i++, e *= R) t.push([e * R, Math.max(1, Math.min(12, e * R * 0.35)), Math.min(600, 1 / pixelAt(e, W))]);
  t.push([Infinity, 12, 4]);
  return t;
}
