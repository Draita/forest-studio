/* The window's apron (Live and editor). The 450 m window ground ends in a straight edge where the macro chunks take over; a step of metres between them (the window carves the river bed and bank at 1 m,
   the macro has 5-80 m samples) showed as a wall. The apron is a strip of ground that leaves the window's edge exactly, at the window spacing, and eases to the macro's height over AB m,
   its last row a little under the macro. The macro chunk vertices in that band are sunk below the apron (the lowest apron height over their cell, less a margin), so the macro never stands above the
   window edge and never pokes through the strip. Pure: Ht = the window ground, M = the macro's own height, tCol = the window's tint. tools/graph/macro-window-edge-check.mjs checks it. */
export const AB = 34, DIP = 0.6, MARGIN = 0.5, SP = 0.5; /* band width, last row under the macro, macro under the apron, ring spacing (m) */
export const ROWS = [-0.06, 0, 1, 2, 3, 4, 5.5, 7, 9, 11, 13, 15, 17.5, 20, 23, 26, 30, 34]; /* the ribbon runs on to 488 m (rivers.js EXT 38) and lies on this strip all the way */ /* offsets of the rows outward (m) */
const ss = t => (t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t));
const cl = v => Math.max(-449.999, Math.min(449.999, v));
/* the ground under a river's ribbon beyond the window: set by the owner of the ribbons (chunks.js: GT.sink); the apron and the band under it sink where it says, like the window ground does */
export const APRON = { sink: null };
/* the apron's height at (x, z) outside the window (offset o = Chebyshev distance - 450, 0 .. AB) */
export const apronH = (Ht, M, x, z, ns = false) => {
 const o = Math.max(Math.abs(x), Math.abs(z)) - 450;
 if (o <= 0) return Ht(cl(x), cl(z)) - (o < 0 ? 0.05 : 0) - (ns ? 0 : APRON.sink?.(cl(x), cl(z)) ?? 0); /* the first row lies 6 cm inside the window, 5 cm under its ground (a triangle diagonal of the 3 m grid near the strip bends the true ground by up to 3 cm over 6 cm): the two surfaces overlap, so no sliver of the 3 m lower ground shows between them */
 const hw = Ht(cl(x), cl(z)), s = ss(o / AB), m = M(x, z);
 return hw + (m - hw) * s - DIP * s * s * s - (ns ? 0 : APRON.sink?.(x, z) ?? 0);
};
/* the ground the river ribbon's rims lie on outside the window: the apron's surface without its sink (the strip under the ribbon), past the apron the macro's own height. The ribbon follows the same surface as the apron, so rim and apron meet. */
export const ribbonGround = (Ht, M, x, z, ns = true) => (Math.max(Math.abs(x), Math.abs(z)) - 450 >= AB ? M(x, z) : apronAt(Ht, M, x, z, ns));
/* the apron exactly as it is drawn: the height of the strip's triangles (the mesh of apronMesh below: ring points every SP m, ROWS outward, two triangles a cell split from (i, k+1) to (i+1, k)) at (x, z), read from four
   corner heights, so a ribbon can lie on the drawn surface instead of the exact one (which differs by a few cm between the rows). ns: without the sink under a ribbon. */
export function apronAt(Ht, M, x, z, ns = true) {
 const az = Math.abs(z) >= Math.abs(x), s = az ? (z < 0 ? 0 : 2) : x > 0 ? 1 : 3, o = Math.max(Math.abs(x), Math.abs(z)) - 450, t = s === 0 ? x : s === 1 ? z : s === 2 ? -x : -z, per = 900 / SP;
 const u = (t + 450) / SP, i = Math.max(0, Math.min(per - 1, Math.floor(u))), fu = u - i;
 let k = 0; while (k < ROWS.length - 2 && o >= ROWS[k + 1]) k++;
 const fv = Math.max(0, Math.min(1, (o - ROWS[k]) / (ROWS[k + 1] - ROWS[k])));
 const h = (ii, kk) => { const tt = -450 + ii * SP, [px, pz, ox, oz] = s === 0 ? [tt, -450, 0, -1] : s === 1 ? [450, tt, 1, 0] : s === 2 ? [-tt, 450, 0, 1] : [-450, -tt, -1, 0]; return apronH(Ht, M, px + ox * ROWS[kk], pz + oz * ROWS[kk], ns); };
 const h00 = h(i, k), h10 = h(i + 1, k), h01 = h(i, k + 1), h11 = h(i + 1, k + 1);
 return fu + fv <= 1 ? h00 + (h10 - h00) * fu + (h01 - h00) * fv : h11 + (h01 - h11) * (1 - fu) + (h10 - h11) * (1 - fv);
}
/* the macro vertex's height in the band: under the apron over its cell (c = the vertex spacing, m) */
export const bandMacro = (Ht, M, x, z, c, A = (px, pz) => apronH(Ht, M, px, pz)) => { /* A: the apron's height, kept per point by a chunk's build (chunkFill.js bandOf) */
 let lo = Infinity;
 const n = 3, r = Math.max(1, c); /* 7 x 7 taps over the cell and its neighbours: the window's 1 m bank detail between two macro vertices must not be missed */
 for (let j = -n; j <= n; j++) for (let i = -n; i <= n; i++) lo = Math.min(lo, A(x + (i * r) / n, z + (j * r) / n));
 return lo - MARGIN;
};
/* the strip's vertices: ring points every SP m round the edge (corners included), ROWS outward */
export function apronMesh(Ht, M, tCol) {
 const ring = [];
 for (let s = 0; s < 4; s++) for (let i = 0; i < 900 / SP; i++) { const t = -450 + i * SP; ring.push(s === 0 ? [t, -450, 0, -1] : s === 1 ? [450, t, 1, 0] : s === 2 ? [-t, 450, 0, 1] : [-450, -t, -1, 0]); }
 const nR = ROWS.length, P = [], C = [], U = [], I = [];
 for (const [x, z, ox, oz] of ring) for (const o of ROWS) {
  /* outward along the edge normal; the corners' normals are the sides' own, the strips overlap there and the later one is the same surface to the cm */
  const px = x + ox * o, pz = z + oz * o, y = apronH(Ht, M, px, pz);
  P.push(px, y, pz); C.push(...tCol(px, pz, y)); U.push(0.5 + px / 900, 0.5 - pz / 900); /* the window ground's own planar uv (terrainField carve): same normal-map scale, no seam in the relief */
 }
 const L = ring.length;
 for (let i = 0; i < L; i++) for (let k = 0; k < nR - 1; k++) {
  const a = i * nR + k, b = ((i + 1) % L) * nR + k;
  I.push(a, b, a + 1, b, b + 1, a + 1); /* counter-clockwise from above: the normals point up */
 }
 return { P, C, U, I };
}
/* the strip's shading at its two ends. Each mesh works its normals out from its own triangles, so on the border the window's 3 m grid and this 0.5 m strip had one height and two normals (10 degrees apart in the middle,
   up to 59): a crease in the light all round the window. The first rows take the window's own border normals (gN: the 301 x 301 grid's), easing to the strip's over EN m; the last ones the macro ground's slope (M).
   N: the strip's normals (apronMesh order), changed in place. tools/graph/macro-window-move-check.mjs */
const EN = 6;
export function edgeNormals(N, gN, M) {
 const nR = ROWS.length, per = 900 / SP, W = ROWS.map(o => ss(1 - Math.max(0, o) / EN)), Q = ROWS.map(o => ss((o - 17.5) / 12.5));
 for (let r = 0; r < 4 * per; r++) {
  const s = Math.floor(r / per), t = -450 + (r % per) * SP, [x, z, ox, oz] = s === 0 ? [t, -450, 0, -1] : s === 1 ? [450, t, 1, 0] : s === 2 ? [-t, 450, 0, 1] : [-450, -t, -1, 0];
  const u = ((ox ? z : x) + 450) / 3, i = Math.min(299, Math.floor(u)), f = u - i, v = k => (ox ? k * 301 + (ox > 0 ? 300 : 0) : (oz > 0 ? 300 : 0) * 301 + k) * 3, a = v(i), b = v(i + 1);
  for (let k = 0; k < nR; k++) {
   const w = W[k], q = Q[k];
   if (!w && !q) continue;
   const p = (r * nR + k) * 3;
   let T;
   if (w) T = [0, 1, 2].map(c => gN[a + c] * (1 - f) + gN[b + c] * f);
   else { const px = x + ox * ROWS[k], pz = z + oz * ROWS[k], e = 2.5; T = [M(px - e, pz) - M(px + e, pz), 2 * e, M(px, pz - e) - M(px, pz + e)]; }
   const l = Math.hypot(...T) || 1, g = w || q, n = T.map((h, c) => N[p + c] * (1 - g) + (h / l) * g), m = Math.hypot(...n) || 1;
   N[p] = n[0] / m; N[p + 1] = n[1] / m; N[p + 2] = n[2] / m;
  }
 }
}
