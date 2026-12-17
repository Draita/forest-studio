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
