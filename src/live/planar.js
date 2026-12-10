// Planar reflections for flat water, Live only. Pattern from three.js r187 examples/webgpu_reflection.html
// (https://raw.githubusercontent.com/mrdoob/three.js/r187/examples/webgpu_reflection.html): reflector({ resolutionScale }),
// target.rotateX(-Math.PI / 2), uvNode offset by a normal map. Fresnel blend and the height pick are ours.
import * as THREE from 'three/webgpu';
import { reflector, texture, float, select, positionWorld, positionView, normalView, cameraPosition, exp, mix } from 'three/tsl';
import { FB0, FTOP, FKK, FOGD, FOGC } from '../fog.js';
import { scene } from '../view.js';

let REF = [];
let R0 = null; /* water roughness while planar is off */
/* on: Live planar on. mat: waterMat (shared by every flat water mesh, so the tracer keeps its own material). One reflector per water height, the two most used heights; the fragment picks the nearer one */
export function planarSet(on, mat) {
 REF.forEach(r => {
  scene.remove(r.target);
  r.dispose();
 });
 REF = [];
 const hs = new Map();
 if (on)
  scene.traverse(o => {
   if (o.isMesh && o.material === mat) {
    const y = Math.round(new THREE.Box3().setFromObject(o).max.y * 20) / 20;
    hs.set(y, (hs.get(y) ?? 0) + 1);
   }
  });
 const H = [...hs].sort((a, b) => b[1] - a[1]).slice(0, 2).map(e => e[0]);
 mat.emissiveNode = null;
 R0 ??= mat.roughness;
 mat.roughness = R0;
 mat.needsUpdate = true;
 if (!H.length) return;
 const ripple = texture(mat.normalMap).xy.sub(0.5).mul(0.06); /* the example's floorNormalOffset: normal map nudges the mirror uv */
 const R = H.map(h => {
  const r = reflector({ resolutionScale: 0.5 });
  r.target.rotateX(-Math.PI / 2);
  r.target.position.y = h;
  scene.add(r.target); /* empty Object3D: no geometry, so the path tracer, picking and the BVHs never see it */
  REF.push(r);
  r.uvNode = r.uvNode.add(ripple);
  return r;
 });
 const V = positionView.negate().normalize();
 const fr = float(0.02).add(float(0.98).mul(float(1).sub(normalView.dot(V).abs()).pow(5))); /* Schlick, F0 .02 */
 const col = R[1] ? select(positionWorld.y.sub(H[0]).abs().lessThan(positionWorld.y.sub(H[1]).abs()), R[0].rgb, R[1].rgb) : R[0].rgb;
 /* the mirror image is fog-free (Live has no scene fog; the pipe fogs the water pixel by its view distance only): fog it by the rest of the reflected path, taken as one more view distance, with the same height-span law as the pipe */
 const cy = cameraPosition.y;
 const wy = positionWorld.y;
 const m = cy.add(wy).mul(0.5);
 const hh = cy.sub(wy).abs().mul(0.5).max(0.5);
 const a = m.sub(hh).clamp(FB0, FTOP);
 const b = m.add(hh).clamp(FB0, FTOP);
 const xx = b.sub(a).mul(FKK).max(1e-5);
 const od = exp(a.sub(FB0).mul(FKK).negate()).mul(b.sub(a)).mul(float(1).sub(exp(xx.negate())).div(xx)).div(hh.mul(2));
 const Tr = exp(positionView.length().negate().mul(FOGD).mul(od));
 mat.emissiveNode = mix(FOGC, col, Tr).mul(fr).mul(0.9);
 mat.roughness = 0.45; /* the Live pass writes an SSR weight only for roughness < .35: water stops reflecting twice */
 mat.needsUpdate = true;
}
