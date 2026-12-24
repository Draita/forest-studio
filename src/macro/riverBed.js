/* River beds in the 5 m grid (fine.js hf). Pure. The rivers are D8 lines of the 20 m grid; the finer erosion and the drawn bends move the ground under them, so a
   painted river climbed over humps. Here every course gets a water level that only falls downstream and the ground is cut (or filled) to it, with banks. */
import { NF, FCELL } from './fine.js';
import { HALF, vn } from './height.js';
import { curvatures } from './riverLine.js';
import { lakeWeight } from './lakeSurf.js';
import { hyp } from '../lib/util.js';

export const DROP = 0.9; /* water below the bank (m) */
const KR = 4, KB = 8; /* KB: the rounding of the floodplain fill's end (where the fill level falling away from the bank meets the rising old ground) reaches 8 m of height, so a V that 5 m cells could not hold (0.513 m under the 4.9 m chunk mesh) reads 0.33 m */
/* lake = { lakeId, lakes } of the 20 m grid: the level of the lake under (x, z), or null */
const NN = 501, CC = 20;
const lakeAtXZ = (lake, x, z) => { if (!lake) return -1; const i = Math.round((x + HALF) / CC), j = Math.round((z + HALF) / CC); return i < 0 || j < 0 || i >= NN || j >= NN ? -1 : lake.lakeId[j * NN + i]; };
const lakeLv = (lake, x, z) => { const id = lakeAtXZ(lake, x, z); return id >= 0 ? lake.lakes[id].level : null; };
const at = (f, x, z) => {
 const u = Math.min(NF - 1.001, Math.max(0, (x + HALF) / FCELL)), v = Math.min(NF - 1.001, Math.max(0, (z + HALF) / FCELL)), i = u | 0, j = v | 0, a = u - i, b = v - j, c = j * NF + i;
 return (f[c] * (1 - a) + f[c + 1] * a) * (1 - b) + (f[c + NF] * (1 - a) + f[c + NF + 1] * a) * b;
};
/* the water level along a course: between the running minimum from the source (all cut) and the running maximum from the outlet (all fill), both falling
   downstream, half and half; `end` is the level of the river it joins */
export function levels(f, l, end = -1e9, lake = null) {
 const n = l.length, lo = new Float64Array(n), hi = new Float64Array(n);
 for (let i = 0; i < n; i++) lo[i] = hi[i] = (lakeLv(lake, l[i][0], l[i][1]) ?? at(f, l[i][0], l[i][1])) - DROP; /* in a lake: the lake's own level, not its bed (the river was filled up the bed to a hump downstream: lake 6 stood 10 m over its water) */
 for (let i = 1; i < n; i++) lo[i] = Math.min(lo[i], lo[i - 1]);
 for (let i = n - 2; i >= 0; i--) hi[i] = Math.max(hi[i], hi[i + 1]);
 let L = lo.map((v, i) => Math.max(end, (v + hi[i]) / 2));
 for (let k = 0; k < 6; k++) L = L.map((v, i) => (i && i < n - 1 ? (L[i - 1] + 2 * v + L[i + 1]) / 4 : v));
 return L;
}
/* cuts every river into f in place along its drawn line (riverLine.js: lines[i] belongs to rivers.filter(long)[i]); returns the courses with their level: [[x, z, width, braid, level], ...].
   Banks are asymmetric: a cut bank, higher and steeper, on the outside of a bend, a low gravel slope on the inside */
export function carveRivers(f, rivers, lines, lake = null) {
 const R = 40, cell = new Map(), out = [], D = new Float32Array(NF * NF).fill(1e9), Y = new Float32Array(NF * NF), O = new Float32Array(NF * NF), hit = []; /* per cell the distance from the nearest drawn edge and its level */
 /* one row of cells beside one segment */
 const strip = (o, i0, i1, ax, pz, dx, dz, l2, W2, ra, dr, La, dL, bend, Ks) => {
  for (let i = i0; i <= i1; i++) {
   const px = i * FCELL - HALF - ax, t = px * dx + pz * dz, u = t <= 0 ? 0 : t >= l2 ? 1 : t / l2, ex = px - u * dx, ez = pz - u * dz, e2 = ex * ex + ez * ez;
   if (e2 > W2) continue;
   const d = Math.sqrt(e2) - ra - dr * u, c = o + i;
   if (d >= D[c]) continue;
   if (D[c] === 1e9) hit.push(c);
   D[c] = d;
   Y[c] = La + dL * u;
   O[c] = bend * ((dx * ez - dz * ex) * Ks < 0 ? 1 : -1); /* + outside of the bend, - inside */
  }
 };
 for (const [ri, raw] of (rivers ?? []).filter(l => l.length > 2).entries()) {
  const e = raw[raw.length - 1], l = lines[ri], K = curvatures(l), L = levels(f, l, cell.get(e[0] + ',' + e[1]), lake);
  for (let i = 0, k = 0; i < raw.length; i++) {
   /* the drawn line runs along the raw cells in order: the nearest drawn point from the last one on */
   let b = 1e9, m = k;
   for (let q = k; q < Math.min(l.length, k + 40); q++) { const d = hyp(l[q][0] - raw[i][0], l[q][1] - raw[i][1]); if (d < b) (b = d), (m = q); }
   k = m;
   const c = raw[i][0] + ',' + raw[i][1];
   if (!cell.has(c)) cell.set(c, L[m]);
  }
  for (let s = 0; s < l.length - 1; s++) {
   const a = l[s], b = l[s + 1], ra = a[2] / 2, rb = b[2] / 2, dx = b[0] - a[0], dz = b[1] - a[1], l2 = dx * dx + dz * dz || 1, W = Math.max(ra, rb) + R;
   const i0 = Math.max(0, Math.ceil((Math.min(a[0], b[0]) - W + HALF) / FCELL)), i1 = Math.min(NF - 1, Math.floor((Math.max(a[0], b[0]) + W + HALF) / FCELL));
   const j0 = Math.max(0, Math.ceil((Math.min(a[1], b[1]) - W + HALF) / FCELL)), j1 = Math.min(NF - 1, Math.floor((Math.max(a[1], b[1]) + W + HALF) / FCELL));
   const x0 = Math.min(a[0], b[0]), x1 = Math.max(a[0], b[0]), z0 = Math.min(a[1], b[1]), z1 = Math.max(a[1], b[1]), bend = Math.min(1, Math.max(0, (Math.abs(K[s]) - 0.004) / 0.016));
   for (let j = j0; j <= j1; j++) {
    const z = j * FCELL - HALF, o = Math.max(0, z0 - z, z - z1), hw = Math.sqrt(Math.max(0, W * W - o * o)) + 0.01; /* the row only as far as the reach W goes at this distance from the segment */
    strip(j * NF, Math.max(i0, Math.ceil((x0 - hw + HALF) / FCELL)), Math.min(i1, Math.floor((x1 + hw + HALF) / FCELL)), a[0], z - a[1], dx, dz, l2, W * W, ra, rb - ra, L[s], L[s + 1] - L[s], bend, K[s]);
   }
  }
  out.push(l.map((p, i) => [...p, L[i]]));
 }
 /* banks: a low cut bank, then a slope that steepens slowly (55 % at 10 m, 80 % at 20 m): steeper than the 5 m grid can draw it became a row of ribs. Slow noise stretches it, so a bank is broad here and short there */
 for (const c of hit) {
  const x = c % NF, z = (c / NF) | 0, f0 = f[c], t = Math.max(0, D[c] - 1) * (0.62 + 0.55 * vn(x / 9, z / 9, 811) + 0.3 * vn(x / 3.7, z / 3.7, 812)), o = O[c], bk = 1 + (o > 0 ? 0.5 * o * Math.min(1, t / 2.5) : 0.3 * o * Math.min(1, t / 3)), up = Y[c] + DROP * bk * Math.min(1, t / 4.5) + 0.3 * Math.max(0, t - 3) + t * t / 80, dn = Y[c] + DROP * Math.min(1, t / 3) - 0.6 * Math.max(0, t - 12); /* no pit below the water beside the channel */
  /* a rounded crease where the bank meets the old ground, sharp at the water */
  const k = Math.min(KR, t * 0.6), a = Math.max(0, k - Math.abs(up - f[c])), v = Math.min(up, f[c]) - (k ? (a * a) / (4 * k) : 0), kb = Math.min(KB, t * 0.6), b = Math.max(0, kb - Math.abs(v - dn));
  f[c] = Math.max(dn, v) + (kb ? (b * b) / (4 * kb) : 0);
  /* a lake's bed is not a river bed: the cut and fill fade out over the lake (smooth weight of lakeSurf.js), no rectangular pits at the lake cells' edges */
  if (lake) { const w = lakeWeight(lake, x * FCELL - HALF, z * FCELL - HALF); if (w > 0) f[c] = f0 + (f[c] - f0) * (1 - w); }
 }
 return out;
}
