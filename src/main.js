import './style.css';
import { mount } from 'svelte';
import { ui } from './ui/bridge.svelte.js';
import Shots from './ui/Shots.svelte';
import Status from './ui/Status.svelte';
import SavePoints from './ui/SavePoints.svelte';
import Timeline from './ui/Timeline.svelte';
import { dock } from './ui/dock.js';
import { anim, animDef, camAt } from './anim.js';
import * as SP from './lib/saves.js';
import * as THREE from 'three/webgpu';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import {
 pass as scenePass,
 mrt,
 output,
 normalView,
 packNormalToRGB,
 unpackRGBToNormal,
 sample,
 vec3,
 vec4,
 mix,
 renderOutput,
 fog as tFog,
 uniform as tUni,
 float as tF,
 exp as tExp,
 positionView as tPV,
 texture as tTex,
 equirectUV,
 positionWorldDirection as tDir,
 smoothstep as tSmooth,
 positionWorld as tPW,
 cameraPosition as tCP,
 renderGroup
} from 'three/tsl';
import { diffuseColor as tDiff, normalWorld as tNW, max as tMax, dot as tDot } from 'three/tsl';
import { ao } from 'three/addons/tsl/display/GTAONode.js';
import { TransformControls } from 'three/addons/controls/TransformControls.js';
import { mergeGeometries, mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';
import { MeshoptSimplifier } from 'three/addons/libs/meshopt_simplifier.module.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { acceleratedRaycast, SAH } from 'three-mesh-bvh';
import { GenerateMeshBVHWorker } from 'https://cdn.jsdelivr.net/npm/three-mesh-bvh@0.10.0/src/workers/GenerateMeshBVHWorker.js';
import { OIDNDenoiser } from 'gpt/webgpu/denoise/OIDNDenoiser.js';
import { initUNetFromURL } from 'oidn-webgpu';
import * as SkeletonUtils from 'three/addons/utils/SkeletonUtils.js';
import { loadPoses, poseLib, makeRig, applyPose, bakePose } from './gen/pose.js';
import { poseDialog } from './ui/posedlg.js';
import { GT } from './gen/terrain.js';
import { WebGPUPathTracer } from 'gpt/webgpu/WebGPUPathTracer.js';
import { FogVolumeNodeMaterial } from 'gpt/webgpu/materials/FogVolumeNodeMaterial.js';
import { FogVolumeMaterial } from 'gpt/materials/surface/FogVolumeMaterial.js';
import { PhysicalCamera } from 'gpt/objects/PhysicalCamera.js';
import 'gpt/webgpu/shims/PhysicalCameraShim.js'; // ray generation with depth of field (not pulled in by the direct WebGPUPathTracer import)
import { wgslTagFn, rayStruct } from 'three-mesh-bvh/webgpu';
import { GradientEquirectTexture } from 'gpt/textures/GradientEquirectTexture.js';
import { Tree, TreePreset } from '@dgreenheck/ez-tree';
import GUI from 'lil-gui';
import { createNoise2D, createNoise3D, createNoise4D } from 'simplex-noise';
import { D2R, mul, sstep, dist3, lerp3, wrapA, nrm3, add3, dot3, cross3, perp3, rot3 } from './lib/util.js';
import { normTex, hNorm, whiteBark, coverTex, AS } from './lib/tex.js';
import { LODK, lodV, lodGeo, cardLOD, woodLOD, blurMat, voxTree, VOXM } from './gen/lod.js';
import { bld, grassGeo, moundGeo, propGeo, PROPS, propC, propMake } from './gen/props.js';
import { floorRules, buildFloor } from './gen/floor.js';
import { PRESETS, REAL, TWIG, needleTex, treeGeo, SCAN, SCANA, RY, HGT, scanBark, dryLeafTex } from './gen/trees.js';
import { inspire } from './inspire.js';
import { cardRime, frostTints, frostTint, frostPT, iceLife } from './gen/frost.js';
import { buildBirds, BIRDS_P, SPECIES } from './gen/birds.js';
import { buildWeather } from './gen/weather.js';
import { WIND } from './gen/trees.js';
import { lodC } from './gen/lod.js';
import { PRINT, printAtlas, litterAtlas, fernGeo, brambleGeo, spruceGeo } from './gen/life.js';

const $ = id => document.getElementById(id);
// loading overlay (inline in index.html so it shows before any JS): boot(step) shows it, bootDone() fades it once the next frames are drawn
const boot = t => {
  $('boot').classList.remove('off');
  $('bootT').textContent = t;
 },
 paint = () =>
  new Promise(r => {
   requestAnimationFrame(() => setTimeout(r));
   setTimeout(r, 100);
  }); // (the timeout: background tabs get no frames)
const bootDone = () => requestAnimationFrame(() => requestAnimationFrame(() => $('boot').classList.add('off', 'busy')));
let sceneName = 'Return Home',
 lastSaved = '',
 saveT = 0,
 thumbCb = null; // autosave state (see the save points section at the end)
const busy = async (t, f) => {
 boot(t);
 await paint();
 try {
  f();
 } finally {
  bootDone();
 }
};
// Gaussian pixel filter: the tracer jitters each camera ray uniformly inside its pixel (a box filter: hard, digitally sharp twig and needle edges);
// remap that jitter to a Gaussian of sigma PXF px (truncated at 3 sigma), the soft edge response of a real sensor + lens
const PXF = tUni(0.5),
 camRay0 = PhysicalCamera.prototype.getCameraRayFn;
PhysicalCamera.prototype.getCameraRayFn = function () {
 const h = camRay0.call(this),
  inner = h.fn;
 h.fn = wgslTagFn /* wgsl */ `
 fn getCameraRayPxf( pixel: vec2u, sample: vec2f, resolution: vec2f, ray: ptr<function, ${rayStruct}> ) -> bool {
  let r = min( sqrt( -2.0 * log( max( 1.0 - sample.x, 1e-6 ) ) ), 3.0 ) * ${PXF}; let a = 6.2831853 * sample.y;
  let p = vec2f( pixel ) + vec2f( 0.5 ) + r * vec2f( cos( a ), sin( a ) ); let q = floor( p );
  return ${inner}( vec2u( max( q, vec2f( 0.0 ) ) ), p - q, resolution, ray );
 }`;
 return h;
};
const fail = t => {
 $('msgT').innerHTML = t + '<p style="text-align:right;margin:14px 0 0"><button>OK</button></p>';
 $('msgT').querySelector('button').onclick = () => ($('msg').style.display = 'none');
 $('msg').style.display = 'grid';
};
addEventListener('error', e => fail('Something broke: ' + e.message));
addEventListener('unhandledrejection', e => fail('Something broke: ' + (e.reason?.message || e.reason)));
if (!navigator.gpu) fail('<b>WebGPU is needed.</b><br>Open this in a recent Chrome or Edge on desktop.');

// ---------- settings ----------
const ART = {
 'Overcast photo': {
  mono: 0,
  sepia: 0,
  contrast: 1.05,
  bright: 1.03,
  lift: 0.07,
  liftTint: '#9fbbe3',
  tint: '#f3e4cf',
  tintAmt: 0.07,
  paper: 0,
  grain: 0.22,
  vignette: 0.22,
  soft: 0.3,
  ca: 0.6
 },
 'Return Home': { mono: 1, sepia: 0.22, contrast: 1.12, bright: 1.04, lift: 0.07, tint: '#c7b59b', tintAmt: 0.22, paper: 0, grain: 0, vignette: 0 },
 'Snowfall Silver': { mono: 1, sepia: 0, contrast: 1.04, bright: 1.07, lift: 0.1, tint: '#a9b5bd', tintAmt: 0.15, paper: 0, grain: 0, vignette: 0 },
 'Etching': { mono: 1, sepia: 0.08, contrast: 1.6, bright: 1.02, lift: 0.03, tint: '#9a8c74', tintAmt: 0.18, paper: 0, grain: 0, vignette: 0 },
 'Foggy Field': { mono: 0.85, sepia: 0.2, contrast: 0.9, bright: 0.96, lift: 0.12, tint: '#6d7666', tintAmt: 0.3, paper: 0, grain: 0, vignette: 0 },
 'Colour film': { mono: 0, sepia: 0.06, contrast: 1.06, bright: 1.02, lift: 0.04, tint: '#ffffff', tintAmt: 0, paper: 0, grain: 0, vignette: 0 },
 'Clean': { mono: 0, sepia: 0, contrast: 1, bright: 1, lift: 0, tint: '#ffffff', tintAmt: 0, paper: 0, grain: 0, vignette: 0 }
};
const DEF = () => ({
 terrain: {
  hills: 1.5,
  drifts: 0.8,
  tex: 1,
  scale: 0.01,
  seed: 3,
  lake: false,
  lakeX: 0,
  lakeZ: -50,
  lakeR: 42,
  mirror: 0.7,
  ripples: 0.25,
  ice: 0.5,
  reeds: 150,
  sculpt: '',
  water: '',
  frozen: '',
  stream: false,
  streamN: 1
 },
 sky: { top: '#dde4ea', bottom: '#f6f3ec', exponent: 1.5, intensity: 1 },
 sun: { elev: 18, azim: 210, intensity: 0.35, color: '#fff3e2' },
 fog: { on: true, density: 0.013, color: '#e3e8ee', glow: 1.7, height: 70, aniso: 0.6, falloff: 0.7, pockets: 8 },
 snowfall: { on: false, count: 8000, size: 0.006, area: 45, streak: 0.15, wind: 10, blow: false, drift: false, gust: 0.5 },
 cam: { focal: 50, fStop: 8, focus: 15, af: true, blades: 6, aspect: '4:5', walk: false, eye: 1.6 },
 render: {
  samples: 256,
  bounces: 4,
  fogBounces: 2,
  res: 1,
  exposure: 1.6,
  tone: 'AgX',
  speed: 50,
  denoise: true,
  noise: 0,
  outW: 0,
  outH: 0,
  lod: true,
  draft: false,
  edAO: true,
  live: false,
  filter: 0.5
 },
 art: { preset: 'Overcast photo', inEditor: false, ...ART['Overcast photo'] },
 nature: {
  amount: 1,
  tracks: true,
  trackN: 3,
  under: true,
  underAmt: 0.8,
  plants: true,
  plantAmt: 1,
  floor: true,
  wind: true,
  windAmt: 0.7,
  rime: 0.5,
  reroll: 0
 }, // automatic life layer (see "nature details")
 shots: [],
 anim: animDef() // timeline: fps, duration, scene time and camera keys (see anim.js)
});
// plausible ranges for a misty winter photo, [min, max]: the sliders use them, old saves and presets are clamped into them on load
const LIM = {
 terrain: { hills: [0, 12], drifts: [0, 1.5], tex: [0.3, 1.3], scale: [0.004, 0.02], mirror: [0.3, 1], ripples: [0, 0.8], reeds: [0, 400], streamN: [1, 4] },
 sky: { exponent: [0.6, 3], intensity: [0.4, 2] },
 sun: { elev: [-4, 40], intensity: [0, 2] },
 fog: { density: [0.002, 0.06], falloff: [0, 1], glow: [0.6, 2.2], height: [10, 150], aniso: [0.2, 0.85], pockets: [0, 12] },
 snowfall: { count: [500, 15000], size: [0.003, 0.015], area: [10, 100], streak: [0, 0.6], gust: [0, 1] },
 cam: { focal: [14, 300], fStop: [1.4, 22], eye: [0.5, 2], blades: [5, 9] },
 render: { bounces: [2, 12], fogBounces: [1, 6], filter: [0.3, 1], exposure: [0.4, 6.4] },
 art: { sepia: [0, 0.4], contrast: [0.8, 1.6], bright: [0.8, 1.25], lift: [0, 0.15], tintAmt: [0, 0.4], grain: [0, 0.5], vignette: [0, 0.6] }
};
LIM.nature = { amount: [0, 1], trackN: [0, 8], underAmt: [0, 1], plantAmt: [0, 2], windAmt: [0, 1], rime: [0, 1] };
// colour pickers stay free, but the colour used is pulled toward its own grey past a chroma cap [cap, hue band °, cap outside the band]: tints, not neon
const CH = {
 sky: { top: [0.2, 180, 240, 0.08], bottom: [0.2, 180, 240, 0.08] },
 sun: { color: [0.4, 15, 60, 0.06] },
 fog: { color: [0.1] },
 art: { tint: [0.3] }
};
const OLIM = {
  trees: { scale: [0.1, 1.6], vary: [0, 0.6], lean: [0, 12], twigs: [0.6, 2] },
  group: { scale: [0.85, 1.15] },
  scatter: { scale: [0.3, 2] },
  prop: { scale: [0.5, 1.6] },
  trail: { stride: [0.3, 1], wander: [0, 0.6] },
  birds: { count: [1, 150], spread: [2, 300], alt: [5, 300], t: [0, 300], follow: [0, 1], pace: [0.5, 2] },
  fence: { height: [0.6, 2], spacing: [1.5, 6] }
 },
 OCH = { trees: { bark: [0.25], leaf: [0.35] }, scatter: { color: [0.25] }, trail: { color: [0.12] } };
const tame = (hex, c, h0 = 0, h1 = 360, c2 = c) => {
 if (typeof hex !== 'string') return hex;
 const C = new THREE.Color(hex),
  v = C.getRGB({}, THREE.SRGBColorSpace),
  h = C.getHSL({}, THREE.SRGBColorSpace).h * 360,
  m = h >= h0 && h <= h1 ? c : c2,
  ch = Math.max(v.r, v.g, v.b) - Math.min(v.r, v.g, v.b);
 if (ch <= m) return hex;
 const y = v.r * 0.2126 + v.g * 0.7152 + v.b * 0.0722,
  k = m / ch;
 return '#' + C.setRGB(...[v.r, v.g, v.b].map(x => y + (x - y) * k), THREE.SRGBColorSpace).getHexString();
};
const clampTo = (o, L, C, lo = {}) => {
 for (const p in L) if (typeof o[p] === 'number') o[p] = Math.min(L[p][1], Math.max(lo[p] ?? L[p][0], o[p]));
 for (const p in C) if (o[p] != null) o[p] = tame(o[p], ...C[p]);
};
const grainMin = () => 0; // grain can go to 0 on every look
const clampS = (...ks) => ks.forEach(k => S[k] && clampTo(S[k], LIM[k] ?? {}, CH[k] ?? {}, k === 'art' ? { grain: grainMin() } : {}));
const tameP = (kind, p) => clampTo(p, OLIM[kind] ?? {}, OCH[kind] ?? {});
let S = DEF(),
 noise,
 grainC = null;

// ---------- renderer / scenes ----------
const canvas = $('c'),
 AL = (await navigator.gpu?.requestAdapter())?.limits,
 renderer = new THREE.WebGPURenderer({
  canvas,
  logarithmicDepthBuffer: true,
  trackTimestamp: true,
  requiredLimits: AL && { maxStorageBufferBindingSize: AL.maxStorageBufferBindingSize, maxBufferSize: AL.maxBufferSize }
 }); // the tracer packs all scene geometry into storage buffers, past the 128 MB default
boot('Starting WebGPU…');
await renderer.init();
renderer.backend?.device?.lost?.then(i => {
 if (i.reason === 'destroyed') return;
 renderer.setAnimationLoop(null);
 fail('The GPU connection was lost' + (i.message ? ': ' + i.message : '') + '. Your scene is autosaved: reload the page to continue.');
});
renderer.shadowMap.enabled = true;
renderer.autoClear = false;
const scene = new THREE.Scene(),
 overlay = new THREE.Scene(),
 objs = new THREE.Group();
scene.add(objs);
const sky = new GradientEquirectTexture(256);
sky.mapping = THREE.EquirectangularReflectionMapping;
scene.background = scene.environment = sky;
const sun = new THREE.DirectionalLight();
sun.castShadow = true;
Object.assign(sun.shadow.camera, { left: -60, right: 60, top: 60, bottom: -60, far: 600 });
sun.shadow.mapSize.set(4096, 4096);
sun.shadow.bias = -0.0005;
sun.shadow.normalBias = 0.03;
sun.shadow.radius = 3;
scene.add(sun, sun.target);
const ecam = new THREE.PerspectiveCamera(50, 1, 0.5, 3000);
ecam.position.set(30, 22, 40);
const pcam = new PhysicalCamera(50, 1, 0.05, 3000);
scene.add(pcam);
const camProxy = new THREE.PerspectiveCamera(50, 1, 0.3, 6),
 camHelper = new THREE.CameraHelper(camProxy);
overlay.add(camHelper);
// top view: orthographic, north (-z) up; up = -z keeps OrbitControls off its pole
const tcam = new THREE.OrthographicCamera(-1, 1, 1, -1, 1, 1500);
tcam.up.set(0, 0, -1);
tcam.position.set(0, 600, -20);
// pointer surfaces over the canvas: one per viewport, so controls and picking get the right camera and rect
const sL = $('sL'),
 sR = $('sR');
const ctlE = new OrbitControls(ecam, sL),
 ctlC = new OrbitControls(pcam, sL),
 ctlT = new OrbitControls(tcam, sL);
if (location.hash === '#dev')
 window.fs = {
  ecam,
  pcam,
  ctlE,
  ctlC,
  S: () => S,
  AOP: () => AOP,
  get SCENES() {
   return SCENES;
  },
  gridNormals: (...a) => gridNormals(...a),
  buildSnow: () => buildSnow(),
  applyState: (...a) => applyState(...a),
  undo: n => undo(n),
  pt: () => pt,
  rc: () => rc,
  renderer,
  scene,
  addObj: (...a) => addObj(...a),
  applyFog: () => applyFog(),
  del: o => (del(o), commit()),
  life: () => {
   const t = performance.now();
   buildLife();
   return performance.now() - t;
  },
  lod: () => ({ lodF, lodKey, lodP, active: active.type, VP })
 }; // inspection hook for close-up checks
ctlE.target.set(0, 2, -20);
ctlT.target.set(0, 0, -20);
Object.assign(ctlT, { enableRotate: false, screenSpacePanning: true, minZoom: 0.05, maxZoom: 40 });
for (const c of [ctlE, ctlC, ctlT]) c.mouseButtons = { LEFT: null, MIDDLE: c === ctlT ? THREE.MOUSE.PAN : THREE.MOUSE.ROTATE, RIGHT: THREE.MOUSE.PAN };
ctlE.enableDamping = ctlC.enableDamping = ctlT.enableDamping = true;
ctlC.enabled = ctlT.enabled = false;
const tc = new TransformControls(ecam, sL);
overlay.add(tc.getHelper());
const live = () => mode === 'edit' && S.render.live && (view === 'cam' || view === 'split'),
 traced = () => mode === 'render' || live();
let wake = 0,
 active = ecam,
 mode = 'edit',
 pt = null,
 sel = null,
 view = '3d',
 prevView = '3d',
 VP = { L: [0, 0, 1, 1] },
 guides = false,
 uidN = 0,
 selT = -1; // selT: the single tree picked inside the selected Trees layer, -1 = the whole layer

// ---------- terrain ----------
// snow, 3 × 2048² procedural maps. snowN (tile 3 m, 1.5 mm/texel): wind ripples/sastrugi (normTex lows, upsampled) + clumps + grains.
// Crystals (tile 1.5 m, 0.7 mm/texel): ~10% of the surface is 0.5-2 mm ice plates, mostly lying flat, each texel a facet; they live
// only in a sparse clearcoat layer (snowF = facet normals, snowC: R = coat, G = roughness) so they glint toward sun/sky without
// greying the diffuse snow. Sparse discrete microfacets as in Wang & Bowles 2016 "A Robust and Flexible Real-Time Sparkle Effect"
// and Zirr & Kaplanyan 2016. the tracer's atlas has no mips: far off, lone crystals keep glinting in the sun's mirror direction (the editor mipmaps snowC: no shimmer)
const [snowN, snowF, snowC, snowA, snowR] = (() => {
  const N = 2048,
   M = N - 1,
   px = 3 / N,
   r = mul(4242),
   lo = normTex(
    256,
    (n, u, v) =>
     n(1, 1) * 0.18 +
     n(2, 2) * 0.12 +
     (1 - Math.abs(n(3, 3))) ** 2 * 0.3 +
     n(5, 5) * 0.17 +
     n(9, 9) * 0.08 +
     (1 - Math.abs(n(2, 7))) ** 3 * 0.14 +
     (1 - Math.abs(n(25, 25))) ** 4 * 0.05 +
     n(40, 40) * 0.025,
    1
   ).userData.h;
  {
   // + wind layer along the drift wind (.52 rad, as H()'s drifts and the skirt map): ripples ~19 cm (crests across the wind on the 7:4 lattice, ≈.52 rad, so it still tiles), sastrugi
   // ridges 2-4 cm tall, ~40 cm wide, stretched to ~1.2 m along the wind (noise averaged over ±60 cm downwind); the 10 cm-1 m scale on all terrain snow, baked into snowN so the tracer sees it
   const n4 = createNoise4D(mul(521)),
    T = 6.2832,
    tn = (u, v, f) => n4(Math.cos(u * T) * f, Math.sin(u * T) * f, Math.cos(v * T) * f, Math.sin(v * T) * f),
    cw = Math.cos(0.52) * 0.05,
    sw = Math.sin(0.52) * 0.05;
   for (let q = 0; q < 65536; q++) {
    const u = (q & 255) / 256,
     v = (q >> 8) / 256,
     ph = 2 * (7 * u + 4 * v) + tn(u, v, 1.5) * 0.5;
    let a = 0,
     b = 0;
    for (let k = -4; k <= 4; k++) ((a += tn(u + k * cw, v + k * sw, 1.2)), (b += tn(u + k * cw * 0.5 + 0.3, v + k * sw * 0.5, 2.4)));
    lo[q] +=
     ((Math.sin(T * ph) + 0.35 * Math.sin(2 * T * ph)) * 0.004 * (0.6 + 0.4 * tn(u + 0.5, v, 0.4)) +
      (1 - Math.min(1, Math.abs(a / 4))) ** 4 * 0.035 +
      (1 - Math.min(1, Math.abs(b / 4))) ** 4 * 0.012) /
     0.055;
   }
   // + irregular micro relief (lo unit = 5.5 cm): broken wind-crust plates (Voronoi cells ~25 cm, each lifted/tilted 1-3 mm, 2 mm cracks) in ~1 m crust patches,
   // and pocks / clumps 1.5-4 cm (sublimation pits with a raised rim, fallen clumps), not isotropic noise
   const rp = mul(808),
    sd = Array.from({ length: 160 }, () => [rp() * 256, rp() * 256, (rp() - 0.5) * 0.05, (rp() - 0.5) * 0.004, (rp() - 0.5) * 0.004]),
    wr = x => x - 256 * Math.round(x / 256);
   for (let q = 0; q < 65536; q++) {
    const x = q & 255,
     y = q >> 8,
     cm = sstep(0.05, 0.35, tn(x / 256 + 0.2, y / 256, 2.2) * 0.7 + tn(x / 256, y / 256 + 0.4, 5) * 0.3);
    if (!cm) continue;
    let d1 = 1e9,
     d2 = 1e9,
     c = 0,
     cx = 0,
     cy = 0;
    for (let s = 0; s < 160; s++) {
     const dx = wr(x - sd[s][0]),
      dy = wr(y - sd[s][1]),
      dd = dx * dx + dy * dy;
     if (dd < d1) {
      d2 = d1;
      d1 = dd;
      c = s;
      cx = dx;
      cy = dy;
     } else if (dd < d2) d2 = dd;
    }
    lo[q] += cm * (sd[c][2] + sd[c][3] * cx + sd[c][4] * cy - 0.04 * (1 - sstep(0, 1.5, Math.sqrt(d2) - Math.sqrt(d1))));
   }
   for (let p = 0; p < 260; p++) {
    const x = rp() * 256,
     y = rp() * 256,
     R = 1.3 + rp() ** 2 * 2.2,
     dp = (rp() < 0.7 ? -1 : 0.8) * (0.03 + 0.05 * rp());
    for (let j = Math.floor(y - 2 * R); j <= y + 2 * R; j++)
     for (let i = Math.floor(x - 2 * R); i <= x + 2 * R; i++) {
      const t = Math.hypot(i - x, j - y) / R;
      lo[(j & 255) * 256 + (i & 255)] += dp * (Math.exp(-t * t * 1.5) - (dp < 0 ? 0.25 * Math.exp(-((t - 1.3) ** 2) * 4) : 0));
     }
   }
  }
  const h = new Float32Array(N * N),
   w = Float32Array.from(h, () => r()),
   fn = new Float32Array(N * N * 3),
   cm = new Uint8Array(N * N * 2),
   id = (i, j) => (j & M) * N + (i & M);
  for (let j = 0; j < N; j++)
   for (let i = 0; i < N; i++) {
    // bilinear 256 -> 2048 + clumps (3x3 blur of w, ~4 mm) + single-texel grains
    const x = i / 8,
     y = j / 8,
     x0 = x | 0,
     y0 = y | 0,
     fx = x - x0,
     fy = y - y0,
     L = (a, b) => lo[(b & 255) * 256 + (a & 255)];
    let b = 0;
    for (let v = -1; v <= 1; v++) for (let u = -1; u <= 1; u++) b += w[id(i + u, j + v)];
    h[j * N + i] =
     ((L(x0, y0) * (1 - fx) + L(x0 + 1, y0) * fx) * (1 - fy) + (L(x0, y0 + 1) * (1 - fx) + L(x0 + 1, y0 + 1) * fx) * fy) * 0.055 +
     (b / 9 - 0.5) * 0.002 +
     (w[id(i * 7 + 3, j * 5 + 1)] - 0.5) * 0.0007;
   }
  for (let c = (N * N * 0.1) / 4; c-- > 0;) {
   // tilt tail to ~35°, per-texel facet jitter, coat .35-.7, roughness .04-.14 (sharp sun glints). Steeper facets at grazing view had Fresnel ≈ 1: the coat hid the
   // snow under it and mirrored the dim ground-side env, so crystals read as grey specks; these still catch the low sun from most views, as bright points
   const x = r() * N,
    y = r() * N,
    R = 0.7 + r() ** 3 * 1.8,
    t = Math.acos(1 - r() ** 2 * 0.18),
    p = r() * 6.2832,
    k = (90 + r() * 90) | 0,
    g = (10 + r() * 26) | 0;
   for (let v = Math.floor(y - R); v <= y + R; v++)
    for (let u = Math.floor(x - R); u <= x + R; u++)
     if ((u + 0.5 - x) ** 2 + (v + 0.5 - y) ** 2 <= R * R) {
      const q = id(u, v),
       T = t + (r() - 0.5) * 0.25,
       P = p + (r() - 0.5) * 0.5;
      fn.set([Math.sin(T) * Math.cos(P), Math.sin(T) * Math.sin(P), Math.cos(T)], q * 3);
      cm[q * 2] = k;
      cm[q * 2 + 1] = g;
     }
  }
  const C = [0, 1, 2].map(() => Object.assign(document.createElement('canvas'), { width: N, height: N })),
   [a, f, d] = C.map(c => c.getContext('2d').createImageData(N, N)),
   e = v => v * 127.5 + 127.5;
  for (let j = 0; j < N; j++)
   for (let i = 0; i < N; i++) {
    const q = j * N + i,
     o = q * 4,
     nx = (h[id(i - 1, j)] - h[id(i + 1, j)]) / (2 * px),
     ny = (h[id(i, j - 1)] - h[id(i, j + 1)]) / (2 * px),
     l = Math.hypot(nx, ny, 1),
     k = cm[q * 2];
    a.data.set([e(nx / l), e(ny / l), e(1 / l), 255], o);
    f.data.set(k ? [e(fn[q * 3]), e(fn[q * 3 + 1]), e(fn[q * 3 + 2]), 255] : [128, 128, 255, 255], o);
    d.data.set([k, k ? cm[q * 2 + 1] : 255, 0, 255], o);
   }
  // snowA albedo + snowR roughness, 1024² over one 45 m tile (4.4 cm texels, u along the wind): wind crust vs powder in ~20×8 m and ~5×2 m patches with sharp-ish edges.
  // crust = sintered coarser grains: linear albedo -4.5%, a touch bluer, roughness × .6 (glazed); powder bright and matte; + ~.5 m mottling (±3%), 4 cm grain (±2%), rare needle/bark specks
  const G = 1024,
   [A, R] = [0, 1].map(() => Object.assign(document.createElement('canvas'), { width: G, height: G })),
   [ad, rd] = [A, R].map(c => c.getContext('2d').createImageData(G, G)),
   rs = mul(77),
   nz = F => {
    const k = F.reduce((a, x) => Math.max(a, Math.abs(x)), 0) || 1;
    return F.map(x => x / k);
   },
   bc = nz(normTex(256, n => n(2, 5) * 0.55 + n(5, 11) * 0.3 + n(11, 23) * 0.15, 1).userData.h),
   md = nz(normTex(256, n => n(16, 24) * 0.6 + n(37, 53) * 0.4, 3).userData.h),
   s8 = x => (255 * Math.min(1, x) ** (1 / 2.2)) | 0;
  for (let q = 0; q < G * G; q++) {
   const x = (q & 1023) / 4,
    y = (q >> 10) / 4,
    x0 = x | 0,
    y0 = y | 0,
    fx = x - x0,
    fy = y - y0,
    I = (a, b) => (b & 255) * 256 + (a & 255),
    bl = F => (F[I(x0, y0)] * (1 - fx) + F[I(x0 + 1, y0)] * fx) * (1 - fy) + (F[I(x0, y0 + 1)] * (1 - fx) + F[I(x0 + 1, y0 + 1)] * fx) * fy;
   const m = sstep(-0.08, 0.22, bl(bc)),
    t = bl(md),
    sp = rs() < 0.0004 ? 0.45 + rs() * 0.3 : 1,
    al = Math.min(1, 0.99 - 0.045 * m + 0.03 * t + 0.04 * (rs() - 0.5)) * sp,
    k = (255 * Math.max(0.4, Math.min(1, 1 - 0.4 * m + 0.1 * t + 0.14 * (rs() - 0.5)))) | 0;
   ad.data.set([s8(al * (1 - 0.012 * m) * (sp < 1 ? 1.15 : 1)), s8(al * (1 - 0.005 * m)), s8(al * (sp < 1 ? 0.8 : 1)), 255], q * 4);
   rd.data.set([k, k, k, 255], q * 4);
  }
  A.getContext('2d').putImageData(ad, 0, 0);
  R.getContext('2d').putImageData(rd, 0, 0);
  C.push(A, R);
  return C.map((c, i) => {
   if (i > 2) {
    const t = new THREE.CanvasTexture(c);
    Object.assign(t, {
     wrapS: THREE.RepeatWrapping,
     wrapT: THREE.RepeatWrapping,
     colorSpace: i === 3 ? THREE.SRGBColorSpace : THREE.NoColorSpace,
     anisotropy: 16,
     rotation: -0.52
    });
    t.repeat.setScalar(20);
    return t;
   }
   c.getContext('2d').putImageData([a, f, d][i], 0, 0);
   const t = new THREE.CanvasTexture(c);
   Object.assign(t, { wrapS: THREE.RepeatWrapping, wrapT: THREE.RepeatWrapping, colorSpace: THREE.NoColorSpace, anisotropy: 16 });
   t.repeat.setScalar(i ? 600 : 300);
   return t;
  }); // snowC mipmapped: in the editor far crystals fade to a faint even coat instead of shimmering; the tracer's atlas has no mips, so traced glints keep going
 })(),
 snowMat = new THREE.MeshPhysicalMaterial({
  vertexColors: true,
  color: '#fbfcfd',
  map: snowA,
  roughness: 0.85,
  sheen: 0.35,
  sheenRoughness: 0.7,
  sheenColor: '#dde8f3',
  normalMap: snowN,
  clearcoat: 1,
  clearcoatMap: snowC,
  clearcoatRoughness: 1,
  clearcoatRoughnessMap: snowC,
  clearcoatNormalMap: snowF
 });
// 'Snow texture' slider: 0 = smooth fresh powder, 1 = default wind-worn crust, >1 = rougher
// snow subsurface scatter (light enters a few cm, comes out wrapped past the terminator and bluer). Render: snow materials carry userData.sss, the patched tracer's diffuse lobe wraps per channel
// (red least) and loses a little red per bounce (vendor/gpt GLTFShadingModel). Editor: the same wrap as an emissive term from the sun (plain materials only, the tracer ignores the node).
const SSS = 0.6,
 sunU = tUni(new THREE.Vector3(0, 1, 0)),
 sunC = tUni(new THREE.Color()),
 sssW = tUni(new THREE.Vector3(0.2, 0.45, 0.8).multiplyScalar(SSS)),
 sssN = tDiff.rgb
  .mul(sunC)
  .mul(
   tMax(tDot(tNW, sunU).add(sssW), 0)
    .div(sssW.add(1))
    .sub(tMax(tDot(tNW, sunU), 0))
  )
  .div(Math.PI);
const sssMat = m => ((m.userData.sss = SSS), (m.emissiveNode = sssN), m);
sssMat(snowMat);
snowMat.clone = function () {
 return sssMat(THREE.MeshPhysicalMaterial.prototype.clone.call(this));
}; // every snow clone (rocks, wells, props, skirt) keeps the look
snowMat.roughnessMap = snowR; // crust / powder roughness, same tile as snowA (glossy crust .85 × .6, matte powder)
const snowLook = () => {
 const k = S.terrain.tex ?? 1;
 snowMat.normalScale.setScalar(k);
 snowMat.clearcoat = Math.min(1, k);
 snowMat.map = k > 0.05 ? (TEX.snow.map ?? snowA) : null;
 snowMat.needsUpdate = true;
};
// external textures (assets/manifest.json or Import): slot -> { map, normalMap, roughnessMap }. Ice takes normal/roughness only (its map is the edge mask)
const TEX = { snow: {}, bark: {}, ice: {} },
 REP = { snow: [300, 300], bark: [2, 6], ice: [40, 40] },
 MODELS = new Map();
let rebT;
function setTex(slot, ch, url) {
 if (slot === 'ice' && ch === 'map') return;
 new THREE.TextureLoader().load(url, t => {
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(...REP[slot]);
  if (ch === 'map') t.colorSpace = THREE.SRGBColorSpace;
  TEX[slot][ch] = t;
  if (slot === 'snow') {
   snowMat[ch] = t;
   snowMat.needsUpdate = true;
  }
  clearTimeout(rebT);
  rebT = setTimeout(buildTerrain, 150); // one rebuild per batch of textures
 });
}
// water (baked maps, not TSL nodes: the path tracer reads plain material maps). ripple: wind-stretched capillary crests (~4:1) + a fine 2:1 layer, no isotropic blobs
// to smear reflections into vertical streaks; mipmaps flatten it with distance, so the far water stays a crisp mirror
// + mm-scale capillary fBm (tile ≈2.6 m at lakeR 42: base 13/tile ≈ 5 /m, 5 octaves, lacunarity 1.9, gain .5) whose amplitude a broad ~.9 m noise modulates, so calm and choppy patches alternate
// after Infinigen (Princeton, BSD-3)
const ripple = normTex(
 512,
 (n, u, v) => {
  let f = 0;
  for (let o = 0, a = 0.5, s = 13; o < 5; o++, a *= 0.5, s *= 1.9) f += n(s, s) * a;
  return (n(5, 20) * 0.6 + n(11, 44) * 0.25 + n(40, 80) * 0.15) * 0.6 + f * (0.25 + 0.75 * sstep(-0.4, 0.6, n(3, 3, 1.3))) * 0.5;
 },
 0.8
);
ripple.repeat.set(40, 40);
// body colour over the disc uv: silty brown-grey shallows at the rim, near-black blue-green deep water in the middle (multiplied by the mirror-driven base colour)
const lakeCol = (() => {
 const N = 256,
  n = createNoise2D(mul(57)),
  c = Object.assign(document.createElement('canvas'), { width: N, height: N }),
  x = c.getContext('2d'),
  d = x.createImageData(N, N);
 for (let j = 0; j < N; j++)
  for (let i = 0; i < N; i++) {
   const u = (i / N) * 2 - 1,
    v = (j / N) * 2 - 1,
    t = sstep(0.3, 0.8, Math.hypot(u, v) + n(u * 4, v * 4) * 0.05);
   d.data.set([38 + 110 * t, 58 + 86 * t, 56 + 66 * t, 255], (j * N + i) * 4);
  }
 x.putImageData(d, 0, 0);
 const t = new THREE.CanvasTexture(c);
 t.colorSpace = THREE.SRGBColorSpace;
 return t;
})();
// roughness over the disc uv (shore at radius .82): mostly dead calm (.06) with a few wind-ruffled cat's-paw patches and streaks, fading to calm in the sheltered rim
// so tree reflections stay crisp at the waterline and only soften with distance (the tracer's own spread), not smeared from the bank down
const wind = (() => {
 const n = createNoise2D(mul(91)),
  N = 512,
  c = Object.assign(document.createElement('canvas'), { width: N, height: N }),
  x = c.getContext('2d'),
  d = x.createImageData(N, N);
 for (let j = 0; j < N; j++)
  for (let i = 0; i < N; i++) {
   const u = (i / N) * 2 - 1,
    v = (j / N) * 2 - 1,
    rr = Math.hypot(u, v) * 1.22,
    w = n(u * 1.6, v * 1.6) * 0.55 + n(u * 5 + 9, v * 5) * 0.3 + n(u * 9, v * 30 + 3) * 0.15,
    k = (255 * (0.06 + 0.94 * sstep(0.2, 0.7, w) * sstep(0.97, 0.55 + 0.2 * n(u * 3 + 40, v * 3), rr))) | 0;
   d.data.set([k, k, k, 255], (j * N + i) * 4);
  }
 x.putImageData(d, 0, 0);
 return new THREE.CanvasTexture(c);
})();
const waterMat = new THREE.MeshPhysicalMaterial({
 roughness: 0.02,
 ior: 1.33,
 metalness: 0,
 map: lakeCol,
 normalMap: ripple,
 roughnessMap: wind,
 side: THREE.DoubleSide,
 userData: { c: 0.144 }
});
// render only (raster keeps the opaque lakeCol look): white transmissive surface, colour only from volume absorption (dark teal-brown, 5 m), so the silt bed shows in the
// shallows and depth goes dark. DoubleSide: the tracer must see the plane from below to leave the volume. after Infinigen (Princeton, BSD-3)
waterMat.attenuationColor.setHSL(0.47, 0.45, 0.28); // 5 m: dark peaty water, the bed fades within a metre or two
// the tracer samples the ripple map unfiltered (no mips), so far off the full-strength ripples tilt grazing reflections by degrees: tree crowns smeared into blobs while trunks stayed sharp. Traced: ripples at 1.5%, roughness 10% (grazing GGX lobes stretch vertically too): even 6% jittered reflected rays ~25 cm at 100 m, dissolving twig crowns into haze
const waterPT = on => {
 const w = waterMat,
  t = on ? 1 : 0;
 Object.assign(w, { map: on ? null : lakeCol, thickness: t, attenuationDistance: on ? 5 : Infinity });
 w.color.setScalar(on ? 1 : w.userData.c);
 w.normalScale.setScalar((w.userData.ns ?? 0.02) * (on ? 0.015 : 1));
 w.roughness = (w.userData.r ?? 0.02) * (on ? 0.1 : 1);
 if (w.transmission !== t) {
  w.transmission = t;
  w.needsUpdate = true;
 }
};
const bedMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9 }),
 TMAT = [snowMat, bedMat]; // lake bed (no snow glints under water)
const terrain = new THREE.Mesh(new THREE.BufferGeometry(), TMAT),
 water = new THREE.Mesh(new THREE.BufferGeometry(), waterMat);
terrain.receiveShadow = water.receiveShadow = true;
scene.add(terrain, water);
// far hills: 5 low rolling ridge layers .52-2.5 km out (the terrain stops at ±450 m: a ruler-straight horizon in thin fog), crests ~3-70 m (.3-1.5° up: never dominates).
// Each a rounded slope (6 rows) under soft patchy forest: mid-grey (~.15), smooth colour fades between rows (no hard edges or crest outline), open snow clearings, a low
// irregular canopy fuzz on forested crests (noise, not a comb). ~26k verts / 42k tris, one matte material; the fog fades it by distance
const farHills = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1, side: THREE.DoubleSide }));
scene.add(farHills);
const buildFar = seed => {
 const n = createNoise2D(mul(seed * 13 + 5)),
  RR = [520, 780, 1150, 1700, 2500],
  KK = [1280, 1024, 768, 640, 512],
  SS = [0, 0.3, 0.55, 0.75, 0.9, 1],
  M = SS.length,
  P = [],
  C = [],
  I = [];
 RR.forEach((R, j) => {
  const t = j / 4,
   K = KK[j],
   b0 = P.length / 3,
   R0 = j ? RR[j - 1] + 20 : 460;
  for (let k = 0; k <= K; k++) {
   const a = (k / K) * 6.2832,
    ca = Math.cos(a),
    sa = Math.sin(a),
    hl = (u, f) => n(ca * f + u + j * 7, sa * f - u - j * 3);
   const c = R * (0.012 + 0.012 * t) * (0.45 + 0.7 * sstep(-0.7, 0.9, 0.75 * hl(3, 2.5 + j * 0.5) + 0.25 * hl(7, 8))) + R * 0.002 * hl(9, 30),
    Rb = Math.max(R0, R - 60 - 3 * c);
   for (const s of SS) {
    const cv = (f, g, u) => n(ca * f + s * g + u, sa * f + s * g * 0.7 - u - j * 5),
     cov = sstep(-0.15, 0.2, 0.65 * cv(6 + j, 1.5, 11) + 0.35 * cv(25, 4, 5) + 0.3 - 0.15 * s);
    const y = -12 + (c + 12) * (1 - (1 - s) ** 2) + cov * s ** 4 * (3 + 2 * hl(19, K / 10)) * (1 - 0.4 * t),
     rr = Rb + (R - Rb) * s,
     g = (0.85 + 0.3 * cv(K / 14, 5, 23)) * (1 + 0.5 * t),
     m = cov * 0.92; // g: canopy speckle, a touch lighter far off
    P.push(ca * rr, y, sa * rr);
    C.push(0.87 + (0.15 * g - 0.87) * m, 0.9 + (0.17 * g - 0.9) * m, 0.93 + (0.16 * g - 0.93) * m);
   }
  }
  for (let k = 0; k < K; k++)
   for (let i = 0; i < M - 1; i++) {
    const p = b0 + k * M + i,
     q = p + M;
    I.push(p, q, p + 1, p + 1, q, q + 1);
   }
 });
 const g = new THREE.BufferGeometry();
 g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
 g.setAttribute('color', new THREE.Float32BufferAttribute(C, 3));
 g.setIndex(I);
 g.computeVertexNormals();
 farHills.geometry.dispose();
 farHills.geometry = g;
};
// elevation map (editor only): height tint + contour lines from the live grid, so sculpted hills read at a glance
const EV = { on: false, step: 0, cur: 0 },
 evC = Object.assign(document.createElement('canvas'), { width: 1024, height: 1024 }),
 evTex = new THREE.CanvasTexture(evC);
evTex.colorSpace = THREE.SRGBColorSpace;
evTex.anisotropy = 8;
const evMat = new THREE.MeshStandardMaterial({ map: evTex, roughness: 1 });
let evT = 0;
const RAMP = [
 [0, [40, 92, 128]],
 [0.2, [64, 128, 84]],
 [0.45, [176, 172, 92]],
 [0.7, [150, 104, 70]],
 [1, [248, 248, 248]]
];
function drawElev() {
 const A = terrain.geometry.attributes.position?.array,
  n = 1024,
  s = 300 / (n - 1),
  Hs = new Float32Array(n * n);
 if (!A) return;
 for (let j = 0; j < n; j++) {
  const gz = j * s,
   k = Math.min(299, gz | 0),
   fz = gz - k;
  for (let i = 0; i < n; i++) {
   const gx = i * s,
    c = Math.min(299, gx | 0),
    fx = gx - c,
    a = (k * 301 + c) * 3 + 1;
   Hs[j * n + i] = (A[a] * (1 - fx) + A[a + 3] * fx) * (1 - fz) + (A[a + 903] * (1 - fx) + A[a + 906] * fx) * fz;
  }
 }
 let lo = 1e9,
  hi = -1e9;
 for (const h of Hs) {
  lo = Math.min(lo, h);
  hi = Math.max(hi, h);
 }
 const st = (EV.cur = EV.step || [0.25, 0.5, 1, 2, 5, 10, 20, 50].find(v => (hi - lo) / v <= 30) || 100),
  x = evC.getContext('2d'),
  im = x.createImageData(n, n),
  d = im.data;
 for (let q = 0; q < n * n; q++) {
  const h = Hs[q],
   t = (h - lo) / (hi - lo || 1),
   j = RAMP.findIndex(e => e[0] >= t),
   [t1, c1] = RAMP[Math.max(1, j)],
   [t0, c0] = RAMP[Math.max(1, j) - 1],
   f = (t - t0) / (t1 - t0);
  // anti-aliased contour: distance to the nearest line in pixels = height gap / slope per pixel
  const i = q % n,
   gx = Hs[q + (i < n - 1 ? 1 : 0)] - Hs[q - (i > 0 ? 1 : 0)],
   gz = Hs[Math.min(q + n, n * n - 1)] - Hs[Math.max(q - n, 0)],
   fr = h / st,
   k = Math.round(fr),
   mj = k % 5 === 0;
  const w = Math.max(0, Math.min(1, (mj ? 1.6 : 1.1) - (Math.abs(fr - k) * st) / (Math.hypot(gx, gz) / 2 + 1e-4))),
   m = 1 - w * (mj ? 0.75 : 0.45);
  for (let ch = 0; ch < 3; ch++) d[q * 4 + ch] = (c0[ch] + (c1[ch] - c0[ch]) * f) * m;
  d[q * 4 + 3] = 255;
 }
 x.putImageData(im, 0, 0);
 evTex.needsUpdate = true;
}
function evApply() {
 terrain.material = EV.on && mode !== 'render' ? evMat : TMAT;
 if (EV.on) drawElev();
}
const shore = new THREE.Group();
scene.add(shore);
// sculpted offsets on the 301×301 terrain grid (3 m cells), saved as base64 Int16 centimetres in S.terrain.sculpt
const N1 = 301;
let SC = new Float32Array(N1 * N1),
 scKey = '';
const scAt = (x, z) => {
 const gx = (x + 450) / 3,
  gz = (z + 450) / 3,
  i = Math.floor(gx),
  k = Math.floor(gz);
 if (i < 0 || k < 0 || i >= 300 || k >= 300) return 0;
 const fx = gx - i,
  fz = gz - k,
  a = k * N1 + i;
 return (SC[a] * (1 - fx) + SC[a + 1] * fx) * (1 - fz) + (SC[a + N1] * (1 - fx) + SC[a + N1 + 1] * fx) * fz;
};
function scEnc() {
 const q = Int16Array.from(SC, v => Math.round(v * 100));
 if (q.every(v => !v)) return '';
 const b = new Uint8Array(q.buffer);
 let t = '';
 for (let i = 0; i < b.length; i += 8192) t += String.fromCharCode(...b.subarray(i, i + 8192));
 return btoa(t);
}
function scDec(t) {
 SC = new Float32Array(N1 * N1);
 if (!t) return;
 const q = new Int16Array(Uint8Array.from(atob(t), c => c.charCodeAt(0)).buffer);
 q.forEach((v, i) => (SC[i] = v / 100));
}
const lakeLo = a => sstep(0.2, 0.8, -noise(Math.cos(a) * 3 + 7, Math.sin(a) * 3 + 3)); // low spots of the lake bank by angle (H and buildShore share it)
// spit: a low point (top ~70 cm above the water at the root, ~5 m wide, slight bend) from the far bank toward the default camera, crossing the water diagonally, its tip sinking into a shoal.
// Root / tip in lakeR units from the lake centre; spit() -> [distance from its axis (lakeR units), t along it]
const SPS = [Math.cos(-1.91) * 1.06, Math.sin(-1.91) * 1.06],
 SPT = [Math.cos(-1.7) * 0.48, Math.sin(-1.7) * 0.48],
 SPL = Math.hypot(SPT[0] - SPS[0], SPT[1] - SPS[1]),
 SPU = [(SPT[0] - SPS[0]) / SPL, (SPT[1] - SPS[1]) / SPL];
const spit = (px, pz) => {
 const qx = px - SPS[0],
  qz = pz - SPS[1],
  t = (qx * SPU[0] + qz * SPU[1]) / SPL,
  e = qx * SPU[1] - qz * SPU[0] - 0.05 * Math.sin(Math.PI * Math.min(1, Math.max(0, t)));
 return [Math.hypot(e, (t < 0 ? -t : t > 1 ? t - 1 : 0) * SPL), t];
};
function H(x, z) {
 const T = S.terrain,
  k = T.scale;
 let h =
  (noise(x * k, z * k) * 0.7 + noise(x * k * 2.7 + 9, z * k * 2.7) * 0.3) * T.hills +
  noise(x / 14 + 41, z / 14 - 9) * 0.06 +
  (HF ? noise(x / 7 + 3, z / 7 - 5) * 0.06 + noise(x / 3 - 11, z / 3 + 7) * 0.03 + noise(x / 1.2 + 23, z / 1.2) * 0.01 : 0); // + small relief (14 m; 7 / 3 / 1.2 m only where the mesh can hold it (HF: lake-bank skirt), on the 3 m grid they only zig-zag the facets into hard creases)
 h += GT.dh(x, z); /* eroded gullies and fans, see gen/terrain.js */
 if (T.lake) {
  // d: distance over a noisy (±6%) shore radius. Profile: drop-off to -2.5, shallow shelf at -1 (water -.8), rise to a snow bank whose steepness (st) and rim height (bh) wander with angle; low spots (lo) rise late and gently so the water reaches up
  const dx = x - T.lakeX,
   dz = z - T.lakeZ,
   a = Math.atan2(dz, dx),
   ca = Math.cos(a),
   sa = Math.sin(a),
   d =
    Math.hypot(dx, dz) /
    (T.lakeR *
     (1 +
      0.045 * noise(ca * 1.5 + 50, sa * 1.5 + 50) +
      0.015 * noise(ca * 5 + 80, sa * 5 - 30) +
      0.035 * noise(ca * 4 + 31, sa * 4 - 61) +
      0.015 * noise(ca * 7 - 5, sa * 7 + 41))); // + headlands / coves ~10-20 m apart
  const lo = lakeLo(a),
   st = (0.05 + 0.17 * sstep(-0.5, 0.6, noise(ca * 2.2 + 20, sa * 2.2 - 40) * 0.7 + noise(ca * 6 + 3, sa * 6 - 22) * 0.3)) * (1 + 1.2 * lo),
   b0 = 0.97 + 0.03 * lo,
   bh = (0.15 + 0.55 * sstep(-0.6, 0.6, noise(ca * 6 - 9, sa * 6 + 17) * 0.65 + noise(ca * 13 + 4, sa * 13 - 8) * 0.35)) * (1 - 0.8 * lo),
   rs = 1.1 + 0.7 * sstep(-0.4, 0.5, noise(ca * 3.3 + 71, sa * 3.3 - 12)); // steep low cliffs to gentle slopes, rim height and bank rise wander
  let lp = -1 + (rs - 0.5 * lo) * sstep(b0, b0 + st, d) - 1.5 * (1 - sstep(0.52, 0.78, d)) + bh * Math.exp(-(((d - b0 - st - 0.04) / 0.1) ** 2));
  {
   const [e, t] = spit(dx / T.lakeR, dz / T.lakeR),
    tc = Math.min(1, Math.max(0, t));
   lp = Math.max(lp, -2.5 + (2.4 - 0.9 * tc + 0.15 * noise(x / 6 + 17, z / 6)) * Math.exp(-(((e * T.lakeR) / (4.5 * (1 - 0.45 * tc))) ** 2.5)));
  }
  h += (Math.max(h, 0.4) - h) * (1 - sstep(1.4, 1.9, d));
  h = lp + (h - lp) * sstep(1.1, 1.6, d);
 }
 if (T.drifts) {
  const wa = 0.52 + noise(x / 160 + 5, z / 160 - 3) * 0.2,
   a = x * Math.cos(wa) + z * Math.sin(wa),
   b = z * Math.cos(wa) - x * Math.sin(wa);
  h +=
   T.drifts *
   0.5 *
   Math.max(0, 1.1 - Math.hypot(noise(a / 25 + 71, b / 80), 0.1)) ** 2 *
   sstep(-0.3, 0.5, noise(x / 90 + 31, z / 90)) *
   (T.lake ? sstep(T.lakeR * 1.1, T.lakeR * 1.6, Math.hypot(x - T.lakeX, z - T.lakeZ)) : 1);
 } // drift axis wanders ±11° cross-wind
 return lkH(x, z, GT.cut(x, z, h + scAt(x, z)));
}
// terrain vertex tint: faint wind-packed greyer slabs, breaks the texture repeat (trail patches copy it so their edge doesn't show)
// + snowfall: snow slides off slopes past ~31° (thins to an earth/rock-grey tint, faded 25-40°) and fills hollows (a touch cleaner); under the lake a dark silt bed. after Infinigen (Princeton, BSD-3)
const tCol = (x, z, h0) => {
 const h = h0 ?? Ht(x, z),
  a = Ht(x + 3, z),
  b = Ht(x - 3, z),
  d = Ht(x, z + 3),
  e = Ht(x, z - 3),
  sl = sstep(0.466, 0.839, Math.hypot(a - b, d - e) / 6) * (0.35 + 0.4 * sstep(-0.4, 0.4, noise(x / 6 + 61, z / 6 - 3))),
  c =
   1.015 +
   0.012 * noise(x / 13.7 + 5, z / 13.7 - 2) -
   0.035 * sstep(0.1, 0.8, noise(x / 55 + 91, z / 55 - 37)) -
   0.03 * sstep(0.2, 0.7, noise(x / 9 + 13, z / 9 - 7)) -
   0.0175 * sstep(0.3, 0.8, noise(x / 3.5 + 40, z / 3.5)) +
   0.02 * sstep(0.03, 0.25, (a + b + d + e) / 4 - h);
 const w = S.terrain.lake ? sstep(-0.8, -0.95, h) : 0,
  k = (c0, r, s) => (c0 + (r - c0) * sl) * (1 - w) + s * w;
 const pa = noise(x / 7 + 3, z / 7 - 11) + noise(x / 2.5 - 9, z / 2.5 + 2) * 0.3,
  ro = sstep(0.1, 0.35, pa),
  ea = sstep(-0.1, -0.35, pa),
  P = [0, 1, 2].map(i => [0.29, 0.24, 0.19][i] * ea + [0.46, 0.46, 0.47][i] * ro + [0.3, 0.23, 0.24][i] * (1 - ro - ea));
 return [k(c, P[0], 0.08), k(c, P[1], 0.072), k(c * 1.01, P[2], 0.06)];
}; // bare steep ground in patches: earth, rock, heather
function buildTerrain() {
 snowLook();
 BANK = SINK = null;
 const T = S.terrain;
 noise = createNoise2D(mul(T.seed * 7919));
 if (T.sculpt !== scKey) {
  scDec(T.sculpt);
  scKey = T.sculpt;
 }
 GT.prep(T, noise, H);
 const g = new THREE.PlaneGeometry(900, 900, 300, 300).rotateX(-Math.PI / 2),
  p = g.attributes.position;
 for (let i = 0; i < p.count; i++) p.setY(i, H(p.getX(i), p.getZ(i)));
 buildFar(T.seed);
 g.userData.base = Float32Array.from(p.array);
 terrain.geometry.dispose();
 terrain.geometry = g; // tCol reads the new grid through Ht
 g.setAttribute('color', new THREE.Float32BufferAttribute(Array.from({ length: p.count }, (_, i) => tCol(p.getX(i), p.getZ(i))).flat(), 3));
 {
  const ix = g.index.array,
   A = [],
   B = [];
  for (let t = 0; t < ix.length; t += 3) (Math.max(p.getY(ix[t]), p.getY(ix[t + 1]), p.getY(ix[t + 2])) < -0.8 ? B : A).push(ix[t], ix[t + 1], ix[t + 2]);
  g.setIndex(A.concat(B));
  g.addGroup(0, A.length, 0);
  g.addGroup(A.length, B.length, 1);
 } // fully drowned triangles -> silt bed material
 carve();
 water.visible = T.lake;
 water.geometry.dispose();
 water.geometry = new THREE.CircleGeometry(T.lakeR * 1.22, 128).rotateX(-Math.PI / 2);
 water.position.set(T.lakeX, -0.8, T.lakeZ);
 waterMat.userData.c = 0.06 + (1 - T.mirror) * 0.12;
 if (!waterMat.transmission) waterMat.color.setScalar(waterMat.userData.c);
 waterMat.userData.r = 0.004 + (1 - T.mirror) ** 1.5 * 0.3;
 waterMat.userData.ns = T.ripples * 0.2 * (1.2 - 0.8 * T.mirror) ** 2;
 waterPT(!!waterMat.transmission); // mirror .7: calm .003, wind patches ≤ .053; ripple normal .02 (traced: see waterPT)
 clear(shore);
 if (T.lake) buildShore(T);
 if (T.stream) GT.build({ THREE, group: shore, Hg, tCol, snow: skirtMat(), base: terrain.geometry.userData.base, carve });
 objs.children.forEach(o => {
  ground(o);
  build(o);
 });
 if (S.fog) applyFog();
}

// terrain height exactly as rendered, so patches sit flush on it: the fine lake-bank skirt where it covers (BANK), else the 3 m triangle grid (Hg)
var BANK = null,
 SINK = null,
 HF = false;
function Ht(x, z) {
 return BANK?.(x, z) ?? GT.ht(x, z, Hg) ?? Hg(x, z);
}
function Hg(x, z) {
 const gx = (x + 450) / 3,
  gz = (z + 450) / 3,
  ix = Math.floor(gx),
  iz = Math.floor(gz),
  fx = gx - ix,
  fz = gz - iz,
  b = terrain.geometry.userData.base,
  h = (i, k) => b?.[(k * 301 + i) * 3 + 1] ?? H(-450 + i * 3, -450 + k * 3);
 return fx + fz <= 1
  ? h(ix, iz) + (h(ix + 1, iz) - h(ix, iz)) * fx + (h(ix, iz + 1) - h(ix, iz)) * fz
  : h(ix + 1, iz + 1) + (h(ix, iz + 1) - h(ix + 1, iz + 1)) * (1 - fx) + (h(ix + 1, iz) - h(ix + 1, iz + 1)) * (1 - fz);
}
// sink terrain vertices under each footprint patch; only vertices a full cell inside the patch, so every moved triangle stays covered
function carve() {
 const g = terrain.geometry,
  p = g.attributes.position,
  b = g.userData.base;
 if (!b) return;
 p.array.set(b);
 const v = new THREE.Vector3();
 SINK?.forEach(i => p.setY(i, b[i * 3 + 1] - 1.5));
 GT.snk?.forEach(i => p.setY(i, b[i * 3 + 1] - 3)); // under the fine lake-bank skirt / stream ribbon
 for (const o of objs.children)
  for (const r of o.userData.rects ?? []) {
   const inv = o.matrixWorld.clone().invert();
   for (let i = 0; i < p.count; i++) {
    const x = b[i * 3],
     z = b[i * 3 + 2];
    if (Math.abs(x - o.position.x) > r.R || Math.abs(z - o.position.z) > r.R) continue;
    v.set(x, 0, z).applyMatrix4(inv);
    if (v.x > r.x0 + 4.3 && v.x < r.x1 - 4.3 && v.z > r.z0 + 4.3 && v.z < r.z1 - 4.3) p.setY(i, b[i * 3 + 1] - 0.4);
   }
  }
 // planar world-XZ UVs (matches tree wells / bough snow); per-row arc-length UVs sheared and left a seam cross through the centre lines
 const uv = g.attributes.uv;
 for (let i = 0; i < p.count; i++) uv.setXY(i, 0.5 + b[i * 3] / 900, 0.5 - b[i * 3 + 2] / 900);
 lifeQ();
 uv.needsUpdate = true;
 p.needsUpdate = true;
 g.computeVertexNormals();
 g.computeBoundingSphere();
 g.boundsTree = null;
 warmBVH();
 if (EV.on) drawElev();
}

// conifer (spruce/fir habit, after infinigen's pine config): straight high-momentum leader ending in a bare spike, whorls of 4-6 near-horizontal
// limbs every 35-60 cm, limb length shrinking ~linearly to the top (cone), limbs sag then turn up at the tip; flat 2nd-order shoots alternate
// left/right in the horizontal plane and carry the needle cards, so foliage forms flat shelves with gaps between whorls instead of round puffs.
// lf per card vertex = [depth in the crown 0 core..1 outer, tip 0..1, random]; lumps = snow rest points on the shelves [x, y, z, width, yaw]
// spruce shoot sprite for the conifer cards: twig up the middle (v = base..tip), dense needles angled ~50 deg forward on both sides plus
// foreshortened ones over the twig; thick enough that alpha coverage survives the mip chain (thin needles vanish under alphaTest far off)
const snowTw = (x, n, r, k = 1) => {
 const tw = needleTex().userData.tw;
 for (let i = 0; i < n; i++) {
  const [x0, y0, x1, y1] = tw[(r() * tw.length) | 0],
   t = r(),
   an = Math.atan2(y1 - y0, x1 - x0),
   px = x0 + (x1 - x0) * t,
   py = y0 + (y1 - y0) * t;
  for (let q = 0, m = (2 + r() * 4) | 0; q < m; q++) {
   const R = (1.5 + r() ** 2 * 4.5) * k,
    d = (r() - 0.5) * 14 * k,
    cx = px + Math.cos(an) * d + (r() - 0.5) * 3,
    cy = py + Math.sin(an) * d - R * 0.4 + (r() - 0.5) * 3,
    e = 0.45 + r() * 0.3;
   x.fillStyle = '#b9c4d2';
   x.beginPath();
   x.ellipse(cx, cy + R * 0.35, R * 1.6, R * e, an, 0, 6.283);
   x.fill();
   x.fillStyle = '#f5f7fa';
   x.beginPath();
   x.ellipse(cx, cy, R * 1.45, R * e * 0.85, an, 0, 6.283);
   x.fill();
  }
 }
};
const SNT = new Map();
const snowNeedleTex = col =>
 SNT.get(col) ??
 SNT.set(
  col,
  (() => {
   // far: snow caught among the needles of exposed sprays
   const n = needleTex().userData.cv,
    c = Object.assign(document.createElement('canvas'), { width: n.width, height: n.height }),
    x = c.getContext('2d');
   x.drawImage(n, 0, 0);
   x.globalCompositeOperation = 'multiply';
   x.fillStyle = new THREE.Color(col).multiplyScalar(1.25).getStyle();
   x.fillRect(0, 0, c.width, c.height);
   x.globalCompositeOperation = 'destination-in';
   x.drawImage(n, 0, 0);
   x.globalCompositeOperation = 'source-over';
   snowTw(x, 560, mul(707), needleTex().userData.k);
   return coverTex(c, 0.2, 4);
  })()
 ).get(col);
let SCT;
const snowCardTex = () =>
 (SCT ??= (() => {
  const n = needleTex().userData.cv,
   c = Object.assign(document.createElement('canvas'), { width: n.width, height: n.height });
  snowTw(c.getContext('2d'), 880, mul(808), 1.3 * needleTex().userData.k);
  return coverTex(c, 0.5, 4);
 })()); // near: real clumps sitting on the sprays
// scanned Poly Haven (CC0) material set n (diff / nor_gl / arm, 1k): arm R = ao, G = roughness; vertex colour only tints it. rock_08 on the rocks' per-face projected uv (2.2 tiles per rock unit);
// rough_wood (0.5 m tile, grain along v) on the hut's logs and the feeder post, wood_planks_grey (1.5 m, 5 planks, grain along v) on boards and roofs
const SMT = {};
const scanMat = (n, ns = 1) =>
 (SMT[n] ??= (() => {
  const L = (ch, srgb) => {
   const t = new THREE.TextureLoader().load(`${AS}textures/${n}_${ch}_1k.jpg`);
   t.wrapS = t.wrapT = THREE.RepeatWrapping;
   t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
   t.anisotropy = 8;
   return t;
  };
  const a = L('arm');
  return { map: L('diff', 1), normalMap: L('nor_gl'), normalScale: new THREE.Vector2(ns, ns), aoMap: a, roughnessMap: a, roughness: 1 };
 })());
const rockMat = () => scanMat('rock_08', 1.5);
const snowTwig = (url, tw) => {
 const t = new THREE.CanvasTexture(Object.assign(document.createElement('canvas'), { width: 1, height: 1 }));
 t.colorSpace = THREE.SRGBColorSpace;
 t.anisotropy = 8;
 new THREE.ImageLoader().load(url, im => {
  const w = im.width >> 1,
   h = im.height >> 1,
   c = Object.assign(document.createElement('canvas'), { width: w, height: h }),
   x = c.getContext('2d');
  x.drawImage(im, 0, 0, w, h);
  const D = x.getImageData(0, 0, w, h),
   d = D.data,
   A = new Uint8Array(w * h).map((_, i) => d[i * 4 + 3]),
   op = (X, Y) => X >= 0 && Y >= 0 && X < w && Y < h && A[(Y | 0) * w + (X | 0)] > 127,
   rs = mul(919);
  for (const c of tw?.c ?? []) {
   // each spray's rim goes on its +e side (the card turns that side to the sky), not image-up (= toward the twig tip); amount and gaps vary per spray
   const ax = c[6] - c[4],
    ay = (c[7] - c[5]) * tw.h,
    al = Math.hypot(ax, ay) || 1,
    gx = ay / al / w,
    gy = (-tw.h * ax) / al / h,
    gl = Math.hypot(gx, gy) || 1,
    ux = gx / gl,
    uy = gy / gl,
    th = 1 + rs() * 2.5,
    cov = 0.2 + rs() * 0.9,
    ph = rs() * 9;
   for (let Y = (c[1] * h) | 0, Y1 = Math.min(h, ((c[1] + c[3]) * h) | 0); Y < Y1; Y++)
    for (let X = (c[0] * w) | 0, X1 = Math.min(w, ((c[0] + c[2]) * w) | 0); X < X1; X++) {
     if (Math.sin(X * 0.021 + Math.sin(Y * 0.017) * 3 + ph) + Math.sin(Y * 0.029 + Math.sin(X * 0.013) * 2) < 1 - cov * 1.6) continue; // wind-cleared gaps
     const i = Y * w + X,
      me = A[i] > 127,
      top = me && (!op(X + ux * th, Y + uy * th) || !op(X + ux * th * 2, Y + uy * th * 2)),
      cap = !me && op(X - ux * th * 0.8, Y - uy * th * 0.8);
     if (top || cap) {
      const v = 192 + ((i * 7919) % 19);
      d.set([v, v + 5, v + 11, 255], i * 4);
     }
    }
  }
  x.putImageData(D, 0, 0);
  t.image = c;
  t.needsUpdate = true;
  dirty('scene');
 });
 return t;
};
let TSNOW, DLM;
const TWT = {},
 twigTex = (sp, sn) =>
  TWIG[sp] &&
  (TWT[(TWIG[sp].f ?? sp) + (sn ? '+' : '')] ??= (() => {
   const n = TWIG[sp].f ?? sp.toLowerCase(),
    L = (f, srgb) => {
     if (sn && f === '2k') return snowTwig(`${AS}textures/${n}_twigs_2k.webp`, TWIG[sp]);
     const t = new THREE.TextureLoader().load(`${AS}textures/${n}_twigs_${f}.${f === '2k' ? 'webp' : 'jpg'}`);
     t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
     t.anisotropy = 8;
     return t;
    };
   return new THREE.MeshStandardMaterial({
    vertexColors: true,
    map: L('2k', 1),
    normalMap: L('nor_gl_2k'),
    alphaTest: 0.5,
    side: THREE.DoubleSide,
    roughness: 0.9
   });
  })());
boot('Loading textures…');
await Promise.all(
 Object.keys(SCANA).map(async sp => {
  try {
   const im = await new THREE.ImageLoader().loadAsync(`${AS}textures/${SCAN[sp]}_arm_1k.jpg`),
    w = 128,
    h = 256,
    c = Object.assign(document.createElement('canvas'), { width: w, height: h }),
    x = c.getContext('2d');
   x.drawImage(im, 0, 0, w, h);
   const d = x.getImageData(0, 0, w, h).data,
    ry = RY[sp] ?? 0.7;
   HGT[sp] = (u, v) => d[(((h - 1 - ((((v * ry) % 1) + 1) % 1) * h) | 0) * w + (((((u % 1) + 1) % 1) * w) | 0)) * 4 + 2] / 255;
  } catch (e) {
   console.warn('bark height', sp, e);
  }
 })
);
const BARK = {},
 barkTex = sp =>
  (BARK[sp] ??=
   sp === 'Aspen' || sp === 'Birch'
    ? whiteBark()
    : (() => {
       const [f, k, s, tint] = {
        Oak: [(n, u, v) => sstep(0.05, 0.4, Math.abs(n(8, 1.5))) * (0.7 + 0.3 * sstep(0.1, 0.4, Math.abs(n(4, 9)))) + 0.1 * n(40, 15), 7, 1.6, [1, 0.97, 0.93]],
        Aspen: [(n, u, v) => 0.55 + 0.12 * n(3, 2) + 0.06 * n(16, 6) - 0.55 * sstep(0.55, 0.8, n(5, 70)), 3, 0.7, [1, 1, 0.98]],
        Beech: [(n, u, v) => 0.58 + 0.1 * n(3, 2) + 0.05 * n(18, 7) - 0.2 * sstep(0.6, 0.8, n(4, 30)), 2, 0.5, [1, 1, 1.03]],
        Hornbeam: [(n, u, v) => 0.5 + 0.18 * n(12, 1.2) + 0.06 * n(36, 9), 3, 0.7, [1, 1, 1.02]],
        Pine: [(n, u, v) => 0.15 + 0.7 * sstep(0.15, 0.35, Math.abs(n(5, 2))) * sstep(0.1, 0.3, Math.abs(n(3, 6))) + 0.15 * n(40, 20), 6, 1.5, [1, 0.88, 0.8]]
       }[sp] ?? [(n, u, v) => 0.6 * (1 - Math.abs(n(9, 2))) ** 2 + 0.25 * Math.abs(n(22, 7)) + 0.15 * n(60, 18), 7, 1.5, [1, 1, 0.97]];
       // after Infinigen (Princeton, BSD-3) shader_bark: dark ramp (~.02 -> .22 linear, i.e. ~1:11) and a very sharp .627 -> .63 ramp on fine 16-detail noise: near-black fissures, cut deep into the height
       const fz = { Beech: 0.3, Hornbeam: 0.45, Aspen: 0.5 }[sp] ?? 1,
        CR = new Float32Array(512 * 512);
       let qi = 0;
       const N = 512,
        nt = normTex(
         N,
         (n, u, v) => {
          let a = 0,
           w = 1,
           W = 0;
          for (let o = 0; o < 4; o++, w *= 0.62) ((a += n(20 << o, 4 << o) * w), (W += w));
          const cr = (CR[qi++] = sstep(0.627, 0.63, 0.5 + (0.9 * a) / W) * fz);
          return f(n, u, v) - 0.55 * cr;
         },
         k * 1.15
        ),
        h = nt.userData.h,
        c = Object.assign(document.createElement('canvas'), { width: N, height: N }),
        x = c.getContext('2d'),
        id = x.createImageData(N, N);
       for (let q = 0; q < N * N; q++) {
        const hq = Math.min(1, Math.max(0, h[q] + 0.55 * CR[q])),
         m = (0.1 + 0.95 * hq ** 1.2) * (1 - 0.88 * CR[q]);
        id.data.set([...tint.map((t, d) => Math.min(255, m * (d ? t ** (1 - 0.6 * hq) * (1 - [0, 0.12, 0.3][d] * (1 - hq)) : 1) * 255) | 0), 255], q * 4);
       } // darker values run warmer/browner, as the ramp
       x.putImageData(id, 0, 0);
       const t = new THREE.CanvasTexture(c);
       t.wrapS = t.wrapT = THREE.RepeatWrapping;
       t.colorSpace = THREE.NoColorSpace;
       nt.repeat.set(2, 1.5);
       t.repeat.set(2, 1.5);
       return { n: nt, c: t, s }; // linear: a plain multiplier on the bark colour
      })());
// ---------- distance LOD ----------
// geometry simplified with meshoptimizer (cached per geometry+ratio); each instanced geometry gets 3 InstancedMeshes (full/30%/8%) and applyLOD rebuckets its instance matrices by camera distance
await MeshoptSimplifier.ready;
function lodRec(L, cp) {
 // R: the trace keeps full geometry, but twig cards past ~40 m (L.tb) go on a prefiltered-alpha twin (blurMat). V: editor raster may drop whole trees to voxel stand-ins (level 3) far out
 const fc = S.cam.focal / 35,
  f = fc * (L.k ?? 1),
  R = L.k && mode === 'render',
  V = cp && L.vox && mode === 'edit' && !live() && !VP.R && active !== tcam,
  D = [(25 * f) ** 2, (80 * f) ** 2, V ? (160 * f) ** 2 : Infinity],
  B = [[], [], [], []];
 L.par.updateWorldMatrix(true, false);
 const F = cp && lodF,
  bs = F && (L.geo.boundingSphere ?? (L.geo.computeBoundingSphere(), L.geo.boundingSphere)),
  sph = lodS,
  tb = R && cp && L.tb && blurMat(L.tb);
 let vg; // voxel geometry built on first need
 L.M.forEach((m, i) => {
  const d = cp && ((S.render.lod && !R) || tb) ? lodV.setFromMatrixPosition(m).applyMatrix4(L.par.matrixWorld).distanceToSquared(cp) : 0;
  if (R) return B[tb && d > (40 * fc) ** 2 ? 1 : 0].push(i);
  const l0 = d < D[0] ? 0 : d < D[1] ? 1 : d < D[2] ? 2 : 3,
   pl = (L.pl?.length === L.M.length ? L.pl : (L.pl = new Int8Array(L.M.length).fill(-1)))[i],
   l = pl < 0 || l0 === pl ? l0 : l0 > pl ? (d > D[pl] * 1.3 ? l0 : pl) : d < D[l0] * 0.77 ? l0 : pl;
  L.pl[i] = l;
  if (F && d > 625) {
   sph.center.copy(lodV);
   sph.radius = (bs.radius + bs.center.length()) * L.par.matrixWorld.getMaxScaleOnAxis() * m.getMaxScaleOnAxis();
   if (!F.intersectsSphere(sph)) return;
  }
  if ((l === 2 && L.thin && ((i * 2654435761) >>> 0) / 4294967296 >= 0.4) || (l > 2 && !(vg ??= (L.vox.call && L.vox()) || 0))) return;
  B[l].push(i);
 });
 L.ms.forEach((im, l) => {
  const b = B[l];
  if (l === 1 && L.tb) im.material = tb || (L.mats?.[1] ?? L.mat);
  im.geometry = b.length && l && !R ? (l > 2 ? vg : (L.G[l] ??= (L.lod ?? lodGeo)(L.geo, LODK[l], L.thin))) : L.geo;
  b.forEach((i, j) => {
   im.setMatrixAt(j, L.M[i]);
   L.C && im.setColorAt(j, L.C[i]);
  });
  im.instanceMatrix.needsUpdate = true;
  if (im.instanceColor) im.instanceColor.needsUpdate = true;
  im.count = b.length;
  im.visible = !!b.length;
  im.computeBoundingSphere();
 });
}
// o: k = distance scale, raster only (the trace gets level 0), C = instance colours, lod = simplifier, mats = per-level material override, tb = card material to prefilter for far trace instances,
// vox = voxel stand-in level 3 (a geometry getter, or true: this part just drops out there)
function lodInst(par, geo, mat, M, thin, o) {
 const ms = (o?.vox?.call ? [...LODK, 0] : LODK).map((_, l) => {
   const im = new THREE.InstancedMesh(geo, l > 2 ? VOXM : (o?.mats?.[l] ?? mat), M.length);
   im.castShadow = im.receiveShadow = true;
   par.add(im);
   return im;
  }),
  L = { ms, M, par, geo, mat, thin, G: [geo], ...o };
 ms[0].userData.lod = L;
 lodRec(L, null);
 lodKey = ''; // re-bucket from the view on the next frame: a new build otherwise stays all level 0 until the camera moves
}
let lodAt = 0,
 lodP = null,
 lodKey = '',
 lodQ = new THREE.Vector3(),
 lodF = null;
const lodS = new THREE.Sphere(),
 lodFr = new THREE.Frustum(),
 lodW = new THREE.PerspectiveCamera();
// editor raster view: instances off screen (a widened frustum, so turning doesn't show pop-in before the next re-bucket) and > 25 m away (near ones still cast shadows into view) are skipped. Never in the trace, the top view or split view
function applyLOD(cam) {
 const cp = cam.getWorldPosition(new THREE.Vector3());
 lodP = cp.clone();
 cam.getWorldDirection(lodQ);
 lodF =
  cam.isPerspectiveCamera && mode === 'edit' && !live() && !VP.R && cam === active
   ? (lodW.copy(cam),
     (lodW.fov = Math.min(150, cam.fov * 1.35 + 12)),
     (lodW.aspect = cam.aspect * 1.15),
     lodW.updateProjectionMatrix(),
     lodW.updateMatrixWorld(),
     lodFr.setFromProjectionMatrix(new THREE.Matrix4().multiplyMatrices(lodW.projectionMatrix, lodW.matrixWorldInverse)))
   : null;
 scene.traverse(o => o.userData.lod && lodRec(o.userData.lod, cp));
 warmBVH();
}
// editor: re-bucket from the viewing camera (top view uses the render camera) when it moved or turned, at most every 200 ms
function lodTick(t) {
 if (t - lodAt < 200) return;
 const c = active === tcam ? pcam : active,
  p = c.getWorldPosition(lodV);
 const k = active.id + '' + !!VP.R + mode + live();
 if (k === lodKey && lodP && p.distanceTo(lodP) < 2 && c.getWorldDirection(lodS.center).dot(lodQ) > 0.985) return;
 lodKey = k;
 lodAt = t;
 applyLOD(c);
}
// instance 8 variants of a prop at world points [x, z, scale], sunk slightly into the snow
function scatterInto(parent, type, color, snow, seed, pts) {
 const gr = type === 'dry grass',
  V = gr ? 24 : 8,
  G = [...Array(V)].map((_, i) => propGeo(type, seed + i * 31, snow, gr && i >= 18, color)),
  M = G.map(() => []),
  MG = gr && G.map((_, i) => (i < 18 ? moundGeo(mul(seed * 5 + i)) : null)),
  r = mul(seed * 17 + 9),
  inv = parent.matrixWorld.clone().invert(),
  q = new THREE.Quaternion(),
  Y = new THREE.Vector3(0, 1, 0),
  X = new THREE.Vector3(1, 0, 0),
  v = new THREE.Vector3();
 const thin = gr || type === 'reeds',
  mat = new THREE[thin ? 'MeshPhysicalMaterial' : 'MeshStandardMaterial']({
   vertexColors: true,
   roughness: 0.95,
   side: thin ? THREE.DoubleSide : THREE.FrontSide,
   ...(type === 'rocks' && rockMat())
  }),
  smat = (gr || type === 'rocks') && Object.assign(snowMat.clone(), { vertexColors: false });
 if (thin) mat.userData.thin = 0.12; // render only: faint thin-sheet transmission so backlit blades glow straw instead of going black (cardMats)
 pts.forEach(([x, z, sc, sk = 0.03], i) => {
  v.set(x, Ht(x, z) - sk, z).applyMatrix4(inv);
  q.setFromAxisAngle(Y, r() * 6.283).premultiply(new THREE.Quaternion().setFromAxisAngle(X, (r() - 0.5) * 0.25));
  M[gr ? (r() < 0.25 ? 18 + ((r() * 6) | 0) : (r() * 18) | 0) : i % V].push(
   new THREE.Matrix4().compose(v, q, new THREE.Vector3().setScalar(sc * (0.6 + r() * 0.8)))
  );
 });
 G.forEach((g, i) => {
  if (!M[i].length) return;
  for (const [gg, mm] of [[g, mat], ...(MG?.[i] ? [[MG[i], smat]] : []), ...(g.userData.snow ? [[g.userData.snow, smat]] : [])])
   lodInst(parent, gg, mm, M[i], gr || type === 'reeds');
 });
}
// lake shore, all keyed to E (waterline radius on the rendered terrain at 720 angles): reed beds of every size, clustered rocks / dry grass / fallen branches at the waterline,
// a dark wet ice-free strip at the bank under an undercut snow lip of wandering height, and ice on the flat water plane: hard-edged zones of black ice (long dark cracks, fracture planes, bubbles), rarer milky ice, soft wind-drifted snow and open-water holes, a ragged melt edge breaking into floes
// ice relief, 512² over a 3 m tile (heights in m): 3 cm fine bumps (~10 /m, 3 octaves) + 2.5 cm low swells (~4 /m, 3 octaves, domain-distorted); no broad swells, whose 4 m repeat read as stamped scallops under the snow. after Infinigen (Princeton, BSD-3)
let ICEN;
const iceN = () =>
 (ICEN ??= normTex(
  512,
  n => {
   let f = 0,
    b = 0;
   for (let o = 0, a = 0.5, s = 32; o < 3; o++, a *= 0.5, s *= 2) f += n(s, s) * a;
   for (let o = 0, a = 0.5, s = 14, w = 1 + 0.35 * n(3, 3); o < 3; o++, a *= 0.5, s *= 2) b += n(s, s, w) * a;
   return 0.03 * 0.25 * f + 0.025 * 0.25 * b;
  },
  64
 ));
// skirt snow: snowMat + its own normal map (tile 4 m, 8 mm/texel, u along the wind): wind ripples ~17 cm, sastrugi ridges ~1.3 m long × 40 cm, 2-7 cm tall, scoops.
// snowN's 3 m tile barely holds the 10-50 cm scale and is too faint to read on the foreground drift
let SKM;
const skirtMat = () => {
 const m = (SKM ??= Object.assign(snowMat.clone(), {
  normalMap: Object.assign(
   normTex(
    512,
    (n, u) => {
     const ph = u * 24 + n(2, 3) * 0.9 + n(5, 6) * 0.3;
     return (
      (Math.sin(6.2832 * ph) + 0.35 * Math.sin(12.566 * ph)) * 0.005 * (0.6 + 0.4 * n(3, 2)) +
      (1 - Math.abs(n(3, 10))) ** 4 * 0.05 +
      (1 - Math.abs(n(6, 20))) ** 4 * 0.02 +
      n(4, 4) * 0.015 +
      n(64, 64) * 0.001
     );
    },
    64
   ),
   { rotation: -0.52, anisotropy: 16 }
  )
 }));
 m.normalMap.repeat.setScalar(225);
 Object.assign(m, { map: snowMat.map, clearcoat: snowMat.clearcoat });
 m.normalScale.copy(snowMat.normalScale);
 m.needsUpdate = true;
 return m;
};
function buildShore(T) {
 const r = mul(T.seed * 3 + 1),
  R = T.lakeR,
  n2 = createNoise2D(r),
  we = (a, f, o = 0) => n2(Math.cos(a) * f + o, Math.sin(a) * f - o),
  X = (a, d) => T.lakeX + Math.cos(a) * d,
  Z = (a, d) => T.lakeZ + Math.sin(a) * d,
  K = 720;
 const edge = a => {
  let d = R * 1.3;
  while (d > R * 0.4 && Ht(X(a, d), Z(a, d)) > -0.8) d -= 0.5;
  d += 0.5;
  while (d > R * 0.4 && Ht(X(a, d), Z(a, d)) > -0.8) d -= 0.04;
  return d + 0.04;
 }; // coarse march in from the land (past the spit), then 4 cm
 const E = Float32Array.from({ length: K + 1 }, (_, k) => edge((k / K) * 6.283)),
  Ea = a => {
   const f = ((((a / 6.283) % 1) + 1) % 1) * K,
    k = f | 0;
   return E[k] + (E[k + 1] - E[k]) * (f - k);
  };
 // fine bank skirt over E-16 .. E+14 m (inner part: the spit, shelf) (~.3 m × .15-1.8 m cells): the 3 m grid drew the bank as straight-edged wedges. Redrawn from H at full detail, shifted into coves / points (sh, ±3 m, ~10-30 m apart),
 // plus crumbly lumps at the waterline, small wind drifts and dm relief; blended back into the grid at both edges. Grid vertices a full cell inside sink 1.5 m (SINK, in carve), Ht reads the skirt (BANK)
 const E0 = E.slice(),
  E0a = a => {
   const f = ((((a / 6.283) % 1) + 1) % 1) * K,
    k = f | 0;
   return E0[k] + (E0[k + 1] - E0[k]) * (f - k);
  },
  wc = Math.cos(0.52),
  ws = Math.sin(0.52);
 const kk = s => sstep(-16, -13, s) * sstep(14, 9, s),
  sh = a => Math.tanh((we(a, R / 16, 21) * 0.65 + we(a, R / 6, 7) * 0.35) * 1.6) * 3; // points / bays ±3 m, features ~16 / 6 m of arc (we(a, f): noise unit = R / f m) (water disc reaches 1.22 R); smooth (no clamp, no ~5 m term): shifting a steep bank faster than this cut angular cliffs with straight edges
 let CS = 0;
 const hb = (x, z) => {
  CS = 0;
  const dx = x - T.lakeX,
   dz = z - T.lakeZ,
   r0 = Math.hypot(dx, dz),
   a = Math.atan2(dz, dx),
   s = r0 - E0a(a);
  if (!(s >= -16 && s <= 14)) return null;
  const w = kk(s),
   q = (r0 - sh(a) * w) / r0,
   sb = s - sh(a) * w,
   up = sstep(-0.3, 0.5, sb),
   ru = x * wc + z * ws,
   rv = z * wc - x * ws,
   g = Hg(x, z);
  const lump = (n2(x * 0.7 + 40, z * 0.7) * 0.5 + 0.5) ** 2 * 0.28 * sstep(3.5, 0.8, sb),
   drift = (1 - n2(ru / 2.5 + 7, rv / 8) ** 2) ** 3 * 0.2 * sstep(0.8, 3, sb),
   bk = 1.2 * sstep(0.25, 0.7, we(a, R / 14, 31)) * sstep(0.3, 3.5, sb),
   /* raised bank sections 0-1.2 m, ~14 m of arc */ fine = n2(x * 2.2 - 30, z * 2.2) * 0.03 + n2(x * 0.6 + 13, z * 0.6) * 0.12; // all rounded (no max / abs creases), nothing finer than ~1.5 m: the rows can't hold it without facets
  // snow lip: a rounded roll (~.8 m wide) just above the waterline, 3-30 cm, height wandering at 3-10 m, slumped low in places; never a riser
  const lh =
    (0.03 + 0.27 * sstep(-0.35, 0.6, n2(x * 0.3 + 5, z * 0.3 - 8) * 0.7 + n2(x * 0.7, z * 0.7 + 21) * 0.3)) *
    (1 - 0.8 * sstep(-0.1, 0.6, n2(x * 0.4 - 44, z * 0.4))),
   c0 = 0.75 + 0.25 * n2(x * 0.2 + 9, z * 0.2 - 3),
   t = (sb - c0) / (sb > c0 ? 1.6 : 0.35),
   lip = lh * 1.3 * (sb > c0 ? Math.max(0, 1 - t) ** 2 : Math.max(0, 1 - (-t) ** 2.5)); // drift crest: long windward slope, sharp crest, convex cornice lip dropping to the water
  CS = sb < c0 ? sstep(0.15, 0.45, -t) * sstep(1.1, 0.85, -t) * sstep(0.05, 0.2, lh) : 0; // shade under the lip
  HF = true;
  const Hr = (ox, oz) => H(T.lakeX + dx * q + ox, T.lakeZ + dz * q + oz),
   hf = Hr(0, 0),
   sl = Math.hypot(Hr(0.6, 0) - Hr(-0.6, 0), Hr(0, 0.6) - Hr(0, -0.6)) / 1.2;
  HF = false;
  const cru = (n2(x * 0.5 - 13, z * 0.5 + 5) * 0.65 + n2(x * 1.1 + 3, z * 1.1 - 50) * 0.35) * 0.3 * sstep(0.2, 0.7, sl); // steep banks slump (±30 cm, rounded, 3-6 m): breaks the ruler crest without facets
  return g + (hf + up * (lump + drift + fine + cru + bk) + lip - g) * w;
 };
 {
  const KS = Math.min(2400, Math.ceil((6.283 * R) / 0.3)),
   SR = [
    ...Array.from({ length: 24 }, (_, i) => -16 + i * 0.6),
    -1.7,
    -1.1,
    -0.7,
    -0.4,
    -0.2,
    -0.05,
    ...Array.from({ length: 22 }, (_, i) => 0.1 + i * 0.075),
    ...Array.from({ length: 8 }, (_, i) => 1.9 + i * 0.3),
    ...Array.from({ length: 20 }, (_, i) => 4.5 + i * 0.5)
   ],
   M = SR.length,
   P = new Float32Array(KS * M * 3),
   C = new Float32Array(KS * M * 3),
   U = new Float32Array(KS * M * 2),
   I = new Uint32Array(KS * (M - 1) * 6),
   CSA = new Float32Array(KS * M);
  for (let k = 0; k < KS; k++) {
   const a = (k / KS) * 6.283,
    e = E0a(a),
    h0 = sh(a);
   SR.forEach((s, j) => {
    const d = e + s + h0 * kk(s),
     x = X(a, d),
     z = Z(a, d),
     o = k * M + j;
    P.set([x, 0, z], o * 3);
    U.set([0.5 + x / 900, 0.5 - z / 900], o * 2);
   });
  }
  BANK = hb;
  for (let o = 0; o < KS * M; o++) {
   const x = P[o * 3],
    z = P[o * 3 + 2],
    c = tCol(x, z, (P[o * 3 + 1] = Ht(x, z))),
    cs = (CSA[o] = CS),
    s = SR[o % M],
    e =
     sstep(0.45, 0.65, n2(x * 0.45 + 70, z * 0.45) * 0.7 + n2(x * 2, z * 2 - 33) * 0.3) *
     sstep(0.1, 0.45, n2(x * 0.07 - 3, z * 0.07 + 8)) *
     sstep(-0.1, 0.2, s) *
     sstep(2.2, 0.6, s),
    k = 1 - 0.1 * sstep(-0.3, 0.8, n2(x * 0.12 - 9, z * 0.12 + 4));
   C.set(
    c.map((v, i) => v * k + ([0.07, 0.062, 0.05][i] - v * k) * e),
    o * 3
   );
  } // tint from the skirt's own height (silt only under water), broad tonal patches, earth showing through near the water
  for (let k = 0, n = 0; k < KS; k++)
   for (let j = 0; j < M - 1; j++) {
    const p = k * M + j,
     q = ((k + 1) % KS) * M + j;
    I.set([p, q, p + 1, p + 1, q, q + 1], n);
    n += 6;
   }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(P, 3));
  g.setAttribute('color', new THREE.BufferAttribute(C, 3));
  g.setAttribute('uv', new THREE.BufferAttribute(U, 2));
  g.setIndex(new THREE.BufferAttribute(I, 1));
  g.computeVertexNormals();
  const Nn = g.attributes.normal.array;
  for (let o = 0; o < KS * M; o++) {
   const t = Math.min(1, 1 - sstep(0.35, 0.9, Nn[o * 3 + 1]) + CSA[o]);
   for (let i = 0; i < 3; i++) C[o * 3 + i] *= 1 - t * [0.26, 0.21, 0.12][i];
  } // steep faces and the cornice's shadow blue-grey
  const m = new THREE.Mesh(g, skirtMat());
  m.castShadow = m.receiveShadow = true;
  shore.add(m);
  const b = terrain.geometry.userData.base;
  SINK = [];
  for (let i = 0; i < b.length / 3; i++) {
   const dx = b[i * 3] - T.lakeX,
    dz = b[i * 3 + 2] - T.lakeZ,
    s = Math.hypot(dx, dz) - E0a(Math.atan2(dz, dx));
   if (s > -12.9 && s < 9.7) SINK.push(i);
  }
  carve();
  for (let k = 0; k <= K; k++) {
   const a = (k / K) * 6.283;
   let d = E0[k] - 2.2 + sh(a);
   while (d < E0[k] + 8 && Ht(X(a, d), Z(a, d)) <= -0.8) d += 0.04;
   E[k] = d;
  }
 } // waterline on the skirt: bands, reeds and clutter follow the coves
 // reeds: beds along the waterline, lone stems to dense 40-clump beds, bunched into stretches; tall in the middle, short at the ends, mostly out in the shallows
 const rp = [];
 for (let a0 = r() * 6.283; rp.length < T.reeds;) {
  a0 = r() < 0.45 ? r() * 6.283 : a0 + ((r() - 0.5) * 18) / R;
  const z = r(),
   n = z < 0.25 ? 1 : z < 0.5 ? (2 + r() * 3) | 0 : (5 + r() ** 2 * 40) | 0,
   L = 0.5 + Math.sqrt(n) * 1.1,
   W = 0.3 + Math.sqrt(n) * 0.3,
   hs = 0.7 + r() * 0.6,
   o = (r() - 0.6) * 2;
  for (let m = 0; m < n && rp.length < T.reeds; m++) {
   const t = r() + r() - 1,
    a = a0 + (t * L) / Ea(a0),
    d = Ea(a) + o + (r() + r() - 1) * W;
   rp.push([X(a, d), Z(a, d), hs * (1 - 0.4 * Math.abs(t)) * (0.8 + r() * 0.4)]);
  }
 }
 if (T.reeds)
  for (let b = 0; b < 4; b++) {
   const t0 = 0.2 + r() * 0.6,
    sd = r() < 0.5 ? -1 : 1;
   for (let m = 0, n = (6 + r() * 12) | 0; m < n; m++) {
    const t = t0 + (r() - 0.5) * 0.12,
     e = 0.05 * Math.sin(Math.PI * t) + (sd * (1.6 + r() * 1.6) * (1 - 0.45 * t)) / R;
    rp.push([T.lakeX + (SPS[0] + SPU[0] * t * SPL + SPU[1] * e) * R, T.lakeZ + (SPS[1] + SPU[1] * t * SPL - SPU[0] * e) * R, 0.6 + r() * 0.6]);
   }
  } // reed beds along the spit's edges blur its waterline
 if (rp.length) scatterInto(shore, 'reeds', '#c9a46a', 0, T.seed, rp);
 // clutter in irregular clusters (1 to k+1 per cluster, cluster count from the shore length): rocks half-buried at the waterline, dry tufts and fallen branches on the bank, some branches trailing into the water
 const clus = (G, k, d0, d1, s0, s1) => {
   const p = [];
   for (let g = 0; g < G; g++) {
    const a0 = r() * 6.283,
     n = (1 + r() ** 2 * k) | 0;
    for (let m = 0; m < n; m++) {
     const a = a0 + ((r() - 0.5) * (1 + n * 0.7)) / Ea(a0),
      d = Ea(a) + d0 + r() * (d1 - d0);
     p.push([X(a, d), Z(a, d), s0 + r() ** 2 * (s1 - s0)]);
    }
   }
   return p;
  },
  G = Math.max(2, Math.round(R / 5));
 scatterInto(
  shore,
  'rocks',
  '#d2cdc4',
  0.85,
  T.seed + 11,
  clus(G, 9, -2, 3.5, 0.15, 1.1).map(p => [...p, p[2] * 0.3])
 ); // mid-grey under the dark scan, snow-capped, small, a third buried
 scatterInto(shore, 'dry grass', '#a08a62', 0.5, T.seed + 13, clus(G * 2, 16, -0.2, 6, 0.5, 1.7)); // fewer, bigger, deeper clusters: gaps between, some up the bank / in the water, mixed sizes // dense / big enough to read at 40-80 m
 scatterInto(shore, 'branches', '#6b5a48', 0.4, T.seed + 17, clus(G, 3, -0.5, 2.5, 0.6, 1.2));
 // bank bands draped on the terrain, rows of [radial offset from E, lift, colour] per angle. Wet strip (wd wide, wider in the low spots) from under the water up the bank: the
 // dark contact line the reflection needs. It drapes the skirt's snow lip face
 const band = (f, mat) => {
  const P = [],
   C = [],
   U = [],
   I = [];
  let M = 0;
  for (let k = 0; k < K; k++) {
   const a = (k / K) * 6.283,
    e = E[k],
    rows = f(a, lakeLo(a));
   M = rows.length;
   rows.forEach(([dd, dy, c]) => {
    const x = X(a, e + dd),
     z = Z(a, e + dd);
    P.push(x, Math.max(Ht(x, z), -0.83) + dy, z);
    C.push(...c);
    U.push(0.5 + x / 900, 0.5 - z / 900);
   });
  }
  for (let k = 0; k < K; k++)
   for (let j = 0; j < M - 1; j++) {
    const p = k * M + j,
     q = ((k + 1) % K) * M + j;
    I.push(p, q, p + 1, p + 1, q, q + 1);
   }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(C, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(U, 2));
  g.setIndex(I);
  g.computeVertexNormals();
  const m = new THREE.Mesh(g, mat);
  m.castShadow = m.receiveShadow = true;
  shore.add(m);
 };
 const wd = (a, lo) => 0.12 + 0.55 * sstep(-0.3, 0.7, we(a, 3.7, 11)) + 0.45 * sstep(0, 0.8, we(a, R * 0.35, 4)) + 0.15 * we(a, R * 1.1, 8) + 0.4 * lo; // .1-1.5 m, uneven at 2-10 m too: reads as a broken dark line from across the lake
 band(
  (a, lo) => {
   const w = wd(a, lo),
    m = 0.7 + 0.25 * we(a, 23, 5) + 0.45 * sstep(0.2, 0.9, we(a, R * 0.5, 12)),
    c0 = [0.035, 0.033, 0.03].map(x => x * m),
    c1 = [0.075, 0.07, 0.062].map(x => x * m);
   return [
    [-0.2, 0, c0],
    [0, 0.02, c0],
    [w * 0.5, 0.02, c1],
    [w + 0.05, 0.02, c1]
   ];
  },
  new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.3 })
 );
 // (the snow lip is part of the skirt now: a draped band drew it as a smooth white wedge with a ruler edge)
 if (T.ice <= 0) return;
 // ice canvas over Ro: q = radius / waterline radius (1 = bank), qe = ragged melt edge (more ice -> further out). Separate colour and roughness canvases
 const N = 1024,
  Ro = R * 1.3,
  qi = Math.max(0, 1 - T.ice * 0.45),
  pm = N / 2 / Ro,
  cv = () => Object.assign(document.createElement('canvas'), { width: N, height: N }),
  cp = (x, z) => [((x / Ro + 1) * N) / 2, ((z / Ro + 1) * N) / 2];
 // crack mask (R = dark crack, G = faint sub-surface fracture plane): few long near-straight cracks of short jittered dm steps (jagged, heading drifts slowly), width and depth wander along them and taper
 // at the tips, rare short side branches that end free (no closed cells). Sub-pixel widths fade in intensity instead of thinning, so mips average them without shimmer
 const KC = cv(),
  kx = KC.getContext('2d');
 kx.fillRect(0, 0, N, N);
 kx.globalCompositeOperation = 'lighter';
 kx.lineCap = 'round';
 const seg = (x, z, x1, z1, w, R0, G0) => {
  const px = w * pm,
   k = Math.min(1, px / 0.8);
  kx.lineWidth = Math.max(0.8, px);
  kx.strokeStyle = `rgb(${(R0 * k) | 0},${(G0 * k) | 0},0)`;
  kx.beginPath();
  kx.moveTo(...cp(x, z));
  kx.lineTo(...cp(x1, z1));
  kx.stroke();
 };
 const crack = (x, z, h, L, w, c0, br) => {
  const o = r() * 99;
  for (let s = 0; s < L;) {
   const l = 0.2 + r() * 0.5,
    j = (r() - 0.5) * 0.12,
    x1 = x + Math.cos(h + j) * l,
    z1 = z + Math.sin(h + j) * l,
    tp = sstep(0, 0.06, s / L) * sstep(1, 0.7, s / L);
   seg(x, z, x1, z1, w * tp * (0.3 + 0.7 * sstep(-0.6, 0.6, n2(o, s * 0.2))), 255 * c0 * tp * (0.4 + 0.6 * sstep(-0.5, 0.5, n2(o + 40, s * 0.12))), 0);
   if (r() < 0.06) {
    const b = h + (r() < 0.5 ? 1 : -1) * (1.2 + r() * 0.6),
     m = 0.2 + r() * 0.6;
    seg(x1, z1, x1 + Math.cos(b) * m, z1 + Math.sin(b) * m, 0.12 + r() * 0.2, 0, 40 + r() * 60);
   } // fracture plane feathering off the crack
   if (br && r() < 0.025) crack(x1, z1, h + (r() < 0.5 ? 1 : -1) * (0.5 + r() * 0.6), (L - s) * (0.1 + r() * 0.25), w * 0.6, c0 * 0.8, 0);
   x = x1;
   z = z1;
   s += l;
   h += (r() - 0.5) * 0.05;
  }
 };
 const ring = () => {
  const a = r() * 6.283,
   d = Ea(a) * (qi + r() * (1 - qi));
  return [Math.cos(a) * d, Math.sin(a) * d, a];
 };
 for (let k = 0, n = (2 + 3 * T.ice) | 0; k < n; k++) {
  const [x, z, a] = ring();
  crack(x, z, r() < 0.45 ? a + 1.571 + (r() - 0.5) * 0.8 : 2.09 + (r() - 0.5) * 0.5, 15 + r() * R, 0.15 + r() * 0.25, 0.8 + r() * 0.2, 0);
 } // a few long, near-straight white leads / pressure ridges, along the sheet or across the wind
 for (let k = 0, n = (6 + 14 * T.ice) | 0; k < n; k++) {
  const [x, z] = ring();
  crack(x, z, r() < 0.5 ? 2.09 + (r() - 0.5) * 0.6 : r() * 6.283, 1.5 + r() * 5, 0.03 + r() * 0.05, 0.1 + r() * 0.25, 0);
 } // short faint ones
 for (let k = 0, n = (30 + 60 * T.ice) | 0; k < n; k++) {
  const [x, z] = ring(),
   b = r() * 6.283,
   m = 0.3 + r() * 1.2;
  seg(x, z, x + Math.cos(b) * m, z + Math.sin(b) * m, 0.1 + r() * 0.35, 0, 25 + r() * 50);
 } // loose fracture planes
 const HI = new Float32Array(N * N),
  kd = kx.getImageData(0, 0, N, N).data,
  C = [cv(), cv()],
  [ci, cr] = C.map(c => c.getContext('2d').createImageData(N, N)),
  cw = Math.cos(0.52),
  sw = Math.sin(0.52),
  L = (c, t, f) => c.map((x, m) => x + (t[m] - x) * f);
 for (let j = 0; j < N; j++)
  for (let i = 0; i < N; i++) {
   const u = (i / N) * 2 - 1,
    v = 1 - (j / N) * 2,
    a = Math.atan2(-v, u),
    e = Ea(a),
    q = (Math.hypot(u, v) * Ro) / e,
    o = (j * N + i) * 4,
    qe = qi + we(a, 3) * 0.07 + we(a, 9, 4) * 0.025 + n2(u * 25, v * 25) * 0.015 + n2(u * 80, v * 80) * 0.005;
   if (q > 1 || q < qe - 0.08) continue;
   // hard zones (alpha 0/1 with a texel of AA, never a veil over the water): melt edge + warped two-scale floes beyond it, ragged open-water holes (more toward the melt edge), crisp ice-free strip of .15-.75 m at the bank; thin grey rim on every ice edge
   const dl = (0.15 + 0.6 * sstep(-0.3, 0.6, we(a, 6, 13))) / e,
    fv = q < qe ? n2(u * 30 + n2(u * 8, v * 8 + 50) * 0.6, v * 30) * 0.65 + n2(u * 95, v * 95 + 9) * 0.35 - (qe - q) * 9 : -1,
    fl = sstep(0.2, 0.23, fv);
   const ho = n2(u * 7 + n2(u * 22, v * 22 + 7) * 0.3, v * 7 + 13) * 0.75 + n2(u * 31 + 5, v * 31) * 0.25,
    th = 0.3 + 0.3 * sstep(qe, qe + 0.15, q),
    rim = Math.max(1 - sstep(qe, qe + 0.006, q), sstep(th - 0.07, th - 0.015, ho), sstep(0.255, 0.232, fv) * fl);
   // edge band inside every ice edge (melt edge, floes, holes): wind-blown snow piles against the lip, so the slabs read thick
   const es = Math.max(sstep(qe + 0.03, qe + 0.006, q) * (q >= qe), sstep(0.34, 0.25, fv) * fl, sstep(th - 0.16, th - 0.05, ho));
   const al = Math.max(sstep(qe - 0.002, qe + 0.002, q), fl) * (1 - sstep(th - 0.015, th + 0.015, ho)) * (1 - sstep(1 - dl - 0.002, 1 - dl + 0.002, q));
   // even dark-grey black ice (~.03 albedo, roughness ~.1), faint broad tone; a few long white leads / pressure ridges (kd R); sparse bubble and frost dots (no milky / frosted blotches)
   const tn = n2(u * 3 + 3, v * 3) * 0.6 + n2(u * 9, v * 9 - 8) * 0.4,
    dk = kd[o] / 255,
    bb = sstep(0.8, 0.92, n2(u * 170, v * 170)) * 0.5 + sstep(0.9, 0.97, n2(u * 420 + 7, v * 420)) * 0.35;
   let c = L(L(L([40 + 4 * tn, 46 + 4 * tn, 51 + 4 * tn], [150, 158, 166], bb), [200, 207, 215], dk), [44, 50, 54], rim * 0.75),
    ro = 0.1 + 0.03 * n2(u * 40, v * 40) + 0.3 * bb + 0.45 * dk;
   ro += (0.4 - ro) * rim;
   // drifted snow, world-space: domain-warped, wind-stretched (2:1) soft patches with ~2 m soft edges (.52 rad, as the terrain drifts); more toward the bank and with more ice; piled against slab edges
   const ru = u * cw + v * sw,
    rv = v * cw - u * sw,
    pu = ru + n2(u * 4 + 11, v * 4 - 7) * 0.07,
    pv = rv + n2(u * 4 - 31, v * 4 + 5) * 0.07,
    tt = 0.72 - 0.5 * sstep(qi, 1, q) * T.ice - 0.2 * T.ice;
   const dr = n2(pu * 3, pv * 6) * 0.5 + n2(pu * 8 + 7, pv * 14) * 0.25 + n2(u * 2.2 + 60, v * 2.2) * 0.35,
    sk = 0.5 + 0.5 * n2(pu * 12 + 17, pv * 20),
    g = n2(pu * 25, pv * 40) * 3;
   const sn = Math.max(sstep(tt - 0.05, tt + 0.3, dr), es * (1 - 0.8 * rim) * (0.45 + 0.55 * sk) * sstep(-0.6, 0.3, n2(pu * 9 + 3, pv * 27)));
   c = L(c, [214 + g, 220 + g, 228 + g], sn * (0.7 + 0.3 * sk));
   ro += (0.85 - ro) * sn;
   ci.data.set([...c, 255 * al], o);
   cr.data.set([0, ro * 255, 0, 255], o);
   HI[j * N + i] = al * (0.07 - 0.035 * rim + dk * 0.04) + sn * (0.1 + 0.05 * sk) + n2(u * 420, v * 420) * 0.003; // m: slabs ~7 cm with a sagging wet rim, raised ridges, snow piled on them, dm grain
  }
 C.forEach((c, m) => c.getContext('2d').putImageData([ci, cr][m], 0, 0));
 const [tx, rx] = C.map(c => new THREE.CanvasTexture(c));
 tx.colorSpace = THREE.SRGBColorSpace;
 tx.anisotropy = rx.anisotropy = 8;
 tx.userData.own = rx.userData.own = true;
 // lake-wide normal map from HI (~11 cm texels): floe and hole edges step, snow piles round over, so the sheet reads thick instead of painted on
 const NC = cv(),
  nd = NC.getContext('2d').createImageData(N, N),
  tl = ((Ro * 2) / N) * 2;
 for (let j = 0; j < N; j++)
  for (let i = 0; i < N; i++) {
   const p = j * N + i,
    gx = (HI[p - (i > 0)] - HI[p + (i < N - 1)]) / tl,
    gy = (HI[p + N * (j < N - 1)] - HI[p - N * (j > 0)]) / tl,
    l = Math.hypot(gx, gy, 1);
   nd.data.set([((gx / l) * 0.5 + 0.5) * 255, ((gy / l) * 0.5 + 0.5) * 255, (0.5 / l + 0.5) * 255, 255], p * 4);
  }
 NC.getContext('2d').putImageData(nd, 0, 0);
 const nx = new THREE.CanvasTexture(NC);
 nx.colorSpace = THREE.NoColorSpace;
 nx.anisotropy = 8;
 nx.userData.own = true;
 const ice = new THREE.Mesh(
  new THREE.PlaneGeometry(Ro * 2, Ro * 2).rotateX(-Math.PI / 2),
  new THREE.MeshPhysicalMaterial({
   map: tx,
   roughnessMap: rx,
   roughness: 1,
   ior: 1.31,
   normalMap: nx,
   normalScale: new THREE.Vector2(1, 1),
   alphaHash: true,
   transparent: true,
   polygonOffset: true,
   polygonOffsetFactor: -2,
   ...TEX.ice
  })
 ); // transparent: the tracer's stochastic alpha
 ice.position.set(T.lakeX, -0.73, T.lakeZ);
 ice.receiveShadow = true;
 shore.add(ice);
 // thickness: the same outline 6 cm lower in dark wet blue-grey, so every floe and hole edge shows a side face and a wet edge where it meets the water
 {
  const sc = cv(),
   sx = sc.getContext('2d'),
   sd = sx.createImageData(N, N),
   D = sd.data,
   A = ci.data;
  for (let p = 0; p < N * N * 4; p += 4) {
   D[p] = 34;
   D[p + 1] = 42;
   D[p + 2] = 48;
   D[p + 3] = A[p + 3];
  }
  sx.putImageData(sd, 0, 0);
  const st = new THREE.CanvasTexture(sc);
  st.colorSpace = THREE.SRGBColorSpace;
  st.anisotropy = 8;
  st.userData.own = true;
  const sm = new THREE.Mesh(
   ice.geometry,
   new THREE.MeshPhysicalMaterial({ map: st, roughness: 0.12, ior: 1.31, alphaHash: true, transparent: true, polygonOffset: true, polygonOffsetFactor: -1 })
  );
  sm.position.set(T.lakeX, -0.79, T.lakeZ);
  shore.add(sm);
 }
 const gp = [],
  n0 = shore.children.length;
 for (let k = 0; k < 60 * T.ice && gp.length < 50; k++) {
  const a = r() * 6.283,
   d = Ea(a) * (0.86 + r() * 0.11),
   x = X(a, d),
   z = Z(a, d),
   h = H(x, z);
  if (h > -1.03 && h < -0.95) gp.push([x, z, 0.7 + r() * 0.6]);
 }
 if (gp.length) {
  scatterInto(shore, 'dry grass', '#9a8662', 0.6, T.seed + 5, gp);
  shore.children.slice(n0).forEach(c => (c.position.y = 0.23));
 } // dry tufts rooted on the -1 shelf, lifted to poke through the ice
}
const GRAIN = (() => {
 const n = createNoise2D(mul(77)),
  g = new Float32Array(512 * 512);
 for (let j = 0; j < 512; j++)
  for (let i = 0; i < 512; i++) {
   const x = i / 200,
    z = j / 200;
   g[(j << 9) | i] = n(x * 70, z * 70) * 0.0012 + n(x * 170 + 7, z * 170) * 0.0006;
  }
 return g;
})();
const segD = (px, pz, ax, az, bx, bz) => {
 const dx = bx - ax,
  dz = bz - az,
  t = Math.max(0, Math.min(1, ((px - ax) * dx + (pz - az) * dz) / (dx * dx + dz * dz || 1)));
 return Math.hypot(px - ax - dx * t, pz - az - dz * t);
};
const trailCurve = p =>
 new THREE.CatmullRomCurve3(
  p.path.map(([x, z, h = 0]) => new THREE.Vector3(x, h, z)),
  !!p.loop,
  'centripetal'
 ); /* also fences and flight paths: points [x, z] or [x, z, h above the snow] */
// a flight path's control points in world space: [x, z, h] in its frame, h m above the rendered snow
function flightPts(f) {
 f.updateMatrixWorld();
 return f.userData.p.path.map(([x, z, h = 30]) => {
  const v = f.localToWorld(new THREE.Vector3(x, 0, z));
  v.y = Ht(v.x, v.z) + h;
  return v;
 });
}
// people: rigged MakeHuman figures (tools/people/, assets/people/<who>.glb), posed from the pose library (assets/people/poses.json, CC0 MakeHuman
// poses plus a few authored ones). Each (figure, pose, mirror) is baked once into plain meshes shared by every copy; old scenes' scan names map over
const PEOPLE = ['woman', 'man', 'child'],
 WHO0 = { claudia: 'woman', carla: 'woman', eric: 'man', winter: 'man' },
 whoOf = w => WHO0[w] ?? (PEOPLE.includes(w) ? w : 'woman');
const POSES = Object.fromEntries(
 ['stand', 'walk', 'lookup', 'lookback', 'point', 'clasp', 'hold_l', 'hold_r', 'talk', 'walk_hold_l', 'walk_hold_r'].map(k => [k, k])
); // label → id; every library pose once it loads
const RIGS = new Map(),
 RLOAD = new Set(),
 PMESH = new Map(),
 TONE = new Map(),
 POSEP = loadPoses(AS + 'people/poses.json');
// group member 'who:pose', with a trailing ~ for the mirrored pose
const mem = w => {
 const [who, p] = w.split(':'),
  mirror = p.endsWith('~');
 return { who, pose: mirror ? p.slice(0, -1) : p, mirror };
};
// arrangements: [who:pose | 'tree', x, z, rotation °, scale]; +z is where they face
const GROUPS = {
 'Mother and child': [
  ['woman:hold_r', 0, 0],
  ['child:hold_l', -0.62, 0]
 ],
 'Lone walker': [['man:walk', 0, 0]],
 'Standing alone': [['woman:clasp', 0, 0]],
 'Looking up at a tree': [
  ['woman:lookup', 0, 0],
  ['tree', 0, 3.5]
 ],
 'Parent and child walking': [
  ['woman:walk_hold_r', 0, 0],
  ['child:walk_hold_l', -0.62, 0]
 ],
 'Walking hand in hand': [
  ['man:walk_hold_r', 0, 0],
  ['woman:walk_hold_l', -0.6, 0]
 ],
 'Couple standing': [
  ['man:hold_r', 0, 0],
  ['woman:hold_l', -0.6, 0]
 ],
 'Two talking': [
  ['man:talk', -0.55, 0, 90],
  ['woman:arms_crossed', 0.55, 0, -90]
 ],
 'Pointing at the view': [
  ['man:point', 0, 0],
  ['woman:stand', 0.7, -0.2, -10]
 ],
 'Child running ahead': [
  ['woman:walk', 0, 0],
  ['child:run01', -0.5, 2.2]
 ],
 'Three walking': [
  ['man:walk', -0.8, 0.3],
  ['woman:walk~', 0, 0],
  ['woman:walk', 0.8, 0.4]
 ],
 'Single file': [
  ['man:walk', 0, 0],
  ['woman:walk~', 0.1, -1.7],
  ['woman:walk', -0.05, -3.4]
 ],
 'Looking back': [
  ['woman:lookback', 0, 0],
  ['man:walk', 0.6, -5]
 ],
 'Family of three': [
  ['man:hold_r', 0.62, 0],
  ['woman:hold_l', 0, 0],
  ['child:stand', -0.6, 0]
 ],
 'Two by a tree': [
  ['man:lookup', -0.4, 0],
  ['woman:clasp', 0.4, 0, -15],
  ['tree', 0, 2.8]
 ],
 'Waiting under a tree': [
  ['woman:pockets', 0, 0],
  ['tree', 0.9, -0.6, 0, 1.2]
 ],
 'Distant group': [
  ['man:stand', -1, 0],
  ['woman:talk', 0, 0.6, 200],
  ['woman:arms_crossed', 1, 0.1, -30],
  ['man:lookback', 0.4, -1.2]
 ],
 'Parting ways': [
  ['man:walk', -0.8, 0, -25],
  ['woman:walk', 0.8, 0, 25]
 ],
 'Side by side, looking out': [
  ['woman:clasp', -0.35, 0],
  ['man:pockets', 0.35, 0]
 ],
 'Pointing at a tree': [
  ['man:point', 0, 0],
  ['woman:lookup', 0.6, 0],
  ['tree', 0, 6]
 ],
 'Coming home': [
  ['man:walk_hold_r', 0, 0, 180],
  ['woman:walk_hold_l', 0.6, 0, 180]
 ],
 'Child and adult looking up': [
  ['woman:lookup', 0, 0],
  ['child:lookup', 0.5, 0],
  ['tree', 0.3, 4]
 ],
 'Winter walker': [['man:walk', 0, 0]],
 'Waiting in the cold': [
  ['man:pockets', 0, 0],
  ['woman:talk', 0.7, 0.5, -120]
 ],
 'Taking a photo': [
  ['woman:photo', 0, 0],
  ['man:wave', 0.2, 4.5, 180],
  ['child:stand', -0.5, 4.3, 170]
 ],
 'Child waving': [
  ['child:wave', 0, 0],
  ['woman:stand', 0.6, -0.4, -15]
 ],
 'Crouching child': [
  ['child:crouch', 0, 0],
  ['man:stand', 0.7, -0.3, -25]
 ]
};
const phG = new THREE.CapsuleGeometry(0.22, 1.3, 4, 8).translate(0, 0.87, 0),
 phM = new THREE.MeshStandardMaterial({ color: '#444' });
// GLBs ship as base64 .txt page files: the published page can't fetch .glb files or /_blob/ assets, only its own served types
const loadGLB = path =>
 (AS[0] === 'h' ? Promise.reject() : fetch(path + '.txt'))
  .then(r => (r.ok ? r.text() : Promise.reject(new Error(r.status))))
  .then(t => gltf.parseAsync(Uint8Array.from(atob(t), c => c.charCodeAt(0)).buffer, ''))
  .catch(() => gltf.loadAsync(path));
const rebuildPeople = () => objs.children.filter(o => ['person', 'group', 'model'].includes(o.userData.kind)).forEach(build);
const opaque = m => Object.assign(m, { transparent: false, opacity: 1, depthWrite: true, alphaTest: 0, transmission: 0 });
// a bundled figure's rig, loaded on first use (undefined until then; null if the file has no usable skeleton)
function personRig(who) {
 const k = 'who:' + who;
 if (!RIGS.has(k) && !RLOAD.has(k) && poseLib()) {
  RLOAD.add(k);
  loadGLB(`${AS}people/${who}.glb`)
   .then(g => {
    g.scene.traverse(c => c.isMesh && opaque(c.material));
    RIGS.set(k, makeRig(g.scene));
    rebuildPeople();
   })
   .catch(e => fail(`Could not load ${who}: ${e.message}`));
 }
 return RIGS.get(k);
}
// an imported model's rig, made from its own copy so the placed originals are untouched
function modelRig(name) {
 const k = 'asset:' + name;
 if (!RIGS.has(k) && MODELS.has(name) && poseLib()) RIGS.set(k, makeRig(SkeletonUtils.clone(MODELS.get(name))));
 return RIGS.get(k);
}
function posed(key, rig, pose, mirror) {
 const k = key + '|' + pose + (mirror ? '|m' : '');
 if (!PMESH.has(k)) {
  applyPose(rig, pose, mirror);
  PMESH.set(k, bakePose(rig));
 }
 return PMESH.get(k);
}
const personMeshes = (who, pose, mirror) => {
 const rig = personRig(who);
 return rig ? posed('who:' + who, rig, pose, mirror) : null;
};
const toneMat = (m, t) => {
 if (!t) return m;
 const k = m.uuid + t.toFixed(2);
 if (!TONE.has(k)) {
  const c = m.clone();
  c.color = new THREE.Color().setScalar(1 - t * 0.92);
  TONE.set(k, c);
 }
 return TONE.get(k);
};
const meshGroup = (list, tone = 0, s = 1) => {
 if (!list) return null;
 const g = new THREE.Group();
 for (const { geometry, material } of list) {
  const m = new THREE.Mesh(geometry, toneMat(material, tone));
  m.castShadow = m.receiveShadow = true;
  g.add(m);
 }
 g.scale.setScalar(s);
 return g;
};
// print spots of a posed rig's feet (baked-mesh frame): centre a little ahead of the ankle toward the toe, heading ankle -> toe (trail convention: forward = (sin a, -cos a))
const footAt = (rig, pose, mirror, h) => {
 applyPose(rig, pose, mirror);
 rig.root.updateMatrixWorld(true);
 const w = n => rig.map.get(n)?.getWorldPosition(new THREE.Vector3());
 const F = ['L', 'R'].map(s => {
  const a = w('foot.' + s),
   t = w('toe3-1.' + s);
  if (!a || !t) return null;
  const dx = t.x - a.x,
   dz = t.z - a.z,
   l = Math.hypot(dx, dz) || 1;
  return { x: a.x + (dx / l) * 0.045 * h, z: a.z + (dz / l) * 0.045 * h, a: Math.atan2(dx, -dz) };
 });
 return F[0] && F[1] ? F : null;
};
function addPerson(o, who, pose, mirror, x, z, r, s, tone) {
 who = whoOf(who);
 const v = new THREE.Vector3(x, 0, z).applyMatrix4(o.matrixWorld);
 v.y = Ht(v.x, v.z);
 v.applyMatrix4(o.matrixWorld.clone().invert());
 let m = meshGroup(personMeshes(who, pose, mirror), tone);
 if (!m) {
  m = new THREE.Mesh(phG, phM);
  m.scale.setScalar(who === 'child' ? 0.65 : 1);
 } // placeholder while loading
 m.position.copy(v);
 m.rotation.y = r * D2R;
 m.scale.multiplyScalar(s);
 o.add(m);
}
function explode(o) {
 o.updateMatrixWorld();
 const p = o.userData.p;
 for (const [w, x, z, r = 0, sc = 1] of GROUPS[p.variant] ?? []) {
  const v = o.localToWorld(new THREE.Vector3(x, 0, z));
  if (w === 'tree') addObj('trees', { count: 1, preset: 'Ash Large', scale: sc }, [v.x, 0, v.z]);
  else addObj('person', { ...mem(w), tone: p.tone }, [v.x, 0, v.z], o.rotation.y + r * D2R, o.scale.x * sc * p.scale);
 }
 del(o);
 commit();
}
// end grain (rings, radial checks, bark rim), wood grain normals (u along the grain, 1 tile/m), packed-snow lumps; built on first use
let PT;
const propTex = () =>
 (PT ??= (() => {
  const N = 256,
   c = Object.assign(document.createElement('canvas'), { width: N, height: N }),
   x = c.getContext('2d'),
   id = x.createImageData(N, N),
   n2 = createNoise2D(mul(31));
  for (let j = 0; j < N; j++)
   for (let i = 0; i < N; i++) {
    const u = (i / N) * 2 - 1,
     v = (j / N) * 2 - 1,
     d = Math.hypot(u, v),
     a = Math.atan2(v, u),
     w = d + n2(u * 3, v * 3) * 0.025 + n2(Math.cos(a) * 2, Math.sin(a) * 2) * 0.015;
    const late = sstep(0.55, 1, Math.sin(w ** 0.85 * 26 * 6.283) * 0.5 + 0.5),
     ck = sstep(0.035, 0, Math.abs(n2(Math.cos(a) * 2.5, Math.sin(a) * 2.5))) * sstep(0.25, 0.8, d),
     bk = sstep(0.9, 0.95, d);
    const t = (1 - 0.22 * late) * (1 - 0.18 * sstep(0.4, 0, d)) * (1 - 0.6 * ck) * (0.92 + 0.08 * n2(u * 40, v * 40));
    id.data.set([...[176, 152, 118].map((q, k) => (q * t + ([146, 142, 134][k] - q * t) * 0.35) * (1 - bk) + [62, 50, 40][k] * bk), 255], (j * N + i) * 4);
   }
  x.putImageData(id, 0, 0);
  const ring = new THREE.CanvasTexture(c);
  ring.colorSpace = THREE.SRGBColorSpace;
  return {
   ring,
   wood: normTex(256, (n, u, v) => n(2, 40) * 0.45 + n(3, 90) * 0.25 + n(1, 12) * 0.3, 3),
   snow: normTex(128, (n, u, v) => n(4, 4) * 0.6 + n(10, 10) * 0.4, 1.2)
  };
 })());
// scanned Poly Haven sets (CC0) on the props: diff / nor_gl / arm (ao, rough, metal) at 1k; rep = tiles per metre of the props' metric uv; grey: the diffuse as a grey detail map (mean ~.78) so vertex colours set the hue (the knit)
const PHT = {},
 phSet = (id, rep = 1, grey) =>
  (PHT[id] ??= (() => {
   const L = (ch, srgb) => {
     const t = new THREE.TextureLoader().load(`${AS}textures/${id}_${ch}_1k.jpg`);
     t.wrapS = t.wrapT = THREE.RepeatWrapping;
     t.repeat.set(rep, rep);
     t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
     t.anisotropy = 8;
     return t;
    },
    a = L('arm');
   let map = L('diff', 1);
   if (grey) {
    map = new THREE.CanvasTexture(Object.assign(document.createElement('canvas'), { width: 1, height: 1 }));
    Object.assign(map, { wrapS: THREE.RepeatWrapping, wrapT: THREE.RepeatWrapping, colorSpace: THREE.SRGBColorSpace, anisotropy: 8 });
    map.repeat.set(rep, rep);
    new THREE.ImageLoader().load(`${AS}textures/${id}_diff_1k.jpg`, im => {
     const c = Object.assign(document.createElement('canvas'), { width: im.width, height: im.height }),
      x = c.getContext('2d');
     x.drawImage(im, 0, 0);
     const D = x.getImageData(0, 0, c.width, c.height),
      d = D.data,
      l = i => d[i] * 0.3 + d[i + 1] * 0.59 + d[i + 2] * 0.11;
     let m = 0;
     for (let i = 0; i < d.length; i += 4) m += l(i);
     m /= d.length / 4;
     for (let i = 0; i < d.length; i += 4) d.fill(Math.min(255, (l(i) / m) * 200), i, i + 3);
     x.putImageData(D, 0, 0);
     map.image = c;
     map.needsUpdate = true;
     dirty('scene');
    });
   }
   return { map, normalMap: L('nor_gl'), aoMap: a, roughnessMap: a, metalnessMap: a, roughness: 1, metalness: 1 };
  })());
// snowman's carrot (no carrot scan on Poly Haven): orange root, pale streaks along it, ~26 uneven growth rings as shallow grooves fading round the circumference (u around, v along)
let CRT;
const carrotTex = () =>
 (CRT ??= (() => {
  const N = 256,
   c = Object.assign(document.createElement('canvas'), { width: N, height: N }),
   x = c.getContext('2d'),
   id = x.createImageData(N, N),
   h = new Float32Array(N * N),
   n2 = createNoise2D(mul(77)),
   rr = mul(78);
  const rings = [...Array(26)].map((_, k) => [(k + 0.5 + (rr() - 0.5) * 0.7) / 26, 0.4 + rr() * 0.6, rr() * 9]);
  for (let j = 0; j < N; j++)
   for (let i = 0; i < N; i++) {
    const a = (i / N) * 6.2832,
     v = j / N,
     ca = Math.cos(a),
     sa = Math.sin(a),
     st = n2(ca * 2 + v * 3, sa * 2) * 0.5 + n2(ca * 7 + v * 40, sa * 7) * 0.3;
    let g = 0;
    for (const [p, dp, o] of rings) {
     const q = Math.abs(v - p) * N;
     if (q < 4) g = Math.max(g, dp * sstep(4, 0, q) * sstep(-0.3, 0.3, n2(ca * 1.5 + o, sa * 1.5)));
    }
    h[j * N + i] = st * 0.25 - g;
    const t = (1 + st * 0.12) * (1 - 0.4 * g);
    id.data.set([235 * t, 115 * t * (1 - 0.15 * g), 30 * t, 255], (j * N + i) * 4);
   }
  x.putImageData(id, 0, 0);
  const map = new THREE.CanvasTexture(c);
  map.colorSpace = THREE.SRGBColorSpace;
  return { map, normalMap: hNorm(N, h, 5), roughness: 0.55 };
 })());
// carved runes on the signpost boards: one row per board face ({ t: text, a: face aspect, s: seed }), Younger Futhark staves as polylines in glyph units (stave x = 0, height 1, y down);
// colour = dark weathered groove, alpha = the cut (decal, alphaTest), normal map from the blurred cut (V-shaped grooves)
const RUNE = {
 f: [
  [0, 0, 0, 1],
  [0, 0.35, 0.35, 0.1],
  [0, 0.6, 0.35, 0.35]
 ],
 u: [[0, 1, 0, 0, 0.35, 0.4, 0.35, 1]],
 þ: [
  [0, 0, 0, 1],
  [0, 0.3, 0.3, 0.5, 0, 0.7]
 ],
 o: [
  [0, 0, 0, 1],
  [0, 0.2, -0.3, 0.45],
  [0, 0.45, -0.3, 0.7]
 ],
 r: [[0, 1, 0, 0, 0.33, 0.22, 0, 0.45, 0.33, 1]],
 k: [
  [0, 0, 0, 1],
  [0, 0.4, 0.33, 0.1]
 ],
 h: [
  [0, 0, 0, 1],
  [-0.3, 0.25, 0.3, 0.65],
  [0.3, 0.25, -0.3, 0.65]
 ],
 n: [
  [0, 0, 0, 1],
  [-0.25, 0.35, 0.25, 0.6]
 ],
 i: [[0, 0, 0, 1]],
 a: [
  [0, 0, 0, 1],
  [-0.25, 0.6, 0.25, 0.35]
 ],
 s: [[-0.15, 0, -0.15, 0.45, 0.15, 0.55, 0.15, 1]],
 t: [
  [0, 0, 0, 1],
  [-0.3, 0.3, 0, 0, 0.3, 0.3]
 ],
 b: [[0, 1, 0, 0, 0.3, 0.25, 0, 0.5, 0.3, 0.75, 0, 1]],
 m: [
  [0, 0, 0, 1],
  [-0.3, 0, 0, 0.35, 0.3, 0]
 ],
 l: [
  [0, 0, 0, 1],
  [0, 0, 0.33, 0.35]
 ],
 R: [
  [0, 0, 0, 1],
  [-0.3, 1, 0, 0.65, 0.3, 1]
 ],
 ':': []
};
const runeTex = rows => {
 const N = 1024,
  rh = N / rows.length,
  mk = () => Object.assign(document.createElement('canvas'), { width: N, height: N }),
  cc = mk(),
  hc = mk(),
  cx = cc.getContext('2d'),
  hx = hc.getContext('2d');
 hx.fillStyle = '#000';
 hx.fillRect(0, 0, N, N);
 rows.forEach(({ t, a, s }, k) => {
  const rj = mul(s + 1),
   gl = [...t],
   adv = 0.62,
   wu = gl.length * adv,
   sx0 = (0.66 * N) / a,
   sx = Math.min(sx0, (N * 0.92) / wu),
   sy = (rh * 0.66 * sx) / sx0,
   ox = (N - wu * sx) / 2 + (sx * adv) / 2,
   oy = k * rh + (rh - sy) / 2;
  const ln = [];
  gl.forEach((ch, q) => {
   if (ch === ':') {
    ln.push(
     [
      [q * adv, 0.35],
      [q * adv, 0.35]
     ],
     [
      [q * adv, 0.7],
      [q * adv, 0.7]
     ]
    );
    return;
   }
   for (const P of RUNE[ch] ?? [])
    ln.push(P.reduce((A, _, e) => (e % 2 ? A : [...A, [q * adv + P[e] + (rj() - 0.5) * 0.04, P[e + 1] + (rj() - 0.5) * 0.04]]), []));
  });
  for (const [ctx, w, col] of [
   [cx, 0.1, '#2a2119'],
   [hx, 0.16, '#fff']
  ]) {
   ctx.strokeStyle = col;
   ctx.lineCap = ctx.lineJoin = 'round';
   ctx.lineWidth = w * sx;
   ctx.filter = ctx === hx ? `blur(${(sx * 0.04).toFixed(1)}px)` : 'none';
   for (const P of ln) {
    ctx.beginPath();
    P.forEach(([px, py], e) => ctx[e ? 'lineTo' : 'moveTo'](ox + px * sx, oy + py * sy));
    if (P.length < 3 && P[0][0] === P.at(-1)[0] && P[0][1] === P.at(-1)[1]) ctx.lineTo(ox + P[0][0] * sx + 0.5, oy + P[0][1] * sy);
    ctx.stroke();
   }
  }
 });
 const hd = hx.getImageData(0, 0, N, N).data,
  h = new Float32Array(N * N).map((_, i) => -hd[i * 4] / 255),
  map = new THREE.CanvasTexture(cc);
 map.colorSpace = THREE.SRGBColorSpace;
 map.anisotropy = 8;
 return { map, normalMap: hNorm(N, h, 6), alphaTest: 0.5, roughness: 1 };
};
const PM = {
 bark: G => {
  const b = barkTex(G.sp);
  return { map: b.c, normalMap: b.n, normalScale: new THREE.Vector2(b.s, b.s) };
 },
 scan: G => {
  const b = scanBark(G.sp) || barkTex(G.sp);
  return { map: b.c, normalMap: b.n, normalScale: new THREE.Vector2(b.s, b.s) };
 },
 /* logs/stumps: the trees' scanned bark */ wood: () => ({ normalMap: propTex().wood, normalScale: new THREE.Vector2(0.8, 0.8) }),
 end: () => ({ map: propTex().ring }),
 snow: () => ({ normalMap: propTex().snow, normalScale: new THREE.Vector2(0.6, 0.6), roughness: 0.8 }),
 rock: () => rockMat(),
 log: () => scanMat('rough_wood'),
 plank: () => scanMat('wood_planks_grey'),
 metal: () => ({ roughness: 0.5, metalness: 0.5 }),
 plain: () => ({}),
 gwood: () => phSet('rough_wood', 2),
 twood: () => phSet('wood_table_worn', 1.5),
 paint: () => phSet('green_metal_rust', 2),
 steel: () => phSet('rusty_metal_02', 3),
 knit: () => phSet('knitted_fleece', 1, 1),
 carrot: () => carrotTex(),
 rune: G => (G.rt ??= runeTex(G.rune)),
 // lamp bulb: frosted; "Light on" makes it a warm emitter (the tracer samples it as an area light; the editor adds a point light in builders.prop)
 bulb: (G, on) => (on ? { roughness: 0.4, emissive: '#ffb468', emissiveIntensity: 40 } : { roughness: 0.4 })
};
const propMesh = (G, k, on) => {
 const m = new THREE.Mesh(
  G.g[k].clone(),
  k === 'glass'
   ? new THREE.MeshPhysicalMaterial({
      transmission: 1,
      roughness: 0.04,
      ior: 1.5,
      thickness: 0.004,
      color: '#e8eef0',
      ...(on && { emissive: '#ffcf9a', emissiveIntensity: 0.6 })
     })
   : new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9, ...PM[k](G, on) })
 );
 m.castShadow = m.receiveShadow = k !== 'rune';
 return m;
};
const KIND = {
 trees: {
  name: 'Trees',
  p: {
   preset: 'Ash Medium',
   count: 1,
   width: 0,
   depth: 0,
   seed: 1,
   scale: 1,
   vary: 0.25,
   lean: 5,
   twigs: 1.3,
   snow: 0.5,
   well: 1,
   bark: '#4b4640',
   leaves: false,
   leaf: '#56604a'
  }
 },
 model: { name: 'Model', p: { asset: '', scale: 1, pose: '', mirror: false } },
 person: { name: 'Person', p: { who: 'woman', pose: 'stand', mirror: false, tone: 0 } },
 group: { name: 'People', p: { variant: 'Mother and child', scale: 1, tone: 0 } },
 scatter: { name: 'Scatter', p: { type: 'dry grass', count: 300, width: 20, depth: 10, seed: 1, scale: 1, snow: 0.6, color: '#7a6c55' } },
 prop: { name: 'Prop', p: { type: 'fallen log', seed: 1, scale: 1, snow: 0.6 } },
 birds: { name: 'Birds', p: BIRDS_P },
 fence: { name: 'Fence', p: { style: 'wire fence', height: 1.2, spacing: 3, seed: 1, snow: 0.6 } },
 flight: { name: 'Flight path', p: { loop: false, id: '' } },
 trail: { name: 'Footprints', p: { length: 14, stride: 0.75, wander: 0.25, walkers: 1, seed: 1, color: '#c9d0d6', depth: 0.09, drag: 0.5, age: 0.15 } }
};
// terrain UV at a world point (bilinear on the arc-length UV grid), so snow meshes laid on the ground tile exactly like it
const uvAt = (x, z) => {
 const uv = terrain.geometry.attributes.uv,
  gx = Math.min(Math.max((x + 450) / 3, 0), 299.999),
  gz = Math.min(Math.max((z + 450) / 3, 0), 299.999),
  i = gx | 0,
  k = gz | 0,
  fx = gx - i,
  fz = gz - k,
  a = k * 301 + i,
  f = (c, j) => uv.getComponent(j, c);
 return [0, 1].map(j => (f(a, j) * (1 - fx) + f(a + 1, j) * fx) * (1 - fz) + (f(a + 301, j) * (1 - fx) + f(a + 302, j) * fx) * fz);
};
// tree wells: per trunk a snow ring that sinks to bare soil/needles at the trunk (a hollow: the ring rises from terrain level at the trunk to the snow-depth
// plateau, then the berm; the 3 m terrain grid can't be carved under a ≤6 m ring, so the hollow is relative to the surrounding snow), piles into a berm under the crown edge and a drift lobe
// downwind; plus the stand-wide debris below. W = [[x, z, crown radius, height]] in world space, returned geometry in o's space
let SCM,
 LSM = {},
 WELLM,
 LITM,
 LTRM,
 SPRM;
function wellGeo(W, con, k, seed, inv) {
 const r = mul(seed),
  S_ = [],
  L = [],
  TS = [],
  UN = NAT().un,
  wa = Math.atan2(0.87, -0.5),
  RG = 12,
  SG = 40,
  C = new THREE.Color();
 for (const [x, z, cr, h] of W) {
  const Rw = con ? Math.min(Math.max(cr * 0.55, 0.7), 4) : Math.min(Math.max(cr * 0.25, h * 0.06, 0.6), 2.2),
   rt = h / (con ? 70 : 60),
   hg = (con ? 0.45 * Math.min(1, 0.25 + Rw * 0.3) : 0.05) * k * (0.7 + r() * 0.6),
   pos = [],
   col = [],
   uv = [],
   id = [],
   bw = r() < (con ? 0.85 : 0.55) ? (con ? 0.1 + r() * 0.22 : 0.03 + r() * 0.17) : 0; // broadleaf: soft shallow bowl, feathered rim; conifer berm scales with the well (small trees: no hard-edged hump); bw: width of the bare contact band (0: snow right up to the bark)
  const hm = (con ? 0.32 : 0.08) * k * (0.7 + r() * 0.6) * Math.min(1.5, 0.6 + Rw * 0.4),
   surf = (px, pz, d, c) =>
    Ht(px, pz) +
    0.006 +
    hm * sstep(0.12, 0.8, d) * (1 - sstep(0.95, 1.55, d)) * (1 + 0.25 * Math.max(0, c)) +
    hg * (1 + 0.5 * Math.max(0, c) ** 2) * sstep(0.22, 0.8, d) * (1 - sstep(1, 1.5, d)) * (1 + 0.3 * noise(px * 0.9 + 17, pz * 0.9));
  for (let j = 0; j <= RG; j++)
   for (let s = 0; s < SG; s++) {
    const t = (s / SG) * 6.2832,
     c = Math.cos(t - wa),
     u = (j / RG) ** 1.7,
     rad = rt * 0.7 + u * (Rw * 1.55 - rt * 0.7),
     st = 1 + 1 * Math.max(0, c) ** 2,
     px = x + Math.cos(t) * rad * st,
     pz = z + Math.sin(t) * rad * st,
     d = rad / Rw,
     nz = noise(px * 2.3, pz * 2.3);
    pos.push(px, surf(px, pz, d, c) - (j === RG ? 0.05 : 0), pz);
    uv.push(...uvAt(px, pz)); // outer rim tucks under the terrain: no visible edge where the grid's triangles and Ht disagree
    const e = rad - rt,
     soil = C.setRGB(0.15 + r() * 0.08, 0.11 + r() * 0.03, 0.08),
     m = bw ? (con ? 0.3 : 0) + (con ? 0.7 : 1) * sstep(bw * 0.3, bw, e + nz * 0.03) : 1; // snow stays white: only a narrow band of earth/needles right at the trunk (a few cm .. ~30 cm, not on every tree); the bowl reads through shading alone
    C.lerp(new THREE.Color(1, 1, 1), m);
    if (UN) {
     const gy = UN * (con ? 0.16 : 0.05) * sstep(1.3, 0.4, d);
     C.setRGB(C.r * (1 - gy * 0.85), C.g * (1 - gy * 0.95), C.b * (1 - gy * 1.1));
    }
    col.push(C.r, C.g, C.b); // nature details: thinner, greyer snow under the crown
    if (j < RG) {
     const a = j * SG + s,
      b = j * SG + ((s + 1) % SG);
     id.push(a, b, a + SG, b, b + SG, a + SG);
    }
   }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(id);
  g.computeVertexNormals();
  S_.push(g);
  TS.push({ x, z, Rw, surf, R: con ? Math.max(Rw * 1.1, 1) : Math.max(cr * 0.8, 1) });
 }
 // stand-wide debris: litter patches, twigs, fallen sprays, lichen, cones and grass, scattered from every tree's drip line (denser under the crown edge, shifted and stretched
 // downwind) and gated by a world-space patch mask, in clumps; neighbouring trees' litter overlaps, so there are no rings around trunks. Twigs and cones follow the well surfaces
 const wx = Math.cos(wa),
  wz = Math.sin(wa),
  TG = new Map(),
  gk = (a, b) => a + ',' + b;
 for (const t of TS) {
  const q = gk(Math.floor(t.x / 8), Math.floor(t.z / 8));
  (TG.get(q) ?? TG.set(q, []).get(q)).push(t);
 }
 const hAt = (px, pz) => {
  let m = Ht(px, pz) + 0.006;
  const cx = Math.floor(px / 8),
   cz = Math.floor(pz / 8);
  for (let a = -1; a <= 1; a++)
   for (let b = -1; b <= 1; b++)
    for (const t of TG.get(gk(cx + a, cz + b)) ?? []) {
     const dx = px - t.x,
      dz = pz - t.z,
      d = Math.hypot(dx, dz);
     if (d < t.Rw * 1.55) m = Math.max(m, t.surf(px, pz, d / t.Rw, (dx * wx + dz * wz) / (d || 1)));
    }
  return m;
 };
 const mask = (px, pz) => sstep(-0.15, 0.45, noise(px * 0.31 + 5, pz * 0.31) * 0.65 + noise(px * 1.1 + 9, pz * 1.1) * 0.35);
 const drop = (t, reach = 1) => {
  for (let i = 0; i < 12; i++) {
   const a = r() * 6.283,
    d = Math.sqrt(r()) * 2.1 * reach,
    u = d * Math.cos(a) * 1.4 + 0.5,
    v = d * Math.sin(a),
    px = t.x + (u * wx - v * wz) * t.R,
    pz = t.z + (u * wz + v * wx) * t.R;
   if (r() < sstep(0.08, 0.4, d) * (1 - sstep(0.95, 2.1, d)) * mask(px, pz)) return [px, pz];
  }
  return null;
 };
 const near = ([px, pz], s) => [px + (r() - 0.5) * 2 * s, pz + (r() - 0.5) * 2 * s],
  SNC = [0.8, 0.82, 0.85],
  sn = Math.min(1, k * 0.8),
  mx3 = (a, b, f) => a.map((v, i) => v + (b[i] - v) * f),
  BARK = [
   [0.2, 0.16, 0.13],
   [0.27, 0.23, 0.19],
   [0.14, 0.11, 0.09],
   [0.33, 0.29, 0.25]
  ];
 const twig = ([px, pz], len, rad) => {
  const B = bld(),
   col = BARK[(r() * 4) | 0].map(v => v * (0.85 + r() * 0.3)); // curved, forked, tapered; one end often sunk in the snow; snow dusting on the top side
  const limb = (x0, z0, a, Ln, r0, dep) => {
   const n = Math.max(3, Math.round(Ln / 0.06)),
    c = [],
    bur = r() < 0.55 ? r() * 3 : 0,
    bend = (r() - 0.5) * 1.2;
   for (let i = 0; i <= n; i++) {
    const f = i / n;
    if (i) {
     a += bend / n + (r() - 0.5) * 0.3;
     x0 += (Math.cos(a) * Ln) / n;
     z0 += (Math.sin(a) * Ln) / n;
    }
    const rr = r0 * (1 - 0.7 * f) + 0.0008;
    c.push(new THREE.Vector3(x0, hAt(x0, z0) + rr * (0.7 - bur * Math.max(0, 1 - f * 2.5)), z0));
   }
   B.tube(
    c,
    i => r0 * (1 - (0.7 * i) / n) + 0.0008,
    r0 > 0.006 ? 5 : 4,
    (i, nn) =>
     mx3(
      col.map(v => v * (i === n ? 0.8 : 1)),
      SNC,
      sn * sstep(0.4, 0.95, nn.y) * (0.3 + 0.7 * r())
     )
   );
   if (dep < 2)
    for (let i = 1; i < n; i++)
     if (r() < 0.3) limb(c[i].x, c[i].z, a + (r() < 0.5 ? 1 : -1) * (0.4 + r() * 0.7), Ln * (0.2 + r() * 0.35), r0 * (1 - (0.7 * i) / n) * 0.7, dep + 1);
  };
  limb(px, pz, r() * 6.283, len, rad, 0);
  return B.geo();
 };
 const cone = ([px, pz], core) => {
  const s = 0.8 + r() * 0.5,
   e = core
    ? new THREE.CylinderGeometry(0.005, 0.007, 0.05 * s, 5).rotateX(Math.PI / 2)
    : new THREE.SphereGeometry(1, 8, 6).scale(0.021 * s, 0.021 * s, 0.05 * s),
   P = e.attributes.position; // spruce cone (scales jittered) or a squirrel-stripped core
  if (!core)
   for (let i = 0; i < P.count; i++) {
    const f = 1 + (r() - 0.5) * 0.18;
    P.setXYZ(i, P.getX(i) * f, P.getY(i) * f, P.getZ(i));
   }
  e.rotateX((r() - 0.5) * 0.5)
   .rotateY(r() * 6.283)
   .translate(px, hAt(px, pz) + (core ? 0.002 : 0.006 * s), pz);
  delete e.attributes.uv;
  e.computeVertexNormals();
  const N = e.attributes.normal,
   cc = core ? [0.36, 0.26, 0.16] : [0.24, 0.15, 0.085].map(v => v * (0.8 + r() * 0.4));
  e.setAttribute(
   'color',
   new THREE.Float32BufferAttribute(Array.from({ length: P.count }, (_, i) => mx3(cc, SNC, core ? 0 : sn * 0.6 * sstep(0.6, 0.95, N.getY(i)))).flat(), 3)
  );
  return e;
 };
 const lichen = ([px, pz]) => {
  const B = bld(),
   y = hAt(px, pz),
   pale = r() < 0.6,
   cc = pale ? [0.55, 0.6, 0.48] : [0.16, 0.15, 0.13]; // fallen beard lichen tuft: a tangle of fine strands (pale Usnea or dark Bryoria)
  for (let s = 0, n = (6 + r() * 6) | 0; s < n; s++) {
   let a = r() * 6.283,
    X = px,
    Z = pz;
   const c = [new THREE.Vector3(X, y + 0.004, Z)];
   for (let i = 0; i < 4; i++) {
    a += (r() - 0.5) * 1.4;
    X += Math.cos(a) * 0.018;
    Z += Math.sin(a) * 0.018;
    c.push(new THREE.Vector3(X, y + 0.004 + r() * 0.012, Z));
   }
   B.tube(
    c,
    () => 0.0012,
    3,
    () => cc.map(v => v * (0.85 + r() * 0.3))
   );
  }
  return B.geo();
 };
 const DP = [],
  DU = [],
  DC = [],
  DT = [],
  DI = [],
  SP = [],
  SU = [],
  SC = [],
  SI = [];
 const patch = ([px, pz], s, q) => {
  const a = r() * 6.283,
   ca = Math.cos(a),
   sa = Math.sin(a),
   sx = s * (0.7 + r() * 0.6),
   v0 = DP.length / 3,
   t = 0.85 + r() * 0.15; // litter patch: 4×4 vertices draped on the well / terrain surface
  for (let j = 0; j < 4; j++)
   for (let i = 0; i < 4; i++) {
    const lx = (i / 3 - 0.5) * sx,
     ly = (j / 3 - 0.5) * s,
     X = px + ca * lx + sa * ly,
     Z = pz + sa * lx - ca * ly;
    DP.push(X, hAt(X, Z) + 0.009, Z);
    DU.push(((q & 3) + i / 3) / 4, 1 - ((q >> 2) + 1 - j / 3) / 4);
    DC.push(t, t, t);
    DT.push(ca, 0, sa, 1);
   }
  for (let j = 0; j < 3; j++)
   for (let i = 0; i < 3; i++) {
    const g = v0 + j * 4 + i;
    DI.push(g, g + 1, g + 4, g + 1, g + 5, g + 4);
   }
 };
 const spray = ([px, pz]) => {
  const a = r() * 6.283,
   d = [Math.cos(a), Math.sin(a)],
   sd = [-d[1], d[0]],
   len = 0.22 + r() * 0.25,
   wid = len * 0.75,
   q = (r() * 4) | 0,
   fl = r() < 0.5 ? 1 : -1,
   v0 = SP.length / 3,
   old = r() < 0.4 ? 0.5 + r() * 0.5 : 0,
   cc = mx3([0.9, 1, 0.9], [1.25, 0.8, 0.45], old); // a spray knocked off by wind: V-folded needle card lying on the snow, the tip lifting a little; older ones gone rusty
  [
   [-0.5, 0],
   [0, 0],
   [0.5, 0],
   [-0.5, 1],
   [0, 1],
   [0.5, 1]
  ].forEach(([x, y]) => {
   const X = px + d[0] * y * len + sd[0] * x * wid,
    Z = pz + d[1] * y * len + sd[1] * x * wid;
   SP.push(X, hAt(X, Z) + 0.006 + (x ? 0 : 0.02 * y) + 0.03 * y * y, Z);
   SU.push((fl * x + 0.5) / 4 + q / 4, y);
   SC.push(...cc);
  });
  SI.push(...[0, 1, 4, 0, 4, 3, 1, 2, 5, 1, 5, 4].map(i => v0 + i));
  L.push(twig([px, pz], len * 0.4, 0.003));
 };
 for (const t of TS) {
  const A = Math.min(4, t.R / 1.5);
  if (UN)
   for (let n = Math.round(UN * (con ? 1.6 : 0.7) * t.R * t.R * (0.6 + r() * 0.8)); n-- > 0;) {
    const p = drop(t);
    if (p) patch(p, 0.5 + r() * 0.7, con ? (r() * 12) | 0 : 12 + ((r() * 4) | 0));
   }
  for (let n = Math.round(k * (con ? 3.5 : 1.5) * A * (0.5 + r())); n-- > 0;) {
   const p = drop(t, 1.15);
   if (p) for (let m = 1 + ((r() * 3) | 0); m-- > 0;) L.push(twig(near(p, 0.35), 0.1 + r() ** 1.6 * 0.55, 0.003 + r() * 0.006));
  }
  if (con)
   for (let n = Math.round(k * 1.6 * A * (0.3 + r())); n-- > 0;) {
    const p = drop(t, 0.8);
    if (p) for (let m = 2 + ((r() * 4) | 0); m-- > 0;) L.push(cone(near(p, 0.25), r() < 0.15));
   }
  if (UN && con)
   for (let n = Math.round(UN * 1.2 * A * r() * 1.5); n-- > 0;) {
    const p = drop(t, 1.3);
    if (p) spray(p);
   }
  if (UN && r() < UN * 0.35 * A) {
   const p = drop(t, 1.2);
   if (p) L.push(lichen(p));
  }
  for (let n = Math.round((con ? 2 : 3.5) * k * (0.4 + r())); n-- > 0;) {
   const p = drop(t, 0.9);
   if (p)
    for (let m = 1 + (r() < 0.4); m-- > 0;) {
     const [px, pz] = near(p, 0.3),
      s = 0.7 + r() * 0.6;
     L.push(
      grassGeo(r, r() < 0.6, 0.4, C.setRGB(0.36 + r() * 0.06, 0.3, 0.21))
       .scale(s, s, s)
       .rotateY(r() * 6.2832)
       .translate(px, hAt(px, pz) - 0.01, pz)
     );
    }
  }
 }
 const mk = (P, U, Cc, I, T) => {
  if (!I.length) return null;
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(U, 2));
  g.setAttribute('color', new THREE.Float32BufferAttribute(Cc, 3));
  g.setIndex(I);
  g.computeVertexNormals();
  if (T) g.setAttribute('tangent', new THREE.Float32BufferAttribute(T, 4));
  return g;
 };
 const out = [mergeGeometries(S_), L.length && mergeGeometries(L), mk(DP, DU, DC, DI, DT), mk(SP, SU, SC, SI)].map(g => g && g.applyMatrix4(inv));
 WELLM ??= Object.assign(snowMat.clone(), { vertexColors: true });
 LITM ??= new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9 });
 LTRM ??= new THREE.MeshStandardMaterial({ map: litterAtlas().map, normalMap: litterAtlas().nor, alphaTest: 0.5, vertexColors: true, roughness: 0.92 });
 SPRM ??= new THREE.MeshStandardMaterial({ map: needleTex(), alphaTest: 0.5, side: THREE.DoubleSide, vertexColors: true, roughness: 0.85 });
 return out;
}
// snowN slopes box-filtered to 256² (1.2 cm, its ripples without the aliasing grains) for baking into footprint patch normals: [-du, -dv] tilt per texel
let SNL;
const snowSlope = () =>
 (SNL ??= (() => {
  const N = 2048,
   d = snowN.image.getContext('2d').getImageData(0, 0, N, N).data,
   o = new Float32Array(256 * 256 * 2);
  for (let j = 0; j < N; j++)
   for (let i = 0; i < N; i++) {
    const q = (j * N + i) * 4,
     b = Math.max(0.05, d[q + 2] / 127.5 - 1),
     k = ((j >> 3) * 256 + (i >> 3)) * 2;
    o[k] += (d[q] / 127.5 - 1) / b / 64;
    o[k + 1] += (d[q + 1] / 127.5 - 1) / b / 64;
   }
  return o;
 })());
const builders = {
 trees(o, p) {
  const hw = (REAL[p.preset] ?? 12) * p.scale,
   hq = hw < 3 ? 10 : 2,
   hh = Math.abs(p.scale - 1) > 0.15 && p.scale > 0 ? Math.max(0.2, Math.round(hw * hq) / hq) : 0;
  const r = mul(p.seed * 999 + 7),
   N = p.pts?.length ?? p.count,
   V = Math.min(Math.max(N, 1 + (p.pts?.reduce((m, t) => Math.max(m, t[6] < 100 ? t[6] : -1), -1) ?? -1)), /^Pine/.test(p.preset) ? 12 : 16),
   bc =
    TEX.bark.map || scanBark(p.preset.split(' ')[0])
     ? null
     : new THREE.Color(
        p.bark === KIND.trees.p.bark && /^(Aspen|Birch|Beech|Hornbeam)/.test(p.preset) ? (/^(As|Bi)/.test(p.preset) ? '#d9d5cc' : '#8c8a84') : p.bark
       );
  // dead snags, recorded in pts as shape 100+n: 0/1 bare snapped top, 2 weathered grey trunk with broken stubs (conifer: jagged snap), 3 dead and unbroken, leaning 15-35 deg into a neighbour's crown (N > 14)
  const SGK = /^(Ash|Oak|Aspen|Alder|Beech|Hornbeam|Birch|Pine) /.test(p.preset),
   SG0 = Math.max(N > 4 ? 1 + (N > 14) : 0, ...(p.pts ?? []).map(t => (t[6] >= 100 && t[6] < 200 ? t[6] - 99 : 0))),
   NSG0 = SGK ? SG0 : 0,
   /* NSG0: the old snag count, kept so juvenile seeds (and old saves) don't shift */ NSG = SGK ? Math.max(N > 4 ? 1 + (N > 14) + 2 * (N > 10) : 0, SG0) : 0,
   NJ = /^(Ash|Oak|Aspen|Alder|Beech|Hornbeam|Birch) /.test(p.preset) && hw > 4.5 && (N > 4 || p.pts?.some(t => t[6] >= 200)) ? 3 : 0,
   HJ = [1.9, 2.9, 3.9].map((x, n) => Math.round(Math.min(x, hw * [0.3, 0.42, 0.55][n]) * 10) / 10), // NJ juveniles grown at their own height (true young form, not a shrunk adult): a multi-stem bush and two saplings
   EC = N > 4 && V > 1 && NJ,
   G = [...Array(V + NSG + NJ)].map((_, i) =>
    treeGeo(
     p.preset,
     p.seed + (i >= V + NSG ? i - NSG + NSG0 : i >= V + 2 ? i + 40 : i) * 17,
     i < V ? p.twigs : i < V + NSG ? -Math.max(p.twigs, 0.01) : p.twigs,
     p.snow,
     bc,
     i < V + NSG ? hh : HJ[i - V - NSG],
     i >= V + 2 && i < V + NSG ? i - V + 1 : EC && i < V ? 1 + ((i + 1) % 2) : 0
    )
   ),
   /* EC: odd variants grow as stand-edge trees, even ones as interior trees */ M = G.map(() => []),
   Mn = G.map(() => []),
   HN = G.map(
    (g, i) =>
     (i >= V + NSG ? HJ[i - V - NSG] / p.scale : hh ? hh / p.scale : (REAL[p.preset] ?? 12)) /
     (i < V || i >= V + NSG ? (g.b.boundingBox ?? (g.b.computeBoundingBox(), g.b.boundingBox)).max.y : hh || (REAL[p.preset] ?? 12))
   );
  if (!N) return;
  windG(G, bc, p.snow ?? 0.5); // nature details: wind plastering
  const bt = scanBark(p.preset.split(' ')[0]) || barkTex(p.preset.split(' ')[0]),
   bark = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.95,
    map: bt.c,
    normalMap: bt.n,
    normalScale: new THREE.Vector2(bt.s, bt.s),
    ...(bt.a && { aoMap: bt.a, roughnessMap: bt.a, roughness: 1 }),
    /* Pine (a spruce) wears the grey-brown fir scan: no tint */ ...TEX.bark
   });
  ['map', 'normalMap', 'roughnessMap'].forEach(ch => TEX.bark[ch]?.repeat.set(2, 1.5)); // branch uv v is metric (square texels), not 0..1 per section
  const leaf =
    p.leaves &&
    new THREE.MeshPhysicalMaterial({
     userData: { leaf: /^(Pine|Spruce|Fir)/.test(p.preset) },
     color: p.leaf,
     map: G[0].map,
     ...(G[0].map?.userData.nor && { normalMap: G[0].map.userData.nor, normalScale: new THREE.Vector2(0.8, 0.8) }),
     alphaTest: /^Pine/.test(p.preset) ? 0.35 : 0.5,
     side: THREE.DoubleSide,
     roughness: 0.85,
     vertexColors: !!G[0].l?.attributes.color,
     sheen: /^Pine/.test(p.preset) ? 0 : 0.4,
     sheenRoughness: 0.6,
     sheenColor: '#8a9a5c'
    }),
   rc = mul(p.seed * 13 + 1);
  const inv = o.matrixWorld.clone().invert(),
   q = new THREE.Quaternion(),
   v = new THREE.Vector3(),
   Y = new THREE.Vector3(0, 1, 0),
   W = [],
   rk = mul(p.seed * 7 + 3),
   DZ = Math.max(p.depth, p.width * 0.2),
   C =
    !p.pts &&
    N > 3 &&
    ((n, g = Math.sqrt((p.width * DZ) / n) * 0.55, A = []) => {
     for (let t = 0; A.length < n && t < n * 30; t++) {
      const c = [(rk() - 0.5) * p.width, (rk() - 0.5) * DZ, 0.7 + rk() * 0.5];
      if (A.every(a => Math.hypot(a[0] - c[0], a[1] - c[1]) > g * (0.2 + rk() * 0.8))) A.push(c);
     }
     A.forEach(a => a.push(0.2 + rk() ** 2 * 2.5));
     return A.length ? A : [[0, 0, 1, 1]];
    })(Math.max(2, Math.round(N / (3.5 + rk() * 3.5)))),
   CWs = C && C.reduce((a, c) => a + c[3], 0),
   pick = () => {
    let w = rk() * CWs,
     q = 0;
    while (q < C.length - 1 && (w -= C[q][3]) > 0) q++;
    return C[q];
   }; // uneven clump sizes (weight c[3]): a big group, a pair, a lone tree, wide gaps // trees grow in clumps (a dominant tree + smaller ones, each clump its own age/size), irregular gaps, staggered in depth even in a narrow layer
  const T = []; // per tree [x, z, size, turn, lean dir, lean, shape, jx, jy, jz] (local): frozen into p.pts on the first single-tree edit, then read back instead of the random draws
  const P0 = [];
  for (let i = 0; i < N; i++) {
   // positions first, so each tree's size can follow its neighbourhood
   const f = p.pts?.[i]?.length > 2 && p.pts[i],
    c = C && (i < C.length || rk() > 0.14) && (i < C.length ? C[i] : pick()),
    ca = rk() * 6.283,
    cd = 0.6 + rk() ** 1.7 * 5,
    dz = DZ * 0.75; // ~1/7 stand alone between clumps; satellites crowd in (crowns overlap) and scatter deeper than wide
   v.set(
    ...(p.pts
     ? [p.pts[i][0], 0, p.pts[i][1]]
     : c
       ? (r(),
         r(),
         i < C.length ? [c[0], 0, c[1]] : [c[0] + Math.cos(ca) * cd, 0, Math.min(dz, Math.max(-dz, c[1] + Math.sin(ca) * cd * 2 + (rk() - 0.5) * DZ * 0.3))])
       : [(r() - 0.5) * p.width, 0, (r() - 0.5) * p.depth])
   ).applyMatrix4(o.matrixWorld);
   v.y = H(v.x, v.z) - 0.08;
   const wx = v.x,
    wz = v.z;
   v.applyMatrix4(inv);
   P0.push([v.clone(), wx, wz, f, c]);
  }
  // clump centrality (neighbour density within ~a crown spacing): big old trees mid-clump, young ones at the edges and in the gaps, never a giant beside a sapling at random
  const YAW = new THREE.Euler().setFromRotationMatrix(o.matrixWorld, 'YXZ').y,
   OD = i => {
    let x = 0,
     z = 0;
    for (const [, u, w] of P0) {
     const dx = P0[i][1] - u,
      dz = P0[i][2] - w,
      e = Math.exp(-(dx * dx + dz * dz) / (RN * RN * 4));
     x += dx * e;
     z += dz * e;
    }
    const cy = Math.cos(YAW),
     sy = Math.sin(YAW),
     lx = x * cy - z * sy,
     lz = x * sy + z * cy;
    return [-lx, lz];
   }; // OD: away from the neighbours, in the layer frame, as atan2 args giving the lean axis angle (tilt goes along (-sin la, cos la))
  const RN = Math.max(2.5, hw * 0.3),
   CE = P0.map(([, x, z]) => P0.reduce((a, [, u, w]) => a + Math.exp(-((x - u) ** 2 + (z - w) ** 2) / (RN * RN)), 0)),
   ce0 = Math.min(...CE),
   ce1 = Math.max(...CE);
  for (let i = 0; i < N; i++) {
   const [vv, wx, wz, f, c] = P0[i],
    ce = ce1 - ce0 > 0.3 ? (CE[i] - ce0) / (ce1 - ce0) : 0.5;
   v.copy(vv);
   const ty = !f && N > 4 ? rk() : 1,
    yj = !f && NJ && ty >= 0.07 && ty < 0.2 + 0.25 * (1 - ce),
    s = f
     ? f[6] >= 200 && NJ
       ? V + NSG + Math.min(f[6] - 200, NJ - 1)
       : f[6] >= 100 && NSG
         ? V + Math.min(f[6] - 100, NSG - 1)
         : f[6] % V
     : NSG && ty < 0.07
       ? V + (i % NSG)
       : yj
         ? V + NSG + (ce < 0.45 && rk() < 0.55 ? 0 : 1 + ((rk() * 2) | 0))
         : EC
           ? (b => (b % 2 === +(ce < 0.4) ? b : b + 1 < V ? b + 1 : b - 1))(i % V)
           : i % V; // crowding picks the shape class // juveniles: bushes at clump edges, saplings in gaps // ~7% dead snags, saplings (more of them in gaps and at clump edges)
   const k = f
     ? f[2]
     : s >= V
       ? 0.75 + rk() * 0.4
       : Math.min(
          1.45,
          Math.exp((0.3 * p.vary + (N > 4 ? 0.2 : 0)) * (u => Math.log(u / (1 - u)))(0.01 + 0.98 * r())) *
           (c ? c[2] : 1) *
           (N > 4 ? 0.6 + 0.55 * ce : 1) *
           (ty < 0.09 + 0.16 * (1 - ce) ? 0.2 + rk() * 0.25 : 1)
         ),
    sc = p.scale * HN[s] * k,
    LN =
     !f &&
     NSG > 3 &&
     s === V + 3 &&
     ((h, b = null, e = 0.25 * h) => {
      for (let q = 0; q < N; q++)
       if (q !== i) {
        const u = P0[q][0],
         d = Math.hypot(u.x - vv.x, u.z - vv.z),
         x = Math.abs(d - 0.4 * h);
        if (x < e) ((e = x), (b = [u.x - vv.x, u.z - vv.z, d]));
       }
      return b && [Math.atan2(-b[0], b[1]), Math.asin(Math.min(0.574, Math.max(0.259, (0.92 * b[2]) / h)))];
     })(sc * G[s].b.boundingBox.max.y),
    /* LN: the leaning dead tree falls toward the neighbour about .4 h away, 15-35 deg, its top ending in that crown */ la = f
     ? f[4]
     : (a => (LN ? LN[0] : a))(EC && ce < 0.4 ? (r(), Math.atan2(...OD(i))) : r() * 6.283),
    lt = f ? f[5] : (a => (LN ? LN[1] : a))((r() * 2 - 1) * p.lean * D2R + (EC && ce < 0.4 && s < V ? (2 + 5 * (1 - ce / 0.4)) * D2R : 0)),
    ro = f ? f[3] : -YAW + (r() * 2 - 1) * 25 * D2R,
    /* spin within +-25 deg of the layer's world frame: the baked windward snow and north-side moss stay put; stand-edge trees lean out toward the open side */ j =
     f ? f.slice(7, 10) : [0.9 + r() * 0.2, 0.85 + r() * 0.3, 0.9 + r() * 0.2],
    bb = G[s].b.boundingBox;
   W.push([wx, wz, sc * Math.max(bb.max.x, -bb.min.x, bb.max.z, -bb.min.z), sc * bb.max.y]);
   T.push(
    [v.x, v.z, k, ro, la, lt]
     .map((x, n) => +x.toFixed(n < 2 ? 3 : 5))
     .concat(
      s < V ? s : s < V + NSG ? 100 + s - V : 200 + s - V - NSG,
      j.map(x => +x.toFixed(4))
     )
   );
   q.setFromAxisAngle(Y, ro).premultiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(Math.cos(la), 0, Math.sin(la)), lt));
   M[s].push(new THREE.Matrix4().compose(v, q, new THREE.Vector3(sc * j[0], sc * j[1], sc * j[2])));
   if (Math.hypot(wx - pcam.position.x, wz - pcam.position.z) < 35) Mn[s].push(M[s].at(-1)); // close enough to photograph: real snow clumps
  }
  const tsp = p.preset.split(' ')[0],
   tsn = (p.snow ?? 0.5) > 0.05,
   tw = twigTex(tsp, tsn),
   twP = tsn ? twigTex(tsp, false) : tw,
   far = m => m && (m.userData.far ??= Object.assign(m.clone(), { alphaTest: 0.02, alphaHash: true })),
   twF = far(twP),
   twS = far(tw); // far twig cards: plain (rimless) texture, hashed alpha: the mip-averaged ~5% twig coverage stays a grey haze instead of failing alphaTest .5 and vanishing
  G.forEach((g, i) =>
   [
    [g.b, bark],
    ...(g.t ? [[g.t, twP]] : []),
    ...(g.ts ? [[g.ts, tw]] : []),
    ...(g.d
     ? [
        [
         g.d,
         (DLM ??= new THREE.MeshStandardMaterial({
          map: dryLeafTex(),
          alphaTest: 0.5,
          side: THREE.DoubleSide,
          roughness: 0.8,
          emissive: '#3a2410',
          emissiveIntensity: 0.25
         }))
        ]
       ]
     : []),
    ...(g.s
     ? [
        [g.s, (TSNOW ??= sssMat(new THREE.MeshPhysicalMaterial({ color: '#f3f5f8', roughness: 0.85, sheen: 0.1, sheenRoughness: 0.7, sheenColor: '#dde8f3' })))]
       ]
     : []),
    ...(leaf
     ? [
        [g.l, leaf],
        ...(g.ls
         ? [
            [
             g.ls,
             (LSM[p.leaf] ??= new THREE.MeshPhysicalMaterial({
              userData: { leaf: 1 },
              map: snowNeedleTex(p.leaf),
              alphaTest: 0.2,
              side: THREE.DoubleSide,
              roughness: 0.85,
              sheen: 0.1,
              sheenRoughness: 0.7,
              sheenColor: '#dde8f3'
             }))
            ]
           ]
         : []),
        ...(g.sc
         ? [
            [
             g.sc,
             (SCM ??= new THREE.MeshPhysicalMaterial({
              color: '#f3f5f8',
              map: snowCardTex(),
              alphaTest: 0.5,
              side: THREE.DoubleSide,
              roughness: 0.85,
              sheen: 0.1,
              sheenRoughness: 0.7,
              sheenColor: '#dde8f3'
             })),
             Mn[i]
            ]
           ]
         : [])
       ]
     : [])
   ].forEach(([geo, mat, L = M[i]]) => {
    // editor-only LOD (the path tracer always gets the full trees): cards thinned and tubes/snow simplified past ~70 m at 50 mm
    if (!L.length || !geo.attributes.position.count) return;
    const a = mat === bark || mat === leaf || mat === tw || mat === twP ? 0.3 : 0.12,
     C = L.map(() => {
      const v = 1 - a / 2 + a * rc(),
       h = a > 0.2 ? (rc() - 0.5) * 0.08 : 0;
      return new THREE.Color(v * (1 + h), v, v * (1 - h));
     }); // per-tree tint on every part (snow only faintly)
    lodInst(o, geo, mat, L, false, {
     k: 2,
     C,
     lod: mat === bark ? woodLOD : mat.alphaTest ? cardLOD : mat === TSNOW ? g => g : null,
     /* limb snow never simplified: meshopt flattened it into ribbons floating off the woodLOD limbs */ vox:
      mat !== bark ||
      (() =>
       voxTree(
        g.b,
        [
         [g.t, twP],
         [g.ts, tw],
         [g.l, leaf],
         [g.ls, LSM[p.leaf]],
         [g.s, TSNOW],
         [g.d, DLM]
        ].filter(([a, m]) => m && a?.attributes.position.count)
       )),
     ...((mat === tw || mat === twP) && { tb: mat }),
     ...(mat === tw && { mats: [tw, twS, twS] }),
     ...(mat === twP && mat !== tw && { mats: [twP, twF, twF] })
    }); // far levels keep each set's own texture (snowy or plain), hashed alpha
   })
  );
  if (N > 4 && p.scale > 0.45) {
   // deadwood: a few fallen logs, ~5% stumps and branch litter among the stand (the placeable props), half sunk in the snow
   const rd = mul(p.seed * 53 + 11),
    ws = new THREE.Vector3().setFromMatrixScale(o.matrixWorld).x || 1,
    sn = Math.min(1, (p.snow ?? 0.5) * 2),
    put = (type, d0, d1) => {
     const t = (rd() * N) | 0,
      a = rd() * 6.283,
      dd = d0 + rd() * (d1 - d0),
      x = P0[t][1] + Math.cos(a) * dd,
      z = P0[t][2] + Math.sin(a) * dd,
      key = type + '|' + (1 + ((rd() * 6) | 0)) + '|' + sn;
     let G = propC.get(key);
     if (!G) {
      G = propMake(type, +key.split('|')[1], sn);
      propC.set(key, G);
     }
     let lo = H(x, z);
     for (let k = 0; k < 6; k++) lo = Math.min(lo, H(x + Math.cos(k * 1.05) * G.r * 0.6, z + Math.sin(k * 1.05) * G.r * 0.6));
     const ps = new THREE.Vector3(x, lo - (type === 'tree stump' ? 0.02 : 0.06), z).applyMatrix4(inv),
      ry = rd() * 6.283,
      sc = (0.8 + rd() * 0.4) / ws; // meshes straight under the layer (its clear() expects meshes)
     for (const k in G.g) {
      const m = Object.assign(new THREE.Mesh(G.g[k], new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9, ...PM[k](G) })), {
       castShadow: true,
       receiveShadow: true
      });
      m.position.copy(ps);
      m.rotation.y = ry;
      m.scale.setScalar(sc);
      o.add(m);
     }
    };
   for (let q = Math.round(N / 14 + rd() * 1.2); q-- > 0;) put('fallen log', 1.5, 6);
   for (let q = Math.round(N * 0.05 + rd() * 0.7); q-- > 0;) put('tree stump', 2, 7);
   for (let q = Math.round(N / 6 + (rd() * N) / 6); q-- > 0;) put('broken branch', 0.6, 4);
  }
  o.userData.T = T;
  o.userData.W = W;
  o.userData.wp = p;
  wells(o); // tree wells, + litter (nature details)
 },
 person(o, p) {
  // own footprints leading up from behind, the last two under the feet (pose, mirror); sized from the figure: step .42 h, shoe .15 h, track ±9 cm (less for a child); figure sunk .6 × print depth
  p.who = whoOf(p.who);
  addPerson(o, p.who, p.pose, p.mirror, 0, 0, 0, 1, p.tone);
  const rig = personRig(p.who),
   h = rig?.height || (p.who === 'child' ? 1.15 : 1.75),
   k = Math.min(1, h / 1.75),
   d = KIND.trail.p.depth * k;
  o.children.at(-1).position.y -= d * 0.6;
  builders.trail(o, {
   ...KIND.trail.p,
   length: 5,
   seed: o.userData.uid ?? 1,
   stride: 0.42 * h,
   shoe: 0.15 * h,
   side: 0.09 * k,
   depth: d,
   feet: rig && footAt(rig, p.pose, p.mirror, h)
  });
 },
 group(o, p) {
  for (const [w, x, z, r = 0, sc = 1] of GROUPS[p.variant] ?? []) {
   if (w !== 'tree') {
    const m = mem(w);
    addPerson(o, m.who, m.pose, m.mirror, x, z, r, sc * p.scale, p.tone);
    continue;
   }
   const t = new THREE.Group();
   t.position.set(x, 0, z);
   o.add(t);
   t.updateMatrixWorld(true);
   builders.trees(t, { ...KIND.trees.p, preset: 'Ash Large', count: 1, scale: 0.5 * sc, seed: (3 + x * 7) | 0 });
  }
 },
 model(o, p) {
  const src = MODELS.get(p.asset);
  if (!src) {
   const m = new THREE.Mesh(new THREE.BoxGeometry(0.5, 1.7, 0.5).translate(0, 0.85, 0), new THREE.MeshStandardMaterial({ color: '#555' }));
   return o.add(m);
  } // placeholder until the file is imported
  const rig = p.pose && modelRig(p.asset);
  if (rig) return o.add(meshGroup(posed('asset:' + p.asset, rig, p.pose, p.mirror), 0, p.scale)); // posed: baked like the people
  const m = SkeletonUtils.clone(src);
  m.scale.setScalar(p.scale);
  m.traverse(c => c.isMesh && (c.castShadow = c.receiveShadow = true));
  o.add(m);
 },
 // one mesh per material from the (type, seed, snow) cache; sunk to the lowest ground point under its footprint so it never floats on a slope
 prop(o, p) {
  const key = p.type + '|' + p.seed + '|' + p.snow;
  let G = propC.get(key);
  if (!G) {
   G = propMake(p.type, p.seed, p.snow);
   propC.set(key, G);
   if (propC.size > 80) propC.delete(propC.keys().next().value);
  }
  const s = o.scale.x,
   R = G.r * p.scale * s;
  let lo = Ht(o.position.x, o.position.z);
  for (let k = 0; k < 8; k++) lo = Math.min(lo, Ht(o.position.x + Math.cos(k * 0.785) * R, o.position.z + Math.sin(k * 0.785) * R));
  const on = !!(p.light && G.lt),
   y = Math.max(-0.5, lo - o.position.y) / s;
  for (const k in G.g) {
   const m = propMesh(G, k, on);
   m.scale.setScalar(p.scale);
   m.position.y = y;
   o.add(m);
  }
  // lit lamp, editor only (hidden for the tracer, which lights from the glowing bulb): warm ~2700 K point light, inverse-square
  if (on)
   o.add(Object.assign(new THREE.PointLight('#ffb070', 1.6, 0, 2), { userData: { lamp: 1 } }))
    .children.at(-1)
    .position.set(G.lt[0] * p.scale, G.lt[1] * p.scale + y, G.lt[2] * p.scale);
 },
 // a drawn fence: posts every p.spacing m along the path, feet on the rendered snow; the parts come from the fence props (props.js fenceRun)
 fence(o, p) {
  if (!(p.path?.length > 1)) return;
  const cv = trailCurve(p),
   n = Math.max(1, Math.round(cv.getLength() / p.spacing)),
   sy = o.scale.y || 1;
  const pts = [...Array(n + 1)].map((_, i) => {
   const c = cv.getPointAt(i / n),
    w = o.localToWorld(c.clone());
   return [c.x, (Ht(w.x, w.z) - o.position.y) / sy, c.z];
  });
  const G = propMake(p.style, p.seed, p.snow, { pts, h: p.height });
  for (const k in G.g) o.add(propMesh(G, k));
 },
 // a flight path renders nothing (its dashed line is an edit overlay, see flightMarks); birds that follow it rebuild
 flight(o, p) {
  objs.children.forEach(b => b.userData.kind === 'birds' && p.id && b.userData.p.route === p.id && build(b));
 },
 birds(o, p) {
  const f = p.route && objs.children.find(c => c.userData.kind === 'flight' && c.userData.p.id === p.route);
  buildBirds(o, p, { objs, ground: Ht, route: f?.userData.p.path?.length > 1 && { pts: flightPts(f), loop: f.userData.p.loop } });
 }, // perched on the trees layers' limb tops, or a flock stepped to p.t (gen/birds.js)
 scatter(o, p) {
  // clumped placement: most points land near the previous clump centre
  const r = mul(p.seed * 77 + 1);
  let cx = 0,
   cz = 0;
  const pts = p.pts
   ? p.pts.map(([x, z]) => {
      const v = new THREE.Vector3(x, 0, z).applyMatrix4(o.matrixWorld);
      return [v.x, v.z, p.scale];
     })
   : [...Array(p.count)].map(() => {
      if (r() > 0.7) {
       cx = (r() - 0.5) * p.width;
       cz = (r() - 0.5) * p.depth;
      }
      const v = new THREE.Vector3(cx + (r() - 0.5) * 1.2, 0, cz + (r() - 0.5) * 1.2).applyMatrix4(o.matrixWorld);
      return [v.x, v.z, p.scale];
     });
  scatterInto(o, p.type, p.color, p.snow, p.seed, pts);
 },
 // prints are stamped into a fine snow patch: a heel/toe dent with a pushed-up rim, plus a drag trench between steps
 trail(o, p) {
  const r = mul(p.seed * 31 + 3),
   P = [],
   cv = p.path?.length > 1 && trailCurve(p),
   L = cv ? cv.getLength() : p.length,
   n = Math.floor(L / p.stride),
   wn = createNoise2D(mul(p.seed + 5));
  const FL = [...Array(p.walkers)].map(() => p.shoe ?? 0.26 + r() * 0.05); // each walker's shoe length
  if (p.feet) {
   // a person's own trail: straight up from behind, the last two prints under the feet as posed (feet: [{ x, z, a }] from the rig), side = half the track width
   const [f0, f1] = p.feet,
    af = Math.atan2(Math.sin(f0.a) + Math.sin(f1.a), Math.cos(f0.a) + Math.cos(f1.a)),
    fx = Math.sin(af),
    fz = -Math.cos(af),
    lx = Math.cos(af),
    lz = Math.sin(af),
    sw = p.side ?? 0.09;
   const pr = f => f.x * fx + f.z * fz,
    [fr, bk] = pr(f0) > pr(f1) ? [f0, f1] : [f1, f0],
    cl = ((f0.x + f1.x) * lx + (f0.z + f1.z) * lz) / 2,
    sdOf = f => (f.x * lx + f.z * lz > cl ? 1 : -1),
    ob = bk.x * lx + bk.z * lz - cl,
    cx = bk.x - lx * ob,
    cz = bk.z - lz * ob;
   const pk = (x, z, a, sd) => P.push({ x, z, a, sd, L: FL[0] * (0.97 + r() * 0.06), k: 0, d: p.depth * (0.8 + r() * 0.4), ch: 0 });
   for (let i = Math.max(1, n - 2); i >= 1; i--) {
    const sd = i % 2 ? -sdOf(bk) : sdOf(bk),
     st = p.stride * i * (0.97 + r() * 0.06);
    pk(cx - fx * st + lx * sd * sw, cz - fz * st + lz * sd * sw, af + sd * 0.07 + (r() - 0.5) * 0.1, sd);
   }
   pk(bk.x, bk.z, bk.a, sdOf(bk));
   pk(fr.x, fr.z, fr.a, sdOf(fr));
  } else
   for (let k = 0; k < p.walkers; k++) {
    let x = (k - (p.walkers - 1) / 2) * 0.9,
     z = 0,
     a = 0,
     sl = 0;
    for (let i = 0; i < n; i++) {
     const st = p.stride * (0.92 + r() * 0.16);
     sl += st; // stride jitter ±8%
     if (cv) {
      // follow the drawn curve; walkers side by side, meandering by `wander`
      const t = Math.min(1, (sl - st / 2) / L),
       c = cv.getPointAt(t),
       d = cv.getTangentAt(t),
       w = (k - (p.walkers - 1) / 2) * 0.9 + wn(i * 0.07, k) * p.wander * 0.5;
      a = Math.atan2(d.x, -d.z);
      x = c.x + Math.cos(a) * w;
      z = c.z + Math.sin(a) * w;
     } else {
      a += (r() - 0.5) * p.wander * 0.5;
      a *= 0.96;
      x += Math.sin(a) * st;
      z -= Math.cos(a) * st;
     }
     const sd = i % 2 ? 1 : -1;
     P.push({
      x: x + Math.cos(a) * sd * 0.05,
      z: z + Math.sin(a) * sd * 0.05,
      a: a + sd * 0.07 + (r() - 0.5) * 0.12,
      sd,
      L: FL[k] * (0.97 + r() * 0.06),
      k,
      d: p.depth * (0.8 + r() * 0.4) * (1 + wn(i * 0.04 + 50, k + 9) * 0.35),
      ch: cv ? Math.floor(sl / 12) : 0
     });
    }
   }
  // one fine patch per ~12 m of trail, so long trails keep sharp prints; every patch stamps all prints that reach it
  const NC = Math.max(...P.map(q => q.ch)) + 1,
   mn = createNoise2D(mul(p.seed)),
   sh = new THREE.Color(p.color),
   v = new THREE.Vector3(),
   inv = o.matrixWorld.clone().invert();
  o.userData.rects = [];
  for (let ci = 0; ci < NC; ci++) {
   const Pc = P.filter(q => q.ch === ci);
   if (!Pc.length) continue;
   const m = 5,
    x0 = Math.min(...Pc.map(q => q.x)) - m,
    x1 = Math.max(...Pc.map(q => q.x)) + m,
    z0 = Math.min(...Pc.map(q => q.z)) - m,
    z1 = Math.max(...Pc.map(q => q.z)) + m;
   const W = x1 - x0,
    D = z1 - z0,
    c = Math.max(0.045, Math.sqrt((W * D) / (NC > 1 ? Math.min(100000, Math.max(40000, 400000 / NC)) : 100000))),
    nx = Math.ceil(W / c),
    nz = Math.ceil(D / c);
   o.userData.rects.push({ x0, x1, z0, z1, R: Math.hypot(Math.max(-x0, x1), Math.max(-z0, z1)) + 3 });
   // stamp at ~1 cm into a fine height field: shoe outline (heel, arch, forefoot), deeper heel strike and toe push-off, crumbly walls, pushed-up rim, kicked-out clumps; age softens and fills
   const F = Math.max(0.01, Math.max(W, D) / 2048),
    fx = Math.ceil(W / F),
    fz = Math.ceil(D / F),
    FH = new Float32Array((fx + 1) * (fz + 1)),
    FM = new Float32Array(FH.length),
    fid = (i, j) => j * (fx + 1) + i,
    ag = p.age ?? 0.15,
    crisp = 1 - ag * 0.6;
   P.forEach((q, qi) => {
    const sa = Math.sin(q.a),
     ca = Math.cos(q.a),
     nq = P[qi + 2]?.k === q.k ? P[qi + 2] : null,
     hl = q.L / 2,
     e1 = hl + 0.24,
     dn = nq && p.drag > 0 ? nq : null,
     D1 = q.d * (1 - ag * 0.5);
    q.cl ??= [...Array(Math.round((2 + r() * 5) * crisp))].map(() => [
     hl + 0.02 + r() * 0.13,
     (r() - 0.5) * 0.18,
     0.01 + r() * 0.022,
     ((0.006 + r() * 0.014) * q.d) / 0.09
    ]);
    const bb = (c, n) => [Math.min(q[c] - e1, dn ? Math.min(q[c], dn[c]) - 0.16 : 1e9), Math.max(q[c] + e1, dn ? Math.max(q[c], dn[c]) + 0.16 : -1e9)],
     [xa, xb] = bb('x'),
     [za, zb] = bb('z'); // shoe plus drag-trench box
    const i0 = Math.max(0, Math.floor((xa - x0) / F)),
     i1 = Math.min(fx, Math.ceil((xb - x0) / F)),
     j0 = Math.max(0, Math.floor((za - z0) / F)),
     j1 = Math.min(fz, Math.ceil((zb - z0) / F));
    for (let j = j0; j <= j1; j++)
     for (let i = i0; i <= i1; i++) {
      const X = x0 + i * F,
       Z = z0 + j * F,
       px = X - q.x,
       pz = Z - q.z,
       u = px * sa - pz * ca,
       w = px * ca + pz * sa,
       rr = u / hl; // u forward, w sideways
      const nearCl = u > hl - 0.05 && u < hl + 0.22 && Math.abs(w) < 0.14,
       out = Math.abs(rr) > 1.75 || Math.abs(w) > q.L * 0.33,
       dd = dn ? segD(X, Z, q.x, q.z, dn.x, dn.z) : 9;
      if (out && !nearCl && dd > 0.15) continue; // cheap reject before the shoe shape
      const ar = Math.exp(-(((rr + 0.1) / 0.32) ** 2)),
       ww = q.L * (0.155 + 0.03 * rr) - 0.008 * ar,
       e0 = out ? 9 : (Math.abs(rr) ** 2.6 + Math.abs((w - q.sd * 0.006 * ar) / ww) ** 2.6) ** (1 / 2.6);
      if (e0 > 1.7 && dd > 0.15 && !nearCl) continue;
      const e = e0 + (mn(X * 14, Z * 14) * 0.07 + mn(X * 41 + 9, Z * 41) * 0.04 + mn(X * 95 + 3, Z * 95) * 0.025) * crisp;
      let h = -D1 * (0.8 + 0.3 * Math.exp(-(((rr + 0.65) / 0.22) ** 2)) + 0.35 * Math.exp(-(((rr - 0.55) / 0.2) ** 2))) * sstep(1, 0.94 - ag * 0.45, e),
       sm = sstep(1.15, 0.85, e);
      if (h > -1e-4) {
       h =
        q.d *
        0.28 *
        (1 - ag * 0.7) *
        Math.exp(-(((e - 1.1 - ag * 0.15) / (0.12 + ag * 0.15)) ** 2)) *
        (1 + 0.9 * sstep(0.2, 0.9, rr)) *
        (1 + mn(X * 22, Z * 22 + 5) * 0.6);
       if (nearCl) for (const [cu, cw, cr, chh] of q.cl) h = Math.max(h, chh * crisp * Math.exp(-((Math.hypot(u - cu, w - cw) / cr) ** 2)));
      }
      if (dd < 0.15) {
       const t = sstep(0.13, 0.03, dd + mn(X * 30, Z * 30) * 0.015) * p.drag;
       h = Math.min(h, -q.d * 0.45 * t * (1 - ag * 0.4));
       sm = Math.max(sm, t * 0.6);
      }
      const k = fid(i, j);
      FH[k] = h < 0 ? Math.min(FH[k], h) : FH[k] < 0 ? FH[k] : Math.max(FH[k], h);
      FM[k] = Math.max(FM[k], sm);
     }
   });
   // coarse mesh takes the field at its vertices; what it cannot hold (plus snow grain) goes into a normal map
   const off = new Float32Array((nx + 1) * (nz + 1)),
    msk = new Float32Array(off.length),
    id = (i, j) => j * (nx + 1) + i;
   for (let j = 0; j <= nz; j++)
    for (let i = 0; i <= nx; i++) {
     const k = fid(Math.min(fx, Math.round((i * c) / F)), Math.min(fz, Math.round((j * c) / F)));
     off[id(i, j)] = FH[k];
     msk[id(i, j)] = FM[k];
    }
   // occlusion: overcast sky light barely reaches into a print, so its floor reads as a soft blue-grey shadow (the path tracer finds this itself)
   const mkC = () => Object.assign(document.createElement('canvas'), { width: fx + 1, height: fz + 1 }),
    ac = mkC(),
    acx = ac.getContext('2d'),
    aim = acx.createImageData(fx + 1, fz + 1);
   const A32 = new Uint32Array(aim.data.buffer);
   for (let k = 0; k < FH.length; k++) {
    const a = FH[k] < 0 ? (255 * (1 - 0.6 * Math.min(1, -FH[k] / p.depth) ** 0.6)) | 0 : 255;
    A32[k] = 0xff000000 | (a << 16) | (a << 8) | a;
   }
   acx.putImageData(aim, 0, 0);
   const at = new THREE.CanvasTexture(ac);
   at.userData.own = true;
   const CI = new Int32Array(fx + 1),
    TX = new Float32Array(fx + 1),
    GX = new Int32Array(fx + 1); // per-column lookups, shared by every row
   for (let i = 0; i <= fx; i++) {
    const xc = Math.min(nx - 1e-6, (i * F) / c);
    CI[i] = Math.floor(xc);
    TX[i] = xc - CI[i];
    GX[i] = Math.floor((x0 + i * F) * 200) & 511;
   }
   for (let j = 0; j <= fz; j++) {
    const zc = Math.min(nz - 1e-6, (j * F) / c),
     cj = Math.floor(zc),
     tz = zc - cj,
     gz = (Math.floor((z0 + j * F) * 200) & 511) << 9,
     r0 = cj * (nx + 1),
     r1 = r0 + nx + 1,
     row = j * (fx + 1);
    for (let i = 0; i <= fx; i++) {
     const ci = CI[i],
      tx = TX[i],
      b = (off[r0 + ci] * (1 - tx) + off[r0 + ci + 1] * tx) * (1 - tz) + (off[r1 + ci] * (1 - tx) + off[r1 + ci + 1] * tx) * tz;
     FH[row + i] += GRAIN[gz | GX[i]] - b;
    }
   }
   const cv = mkC(),
    cx2 = cv.getContext('2d'),
    im = cx2.createImageData(fx + 1, fz + 1),
    N32 = new Uint32Array(im.data.buffer),
    sl = snowSlope(),
    sk = S.terrain.tex ?? 1,
    wo = v.set(x0, 0, z0).applyMatrix4(o.matrixWorld).clone();
   for (let j = 0, S1 = fx + 1; j <= fz; j++)
    for (let i = 0, k = j * S1, up = j < fz ? S1 : 0, dn = j ? S1 : 0, sr = (Math.floor(((wo.z + j * F) / 3) * 256) & 255) << 8; i <= fx; i++, k++) {
     const sq = (sr | (Math.floor(((wo.x + i * F) / 3) * 256) & 255)) * 2,
      hx = (FH[i < fx ? k + 1 : k] - FH[i ? k - 1 : k]) / (2 * F) - sl[sq] * sk,
      hz = (FH[k + up] - FH[k - dn]) / (2 * F) + sl[sq + 1] * sk,
      l = 1 / Math.sqrt(hx * hx + hz * hz + 1); // + the terrain's snowN relief, so the patch normal keeps it
     N32[k] = 0xff000000 | (((l * 127.5 + 127.5) | 0) << 16) | (((hz * l * 127.5 + 127.5) | 0) << 8) | ((-hx * l * 127.5 + 127.5) | 0);
    }
   cx2.putImageData(im, 0, 0);
   const nt = new THREE.CanvasTexture(cv);
   nt.anisotropy = 8;
   nt.userData.own = true;
   const g = new THREE.PlaneGeometry(W, D, nx, nz).rotateX(-Math.PI / 2).translate((x0 + x1) / 2, 0, (z0 + z1) / 2),
    pos = g.attributes.position,
    col = new Float32Array(pos.count * 3);
   for (let k = 0; k < pos.count; k++) {
    const i = Math.round((pos.getX(k) - x0) / c),
     j = Math.round((pos.getZ(k) - z0) / c),
     q = off[id(i, j)] ?? 0,
     s = (msk[id(i, j)] ?? 0) * 0.35; // prints darken mostly through occlusion, a faint tint in the colour
    v.set(pos.getX(k), 0, pos.getZ(k)).applyMatrix4(o.matrixWorld);
    const tc = tCol(v.x, v.z);
    v.y = Ht(v.x, v.z) + 0.012 + q;
    v.applyMatrix4(inv);
    pos.setY(k, v.y);
    col.set([(1 + (sh.r - 1) * s) * tc[0], (1 + (sh.g - 1) * s) * tc[1], (1 + (sh.b - 1) * s) * tc[2]], k * 3); // terrain tint underneath, so the patch edge doesn't show
   }
   g.setAttribute('color', new THREE.BufferAttribute(col, 3));
   g.computeVertexNormals();
   // the terrain shades with normals smoothed over its 3 m cells; the patch's own fine facets lit the same slope differently (a light trapezoid with hard edges). Swap the facet slope for the smoothed one
   {
    const nA = g.attributes.normal,
     qi = o.getWorldQuaternion(new THREE.Quaternion()).invert(),
     n = new THREE.Vector3(),
     dl = new THREE.Vector3(),
     gs = (x, z, e) => [(Ht(x - e, z) - Ht(x + e, z)) / (2 * e), (Ht(x, z - e) - Ht(x, z + e)) / (2 * e)];
    for (let k = 0; k < pos.count; k++) {
     v.set(pos.getX(k), 0, pos.getZ(k)).applyMatrix4(o.matrixWorld);
     const [sx, sz] = gs(v.x, v.z, 3),
      [fx0, fz0] = gs(v.x, v.z, 0.05);
     dl.set(sx - fx0, 0, sz - fz0).applyQuaternion(qi);
     n.fromBufferAttribute(nA, k).add(dl).normalize();
     nA.setXYZ(k, n.x, n.y, n.z);
    }
   }
   const mesh = new THREE.Mesh(g, snowMat.clone());
   Object.assign(mesh.material, { vertexColors: true, normalMap: nt, normalScale: new THREE.Vector2(1, 1), aoMap: at, aoMapIntensity: 1 });
   const cl = new Map();
   for (const ch of ['map', 'roughnessMap', 'clearcoatMap', 'clearcoatRoughnessMap', 'clearcoatNormalMap'])
    if (mesh.material[ch]) {
     const s = mesh.material[ch],
      t = (mesh.material[ch] = cl.get(s) ?? s.clone());
     cl.set(s, t);
     t.userData.own = true;
     t.repeat.set((W * s.repeat.x) / 900, (D * s.repeat.y) / 900);
     t.offset.set(s.repeat.x * (0.5 + wo.x / 900), s.repeat.y * (0.5 - (wo.z + D) / 900));
     t.needsUpdate = true;
    }
   mesh.receiveShadow = mesh.castShadow = true;
   mesh.userData.patch = true;
   o.add(mesh); // offset: continue the terrain's snow pattern across the patch edge
  }
  carve();
 }
};
const clear = o =>
 o.children.slice().forEach(c => {
  o.remove(c);
  if ((['model', 'person', 'group'].includes(o.userData.kind) && !c.userData.patch) || !c.material) return;
  for (const k in c.material) {
   const t = c.material[k];
   t?.isTexture && t.userData.own && t.dispose();
  }
  c.material.dispose();
  if (o.userData.kind !== 'trees') c.geometry.dispose();
 });
function build(o) {
 clear(o);
 o.updateMatrixWorld(true);
 tameP(o.userData.kind, o.userData.p);
 builders[o.userData.kind](o, o.userData.p);
 lodP = null;
 dirty('scene');
 lifeQ();
 refreshMarks();
 warmBVH();
}
// mesh BVHs (shared by picking, autofocus and the path tracer, which skips geometry that has one) are built in workers while editing,
// like async asset loading, so Render starts without a main-thread build. A result is dropped if the positions changed meanwhile
THREE.Mesh.prototype.raycast = acceleratedRaycast;
let warmT = 0,
 warmOn = false;
function warmBVH() {
 clearTimeout(warmT);
 warmT = setTimeout(async () => {
  if (mode !== 'edit') return;
  if (warmOn) return warmBVH();
  /* a pass is running: retry after it, so geometry built meanwhile still gets a BVH */ warmOn = true;
  let W = [];
  try {
   // the path tracer computes tangents for every geometry on its first setScene (~2 s on the main thread for Fog Grove): do it here in idle slices instead (terrain skipped: sculpting changes it)
   const TQ = new Set();
   scene.traverse(
    o =>
     o.isMesh &&
     !o.isSkinnedMesh &&
     o !== terrain &&
     !o.geometry.attributes.tangent &&
     o.geometry.attributes.uv &&
     o.geometry.attributes.normal &&
     o.geometry.index &&
     TQ.add(o.geometry)
   );
   let t = performance.now();
   for (const g of TQ) {
    if (mode !== 'edit') break;
    try {
     g.computeTangents();
    } catch {}
    if (performance.now() - t > 20) {
     await new Promise(r => setTimeout(r));
     t = performance.now();
    }
   }
   const Q = new Set();
   scene.traverse(o => o.isMesh && !o.isSkinnedMesh && !o.geometry.boundsTree && o.geometry.attributes.position && Q.add(o.geometry));
   if (!Q.size) return;
   const q = [...Q];
   W = q.slice(0, 3).map(() => new GenerateMeshBVHWorker());
   await Promise.all(
    W.map(async w => {
     for (let g; (g = q.shift());) {
      if (!g.attributes.position) continue;
      const v = g.attributes.position.version;
      try {
       const b = await w.generate(g, { strategy: SAH, targetLeafSize: 5 });
       if (g.attributes.position.version === v && !g.boundsTree) g.boundsTree = b;
      } catch {}
     }
    })
   );
  } finally {
   W.forEach(w => w.dispose());
   warmOn = false;
  }
 }, 600);
}
const ground = o => (o.position.y = H(o.position.x, o.position.z));
function addObj(kind, p = {}, pos = [0, 0, -10], rot = 0, scale = 1, uid = ++uidN) {
 if (kind === 'figure') {
  const h = p.height ?? 1.75,
   who = h < 1.4 ? 'child' : p.coat === 'coat' || !p.coat ? 'man' : 'woman',
   c = new THREE.Color(p.color ?? '#1b1a19'); // old procedural figure → rigged person
  kind = 'person';
  scale *= Math.min(1.15, Math.max(0.85, h / (who === 'child' ? 1.15 : 1.75)));
  p = {
   who,
   pose: p.pose === 'stand' ? 'stand' : p.pose === 'hand in hand' ? 'walk_hold_r' : 'walk',
   mirror: false,
   tone: Math.min(1, Math.max(0, 1 - c.getHSL({}).l * 2.5))
  };
 }
 const o = new THREE.Group();
 o.userData = { kind, p: { ...KIND[kind].p, ...p }, uid };
 uidN = Math.max(uidN, uid);
 o.name = KIND[kind].name + ' ' + (objs.children.filter(c => c.userData.kind === kind).length + 1);
 o.position.set(pos[0], 0, pos[2]);
 o.rotation.y = rot;
 o.scale.setScalar(scale);
 objs.add(o);
 ground(o);
 build(o);
 outline();
 return o;
}
function del(o) {
 if (!o?.userData.kind) return;
 if (sel === o) select(null);
 clear(o);
 objs.remove(o);
 if (o.userData.rects) carve();
 outline();
 dirty('scene');
 lifeQ();
}
// ---------- nature details: an automatic life layer from what the scene already has (seed, trees, wind, snow, terrain, lakes); S.nature only sets amounts ----------
// tracks and plants live in LIFE (outside objs: never saved, rebuilt ~0.4 s after any change); litter rides on the tree wells (wells), wind plastering on the shared tree geometry's colours (windG)
const LIFE = new THREE.Group();
scene.add(LIFE);
let lifeT = 0,
 lifeC = null,
 NK = {},
 PRM;
const NAT = () => {
 const n = S.nature ?? DEF().nature,
  a = n.amount;
 return {
  tr: n.tracks ? a * n.trackN : 0,
  un: n.under ? a * n.underAmt : 0,
  pl: n.plants ? a * n.plantAmt : 0,
  wd: n.wind ? a * n.windAmt : 0,
  ri: a * (n.rime ?? 0.5)
 };
};
const CON = p => /^(Pine|Spruce|Fir)/.test(p.preset);
// tree wells + litter (wellGeo); with the layer's wells off, conifer stands still get a faint well while Under trees is on
function wells(o) {
 const p = o.userData.wp,
  W = o.userData.W;
 o.children
  .filter(c => c.userData.well)
  .forEach(c => {
   o.remove(c);
   c.geometry.dispose();
  });
 const k = (p.well ?? 1) || (CON(p) ? 0.35 * NAT().un : 0);
 if (!W?.length || !k) return;
 o.updateMatrixWorld(true);
 wellGeo(W, CON(p), k, p.seed * 31 + 3, o.matrixWorld.clone().invert()).forEach(
  (g, i) =>
   g && o.add(Object.assign(new THREE.Mesh(g, [WELLM, LITM, LTRM, SPRM][i]), { castShadow: i === 1 || i === 3, receiveShadow: true, userData: { well: 1 } }))
 );
}
// wind plastering: wet snow stuck to the windward side (WIND, as H()'s drifts) of trunks and limbs, rime brightening the windward sprays; baked into the shared tree geometry's
// vertex colours from a pristine copy (raster and path tracer alike). Snow drives the plaster, fog the rime
const windK = sn => {
 const a = NAT().wd,
  f = S.fog.on ? sstep(0.003, 0.03, S.fog.density) : 0;
 return [a * Math.min(1, sn * 1.6) * (0.8 + 0.4 * f), a * (0.25 * Math.min(1, sn * 2) + 0.75 * f), NAT().ri * f];
}; // + rime (freezing fog, S.nature.rime): feathery windward crown tips (frost.js)
function windCol(g, kind, k, ST, R = 0) {
 const c = g?.attributes.color,
  kk = k + '|' + R;
 if (!c || g.userData.wk === kk) return;
 const c0 = (g.userData.c0 ??= c.array.slice()),
  P = g.attributes.position,
  N = g.attributes.normal,
  wc = Math.cos(WIND),
  ws = Math.sin(WIND),
  top = (g.boundingBox ?? (g.computeBoundingBox(), g.boundingBox)).max.y || 1,
  bb = g.boundingBox,
  rad = Math.max(bb.max.x, -bb.min.x, bb.max.z, -bb.min.z) || 1;
 for (let i = 0; i < P.count; i++) {
  const x = P.getX(i),
   y = P.getY(i) / top,
   z = P.getZ(i),
   q = i * 3;
  if (kind) {
   const f = 1 + k * 0.35 * sstep(0.05, 0.7, (x * wc + z * ws) / (Math.hypot(x, z) + 0.02 * top)) * sstep(0.1, 0.6, y);
   const rm = R ? Math.min(0.7, R * 0.6 * cardRime(x, y, z, rad, top)) : 0;
   for (let d = 0; d < 3; d++) {
    const v = c0[q + d] * f;
    c.array[q + d] = v + (1.7 - v) * rm;
   }
  } else {
   const w = Math.min(
    0.7,
    k *
     sstep(0.1, 0.7, N.getX(i) * wc + N.getZ(i) * ws) *
     sstep(-0.6, 0.1, N.getY(i)) *
     sstep(0.02, 0.12, y) *
     (0.55 + 0.45 * Math.sin(((x * 9.1) / top) * 10 + y * 23) * Math.sin(((z * 8.7) / top) * 10 - y * 19))
   );
   for (let d = 0; d < 3; d++) c.array[q + d] = c0[q + d] + (ST - c0[q + d]) * w;
  }
 }
 c.needsUpdate = true;
 g.userData.wk = kk;
 lodC.delete(g);
}
const windG = (G, bc, sn) => {
 const [kb, kr, ri] = windK(sn),
  ST = bc ? 2.3 : 7;
 G.forEach(g => {
  if (g.b) {
   g.b.userData.ws = [0, ST, sn];
   windCol(g.b, 0, kb, ST);
  }
  for (const t of [g.t, g.ts, g.l])
   if (t) {
    t.userData.ws = [1, 0, sn];
    windCol(t, 1, kr, 0, ri);
   }
 });
};
function windSync() {
 objs.traverse(m => {
  const L = m.userData.lod,
   w = L?.geo.userData.ws;
  if (!w) return;
  windCol(L.geo, w[0], windK(w[2])[w[0]], w[1], w[0] ? windK(w[2])[2] : 0);
  L.G = [L.geo];
 });
 lodKey = '';
 lodP = null;
 dirty('scene');
}
// water: the lake basin or a painted lake's cells
const wet = (x, z) => (S.terrain.lake && Ht(x, z) < -0.65) || LK?.wv?.[Math.round((z + 450) / 3) * N1 + Math.round((x + 450) / 3)] >= 0;
// spatial hash over [x, z, ...] rows: q(x, z, f) visits rows in the 3×3 cells around (x, z)
const hashQ = (L, c) => {
 const m = new Map();
 for (const t of L) {
  const k = Math.floor(t[0] / c) * 7919 + Math.floor(t[1] / c);
  (m.get(k) ?? m.set(k, []).get(k)).push(t);
 }
 return (x, z, f) => {
  const i = Math.floor(x / c),
   j = Math.floor(z / c);
  for (let a = i - 1; a <= i + 1; a++) for (let b = j - 1; b <= j + 1; b++) m.get(a * 7919 + b)?.forEach(f);
 };
};
const smooth = (A, w) => {
 const B = A.slice();
 for (let k = 0; k < A.length; k++) {
  let s = 0,
   n = 0;
  for (let j = Math.max(0, k - w); j <= Math.min(A.length - 1, k + w); j++) {
   const f = w + 1 - Math.abs(j - k);
   s += B[j] * f;
   n += f;
  }
  A[k] = s / n;
 }
 return A;
};
// animal tracks. Each trail's start, heading, length, species and wander come from the seed only (base path, 1 m steps, independent of the terrain); a lateral offset then
// pulls it toward forest edges and bends it around trunks and objects with short smoothing windows, so an obstacle only reshapes the stretch near it; water ends it with a U-turn
function lifeTracks(TR, ob, rho, n, sn) {
 const sd = S.terrain.seed * 101 + (S.nature.reroll | 0) * 7919,
  xs = TR.map(t => t[0]).concat(pcam.position.x),
  zs = TR.map(t => t[1]).concat(pcam.position.z),
  cl = (v, a) => Math.min(a + 200, Math.max(a - 200, v));
 const X0 = Math.floor(cl(Math.min(...xs) - 20, pcam.position.x) / 40) * 40,
  X1 = Math.ceil(cl(Math.max(...xs) + 20, pcam.position.x) / 40) * 40,
  Z0 = Math.floor(cl(Math.min(...zs) - 20, pcam.position.z) / 40) * 40,
  Z1 = Math.ceil(cl(Math.max(...zs) + 20, pcam.position.z) / 40) * 40;
 const NT = Math.round(n * Math.min(3, Math.max(0.6, ((X1 - X0) * (Z1 - Z0)) / 1e4))),
  snF = S.snowfall.on ? 0.25 + (0.4 * S.snowfall.count) / 15000 : 0,
  P = [],
  U = [],
  C = [],
  I = [];
 for (let i = 0; i < NT; i++) {
  const r = mul(sd + i * 7717),
   wn = createNoise2D(mul(sd + i * 31 + 1)),
   sp = ['fox', 'hare', 'deer'][(r() * 3) | 0],
   K = (50 + r() * 90) | 0,
   B = [],
   Nm = [];
  let x = X0 + r() * (X1 - X0),
   z = Z0 + r() * (Z1 - Z0),
   a = r() * 6.283;
  for (let k = 0; k < K; k++) {
   a += wn(k / 30, 0) * 0.1 + wn(k / 8, 7) * 0.06;
   B.push([x, z]);
   Nm.push([-Math.sin(a), Math.cos(a)]);
   x += Math.cos(a);
   z += Math.sin(a);
  }
  const off = smooth(
   smooth(
    B.map(([bx, bz], k) => {
     const rr = rho(bx, bz),
      gx = (rho(bx + 1.5, bz) - rho(bx - 1.5, bz)) / 3,
      gz = (rho(bx, bz + 1.5) - rho(bx, bz - 1.5)) / 3,
      gn = gx * Nm[k][0] + gz * Nm[k][1];
     return Math.max(-6, Math.min(6, ((0.7 - rr) * gn) / (gn * gn + 0.004))) * sstep(0.02, 0.15, rr + Math.hypot(gx, gz) * 4) * 0.8;
    }),
    10
   ),
   10
  );
  for (let it = 0; it < 6; it++) {
   const ps = B.map(([bx, bz], k) => {
    const [nx, nz] = Nm[k],
     px = bx + nx * off[k],
     pz = bz + nz * off[k];
    let s0 = 0;
    ob(px, pz, ([ox, oz, c]) => {
     const dx = px - ox,
      dz = pz - oz,
      s = dx * nx + dz * nz,
      al = dx * nz - dz * nx,
      nd = Math.sqrt(Math.max(0, c * c - al * al)) - Math.abs(s);
     if (nd > 0) s0 += (s >= 0 ? 1 : -1) * nd;
    });
    return s0;
   });
   if (!ps.some(v => v)) break;
   smooth(ps, 3).forEach((v, k) => (off[k] += v * 1.5));
  }
  let Q = B.map(([bx, bz], k) => [bx + Nm[k][0] * off[k], bz + Nm[k][1] * off[k]]);
  const k0 = Q.findIndex(q => wet(...q));
  if (k0 >= 0) {
   if (k0 < 10) continue;
   const bk = [];
   for (let j = 1; j < Math.min(30, k0 - 2); j++) {
    const q = Q[k0 - 2 - j],
     nn = Nm[k0 - 2 - j],
     o = 2 * sstep(0, 5, j);
    bk.push([q[0] + nn[0] * o, q[1] + nn[1] * o]);
   }
   Q = Q.slice(0, k0 - 1).concat(bk);
  }
  const rp = mul(sd + i * 13 + 5),
   PR = PRINT[sp],
   base = 0.1 + r() * 0.45 + snF,
   cum = [0];
  for (let k = 1; k < Q.length; k++) cum.push(cum[k - 1] + Math.hypot(Q[k][0] - Q[k - 1][0], Q[k][1] - Q[k - 1][1]));
  for (let s = rp() * PR.step, seg = 0, side = 1; s < cum.at(-1); s += PR.step * (0.88 + rp() * 0.24)) {
   while (cum[seg + 1] < s) seg++;
   const A = Q[seg],
    Bq = Q[seg + 1],
    L = cum[seg + 1] - cum[seg] || 1,
    t = (s - cum[seg]) / L,
    hj = (rp() - 0.5) * (sp === 'hare' ? 0.3 : 0.08),
    f0x = (Bq[0] - A[0]) / L,
    f0z = (Bq[1] - A[1]) / L,
    fx = f0x * Math.cos(hj) - f0z * Math.sin(hj),
    fz = f0x * Math.sin(hj) + f0z * Math.cos(hj);
   const lat = sp === 'deer' ? (side = -side) * 0.07 : (rp() - 0.5) * (sp === 'fox' ? 0.03 : 0.06),
    px = A[0] + (Bq[0] - A[0]) * t - fz * lat,
    pz = A[1] + (Bq[1] - A[1]) * t + fx * lat,
    row = Math.round(Math.min(1, Math.max(0, base + wn(s / 25, 3) * 0.25)) * 2),
    h = PR.q / 2,
    b = P.length / 3,
    tc = tCol(px, pz);
   if (wet(px, pz)) continue;
   for (let j = 0; j < 3; j++)
    for (let k = 0; k < 3; k++) {
     const u = (k - 1) * h,
      v = (j - 1) * h,
      wx = px - fz * u + fx * v,
      wz = pz + fx * u + fz * v;
     P.push(wx, Ht(wx, wz) + 0.01, wz);
     U.push((PR.c + 0.02 + k * 0.48) / 3, 1 - (row + 1) / 3 + (0.02 + j * 0.48) / 3);
     C.push(...tc);
    }
   for (let j = 0; j < 2; j++)
    for (let k = 0; k < 2; k++) {
     const v0 = b + j * 3 + k;
     I.push(v0, v0 + 1, v0 + 3, v0 + 1, v0 + 4, v0 + 3);
    }
  }
 }
 if (!I.length) return;
 const g = new THREE.BufferGeometry();
 g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
 g.setAttribute('uv', new THREE.Float32BufferAttribute(U, 2));
 g.setAttribute('color', new THREE.Float32BufferAttribute(C, 3));
 g.setIndex(I);
 g.computeVertexNormals();
 PRM ??= new THREE.MeshPhysicalMaterial({
  map: printAtlas().map,
  normalMap: printAtlas().nor,
  alphaTest: 0.5,
  vertexColors: true,
  color: snowMat.color,
  roughness: snowMat.roughness,
  sheen: snowMat.sheen,
  sheenRoughness: snowMat.sheenRoughness,
  sheenColor: snowMat.sheenColor,
  polygonOffset: true,
  polygonOffsetFactor: -2,
  polygonOffsetUnits: -2
 });
 LIFE.add(Object.assign(new THREE.Mesh(g, PRM), { receiveShadow: true, name: 'tracks' }));
}
// plants poking through the snow, from a density map: dead grass with seed heads in the open, bent dead bracken and bramble stems at forest edges, half-buried young spruces
// around big spruces. Per 3 m cell seeded by its index (stable), within 60 m in front of the camera; deeper snow (base + drifts) sinks them to their tips. Instanced, editor LOD
const PLC = new Map();
let PLM, SPM;
const snDepth = (x, z, sn) => {
 const T0 = S.terrain,
  d0 = T0.drifts,
  h = H(x, z);
 T0.drifts = 0;
 const h0 = H(x, z);
 T0.drifts = d0;
 return 0.08 + 0.3 * sn + Math.min(1, Math.max(0, h - h0)) * 0.8;
};
function lifePlants(TR, ob, rho, amt, sn, R_) {
 const sk = Math.round(sn * 4) / 4,
  G =
   PLC.get(sk) ??
   PLC.set(sk, {
    g: [...Array(6)].map((_, i) => grassGeo(mul(900 + i * 37), true, sn, new THREE.Color('#7a6c55'))),
    f: [0, 1, 2, 3].map(fernGeo),
    b: [0, 1, 2].map(brambleGeo),
    s: [0, 1, 2].map(spruceGeo)
   }).get(sk),
  M = {};
 G.g.forEach(g => frostTint(g, Math.min(1, NAT().ri * (S.fog.on ? sstep(0.003, 0.03, S.fog.density) : 0)), 0));
 for (const k in G) M[k] = G[k].map(() => []);
 const c = pcam.position,
  fw = pcam.getWorldDirection(new THREE.Vector3()),
  R = 60,
  CS = 3,
  sd = S.terrain.seed,
  big = hashQ(
   TR.filter(t => t[4] && t[3] > 6),
   12
  ),
  q = new THREE.Quaternion(),
  e = new THREE.Euler(),
  T0 = S.terrain;
 const depth = (x, z) => snDepth(x, z, sn);
 for (let iz = Math.floor((c.z - R) / CS); iz <= (c.z + R) / CS; iz++)
  for (let ix = Math.floor((c.x - R) / CS); ix <= (c.x + R) / CS; ix++) {
   const dx = ix * CS - c.x,
    dz = iz * CS - c.z;
   if (dx * dx + dz * dz > R * R || dx * fw.x + dz * fw.z < -8) continue;
   const r = mul(((ix * 73856093) ^ (iz * 19349663) ^ (sd * 83492791)) | 0);
   for (const [k, rate] of [
    ['g', 0.55],
    ['g', 0.55],
    ['f', 0.35],
    ['b', 0.2],
    ['s', 0.2]
   ]) {
    const x = (ix + r()) * CS,
     z = (iz + r()) * CS,
     u = r(),
     ry = r() * 6.283,
     sc = 0.75 + r() * 0.5,
     vi = (r() * G[k].length) | 0;
    if (u > 0.95 * amt) continue;
    const rh = rho(x, z),
     d =
      k === 'g'
       ? 1 - sstep(0.1, 1, rh)
       : k === 's'
         ? (() => {
            let y = 0;
            big(x, z, t => {
             const dd = Math.hypot(x - t[0], z - t[1]);
             if (dd > t[2]) y += Math.exp(-(((dd - t[2] * 1.8) / (t[2] * 0.8)) ** 2));
            });
            return Math.min(1, y);
           })()
         : sstep(0.08, 0.5, rh) * (1 - sstep(1, 2.2, rh));
    if (u > d * rate * amt * R_.dens('plant', x, z) || wet(x, z)) continue;
    let hit = 0;
    ob(x, z, t => (hit ||= Math.hypot(x - t[0], z - t[1]) < t[2] + 0.2));
    if (hit) continue;
    if (!R_.put(x, z, k === 'g' ? 0.2 : k === 'f' ? 0.3 : 0.45)) continue;
    const dp = depth(x, z),
     sink =
      k === 'g'
       ? Math.min(0.25, dp * 0.6)
       : k === 'f'
         ? Math.min(0.35, dp * 0.7)
         : k === 'b'
           ? Math.min(0.2, dp * 0.5)
           : Math.min(0.7 * 1.2 * sc, 0.2 + dp * 1.5);
    q.setFromEuler(e.set((r() - 0.5) * 0.15, ry, (r() - 0.5) * 0.15));
    M[k][vi].push(new THREE.Matrix4().compose(new THREE.Vector3(x, Ht(x, z) - sink, z), q, new THREE.Vector3().setScalar(sc)));
   }
  }
 PLM ??= new THREE.MeshPhysicalMaterial({ vertexColors: true, roughness: 0.95, side: THREE.DoubleSide });
 SPM ??= new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9, side: THREE.DoubleSide });
 const out = new THREE.Group();
 out.name = 'plants';
 LIFE.add(out);
 out.updateMatrixWorld(true);
 for (const k in G) G[k].forEach((g, i) => M[k][i].length && lodInst(out, g, k === 's' ? SPM : PLM, M[k][i], k !== 's'));
}
// forest floor (src/gen/floor.js, after Infinigen): fallen logs and stumps from the stands, moss / mushrooms / evergreen ferns by shade, snow depth and hollows, one rule set + spatial hash shared with the plants
const FLW = {};
function lifeFloor(R_, ST, TR, amt, sn) {
 const out = new THREE.Group();
 out.name = 'floor';
 LIFE.add(out);
 const t0 = performance.now();
 window.fsFloor = buildFloor({
  R: R_,
  stands: ST,
  TR,
  amt,
  cam: pcam.position,
  fw: pcam.getWorldDirection(new THREE.Vector3()),
  ht: Ht,
  depth: (x, z) => snDepth(x, z, sn),
  sd: S.terrain.seed * 101 + (S.nature.reroll | 0) * 7919,
  out,
  wood: (k, G) => (FLW[k + G.sp] ??= new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9, ...PM[k](G) }))
 });
 window.fsFloor.ms = performance.now() - t0;
}
function buildLife() {
 LIFE.children.slice().forEach(c => {
  LIFE.remove(c);
  c.traverse(m => (m.isInstancedMesh ? m.dispose() : m.isMesh && m.geometry.dispose()));
 });
 lifeC = pcam.position.clone();
 const a = NAT();
 if (a.tr || a.pl || a.un) {
  const TR = [],
   O = [],
   sn = [],
   ST = [];
  objs.traverse(o => {
   if (o.userData.wp && o.userData.W) {
    const c = CON(o.userData.wp);
    sn.push(o.userData.wp.snow ?? 0.5);
    ST.push({ W: o.userData.W, con: c, sn: o.userData.wp.snow ?? 0.5, seed: o.userData.wp.seed | 0 });
    o.userData.W.forEach(w => {
     TR.push([...w, c]);
     O.push([w[0], w[1], 0.45 + w[3] * 0.012]);
    });
   }
  });
  for (const o of objs.children)
   if (['prop', 'person', 'group', 'model'].includes(o.userData.kind)) {
    const b = new THREE.Box3().setFromObject(o),
     s = b.getSize(new THREE.Vector3()),
     m = b.getCenter(new THREE.Vector3());
    O.push([m.x, m.z, Math.max(s.x, s.z) / 2 + 0.4]);
   }
  const tq = hashQ(TR, 12),
   rho = (x, z) => {
    let s = 0;
    tq(x, z, t => {
     const d2 = (x - t[0]) ** 2 + (z - t[1]) ** 2;
     if (d2 < 144) s += Math.exp(-d2 / 25) * Math.min(1.5, 0.4 + t[2] / 3);
    });
    return s;
   },
   ob = hashQ(O, 8),
   s = sn.length ? sn.reduce((a, b) => a + b) / sn.length : 0.5;
  const t0 = performance.now(),
   R_ = floorRules({ TR, ht: Ht, depth: (x, z) => snDepth(x, z, s), wet, sd: S.terrain.seed * 101 + (S.nature.reroll | 0) * 7919 }),
   fl = S.nature.floor !== false;
  if (fl && (a.un || a.pl)) lifeFloor(R_, ST, TR, { un: a.un, pl: a.pl }, s);
  if (a.tr) lifeTracks(TR, ob, rho, a.tr, s);
  if (a.pl) lifePlants(TR, ob, rho, a.pl, s, R_);
  window.fsLife = { ms: performance.now() - t0 };
 }
 weatherSync();
 frostLife();
 lodKey = '';
 dirty('scene');
}
// light weather (gen/weather.js): blown snow and ground drift ride in LIFE, rebuilt with it (trees, camera, snowfall settings)
const weatherSync = () => {
 const g = buildWeather(S.snowfall, { objs, Ht, flake: flakeMat, cam: pcam, WIND });
 g && LIFE.add(g);
};
// rime on grass / reed tips and fence faces, icicles (frost.js); icicles only while there is snow, scaled by the nature amount
function frostLife() {
 const a = NAT(),
  f = S.fog.on ? sstep(0.003, 0.03, S.fog.density) : 0;
 frostTints(objs, Math.min(1, a.ri * f));
 let sn = 0,
  n = 0;
 objs.traverse(o => {
  const p = o.userData.wp;
  p && ((sn += p.snow ?? 0.5), n++);
 });
 sn = n ? sn / n : 0.5;
 if (a.ri && sn > 0.05) {
  const m = iceLife({ objs, cam: pcam.position, Ht, wet, amt: Math.min(1, a.ri * sn * 1.6), seed: S.terrain.seed * 53 + (S.nature.reroll | 0) });
  m && LIFE.add(m);
 }
}
const lifeQ = () => {
 clearTimeout(lifeT);
 lifeT = setTimeout(buildLife, 400);
};
// on commit / undo: re-well, re-plaster or rebuild only what the changed settings touch
function natSync() {
 const a = NAT(),
  K = {
   u: a.un,
   w: [a.wd, a.ri, S.fog.on, S.fog.density].join(),
   l: JSON.stringify([S.nature, S.snowfall.on, S.snowfall.count, S.snowfall.blow, S.snowfall.drift, S.snowfall.gust, S.snowfall.wind, S.fog.on, S.fog.density])
  };
 if (NK.u != null && K.u !== NK.u) {
  objs.traverse(o => o.userData.wp && wells(o));
  dirty('scene');
 }
 if (NK.w != null && K.w !== NK.w) windSync();
 if (K.l !== NK.l) lifeQ();
 NK = K;
}

// ---------- fog / snowfall ----------
// fog density by height: exp(-k (y - base)) from -4 m to the fog height, the same in the editor and the tracer (vendor/gpt patched to integrate it exactly). FT / FKN / fogW only set the
// falloff (from the old hand-tuned profile) and the normalisation that keeps the density slider's total column of fog
// render-group uniforms: written every render call. Default (object-group) uniforms only reach the GPU when the mesh/material changes, so the fog froze at its load-time value and a split view's top pass (FOGD 0) never differed
const FT = [0, 0.06, 0.14, 0.3, 0.6, 0.7, 0.85, 1],
 FKN = [4.4, 3.4, 1.7, 0.85, 0.3, 0.27, 0.22, 0.2],
 fogW = fo => FT.map((t, i) => (1 + (FKN[i] - 1) * fo) * (t <= 0.7 ? 1 : (s => s * s * (3 - 2 * s))((1 - t) / 0.3))),
 fogAvg = w => w.reduce((a, x, i) => (i ? a + ((FT[i] - FT[i - 1]) * (x + w[i - 1])) / 2 : 0), 0);
const rUni = v => tUni(v).setGroup(renderGroup),
 FB0 = rUni(-4),
 FTOP = rUni(66),
 FKK = rUni(0.04),
 FOGK = rUni(0.6),
 fogOD = (() => {
  const m = tCP.y.add(tPW.y).mul(0.5),
   hh = tCP.y.sub(tPW.y).abs().mul(0.5).max(0.5),
   a = m.sub(hh).clamp(FB0, FTOP),
   b = m.add(hh).clamp(FB0, FTOP),
   x = b.sub(a).mul(FKK).max(1e-5);
  return tExp(a.sub(FB0).mul(FKK).negate())
   .mul(b.sub(a))
   .mul(tF(1).sub(tExp(x.negate())).div(x))
   .div(hh.mul(2));
 })(); // mean of exp(-k (y - base)) over the height span the camera->point ray crosses (0 outside the layer)
const FOGC = rUni(new THREE.Color()),
 FOGD = rUni(0);
let fogD0 = 0;
scene.fogNode = tFog(
 FOGC,
 tF(1)
  .sub(tExp(tPV.length().negate().mul(FOGD).mul(fogOD)))
  .max(tSmooth(2400, 3100, tPV.length()).mul(FOGD.sign()))
); // by distance, not view depth, so the haze doesn't shift as the camera turns; the terrain's far edge (450 m) melts fully into the fog
// the edit-view sky gets the same haze, for the fog a ray crosses up to the slab tops (FOGK = column mean / bottom density) (all of it at and below the horizon), so sky and fogged ground meet without a seam
const FOGH = rUni(0),
 BGI = rUni(1);
scene.backgroundNode = mix(
 tTex(sky, equirectUV(tDir)).mul(BGI),
 FOGC,
 tF(1).sub(
  tExp(
   FOGD.mul(FOGK)
    .negate()
    .mul(FOGH.div(tDir.y.max(1e-3)).min(440))
  )
 )
);
// fog as visibility: meteorological range V = 3.912 / extinction (2% contrast, Koschmieder) at eye height, i.e. in the bottom slab (density × its normalised weight)
const fogK = () => {
  const w = fogW(S.fog.falloff);
  return w[0] / fogAvg(w);
 },
 fogVis2m = d => 3.912 / (d * fogK()),
 FV = {
  get m() {
   return Math.round(fogVis2m(S.fog.density));
  },
  set m(v) {
   S.fog.density = +(3.912 / (v * fogK())).toFixed(5);
  }
 };
// the tracer's fog: a single round layer (48-gon: a square's corners made the horizon haze thicker looking diagonally) with height falloff (vendor/gpt, patched: heightFalloff / heightBase)
let fogFall = [0.04, -4];
const fogBoxes = [0].map(() => {
 const b = new THREE.Mesh(new THREE.CylinderGeometry(0.5, 0.5, 1, 48), new FogVolumeNodeMaterial());
 b.userData.raster = b.material;
 b.userData.trace = new FogVolumeMaterial();
 scene.add(b);
 return b;
});
// flakes: camera-facing quads with a soft gaussian alpha (no hard edges), so near ones read as soft specks/streaks, not opaque chips
const flakeMat = new THREE.MeshStandardMaterial({
 color: '#ffffff',
 emissive: '#c8d0dc',
 emissiveIntensity: 0.35,
 roughness: 0.9,
 transparent: true,
 opacity: 0.85,
 depthWrite: false,
 side: THREE.DoubleSide,
 map: (() => {
  const N = 64,
   c = Object.assign(document.createElement('canvas'), { width: N, height: N }),
   x = c.getContext('2d'),
   id = x.createImageData(N, N);
  for (let j = 0; j < N; j++)
   for (let i = 0; i < N; i++) {
    const d = Math.hypot(i - N / 2 + 0.5, j - N / 2 + 0.5) / (N / 2);
    id.data.set([255, 255, 255, (255 * Math.exp(-d * d * 5) * (d < 1)) | 0], (j * N + i) * 4);
   }
  x.putImageData(id, 0, 0);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
 })()
});
let snowMesh = null;
function buildSnow() {
 if (snowMesh) {
  scene.remove(snowMesh);
  snowMesh.geometry.dispose();
  snowMesh.dispose();
  snowMesh = null;
 }
 clampS('snowfall');
 const F = S.snowfall;
 if (!F.on) return dirty('scene');
 pcam.updateMatrixWorld();
 const r = mul(11),
  tv = Math.tan((pcam.fov * D2R) / 2) * 1.15,
  th = tv * pcam.aspect,
  m = new THREE.Matrix4(),
  q = new THREE.Quaternion(),
  v = new THREE.Vector3(),
  sc = new THREE.Vector3(),
  qr = new THREE.Quaternion(),
  wh = new THREE.Color(1, 1, 1);
 snowMesh = new THREE.InstancedMesh(new THREE.PlaneGeometry(2, 2), flakeMat, F.count);
 const dd = new Float32Array(F.count),
  cq = pcam.getWorldQuaternion(new THREE.Quaternion());
 for (let i = 0; i < F.count; i++) {
  const nr = i < F.count * 0.002,
   /* a few near (.5-3 m) big soft out-of-focus flakes; the rest even in volume (d ∝ cbrt) */ d = nr
    ? 0.5 + r() * 2.5
    : Math.cbrt(27 + r() * (F.area ** 3 - 27));
  v.set((r() * 2 - 1) * d * th, (r() * 2 - 1) * d * tv, -d).applyMatrix4(pcam.matrixWorld);
  dd[i] = d;
  const z = F.size * 0.55 * (0.25 + r() ** 2.5 * 1.35) * (nr ? 2.5 : d > F.area * 0.5 ? 0.7 : 1);
  const ang = F.streak > 0 ? (F.wind + (r() - 0.5) * 8) * D2R : r() * 6.2832;
  q.copy(cq).multiply(qr.set(0, 0, Math.sin(ang / 2), Math.cos(ang / 2))); // real flakes 2-5 mm, a few clumps, more tiny far ones; full random roll unless streaked by wind
  snowMesh.setMatrixAt(i, m.compose(v, q, sc.set(z, z + (F.streak > 0 ? 0.05 * F.streak * (0.8 + r() * 0.4) : 0), z)));
  snowMesh.setColorAt(i, wh); // streak: fall ~1 m/s × shutter (slider = shutter × 10 s); white, sky glow (emissive) so no grey specks in shade
 }
 snowMesh.computeBoundingSphere();
 snowMesh.userData.b = { m: snowMesh.instanceMatrix.array.slice(), d: dd, h: tv, q0: pcam.quaternion.clone(), p0: pcam.position.clone() };
 snowMesh.frustumCulled = false;
 scene.add(snowMesh);
 if (S.anim.t) snowAt(S.anim.t);
 dirty('scene');
}
// timeline: flakes fall and sway, drift with the wind roll, and ride along with the camera (its rotation and move since the build) so the frame stays full; each wraps in a band around its own start, so t = 0 is exactly the built layout
const hsh = i => (Math.sin(i * 12.9898) * 43758.5453) % 1,
 wrapB = (s, h) => {
  s %= 2 * h;
  return s > h ? s - 2 * h : s;
 };
function snowAt(t) {
 const m = snowMesh,
  b = m?.userData.b;
 if (!b) return;
 const A = m.instanceMatrix.array,
  dq = pcam.quaternion.clone().multiply(b.q0.clone().invert()),
  v = new V3(),
  a = S.snowfall.wind * D2R,
  cx = Math.cos(a),
  cz = Math.sin(a);
 for (let i = 0; i < m.count; i++) {
  const o = i * 16,
   h = 1 + b.d[i] * b.h * 1.2,
   r = Math.abs(hsh(i)),
   r2 = Math.abs(hsh(i + 0.5)),
   fall = wrapB((0.7 + 0.5 * r) * t, h),
   dr = wrapB((0.3 + 0.5 * r2) * t, h) + 0.12 * Math.sin(t * 1.3 + i);
  for (let c = 0; c < 3; c++) {
   v.fromArray(b.m, o + c * 4)
    .applyQuaternion(dq)
    .toArray(A, o + c * 4);
  }
  v.set(b.m[o + 12] - b.p0.x, b.m[o + 13] - b.p0.y, b.m[o + 14] - b.p0.z).applyQuaternion(dq);
  A[o + 12] = pcam.position.x + v.x + dr * cx;
  A[o + 13] = pcam.position.y + v.y - fall;
  A[o + 14] = pcam.position.z + v.z + dr * cz;
 }
 m.instanceMatrix.needsUpdate = true;
 dirty('xf');
}

// ---------- apply settings ----------
// editor fog is unlit, so tint it by sky + sun strength (defaults give 1); the path tracer lights its fog for real
// fog colour = the picker as a tint on the horizon light (sky bottom + some sun, hue only), so fog and sky meet without a seam
const fogCol = c => {
 const b = new THREE.Color(S.sky.bottom).add(new THREE.Color(S.sun.color).multiplyScalar(Math.min(1, S.sun.intensity) * 0.35)),
  l = b.r * 0.2126 + b.g * 0.7152 + b.b * 0.0722 || 1;
 return c.set(S.fog.color).multiply(b.multiplyScalar(1 / l).lerp(new THREE.Color(1, 1, 1), 0.4));
};
// trace albedo: neutral water droplets (white, .995), the traced sky + sun light colours the fog for real (a tint here counted that colour twice and made the other channels absorb); glow < 1 dims it. The picker tint stays on the editor preview
const fogTr = (m, k) => m.color.setScalar(0.995 * Math.min(1, k));
const tintFog = () => {
 const k = (S.sky.intensity * 0.8 + S.sun.intensity * 0.57) * Math.min(1, S.fog.glow * 1.4);
 fogCol(FOGC.value).multiplyScalar(k);
 allFog().forEach(b => {
  fogCol(b.userData.raster.color).multiplyScalar(k);
  fogTr(b.userData.trace, b.userData.tk ?? S.fog.glow);
 });
};
// sky radiance = CIE overcast luminance L(h) = Lz(1 + 2 sin h)/3 (zenith 3x the horizon; the fog makes the bright horizon), hue blended horizon -> zenith from the pickers,
// Lz set so the ground gets the same irradiance as the old horizon-bright gradient (exposure holds). Plus the sun seen through cloud: a soft ~1° disc and a ~5° aureole
// (15% + 30% of the sun light's irradiance; texel -> direction as the tracer's equirectUvToDirection, not Spherical), so a low sun reads through the fog and the env adds a soft penumbra to the tracer's hard directional shadow
const lumC = c => c.r * 0.2126 + c.g * 0.7152 + c.b * 0.0722,
 _sd = new THREE.Vector3();
const skyGen = () => {
 const k = S.sky,
  t = new THREE.Color(k.top),
  b = new THREE.Color(k.bottom),
  e = k.exponent,
  o = new THREE.Color();
 let E = 0;
 for (let i = 0.5; i < 32; i++) {
  const y = i / 32;
  E += (lumC(o.lerpColors(b, t, ((y + 1) / 2) ** e)) * y) / 32;
 }
 const Lz = (E * 18) / 7,
  tn = t.clone().multiplyScalar(1 / (lumC(t) || 1)),
  bn = b.clone().multiplyScalar(1 / (lumC(b) || 1)),
  d = sun.userData.dir,
  sc = new THREE.Color(S.sun.color),
  si = d && S.sun.intensity > 0 ? S.sun.intensity / k.intensity : 0,
  sD = 0.01745,
  sG = 0.0873,
  sB = 0.26,
  pD = (0.12 * si) / (6.2832 * sD * sD),
  pG = (0.25 * si) / (6.2832 * sG * sG * 1.04),
  pB = (0.08 * si) / (6.2832 * sB * sB * 0.7),
  Rv = d && new THREE.Vector3(d.z, 0, -d.x).normalize(),
  Uv = d && new THREE.Vector3().crossVectors(d, Rv),
  dh = d ? Math.hypot(d.x, d.z) || 1 : 1,
  wt = 0.025 + 0.025 * Math.min(1, S.sun.intensity / 0.35);
 // the cloud-lit sky: a few % warmer toward the sun's azimuth (low down), cooler blue-grey opposite and at the zenith, luminance kept: warm key light, cool shade.
 // Sun through cloud: ~1° disc, a ~5° aureole stretched along the horizon and lumpy (uneven cloud depth), and a faint ~15° glow sagging toward the horizon (12% + 25% + 8% of the sun's irradiance)
 sky.generationCallback = (polar, uv, coord, c) => {
  const sp = Math.sin(polar.phi);
  _sd.set(sp * Math.cos(polar.theta), Math.cos(polar.phi), sp * Math.sin(polar.theta));
  const y = Math.max(0, _sd.y);
  c.lerpColors(bn, tn, y ** (e / 1.5)).multiplyScalar((Lz * (1 + 2 * y)) / 3);
  if (d) {
   const w = wt * (((_sd.x * d.x + _sd.z * d.z) / dh / (Math.hypot(_sd.x, _sd.z) || 1)) * (1 - y) ** 1.5 - 0.4 * y),
    L = lumC(c);
   c.r *= 1 + w;
   c.g *= 1 + 0.3 * w;
   c.b *= 1 - 1.1 * w;
   c.multiplyScalar(L / (lumC(c) || 1));
  }
  if (si && _sd.y > -0.02) {
   const f = _sd.dot(d),
    ax = Math.atan2(_sd.dot(Rv), f),
    ay = Math.atan2(_sd.dot(Uv), f),
    ph = Math.atan2(ay, ax),
    gx = ax - 0.25 * sG,
    w =
     (pD * Math.exp(-(ax * ax + ay * ay) / (2 * sD * sD)) +
      pG * (1 + 0.22 * Math.sin(2 * ph + 0.7) + 0.14 * Math.sin(3 * ph + 2.1)) * Math.exp(-((gx * gx) / 1.69 + (ay * ay) / 0.64) / (2 * sG * sG)) +
      pB * Math.exp(-((ax + 0.3 * sB) ** 2 + (ay + 0.15 * sB) ** 2 / 0.49) / (2 * sB * sB))) *
     Math.min(1, (_sd.y + 0.02) / 0.04);
   c.r += sc.r * w;
   c.g += sc.g * w;
   c.b += sc.b * w;
  }
 };
 sky.update();
 // editor only (the tracer ignores hemisphere lights and bounces for real): snow bounce. Lit snow (albedo .88) sends up .88 (E_sky + E_sun) / π, the env's lower half only Lz/3:
 // the hemisphere light (dark sky side, snow-coloured ground side) adds the difference, so trunks and branch undersides pick up the bright ground like the trace
 const Es = Math.PI * Lz * k.intensity * 0.351,
  Eu = S.sun.intensity * Math.max(0, Math.sin(S.sun.elev * D2R)) * 1.45 * 0.88,
  g = bn
   .clone()
   .lerp(tn, 0.5)
   .multiplyScalar(Es / (lumC(bn.clone().lerp(tn, 0.5)) || 1))
   .add(sc.clone().multiplyScalar(Eu / (lumC(sc) || 1)))
   .multiply(new THREE.Color(0.965, 0.973, 0.98));
 bounce.intensity = lumC(g);
 bounce.groundColor.copy(g.multiplyScalar(1 / (bounce.intensity || 1)));
};
const bounce = new THREE.HemisphereLight(0, 0xffffff, 0);
scene.add(bounce);
const applySky = () => {
 clampS('sky');
 const k = S.sky;
 skyGen();
 scene.environmentIntensity = scene.backgroundIntensity = BGI.value = k.intensity;
 tintFog();
 dirty('env');
};
// a weak overcast sun (< .3) casts no shadow in the preview: its shadows don't show, and the shadow pass redraws every caster
// shadow box (±60 m) follows the render camera, centred 35 m ahead of it, so shadows stay sharp where you look
const aimSun = () => {
 const d = sun.userData.dir;
 if (!d) return;
 const c = pcam.getWorldDirection(new THREE.Vector3()).setY(0).normalize().multiplyScalar(35).add(pcam.position);
 c.y = H(c.x, c.z);
 sun.target.position.copy(c);
 sun.position.copy(c).addScaledVector(d, 250);
 sun.target.updateMatrixWorld();
};
const applySun = () => {
 clampS('sun');
 const s = S.sun,
  e = s.elev * D2R,
  a = s.azim * D2R;
 sun.userData.dir = new THREE.Vector3(Math.cos(e) * Math.sin(a), Math.sin(e), Math.cos(e) * Math.cos(a));
 aimSun();
 sun.intensity = s.intensity;
 sun.color.set(s.color);
 sun.visible = s.intensity > 0;
 sunU.value.copy(sun.userData.dir);
 sunC.value.copy(sun.color).multiplyScalar(s.intensity);
 sun.castShadow = s.intensity >= 0.3;
 skyGen();
 tintFog();
 dirty('lights');
 dirty('env');
};
// valley-fog pockets: 2 nested domes (bigger = thinner) per hollow of the terrain, so fog pools and edges fade instead of a flat sheet.
// the tracer sums nested volumes (stack of 4: slab + 3 layers), so pockets are kept apart and every layer gets its own material
const pockets = new THREE.Group();
scene.add(pockets);
const allFog = () => [...fogBoxes, ...pockets.children],
 AIR = 1200,
 fogShow = b => S.fog.on || fogBoxes.includes(b); // fog off still leaves clear winter air (~1.2 km visibility, no pockets): real air always fades distance
const fogDens = () => (S.fog.on ? S.fog.density : 3.912 / (AIR * fogK()));
let pockK = '',
 slabK = '';
// pockets are placed again only when their count or the terrain changed; slider ticks just set the material values (no new shaders)
function buildPockets() {
 const f = S.fog,
  cp = pcam.position,
  cd = pcam.getWorldDirection(new THREE.Vector3()),
  key = [f.pockets, S.terrain.seed, terrain.geometry.id, Math.round(cp.x / 40), Math.round(cp.z / 40), Math.round(Math.atan2(cd.x, cd.z) * 2)].join();
 if (key === pockK)
  return pockets.children.forEach(b => {
   for (const m of [b.userData.raster, b.userData.trace]) {
    m.density = f.density * b.userData.dk;
    m.color.set(f.color);
    m.scatterAnisotropy = f.aniso;
   }
   b.userData.tk = f.glow;
   fogTr(b.userData.trace, f.glow);
   fogHF(b);
  });
 pockK = key;
 pockets.children.forEach(b => {
  b.geometry.dispose();
  b.userData.raster.dispose();
  b.userData.trace.dispose();
 });
 pockets.clear();
 const r = mul(S.terrain.seed * 31 + 5),
  P = [];
 for (let x = -330; x <= 330; x += 30)
  for (let z = -330; z <= 330; z += 30) {
   const px = x + (r() - 0.5) * 20,
    pz = z + (r() - 0.5) * 20,
    h = H(px, pz);
   let s = 0,
    low = true;
   for (let a = 0; a < 8; a++) {
    const n = H(px + Math.cos(a * 0.785) * 30, pz + Math.sin(a * 0.785) * 30);
    s += n - h;
    if (n < h) low = false;
   }
   if (low || r() < 0.12) P.push({ x: px, z: pz, h, d: s / 8 + r() * 0.3 });
  }
 P.sort((a, b) => b.d - a.d);
 const keep = [];
 for (const p of P) {
  if (keep.length >= (f.pockets ?? 0)) break;
  p.R = 15 + r() * 45;
  if (keep.every(q => Math.hypot(p.x - q.x, p.z - q.z) > 2.1 * (p.R + q.R))) keep.push(p);
 }
 for (const p of keep) {
  const k = 0.8 + r() * 2.2,
   ht = 3 + r() * 9;
  [
   [2, 2.2, 0.3],
   [1, 1.1, 0.55]
  ].forEach(([w, hh, d]) => {
   // domes (ellipsoids centred on the ground): the path through one thins to 0 at its rim and top, where a box's flat top and walls cut a hard line
   const b = new THREE.Mesh(new THREE.SphereGeometry(0.5, 32, 16), new FogVolumeNodeMaterial());
   b.userData.raster = b.material;
   b.userData.trace = new FogVolumeMaterial();
   const y1 = p.h + ht * hh,
    y0 = 2 * p.h - y1;
   b.scale.set(2 * p.R * w * (0.8 + r() * 0.4), y1 - y0, 2 * p.R * w * (0.8 + r() * 0.4));
   b.position.set(p.x, (y0 + y1) / 2, p.z);
   b.rotation.y = r() * 3;
   for (const m of [b.userData.raster, b.userData.trace]) {
    m.density = f.density * k * d;
    m.color.set(f.color);
    m.scatterAnisotropy = f.aniso;
   }
   b.userData.tk = f.glow;
   fogTr(b.userData.trace, f.glow);
   b.userData.dk = k * d;
   b.userData.hy = p.h;
   fogHF(b);
   pockets.add(b);
  });
 }
 // ground wisps (28-128 m out: the near field stays clear so close trunks keep their darks, the banks step the depth): low, snaking, noise-edged streamers of denser fog; never overlap each other (slab + 2 pocket boxes + 1 wisp = the tracer's 4-volume stack)
 const n3 = createNoise3D(mul(S.terrain.seed * 13 + 1)),
  W = [];
 for (let t = 0; W.length < (f.pockets ?? 0) && t < 3000; t++) {
  const a = 6 + r() ** 1.5 * 12,
   R = a * 1.6,
   dd = 28 + r() * 100,
   an = Math.atan2(cd.x, cd.z) + (r() - 0.5) * 1.6,
   x = cp.x + Math.sin(an) * dd,
   z = cp.z + Math.cos(an) * dd;
  if (W.every(w => Math.hypot(w.x - x, w.z - z) > w.R + R)) W.push({ x, z, a, R });
 }
 for (const { x, z, a } of W) {
  const g = new THREE.IcosahedronGeometry(1, 2),
   P = g.attributes.position,
   b = a * (0.3 + r() * 0.25),
   c = 0.5 + r() * Math.min(2.2, a * 0.2),
   ph = r() * 6.283,
   o = r() * 99,
   k = 1.5 + r() * 3;
  for (let i = 0; i < P.count; i++) {
   const vx = P.getX(i),
    vy = P.getY(i),
    vz = P.getZ(i),
    m = 1 + 0.14 * n3(vx * 1.1 + o, vy * 1.1, vz * 1.1);
   P.setXYZ(i, vx * a * m, vy * c * m, vz * b * m);
  }
  const w = new THREE.Mesh(g, new FogVolumeNodeMaterial());
  w.userData.raster = w.material;
  w.userData.trace = new FogVolumeMaterial();
  w.position.set(x, H(x, z) + c * 0.3, z);
  w.rotation.y = r() * 6.283;
  for (const m of [w.userData.raster, w.userData.trace]) {
   m.density = f.density * k;
   m.color.set(f.color);
   m.scatterAnisotropy = f.aniso;
  }
  w.userData.tk = f.glow;
  fogTr(w.userData.trace, f.glow);
  w.userData.dk = k;
  w.userData.hy = H(x, z);
  fogHF(w);
  pockets.add(w);
 }
 // distant fog banks (their near end 160 m+ out, up to 1.4 km: past the wisps so the tracer's 4-volume stack never overflows): long flat lenses lying low along the far land, thicker in
 // the valleys, so ridges behind each other separate into layers of haze instead of one even fade. Same height falloff as the main layer, so they thin upward too
 for (let i = 0, t = 0; i < Math.ceil((f.pockets ?? 0) * 0.75) && t < 200; t++) {
  const L = 140 + r() * 380,
   dd = 160 + L / 2 + r() ** 0.8 * 900,
   an = Math.atan2(cd.x, cd.z) + (r() - 0.5) * 2.2,
   x = cp.x + Math.sin(an) * dd,
   z = cp.z + Math.cos(an) * dd,
   Wd = L * (0.25 + r() * 0.3),
   ht = 10 + r() * 22;
  if (pockets.children.some(o => o.userData.bank && Math.hypot(o.position.x - x, o.position.z - z) < (o.userData.bank + L) * 0.5)) continue;
  const g = new THREE.IcosahedronGeometry(0.5, 3),
   P = g.attributes.position,
   o = r() * 99;
  for (let j = 0; j < P.count; j++) {
   const vx = P.getX(j),
    vy = P.getY(j),
    vz = P.getZ(j),
    m = 1 + 0.18 * n3(vx * 2 + o, vy * 2, vz * 2);
   P.setXYZ(j, vx * L * m, vy * ht * 2 * m, vz * Wd * m);
  }
  const b = new THREE.Mesh(g, new FogVolumeNodeMaterial()),
   y = Math.min(H(x, z), H(x + 60, z), H(x - 60, z), H(x, z + 60), H(x, z - 60)),
   k = 0.6 + r() * 1.6;
  b.userData.raster = b.material;
  b.userData.trace = new FogVolumeMaterial();
  b.position.set(x, y, z);
  b.rotation.y = an + Math.PI / 2 + (r() - 0.5) * 0.8;
  for (const m of [b.userData.raster, b.userData.trace]) {
   m.density = f.density * k;
   m.color.set(f.color);
   m.scatterAnisotropy = f.aniso;
  }
  b.userData.tk = f.glow;
  fogTr(b.userData.trace, f.glow);
  Object.assign(b.userData, { dk: k, hy: y, bank: L });
  fogHF(b);
  pockets.add(b);
  i++;
 }
}
// pockets, wisps and banks share the main layer's falloff (from their own ground): the tracer sums volumes with one falloff exactly
const fogHF = b => Object.assign(b.userData.trace, { heightFalloff: fogFall[0], heightBase: b.userData.hy });
const fogVis = () => {
 pockets.visible = traced();
 allFog().forEach(b => {
  b.visible = fogShow(b) && active === pcam;
  b.material = b.userData[traced() ? 'trace' : 'raster'];
 });
}; // editor preview: slabs only, the tracer adds the pockets
const applyFog = () => {
 clampS('fog');
 const f = S.fog,
  w = fogW(f.falloff),
  avg = fogAvg(w);
 fogVis();
 const fd = fogDens();
 fogD0 = (fd * w[0]) / avg;
 const E = FT.map(t => -4 + t * f.height),
  E1 = -4 + 0.085 * f.height;
 // ground mist follows the land: lift every slab top so the dense bottom layer covers the hills around the scene (75th percentile of terrain within 240 m + 2 m), else trees up a slope stand above the haze and read as pasted on
 const hs = [];
 for (let x = -240; x <= 240; x += 30) for (let z = -240; z <= 240; z += 30) hs.push(Ht(ctlC.target.x + x, ctlC.target.z + z));
 hs.sort((a, b) => a - b);
 const lift = Math.max(0, hs[Math.floor(hs.length * 0.75)] + 2 - E1);
 for (let i = 1; i < E.length; i++) E[i] += lift;
 // one fog layer whose density falls off exponentially with height (the tracer integrates it exactly: no slab steps). The falloff follows the profile's drop from the ground to 60% of its height, and at least
 // to 1/6 at the top so the layer's lid never reads as an edge; ground density stays fd * w0 / avg, so eye-level visibility (the slider) is unchanged
 const y0 = E[0],
  y1 = E[7],
  k = Math.max(Math.log(w[0] / w[4]) / (E[4] - y0), Math.log(6) / (y1 - y0)),
  D = 5600,
  b = fogBoxes[0];
 FB0.value = y0;
 FTOP.value = y1;
 FKK.value = k;
 FOGK.value = (1 - Math.exp(-k * (y1 - y0))) / (k * (y1 - y0));
 fogFall = [k, y0];
 b.scale.set(D, y1 - y0, D);
 b.position.y = (y0 + y1) / 2; // 2.8 km radius: past the far hills (.5-2.5 km), so farther ridges fade more, like the editor's distance fog
 for (const m of [b.userData.raster, b.userData.trace]) {
  m.density = fogD0 * (f.on && (f.pockets ?? 0) ? 0.5 : 1);
  m.color.set(f.color);
  m.scatterAnisotropy = f.aniso;
 }
 Object.assign(b.userData.trace, { heightFalloff: k, heightBase: y0 });
 b.userData.tk = f.glow * 1.3;
 fogTr(b.userData.trace, b.userData.tk); // the old bottom slabs glowed up to 1.4x: most of the fog's light now scatters near the ground
 const k0 = pockK + slabK;
 slabK = [f.on, f.height, lift.toFixed(1)].join();
 buildPockets();
 fogVis();
 tintFog();
 dirty(k0 === pockK + slabK ? 'mat' : 'scene');
};
const fast = () => S.render.draft || live(),
 maxS = () => (fast() && S.render.denoise ? Math.min(S.render.samples || 16, live() ? 12 : 16) : S.render.samples); // draft / live preview: stop early (16 / 12) so the denoiser runs within seconds
/* adaptive sampling targets: the standard error a pixel retires under; it stops the render once every pixel has */
const NOISE = { None: 0, Low: 0.01, Medium: 0.02, High: 0.04 };
const applyRender = () => {
 clampS('render');
 const r = S.render;
 r.noise = Object.values(NOISE).reduce((a, v) => (Math.abs(v - r.noise) < Math.abs(a - r.noise) ? v : a), 0);
 PXF.value = r.filter ?? 0.5;
 renderer.toneMapping = THREE[r.tone + 'ToneMapping'];
 renderer.toneMappingExposure = r.exposure;
 layout();
 if (pt) {
  pt.renderScale = live() ? 0.4 : r.draft ? 0.5 : 1;
  pt.maxBounces = fast() ? Math.min(r.bounces, 3) : r.bounces;
  pt.maxFogBounces = live() ? Math.min(r.fogBounces, 1) : r.fogBounces;
  pt.maxSamples = maxS();
  pt.noiseTarget = r.noise;
  rStopped = false;
  pt.targetFrameTime = r.speed;
  pt.reset();
 }
 liveSync();
};
// every frame aspect is a crop of a 36 x 24 mm sensor (filmGauge = the long side: 36 down to 3:2, then 24 x aspect, e.g. 30 for 4:5), so focal lengths frame as on a real full-frame camera in portrait too
const gauge = () => {
 pcam.filmGauge = Math.min(36, 24 * Math.max(pcam.aspect, 1 / pcam.aspect));
 pcam.setFocalLength(S.cam.focal);
};
function applyCam() {
 clampS('cam');
 const c = S.cam;
 gauge();
 $('vig').style.opacity = vigA();
 pcam.fStop = c.fStop;
 pcam.apertureBlades = c.blades;
 if (c.af) autofocus();
 pcam.focusDistance = c.focus;
 pcam.updateProjectionMatrix();
 dirty('cam');
 lensUI();
}
const ray = new THREE.Raycaster(),
 AFR = [];
for (let i = -4; i <= 4; i++) for (let j = -4; j <= 4; j++) AFR.push([i, j]);
AFR.sort((a, b) => Math.hypot(...a) - Math.hypot(...b));
// focus on the subject nearest the frame centre (figures/trees first), else the ground there
function autofocus() {
 pcam.updateMatrixWorld();
 let h = null;
 ray.firstHitOnly = true; // nearest-to-centre ray first, stop at the first hit (the old loop cast all 81 rays through every instanced tree, ~3 s on Fog Grove)
 for (const [i, j] of AFR) {
  ray.setFromCamera({ x: i * 0.05, y: j * 0.05 }, pcam);
  const k = ray.intersectObjects(objs.children, true).find(h => shown(h.object));
  if (k) {
   h = k;
   break;
  }
 }
 ray.firstHitOnly = false;
 if (!h) {
  ray.setFromCamera({ x: 0, y: 0 }, pcam);
  h = hit([terrain, water], false);
 }
 if (h) {
  S.cam.focus = +h.distance.toFixed(2);
  gui?.controllersRecursive().forEach(c => c.updateDisplay());
 }
}
// mono keeps ~12% chroma: warm reeds and blue-grey ice still read through a b&w grade
const filt = (blur = true) => {
 const a = S.art;
 return `grayscale(${a.mono * 0.88}) sepia(${a.sepia}) url(#fsGrade)${blur && a.soft && mode === 'render' ? ` blur(${a.soft}px)` : ''}`;
};
// contrast + brightness as one tone curve (an SVG table, display units): CSS contrast()/brightness() clipped snow above ~.95 and crushed the darks to 0;
// here the overflow past a shoulder (.75) / under a toe (.1) is rolled off into [0, 1] (slope 1 at the knee), so whites keep their gradations and blacks their detail.
// fsCA: lateral chromatic aberration on the preview canvas (red scaled up, blue down about the centre, as in compose) through a displacement map of x/y ramps
const fsvg = document.body.appendChild(document.createElementNS('http://www.w3.org/2000/svg', 'svg')),
 caMap = Object.assign(document.createElement('canvas'), { width: 256, height: 256 });
{
 const x = caMap.getContext('2d'),
  d = x.createImageData(256, 256);
 for (let i = 0; i < 65536; i++) d.data.set([i % 256, i >> 8, 0, 255], i * 4);
 x.putImageData(d, 0, 0);
}
fsvg.setAttribute('style', 'position:absolute;width:0;height:0;pointer-events:none');
fsvg.setAttribute('aria-hidden', 'true');
const cm = (v, o) => `<feColorMatrix in="SourceGraphic" values="${v} 0 0 0 1 0" result="${o}"/>`,
 dm = (i, o) => `<feDisplacementMap in="${i}" in2="m" xChannelSelector="R" yChannelSelector="G" result="${o}"/>`;
fsvg.innerHTML = `<filter id="fsGrade" color-interpolation-filters="sRGB"><feComponentTransfer><feFuncR type="table"/><feFuncG type="table"/><feFuncB type="table"/></feComponentTransfer></filter>
<filter id="fsCA" x="0" y="0" width="1" height="1" color-interpolation-filters="sRGB"><feImage href="${caMap.toDataURL()}" preserveAspectRatio="none" result="m"/>${cm('1 0 0 0 0 0 0 0 0 0 0 0 0 0 0', 'cr')}${cm('0 0 0 0 0 0 1 0 0 0 0 0 0 0 0', 'cg')}${cm('0 0 0 0 0 0 0 0 0 0 0 0 1 0 0', 'cb')}${dm('cr', 'r')}${dm('cb', 'b')}
<feComposite in="r" in2="cg" operator="arithmetic" k2="1" k3="1" result="rg"/><feComposite in="rg" in2="b" operator="arithmetic" k2="1" k3="1"/></filter>`;
const gradeCurve = a => {
 const c = a.contrast,
  b = a.bright,
  hi = (0.5 * c + 0.5) * b,
  lo = (0.5 - 0.5 * c) * b,
  K = 0.75,
  k0 = 0.1;
 const f = u =>
  u > K && hi > 1
   ? K + (u - K) / (1 + ((u - K) * (hi - 1)) / ((1 - K) * (hi - K)))
   : u < k0 && lo < 0
     ? k0 - (k0 - u) / (1 + ((k0 - u) * -lo) / (k0 * (k0 - lo)))
     : Math.min(1, Math.max(0, u));
 const v = Array.from({ length: 65 }, (_, i) => f(((i / 64 - 0.5) * c + 0.5) * b).toFixed(4)).join(' ');
 fsvg.querySelectorAll('#fsGrade feComponentTransfer > *').forEach(e => e.setAttribute('tableValues', v));
};
// lift colour: screen-blending a cool colour raises the shadows toward blue (overcast skylight) and leaves the highlights alone.
// lift = black level in display (sRGB) units: .03 -> 3% (as linear it was decoded to ~19% grey, so nothing in a render could go darker than mid-grey)
const liftRGB = a => {
 const c = new THREE.Color(a.liftTint ?? '#ffffff').getRGB({}, THREE.SRGBColorSpace);
 return `rgb(${[c.r, c.g, c.b].map(v => v * a.lift * 255).join()})`;
};
// film + lens: a faint lens (halation on bright fog, soft corners) on every look but 'Clean'; the vignette slider strengthens it. Grain can go to 0 on every look (grainMin)
const film = a => {
 const l = a.preset === 'Clean' ? 0 : 0.6 + a.vignette;
 return { g: a.grain, l, h: 0.16 * l * (a.preset === 'Overcast photo' ? 0.5 : 1) };
}; // h = halation strength, half on the overcast look (no bright sources to bloom)
// halation: only near-white tones (above ~.97 display, after the grade: fog glare, a sun) blurred wide and barely warm, screen-blended at low strength. out = small canvas, stretched by CSS or compose
// brightness(b) contrast(C) maps .97 -> 0 and 1 -> 1: C = (1 + .97) / (1 - .97), b = .5 + .5 / C (the old .6 / 5 started at .67, so all snow got a warm veil)
function lensMap(src, w, h, out = document.createElement('canvas')) {
 out.width = Math.max(1, (w / 6) | 0);
 out.height = Math.max(1, (h / 6) | 0);
 const x = out.getContext('2d');
 x.filter = `${filt(false)} brightness(.5076) contrast(65.7) blur(${Math.max(1, out.width / 90)}px)`;
 x.drawImage(src, 0, 0, out.width, out.height);
 x.filter = 'none';
 x.globalCompositeOperation = 'multiply';
 x.fillStyle = '#fff6ef';
 x.fillRect(0, 0, out.width, out.height);
 x.globalCompositeOperation = 'source-over';
 return out;
}
// cos^4 lens falloff as gradient stops (r = 0 centre .. 1 corner), strength set by the layer opacity
const VIG = Array.from({ length: 9 }, (_, i) => [i / 8, Math.round(255 * Math.cos(Math.atan((i / 8) * 1.1)) ** 4)]);
// vignette opacity: the slider times the lens: wider angle (cos^4 falls faster) and wider aperture (optical vignetting) darken the corners more; 1 at 50 mm f/5.6
const vigA = () => S.art.vignette * Math.min(1.8, Math.max(0.5, (50 / S.cam.focal) ** 0.4 * (5.6 / S.cam.fStop) ** 0.3));
// toning = a white-balance gain, not a 'color' blend (that replaced the hue, so blue shadows went warm too): the tint scaled to max channel 1, multiplied at 2x the amount
const toneHex = a => {
  const c = new THREE.Color(a.tint),
   m = Math.max(c.r, c.g, c.b) || 1;
  return '#' + c.multiplyScalar(1 / m).getHexString();
 },
 toneA = a => Math.min(1, a.tintAmt * 2);
function applyArt() {
 clampS('art');
 grainC?.min(grainMin());
 const a = S.art,
  on = mode === 'render' || a.inEditor;
 gradeCurve(a);
 $('frame').classList.toggle('art', on);
 canvas.style.filter = on ? filt() + (a.ca ? ' url(#fsCA)' : '') : '';
 const k = (a.ca ?? 0) * 1e-3 * (canvas.clientWidth || 1000);
 fsvg.querySelectorAll('#fsCA feDisplacementMap').forEach((e, i) => e.setAttribute('scale', i ? k : -k)); // red sampled inward (scaled up), blue outward
 $('lift').style.background = liftRGB(a);
 gT = -1e9;
 Object.assign($('tone').style, { background: toneHex(a), opacity: toneA(a), mixBlendMode: 'multiply' });
 const F = film(a);
 $('paper').style.opacity = a.paper;
 $('grain').style.opacity = on ? F.g : 0;
 $('vig').style.opacity = vigA();
 $('bloom').style.opacity = on ? F.h : 0;
 $('soft').style.opacity = Math.min(1, F.l);
}

// paper + grain textures, generated once
const paper = document.createElement('canvas'),
 grain = document.createElement('canvas');
{
 paper.width = paper.height = 1024;
 const x = paper.getContext('2d'),
  r = mul(5),
  id = x.createImageData(1024, 1024),
  lo = createNoise2D(r);
 for (let i = 0; i < 1024 * 1024; i++) {
  const px = i % 1024,
   py = (i / 1024) | 0,
   v = 236 + lo(px / 160, py / 160) * 7 + lo(px / 30, py / 30) * 3 + (r() - 0.5) * 14;
  id.data.set([v + 4, v + 1, v - 6, 255], i * 4);
 }
 x.putImageData(id, 0, 0);
 for (let i = 0; i < 2600; i++) {
  x.strokeStyle = `rgba(${r() < 0.5 ? '90,80,60' : '255,255,250'},${0.05 + r() * 0.08})`;
  x.lineWidth = 0.6 + r();
  x.beginPath();
  const px = r() * 1024,
   py = r() * 1024,
   a = r() * 6.3,
   l = 4 + r() * 22;
  x.moveTo(px, py);
  x.quadraticCurveTo(px + (Math.cos(a + 1) * l) / 2, py + (Math.sin(a + 1) * l) / 2, px + Math.cos(a) * l, py + Math.sin(a) * l);
  x.stroke();
 }
 grain.width = grain.height = 256;
 const g = grain.getContext('2d'),
  gd = g.createImageData(256, 256);
 for (let i = 0; i < 65536; i++) {
  const v = 128 + (r() + r() + r() - 1.5) * 120;
  gd.data.set([v, v, v, 255], i * 4);
 }
 g.putImageData(gd, 0, 0);
 $('paper').style.backgroundImage = `url(${paper.toDataURL('image/jpeg', 0.9)})`;
}

// ---------- layout ----------
// camera view/render: canvas = camera frame. 3D/top: canvas fills the area. split: top on the left, camera frame on the right
let layKey = '';
function layout() {
 const m = $('main'),
  [aw, ah] = S.cam.aspect.split(':').map(Number),
  a = aw / ah,
  W = m.clientWidth - 40,
  Hh = m.clientHeight - 40,
  one = view === 'cam' || mode === 'render';
 const cw = Math.floor(Math.min(one ? W : W / 2 - 4, Hh * a)),
  ch = Math.floor(cw / a),
  w = one ? cw : W,
  h = one ? ch : Hh;
 const key = [mode, view, S.cam.aspect, S.render.res, S.render.outW, S.render.outH].join();
 if (mode === 'render' && key === layKey) {
  for (const el of [renderer.domElement, sL]) Object.assign(el.style, { width: cw + 'px', height: ch + 'px' });
  return;
 } // window resize while rendering: rescale on screen only, keep the samples
 layKey = key;
 renderer.setPixelRatio(mode === 'render' && S.render.outW ? Math.min(8192, S.render.outW, 8192 * a) / cw : devicePixelRatio * S.render.res);
 renderer.setSize(w, h);
 VP = view === 'split' && !one ? { L: [0, 0, w - cw - 8, h], R: [w - cw, ((h - ch) / 2) | 0, cw, ch] } : { L: [0, 0, w, h] };
 const C = VP.R ?? (one ? VP.L : null),
  box = (el, r) => r && Object.assign(el.style, { left: r[0] + 'px', top: r[1] + 'px', width: r[2] + 'px', height: r[3] + 'px' });
 box(sL, VP.L);
 box(sR, VP.R);
 sR.style.display = VP.R ? 'block' : 'none';
 box($('guides'), C);
 $('guides').classList.toggle('on', !!C && guides && mode !== 'render');
 const ta = VP.L[2] / VP.L[3];
 ecam.aspect = ta;
 pcam.aspect = a;
 gauge();
 Object.assign(tcam, { left: -60 * ta, right: 60 * ta, top: 60, bottom: -60 });
 [ecam, pcam, tcam].forEach(c => c.updateProjectionMatrix());
 $('vig').style.background = `radial-gradient(circle farthest-corner,${VIG.map(([t, v]) => `rgb(${v},${v},${v}) ${t * 100}%`).join()})`;
 dirty('reset');
}
new ResizeObserver(layout).observe($('main'));

// ---------- path tracer sync ----------
let rebuildT = 0;
// render only: cards get stochastic alpha (soft, film-like needle edges, no hard alphaTest cutout); needle cards also pass a little light (thin translucency)
// the tracer's texture atlas reads every map's image: park maps still loading (or missing, image null) while rendering, restore them after
const TEXK = ['map', 'normalMap', 'roughnessMap', 'aoMap', 'metalnessMap', 'emissiveMap', 'alphaMap', 'bumpMap', 'transmissionMap'];
const parkBlank = on =>
 scene.traverse(o =>
  [o.material ?? []].flat().forEach(m => {
   if (on)
    for (const k of TEXK)
     if (m[k]?.isTexture && !m[k].image) {
      (m.userData.park ??= {})[k] = m[k];
      m[k] = null;
      m.needsUpdate = true;
     }
   if (!on && m.userData.park) {
    Object.assign(m, m.userData.park);
    delete m.userData.park;
    m.needsUpdate = true;
   }
  })
 );
const cardMats = on => {
 waterPT(on);
 parkBlank(on);
 frostPT(on);
 objs.traverse(o => o.userData.lamp && (o.visible = !on));
 /* lit lamps: the tracer lights from the emissive bulb, not the editor point light */ const S = new Set();
 objs.traverse(o => o.material && [o.material].flat().forEach(m => (m.alphaTest || m.userData.at != null || m.userData.thin) && S.add(m)));
 S.forEach(m => {
  const t = m.userData.thin;
  if (on && m.userData.at == null) {
   m.userData.at = m.alphaTest;
   Object.assign(m, t ? {} : { alphaTest: 0, transparent: true }, (m.userData.leaf || t) && { transmission: t || 0.2, ior: 1, thickness: 0 });
  } else if (!on && m.userData.at != null) {
   Object.assign(m, t ? {} : { alphaTest: m.userData.at, transparent: false }, (m.userData.leaf || t) && { transmission: 0 });
   delete m.userData.at;
  } else return;
  m.needsUpdate = true;
 });
};
/* setScene calls run one after another: two overlapping builds mutated cards and LOD under each other */
let PTQ = Promise.resolve();
const ptScene = () =>
 (PTQ = PTQ.catch(() => {}).then(() => {
  applyLOD(pcam);
  cardMats(true);
  return pt.setScene(scene, pcam);
 }));
function dirty(k) {
 wake = performance.now();
 if (!pt || !traced()) return;
 if (k === 'scene') {
  clearTimeout(rebuildT);
  rebuildT = setTimeout(() => ptScene().catch(e => console.warn('setScene', e)), 300);
 } else
  ({
   cam: () => pt.updateCamera(),
   env: () => pt.updateEnvironment(),
   lights: () => pt.updateLights(),
   mat: () => pt.updateMaterials(),
   reset: () => pt.reset(),
   xf: () => pt.updateTransforms()
  })[k]();
}
let t0 = 0,
 stage = '',
 liveWas = false;
function ensurePT() {
 if (pt) return;
 pt = new WebGPUPathTracer(renderer);
 pt.setBVHWorker(GenerateMeshBVHWorker);
 pt.dynamicLowRes = true;
 pt.minSamples = 1;
 pt.maxTransparentBounces = 48;
 /* alpha depth is counted over the whole path (15 by default): a ray through a twig crown, worse after the water bounce, ran out and died */ setDenoise();
 pt.addEventListener('progress', e => {
  stage = e.stage === 'rendering' ? '' : `${e.stage}… ${Math.round((e.progress || 0) * 100)}%`;
 });
}
function liveSync() {
 // enter / leave the traced edit preview when the toggle, the view or the mode changes
 const on = live();
 $('live').classList.toggle('on', !!S.render.live);
 if (on === liveWas) return;
 liveWas = on;
 fogVis();
 if (on) {
  ensurePT();
  applyRender();
  clearTimeout(rebuildT);
  applyLOD(pcam);
  cardMats(true);
  if (S.fog.on) buildPockets();
  fogVis();
  ptScene();
 } else if (mode === 'edit') {
  cardMats(false);
  lodP = null;
  wake = performance.now();
 }
}
async function setMode(m) {
 if (m === mode) return;
 mode = m;
 rPaused = false;
 if (pt) pt.pause = false;
 $('app').classList.toggle('rendering', m === 'render');
 $('mEdit').classList.toggle('on', m === 'edit');
 $('mRender').classList.toggle('on', m === 'render');
 evApply();
 if (m === 'render') {
  prevView = view;
  endTool();
  setView('cam');
  tc.detach();
  if (S.fog.on) buildPockets();
  fogVis();
  if (S.cam.af) applyCam();
  buildSnow();
  if (!pt) {
   ensurePT();
  }
  liveWas = false;
  applyRender();
  rbarUI();
  $('hud').textContent = 'Building scene…';
  clearTimeout(rebuildT);
  applyLOD(pcam);
  cardMats(true);
  await ptScene();
  t0 = performance.now();
 } else {
  lodP = null;
  cardMats(false);
  $('hud').textContent = '';
  rViewReset();
  setView(prevView);
  select(sel);
 }
 applyArt();
}
setInterval(async () => {
 if (mode !== 'render' || !pt) return;
 const c = await pt.getSampleCountsAsync?.().catch(() => null),
  n = c ? Math.floor(c.avg) : 0,
  tg = pt.maxSamples,
  done = pt.complete,
  now = performance.now();
 if (n < (rc?.n ?? 0) - 1) t0 = now; // samples restarted (camera or scene changed)
 rc = { n, min: c?.min ?? 0 };
 if (S.render.noise && !rStopped && !done && c?.finished >= 1) {
  pt.maxSamples = Math.max(1, rc.min);
  rStopped = true;
  rbarUI();
 }
 /* every pixel is under the noise target: stop, so the denoiser runs */ if (!done) tDone = 0;
 else {
  tDone ||= now;
  stage = '';
 }
 $('hud').textContent =
  stage ||
  `${n}${tg && !rStopped ? ' / ' + tg : ''} samples · ${(((tDone || now) - t0) / 1000).toFixed(1)}s${done ? (S.render.denoise ? ' · AI denoised' : ' · done') : rPaused ? ' · paused' : ''}`;
 $('rProg').firstChild.style.width = (done ? 100 : tg ? Math.min(100, (n / tg) * 100) : 0) + '%';
 rbarUI();
}, 500);

// ---------- view / selection ----------
function setView(v) {
 view = v;
 active = { '3d': ecam, top: tcam, split: tcam, cam: pcam }[v];
 sL.cam = active;
 sR.cam = pcam;
 ctlC.connect(v === 'split' ? sR : sL);
 ctlOn();
 tcTo(sL);
 fogVis();
 layout();
 liveSync();
 dirty('cam');
 document.querySelectorAll('#views button').forEach(b => b.classList.toggle('on', b.dataset.v === v));
 $('lens').classList.toggle('on', v === 'cam' || v === 'split');
}
const ctlOn = (on = true) => {
 ctlE.enabled = on && active === ecam;
 ctlT.enabled = on && active === tcam;
 ctlC.enabled = on && (active === pcam || view === 'split');
};
// gizmo follows the viewport under the pointer (not mid-drag; the render camera is never moved from its own view)
function tcTo(el) {
 if (tc.dragging || (el.cam === pcam && tc.object === pcam)) return;
 tc.camera = el.cam;
 if (tc.domElement !== el) tc.connect(el);
 tc.showY = el.cam !== tcam || tc.mode !== 'translate';
}
[sL, sR].forEach(el => {
 el.addEventListener('pointerenter', () => {
  hoverCam = el.cam === pcam;
  tcTo(el);
 });
 el.addEventListener('pointerleave', () => (hoverCam = false));
});
const camSettled = () => {
 if (lifeC && pcam.position.distanceTo(lifeC) > 15) lifeQ();
 aimSun();
 if (S.cam.af) applyCam();
 if (S.snowfall.on) buildSnow();
};
ctlC.addEventListener('change', () => {
 dirty('cam');
});
ctlC.addEventListener('end', () => {
 camSettled();
 commit();
});
tc.addEventListener('dragging-changed', e => ctlOn(!e.value));
tc.addEventListener('objectChange', () => {
 const o = tc.object;
 if (o === pcam) {
  ctlC.target.copy(pcam.position).add(new THREE.Vector3(0, 0, -10).applyQuaternion(pcam.quaternion));
  dirty('cam');
 } else if (o === tpx) treeMove();
 else if (o) {
  ground(o);
  dirty('scene');
  refreshMarks();
 }
 objGui?.controllersRecursive().forEach(c => c.updateDisplay());
});
tc.addEventListener('mouseUp', () => {
 const o = tc.object === tpx ? sel : tc.object;
 if (['trees', 'trail', 'scatter', 'prop', 'fence', 'flight'].includes(o?.userData.kind)) build(o);
 if (o === pcam) camSettled();
 commit();
});
let down = null;
$('frame').addEventListener('pointerdown', e => (down = [e.clientX, e.clientY]));
$('frame').addEventListener('pointerup', e => {
 if (!down || Math.hypot(e.clientX - down[0], e.clientY - down[1]) > 4 || tc.dragging || mode === 'render' || e.button || !pick(e)) return;
 const h = hit(objs.children);
 let o = h?.object;
 while (o && o.parent !== objs) o = o.parent;
 if (o?.userData.kind === 'trees' && (e.ctrlKey || e.metaKey || (sel === o && selT >= 0))) return selectTree(o, nearT(o, h.point)); // Ctrl-click (Photoshop auto-select) or a click while inside the layer picks one tree
 !o && selT >= 0 ? select(sel) : select(o || null);
});
$('frame').addEventListener('dblclick', e => {
 if (mode !== 'edit' || tool || !pick(e)) return;
 const h = hit(objs.children);
 let o = h?.object;
 while (o && o.parent !== objs) o = o.parent;
 if (o?.userData.kind === 'trees') selectTree(o, nearT(o, h.point));
});
function select(o) {
 selT = -1;
 const pv = PLK.includes(sel?.userData?.kind);
 sel = o;
 o && mode === 'edit' && !tool && !(o === pcam && active === pcam) ? tc.attach(o) : tc.detach();
 outline();
 objPanel();
 if (curTool === 'move' && (pv || PLK.includes(o?.userData?.kind))) {
  if (painted(o)) B.paint = brushFrom(o);
  toolUI();
 } else if (curTool === 'brush' && isBL(o)) bsUI();
 refreshMarks();
 if (!tool && mode === 'edit') hint(selHint());
}
// Single trees inside a Trees layer, the Photoshop way: a click picks the layer, Ctrl-click or double-click digs into one tree.
// The first edit freezes the random layout into p.pts records (see builders.trees), so undo, autosave and reload carry it.
let tT = 0;
const tpx = new THREE.Object3D(),
 openT = new Set();
scene.add(tpx);
const TCAP = p => (/^Pine/.test(p.preset) ? 6 : 16),
 trec = (o, i) => (o.userData.p.pts?.[i]?.length > 2 ? o.userData.p.pts[i] : o.userData.T[i]);
const nearT = (o, q) => o.userData.W.reduce((b, [x, z], i, W) => (Math.hypot(x - q.x, z - q.z) < Math.hypot(W[b][0] - q.x, W[b][1] - q.z) ? i : b), 0);
function freeze(o) {
 const p = o.userData.p;
 if (!p.pts?.every(t => t.length > 2)) p.pts = o.userData.T.map(t => t.slice());
 p.count = p.pts.length;
 return p.pts;
}
const syncPx = o => {
 const [x, z] = o.userData.W[selT],
  t = trec(o, selT);
 tpx.position.set(x, H(x, z), z);
 tpx.rotation.set(0, t[3] + o.rotation.y, 0);
 tpx.scale.setScalar(1);
 tpx.userData.k = t[2];
};
function selectTree(o, i) {
 if (!o.userData.W?.[i]) return select(o);
 if (sel !== o) select(o);
 selT = i;
 openT.add(o.userData.uid);
 syncPx(o);
 mode === 'edit' && !tool ? tc.attach(tpx) : tc.detach();
 outline();
 objPanel();
 refreshMarks();
 hint(`Tree ${i + 1} of ${o.userData.W.length} · drag to move · R turn · S size · Del removes · Esc back to the layer`);
}
const liveB = o => {
 if (performance.now() - tT > 110) {
  tT = performance.now();
  build(o);
 }
};
function treeMove() {
 // gizmo on the proxy → the frozen record; the layer itself never moves
 const o = sel,
  t = freeze(o)[selT];
 tpx.rotation.x = tpx.rotation.z = 0;
 ground(tpx);
 o.updateMatrixWorld();
 const v = o.worldToLocal(new V3(tpx.position.x, o.position.y, tpx.position.z));
 t[0] = +v.x.toFixed(3);
 t[1] = +v.z.toFixed(3);
 t[3] = +(tpx.rotation.y - o.rotation.y).toFixed(5);
 t[2] = +Math.max(0.05, (tpx.userData.k * (tpx.scale.x + tpx.scale.y + tpx.scale.z)) / 3).toFixed(4);
 liveB(o);
}
function delTree(o, i) {
 const P = freeze(o);
 if (P.length < 2) {
  del(o);
  return commit();
 }
 P.splice(i, 1);
 o.userData.p.count = P.length;
 build(o);
 select(o);
 commit();
}
function cutTree(o, i, nm) {
 // Layer via Cut: the tree leaves the group as a one-tree layer at the same spot, same shape and size
 const t = freeze(o).splice(i, 1)[0],
  w = o.localToWorld(new V3(t[0], 0, t[1])),
  n = addObj('trees', { ...structuredClone(o.userData.p), pts: [[0, 0, ...t.slice(2)]], count: 1 }, [w.x, 0, w.z], o.rotation.y, o.scale.x);
 o.userData.p.count = o.userData.p.pts.length;
 n.name = nm ?? `${o.name} tree ${i + 1}`;
 return n;
}
function detachTree(o, i) {
 const n = cutTree(o, i);
 o.userData.p.pts.length ? build(o) : del(o);
 outline();
 select(n);
 commit();
}
function ungroupTrees(o) {
 const N = o.userData.W?.length ?? 0;
 if (N < 2 || (N > 50 && !confirm(`Split "${o.name}" into ${N} separate layers?`))) return;
 freeze(o);
 const made = [];
 for (let i = N - 1; i >= 0; i--) made.push(cutTree(o, i, `${o.name} ${i + 1}`));
 del(o);
 outline();
 select(made[0]);
 commit();
 hint(`Ungrouped into ${N} layers`);
}
function treePanel() {
 const o = sel,
  cur = () => trec(o, selT),
  done = () => {
   build(o);
   syncPx(o);
   outline();
   commit();
  };
 const m = {
  get size() {
   return cur()[2];
  },
  set size(v) {
   freeze(o)[selT][2] = v;
   liveB(o);
  },
  get turn() {
   return Math.round(((((cur()[3] / D2R) % 360) + 540) % 360) - 180);
  },
  set turn(v) {
   freeze(o)[selT][3] = v * D2R;
   liveB(o);
  },
  get lean() {
   return +(cur()[5] / D2R).toFixed(1);
  },
  set lean(v) {
   freeze(o)[selT][5] = v * D2R;
   liveB(o);
  }
 };
 objGui.add(m, 'size', 0.3, 2.5, 0.01).name('Size').onFinishChange(done);
 objGui.add(m, 'turn', -180, 180, 1).name('Turn °').onFinishChange(done);
 objGui.add(m, 'lean', -20, 20, 0.5).name('Lean °').onFinishChange(done);
 objGui
  .add(
   {
    f: () => {
     const t = freeze(o)[selT];
     t[6] = (t[6] + 1) % TCAP(o.userData.p);
     done();
    }
   },
   'f'
  )
  .name('Another shape');
 objGui.add({ f: () => detachTree(o, selT) }, 'f').name('Detach as own layer  (Ctrl+Shift+J)');
 objGui.add({ f: () => delTree(o, selT) }, 'f').name('Delete tree  (Del)');
 objGui.add({ f: () => select(o) }, 'f').name('Back to the layer  (Esc)');
}
// Layers panel: newest on top, eye toggles visibility, double-click renames
const ICON = { trees: '♣', person: '♟', group: '⚇', scatter: '⁂', trail: '∴', fence: '#', flight: '⤳', prop: '⌂', birds: '⌃', model: '◆', render: '◫' },
 EYE =
  '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M2 12s3.5-6.5 10-6.5S22 12 22 12s-3.5 6.5-10 6.5S2 12 2 12z"/><circle cx="12" cy="12" r="2.8"/></svg>';
function outline() {
 const items = [
  [pcam, 'Camera', 'render', -1],
  ...objs.children
   .slice()
   .reverse()
   .flatMap(o => {
    const n = o.userData.kind === 'trees' ? (o.userData.W?.length ?? 0) : 0,
     op = n > 1 && openT.has(o.userData.uid);
    return [[o, o.name, o.userData.kind, -1, n, op], ...(op ? [...Array(Math.min(n, 300))].map((_, j) => [o, `Tree ${j + 1}`, 'tree', j]) : [])];
   })
 ];
 $('out').innerHTML = items
  .map(([o, n, k, j, c, op], i) =>
   j >= 0
    ? `<div class="it sub${o === sel && selT === j ? ' sel' : ''}${o.visible ? '' : ' hid'}" data-i="${i}"><b class="eye"></b><i class="ic">♣</i><span>${n}</span></div>`
    : `<div class="it${o === sel ? (selT >= 0 ? ' psel' : ' sel') : ''}${o.visible ? '' : ' hid'}" data-i="${i}"><b class="eye" title="Show / hide">${i && o.visible ? EYE : ''}</b>${c > 1 ? `<b class="tw" title="Show the trees">${op ? '▾' : '▸'}</b>` : ''}<i class="ic">${ICON[k] ?? '•'}</i><span title="Double-click to rename">${esc(n)}</span><em>${c > 1 ? c + ' trees' : k}</em></div>`
  )
  .join('');
 $('out')
  .querySelectorAll('.it')
  .forEach(el => {
   const [o, , , j] = items[+el.dataset.i],
    sp = el.querySelector('span');
   if (j >= 0) {
    el.onclick = () => selectTree(o, j);
    return;
   }
   el.onclick = e => {
    if (e.target.closest('.eye') && o !== pcam) {
     o.visible = !o.visible;
     dirty('scene');
     refreshMarks();
     outline();
    } else if (e.target.closest('.tw')) {
     const u = o.userData.uid;
     openT.has(u) ? openT.delete(u) : openT.add(u);
     outline();
    } else if (!sp.isContentEditable) select(o);
   };
   if (o !== pcam)
    sp.ondblclick = () => {
     sp.contentEditable = 'true';
     sp.focus();
     getSelection().selectAllChildren(sp);
    };
   sp.onblur = () => {
    sp.contentEditable = 'false';
    o.name = sp.textContent.trim() || o.name;
    outline();
    objPanel();
    commit();
   };
   sp.onkeydown = e => {
    if (e.key === 'Enter') {
     e.preventDefault();
     sp.blur();
    }
   };
  });
 $('out').querySelector('.it.sub.sel')?.scrollIntoView({ block: 'nearest' });
}

// ---------- GUI ----------
const gui = new GUI({ container: $('adj') }),
 sync = () => {
  gui.controllersRecursive().forEach(c => c.updateDisplay());
  realism();
 };
let objGui = null;
function objPanel() {
 objGui?.destroy();
 objGui = null;
 $('propT').textContent = sel ? (sel === pcam ? 'Camera' : sel.name + (selT >= 0 ? ` · Tree ${selT + 1}` : '')) : '';
 if (!sel) return;
 objGui = new GUI({ container: $('props') });
 if (selT >= 0) return treePanel();
 const re = () => build(sel),
  rot = {
   get y() {
    return Math.round(sel.rotation.y / D2R);
   },
   set y(v) {
    sel.rotation.y = v * D2R;
   }
  };
 if (sel === pcam) {
  objGui
   .add(pcam.position, 'y', 0.2, 60, 0.1)
   .name('Height (m)')
   .onChange(() => dirty('cam'))
   .onFinishChange(() => {
    camSettled();
    commit();
   });
  return;
 }
 objGui.add(rot, 'y', -180, 180, 1).name('Rotation').onFinishChange(re);
 const p = sel.userData.p,
  area = (cMax, wMax, dMax) =>
   p.pts
    ? objGui.add({ b: startPaint }, 'b').name(`Paint more (${p.pts.length} placed)`)
    : (objGui.add(p, 'count', 1, cMax, 1).name('Count'),
      objGui.add(p, 'width', 0, wMax, 1).name('Spread width'),
      objGui.add(p, 'depth', 0, dMax, 1).name('Spread depth'));
 const f = {
  trees: () => {
   objGui.add(p, 'preset', PRESETS).name('Species');
   area(200, 300, 150);
   objGui.add(p, 'scale', ...OLIM.trees.scale, 0.01).name('Size (1 = real)');
   objGui.add(p, 'vary', ...OLIM.trees.vary, 0.01).name('Size variation');
   objGui.add(p, 'seed', 1, 999, 1).name('Seed');
   objGui.add(p, 'lean', ...OLIM.trees.lean, 0.5).name('Lean °');
   objGui.add(p, 'twigs', ...OLIM.trees.twigs, 0.05).name('Twig density');
   objGui.add(p, 'snow', 0, 1, 0.01).name('Snow on branches');
   objGui.addColor(p, 'bark').name('Bark');
   objGui.add(p, 'leaves').name('Leaves');
   objGui.addColor(p, 'leaf').name('Leaf colour');
  },
  person: () => {
   objGui.add({ e: () => editPose(sel) }, 'e').name('Pose…');
   objGui.add(p, 'who', PEOPLE).name('Person');
   objGui.add(p, 'pose', POSES).name('Pose');
   objGui.add(p, 'mirror').name('Mirror');
   objGui.add(p, 'tone', 0, 1, 0.01).name('Clothing darkness');
  },
  group: () => {
   objGui.add(p, 'variant', Object.keys(GROUPS)).name('Arrangement');
   objGui.add(p, 'scale', ...OLIM.group.scale, 0.01).name('People size');
   objGui.add(p, 'tone', 0, 1, 0.01).name('Clothing darkness');
   objGui.add({ s: () => explode(sel) }, 's').name('Separate into single people');
  },
  model: () => {
   objGui.add(p, 'asset', [...MODELS.keys()]).name('Model');
   objGui.add(p, 'scale', 0.01, 10, 0.01).name('Scale');
   if (modelRig(p.asset)) {
    objGui.add({ e: () => editPose(sel) }, 'e').name('Pose…');
    objGui.add(p, 'pose', { 'As modelled': '', ...POSES }).name('Pose');
    objGui.add(p, 'mirror').name('Mirror');
   }
  },
  scatter: () => {
   objGui.add(p, 'type', ['dry grass', 'reeds', 'branches', 'rocks']).name('Type');
   area(2000, 200, 200);
   objGui.add(p, 'scale', ...OLIM.scatter.scale, 0.01).name('Size');
   objGui.add(p, 'seed', 1, 999, 1).name('Seed');
   objGui.add(p, 'snow', 0, 1, 0.01).name('Snow cover');
   objGui.addColor(p, 'color').name('Colour');
  },
  prop: () => {
   objGui
    .add(p, 'type', PROPS)
    .name('Type')
    .onFinishChange(() => setTimeout(objPanel));
   objGui.add(p, 'scale', ...OLIM.prop.scale, 0.01).name('Size (1 = real)');
   objGui.add(p, 'seed', 1, 999, 1).name('Seed');
   objGui.add(p, 'snow', 0, 1, 0.01).name('Snow cover');
   if (p.type === 'lamp post') objGui.add(Object.assign(p, { light: !!p.light }), 'light').name('Light on');
  },
  birds: () => {
   objGui.add(p, 'kind', ['perched', 'flying']).name('Kind');
   objGui.add(p, 'species', Object.keys(SPECIES)).name('Species');
   objGui.addColor(p, 'tint').name('Plumage tint');
   objGui.add(p, 'count', ...OLIM.birds.count, 1).name('Count');
   objGui.add(p, 'seed', 1, 999, 1).name('Seed');
   objGui.add(p, 'spread', ...OLIM.birds.spread, 1).name('Flock spread (m)');
   objGui.add(p, 'alt', ...OLIM.birds.alt, 1).name('Altitude (m)');
   objGui.add(p, 't', ...OLIM.birds.t, 0.1).name('Time t (s)');
   const fl = objs.children.filter(c => c.userData.kind === 'flight');
   objGui.add(p, 'route', { None: '', ...Object.fromEntries(fl.map(c => [c.name, c.userData.p.id])) }).name('Follow flight path');
   objGui.add(p, 'follow', ...OLIM.birds.follow, 0.01).name('Follow strength');
   objGui.add(p, 'pace', ...OLIM.birds.pace, 0.01).name('Speed ×');
  },
  fence: () => {
   objGui.add(p, 'style', FENCES).name('Style');
   objGui.add(p, 'height', ...OLIM.fence.height, 0.01).name('Post height (m)');
   objGui.add(p, 'spacing', ...OLIM.fence.spacing, 0.1).name('Post spacing (m)');
   objGui.add(p, 'seed', 1, 999, 1).name('Seed');
   objGui.add(p, 'snow', 0, 1, 0.01).name('Snow cover');
   objGui.add({ r: () => startDraw(sel) }, 'r').name('Redraw path');
  },
  flight: () => {
   objGui.add(p, 'loop').name('Loop');
   const pf = objGui.addFolder('Point heights above the snow (m)');
   p.path.forEach((q, i) => pf.add(q, 2, 2, 300, 1).name('Point ' + (i + 1)));
   pf.onFinishChange(re);
   objGui.add({ b: () => flockOn(sel) }, 'b').name('Add a flock on this path');
   objGui.add({ r: () => startDraw(sel) }, 'r').name('Redraw path');
  },
  trail: () => {
   p.path || objGui.add(p, 'length', 2, 120, 1).name('Length (m)');
   objGui.add(p, 'walkers', 1, 4, 1).name('Walkers');
   objGui.add(p, 'stride', ...OLIM.trail.stride, 0.01).name('Stride (m)');
   objGui.add(p, 'wander', ...OLIM.trail.wander, 0.01).name('Wander');
   objGui.add(p, 'seed', 1, 999, 1).name('Seed');
   objGui.addColor(p, 'color').name('Print shade');
   objGui.add(p, 'depth', 0.02, 0.3, 0.005).name('Snow depth (m)');
   objGui.add(p, 'drag', 0, 1, 0.01).name('Drag trench');
   objGui.add(p, 'age', 0, 1, 0.01).name('Age (fresh → old)');
   objGui.add({ r: () => startDraw(sel) }, 'r').name(p.path ? 'Redraw path' : 'Draw a path for it');
   if (p.path) objGui.add({ f: () => figAtEnd(sel) }, 'f').name('Figure at trail end');
  }
 };
 f[sel.userData.kind]();
 if (isBL(sel) && sel.userData.p.pts)
  objGui.add({ s: () => newBR(brushFrom(sel), "Save this layer's look as brush preset") }, 's').name('Save as brush preset…');
 else if (['trees', 'scatter', 'person', 'prop'].includes(sel.userData.kind))
  objGui
   .add(
    {
     s: () => newBR({ name: sel.name, kind: 'place', obj: sel.userData.kind, p: structuredClone(sel.userData.p), rot: 0 }, 'Save this object as a place preset')
    },
    's'
   )
   .name('Save as place preset…');
 objGui.onFinishChange(e => {
  if (e.object === p) re();
  commit();
 });
 objGui.add({ dup: () => dup(sel) }, 'dup').name('Duplicate');
 objGui.add({ d: () => del(sel) }, 'd').name('Delete');
}
const dup = o => {
 if (!o?.userData.kind) return;
 select(
  addObj(
   o.userData.kind,
   { ...structuredClone(o.userData.p), ...(o.userData.p.id && { id: fid() }) },
   [o.position.x + 3, 0, o.position.z],
   o.rotation.y,
   o.scale.x
  )
 );
 commit();
};
{
 const w = gui.addFolder('World');
 const tf = w.addFolder('Terrain'),
  re = () => {
   buildTerrain();
   applyFog();
  };
 tf.add(EV, 'on').name('Elevation map (H)').onChange(evApply).listen();
 tf
  .add(EV, 'step', { auto: 0, '0.5 m': 0.5, '1 m': 1, '2 m': 2, '5 m': 5, '10 m': 10 })
  .name('Contour step')
  .onChange(() => EV.on && drawElev());
 tf.add(S.terrain, 'hills', ...LIM.terrain.hills, 0.1).name('Hills');
 tf.add(S.terrain, 'drifts', ...LIM.terrain.drifts, 0.05).name('Wind drifts');
 tf
  .add(S.terrain, 'tex', ...LIM.terrain.tex, 0.05)
  .name('Snow texture')
  .onChange(() => {
   snowLook();
   dirty('mat');
  });
 tf.add(S.terrain, 'scale', ...LIM.terrain.scale, 0.001).name('Hill size');
 tf.add(S.terrain, 'seed', 1, 99, 1).name('Seed');
 tf.add(S.terrain, 'lake').name('Lake');
 tf.add(S.terrain, 'stream').name('Frozen streams');
 tf.add(S.terrain, 'streamN', ...LIM.terrain.streamN, 1).name('Stream count');
 tf.add(S.terrain, 'lakeX', -150, 150, 1).name('Lake X');
 tf.add(S.terrain, 'lakeZ', -200, 50, 1).name('Lake Z');
 tf.add(S.terrain, 'lakeR', 8, 120, 1).name('Lake radius (m)');
 tf.add(S.terrain, 'mirror', ...LIM.terrain.mirror, 0.01).name('Water mirror');
 tf.add(S.terrain, 'ripples', ...LIM.terrain.ripples, 0.01).name('Ripples');
 tf.add(S.terrain, 'ice', 0, 1, 0.01).name('Shore ice');
 tf.add(S.terrain, 'reeds', ...LIM.terrain.reeds, 1).name('Shore reeds');
 tf
  .add(
   {
    c: () => {
     S.terrain.sculpt = '';
     buildTerrain();
     commit();
    }
   },
   'c'
  )
  .name('Clear sculpted hills');
 tf.onFinishChange(re);
 const sk = w.addFolder('Sky');
 sk.addColor(S.sky, 'top').name('Zenith');
 sk.addColor(S.sky, 'bottom').name('Horizon');
 sk.add(S.sky, 'exponent', ...LIM.sky.exponent, 0.1).name('Falloff');
 sk.add(S.sky, 'intensity', ...LIM.sky.intensity, 0.01).name('Brightness');
 sk.onChange(applySky);
 const sn = w.addFolder('Sun');
 sn.add(S.sun, 'elev', ...LIM.sun.elev, 0.5).name('Elevation °');
 sn.add(S.sun, 'azim', 0, 360, 1).name('Direction °');
 sn.add(S.sun, 'intensity', ...LIM.sun.intensity, 0.01).name('Strength');
 sn.addColor(S.sun, 'color').name('Colour');
 sn.onChange(applySun);
 const fg = w.addFolder('Fog volume');
 fg.add(S.fog, 'on').name('Mist');
 fg.add(FV, 'm', ...LIM.fog.density.map(fogVis2m).reverse().map(Math.round), 1).name('Visibility (m)');
 fg.addColor(S.fog, 'color').name('Colour');
 fg.add(S.fog, 'glow', ...LIM.fog.glow, 0.01).name('Brightness');
 fg.add(S.fog, 'height', ...LIM.fog.height, 1).name('Height (m)');
 fg.add(S.fog, 'falloff', 0, 1, 0.01).name('Ground hugging');
 fg.add(S.fog, 'aniso', ...LIM.fog.aniso, 0.01).name('Sun glow (forward scatter)');
 fg.add(S.fog, 'pockets', ...LIM.fog.pockets, 1).name('Valley pockets');
 fg.onChange(applyFog);
 const sf = w.addFolder('Snowfall');
 sf.add(S.snowfall, 'on').name('On');
 sf.add(S.snowfall, 'count', ...LIM.snowfall.count, 100).name('Flakes');
 sf.add(S.snowfall, 'size', ...LIM.snowfall.size, 0.001).name('Flake size (m)');
 sf.add(S.snowfall, 'area', ...LIM.snowfall.area, 1).name('Depth (m)');
 sf.add(S.snowfall, 'streak', ...LIM.snowfall.streak, 0.01).name('Motion streak');
 sf.add(S.snowfall, 'wind', -45, 45, 1).name('Wind angle °');
 sf.add(S.snowfall, 'blow').name('Snow blown off crowns');
 sf.add(S.snowfall, 'drift').name('Ground drift');
 sf.add(S.snowfall, 'gust', ...LIM.snowfall.gust, 0.01).name('Wind strength');
 sf.onFinishChange(() => {
  buildSnow();
  lifeQ();
 });
 const nd = w.addFolder('Nature details'),
  N_ = S.nature;
 nd.add(N_, 'amount', ...LIM.nature.amount, 0.01).name('Amount');
 nd.add(N_, 'tracks').name('Tracks');
 nd.add(N_, 'trackN', ...LIM.nature.trackN, 1).name('  Count');
 nd.add(N_, 'under').name('Under trees');
 nd.add(N_, 'underAmt', ...LIM.nature.underAmt, 0.01).name('  Amount');
 nd.add(N_, 'plants').name('Ground plants');
 nd.add(N_, 'plantAmt', ...LIM.nature.plantAmt, 0.05).name('  Density');
 nd.add(N_, 'floor').name('Logs, stumps, moss, ferns');
 nd.add(N_, 'wind').name('Wind snow');
 nd.add(N_, 'windAmt', ...LIM.nature.windAmt, 0.01).name('  Amount');
 nd.add(N_, 'rime', ...LIM.nature.rime, 0.01).name('Rime and icicles');
 nd
  .add(
   {
    r: () => {
     N_.reroll = (N_.reroll + 1) % 1000;
     commit();
    }
   },
   'r'
  )
  .name('Re-roll tracks');
 nd.close();
 const c = gui.addFolder('Camera');
 c.add(S.cam, 'focal', ...LIM.cam.focal, 1).name('Focal length (mm)');
 c.add(S.cam, 'fStop', ...LIM.cam.fStop, 0.1).name('F-stop');
 c.add(S.cam, 'focus', 0.3, 400, 0.01).name('Focus distance (m)');
 c.add(S.cam, 'af').name('Autofocus centre');
 c.add(S.cam, 'eye', ...LIM.cam.eye, 0.01).name('Walk eye height (m)');
 c.add(S.cam, 'blades', ...LIM.cam.blades, 1).name('Aperture blades');
 c.add(S.cam, 'aspect', ['3:2', '4:5', '1:1', '16:9', '2:3', '21:9', ...(S.cam.aspect.match(/^(3:2|4:5|1:1|16:9|2:3|21:9)$/) ? [] : [S.cam.aspect])])
  .name('Frame')
  .onChange(layout);
 c.onChange(applyCam);
 const r = gui.addFolder('Render (path traced)');
 r.add(S.render, 'samples', 0, 4096, 16).name('Samples (0 = until stopped)');
 const ra = r.addFolder('Advanced');
 ra.add(S.render, 'bounces', ...LIM.render.bounces, 1).name('Light bounces');
 ra.add(S.render, 'fogBounces', ...LIM.render.fogBounces, 1).name('Fog bounces');
 r.add(S.render, 'noise', NOISE).name('Noise (adaptive sampling)').onChange(applyRender);
 r.add(S.render, 'draft').name('Draft (fast)');
 ra
  .add(S.render, 'filter', ...LIM.render.filter, 0.05)
  .name('Pixel filter (soft edges, px)')
  .onChange(v => {
   PXF.value = v;
   pt?.reset();
  });
 r.add(S.render, 'edAO')
  .name('Ambient occlusion while editing')
  .onChange(() => dirty('cam'));
 r.add(S.render, 'lod')
  .name('LOD (distance)')
  .onChange(() => {
   lodP = null;
   dirty('scene');
  });
 r.add(S.render, 'res', 0.5, 2, 0.25).name('Resolution ×');
 ra.add(S.render, 'speed', 16, 200, 1).name('GPU ms per frame');
 ra.close();
 r.add(
  {
   get ev() {
    return +Math.log2(S.render.exposure / 1.6).toFixed(2);
   },
   set ev(v) {
    S.render.exposure = +(1.6 * 2 ** v).toFixed(3);
   }
  },
  'ev',
  -2,
  2,
  0.1
 ).name('Exposure (EV)');
 /* EV 0 = the default 1.6 */ r.add(S.render, 'tone', ['AgX', 'ACESFilmic', 'Neutral']).name('View transform');
 r.add(S.render, 'denoise').name('AI denoise (OIDN)').onChange(setDenoise);
 r.onFinishChange(applyRender);
 const a = gui.addFolder('Art finish');
 a.add(S.art, 'preset', Object.keys(ART))
  .name('Look')
  .onChange(v => {
   Object.assign(S.art, ART[v]);
   applyArt();
   sync();
  });
 a.add(S.art, 'inEditor').name('Show while editing');
 a.add(S.art, 'mono', 0, 1, 0.01).name('Monochrome');
 a.add(S.art, 'sepia', ...LIM.art.sepia, 0.01).name('Warmth');
 a.add(S.art, 'contrast', ...LIM.art.contrast, 0.01).name('Contrast');
 a.add(S.art, 'bright', ...LIM.art.bright, 0.01).name('Brightness');
 a.add(S.art, 'lift', ...LIM.art.lift, 0.01).name('Lift blacks');
 a.addColor(S.art, 'tint').name('Toning');
 a.add(S.art, 'tintAmt', ...LIM.art.tintAmt, 0.01).name('Toning amount');
 grainC = a.add(S.art, 'grain', grainMin(), LIM.art.grain[1], 0.01).name('Grain');
 a.add(S.art, 'vignette', ...LIM.art.vignette, 0.01).name('Vignette');
 const aa = a.addFolder('Advanced');
 aa.add(S.art, 'paper', 0, 1, 0.01).name('Paper texture');
 aa.close();
 a.onChange(applyArt);
 [tf, sn, sf, r].forEach(f => f.close());
 gui.onFinishChange(() => commit());
}

// ---------- scene presets ----------
const SCENES = {
 'Return Home': {
  s: {},
  cam: [0, 1.4, 4, 0.8, 1.1, -15],
  objs: [
   ['group', { variant: 'Parent and child walking', tone: 0.95 }, [0.4, 0, -14], Math.PI],
   ['scatter', { count: 400, width: 40, depth: 25 }, [0, 0, -20], 0],
   ['trail', { length: 17, walkers: 2, wander: 0.15 }, [0.8, 0, 2.2], 0],
   ['trees', { preset: 'Ash Small', count: 7, width: 140, depth: 30 }, [10, 0, -110]],
   ['trees', { preset: 'Oak Medium', scale: 0.4 }, [-28, 0, -62]],
   ['trees', { preset: 'Pine Medium', leaves: true, count: 16, width: 120, depth: 26, vary: 0.4, seed: 3, scale: 0.45 }, [-22, 0, -96]],
   ['trees', { preset: 'Pine Large', leaves: true, count: 5, width: 140, depth: 20, vary: 0.35, seed: 8, scale: 0.45 }, [8, 0, -128]],
   ['trees', { preset: 'Pine Small', leaves: true, scale: 0.4, seed: 5 }, [-23.5, 0, -59]],
   ['scatter', { type: 'dry grass', count: 260, width: 130, depth: 16, seed: 21, scale: 1.3, snow: 0.22, color: '#4f4536' }, [-18, 0, -82]],
   ['trees', { preset: 'Pine Small', leaves: true, count: 10, width: 130, depth: 12, scale: 0.22, vary: 0.55, seed: 22, well: 0.5 }, [-18, 0, -84]],
   ['trees', { preset: 'Hornbeam Small', count: 8, width: 130, depth: 10, scale: 0.3, vary: 0.5, seed: 23, well: 0.3 }, [-18, 0, -81]],
   ['scatter', { type: 'rocks', count: 14, width: 60, depth: 30, seed: 6, scale: 0.7, snow: 0.8 }, [-5, 0, -36]],
   ['trail', { length: 30, stride: 0.38, wander: 0.35, depth: 0.05, drag: 0.1, seed: 4 }, [-9, 0, -22], 0.9]
  ]
 },
 'Fog Grove': {
  s: { fog: { density: 0.02, pockets: 10 }, cam: { focal: 50, aspect: '4:5' } },
  cam: [0, 1.6, 8, 0, 5, -40],
  objs: [
   ['trees', { preset: 'Pine Large', leaves: true, count: 3, width: 30, depth: 10, scale: 0.3, vary: 0.3, seed: 41 }, [4, 0, -38]],
   ['trees', { preset: 'Pine Medium', leaves: true, count: 6, width: 50, depth: 20, scale: 0.35, vary: 0.35, seed: 42 }, [-6, 0, -30]],
   ['trees', { preset: 'Pine Small', leaves: true, count: 5, width: 30, depth: 14, scale: 0.45, vary: 0.4, seed: 43 }, [0, 0, -18]],
   ['trees', { preset: 'Pine Small', leaves: true, count: 6, width: 20, depth: 10, scale: 0.06, vary: 0.5, seed: 44, well: 0.3 }, [-3, 0, -14]],
   ['trees', { preset: 'Pine Medium', leaves: true, count: 14, width: 120, depth: 30, scale: 0.4, vary: 0.4, seed: 45 }, [0, 0, -70]],
   ['scatter', { type: 'dry grass', count: 120, width: 40, depth: 20, seed: 46, scale: 1.1, snow: 0.3, color: '#4f4536' }, [0, 0, -20]],
   ['scatter', { type: 'dry grass', count: 60, width: 14, depth: 8, seed: 49, scale: 0.8, snow: 0.4, color: '#5a4c3a' }, [-5, 0, -9]],
   ['scatter', { type: 'branches', count: 40, width: 30, depth: 16, seed: 47, scale: 0.8, snow: 0.5, color: '#4a3f35' }, [0, 0, -16]],
   ['scatter', { type: 'rocks', count: 12, width: 30, depth: 16, seed: 48, scale: 0.45, snow: 0.75, color: '#5d5a55' }, [2, 0, -18]],
   ['trail', { length: 25, stride: 0.3, wander: 0.5, depth: 0.04, drag: 0.05, seed: 9 }, [-2, 0, -6], 0.6]
  ]
 },
 'Lone Walker': {
  s: {
   terrain: { hills: 2 },
   fog: { density: 0.016 },
   snowfall: { on: true, count: 9000, size: 0.007, area: 40 },
   cam: { focal: 85, fStop: 2.8, aspect: '3:2' },
   art: { preset: 'Snowfall Silver', ...ART['Snowfall Silver'] }
  },
  cam: [0, 1.6, 6, 1.5, 1.2, -12],
  objs: [
   ['trees', { preset: 'Aspen Medium', bark: '#d9d5cc', count: 45, width: 150, depth: 26, scale: 0.5 }, [0, 0, -48]],
   ['person', { who: 'man', pose: 'walk', tone: 0.95 }, [1.5, 0, -12], Math.PI / 2],
   ['trail', { length: 30, wander: 0.1 }, [1.3, 0, -12], Math.PI / 2]
  ]
 },
 'Still Water': {
  s: {
   terrain: { hills: 3, lake: true, lakeX: 0, lakeZ: -52, lakeR: 42 },
   fog: { density: 0.0055 },
   sun: { intensity: 0 },
   cam: { focal: 40, fStop: 11, aspect: '3:2', af: false, focus: 60 },
   art: { preset: 'Etching', ...ART['Etching'] }
  },
  cam: [0, 1.5, 0, 0, 7, -80],
  objs: [
   ['trees', { preset: 'Ash Medium', count: 16, width: 120, depth: 16 }, [0, 0, -112]],
   ['trees', { preset: 'Oak Small', count: 6, width: 60, depth: 10, seed: 4 }, [-34, 0, -100]],
   ['trees', { preset: 'Ash Large', scale: 0.5, seed: 9 }, [20, 0, -94]],
   ['trees', { preset: 'Pine Small', leaves: true, count: 5, width: 110, depth: 14, scale: 1.2, vary: 0.5, seed: 23 }, [6, 0, -124]]
  ]
 },
 'Hill Line': {
  s: { terrain: { hills: 9, scale: 0.008 }, fog: { density: 0.011 }, cam: { focal: 70, aspect: '3:2' } },
  cam: [0, 2, 10, 4, 3, -30],
  objs: [
   ['trees', { preset: 'Pine Medium', leaves: true, count: 34, width: 170, depth: 30, scale: 0.4, vary: 0.4 }, [0, 0, -125]],
   ['trees', { preset: 'Pine Small', leaves: true, count: 12, width: 160, depth: 50, scale: 0.3, vary: 0.5, seed: 7, well: 0.4 }, [0, 0, -112]],
   ['scatter', { type: 'dry grass', count: 340, width: 170, depth: 16, seed: 31, scale: 1.3, snow: 0.22, color: '#4f4536' }, [0, 0, -108]],
   ['trees', { preset: 'Pine Small', leaves: true, count: 14, width: 170, depth: 12, scale: 0.22, vary: 0.55, seed: 32, well: 0.5 }, [0, 0, -110]],
   ['trees', { preset: 'Hornbeam Small', count: 10, width: 170, depth: 10, scale: 0.3, vary: 0.5, seed: 33, well: 0.3 }, [0, 0, -107]],
   ['trees', { preset: 'Pine Medium', leaves: false, snow: 0.15, scale: 0.38, seed: 11, lean: 9 }, [-22, 0, -108]],
   ['trees', { preset: 'Oak Medium', scale: 0.35, seed: 5 }, [7, 0, -30]],
   ['person', { who: 'woman', pose: 'clasp', tone: 0.95 }, [3.5, 0, -29], -0.4]
  ]
 },
 'Forest Path': {
  's': {
   'terrain': {
    'hills': 0.4,
    'drifts': 0.6,
    'tex': 1,
    'scale': 0.01,
    'seed': 3,
    'lake': false,
    'lakeX': 0,
    'lakeZ': -50,
    'lakeR': 42,
    'mirror': 0.7,
    'ripples': 0.25,
    'ice': 0.5,
    'reeds': 150,
    'sculpt': '',
    'water': '',
    'frozen': ''
   },
   'sky': { 'top': '#dde4ea', 'bottom': '#f6f3ec', 'exponent': 1.5, 'intensity': 1 },
   'sun': { 'elev': 18, 'azim': 210, 'intensity': 0.2, 'color': '#fff3e2' },
   'fog': { 'on': true, 'density': 0.003, 'color': '#eef0f2', 'glow': 1, 'height': 70, 'aniso': 0.6, 'falloff': 0.7, 'pockets': 1 },
   'snowfall': { 'on': false, 'count': 8000, 'size': 0.006, 'area': 45, 'streak': 0.15, 'wind': 10 },
   'cam': { 'focal': 28, 'fStop': 11, 'focus': 25, 'af': false, 'blades': 6, 'aspect': '4:5', 'walk': false, 'eye': 1.6 },
   'render': {
    'samples': 256,
    'bounces': 4,
    'fogBounces': 2,
    'res': 1,
    'exposure': 1.1,
    'tone': 'AgX',
    'speed': 50,
    'denoise': true,
    'outW': 0,
    'outH': 0,
    'lod': true,
    'draft': false,
    'edAO': true,
    'live': false,
    'filter': 0.5
   },
   'art': {
    'preset': 'Etching',
    'inEditor': true,
    'mono': 1,
    'sepia': 0.08,
    'contrast': 1.2,
    'bright': 1.02,
    'lift': 0.03,
    'liftTint': '#9fbbe3',
    'tint': '#9a8c74',
    'tintAmt': 0.18,
    'paper': 0,
    'grain': 0,
    'vignette': 0,
    'soft': 0.3,
    'ca': 0.6
   },
   'shots': []
  },
  'cam': [-0.6000000000000008, 1.6000000000000019, 10, 1.9999999999999993, 5.8999999999999995, -40],
  'objs': [
   [
    'trees',
    {
     'preset': 'Pine Small',
     'count': 107,
     'width': 0,
     'depth': 0,
     'seed': 51,
     'scale': 1.6,
     'vary': 0.35,
     'lean': 2,
     'twigs': 1.3,
     'snow': 0.05,
     'well': 0,
     'bark': '#2a2622',
     'leaves': true,
     'leaf': '#1f261d',
     'pts': [
      [2.32, 5.7],
      [3.85, 6.05],
      [5.86, 6.36],
      [8.02, 6.19],
      [3.13, 4.97],
      [4.29, 4.87],
      [6, 4.12],
      [9.27, 5.01],
      [1.98, 2.67],
      [4.2, 2.69],
      [6.43, 2.96],
      [9.68, 2.74],
      [2.44, 1.65],
      [4.53, 0.72],
      [7.05, 0.81],
      [8.15, 1.14],
      [2.81, -0.77],
      [4.87, -0.93],
      [5.71, 0.18],
      [10.56, -1.07],
      [2.76, -2.52],
      [5.17, -2.65],
      [7.83, -1.31],
      [3.19, -2.91],
      [5.4, -3.01],
      [6.86, -4.11],
      [9.92, -3.22],
      [2.72, -5.49],
      [4.48, -5.3],
      [6.29, -4.75],
      [9.24, -4.95],
      [2.44, -6.11],
      [4.87, -6.42],
      [6.54, -7.41],
      [9.81, -6.14],
      [2.19, -8.77],
      [5.98, -8.03],
      [8.21, -7.75],
      [3.4, -10.59],
      [6.18, -9.71],
      [8.8, -9.6],
      [10.37, -9.58],
      [2.77, -11.04],
      [5.56, -11.34],
      [7.92, -11.87],
      [3.68, -12.85],
      [5, -12.9],
      [8.13, -13.08],
      [3.52, -14.58],
      [5.09, -14.21],
      [8.37, -14.91],
      [4.46, -16.71],
      [4.87, -16.44],
      [7.32, -16.65],
      [10.61, -17.02],
      [3.27, -18.61],
      [6.48, -18.1],
      [8.35, -18.01],
      [10.34, -18.59],
      [3.54, -20.01],
      [5.08, -20.25],
      [7.34, -19.24],
      [9.36, -19.16],
      [3.6, -20.98],
      [5.65, -20.79],
      [7.64, -21.58],
      [10.23, -21.09],
      [4.28, -23.08],
      [5.92, -22.73],
      [8.63, -23.06],
      [2.91, -24.21],
      [5.54, -24.96],
      [7.91, -24.68],
      [10.28, -24.49],
      [3.74, -26.56],
      [6.91, -25.44],
      [8.94, -26.37],
      [4.86, -27.12],
      [6.67, -27.99],
      [9.05, -27.68],
      [11.77, -27.39],
      [3.87, -29.31],
      [5.34, -29.8],
      [7.58, -29.01],
      [9.96, -29.3],
      [3.85, -31.12],
      [6.38, -31.07],
      [8.74, -31.48],
      [3.27, -32.53],
      [6.41, -32.22],
      [8.54, -31.7],
      [10.58, -32.88],
      [4.95, -34.52],
      [7.07, -34.68],
      [9.79, -34.09],
      [11.31, -33.81],
      [3.12, -35.58],
      [5.06, -35.79],
      [7.5, -35.96],
      [10.75, -35.35],
      [4.77, -36.61],
      [6.66, -36.99],
      [8.8, -37.23],
      [4.4, -38.44],
      [7.39, -39.38],
      [8.54, -39.08],
      [11.85, -38.96]
     ]
    },
    [0, -0.02848112453563137, 0],
    0,
    1
   ],
   [
    'trees',
    {
     'preset': 'Pine Medium',
     'count': 156,
     'width': 0,
     'depth': 0,
     'seed': 52,
     'scale': 1,
     'vary': 0.35,
     'lean': 2,
     'twigs': 1.3,
     'snow': 0.05,
     'well': 0,
     'bark': '#2a2622',
     'leaves': true,
     'leaf': '#1f261d',
     'pts': [
      [11.16, 5.82],
      [15.44, 5.38],
      [18.65, 6.59],
      [33.53, 6.02],
      [50.68, 6.2],
      [13.24, 4.93],
      [14.9, 4.48],
      [18.34, 3.97],
      [33.98, 4.21],
      [46.68, 4.99],
      [13.17, 2.99],
      [16.2, 3.06],
      [20.08, 3.09],
      [31.43, 2.59],
      [42.81, 3.21],
      [11.52, 1.79],
      [16.59, 1.74],
      [20.37, 0.89],
      [28.79, 0.61],
      [38.45, 0.82],
      [53.14, 1.46],
      [13.42, 0.26],
      [17.49, -0.73],
      [19.45, -0.31],
      [29.8, -0.12],
      [44.06, -1.05],
      [11.76, -2.11],
      [14.42, -1.46],
      [16.68, -2.13],
      [21.11, -2.21],
      [35.33, -2.23],
      [49.61, -2.42],
      [13.87, -4.04],
      [16.49, -3.37],
      [20.33, -3.59],
      [35.03, -3.25],
      [44.24, -3.54],
      [12, -4.83],
      [16.44, -4.64],
      [17.87, -5.79],
      [20.24, -5.89],
      [35.35, -5.63],
      [44.38, -4.96],
      [12.52, -6.79],
      [13.92, -6.66],
      [16.29, -7.12],
      [20.49, -6.83],
      [36.62, -6.92],
      [48.07, -7.49],
      [11.7, -8.3],
      [14.22, -8.4],
      [17.66, -8.09],
      [21.27, -8.08],
      [37.59, -7.72],
      [49.57, -7.76],
      [13.82, -9.58],
      [16.97, -9.95],
      [20.31, -9.91],
      [35.32, -9.74],
      [47.99, -10.44],
      [11.76, -12.12],
      [14.79, -11.33],
      [18.98, -12],
      [36.26, -12.05],
      [46.16, -12.28],
      [12.09, -12.87],
      [14.57, -13.84],
      [18.18, -13.09],
      [20.9, -13.03],
      [35.79, -13.56],
      [50.82, -12.93],
      [12.23, -14.48],
      [16.31, -15.23],
      [18.88, -15.32],
      [36.58, -15.42],
      [45.24, -14.18],
      [12.73, -16.22],
      [16.94, -16.08],
      [20, -16.56],
      [34.28, -16.02],
      [50.51, -16.26],
      [13.68, -18.42],
      [16.82, -18.63],
      [20.13, -17.48],
      [29.48, -18.25],
      [41.92, -17.58],
      [11.61, -19.88],
      [14.97, -19.08],
      [17.94, -19.09],
      [22.23, -19.24],
      [38.71, -19.9],
      [52.82, -19.09],
      [14.94, -20.71],
      [19.12, -21.61],
      [21.91, -21.36],
      [35.64, -21.18],
      [47.36, -21.56],
      [12.03, -22.61],
      [14.75, -23.21],
      [17.48, -22.61],
      [21.86, -22.96],
      [33.3, -23.32],
      [43.09, -22.83],
      [13.51, -24.29],
      [17.46, -24.41],
      [21.21, -24.93],
      [35.26, -23.85],
      [49.23, -24.69],
      [12.55, -26.44],
      [16.21, -25.89],
      [19.71, -26.66],
      [34.86, -25.84],
      [49.6, -26.64],
      [15.06, -27.26],
      [19.49, -27.43],
      [21.62, -27.67],
      [33.8, -27.51],
      [50.18, -28.18],
      [13.92, -28.58],
      [16.95, -28.53],
      [19.8, -29.02],
      [29.13, -29.86],
      [44.52, -29.56],
      [12.8, -30.42],
      [15.61, -31.25],
      [19.29, -30.83],
      [21.37, -30.33],
      [36.39, -31.49],
      [46.12, -30.45],
      [13.69, -32.62],
      [17.66, -32.45],
      [21.83, -32.33],
      [35.57, -32.86],
      [47.21, -32.63],
      [14.48, -33.53],
      [17.93, -33.69],
      [21.52, -33.75],
      [36.59, -33.75],
      [48.91, -34.53],
      [13.79, -35.91],
      [17.41, -35.47],
      [20.65, -35.07],
      [36.19, -35.8],
      [53.38, -34.99],
      [12.77, -36.85],
      [16.1, -37.89],
      [19.14, -37.12],
      [21.13, -36.6],
      [30.92, -36.97],
      [44.15, -36.62],
      [14.23, -38.92],
      [18.65, -39.43],
      [21.36, -38.61],
      [30.84, -38.93],
      [40.53, -38.57],
      [52.12, -38.26]
     ]
    },
    [0, -0.02848112453563137, 0],
    0,
    1
   ],
   [
    'trees',
    {
     'preset': 'Pine Small',
     'count': 396,
     'width': 0,
     'depth': 0,
     'seed': 53,
     'scale': 1.6,
     'vary': 0.35,
     'lean': 2,
     'twigs': 1.3,
     'snow': 0.05,
     'well': 0,
     'bark': '#2a2622',
     'leaves': true,
     'leaf': '#1f261d',
     'pts': [
      [4.19, -40.51],
      [6.84, -40.49],
      [8.95, -40.83],
      [10.94, -40.23],
      [14.16, -39.78],
      [16.68, -40.09],
      [21.09, -40.29],
      [36.59, -40.76],
      [47.45, -40.64],
      [3.63, -42.48],
      [7.25, -42.49],
      [8.96, -42.52],
      [13.03, -41.69],
      [17.09, -42.49],
      [19.7, -42.31],
      [22.17, -41.59],
      [36.69, -41.56],
      [52.23, -42.7],
      [5.31, -43.37],
      [7.63, -43.74],
      [9.48, -43.55],
      [12.04, -44.3],
      [15.17, -43.76],
      [17.71, -44.04],
      [20.38, -44.27],
      [36.18, -43.17],
      [52.12, -43.26],
      [5.2, -44.63],
      [7.21, -45.86],
      [8.45, -45.86],
      [12.66, -45.62],
      [13.96, -44.93],
      [19.33, -44.75],
      [23.16, -45.12],
      [36.09, -45.4],
      [49.57, -45.18],
      [5.37, -46.79],
      [7.42, -46.3],
      [8.53, -46.56],
      [12.89, -47.49],
      [15.3, -46.88],
      [19.7, -46.92],
      [22.7, -46.33],
      [39.2, -47.02],
      [50.2, -47.37],
      [5.11, -48.99],
      [7.79, -49.07],
      [9.51, -48.26],
      [12.79, -48.23],
      [15.1, -48.61],
      [18.03, -47.75],
      [22.66, -47.87],
      [31.13, -48.4],
      [44.22, -48.28],
      [4.75, -49.84],
      [7.34, -50.54],
      [8.93, -50.63],
      [13.67, -49.78],
      [16.52, -49.85],
      [20.53, -50.07],
      [33.43, -49.77],
      [48.84, -50.51],
      [6.35, -51.43],
      [7.53, -51.67],
      [10.27, -51.93],
      [11.84, -51.7],
      [16.73, -51.15],
      [21.01, -51.27],
      [23.63, -51.25],
      [38.14, -51.4],
      [52.84, -52.05],
      [6.32, -53.61],
      [7.47, -52.71],
      [9.63, -52.68],
      [13.79, -53.76],
      [17.42, -53.9],
      [20.45, -53.65],
      [22.47, -53.26],
      [39.81, -53.02],
      [48.92, -53.6],
      [5.59, -55.17],
      [8.25, -54.17],
      [9.92, -54.33],
      [14.08, -55.12],
      [16.16, -54.91],
      [19.24, -54.62],
      [22.49, -55.03],
      [38.62, -55.5],
      [50.77, -54.83],
      [5.84, -56.41],
      [7.76, -55.84],
      [9.64, -56.27],
      [13.17, -55.94],
      [16.02, -55.78],
      [19.71, -55.96],
      [23.48, -56.96],
      [36.08, -55.78],
      [46.91, -56.66],
      [5.79, -58.65],
      [7.62, -58.06],
      [9.26, -58.44],
      [13.57, -57.53],
      [15.24, -58.15],
      [18.86, -57.52],
      [22.21, -57.33],
      [24.96, -57.67],
      [39.25, -58.35],
      [53.77, -57.33],
      [5.81, -60.25],
      [7.67, -59.26],
      [10.16, -59.53],
      [14.12, -58.93],
      [17.58, -59.6],
      [20.28, -60.26],
      [23.52, -59.76],
      [39.13, -59.06],
      [48.77, -59.18],
      [5.87, -61.31],
      [8.19, -61.45],
      [9.73, -61.2],
      [12.99, -60.75],
      [16.7, -61.33],
      [19.52, -61.25],
      [22.05, -61.29],
      [38.92, -60.89],
      [51.3, -61.25],
      [6.81, -62.89],
      [7.72, -63.36],
      [10.66, -63.1],
      [13.94, -63.14],
      [18.5, -62.19],
      [22.74, -62.91],
      [33.24, -63.2],
      [48.35, -62.96],
      [6.78, -63.73],
      [8.82, -64.17],
      [10.38, -64.51],
      [15.18, -64.25],
      [18.27, -64.83],
      [21, -63.83],
      [25.34, -64.79],
      [40.23, -65],
      [54.8, -64.17],
      [5.23, -65.92],
      [7.38, -66.51],
      [10.85, -66.48],
      [14.39, -66.68],
      [17.14, -66.25],
      [20.55, -65.98],
      [23.76, -65.43],
      [36.88, -65.41],
      [51.48, -66.5],
      [6.56, -67.18],
      [8.77, -67.5],
      [11.77, -68.17],
      [15.25, -67.19],
      [19.46, -67.48],
      [22.56, -67.61],
      [39.21, -67.91],
      [51.23, -67.58],
      [6.6, -69.03],
      [8.39, -68.64],
      [11.07, -68.75],
      [16.12, -69.65],
      [17.68, -69.41],
      [22.44, -69.87],
      [25.69, -69.82],
      [35, -69.07],
      [44.06, -69.3],
      [55.6, -68.91],
      [5.71, -70.15],
      [9.35, -70.2],
      [10.64, -71],
      [13.78, -70.1],
      [17.11, -70.87],
      [20.76, -71.21],
      [25.09, -70.92],
      [34.17, -71.17],
      [45.77, -70.68],
      [6.73, -72.05],
      [10.2, -73.1],
      [12.23, -72.42],
      [15.3, -72.65],
      [17.68, -72.21],
      [21.33, -71.86],
      [24.76, -72.44],
      [36.92, -72.71],
      [48.12, -72.86],
      [6.34, -73.35],
      [8.92, -73.84],
      [11.99, -73.85],
      [14.82, -73.61],
      [17.4, -73.37],
      [19.73, -73.55],
      [22.18, -73.62],
      [27.02, -73.45],
      [42.28, -74.12],
      [52.43, -74.59],
      [7.28, -75.12],
      [9.88, -75.84],
      [11.78, -75.16],
      [13.7, -74.94],
      [18.87, -76.04],
      [22.41, -75.63],
      [25.63, -74.93],
      [36.08, -76.21],
      [49.24, -75.86],
      [7.92, -77.83],
      [9.72, -77.65],
      [12.71, -77.68],
      [14.69, -77.55],
      [18.33, -76.89],
      [21.15, -77.52],
      [24.45, -77.77],
      [33.52, -77.11],
      [47.46, -77.02],
      [6.92, -79.34],
      [9.52, -78.76],
      [12.26, -78.49],
      [14.02, -79.22],
      [16.92, -78.34],
      [19.59, -78.52],
      [22.41, -78.32],
      [25.51, -79.04],
      [36.71, -78.57],
      [52.29, -79.45],
      [6.62, -80.77],
      [10.21, -80.91],
      [13.22, -79.76],
      [16.66, -80.15],
      [20.34, -80.44],
      [23.22, -80.69],
      [34.91, -80.38],
      [45.89, -80.69],
      [7.69, -82.51],
      [10.06, -82.39],
      [11.96, -81.44],
      [13.87, -82.47],
      [16.74, -82.34],
      [20.76, -82.4],
      [23.29, -81.93],
      [27.22, -82.68],
      [41.78, -81.85],
      [52.96, -81.57],
      [7.76, -83.34],
      [9.78, -83.04],
      [12.6, -83.28],
      [16.17, -83.31],
      [19.19, -83.32],
      [24.48, -84.05],
      [40.85, -83.04],
      [51.76, -82.94],
      [8, -84.52],
      [10.62, -85.76],
      [12.92, -85.39],
      [14.49, -85.55],
      [17.78, -85.84],
      [21.39, -85.5],
      [23.53, -84.74],
      [27.94, -85.36],
      [39.61, -85.4],
      [48.51, -85.02],
      [8.78, -87.01],
      [10.2, -87.11],
      [13.48, -86.89],
      [17.03, -86.99],
      [18.94, -86.15],
      [22.88, -86.36],
      [25.75, -86.34],
      [37.22, -86.51],
      [54.22, -86.97],
      [9.33, -88.85],
      [10.8, -87.93],
      [13.7, -88.19],
      [16.85, -88.61],
      [19.68, -88.75],
      [23.18, -88.07],
      [27.61, -88],
      [38.1, -88.66],
      [48.99, -88.11],
      [9.02, -89.82],
      [12.34, -90.14],
      [13.85, -89.75],
      [16.19, -90.49],
      [20.1, -89.48],
      [22.91, -90.59],
      [25.38, -89.62],
      [40.93, -89.45],
      [55.15, -89.67],
      [9.72, -91.48],
      [11.26, -92.19],
      [14.97, -91.99],
      [19.3, -91.07],
      [22, -91.63],
      [26.59, -91.82],
      [42.24, -91.31],
      [54.94, -91.39],
      [8.96, -92.6],
      [10.6, -93.24],
      [13.67, -93.27],
      [16.6, -92.67],
      [18.18, -92.69],
      [21.19, -93.2],
      [23.69, -93.17],
      [26.51, -93.03],
      [41.43, -92.51],
      [56.28, -93.15],
      [9.64, -94.12],
      [11.21, -94.65],
      [13.94, -95.49],
      [17.4, -94.93],
      [22.27, -94.12],
      [24.75, -94.6],
      [40.82, -94.35],
      [56.61, -94.4],
      [9.36, -95.77],
      [11.38, -96.9],
      [15.3, -96.98],
      [17.81, -96.29],
      [21.48, -96.87],
      [24, -96.89],
      [28.06, -96.33],
      [38.17, -96.21],
      [48.52, -96.64],
      [9.76, -98.59],
      [10.88, -98.05],
      [14.37, -97.64],
      [17.64, -97.45],
      [20.01, -97.61],
      [23.27, -97.84],
      [26.02, -97.73],
      [40.64, -98.55],
      [52.58, -98.69],
      [9.44, -100.3],
      [12.37, -98.99],
      [14.95, -100],
      [18.58, -98.96],
      [20.48, -99.45],
      [24.19, -99.6],
      [27.77, -100.29],
      [37.11, -99.86],
      [49.68, -99.96],
      [9.54, -100.8],
      [11.52, -101.25],
      [13.73, -100.72],
      [18.12, -101.3],
      [20.48, -100.81],
      [22.82, -101.3],
      [26.22, -101.26],
      [38.34, -100.77],
      [54.9, -101.53],
      [10.18, -102.18],
      [13.12, -102.26],
      [14.7, -103.48],
      [18.09, -102.6],
      [22.05, -103.09],
      [25.23, -103.46],
      [28.09, -102.42],
      [37.69, -103.15],
      [55, -102.83],
      [10.69, -104.35],
      [12.63, -104.11],
      [14.98, -104.03],
      [19.53, -104.09],
      [20.86, -103.83],
      [23.4, -104.16],
      [27.32, -105.06],
      [40.47, -104.72],
      [54.46, -104.18],
      [9.98, -105.56],
      [11.79, -106.43],
      [13.82, -106.48],
      [15.92, -106.52],
      [19.4, -106.69],
      [21.48, -105.99],
      [24.76, -106.24],
      [28.12, -105.45],
      [42.84, -106.21],
      [54.12, -106.41],
      [9.91, -108.13],
      [13.66, -107.3],
      [14.77, -108.03],
      [18.73, -107.71],
      [22.94, -107.77],
      [25.53, -107.83],
      [28.26, -107.08],
      [40.67, -106.93],
      [54.28, -107.31],
      [10.6, -109.77],
      [13.3, -108.67],
      [16.06, -109.79],
      [20.13, -108.52],
      [23.59, -108.84],
      [26.57, -109.6],
      [38.1, -109.32],
      [54.13, -109.75]
     ]
    },
    [0, -0.02848112453563137, 0],
    0,
    1
   ],
   [
    'trail',
    {
     'length': 30,
     'stride': 0.7,
     'wander': 0.08,
     'walkers': 1,
     'seed': 3,
     'color': '#7a838b',
     'depth': 0.16,
     'drag': 0.5,
     'age': 0.15,
     'path': [
      [-1.9, 9],
      [-1.4, 4],
      [-0.9, 0],
      [-0.6, -3],
      [-0.2, -8],
      [0.4, -14],
      [1.1, -22],
      [1.8, -30]
     ]
    },
    [0, -0.02848112453563137, 0],
    0,
    1
   ],
   ['person', { 'who': 'man', 'pose': 'walk', 'mirror': false, 'tone': 0.95 }, [-0.6, -0.027709917500823928, -3], 3.141592653589793, 1]
  ]
 } // dense spruce wall, open fog field, walker on a curving trail (built in the app, scenes/forest-path.json)
};
function applyState(st, keepHist) {
 /* keepHist: stay one undoable step instead of starting a new history */
 endTool();
 objs.children.slice().forEach(del);
 const d = DEF();
 if (!st || typeof st !== 'object') st = {};
 st = {
  ...st,
  objs: (Array.isArray(st.objs) ? st.objs : []).filter(o => Array.isArray(o) && KIND[o[0] === 'figure' ? 'person' : o[0]] && o[1] && typeof o[1] === 'object'),
  cam: Array.isArray(st.cam) && st.cam.length > 5 ? st.cam : SCENES['Return Home'].cam
 };
 if (!st.u)
  st = { ...st, objs: st.objs.map(o => (o[0] === 'trees' ? [o[0], { ...o[1], scale: Math.min(2, (o[1].scale ?? 0.45) / 0.45) }, ...o.slice(2)] : o)) };
 for (const k in d) Object.assign(S[k], d[k], st.s?.[k] || {});
 clampS(...Object.keys(d));
 const arr = x => (Array.isArray(x) ? structuredClone(x) : []);
 S.shots = arr(st.s?.shots);
 S.anim.keys = arr(st.s?.anim?.keys);
 buildTerrain();
 st.objs.forEach(o => addObj(...o));
 objs.children.filter(o => o.userData.kind === 'birds').forEach(build); /* perched birds read the trees layers, which may come later in the list */
 const [x, y, z, tx, ty, tz] = st.cam;
 pcam.position.set(x, y + H(x, z), z);
 ctlC.target.set(tx, ty + H(tx, tz), tz);
 pcam.lookAt(ctlC.target);
 ecam.position.set(x + 25, y + 18 + H(x, z), z + 30);
 ctlE.target.copy(ctlC.target);
 applySky();
 applySun();
 applyFog();
 applyRender();
 applyCam();
 buildSnow();
 applyArt();
 layout();
 sync();
 setView('cam');
 ctlT.target.set(tx, 0, tz);
 tcam.position.set(tx, 600, tz);
 tcam.zoom = 1;
 tcam.updateProjectionMatrix();
 select(null);
 renderShots();
 keepHist || ((hist = []), (hi = -1));
 commit();
}
const serialize = () => ({
 u: 2,
 s: structuredClone(S),
 cam: [...pcam.position.toArray(), ...ctlC.target.toArray()].map((v, i) =>
  i % 3 === 1 ? v - H(i < 3 ? pcam.position.x : ctlC.target.x, i < 3 ? pcam.position.z : ctlC.target.z) : v
 ),
 objs: objs.children.map(o => [o.userData.kind, o.userData.p, o.position.toArray(), o.rotation.y, o.scale.x])
});
$('preset').innerHTML =
 '<option disabled>Scene presets</option>' +
 Object.keys(SCENES)
  .map(k => `<option>${k}</option>`)
  .join('');
$('preset').onchange = e => {
 const k = e.target.value;
 e.target.blur();
 busy('Building ' + k + '…', () => {
  sceneName = k;
  applyState(SCENES[k]);
 });
};

// Inspire me (src/inspire.js): seed -> mood -> whole scene, one undoable step; Shift keeps the camera. Like presets, it replaces the scene without asking
const doInspire = (seed, keep) =>
 busy('Inspiring ' + seed + '…', () => {
  const st = inspire(seed, {
    cam: keep && { x: pcam.position.x, z: pcam.position.z, tx: ctlC.target.x, tz: ctlC.target.z, s: { ...S.cam }, rel: serialize().cam }
   }),
   a = st.s.art.preset;
  st.s.art = { preset: a, ...ART[a] };
  sceneName = 'Inspired ' + seed + ' · ' + st.mood;
  applyState(st, true);
  $('inSeed').value = seed;
  toast(st.mood + ', seed ' + seed);
 });
$('inspire').onclick = e => doInspire(Math.floor(Math.random() * 100000), e.shiftKey);
$('inSeed').onkeydown = e => e.key === 'Enter' && (e.target.blur(), doInspire(Math.max(0, Math.floor(+e.target.value) || 0), e.shiftKey));
// ---------- io ----------
async function saveFile(name, blob) {
 const d = window.claude?.use ? await window.claude.use('downloads').catch(() => null) : null;
 if (d) return d.save({ filename: name, data: blob }).catch(e => e.code !== 'declined' && fail('Could not save here: ' + e.code));
 const a = document.createElement('a');
 a.href = URL.createObjectURL(blob);
 a.download = name;
 a.click();
 setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}
$('spSave').onclick = () => savePoint(sceneName, true);
$('spOpen').onclick = () => {
 listSaves();
 ui.sp = true;
};
// .forest scene file: the scene JSON, gzipped. Opening also takes plain .json (older exports): gzip is detected by its 1f 8b magic
const gz = (b, how) => new Response(new Blob([b]).stream().pipeThrough(how)).blob();
$('save').onclick = async () =>
 saveFile(
  sceneName.replace(/[\\/:*?"<>|]+/g, '-') + '.forest',
  new Blob([await gz(JSON.stringify(serialize()), new CompressionStream('gzip'))], { type: 'application/x-forest-scene' })
 );
$('load').onclick = () => $('file').click();
$('file').onchange = async e => {
 const f = e.target.files[0];
 if (f) {
  let st;
  try {
   const b = new Uint8Array(await f.arrayBuffer());
   st = JSON.parse(b[0] === 0x1f && b[1] === 0x8b ? await (await gz(b, new DecompressionStream('gzip'))).text() : new TextDecoder().decode(b));
   if (!st || typeof st !== 'object') throw new Error('empty');
  } catch (er) {
   e.target.value = '';
   return fail('Not a forest scene: ' + er.message);
  }
  busy('Opening ' + f.name + '…', () => {
   sceneName = f.name.replace(/\.(forest|json)$/i, '');
   applyState(st);
  });
 }
 e.target.value = '';
};
let wantCap = false;
// ---------- AI denoise: the path tracer's own OIDN pass (HDR, with albedo + normal guides), run when sampling stops ----------
const OIDNW = 'https://cdn.jsdelivr.net/npm/oidn-weights@2.3.0-1/';
let denoiser = null,
 rc = null,
 tDone = 0,
 rPaused = false,
 rStopped = false;
function grainMap(src, w, h, out = document.createElement('canvas')) {
 const s = 4,
  sw = Math.max(1, (w / s) | 0),
  sh = Math.max(1, (h / s) | 0),
  lc = Object.assign(document.createElement('canvas'), { width: sw, height: sh }),
  lx = lc.getContext('2d', { willReadFrequently: true });
 lx.drawImage(src, 0, 0, sw, sh);
 const L = lx.getImageData(0, 0, sw, sh).data;
 out.width = w;
 out.height = h;
 const x = out.getContext('2d'),
  id = x.createImageData(w, h),
  d = id.data,
  r = mul(w * 7919 + h),
  cw = (w >> 1) + 1,
  co = Float32Array.from({ length: cw * ((h >> 1) + 1) }, () => r() + r() - 1);
 for (let j = 0; j < h; j++)
  for (let i = 0; i < w; i++) {
   const q = (Math.min(sh - 1, (j / s) | 0) * sw + Math.min(sw - 1, (i / s) | 0)) * 4,
    l = (L[q] * 0.2126 + L[q + 1] * 0.7152 + L[q + 2] * 0.0722) / 255;
   const g = (r() + r() + r() - 1.5) * 0.9 + co[(j >> 1) * cw + (i >> 1)] * 0.12,
    v = 128 + g * 120 * (0.08 + 0.92 * Math.min(1, 3.5 * l * (1 - l) ** 1.5)),
    o = (j * w + i) * 4;
   d[o] = d[o + 1] = d[o + 2] = v;
   d[o + 3] = 255;
  }
 x.putImageData(id, 0, 0);
 return out;
}
// grain peaks in the mid-tones and nearly vanishes in bright fog and snow, as on real film (speckle over pale mist reads as render noise)
// grain + halation are rebuilt from the shown frame every 1.5 s, so they sit on top of the denoised image (luminance-only grain, 1 grain ≈ 1 px up to 2400 px)
let gT = -1e9;
const grainTick = t => {
 const F = film(S.art);
 if (!(F.g || F.l) || !(mode === 'render' || S.art.inEditor) || t - gT < 1500) return;
 gT = t;
 const k = Math.min(1, 2400 / Math.max(canvas.width, canvas.height));
 if (F.g) grainMap(canvas, (canvas.width * k) | 0, (canvas.height * k) | 0, $('grain'));
 if (F.l) lensMap(canvas, canvas.width, canvas.height, $('bloom'));
};
function setDenoise() {
 if (!pt) return;
 if (S.render.denoise && !denoiser) {
  denoiser = new OIDNDenoiser({ initUNetFromURL, auxWeightsUrl: OIDNW + 'rt_hdr_alb_nrm.tza', colorWeightsUrl: OIDNW + 'rt_hdr.tza' });
  denoiser.addEventListener('error', e => fail('AI denoise failed: ' + (e.error?.message ?? e.message ?? 'unknown error')));
 }
 pt.setDenoiser(S.render.denoise ? denoiser : null);
}
// stop sampling at the current count; the attached denoiser then runs on what is there
function denoiseNow() {
 if (mode !== 'render') return setMode('render');
 if (!S.render.denoise) {
  S.render.denoise = true;
  setDenoise();
  sync();
  return hint('AI denoise turned on: it runs when sampling stops');
 }
 pt.pause = rPaused = false;
 pt.maxSamples = Math.max(1, Math.floor(rc?.min ?? 1));
 rStopped = true;
 rbarUI();
}
function stopToggle() {
 if (mode !== 'render' || !pt) return;
 if (rPaused || rStopped || pt.complete) {
  pt.pause = rPaused = false;
  if (rStopped || pt.complete) {
   pt.maxSamples = maxS() > (rc?.n ?? 0) || !maxS() ? maxS() : 0;
   rStopped = false;
  }
 } else pt.pause = rPaused = true;
 rbarUI();
}
let bwLook = 'Return Home';
function colourToggle() {
 const col = S.art.mono < 0.5;
 if (!col) bwLook = S.art.preset;
 S.art.preset = col ? (ART[bwLook] && ART[bwLook].mono > 0.5 ? bwLook : 'Return Home') : 'Overcast photo';
 Object.assign(S.art, ART[S.art.preset]);
 applyArt();
 sync();
 commit();
 rbarUI();
}
function rbarUI() {
 $('rStop').textContent = rPaused || rStopped || pt?.complete ? '▶ Continue' : '■ Stop';
 $('rS').value = S.render.samples;
 $('rCol').textContent = S.art.mono < 0.5 ? 'Black & white' : 'Colour';
 $('rDn').disabled = !!pt?.complete && S.render.denoise;
 const { outW: w, outH: h } = S.render,
  k = `${w}x${h}`;
 $('rRes').value = [...$('rRes').options].some(o => o.value === k) ? k : 'c';
 if (document.activeElement !== $('rW') && document.activeElement !== $('rH')) {
  $('rW').value = w || '';
  $('rH').value = h || '';
 }
}
$('dnBtn').onclick = $('rDn').onclick = denoiseNow;
$('mStop').onclick = $('rStop').onclick = stopToggle;
$('mCol').onclick = $('rCol').onclick = colourToggle;
$('rS').onchange = e => {
 S.render.samples = +e.target.value;
 rStopped = false;
 applyRender();
 sync();
 commit();
};
$('rSave').onclick = () => $('snap').click();
function setOut(w, h) {
 w = Math.min(8192, Math.max(0, w | 0));
 h = Math.min(8192, Math.max(0, h | 0));
 Object.assign(S.render, w && h ? { outW: w, outH: h } : { outW: 0, outH: 0 });
 if (w && h) {
  const g = (a, b) => (b ? g(b, a % b) : a),
   d = g(w, h);
  S.cam.aspect = `${w / d}:${h / d}`;
 }
 layout();
 dirty('cam');
 dirty('reset');
 rbarUI();
 sync();
 commit();
}
$('rRes').onchange = e => {
 if (e.target.value !== 'c') setOut(...e.target.value.split('x').map(Number));
 else $('rW').focus();
};
$('rW').onchange = $('rH').onchange = () => setOut(+$('rW').value, +$('rH').value);
$('snap').onclick = () => {
 if (view === 'split' && mode === 'edit') setView('cam');
 wantCap = true;
};
function compose(src, ret) {
 const ex = mode === 'render' && S.render.outW,
  w = ex ? S.render.outW : src.width,
  h = ex ? S.render.outH : src.height,
  c = document.createElement('canvas'),
  x = c.getContext('2d'),
  A = S.art,
  art = mode === 'render' || A.inEditor;
 c.width = w;
 c.height = h;
 if (art) x.filter = filt();
 x.drawImage(src, 0, 0, w, h);
 x.filter = 'none';
 if (art) {
  const L = (op, a, f) => {
   x.globalCompositeOperation = op;
   x.globalAlpha = a;
   f();
  };
  if (A.ca) {
   const k = A.ca * 1e-3,
    ch = (sc, m) => {
     const t = document.createElement('canvas');
     t.width = w;
     t.height = h;
     const y = t.getContext('2d');
     y.drawImage(c, (w - w * sc) / 2, (h - h * sc) / 2, w * sc, h * sc);
     y.globalCompositeOperation = 'multiply';
     y.fillStyle = m;
     y.fillRect(0, 0, w, h);
     return t;
    },
    R_ = ch(1 + k, '#f00'),
    G_ = ch(1, '#0f0'),
    B_ = ch(1 - k, '#00f');
   x.globalCompositeOperation = 'copy';
   x.drawImage(R_, 0, 0);
   x.globalCompositeOperation = 'lighter';
   x.drawImage(G_, 0, 0);
   x.drawImage(B_, 0, 0);
  }
  const F = film(A);
  if (F.l) {
   L('screen', F.h, () => x.drawImage(lensMap(src, w, h), 0, 0, w, h)); // halation, then corners softened: a blurred copy masked by a radial ramp (as #soft)
   const t = document.createElement('canvas'),
    y = t.getContext('2d'),
    b = (1.2 * w) / (canvas.clientWidth || w),
    gr = y.createRadialGradient(w / 2, h / 2, 0, w / 2, h / 2, Math.hypot(w, h) / 2);
   t.width = w;
   t.height = h;
   y.filter = `blur(${b}px)`;
   y.drawImage(c, 0, 0);
   y.filter = 'none';
   gr.addColorStop(0.55, '#0000');
   gr.addColorStop(1, '#000');
   y.globalCompositeOperation = 'destination-in';
   y.fillStyle = gr;
   y.fillRect(0, 0, w, h);
   L('source-over', Math.min(1, F.l), () => x.drawImage(t, 0, 0));
  }
  L('screen', 1, () => {
   x.fillStyle = liftRGB(A);
   x.fillRect(0, 0, w, h);
  });
  L('multiply', toneA(A), () => {
   x.fillStyle = toneHex(A);
   x.fillRect(0, 0, w, h);
  });
  L('multiply', A.paper, () => x.drawImage(paper, 0, 0, w, h));
  L('overlay', F.g, () => x.drawImage(grainMap(c, w, h), 0, 0));
  L('multiply', vigA(), () => {
   const g = x.createRadialGradient(w / 2, h / 2, 0, w / 2, h / 2, Math.hypot(w, h) / 2);
   VIG.forEach(([t, v]) => g.addColorStop(t, `rgb(${v},${v},${v})`));
   x.fillStyle = g;
   x.fillRect(0, 0, w, h);
  });
 }
 if (ret) return c;
 c.toBlob(b => saveFile(`forest-studio-${new Date().toISOString().slice(0, 19).replace(/:/g, '-')}.png`, b), 'image/png');
}

// ---------- buttons / keys ----------
$('mEdit').onclick = () => setMode('edit');
$('mRender').onclick = () => setMode('render');
document.querySelectorAll('#views button').forEach(
 b =>
  (b.onclick = () => {
   setView(b.dataset.v);
   select(sel);
  })
);
$('undo').onclick = () => undo(-1);
$('redo').onclick = () => undo(1);
document.querySelectorAll('.vv').forEach(
 b =>
  (b.onclick = () => {
   setView(b.dataset.v);
   select(sel);
  })
);
$('mDesel').onclick = () => select(null);
$('mDup').onclick = $('lDup').onclick = () => dup(sel);
$('mDel').onclick = $('lDel').onclick = () => {
 del(sel);
 commit();
};
$('mGuides').onclick = () => $('guide').click();
$('mRender2').onclick = () => setMode('render');
$('newS').onclick = () => {
 sceneName = 'Empty scene';
 applyState({ s: {}, cam: SCENES['Return Home'].cam, objs: [] });
};
$('mHelp').onclick = () =>
 fail(`<b>Tools</b> (left strip)<br><kbd>V</kbd> move/select · <kbd>O</kbd> place trees, cover, figures · <kbd>Y</kbd> people and poses · <kbd>B</kbd> forest brush · <kbd>E</kbd> eraser · <kbd>U</kbd> sculpt hills · <kbd>L</kbd> paint lakes &amp; ice ·<kbd>P</kbd> trail pen · <kbd>I</kbd> focus picker · <kbd>C</kbd> camera<br>
Every tool's settings sit in the bar at the top: drag a label sideways to change its value, like Photoshop. <kbd>[</kbd> <kbd>]</kbd> brush size, <kbd>Shift</kbd> <kbd>[</kbd> <kbd>]</kbd> hardness, <kbd>Alt</kbd> flips paint/erase and raise/lower while held, <kbd>Shift</kbd>-drag a label for 10× steps, <kbd>Enter</kbd>/<kbd>Esc</kbd> accept/revert a typed value. Brush presets are in the Brushes panel on the right; <b>＋ New preset</b> saves your own.<br><br>
<b>Views</b> <kbd>1</kbd> 3D · <kbd>2</kbd> top · <kbd>3</kbd> top + camera · <kbd>0</kbd> camera. In the top view drag the yellow rings to move the camera and its aim.<br>
<b>Camera</b> <kbd>W A S D</kbd> fly, <kbd>Q</kbd>/<kbd>E</kbd> down/up, <kbd>Shift</kbd> faster, right-drag to look (3D view: middle-drag orbits, right-drag pans; left click only selects; left-drag on the grey area around the canvas orbits or looks), wheel zooms the lens, <kbd>Ctrl</kbd>+wheel moves. <kbd>Alt 1-9</kbd> recalls shots.<br>
<b>Timeline</b> <kbd>,</kbd>/<kbd>.</kbd> previous/next frame (<kbd>Shift</kbd>: key) · <kbd>K</kbd> key the camera · over the panel: <kbd>Space</kbd> play, <kbd>Del</kbd> delete keys, <kbd>Ctrl</kbd>+wheel zoom. Drag keys to retime, right-click for ease. Drag the panel's top edge to resize it, its grip to float it; drop it on the bottom edge to dock.<br>
<b>Edit</b> <kbd>G</kbd> <kbd>R</kbd> <kbd>S</kbd> move/rotate/scale · <kbd>Ctrl J</kbd> duplicate · <kbd>Ctrl D</kbd> deselect · <kbd>Del</kbd>/<kbd>Backspace</kbd> delete · <kbd>Ctrl Z</kbd> undo (mid-stroke it takes the stroke back) · <kbd>Ctrl Shift Z</kbd> redo · <kbd>Space</kbd>-drag pan · <kbd>Ctrl +/-/0</kbd> zoom · <kbd>Ctrl S</kbd> save · <kbd>Ctrl O</kbd> open · <kbd>V</kbd> back to Move · <kbd>Esc</kbd> cancel<br>
<b>Render</b> <kbd>Ctrl Enter</kbd> render / back to edit · <kbd>N</kbd> AI denoise now · <kbd>Space</kbd> stop / continue. The colour button in the render bar switches the finish between colour and black &amp; white.<br><br><span style="color:#8e8e8e">Click to close</span>`);
const near = () => {
 const t = (active === pcam ? ctlC : active === tcam ? ctlT : ctlE).target;
 return [t.x, 0, t.z];
};

// import: models become Model objects; texture slot from the file name, channel from the Megascans suffix
const gltf = new GLTFLoader();
// stand it on the ground; scans without normals (e.g. Meshy) get smooth ones
function addModel(name, root) {
 root.traverse(c => {
  if (c.isMesh && !c.geometry.attributes.normal) {
   c.geometry.computeVertexNormals();
   c.material.flatShading = false;
  }
  if (c.isMesh && !c.material.map) c.material.color.set('#4a4642');
 });
 root.updateMatrixWorld(true);
 root.position.y -= new THREE.Box3().setFromObject(root).min.y;
 MODELS.set(name, root);
 RIGS.delete('asset:' + name);
 for (const k of PMESH.keys()) k.startsWith('asset:' + name + '|') && PMESH.delete(k);
 objs.children.filter(o => o.userData.p?.asset === name).forEach(build);
}
async function importFiles(files) {
 const skip = [];
 for (const f of files) {
  const n = f.name.toLowerCase();
  if (/\.(glb|gltf)$/.test(n)) {
   const g = await gltf.parseAsync(await f.arrayBuffer(), '');
   addModel(f.name, g.scene);
   const st = await modelPose(f.name);
   if (st) startPlace('model', st, Math.PI);
   continue;
  }
  const slot = /snow/.test(n) ? 'snow' : /bark|trunk|wood/.test(n) ? 'bark' : /ice|frost|frozen/.test(n) ? 'ice' : null,
   ch = /normal|nrm/.test(n) ? 'normalMap' : /rough/.test(n) ? 'roughnessMap' : /albedo|basecolor|base_color|diffuse|color/.test(n) ? 'map' : null;
  slot && ch ? setTex(slot, ch, URL.createObjectURL(f)) : skip.push(f.name);
 }
 if (skip.length) fail('Not used (name needs snow/bark/ice and albedo/normal/roughness): ' + skip.join(', '));
}
$('imp').onclick = () => $('impF').click();
$('impF').onchange = e => {
 importFiles([...e.target.files]);
 e.target.value = '';
};
$('main').addEventListener('dragover', e => e.preventDefault());
$('main').addEventListener('drop', e => {
 e.preventDefault();
 importFiles([...e.dataTransfer.files]);
});
// ---------- pose dialog glue ----------
const FIG = [
 ['woman', 'Woman'],
 ['man', 'Man'],
 ['child', 'Child']
];
const personPose = (p, change) =>
 poseDialog({
  title: 'Pose — Person',
  state: { who: whoOf(p.who), pose: p.pose, mirror: !!p.mirror, tone: p.tone ?? 0 },
  figures: FIG,
  tone: true,
  change,
  preview: s => meshGroup(personMeshes(s.who, s.pose, s.mirror), s.tone)
 });
// an imported model: a rig we recognise gets the dialog (Cancel = don't place it); anything else is placed as it is
async function modelPose(asset, p = {}, change) {
 const rig = modelRig(asset);
 if (!rig) return change ? null : { asset };
 const h0 = rig.height,
  hum = h0 > 0.5 && h0 < 2.4,
  H0 = p.scale ? h0 * p.scale : hum ? h0 : 1.75; // a rig in centimetres or inches starts at a person's height
 const st = await poseDialog({
  title: 'Pose — ' + asset,
  state: { pose: p.pose ?? 'stand', mirror: !!p.mirror, height: H0 },
  height: true,
  asModelled: true,
  change: change && (s => change({ pose: s.pose, mirror: s.mirror, scale: s.height / h0 })),
  preview: s =>
   s.pose
    ? meshGroup(posed('asset:' + asset, rig, s.pose, s.mirror), 0, s.height / h0)
    : Object.assign(SkeletonUtils.clone(MODELS.get(asset)), { scale: new THREE.Vector3().setScalar(s.height / h0) })
 });
 return st && { asset, pose: st.pose, mirror: st.mirror, scale: +(st.height / h0).toFixed(4) };
}
// re-pose a placed person or model; the scene object follows the dialog live, Cancel puts it back
async function editPose(o) {
 if (!o) return;
 const p = o.userData.p,
  live = s => {
   Object.assign(p, s);
   build(o);
  };
 const s = o.userData.kind === 'person' ? await personPose(p, live) : await modelPose(p.asset, p, live);
 if (s) {
  live(o.userData.kind === 'person' ? { who: s.who, pose: s.pose, mirror: s.mirror, tone: s.tone } : { pose: s.pose, mirror: s.mirror, scale: s.scale });
  commit();
  objPanel();
 }
}
POSEP.then(L => {
 for (const k in POSES) delete POSES[k];
 L.poses.forEach(p => (POSES[p.name] = p.id));
 rebuildPeople();
 objPanel();
}).catch(e => fail('Could not load the pose library: ' + e.message));
// bundled assets, if present: { textures: { snow: { map, normalMap, roughnessMap }, ... }, models: { name: file } }, paths relative to assets/
fetch(AS + 'manifest.json', { cache: 'no-cache' })
 .then(r => (r.ok ? r.json() : {}))
 .then(m => {
  for (const [slot, chs] of Object.entries(m.textures || {})) for (const [ch, u] of Object.entries(chs)) TEX[slot] && setTex(slot, ch, AS + u);
  for (const [name, u] of Object.entries(m.models || {}))
   loadGLB(AS + (u.file ?? u)).then(
    g => addModel(name, g.scene),
    e => fail(`Could not load ${name}: ${e.message}`)
   );
 })
 .catch(() => {});
addEventListener('keydown', e => {
 if (e.target.isContentEditable || e.target.closest?.('input,select,textarea,[contenteditable]')) return;
 const k = e.key.toLowerCase(),
  ctl = e.ctrlKey || e.metaKey,
  rp = e.repeat;
 if (tool?.type === 'draw' && !ctl && { enter: 1, backspace: 1, escape: 1 }[k]) {
  e.preventDefault();
  return k === 'enter' ? finishDraw() : k === 'backspace' ? (tool.pts.pop(), drawPreview()) : tool.pts.length ? cancelStroke() : endTool();
 } // path pen: Enter finishes, Backspace drops the last point, Esc drops the path, a second Esc the tool
 if (ctl && (k === 'z' || k === 'y')) {
  e.preventDefault();
  if (tool?.on) {
   const h0 = hi;
   cancelStroke();
   if (hi === h0) return;
  }
  const rd = k === 'y' || e.shiftKey;
  return !rd && VP.R && hovS ? undoPane(hovS === sR ? 'c' : 's') : undo(rd ? 1 : -1);
 } // mid-stroke: finish it, then undo takes it back
 if (ctl && e.shiftKey && (k === 'g' || k === 'j') && mode === 'edit' && sel?.userData.kind === 'trees') {
  e.preventDefault();
  if (!rp) k === 'g' ? ungroupTrees(sel) : selT >= 0 && detachTree(sel, selT);
  return;
 } // Photoshop: Ungroup, Layer via Cut
 if (ctl && { s: 1, o: 1, d: 1, j: 1, enter: 1 }[k]) {
  e.preventDefault();
  if (rp) return;
  return k === 'enter'
   ? setMode(mode === 'render' ? 'edit' : 'render')
   : k === 'j'
     ? mode === 'edit' && sel && dup(sel)
     : k === 'd'
       ? select(null)
       : $(k === 's' ? (e.altKey ? 'spOpen' : e.shiftKey ? 'save' : 'spSave') : 'load').click();
 }
 if (ctl && (k === '0' || k === '=' || k === '+' || k === '-')) {
  e.preventDefault();
  if (mode === 'render') {
   k === '0' ? rViewReset() : ((rz = Math.min(16, Math.max(1, rz * (k === '-' ? 1 / 1.25 : 1.25)))), rz === 1 && (rt = [0, 0]), rView());
  } else if (k !== '0') {
   S.cam.focal = Math.round(Math.max(14, Math.min(300, S.cam.focal * (k === '-' ? 1 / 1.15 : 1.15))));
   applyCam();
   sync();
   commit();
  }
  return;
 }
 if (k === ' ' && mode === 'edit' && !e.repeat) {
  e.preventDefault();
  return spacePan(true);
 }
 if (e.altKey && k >= '1' && k <= '9') {
  e.preventDefault();
  return recall(+k - 1);
 }
 if (mode === 'render' && (k === 'n' || k === ' ')) {
  e.preventDefault();
  return k === 'n' ? denoiseNow() : stopToggle();
 }
 if ((e.code === 'BracketLeft' || e.code === 'BracketRight') && !ctl && mode === 'edit' && ['brush', 'erase', 'sculpt', 'lake'].includes(curTool)) {
  e.preventDefault();
  const b = curTool === 'erase' ? B.paint : br(),
   up = e.code === 'BracketRight';
  e.shiftKey
   ? (b.hard = Math.max(0, Math.min(100, b.hard + (up ? 10 : -10))))
   : (b.size = +Math.max(1, Math.min(80, b.size * (up ? 1.15 : 1 / 1.15))).toFixed(1));
  if (tool?.at) ringAt(tool.at);
  bsGui?.controllersRecursive().forEach(c => c.updateDisplay());
  return optsUI();
 } // e.code: Shift turns [ into {
 if (tool?.type === 'place' && k === 'r' && !ctl) {
  if (rp) return;
  tool.rot += Math.PI / 4;
  tool.ghost.rotation.y = tool.rot;
  return;
 }
 if (e.key === 'F12') {
  e.preventDefault();
  setMode('render');
 } else if (e.key === 'Escape')
  tool?.on
   ? cancelStroke()
   : tool && (tool.type === 'focus' || (tool.type === 'draw' && tool.target))
     ? endTool()
     : tool
       ? select(null)
       : mode === 'render'
         ? setMode('edit')
         : selT >= 0
           ? select(sel)
           : select(null);
 else if (k === 'shift') keys.add(k);
 else if (k.length === 1 && 'wasdqe'.includes(k) && !ctl && flyable()) {
  keys.add(k);
  e.preventDefault();
 } else if (mode !== 'edit') return;
 else if ('1230'.includes(k) && k.length === 1) {
  setView({ 1: '3d', 2: 'top', 3: 'split', 0: 'cam' }[k]);
  selT >= 0 ? selectTree(sel, selT) : select(sel);
 } else if (!ctl && !e.altKey && k === 'h') {
  if (rp) return;
  EV.on = !EV.on;
  evApply();
 } else if (!ctl && !e.altKey && { v: 1, o: 1, y: 1, b: 1, e: 1, u: 1, l: 1, p: 1, t: 1, i: 1, c: 1 }[k])
  rp || setTool({ v: 'move', o: 'place', y: 'people', b: 'brush', e: 'erase', u: 'sculpt', l: 'lake', p: 'trail', t: 'trail', i: 'focus', c: 'cam' }[k]);
 else if (k === 'g' || k === 'r' || k === 's') {
  tc.setMode({ g: 'translate', r: 'rotate', s: 'scale' }[k]);
  tc.showY = tc.camera !== tcam || tc.mode !== 'translate';
  optsUI();
 } else if (k === 'x' || e.key === 'Delete' || e.key === 'Backspace') {
  if (!rp && sel && sel !== pcam) selT >= 0 ? delTree(sel, selT) : (del(sel), commit());
 } else if (k === 'd' && e.shiftKey) rp || dup(sel);
 else if (k === 'f' && sel && sel !== pcam) {
  const { x, z } = sel.position;
  if (active === ecam) ctlE.target.copy(sel.position);
  else if (active === tcam) {
   ctlT.target.set(x, 0, z);
   tcam.position.set(x, 600, z);
  }
 }
});
addEventListener('keyup', e => {
 if (e.key === ' ' && panK && e.target.tagName === 'BUTTON') e.preventDefault();
 if (e.key === ' ') spacePan(false);
 if (e.key === 'Alt' && tool?.alt) tool.alt = false;
 keys.delete(e.key.toLowerCase());
 if (flying && ![...'wasdqe'].some(c => keys.has(c))) flyEnd();
});
addEventListener('blur', () => {
 spacePan(false);
 if (tool?.alt) tool.alt = false;
 keys.clear();
 if (flying) flyEnd();
});

// ---------- undo / redo: JSON snapshots, restored by diff so only changed objects rebuild ----------
let hist = [],
 hi = -1,
 pp = {},
 hovS = null;
addEventListener('pointermove', e => (hovS = e.target.closest?.('.surf')), true);
// split view: Ctrl+Z over a pane undoes only that pane's kind of change (camera pane: camera pose/settings, top pane: everything else), newer changes to the other kind stay.
// Applied as a new history step; pp[p] walks each pane's cursor back so repeated presses keep going instead of toggling
const part = (st, p) => JSON.stringify(p === 'c' ? [st.s.cam, st.cam] : [{ ...st.s, cam: 0 }, st.o]);
function undoPane(p) {
 const H = hist.map(h => JSON.parse(h));
 let j = Math.min(pp[p] ?? hi, hi);
 while (j > 0 && part(H[j], p) === part(H[j - 1], p)) j--;
 if (j <= 0) return;
 const st = JSON.parse(snap()),
  b = H[j - 1];
 p === 'c' ? Object.assign(st, { cam: b.cam, s: { ...st.s, cam: b.s.cam } }) : Object.assign(st, { o: b.o, s: { ...b.s, cam: st.s.cam } });
 restore(st);
 const k = pp;
 commit();
 pp = { ...k, [p]: j - 1 };
}
const snap = () =>
 JSON.stringify({
  s: S,
  cam: [pcam.position.toArray(), ctlC.target.toArray()],
  o: objs.children.map(o => [o.userData.uid, o.userData.kind, o.userData.p, o.position.toArray(), o.rotation.y, o.scale.x, o.name])
 });
// realism warnings: combinations of individually plausible settings that never occur together in a photo; shown as a chip in the status bar
function realism() {
 const V = S.fog.on ? fogVis2m(S.fog.density) : AIR,
  f = S.snowfall,
  sn = S.sun,
  w = [];
 if (sn.intensity > 1.2 && V < 80) w.push(`Strong sun through ${Math.round(V)} m fog: fog this thick hides the sun, lower Sun strength`);
 if (sn.elev < 3 && sn.intensity > 1) w.push('Sun on the horizon is dim and warm: lower Sun strength');
 if (f.on && sn.intensity > 1.2 && sn.elev > 8) w.push('Falling snow under bright sun: snow falls from overcast skies');
 if (f.on && f.count > 8000 && V > 300) w.push('Heavy snowfall with clear air: heavy snow brings haze, lower Visibility');
 if (V < 60 && S.art.contrast > 1.3) w.push('High contrast in thick fog: fog flattens contrast, lower Contrast');
 ui.warn = w;
}
function commit() {
 natSync();
 realism();
 const s = snap();
 if (s === hist[hi]) return;
 pp = {};
 hist.splice(hi + 1);
 hist.push(s);
 if (hist.length > 100) hist.shift();
 hi = hist.length - 1;
 autosave();
}
function undo(dir) {
 pp = {};
 const j = hi + dir;
 if (j < 0 || j >= hist.length) return;
 hi = j;
 restore(JSON.parse(hist[j]));
 autosave();
}
function restore(st) {
 const t0 = tool && curTool;
 endTool();
 const ch = Object.keys(st.s).filter(k => JSON.stringify(S[k]) !== JSON.stringify(st.s[k])),
  terr = ch.includes('terrain');
 for (const k of ch) Array.isArray(st.s[k]) ? (S[k] = st.s[k]) : Object.assign(S[k], st.s[k]);
 clampS(...ch);
 const have = new Map(objs.children.map(o => [o.userData.uid, o])),
  keep = new Set(st.o.map(r => r[0]));
 have.forEach((o, u) => keep.has(u) || del(o));
 for (const [uid, kind, p, pos, rot, sc, name] of st.o) {
  const o = have.get(uid);
  if (!o) {
   addObj(kind, p, pos, rot, sc, uid).name = name;
   continue;
  }
  o.name = name;
  if (JSON.stringify([o.userData.p, o.position.toArray(), o.rotation.y, o.scale.x]) === JSON.stringify([p, pos, rot, sc])) continue;
  o.userData.p = p;
  o.position.fromArray(pos);
  o.rotation.y = rot;
  o.scale.setScalar(sc);
  if (!terr) build(o);
 }
 if (terr) {
  buildTerrain();
  applyFog();
 }
 pcam.position.fromArray(st.cam[0]);
 ctlC.target.fromArray(st.cam[1]);
 pcam.lookAt(ctlC.target);
 const fn = {
  sky: applySky,
  sun: applySun,
  fog: applyFog,
  render: applyRender,
  art: applyArt,
  snowfall: buildSnow,
  cam: () => {
   applyCam();
   layout();
  }
 };
 ch.forEach(k => fn[k]?.());
 if (!ch.includes('snowfall') && S.snowfall.on) buildSnow();
 natSync();
 dirty('cam');
 sync();
 outline();
 renderShots();
 select(objs.children.includes(sel) ? sel : null);
 if (t0 && t0 !== 'focus' && t0 !== 'cam') setTool(t0);
}

// ---------- viewport tools: place, draw trail, paint, handles, focus pick ----------
const V3 = THREE.Vector3,
 ACC = '#b8e07a',
 lineMat = c => new THREE.LineBasicMaterial({ color: c, transparent: true, opacity: 0.85, depthTest: false });
const marks = new THREE.Group(),
 dyn = new THREE.Group(),
 tools = new THREE.Group(),
 hnd = new THREE.Group();
marks.add(dyn);
tools.add(hnd);
overlay.add(marks, tools); // marks: top view only
{
 const g = new THREE.GridHelper(900, 90, '#ffffff', '#ffffff');
 Object.assign(g.material, { transparent: true, opacity: 0.1, depthTest: false });
 marks.add(g);
}
const dotG = new THREE.CircleGeometry(1, 12).rotateX(-Math.PI / 2),
 ringG = new THREE.RingGeometry(0.6, 1, 24).rotateX(-Math.PI / 2),
 ring = c => new THREE.Mesh(ringG, new THREE.MeshBasicMaterial({ color: c, transparent: true, depthTest: false }));
const tgt = ring('#ffd27a'),
 camR = ring('#ffd27a');
tgt.userData.h = 'tgt';
camR.userData.h = 'cam';
marks.add(tgt, camR);
const preview = new THREE.Line(new THREE.BufferGeometry(), lineMat(ACC)),
 brush = new THREE.Line(new THREE.BufferGeometry(), lineMat('#ffffff'));
const setLine = (l, P) => {
 l.geometry.dispose();
 l.geometry = new THREE.BufferGeometry().setFromPoints(P);
};
const wp = (o, x, z) => {
 const v = o.localToWorld(new V3(x, 0, z));
 v.y = Ht(v.x, v.z) + 0.1;
 return v;
};
let tool = null,
 drag = null,
 hoverCam = false,
 flying = false,
 tween = null,
 toolGui = null;
const keys = new Set();
const hint = t => {
 ui.hint = t;
};
const PK = ['trail', 'fence', 'flight'],
 pathSel = () => (PK.includes(sel?.userData.kind) && sel.userData.p.path ? sel : null);
const selHint = () =>
 pathSel()
  ? 'Drag the points to reshape · Shift-click extends · Alt-click adds or removes a point' +
    (sel.userData.kind === 'flight' ? ' · Shift-drag a point to raise or lower it' : '')
  : '';
const flyL = new THREE.Group();
overlay.add(flyL); // flight paths: edit views only (hidden under a live trace, never in Render)
// spread areas and trail lines on the map; the selected trail's points as handles in every view
function refreshMarks() {
 [...dyn.children, ...hnd.children, ...flyL.children].forEach(c => {
  if (c.geometry !== ringG && c.geometry !== dotG) c.geometry.dispose();
  c.material.dispose();
  c.removeFromParent();
 });
 for (const o of objs.children) {
  const p = o.userData.p,
   k = o.userData.kind,
   col = o === sel ? ACC : '#a7b4a6';
  o.updateMatrixWorld();
  if (!o.visible) continue;
  if (p.pts?.length) {
   const im = new THREE.InstancedMesh(dotG, new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: 0.55, depthTest: false }), p.pts.length),
    m4 = new THREE.Matrix4(),
    rr = k === 'trees' ? (2.2 * p.scale) / 0.45 : 0.35;
   p.pts.forEach(([x, z], i) => im.setMatrixAt(i, m4.makeScale(rr, 1, rr).setPosition(wp(o, x, z))));
   dyn.add(im);
  }
  const w = p.width / 2,
   d = p.depth / 2,
   P =
    (k === 'trees' || k === 'scatter') && !p.pts && (w || d)
     ? [
        [-w, -d],
        [w, -d],
        [w, d],
        [-w, d]
       ]
     : (k === 'trail' || k === 'fence') && p.path?.length > 1
       ? trailCurve(p)
          .getSpacedPoints(64)
          .map(v => [v.x, v.z])
       : null;
  if (o === sel && selT >= 0 && o.userData.W?.[selT]) {
   const [x, z, r] = o.userData.W[selT],
    h = ring(ACC);
   h.position.set(x, Ht(x, z) + 0.15, z);
   h.scale.setScalar(Math.max(0.8, r * 1.1));
   dyn.add(h);
  }
  if (k === 'flight' && p.path?.length > 1) flightMarks(o, col);
  if (!P) continue;
  const line = () => new THREE.Line(new THREE.BufferGeometry().setFromPoints((PK.includes(k) ? P : [...P, P[0]]).map(([x, z]) => wp(o, x, z))), lineMat(col));
  dyn.add(line());
  if (o === sel && PK.includes(k)) {
   hnd.add(line());
   p.path.forEach(([x, z], i) => {
    const h = ring(ACC);
    h.position.copy(wp(o, x, z));
    h.userData.h = i + 1;
    hnd.add(h);
   });
  }
 }
}
// a flight path: a dashed line through the air; selected: handles at its points, with stems down to the snow
function flightMarks(o, col) {
 const cv = new THREE.CatmullRomCurve3(flightPts(o), !!o.userData.p.loop, 'centripetal'),
  n = Math.min(800, Math.max(32, Math.round(cv.getLength() / 1.5))) * 2;
 flyL.add(new THREE.LineSegments(new THREE.BufferGeometry().setFromPoints(cv.getSpacedPoints(n - 1)), lineMat(col)));
 if (o !== sel) return;
 cv.points.forEach((v, i) => {
  const h = ring(ACC);
  h.position.copy(v);
  h.userData.h = i + 1;
  hnd.add(h, new THREE.Line(new THREE.BufferGeometry().setFromPoints([v, new V3(v.x, Ht(v.x, v.z), v.z)]), lineMat(ACC)));
 });
}
function pick(e) {
 const el = e.target.closest?.('.surf');
 if (!el?.cam) return null;
 const b = el.getBoundingClientRect();
 el.cam.updateMatrixWorld();
 ray.setFromCamera(new THREE.Vector2(((e.clientX - b.left) / b.width) * 2 - 1, (-(e.clientY - b.top) / b.height) * 2 + 1), el.cam);
 return el;
}
// first hit a person would see: skips hidden objects (incl. inactive LOD levels) and the see-through parts of alpha-cut cards (needles, twigs, litter), so clicks go through foliage gaps
var ALC;
function alphaAt(t, uv) {
 ALC ??= new WeakMap();
 const im = t.image;
 if (!im?.width) return 1;
 let d = ALC.get(im);
 if (!d && im.data?.length === im.width * im.height * 4)
  ALC.set(im, (d = { w: im.width, h: im.height, a: im.data, s: im.data instanceof Uint8Array || im.data instanceof Uint8ClampedArray ? 255 : 1 }));
 if (!d) {
  const w = Math.min(512, im.width),
   hh = Math.max(1, Math.round((im.height * w) / im.width)),
   c = new OffscreenCanvas(w, hh),
   x = c.getContext('2d');
  try {
   x.drawImage(im, 0, 0, w, hh);
   d = { w, h: hh, a: x.getImageData(0, 0, w, hh).data };
  } catch {
   d = { w: 0 };
  }
  ALC.set(im, d);
 }
 if (!d.w) return 1;
 const q = t.transformUv(uv.clone());
 const y = Math.min(d.h - 1, (q.y * d.h) | 0);
 return d.a[(y * d.w + Math.min(d.w - 1, (q.x * d.w) | 0)) * 4 + 3] / (d.s ?? 255);
}
function shown(o) {
 for (; o; o = o.parent) if (!o.visible) return false;
 return true;
}
function solid(h) {
 if (!shown(h.object)) return false;
 const m = Array.isArray(h.object.material) ? h.object.material[h.face?.materialIndex ?? 0] : h.object.material;
 if (!m?.visible) return false;
 const t = m.map ?? m.alphaMap;
 return !(t && h.uv && (m.alphaTest > 0 || m.transparent || m.alphaHash)) || alphaAt(t, h.uv) >= (m.alphaTest || 0.5);
}
function hit(L, rec = true) {
 return ray.intersectObjects(L, rec).find(solid);
} // hoisted: autofocus can run before this line
// ray against the height field: march, then bisect (no triangle raycast against the 180k-triangle terrain)
function hitGround(e) {
 if (!pick(e)) return null;
 const o = ray.ray.origin,
  d = ray.ray.direction,
  at = t => o.clone().addScaledVector(d, t),
  on = q => ((q.y = Ht(q.x, q.z)), q);
 if (d.y < -0.999) return on(o.clone());
 for (let t = 0, pv = 0; t < 1500; pv = t, t += 0.3 + t * 0.02) {
  const q = at(t);
  if (q.y < Ht(q.x, q.z)) {
   let a = pv,
    b = t;
   for (let k = 0; k < 20; k++) {
    const m = (a + b) / 2,
     s = at(m);
    s.y < Ht(s.x, s.z) ? (b = m) : (a = m);
   }
   return on(at(b));
  }
 }
 return null;
}
const toScr = (v, el) => {
 const p = v.clone().project(el.cam),
  b = el.getBoundingClientRect();
 return [b.left + ((p.x + 1) / 2) * b.width, b.top + ((1 - p.y) / 2) * b.height];
};
const rdp = (P, e) => {
 let k = 0,
  m = 0;
 const a = P[0],
  b = P.at(-1);
 for (let i = 1; i < P.length - 1; i++) {
  const d = segD(P[i].x, P[i].z, a.x, a.z, b.x, b.z);
  if (d > m) {
   m = d;
   k = i;
  }
 }
 return m > e ? [...rdp(P.slice(0, k + 1), e).slice(0, -1), ...rdp(P.slice(k), e)] : [a, b];
};
const loc = (o, v) => {
 o.updateMatrixWorld();
 const l = o.worldToLocal(v.clone());
 return [+l.x.toFixed(2), +l.z.toFixed(2)];
};
function endTool() {
 if (tool?.ghost) {
  clear(tool.ghost);
  tool.ghost.removeFromParent();
 }
 tool = drag = null;
 brush.removeFromParent();
 preview.removeFromParent();
 toolGui?.destroy();
 toolGui = null;
 $('tool').classList.remove('on');
 curTool = 'move';
 toolUI();
 hint(selHint());
}
function begin(t, tn, h) {
 endTool();
 if (mode !== 'edit') setMode('edit');
 tool = t;
 curTool = tn;
 toolUI();
 hint(h);
}
// click-to-place: a half-transparent copy follows the snow under the pointer
function startPlace(kind, p, rot = 0) {
 begin(
  { type: 'place', kind, p, rot },
  kind === 'group' || kind === 'person' ? 'people' : 'place',
  'Click to place · R turns the next one 45° · Space-drag pans · V to stop'
 );
 const g = (tool.ghost = new THREE.Group());
 g.userData = { kind, p: { ...KIND[kind].p, ...p } };
 g.rotation.y = rot;
 g.visible = false;
 g.position.set(...near());
 ground(g);
 scene.add(g);
 build(g);
 if (kind !== 'model') g.traverse(c => c.material && (c.material = Object.assign(c.material.clone(), { transparent: true, opacity: 0.5, depthWrite: false }))); // own copies: people/trees share materials with every placed copy
}
function placeAt(v, more) {
 const { kind, p, rot } = tool,
  o = addObj(kind, structuredClone(p), [v.x, 0, v.z], rot);
 if (KIND[kind].p.seed !== undefined) tool.p = { ...p, seed: (1 + ((p.seed * 7919 + 13) % 998)) | 0 };
 select(o);
 commit();
}
// the path pen (like Photoshop's pen tool): click points on the snow, or press and drag for a freehand run; double-click or Enter finishes, Backspace drops the last point, Esc the path.
// DP.type says what the path becomes: a footprint trail (TRL options), a fence (style, post height, spacing) or a flight path for birds (new points DP.fly m above the snow)
const DP = { type: 'trail', style: 'wire fence', height: 1.2, spacing: 3, fly: 30, loop: false },
 FENCES = ['wire fence', 'split-rail fence'];
let fidN = 0;
const fid = () => 'f' + Date.now().toString(36) + fidN++;
function startDraw(target) {
 const k = target?.userData.kind ?? DP.type;
 begin(
  { type: 'draw', pts: [], target, k },
  'trail',
  `Click points for the ${{ trail: 'trail', fence: 'fence', flight: 'flight path' }[k]} · drag for freehand · double-click or Enter finishes · Backspace removes the last point · Esc cancels`
 );
 setLine(preview, []);
 tools.add(preview);
}
// the smooth curve through the points so far (and the pointer): on the snow, or DP.fly m above it for a flight path
function drawPreview() {
 if (tool?.type !== 'draw') return;
 const air = tool.k === 'flight',
  C = [...tool.pts, ...(tool.at && !tool.on ? [tool.at] : [])];
 const cv = new THREE.CatmullRomCurve3(
  C.map(v => new V3(v.x, air ? v.y + DP.fly : 0, v.z)),
  false,
  'centripetal'
 );
 setLine(preview, C.length > 1 ? cv.getSpacedPoints(Math.min(400, C.length * 16)).map(v => (air ? v : v.setY(Ht(v.x, v.z) + 0.1))) : []);
}
function finishDraw() {
 const { pts, target: T, k } = tool,
  P = pts.length > 2 ? rdp(pts, 0.25) : pts;
 if (P.length < 2 || P[0].distanceTo(P.at(-1)) + P.length * 0.1 < 1) return T ? endTool() : cancelStroke();
 const air = k === 'flight',
  pt = (o, v) => (air ? [...loc(o, v), DP.fly] : loc(o, v));
 endTool();
 if (T) {
  T.userData.p.path = P.map(v => pt(T, v));
  build(T);
  select(T);
 } else {
  const a = P[0],
   p =
    k === 'fence'
     ? { style: DP.style, height: DP.height, spacing: DP.spacing, seed: 1 + ((objs.children.length * 37) % 998) }
     : air
       ? { loop: DP.loop, id: fid() }
       : { ...TRL };
  p.path = P.map(v => [+(v.x - a.x).toFixed(2), +(v.z - a.z).toFixed(2), ...(air ? [DP.fly] : [])]);
  select(addObj(k, p, [a.x, 0, a.z], 0));
 }
 commit();
 if (!T) startDraw();
}
// Shift-click appends a point to the selected path; Alt-click near its line inserts one into the nearest segment (flight points take their neighbours' height)
function addPt(o, v, ins) {
 const P = o.userData.p.path,
  q = loc(o, v);
 let i = P.length;
 if (ins) {
  let m = 5;
  P.forEach((a, j) => {
   const b = P[j + 1],
    d = b && segD(q[0], q[1], a[0], a[1], b[0], b[1]);
   if (b && d < m) {
    m = d;
    i = j + 1;
   }
  });
  if (i === P.length) return;
 }
 if (P[0].length > 2) q.push(ins ? (P[i - 1][2] + P[i][2]) / 2 : P.at(-1)[2]);
 P.splice(i, 0, q);
 build(o);
 commit();
}
// a flying flock that follows flight path f, starting at its first point
function flockOn(f) {
 const v = flightPts(f)[0];
 select(addObj('birds', { kind: 'flying', count: 14, spread: 12, route: f.userData.p.id }, [v.x, 0, v.z]));
 commit();
}
if (window.fs) Object.assign(window.fs, { DP, objs, build, startDraw, finishDraw, drawPreview, addPt, flockOn, sel: () => sel, tool: () => tool }); // dev: drive the path pen from the console
function figAtEnd(o) {
 o.updateMatrixWorld();
 const c = trailCurve(o.userData.p),
  e = o.localToWorld(c.getPointAt(1)),
  d = c.getTangentAt(1).transformDirection(o.matrixWorld);
 select(addObj('person', { who: 'man', pose: 'walk' }, [e.x, 0, e.z], Math.atan2(d.x, d.z)));
 commit();
}
// ---------- brushes (Photoshop-style presets): forest/cover paint, eraser, terrain sculpt ----------
const LAKEB0 = [
 ['Pond', 'water', 5, 60],
 ['Lake', 'water', 16, 50],
 ['Frozen pond', 'water', 6, 60, 1, 100, 45],
 ['Ice sheet', 'ice', 14, 40, 0, 100, 10],
 ['Snowy ice', 'ice', 12, 30, 0, 100, 85],
 ['Broken ice', 'ice', 10, 20, 0, 55, 20],
 ['Open water hole', 'ice', 3, 40, 0, 0, 0],
 ['Erase water', 'erase', 8, 70]
].map(([name, mode, size, hard, fr = 0, ice = 100, snow = 30]) => ({ name, kind: 'lake', mode, size, hard, frozen: !!fr, ice, snow })); // lake & ice brush presets
const BRUSHES0 = [
 { name: 'Dense stand', kind: 'trees', species: 'Aspen Large', size: 10, spacing: 2.6, hard: 60, scale: 1, vary: 0.3 },
 { name: 'Open woodland', kind: 'trees', species: 'Ash Large', size: 18, spacing: 7, hard: 30, scale: 1, vary: 0.3 },
 { name: 'Tree line', kind: 'trees', species: 'Ash Medium', size: 5, spacing: 3, hard: 80, scale: 1, vary: 0.25 },
 { name: 'Lone trees', kind: 'trees', species: 'Oak Medium', size: 3, spacing: 25, hard: 100, scale: 1, vary: 0.2 },
 { name: 'Saplings', kind: 'trees', species: 'Aspen Small', size: 6, spacing: 1.6, hard: 40, scale: 0.8, vary: 0.4 },
 { name: 'Pine wood', kind: 'trees', species: 'Pine Medium', size: 12, spacing: 3.2, hard: 50, scale: 1, vary: 0.4 },
 { name: 'Dry grass', kind: 'scatter', type: 'dry grass', size: 4, spacing: 0.5, hard: 30, scale: 1 },
 { name: 'Reeds', kind: 'scatter', type: 'reeds', size: 3, spacing: 0.35, hard: 50, scale: 1 },
 { name: 'Branches', kind: 'scatter', type: 'branches', size: 6, spacing: 1.2, hard: 20, scale: 1 },
 { name: 'Rocks', kind: 'scatter', type: 'rocks', size: 5, spacing: 2, hard: 40, scale: 1 },
 { name: 'Winter ground', kind: 'scatter', type: 'dry grass', size: 10, spacing: 2.2, hard: 15, scale: 0.8 },
 { name: 'Single tree', kind: 'place', obj: 'trees', p: { preset: 'Ash Medium' } },
 { name: 'Big oak', kind: 'place', obj: 'trees', p: { preset: 'Oak Large', scale: 1.1 } },
 { name: 'Young aspen', kind: 'place', obj: 'trees', p: { preset: 'Aspen Small', scale: 0.8 } },
 { name: 'Pine', kind: 'place', obj: 'trees', p: { preset: 'Pine Medium' } },
 { name: 'Grove', kind: 'place', obj: 'trees', p: { count: 25, width: 80, depth: 20 } },
 { name: 'Small copse', kind: 'place', obj: 'trees', p: { preset: 'Aspen Large', count: 8, width: 15, depth: 10 } },
 { name: 'Perched crows', kind: 'place', obj: 'birds', p: { kind: 'perched', count: 4 } },
 { name: 'Bird flock', kind: 'place', obj: 'birds', p: { kind: 'flying', count: 14, spread: 18, alt: 40 } },
 { name: 'Grass patch', kind: 'place', obj: 'scatter', p: {} },
 { name: 'Reed bed', kind: 'place', obj: 'scatter', p: { type: 'reeds', count: 500, width: 12, depth: 6 } },
 { name: 'Rock pile', kind: 'place', obj: 'scatter', p: { type: 'rocks', count: 40, width: 6, depth: 6 } },
 { name: 'Walking man', kind: 'place', obj: 'person', p: { who: 'man', pose: 'walk' }, rot: Math.PI },
 { name: 'Standing woman', kind: 'place', obj: 'person', p: { who: 'woman', pose: 'stand' }, rot: Math.PI },
 { name: 'Child', kind: 'place', obj: 'person', p: { who: 'child', pose: 'stand' }, rot: Math.PI },
 { name: 'Fallen log', kind: 'place', obj: 'prop', p: { type: 'fallen log' } },
 { name: 'Tree stump', kind: 'place', obj: 'prop', p: { type: 'tree stump' } },
 { name: 'Woodpile', kind: 'place', obj: 'prop', p: { type: 'woodpile' } },
 { name: 'Bench', kind: 'place', obj: 'prop', p: { type: 'bench' } },
 { name: 'Rail fence', kind: 'place', obj: 'prop', p: { type: 'split-rail fence' } },
 { name: 'Wire fence', kind: 'place', obj: 'prop', p: { type: 'wire fence' } },
 { name: 'Signpost', kind: 'place', obj: 'prop', p: { type: 'signpost' } },
 { name: 'Lamp post', kind: 'place', obj: 'prop', p: { type: 'lamp post' } },
 { name: 'Hunting hut', kind: 'place', obj: 'prop', p: { type: 'hunting hut' } },
 { name: 'Sled', kind: 'place', obj: 'prop', p: { type: 'sled' } },
 { name: 'Boulder', kind: 'place', obj: 'prop', p: { type: 'boulder' } },
 { name: 'Outcrop', kind: 'place', obj: 'prop', p: { type: 'outcrop' } },
 { name: 'Cairn', kind: 'place', obj: 'prop', p: { type: 'cairn' } },
 { name: 'Bird feeder', kind: 'place', obj: 'prop', p: { type: 'bird feeder' } },
 { name: 'Snowman', kind: 'place', obj: 'prop', p: { type: 'snowman' } },
 { name: 'Broken branch', kind: 'place', obj: 'prop', p: { type: 'broken branch' } },
 { name: 'Soft hill', kind: 'sculpt', mode: 'raise', size: 30, hard: 10, strength: 40 },
 { name: 'Ridge', kind: 'sculpt', mode: 'raise', size: 10, hard: 50, strength: 60 },
 { name: 'Dip', kind: 'sculpt', mode: 'lower', size: 18, hard: 20, strength: 40 },
 { name: 'Smooth', kind: 'sculpt', mode: 'smooth', size: 15, hard: 30, strength: 60 },
 { name: 'Flatten', kind: 'sculpt', mode: 'flatten', size: 12, hard: 60, strength: 60 },
 ...LAKEB0
]
 .map(b => (b.obj === 'figure' ? { ...b, obj: 'person', p: { who: 'man', pose: b.p?.pose === 'stand' ? 'stand' : 'walk' } } : b))
 .map(b =>
  b.kind === 'place'
   ? {
      ...b,
      p: {
       ...KIND[b.obj].p,
       ...b.p,
       ...(b.obj === 'trees' && { preset: PRESETS.includes(b.p.preset ?? KIND.trees.p.preset) ? (b.p.preset ?? KIND.trees.p.preset) : PRESETS[0] })
      }
     }
   : b.kind === 'sculpt' || b.kind === 'lake'
     ? b
     : {
        flow: 14,
        ...Object.fromEntries(
         (b.kind === 'trees' ? ['vary', 'lean', 'twigs', 'snow', 'bark', 'leaves', 'leaf'] : ['snow', 'color']).map(k => [k, KIND[b.kind].p[k]])
        ),
        ...b,
        species: PRESETS.includes(b.species) ? b.species : PRESETS[0]
       }
 );
const lsArr = k => {
 try {
  const a = JSON.parse(localStorage.getItem(k) || '[]');
  return Array.isArray(a) ? a.filter(Boolean) : [];
 } catch {
  return [];
 }
};
let BRUSHES = [
  ...BRUSHES0,
  ...lsArr('fs-brushes')
   .filter(b => typeof b === 'object')
   .map(b => (b.kind === 'trees' && !b.u ? { ...b, scale: Math.min(2, b.scale / 0.45), u: 1 } : b))
 ],
 curTool = 'move';
const PLK = ['trees', 'scatter', 'person', 'prop', 'birds'],
 painted = o => isBL(o) && !!o.userData.p.pts,
 placed = o => PLK.includes(o?.userData?.kind) && !o.userData.p.pts,
 applyMode = () => curTool === 'move' && placed(sel);
const catOf = b => (b.kind === 'sculpt' || b.kind === 'place' || b.kind === 'lake' ? b.kind : 'paint'),
 cat = () => (curTool === 'sculpt' || curTool === 'place' || curTool === 'lake' ? curTool : applyMode() ? 'place' : 'paint');
const B = Object.fromEntries(['paint', 'sculpt', 'place', 'lake'].map(c => [c, structuredClone(BRUSHES0.find(b => catOf(b) === c))])),
 br = () => B[cat()];
const ER = { what: 'Trees & cover' },
 TRL = { walkers: 1, stride: 0.75, depth: 0.09, drag: 0.5, wander: 0.25, age: 0.15 },
 PP = { variant: 'Mother and child', who: 'woman', pose: 'stand', mirror: false, tone: 0, scale: 1 };
let PL = ['trees', {}, 0];
function startPaint() {
 if (sel?.userData.p.pts) B.paint = brushFrom(sel);
 setTool('brush');
}
const LOOK = { trees: ['preset', 'scale', 'vary', 'lean', 'twigs', 'snow', 'bark', 'leaves', 'leaf'], scatter: ['type', 'scale', 'snow', 'color'] };
const brushLook = b => {
 const d = KIND[b.kind].p,
  q = { ...Object.fromEntries(LOOK[b.kind].map(k => [k, b[k] ?? d[k]])) };
 if (b.kind === 'trees') q.preset = b.species;
 return q;
};
const brushFrom = o => {
 const p = o.userData.p,
  k = o.userData.kind,
  b = { ...structuredClone(B.paint.kind === k ? B.paint : BRUSHES.find(x => x.kind === k)), ...Object.fromEntries(LOOK[k].map(q => [q, p[q]])) };
 if (k === 'trees') {
  b.species = p.preset;
  delete b.preset;
 }
 return b;
};
function startBrush(tn) {
 const s = sel?.userData,
  t = tn === 'brush' && s?.p.pts && s.kind === B.paint.kind ? sel : null;
 begin(
  { type: tn === 'sculpt' ? 'sculpt' : 'paint', erase: tn === 'erase', target: t, dirty: new Set() },
  tn,
  {
   brush: 'Drag to paint · Alt-drag erases · [ ] brush size · Shift [ ] hardness',
   erase: 'Drag to erase painted trees and ground cover · Alt-drag paints · [ ] size',
   sculpt: 'Drag to sculpt the snow · hold to build up · Alt inverts · [ ] size'
  }[tn]
 );
 tools.add(brush);
}
const soon = () =>
 (tool.pt ??= setTimeout(() => {
  if (!tool) return;
  tool.pt = null;
  tool.dirty.forEach(build);
  tool.dirty.clear();
 }, 120)); // throttled rebuild while dragging
function brushAt(v) {
 const b = B.paint,
  erase = !!tool.erase !== !!tool.alt; // Alt flips paint <-> erase, as in Photoshop
 if (erase) {
  const what = tool.erase ? ER.what : b.kind === 'trees' ? 'Trees' : 'Cover';
  for (const o of objs.children) {
   const k = o.userData.kind,
    p = o.userData.p;
   if (!p.pts || !((k === 'trees' && what !== 'Cover') || (k === 'scatter' && what !== 'Trees'))) continue;
   const [cx, cz] = loc(o, v),
    R = b.size / o.scale.x,
    n = p.pts.length;
   p.pts = p.pts.filter(([x, z]) => Math.hypot(x - cx, z - cz) > R);
   if (p.pts.length !== n) {
    p.count = p.pts.length;
    tool.dirty.add(o);
   }
  }
  return soon();
 }
 let o = tool.target;
 if (!o?.parent) o = tool.target = addObj(b.kind, { pts: [], count: 0, ...brushLook(b) }, [v.x, 0, v.z]);
 const p = o.userData.p,
  [cx, cz] = loc(o, v),
  R = b.size / o.scale.x,
  sp = b.spacing / o.scale.x,
  h = b.hard / 100,
  rb = mul((p.pts.length * 977 + (cx * 31 + cz * 17) * 100) | 0);
 for (let i = 0; i < (b.flow ?? 14); i++) {
  const a = rb() * 6.283,
   d = R * Math.sqrt(rb());
  if (d > R * h && rb() > sstep(R, R * h, d)) continue; // soft edge: fewer dabs toward the rim
  const x = cx + Math.cos(a) * d,
   z = cz + Math.sin(a) * d;
  if (p.pts.every(([u, w]) => Math.hypot(u - x, w - z) >= sp)) p.pts.push([+x.toFixed(2), +z.toFixed(2)]);
 }
 p.count = p.pts.length;
 tool.dirty.add(o);
 soon();
}
function strokeEnd() {
 clearTimeout(tool.pt);
 tool.pt = null;
 tool.dirty.forEach(build);
 tool.dirty.clear();
 objs.children
  .filter(o => o.userData.p.pts && !o.userData.p.pts.length)
  .forEach(o => {
   if (tool.target === o) tool.target = null;
   del(o);
  });
 if (tool.target) select(tool.target);
 outline();
 commit();
}
// sculpt: raise / lower / smooth / flatten the grid offsets under the brush, applied every frame while held
function sculptStart(g) {
 tool.at = g;
 tool.flatY = Ht(g.x, g.z);
 tool.box = [g.x, g.x, g.z, g.z];
}
/* same result as computeVertexNormals() on the PlaneGeometry grid (quad a,b,d + b,c,d), but only for vertices i0..i1 x k0..k1: the full 90k-vertex pass cost ~20 ms per sculpt frame */
function gridNormals(g, i0, i1, k0, k1) {
 const P = g.attributes.position.array,
  Nr = g.attributes.normal,
  A = Nr.array;
 i0 = Math.max(0, i0);
 k0 = Math.max(0, k0);
 i1 = Math.min(N1 - 1, i1);
 k1 = Math.min(N1 - 1, k1);
 const add = (o, a, b, c) => {
  const bx = P[c * 3] - P[b * 3],
   by = P[c * 3 + 1] - P[b * 3 + 1],
   bz = P[c * 3 + 2] - P[b * 3 + 2],
   ax = P[a * 3] - P[b * 3],
   ay = P[a * 3 + 1] - P[b * 3 + 1],
   az = P[a * 3 + 2] - P[b * 3 + 2];
  A[o] += by * az - bz * ay;
  A[o + 1] += bz * ax - bx * az;
  A[o + 2] += bx * ay - by * ax;
 };
 for (let k = k0; k <= k1; k++)
  for (let i = i0; i <= i1; i++) {
   const o = (k * N1 + i) * 3,
    v = k * N1 + i;
   A[o] = A[o + 1] = A[o + 2] = 0;
   for (let cy = k - 1; cy <= k; cy++)
    for (let cx = i - 1; cx <= i; cx++) {
     if (cx < 0 || cy < 0 || cx >= N1 - 1 || cy >= N1 - 1) continue;
     const a = cy * N1 + cx,
      b = a + N1,
      c = b + 1,
      d = a + 1;
     if (v === a || v === b || v === d) add(o, a, b, d);
     if (v === b || v === c || v === d) add(o, b, c, d);
    }
   const l = Math.hypot(A[o], A[o + 1], A[o + 2]) || 1;
   A[o] /= l;
   A[o + 1] /= l;
   A[o + 2] /= l;
  }
 Nr.needsUpdate = true;
}
function sculptAt(dt) {
 const b = B.sculpt,
  v = tool.at,
  g = terrain.geometry,
  p = g.attributes.position,
  base = g.userData.base,
  R = b.size,
  h = b.hard / 100,
  st = b.strength / 100;
 const md = tool.alt ? ({ raise: 'lower', lower: 'raise' }[b.mode] ?? b.mode) : b.mode,
  bx = tool.box;
 bx[0] = Math.min(bx[0], v.x);
 bx[1] = Math.max(bx[1], v.x);
 bx[2] = Math.min(bx[2], v.z);
 bx[3] = Math.max(bx[3], v.z);
 const i0 = Math.max(1, Math.floor((v.x - R + 450) / 3)),
  i1 = Math.min(299, Math.ceil((v.x + R + 450) / 3)),
  k0 = Math.max(1, Math.floor((v.z - R + 450) / 3)),
  k1 = Math.min(299, Math.ceil((v.z + R + 450) / 3));
 for (let k = k0; k <= k1; k++)
  for (let i = i0; i <= i1; i++) {
   const x = -450 + i * 3,
    z = -450 + k * 3,
    d = Math.hypot(x - v.x, z - v.z);
   if (d > R) continue;
   const w = d < R * h ? 1 : sstep(R, R * h, d),
    a = k * N1 + i,
    cur = base[a * 3 + 1];
   if (md === 'raise' || md === 'lower') SC[a] += (md === 'raise' ? 1 : -1) * w * st * dt * 5;
   else {
    const tg = md === 'smooth' ? (base[(a - 1) * 3 + 1] + base[(a + 1) * 3 + 1] + base[(a - N1) * 3 + 1] + base[(a + N1) * 3 + 1]) / 4 : tool.flatY;
    SC[a] += (tg - cur) * w * Math.min(1, st * dt * 8);
   }
   const nh = H(x, z);
   base[a * 3 + 1] = nh;
   p.setY(a, nh);
  }
 p.needsUpdate = true;
 g.boundsTree = null;
 gridNormals(g, i0 - 1, i1 + 1, k0 - 1, k1 + 1);
 if (EV.on && performance.now() - evT > 150) {
  evT = performance.now();
  drawElev();
 }
}
function sculptEnd() {
 S.terrain.sculpt = scKey = scEnc();
 carve();
 const [x0, x1, z0, z1] = tool.box,
  m = B.sculpt.size + 60;
 objs.children.forEach(o => {
  if (o.position.x > x0 - m && o.position.x < x1 + m && o.position.z > z0 - m && o.position.z < z1 + m) {
   ground(o);
   build(o);
  }
 });
 dirty('scene');
 commit();
}
const ringAt = g =>
 setLine(
  brush,
  [...Array(65)].map((_, i) => {
   const a = (i / 64) * 6.283,
    R = curTool === 'erase' ? B.paint.size : br().size,
    x = g.x + Math.cos(a) * R,
    z = g.z + Math.sin(a) * R;
   return new V3(x, Ht(x, z) + 0.15, z);
  })
 );
// ---------- lake & ice brush ----------
// water mask + ice cover / snow masks on the 301×301 terrain grid (3 m cells), run-length + base64 in S.terrain.water / S.terrain.frozen.
// Every connected water patch gets an automatic level (lowest ground on the ring just outside it, -15 cm). Inside is carved to a basin
// (shelf, drop-off, depth from the patch's half width), the bank outside eases down toward the level within ~16 m, so a lake on a slope
// gets a cut bank instead of a pit or a wall. H() adds the per-vertex change D. Surfaces: a flat waterMat plane per lake, hidden by the
// banks; a thin alpha-hashed ice sheet (black / milky ice, cracks, drifted snow) wherever the ice mask lies on water (painted lakes or the round lake)
var LK = null;
const NN = N1 * N1,
 Q4 = [
  [0, 0],
  [3, 0],
  [0, 3],
  [3, 3]
 ],
 LKN = createNoise2D(mul(4243)),
 LKG = new THREE.Group(),
 LKI = new THREE.Group();
scene.add(LKG, LKI);
const lkEnc = u => {
 if (u.every(v => !v)) return '';
 const o = [];
 for (let i = 0; i < u.length;) {
  if (u[i]) {
   o.push(u[i++]);
   continue;
  }
  let n = 0;
  while (i < u.length && !u[i] && n < 255) (i++, n++);
  o.push(0, n);
 }
 let t = '';
 for (let i = 0; i < o.length; i += 8192) t += String.fromCharCode(...o.slice(i, i + 8192));
 return btoa(t);
};
const lkDec = (t, n) => {
 const u = new Uint8Array(n);
 if (!t) return u;
 const b = atob(t);
 for (let i = 0, j = 0; i < b.length && j < n; i++) {
  const v = b.charCodeAt(i);
  if (v) u[j++] = v;
  else j += b.charCodeAt(++i);
 }
 return u;
};
LK = {
 noise: null,
 off: false,
 kw: '',
 ki: '',
 W: new Uint8Array(NN),
 I: new Uint8Array(NN * 2),
 D: null,
 LV: new Float32Array(NN).fill(NaN),
 lab: new Int32Array(NN).fill(-1),
 circ: new Uint8Array(NN),
 wet: new Uint8Array(NN),
 lakes: []
};
function lkH(x, z, h) {
 if (!LK || LK.off) return h;
 if (LK.noise !== noise) lkPrep();
 const D = LK.D;
 if (!D) return h;
 const gx = (x + 450) / 3,
  gz = (z + 450) / 3,
  i = Math.floor(gx),
  k = Math.floor(gz);
 if (i < 0 || k < 0 || i >= 300 || k >= 300) return h;
 const fx = gx - i,
  fz = gz - k,
  a = k * N1 + i;
 return h + (D[a] * (1 - fx) + D[a + 1] * fx) * (1 - fz) + (D[a + N1] * (1 - fx) + D[a + N1 + 1] * fx) * fz;
}
// masks -> lakes (components, level, size), per-vertex height change D, water level LV, wet vertices (where ice may form)
function lkPrep() {
 const T = S.terrain;
 LK.noise = noise;
 if (T.water !== LK.kw) {
  LK.W = lkDec(T.water, NN);
  LK.kw = T.water;
 }
 if (T.frozen !== LK.ki) {
  LK.I = lkDec(T.frozen, NN * 2);
  LK.ki = T.frozen;
 }
 const W = LK.W,
  lab = new Int32Array(NN).fill(-1),
  olab = new Int32Array(NN).fill(-1),
  dI = new Float32Array(NN),
  dO = new Float32Array(NN),
  h0 = new Float32Array(NN).fill(NaN),
  LV = new Float32Array(NN).fill(NaN),
  circ = new Uint8Array(NN),
  lakes = [];
 const XZ = a => [-450 + (a % N1) * 3, -450 + ((a / N1) | 0) * 3],
  g0 = a => (h0[a] === h0[a] ? h0[a] : (h0[a] = H(...XZ(a))));
 LK.off = true;
 for (let s = 0; s < NN; s++)
  if (W[s] >= 128 && lab[s] < 0) {
   // 8-connected patches
   const id = lakes.length,
    q = [s],
    L = { n: 0, cx: 0, cz: 0, w: 0, ring: Infinity, cells: [], shore: [] };
   lab[s] = id;
   lakes.push(L);
   while (q.length) {
    const a = q.pop(),
     i = a % N1,
     k = (a / N1) | 0;
    L.n++;
    L.cx += i;
    L.cz += k;
    for (let dk = -1; dk <= 1; dk++)
     for (let di = -1; di <= 1; di++) {
      const ii = i + di,
       kk = k + dk,
       b = kk * N1 + ii;
      if (ii >= 0 && kk >= 0 && ii <= 300 && kk <= 300 && W[b] >= 128 && lab[b] < 0) {
       lab[b] = id;
       q.push(b);
      }
     }
   }
   L.cx = -450 + (L.cx / L.n) * 3;
   L.cz = -450 + (L.cz / L.n) * 3;
  }
 if (T.lake) {
  const R = T.lakeR * 1.4,
   i0 = Math.max(0, Math.floor((T.lakeX - R + 450) / 3)),
   i1 = Math.min(300, Math.ceil((T.lakeX + R + 450) / 3)),
   k0 = Math.max(0, Math.floor((T.lakeZ - R + 450) / 3)),
   k1 = Math.min(300, Math.ceil((T.lakeZ + R + 450) / 3));
  for (let k = k0; k <= k1; k++)
   for (let i = i0; i <= i1; i++) {
    const a = k * N1 + i,
     [x, z] = XZ(a);
    if (Math.hypot(x - T.lakeX, z - T.lakeZ) < R && g0(a) < -0.8) circ[a] = 1;
   }
 }
 if (lakes.length) {
  // chamfer distances (m): dI inside to the nearest dry vertex, dO outside to the nearest water vertex (+ which lake)
  const cham = (d, L) => {
   for (const s of [1, -1])
    for (let k = s > 0 ? 0 : 300; k >= 0 && k <= 300; k += s)
     for (let i = s > 0 ? 0 : 300; i >= 0 && i <= 300; i += s) {
      const a = k * N1 + i;
      for (const [di, dk, w] of [
       [-1, 0, 3],
       [-1, -1, 4.243],
       [0, -1, 3],
       [1, -1, 4.243]
      ]) {
       const ii = i + di * s,
        kk = k + dk * s;
       if (ii < 0 || ii > 300 || kk < 0 || kk > 300) continue;
       const b = kk * N1 + ii,
        v = d[b] + w;
       if (v < d[a]) {
        d[a] = v;
        if (L) L[a] = L[b];
       }
      }
     }
  };
  for (let a = 0; a < NN; a++) {
   const in_ = W[a] >= 128;
   dI[a] = in_ ? 1e9 : 0;
   dO[a] = in_ ? 0 : 1e9;
   olab[a] = lab[a];
  }
  cham(dI);
  cham(dO, olab);
  for (let a = 0; a < NN; a++)
   if (W[a] >= 128) lakes[lab[a]].w = Math.max(lakes[lab[a]].w, dI[a]);
   else if (dO[a] <= 4.5) {
    const L = lakes[olab[a]];
    L.ring = Math.min(L.ring, circ[a] ? Math.max(g0(a), -0.65) : g0(a));
   } // the round lake's water counts as ground at its level, so a lake dug beside it joins it
  for (const L of lakes) {
   L.y = L.ring - 0.15;
   L.dm = Math.min(4, 0.4 + L.w * 0.12 + Math.sqrt((L.n * 9) / Math.PI) * 0.015);
   L.sh = Math.min(1.5 + L.w * 0.08, L.w * 0.35);
   L.dw = Math.max(2.5, L.w * 0.5);
  }
  // signed shore distance s (m, + = water), box-blurred twice so the waterline follows a smooth curve through the cells instead of the mask's 3 m steps, plus noise
  const sd = new Float32Array(NN),
   tp = new Float32Array(NN),
   D = new Float32Array(NN),
   wv = new Int32Array(NN).fill(-1),
   nz = (x, z) => 0.7 * noise(x / 9 + 71, z / 9 - 33) + 0.25 * noise(x / 3.3 - 17, z / 3.3 + 9);
  for (let a = 0; a < NN; a++) sd[a] = W[a] >= 128 ? dI[a] - 1.5 : 1.5 - Math.min(dO[a], 40);
  for (let p = 0; p < 2; p++) {
   tp.set(sd);
   for (let k = 1; k < 300; k++)
    for (let i = 1; i < 300; i++) {
     const a = k * N1 + i;
     if (dO[a] > 30) continue;
     let s = 0;
     for (let o = -N1; o <= N1; o += N1) s += tp[a + o - 1] + tp[a + o] + tp[a + o + 1];
     sd[a] = s / 9;
    }
  }
  for (let a = 0; a < NN; a++) {
   const id = W[a] >= 128 ? lab[a] : dO[a] < 24 ? olab[a] : -1;
   if (id < 0) continue;
   const L = lakes[id],
    [x, z] = XZ(a),
    h = g0(a),
    y = L.y,
    s = sd[a] + nz(x, z);
   let nh;
   if (s > 0) {
    nh = Math.min(h, y - 0.45 * (1 - Math.exp(-s / 0.9)) - (L.dm - 0.45) * sstep(L.sh, L.sh + L.dw, s) + 0.12 * noise(x / 6 + 5, z / 6) * sstep(1, 4, s));
    LV[a] = y;
    wv[a] = id;
   } // shelf, then drop-off
   else {
    const k = 0.3 + 0.14 * noise(x / 23 + 3, z / 23 - 8);
    nh = h + (Math.min(h, y + 0.02 - s * k) - h) * sstep(16, 6, -s);
   } // bank eased toward the level (rounded: linear rise, blended back to the ground)
   D[a] = nh - h;
  }
  for (let k = 0; k < 300; k++)
   for (let i = 0; i < 300; i++) {
    const a = k * N1 + i,
     q = [a, a + 1, a + N1, a + N1 + 1],
     c = q.find(c => wv[c] >= 0);
    if (c === undefined) continue;
    const L = lakes[wv[c]];
    L.cells.push(a);
    for (const e of q) if (wv[e] < 0) D[e] = Math.max(g0(e) + D[e], L.y + 0.04) - g0(e);
   } // dry corners of a water cell stay above the water: the plane's edge is always hidden
  for (let a = 0; a < NN; a++)
   if (wv[a] < 0 && h0[a] === h0[a]) {
    const i = a % N1,
     k = (a / N1) | 0,
     ha = h0[a] + D[a];
    for (const [di, dk] of [
     [1, 0],
     [-1, 0],
     [0, 1],
     [0, -1]
    ]) {
     const b = (k + dk) * N1 + i + di;
     if (wv[b] < 0) continue;
     const L = lakes[wv[b]],
      t = (ha - L.y) / (ha - h0[b] - D[b]),
      [x, z] = XZ(a);
     L.shore.push([x + di * 3 * t, z + dk * 3 * t, di, dk]);
     break;
    }
   } // waterline points
  LK.D = D;
  LK.wv = wv;
 } else LK.D = null;
 const wet = new Uint8Array(NN);
 for (let a = 0; a < NN; a++)
  if (W[a] >= 128 || circ[a]) {
   const i = a % N1,
    k = (a / N1) | 0;
   for (let dk = -1; dk <= 1; dk++)
    for (let di = -1; di <= 1; di++) {
     const ii = i + di,
      kk = k + dk;
     if (ii >= 0 && kk >= 0 && ii <= 300 && kk <= 300) wet[kk * N1 + ii] = 1;
    }
  }
 Object.assign(LK, { off: false, lab, olab, LV, circ, wet, lakes });
 if (!LK.q) {
  LK.q = 1;
  queueMicrotask(() => {
   LK.q = 0;
   lkBuild();
  });
 } // after buildTerrain has the new grid
}
const lkDrop = G =>
 G.children.slice().forEach(c => {
  G.remove(c);
  c.traverse(m => {
   if (!m.isMesh) return;
   m.geometry.dispose();
   if (m.material === waterMat) return;
   for (const t of ['map', 'roughnessMap', 'normalMap']) m.material[t]?.userData.lk && m.material[t].dispose();
   m.material.dispose();
  });
 });
const lkQuads = (cells, y, uv) => {
 const P = [],
  N = [],
  U = [],
  I = [];
 for (const a of cells) {
  const x = -450 + (a % N1) * 3,
   z = -450 + ((a / N1) | 0) * 3,
   b = P.length / 3;
  for (const [dx, dz] of Q4) {
   P.push(x + dx, y(a), z + dz);
   N.push(0, 1, 0);
   U.push(...uv(x + dx, z + dz, a));
  }
  I.push(b, b + 2, b + 1, b + 1, b + 2, b + 3);
 }
 const g = new THREE.BufferGeometry();
 g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
 g.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3));
 g.setAttribute('uv', new THREE.Float32BufferAttribute(U, 2));
 g.setIndex(I);
 return g;
};
// terrain under painted water: silt bed colour + bed material (no snow glints); flat water planes; shore reeds and rocks; ice
function lkBuild() {
 const g = terrain.geometry,
  b = g.userData.base,
  LV = LK.LV,
  T = S.terrain;
 if (!b || !g.groups.length) return;
 const col = g.attributes.color.array;
 for (let a = 0; a < NN; a++)
  if (LV[a] === LV[a]) {
   const w = sstep(LV[a] + 0.02, LV[a] - 0.3, b[a * 3 + 1]);
   [0.08, 0.072, 0.06].forEach((s, c) => (col[a * 3 + c] += (s - col[a * 3 + c]) * w));
  }
 g.attributes.color.needsUpdate = true;
 const ix = g.index.array,
  A = [],
  Bd = [],
  wt = q => b[q * 3 + 1] < LV[q] - 0.03; // same split as buildTerrain (fully drowned below -.8) + fully under a painted lake
 for (let t = 0; t < ix.length; t += 3) {
  const p = ix[t],
   q = ix[t + 1],
   r = ix[t + 2];
  (Math.max(b[p * 3 + 1], b[q * 3 + 1], b[r * 3 + 1]) < -0.8 || (wt(p) && wt(q) && wt(r)) ? Bd : A).push(p, q, r);
 }
 g.setIndex(A.concat(Bd));
 g.clearGroups();
 g.addGroup(0, A.length, 0);
 g.addGroup(A.length, Bd.length, 1);
 g.boundsTree = null;
 lkDrop(LKG);
 const L = LK.lakes;
 if (L.length) {
  const rc = T.lakeR * 1.22,
   mg = l => T.lake && Math.abs(l.y + 0.8) < 0.02,
   own = new Int32Array(NN);
  L.forEach((l, id) => l.cells.forEach(a => (own[a] = id)));
  const cells = L.flatMap(l =>
   l.cells.filter(a => {
    if (!mg(l)) return true;
    const x = -450 + (a % N1) * 3,
     z = -450 + ((a / N1) | 0) * 3;
    return !Q4.every(([dx, dz]) => Math.hypot(x + dx - T.lakeX, z + dz - T.lakeZ) < rc - 1);
   })
  ); // joined to the round lake: its disc already covers the overlap
  const w = new THREE.Mesh(
   lkQuads(
    cells,
    a => L[own[a]].y,
    (x, z, a) => {
     const l = L[own[a]],
      m = mg(l),
      cx = m ? T.lakeX : l.cx,
      cz = m ? T.lakeZ : l.cz,
      r = m ? rc : 51.24;
     return [0.5 + (x - cx) / (2 * r), 0.5 - (z - cz) / (2 * r)];
    }
   ),
   waterMat
  ); // the round lake's uv scale: same ripple size
  w.receiveShadow = true;
  if (cells.length) LKG.add(w);
  const r = mul(T.seed * 31 + L.length),
   rp = [],
   rk = [];
  for (const l of L) {
   const sh = l.shore;
   if (sh.length < 4) continue;
   for (let c = 0, n = Math.max(1, (sh.length / 7) | 0); c < n; c++) {
    const [x, z, nx, nz] = sh[(r() * sh.length) | 0],
     m = r() < 0.3 ? 1 : (3 + r() ** 2 * 18) | 0,
     hs = 0.7 + r() * 0.5;
    for (let q = 0; q < m; q++) {
     const o = r() * 1.6 - 0.4;
     rp.push([x + nx * o + (r() - 0.5) * 2.4 * Math.abs(nz), z + nz * o + (r() - 0.5) * 2.4 * Math.abs(nx), hs * (0.8 + r() * 0.4)]);
    }
   } // reed beds at the waterline
   for (let c = 0, n = Math.max(1, (sh.length / 12) | 0); c < n; c++) {
    const [x, z, nx, nz] = sh[(r() * sh.length) | 0];
    for (let q = 0, m = (1 + r() * 3) | 0; q < m; q++)
     rk.push([x - nx * r() * 0.8 + (r() - 0.5) * 1.5, z - nz * r() * 0.8 + (r() - 0.5) * 1.5, 0.3 + r() ** 2 * 1.1]);
   } // rocks half in the bank
  }
  if (rp.length) scatterInto(LKG, 'reeds', '#c9a46a', 0, T.seed + 21, rp);
  if (rk.length) scatterInto(LKG, 'rocks', '#7d776e', 0.5, T.seed + 23, rk);
 }
 lkIce();
}
// ice sheets: one per water body (painted lake or the round lake), on the grid cells under the ice mask; ragged noisy edge, floes where cover < 100 %
function lkIce() {
 lkDrop(LKI);
 const T = S.terrain,
  I = LK.I,
  lab = LK.lab,
  circ = LK.circ,
  bodies = new Map();
 if (I.some(v => v))
  for (let k = 0; k < 300; k++)
   for (let i = 0; i < 300; i++) {
    const a = k * N1 + i,
     q = [a, a + 1, a + N1, a + N1 + 1];
    if (!q.some(c => I[c])) continue;
    let o = -1;
    for (const c of q)
     if (lab[c] >= 0) {
      o = lab[c];
      break;
     }
    if (o < 0) {
     if (!T.lake || !q.some(c => circ[c])) continue;
     o = -2;
    }
    let B = bodies.get(o);
    if (!B) bodies.set(o, (B = { cells: [], i0: i, i1: i, k0: k, k1: k }));
    B.cells.push(a);
    B.i0 = Math.min(B.i0, i);
    B.i1 = Math.max(B.i1, i);
    B.k0 = Math.min(B.k0, k);
    B.k1 = Math.max(B.k1, k);
   }
 for (const [o, B] of bodies) lkSheet(o < 0 ? -0.765 : LK.lakes[o].y + 0.03, B);
 dirty('scene');
 warmBVH();
}
function lkSheet(y, B) {
 const I = LK.I,
  n2 = LKN,
  x0 = -450 + B.i0 * 3,
  z0 = -450 + B.k0 * 3,
  w = (B.i1 - B.i0 + 1) * 3,
  d = (B.k1 - B.k0 + 1) * 3,
  pm = Math.min(5, 1024 / Math.max(w, d)),
  NW = Math.ceil(w * pm),
  NH = Math.ceil(d * pm),
  r = mul(B.cells[0] * 13 + 7);
 const at = (x, z, o) => {
  const gx = (x + 450) / 3,
   gz = (z + 450) / 3,
   i = Math.min(299, Math.floor(gx)),
   k = Math.min(299, Math.floor(gz)),
   fx = gx - i,
   fz = gz - k,
   a = k * N1 + i + o;
  return ((I[a] * (1 - fx) + I[a + 1] * fx) * (1 - fz) + (I[a + N1] * (1 - fx) + I[a + N1 + 1] * fx) * fz) / 255;
 };
 const cv = () => Object.assign(document.createElement('canvas'), { width: NW, height: NH }),
  KC = cv(),
  kx = KC.getContext('2d'),
  cp = (x, z) => [(x - x0) * pm, (z - z0) * pm];
 kx.fillRect(0, 0, NW, NH);
 kx.globalCompositeOperation = 'lighter';
 kx.lineCap = 'round';
 const seg = (x, z, x1, z1, wd, R0, G0) => {
  const px = wd * pm,
   k = Math.min(1, px / 0.8);
  kx.lineWidth = Math.max(0.8, px);
  kx.strokeStyle = `rgb(${(R0 * k) | 0},${(G0 * k) | 0},0)`;
  kx.beginPath();
  kx.moveTo(...cp(x, z));
  kx.lineTo(...cp(x1, z1));
  kx.stroke();
 };
 const pick = () => {
  const a = B.cells[(r() * B.cells.length) | 0];
  return [-450 + (a % N1) * 3 + r() * 3, -450 + ((a / N1) | 0) * 3 + r() * 3];
 };
 // cracks as on the round lake: long jagged near-straight runs of short jittered steps, width / depth wander and taper, fracture planes feather off; they stop at the ice edge
 for (let c = 0, n = Math.min(40, (2 + B.cells.length / 25) | 0); c < n; c++) {
  let [x, z] = pick(),
   h = r() * 6.283;
  const L = 4 + r() * Math.min(60, Math.sqrt(B.cells.length) * 2.5),
   wd = 0.03 + r() * 0.07,
   o = r() * 99;
  for (let s = 0; s < L && at(x, z, 0) > 0.3;) {
   const l = 0.2 + r() * 0.5,
    j = (r() - 0.5) * 0.6,
    x1 = x + Math.cos(h + j) * l,
    z1 = z + Math.sin(h + j) * l,
    tp = sstep(0, 0.06, s / L) * sstep(1, 0.7, s / L);
   seg(x, z, x1, z1, wd * tp * (0.3 + 0.7 * sstep(-0.6, 0.6, n2(o, s * 0.2))), 255 * tp * (0.5 + 0.5 * sstep(-0.5, 0.5, n2(o + 40, s * 0.12))), 0);
   if (r() < 0.06) {
    const b2 = h + (r() < 0.5 ? 1 : -1) * (1.2 + r() * 0.6),
     m = 0.2 + r() * 0.6;
    seg(x1, z1, x1 + Math.cos(b2) * m, z1 + Math.sin(b2) * m, 0.12 + r() * 0.2, 0, 40 + r() * 60);
   }
   x = x1;
   z = z1;
   s += l;
   h += (r() - 0.5) * 0.05;
  }
 }
 for (let c = 0, n = (B.cells.length / 3) | 0; c < n; c++) {
  const [x, z] = pick(),
   b2 = r() * 6.283,
   m = 0.3 + r() * 1.2;
  seg(x, z, x + Math.cos(b2) * m, z + Math.sin(b2) * m, 0.1 + r() * 0.35, 0, 25 + r() * 50);
 } // loose fracture planes
 const kd = kx.getImageData(0, 0, NW, NH).data,
  C = [cv(), cv()],
  [ci, cr] = C.map(c => c.getContext('2d').createImageData(NW, NH)),
  cw = Math.cos(0.52),
  sw = Math.sin(0.52),
  L = (c, t, f) => c.map((x, m) => x + (t[m] - x) * f);
 for (let j = 0; j < NH; j++)
  for (let i = 0; i < NW; i++) {
   const x = x0 + (i + 0.5) / pm,
    z = z0 + (j + 0.5) / pm,
    cov = at(x, z, 0),
    o = (j * NW + i) * 4;
   if (cov <= 0) continue;
   const e = cov - 0.5 + 0.25 * n2(x / 2.6 + 13, z / 2.6) + 0.1 * n2(x / 0.8, z / 0.8 - 5);
   if (e < -0.02) continue; // full cover: a solid sheet; partial: floes; the brush falloff: a ragged edge
   const al = sstep(-0.015, 0.015, e),
    rim = 1 - sstep(0, 0.05, e),
    sv = at(x, z, NN);
   const wh = sstep(0.15, 0.65, n2(x / 12 + 3, z / 12) * 0.7 + n2(x / 4, z / 4 - 8) * 0.3),
    dk = kd[o] / 255,
    fp = kd[o + 1] / 255,
    bb = sstep(0.72, 0.9, n2(x * 3, z * 3)) * sstep(0.2, 0.6, n2(x / 12 + 20, z / 12)) * 0.35,
    fr = sstep(0.15, 0.7, n2(x / 4.5 + 31, z / 4.5 - 17) * 0.75 + n2(x / 1.4 - 5, z / 1.4) * 0.25);
   let c = L(
     L(
      L(L([46 + 72 * wh, 52 + 74 * wh, 56 + 76 * wh], [96, 102, 108], fr * 0.3), [150, 158, 166], Math.max(fp * 0.55, bb) * (1 - wh)),
      [14, 17, 19],
      dk * (0.75 + 0.25 * wh)
     ),
     [88, 94, 98],
     rim * 0.6
    ),
    ro = 0.11 + 0.03 * n2(x * 1.5, z * 1.5) + 0.25 * wh + 0.35 * fr * (0.4 + 0.6 * wh) + 0.15 * dk;
   ro += (0.4 - ro) * rim;
   // snow from the brush's Snow on ice: wind-stretched (3:1, .52 rad like the terrain drifts) domain-warped fields, soft edges thinning to a streaky dusting
   const ru = x * cw + z * sw,
    rv = z * cw - x * sw,
    pu = ru + n2(x / 14 + 11, z / 14 - 7) * 2,
    pv = rv + n2(x / 14 - 31, z / 14 + 5) * 2,
    tt = 0.9 - 1.25 * sv;
   const dr = n2(pu / 14, pv / 4.6) * 0.45 + n2(pu / 5 + 7, pv / 1.7) * 0.28 + n2(x / 25 + 60, z / 25) * 0.35 + n2(pu / 1.9 - 3, pv / 0.6) * 0.1,
    sk = sstep(-0.3, 0.7, n2(pu / 1.4 + 17, pv / 0.33)),
    g = n2(pu, pv / 0.4) * 6;
   const sn = Math.max(sstep(tt, tt + 0.2, dr) * (0.8 + 0.2 * sk), sstep(tt - 0.22, tt + 0.02, dr) * (0.08 + 0.3 * sk) * sstep(0, 0.15, sv));
   c = L(L(c, [240, 243, 247], dk * sstep(0.05, 0.3, sn) * (1 - sstep(0.6, 0.9, sn)) * 0.8), [236 + g, 239 + g, 244 + g], sn);
   ro += (0.85 - ro) * sn;
   ci.data.set([...c, 255 * al], o);
   cr.data.set([0, ro * 255, 0, 255], o);
  }
 C.forEach((c, m) => c.getContext('2d').putImageData([ci, cr][m], 0, 0));
 const [tx, rx] = C.map(c => new THREE.CanvasTexture(c)),
  nm = iceN().clone();
 tx.colorSpace = THREE.SRGBColorSpace;
 tx.anisotropy = rx.anisotropy = 8;
 nm.repeat.set(w / 1.5, d / 1.5);
 nm.needsUpdate = true;
 [tx, rx, nm].forEach(t => (t.userData = { lk: 1 }));
 const m = new THREE.Mesh(
  lkQuads(
   B.cells,
   () => y,
   (x, z) => [((x - x0) * pm) / NW, 1 - ((z - z0) * pm) / NH]
  ),
  new THREE.MeshPhysicalMaterial({
   map: tx,
   roughnessMap: rx,
   roughness: 1,
   ior: 1.31,
   normalMap: nm,
   normalScale: new THREE.Vector2(0.6, 0.6),
   alphaHash: true,
   transparent: true,
   polygonOffset: true,
   polygonOffsetFactor: -3
  })
 );
 m.receiveShadow = true;
 LKI.add(m);
}
// after a water stroke: patch the grid like sculptEnd instead of a full buildTerrain (no rebuild of every layer)
function lkRefresh() {
 const g = terrain.geometry,
  b = g.userData.base,
  oD = LK.D,
  oLV = LK.LV;
 if (!b) return buildTerrain();
 lkPrep();
 const D = LK.D,
  LV = LK.LV,
  col = g.attributes.color,
  ch = [],
  bx = [1e9, -1e9, 1e9, -1e9];
 for (let a = 0; a < NN; a++) {
  const d = (D?.[a] ?? 0) - (oD?.[a] ?? 0);
  if (!d && LV[a] !== LV[a] && oLV[a] !== oLV[a]) continue;
  b[a * 3 + 1] += d;
  ch.push(a);
 }
 for (const a of ch) {
  const x = -450 + (a % N1) * 3,
   z = -450 + ((a / N1) | 0) * 3;
  col.setXYZ(a, ...tCol(x, z));
  bx[0] = Math.min(bx[0], x);
  bx[1] = Math.max(bx[1], x);
  bx[2] = Math.min(bx[2], z);
  bx[3] = Math.max(bx[3], z);
 }
 carve();
 objs.children.forEach(o => {
  if (o.position.x > bx[0] - 30 && o.position.x < bx[1] + 30 && o.position.z > bx[2] - 30 && o.position.z < bx[3] + 30) {
   ground(o);
   build(o);
  }
 });
 dirty('scene');
}
// editor preview: blue = water mask, pale = ice, drawn over the terrain while the tool is active
const lkC = Object.assign(document.createElement('canvas'), { width: N1, height: N1 }),
 lkTex = new THREE.CanvasTexture(lkC);
lkTex.colorSpace = THREE.SRGBColorSpace;
const lkTint = new THREE.Mesh(
 terrain.geometry,
 new THREE.MeshBasicMaterial({
  map: lkTex,
  transparent: true,
  depthWrite: false,
  polygonOffset: true,
  polygonOffsetFactor: -4,
  polygonOffsetUnits: -4,
  fog: false
 })
);
Object.defineProperty(lkTint, 'visible', { get: () => tool?.type === 'lake' && mode === 'edit' && !live(), set() {} });
Object.defineProperty(lkTint, 'geometry', { get: () => terrain.geometry, set() {} });
lkTint.raycast = () => {};
lkTint.renderOrder = 2;
scene.add(lkTint);
function lkTintDraw() {
 const x = lkC.getContext('2d'),
  im = (LK.img ??= x.createImageData(N1, N1)),
  d = im.data,
  W = LK.W,
  I = LK.I;
 for (let a = 0; a < NN; a++) {
  const w = W[a] / 255,
   c = I[a] / 255,
   o = a * 4;
  d[o] = 40 + 200 * c;
  d[o + 1] = 125 + 115 * c;
  d[o + 2] = 240;
  d[o + 3] = Math.max(w * 130, c * 170);
 }
 x.putImageData(im, 0, 0);
 lkTex.needsUpdate = true;
 wake = performance.now();
}
const lkHint = () =>
 ({
  water: 'Drag to dig a pond or lake: water level and banks follow the ground · Alt-drag erases · [ ] size · Shift [ ] hardness · Frozen paints it iced',
  ice: 'Drag over water to freeze it · Ice 0% opens holes · Alt-drag thaws · dry land stays dry · [ ] size · Shift [ ] hardness',
  erase: 'Drag to remove water and its ice · Alt-drag paints water · [ ] size · Shift [ ] hardness'
 })[B.lake.mode];
function startLake() {
 begin({ type: 'lake' }, 'lake', lkHint());
 tools.add(brush);
 if (LK.noise !== noise) lkPrep();
 lkTintDraw();
}
function lakeAt(v) {
 const b = B.lake,
  md = tool.alt ? { water: 'erase', erase: 'water', ice: 'thaw' }[b.mode] : b.mode,
  R = Math.max(md === 'water' ? 4 : 1.5, b.size),
  h = b.hard / 100,
  W = LK.W,
  I = LK.I;
 let any = 0,
  wh = 0; // min 4 m radius: no water thinner than a pond
 const i0 = Math.max(1, Math.floor((v.x - R + 450) / 3)),
  i1 = Math.min(299, Math.ceil((v.x + R + 450) / 3)),
  k0 = Math.max(1, Math.floor((v.z - R + 450) / 3)),
  k1 = Math.min(299, Math.ceil((v.z + R + 450) / 3));
 for (let k = k0; k <= k1; k++)
  for (let i = i0; i <= i1; i++) {
   const dd = Math.hypot(-450 + i * 3 - v.x, -450 + k * 3 - v.z);
   if (dd > R) continue;
   const w = dd < R * h ? 1 : sstep(R, R * h, dd),
    a = k * N1 + i;
   any++;
   if (md === 'water') {
    W[a] = Math.max(W[a], Math.round(w * 255));
    if (b.frozen) {
     I[a] = Math.max(I[a], Math.round(b.ice * 2.55 * w));
     I[NN + a] += Math.round((b.snow * 2.55 - I[NN + a]) * w);
    }
    tool.wd = 1;
   } else if (md === 'erase') {
    W[a] = Math.min(W[a], Math.round((1 - w) * 255));
    I[a] = Math.min(I[a], Math.round((1 - w) * 255));
    tool.wd = 1;
   } else if (W[a] >= 128 || LK.wet[a]) {
    wh++;
    I[a] += Math.round(((md === 'thaw' ? 0 : b.ice * 2.55) - I[a]) * w);
    if (md === 'ice') I[NN + a] += Math.round((b.snow * 2.55 - I[NN + a]) * w);
    tool.id = 1;
   }
  }
 if (md === 'ice' || md === 'thaw') hint(any && !wh ? 'Ice only forms on water: this is dry land. Paint water first (Mode: water), then freeze it' : lkHint());
 lkTintDraw();
}
function lakeEnd() {
 const T = S.terrain;
 if (tool.wd) {
  T.water = LK.kw = lkEnc(LK.W);
  T.frozen = LK.ki = lkEnc(LK.I);
  lkRefresh();
 } else if (tool.id) {
  T.frozen = LK.ki = lkEnc(LK.I);
  lkIce();
 }
 tool.wd = tool.id = 0;
 commit();
}
function lkClear() {
 if (!S.terrain.water && !S.terrain.frozen) return hint('No painted lakes or ice to clear');
 LK.W.fill(0);
 LK.I.fill(0);
 S.terrain.water = S.terrain.frozen = LK.kw = LK.ki = '';
 lkRefresh();
 commit();
 if (tool?.type === 'lake') lkTintDraw();
 hint('Cleared all painted lakes and ice · Ctrl Z brings them back');
}
function lakeGui(tip, b) {
 tip.add(b, 'mode', ['water', 'ice', 'erase']).name('Mode');
 tip.add(b, 'frozen').name('Freeze new water');
 tip.add(b, 'ice', 0, 100, 1).name('Ice %');
 tip.add(b, 'snow', 0, 100, 1).name('Snow on ice %');
}
function lakeOpts(add, b) {
 const re = () => {
   optsUI();
   bsGui?.controllersRecursive().forEach(c => c.updateDisplay());
   renderGrid();
   if (tool?.type === 'lake') hint(lkHint());
  },
  ch = mk('button', { className: 'chip', title: 'Brush presets panel' }, [thumb(b, 48), b.name]);
 ch.onclick = () => $('pBrush').classList.remove('closed');
 add(
  ch,
  num('Size', b, 'size', 1, 80, 0.5, 'm', () => bsGui?.controllersRecursive().forEach(c => c.updateDisplay())),
  num('Hardness', b, 'hard', 0, 100, 1, '%', re),
  choose('Mode', b, 'mode', ['water', 'ice', 'erase'], re)
 );
 if (b.mode === 'water')
  add(
   btn(
    'Frozen',
    () => {
     b.frozen = !b.frozen;
     re();
    },
    b.frozen,
    'Freeze the new water as you paint it'
   )
  );
 if (b.mode === 'ice' || (b.mode === 'water' && b.frozen)) add(num('Ice', b, 'ice', 0, 100, 1, '%', re), num('Snow on ice', b, 'snow', 0, 100, 1, '%', re));
 add(btn('Clear all lakes', lkClear, 0, 'Remove every painted lake and the ice on them (Ctrl Z undoes)'));
}
function lakeThumb(c, x, b, px) {
 const m = px / 2,
  h = (b.hard ?? 50) / 100,
  ic = b.mode === 'ice' || b.frozen,
  k = b.mode === 'erase' ? '232,232,232' : ic ? (b.ice < 50 ? '96,160,214' : '212,230,242') : '84,150,210',
  g = x.createRadialGradient(m, m, 0, m, m, m * 0.9);
 g.addColorStop(0, `rgba(${k},1)`);
 g.addColorStop(Math.max(0.01, h * 0.98), `rgba(${k},1)`);
 g.addColorStop(1, `rgba(${k},0)`);
 x.fillStyle = g;
 x.fillRect(0, 0, px, px);
 x.strokeStyle = 'rgba(20,30,40,.75)';
 x.lineWidth = Math.max(1, px * 0.03);
 x.lineCap = 'round';
 x.beginPath();
 if (b.mode === 'erase') {
  x.moveTo(m * 0.62, m * 0.62);
  x.lineTo(m * 1.38, m * 1.38);
  x.moveTo(m * 1.38, m * 0.62);
  x.lineTo(m * 0.62, m * 1.38);
 } else if (ic && b.ice >= 50) {
  x.moveTo(m * 0.45, m * 0.85);
  x.lineTo(m * 0.9, m);
  x.lineTo(m * 1.1, m * 0.7);
  x.lineTo(m * 1.55, m * 1.1);
  x.moveTo(m * 0.9, m);
  x.lineTo(m * 0.85, m * 1.45);
  if (b.snow > 50) {
   x.stroke();
   x.fillStyle = '#fafcff';
   x.beginPath();
   x.ellipse(m * 1.1, m * 1.25, m * 0.35, m * 0.14, -0.3, 0, 7);
   x.fill();
   return c;
  }
 } else
  for (const y of [0.85, 1.15]) {
   x.moveTo(m * 0.5, m * y);
   x.quadraticCurveTo(m * 0.75, m * (y - 0.12), m, m * y);
   x.quadraticCurveTo(m * 1.25, m * (y + 0.12), m * 1.5, m * y);
  }
 x.stroke();
 return c;
}
// ---------- toolbar, options bar, brushes panel ----------
const mk = (tag, props = {}, kids = []) => {
 const e = Object.assign(document.createElement(tag), props);
 e.append(...kids);
 return e;
};
// Photoshop scrubby field: drag the label sideways or type a value
function num(label, o, k, min, max, step, unit = '', cb) {
 const i = mk('input', { type: 'number', min, max, step, value: o[k] }),
  l = mk('label', { className: 'sc', textContent: label, title: 'Drag sideways to change · Shift = 10× faster' });
 const set = v => {
  v = Math.min(max, Math.max(min, Math.round(v / step) * step));
  o[k] = +v.toFixed(4);
  i.value = +v.toFixed(3);
  cb?.(o[k]);
 };
 i.onchange = () => (isFinite(parseFloat(i.value)) ? set(+i.value) : (i.value = o[k]));
 i.onkeydown = e => {
  if (e.key === 'Enter') {
   i.onchange();
   i.blur();
  } else if (e.key === 'Escape') {
   i.value = +(+o[k]).toFixed(3);
   i.blur();
  }
 };
 l.onpointerdown = e => {
  l.setPointerCapture(e.pointerId);
  let x = e.clientX,
   v = +o[k];
  l.onpointermove = m => {
   v += ((m.clientX - x) / 3) * step * (m.shiftKey ? 10 : 1);
   x = m.clientX;
   set(v);
  };
  l.onpointerup = l.onpointercancel = () => (l.onpointermove = null);
 }; // Shift = 10x
 return mk('span', { className: 'f' }, [l, i, unit ? mk('em', { textContent: unit }) : '']);
}
function choose(label, o, k, opts, cb) {
 const sl = mk('select');
 opts.forEach(v => sl.append(mk('option', { value: v, textContent: v })));
 sl.value = o[k];
 sl.onchange = () => {
  o[k] = sl.value;
  cb?.(o[k]);
 };
 return mk('span', { className: 'f' }, [label ? mk('label', { textContent: label }) : '', sl]);
}
const btn = (t, fn, on, title = '') => {
 const b = mk('button', { textContent: t, title, onclick: fn });
 b.classList.toggle('on', !!on);
 return b;
};
const grp = (...b) => mk('span', { className: 'grp' }, b),
 dim = t => mk('span', { className: 'd', textContent: t });
// prop palette icons: line drawings in a 100x100 box, ground at y 82
const el = (x, y, a, b) => `M${x - a} ${y}a${a} ${b} 0 1 0 ${2 * a} 0a${a} ${b} 0 1 0 ${-2 * a} 0`,
 PICON = {
  'fallen log': 'M8 82H92M14 70Q50 60 86 66M14 80Q50 74 86 78M86 66l-4 5 5 3-1 4' + el(14, 75, 4, 5) + 'M40 63l-6-10M62 62l4-9',
  'tree stump': 'M8 82H92M34 80V50M66 80V48M34 80Q26 82 18 84M66 80Q74 82 84 84' + el(50, 49, 16, 5) + el(50, 49, 7, 2),
  woodpile:
   'M8 82H92' +
   [0, 1, 2]
    .map(r =>
     [0, 1, 2, 3, 4]
      .slice(0, 5 - r)
      .map(i => el(22 + i * 14 + r * 7, 74 - r * 12, 6, 6))
      .join('')
    )
    .join(''),
  bench: 'M8 82H92M18 58H82M18 52H82M24 58V80M76 58V80M24 46V30M76 46V30M20 36H80M20 44H80',
  'split-rail fence': 'M8 82H92M22 82V34M78 82V34M10 48Q50 45 90 48M10 66Q50 63 90 66',
  'wire fence': 'M8 82H92M16 82V36M50 82V34M84 82V36M16 44Q33 47 50 42Q67 47 84 44M16 58Q33 61 50 56Q67 61 84 58M16 72Q33 74 50 70Q67 74 84 72',
  signpost: 'M8 82H92M50 82V18M50 26H80l8 6-8 6H50M50 44H22l-8 6 8 6H50',
  'lamp post': 'M8 82H92M44 82H56M50 80V30M42 30H58l3-14H39zM38 16H62L50 6z',
  'hunting hut': 'M8 82H92M20 82V48M80 82V48M12 50L50 22 88 50M44 82V60H56V82M64 58H74V66H64z',
  sled: 'M8 82H92M16 74H74Q86 74 86 64Q86 56 78 58M20 64H76M28 74V64M64 74V64',
  boulder: 'M8 82H92M18 82Q16 56 34 46Q50 36 66 44Q84 52 84 82',
  cairn: 'M8 82H92' + el(50, 74, 24, 8) + el(50, 59, 18, 7) + el(50, 46, 12, 6) + el(50, 35, 7, 5),
  'bird feeder': 'M8 82H92M50 82V48M30 48H70M32 48V38M68 48V38M24 40L50 24 76 40',
  snowman: 'M8 82H92' + el(50, 66, 18, 16) + el(50, 38, 13, 12) + el(50, 18, 9, 8) + 'M50 18H62M37 38L20 28M63 38L80 28',
  'broken branch': 'M8 82H92M12 74L88 64M12 74l-3-6 6 2M40 70L52 52M52 52l8-6M64 67L78 54M70 61l6 4'
 };
function thumb(b, px = 92) {
 const c = mk('canvas', { width: px, height: px }),
  x = c.getContext('2d'),
  r = mul([...b.name].reduce((a, ch) => a + ch.charCodeAt(0), 7)),
  m = px / 2,
  h = (b.hard ?? 50) / 100;
 if (b.kind === 'sculpt') {
  const g = x.createRadialGradient(m, m, 0, m, m, m * 0.9);
  g.addColorStop(0, '#e8e8e8');
  g.addColorStop(Math.max(0.01, h * 0.98), '#e8e8e8');
  g.addColorStop(1, 'rgba(232,232,232,0)');
  x.fillStyle = g;
  x.fillRect(0, 0, px, px);
  x.fillStyle = '#1b1b1b';
  x.font = `bold ${px * 0.32}px sans-serif`;
  x.textAlign = 'center';
  x.textBaseline = 'middle';
  x.fillText({ raise: '+', lower: '−', smooth: '≈', flatten: '=' }[b.mode], m, m);
  return c;
 }
 if (b.kind === 'lake') return lakeThumb(c, x, b, px);
 if (b.kind === 'place' && b.obj === 'birds') {
  x.scale(px / 100, px / 100);
  x.strokeStyle = '#d8d8d8';
  x.lineWidth = 3.4;
  x.lineCap = x.lineJoin = 'round';
  x.stroke(
   new Path2D(
    b.p.kind === 'flying'
     ? 'M12 40Q22 28 32 40Q40 30 48 40M54 62Q64 50 74 62Q81 53 88 62M30 78Q38 68 46 78Q52 70 58 78'
     : 'M18 80H82M30 80V62Q30 50 44 48Q54 40 60 46L72 44L62 52Q66 66 58 70V80'
   )
  );
  return c;
 }
 if (b.kind === 'place' && b.obj === 'prop') {
  x.scale(px / 100, px / 100);
  x.strokeStyle = '#d8d8d8';
  x.lineWidth = 3.4;
  x.lineCap = x.lineJoin = 'round';
  x.stroke(new Path2D(PICON[b.p.type] ?? PICON.boulder));
  return c;
 }
 if (b.kind === 'place') {
  const p = b.p;
  return thumb(
   b.obj === 'trees'
    ? { name: b.name, kind: 'trees', size: p.count > 1 ? Math.min(14, 4 + p.count / 3) : 1, spacing: p.count > 1 ? 2.4 : 9, hard: 60, scale: p.scale }
    : b.obj === 'scatter'
      ? { name: b.name, kind: 'scatter', type: p.type, size: 4, spacing: 0.5, hard: 30 }
      : { name: b.name, members: [['p', 0, 0, 0, (p.height ?? 1.75) / 1.75]] },
   px
  );
 }
 if (b.members) {
  // people arrangement, front view
  for (const [w, mx, mz, , sc = 1] of [...b.members].sort((p, q) => q[2] - p[2])) {
   const cx = m + mx * px * 0.16,
    by = px * 0.82 - mz * px * 0.025,
    hh = px * 0.5 * sc * (1 - mz * 0.03);
   x.strokeStyle = x.fillStyle = w === 'tree' ? '#8a8a8a' : '#e6e6e6';
   if (w === 'tree') {
    x.lineWidth = px * 0.03;
    x.beginPath();
    x.moveTo(cx, by);
    x.lineTo(cx, by - px * 0.62);
    for (let i = 1; i < 5; i++) {
     const y = by - px * 0.12 * i;
     x.moveTo(cx, y);
     x.lineTo(cx - px * 0.1, y - px * 0.1);
     x.moveTo(cx, y);
     x.lineTo(cx + px * 0.1, y - px * 0.1);
    }
    x.stroke();
    continue;
   }
   x.beginPath();
   x.arc(cx, by - hh * 0.92, hh * 0.08, 0, 7);
   x.fill();
   x.fillRect(cx - hh * 0.1, by - hh * 0.82, hh * 0.2, hh * 0.45);
   x.fillRect(cx - hh * 0.08, by - hh * 0.4, hh * 0.07, hh * 0.4);
   x.fillRect(cx + hh * 0.01, by - hh * 0.4, hh * 0.07, hh * 0.4);
  }
  return c;
 }
 const n =
  b.kind === 'trees'
   ? Math.max(1, Math.min(34, Math.round(((b.size * b.size) / (b.spacing * b.spacing)) * 1.3)))
   : Math.min(90, Math.round(((b.size * b.size) / (b.spacing * b.spacing)) * 0.5) + 12);
 const P = [];
 for (let t = 0; t < 400 && P.length < n; t++) {
  const a = r() * 6.283,
   d = Math.sqrt(r());
  if (d > h && r() > sstep(1, h, d)) continue;
  P.push([m + Math.cos(a) * d * m * 0.78, m + Math.sin(a) * d * m * 0.55 + px * 0.1]);
 }
 P.sort((p, q) => p[1] - q[1]).forEach(([px_, py]) => {
  if (b.kind === 'trees') {
   const tl = px * 0.26 * b.scale * (0.8 + r() * 0.4);
   x.strokeStyle = '#d8d8d8';
   x.lineWidth = Math.max(1, px * 0.018);
   x.beginPath();
   x.moveTo(px_, py);
   x.lineTo(px_, py - tl);
   x.moveTo(px_, py - tl * 0.45);
   x.lineTo(px_ - tl * 0.22, py - tl * 0.8);
   x.moveTo(px_, py - tl * 0.6);
   x.lineTo(px_ + tl * 0.2, py - tl * 0.9);
   x.stroke();
  } else {
   x.fillStyle = '#cfcfcf';
   x.beginPath();
   b.type === 'rocks'
    ? x.arc(px_, py, px * 0.03, 0, 7)
    : b.type === 'branches'
      ? x.rect(px_ - px * 0.05, py, px * 0.1, 1.5)
      : x.rect(px_, py - px * 0.06, 1.2, px * 0.06);
   x.fill();
  }
 });
 return c;
}
const isBL = o => ['trees', 'scatter'].includes(o?.userData?.kind),
 saveBR = () => localStorage.setItem('fs-brushes', JSON.stringify(BRUSHES.filter(x => x.custom || x.edited)));
const same = (a, b) => JSON.stringify({ ...a, custom: 0, edited: 0 }) === JSON.stringify({ ...b, custom: 0, edited: 0 });
let bsGui = null;
function bsUI() {
 bsGui?.destroy();
 bsGui = null;
 const b = br(),
  ft = $('bsFoot');
 ft.innerHTML = '';
 $('bsT').textContent = b.name;
 bsGui = new GUI({ container: $('bset') });
 const g = bsGui,
  done = () => {
   renderGrid();
   optsUI();
  },
  bl = isBL(sel) && sel.userData.kind === b.kind ? sel : null;
 if (b.kind === 'place') {
  placeGui(g, b);
  g.onFinishChange(() => {
   renderGrid();
   if (curTool === 'place') startPlace(b.obj, structuredClone(b.p), b.rot ?? 0);
  });
  return;
 }
 const tip = g.addFolder('Brush tip');
 tip.add(b, 'size', 1, 80, 0.5).name('Size (m)');
 tip.add(b, 'hard', 0, 100, 1).name('Hardness %');
 if (b.kind === 'lake') lakeGui(tip, b);
 else if (b.kind === 'sculpt') {
  tip.add(b, 'mode', ['raise', 'lower', 'smooth', 'flatten']).name('Mode');
  tip.add(b, 'strength', 1, 100, 1).name('Strength %');
 } else {
  b.flow ??= 14;
  tip.add(b, 'spacing', 0.1, 40, 0.05).name('Spacing (m)');
  tip.add(b, 'flow', 1, 60, 1).name('Flow (dabs/tick)');
  const lk = g.addFolder(b.kind === 'trees' ? 'Trees' : 'Ground cover'),
   d = KIND[b.kind].p;
  LOOK[b.kind].forEach(k => (b[k] ??= d[k]));
  if (b.kind === 'trees') {
   lk.add(b, 'species', PRESETS).name('Species');
   lk.add(b, 'scale', ...OLIM.trees.scale, 0.01).name('Tree size (1 = real)');
   lk.add(b, 'vary', ...OLIM.trees.vary, 0.01).name('Size jitter');
   lk.add(b, 'lean', ...OLIM.trees.lean, 0.5).name('Lean jitter °');
   lk.add(b, 'twigs', ...OLIM.trees.twigs, 0.05).name('Twig density');
   lk.add(b, 'snow', 0, 1, 0.01).name('Snow on branches');
   lk.addColor(b, 'bark').name('Bark');
   lk.add(b, 'leaves').name('Leaves');
   lk.addColor(b, 'leaf').name('Leaf colour');
  } else {
   lk.add(b, 'type', ['dry grass', 'reeds', 'branches', 'rocks']).name('Type');
   lk.add(b, 'scale', ...OLIM.scatter.scale, 0.05).name('Size');
   lk.add(b, 'snow', 0, 1, 0.01).name('Snow cover');
   lk.addColor(b, 'color').name('Colour');
  }
  if (bl) {
   ft.append(
    btn(
     'Paint into layer',
     () => {
      B.paint = structuredClone(b);
      setTool('brush');
      tool.target = bl;
     },
     0,
     'Next strokes add to the selected layer'
    ),
    btn(
     'Apply to layer',
     () => {
      Object.assign(bl.userData.p, brushLook(b));
      build(bl);
      objPanel();
      commit();
     },
     0,
     "Give the selected layer this brush's look"
    )
   );
  }
  if (isBL(sel))
   ft.append(
    btn(
     'From layer',
     () => {
      B.paint = brushFrom(sel);
      renderBrushes('brush');
      optsUI();
     },
     0,
     "Load the selected layer's look into the brush"
    )
   );
 }
 g.onFinishChange(done);
}
const RNG = {
 count: [1, 300, 1],
 width: [0, 300, 1],
 depth: [0, 150, 1],
 seed: [1, 999, 1],
 scale: [0.1, 3, 0.01],
 vary: [...OLIM.trees.vary, 0.01],
 lean: [...OLIM.trees.lean, 0.5],
 twigs: [...OLIM.trees.twigs, 0.05],
 snow: [0, 1, 0.01],
 well: [0, 2, 0.01],
 height: [1, 2, 0.01],
 tone: [0, 1, 0.01]
};
const OPTS = {
  kind: ['perched', 'flying'],
  species: Object.keys(SPECIES),
  preset: PRESETS,
  type: ['dry grass', 'reeds', 'branches', 'rocks'],
  coat: ['coat', 'long coat', 'dress'],
  who: PEOPLE
 },
 NAMES = {
  preset: 'Species',
  count: 'Count',
  width: 'Spread width',
  depth: 'Spread depth',
  vary: 'Size variation',
  lean: 'Lean °',
  twigs: 'Twig density',
  snow: 'Snow',
  well: 'Tree well & litter',
  bark: 'Bark',
  leaves: 'Leaves',
  leaf: 'Leaf colour',
  type: 'Type',
  color: 'Colour',
  height: 'Height',
  pose: 'Pose',
  coat: 'Clothing',
  hat: 'Hat',
  scarf: 'Scarf',
  who: 'Person',
  tone: 'Clothing darkness',
  tint: 'Plumage tint',
  alt: 'Altitude (m)',
  t: 'Time t (s)'
 };
function placeGui(g, b) {
 const rt = {
   get r() {
    return Math.round((b.rot ?? 0) / D2R);
   },
   set r(v) {
    b.rot = v * D2R;
   }
  },
  f = g.addFolder({ trees: 'Trees', scatter: 'Ground cover', person: 'Person', prop: 'Prop', birds: 'Birds' }[b.obj] ?? b.obj);
 for (const [k, v] of Object.entries(b.p)) {
  if (k === 'pts') continue;
  const n = NAMES[k] ?? k[0].toUpperCase() + k.slice(1),
   op = k === 'pose' ? (b.obj === 'person' ? POSES : ['stand', 'walk', 'hand in hand']) : k === 'type' && b.obj === 'prop' ? PROPS : OPTS[k];
  op
   ? f.add(b.p, k, op).name(n)
   : typeof v === 'boolean'
     ? f.add(b.p, k).name(n)
     : typeof v === 'string' && v[0] === '#'
       ? f.addColor(b.p, k).name(n)
       : typeof v === 'number'
         ? f.add(b.p, k, ...(OLIM[b.obj]?.[k] ? [...OLIM[b.obj][k], 0.01] : (RNG[k] ?? [0, Math.max(1, v * 4), 0.01]))).name(n)
         : 0;
 }
 f.add(rt, 'r', -180, 180, 1).name('Facing °');
}
function renderGrid() {
 const el = $('brushes');
 el.innerHTML = '';
 const list = BRUSHES.filter(b => catOf(b) === cat());
 if (applyMode())
  return (
   el.append(mk('div', { className: 'bgr' })),
   BRUSHES.filter(b => b.kind === 'place' && b.obj === sel.userData.kind).forEach(b => {
    const t = mk('div', { className: 'bt', title: 'Apply “' + b.name + '” to ' + sel.name }, [thumb(b), mk('span', { textContent: b.name })]);
    t.onclick = () => {
     Object.assign(sel.userData.p, structuredClone(b.p));
     build(sel);
     objPanel();
     commit();
    };
    el.lastChild.append(t);
   })
  );
 // like Photoshop's brush panel: recently used strip on top, a name filter, then the presets in collapsible groups (yours, built-in)
 const tile = (b, sm) => {
  const on = br().name === b.name,
   t = mk(
    'div',
    {
     className: 'bt' + (sm ? ' sm' : '') + (on ? ' on' : '') + (on && !same(b, br()) ? ' mod' : ''),
     title: b.name + (b.custom ? ' (yours)' : '') + (sm ? '' : ' · double-click to rename')
    },
    [thumb(on ? br() : b), ...(sm ? [] : [mk('span', { textContent: b.name })])]
   );
  t.onclick = () => useBrush(b);
  t.ondblclick = () => b.custom && renBR(b);
  return t;
 };
 const rec = BRREC.map(n => list.find(b => b.name === n))
   .filter(Boolean)
   .slice(0, 8),
  q = BRQ.toLowerCase(),
  f = list.filter(b => b.name.toLowerCase().includes(q));
 if (rec.length)
  el.append(
   mk(
    'div',
    { className: 'brec' },
    rec.map(b => tile(b, 1))
   )
  );
 const qi = mk('input', { className: 'bq', placeholder: 'Search brushes', value: BRQ });
 qi.oninput = () => {
  BRQ = qi.value;
  renderGrid();
  const n = $('brushes').querySelector('.bq');
  n.focus();
  n.setSelectionRange(n.value.length, n.value.length);
 };
 el.append(qi);
 [
  ['Yours', f.filter(b => b.custom)],
  ['Built-in', f.filter(b => !b.custom)]
 ].forEach(([g, L]) => {
  if (!L.length) return;
  const h = mk('div', { className: 'bg' + (BRCL.has(g) ? ' cl' : ''), textContent: g + ' (' + L.length + ')' });
  h.onclick = () => {
   BRCL.has(g) ? BRCL.delete(g) : BRCL.add(g);
   renderGrid();
  };
  el.append(h);
  if (!BRCL.has(g))
   el.append(
    mk(
     'div',
     { className: 'bgr' },
     L.map(b => tile(b))
    )
   );
 });
 if (!f.length) el.append(mk('div', { className: 'bg', textContent: 'No brush matches “' + BRQ + '”' }));
}
function renBR(b = BRUSHES.find(x => x.name === br().name)) {
 if (!b?.custom) return hint('Built-in presets keep their name: Save makes a copy you can rename');
 const n = prompt('Rename brush preset', b.name)?.trim();
 if (!n || n === b.name) return;
 if (BRUSHES.some(x => x.name === n)) return hint('A preset with that name exists');
 if (br().name === b.name) br().name = n;
 b.name = n;
 saveBR();
 renderBrushes('brush');
 optsUI();
}
function newBR(src = br(), ask = 'Name for the new brush preset') {
 let n = prompt(ask, src.name + ' 2')?.trim();
 if (!n) return;
 while (BRUSHES.some(x => x.name === n)) n += ' 2';
 const b = { ...structuredClone(src), name: n, custom: true };
 delete b.edited;
 BRUSHES.push(b);
 B[catOf(b)] = structuredClone(b);
 saveBR();
 if (!['brush', 'sculpt', 'place', 'lake'].includes(curTool) && !isBL(sel)) setTool({ sculpt: 'sculpt', place: 'place', lake: 'lake' }[b.kind] ?? 'brush');
 else (renderBrushes('brush'), optsUI());
 hint(`Saved brush “${n}”`);
}
let BRREC = lsArr('fs-brush-recent'),
 BRQ = '',
 BRCL = new Set(); // recently used brush names (newest first), search text, collapsed groups
function useBrush(b) {
 BRREC = [b.name, ...BRREC.filter(n => n !== b.name)].slice(0, 24);
 localStorage.setItem('fs-brush-recent', JSON.stringify(BRREC));
 if (b.kind === 'place') {
  B.place = structuredClone(b);
  return setTool('place');
 }
 const tn = b.kind === 'sculpt' || b.kind === 'lake' ? b.kind : 'brush';
 B[tn === 'brush' ? 'paint' : tn] = structuredClone(b);
 if (curTool !== tn) setTool(tn);
 else {
  if (tool) tool.target = null;
  toolUI();
 }
}
function renderBrushes(which) {
 $('bFoot').style.display = which === 'people' ? 'none' : '';
 $('pBS').style.display = which === 'people' ? 'none' : '';
 if (which !== 'people') {
  renderGrid();
  ['bSave', 'bRen', 'bDel'].forEach(i => ($(i).style.display = applyMode() ? 'none' : ''));
  if (applyMode()) return ($('pBS').style.display = 'none');
  return bsUI();
 }
 const el = mk('div', { className: 'bgr' });
 $('brushes').replaceChildren(el);
 Object.entries(GROUPS).forEach(([name, members]) => {
  const t = mk('div', { className: 'bt' + (PP.variant === name ? ' on' : ''), title: name }, [thumb({ name, members }), mk('span', { textContent: name })]);
  t.onclick = () => {
   PP.variant = name;
   setTool('people');
  };
  el.append(t);
 });
}
$('bNew').onclick = () =>
 applyMode()
  ? newBR({ name: sel.name, kind: 'place', obj: sel.userData.kind, p: structuredClone(sel.userData.p), rot: 0 }, 'Save the selected object as a preset')
  : newBR();
$('bSave').onclick = () => {
 const i = BRUSHES.findIndex(x => x.name === br().name);
 if (i < 0 || !BRUSHES[i].custom) return newBR(br(), 'Built-in preset: save your version as');
 BRUSHES[i] = { ...structuredClone(br()), custom: true };
 saveBR();
 renderGrid();
 hint(`Saved “${br().name}”`);
};
$('bRen').onclick = () => renBR();
$('bDel').onclick = () => {
 const i = BRUSHES.findIndex(x => x.name === br().name);
 if (i < 0) return;
 const b = BRUSHES[i];
 if (!b.custom) {
  const d = BRUSHES0.find(x => x.name === b.name);
  B[catOf(b)] = structuredClone(d);
  hint('Built-in preset reset to default');
 } else {
  if (!confirm(`Delete brush preset “${b.name}”?`)) return;
  BRUSHES.splice(i, 1);
  saveBR();
  const nx = BRUSHES.find(x => catOf(x) === catOf(b));
  B[catOf(b)] = structuredClone(nx);
 }
 renderBrushes('brush');
 optsUI();
};
const TNAME = {
 move: 'Move',
 place: 'Place',
 people: 'People',
 brush: 'Forest brush',
 erase: 'Eraser',
 sculpt: 'Sculpt terrain',
 lake: 'Lake & ice',
 trail: 'Draw path',
 focus: 'Focus picker',
 cam: 'Camera'
};
function optsUI() {
 const t = curTool,
  O = $('optL'),
  add = (...e) => O.append(...e),
  b = br(),
  re = () => {
   if (tool) tool.target = null;
   renderBrushes(t === 'people' ? 'people' : 'brush');
  };
 O.innerHTML = '';
 add(mk('span', { className: 'ti', innerHTML: document.querySelector(`#tools [data-t="${t}"]`).innerHTML + TNAME[t] }));
 if (t === 'move')
  add(
   grp(
    ...[
     ['translate', 'Move', 'G'],
     ['rotate', 'Rotate', 'R'],
     ['scale', 'Scale', 'S']
    ].map(([m, l, k]) =>
     btn(
      l,
      () => {
       tc.setMode(m);
       tc.showY = tc.camera !== tcam || m !== 'translate';
       optsUI();
      },
      tc.mode === m,
      k
     )
    )
   ),
   btn('Duplicate', () => dup(sel), 0, 'Ctrl J'),
   btn(
    'Delete',
    () => {
     del(sel);
     commit();
    },
    0,
    'Del'
   ),
   dim(sel ? 'Drag the gizmo, or use the Properties panel' : 'Click an object or a layer to select it')
  );
 if (t === 'place') {
  add(
   choose(
    'Preset',
    { v: B.place.name },
    'v',
    BRUSHES.filter(x => x.kind === 'place').map(x => x.name),
    v => useBrush(BRUSHES.find(x => x.name === v))
   ),
   ...(MODELS.size ? [choose('Model', { m: '' }, 'm', ['', ...MODELS.keys()], v => v && startPlace('model', { asset: v }, Math.PI))] : []),
   dim('Click in any view · R turns it · V to stop')
  );
 }
 if (t === 'people')
  add(
   choose('Arrangement', PP, 'variant', Object.keys(GROUPS), () => setTool('people')),
   num('Size', PP, 'scale', ...OLIM.group.scale, 0.01, '×', () => setTool('people')),
   num('Clothing darkness', PP, 'tone', 0, 1, 0.05, '', () => setTool('people')),
   mk('span', { className: 'd', textContent: '|' }),
   btn('Place one person…', async () => {
    const s = await personPose(PP);
    if (s) {
     Object.assign(PP, s);
     startPlace('person', { who: s.who, pose: s.pose, mirror: s.mirror, tone: s.tone }, Math.PI);
    }
   })
  );
 if (t === 'brush' || t === 'sculpt' || (t === 'move' && painted(sel))) {
  const ch = mk('button', { className: 'chip', title: 'Brush presets panel' }, [thumb(b, 48), b.name]);
  if (t === 'move') return add(ch, btn('Paint more', startPaint), dim('Brush settings are in the right panel'));
  ch.onclick = () => $('pBrush').classList.remove('closed');
  add(
   ch,
   num('Size', b, 'size', 1, 80, 0.5, 'm', () => bsGui?.controllersRecursive().forEach(c => c.updateDisplay())),
   num('Hardness', b, 'hard', 0, 100, 1, '%', re)
  );
  if (t === 'sculpt') add(choose('Mode', b, 'mode', ['raise', 'lower', 'smooth', 'flatten']), num('Strength', b, 'strength', 1, 100, 1, '%'));
  else if (b.kind === 'trees')
   add(
    num('Spacing', b, 'spacing', 0.5, 40, 0.1, 'm', re),
    choose('Species', b, 'species', PRESETS, re),
    num('Tree size', b, 'scale', ...OLIM.trees.scale, 0.01, '', re),
    num('Size jitter', b, 'vary', ...OLIM.trees.vary, 0.01, '', re)
   );
  else
   add(
    num('Spacing', b, 'spacing', 0.1, 10, 0.05, 'm', re),
    choose('Type', b, 'type', ['dry grass', 'reeds', 'branches', 'rocks'], re),
    num('Size', b, 'scale', ...OLIM.scatter.scale, 0.05, '×', re)
   );
  if (t === 'brush') add(btn('New group', re, 0, 'Next stroke starts a new layer'));
 }
 if (t === 'lake') lakeOpts(add, b);
 if (t === 'erase')
  add(num('Size', B.paint, 'size', 1, 80, 0.5, 'm'), choose('Erase', ER, 'what', ['Trees & cover', 'Trees', 'Cover']), dim('Erases painted trees and cover'));
 if (t === 'trail') {
  const k = tool?.k ?? DP.type,
   chip = (c, l) =>
    btn(
     l,
     () => {
      DP.type = c;
      if (tool?.type === 'draw' && !tool.target) {
       tool.k = c;
       drawPreview();
      }
      optsUI();
     },
     k === c
    );
  add(grp(chip('trail', 'Trail'), chip('fence', 'Fence'), chip('flight', 'Flight path')));
  if (k === 'trail')
   add(
    num('Walkers', TRL, 'walkers', 1, 4, 1),
    num('Stride', TRL, 'stride', ...OLIM.trail.stride, 0.01, 'm'),
    num('Depth', TRL, 'depth', 0.02, 0.3, 0.005, 'm'),
    num('Drag trench', TRL, 'drag', 0, 1, 0.01),
    num('Wander', TRL, 'wander', ...OLIM.trail.wander, 0.01),
    num('Age', TRL, 'age', 0, 1, 0.01)
   );
  if (k === 'fence')
   add(
    choose('Style', DP, 'style', FENCES),
    num('Height', DP, 'height', ...OLIM.fence.height, 0.05, 'm'),
    num('Post spacing', DP, 'spacing', ...OLIM.fence.spacing, 0.1, 'm')
   );
  if (k === 'flight')
   add(
    num('Height', DP, 'fly', 2, 300, 1, 'm', drawPreview),
    btn(
     'Loop',
     () => {
      DP.loop = !DP.loop;
      optsUI();
     },
     DP.loop,
     'Close the new flight path into a loop'
    ),
    dim('New points fly this high above the snow')
   );
 }
 if (t === 'focus')
  add(
   dim('Click what should be sharp, in the camera view'),
   choose('Aperture', S.cam, 'fStop', [1.4, 2, 2.8, 4, 5.6, 8, 11, 16, 22].map(String), v => {
    S.cam.fStop = +v;
    applyCam();
    sync();
    commit();
   })
  );
 if (t === 'cam')
  add(
   num('Focal', S.cam, 'focal', 14, 300, 1, 'mm', () => {
    applyCam();
    sync();
   }),
   num('Eye height', S.cam, 'eye', ...LIM.cam.eye, 0.01, 'm'),
   btn('Walk', () => $('walk').click(), S.cam.walk, 'Keep the camera at eye height above the snow'),
   btn(
    'Guides',
    () => {
     $('guide').click();
     optsUI();
    },
    guides
   ),
   dim('W A S D fly · Q E down/up · right-drag look · wheel zoom')
  );
}
function toolUI() {
 document.querySelectorAll('#tools [data-t]').forEach(b => b.classList.toggle('on', b.dataset.t === curTool));
 const pb =
  ['brush', 'sculpt', 'place', 'lake'].includes(curTool) || (curTool === 'move' && (painted(sel) || placed(sel)))
   ? 'brush'
   : curTool === 'people'
     ? 'people'
     : null;
 $('pBS').style.display = pb === 'brush' && !applyMode() ? '' : 'none';
 $('pBrush').style.display = pb ? '' : 'none';
 if (pb) {
  $('pBrushT').textContent =
   pb === 'people'
    ? 'People'
    : applyMode()
      ? 'Presets · click to apply to selection'
      : ({ sculpt: 'Sculpt brushes', place: 'Place presets', lake: 'Lake & ice brushes' }[curTool] ?? 'Brushes');
  renderBrushes(pb);
 }
 optsUI();
}
function setTool(t) {
 ({
  move: endTool,
  place: () => startPlace(B.place.obj, structuredClone(B.place.p), B.place.rot ?? 0),
  people: () => startPlace('group', { variant: PP.variant, scale: PP.scale, tone: PP.tone }, Math.PI),
  brush: () => startBrush('brush'),
  erase: () => startBrush('erase'),
  sculpt: () => startBrush('sculpt'),
  lake: () => startLake(),
  trail: () => startDraw(),
  focus: () => {
   if (view !== 'cam' && view !== 'split') setView('split');
   $('fpick').click();
   curTool = 'focus';
   toolUI();
  },
  cam: () => {
   endTool();
   if (mode === 'edit') setView('cam');
   curTool = 'cam';
   toolUI();
  }
 })[t]();
}
document.querySelectorAll('#tools [data-t]').forEach(b => (b.onclick = () => setTool(b.dataset.t)));
document.querySelectorAll('.pn>h5').forEach(h => (h.onclick = () => h.parentElement.classList.toggle('closed')));
// camera: fly with WASD/QE, look with right drag (or left drag with the Camera tool), Shift/Space+drag = move sideways, wheel = move forward, Alt/Ctrl+wheel = lens zoom
const flyable = () => mode === 'render' || view === 'cam' || (view === 'split' && hoverCam);
const eyeLevel = () => {
 const dy = Ht(pcam.position.x, pcam.position.z) + S.cam.eye - pcam.position.y;
 pcam.position.y += dy;
 ctlC.target.y += dy;
};
function fly(dt) {
 const f = keys.has('w') - keys.has('s'),
  sd = keys.has('d') - keys.has('a'),
  up = keys.has('e') - keys.has('q');
 if (!(f || sd || up) || !flyable()) return;
 const sp = dt * (keys.has('shift') ? 16 : 4),
  fw = pcam.getWorldDirection(new V3());
 if (S.cam.walk) fw.setY(0).normalize();
 const d = fw
  .clone()
  .multiplyScalar(f * sp)
  .addScaledVector(new V3().crossVectors(fw, pcam.up).normalize(), sd * sp);
 if (!S.cam.walk) d.y += up * sp;
 pcam.position.add(d);
 ctlC.target.add(d);
 if (S.cam.walk) eyeLevel();
 flying = true;
 dirty('cam');
}
function flyEnd() {
 flying = false;
 camSettled();
 commit();
}
function look(dx, dy) {
 const e = new THREE.Euler().setFromQuaternion(pcam.quaternion, 'YXZ'),
  k = (0.0025 * pcam.fov) / 50,
  dist = Math.max(2, pcam.position.distanceTo(ctlC.target));
 e.y -= dx * k;
 e.x = Math.max(-1.5, Math.min(1.5, e.x - dy * k));
 e.z = 0;
 pcam.quaternion.setFromEuler(e);
 ctlC.target.copy(pcam.position).add(new V3(0, 0, -dist).applyQuaternion(pcam.quaternion));
 dirty('cam');
}
function pan(dx, dy) {
 const k = (0.03 * pcam.fov) / 50,
  d = new V3(-dx * k, dy * k, 0).applyQuaternion(pcam.quaternion);
 pcam.position.add(d);
 ctlC.target.add(d);
 if (S.cam.walk) eyeLevel();
 dirty('cam');
}
const frame = $('frame');
let wheelT = 0;
addEventListener('contextmenu', e => e.target.closest('input, textarea, [contenteditable]') || e.preventDefault()); // like Photoshop: no browser menu over the app, only in text fields
// render mode: wheel zooms and drag pans the finished pixels on screen (like an image viewer), so sampling never restarts; double-click resets
let rz = 1,
 rt = [0, 0],
 rpan = null;
$('main').append($('hud')); // HUD stays readable while the frame is zoomed
const rView = () => (frame.style.transform = rz === 1 ? '' : `translate(${rt[0]}px,${rt[1]}px) scale(${rz})`),
 rViewReset = () => {
  rz = 1;
  rt = [0, 0];
  rView();
 };
frame.addEventListener(
 'pointerdown',
 e => {
  if (mode !== 'render' || rz === 1 || e.button > 1) return;
  e.stopImmediatePropagation();
  e.preventDefault();
  rpan = [e.clientX - rt[0], e.clientY - rt[1]];
  frame.setPointerCapture(e.pointerId);
 },
 { capture: true }
);
frame.addEventListener(
 'pointermove',
 e => {
  if (!rpan) return;
  e.stopImmediatePropagation();
  rt = [e.clientX - rpan[0], e.clientY - rpan[1]];
  rView();
 },
 { capture: true }
);
frame.addEventListener(
 'pointerup',
 e => {
  if (!rpan) return;
  e.stopImmediatePropagation();
  rpan = null;
 },
 { capture: true }
);
frame.addEventListener(
 'dblclick',
 e => {
  if (mode === 'render') {
   e.stopImmediatePropagation();
   rViewReset();
  }
 },
 { capture: true }
);
// double-click a person or a rigged model: the pose dialog
frame.addEventListener('dblclick', e => {
 if (mode !== 'edit' || tool || !pick(e)) return;
 let o = hit(objs.children)?.object;
 while (o && o.parent !== objs) o = o.parent;
 const k = o?.userData.kind;
 if (k === 'person' || (k === 'model' && modelRig(o.userData.p.asset))) {
  select(o);
  editPose(o);
 }
});
frame.addEventListener(
 'wheel',
 e => {
  if (mode === 'render') {
   e.preventDefault();
   e.stopPropagation();
   const b = frame.getBoundingClientRect(),
    px = e.clientX - (b.left + b.width / 2 - rt[0]),
    py = e.clientY - (b.top + b.height / 2 - rt[1]),
    z = Math.min(16, Math.max(1, rz * Math.exp(-e.deltaY * 0.0015)));
   rt = z === 1 ? [0, 0] : [px - ((px - rt[0]) * z) / rz, py - ((py - rt[1]) * z) / rz];
   rz = z;
   rView();
   return;
  }
  if (e.target.cam !== pcam) return;
  e.preventDefault();
  e.stopPropagation();
  if (!e.ctrlKey && !e.altKey) {
   const d = pcam.getWorldDirection(new V3()).multiplyScalar(-Math.max(-4, Math.min(4, e.deltaY * 0.02)) * (e.shiftKey ? 5 : 1));
   pcam.position.add(d);
   ctlC.target.add(d);
   if (S.cam.walk) eyeLevel();
   dirty('cam');
  } else {
   S.cam.focal = Math.round(Math.max(14, Math.min(300, S.cam.focal * Math.exp(-e.deltaY * 0.0012))));
   applyCam();
   sync();
  }
  clearTimeout(wheelT);
  wheelT = setTimeout(() => {
   camSettled();
   commit();
  }, 400);
 },
 { capture: true, passive: false }
);
// capture phase: tools and handles take the press before the orbit/gizmo controls see it
frame.addEventListener(
 'pointerdown',
 e => {
  const el = e.target.closest?.('.surf');
  if (!el) return;
  const stop = () => {
   e.stopPropagation();
   el.setPointerCapture(e.pointerId);
   down = null;
  };
  if (el.cam === pcam && !e.button && (panK || curTool === 'cam')) {
   drag = { type: panK || e.shiftKey ? 'pan' : 'look', x: e.clientX, y: e.clientY };
   return stop();
  }
  if (panK) return;
  if (e.button === 2) {
   if (el.cam === pcam) {
    drag = { type: 'look', x: e.clientX, y: e.clientY };
    stop();
   }
   return;
  }
  if (e.button) return;
  if (tool?.type === 'focus') {
   if (pick(e)?.cam === pcam) {
    const h = hit([...objs.children, terrain, water]);
    if (h) {
     S.cam.af = false;
     S.cam.focus = +h.distance.toFixed(2);
     applyCam();
     sync();
     commit();
    }
    endTool();
   }
   return stop();
  }
  if (mode !== 'edit') return;
  const g = tool && hitGround(e);
  if (tool?.type === 'place') {
   if (g) placeAt(g);
   return stop();
  }
  if (tool?.type === 'draw') {
   if (g && !(tool.pts.length && g.distanceTo(tool.pts.at(-1)) < 0.3)) tool.pts.push(g);
   tool.on = !!g;
   tool.dn = [e.clientX, e.clientY];
   drawPreview();
   return stop();
  }
  if (tool?.type === 'paint' || tool?.type === 'sculpt' || tool?.type === 'lake') {
   if (g) {
    tool.on = true;
    tool.alt = e.altKey;
    tool.type === 'paint' ? brushAt(g) : tool.type === 'lake' ? lakeAt(g) : sculptStart(g);
   }
   return stop();
  }
  const tr = pathSel(),
   h = [...(el.cam === tcam ? [tgt, camR] : []), ...hnd.children.filter(c => c.userData.h)].find(c => {
    const [x, y] = toScr(c.position, el);
    return Math.hypot(x - e.clientX, y - e.clientY) < 10;
   });
  if (h && typeof h.userData.h === 'number') {
   const P = tr.userData.p.path,
    i = h.userData.h - 1,
    air = P[i].length > 2,
    c = el.cam;
   // flight points: drag in the plane at their height; Shift-drag raises or lowers them (metres per pixel at the point's distance)
   if (!e.altKey)
    drag = {
     type: 'pt',
     i,
     o: tr,
     air,
     wy: h.position.y,
     up: air && e.shiftKey,
     y: e.clientY,
     h0: P[i][2],
     k: c.isOrthographicCamera ? 0.25 : (h.position.distanceTo(c.position) * 2 * Math.tan((c.fov * D2R) / 2)) / el.clientHeight
    };
   else if (P.length > 2) {
    P.splice(i, 1);
    build(tr);
    commit();
   }
   return stop();
  }
  if (h) {
   drag = { type: h.userData.h };
   return stop();
  }
  if (tr && (e.shiftKey || e.altKey)) {
   const v = hitGround(e);
   if (v) addPt(tr, v, e.altKey);
   return stop();
  }
 },
 true
);
frame.addEventListener(
 'dblclick',
 e => {
  if (tool?.type !== 'draw') return;
  e.stopImmediatePropagation();
  finishDraw();
 },
 { capture: true }
);
frame.addEventListener('pointermove', e => {
 if (drag?.type === 'look' || drag?.type === 'pan') {
  (drag.type === 'look' ? look : pan)(e.clientX - drag.x, e.clientY - drag.y);
  drag.x = e.clientX;
  drag.y = e.clientY;
  return;
 }
 if (!(drag || tool) || (mode !== 'edit' && !drag)) return;
 if (drag?.up) {
  drag.o.userData.p.path[drag.i][2] = Math.round(Math.max(2, Math.min(300, drag.h0 - (e.clientY - drag.y) * drag.k)));
  return refreshMarks();
 }
 const g = hitGround(e);
 if (!g) return;
 if (drag?.type === 'pt') {
  const P = drag.o.userData.p.path,
   q = drag.air && ray.ray.intersectPlane(new THREE.Plane(new V3(0, 1, 0), -drag.wy), new V3());
  P[drag.i] = [...loc(drag.o, q || g), ...P[drag.i].slice(2)];
  refreshMarks();
 } else if (drag) {
  const v = drag.type === 'cam' ? pcam.position : ctlC.target;
  v.set(g.x, g.y + v.y - Ht(v.x, v.z), g.z);
  pcam.lookAt(ctlC.target);
  dirty('cam');
 } else if (tool.type === 'place') {
  tool.ghost.position.copy(g);
  tool.ghost.visible = true;
 } else if (tool.type === 'draw') {
  tool.at = g;
  if (tool.on && Math.hypot(e.clientX - tool.dn[0], e.clientY - tool.dn[1]) > 6 && g.distanceTo(tool.pts.at(-1)) > 0.5) tool.pts.push(g);
  drawPreview();
 } else if (tool.type === 'paint' || tool.type === 'sculpt' || tool.type === 'lake') {
  tool.alt = e.altKey;
  ringAt(g);
  tool.at = g;
  if (tool.on && tool.type === 'paint') brushAt(g);
  else if (tool.on && tool.type === 'lake') lakeAt(g);
 }
});
// grey area around the framed canvas: presses and wheel go to the viewport surface beside them (in split view the nearer half), so the camera can be turned without hitting the canvas.
// A left drag there turns the view (middle button: orbit, top view pan; camera: look), never selects or places; ground-hit tools stay canvas-only
const grey = e => e.target === $('main') || e.target === frame || e.target === renderer.domElement;
const greySurf = e => (VP.R && e.clientX >= sR.getBoundingClientRect().left - 4 ? sR : sL);
const fwd = (el, e, init) =>
 el.dispatchEvent(
  new (e instanceof WheelEvent ? WheelEvent : PointerEvent)(e.type, {
   bubbles: true,
   cancelable: true,
   composed: true,
   clientX: e.clientX,
   clientY: e.clientY,
   screenX: e.screenX,
   screenY: e.screenY,
   ctrlKey: e.ctrlKey,
   shiftKey: e.shiftKey,
   altKey: e.altKey,
   metaKey: e.metaKey,
   ...init
  })
 );
$('main').addEventListener('pointerdown', e => {
 if (!grey(e) || e.pointerType === 'touch') return;
 const el = greySurf(e);
 let b = e.button;
 if (b === 0 && mode === 'edit' && !panK && !(el.cam === pcam && curTool === 'cam')) b = el.cam === pcam ? 2 : 1;
 e.preventDefault();
 fwd(el, e, { pointerId: e.pointerId, pointerType: e.pointerType, isPrimary: e.isPrimary, button: b, buttons: [1, 4, 2][b] ?? e.buttons });
 down = null;
});
$('main').addEventListener(
 'wheel',
 e => {
  if (!grey(e)) return;
  e.preventDefault();
  fwd(greySurf(e), e, { deltaX: e.deltaX, deltaY: e.deltaY, deltaZ: e.deltaZ, deltaMode: e.deltaMode });
 },
 { passive: false }
);
let stT = 0,
 panK = false;
const PANL = new Map();
function spacePan(on) {
 if (panK === on) return;
 panK = on;
 for (const c of [ctlE, ctlT])
  on ? (PANL.set(c, c.mouseButtons.LEFT), (c.mouseButtons.LEFT = THREE.MOUSE.PAN)) : PANL.has(c) && (c.mouseButtons.LEFT = PANL.get(c));
 frame.style.cursor = on ? 'grab' : '';
}
function cancelStroke() {
 const t = tool;
 t.on = false;
 if (t.type === 'draw') {
  t.pts = [];
  setLine(preview, []);
 } else if (t.type === 'sculpt') sculptEnd();
 else if (t.type === 'lake') lakeEnd();
 else strokeEnd();
}
frame.addEventListener('pointermove', e => {
 if (mode !== 'edit' || e.timeStamp - stT < 60) return;
 stT = e.timeStamp;
 const g = hitGround(e);
 ui.xy = g ? `X ${g.x.toFixed(1)}   Z ${g.z.toFixed(1)}   height ${g.y.toFixed(1)} m` : '';
});
setInterval(
 () =>
  (ui.view = `${{ '3d': '3D view', top: 'Top view', split: 'Top + camera', cam: 'Camera view' }[view]} · ${S.cam.focal} mm · ${objs.children.length} layers${EV.on ? ` · contours every ${EV.cur} m` : ''}`),
 400
);
frame.addEventListener(
 'pointerup',
 e => {
  if (drag) {
   const d = drag;
   drag = null;
   d.type === 'pt' ? build(d.o) : camSettled();
   commit();
   return e.stopPropagation();
  }
  if (!tool?.on) return;
  tool.on = false;
  e.stopPropagation();
  if (tool.type === 'draw') drawPreview();
  else if (tool.type === 'sculpt') sculptEnd();
  else if (tool.type === 'lake') lakeEnd();
  else strokeEnd();
 },
 true
);
// lens bar, guides, walk
function lensUI() {
 document.querySelectorAll('#lens [data-f]').forEach(b => b.classList.toggle('on', +b.dataset.f === Math.round(S.cam.focal)));
 $('fst').value = S.cam.fStop;
 $('walk').classList.toggle('on', S.cam.walk);
 $('guide').classList.toggle('on', guides);
}
document.querySelectorAll('#lens [data-f]').forEach(
 b =>
  (b.onclick = () => {
   S.cam.focal = +b.dataset.f;
   applyCam();
   sync();
   commit();
  })
);
$('fst').onchange = e => {
 S.cam.fStop = +e.target.value;
 applyCam();
 sync();
 commit();
};
$('fpick').onclick = () => {
 endTool();
 tool = { type: 'focus' };
 hint('Click on what should be sharp');
};
$('live').onclick = () => {
 S.render.live = !S.render.live;
 if (S.render.live && view !== 'cam' && view !== 'split') setView('cam');
 liveSync();
 commit();
};
$('walk').onclick = () => {
 S.cam.walk = !S.cam.walk;
 if (S.cam.walk) {
  eyeLevel();
  dirty('cam');
  camSettled();
 }
 lensUI();
 commit();
};
$('guide').onclick = () => {
 guides = !guides;
 $('guides').classList.toggle('on', guides && mode !== 'render' && (view === 'cam' || view === 'split'));
 lensUI();
};
// camera shots, saved with the scene in S.shots
const esc = t => t.replace(/[&<>"]/g, c => `&#${c.charCodeAt(0)};`);
const shot = () => ({
 name: 'Shot ' + (S.shots.length + 1),
 pos: pcam.position.toArray(),
 target: ctlC.target.toArray(),
 cam: { focal: S.cam.focal, fStop: S.cam.fStop, focus: S.cam.focus, af: S.cam.af }
});
function renderShots() {
 ui.v++;
}
mount(Shots, {
 target: $('shotsPb'),
 props: {
  shots: () => S.shots,
  recall,
  add: () => {
   S.shots.push(shot());
   renderShots();
   commit();
  },
  update: i => {
   S.shots[i] = { ...shot(), name: S.shots[i].name };
   commit();
  },
  del: i => {
   S.shots.splice(i, 1);
   renderShots();
   commit();
  },
  rename: (i, n) => {
   if (S.shots[i]) S.shots[i].name = n || S.shots[i].name;
   renderShots();
   commit();
  }
 }
});
mount(Status, { target: $('status') });
// ---------- animation timeline (anim.js, ui/Timeline.svelte): systems register fn(t) and follow the scene time ----------
anim.init(() => S.anim);
anim.on = () => ui.v++;
anim.register('cam', t => {
 const k = camAt(S.anim.keys, t);
 if (!k) return;
 pcam.position.fromArray(k.pos);
 ctlC.target.fromArray(k.target);
 pcam.lookAt(ctlC.target);
 S.cam.focal = k.focal;
 S.cam.af || (S.cam.focus = k.focus);
 aimSun();
 applyCam();
 anim.playing || sync();
 anim.busy || !lifeC || pcam.position.distanceTo(lifeC) < 15 || lifeQ();
});
anim.register('snow', snowAt);
// generic follow: any object whose p has a numeric `t` gets p.t = t0 + scene time (t0 = its own start, re-read whenever p.t was edited or restored), then rebuilds (a full tracer scene rebuild)
// or, if its builder set o.userData.tick(o, t), only updates in place (transform refit only). Birds just need a `t` in p
anim.register('follow', t => {
 for (const o of objs.children) {
  const u = o.userData,
   p = u.p;
  if (typeof p?.t !== 'number') continue;
  if (u.tw !== p.t) u.t0 = p.t - anim.prev;
  const n = u.t0 + t;
  if (n === p.t) continue;
  p.t = u.tw = n;
  if (u.tick) {
   u.tick(o, n);
   dirty('xf');
  } else {
   build(o);
   anim.geo = true;
  }
 }
});
const camKey = () => ({ t: S.anim.t, pos: pcam.position.toArray(), target: ctlC.target.toArray(), focal: S.cam.focal, focus: S.cam.focus });
let animCancel = false;
const sleep = ms => new Promise(r => setTimeout(r, ms));
async function animRender({ samples, fmt }) {
 // every frame to `samples`, denoised, captured; static geometry stays put: camera frames use updateCamera, flakes a transform refit, only birds / p.t objects rebuild the scene
 if (anim.busy) return;
 animCancel = false;
 const was = mode;
 if (mode !== 'render') await setMode('render');
 try {
  const out = await anim.renderSeq({
   fmt,
   cancelled: () => animCancel,
   progress: (i, n, m) => (ui.tl = i < n || m ? { i, n, m } : null),
   async setFrame() {
    clearTimeout(rebuildT);
    if (anim.geo) {
     applyLOD(pcam);
     cardMats(true);
     await ptScene();
    }
    pt.pause = rPaused = false;
    rStopped = false;
    pt.maxSamples = Math.max(1, samples | 0);
    pt.updateCamera();
    const t = performance.now();
    while (!pt.complete && !animCancel && performance.now() - t < 6e5) await sleep(30);
   },
   grab: () => new Promise(r => (wantCap = c => c.toBlob(r, 'image/png')))
  });
  if (out) await saveFile(`forest-studio-anim-${new Date().toISOString().slice(0, 19).replace(/:/g, '-')}.${out.ext}`, out.blob);
 } catch (e) {
  fail('Animation render failed: ' + (e.message ?? e));
 }
 ui.tl = null;
 applyRender();
 if (was === 'edit') await setMode('edit');
}
mount(Timeline, {
 target: $('tl'),
 props: {
  anim,
  A: () => S.anim,
  camKey,
  addKey: () => {
   const A = S.anim;
   A.keys = A.keys.filter(k => Math.abs(k.t - A.t) > 0.5 / A.fps);
   A.keys.push(camKey());
   A.keys.sort((a, b) => a.t - b.t);
   ui.v++;
   commit();
  },
  edit: f => {
   f(S.anim);
   ui.v++;
   commit();
  },
  setup: (k, v) => {
   const A = S.anim,
    L = { fps: [1, 60], dur: [0.5, 600] }[k];
   A[k] = Math.min(L[1], Math.max(L[0], +v || A[k]));
   if (A.t > A.dur) anim.set(A.dur);
   ui.v++;
   commit();
  },
  render: animRender,
  cancel: () => (animCancel = true)
 }
});
dock($('dock'));
function recall(i) {
 const s = S.shots[i];
 if (!s) return;
 const to = () => {
  Object.assign(S.cam, s.cam);
  applyCam();
  sync();
  camSettled();
  commit();
 };
 if (mode === 'render') {
  pcam.position.fromArray(s.pos);
  ctlC.target.fromArray(s.target);
  pcam.lookAt(ctlC.target);
  return to();
 }
 tween = { p0: pcam.position.clone(), t0: ctlC.target.clone(), p1: new V3().fromArray(s.pos), t1: new V3().fromArray(s.target), s: performance.now(), to };
}
function tweenStep() {
 if (!tween) return;
 const k = Math.min(1, (performance.now() - tween.s) / 400),
  e = k * k * (3 - 2 * k);
 pcam.position.lerpVectors(tween.p0, tween.p1, e);
 ctlC.target.lerpVectors(tween.t0, tween.t1, e);
 pcam.lookAt(ctlC.target);
 dirty('cam');
 if (k === 1) {
  const f = tween.to;
  tween = null;
  f();
 }
}
// one viewport: scene, then overlay (gizmo, helpers, marks) on top
const AOP = new Map(),
 aoPipe = cam =>
  AOP.get(cam) ??
  AOP.set(
   cam,
   (() => {
    const rp = new THREE.RenderPipeline(renderer),
     sp = scenePass(scene, cam);
    sp.setMRT(mrt({ output, normal: packNormalToRGB(normalView) }));
    const n = sp.getTextureNode('normal'),
     a = ao(
      sp.getTextureNode('depth'),
      sample(uv => unpackRGBToNormal(n.sample(uv))),
      cam
     );
    a.resolutionScale = 0.5;
    wake = performance.now() + 5000;
    const ov = scenePass(overlay, cam).getTextureNode();
    rp.outputColorTransform = false;
    rp.outputNode = mix(renderOutput(sp.getTextureNode('output').mul(vec4(vec3(a.getTextureNode().r), 1))), renderOutput(ov, THREE.NoToneMapping), ov.a);
    return rp;
   })()
  ).get(cam); // GTAO: contact darkening under trees, in wells and between rocks, like the traced light
function pass(cam, r, trc) {
 if (r) {
  renderer.setViewport(...r);
  renderer.setScissor(...r);
 }
 const isP = cam === pcam,
  isT = cam === tcam;
 allFog().forEach(b => (b.visible = fogShow(b) && isP && !!trc));
 FOGD.value = isP && !trc ? fogD0 : 0;
 FOGH.value = Math.max(1, S.fog.height - 4 - cam.position.y);
 if (snowMesh) snowMesh.visible = isP;
 const A = !trc && S.render.edAO && !r && cam !== tcam && !wantCap;
 trc ? pt.renderSample() : A || renderer.render(scene, cam);
 if (wantCap && !r) {
  wantCap = false;
  return compose(canvas);
 }
 camProxy.far = isT ? Math.min(150, Math.max(8, S.cam.focus)) : 6;
 camProxy.updateProjectionMatrix();
 camHelper.update();
 camHelper.visible = !isP;
 marks.visible = isT;
 flyL.visible = !trc;
 tgt.position.copy(ctlC.target);
 camR.position.copy(pcam.position);
 const pxW = (tcam.top - tcam.bottom) / tcam.zoom / (r ?? VP.L)[3];
 [tgt, camR, ...hnd.children.filter(c => c.userData.h)].forEach(h => h.scale.setScalar(isT ? 7 * pxW : h.position.distanceTo(cam.position) * 0.012));
 tc.getHelper().visible = !!tc.object && tc.camera === cam;
 if (isP && guides) {
  const x = new THREE.Euler().setFromQuaternion(pcam.quaternion, 'YXZ').x,
   y = 50 + (Math.tan(x) / Math.tan((pcam.fov * D2R) / 2)) * 50;
  $('hz').style.top = y + '%';
  $('hz').style.display = y > 0 && y < 100 ? '' : 'none';
 }
 if (A) return aoPipe(cam).render();
 renderer.clearDepth();
 renderer.render(overlay, cam);
}

// ---------- loop ----------
let last = 0;
['pointermove', 'pointerdown', 'wheel', 'keydown', 'input', 'change'].forEach(e => addEventListener(e, () => (wake = performance.now()), true));
['click', 'change', 'input', 'wheel', 'keyup'].forEach(e => addEventListener(e, () => setTimeout(() => (wake = performance.now()), 30), true)); // any UI action (lens buttons, menus...) wakes the on-demand editor after its handler ran
renderer.setAnimationLoop(t => {
 const dt = Math.min(0.1, (t - last) / 1000);
 last = t;
 fly(dt);
 tweenStep();
 if (tool?.type === 'sculpt' && tool.on) sculptAt(dt);
 if (mode === 'render' && pt) {
  pt.renderSample();
  grainTick(t);
  if (wantCap) {
   const f = wantCap;
   wantCap = false;
   typeof f === 'function' ? f(compose(canvas, true)) : compose(canvas);
  }
  return thumbTick();
 }
 const L = live() && pt;
 L || lodTick(t);
 for (const c of [ctlE, ctlT, ctlC]) if (c.enabled && c.update()) wake = t;
 if (!L && t - wake > 1500 && !tween && !drag && !tool) return grainTick(t); // editor renders on demand: an idle view costs no GPU
 camProxy.position.copy(pcam.position);
 camProxy.quaternion.copy(pcam.quaternion);
 camProxy.fov = pcam.fov;
 camProxy.aspect = pcam.aspect;
 renderer.clear();
 if (VP.R) {
  renderer.setScissorTest(true);
  if (L) pass(pcam, VP.R, L);
  pass(tcam, VP.L);
  renderer.clearDepth();
  L || pass(pcam, VP.R);
  renderer.setScissorTest(false);
  const z = renderer.getSize(new THREE.Vector2());
  renderer.setViewport(0, 0, z.x, z.y);
 } else pass(active, undefined, L);
 grainTick(t);
 thumbTick();
});

// ---------- autosave / save points (IndexedDB, see lib/saves.js) ----------
// every committed change is saved ~1.5 s later with a small canvas thumbnail; on launch the newest save point is restored
const thumbTick = () => {
 const f = thumbCb;
 thumbCb = null;
 f?.();
}; // right after a frame, while the WebGPU canvas still holds it
const canvasThumb = () =>
 new Promise(r => {
  const to = setTimeout(() => {
   thumbCb = null;
   r(null);
  }, 1000);
  wake = performance.now();
  thumbCb = () => {
   clearTimeout(to);
   try {
    const c = Object.assign(document.createElement('canvas'), { width: 160, height: Math.max(1, ((160 * canvas.height) / canvas.width) | 0) });
    c.getContext('2d').drawImage(canvas, 0, 0, c.width, c.height);
    r(c.toDataURL('image/jpeg', 0.7));
   } catch {
    r(null);
   }
  };
 });
const listSaves = async () => {
 ui.saves = (await SP.all().catch(() => [])).map(({ state, ...o }) => o);
};
const toast = (t, fresh, ms = fresh ? 12000 : 2500) => {
 const o = (ui.toast = { t, fresh });
 setTimeout(() => ui.toast === o && (ui.toast = null), ms);
};
function autosave() {
 clearTimeout(saveT);
 saveT = setTimeout(() => savePoint(), 1500);
}
async function savePoint(name, manual) {
 clearTimeout(saveT);
 const state = JSON.stringify(serialize());
 if (!manual && state === lastSaved) return;
 lastSaved = state;
 try {
  await SP.add({ t: Date.now(), name: name || sceneName, auto: !manual, thumb: await canvasThumb(), state });
  if (manual) toast('Saved save point “' + (name || sceneName) + '”');
  listSaves();
 } catch (e) {
  console.warn('autosave', e);
  if (manual) fail('Could not save: ' + e.message);
 }
}
const setPreset = () => {
 $('preset').selectedIndex = Object.keys(SCENES).indexOf(sceneName) + 1;
};
const fresh = () => {
 ui.toast = null;
 busy('Building Return Home…', () => {
  sceneName = 'Return Home';
  applyState(SCENES['Return Home']);
  setPreset();
 });
};
mount(SavePoints, {
 target: $('spUI'),
 props: {
  fresh,
  add: n => savePoint(n || sceneName, true),
  del: async id => {
   await SP.del(id).catch(() => {});
   listSaves();
  },
  restore: async id => {
   const s = await SP.get(id);
   if (!s) return;
   ui.sp = false;
   busy('Restoring ' + s.name + '…', () => {
    sceneName = s.name;
    applyState(JSON.parse(s.state));
    setPreset();
   });
  }
 }
});

boot('Building trees…');
await paint();
const prev = (await SP.all().catch(() => []))[0];
try {
 if (!prev) throw 0;
 sceneName = prev.name;
 applyState(JSON.parse(prev.state));
 lastSaved = JSON.stringify(serialize());
 toast('Restored your last session (' + new Date(prev.t).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' }) + ')', true);
} catch (e) {
 if (e) console.warn('restore', e);
 sceneName = 'Return Home';
 applyState(SCENES['Return Home']);
}
setPreset();
listSaves();
bootDone();
