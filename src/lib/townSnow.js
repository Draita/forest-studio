/* townSnow.js - the old town's trodden-snow street ribbons and market plaza as plain vertex data (no three.js, so the checks can measure the colours headless). sinks/city.js wraps them in BufferGeometry. */
import PAVE from './paving.json' with { type: 'json' };
export const lin3 = c => c.map(x => x ** 2.2);
/* hash 0..1 at a lattice point, and smooth value noise over it (bilinear with smoothstep), so the snow relief is soft lumps, not per-vertex jitter */
export const hz = (i, j, n) => {
 const t = Math.sin(i * 127.1 + j * 311.7 + n * 74.7) * 43758.5453;
 return t - Math.floor(t);
};
export const nz = (x, z, n) => {
 const i = Math.floor(x);
 const j = Math.floor(z);
 const fx = x - i;
 const fz = z - j;
 const u = fx * fx * (3 - 2 * fx);
 const v = fz * fz * (3 - 2 * fz);
 const a = hz(i, j, n) + (hz(i + 1, j, n) - hz(i, j, n)) * u;
 const b = hz(i, j + 1, n) + (hz(i + 1, j + 1, n) - hz(i, j + 1, n)) * u;
 return a + (b - a) * v;
};
/* boot prints: one jittered oval dent per 0.6 m cell on a random subset of cells; returns depth 0..1 */
export const bootPrint = (x, z) => {
 const ci = Math.floor(x / 0.6);
 const cj = Math.floor(z / 0.6);
 let d = 0;
 for (let i = ci - 1; i <= ci + 1; i++) {
  for (let j = cj - 1; j <= cj + 1; j++) {
   if (hz(i, j, 41) < 0.4) continue;
   const px = (i + 0.2 + 0.6 * hz(i, j, 43)) * 0.6;
   const pz = (j + 0.2 + 0.6 * hz(i, j, 47)) * 0.6;
   const a = hz(i, j, 53) * 3.14159;
   const dx = x - px;
   const dz = z - pz;
   const l = dx * Math.cos(a) + dz * Math.sin(a);
   const w = -dx * Math.sin(a) + dz * Math.cos(a);
   d = Math.max(d, Math.exp(-((l / 0.17) ** 2 + (w / 0.08) ** 2)) * (0.6 + 0.4 * hz(i, j, 59)));
  }
 }
 return d;
};
export const smooth = (a, b, x) => {
 const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
 return t * t * (3 - 2 * t);
};
export const mix3 = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
const K = PAVE.street;
/* a trodden-snow vertex: [colour, height offset, wetness] at lateral position t (-1..1) across a street of width w, or a plaza ring (heap 0..1 toward the walls) */
export function trodden(x, z, heap, ctr, track) {
 const n = nz(x * 0.6, z * 0.6, 3) * 0.5 + nz(x * 0.13, z * 0.13, 5) * 0.5;
 const mid = 1 - heap;
 let c = mix3(K.snow, K.heap, heap);
 c = mix3(c, K.trod, Math.min(1, ctr * (0.6 + 0.6 * n)) * mid * K.trodMix);
 c = mix3(c, K.slush, track * K.rutMix);
 /* bare wet cobbles showing through where the snow is trodden thin: low-frequency patches, most likely on the walking line, still a little into the heap */
 const B = K.bare;
 const bare = smooth(B.lo, B.hi, nz(x * B.scale, z * B.scale, 67)) * (0.25 + 0.75 * Math.min(1, ctr + track)) * (1 - heap * B.reach);
 c = mix3(c, K.cobble, bare * B.mix);
 /* dirty slush against the frontages, blue-grey shade patches; 2-3 cm lumps and boot prints on the trodden middle */
 const dirt = smooth(0.35, 0.8, heap) * smooth(0.2, 0.55, nz(x * 0.23, z * 0.23, 19));
 c = mix3(c, [0.6, 0.55, 0.5], 0.4 * dirt);
 c = mix3(c, [0.8, 0.85, 0.93], 0.2 * smooth(-0.2, 0.6, nz(x * 0.4, z * 0.4, 23)) * (1 - dirt));
 const k = 0.97 + 0.06 * nz(x * 2.1, z * 2.1, 9);
 const mic = 0.03 * (nz(x * 2.7, z * 2.7, 13) - 0.5) + 0.016 * (nz(x * 6.8, z * 6.8, 17) - 0.5);
 const bp = bootPrint(x, z) * Math.min(1, ctr * 1.6) * mid;
 const boot = bp * 0.035 + Math.max(0, nz(x * 1.1, z * 1.1, 29) - 0.6) * 0.04 * ctr * mid;
 c = mix3(c, K.slush, K.boots * bp);
 const slush = smooth(0.55, 0.8, nz(x * 0.17, z * 0.17, 71)) * mid * 0.6;
 c = mix3(c, K.slush, slush * 0.7);
 /* grey slush along the wall foot (the gutter line), patchy */
 const foot = smooth(0, K.foot.lo, heap) * (1 - smooth(K.foot.hi, K.foot.hi + 0.3, heap));
 c = mix3(c, K.slush, K.foot.mix * foot * smooth(0.3, 0.6, nz(x * 0.3, z * 0.3, 77)));
 /* wet: thin puddles in the wheel tracks, melt water along the foot of the wall heap, wet slush and wet stones; heaped snow stays matte. Water darkens the slush */
 const wet = Math.min(1, Math.max(track * (0.4 + 0.6 * smooth(0.35, 0.65, nz(x * 0.3, z * 0.3, 37))), foot * smooth(0.4, 0.7, nz(x * 0.15, z * 0.15, 39)), slush * 1.2, bare * B.wet, ctr * 0.5 * smooth(0.55, 0.8, nz(x * 0.4, z * 0.4, 41))) * (1 - smooth(0.3, 0.6, heap)));
 return [lin3(c).map(v => v * k * (1 - 0.3 * wet)), 0.12 * heap * (0.8 + 0.4 * n) - 0.03 * ctr * mid - 0.03 * track - 0.015 * slush - 0.02 * bare + mic - boot, Math.min(wet, K.wetCap)];
}
/* ribbon along polylines draped on the ground: pts [[x,z]], width w, lift above the ground. Cross-section of 11 columns: snow heaped toward the edges (soft
   edge, no hard polygon rim), a trodden middle, two shallow wheel grooves with slush in wide streets; colours per vertex */
export function ribbonData(list, ground, lift) {
 const pos = [];
 const col = [];
 const w1 = [];
 const idx = [];
 const T = Array.from({ length: 25 }, (_, i) => -1 + i / 12);
 const NC = T.length;
 for (const [a, b, w] of list) {
  const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
  if (len < 0.01) continue;
  const n = Math.max(1, Math.ceil(len / 0.4));
  const nx = -(b[1] - a[1]) / len;
  const nzv = (b[0] - a[0]) / len;
  const base = pos.length / 3;
  for (let k = 0; k <= n; k++) {
   const cx = a[0] + ((b[0] - a[0]) * k) / n;
   const cz = a[1] + ((b[1] - a[1]) * k) / n;
   const wob = 0.12 * Math.sin(k * 1.7 + a[0] * 0.3);
   for (const t of T) {
    const o = (t * w) / 2;
    const x = cx + nx * o;
    const z = cz + nzv * o;
    const at = Math.abs(t);
    const heap = smooth(0.62, 1.0, at);
    const W = K.walk;
    const sway = W.sway * (nz(cx * W.swayScale, cz * W.swayScale, 83) - 0.5) * 2;
    const ctr = Math.exp(-(((t - sway) / W.w) ** 2)) * (W.lo + (W.hi - W.lo) * nz(cx * 0.05, cz * 0.05, 85));
    const track = w >= 2.6 ? Math.exp(-(((Math.abs(o + wob) - 0.8) / K.rutW) ** 2)) * (1 - heap) * (K.rutMin + (1 - K.rutMin) * smooth(K.rutGate[0], K.rutGate[1], nz(cx * 0.09, cz * 0.09, 87) - 0.5)) : 0;
    const [c, dy, wt] = trodden(x, z, heap, ctr, track);
    pos.push(x, ground(x, z) + lift + dy, z);
    col.push(...c);
    w1.push(wt, 0.5);
   }
   if (k) {
    const i = base + (k - 1) * NC;
    /* counter-clockwise seen from above (lateral axis = left of travel): the other order faced down and the street material (front faces only) culled every ribbon, leaving the terrain snow showing */
    for (let q = 0; q < NC - 1; q++) idx.push(i + q, i + q + 1, i + q + NC, i + q + 1, i + q + NC + 1, i + q + NC);
   }
  }
 }
 return { pos, col, w1, idx };
}

/* the market plaza: rings shrunk toward the centroid, snow heaped at the rim, trodden and slushy inside */
export function plazaData(poly, ground, lift) {
 const n = poly.length;
 let cx = 0;
 let cz = 0;
 for (const q of poly) {
  cx += q[0] / n;
  cz += q[1] / n;
 }
 const F = [1, 0.93, 0.8, 0.6, 0.38, 0.16];
 const pos = [];
 const col = [];
 const w1 = [];
 const idx = [];
 for (const f of F) {
  for (const q of poly) {
   const x = cx + (q[0] - cx) * f;
   const z = cz + (q[1] - cz) * f;
   const heap = smooth(0.8, 1.0, f);
   const patch = smooth(0.1, 0.5, nz(x * 0.11, z * 0.11, 31));
   const ctr = Math.min(1, (1 - smooth(0.2, 0.9, f)) * (1 + K.plaza.centre) + patch * 0.7);
   const [c, dy, wt] = trodden(x, z, heap, ctr, patch * 0.4 * (1 - heap));
   pos.push(x, ground(x, z) + lift + dy, z);
   col.push(...c);
   w1.push(wt, 0.5);
  }
 }
 for (let r = 0; r + 1 < F.length; r++) {
  for (let i = 0; i < n; i++) {
   const a = r * n + i;
   const b = r * n + ((i + 1) % n);
   idx.push(a, a + n, b, b, a + n, b + n);
  }
 }
 return { pos, col, w1, idx };
}
