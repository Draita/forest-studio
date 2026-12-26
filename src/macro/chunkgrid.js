/* Chunk geometry (plan 2b). Pure (Node and browser): one 33^2 terrain chunk plus a skirt (10 m or half a cell, so LOD T-junction cracks stay covered), written into caller arrays, and the shared index.
   Vertex order: 33*33 grid (row z, column x), then 4 skirt rows of 33 (north z0, south z1, west x0, east x1), each a copy of its edge vertex dropped sk m. */
import { layerCol, layerN, strataW } from './field.js';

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

const H2 = (NC + 2) * (NC + 2);
/* M(x, z) height fn; Y = MF.lyr (layer inputs: treeline, snowline, cover, L0, expo(x, z)); out = { pos, nor, col, uv } typed arrays of NV vertices.
   Returns [minY, maxY] of the grid (skirt excluded). */
export function buildChunk(M, Y, x0, z0, size, out) {
  const g = buildChunkG(M, Y, x0, z0, size, out);
  for (;;) { const r = g.next(); if (r.done) return r.value; }
}
/* the same build as a generator that yields after every row of the height buffer and of the vertices (35 + 33 rows): chunks.js places a window chunk a few ms per frame (a pass can take 15-40 ms in one go).
   One code path: buildChunk above drives it to the end, so the numbers are the same bit for bit. Its own height buffer, as another build may run between two slices. */
export function* buildChunkG(M, Y, x0, z0, size, out) {
  const hbuf = new Float32Array(H2), D = new Float64Array(H2); /* D: the same heights unrounded, for the normals */
  /* normals: central differences of M with the same step in every chunk, so neighbours (and LODs) agree on the shared edge */
  const c = size / (NC - 1), e = Math.min(c, 8), sk = Math.max(SKIRT, c * 0.5), { pos, nor, col, uv } = out;
  let mn = 1e9, mx = -1e9;
  for (let j = 0; j < NC + 2; j++) { for (let i = 0; i < NC + 2; i++) { const q = j * (NC + 2) + i; hbuf[q] = D[q] = M(x0 + (i - 1) * c, z0 + (j - 1) * c); if (M.nor) D[q] = M.raw; } yield; }
  /* cells up to 8 m: the normal's four taps are the neighbours' own points (the same doubles, asked for each), so their heights are not worked out again: four of five height calls less */
  const M1 = (x, z, i, j) => (x === x0 + i * c && z === z0 + j * c ? D[(j + 1) * (NC + 2) + i + 1] : (M.nor ?? M)(x, z)); /* M.nor: the heights the normals follow, where they are not the drawn ones (chunkFill.js, under the window's strip) */
  const h = (i, j) => hbuf[(j + 1) * (NC + 2) + i + 1];
  for (let j = 0; j < NC; j++) { yield; for (let i = 0; i < NC; i++) {
    const p = j * NC + i, x = x0 + i * c, z = z0 + j * c, y = h(i, j), gx = (M1(x + e, z, i + 1, j) - M1(x - e, z, i - 1, j)) / (2 * e), gz = (M1(x, z + e, i, j + 1) - M1(x, z - e, i, j - 1)) / (2 * e), l = Math.hypot(gx, 1, gz);
    pos[p * 3] = x; pos[p * 3 + 1] = y; pos[p * 3 + 2] = z;
    nor[p * 3] = -gx / l; nor[p * 3 + 1] = 1 / l; nor[p * 3 + 2] = -gz / l;
    const B = M.base || M, e2 = 24, sl2 = Math.hypot(B(x + e2, z) - B(x - e2, z), B(x, z + e2) - B(x, z - e2)) / (2 * e2); /* layer slope over ~50 m so 5-12 m gully detail does not flip snow/rock vertex by vertex */
    const q = layerCol(B(x, z) + Y.L0, sl2, Y.expo(x, z), layerN(x, z), Y, Y.scree ? Y.scree(x, z) : 0, strataW(x, z));
    col[p * 3] = q[0]; col[p * 3 + 1] = q[1]; col[p * 3 + 2] = q[2];
    uv[p * 2] = .5 + x / 900; uv[p * 2 + 1] = .5 - z / 900;
    if (y < mn) mn = y; if (y > mx) mx = y;
  } }
  const edge = [i => i, i => (NC - 1) * NC + i, i => i * NC, i => i * NC + NC - 1];
  for (let s = 0; s < 4; s++) for (let i = 0; i < NC; i++) {
    const a = edge[s](i), p = NC * NC + s * NC + i;
    pos[p * 3] = pos[a * 3]; pos[p * 3 + 1] = pos[a * 3 + 1] - sk; pos[p * 3 + 2] = pos[a * 3 + 2];
    for (let k = 0; k < 3; k++) { nor[p * 3 + k] = nor[a * 3 + k]; col[p * 3 + k] = col[a * 3 + k]; }
    uv[p * 2] = uv[a * 2]; uv[p * 2 + 1] = uv[a * 2 + 1];
  }
  return [mn - sk, mx];
}

/* quadtree over the macro grid (root centred at (cx, cz), 10 km): leaves where dist >= 2.5 * size or at the 39 m level (1.2 m cells, only right by the camera: 5 m cells showed as flat facets on bare rock); capped at `cap` leaves (coarser instead of more) */
export const ROOT = 10000, MAXL = 8;
/* steep(x0, z0, s): the share of the square over 50 degrees (steepMap.js): a steep level-5 chunk (9.75 m cells) splits once more inside 3.8 sizes (1.2 km), its 4.9 m cells then stay under 5 pixels on screen
   gy = ground height under the camera (scene y): LOD distance uses the height above it */
/* want(x0, z0, s): true where a wanted rock tile lies on that square (rockTiles.js tileWant): only there the 1.2 m chunks reach 84 m (1.1 / 0.58 of the size); elsewhere the old ranges (0.35 / 0.45): 1.2 m cells cost 25 % more chunks for nothing where no tile sits on them */
export function selectChunks(cx, cz, px, py, pz, cap = 320, gy = 150, want = null, steep = null) {
  const dist = (x0, z0, s) => { const dx = Math.max(0, Math.abs(x0 + s / 2 - px) - s / 2), dz = Math.max(0, Math.abs(z0 + s / 2 - pz) - s / 2); return Math.hypot(dx, Math.max(0, py - gy), dz); };
  let leaves = [{ l: 0, i: 0, j: 0 }];
  const geo = n => { const s = ROOT / (1 << n.l); return [cx - ROOT / 2 + n.i * s, cz - ROOT / 2 + n.j * s, s]; };
  for (let lim = MAXL; lim >= 0; lim--) {
    const out = []; let ok = true;
    const rec = n => { const [x0, z0, s] = geo(n); if (n.l < lim && dist(x0, z0, s) < (n.l >= 7 ? (want && want(x0, z0, s) ? 1e9 : 0.35) : n.l >= 6 ? (want && want(x0, z0, s) ? 1e9 : 0.45) : n.l >= 5 ? 1.5 : n.l >= 4 ? 2 : 2.5) * s) for (let b = 0; b < 4; b++) rec({ l: n.l + 1, i: n.i * 2 + (b & 1), j: n.j * 2 + (b >> 1) }); else out.push(n); };
    rec(leaves[0]);
    if (out.length <= cap || lim === 0) { leaves = out; break; }
  }
  /* steep rock: the nearest steep level-5 leaves (inside 3.8 sizes = 1.2 km) split once more while the leaf cap has room: the camera's own detail levels are never given up for it */
  if (steep) {
    const cand = []; for (const n of leaves) if (n.l === 5) { const [x0, z0, s] = geo(n), d = dist(x0, z0, s); if (d < 3.8 * s && steep(x0, z0, s) > 0.2) cand.push([d, n]); }
    cand.sort((a, b) => a[0] - b[0]); let room = cap - leaves.length; const gone = new Set();
    for (const [, n] of cand) { if (room < 3) break; room -= 3; gone.add(n); for (let b = 0; b < 4; b++) leaves.push({ l: 6, i: n.i * 2 + (b & 1), j: n.j * 2 + (b >> 1) }); }
    if (gone.size) leaves = leaves.filter(n => !gone.has(n));
  }
  return leaves.map(n => { const [x0, z0, s] = geo(n); return { k: n.l + ':' + n.i + ':' + n.j, x0, z0, size: s, d: dist(x0, z0, s) }; }).sort((a, b) => a.d - b.d);
}

/* the coarse cover: every level-BASEL chunk of the 10 km (64 of 1250 m), wanted until the selection's chunks over it are live, so no frame looks into the mountains (same fields as selectChunks; the key has a b: a selected chunk of that level is another mesh) */
export const BASEL = 3;
export function baseChunks(cx, cz, px, py, pz, gy = 150) {
  const s = ROOT / (1 << BASEL), out = [];
  for (let j = 0; j < 1 << BASEL; j++) for (let i = 0; i < 1 << BASEL; i++) {
    const x0 = cx - ROOT / 2 + i * s, z0 = cz - ROOT / 2 + j * s, dx = Math.max(0, Math.abs(x0 + s / 2 - px) - s / 2), dz = Math.max(0, Math.abs(z0 + s / 2 - pz) - s / 2);
    out.push({ k: 'b' + BASEL + ':' + i + ':' + j, x0, z0, size: s, d: Math.hypot(dx, Math.max(0, py - gy), dz), base: true });
  }
  return out;
}

/* the wanted set: the selection plus every cover chunk that some selected chunk over it still misses (live: key -> item) */
export function wantWithBases(sel, bases, live) {
  const over = (a, b) => a.x0 < b.x0 + b.size && b.x0 < a.x0 + a.size && a.z0 < b.z0 + b.size && b.z0 < a.z0 + a.size;
  return sel.concat(bases.filter(b => sel.some(w => over(w, b) && !live.has(w.k))));
}

/* Pure mesh bookkeeping for the chunk pool (Node-testable). Items are meshes ({ userData }); each is in exactly one place: `free` (a Set) or `live` (key -> item).
   A live item whose key is no longer wanted is a placeholder (userData.old) until every wanted chunk overlapping it is live. A full pool evicts the farthest placeholder, never stalls. */
const overlap = (a, b) => a.x0 < b.x0 + b.size && b.x0 < a.x0 + a.size && a.z0 < b.z0 + b.size && b.z0 < a.z0 + a.size;
export function makeBook(items) {
  const live = new Map(), free = new Set(items);
  let want = [], keys = new Set();
  const drop = (k, m) => { live.delete(k); free.add(m); m.userData.old = false; };
  const covered = c => !want.some(w => overlap(w, c) && !live.has(w.k));
  return {
    live, free, get want() { return want; },
    /* new selection: returns the items to hide (released placeholders) */
    retarget(w) {
      want = w; keys = new Set(w.map(c => c.k));
      for (const m of live.values()) m.userData.old = !keys.has(m.userData.c.k);
      return this.sweep();
    },
    sweep() {
      const gone = [];
      for (const [k, m] of live) if (m.userData.old && covered(m.userData.c)) (drop(k, m), gone.push(m));
      return gone;
    },
    /* a mesh for chunk c, or null when the pool is all wanted chunks */
    take(c) {
      let m = free.values().next().value;
      if (m) free.delete(m);
      else {
        let best = -1;
        for (const [k, q] of live) if (q.userData.old && q.userData.c.d > best) (best = q.userData.c.d, m = q);
        if (!m) return null;
        live.delete(m.userData.c.k);
      }
      m.userData.old = false; m.userData.c = c;
      live.set(c.k, m);
      return m;
    },
    reset() { const a = [...live.values()]; live.clear(); a.forEach(m => (m.userData.old = false, free.add(m))); return a; },
  };
}
