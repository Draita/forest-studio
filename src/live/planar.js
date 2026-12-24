// Planar reflections for flat water, Live only. Pattern from three.js r187 examples/webgpu_reflection.html
// (https://raw.githubusercontent.com/mrdoob/three.js/r187/examples/webgpu_reflection.html): reflector({ resolutionScale }),
// target.rotateX(-Math.PI / 2), uvNode offset by a normal map. Fresnel blend and the height pick are ours.
import * as THREE from 'three/webgpu';
import { reflector, texture, float, select, positionWorld, positionView, normalView, cameraPosition, cameraNear, cameraFar, uniform, logarithmicDepthToViewZ, exp, mix, materialRoughness, smoothstep } from 'three/tsl';
import { FB0, FTOP, FKK, FOGD, FOGC } from '../fog.js';
import { fogDk, ambT, fxA, FXT } from './froxel.js';
import { scene } from '../view.js';
import { S } from '../state.js';

/* the main view's fog density and colour (pipe.js FDl / FC), recomputed per draw from the drawing camera */
const MFD = uniform(0).onRenderUpdate(() => (MFD.value = FOGD.value * fogDk()));
const MFC = uniform(new THREE.Color()).onRenderUpdate(({ camera }) => MFC.value.copy(FOGC.value).multiplyScalar(ambT(camera.position.y, FXT.kc) * FXT.L * (S.sky.intensity * 0.8 * fxA() + S.sun.intensity * 0.57) / Math.max(1e-3, S.sky.intensity * 0.8 + S.sun.intensity * 0.57)));
let REF = [];
const hid = []; /* the meshes hidden for the mirrors' draws, found once a frame */
let hidF = -1;
let R0 = null; /* water roughness while planar is off */
let ICE = []; /* ice sheets lying on a mirrored water level: they reflect through the same mirror */
let EM = new Set(); /* the materials that read a mirror (water, mirrored ice); sparkle.js wraps their emissiveNode later, so the material is the key */
/* on: Live planar on. mat: waterMat (shared by every flat water mesh, so the tracer keeps its own material). One reflector per water height, the two most used heights; the fragment picks the nearer one */
export function planarSet(on, mat) {
 REF.forEach(r => {
  scene.remove(r.target);
  r.dispose();
 });
 REF = [];
 EM = new Set();
 ICE.forEach(m => {
  m.emissiveNode = null;
  m.roughnessNode = null;
  m.needsUpdate = true;
 });
 ICE = [];
 const hs = new Map();
 if (on)
  scene.traverse(o => {
   if (o.isMesh && o.material === mat) {
    const y = Math.round(new THREE.Box3().setFromObject(o).max.y * 20) / 20;
    hs.set(y, (hs.get(y) ?? 0) + 1);
   }
  });
 const ices = [];
 if (on)
  scene.traverse(o => {
   const m = o.isMesh && o.material;
   if (m?.isMeshPhysicalMaterial && m.alphaHash && m.roughnessMap && !m.userData.skirt) ices.push([m, new THREE.Box3().setFromObject(o).max.y]);
  });
 const H = [...hs].sort((a, b) => b[1] - a[1]).slice(0, 2).map(e => e[0]);
 mat.emissiveNode = null;
 R0 ??= mat.roughness;
 mat.roughness = R0;
 mat.needsUpdate = true;
 if (!H.length) return;
 const ripple = texture(mat.normalMap).xy.sub(0.5).mul(0.06); /* the example's floorNormalOffset: normal map nudges the mirror uv */
 const R = H.map(h => {
  const r = reflector({ resolutionScale: 0.5, depth: true });
  r.target.rotateX(-Math.PI / 2);
  r.target.position.y = h;
  scene.add(r.target); /* empty Object3D: no geometry, so the path tracer, picking and the BVHs never see it */
  REF.push(r);
  r.uvNode = r.uvNode.add(ripple);
  r.getDepthNode().uvNode = r.uvNode;
  /* the mirror pass draws the scene as the Live scene pass does: no env light (the probe GI supplies it in the post pass, which the mirror never gets), so every reflected bank and tree was dark. Give the mirror the sky ambient back for its own draw */
  /* the frame calls the base node's updateBefore (r.reflector), never the texture node's: a wrapper on r itself never ran */
  const ub = r.reflector.updateBefore.bind(r.reflector);
  r.reflector.updateBefore = f => {
   const e = scene.environmentIntensity;
   scene.environmentIntensity = S.sky.intensity;
   /* the water and the mirrored ice sample the mirrors: drawn into one, they bind the target it writes (a WebGPU usage error that drops the frame, whenever they are in the mirror's view). The example hides reflector.target,
      here an empty Object3D, so every mesh whose material reads a mirror is hidden for the mirror's draw, found again each time (scene rebuilds swap the meshes) */
   if (hidF !== f.frameId) {
    /* once a frame for both mirrors: each walked the whole scene (every tree and card) on every frame */
    hidF = f.frameId;
    hid.length = 0;
    scene.traverse(o => o.isMesh && o.visible && EM.has(o.material) && hid.push(o));
   }
   hid.forEach(o => (o.visible = false));
   try {
    ub(f);
   } finally {
    /* a draw that threw left the water hidden and the env light up for the rest of the session */
    hid.forEach(o => (o.visible = true));
    scene.environmentIntensity = e;
   }
  };
  return r;
 });
 const V = positionView.negate().normalize();
 const fr = float(0.02).add(float(0.98).mul(float(1).sub(normalView.dot(V).abs()).pow(5))); /* Schlick, F0 .02 */
 const col = R[1] ? select(positionWorld.y.sub(H[0]).abs().lessThan(positionWorld.y.sub(H[1]).abs()), R[0].rgb, R[1].rgb) : R[0].rgb;
 /* the mirror image is fog-free (Live has no scene fog; the pipe fogs the water pixel by its view distance only): fog it by the rest of the reflected path, read from the mirror's depth (camera -> water -> object, less the
    camera -> water leg the pipe fogs), with the same height-span law as the pipe. The reflected ray climbs at the slope the view ray fell, so it ends that much above the water: a far tree's reflection fades like the tree */
 /* the renderer writes log depth (view.js) */
 const dep = R[1] ? select(positionWorld.y.sub(H[0]).abs().lessThan(positionWorld.y.sub(H[1]).abs()), R[0].getDepthNode().r, R[1].getDepthNode().r) : R[0].getDepthNode().r;
 const dw = positionView.length();
 const Lr = logarithmicDepthToViewZ(dep, cameraNear, cameraFar).negate().mul(dw.div(positionView.z.negate().max(1e-3))).sub(dw).max(0);
 const cy = cameraPosition.y;
 const wy = positionWorld.y;
 const top = wy.add(Lr.mul(cy.sub(wy).abs().div(dw.max(1e-3))));
 const m = top.add(wy).mul(0.5);
 const hh = top.sub(wy).abs().mul(0.5).max(0.5);
 const a = m.sub(hh).clamp(FB0, FTOP);
 const b = m.add(hh).clamp(FB0, FTOP);
 const xx = b.sub(a).mul(FKK).max(1e-5);
 const od = exp(a.sub(FB0).mul(FKK).negate()).mul(b.sub(a)).mul(float(1).sub(exp(xx.negate())).div(xx)).div(hh.mul(2));
 /* same density and colour as the main view (pipe.js FDl = FOGD * fogDk, FC = FOGC dimmed by ambT * FXT.L * fcA), else the mirror was foggier / brighter-hazed than the water around it */
 const Tr = exp(Lr.negate().mul(MFD).mul(od));
 const refl = mix(MFC, col, Tr).mul(fr).mul(0.9);
 mat.emissiveNode = refl;
 /* black ice is a mirror like the water it floats on (F0 .02, roughness .1 .. .15, the wet rim of a floe .4): through the pass's SSR it only reflected what is on screen and the sky at the dimmed fog colour, a dark grey sheet where the tracer shows the pale haze. Same mirror, weighted by the sheet's own roughness: a rough floe edge still reflects the haze, which has no detail to blur, so no dark outline; the snow-dusted patches (.85) get none. The roughness the pass sees goes to .45 so SSR stays off for them too */
 ices.forEach(([m, y]) => {
  if (!H.some(h => Math.abs(h - y) < 0.3)) return;
  m.emissiveNode = refl.mul(smoothstep(0.35, 0.8, materialRoughness).oneMinus());
  m.roughnessNode = materialRoughness.max(0.45);
  m.needsUpdate = true;
  ICE.push(m);
 });
 EM = new Set([mat, ...ICE]);
 mat.roughness = 0.45; /* the Live pass writes an SSR weight only for roughness < .35: water stops reflecting twice */
 mat.needsUpdate = true;
}
