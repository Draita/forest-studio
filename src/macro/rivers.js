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
/* how far the run goes on past the window's edge (m): the window's ribbon runs on under the apron (apron.js AB) to meet the macro's painted river beyond it */
export const EXT = 38; /* past the apron (34 m) and 4 m into the painted river: the ribbon's water runs on under the apron until the macro paint takes over (the strip between was painted snow) */
/* the run's ends, in order: the far end (EXT m past the border, on the same drawn line), the exact crossing of the border, then the run itself; and the same at the other end. A line that ends
   (its source, the map's edge) just stops. */
function capRun(run, C, a, b) {
 const cap = (from, step) => {
  const out = [];
  let j = from + step, last = C[from];
  if (j < 0 || j >= C.length) return out;
  out.push(exitPt(C[from], C[j], WIN)); /* the exact crossing of the border */
  while (j >= 0 && j < C.length && inside(C[j], WIN + EXT)) { out.push(C[j]); last = C[j]; j += step; }
  if (j >= 0 && j < C.length) out.push(exitPt(last, C[j], WIN + EXT));
  return out;
 };
 const front = cap(a, -1).reverse(), back = cap(b, 1);
 run.unshift(...front);
 run.push(...back);
}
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
/* the drawn segments (g.rl) that belong to a course [[x, z, w], ...] of raw points, each [ax, az, bx, bz, place of a, place of b] in window coordinates, the place counted along the course. A raw line belongs to it
   only where it steps from one point of the course to the next: of a river that is joined halfway, the reach above the junction is another river's */
function ownSegments(g, C, wx, wz) {
 const at = new Map(C.map((p, i) => [key(p[0], p[1]), i])), out = [];
 g.rivers.filter(l => l.length > 2).forEach((l, n) => {
  const d = g.rl?.[n], ix = l.map(p => at.get(key(p[0], p[1])) ?? -1);
  for (let i = 0; d && i + 1 < d.length; i++) {
   const r = Math.min(l.length - 2, Math.floor(d[i][4])), o = ix[r];
   if (o >= 0 && ix[r + 1] === o + 1) out.push([d[i][0] - wx, d[i][1] - wz, d[i + 1][0] - wx, d[i + 1][1] - wz, o + d[i][4] - r, o + d[i + 1][4] - r]);
  }
 });
 return out;
}
/* each point [x, z, w, braid, place] of the window's course moved onto the drawn line of the same river, when that is within SNAP m: the smoothed whole course cuts the corner at a junction, where the drawn lines of the two
   rivers meet at an angle. Only the drawn reach within NEAR raw points (20 m each) of the same place counts, so a point never jumps to a river beside it or to the next bend. An end on a border moves along that border */
const SNAP = 8, NEAR = 3;
function snapToLines(path, own) {
 const on = path.map((p, n) => {
  const h = Math.max(Math.abs(p[0]), Math.abs(p[1])), end = (n === 0 || n === path.length - 1) && Math.abs(h - WIN - EXT) < 0.01;
  let bd = SNAP, bq = null;
  for (const [ax, az, bx, bz, a, b] of own) {
   if (b < p[4] - NEAR || a > p[4] + NEAR) continue;
   const dx = bx - ax, dz = bz - az;
   let t = Math.max(0, Math.min(1, ((p[0] - ax) * dx + (p[1] - az) * dz) / (dx * dx + dz * dz || 1)));
   if (end) {
    const k = Math.abs(p[0]) > Math.abs(p[1]) ? 0 : 1;
    t = (p[k] - (k ? az : ax)) / ((k ? dz : dx) || 1e-9);
    if (t < 0 || t > 1) continue;
   }
   const qx = ax + dx * t, qz = az + dz * t, d = Math.hypot(p[0] - qx, p[1] - qz);
   if (d < bd && !(end && Math.max(Math.abs(qx), Math.abs(qz)) > h + 0.01)) { bd = d; bq = [qx, qz]; }
  }
  if (bq) { p[0] = bq[0]; p[1] = bq[1]; }
  return !!bq;
 });
 /* a point moved out past the end would turn the river back; one just out of reach between two that moved would stick out as a kink */
 return path.filter((p, n) => n === 0 || n === path.length - 1 || (inside(p, WIN + EXT) && (on[n] || !on[n - 1] || !on[n + 1])));
}
export function windowRiver(g, wx, wz, maxPts = 200) {
 if (!g?.rivers?.length) return null;
 const P = graph(g.rivers);
 let best = null;
 for (const p of P.values()) if (inside([p.x - wx, p.z - wz], WIN) && (!best || p.w > best.w)) best = p;
 if (!best) return null;
 /* the same line the painted river, the carved bed and the tree clearance use (riverLine.js), in window coordinates */
 const raw = course(best), C = riverLine(raw, makeHAt(g.h, g.n, g.cell, g.half)).map(q => [q[0] - wx, q[1] - wz, ...q.slice(2)]);
 /* the inside run that holds the widest point, with exact crossings on the edge */
 const i0 = C.reduce((m, q, i) => (inside(q, WIN) && (!inside(C[m], WIN) || q[2] > C[m][2]) ? i : m), 0);
 let a = i0;
 let b = i0;
 while (a > 0 && inside(C[a - 1], WIN)) a--;
 while (b < C.length - 1 && inside(C[b + 1], WIN)) b++;
 const run = C.slice(a, b + 1);
 capRun(run, C, a, b);
 if (run.length < 3) return null;
 const step = Math.ceil(run.length / maxPts);
 const cut = run.filter((_, i) => i % step === 0 || i === run.length - 1).map(q => [...q]);
 const pts = snapToLines(cut, ownSegments(g, raw, wx, wz)); /* the drawn lines (g.rl) are what the macro paints and carves beside the window: the same centre line to the cm on both sides of the border */
 const path = pts.map(q => [+q[0].toFixed(1), +q[1].toFixed(1)]);
 let len = 0;
 for (let i = 1; i < path.length; i++) len += Math.hypot(path[i][0] - path[i - 1][0], path[i][1] - path[i - 1][1]);
 return len < 60 ? null : { path, w: best.w, src: a === 0, we: [run[0][2] ?? best.w, run.at(-1)[2] ?? best.w] };
}

/* every other piece of a macro course inside the window: the pieces of the widest course besides the one windowRiver carries (a bend that leaves and comes back), and the other courses
   (a second river, a tributary up to where it joins, one that only clips a corner). window coordinates, each [{ path, w, src }] a run of 20 m or more inside |x|, |z| < 450 with exact crossings on the edge.
   Without them the macro paints and carves its river outside the border and the window ground there is plain snow: a river that stops dead along the edge. */
const JOIN = 3; /* m from the other course's line: on it */
export function windowRivers(g, wx, wz, maxPts = 200) {
 const lines = g?.rl ?? [];
 if (!lines.length) return [];
 const mr = windowRiver(g, wx, wz, maxPts), out = [];
 /* the drawn lines themselves (g.rl, what the macro paints and carves outside the border): the same centre line and width on both sides */
 for (const l of lines) {
  if (l.length < 3) continue;
  const C = l.map(q => [q[0] - wx, q[1] - wz, q[2]]);
  if (!C.some(q => Math.max(Math.abs(q[0]), Math.abs(q[1])) < WIN + 60)) continue;
  for (const r of runs(C, 20)) out.push(pack(r, maxPts));
 }
 /* the widest run of the main course is MF.riv; a line that runs along one already kept (a tributary's last cells beside its main course) is not a second river */
 const keep = mr ? [mr.path] : [], res = [];
 for (const k of out) {
  const tol = Math.max(6, k.w * 0.6), near = k.path.filter(p => keep.some(q => dist2(p, q) < tol)).length;
  if (near > k.path.length * 0.6) continue;
  /* where it has run into a course already kept and stays on it to its end, it stops: two waters and two pairs of banks lay on top of each other for up to 170 m (window moved by (640, 2900)) */
  let e = k.path.length; while (e > 0 && keep.some(q => dist2(k.path[e - 1], q) < JOIN)) e--;
  if (e < k.path.length - 1) { if (e < 2) continue; k.we = [k.we[0], k.we[0] + (k.we[1] - k.we[0]) * e / (k.path.length - 1)]; k.path = k.path.slice(0, e + 1); }
  res.push(k); keep.push(k.path);
 }
 return res;
}
const dist2 = (p, path) => { let b = 1e9; for (let i = 0; i + 1 < path.length; i++) { const a = path[i], c = path[i + 1], dx = c[0] - a[0], dz = c[1] - a[1], t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dz) / (dx * dx + dz * dz || 1))); b = Math.min(b, Math.hypot(p[0] - a[0] - dx * t, p[1] - a[1] - dz * t)); } return b; };
/* the inside runs of a smoothed polyline [x, z, w] (window coordinates) of 20 m or more, ends on the edge where it crosses it */
function runs(C, minLen) {
 const res = [];
 for (let i = 0; i < C.length; ) {
  if (!inside(C[i], WIN)) { i++; continue; }
  let a = i, b = i;
  while (b < C.length - 1 && inside(C[b + 1], WIN)) b++;
  const run = C.slice(a, b + 1);
  capRun(run, C, a, b);
  let len = 0;
  for (let k = 1; k < run.length; k++) len += Math.hypot(run[k][0] - run[k - 1][0], run[k][1] - run[k - 1][1]);
  if (len >= minLen && run.length >= 3) res.push({ run, w: Math.max(...run.map(q => q[2] ?? 0)), src: a === 0 });
  i = b + 1;
 }
 return res;
}
function pack(r, maxPts) {
 const step = Math.ceil(r.run.length / maxPts);
 return { path: r.run.filter((_, i) => i % step === 0 || i === r.run.length - 1).map(q => [+q[0].toFixed(1), +q[1].toFixed(1)]), w: r.w, src: r.src, we: [r.run[0][2] ?? r.w, r.run.at(-1)[2] ?? r.w] };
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
