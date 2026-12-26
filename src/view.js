import * as THREE from 'three/webgpu';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { TransformControls } from 'three/addons/controls/TransformControls.js';
import { PhysicalCamera } from 'gpt/objects/PhysicalCamera.js';
import { GradientEquirectTexture } from 'gpt/textures/GradientEquirectTexture.js';
import { uniform as tslUniform, dot as tslDot, sqrt as tslSqrt, float as tslFloat, normalWorldGeometry } from 'three/tsl';
import { $, boot, fail } from './ui/boot.js';

// ---------- renderer / scenes: the WebGPU renderer, scene graph, cameras (edit, physical render camera, top) and their controls ----------
export const canvas = $('c'),
 AL = (await navigator.gpu?.requestAdapter())?.limits,
 renderer = new THREE.WebGPURenderer({
  canvas,
  logarithmicDepthBuffer: true,
  trackTimestamp: true,
  requiredLimits: AL && { maxStorageBufferBindingSize: AL.maxStorageBufferBindingSize, maxBufferSize: AL.maxBufferSize, maxStorageBuffersPerShaderStage: AL.maxStorageBuffersPerShaderStage, maxSampledTexturesPerShaderStage: AL.maxSampledTexturesPerShaderStage }
 }); // the tracer packs all scene geometry into storage buffers, past the 128 MB default
boot('Starting WebGPU…');
await renderer.init();
renderer.backend?.device?.lost?.then(i => {
 if (i.reason === 'destroyed') return;
 renderer.setAnimationLoop(null);
 fail('The GPU connection was lost' + (i.message ? ': ' + i.message : '') + '. Your scene is autosaved: reload the page to continue.');
});
renderer.shadowMap.enabled = true;
/* one shadow type for the editor and Live. Switching it on every Live on/off rebuilt every lit shader and left draws bound to the destroyed shadow texture
   ("Destroyed texture ShadowDepthTexture used in a submit"; the second Live off in a row crashed the no-browser renderer) */
renderer.shadowMap.type = THREE.VSMShadowMap;
renderer.autoClear = false;
export const scene = new THREE.Scene(),
 overlay = new THREE.Scene(),
 objs = new THREE.Group();
scene.add(objs);
export const sky = new GradientEquirectTexture(256);
sky.mapping = THREE.EquirectangularReflectionMapping;
scene.background = scene.environment = sky;
export const sun = new THREE.DirectionalLight();
sun.castShadow = true;
Object.assign(sun.shadow.camera, { left: -60, right: 60, top: 60, bottom: -60, far: 600 });
sun.shadow.mapSize.set(4096, 4096);
sun.shadow.bias = -0.0001; /* depth bias is in [0,1] of the ortho range (near 0.5, far 600): -0.0005 was ~0.3 m and detached shadows from casters; ~6 cm now, normalBias handles acne */
sun.shadow.normalBias = 0.03;
sun.shadow.radius = 3;
/* slope-scaled bias: the filter reads texels up to ~radius away, and on a surface the light grazes (N.L small) a texel step is a depth step of texel * tan(angle): a fixed 6 cm bias left contour-parallel acne
   on lit snow slopes (N.L 0.2-0.6 needs 6-30 cm at 3 cm texels). The node adds 2 texels * tan(angle) (tan capped at 5, so at most ~29 cm) to the fixed bias, per pixel; a surface facing the light, a wall, a tree
   keep the old 6 cm, and normalBias (3 cm) is as before. */
{
 const sunL = tslUniform(new THREE.Vector3(0, 1, 0)), texelU = tslUniform(0.03), cam = sun.shadow.camera;
 sunL.onFrameUpdate(() => { sunL.value.copy(sun.position).sub(sun.target.position).normalize(); texelU.value = (cam.right - cam.left) / sun.shadow.mapSize.x; });
 const ndl = tslDot(normalWorldGeometry, sunL).abs().max(0.2), tanA = tslSqrt(ndl.mul(ndl).oneMinus().max(0)).div(ndl).min(5);
 sun.shadow.biasNode = tslFloat(-0.0001).sub(texelU.mul(2).mul(tanA).div(599.5));
}
scene.add(sun, sun.target);
export const ecam = new THREE.PerspectiveCamera(50, 1, 0.5, 3000);
ecam.position.set(30, 22, 40);
export const pcam = new PhysicalCamera(50, 1, 0.05, 3000);
scene.add(pcam);
export const camProxy = new THREE.PerspectiveCamera(50, 1, 0.3, 6),
 camHelper = new THREE.CameraHelper(camProxy);
overlay.add(camHelper);
// top view: orthographic, north (-z) up; up = -z keeps OrbitControls off its pole
export const tcam = new THREE.OrthographicCamera(-1, 1, 1, -1, 1, 1500);
tcam.up.set(0, 0, -1);
tcam.position.set(0, 600, -20);
// pointer surfaces over the canvas: one per viewport, so controls and picking get the right camera and rect
export const sL = $('sL'),
 sR = $('sR');
export const ctlE = new OrbitControls(ecam, sL),
 ctlC = new OrbitControls(pcam, sL),
 ctlT = new OrbitControls(tcam, sL);
ctlE.target.set(0, 2, -20);
ctlT.target.set(0, 0, -20);
Object.assign(ctlT, { enableRotate: false, screenSpacePanning: true, minZoom: 0.05, maxZoom: 40 });
/* left-drag moves (pans) the view, right-drag rotates (orbits), middle orbits too (Blender); a plain left click still selects. The top view only pans. The camera view (ctlC) keeps its own look/fly handling */
for (const c of [ctlE, ctlC, ctlT]) c.mouseButtons = c === ctlT ? { LEFT: THREE.MOUSE.PAN, MIDDLE: THREE.MOUSE.PAN, RIGHT: THREE.MOUSE.PAN } : c === ctlE ? { LEFT: THREE.MOUSE.PAN, MIDDLE: THREE.MOUSE.ROTATE, RIGHT: THREE.MOUSE.ROTATE } : { LEFT: null, MIDDLE: THREE.MOUSE.ROTATE, RIGHT: THREE.MOUSE.PAN };
ctlE.enableDamping = ctlC.enableDamping = ctlT.enableDamping = true;
ctlC.enabled = ctlT.enabled = false;
export const tc = new TransformControls(ecam, sL);
overlay.add(tc.getHelper());
