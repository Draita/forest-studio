/* Chunk geometry (plan 2b). Pure (Node and browser): one 33^2 terrain chunk plus a 10 m skirt, written into caller arrays, and the shared index.
   Vertex order: 33*33 grid (row z, column x), then 4 skirt rows of 33 (north z0, south z1, west x0, east x1), each a copy of its edge vertex dropped SKIRT m. */
import { layerCol, layerN } from './field.js';

export const NC = 33, SKIRT = 10;
export const NV = NC * NC + 4 * NC;

/* the shared index: grid triangles, then skirt quads (outward facing, double-sided material hides winding) */
export function chunkIndex() {
  const I = [];
  for (let j = 0; j < NC - 1; j++) for (let i = 0; i < NC - 1; i++) { const a = j * NC + i, b = a + 1, c = a + NC, d = c + 1; I.push(a, c, b, b, c, d); }
  const base = NC * NC, edge = [i => i, i => (NC - 1) * NC + i, i => i * NC, i => i * NC + NC - 1];
  for (let s = 0; s < 4; s++) for (let i = 0; i < NC - 1; i++) { const a = edge[s](i), b = edge[s](i + 1), c = base + s * NC + i, d = c + 1; I.push(a, c, b, b, c, d); }
  return Uint16Array.from(I);
}

const H2 = (NC + 2) * (NC + 2), hbuf = new Float32Array(H2);
/* M(x, z) height fn; Y = MF.lyr (layer inputs: treeline, snowline, cover, L0, expo(x, z)); out = { pos, nor, col, uv } typed arrays of NV vertices.
   Returns [minY, maxY] of the grid (skirt excluded). */
export function buildChunk(M, Y, x0, z0, size, out) {
  /* normals: central differences of M with the same step in every chunk, so neighbours (and LODs) agree on the shared edge */
  const c = size / (NC - 1), e = Math.min(c, 8), { pos, nor, col, uv } = out;
  let mn = 1e9, mx = -1e9;
  for (let j = 0; j < NC + 2; j++) for (let i = 0; i < NC + 2; i++) hbuf[j * (NC + 2) + i] = M(x0 + (i - 1) * c, z0 + (j - 1) * c);
  const h = (i, j) => hbuf[(j + 1) * (NC + 2) + i + 1];
  for (let j = 0; j < NC; j++) for (let i = 0; i < NC; i++) {
    const p = j * NC + i, x = x0 + i * c, z = z0 + j * c, y = h(i, j), gx = (M(x + e, z) - M(x - e, z)) / (2 * e), gz = (M(x, z + e) - M(x, z - e)) / (2 * e), l = Math.hypot(gx, 1, gz);
    pos[p * 3] = x; pos[p * 3 + 1] = y; pos[p * 3 + 2] = z;
    nor[p * 3] = -gx / l; nor[p * 3 + 1] = 1 / l; nor[p * 3 + 2] = -gz / l;
    const q = layerCol(y + Y.L0, Math.hypot(gx, gz), Y.expo(x, z), layerN(x, z), Y);
    col[p * 3] = q[0]; col[p * 3 + 1] = q[1]; col[p * 3 + 2] = q[2];
    uv[p * 2] = .5 + x / 900; uv[p * 2 + 1] = .5 - z / 900;
    if (y < mn) mn = y; if (y > mx) mx = y;
  }
  const edge = [i => i, i => (NC - 1) * NC + i, i => i * NC, i => i * NC + NC - 1];
  for (let s = 0; s < 4; s++) for (let i = 0; i < NC; i++) {
    const a = edge[s](i), p = NC * NC + s * NC + i;
    pos[p * 3] = pos[a * 3]; pos[p * 3 + 1] = pos[a * 3 + 1] - SKIRT; pos[p * 3 + 2] = pos[a * 3 + 2];
    for (let k = 0; k < 3; k++) { nor[p * 3 + k] = nor[a * 3 + k]; col[p * 3 + k] = col[a * 3 + k]; }
    uv[p * 2] = uv[a * 2]; uv[p * 2 + 1] = uv[a * 2 + 1];
  }
  return [mn - SKIRT, mx];
}

/* quadtree over the macro grid (root centred at (cx, cz), 10 km): leaves where dist >= 2.5 * size or at the 312.5 m level; capped at `cap` leaves (coarser instead of more) */
export const ROOT = 10000, MAXL = 5;
export function selectChunks(cx, cz, px, py, pz, cap = 320) {
  const dist = (x0, z0, s) => { const dx = Math.max(0, Math.abs(x0 + s / 2 - px) - s / 2), dz = Math.max(0, Math.abs(z0 + s / 2 - pz) - s / 2); return Math.hypot(dx, Math.max(0, py - 150), dz); };
  let leaves = [{ l: 0, i: 0, j: 0 }];
  const geo = n => { const s = ROOT / (1 << n.l); return [cx - ROOT / 2 + n.i * s, cz - ROOT / 2 + n.j * s, s]; };
  for (let lim = MAXL; lim >= 0; lim--) {
    const out = []; let ok = true;
    const rec = n => { const [x0, z0, s] = geo(n); if (n.l < lim && dist(x0, z0, s) < 2.5 * s) for (let b = 0; b < 4; b++) rec({ l: n.l + 1, i: n.i * 2 + (b & 1), j: n.j * 2 + (b >> 1) }); else out.push(n); };
    rec(leaves[0]);
    if (out.length <= cap || lim === 0) { leaves = out; break; }
  }
  return leaves.map(n => { const [x0, z0, s] = geo(n); return { k: n.l + ':' + n.i + ':' + n.j, x0, z0, size: s, d: dist(x0, z0, s) }; }).sort((a, b) => a.d - b.d);
}
