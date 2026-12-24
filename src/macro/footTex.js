/* The contact shade in the snow round every near conifer, as a term of the ground's own colour (chunks.js groundNodes): the ground takes the shade where it is drawn, so Live's G-buffer (colour, albedo, normal, motion in one pass)
   needs no second surface. One byte texture of N x N cells of `cell` m follows the camera in whole cells; nearUpdate (forest.js) clears and refills it on the CPU from ringJS, one patch per near tree, only when its near list changes.
   The shader reads it with textureLoad (nearest, NO sampler: the window ground sits at the 16 sampler limit, as skybake.js skyTexPoint says) and blends the four texels by hand. Nothing is read from 40 m on (a distance gate in an Fn),
   and never in the path tracer (groundNodes tr: it casts its own contact shade). fs.noFootShade clears it and turns the read off. */
import * as THREE from 'three/webgpu';
import { float, vec3, uniform, positionWorld, textureLoad, ivec2, mix, smoothstep, Fn, If } from 'three/tsl';
import { ringJS, RING } from './treeFoot.js';

export const N = 256, CELL = 0.35; // 89.6 m across
const data = new Uint8Array(N * N), org = uniform(new THREE.Vector2()), on = uniform(0);
let tex = null, ox = 0, oz = 0;
const texOf = () => {
 if (!tex) {
  tex = new THREE.DataTexture(data, N, N, THREE.RedFormat, THREE.UnsignedByteType);
  tex.minFilter = tex.magFilter = THREE.NearestFilter;
  tex.needsUpdate = true;
 }
 return tex;
};
/* the patch round the camera (cx, cz), cleared; sw: fs.noFootShade */
export function footBegin(cx, cz, off = false) {
 ox = Math.round(cx / CELL) - N / 2; oz = Math.round(cz / CELL) - N / 2;
 data.fill(0);
 org.value.set(ox * CELL, oz * CELL);
 on.value = off ? 0 : 1;
}
/* a tree at (x, z), scale sc, seed sd. Only within 40 m of the middle of the texture (its edge is 44.8 m away) */
export function footAdd(x, z, sc, sd) {
 const R = RING.R * sc, i0 = Math.max(0, Math.floor((x - R) / CELL - ox)), i1 = Math.min(N - 1, Math.ceil((x + R) / CELL - ox)), j0 = Math.max(0, Math.floor((z - R) / CELL - oz)), j1 = Math.min(N - 1, Math.ceil((z + R) / CELL - oz));
 for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
  const a = ringJS(((ox + i + 0.5) * CELL - x) / R, ((oz + j + 0.5) * CELL - z) / R, sd);
  if (a <= 0) continue;
  const k = j * N + i; data[k] = Math.round(255 * (1 - (1 - data[k] / 255) * (1 - a)));
 }
}
export const footEnd = () => { if (tex) tex.needsUpdate = true; };
export const footTexture = () => texOf();
/* the ground's colour factor (vec3, 1 = none) at the scene position; dist: the pixel's distance from the camera */
export const footMul = dist =>
 Fn(() => {
  const a = float(0).toVar();
  If(dist.lessThan(RING.far).and(on.greaterThan(0.5)), () => {
   const t = texOf(), u = positionWorld.x.sub(org.x).div(CELL).sub(0.5).clamp(0, N - 1.01), v = positionWorld.z.sub(org.y).div(CELL).sub(0.5).clamp(0, N - 1.01), i = u.floor(), j = v.floor(), fx = u.sub(i), fz = v.sub(j),
    at = (p, q) => textureLoad(t, ivec2(i.add(p), j.add(q))).r;
   a.assign(mix(mix(at(0, 0), at(1, 0), fx), mix(at(0, 1), at(1, 1), fx), fz).mul(float(1).sub(smoothstep(RING.near, RING.far, dist))));
  });
  return mix(vec3(1, 1, 1), vec3(...RING.dark), a);
 })();
