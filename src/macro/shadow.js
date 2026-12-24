/* Sun shadow and upwind exposure line-march grids (plan 2d / G6). Pure. Directions use compass degrees: 0 = north (-z), 90 = east (+x). */
import { N, CELL } from './height.js';
const mk = (g, dirDeg, rise, maxSteps, soft) => {
  const h = g.h, o = new Float32Array(N * N), a = dirDeg * Math.PI / 180, dx = Math.sin(a), dz = -Math.cos(a), hmax = g.mtnH + 50;
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
    const c = j * N + i, h0 = h[c] + 1; let minC = 1e9;
    for (let k = 1; k <= maxSteps; k++) {
      const x = i + dx * k, z = j + dz * k; if (x < 0 || z < 0 || x > N - 1.001 || z > N - 1.001) break;
      const xi = x | 0, zi = z | 0, fx = x - xi, fz = z - zi, q = zi * N + xi, ht = (h[q] * (1 - fx) + h[q + 1] * fx) * (1 - fz) + (h[q + N] * (1 - fx) + h[q + N + 1] * fx) * fz, ray = h0 + k * CELL * rise, cl = ray - ht;
      if (cl < minC) minC = cl; if (minC < -soft * 3) break; if (ray > hmax) break;
    }
    o[c] = minC > 1e8 ? 1 : Math.min(1, Math.max(0, (minC + soft * 3) / (soft * 4)));
  }
  return o;
};
/* 1 lit, 0 in shadow, soft over ~10 m of clearance */
export const sunShadow = (g, sunAzimDeg, sunElevDeg) => mk(g, sunAzimDeg, Math.tan(Math.max(.5, sunElevDeg) * Math.PI / 180), N, 4);
/* 1 = exposed or neutral (flat open ground), toward 0 = sheltered lee: how far the terrain upwind (toward windFromDeg, 1.5 km) rises above the cell */
export const exposure = (g, windFromDeg) => { const lit = mk(g, windFromDeg, Math.tan(10 * Math.PI / 180), 75, 4); return lit; };
/* The sun shadow at the fine grid (5 m, the eroded grid of fine.js) with a penumbra (plan: semi-baked light). Pure.
   The sun is a disc of half-angle `rad` (0.27 deg = the sun's 0.54; hazier air widens it): a cell is lit by the share of the disc above the skyline. Two skylines are kept, the ray's rise at the disc's lower and upper edge (tl, tu):
   with the clearance of the highest blocker over each ray, a = m(tl) and b = m(tu) (a >= b; > 0 = blocked), the lit share is 1 for a <= 0, 0 for b >= 0 and -b / (a - b) between: the penumbra widens with the distance D to the
   blocker as D (tu - tl), the physical one (one blocker: m(t) = H - D t is linear in t, so the share is exact up to tan versus angle).
   Exact rays, no smear: the grid is cut along the sun's direction into parallel lines one cell apart (the axis the sun leans on is the line's parameter, the other is sampled between two rows once), each line is one running maximum
   toward the sun, then its values are scattered back to the two cells either side with the weights of the linear interpolation (the weights of a cell add to exactly 1). Two passes' worth of arithmetic per cell: 4 M cells in ~0.2 s.
   h: n x n heights, cell: m, dirDeg: compass degrees TOWARD the sun (as mk above: 0 = north = -z), elev: the sun's centre elevation. Returns Uint8Array n x n, 255 = lit. */
export function sunShadowFine(h, n, cell, dirDeg, elev, rad = 0.27) {
  const a = dirDeg * Math.PI / 180, dx = Math.sin(a), dz = -Math.cos(a), xDom = Math.abs(dx) >= Math.abs(dz);
  const da = xDom ? dx : dz, db = xDom ? dz : dx, sa = Math.sign(da) || 1, kb = db / Math.abs(da) * sa; /* the line's b per step of a (a grows with i) */
  const strA = xDom ? 1 : n, strB = xDom ? n : 1, step = cell * Math.hypot(1, db / da);
  const D = Math.PI / 180, e = Math.max(0.5, elev), tl = Math.tan(Math.max(0.02, e - rad) * D), tu = Math.tan((e + rad) * D), sl = step * tl, su = step * tu;
  const acc = new Float32Array(n * n), nm1 = n - 1;
  const r0 = Math.floor(Math.min(-1, -kb * nm1 - 1)), r1 = Math.ceil(Math.max(n, n - kb * nm1 + 1));
  for (let r = r0; r <= r1; r++) {
    let Tl = -1e9, Tu = -1e9, hp = -1e9;
    for (let q = 0; q < n; q++) {
      const i = sa > 0 ? nm1 - q : q, z = r + kb * i; /* sunward first */
      if (z <= -1 || z >= n) { if (Tl > -1e8) break; continue; } /* outside: before the line enters it nothing is blocked; after it leaves, done */
      const zc = z < 0 ? 0 : z > nm1 ? nm1 : z, jz = zc | 0, f = zc - jz, p = jz * strB + i * strA, hh = f > 0 && jz < nm1 ? h[p] * (1 - f) + h[p + strB] * f : h[p];
      Tl = Math.max(Tl, hp) - sl; Tu = Math.max(Tu, hp) - su; hp = hh;
      const m1 = Tl - hh, m2 = Tu - hh, L = m1 <= 0 ? 1 : m2 >= 0 ? 0 : -m2 / (m1 - m2);
      const j0 = Math.floor(z), u = z - j0;
      if (j0 >= 0) acc[j0 * strB + i * strA] += L * (1 - u);
      if (j0 + 1 <= nm1 && u > 0) acc[(j0 + 1) * strB + i * strA] += L * u;
    }
  }
  const o = new Uint8Array(n * n);
  for (let c = 0; c < o.length; c++) o[c] = Math.min(255, Math.round(acc[c] * 255));
  return o;
}
/* The shared RG8 layout proposed with the sky bake (mtn-skybake): R = sun lit (sunShadowFine), G = sky visibility, 255 = open sky until the sky bake writes it. Same grid as the fine one (n x n, 5 m).
   Not a sampler of the ground shader today (it sits at the limit: the sun shadow rides in shTex.R at 8 m); the layout is ready for the one texture that would replace it. */
export function packSunSky(sun, sky = null) {
  const o = new Uint8Array(sun.length * 2);
  for (let i = 0; i < sun.length; i++) { o[i * 2] = sun[i]; o[i * 2 + 1] = sky ? sky[i] : 255; }
  return o;
}
