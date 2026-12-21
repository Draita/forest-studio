/* CPU side of the painted river (riverPaint.js): metres from the drawn river edge (negative inside) at a world point, from the same smoothed polylines and
   2-7 m half widths the distance field is baked from. Used by the tree worker to keep trees out of the channel. smooth() repeats riverPaint.js' (kept apart so
   that file stays untouched); the two must change together. Pure data in, no DOM, so it runs in the worker. */
export const smooth = l => {
 let q = l;
 for (let it = 0; it < 3; it++) {
  const o = [q[0]];
  for (let i = 0; i < q.length - 1; i++) {
   const a = q[i], b = q[i + 1];
   o.push([a[0] * 0.75 + b[0] * 0.25, a[1] * 0.75 + b[1] * 0.25, a[2] * 0.75 + b[2] * 0.25], [a[0] * 0.25 + b[0] * 0.75, a[1] * 0.25 + b[1] * 0.75, a[2] * 0.25 + b[2] * 0.75]);
  }
  o.push(q[q.length - 1]);
  q = o;
 }
 return q.map((p, i) => [p[0], p[1], p[2] * (0.75 + 0.5 * (0.5 + 0.5 * Math.sin(i * 0.11 + p[0] * 0.003)))]);
};
const B = 64;
export function riverEdge(rivers, wx, wz) {
 const bins = new Map();
 for (const l of (rivers ?? []).filter(r => r.length > 2).map(smooth)) {
  for (let s = 0; s < l.length - 1; s++) {
   const a = l[s], b = l[s + 1];
   const ra = Math.min(7, Math.max(2, a[2] / 2)), rb = Math.min(7, Math.max(2, b[2] / 2));
   const seg = [a[0], a[1], b[0] - a[0], b[1] - a[1], ra, rb];
   const i0 = Math.floor((Math.min(a[0], b[0]) - 9) / B), i1 = Math.floor((Math.max(a[0], b[0]) + 9) / B);
   const j0 = Math.floor((Math.min(a[1], b[1]) - 9) / B), j1 = Math.floor((Math.max(a[1], b[1]) + 9) / B);
   for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
    const k = i + ',' + j;
    if (!bins.has(k)) bins.set(k, []);
    bins.get(k).push(seg);
   }
  }
 }
 return (x, z) => {
  const px = x + wx, pz = z + wz;
  let d = 99;
  for (const [ax, az, dx, dz, ra, rb] of bins.get(Math.floor(px / B) + ',' + Math.floor(pz / B)) ?? []) {
   const l2 = dx * dx + dz * dz || 1;
   const u = Math.min(1, Math.max(0, ((px - ax) * dx + (pz - az) * dz) / l2));
   d = Math.min(d, Math.hypot(px - ax - u * dx, pz - az - u * dz) - (ra + (rb - ra) * u));
  }
  return d;
 };
}
