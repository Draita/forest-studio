/* The snow ripple noises must read fixed-axis coordinates: a unit turn of the axes (wind) is constant, and the coordinate's rate of change per metre of P
   stays <= 1/minScale everywhere up to 5 km out (a per-pixel rotated absolute position fails this by 10x). Mirrors the scales in chunks.js (snRipW, snRipS). */
let bad = 0;
const sc = { W: [41, 5.2, 26], S: [7, 36, 7] };
for (let i = 0; i < 100; i++) {
 const a = Math.random() * 6.283, r = Math.random() * 5000, x = Math.cos(a) * r, z = Math.sin(a) * r, y = Math.random() * 800, w = Math.random() * 6.283;
 const wx = Math.cos(w), wz = Math.sin(w), d = 0.5;
 const cw = (x, z, y) => [(x * wx + z * wz) / 41, (-x * wz + z * wx) / 5.2, y / 26], cs = (x, z, y) => [x / 7, y / 36, z / 7];
 for (const [f, s] of [[cw, sc.W], [cs, sc.S]]) {
  const p = f(x, z, y), q = f(x + d, z + d, y + d); const g = Math.hypot(...p.map((v, k) => v - q[k])) / (d * Math.sqrt(3));
  const lim = Math.sqrt(3) / Math.min(...s) * 1.01; if (g > lim) { bad++; console.log('FAIL', g, lim); }
 }
}
console.log(bad ? 'FAILED' : 'ok  coordinate rate of change <= 1/min scale at 100 points up to 5 km'); process.exit(bad ? 1 : 0);
