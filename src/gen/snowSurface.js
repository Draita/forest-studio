/* snowSurface.js - TSL normal detail + sparkle for the old town's street / plaza snow (street2 material in sinks/city.js), so it reads like the terrain snow instead of flat plastic.
   The normal is a procedural height field of world x/z (soft lumps, wind-sculpted ripples stretched along windDeg, powder grain) perturbed per pixel from screen derivatives of the height
   (Mikkelsen 2010, "Bump Mapping Unparametrized Surfaces on the GPU", as three's BumpMapNode, here fed a node instead of a texture). The sparkle reuses live/sparkle.js glint.
   Tuning: paving.json "snowLook". */
import { Fn, float, vec2, vec3, positionWorld, positionView, normalView, faceDirection, dFdx, dFdy, fwidth, length, mx_noise_float, smoothstep, clamp, dot, cross, normalize, attribute, sign, abs } from 'three/tsl';
import { glint } from '../live/sparkle.js';
import { sunU, sunC } from '../snowmat.js';
import PAVE from '../lib/paving.json' with { type: 'json' };

const L = PAVE.snowLook;
const WA = (L.windDeg * Math.PI) / 180;
/* vertex colour (linear) luminance: ~0.8 fresh snow, ~0.13 trodden grey */
const lum = () => dot(attribute('color', 'vec3'), vec3(0.33, 0.34, 0.33));
const fresh = () => smoothstep(L.trodLo, L.trodHi, lum());
/* relief height in metres at the surface point, octaves faded by the pixel footprint fp (m) so far snow does not shimmer */
const height = Fn(([p, fp, fr]) => {
 const w = o => clamp(float(1).sub(fp.div(o).div(L.fade)), 0, 1);
 const c = Math.cos(WA);
 const s = Math.sin(WA);
 const al = p.x.mul(c).add(p.y.mul(s)); /* along the wind */
 const ac = p.y.mul(c).sub(p.x.mul(s)); /* across it */
 const lumps = mx_noise_float(p.div(L.lumps.scale)).mul(L.lumps.h).mul(w(L.lumps.scale));
 /* crests across the wind: phase runs along it, warped by a slow noise, noise sampled stretched along the wind so the ridges stay long */
 const warp = mx_noise_float(vec2(al.div(L.ripple.lambda * L.ripple.stretch), ac.div(L.ripple.lambda * 2))).mul(L.ripple.warp);
 const ph = al.add(warp).div(L.ripple.lambda);
 const env = mx_noise_float(vec2(al.div(L.ripple.lambda * L.ripple.stretch * 2), ac.div(L.ripple.lambda * 3))).mul(0.5).add(0.6);
 const ripple = ph.mul(6.2832).sin().mul(env).mul(L.ripple.h).mul(w(L.ripple.lambda));
 const grain = mx_noise_float(p.div(L.grain.scale)).mul(L.grain.h).mul(w(L.grain.scale));
 return lumps.add(ripple).add(grain).mul(float(1).sub(float(1 - L.trodH).mul(float(1).sub(fr))));
});
export const snowNormal = () =>
 Fn(() => {
  const fp = length(fwidth(positionWorld.xz));
  const h = height(positionWorld.xz, fp, fresh()).mul(L.gain);
  const dh = vec2(dFdx(h), dFdy(h));
  const sx = dFdx(positionView);
  const sy = dFdy(positionView);
  const n = normalView;
  const r1 = cross(sy, n);
  const r2 = cross(n, sx);
  const det = dot(sx, r1).mul(faceDirection);
  const grad = sign(det).mul(dh.x.mul(r1).add(dh.y.mul(r2)));
  return normalize(abs(det).mul(n).sub(grad));
 })();
/* glints on fresh snow only, gone once a pixel covers more than fadeHi metres */
export const snowSparkle = () => {
 const K = L.sparkle;
 const fp = length(fwidth(positionWorld));
 return sunC
  .mul(glint({ roughness: float(K.roughness), density: K.density, sunDir: sunU }))
  .mul(float(1).sub(smoothstep(K.fadeLo, K.fadeHi, fp)))
  .mul(fresh())
  .mul(K.strength / 0.35);
};
