// Live preview pipeline: scene MRT (fog-free) -> AO (SSGI) + GI (DDGI cache + screen probes, SSGI as fallback) -> SSR blend (water / ice)
// -> froxel fog (sun shafts, height falloff) -> DOF + motion blur -> bloom -> TRAA -> light sharpen -> overlay mix.
// Follows three.js r187 examples webgpu_postprocessing_ssgi / ssr / traa (MIT, three.js authors).
import * as THREE from 'three/webgpu';
import { pass, mrt, output, normalView, diffuseColor, velocity, roughness, packNormalToRGB, unpackRGBToNormal, sample, vec2, vec3, vec4, mix, smoothstep, renderOutput, screenUV, screenSize, uniform, float, exp, dot, normalize, getViewPosition, convertToTexture } from 'three/tsl';
import { ssgi } from 'three/addons/tsl/display/SSGINode.js';
import { ssr } from 'three/addons/tsl/display/SSRNode.js';
import { bloom } from 'three/addons/tsl/display/BloomNode.js';
import { traa } from 'three/addons/tsl/display/TRAANode.js';
import { volFog } from './volfog.js';
import { froxelFog } from './froxel.js';
import { screenProbes } from './screenprobes.js';
import { camFx } from './camfx.js';
import { multiBounceAO } from './filament.js';
import { FB0, FTOP, FKK, FOGD, FOGC } from '../fog.js';
import { S } from '../state.js';

/* tuning handles (console: (await import('/src/live/pipe.js')).LQT.giMax.value = ...). volAdd / volSub only act in the volFog fallback (q.froxel false) */
export const LQE = { env: 0.3 }; /* env light scale while the probe GI runs (console: LQE.env = ...) */
export const LQT = { volAdd: uniform(0.2), volSub: uniform(0.3), giMax: uniform(4), giK: uniform(1), bloomT: uniform(3), sharp: uniform(0.25), fogAmb: uniform(1), ssrK: uniform(1) };

export function lqPipe({ renderer, scene, overlay, cam, sun, q, isCam = false, gi = null, giReady = () => false }) {
 const rp = new THREE.RenderPipeline(renderer);
 const sp = pass(scene, cam);
 sp.setMRT(
  mrt({
   output,
   diffuseColor,
   normal: vec4(packNormalToRGB(normalView), smoothstep(0.1, 0.35, roughness).oneMinus().mul(0.8)) /* a: reflection weight, only low roughness (water, ice) reflects; kept in this attachment because 5 would exceed 32 bytes per sample */,
   velocity
  })
 );
 for (const k of ['diffuseColor', 'normal']) sp.getTexture(k).type = THREE.UnsignedByteType;
 const col = sp.getTextureNode('output');
 const depth = sp.getTextureNode('depth');
 const dif = sp.getTextureNode('diffuseColor');
 const vel = sp.getTextureNode('velocity');
 const nrm = sp.getTextureNode('normal');
 const normal = sample(uv => unpackRGBToNormal(nrm.sample(uv)));
 const camP = uniform(new THREE.Vector3()).onRenderUpdate(() => camP.value.setFromMatrixPosition(cam.matrixWorld));
 const camM = uniform(new THREE.Matrix4()).onRenderUpdate(() => camM.value.copy(cam.matrixWorld));
 const EXP = uniform(1).onRenderUpdate(() => (EXP.value = renderer.toneMappingExposure));
 const dp = depth.sample(screenUV).r;
 const vp = getViewPosition(screenUV, dp, cam.projectionMatrixInverse);
 const sky = dp.greaterThanEqual(0.9999).select(1, 0);
 /* fog transmittance per pixel, same law as fog.js (distance, mean density over the height span), from the depth buffer */
 const wy = camM.mul(vec4(vp, 1)).y;
 const m = camP.y.add(wy).mul(0.5);
 const hh = camP.y.sub(wy).abs().mul(0.5).max(0.5);
 const a = m.sub(hh).clamp(FB0, FTOP);
 const b = m.add(hh).clamp(FB0, FTOP);
 const xx = b.sub(a).mul(FKK).max(1e-5);
 const od = exp(a.sub(FB0).mul(FKK).negate()).mul(b.sub(a)).mul(float(1).sub(exp(xx.negate())).div(xx)).div(hh.mul(2));
 const len = vp.length();
 const T = mix(exp(len.negate().mul(FOGD).mul(od)), 1, sky);
 let c = col.rgb;
 let probes = null;
 let ind = null;
 if (q.gi && gi) {
  probes = screenProbes({ renderer, cam, depthNode: depth, normalNode: normal, colorNode: col, velocityNode: vel, cache: gi });
  ind = dif.rgb.mul(probes.node.mul(LQT.giK).min(LQT.giMax)); /* albedo x irradiance / pi; the scene colour has its env ambient and hemisphere bounce turned down while this runs */
 }
 if (q.ssgi) {
  const g = ssgi(col, depth, normal, cam);
  g.sliceCount.value = 3;
  g.stepCount.value = 12;
  g.resolutionScale = q.scale; /* pass-level scale breaks the depth copies, so only the heavy passes scale */
  const ao = g.getAONode();
  if (ind) c = c.add(ind).mul(multiBounceAO(ao, dif.rgb));
  else c = c.mul(mix(1, ao, T)).add(dif.rgb.mul(g.getGINode().rgb.min(LQT.giMax)).mul(T)); /* old path: the scene colour holds the editor fog, so only the light that survives it is occluded */
 } else if (ind) c = c.add(ind);
 if (q.ssr) {
  const r = ssr(col, depth, normal, { metalnessNode: nrm.a, roughnessNode: nrm.a.div(0.8).oneMinus().mul(0.25).add(0.1) });
  r.resolutionScale = q.scale;
  r.maxDistance.value = 400; /* default 1 m: only reflects what touches the water; trunks and banks stand tens of metres off */
  r.thickness.value = 0.6;
  /* r.rgb = reflected colour x metalness(weight) x (1 - d/max)^2 x (1 - NoV^2); a = hit distance. Undo the weight and the grazing term, then blend by Schlick (F0 .02) so a dark reflection darkens the water */
  const N = unpackRGBToNormal(nrm.rgb);
  const nov = dot(N, normalize(vp.negate())).abs().clamp(0, 1);
  const fr = float(0.02).add(float(0.98).mul(float(1).sub(nov).pow(5)));
  const refl = r.rgb.div(nrm.a.max(0.05)).div(float(1).sub(nov.mul(nov)).max(0.05));
  const hit = r.a.min(1);
  c = mix(c, refl, hit.mul(fr).mul(nrm.a.div(0.8)).mul(LQT.ssrK).clamp(0, 1));
 }
 let vf = null;
 let fx = null;
 if (q.froxel) {
  fx = froxelFog({ renderer, cam, sun, depthNode: dp, ambient: new THREE.Color(4 * Math.PI, 4 * Math.PI, 4 * Math.PI) });
  const fogged = fx.apply(vec4(c, 1), dp).rgb;
  const te = exp(len.sub(300).max(0).negate().mul(FOGD).mul(od)); /* the grid ends at 300 m: past it the old law carries on, so far hills melt into the haze as in the editor */
  c = mix(mix(fogged, FOGC, float(1).sub(te)), c, sky); /* sky already has its haze from scene.backgroundNode */
 } else if (q.vol) {
  vf = volFog({ scene, camera: cam, sun, depthNode: depth.sample(screenUV) });
  const haze = T.oneMinus().mul(sky.oneMinus());
  c = c.sub(FOGC.mul(haze).mul(LQT.volSub)).add(vf.node.rgb.mul(LQT.volAdd)); /* fallback: the editor haze is on, the volume replaces part of it and adds the sun shafts */
 }
 let n = vec4(c, col.a);
 if (q.dof && isCam) {
  const fd = uniform(15).onRenderUpdate(() => (fd.value = S.cam.focus));
  const fs = uniform(8).onRenderUpdate(() => (fs.value = S.cam.fStop));
  const sh = uniform(0).onRenderUpdate(() => (sh.value = S.cam.shutter));
  n = vec4(camFx({ cam, colorNode: convertToTexture(n), depthNode: dp, velocityNode: vel.sample(screenUV).xy, focusDist: fd, fStop: fs, shutter: sh, samples: 12, focalMm: S.cam.focal, widthPx: renderer.domElement.width, s0: S.cam.focus, n0: S.cam.fStop }).rgb, col.a);
 }
 if (q.bloom) n = vec4(n.rgb.add(bloom(n, 0.15, 0.4, 1.0).rgb), n.a);
 n = traa(n, depth, vel, cam);
 if (q.sharpen) {
  const t = convertToTexture(n);
  const px = vec2(1).div(screenSize);
  const nb = t.sample(screenUV.add(vec2(px.x, 0))).rgb.add(t.sample(screenUV.sub(vec2(px.x, 0))).rgb).add(t.sample(screenUV.add(vec2(0, px.y))).rgb).add(t.sample(screenUV.sub(vec2(0, px.y))).rgb);
  const cc = t.sample(screenUV).rgb;
  n = vec4(cc.add(cc.mul(4).sub(nb).mul(LQT.sharp)).max(0), 1);
 }
 const ov = pass(overlay, cam).getTextureNode();
 rp.outputColorTransform = false;
 rp.outputNode = mix(renderOutput(n), renderOutput(ov, THREE.NoToneMapping), ov.a);
 return {
  render: () => {
   if (probes && giReady()) probes.update();
   fx?.update(cam);
   vf?.update(cam);
   rp.render();
  },
  dispose: () => {
   if (vf) scene.remove(vf.mesh);
   fx?.dispose();
   probes?.dispose();
   rp.dispose?.();
  }
 };
}
