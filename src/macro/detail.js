/* Near-chunk rock detail (r8 stage B): metres to add to the macro height at (x, z) on steep faces only, deterministic (hash noise of the world position).
   Gullies are derivative-damped ridged noise (the fall-line branching erosion leaves: a gully's own slope suppresses finer cuts on its walls, the idea of Inigo Quilez's
   "Elevated" erosion fbm), ledges are a noisy staircase of altitude (strata), both weighted by the slope so floors, snowfields and scree stay as they are. */
import { vn } from './height.js';
import { sstep } from '../lib/util.js';

export function detailH(x, z, y, slope, seed = 0) {
  const st = sstep(0.45, 1.1, slope);
  if (st <= 0) return 0;
  let g = 0, amp = 3.2, fx = x / 22, fz = z / 22, damp = 0, px = 0;
  for (let k = 0; k < 4; k++) {
    const a = vn(fx, fz, seed + 500 + k * 5), b = vn(fx + 0.07, fz, seed + 500 + k * 5), r = 1 - Math.abs(2 * a - 1);
    damp += Math.abs(b - a) * 16;
    g += amp * r * r / (1 + damp);
    amp *= 0.5; fx = fx * 2.1 + 5.1; fz = fz * 2.1 - 3.3; px = a;
  }
  const u = y / 7 + 0.7 * vn(x / 45, z / 45, seed + 520), s = Math.floor(u), f = u - s, stair = s + sstep(0.2, 0.8, f);
  return st * (g - 3.2 * 0.45 + (stair - u) * 2.4);
}
