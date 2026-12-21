/* Near-chunk rock detail (r8 stage B): metres to add to the macro height at (x, z) on steep faces only, deterministic (hash noise of the world position).
   Gullies are derivative-damped ridged noise (the fall-line branching erosion leaves: a gully's own slope suppresses finer cuts on its walls, the idea of Inigo Quilez's
   "Elevated" erosion fbm), ledges are a noisy staircase of altitude (strata), both weighted by the slope so floors, snowfields and scree stay as they are. */
import { vn } from './height.js';
import { sstep } from '../lib/util.js';

export function detailH(x, z, y, slope, seed = 0, gx = 0, gz = 0) {
  const st = sstep(0.45, 1.1, slope);
  if (st <= 0) return 0;
  /* gullies are ridged noise stretched along the local fall line (gx, gz = macro gradient): parallel couloirs and spurs, amplitude follows the slope */
  const gl = Math.hypot(gx, gz) || 1, ux = gx / gl, uz = gz / gl;
  const q = x * -uz + z * ux, a = x * ux + z * uz;
  let g = 0, amp = 4.2, fq = q / 20, fa = a / 120;
  for (let k = 0; k < 3; k++) {
    const r = 1 - Math.abs(2 * vn(fq, fa, seed + 500 + k * 5) - 1);
    g += amp * r * r;
    amp *= 0.5; fq = fq * 2.2 + 5.1; fa = fa * 1.7 - 3.3;
  }
  return st * (0.6 + slope * 0.5) * (g - 4.2 * 0.45);
}
