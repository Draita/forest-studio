// Live preview pipeline: scene MRT -> SSGI (AO + GI) -> SSR (water / ice only) -> volumetric fog -> bloom -> TRAA -> overlay mix.
// Follows three.js r187 examples webgpu_postprocessing_ssgi / ssr / traa (MIT, three.js authors).
import * as THREE from 'three/webgpu';
import { pass, mrt, output, normalView, diffuseColor, velocity, roughness, packNormalToRGB, unpackRGBToNormal, sample, vec2, vec3, vec4, mix, smoothstep, renderOutput, screenUV, uniform, float, exp, getViewPosition } from 'three/tsl';
import { ssgi } from 'three/addons/tsl/display/SSGINode.js';
import { ssr } from 'three/addons/tsl/display/SSRNode.js';
import { bloom } from 'three/addons/tsl/display/BloomNode.js';
import { traa } from 'three/addons/tsl/display/TRAANode.js';
import { volFog } from './volfog.js';
import { FB0, FTOP, FKK, FOGD, FOGC } from '../fog.js';

/* tuning handles (console: (await import('/src/live/pipe.js')).LQT.volAdd.value = ...) */
export const LQT = { volAdd: uniform(0.2), volSub: uniform(0.3), giMax: uniform(1.5), bloomT: uniform(3) };

export function lqPipe({ renderer, scene, overlay, cam, sun, q }) {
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
 /* fog transmittance per pixel, same law as fog.js (distance, mean density over the height span), from the depth buffer */
 const dp = depth.sample(screenUV).r;
 const vp = getViewPosition(screenUV, dp, cam.projectionMatrixInverse);
 const wy = camM.mul(vec4(vp, 1)).y;
 const m = camP.y.add(wy).mul(0.5);
 const hh = camP.y.sub(wy).abs().mul(0.5).max(0.5);
 const a = m.sub(hh).clamp(FB0, FTOP);
 const b = m.add(hh).clamp(FB0, FTOP);
 const xx = b.sub(a).mul(FKK).max(1e-5);
 const od = exp(a.sub(FB0).mul(FKK).negate()).mul(b.sub(a)).mul(float(1).sub(exp(xx.negate())).div(xx)).div(hh.mul(2));
 const sky = dp.greaterThanEqual(0.9999).select(1, 0);
 const T = mix(exp(vp.length().negate().mul(FOGD).mul(od)), 0, sky); /* sky: nothing to occlude */
 const haze = T.oneMinus().mul(sky.oneMinus()); /* fog the editor already baked into the surface colour */
 let c = col.rgb;
 if (q.ssgi) {
  const g = ssgi(col, depth, normal, cam);
  g.sliceCount.value = 2;
  g.stepCount.value = 8;
  g.resolutionScale = q.scale; /* pass-level scale breaks the depth copies, so only the heavy passes scale */
  c = c.mul(mix(1, g.getAONode(), T)).add(dif.rgb.mul(g.getGINode().rgb.min(LQT.giMax)).mul(T)); /* the scene colour already holds the editor fog: AO and GI only act on the light that survives it */
 }
 if (q.ssr) {
  const r = ssr(col, depth, normal, { metalnessNode: nrm.a, roughnessNode: nrm.a.div(0.8).oneMinus().mul(0.25).add(0.1) });
  r.resolutionScale = q.scale;
  r.maxDistance.value = 400; /* default 1 m: only reflects what touches the water; trunks and banks stand tens of metres off (the distance attenuation is (1 - d / max)^2) */
  r.thickness.value = 0.6;
  c = c.add(r.rgb.mul(0.5)); /* additive, so half strength: a bank hit adds its fogged brightness onto the water's own colour */
 }
 let vf = null;
 if (q.vol) {
  vf = volFog({ scene, camera: cam, sun, depthNode: depth.sample(screenUV) });
  c = c.sub(FOGC.mul(haze).mul(LQT.volSub)).add(vf.node.rgb.mul(LQT.volAdd)); /* the editor already has analytic haze: the volume replaces part of it and adds the sun shafts */
 }
 let n = vec4(c, col.a);
 if (q.bloom) n = vec4(n.rgb.add(bloom(n, 0.15, 0.4, 1.0).rgb), n.a);
 n = traa(n, depth, vel, cam);
 const ov = pass(overlay, cam).getTextureNode();
 rp.outputColorTransform = false;
 rp.outputNode = mix(renderOutput(n), renderOutput(ov, THREE.NoToneMapping), ov.a);
 return {
  render: () => {
   vf?.update(cam);
   rp.render();
  },
  dispose: () => {
   if (vf) scene.remove(vf.mesh);
   rp.dispose?.();
  }
 };
}
