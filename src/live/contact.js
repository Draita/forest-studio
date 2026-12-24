// Live only: screen-space contact shadows (sun) and multi-scatter fog blur.
// Contact shadows: a short ray from each pixel toward the sun through the depth buffer (Sousa, "Graphics Gems from CryENGINE 3", SIGGRAPH 2013; the same idea as Unreal's contact shadows).
// It catches what the 4096 sun map (3 cm texels over ±60 m, normal bias 3 cm, soft VSM) loses: the line under a boot, a clump on a branch, a stick in the snow.
// Fog blur: light that reaches the eye through thick fog has been scattered many times, mostly forwards (g ~ .6), so a far object's image is spread as well as faded (beam spreading;
// Narasimhan & Nayar 2003, "Shedding light on the weather"). The tracer gets it for free; here a disc blur whose radius and weight grow with the scattered fraction 1 - T.
import { Fn, Loop, float, vec2, vec3, vec4, uniform, mix, max, min, sin, cos, select, screenUV, screenSize, perspectiveDepthToViewZ, screenCoordinate, fract, frameId, smoothstep } from 'three/tsl';
import * as THREE from 'three/webgpu';

/* interleaved gradient noise, stepped by the golden ratio each frame: TRAA averages the jitter away */
const ign = () => fract(float(52.9829189).mul(fract(screenCoordinate.x.mul(0.06711056).add(screenCoordinate.y.mul(0.00583715)))).add(float(frameId.mod(4096)).mul(0.6180339887)));

/* occlusion toward the sun in [0, 1] (1 = blocked). depthP: sampler of perspective depth (pipe.js depthP), vp: view position of the pixel */
/* nrm: view-space unit normal of the pixel, fade: N.L over which the shadow fades in (0 = always on); thin: 0..1 foliage cards, lit from both sides, which keep the full shadow. A surface turned away from the sun has no sun light to lose: the ray hit there only darkened its albedo texture (and its emissive windows) in noisy blotches */
export function contactShadow({ cam, sun, depthP, vp, camN, camF, nrm = null, fade = null, thin = null, steps = 12 }) {
 const Ls = uniform(new THREE.Vector3()).onRenderUpdate(() => {
  Ls.value.copy(sun.position).sub(sun.target.position).normalize().transformDirection(cam.matrixWorldInverse);
 });
 const P = uniform(new THREE.Matrix4()).onRenderUpdate(() => P.value.copy(cam.projectionMatrix));
 return Fn(() => {
  const len = vp.length();
  const reach = len.mul(0.012).clamp(0.25, 1.5); /* 25 cm near, up to 1.5 m far off: a fixed number of screen pixels does the work at every distance */
  const thick = reach.mul(0.35);
  const occ = float(0).toVar();
  const j = ign();
  Loop(steps, ({ i }) => {
   const t = float(i).add(j).div(steps);
   const p = vp.mul(0.998).add(Ls.mul(reach.mul(t))); /* start pulled 0.2 % toward the camera: no self-hit on the start surface */
   const c = P.mul(vec4(p, 1));
   const uv = vec2(c.x.div(c.w).mul(0.5).add(0.5), c.y.div(c.w).mul(-0.5).add(0.5));
   const inside = uv.x.greaterThan(0).and(uv.x.lessThan(1)).and(uv.y.greaterThan(0)).and(uv.y.lessThan(1));
   const sz = perspectiveDepthToViewZ(depthP.sample(uv).r, camN, camF);
   const dz = sz.sub(p.z); /* > 0: the stored surface is in front of the ray point */
   occ.assign(max(occ, select(inside.and(dz.greaterThan(0.01)).and(dz.lessThan(thick)), float(1).sub(t.mul(t)), 0))); /* hits near the start shade fully, far ones fade: soft end, no hard cut at the reach */
  });
  if (!nrm) return occ;
  const facing = smoothstep(0, fade.max(1e-3), nrm.dot(Ls));
  return occ.mul(thin ? max(facing, thin) : facing);
 })();
}

/* fogTex: texture node of vec4(fogged colour, T) where T is the pixel's fog transmittance (1 = clear). Returns the spread colour */
/* rot01: the disc's rotation per pixel, 0..1. The default changes every frame, for a blur that runs before the temporal filter; after it, pass a fixed pattern */
export function fogBlur({ tex, sAt, s0, radius = 0.006, taps = 12, rot01 = ign() }) {
 return Fn(() => {
  const c0 = tex.sample(screenUV);
  const s = s0.clamp(0, 1); /* scattered fraction at this pixel */
  const r = s.mul(radius); /* radius as a fraction of the frame height */
  const rot = rot01.mul(6.2831853);
  const acc = vec3(0).toVar();
  const wsum = float(0).toVar();
  Loop(taps, ({ i }) => {
   const k = float(i).add(0.5).div(taps);
   const a = float(i).mul(2.39996323).add(rot); /* golden-angle spiral (Vogel disc) */
   const uv = screenUV.add(vec2(cos(a), sin(a)).mul(k.sqrt()).mul(vec2(r.mul(screenSize.y).div(screenSize.x), r))); /* round in pixels */
   const w = sAt(uv).add(0.05); /* a tap only spreads light it scattered itself: a sharp near trunk does not smear over the haze behind it */
   acc.addAssign(tex.sample(uv).rgb.mul(w));
   wsum.addAssign(w);
  });
  const b = acc.div(max(wsum, 1e-4));
  return mix(c0.rgb, b, min(s, 0.85)); /* weight s, not s^2: the tracer's mid-distance plants (T ~.6) already read soft; the unscattered T part stays sharp */
 })();
}
