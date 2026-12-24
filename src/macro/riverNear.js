/* CPU side of the painted river (riverPaint.js): metres from the drawn river edge (negative inside) at a world point, from the same lines (riverLine.js, g.rl) and half widths the
   distance field is baked from. Used by the tree worker to keep trees out of the channel. Pure data in, no DOM, so it runs in the worker. */
const B = 64;
export function riverEdge(lines, wx, wz) {
 const bins = new Map();
 for (const l of lines ?? []) {
  for (let s = 0; s < l.length - 1; s++) {
   const a = l[s], b = l[s + 1];
   const ra = a[2] / 2, rb = b[2] / 2;
   const seg = [a[0], a[1], b[0] - a[0], b[1] - a[1], ra, rb];
   const i0 = Math.floor((Math.min(a[0], b[0]) - ra - 9) / B), i1 = Math.floor((Math.max(a[0], b[0]) + ra + 9) / B);
   const j0 = Math.floor((Math.min(a[1], b[1]) - ra - 9) / B), j1 = Math.floor((Math.max(a[1], b[1]) + ra + 9) / B);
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
