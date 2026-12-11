/*
 * windfn.js - the analytic wind and the sway model (pure, no three.js, runs in Node).
 *
 * Wind (T.Wind): { amp, dir:[x,z] (unit), freq (Hz), gust 0..1, gustFreq (Hz), scroll (m/s), region|null, shelter 0..1 }
 * windSig(w, x, z, t) is f(x, z, t): a sum of four incommensurate sines plus a gust envelope, all evaluated on t' = t - u / scroll,
 * where u is the distance along the wind. That is the scrolling pattern: a gust front travels across the world at `scroll` m/s.
 * No springs and no state, so the path tracer (or a motion blur sampler) can evaluate any shutter time.
 *
 * Sway model (see swayDisp, mirrored in TSL by src/graph/sinks/windsway.js): per vertex
 *   - the whole tree leans as a cantilever: tip = SWAY.k0 * H * signal (about 1.6% of the height at strength 1)
 *   - each tube on the vertex's chain (limb level 1..4) rotates about its own base pivot by flex * SWAY.th0 * signal, flex = 1 / (1 + (r / rref)^4)
 *     (stiffness ~ r^4: thick limbs barely move, twigs whip); a child rides on the parent's pivot because the chain terms add up
 *   - needle / twig cards add a small flutter on top
 */
const TAU = Math.PI * 2;
export const SWAY = {
 R: [1, 1.6180339887, 2.7182818285, 4.1213203436],
 A: [0.5, 0.275, 0.15, 0.075],
 P: [0.3, 1.9, 4.1, 5.3],
 base: 0.35,
 swing: 0.65,
 k0: 0.012,
 th0: 0.08,
 gain: 0.5,
 rref: 0.02,
 fm: [1, 1.2, 1.4, 1.7],
 flut: 0.012,
 flutFm: 6,
 slots: 4
};
export const WIND_DEFAULT = () => ({ amp: 1, dir: [1, 0], freq: 0.3, gust: 0.5, gustFreq: 0.045, scroll: 9, region: null, shelter: 0 });
const smooth = (a, b, x) => {
 const t = Math.min(1, Math.max(0, (x - a) / (b - a || 1e-9)));
 return t * t * (3 - 2 * t);
};
/* 1 outside the region; inside, the wind is reduced by `shelter` (a leeward pocket). The region is a band rMin..rMax around (cx, cz), limited to the sector a0..a1 (degrees) */
export function windMask(w, x, z) {
 const r = w.region;
 if (!r || !(w.shelter > 0)) return 1;
 const dx = x - r.cx;
 const dz = z - r.cz;
 const d = Math.hypot(dx, dz);
 let m = smooth(r.rMin - 1, r.rMin, d) * (1 - smooth(r.rMax, r.rMax + 1, d));
 if (r.a1 - r.a0 < 359.9) {
  const a = (((Math.atan2(dz, dx) * 180) / Math.PI - r.a0) % 360 + 360) % 360;
  const span = r.a1 - r.a0;
  m *= smooth(0, 5, a) * (1 - smooth(span - 5, span, a));
 }
 return 1 - w.shelter * m;
}
/* the raw wave at (already scrolled) time tt, without amp and mask */
export function waveAt(w, tt) {
 let s = 0;
 for (let k = 0; k < 4; k++) s += SWAY.A[k] * Math.sin(TAU * w.freq * SWAY.R[k] * tt + SWAY.P[k]);
 const g = 0.5 * (Math.sin(TAU * w.gustFreq * tt) + Math.sin(TAU * w.gustFreq * 1.37 * tt + 1.3));
 return SWAY.base + SWAY.swing * s * (1 + w.gust * g);
}
export const scrolled = (w, x, z, t) => t - (x * w.dir[0] + z * w.dir[1]) / w.scroll;
export const windSig = (w, x, z, t) => w.amp * windMask(w, x, z) * waveAt(w, scrolled(w, x, z, t));
export const hashPhase = (x, y, z) => {
 const v = Math.sin(x * 12.9898 + y * 78.233 + z * 37.719) * 43758.5453;
 return (v - Math.floor(v)) * TAU;
};
/*
 * Displacement of one vertex. a: { x, y, z, piv:[12], flex:[4], H, flutter, flutPhase }, sway = the setting (0 = off).
 * Writes [dx, dy, dz] into out (the wind blows horizontally, the model never moves a vertex vertically).
 */
export function swayDisp(a, w, sway, t, out = [0, 0, 0]) {
 /* a.wx / a.wz: the vertex's place after instancing (phase, scroll and region follow it); a.x / a.y / a.z are the tree's own unscaled coordinates (pivots, height). Absent = the same */
 const wx = a.wx ?? a.x;
 const wz = a.wz ?? a.z;
 const tt = scrolled(w, wx, wz, t);
 const mk = w.amp * windMask(w, wx, wz);
 let m = 0;
 const q = Math.max(0, a.y) / (a.H || 1);
 m += SWAY.k0 * (a.H || 0) * mk * waveAt(w, tt) * q * q;
 /* own tube (slot level-1) and its parent (slot level-2) only: that is all the 2 GPU attributes carry */
 const L = Math.round(a.level);
 let ownPhase = 0;
 for (let j = 0; j < 2; j++) {
  const k = L - 1 - j;
  if (k < 0) break;
  const f = a.flex[k];
  const px = a.piv[k * 3];
  const py = a.piv[k * 3 + 1];
  const pz = a.piv[k * 3 + 2];
  const ph = hashPhase(px, py, pz);
  if (j === 0) ownPhase = ph;
  if (!(f > 0)) continue;
  const th = Math.max(-SWAY.th0, Math.min(SWAY.th0, f * mk * SWAY.gain * waveAt(w, tt * SWAY.fm[k] + ph)));
  m += th * Math.hypot(a.x - px, a.y - py, a.z - pz);
 }
 m += a.flutter * SWAY.flut * mk * waveAt(w, tt * SWAY.flutFm + ownPhase);
 m *= sway;
 out[0] = w.dir[0] * m;
 out[1] = 0;
 out[2] = w.dir[1] * m;
 return out;
}
