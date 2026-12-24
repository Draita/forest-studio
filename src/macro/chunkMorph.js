/* The heights of the chunk meshes over time (chunks.js), no three.js: tools/graph/macro-chunks-check.mjs runs it. live: chunkgrid.js makeBook's Map of the meshes on screen ({ visible, geometry.attributes.position, userData: { c, y0, mo, sunk } }). */
import { NC, NV } from './chunkgrid.js';

/* A chunk that replaces another level (or appears over one) starts at the shape on screen there and eases to its own over MORPH_MS (CPU geomorph: the heights of two levels of one place differ by decimetres to 5 m on cliffs,
   in one frame that is a hollow where a slope was). From the live meshes that cover each vertex (the finest), their heights as built. */
export const MORPH_MS = 800;
const rawH = (q, x, z) => { const c = q.userData.c, P = q.geometry.attributes.position.array, Y0 = q.userData.y0, e = c.size / (NC - 1), u = Math.min(NC - 1.001, Math.max(0, (x - c.x0) / e)), v = Math.min(NC - 1.001, Math.max(0, (z - c.z0) / e)), i = u | 0, j = v | 0, fx = u - i, fz = v - j, h = (a, b) => (Y0 ? Y0[(j + b) * NC + i + a] : P[((j + b) * NC + i + a) * 3 + 1]); return fx + fz <= 1 ? h(0, 0) + (h(1, 0) - h(0, 0)) * fx + (h(0, 1) - h(0, 0)) * fz : h(1, 1) + (h(0, 1) - h(1, 1)) * (1 - fx) + (h(1, 0) - h(1, 1)) * (1 - fz); };
export function makeMorph(live) {
const morphing = new Set();
function startMorph(m, c, now) {
 const A = m.geometry.attributes.position, P = A.array, cov = [];
 for (const q of live.values()) { const d = q.userData.c; if (q === m || !d || d.base || !q.visible || d.size === c.size && d.x0 === c.x0 && d.z0 === c.z0) continue; if (d.x0 <= c.x0 + c.size && d.x0 + d.size >= c.x0 && d.z0 <= c.z0 + c.size && d.z0 + d.size >= c.z0) cov.push(q); }
 if (!cov.length) return;
 const from = new Float32Array(NV), to = new Float32Array(NV); let mx = 0;
 for (let v = 0; v < NV; v++) {
  const x = P[v * 3], z = P[v * 3 + 2]; let b = null; to[v] = P[v * 3 + 1];
  for (const q of cov) { const d = q.userData.c; if (x >= d.x0 && x <= d.x0 + d.size && z >= d.z0 && z <= d.z0 + d.size && (!b || d.size < b.userData.c.size)) b = q; }
  from[v] = b ? rawH(b, x, z) : to[v];
  if (v < NC * NC) mx = Math.max(mx, Math.abs(from[v] - to[v]));
 }
 if (mx < 0.03) return;
 /* the skirt vertices hang below their edge vertex: keep that drop */
 const e = c.size / (NC - 1);
 for (let v = NC * NC; v < NV; v++) { const gi = Math.round((P[v * 3] - c.x0) / e), gj = Math.round((P[v * 3 + 2] - c.z0) / e), k = gj * NC + gi; if (gi >= 0 && gj >= 0 && gi < NC && gj < NC) from[v] = from[k] + (to[v] - to[k]); }
 for (let v = 0; v < NV; v++) P[v * 3 + 1] = from[v];
 A.needsUpdate = true;
 m.userData.mo = { from, to, t0: now };
 morphing.add(m);
}
/* one frame: { moved, done: the meshes that arrived } */
function pass(now) {
 const moved = morphing.size > 0;
 let done = 0;
 for (const m of [...morphing]) {
  const o = m.userData.mo;
  if (!o || !m.visible) { morphing.delete(m); m.userData.mo = null; continue; }
  const t = Math.min(1, (now - o.t0) / MORPH_MS), s = t * t * (3 - 2 * t), A = m.geometry.attributes.position, P = A.array, Y0 = m.userData.y0;
  for (let v = 0; v < NV; v++) { const y = o.from[v] + (o.to[v] - o.from[v]) * s; P[v * 3 + 1] = y; if (Y0) Y0[v] = y; }
  A.needsUpdate = true;
  if (t >= 1) { morphing.delete(m); m.userData.mo = null; done++; }
 }
 return { moved, done };
}
/* every new shape of a mesh, whoever built it (a worker or the main thread), comes through here: the mesh may be a used one, and the heights, the morph and the sinking of its last chunk must not reach this one */
function built(m, c, now) {
 const P = m.geometry.attributes.position.array, y0 = new Float32Array(NV);
 for (let v = 0; v < NV; v++) y0[v] = P[v * 3 + 1];
 morphing.delete(m);
 Object.assign(m.userData, { y0, mo: null, sunk: false }); /* y0: the heights as built, the chunk under finished tiles goes down from them */
 startMorph(m, c, now);
}
return { built, pass, morphing };
}
