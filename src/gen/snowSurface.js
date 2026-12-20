/* snowSurface.js - TSL normal detail + sparkle for the old town's street / plaza snow (street2 material in sinks/city.js), so it reads like the terrain snow instead of flat plastic.
   The normal is a procedural height field of world x/z (soft lumps, wind-sculpted ripples stretched along windDeg, powder grain) perturbed per pixel from screen derivatives of the height
   (Mikkelsen 2010, "Bump Mapping Unparametrized Surfaces on the GPU", as three's BumpMapNode, here fed a node instead of a texture). The sparkle reuses live/sparkle.js glint.
   Tuning: paving.json "snowLook". */
import { Fn, float, vec2, vec3, positionWorld, positionView, normalView, normalWorld, cameraPosition, mix, pow, faceDirection, dFdx, dFdy, fwidth, length, mx_noise_float, smoothstep, clamp, dot, cross, normalize, attribute, sign, abs, max } from 'three/tsl';
import { pinGlint } from '../live/sparkle.js';
import { sunU, sunC } from '../snowmat.js';
import { POOL } from './propmats.js';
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
 /* boot-packed chunks, trodden snow only: the base relief is damped there, this keeps the grey snow rough */
 const pack = mx_noise_float(p.div(L.pack.scale)).mul(L.pack.h).mul(w(L.pack.scale)).mul(float(1).sub(fr));
 return lumps.add(ripple).add(grain).mul(float(1).sub(float(1 - L.trodH).mul(float(1).sub(fr)))).add(pack);
});
/* per-pixel colour: the vertex colour is a smooth ramp between 1 m / 0.4 m vertices, which reads as flat planes with straight creases. The luminance is warped by two noise octaves (world x/z, faded by the pixel footprint) before it is re-stretched, so the trodden / fresh borders turn ragged and the ramps break up. Material.vertexColors is off; this node reads the colour attribute itself */
export const snowTone = () =>
 Fn(() => {
  const fp = length(fwidth(positionWorld.xz));
  const p = positionWorld.xz;
  const K = L.tone;
  const c = attribute('color', 'vec3');
  const l = lum();
  const w = o => clamp(float(1).sub(fp.div(o).div(L.fade)), 0, 1);
  const n = mx_noise_float(p.div(K.scale)).mul(w(K.scale)).add(mx_noise_float(p.div(K.fine).add(17.3)).mul(K.fineMix).mul(w(K.fine)));
  const l2 = clamp(l.add(n.mul(K.warp)), K.lo, K.hi);
  const l3 = mix(l, smoothstep(K.lo, K.hi, l2).mul(K.hi - K.lo).add(K.lo), K.mix);
  const k = float(1).add(n.mul(K.amp));
  return c.mul(l3.div(l.max(1e-3)).mul(k));
 })();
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
export const snowSparkle = () => sunC.mul(pinGlint(L.sparkle, sunU)).mul(fresh()).mul(L.sparkle.strength);

/* ---- lamp pool light on snow and wet patches (paving.json snowLook.poolSnow / wetStreak) ----
   Only the baked pool light 'pl' (rgb, colour comes from the lamp data) is read. The direction toward the lamp is the world-space gradient of its luminance,
   solved per pixel from the screen derivatives of pl and of the world xz position. */
const PL = () => attribute('pl', 'vec3');
const plLum = () => dot(PL(), vec3(0.33, 0.34, 0.33));
const toLamp = () =>
 Fn(() => {
  const l = plLum();
  const a = dFdx(positionWorld.xz);
  const b = dFdy(positionWorld.xz);
  const d = vec2(dFdx(l), dFdy(l));
  const det = a.x.mul(b.y).sub(a.y.mul(b.x));
  const s = det.sign().div(abs(det).max(1e-8));
  const g = vec2(d.x.mul(b.y).sub(d.y.mul(a.y)), a.x.mul(d.y).sub(b.x.mul(d.x))).mul(s);
  return g.div(length(g).max(1e-7));
 })();
/* pool emissive pe (rgb) on snow: lump edges facing the lamp catch it, lee sides dim; fresh snow only */
export const poolSnow = pe => {
 const K = L.poolSnow;
 const lit = clamp(float(1).add(dot(normalWorld.xz, toLamp()).mul(K.lump)), K.floor, K.ceil);
 return pe.mul(mix(float(1), lit, fresh()));
};
/* extra sun glints inside the pools; sparkle(): snowSparkle() times this */
export const poolSparkleGain = () => float(1).add(plLum().mul(L.sparkle.poolGain));
/* night glints in the lamp pools (paving.json snowLook.sparkle.pool): the same pin-point cells as the sun glints, but the lobe points at the lamp, not the sun, and the colour is the pool's lamp colour.
   Lamp direction = ground gradient of 'pl' toward the lamp, tilted up by lamp height; horizontal distance falls with pool luminance. Scaled by the night factor POOL and by pool luminance, so 0 by day and outside pools. */
export const poolGlint = () => {
 const K = L.sparkle.pool;
 const l = plLum();
 const dxz = toLamp().mul(float(K.reach).mul(float(1).sub(clamp(l.mul(K.lumNorm), 0, 1))).add(0.2));
 const dir = normalize(vec3(dxz.x, K.lampH, dxz.y));
 const col = PL().div(max(PL().x, max(PL().y, PL().z)).max(1e-4));
 const inPool = smoothstep(K.poolLo, K.poolHi, l);
 return col.mul(pinGlint({ ...L.sparkle, ...K }, dir)).mul(inPool).mul(mix(float(1), fresh(), K.freshOnly)).mul(POOL).mul(K.strength);
};
/* long streaks along the ground-projected view direction on wet / icy patches (uv1.x wetness); 0 on dry or fresh snow */
export const wetStreak = (wetNode, snow = true) => {
 const K = L.wetStreak;
 const wet0 = smoothstep(K.wetLo, K.wetHi, wetNode ?? attribute('uv1', 'vec2').x);
 const wet = snow ? wet0.mul(float(1).sub(fresh())) : wet0;
 const v = cameraPosition.sub(positionWorld);
 const vg = normalize(v.xz.add(1e-6));
 const align = pow(abs(dot(toLamp(), vg)), K.sharp);
 const l = plLum().max(1e-4);
 const reach = PL().mul(pow(l, K.reach - 1));
 const ndv = clamp(dot(normalWorld, normalize(v)), 0, 1);
 const graze = mix(float(K.grazeMin), float(1), pow(float(1).sub(ndv), K.graze));
 return reach.mul(align.mul(graze).mul(wet).mul(K.gain)).min(K.max).mul(POOL);
};
