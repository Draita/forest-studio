/*
 * lampGlowPass.js - Live's screen-space air glow of the street lamps (tuning: gen/lampGlow.json "live"; data: gen/lampGlowData.js). No scene meshes, so nothing touches the G-buffer.
 * lampGlow({ camP, wp, dist, sky }) -> vec3 radiance to add to the fogged scene colour: wp = the pixel's world position, dist = camera -> pixel distance, sky = 1 on sky pixels.
 * Per lamp (the nearest N, filled on the CPU each frame): halo = exactly 0 beyond its radius R in world metres, a gaussian core plus a wide tail, measured as the distance of the lamp
 * from the pixel's ray at the lamp's depth; hidden where the pixel's surface lies in front of the head (bias m), so it is occluded exactly as geometry is.
 * Cone = a cheap column below the head: the ray's closest approach to the vertical axis, inside the cone there, in front of the surface; gain 0 without fog / snow.
 */
import * as THREE from 'three/webgpu';
import { Fn, If, Loop, uniform, float, vec3, vec4, uniformArray, dot, length, cross, normalize, exp, max, min, clamp, select } from 'three/tsl';
import { S } from '../state.js';
import { POOL } from '../gen/propmats.js';
import LG from '../gen/lampGlow.json' with { type: 'json' };
import { glowGain, nearestLampHeads, lampShaderRow } from '../gen/lampGlowData.js';

const N = LG.live.max;
const fwdV = new THREE.Vector3();
export function lampGlow({ cam, camP, wp, dist, sky }) {
 const P = uniformArray(Array.from({ length: N }, () => new THREE.Vector4()), 'vec4');
 const C = uniformArray(Array.from({ length: N }, () => new THREE.Vector4()), 'vec4');
 const K = uniformArray(Array.from({ length: N }, () => new THREE.Vector4()), 'vec4');
 const fill = () => {
  const g = glowGain(POOL.value, S.fog.on ? S.fog.density : 0, S.snowfall.count, S.snowfall.on, S.sun.elev);
  const list = g.halo > 0 || g.cone > 0 ? nearestLampHeads(cam.position.x, cam.position.y, cam.position.z, N, fwdV.set(0, 0, -1).applyQuaternion(cam.quaternion).toArray(), LG.live.fwdMin) : [];
  for (let i = 0; i < N; i++) {
   const h = list[i];
   if (!h) {
    P.array[i].set(0, 0, 0, 0);
    continue;
   }
   const r = lampShaderRow(h, g);
   P.array[i].fromArray(r.p);
   C.array[i].fromArray(r.c);
   K.array[i].fromArray(r.k);
  }
 };
 const sc = uniform(LG.live.scale);
 sc.onRenderUpdate(fill); /* once per rendered frame */
 const L = LG.live;
 return Fn(() => {
  const acc = vec3(0).toVar();
  const rd = normalize(wp.sub(camP));
  Loop(N, ({ i }) => {
   const p = P.element(i);
   If(p.w.greaterThan(0), () => {
    const col = C.element(i);
    const k = K.element(i);
    const rel = p.xyz.sub(camP);
    const t = dot(rd, rel); /* distance along the ray to the lamp's depth */
    const R = p.w.min(t.max(1).mul(L.angMax)); /* a lamp close to the lens keeps a bounded angular halo: the near head no longer outshines the string of lamps down the street */
    const far = (float(1).add(t.div(L.farRef).clamp(0, 1).mul(L.farGain))); /* far lamps glow harder: air in between lights them up like a string of points in the haze */
    /* the surface in front of the head hides the lamp */
    const vis = select(sky.greaterThan(0.5).or(dist.greaterThan(t.sub(L.bias))), 1, 0).mul(select(t.greaterThan(0.1), 1, 0));
    const d2 = dot(rel, rel).sub(t.mul(t)).max(0); /* squared distance of the head from the ray */
    const w = float(1).sub(d2.div(R.mul(R))).max(0); /* exactly 0 from d = R */
    const halo = w.mul(w).mul(exp(d2.div(R.mul(R)).div(L.core * L.core).negate()).mul(1 - L.tail).add(L.tail))
     .mul(float(0.5).sub(rd.y.mul(t).sub(rel.y).sub(L.upLift).div(R.mul(L.upSoft))).clamp(0, 1)); /* no halo above the housing: closest-approach height over the head */
    /* cone: closest approach of the ray to the vertical axis through the head, in xz */
    const rx = rd.x.mul(rd.x).add(rd.z.mul(rd.z)).max(1e-5);
    const tc = rel.x.mul(rd.x).add(rel.z.mul(rd.z)).div(rx).clamp(0, dist.min(1e4)); /* in front of the surface */
    const q = rd.mul(tc).sub(rel); /* point on the ray minus the head */
    const h = q.y.negate(); /* metres below the head */
    const rad = h.mul(k.y).max(1e-3);
    const rho = length(vec3(q.x, 0, q.z));
    const inside = select(h.greaterThan(0).and(h.lessThan(k.x)), 1, 0);
    const prof = float(1).sub(rho.div(rad)).max(0).pow(2).mul(float(1).sub(h.div(k.x)).max(0).pow(LG.cone.heightFade)).mul(h.div(k.x).div(LG.cone.apexFade).min(1));
    const cone = prof.mul(inside).mul(rad.mul(2).min(4)).mul(L.coneRay).mul(k.z).div(rx.sqrt().max(0.2));
    acc.addAssign(col.xyz.mul(halo.mul(col.w).mul(far).add(cone)).mul(vis));
   });
  });
  return acc.mul(sc);
 })();
}
