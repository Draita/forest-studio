/* Macro rivers (plan 3b). Pure: no DOM, no three.js. g.rivers are D8 flow lines on the 20 m grid, [[x, z, width], ...] in macro coordinates; a tributary's
   line ends on the cell where it joins (that cell belongs to the line that walked it first). These helpers stitch them back into whole courses.
   windowRiver: the widest course that crosses the detail window, in window coordinates, smoothed and clipped to the +-450 square (the window's riverPath).
   ribbons: every course outside the window as smoothed strips for the macro water mesh. */
export const WIN = 450;
const key = (x, z) => x + ',' + z;

/* next (downstream) point and the widest upstream point of every river cell */
function graph(rivers) {
 const P = new Map();
 const at = (x, z, w) => {
  const k = key(x, z);
  let p = P.get(k);
  if (!p) P.set(k, (p = { x, z, w, next: null, up: null }));
  p.w = Math.max(p.w, w);
  return p;
 };
 for (const l of rivers)
  for (let i = 0; i + 1 < l.length; i++) {
   const a = at(...l[i]);
   const b = at(...l[i + 1]);
   a.next = b;
   if (!b.up || b.up.w < a.w) b.up = a;
  }
 return P;
}
/* the whole course through p: the widest branch upstream, then downstream to the outlet */
function course(p) {
 const out = [p];
 const seen = new Set([p]);
 for (let q = p.up; q && !seen.has(q); q = q.up) seen.add(q), out.unshift(q);
 for (let q = p.next; q && !seen.has(q); q = q.next) seen.add(q), out.push(q);
 return out.map(q => [q.x, q.z, q.w]);
}
import { riverLine, makeHAt } from './riverLine.js';
/* D8 steps are staircases at 45 degrees: a few moving-average passes, ends pinned */
export function smooth(pts, passes = 4) {
 let P = pts;
 for (let k = 0; k < passes; k++) P = P.map((p, i) => (i === 0 || i === P.length - 1 ? p : p.map((v, d) => 0.25 * P[i - 1][d] + 0.5 * v + 0.25 * P[i + 1][d])));
 return P;
}
const inside = (p, h) => Math.max(Math.abs(p[0]), Math.abs(p[1])) < h;
/* where the segment a -> b (a inside, b outside) leaves the square |x|, |z| < h */
function exitPt(a, b, h) {
 let t = 1;
 for (const d of [0, 1]) {
  const v = b[d] - a[d];
  if (v > 0) t = Math.min(t, (h - a[d]) / v);
  if (v < 0) t = Math.min(t, (-h - a[d]) / v);
 }
 return a.map((v, d) => v + (b[d] - v) * t);
}

/* the window's macro river: { path: [[x, z], ...] (<= 200 points, ends on the window edge; src: the first point is the river's source inside the window instead),
   w: width at the widest point inside } or null */
export function windowRiver(g, wx, wz, maxPts = 200) {
 if (!g?.rivers?.length) return null;
 const P = graph(g.rivers);
 let best = null;
 for (const p of P.values()) if (inside([p.x - wx, p.z - wz], WIN) && (!best || p.w > best.w)) best = p;
 if (!best) return null;
 /* the same line the painted river, the carved bed and the tree clearance use (riverLine.js), in window coordinates */
 const C = riverLine(course(best), makeHAt(g.h, g.n, g.cell, g.half)).map(q => [q[0] - wx, q[1] - wz, q[2]]);
 /* the inside run that holds the widest point, with exact crossings on the edge */
 const i0 = C.reduce((m, q, i) => (inside(q, WIN) && (!inside(C[m], WIN) || q[2] > C[m][2]) ? i : m), 0);
 let a = i0;
 let b = i0;
 while (a > 0 && inside(C[a - 1], WIN)) a--;
 while (b < C.length - 1 && inside(C[b + 1], WIN)) b++;
 const run = C.slice(a, b + 1);
 if (a > 0) run.unshift(exitPt(C[a], C[a - 1], WIN));
 if (b < C.length - 1) run.push(exitPt(C[b], C[b + 1], WIN));
 if (run.length < 3) return null;
 const step = Math.ceil(run.length / maxPts);
 const path = run.filter((_, i) => i % step === 0 || i === run.length - 1).map(q => [+q[0].toFixed(1), +q[1].toFixed(1)]);
 let len = 0;
 for (let i = 1; i < path.length; i++) len += Math.hypot(path[i][0] - path[i - 1][0], path[i][1] - path[i - 1][1]);
 return len < 60 ? null : { path, w: best.w, src: a === 0 };
}

/* every course as one smoothed polyline [[x, z, w], ...] in macro coordinates (tributaries stop at their junction) */
export function ribbons(g) {
 return g?.rl ?? (g?.rivers ?? []).filter(l => l.length > 2).map(l => smooth(l));
}

/* the ribbon mesh (riverMesh.js): positions and indices of every strip in scene coordinates, flat across at the lowest of M' on the centre and both banks + 0.25 m.
   Half width from the line's own width (riverLine.js, 3.6-30 m full), the window river's range (riverT clamps its width to 4-30 m), so the two match on the edge */
export function ribbonGeo(lines, M, wx, wz) {
 const P = [];
 const I = [];
 for (const l of lines) {
  const base = P.length / 3;
  /* on a tight bend the inner bank stays inside the turn radius (also of the neighbours), or the strip folds over and faces down */
  const HW = l.map((p, i) => { let w = p[2] / 2; if (i && i < l.length - 1) { const q = l[i - 1], r = l[i + 1], d1 = Math.hypot(p[0] - q[0], p[1] - q[1]), d2 = Math.hypot(r[0] - p[0], r[1] - p[1]), ang = Math.abs(Math.atan2((p[0] - q[0]) * (r[1] - p[1]) - (p[1] - q[1]) * (r[0] - p[0]), (p[0] - q[0]) * (r[0] - p[0]) + (p[1] - q[1]) * (r[1] - p[1]))); if (ang > 1e-3) w = Math.min(w, Math.max(.2, .12 * (d1 + d2) / ang)); } return w; }).map((w, i, A) => Math.min(w, A[Math.max(0, i - 1)] * 2.5, A[Math.min(A.length - 1, i + 1)] * 2.5));
  for (let i = 0; i < l.length; i++) {
   const a = l[Math.max(0, i - 1)];
   const b = l[Math.min(l.length - 1, i + 1)];
   const d = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
   const nx = -(b[1] - a[1]) / d;
   const nz = (b[0] - a[0]) / d;
   const hw = HW[i];
   const x = l[i][0] - wx;
   const z = l[i][1] - wz;
   const y = Math.min(M(x, z), M(x + nx * hw, z + nz * hw), M(x - nx * hw, z - nz * hw)) + 0.25;
   P.push(x + nx * hw, y, z + nz * hw, x - nx * hw, y, z - nz * hw);
   /* counter-clockwise seen from above: the strips face up (their normals and the macro light's steep-face shade read them as flat ground) */
   if (i) I.push(base + 2 * i - 2, base + 2 * i, base + 2 * i - 1, base + 2 * i - 1, base + 2 * i, base + 2 * i + 1);
  }
 }
 return { P: new Float32Array(P), I: new Uint32Array(I) };
}
