/* Which map a triangle of the far ring (ring.js) wears in Render mode, pure arrays so node proves it (tools/graph/macro-tracer-ring-check.mjs). Two maps of 4096 px over the whole circle (8 m a texel to 16 km, 29 m past it) spent most of their texels
   behind the camera or behind a ridge, had no normal and no pre-filter: the massifs past 5 km were smooth shapes. The seen part is cut into bands of distance, each with the rectangle round its triangles and a texel of about a pixel of
   the picture; what is not seen (reflections, bounced light) shares two small maps. */
import { pixelAt, TILE_MAX } from './tracerPlan.js';
export const RING_TEXELS = 15.5e6, REST_PX = [2048, 1024]; /* 16 bytes a texel in the bands (colour and normal, and the tracer's copy of both), 8 in the rest: 285 MB at most, against 268 for the two maps before */
const STEP = Math.log(1.04), SIDES = 2, HAZE = 15000; /* SIDES: a band is cut in so many sectors, a rectangle round a whole one along a diagonal is half empty; past HAZE metres the air takes the detail: a texel grows a half with every HAZE m more */
/* P, N, I: the ring's vertices, normals and index; p: the camera; vis(x, y, z): tracerPlan.js cameraVis; W: the picture's width for a 35 mm lens; split, half: the reach of the two rest maps round (cx, cz), the inner one square, both in metres.
   fwd: where the camera looks. Returns { bands: [{ x0, z0, x1, z1, pw, ph, texel, index }], rest: [index, index], texels, k } */
export function ringPlan(P, N, I, p, vis, W, { split, cx, cz, fwd = [0, 0, -1], budget = RING_TEXELS } = {}) {
 const nt = I.length / 3, nv = P.length / 3, V = new Uint8Array(nv), D = new Float32Array(nv), bin = new Int16Array(nt).fill(-1), box = [];
 for (let i = 0; i < nv; i++) { const x = P[i * 3], y = P[i * 3 + 1], z = P[i * 3 + 2], d = (D[i] = Math.hypot(x - p.x, y - p.y, z - p.z)); V[i] = +((p.x - x) * N[i * 3] + (p.y - y) * N[i * 3 + 1] + (p.z - z) * N[i * 3 + 2] > -0.08 * d && vis(x, y, z)); }
 let dmin = Infinity;
 for (let t = 0; t < nt; t++) { const a = I[t * 3], b = I[t * 3 + 1], c = I[t * 3 + 2]; if (V[a] | V[b] | V[c]) dmin = Math.min(dmin, D[a], D[b], D[c]); }
 for (let t = 0; t < nt; t++) {
  const v = [I[t * 3], I[t * 3 + 1], I[t * 3 + 2]]; if (!(V[v[0]] | V[v[1]] | V[v[2]])) continue;
  const side = +(fwd[0] * (P[v[0] * 3 + 2] - p.z) - fwd[2] * (P[v[0] * 3] - p.x) > 0), b = (bin[t] = Math.floor(Math.log(Math.min(D[v[0]], D[v[1]], D[v[2]]) / dmin) / STEP) * SIDES + side), q = (box[b] ??= [Infinity, Infinity, -Infinity, -Infinity]);
  for (const i of v) { q[0] = Math.min(q[0], P[i * 3]); q[1] = Math.min(q[1], P[i * 3 + 2]); q[2] = Math.max(q[2], P[i * 3]); q[3] = Math.max(q[3], P[i * 3 + 2]); }
 }
 /* the narrowest bands and then the finest texel the memory allows */
 let best = null;
 for (let k = 0.75; box.length && !best; k *= 1.08) for (let n = 5; n <= 12 && !best; n++) {
  const bands = [];
  for (let e = 0; e < box.length; e += n * SIDES) for (let s = 0; s < SIDES; s++) {
   const b = e + s, b1 = Math.min(box.length, e + n * SIDES);
   const q = [Infinity, Infinity, -Infinity, -Infinity]; let i0 = -1;
   for (let i = b; i < b1; i += SIDES) if (box[i]) { if (i0 < 0) i0 = i; for (const c of [0, 1]) (q[c] = Math.min(q[c], box[i][c])), (q[c + 2] = Math.max(q[c + 2], box[i][c + 2])); }
   if (i0 < 0) continue;
   const d = dmin * Math.exp(Math.floor(i0 / SIDES) * STEP);
   let tex = k * pixelAt(d, W) * (1 + Math.max(0, d - HAZE) / (2 * HAZE));
   const w = q[2] - q[0], h = q[3] - q[1]; tex = Math.max(tex, Math.max(w, h) / (TILE_MAX - 4));
   const x0 = q[0] - 2 * tex, z0 = q[1] - 2 * tex, pw = Math.ceil((w / tex + 4) / 8) * 8, ph = Math.ceil((h / tex + 4) / 8) * 8;
   bands.push({ x0, z0, x1: x0 + pw * tex, z1: z0 + ph * tex, texel: tex, pw, ph, b0: e, b1, s });
  }
  const texels = bands.reduce((s, b) => s + b.pw * b.ph, 0); if (texels <= budget) best = { bands, texels, k };
 }
 const bands = best?.bands ?? [], out = bands.map(() => []), rest = [[], []];
 for (let t = 0; t < nt; t++) {
  const v = [I[t * 3], I[t * 3 + 1], I[t * 3 + 2]], i = bin[t] < 0 ? -1 : bands.findIndex(b => bin[t] >= b.b0 && bin[t] < b.b1 && bin[t] % SIDES === b.s);
  (i >= 0 ? out[i] : rest[+v.some(j => Math.max(Math.abs(P[j * 3] - cx), Math.abs(P[j * 3 + 2] - cz)) > split)]).push(...v);
 }
 bands.forEach((b, i) => (b.index = Uint32Array.from(out[i])));
 return { bands: bands.filter(b => b.index.length), rest: rest.map(r => Uint32Array.from(r)), texels: best?.texels ?? 0, k: best?.k ?? 0 };
}
