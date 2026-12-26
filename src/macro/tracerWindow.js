/* The 900 m window ground in Render mode (tracer.js), pure arrays so node proves it (tools/graph/macro-tracer-window-check.mjs). In the scene it is a 3 m grid and the river's bank ribbons, drawn by the same ground rule as the chunks.
   The tracer gets both as plain meshes cut along the borders of the view's bands (tracerPlan.js planBands): every piece wears the colour and normal map of the nearest band that holds it. Nothing is laid on top of anything (the
   chunks' bands are lifted copies), so what stands on the ground, prints and tree wells, keeps its place. */
import { footprint, planBands, steepTiers, pixelAt } from './tracerPlan.js';
import { DMAX, BAND_TEXELS, STEEP_PX } from './tracerNormal.js';

export const WIN = 450, EDGE_IN = 12; /* half the window; the chunks lie 3 m under it up to EDGE_IN m from its border (chunkFill.js edgeGround) */

/* the bands and the steep atlases of a camera p with the frame B = { fwd, right, up, tanH, tanV }; Wp: the picture's width in pixels for a 35 mm lens; ground(x, z): the ground as drawn. The nearest band starts where the picture's lowest ground does,
   from NEAR_D m on: a person's own feet. Rays: 65 x 65, so the bands' borders lie close round what is seen */
const NEAR_D = 1.5, RAYS = 64;
export function viewPlan(p, B, Wp, ground) {
 const rays = [];
 for (let j = 0; j <= RAYS; j++) for (let i = 0; i <= RAYS; i++) { const a = ((2 * i) / RAYS - 1) * B.tanH, b = ((2 * j) / RAYS - 1) * B.tanV, r = [0, 1, 2].map(k => B.fwd[k] + B.right[k] * a + B.up[k] * b), l = Math.hypot(...r); rays.push(r.map(v => v / l)); }
 let bands = planBands(footprint(p, rays, ground, DMAX, true), { W: Wp, dmaxCap: DMAX, budget: BAND_TEXELS, near: NEAR_D, padK: 0.35 });
 if (bands && !bands.bands.length) bands = null; /* the camera sees no ground */
 if (!bands) return { bands, tiers: null };
 const d = bands.dmin, tiers = steepTiers(Math.max(30, d), { W: Wp, n: 4, dmax: DMAX, px: STEEP_PX });
 if (d < 30) { const R = Math.sqrt(30 / d); tiers.unshift(...[d, d * R].map((e, i) => [e * R, Math.max(2, e * R * 0.25), 1 / (bands.k * pixelAt(e, Wp)), [1536, 2048][i], true])); } /* steep faces at arm's length: a bank's wall */
 return { bands, tiers };
}

const NAMES = ['position', 'normal', 'uv'];
/* A: { position, normal, uv: [array, size] }, I: index; rects: [{ x0, x1, z0, z1 }], the first that holds a point has it. Every triangle is cut along the rects' borders: returns { parts: [{ A, n } per rect, null when empty], rest: { A, n } }, all of them
   triangle soups that together cover the ground exactly once */
export function splitRects(A, I, rects) {
 const P = A.position[0], sizes = NAMES.map(k => A[k][1]), src = NAMES.map(k => A[k][0]), W = sizes.reduce((a, b) => a + b, 0), out = Array.from({ length: rects.length + 1 }, () => []);
 const vert = i => { const v = new Array(W); let o = 0; for (let k = 0; k < src.length; k++) for (let c = 0; c < sizes[k]; c++) v[o++] = src[k][i * sizes[k] + c]; return v; };
 /* the part of a convex polygon where s (v[ax] - at) >= 0. An edge is always cut from its lower end (by x, then z, then y), so two triangles that share it get the very same point */
 const low = (p, q) => p[0] - q[0] || p[2] - q[2] || p[1] - q[1];
 const cut = (poly, ax, at, s) => {
  const o = [];
  for (let i = 0; i < poly.length; i++) {
   const p = poly[i], q = poly[(i + 1) % poly.length], ip = s * (p[ax] - at) >= 0, iq = s * (q[ax] - at) >= 0;
   if (ip) o.push(p);
   if (ip !== iq && p[ax] !== at && q[ax] !== at) { const [a, b] = low(p, q) < 0 ? [p, q] : [q, p], t = (at - a[ax]) / (b[ax] - a[ax]), v = a.map((x, k) => x + (b[k] - x) * t); v[ax] = at; o.push(v); }
  }
  return o.length > 2 ? o : null;
 };
 const put = (L, poly) => { for (let k = 1; k + 1 < poly.length; k++) for (const v of [poly[0], poly[k], poly[k + 1]]) for (let c = 0; c < W; c++) L.push(v[c]); };
 for (let t = 0; t < I.length; t += 3) {
  const a = I[t] * 3, b = I[t + 1] * 3, c = I[t + 2] * 3, x0 = Math.min(P[a], P[b], P[c]), x1 = Math.max(P[a], P[b], P[c]), z0 = Math.min(P[a + 2], P[b + 2], P[c + 2]), z1 = Math.max(P[a + 2], P[b + 2], P[c + 2]);
  let left = [[vert(I[t]), vert(I[t + 1]), vert(I[t + 2])]];
  for (let r = 0; r < rects.length && left.length; r++) {
   const q = rects[r];
   if (x1 <= q.x0 || x0 >= q.x1 || z1 <= q.z0 || z0 >= q.z1) continue;
   if (x0 >= q.x0 && x1 <= q.x1 && z0 >= q.z0 && z1 <= q.z1) { for (const p of left) put(out[r], p); left = []; break; }
   const next = [];
   for (let p of left) {
    for (const [ax, at, s] of [[0, q.x0, 1], [0, q.x1, -1], [2, q.z0, 1], [2, q.z1, -1]]) {
     if (!p) break;
     const no = cut(p, ax, at, -s);
     if (no) next.push(no);
     p = cut(p, ax, at, s);
    }
    if (p) put(out[r], p);
   }
   left = next;
  }
  for (const p of left) put(out[rects.length], p);
 }
 const soup = L => {
  const n = L.length / W, R = {};
  let o = 0;
  NAMES.forEach((k, j) => { const s = sizes[j], a = new Float32Array(n * s); for (let i = 0; i < n; i++) for (let c = 0; c < s; c++) a[i * s + c] = L[i * W + o + c]; o += s; R[k] = [a, s]; });
  const N = R.normal[0];
  for (let i = 0; i < n; i++) { const l = Math.hypot(N[i * 3], N[i * 3 + 1], N[i * 3 + 2]) || 1; for (let c = 0; c < 3; c++) N[i * 3 + c] /= l; }
  return { A: R, n };
 };
 const S = out.map(L => (L.length ? soup(L) : null));
 return { parts: S.slice(0, -1), rest: S.at(-1) };
}

/* the window's meshes as one: list = [{ position, normal, color (arrays), index }]. The uv is made anew from the place: the river's ribbons keep the one from before their edges were smoothed (gen/terrain.js), up to 1.3 m off the ground they show */
export function joinMeshes(list) {
 const nv = list.reduce((q, m) => q + m.position.length / 3, 0), ni = list.reduce((q, m) => q + m.index.length, 0), R = { position: new Float32Array(nv * 3), normal: new Float32Array(nv * 3), uv: new Float32Array(nv * 2), color: new Float32Array(nv * 3).fill(1), index: new Uint32Array(ni) };
 let v = 0, i = 0;
 for (const m of list) {
  for (const [k, s] of [['position', 3], ['normal', 3], ['color', 3]]) if (m[k]) R[k].set(m[k], v * s);
  for (let k = 0; k < m.index.length; k++) R.index[i + k] = m.index[k] + v;
  v += m.position.length / 3; i += m.index.length;
 }
 for (let k = 0; k < nv; k++) (R.uv[k * 2] = 0.5 + R.position[k * 3] / 900), (R.uv[k * 2 + 1] = 0.5 - R.position[k * 3 + 2] / 900);
 return R;
}
/* a number that changes with the window's ground (its shape and its shading normals): the key of the baked maps */
export function meshHash(list) {
 let h = 0;
 for (const m of list) for (const a of [m.position, m.normal]) { const u = new Uint32Array(a.buffer, a.byteOffset, a.length); for (let i = 0; i < u.length; i++) h = (Math.imul(h, 31) + u[i]) | 0; }
 return h;
}
/* a chunk triangle under the window: hidden, 3 m under the window's own ground */
export const underWindow = (P, a, b, c) => [a, b, c].every(i => Math.max(Math.abs(P[i * 3]), Math.abs(P[i * 3 + 2])) <= WIN - EDGE_IN);
