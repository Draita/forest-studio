/* Near-chunk rock detail (r8 stage B): metres to add to the macro height at (x, z) on steep faces only, deterministic (hash noise of the world position).
   Gullies are derivative-damped ridged noise (the fall-line branching erosion leaves: a gully's own slope suppresses finer cuts on its walls, the idea of Inigo Quilez's
   "Elevated" erosion fbm), ledges are a noisy staircase of altitude (strata), both weighted by the slope so floors, snowfields and scree stay as they are. */
import { vn } from './height.js';
import { sstep } from '../lib/util.js';

export const DR = { res: 3 }; /* vertex spacing of the mesh being built: octaves finer than 3 vertices are skipped (they alias into spikes) */
export function detailH(x, z, y, slope, seed = 0, gx = 0, gz = 0) {
  const st = sstep(0.3, 0.9, slope);
  if (st <= 0) return 0;
  /* couloirs and ribs: ridged noise stretched along the local fall line (gx, gz = macro gradient), coarse ribs ~55 m apart down to ~12 m gullies, amplitude follows the slope */
  const gl = Math.hypot(gx, gz) || 1, ux = gx / gl, uz = gz / gl;
  const q = x * -uz + z * ux, a = x * ux + z * uz;
  let g = 0, amp = 9, fq = q / 55, fa = a / 260, tot = 0;
  for (let k = 0; k < 4; k++) {
    if (55 / Math.pow(2.2, k) < 3 * DR.res) break;
    const r = 1 - Math.abs(2 * vn(fq, fa, seed + 500 + k * 5) - 1);
    g += amp * r * r; tot += amp;
    amp *= 0.5; fq = fq * 2.2 + 5.1; fa = fa * 1.8 - 3.3;
  }
  if (tot <= 0) return 0;
  return st * (0.5 + Math.min(slope, 1.6) * 0.6) * (g - tot * 0.4);
}
