/* Far tree shadows in the ground shader (see farShadowCore.js for the idea and the numbers). One call in chunks.js groundNodes: `sunF` times this. Live and the editor only: the path tracer casts real ones. */
import { uniform, vec2, float, dot, length, smoothstep, max, abs, mix } from 'three/tsl';
import * as THREE from 'three/webgpu';
import { sun } from '../view.js';
import { FS } from './farShadowCore.js';
import { CM } from './canopy.js';
/* the sun shadow box's centre in scene coordinates (view.js aimSun: 35 m ahead of the camera, on the ground) */
const boxC = uniform(new THREE.Vector3());
boxC.onFrameUpdate(() => boxC.value.copy(sun.target.position));
const uvOf = p => vec2(p.x.add(CM.HALF).div(2 * CM.HALF), p.y.add(CM.HALF).div(2 * CM.HALF));
/* sh = the ground's world map texture node (R shadow, G cover), pm = the pixel's map xz, ps = its scene xz, n = ground normal, dist = camera distance, sunD = unit direction to the sun, shadowK = macro shadow factor */
export const farTreeShadow = ({ sh, pm, ps, n, dist, sunD, shadowK }) => {
 const hl = length(vec2(sunD.x, sunD.z)).max(1e-3), s2 = vec2(sunD.x, sunD.z).div(hl), tanE = sunD.y.div(hl),
  rise = dot(vec2(n.x, n.z), s2).negate().div(n.y.max(0.2)),
  L = float(FS.h).div(max(tanE.sub(rise), FS.tanMin)).clamp(0, FS.maxL),
  cov = o => sh.sample(uvOf(pm.add(s2.mul(L.mul(o))))).g;
 let free = float(1);
 for (let k = 1; k <= FS.taps; k++) free = free.mul(float(1).sub(cov(k / FS.taps).mul(FS.density)));
 const here = smoothstep(0.3, 0.7, sh.sample(uvOf(pm)).g),
  u = vec2(sunD.z, sunD.x.negate()).div(hl), r = ps.sub(vec2(boxC.x, boxC.z)),
  ru = dot(r, u), rv = sunD.y.mul(r.x.mul(u.y).sub(r.y.mul(u.x))),
  wBox = smoothstep(FS.box[0], FS.box[1], max(abs(ru), abs(rv))),
  w = float(1).sub(free).mul(float(1).sub(here)).mul(smoothstep(FS.minL * 0.5, FS.minL * 1.5, L)).mul(wBox).mul(float(1).sub(smoothstep(FS.far[0], FS.far[1], dist))).mul(smoothstep(FS.sunFade[0], FS.sunFade[1], tanE));
 return mix(float(1), shadowK, w.mul(FS.strength));
};
