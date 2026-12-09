// Live preview pipeline: scene MRT -> SSGI (AO + GI) -> SSR (water / ice only) -> volumetric fog -> bloom -> TRAA -> overlay mix.
// Follows three.js r187 examples webgpu_postprocessing_ssgi / ssr / traa (MIT, three.js authors).
import * as THREE from 'three/webgpu';
import { pass, mrt, output, normalView, diffuseColor, velocity, roughness, packNormalToRGB, unpackRGBToNormal, sample, vec2, vec3, vec4, mix, smoothstep, renderOutput, screenUV } from 'three/tsl';
import { ssgi } from 'three/addons/tsl/display/SSGINode.js';
import { ssr } from 'three/addons/tsl/display/SSRNode.js';
import { bloom } from 'three/addons/tsl/display/BloomNode.js';
import { traa } from 'three/addons/tsl/display/TRAANode.js';
import { volFog } from './volfog.js';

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
 let c = col.rgb;
 if (q.ssgi) {
  const g = ssgi(col, depth, normal, cam);
  g.sliceCount.value = 2;
  g.stepCount.value = 8;
  g.resolutionScale = q.scale; /* pass-level scale breaks the depth copies, so only the heavy passes scale */
  c = c.mul(g.getAONode()).add(dif.rgb.mul(g.getGINode().rgb));
 }
 if (q.ssr) {
  const r = ssr(col, depth, normal, { metalnessNode: nrm.a, roughnessNode: nrm.a.div(0.8).oneMinus().mul(0.25).add(0.1) });
  r.resolutionScale = q.scale;
  c = c.add(r.rgb);
 }
 let vf = null;
 if (q.vol) {
  vf = volFog({ scene, camera: cam, sun, depthNode: depth.sample(screenUV) });
  c = c.add(vf.node.rgb.mul(0.2)); /* the editor already has analytic haze: the volume only adds sun shafts on top */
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
