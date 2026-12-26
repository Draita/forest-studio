/* Render-mode colour on steep ground (tracer.js), pure arrays so node proves it (tools/graph/macro-tracer-steep-check.mjs).
   The ground colour map is baked from above, so on a face steeper than about 50 degrees one texel covers 1 / normal.y times its area: long vertical smears. Here the triangles with a face normal.y under CUT
   leave the top tiles and go into PATCHES, each projected along its own mean normal and baked into an atlas by an orthographic camera looking along that normal (tracer.js does the baking, the same groundNodes rule
   as the top bake, so the colour at a point is the same either way and there is no seam in colour).
   Why patches and not three axis groups: a projection along x or z overlaps wherever one face lies behind another (every ridge), so it needs depth slabs; a patch is one ground cell (60 m near the camera,
   240 m far) of one of four compass sectors of the face normal, so its triangles all face within about 45 degrees of the patch normal (stretch <= 1.4 on level terms), overlap inside a patch is rare, and
   patches never overlap each other in the atlas (shelf packing, a pad of PAD texels round each). Extra code is small: a group key, an average, a projection and a shelf packer. */
export const CUT = 0.64, PAD = 2;
const SPARE = 1.25; /* the rock tiles' atlases are there whatever goes in them: where the patches leave room they get up to this many times their wanted texels per metre */
export const STRETCH_BINS = [1, 1.25, 1.5, 2, 3, 5, 10, Infinity];

const unit = v => { const l = Math.hypot(v[0], v[1], v[2]) || 1; return [v[0] / l, v[1] / l, v[2] / l]; };
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

/* per triangle: the face normal (oriented with the vertex normals), its area; I may be null (triangle soup) */
export function faceData(P, N, I, nt) {
  const F = new Float32Array(nt * 3), A = new Float32Array(nt), idx = (t, k) => (I ? I[t * 3 + k] : t * 3 + k);
  for (let t = 0; t < nt; t++) {
    const a = idx(t, 0), b = idx(t, 1), c = idx(t, 2), u = [P[b * 3] - P[a * 3], P[b * 3 + 1] - P[a * 3 + 1], P[b * 3 + 2] - P[a * 3 + 2]], v = [P[c * 3] - P[a * 3], P[c * 3 + 1] - P[a * 3 + 1], P[c * 3 + 2] - P[a * 3 + 2]];
    let f = cross(u, v); const l = Math.hypot(f[0], f[1], f[2]); A[t] = l / 2; if (!l) continue; f = [f[0] / l, f[1] / l, f[2] / l];
    const nx = N[a * 3] + N[b * 3] + N[c * 3], ny = N[a * 3 + 1] + N[b * 3 + 1] + N[c * 3 + 1], nz = N[a * 3 + 2] + N[b * 3 + 2] + N[c * 3 + 2];
    if (f[0] * nx + f[1] * ny + f[2] * nz < 0) f = [-f[0], -f[1], -f[2]];
    F[t * 3] = f[0]; F[t * 3 + 1] = f[1]; F[t * 3 + 2] = f[2];
  }
  return { F, A };
}

/* o: { kind(t) (a name: triangles of different names share no patch; patch.kind), skip(t) (a steep triangle to leave in the top tiles: hidden under a rock tile), cx, cz (camera), cy (its height: then the tiers' reach is the slant distance, from the air), vis(x, y, z) (only triangles it accepts are patched), tiers: [reach m, patch cell m, wanted px per metre, atlas px (default PX) (the largest; a 5th element true makes it the smallest of a row of sizes that holds the patches at the wanted density)] nearest first, PX: 4096 }
   returns { atlases: [one per tier], steep: Uint8Array per triangle (1 = steep, in a patch) }, each atlas { PX, dens, patches: [...], tris: [triangle ids in patch order], verts: n, uv, tan } */
export function planSteep(P, N, I, nt, o) {
  const { cx, cz, cy, vis, back = false, PX = 4096, tiers = [[70, 24, 24], [400, 60, 6], [Infinity, 240, 0.6]], tile = null } = o, { F, A } = faceData(P, N, I, nt), idx = (t, k) => (I ? I[t * 3 + k] : t * 3 + k);
  const steep = new Uint8Array(nt), keyOf = new Map(), cen = t => { let x = 0, y = 0, z = 0; for (let k = 0; k < 3; k++) { const v = idx(t, k); x += P[v * 3]; y += P[v * 3 + 1]; z += P[v * 3 + 2]; } return [x / 3, z / 3, y / 3]; };
  const tkeys = new Map(); /* the rock tiles' own patches (tile: { force(t), tiers: [[reach m, patch cell m, texels per metre]], px }): every forced triangle is patched, seen or not (the chunk under it is gone), at the density of its distance; out of view at the coarsest */
  for (let t = 0; t < nt; t++) {
    const forced = tile && tile.force(t);
    if (!A[t] || (!forced && (F[t * 3 + 1] >= CUT || (o.skip && o.skip(t))))) continue;
    const [x, z, y] = cen(t);
    if (forced) {
      const sl = Math.hypot(x - cx, z - cz, (cy ?? y) - y), facing = cy === undefined || (F[t * 3] * (cx - x) + F[t * 3 + 1] * (cy - y) + F[t * 3 + 2] * (cz - z)) / (sl || 1) > -0.08, tv = tile.vis ?? vis, seen = facing && (!tv || tv(x, y, z) || [0, 1, 2].some(k => { const v = idx(t, k); return tv(P[v * 3], P[v * 3 + 1], P[v * 3 + 2]); })), ti = seen ? Math.max(0, tile.tiers.findIndex(q => sl < q[0])) : tile.tiers.length - 1, tq = tile.tiers[ti], cell = tq[1], sec = Math.floor((Math.atan2(F[t * 3 + 2], F[t * 3]) + Math.PI * 1.25) / (Math.PI / 2)) % 4, key = ti + ':' + Math.floor(x / cell) + ',' + Math.floor(z / cell) + ',' + Math.floor(y / cell) + ',' + sec;
      steep[t] = 1;
      let g = tkeys.get(key); if (!g) tkeys.set(key, (g = { atlas: -1, k: tq[2], seen: seen && cy !== undefined, tris: [], nx: 0, ny: 0, nz: 0 }));
      g.tris.push(t); g.nx += F[t * 3] * A[t]; g.ny += F[t * 3 + 1] * A[t]; g.nz += F[t * 3 + 2] * A[t];
      continue;
    }
    if (vis && !vis(x, y, z) && ![0, 1, 2].some(k => { const v = idx(t, k); return vis(P[v * 3], P[v * 3 + 1], P[v * 3 + 2]); })) continue; // out of view (centroid and all three corners): it stays in the top tiles
    if (back && cy !== undefined) { const ex = cx - x, ey = cy - y, ez = cz - z, el = Math.hypot(ex, ey, ez) || 1; if ((F[t * 3] * ex + F[t * 3 + 1] * ey + F[t * 3 + 2] * ez) / el < -0.05 && el > 60) continue; } // turned away from the camera: the top tiles
    steep[t] = 1;
    const far = cy === undefined ? Math.max(Math.abs(x - cx), Math.abs(z - cz)) : Math.hypot(x - cx, z - cz, cy - y), tier = tiers.findIndex(q => far < q[0]), cell = tiers[tier][1], sec = Math.floor((Math.atan2(F[t * 3 + 2], F[t * 3]) + Math.PI * 1.25) / (Math.PI / 2)) % 4;
    const kn = o.kind ? o.kind(t) : '', key = kn + tier + ':' + Math.floor(x / cell) + ',' + Math.floor(z / cell) + ',' + sec;
    let g = keyOf.get(key); if (!g) keyOf.set(key, (g = { atlas: tier, kind: kn, tris: [], nx: 0, ny: 0, nz: 0 }));
    g.tris.push(t); g.nx += F[t * 3] * A[t]; g.ny += F[t * 3 + 1] * A[t]; g.nz += F[t * 3 + 2] * A[t];
  }
  const atlases = tiers.map(q => ({ PX: q[3] || PX, auto: !!q[4], dens: q[2], patches: [], tris: [] }));
  if (tile) atlases.push({ PX: tile.px || PX, auto: false, dens: 1, tile: true, patches: [], tris: [] }); /* dens: each patch has its own texels per metre k (fr, fu: the share of them along its axes, foreshort), a common factor scales them all to what tile.pages atlases hold, SPARE at most */
  for (const g of [...keyOf.values(), ...tkeys.values()]) {
    const dir = unit([g.nx, g.ny, g.nz]); let up = [-dir[0] * dir[1], 1 - dir[1] * dir[1], -dir[2] * dir[1]]; up = unit(up);
    let right = unit(cross(up, dir)); /* three.js: the camera's x axis is up x back, back = dir */
    let ox = 0, oy = 0, oz = 0, cnt = 0; for (const t of g.tris) for (let k = 0; k < 3; k++) { const v = idx(t, k); ox += P[v * 3]; oy += P[v * 3 + 1]; oz += P[v * 3 + 2]; cnt++; }
    const origin = [ox / cnt, oy / cnt, oz / cnt];
    let fr = 1, fu = 1; if (g.atlas < 0) [right, up, fr, fu] = tightAxes(g.tris, P, idx, origin, right, up, g.seen ? foreshort(g.tris, F, A, cen, [cx, cy, cz], dir, right, up) : null);
    const b = { minR: 1e9, maxR: -1e9, minU: 1e9, maxU: -1e9, minD: 1e9, maxD: -1e9 };
    for (const t of g.tris) for (let k = 0; k < 3; k++) { const v = idx(t, k), d = [P[v * 3] - origin[0], P[v * 3 + 1] - origin[1], P[v * 3 + 2] - origin[2]], r = dot(d, right), u = dot(d, up), q = dot(d, dir); b.minR = Math.min(b.minR, r); b.maxR = Math.max(b.maxR, r); b.minU = Math.min(b.minU, u); b.maxU = Math.max(b.maxU, u); b.minD = Math.min(b.minD, q); b.maxD = Math.max(b.maxD, q); }
    atlases[g.atlas < 0 ? atlases.length - 1 : g.atlas].patches.push({ tris: g.tris, kind: g.kind, dir, up, right, origin, k: g.k || 1, fr, fu, ...b });
  }
  if (tile) { /* the tile patches over at most tile.pages atlases of one density: the largest that fits */
    const all = atlases.pop(); let d = SPARE, fit = null;
    for (let tries = 0; !fit && tries < 200; tries++) if (!(fit = shelfPages(all.patches, d, all.PX, tile.pages || 1))) d *= 0.97;
    if (!fit) throw new Error('rock tile atlas does not fit');
    for (let p = 0; p < fit.pages; p++) { const at = { PX: all.PX, auto: false, dens: d, tile: true, patches: [], tris: [], rects: [] }; all.patches.forEach((q, i) => { if (fit.rects[i].page === p) (at.patches.push(q), at.rects.push(fit.rects[i])); }); atlases.push(at); }
  }
  for (const at of atlases) {
    let PX = at.PX, d = at.dens, rects = at.rects;
    if (at.auto) for (const c of [512, 768, 1024, 1280, 1536, 1792, 2048, 2304, 2560, 3072, 3584, 4096]) if (c <= at.PX && (rects = shelf(at.patches, d, c))) { PX = c; break; } // the smallest atlas that holds the patches at the wanted density
    if (!rects) PX = at.PX;
    for (let tries = 0; !rects && tries < 40; tries++) { rects = shelf(at.patches, d, PX); if (rects) break; d *= 0.85; }
    at.PX = PX;
    if (!rects) throw new Error('steep atlas does not fit');
    at.dens = d; at.patches.forEach((p, i) => (p.rect = rects[i]));
    /* vertices: the patch triangles unshared (3 per triangle), uv into the atlas, tangent = the patch's right axis, w = -1 (the map's v runs down the image, against up) */
    at.tris = []; at.patches.forEach(p => { p.start = at.tris.length; at.tris.push(...p.tris); p.count = p.tris.length; });
    const nv = at.tris.length * 3, uv = new Float32Array(nv * 2), tan = new Float32Array(nv * 4), src = new Int32Array(nv); let o2 = 0;
    for (const p of at.patches) for (const t of p.tris) for (let k = 0; k < 3; k++) {
      const v = idx(t, k), dd = [P[v * 3] - p.origin[0], P[v * 3 + 1] - p.origin[1], P[v * 3 + 2] - p.origin[2]];
      uv[o2 * 2] = (p.rect.x + PAD + (dot(dd, p.right) - p.minR) * d * p.k * p.fr) / PX; uv[o2 * 2 + 1] = (p.rect.y + PAD + (p.maxU - dot(dd, p.up)) * d * p.k * p.fu) / PX;
      tan.set([p.right[0], p.right[1], p.right[2], -1], o2 * 4); src[o2] = v; o2++;
    }
    Object.assign(at, { uv, tan, src, nv });
  }
  return { atlases, steep, F, A };
}

/* The pad pass of the bake: the patch triangles grown outwards by G texels in the patch plane (a mitre at every corner, at most 16 G long), drawn before the faces in place, so every texel a bilinear read of
   a face can touch (the pad round a patch, the corner of an acute triangle) holds that face's own colour instead of the clear colour (white lines along creases). pos: the atlas's triangle soup positions (nv * 3).
   Returns grown positions: x, y, z moved by (dx right - dy up) / dens, the attributes stay the vertices' own. */
export function growPositions(at, pos, G = PAD) {
  const out = Float32Array.from(pos), PXv = at.PX;
  for (const p of at.patches) for (let j = 0; j < p.count; j++) {
    const q = (p.start + j) * 3, X = [], Y = [];
    for (let k = 0; k < 3; k++) { X.push(at.uv[(q + k) * 2] * PXv); Y.push(at.uv[(q + k) * 2 + 1] * PXv); }
    const ar = (X[1] - X[0]) * (Y[2] - Y[0]) - (X[2] - X[0]) * (Y[1] - Y[0]);
    if (Math.abs(ar) < 1e-6) continue;
    const nrm = []; /* outward normal of the edge k -> k + 1 */
    for (let k = 0; k < 3; k++) { const k1 = (k + 1) % 3, ex = X[k1] - X[k], ey = Y[k1] - Y[k], l = Math.hypot(ex, ey) || 1; let nx = ey / l, ny = -ex / l; const o = (k + 2) % 3; if (nx * (X[o] - X[k]) + ny * (Y[o] - Y[k]) > 0) { nx = -nx; ny = -ny; } nrm.push([nx, ny]); }
    const d = at.dens * p.k;
    for (let k = 0; k < 3; k++) {
      const a = nrm[(k + 2) % 3], b = nrm[k], c = 1 + a[0] * b[0] + a[1] * b[1];
      let mx = (a[0] + b[0]) / Math.max(c, 0.002), my = (a[1] + b[1]) / Math.max(c, 0.002); const ml = Math.hypot(mx, my); if (ml > 16) (mx *= 16 / ml, my *= 16 / ml);
      const dx = mx * G, dy = my * G, v = q + k;
      for (let m = 0; m < 3; m++) out[v * 3 + m] = pos[v * 3 + m] + (p.right[m] * dx / p.fr - p.up[m] * dy / p.fu) / d;
    }
  }
  return out;
}

/* shelf packing: rect sizes from the patch extents at density d (even: a normal map of half the size, tracerNormal.js halves, has whole texels of one patch), tallest first; returns the rects in patch order or null when it does not fit */
const even = v => Math.ceil(v / 2) * 2;
function shelf(patches, d, PX) {
  const sz = patches.map(p => [even((p.maxR - p.minR) * d * p.k * p.fr) + 2 * PAD, even((p.maxU - p.minU) * d * p.k * p.fu) + 2 * PAD]);
  if (sz.some(s => s[0] > PX || s[1] > PX)) return null;
  const order = sz.map((_, i) => i).sort((a, b) => sz[b][1] - sz[a][1]), rects = new Array(sz.length);
  let x = 0, y = 0, rowH = 0;
  for (const i of order) { const [w, h] = sz[i]; if (x + w > PX) { x = 0; y += rowH; rowH = 0; } if (y + h > PX) return null; rects[i] = { x, y, w, h }; x += w; rowH = Math.max(rowH, h); }
  return rects;
}

/* the same over several pages: tallest first, each patch in the first open row that takes it, else a new row, else a new page; { rects: [{ page, x, y, w, h }], pages } or null */
function shelfPages(patches, d, PX, max) {
  const sz = patches.map(p => [Math.ceil((p.maxR - p.minR) * d * p.k * p.fr) + 2 * PAD, Math.ceil((p.maxU - p.minU) * d * p.k * p.fu) + 2 * PAD]);
  if (sz.some(s => s[0] > PX || s[1] > PX)) return null;
  const order = sz.map((_, i) => i).sort((a, b) => sz[b][1] - sz[a][1]), rects = new Array(sz.length), rows = [], used = []; /* rows: [page, y, height, filled width]; used: the height taken on each page */
  for (const i of order) {
    const [w, h] = sz[i]; let row = rows.find(r => r[2] >= h && r[3] + w <= PX);
    if (!row) { let p = used.findIndex(u => u + h <= PX); if (p < 0) { if (used.length >= max) return null; p = used.push(0) - 1; } rows.push(row = [p, used[p], h, 0]); used[p] += h; }
    rects[i] = { page: row[0], x: row[3], y: row[1], w, h }; row[3] += w;
  }
  return { rects, pages: used.length };
}
/* how long a metre of the patch plane is in the picture (1: seen square on), as a form [rr, ru, uu] on its axes: the mean over the triangles, by area, of |s|^2 - (s . view)^2, s the step on the triangle's own plane that is one metre
   along the axis in the patch. A face seen at a grazing angle is short in the picture along its tilt and needs that many fewer texels that way: a third to a half of the atlas went to texels no pixel could show */
const FMIN = 0.3, FMORE = 1.2; /* at least this share of the texels; a margin over the mean, for the triangles turned more to the camera than the rest */
function foreshort(tris, F, A, cen, cam, dir, right, up) {
  let rr = 0, ru = 0, uu = 0, w = 0;
  for (const t of tris) {
    const n = [F[t * 3], F[t * 3 + 1], F[t * 3 + 2]], c = Math.max(0.3, dot(n, dir)), [x, z, y] = cen(t), v = unit([cam[0] - x, cam[1] - y, cam[2] - z]), on = a => { const k = dot(a, n) / c; return [a[0] - dir[0] * k, a[1] - dir[1] * k, a[2] - dir[2] * k]; };
    const a = on(right), b = on(up), av = dot(a, v), bv = dot(b, v), q = A[t]; rr += q * (dot(a, a) - av * av); ru += q * (dot(a, b) - av * bv); uu += q * (dot(b, b) - bv * bv); w += q;
  }
  return [rr / w, ru / w, uu / w];
}
/* the patch axes turned about its normal to the smallest bounding rectangle in texels (15 degree steps): a patch cut by the cells and the facing sectors fills only about a third of the upright one. M: foreshort() or null.
   Returns [right, up, the share of the texels along right, along up] */
function tightAxes(tris, P, idx, o, right, up, M = null) {
  let best = Infinity, out = [right, up, 1, 1];
  for (let s = 0; s < 6; s++) {
    const a = (s * Math.PI) / 12, c = Math.cos(a), n = Math.sin(a), R = right.map((v, k) => v * c + up[k] * n), U = up.map((v, k) => v * c - right[k] * n); let r0 = 1e9, r1 = -1e9, u0 = 1e9, u1 = -1e9;
    for (const t of tris) for (let k = 0; k < 3; k++) { const v = idx(t, k) * 3, x = P[v] - o[0], y = P[v + 1] - o[1], z = P[v + 2] - o[2], r = x * R[0] + y * R[1] + z * R[2], u = x * U[0] + y * U[1] + z * U[2]; if (r < r0) r0 = r; if (r > r1) r1 = r; if (u < u0) u0 = u; if (u > u1) u1 = u; }
    const f = q => (M ? Math.min(1, Math.max(FMIN, FMORE * Math.sqrt(Math.max(0, q)))) : 1), fr = f(M && c * c * M[0] + 2 * c * n * M[1] + n * n * M[2]), fu = f(M && n * n * M[0] - 2 * c * n * M[1] + c * c * M[2]), ar = (r1 - r0) * (u1 - u0) * fr * fu;
    if (ar < best * 0.999) { best = ar; out = [R, U, fr, fu]; }
  }
  return out;
}

/* stretch of a triangle's texture: how many square metres of surface one square metre of its map covers (>= 1; 1 = unstretched). top: the planar map (area ratio = face normal.y); atlas: the patch projection */
export function stretchTop(F, A, steepOnly) { const S = []; for (let t = 0; t < A.length; t++) if (A[t] && (!steepOnly || F[t * 3 + 1] < CUT)) S.push(1 / Math.max(1e-3, Math.abs(F[t * 3 + 1]))); return S; }
export function stretchAtlas(plan, P, I) {
  const S = [], idx = (t, k) => (I ? I[t * 3 + k] : t * 3 + k);
  for (const at of plan.atlases) {
    at.patches.forEach(p => p.tris.forEach((t, j) => { const sc = at.PX / (at.dens * p.k * Math.sqrt(p.fr * p.fu)) /* metres per uv unit */, q = (p.start + j) * 3, u = (k) => [at.uv[(q + k) * 2] * sc, at.uv[(q + k) * 2 + 1] * sc];
      const a = u(0), b = u(1), c = u(2), ua = Math.abs((b[0] - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (b[1] - a[1])) / 2, sa = plan.A[t]; S.push(ua > 1e-9 ? Math.max(1, sa / ua) : 1e3); })); }
  return S;
}
export function histogram(S) { const H = new Array(STRETCH_BINS.length - 1).fill(0); for (const s of S) { let k = 0; while (k < H.length - 1 && s >= STRETCH_BINS[k + 1]) k++; H[k]++; } return H; }
