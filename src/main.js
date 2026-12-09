import './style.css';
import { mount } from 'svelte';
import { ui } from './ui/bridge.svelte.js';
import Shots from './ui/Shots.svelte';
import Status from './ui/Status.svelte';
import * as THREE from 'three/webgpu';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { pass as scenePass, mrt, output, normalView, packNormalToRGB, unpackRGBToNormal, sample, vec3, vec4, mix, renderOutput, fog as tFog, uniform as tUni, float as tF, exp as tExp, positionView as tPV, texture as tTex, equirectUV, positionWorldDirection as tDir, smoothstep as tSmooth } from 'three/tsl';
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
import { loadPoses, poseLib, makeRig, applyPose, bakePose, drawPose } from './gen/pose.js';
import { poseDialog } from './ui/posedlg.js';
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
import { normTex, whiteBark, coverTex } from './lib/tex.js';
import { LODK, lodV, lodGeo, cardLOD } from './gen/lod.js';
import { grassGeo, moundGeo, propGeo, PROPS, propC, propMake } from './gen/props.js';
import { PRESETS, REAL, TWIG, needleTex, treeGeo, SCAN, SCANA, RY, HGT, scanBark } from './gen/trees.js';

const $ = id => document.getElementById(id);
// Gaussian pixel filter: the tracer jitters each camera ray uniformly inside its pixel (a box filter: hard, digitally sharp twig and needle edges);
// remap that jitter to a Gaussian of sigma PXF px (truncated at 3 sigma), the soft edge response of a real sensor + lens
const PXF = tUni(.3), camRay0 = PhysicalCamera.prototype.getCameraRayFn;
PhysicalCamera.prototype.getCameraRayFn = function () { const h = camRay0.call(this), inner = h.fn; h.fn = wgslTagFn/* wgsl */`
 fn getCameraRayPxf( pixel: vec2u, sample: vec2f, resolution: vec2f, ray: ptr<function, ${ rayStruct }> ) -> bool {
  let r = min( sqrt( -2.0 * log( max( 1.0 - sample.x, 1e-6 ) ) ), 3.0 ) * ${ PXF }; let a = 6.2831853 * sample.y;
  let p = vec2f( pixel ) + vec2f( 0.5 ) + r * vec2f( cos( a ), sin( a ) ); let q = floor( p );
  return ${ inner }( vec2u( max( q, vec2f( 0.0 ) ) ), p - q, resolution, ray );
 }`; return h; };
const fail = t => { $('msgT').innerHTML = t; $('msg').style.display = 'grid'; };
addEventListener('error', e => fail('Something broke: ' + e.message));
addEventListener('unhandledrejection', e => fail('Something broke: ' + (e.reason?.message || e.reason)));
if (!navigator.gpu) fail('<b>WebGPU is needed.</b><br>Open this in a recent Chrome or Edge on desktop.');

// ---------- settings ----------
const ART = {
 'Overcast photo': { mono: 0, sepia: 0, contrast: 1.05, bright: 1.03, lift: .07, liftTint: '#9fbbe3', tint: '#f3e4cf', tintAmt: .07, paper: 0, grain: .22, vignette: .22, soft: .3, ca: .6 },
 'Return Home': { mono: 1, sepia: .22, contrast: 1.12, bright: 1.04, lift: .07, tint: '#c7b59b', tintAmt: .22, paper: 0, grain: 0, vignette: 0 },
 'Snowfall Silver': { mono: 1, sepia: 0, contrast: 1.04, bright: 1.07, lift: .1, tint: '#a9b5bd', tintAmt: .15, paper: 0, grain: 0, vignette: 0 },
 'Etching': { mono: 1, sepia: .08, contrast: 1.6, bright: 1.02, lift: .03, tint: '#9a8c74', tintAmt: .18, paper: 0, grain: 0, vignette: 0 },
 'Foggy Field': { mono: .85, sepia: .2, contrast: .9, bright: .96, lift: .12, tint: '#6d7666', tintAmt: .3, paper: 0, grain: 0, vignette: 0 },
 'Colour film': { mono: 0, sepia: .06, contrast: 1.06, bright: 1.02, lift: .04, tint: '#ffffff', tintAmt: 0, paper: 0, grain: 0, vignette: 0 },
 'Clean': { mono: 0, sepia: 0, contrast: 1, bright: 1, lift: 0, tint: '#ffffff', tintAmt: 0, paper: 0, grain: 0, vignette: 0 },
};
const DEF = () => ({
 terrain: { hills: 1.5, drifts: .8, tex: 1, scale: .01, seed: 3, lake: false, lakeX: 0, lakeZ: -50, lakeR: 42, mirror: .7, ripples: .25, ice: .5, reeds: 150, sculpt: '' },
 sky: { top: '#dde4ea', bottom: '#f6f3ec', exponent: 1.5, intensity: 1 },
 sun: { elev: 18, azim: 210, intensity: .35, color: '#fff3e2' },
 fog: { on: true, density: .013, color: '#e3e8ee', glow: 1.7, height: 70, aniso: .6, falloff: .7, pockets: 8 },
 snowfall: { on: false, count: 8000, size: .006, area: 45, streak: .15, wind: 10 },
 cam: { focal: 50, fStop: 8, focus: 15, af: true, blades: 6, aspect: '4:5', walk: false, eye: 1.6 },
 render: { samples: 256, bounces: 4, fogBounces: 2, res: 1, exposure: 1.6, tone: 'AgX', speed: 50, denoise: true, outW: 0, outH: 0, lod: true, draft: false, edAO: true, live: false, filter: .3 },
 art: { preset: 'Overcast photo', inEditor: false, ...ART['Overcast photo'] },
 shots: [],
});
let S = DEF(), noise;

// ---------- renderer / scenes ----------
const canvas = $('c'), AL = (await navigator.gpu?.requestAdapter())?.limits, renderer = new THREE.WebGPURenderer({ canvas, logarithmicDepthBuffer: true, trackTimestamp: true, requiredLimits: AL && { maxStorageBufferBindingSize: AL.maxStorageBufferBindingSize, maxBufferSize: AL.maxBufferSize } }); // the tracer packs all scene geometry into storage buffers, past the 128 MB default
await renderer.init();
renderer.shadowMap.enabled = true; renderer.autoClear = false;
const scene = new THREE.Scene(), overlay = new THREE.Scene(), objs = new THREE.Group(); scene.add(objs);
const sky = new GradientEquirectTexture(256); sky.mapping = THREE.EquirectangularReflectionMapping;
scene.background = scene.environment = sky;
const sun = new THREE.DirectionalLight(); sun.castShadow = true; Object.assign(sun.shadow.camera, { left: -60, right: 60, top: 60, bottom: -60, far: 600 });
sun.shadow.mapSize.set(4096, 4096); sun.shadow.bias = -.0005; sun.shadow.normalBias = .03; sun.shadow.radius = 3; scene.add(sun, sun.target);
const ecam = new THREE.PerspectiveCamera(50, 1, .5, 3000); ecam.position.set(30, 22, 40);
const pcam = new PhysicalCamera(50, 1, .05, 3000); scene.add(pcam);
const camProxy = new THREE.PerspectiveCamera(50, 1, .3, 6), camHelper = new THREE.CameraHelper(camProxy); overlay.add(camHelper);
// top view: orthographic, north (-z) up; up = -z keeps OrbitControls off its pole
const tcam = new THREE.OrthographicCamera(-1, 1, 1, -1, 1, 1500); tcam.up.set(0, 0, -1); tcam.position.set(0, 600, -20);
// pointer surfaces over the canvas: one per viewport, so controls and picking get the right camera and rect
const sL = $('sL'), sR = $('sR');
const ctlE = new OrbitControls(ecam, sL), ctlC = new OrbitControls(pcam, sL), ctlT = new OrbitControls(tcam, sL);
if (location.hash === '#dev') window.fs = { ecam, pcam, ctlE, ctlC, S: () => S, AOP: () => AOP, renderer, scene }; // inspection hook for close-up checks
ctlE.target.set(0, 2, -20); ctlT.target.set(0, 0, -20); Object.assign(ctlT, { enableRotate: false, screenSpacePanning: true, minZoom: .05, maxZoom: 40 }); for (const c of [ctlE, ctlC, ctlT]) c.mouseButtons = { LEFT: null, MIDDLE: c === ctlT ? THREE.MOUSE.PAN : THREE.MOUSE.ROTATE, RIGHT: THREE.MOUSE.PAN };
ctlE.enableDamping = ctlC.enableDamping = ctlT.enableDamping = true; ctlC.enabled = ctlT.enabled = false;
const tc = new TransformControls(ecam, sL); overlay.add(tc.getHelper());
const live = () => mode === 'edit' && S.render.live && view === 'cam', traced = () => mode === 'render' || live();
let wake = 0, active = ecam, mode = 'edit', pt = null, sel = null, view = '3d', prevView = '3d', VP = { L: [0, 0, 1, 1] }, guides = false, uidN = 0;

// ---------- terrain ----------
// snow, 3 × 2048² procedural maps. snowN (tile 3 m, 1.5 mm/texel): wind ripples/sastrugi (normTex lows, upsampled) + clumps + grains.
// Crystals (tile 1.5 m, 0.7 mm/texel): ~10% of the surface is 0.5-2 mm ice plates, mostly lying flat, each texel a facet; they live
// only in a sparse clearcoat layer (snowF = facet normals, snowC: R = coat, G = roughness) so they glint toward sun/sky without
// greying the diffuse snow. Sparse discrete microfacets as in Wang & Bowles 2016 "A Robust and Flexible Real-Time Sparkle Effect"
// and Zirr & Kaplanyan 2016. snowC has no mips: far off, lone crystals keep glinting in the sun's mirror direction instead of fading
const [snowN, snowF, snowC, snowA] = (() => {
 const N = 2048, M = N - 1, px = 3 / N, r = mul(4242), lo = normTex(256, (n, u, v) => n(1, 1) * .18 + n(2, 2) * .12 + (1 - Math.abs(n(3, 3))) ** 2 * .3 + n(5, 5) * .17 + n(9, 9) * .08 + (1 - Math.abs(n(2, 7))) ** 3 * .14 + (1 - Math.abs(n(25, 25))) ** 4 * .05 + n(40, 40) * .025, 1).userData.h;
 const h = new Float32Array(N * N), w = Float32Array.from(h, () => r()), fn = new Float32Array(N * N * 3), cm = new Uint8Array(N * N * 2), id = (i, j) => (j & M) * N + (i & M);
 for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) { // bilinear 256 -> 2048 + clumps (3x3 blur of w, ~4 mm) + single-texel grains
  const x = i / 8, y = j / 8, x0 = x | 0, y0 = y | 0, fx = x - x0, fy = y - y0, L = (a, b) => lo[(b & 255) * 256 + (a & 255)];
  let b = 0; for (let v = -1; v <= 1; v++) for (let u = -1; u <= 1; u++) b += w[id(i + u, j + v)];
  h[j * N + i] = ((L(x0, y0) * (1 - fx) + L(x0 + 1, y0) * fx) * (1 - fy) + (L(x0, y0 + 1) * (1 - fx) + L(x0 + 1, y0 + 1) * fx) * fy) * .04 + (b / 9 - .5) * .002 + (w[id(i * 7 + 3, j * 5 + 1)] - .5) * .0007;
 }
 for (let c = N * N * .1 / 4; c-- > 0;) { // tilt tail to ~60°, per-texel facet jitter, coat roughness .1-.27
  const x = r() * N, y = r() * N, R = .7 + r() ** 3 * 1.8, t = Math.acos(1 - r() ** 2 * .5), p = r() * 6.2832, k = 150 + r() * 105 | 0, g = 26 + r() * 44 | 0;
  for (let v = Math.floor(y - R); v <= y + R; v++) for (let u = Math.floor(x - R); u <= x + R; u++) if ((u + .5 - x) ** 2 + (v + .5 - y) ** 2 <= R * R) { const q = id(u, v), T = t + (r() - .5) * .25, P = p + (r() - .5) * .5; fn.set([Math.sin(T) * Math.cos(P), Math.sin(T) * Math.sin(P), Math.cos(T)], q * 3); cm[q * 2] = k; cm[q * 2 + 1] = g; }
 }
 const C = [0, 1, 2].map(() => Object.assign(document.createElement('canvas'), { width: N, height: N })), [a, f, d] = C.map(c => c.getContext('2d').createImageData(N, N)), e = v => v * 127.5 + 127.5;
 for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
  const q = j * N + i, o = q * 4, nx = (h[id(i - 1, j)] - h[id(i + 1, j)]) / (2 * px), ny = (h[id(i, j - 1)] - h[id(i, j + 1)]) / (2 * px), l = Math.hypot(nx, ny, 1), k = cm[q * 2];
  a.data.set([e(nx / l), e(ny / l), e(1 / l), 255], o); f.data.set(k ? [e(fn[q * 3]), e(fn[q * 3 + 1]), e(fn[q * 3 + 2]), 255] : [128, 128, 255, 255], o); d.data.set([k, k ? cm[q * 2 + 1] : 255, 0, 255], o);
 }
 const A = Object.assign(document.createElement('canvas'), { width: 256, height: 256 }), ad = A.getContext('2d').createImageData(256, 256), al = normTex(256, (n, u, v) => n(1, 1) * .45 + n(2, 3) * .3 + n(5, 4) * .15 + n(11, 9) * .1, 1).userData.h, [l0, l1] = al.reduce(([a, b], x) => [Math.min(a, x), Math.max(b, x)], [1e9, -1e9]);
 for (let q = 0, rs = mul(77), al2 = normTex(256, n => n(3, 3) * .6 + n(13, 11) * .4, 3).userData.h; q < 65536; q++) { const t = (al[q] - l0) / (l1 - l0 || 1), sp = rs() < .003 ? .5 + rs() * .3 : 1, v = (.84 + .13 * t + .03 * Math.min(1, Math.max(0, (al2[q] - .08) / .06))) * sp; ad.data.set([Math.min(255, v * 255 * (.97 + .03 * t) * (sp < 1 ? 1.08 : 1)) | 0, v * 255 * (.985 + .015 * t) | 0, v * 255 * (sp < 1 ? .9 : 1) | 0, 255], q * 4); } // sharp-edged crust patches, needle/bark specks
 A.getContext('2d').putImageData(ad, 0, 0); C.push(A);
 return C.map((c, i) => { if (i === 3) { const t = new THREE.CanvasTexture(c); Object.assign(t, { wrapS: THREE.RepeatWrapping, wrapT: THREE.RepeatWrapping, colorSpace: THREE.SRGBColorSpace }); t.repeat.setScalar(300 / 7.37); return t; } c.getContext('2d').putImageData([a, f, d][i], 0, 0); const t = new THREE.CanvasTexture(c); Object.assign(t, { wrapS: THREE.RepeatWrapping, wrapT: THREE.RepeatWrapping, colorSpace: THREE.NoColorSpace, anisotropy: 16 }); t.repeat.setScalar(i ? 600 : 300); if (i > 1) Object.assign(t, { generateMipmaps: false, minFilter: THREE.LinearFilter }); return t; });
})(), snowMat = new THREE.MeshPhysicalMaterial({ vertexColors: true, color: '#f3f5f8', map: snowA, roughness: .85, sheen: .35, sheenRoughness: .7, sheenColor: '#dde8f3', normalMap: snowN, clearcoat: 1, clearcoatMap: snowC, clearcoatRoughness: 1, clearcoatRoughnessMap: snowC, clearcoatNormalMap: snowF });
// 'Snow texture' slider: 0 = smooth fresh powder, 1 = default wind-worn crust, >1 = rougher
const snowLook = () => { const k = S.terrain.tex ?? 1; snowMat.normalScale.setScalar(k); snowMat.clearcoat = Math.min(1, k); snowMat.map = k > .05 ? TEX.snow.map ?? snowA : null; snowMat.needsUpdate = true; };
// external textures (assets/manifest.json or Import): slot -> { map, normalMap, roughnessMap }. Ice takes normal/roughness only (its map is the edge mask)
const TEX = { snow: {}, bark: {}, ice: {} }, REP = { snow: [300, 300], bark: [2, 6], ice: [40, 40] }, MODELS = new Map(); let rebT;
function setTex(slot, ch, url) {
 if (slot === 'ice' && ch === 'map') return;
 new THREE.TextureLoader().load(url, t => {
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(...REP[slot]); if (ch === 'map') t.colorSpace = THREE.SRGBColorSpace;
  TEX[slot][ch] = t; if (slot === 'snow') { snowMat[ch] = t; snowMat.needsUpdate = true; }
  clearTimeout(rebT); rebT = setTimeout(buildTerrain, 150); // one rebuild per batch of textures
 });
}
const ripple = normTex(256, (n, u, v) => n(4, 5) * .5 + n(9, 11) * .3 + n(17, 19) * .2, 1.5); ripple.repeat.set(40, 40);
const wind = (() => { const n = createNoise2D(mul(91)), N = 256, c = Object.assign(document.createElement('canvas'), { width: N, height: N }), x = c.getContext('2d'), d = x.createImageData(N, N), T = 6.2832;
 for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) { const a = i / N * T, b = j / N * T, v = n(Math.cos(a) * 1.2 + Math.sin(b) * .7, Math.sin(a) * 1.2 + Math.cos(b) * .9) * .6 + n(i / 20, j / 20) * .4, k = 255 * (.08 + .92 * sstep(-.1, .6, v)) | 0; d.data.set([k, k, k, 255], (j * N + i) * 4); }
 x.putImageData(d, 0, 0); const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(2, 2); return t; })(); // cat's paws: calm streaks vs ruffled patches
const waterMat = new THREE.MeshPhysicalMaterial({ roughness: .02, ior: 1.33, metalness: 0, normalMap: ripple, roughnessMap: wind });
const terrain = new THREE.Mesh(new THREE.BufferGeometry(), snowMat), water = new THREE.Mesh(new THREE.BufferGeometry(), waterMat);
terrain.receiveShadow = water.receiveShadow = true; scene.add(terrain, water);
// elevation map (editor only): height tint + contour lines from the live grid, so sculpted hills read at a glance
const EV = { on: false, step: 0, cur: 0 }, evC = Object.assign(document.createElement('canvas'), { width: 1024, height: 1024 }), evTex = new THREE.CanvasTexture(evC);
evTex.colorSpace = THREE.SRGBColorSpace; evTex.anisotropy = 8; const evMat = new THREE.MeshStandardMaterial({ map: evTex, roughness: 1 }); let evT = 0;
const RAMP = [[0, [40, 92, 128]], [.2, [64, 128, 84]], [.45, [176, 172, 92]], [.7, [150, 104, 70]], [1, [248, 248, 248]]];
function drawElev() {
 const A = terrain.geometry.attributes.position?.array, n = 1024, s = 300 / (n - 1), Hs = new Float32Array(n * n); if (!A) return;
 for (let j = 0; j < n; j++) { const gz = j * s, k = Math.min(299, gz | 0), fz = gz - k; for (let i = 0; i < n; i++) { const gx = i * s, c = Math.min(299, gx | 0), fx = gx - c, a = (k * 301 + c) * 3 + 1;
  Hs[j * n + i] = (A[a] * (1 - fx) + A[a + 3] * fx) * (1 - fz) + (A[a + 903] * (1 - fx) + A[a + 906] * fx) * fz; } }
 let lo = 1e9, hi = -1e9; for (const h of Hs) { lo = Math.min(lo, h); hi = Math.max(hi, h); }
 const st = EV.cur = EV.step || [.25, .5, 1, 2, 5, 10, 20, 50].find(v => (hi - lo) / v <= 30) || 100, x = evC.getContext('2d'), im = x.createImageData(n, n), d = im.data;
 for (let q = 0; q < n * n; q++) {
  const h = Hs[q], t = (h - lo) / (hi - lo || 1), j = RAMP.findIndex(e => e[0] >= t), [t1, c1] = RAMP[Math.max(1, j)], [t0, c0] = RAMP[Math.max(1, j) - 1], f = (t - t0) / (t1 - t0);
  // anti-aliased contour: distance to the nearest line in pixels = height gap / slope per pixel
  const i = q % n, gx = Hs[q + (i < n - 1 ? 1 : 0)] - Hs[q - (i > 0 ? 1 : 0)], gz = Hs[Math.min(q + n, n * n - 1)] - Hs[Math.max(q - n, 0)], fr = h / st, k = Math.round(fr), mj = k % 5 === 0;
  const w = Math.max(0, Math.min(1, (mj ? 1.6 : 1.1) - Math.abs(fr - k) * st / (Math.hypot(gx, gz) / 2 + 1e-4))), m = 1 - w * (mj ? .75 : .45);
  for (let ch = 0; ch < 3; ch++) d[q * 4 + ch] = (c0[ch] + (c1[ch] - c0[ch]) * f) * m; d[q * 4 + 3] = 255;
 }
 x.putImageData(im, 0, 0); evTex.needsUpdate = true;
}
function evApply() { terrain.material = EV.on && mode !== 'render' ? evMat : snowMat; if (EV.on) drawElev(); } const shore = new THREE.Group(); scene.add(shore);
// sculpted offsets on the 301×301 terrain grid (3 m cells), saved as base64 Int16 centimetres in S.terrain.sculpt
const N1 = 301; let SC = new Float32Array(N1 * N1), scKey = '';
const scAt = (x, z) => { const gx = (x + 450) / 3, gz = (z + 450) / 3, i = Math.floor(gx), k = Math.floor(gz); if (i < 0 || k < 0 || i >= 300 || k >= 300) return 0; const fx = gx - i, fz = gz - k, a = k * N1 + i; return (SC[a] * (1 - fx) + SC[a + 1] * fx) * (1 - fz) + (SC[a + N1] * (1 - fx) + SC[a + N1 + 1] * fx) * fz; };
function scEnc() { const q = Int16Array.from(SC, v => Math.round(v * 100)); if (q.every(v => !v)) return ''; const b = new Uint8Array(q.buffer); let t = ''; for (let i = 0; i < b.length; i += 8192) t += String.fromCharCode(...b.subarray(i, i + 8192)); return btoa(t); }
function scDec(t) { SC = new Float32Array(N1 * N1); if (!t) return; const q = new Int16Array(Uint8Array.from(atob(t), c => c.charCodeAt(0)).buffer); q.forEach((v, i) => SC[i] = v / 100); }
// lake radius per direction: a wobbling, irregular bank instead of a perfect circle
const lakeRad = (T, x, z) => { const a = Math.atan2(z - T.lakeZ, x - T.lakeX), c = Math.cos(a), s = Math.sin(a); return T.lakeR * (1 + .07 * noise(c * 1.6 + 50, s * 1.6) + .025 * noise(c * 6 + 80, s * 6)); };
function H(x, z) {
 const T = S.terrain, k = T.scale; let h = (noise(x * k, z * k) * .7 + noise(x * k * 2.7 + 9, z * k * 2.7) * .3) * T.hills;
 if (T.lake) { const d = Math.hypot(x - T.lakeX, z - T.lakeZ), L = lakeRad(T, x, z), s = 1 - sstep(L * .85, L * 1.25, d), ring = 1 - sstep(L * 1.2, L * 1.8, d); h += (Math.max(h, .4) - h) * ring; h = h * (1 - s) - 2.5 * s;
  h += .35 * Math.exp(-(((d - L * 1.24) / 1.6) ** 2)) * (.4 + .6 * sstep(-.4, .5, noise(x / 5 + 3, z / 5))); } // wind-built cornice lip along the bank, broken in places
 if (T.drifts) { const a = x * .87 + z * .5, b = z * .87 - x * .5; h += T.drifts * (.07 * noise(a / 7 + 5, b / 20) + .03 * noise(a / 3.5, b / 9 + 2)) * (T.lake ? sstep(T.lakeR * 1.1, T.lakeR * 1.4, Math.hypot(x - T.lakeX, z - T.lakeZ)) : 1); h += T.drifts * .5 * (1 - Math.abs(noise(a / 25 + 71, b / 80))) ** 2 * sstep(-.3, .5, noise(x / 90 + 31, z / 90)) * (T.lake ? sstep(T.lakeR * 1.1, T.lakeR * 1.6, Math.hypot(x - T.lakeX, z - T.lakeZ)) : 1); }
 return h + scAt(x, z);
}
function buildTerrain() {
 snowLook();
 const T = S.terrain; noise = createNoise2D(mul(T.seed * 7919)); if (T.sculpt !== scKey) { scDec(T.sculpt); scKey = T.sculpt; }
 const g = new THREE.PlaneGeometry(900, 900, 300, 300).rotateX(-Math.PI / 2), p = g.attributes.position;
 for (let i = 0; i < p.count; i++) p.setY(i, H(p.getX(i), p.getZ(i)));
 g.setAttribute('color', new THREE.Float32BufferAttribute(Array.from({ length: p.count }, (_, i) => { const x = p.getX(i), z = p.getZ(i), h0 = p.getY(i), c = 1 - .06 * sstep(.2, .7, noise(x / 9 + 13, z / 9 - 7)) - .035 * sstep(.3, .8, noise(x / 3.5 + 40, z / 3.5));
  const hv = sstep(.03, .3, H(x + 3, z) + H(x - 3, z) + H(x, z + 3) + H(x, z - 3) - 4 * h0); let col = [c * (1 - .07 * hv), c * (1 - .045 * hv), c * (1.01 - .01 * hv)]; // hollows hold soft blue-grey shade
  if (T.lake) { const d = Math.hypot(x - T.lakeX, z - T.lakeZ), L = lakeRad(T, x, z); if (d > L * .8 && d < L * 1.35) { const sl = Math.hypot(H(x + 1.5, z) - H(x - 1.5, z), H(x, z + 1.5) - H(x, z - 1.5)) / 3, k = sstep(.18, .4, sl) * sstep(-.2, .45, noise(x / 4 + 61, z / 4)) * .8; col = col.map((v, j) => v + ([.3, .26, .21][j] - v) * k); } } // bare soil on the steep, wind-scoured bank
  return col; }).flat(), 3)); // wind-packed greyer slabs, breaks the texture repeat
 g.userData.base = Float32Array.from(p.array); terrain.geometry.dispose(); terrain.geometry = g; carve();
 water.visible = T.lake; water.geometry.dispose(); water.geometry = new THREE.CircleGeometry(T.lakeR * 1.22, 128).rotateX(-Math.PI / 2);
 water.position.set(T.lakeX, -.8, T.lakeZ);
 waterMat.color.setScalar(.02 + (1 - T.mirror) * .08); waterMat.roughness = .03 + (1 - T.mirror) * .25; waterMat.normalScale.setScalar(T.ripples * .35);
 clear(shore); if (T.lake) buildShore(T);
 objs.children.forEach(o => { ground(o); build(o); }); if (S.fog) applyFog();
}

// terrain height exactly as the 3 m triangle grid renders it, so patches sit flush on it
function Ht(x, z) {
 const gx = (x + 450) / 3, gz = (z + 450) / 3, ix = Math.floor(gx), iz = Math.floor(gz), fx = gx - ix, fz = gz - iz, b = terrain.geometry.userData.base, h = (i, k) => b?.[(k * 301 + i) * 3 + 1] ?? H(-450 + i * 3, -450 + k * 3);
 return fx + fz <= 1 ? h(ix, iz) + (h(ix + 1, iz) - h(ix, iz)) * fx + (h(ix, iz + 1) - h(ix, iz)) * fz
  : h(ix + 1, iz + 1) + (h(ix, iz + 1) - h(ix + 1, iz + 1)) * (1 - fx) + (h(ix + 1, iz) - h(ix + 1, iz + 1)) * (1 - fz);
}
// sink terrain vertices under each footprint patch; only vertices a full cell inside the patch, so every moved triangle stays covered
function carve() {
 const g = terrain.geometry, p = g.attributes.position, b = g.userData.base; if (!b) return;
 p.array.set(b); const v = new THREE.Vector3();
 for (const o of objs.children) for (const r of o.userData.rects ?? []) {
  const inv = o.matrixWorld.clone().invert();
  for (let i = 0; i < p.count; i++) {
   const x = b[i * 3], z = b[i * 3 + 2]; if (Math.abs(x - o.position.x) > r.R || Math.abs(z - o.position.z) > r.R) continue;
   v.set(x, 0, z).applyMatrix4(inv); if (v.x > r.x0 + 4.3 && v.x < r.x1 - 4.3 && v.z > r.z0 + 4.3 && v.z < r.z1 - 4.3) p.setY(i, b[i * 3 + 1] - .4);
  }
 }
 // planar world-XZ UVs (matches tree wells / bough snow); per-row arc-length UVs sheared and left a seam cross through the centre lines
 const uv = g.attributes.uv; for (let i = 0; i < p.count; i++) uv.setXY(i, .5 + b[i * 3] / 900, .5 - b[i * 3 + 2] / 900);
 uv.needsUpdate = true; p.needsUpdate = true; g.computeVertexNormals(); g.computeBoundingSphere(); g.boundsTree = null; warmBVH(); if (EV.on) drawElev();
}

// conifer (spruce/fir habit, after infinigen's pine config): straight high-momentum leader ending in a bare spike, whorls of 4-6 near-horizontal
// limbs every 35-60 cm, limb length shrinking ~linearly to the top (cone), limbs sag then turn up at the tip; flat 2nd-order shoots alternate
// left/right in the horizontal plane and carry the needle cards, so foliage forms flat shelves with gaps between whorls instead of round puffs.
// lf per card vertex = [depth in the crown 0 core..1 outer, tip 0..1, random]; lumps = snow rest points on the shelves [x, y, z, width, yaw]
// spruce shoot sprite for the conifer cards: twig up the middle (v = base..tip), dense needles angled ~50 deg forward on both sides plus
// foreshortened ones over the twig; thick enough that alpha coverage survives the mip chain (thin needles vanish under alphaTest far off)
const snowTw = (x, n, r, k = 1) => { const tw = needleTex().userData.tw; for (let i = 0; i < n; i++) { const [x0, y0, x1, y1] = tw[r() * tw.length | 0], t = r(), an = Math.atan2(y1 - y0, x1 - x0), px = x0 + (x1 - x0) * t, py = y0 + (y1 - y0) * t;
 for (let q = 0, m = 2 + r() * 4 | 0; q < m; q++) { const R = (1.5 + r() ** 2 * 4.5) * k, d = (r() - .5) * 14 * k, cx = px + Math.cos(an) * d + (r() - .5) * 3, cy = py + Math.sin(an) * d - R * .4 + (r() - .5) * 3, e = .45 + r() * .3;
  x.fillStyle = '#b9c4d2'; x.beginPath(); x.ellipse(cx, cy + R * .35, R * 1.6, R * e, an, 0, 6.283); x.fill(); x.fillStyle = '#f5f7fa'; x.beginPath(); x.ellipse(cx, cy, R * 1.45, R * e * .85, an, 0, 6.283); x.fill(); } } };
const cvTex = c => { const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return t; }, SNT = new Map();
const snowNeedleTex = col => SNT.get(col) ?? SNT.set(col, (() => { // far: snow caught among the needles of exposed sprays
 const n = needleTex().userData.cv, c = Object.assign(document.createElement('canvas'), { width: n.width, height: n.height }), x = c.getContext('2d');
 x.drawImage(n, 0, 0); x.globalCompositeOperation = 'multiply'; x.fillStyle = new THREE.Color(col).multiplyScalar(1.25).getStyle(); x.fillRect(0, 0, c.width, c.height);
 x.globalCompositeOperation = 'destination-in'; x.drawImage(n, 0, 0); x.globalCompositeOperation = 'source-over'; snowTw(x, 560, mul(707), needleTex().userData.k); return coverTex(c, .2, 4); })()).get(col);
let SCT; const snowCardTex = () => SCT ??= (() => { const n = needleTex().userData.cv, c = Object.assign(document.createElement('canvas'), { width: n.width, height: n.height }); snowTw(c.getContext('2d'), 880, mul(808), 1.3 * needleTex().userData.k); return coverTex(c, .5, 4); })(); // near: real clumps sitting on the sprays
// scanned rock (Poly Haven rock_boulder_dry, CC0) on box-projected uv (2.2 tiles per rock unit); arm: R = ao, G = roughness. Vertex colour only tints it
let RT; const rockMat = () => RT ??= (() => { const L = (ch, srgb) => { const t = new THREE.TextureLoader().load(`assets/textures/rock_boulder_dry_${ch}_1k.jpg`); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace; t.anisotropy = 8; return t; }, a = L('arm');
 return { map: L('diff', 1), normalMap: L('nor_gl'), normalScale: new THREE.Vector2(1.5, 1.5), aoMap: a, roughnessMap: a, roughness: 1 }; })();
const snowTwig = url => { const t = new THREE.CanvasTexture(Object.assign(document.createElement('canvas'), { width: 1, height: 1 })); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
 new THREE.ImageLoader().load(url, im => { const w = im.width >> 1, h = im.height >> 1, c = Object.assign(document.createElement('canvas'), { width: w, height: h }), x = c.getContext('2d'); x.drawImage(im, 0, 0, w, h);
  const D = x.getImageData(0, 0, w, h), d = D.data, A = new Uint8Array(w * h).map((_, i) => d[i * 4 + 3]);
  for (let y = 3; y < h - 3; y++) for (let i = y * w, e = i + w; i < e; i++) { if (Math.sin(i % w * .021 + Math.sin(y * .017) * 3) + Math.sin(y * .029 + Math.sin(i % w * .013) * 2) < -.45) continue; // wind-cleared gaps
   const top = A[i] > 127 && (A[i - w] < 128 || A[i - 2 * w] < 128 || A[i - 3 * w] < 128), cap = A[i] < 128 && (A[i + w] > 127 || A[i + 2 * w] > 127);
   if (top || cap) { const v = 192 + (i * 7919 % 19); d.set([v, v + 5, v + 11, 255], i * 4); } }
  x.putImageData(D, 0, 0); t.image = c; t.needsUpdate = true; dirty('scene'); }); return t; };
let TSNOW; const TWT = {}, twigTex = (sp, sn) => TWIG[sp] && (TWT[(TWIG[sp].f ?? sp) + (sn ? '+' : '')] ??= (() => {
 const n = TWIG[sp].f ?? sp.toLowerCase(), L = (f, srgb) => { if (sn && f === '2k') return snowTwig(`assets/textures/${n}_twigs_2k.webp`); const t = new THREE.TextureLoader().load(`assets/textures/${n}_twigs_${f}.${f === '2k' ? 'webp' : 'jpg'}`); t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace; t.anisotropy = 8; return t; };
 return new THREE.MeshStandardMaterial({ vertexColors: true, map: L('2k', 1), normalMap: L('nor_gl_2k'), alphaTest: .5, side: THREE.DoubleSide, roughness: .9 });
})());
await Promise.all(Object.keys(SCANA).map(async sp => { try {
 const im = await new THREE.ImageLoader().loadAsync(`assets/textures/${SCAN[sp]}_arm_1k.jpg`), w = 128, h = 256, c = Object.assign(document.createElement('canvas'), { width: w, height: h }), x = c.getContext('2d'); x.drawImage(im, 0, 0, w, h);
 const d = x.getImageData(0, 0, w, h).data, ry = RY[sp] ?? .7; HGT[sp] = (u, v) => d[(((h - 1 - (v * ry % 1 + 1) % 1 * h) | 0) * w + ((u % 1 + 1) % 1 * w | 0)) * 4 + 2] / 255;
} catch (e) { console.warn('bark height', sp, e); } }));
const BARK = {}, barkTex = sp => BARK[sp] ??= sp === 'Aspen' ? whiteBark() : (() => {
 const [f, k, s, tint] = {
  Oak: [(n, u, v) => sstep(.05, .4, Math.abs(n(8, 1.5))) * (.7 + .3 * sstep(.1, .4, Math.abs(n(4, 9)))) + .1 * n(40, 15), 7, 1.6, [1, .97, .93]],
  Aspen: [(n, u, v) => .55 + .12 * n(3, 2) + .06 * n(16, 6) - .55 * sstep(.55, .8, n(5, 70)), 3, .7, [1, 1, .98]],
  Beech: [(n, u, v) => .58 + .1 * n(3, 2) + .05 * n(18, 7) - .2 * sstep(.6, .8, n(4, 30)), 2, .5, [1, 1, 1.03]],
  Hornbeam: [(n, u, v) => .5 + .18 * n(12, 1.2) + .06 * n(36, 9), 3, .7, [1, 1, 1.02]],
  Pine: [(n, u, v) => .15 + .7 * sstep(.15, .35, Math.abs(n(5, 2))) * sstep(.1, .3, Math.abs(n(3, 6))) + .15 * n(40, 20), 6, 1.5, [1, .88, .8]],
 }[sp] ?? [(n, u, v) => .6 * (1 - Math.abs(n(9, 2))) ** 2 + .25 * Math.abs(n(22, 7)) + .15 * n(60, 18), 7, 1.5, [1, 1, .97]];
 const N = 512, nt = normTex(N, f, k), h = nt.userData.h, c = Object.assign(document.createElement('canvas'), { width: N, height: N }), x = c.getContext('2d'), id = x.createImageData(N, N);
 for (let q = 0; q < N * N; q++) { const m = sp === 'Aspen' ? .2 + .9 * h[q] : .45 + .6 * h[q]; id.data.set([...tint.map((t, d) => Math.min(255, m * (d ? t ** h[q] : 1) * 255) | 0), 255], q * 4); }
 x.putImageData(id, 0, 0); const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.NoColorSpace; nt.repeat.set(2, 1.5); t.repeat.set(2, 1.5); return { n: nt, c: t, s }; // linear: a plain multiplier on the bark colour
})();
// ---------- distance LOD ----------
// geometry simplified with meshoptimizer (cached per geometry+ratio); each instanced geometry gets 3 InstancedMeshes (full/30%/8%) and applyLOD rebuckets its instance matrices by camera distance
await MeshoptSimplifier.ready;
function lodRec(L, cp) {
 const f = S.cam.focal / 35 * (L.k ?? 1), d1 = (25 * f) ** 2, d2 = (80 * f) ** 2, B = [[], [], []]; L.par.updateWorldMatrix(true, false);
 L.M.forEach((m, i) => { const d = cp && S.render.lod && !(L.k && mode === 'render') ? lodV.setFromMatrixPosition(m).applyMatrix4(L.par.matrixWorld).distanceToSquared(cp) : 0, l = d < d1 ? 0 : d < d2 ? 1 : 2; if (l === 2 && L.thin && ((i * 2654435761) >>> 0) / 4294967296 >= .4) return; B[l].push(i); });
 L.ms.forEach((im, l) => { const b = B[l]; im.geometry = b.length && l ? L.G[l] ??= (L.lod ?? lodGeo)(L.geo, LODK[l], L.thin) : L.geo; b.forEach((i, j) => { im.setMatrixAt(j, L.M[i]); L.C && im.setColorAt(j, L.C[i]); }); im.instanceMatrix.needsUpdate = true; if (im.instanceColor) im.instanceColor.needsUpdate = true; im.count = b.length; im.visible = !!b.length; im.computeBoundingSphere(); });
}
// o: k = distance scale, raster only (the trace gets level 0), C = instance colours, lod = simplifier
function lodInst(par, geo, mat, M, thin, o) {
 const ms = LODK.map(() => { const im = new THREE.InstancedMesh(geo, mat, M.length); im.castShadow = im.receiveShadow = true; par.add(im); return im; }), L = { ms, M, par, geo, thin, G: [geo], ...o };
 ms[0].userData.lod = L; lodRec(L, null);
}
let lodAt = 0, lodP = null;
function applyLOD(cam) { const cp = cam.getWorldPosition(new THREE.Vector3()); lodP = cp.clone(); scene.traverse(o => o.userData.lod && lodRec(o.userData.lod, cp)); warmBVH(); }
// editor: re-bucket from the viewing camera (top view uses the render camera) when it moved, at most every 500 ms
function lodTick(t) { if (t - lodAt < 500) return; const c = active === tcam ? pcam : active, p = c.getWorldPosition(lodV); if (lodP && p.distanceTo(lodP) < 2) return; lodAt = t; applyLOD(c); }
// instance 8 variants of a prop at world points [x, z, scale], sunk slightly into the snow
const WLEAN = new THREE.Vector3(.87, 0, .5);
function scatterInto(parent, type, color, snow, seed, pts) {
 const gr = type === 'dry grass', V = gr ? 24 : 8, G = [...Array(V)].map((_, i) => propGeo(type, seed + i * 31, snow, gr && i >= 18, color)), M = G.map(() => []), MG = gr && G.map((_, i) => i < 18 ? moundGeo(mul(seed * 5 + i)) : null), r = mul(seed * 17 + 9), inv = parent.matrixWorld.clone().invert(), q = new THREE.Quaternion(), Y = new THREE.Vector3(0, 1, 0), X = new THREE.Vector3(1, 0, 0), v = new THREE.Vector3();
 const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .95, side: type === 'dry grass' || type === 'reeds' ? THREE.DoubleSide : THREE.FrontSide, ...(type === 'rocks' && rockMat()) }), smat = (gr || type === 'rocks') && Object.assign(snowMat.clone(), { vertexColors: false });
 pts.forEach(([x, z, sc], i) => { v.set(x, H(x, z) - .03, z).applyMatrix4(inv); q.setFromAxisAngle(Y, r() * 6.283).premultiply(new THREE.Quaternion().setFromAxisAngle(X, (r() - .5) * .25)); if (type === 'reeds') q.premultiply(new THREE.Quaternion().setFromAxisAngle(WLEAN, .06 + r() * .16)); /* reeds all lean downwind */ M[gr ? (r() < .25 ? 18 + (r() * 6 | 0) : r() * 18 | 0) : i % V].push(new THREE.Matrix4().compose(v, q, new THREE.Vector3().setScalar(sc * (.6 + r() * .8)))); });
 G.forEach((g, i) => { if (!M[i].length) return; for (const [gg, mm] of [[g, mat], ...(MG?.[i] ? [[MG[i], smat]] : []), ...(g.userData.snow ? [[g.userData.snow, smat]] : [])]) lodInst(parent, gg, mm, M[i], gr || type === 'reeds'); });
}
// lake shore: clustered reeds on the waterline plus a frozen rim with a ragged inner edge
function buildShore(T) {
 const r = mul(T.seed * 3 + 1), R = T.lakeR;
 const edge = a => { for (let d = R * .7; d < R * 1.8; d += .25) if (H(T.lakeX + Math.cos(a) * d, T.lakeZ + Math.sin(a) * d) > -.75) return d; return R; };
 // reeds in dense clumps of 6-40 stems with open gaps between; each clump its own height, stems mixed straw / grey-brown / pale
 const RC = ['#a38d68', '#857257', '#bba67f'], P3 = RC.map(() => []);
 for (let n = 0; n < T.reeds;) { const a0 = r() * 6.283, k = 6 + r() ** 1.5 * 34 | 0, sp = .4 + r() * 1.4, d0 = edge(a0) + (r() - .4) * 1.4, hc = .6 + r() * .7;
  for (let j = 0; j < k && n < T.reeds; j++, n++) { const a = a0 + (r() - .5) * sp / d0 * 2, d = d0 + (r() - .5) * sp; P3[r() < .55 ? 0 : r() < .6 ? 1 : 2].push([T.lakeX + Math.cos(a) * d, T.lakeZ + Math.sin(a) * d, hc * (.55 + r() * .7)]); } }
 P3.forEach((q, i) => q.length && scatterInto(shore, 'reeds', RC[i], 0, T.seed + i * 101, q));
 // the bank shows through: stones and dead grass where the snow lip has broken
 const SR = [], SG = []; for (let i = 0; i < T.reeds * .4; i++) { const a = r() * 6.283, d = edge(a) + .3 + r() ** 2 * 3; (r() < .45 ? SR : SG).push([T.lakeX + Math.cos(a) * d, T.lakeZ + Math.sin(a) * d, .25 + r() * .35]); }
 if (SR.length) scatterInto(shore, 'rocks', '#6d675f', .5, T.seed + 7, SR); if (SG.length) scatterInto(shore, 'dry grass', '#7a6c55', .4, T.seed + 9, SG);
 if (T.ice <= 0) return;
 const N = 1024, Ro = R * 1.3, ri = R * (1.05 - T.ice * .4) / Ro, cv = Object.assign(document.createElement('canvas'), { width: N, height: N }), x = cv.getContext('2d'), im = x.createImageData(N, N), n2 = createNoise2D(r), rv = Object.assign(document.createElement('canvas'), { width: N, height: N }), rx = rv.getContext('2d'), rm = rx.createImageData(N, N);
 for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
  const u = i / N * 2 - 1, v = 1 - j / N * 2, d = Math.hypot(u, v), a = Math.atan2(v, u), e = ri + n2(Math.cos(a) * 3, Math.sin(a) * 3) * .05 + n2(u * 25, v * 25) * .012, t = n2(u * 60, v * 60) * 12;
  const fr = sstep(-.25, .35, n2(u * 5 + 3, v * 5) + .5 * sstep(.15, 0, d - e) - .3), ck = Math.max(sstep(.02, 0, Math.abs(n2(u * 6 + 20, v * 6 - 5))) * .7, sstep(.012, 0, Math.abs(n2(u * 15 - 9, v * 15 + 4))) * .45 * sstep(-.2, .3, n2(u * 3, v * 3 + 7))), eb = sstep(.01, 0, d - e);
  const al = d > e && d < .93 + n2(Math.cos(a) * 5 + 9, Math.sin(a) * 5) * .05 + n2(u * 30, v * 30) * .015 ? 255 : 0; // frosted white vs clear dark ice, hairline cracks, a bright broken edge where the sheet ends
  im.data.set([0, 1, 2].map(c => Math.min(255, ([122, 134, 146][c] + ([230, 234, 240][c] - [122, 134, 146][c]) * fr + t) * (1 - .35 * ck) + 40 * eb)).concat(al), (j * N + i) * 4); const rg = 255 * (.1 + .6 * fr + .25 * ck) | 0; rm.data.set([rg, rg, rg, 255], (j * N + i) * 4);
 }
 x.putImageData(im, 0, 0); rx.putImageData(rm, 0, 0); const tx = new THREE.CanvasTexture(cv), trg = new THREE.CanvasTexture(rv); tx.colorSpace = THREE.SRGBColorSpace; tx.anisotropy = trg.anisotropy = 8;
 const g = new THREE.PlaneGeometry(Ro * 2, Ro * 2, 200, 200).rotateX(-Math.PI / 2), P = g.attributes.position;
 for (let q = 0; q < P.count; q++) P.setY(q, Math.max(0, H(T.lakeX + P.getX(q), T.lakeZ + P.getZ(q)) + .8));
 g.computeVertexNormals();
 const ice = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ map: tx, alphaTest: .5, roughness: 1, roughnessMap: trg, polygonOffset: true, polygonOffsetFactor: -2, ...TEX.ice }));
 ice.position.set(T.lakeX, -.75, T.lakeZ); ice.receiveShadow = true; shore.add(ice);
}
const GRAIN = (() => { const n = createNoise2D(mul(77)), g = new Float32Array(512 * 512); for (let j = 0; j < 512; j++) for (let i = 0; i < 512; i++) { const x = i / 200, z = j / 200; g[j << 9 | i] = n(x * 70, z * 70) * .0012 + n(x * 170 + 7, z * 170) * .0006; } return g; })();
const segD = (px, pz, ax, az, bx, bz) => { const dx = bx - ax, dz = bz - az, t = Math.max(0, Math.min(1, ((px - ax) * dx + (pz - az) * dz) / (dx * dx + dz * dz || 1))); return Math.hypot(px - ax - dx * t, pz - az - dz * t); };
const trailCurve = p => new THREE.CatmullRomCurve3(p.path.map(([x, z]) => new THREE.Vector3(x, 0, z)), false, 'centripetal');
// people: rigged MakeHuman figures (tools/people/, assets/people/<who>.glb), posed from the pose library (assets/people/poses.json, CC0 MakeHuman
// poses plus a few authored ones). Each (figure, pose, mirror) is baked once into plain meshes shared by every copy; old scenes' scan names map over
const PEOPLE = ['woman', 'man', 'child'], WHO0 = { claudia: 'woman', carla: 'woman', eric: 'man', winter: 'man' }, whoOf = w => WHO0[w] ?? (PEOPLE.includes(w) ? w : 'woman');
const POSES = Object.fromEntries(['stand', 'walk', 'lookup', 'lookback', 'point', 'clasp', 'hold_l', 'hold_r', 'talk', 'walk_hold_l', 'walk_hold_r'].map(k => [k, k])); // label → id; every library pose once it loads
const RIGS = new Map(), RLOAD = new Set(), PMESH = new Map(), TONE = new Map(), POSEP = loadPoses('assets/people/poses.json');
const phG = new THREE.CapsuleGeometry(.22, 1.3, 4, 8).translate(0, .87, 0), phM = new THREE.MeshStandardMaterial({ color: '#444' });
// GLBs ship as base64 .txt page files: the published page can't fetch .glb files or /_blob/ assets, only its own served types
const loadGLB = path => fetch(path + '.txt').then(r => r.ok ? r.text() : Promise.reject(new Error(r.status))).then(t => gltf.parseAsync(Uint8Array.from(atob(t), c => c.charCodeAt(0)).buffer, '')).catch(() => gltf.loadAsync(path));
const rebuildPeople = () => objs.children.filter(o => ['person', 'model'].includes(o.userData.kind)).forEach(build);
const opaque = m => Object.assign(m, { transparent: false, opacity: 1, depthWrite: true, alphaTest: 0, transmission: 0 });
// a bundled figure's rig, loaded on first use (undefined until then; null if the file has no usable skeleton)
function personRig(who) {
 const k = 'who:' + who;
 if (!RIGS.has(k) && !RLOAD.has(k) && poseLib()) { RLOAD.add(k); loadGLB(`assets/people/${who}.glb`).then(g => { g.scene.traverse(c => c.isMesh && opaque(c.material)); RIGS.set(k, makeRig(g.scene)); rebuildPeople(); }).catch(e => fail(`Could not load ${who}: ${e.message}`)); }
 return RIGS.get(k);
}
// an imported model's rig, made from its own copy so the placed originals are untouched
function modelRig(name) { const k = 'asset:' + name; if (!RIGS.has(k) && MODELS.has(name) && poseLib()) RIGS.set(k, makeRig(SkeletonUtils.clone(MODELS.get(name)))); return RIGS.get(k); }
function posed(key, rig, pose, mirror) {
 const k = key + '|' + pose + (mirror ? '|m' : '');
 if (!PMESH.has(k)) { applyPose(rig, pose, mirror); PMESH.set(k, bakePose(rig)); }
 return PMESH.get(k);
}
const personMeshes = (who, pose, mirror) => { const rig = personRig(who); return rig ? posed('who:' + who, rig, pose, mirror) : null; };
// clothing darkness: darkens a copy of the albedo atlas but keeps skin (warm hue between red and orange, moderate saturation, fairly light),
// so a dark-coated figure still has a face and hands while red, tan or brown clothing still darkens; a CPU copy, so the path tracer sees it too.
// Snaps to 0.05 steps: a slider drag makes at most 20 copies
const clamp01 = v => v < 0 ? 0 : v > 1 ? 1 : v;
const toneTex = (t, k) => { const im = t.image, w = im.width, h = im.height, c = Object.assign(document.createElement('canvas'), { width: w, height: h }), x = c.getContext('2d'); x.drawImage(im, 0, 0);
 const id = x.getImageData(0, 0, w, h), d = id.data;
 for (let i = 0; i < d.length; i += 4) {
  const r = d[i], g = d[i + 1], b = d[i + 2], mx = Math.max(r, g, b), sat = (mx - Math.min(r, g, b)) / (mx || 1), hue = (g - b) / Math.max(r - g, 1); // hue ~0 red, ~1 orange/tan
  const skin = r - g > 8 ? clamp01((hue - .12) / .1) * clamp01((.85 - hue) / .15) * clamp01((sat - .1) / .06) * clamp01((.62 - sat) / .08) * clamp01((r - 110) / 30) : 0, f = k + (1 - k) * skin;
  d[i] = r * f; d[i + 1] = g * f; d[i + 2] = b * f; }
 x.putImageData(id, 0, 0); const n = t.clone(); n.image = c; n.needsUpdate = true; return n; };
const toneMat = (m, t) => { t = Math.round(t * 20) / 20; if (!t) return m; const k = m.uuid + t; if (!TONE.has(k)) { const c = m.clone(), f = 1 - t * .85; if (m.map?.image?.width) c.map = toneTex(m.map, f); else c.color = m.color.clone().multiplyScalar(f); TONE.set(k, c); } return TONE.get(k); };
const meshGroup = (list, tone = 0, s = 1) => { if (!list) return null; const g = new THREE.Group(); for (const { geometry, material } of list) { const m = new THREE.Mesh(geometry, toneMat(material, tone)); m.castShadow = m.receiveShadow = true; g.add(m); } g.scale.setScalar(s); return g; };
function addPerson(o, who, pose, mirror, x, z, r, s, tone) {
 who = whoOf(who); const v = new THREE.Vector3(x, 0, z).applyMatrix4(o.matrixWorld); v.y = Ht(v.x, v.z); v.applyMatrix4(o.matrixWorld.clone().invert());
 let m = meshGroup(personMeshes(who, pose, mirror), tone); if (!m) { m = new THREE.Mesh(phG, phM); m.scale.setScalar(who === 'child' ? .65 : 1); } // placeholder while loading
 m.position.copy(v); m.rotation.y = r * D2R; m.scale.multiplyScalar(s); o.add(m);
}
// end grain (rings, radial checks, bark rim), wood grain normals (u along the grain, 1 tile/m), packed-snow lumps; built on first use
let PT; const propTex = () => PT ??= (() => {
 const N = 256, c = Object.assign(document.createElement('canvas'), { width: N, height: N }), x = c.getContext('2d'), id = x.createImageData(N, N), n2 = createNoise2D(mul(31));
 for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
  const u = i / N * 2 - 1, v = j / N * 2 - 1, d = Math.hypot(u, v), a = Math.atan2(v, u), w = d + n2(u * 3, v * 3) * .025 + n2(Math.cos(a) * 2, Math.sin(a) * 2) * .015;
  const late = sstep(.55, 1, Math.sin(w ** .85 * 26 * 6.283) * .5 + .5), ck = sstep(.035, 0, Math.abs(n2(Math.cos(a) * 2.5, Math.sin(a) * 2.5))) * sstep(.25, .8, d), bk = sstep(.9, .95, d);
  const t = (1 - .22 * late) * (1 - .18 * sstep(.4, 0, d)) * (1 - .6 * ck) * (.92 + .08 * n2(u * 40, v * 40));
  id.data.set([...[176, 152, 118].map((q, k) => (q * t + ([146, 142, 134][k] - q * t) * .35) * (1 - bk) + [62, 50, 40][k] * bk), 255], (j * N + i) * 4);
 }
 x.putImageData(id, 0, 0); const ring = new THREE.CanvasTexture(c); ring.colorSpace = THREE.SRGBColorSpace;
 return { ring, wood: normTex(256, (n, u, v) => n(2, 40) * .45 + n(3, 90) * .25 + n(1, 12) * .3, 3), snow: normTex(128, (n, u, v) => n(4, 4) * .6 + n(10, 10) * .4, 1.2) };
})();
const PM = { bark: G => { const b = barkTex(G.sp); return { map: b.c, normalMap: b.n, normalScale: new THREE.Vector2(b.s, b.s) }; }, wood: () => ({ normalMap: propTex().wood, normalScale: new THREE.Vector2(.8, .8) }), end: () => ({ map: propTex().ring }),
 snow: () => ({ normalMap: propTex().snow, normalScale: new THREE.Vector2(.6, .6), roughness: .8 }), rock: () => rockMat(), metal: () => ({ roughness: .5, metalness: .5 }), plain: () => ({}) };
const KIND = {
 trees: { name: 'Trees', p: { preset: 'Ash Medium', count: 1, width: 0, depth: 0, seed: 1, scale: 1, vary: .25, lean: 5, twigs: 1.3, snow: .5, well: 1, bark: '#4b4640', leaves: false, leaf: '#56604a' } },
 figure: { name: 'Figure', p: { height: 1.75, pose: 'walk', coat: 'coat', hat: false, scarf: true, color: '#1b1a19' } },
 model: { name: 'Model', p: { asset: '', scale: 1, pose: '', mirror: false } },
 person: { name: 'Person', p: { who: 'woman', pose: 'stand', mirror: false, tone: 0 } },
 scatter: { name: 'Scatter', p: { type: 'dry grass', count: 300, width: 20, depth: 10, seed: 1, scale: 1, snow: .6, color: '#7a6c55' } },
 prop: { name: 'Prop', p: { type: 'fallen log', seed: 1, scale: 1, snow: .6 } },
 trail: { name: 'Footprints', p: { length: 14, stride: .75, wander: .25, walkers: 1, seed: 1, color: '#c9d0d6', depth: .09, drag: .5, age: .15 } },
};
// terrain UV at a world point (bilinear on the arc-length UV grid), so snow meshes laid on the ground tile exactly like it
const uvAt = (x, z) => { const uv = terrain.geometry.attributes.uv, gx = Math.min(Math.max((x + 450) / 3, 0), 299.999), gz = Math.min(Math.max((z + 450) / 3, 0), 299.999), i = gx | 0, k = gz | 0, fx = gx - i, fz = gz - k, a = k * 301 + i, f = (c, j) => uv.getComponent(j, c);
 return [0, 1].map(j => (f(a, j) * (1 - fx) + f(a + 1, j) * fx) * (1 - fz) + (f(a + 301, j) * (1 - fx) + f(a + 302, j) * fx) * fz); };
// tree wells: per trunk a snow ring that sinks to bare soil/needles at the trunk, piles into a berm under the crown edge and a drift lobe
// downwind; plus fallen cones and twigs. W = [[x, z, crown radius, height]] in world space, returned geometry in o's space
let SCM, LSM = {}, WELLM, LITM;
function wellGeo(W, con, k, seed, inv) {
 const r = mul(seed), S_ = [], L = [], wa = Math.atan2(.87, -.5), RG = 12, SG = 40, C = new THREE.Color();
 for (const [x, z, cr, h] of W) {
  const Rw = Math.min(Math.max(cr * (con ? .55 : .4), .7), 4), rt = h / (con ? 70 : 90), hg = (con ? .45 : .22) * k * (.7 + r() * .6), pos = [], col = [], uv = [], id = [];
  const hm = (con ? .32 : .2) * k * (.7 + r() * .6) * Math.min(1.5, .6 + Rw * .4), surf = (px, pz, d, c) => Ht(px, pz) + .006 + hm * (1 - sstep(0, 1.55, d)) * (.5 + .5 * sstep(.04, .3, d)) * (1 + .25 * Math.max(0, c)) + hg * (1 + .5 * Math.max(0, c) ** 2) * sstep(.22, .8, d) * (1 - sstep(1, 1.5, d)) * (1 + .3 * noise(px * .9 + 17, pz * .9));
  for (let j = 0; j <= RG; j++) for (let s = 0; s < SG; s++) {
   const t = s / SG * 6.2832, c = Math.cos(t - wa), u = (j / RG) ** 1.3, rad = rt * .7 + u * (Rw * 1.55 - rt * .7), st = 1 + 1 * Math.max(0, c) ** 2, px = x + Math.cos(t) * rad * st, pz = z + Math.sin(t) * rad * st, d = rad / Rw, nz = noise(px * 2.3, pz * 2.3);
   pos.push(px, surf(px, pz, d, c), pz); uv.push(...uvAt(px, pz));
   const soil = C.setRGB(.15 + r() * .08, .11 + r() * .03, .08), m = .3 + .7 * sstep(.05, con ? .24 : .32, d + nz * .1); // only a thin, partly snow-dusted soil ring at the trunk
   C.lerp(new THREE.Color(1, 1, 1), m).multiplyScalar((con && d < 1.5 ? 1 - .12 * (1 - d / 1.5) - .14 * Math.max(0, nz - .35) : 1) * (1 - .16 * (1 - sstep(.1, .75, d + nz * .08)))); // contact shade under the crown col.push(C.r, C.g, C.b);
   if (j < RG) { const a = j * SG + s, b = j * SG + (s + 1) % SG; id.push(a, b, a + SG, b, b + SG, a + SG); }
  }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(id); g.computeVertexNormals(); S_.push(g);
  for (let n = Math.round((con ? 14 : 7) * k * (.6 + r() * .8)); n-- > 0;) {
   const t = r() * 6.2832, d = .12 + r() ** .7 * 1.2, px = x + Math.cos(t) * d * Rw, pz = z + Math.sin(t) * d * Rw, cone = con && r() < .6, s = .8 + r() * .5;
   const e = cone ? new THREE.SphereGeometry(1, 7, 5).scale(.022 * s, .022 * s, .055 * s) : new THREE.CylinderGeometry(.003, .007, .15 + r() * .45, 4).rotateX(Math.PI / 2);
   e.rotateX((r() - .5) * .4).rotateY(r() * 6.2832).translate(px, surf(px, pz, d, Math.cos(t - wa)) + (cone ? .006 : .002), pz); delete e.attributes.uv;
   const cc = cone ? [.24, .15, .085] : [.19, .145, .11]; e.setAttribute('color', new THREE.Float32BufferAttribute(Array.from({ length: e.attributes.position.count }, () => cc).flat(), 3)); L.push(e);
  }
  for (let n = Math.round((con ? 6 : 5) * k * (.4 + r() * 1.2)); n-- > 0;) { const t = r() * 6.2832, d = .5 + r() * .9, px = x + Math.cos(t) * d * Rw, pz = z + Math.sin(t) * d * Rw, s = .7 + r() * .6;
   L.push(grassGeo(r, r() < .6, .4, C.setRGB(.36 + r() * .06, .3, .21)).scale(s, s, s).rotateY(r() * 6.2832).translate(px, surf(px, pz, d, Math.cos(t - wa)), pz)); }
 }
 const out = [mergeGeometries(S_), L.length && mergeGeometries(L)].map(g => g && g.applyMatrix4(inv));
 WELLM ??= Object.assign(snowMat.clone(), { vertexColors: true }); LITM ??= new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .9 });
 return out;
}
const builders = {
 trees(o, p) {
  const hw = (REAL[p.preset] ?? 12) * p.scale, hq = hw < 3 ? 10 : 2, hh = Math.abs(p.scale - 1) > .15 && p.scale > 0 ? Math.max(.2, Math.round(hw * hq) / hq) : 0;
  const r = mul(p.seed * 999 + 7), N = p.pts?.length ?? p.count, V = Math.min(N, /^Pine/.test(p.preset) ? 6 : 16), G = [...Array(V)].map((_, i) => treeGeo(p.preset, p.seed + i * 17, p.twigs, p.snow, TEX.bark.map || scanBark(p.preset.split(' ')[0]) ? null : new THREE.Color(p.bark === KIND.trees.p.bark && /^(Aspen|Beech|Hornbeam)/.test(p.preset) ? p.preset[0] === 'A' ? '#d9d5cc' : '#a7a59e' : p.bark), hh)), M = G.map(() => []), Mn = G.map(() => []),
   HN = G.map(g => (hh ? hh / p.scale : REAL[p.preset] ?? 12) / (g.b.boundingBox ?? (g.b.computeBoundingBox(), g.b.boundingBox)).max.y);
  if (!N) return;
  const bt = scanBark(p.preset.split(' ')[0]) || barkTex(p.preset.split(' ')[0]), bark = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .95, map: bt.c, normalMap: bt.n, normalScale: new THREE.Vector2(bt.s, bt.s), ...(bt.a && { aoMap: bt.a, roughnessMap: bt.a, roughness: 1 }), ...(/^Pine/.test(p.preset) && { color: new THREE.Color().setRGB(.92, 1.01, 1.17) }) /* scan is tan-pink; pine bark is grey-brown (~#524840) */, ...TEX.bark });
  ['map', 'normalMap', 'roughnessMap'].forEach(ch => TEX.bark[ch]?.repeat.set(2, 1.5)); // branch uv v is metric (square texels), not 0..1 per section
  const leaf = p.leaves && new THREE.MeshPhysicalMaterial({ userData: { leaf: /^(Pine|Spruce|Fir)/.test(p.preset) }, color: p.leaf, map: G[0].map, ...(G[0].map?.userData.nor && { normalMap: G[0].map.userData.nor, normalScale: new THREE.Vector2(.8, .8) }), alphaTest: /^Pine/.test(p.preset) ? .35 : .5, side: THREE.DoubleSide, roughness: .85, vertexColors: !!G[0].l?.attributes.color, sheen: .4, sheenRoughness: .6, sheenColor: '#8a9a5c' }), rc = mul(p.seed * 13 + 1);
  const inv = o.matrixWorld.clone().invert(), q = new THREE.Quaternion(), v = new THREE.Vector3(), Y = new THREE.Vector3(0, 1, 0), W = [], rk = mul(p.seed * 7 + 3),
   C = !p.pts && N > 3 && ((n, g = Math.sqrt(p.width * p.depth / n) * .55, A = []) => { for (let t = 0; A.length < n && t < n * 30; t++) { const c = [(rk() - .5) * p.width, (rk() - .5) * p.depth]; if (A.every(a => Math.hypot(a[0] - c[0], a[1] - c[1]) > g)) A.push(c); } return A.length ? A : [[0, 0]]; })(Math.ceil(N / 3.5)); // conifers grow in clumps: a dominant tree + smaller ones
  for (let i = 0; i < N; i++) {
   const c = C && (i < C.length || rk() > .22) && C[i % C.length], ca = rk() * 6.283, cd = .8 + rk() ** 1.7 * 6; // ~1/5 stand alone between clumps
   v.set(...(p.pts ? [p.pts[i][0], 0, p.pts[i][1]] : c ? (r(), r(), i < C.length ? [c[0], 0, c[1]] : [c[0] + Math.cos(ca) * cd, 0, c[1] + Math.sin(ca) * cd]) : [(r() - .5) * p.width, 0, (r() - .5) * p.depth])).applyMatrix4(o.matrixWorld); v.y = H(v.x, v.z) - .08; const wx = v.x, wz = v.z; v.applyMatrix4(inv);
   const sc = p.scale * HN[i % V] * (1 + (r() * 2 - 1) * p.vary) * (c && i >= C.length ? .45 + rk() * .5 : 1), la = r() * 6.283, lt = (r() * 2 - 1) * p.lean * D2R, bb = G[i % V].b.boundingBox; W.push([wx, wz, sc * Math.max(bb.max.x, -bb.min.x, bb.max.z, -bb.min.z), sc * bb.max.y]);
   q.setFromAxisAngle(Y, r() * 6.283).premultiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(Math.cos(la), 0, Math.sin(la)), lt));
   M[i % V].push(new THREE.Matrix4().compose(v, q, new THREE.Vector3(sc * (.9 + r() * .2), sc * (.85 + r() * .3), sc * (.9 + r() * .2)))); if (Math.hypot(wx - pcam.position.x, wz - pcam.position.z) < 35) Mn[i % V].push(M[i % V].at(-1)); // close enough to photograph: real snow clumps
  }
  G.forEach((g, i) => [[g.b, bark], ...(g.t ? [[g.t, twigTex(p.preset.split(' ')[0], (p.snow ?? .5) > .05)]] : []), ...(g.s ? [[g.s, TSNOW ??= new THREE.MeshPhysicalMaterial({ color: '#f3f5f8', roughness: .85, sheen: .35, sheenRoughness: .7, sheenColor: '#dde8f3' })]] : []), ...(leaf ? [[g.l, leaf], ...(g.ls ? [[g.ls, LSM[p.leaf] ??= new THREE.MeshPhysicalMaterial({ userData: { leaf: 1 }, map: snowNeedleTex(p.leaf), alphaTest: .2, side: THREE.DoubleSide, roughness: .85, sheen: .35, sheenRoughness: .7, sheenColor: '#dde8f3' })]] : []), ...(g.sc ? [[g.sc, SCM ??= new THREE.MeshPhysicalMaterial({ color: '#f3f5f8', map: snowCardTex(), alphaTest: .5, side: THREE.DoubleSide, roughness: .85, sheen: .35, sheenRoughness: .7, sheenColor: '#dde8f3' }), Mn[i]]] : [])] : [])].forEach(([geo, mat, L = M[i]]) => {
   // editor-only LOD (the path tracer always gets the full trees): cards thinned and tubes/snow simplified past ~70 m at 50 mm
   if (!L.length) return; const C = (mat === bark || mat === leaf) && L.map(() => { const v = .84 + .3 * rc(), h = (rc() - .5) * .08; return new THREE.Color(v * (1 + h), v, v * (1 - h)); });
   lodInst(o, geo, mat, L, false, { k: 2, C, lod: mat.alphaTest ? cardLOD : null });
  }));
  if (p.well ?? 1) wellGeo(W, /^(Pine|Spruce|Fir)/.test(p.preset), p.well ?? 1, p.seed * 31 + 3, inv).forEach((g, i) => g && o.add(Object.assign(new THREE.Mesh(g, i ? LITM : WELLM), { castShadow: !!i, receiveShadow: true })));
 },
 figure(o, p) {
  const V = (x, y, z) => new THREE.Vector3(x, y, z), s = p.height / 1.75;
  // capsule from a to b
  const limb = (a, b, r) => { const d = b.clone().sub(a), g = new THREE.CapsuleGeometry(r, Math.max(.01, d.length()), 4, 8); g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(V(0, 1, 0), d.normalize())); return g.translate((a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2); };
  // one person, local +z forward; hand = [side, target] pulls that hand to a point (hand-holding)
  const body = (sc, ox, walk, hand) => {
   const G = [], n2 = createNoise2D(mul(ox ? 2 : 1)), long = p.coat !== 'coat', hem = long ? .28 : .6, fl = p.coat === 'dress' ? .44 : long ? .34 : .29;
   const lg = new THREE.LatheGeometry([[0, hem], [fl, hem], [fl * .8, hem + .18], [.21, .95], [.19, 1.15], [.21, 1.3], [.235, 1.4], [.17, 1.47], [.07, 1.5], [0, 1.5]].map(([a, b]) => new THREE.Vector2(a, b)), 28), lp = lg.attributes.position;
   // elliptical torso, cloth folds that fade out above the hem
   for (let i = 0; i < lp.count; i++) { const x = lp.getX(i), y = lp.getY(i), z = lp.getZ(i), a = Math.atan2(z, x), k = 1 + n2(Math.cos(a) * 2, Math.sin(a) * 2 + y) * .1 * sstep(hem + .5, hem, y); lp.setXYZ(i, x * k * 1.12, y, z * k * .78); }
   lg.computeVertexNormals(); G.push(lg);
   for (const sd of [-1, 1]) {
    const hip = V(sd * .09, Math.max(hem + .1, .5), 0), ank = V(sd * .1, .09, walk ? sd * .22 : 0), knee = V(sd * .095, .45, ank.z * .5 + (walk ? .05 : .02));
    G.push(limb(hip, knee, .06), limb(knee, ank, .055), new THREE.SphereGeometry(.07, 12, 8).scale(1, .75, 1.6).translate(ank.x, .055, ank.z + .04));
    const sh = V(sd * .21, 1.39, 0), sw = walk ? -sd * .22 : 0; let hd = V(sd * .24, .86, sw + .1), el = V(sd * .25, 1.13, sw * .4 - .02);
    if (hand?.[0] === sd) { hd = hand[1]; el = sh.clone().lerp(hd, .5).add(V(sd * .05, -.03, -.02)); }
    G.push(limb(sh, el, .052), limb(el, hd, .045), new THREE.SphereGeometry(.045, 8, 6).translate(hd.x, hd.y - .04, hd.z));
   }
   G.push(new THREE.CylinderGeometry(.045, .05, .12, 10).translate(0, 1.54, 0), new THREE.SphereGeometry(.1, 16, 12).scale(.92, 1.08, 1).translate(0, 1.66, .01));
   if (p.scarf) G.push(new THREE.TorusGeometry(.075, .035, 8, 16).rotateX(Math.PI / 2).translate(0, 1.51, 0), new THREE.BoxGeometry(.07, .3, .025).translate(.06, 1.35, .13));
   if (p.hat) G.push(new THREE.SphereGeometry(.115, 16, 8, 0, 6.283, 0, 1.7).translate(0, 1.69, 0));
   return mergeGeometries(G).scale(sc, sc, sc).translate(ox, 0, 0);
  };
  // pair: adult plus a smaller walker on the right, inner hands meeting between them
  const c = .72, g = p.pose === 'hand in hand' ? mergeGeometries([body(s, 0, true, [1, V(.31, .82, .08)]), body(s * c, .62 * s, true, [-1, V((.31 - .62) / c, .82 / c, .08 / c)])]) : body(s, 0, p.pose === 'walk');
  const m = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ color: p.color, roughness: .9 })); m.castShadow = m.receiveShadow = true; o.add(m);
 },
 person(o, p) { p.who = whoOf(p.who); addPerson(o, p.who, p.pose, p.mirror, 0, 0, 0, 1, p.tone); },

 model(o, p) {
  const src = MODELS.get(p.asset);
  if (!src) { const m = new THREE.Mesh(new THREE.BoxGeometry(.5, 1.7, .5).translate(0, .85, 0), new THREE.MeshStandardMaterial({ color: '#555' })); return o.add(m); } // placeholder until the file is imported
  const rig = p.pose && modelRig(p.asset); if (rig) return o.add(meshGroup(posed('asset:' + p.asset, rig, p.pose, p.mirror), 0, p.scale)); // posed: baked like the people
  const m = SkeletonUtils.clone(src); m.scale.setScalar(p.scale); m.traverse(c => c.isMesh && (c.castShadow = c.receiveShadow = true)); o.add(m);
 },
 // one mesh per material from the (type, seed, snow) cache; sunk to the lowest ground point under its footprint so it never floats on a slope
 prop(o, p) {
  const key = p.type + '|' + p.seed + '|' + p.snow; let G = propC.get(key); if (!G) { G = propMake(p.type, p.seed, p.snow); propC.set(key, G); if (propC.size > 80) propC.delete(propC.keys().next().value); }
  const s = o.scale.x, R = G.r * p.scale * s; let lo = Ht(o.position.x, o.position.z); for (let k = 0; k < 8; k++) lo = Math.min(lo, Ht(o.position.x + Math.cos(k * .785) * R, o.position.z + Math.sin(k * .785) * R));
  for (const k in G.g) { const m = new THREE.Mesh(G.g[k].clone(), k === 'glass' ? new THREE.MeshPhysicalMaterial({ transmission: 1, roughness: .04, ior: 1.5, thickness: .004, color: '#e8eef0' }) : new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .9, ...PM[k](G) }));
   m.scale.setScalar(p.scale); m.position.y = Math.max(-.5, lo - o.position.y) / s; m.castShadow = m.receiveShadow = true; o.add(m); }
 },
 scatter(o, p) {
  // clumped placement: most points land near the previous clump centre
  const r = mul(p.seed * 77 + 1); let cx = 0, cz = 0;
  const pts = p.pts ? p.pts.map(([x, z]) => { const v = new THREE.Vector3(x, 0, z).applyMatrix4(o.matrixWorld); return [v.x, v.z, p.scale]; }) : [...Array(p.count)].map(() => { if (r() > .7) { cx = (r() - .5) * p.width; cz = (r() - .5) * p.depth; } const v = new THREE.Vector3(cx + (r() - .5) * 1.2, 0, cz + (r() - .5) * 1.2).applyMatrix4(o.matrixWorld); return [v.x, v.z, p.scale]; });
  scatterInto(o, p.type, p.color, p.snow, p.seed, pts);
 },
 // prints are stamped into a fine snow patch: a heel/toe dent with a pushed-up rim, plus a drag trench between steps
 trail(o, p) {
  const r = mul(p.seed * 31 + 3), P = [], cv = p.path?.length > 1 && trailCurve(p), L = cv ? cv.getLength() : p.length, n = Math.floor(L / p.stride), wn = createNoise2D(mul(p.seed + 5));
  const FL = [...Array(p.walkers)].map(() => .26 + r() * .05); // each walker's shoe length
  for (let k = 0; k < p.walkers; k++) {
   let x = (k - (p.walkers - 1) / 2) * .9, z = 0, a = 0;
   for (let i = 0; i < n; i++) {
    if (cv) { // follow the drawn curve; walkers side by side, meandering by `wander`
     const t = Math.min(1, (i + .5) * p.stride / L), c = cv.getPointAt(t), d = cv.getTangentAt(t), w = (k - (p.walkers - 1) / 2) * .9 + wn(i * .07, k) * p.wander * .5;
     a = Math.atan2(d.x, -d.z); x = c.x + Math.cos(a) * w; z = c.z + Math.sin(a) * w;
    } else { a += (r() - .5) * p.wander * .5; a *= .96; x += Math.sin(a) * p.stride; z -= Math.cos(a) * p.stride; }
    const sd = i % 2 ? 1 : -1; P.push({ x: x + Math.cos(a) * sd * .13, z: z + Math.sin(a) * sd * .13, a: a + sd * .07 + (r() - .5) * .12, sd, L: FL[k] * (.97 + r() * .06), k, d: p.depth * (.8 + r() * .4), ch: cv ? Math.floor(i * p.stride / 12) : 0 });
   }
  }
  // one fine patch per ~12 m of trail, so long trails keep sharp prints; every patch stamps all prints that reach it
  const NC = Math.max(...P.map(q => q.ch)) + 1, mn = createNoise2D(mul(p.seed)), sh = new THREE.Color(p.color), v = new THREE.Vector3(), inv = o.matrixWorld.clone().invert(); o.userData.rects = [];
  for (let ci = 0; ci < NC; ci++) {
   const Pc = P.filter(q => q.ch === ci); if (!Pc.length) continue;
   const m = 5, x0 = Math.min(...Pc.map(q => q.x)) - m, x1 = Math.max(...Pc.map(q => q.x)) + m, z0 = Math.min(...Pc.map(q => q.z)) - m, z1 = Math.max(...Pc.map(q => q.z)) + m;
   const W = x1 - x0, D = z1 - z0, c = Math.max(.045, Math.sqrt(W * D / (NC > 1 ? Math.min(100000, Math.max(40000, 400000 / NC)) : 100000))), nx = Math.ceil(W / c), nz = Math.ceil(D / c);
   o.userData.rects.push({ x0, x1, z0, z1, R: Math.hypot(Math.max(-x0, x1), Math.max(-z0, z1)) + 3 });
   // stamp at ~1 cm into a fine height field: shoe outline (heel, arch, forefoot), deeper heel strike and toe push-off, crumbly walls, pushed-up rim, kicked-out clumps; age softens and fills
   const F = Math.max(.01, Math.max(W, D) / 2048), fx = Math.ceil(W / F), fz = Math.ceil(D / F), FH = new Float32Array((fx + 1) * (fz + 1)), FM = new Float32Array(FH.length), fid = (i, j) => j * (fx + 1) + i, ag = p.age ?? .15, crisp = 1 - ag * .6;
   P.forEach((q, qi) => {
    const sa = Math.sin(q.a), ca = Math.cos(q.a), nq = P[qi + 2]?.k === q.k ? P[qi + 2] : null, hl = q.L / 2, e1 = hl + .24, dn = nq && p.drag > 0 ? nq : null, D1 = q.d * (1 - ag * .5);
    q.cl ??= [...Array(Math.round((2 + r() * 5) * crisp))].map(() => [hl + .02 + r() * .13, (r() - .5) * .18, .01 + r() * .022, (.006 + r() * .014) * q.d / .09]);
    const bb = (c, n) => [Math.min(q[c] - e1, dn ? Math.min(q[c], dn[c]) - .16 : 1e9), Math.max(q[c] + e1, dn ? Math.max(q[c], dn[c]) + .16 : -1e9)], [xa, xb] = bb('x'), [za, zb] = bb('z'); // shoe plus drag-trench box
    const i0 = Math.max(0, Math.floor((xa - x0) / F)), i1 = Math.min(fx, Math.ceil((xb - x0) / F)), j0 = Math.max(0, Math.floor((za - z0) / F)), j1 = Math.min(fz, Math.ceil((zb - z0) / F));
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
     const X = x0 + i * F, Z = z0 + j * F, px = X - q.x, pz = Z - q.z, u = px * sa - pz * ca, w = px * ca + pz * sa, rr = u / hl; // u forward, w sideways
     const nearCl = u > hl - .05 && u < hl + .22 && Math.abs(w) < .14, out = Math.abs(rr) > 1.75 || Math.abs(w) > q.L * .33, dd = dn ? segD(X, Z, q.x, q.z, dn.x, dn.z) : 9;
     if (out && !nearCl && dd > .15) continue; // cheap reject before the shoe shape
     const ar = Math.exp(-(((rr + .1) / .32) ** 2)), ww = q.L * (.155 + .03 * rr) - .008 * ar, e0 = out ? 9 : (Math.abs(rr) ** 2.6 + Math.abs((w - q.sd * .006 * ar) / ww) ** 2.6) ** (1 / 2.6);
     if (e0 > 1.7 && dd > .15 && !nearCl) continue;
     const e = e0 + (mn(X * 14, Z * 14) * .07 + mn(X * 41 + 9, Z * 41) * .04 + mn(X * 95 + 3, Z * 95) * .025) * crisp;
     let h = -D1 * (.8 + .3 * Math.exp(-(((rr + .65) / .22) ** 2)) + .35 * Math.exp(-(((rr - .55) / .2) ** 2))) * sstep(1, .94 - ag * .45, e), sm = sstep(1.15, .85, e);
     if (h > -1e-4) {
      h = q.d * .28 * (1 - ag * .7) * Math.exp(-(((e - 1.1 - ag * .15) / (.12 + ag * .15)) ** 2)) * (1 + .9 * sstep(.2, .9, rr)) * (1 + mn(X * 22, Z * 22 + 5) * .6);
      if (nearCl) for (const [cu, cw, cr, chh] of q.cl) h = Math.max(h, chh * crisp * Math.exp(-((Math.hypot(u - cu, w - cw) / cr) ** 2)));
     }
     if (dd < .15) { const t = sstep(.13, .03, dd + mn(X * 30, Z * 30) * .015) * p.drag; h = Math.min(h, -q.d * .45 * t * (1 - ag * .4)); sm = Math.max(sm, t * .6); }
     const k = fid(i, j); FH[k] = h < 0 ? Math.min(FH[k], h) : FH[k] < 0 ? FH[k] : Math.max(FH[k], h); FM[k] = Math.max(FM[k], sm);
    }
   });
   // coarse mesh takes the field at its vertices; what it cannot hold (plus snow grain) goes into a normal map
   const off = new Float32Array((nx + 1) * (nz + 1)), msk = new Float32Array(off.length), id = (i, j) => j * (nx + 1) + i;
   for (let j = 0; j <= nz; j++) for (let i = 0; i <= nx; i++) { const k = fid(Math.min(fx, Math.round(i * c / F)), Math.min(fz, Math.round(j * c / F))); off[id(i, j)] = FH[k]; msk[id(i, j)] = FM[k]; }
   // occlusion: overcast sky light barely reaches into a print, so its floor reads as a soft blue-grey shadow (the path tracer finds this itself)
   const mkC = () => Object.assign(document.createElement('canvas'), { width: fx + 1, height: fz + 1 }), ac = mkC(), acx = ac.getContext('2d'), aim = acx.createImageData(fx + 1, fz + 1);
   const A32 = new Uint32Array(aim.data.buffer); for (let k = 0; k < FH.length; k++) { const a = FH[k] < 0 ? 255 * (1 - .6 * Math.min(1, -FH[k] / p.depth) ** .6) | 0 : 255; A32[k] = 0xff000000 | a << 16 | a << 8 | a; }
   acx.putImageData(aim, 0, 0); const at = new THREE.CanvasTexture(ac); at.userData.own = true;
   const CI = new Int32Array(fx + 1), TX = new Float32Array(fx + 1), GX = new Int32Array(fx + 1); // per-column lookups, shared by every row
   for (let i = 0; i <= fx; i++) { const xc = Math.min(nx - 1e-6, i * F / c); CI[i] = Math.floor(xc); TX[i] = xc - CI[i]; GX[i] = Math.floor((x0 + i * F) * 200) & 511; }
   for (let j = 0; j <= fz; j++) {
    const zc = Math.min(nz - 1e-6, j * F / c), cj = Math.floor(zc), tz = zc - cj, gz = (Math.floor((z0 + j * F) * 200) & 511) << 9, r0 = cj * (nx + 1), r1 = r0 + nx + 1, row = j * (fx + 1);
    for (let i = 0; i <= fx; i++) {
     const ci = CI[i], tx = TX[i], b = (off[r0 + ci] * (1 - tx) + off[r0 + ci + 1] * tx) * (1 - tz) + (off[r1 + ci] * (1 - tx) + off[r1 + ci + 1] * tx) * tz;
     FH[row + i] += GRAIN[gz | GX[i]] - b;
    }
   }
   const cv = mkC(), cx2 = cv.getContext('2d'), im = cx2.createImageData(fx + 1, fz + 1), N32 = new Uint32Array(im.data.buffer);
   for (let j = 0, S1 = fx + 1; j <= fz; j++) for (let i = 0, k = j * S1, up = j < fz ? S1 : 0, dn = j ? S1 : 0; i <= fx; i++, k++) {
    const hx = (FH[i < fx ? k + 1 : k] - FH[i ? k - 1 : k]) / (2 * F), hz = (FH[k + up] - FH[k - dn]) / (2 * F), l = 1 / Math.sqrt(hx * hx + hz * hz + 1);
    N32[k] = 0xff000000 | (l * 127.5 + 127.5 | 0) << 16 | (hz * l * 127.5 + 127.5 | 0) << 8 | (-hx * l * 127.5 + 127.5 | 0);
   }
   cx2.putImageData(im, 0, 0); const nt = new THREE.CanvasTexture(cv); nt.anisotropy = 8; nt.userData.own = true;
   const g = new THREE.PlaneGeometry(W, D, nx, nz).rotateX(-Math.PI / 2).translate((x0 + x1) / 2, 0, (z0 + z1) / 2), pos = g.attributes.position, col = new Float32Array(pos.count * 3);
   for (let k = 0; k < pos.count; k++) {
    const i = Math.round((pos.getX(k) - x0) / c), j = Math.round((pos.getZ(k) - z0) / c), q = off[id(i, j)] ?? 0, s = (msk[id(i, j)] ?? 0) * .35; // prints darken mostly through occlusion, a faint tint in the colour
    v.set(pos.getX(k), 0, pos.getZ(k)).applyMatrix4(o.matrixWorld); v.y = Ht(v.x, v.z) + .012 + q; v.applyMatrix4(inv); pos.setY(k, v.y);
    col.set([1 + (sh.r - 1) * s, 1 + (sh.g - 1) * s, 1 + (sh.b - 1) * s], k * 3);
   }
   g.setAttribute('color', new THREE.BufferAttribute(col, 3)); g.computeVertexNormals();
   const mesh = new THREE.Mesh(g, snowMat.clone()); Object.assign(mesh.material, { vertexColors: true, normalMap: nt, normalScale: new THREE.Vector2(1, 1), aoMap: at, aoMapIntensity: 1 });
   const cl = new Map(); for (const ch of ['map', 'roughnessMap', 'clearcoatMap', 'clearcoatRoughnessMap', 'clearcoatNormalMap']) if (mesh.material[ch]) { const s = mesh.material[ch], t = mesh.material[ch] = cl.get(s) ?? s.clone(); cl.set(s, t); t.repeat.set(W * s.repeat.x / 900, D * s.repeat.y / 900); t.needsUpdate = true; } mesh.receiveShadow = mesh.castShadow = true; o.add(mesh);
  }
  carve();
 },
};
const clear = o => o.children.slice().forEach(c => { o.remove(c); if (['model', 'person'].includes(o.userData.kind)) return; for (const t of [c.material.normalMap, c.material.aoMap]) t?.userData.own && t.dispose(); c.material.dispose(); if (o.userData.kind !== 'trees') c.geometry.dispose(); });
function build(o) {
 clear(o); o.updateMatrixWorld(true); builders[o.userData.kind](o, o.userData.p); lodP = null; dirty('scene'); refreshMarks(); warmBVH();
}
// mesh BVHs (shared by picking, autofocus and the path tracer, which skips geometry that has one) are built in workers while editing,
// like async asset loading, so Render starts without a main-thread build. A result is dropped if the positions changed meanwhile
THREE.Mesh.prototype.raycast = acceleratedRaycast; let warmT = 0, warmOn = false;
function warmBVH() {
 clearTimeout(warmT); warmT = setTimeout(async () => {
  if (warmOn || mode !== 'edit') return; warmOn = true;
  // the path tracer computes tangents for every geometry on its first setScene (~2 s on the main thread for Fog Grove): do it here in idle slices instead (terrain skipped: sculpting changes it)
  const TQ = new Set(); scene.traverse(o => o.isMesh && !o.isSkinnedMesh && o !== terrain && !o.geometry.attributes.tangent && o.geometry.attributes.uv && o.geometry.attributes.normal && o.geometry.index && TQ.add(o.geometry));
  let t = performance.now(); for (const g of TQ) { if (mode !== 'edit') break; g.computeTangents(); if (performance.now() - t > 20) { await new Promise(r => setTimeout(r)); t = performance.now(); } }
  const Q = new Set(); scene.traverse(o => o.isMesh && !o.isSkinnedMesh && !o.geometry.boundsTree && Q.add(o.geometry)); if (!Q.size) return warmOn = false;
  const q = [...Q], W = q.slice(0, 3).map(() => new GenerateMeshBVHWorker());
  await Promise.all(W.map(async w => { for (let g; (g = q.shift());) { const v = g.attributes.position.version; try { const b = await w.generate(g, { strategy: SAH, targetLeafSize: 5 }); if (g.attributes.position.version === v && !g.boundsTree) g.boundsTree = b; } catch {} } }));
  W.forEach(w => w.dispose()); warmOn = false;
 }, 600);
}
const ground = o => o.position.y = H(o.position.x, o.position.z);
function addObj(kind, p = {}, pos = [0, 0, -10], rot = 0, scale = 1, uid = ++uidN) {
 if (kind === 'group') { kind = 'person'; p = { tone: p.tone ?? 0 }; } // arrangements are gone: an old file's group layer loads as one person
 const o = new THREE.Group(); o.userData = { kind, p: { ...KIND[kind].p, ...p }, uid }; uidN = Math.max(uidN, uid);
 o.name = KIND[kind].name + ' ' + (objs.children.filter(c => c.userData.kind === kind).length + 1);
 o.position.set(pos[0], 0, pos[2]); o.rotation.y = rot; o.scale.setScalar(scale); objs.add(o); ground(o); build(o); outline(); return o;
}
function del(o) { if (!o?.userData.kind) return; if (sel === o) select(null); clear(o); objs.remove(o); if (o.userData.rects) carve(); outline(); dirty('scene'); }

// ---------- fog / snowfall ----------
// three stacked fog slabs (height fraction from, to, density weight): denser near the ground like real valley fog
const FOGC = tUni(new THREE.Color()), FOGD = tUni(0); let fogD0 = 0; scene.fogNode = tFog(FOGC, tF(1).sub(tExp(tPV.length().negate().mul(FOGD))).max(tSmooth(200, 440, tPV.length()).mul(FOGD.sign()))); // by distance, not view depth, so the haze doesn't shift as the camera turns; the terrain's far edge (450 m) melts fully into the fog
// the edit-view sky gets the same haze, for the fog a ray crosses up to the slab tops (all of it at and below the horizon), so sky and fogged ground meet without a seam
const FOGH = tUni(0), BGI = tUni(1); scene.backgroundNode = mix(tTex(sky, equirectUV(tDir)).mul(BGI), FOGC, tF(1).sub(tExp(FOGD.mul(-.6).mul(FOGH.div(tDir.y.max(1e-3)).min(440)))));
const SLABS = [[0, .15, 1.8], [.15, .45, 1], [.45, 1, .4]], fogBoxes = SLABS.map(() => {
 const b = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new FogVolumeNodeMaterial()); b.userData.raster = b.material; b.userData.trace = new FogVolumeMaterial(); scene.add(b); return b;
});
// flakes: camera-facing quads with a soft gaussian alpha (no hard edges), so near ones read as soft specks/streaks, not opaque chips
const flakeMat = new THREE.MeshStandardMaterial({ color: '#ffffff', emissive: '#ffffff', emissiveIntensity: .15, roughness: .9, transparent: true, opacity: .8, depthWrite: false, side: THREE.DoubleSide, map: (() => {
 const N = 64, c = Object.assign(document.createElement('canvas'), { width: N, height: N }), x = c.getContext('2d'), id = x.createImageData(N, N);
 for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) { const d = Math.hypot(i - N / 2 + .5, j - N / 2 + .5) / (N / 2); id.data.set([255, 255, 255, 255 * Math.exp(-d * d * 5) * (d < 1) | 0], (j * N + i) * 4); }
 x.putImageData(id, 0, 0); const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t; })() });
let snowMesh = null;
function buildSnow() {
 if (snowMesh) { scene.remove(snowMesh); snowMesh.dispose(); snowMesh = null; }
 const F = S.snowfall; if (!F.on) return dirty('scene');
 pcam.updateMatrixWorld(); const r = mul(11), tv = Math.tan(pcam.fov * D2R / 2) * 1.15, th = tv * pcam.aspect, m = new THREE.Matrix4(), q = new THREE.Quaternion(), v = new THREE.Vector3(), sc = new THREE.Vector3();
 snowMesh = new THREE.InstancedMesh(new THREE.PlaneGeometry(2, 2), flakeMat, F.count); const cq = pcam.getWorldQuaternion(new THREE.Quaternion());
 for (let i = 0; i < F.count; i++) {
  const d = 3 + r() ** 1.2 * F.area; v.set((r() * 2 - 1) * d * th, (r() * 2 - 1) * d * tv, -d).applyMatrix4(pcam.matrixWorld);
  const z = F.size * .55 * (.4 + r() ** 2 * 1.2); q.copy(cq).multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(0, 0, (F.wind + (r() - .5) * 8) * D2R))); // real flakes 2-5 mm, a few clumps
  snowMesh.setMatrixAt(i, m.compose(v, q, sc.set(z, z * (1 + F.streak * 8), z))); snowMesh.setColorAt(i, new THREE.Color().setScalar(.55 + .45 * r()));
 }
 snowMesh.computeBoundingSphere(); scene.add(snowMesh); dirty('scene');
}

// ---------- apply settings ----------
// editor fog is unlit, so tint it by sky + sun strength (defaults give 1); the path tracer lights its fog for real
const tintFog = () => { const k = S.sky.intensity * .8 + S.sun.intensity * .57; FOGC.value.set(S.fog.color).multiplyScalar(k); allFog().forEach(b => b.userData.raster.color.set(S.fog.color).multiplyScalar(k)); };
const applySky = () => { const k = S.sky; sky.topColor.set(k.top); sky.bottomColor.set(k.bottom); sky.exponent = k.exponent; sky.update(); scene.environmentIntensity = scene.backgroundIntensity = BGI.value = k.intensity; tintFog(); dirty('env'); };
// shadow box (±60 m) follows the render camera, centred 35 m ahead of it, so shadows stay sharp where you look
const aimSun = () => { const d = sun.userData.dir; if (!d) return; const c = pcam.getWorldDirection(new THREE.Vector3()).setY(0).normalize().multiplyScalar(35).add(pcam.position); c.y = H(c.x, c.z); sun.target.position.copy(c); sun.position.copy(c).addScaledVector(d, 250); sun.target.updateMatrixWorld(); };
const applySun = () => { const s = S.sun, e = s.elev * D2R, a = s.azim * D2R; sun.userData.dir = new THREE.Vector3(Math.cos(e) * Math.sin(a), Math.sin(e), Math.cos(e) * Math.cos(a)); aimSun(); sun.intensity = s.intensity; sun.color.set(s.color); sun.visible = s.intensity > 0; tintFog(); dirty('lights'); };
// valley-fog pockets: 2 nested boxes (bigger = thinner) per hollow of the terrain, so fog pools and edges fade instead of a flat sheet.
// the tracer sums nested volumes (stack of 4: slab + 3 layers), so pockets are kept apart and every layer gets its own material
const pockets = new THREE.Group(); scene.add(pockets);
const allFog = () => [...fogBoxes, ...pockets.children];
let pockK = '', slabK = '';
// pockets are placed again only when their count or the terrain changed; slider ticks just set the material values (no new shaders)
function buildPockets() {
 const f = S.fog, cp = pcam.position, cd = pcam.getWorldDirection(new THREE.Vector3()), key = [f.pockets, S.terrain.seed, terrain.geometry.id, Math.round(cp.x / 40), Math.round(cp.z / 40), Math.round(Math.atan2(cd.x, cd.z) * 2)].join();
 if (key === pockK) return pockets.children.forEach(b => { for (const m of [b.userData.raster, b.userData.trace]) { m.density = f.density * b.userData.dk; m.color.set(f.color); m.scatterAnisotropy = f.aniso; } b.userData.trace.color.multiplyScalar(f.glow); });
 pockK = key; pockets.children.forEach(b => { b.geometry.dispose(); b.userData.raster.dispose(); b.userData.trace.dispose(); }); pockets.clear();
 const r = mul(S.terrain.seed * 31 + 5), P = [];
 for (let x = -330; x <= 330; x += 30) for (let z = -330; z <= 330; z += 30) {
  const px = x + (r() - .5) * 20, pz = z + (r() - .5) * 20, h = H(px, pz); let s = 0, low = true;
  for (let a = 0; a < 8; a++) { const n = H(px + Math.cos(a * .785) * 30, pz + Math.sin(a * .785) * 30); s += n - h; if (n < h) low = false; }
  if (low || r() < .12) P.push({ x: px, z: pz, h, d: s / 8 + r() * .3 });
 }
 P.sort((a, b) => b.d - a.d); const keep = [];
 for (const p of P) { if (keep.length >= (f.pockets ?? 0)) break; p.R = 15 + r() * 45; if (keep.every(q => Math.hypot(p.x - q.x, p.z - q.z) > 2.1 * (p.R + q.R))) keep.push(p); }
 for (const p of keep) {
  const k = .8 + r() * 2.2, ht = 3 + r() * 9;
  [[2, 2.2, .3], [1, 1.1, .55]].forEach(([w, hh, d]) => {
   const b = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new FogVolumeNodeMaterial()); b.userData.raster = b.material; b.userData.trace = new FogVolumeMaterial();
   const y0 = p.h - 3, y1 = p.h + ht * hh; b.scale.set(2 * p.R * w * (.8 + r() * .4), y1 - y0, 2 * p.R * w * (.8 + r() * .4)); b.position.set(p.x, (y0 + y1) / 2, p.z); b.rotation.y = r() * 3;
   for (const m of [b.userData.raster, b.userData.trace]) { m.density = f.density * k * d; m.color.set(f.color); m.scatterAnisotropy = f.aniso; }
   b.userData.trace.color.multiplyScalar(f.glow); b.userData.dk = k * d; pockets.add(b);
  });
 }
 // ground wisps: low, snaking, noise-edged streamers of denser fog; never overlap each other (slab + 2 pocket boxes + 1 wisp = the tracer's 4-volume stack)
 const n3 = createNoise3D(mul(S.terrain.seed * 13 + 1)), W = [];
 for (let t = 0; W.length < (f.pockets ?? 0) && t < 3000; t++) { const a = 6 + r() ** 1.5 * 12, R = a * 1.6, dd = 10 + r() * 70, an = Math.atan2(cd.x, cd.z) + (r() - .5) * 1.6, x = cp.x + Math.sin(an) * dd, z = cp.z + Math.cos(an) * dd; if (W.every(w => Math.hypot(w.x - x, w.z - z) > w.R + R)) W.push({ x, z, a, R }); }
 for (const { x, z, a } of W) {
  const g = new THREE.IcosahedronGeometry(1, 2), P = g.attributes.position, b = a * (.3 + r() * .25), c = .5 + r() * Math.min(2.2, a * .2), ph = r() * 6.283, o = r() * 99, k = 1.5 + r() * 3;
  for (let i = 0; i < P.count; i++) { const vx = P.getX(i), vy = P.getY(i), vz = P.getZ(i), m = 1 + .14 * n3(vx * 1.1 + o, vy * 1.1, vz * 1.1); P.setXYZ(i, vx * a * m, vy * c * m, vz * b * m); }
  const w = new THREE.Mesh(g, new FogVolumeNodeMaterial()); w.userData.raster = w.material; w.userData.trace = new FogVolumeMaterial(); w.position.set(x, H(x, z) + c * .3, z); w.rotation.y = r() * 6.283;
  for (const m of [w.userData.raster, w.userData.trace]) { m.density = f.density * k; m.color.set(f.color); m.scatterAnisotropy = f.aniso; }
  w.userData.trace.color.multiplyScalar(f.glow); w.userData.dk = k; pockets.add(w);
 }
}
const fogVis = () => { pockets.visible = traced(); allFog().forEach(b => { b.visible = S.fog.on && active === pcam; b.material = b.userData[traced() ? 'trace' : 'raster']; }); }; // editor preview: slabs only, the tracer adds the pockets
const applyFog = () => {
 const f = S.fog, w = SLABS.map(([a, b, k]) => 1 + (k - 1) * f.falloff), avg = SLABS.reduce((t, [a, b], i) => t + (b - a) * w[i], 0); fogVis();
 fogD0 = f.density * w[0] / avg;
 fogBoxes.forEach((b, i) => {
  const [y0, y1] = SLABS[i].map(t => -4 + t * f.height); b.scale.set(880, y1 - y0 - .02, 880); b.position.y = (y0 + y1) / 2;
  for (const m of [b.userData.raster, b.userData.trace]) { m.density = f.density * w[i] / avg * ((f.pockets ?? 0) ? .5 : 1); m.color.set(f.color); m.scatterAnisotropy = f.aniso; }
  b.userData.trace.color.multiplyScalar(f.glow * [1.4, 1.15, 1][i]); /* albedo > 1 fakes the multiple scattering single-bounce fog misses */
 });
 const k0 = pockK + slabK; slabK = [f.on, f.height].join(); buildPockets(); fogVis(); tintFog(); dirty(k0 === pockK + slabK ? 'mat' : 'scene');
};
const maxS = () => S.render.draft && S.render.denoise ? Math.min(S.render.samples || 16, 16) : S.render.samples; // draft: stop at 16 so the denoiser runs early
const applyRender = () => { const r = S.render; PXF.value = r.filter ?? .3; renderer.toneMapping = THREE[r.tone + 'ToneMapping']; renderer.toneMappingExposure = r.exposure; layout(); if (pt) { pt.renderScale = r.draft || live() ? .5 : 1; pt.maxBounces = r.draft ? Math.min(r.bounces, 3) : r.bounces; pt.maxFogBounces = r.fogBounces; pt.maxSamples = maxS(); rStopped = false; pt.targetFrameTime = r.speed; pt.reset(); } liveSync(); };
function applyCam() {
 const c = S.cam; pcam.setFocalLength(c.focal); pcam.fStop = c.fStop; pcam.apertureBlades = c.blades; if (c.af) autofocus(); pcam.focusDistance = c.focus; pcam.updateProjectionMatrix(); dirty('cam'); lensUI();
}
const ray = new THREE.Raycaster(), AFR = []; for (let i = -4; i <= 4; i++) for (let j = -4; j <= 4; j++) AFR.push([i, j]); AFR.sort((a, b) => Math.hypot(...a) - Math.hypot(...b));
// focus on the subject nearest the frame centre (figures/trees first), else the ground there
function autofocus() {
 pcam.updateMatrixWorld(); let h = null; ray.firstHitOnly = true; // nearest-to-centre ray first, stop at the first hit (the old loop cast all 81 rays through every instanced tree, ~3 s on Fog Grove)
 for (const [i, j] of AFR) { ray.setFromCamera({ x: i * .05, y: j * .05 }, pcam); const k = ray.intersectObjects(objs.children, true)[0]; if (k) { h = k; break; } }
 ray.firstHitOnly = false;
 if (!h) { ray.setFromCamera({ x: 0, y: 0 }, pcam); h = ray.intersectObjects([terrain, water])[0]; }
 if (h) { S.cam.focus = +h.distance.toFixed(2); gui?.controllersRecursive().forEach(c => c.updateDisplay()); } }
const filt = () => { const a = S.art; return `grayscale(${a.mono}) sepia(${a.sepia}) contrast(${a.contrast}) brightness(${a.bright})${a.soft && mode === 'render' ? ` blur(${a.soft}px)` : ''}`; };
// lift colour: screen-blending a cool colour raises the shadows toward blue (overcast skylight) and leaves the highlights alone
const liftRGB = a => new THREE.Color(a.liftTint ?? '#ffffff').multiplyScalar(a.lift).getStyle(THREE.LinearSRGBColorSpace);
// cos^4 lens falloff as gradient stops (r = 0 centre .. 1 corner), strength set by the layer opacity
const VIG = Array.from({ length: 9 }, (_, i) => [i / 8, Math.round(255 * Math.cos(Math.atan(i / 8 * 1.1)) ** 4)]);
function applyArt() {
 const a = S.art, on = mode === 'render' || a.inEditor;
 $('frame').classList.toggle('art', on); canvas.style.filter = on ? filt() : '';
 $('lift').style.background = liftRGB(a); gT = -1e9; Object.assign($('tone').style, { background: a.tint, opacity: a.tintAmt });
 $('paper').style.opacity = a.paper; $('grain').style.opacity = a.grain; $('vig').style.opacity = a.vignette;
}

// paper + grain textures, generated once
const paper = document.createElement('canvas'), grain = document.createElement('canvas');
{
 paper.width = paper.height = 1024; const x = paper.getContext('2d'), r = mul(5), id = x.createImageData(1024, 1024), lo = createNoise2D(r);
 for (let i = 0; i < 1024 * 1024; i++) { const px = i % 1024, py = i / 1024 | 0, v = 236 + lo(px / 160, py / 160) * 7 + lo(px / 30, py / 30) * 3 + (r() - .5) * 14; id.data.set([v + 4, v + 1, v - 6, 255], i * 4); }
 x.putImageData(id, 0, 0);
 for (let i = 0; i < 2600; i++) { x.strokeStyle = `rgba(${r() < .5 ? '90,80,60' : '255,255,250'},${.05 + r() * .08})`; x.lineWidth = .6 + r(); x.beginPath(); const px = r() * 1024, py = r() * 1024, a = r() * 6.3, l = 4 + r() * 22; x.moveTo(px, py); x.quadraticCurveTo(px + Math.cos(a + 1) * l / 2, py + Math.sin(a + 1) * l / 2, px + Math.cos(a) * l, py + Math.sin(a) * l); x.stroke(); }
 grain.width = grain.height = 256; const g = grain.getContext('2d'), gd = g.createImageData(256, 256);
 for (let i = 0; i < 65536; i++) { const v = 128 + (r() + r() + r() - 1.5) * 120; gd.data.set([v, v, v, 255], i * 4); }
 g.putImageData(gd, 0, 0);
 $('paper').style.backgroundImage = `url(${paper.toDataURL('image/jpeg', .9)})`;
}

// ---------- layout ----------
// camera view/render: canvas = camera frame. 3D/top: canvas fills the area. split: top on the left, camera frame on the right
let layKey = '';
function layout() {
 const m = $('main'), [aw, ah] = S.cam.aspect.split(':').map(Number), a = aw / ah, W = m.clientWidth - 40, Hh = m.clientHeight - 40, one = view === 'cam' || mode === 'render';
 const cw = Math.floor(Math.min(one ? W : W / 2 - 4, Hh * a)), ch = Math.floor(cw / a), w = one ? cw : W, h = one ? ch : Hh;
 const key = [mode, view, S.cam.aspect, S.render.res, S.render.outW, S.render.outH].join();
 if (mode === 'render' && key === layKey) { for (const el of [renderer.domElement, sL]) Object.assign(el.style, { width: cw + 'px', height: ch + 'px' }); return; } // window resize while rendering: rescale on screen only, keep the samples
 layKey = key;
 renderer.setPixelRatio(mode === 'render' && S.render.outW ? Math.min(8192, S.render.outW, 8192 * a) / cw : devicePixelRatio * S.render.res); renderer.setSize(w, h);
 VP = view === 'split' && !one ? { L: [0, 0, w - cw - 8, h], R: [w - cw, (h - ch) / 2 | 0, cw, ch] } : { L: [0, 0, w, h] };
 const C = VP.R ?? (one ? VP.L : null), box = (el, r) => r && Object.assign(el.style, { left: r[0] + 'px', top: r[1] + 'px', width: r[2] + 'px', height: r[3] + 'px' });
 box(sL, VP.L); box(sR, VP.R); sR.style.display = VP.R ? 'block' : 'none'; box($('guides'), C); $('guides').classList.toggle('on', !!C && guides && mode !== 'render');
 const ta = VP.L[2] / VP.L[3]; ecam.aspect = ta; pcam.aspect = a; Object.assign(tcam, { left: -60 * ta, right: 60 * ta, top: 60, bottom: -60 });
 [ecam, pcam, tcam].forEach(c => c.updateProjectionMatrix());
 $('vig').style.background = `radial-gradient(circle farthest-corner,${VIG.map(([t, v]) => `rgb(${v},${v},${v}) ${t * 100}%`).join()})`;
 dirty('reset');
}
new ResizeObserver(layout).observe($('main'));

// ---------- path tracer sync ----------
let rebuildT = 0;
// render only: cards get stochastic alpha (soft, film-like needle edges, no hard alphaTest cutout); needle cards also pass a little light (thin translucency)
const cardMats = on => { const S = new Set(); objs.traverse(o => o.material && [o.material].flat().forEach(m => (m.alphaTest || m.userData.at != null) && S.add(m)));
 S.forEach(m => { if (on && m.userData.at == null) { m.userData.at = m.alphaTest; Object.assign(m, { alphaTest: 0, transparent: true }, m.userData.leaf && { transmission: .2, ior: 1, thickness: 0 }); }
  else if (!on && m.userData.at != null) { Object.assign(m, { alphaTest: m.userData.at, transparent: false }, m.userData.leaf && { transmission: 0 }); delete m.userData.at; } else return; m.needsUpdate = true; }); };
function dirty(k) {
 wake = performance.now(); if (!pt || !traced()) return;
 if (k === 'scene') { clearTimeout(rebuildT); rebuildT = setTimeout(() => { applyLOD(pcam); cardMats(true); pt.setScene(scene, pcam); }, 300); }
 else ({ cam: () => pt.updateCamera(), env: () => pt.updateEnvironment(), lights: () => pt.updateLights(), mat: () => pt.updateMaterials(), reset: () => pt.reset() })[k]();
}
let t0 = 0, stage = '', liveWas = false;
function ensurePT() {
 if (pt) return; pt = new WebGPUPathTracer(renderer); pt.setBVHWorker(GenerateMeshBVHWorker); pt.dynamicLowRes = true; pt.minSamples = 1; setDenoise();
 pt.addEventListener('progress', e => { stage = e.stage === 'rendering' ? '' : `${e.stage}… ${Math.round((e.progress || 0) * 100)}%`; });
}
function liveSync() { // enter / leave the traced edit preview when the toggle, the view or the mode changes
 const on = live(); $('live').classList.toggle('on', !!S.render.live); if (on === liveWas) return; liveWas = on; fogVis();
 if (on) { ensurePT(); applyRender(); clearTimeout(rebuildT); applyLOD(pcam); cardMats(true); if (S.fog.on) buildPockets(); fogVis(); pt.setScene(scene, pcam); }
 else if (mode === 'edit') { cardMats(false); lodP = null; wake = performance.now(); }
}
async function setMode(m) {
 if (m === mode) return; mode = m; rPaused = false; if (pt) pt.pause = false; $('app').classList.toggle('rendering', m === 'render'); $('mEdit').classList.toggle('on', m === 'edit'); $('mRender').classList.toggle('on', m === 'render'); evApply();
 if (m === 'render') {
  prevView = view; endTool(); setView('cam'); tc.detach(); if (S.fog.on) buildPockets(); fogVis(); if (S.cam.af) applyCam(); buildSnow();
  if (!pt) {
   ensurePT();
  }
  liveWas = false;
  applyRender(); rbarUI(); $('hud').textContent = 'Building scene…'; clearTimeout(rebuildT); applyLOD(pcam); cardMats(true); await pt.setScene(scene, pcam); t0 = performance.now();
 } else { lodP = null; cardMats(false); $('hud').textContent = ''; rViewReset(); setView(prevView); select(sel); }
 applyArt();
}
setInterval(async () => {
 if (mode !== 'render' || !pt) return;
 const c = await pt.getSampleCountsAsync?.().catch(() => null), n = c ? Math.floor(c.avg) : 0, tg = pt.maxSamples, done = pt.complete, now = performance.now();
 if (n < (rc?.n ?? 0) - 1) t0 = now; // samples restarted (camera or scene changed)
 rc = { n, min: c?.min ?? 0 }; if (!done) tDone = 0; else { tDone ||= now; stage = ''; }
 $('hud').textContent = stage || `${n}${tg && !rStopped ? ' / ' + tg : ''} samples · ${(((tDone || now) - t0) / 1000).toFixed(1)}s${done ? (S.render.denoise ? ' · AI denoised' : ' · done') : rPaused ? ' · paused' : ''}`;
 $('rProg').firstChild.style.width = (done ? 100 : tg ? Math.min(100, n / tg * 100) : 0) + '%'; rbarUI();
}, 500);

// ---------- view / selection ----------
function setView(v) {
 view = v; active = { '3d': ecam, top: tcam, split: tcam, cam: pcam }[v]; sL.cam = active; sR.cam = pcam;
 ctlC.connect(v === 'split' ? sR : sL); ctlOn(); tcTo(sL); fogVis(); layout(); liveSync();
 document.querySelectorAll('#views button').forEach(b => b.classList.toggle('on', b.dataset.v === v)); $('lens').classList.toggle('on', v === 'cam' || v === 'split');
}
const ctlOn = (on = true) => { ctlE.enabled = on && active === ecam; ctlT.enabled = on && active === tcam; ctlC.enabled = on && (active === pcam || view === 'split'); };
// gizmo follows the viewport under the pointer (not mid-drag; the render camera is never moved from its own view)
function tcTo(el) { if (tc.dragging || (el.cam === pcam && tc.object === pcam)) return; tc.camera = el.cam; if (tc.domElement !== el) tc.connect(el); tc.showY = el.cam !== tcam || tc.mode !== 'translate'; }
[sL, sR].forEach(el => { el.addEventListener('pointerenter', () => { hoverCam = el.cam === pcam; tcTo(el); }); el.addEventListener('pointerleave', () => hoverCam = false); });
const camSettled = () => { aimSun(); if (S.cam.af) applyCam(); if (S.snowfall.on) buildSnow(); };
ctlC.addEventListener('change', () => { dirty('cam'); });
ctlC.addEventListener('end', () => { camSettled(); commit(); });
tc.addEventListener('dragging-changed', e => ctlOn(!e.value));
tc.addEventListener('objectChange', () => { const o = tc.object; if (o === pcam) { ctlC.target.copy(pcam.position).add(new THREE.Vector3(0, 0, -10).applyQuaternion(pcam.quaternion)); dirty('cam'); } else if (o) { ground(o); dirty('scene'); refreshMarks(); } objGui?.controllersRecursive().forEach(c => c.updateDisplay()); });
tc.addEventListener('mouseUp', () => { const o = tc.object; if (['trees', 'trail', 'scatter', 'prop'].includes(o?.userData.kind)) build(o); if (o === pcam) camSettled(); commit(); });
let down = null;
$('frame').addEventListener('pointerdown', e => down = [e.clientX, e.clientY]);
$('frame').addEventListener('pointerup', e => {
 if (!down || Math.hypot(e.clientX - down[0], e.clientY - down[1]) > 4 || tc.dragging || mode === 'render' || e.button || !pick(e)) return;
 let o = ray.intersectObjects(objs.children, true)[0]?.object; while (o && o.parent !== objs) o = o.parent; select(o || null);
});
function select(o) {
 const pv = PLK.includes(sel?.userData?.kind) || !!charOf(sel); sel = o; o && mode === 'edit' && !tool && !(o === pcam && active === pcam) ? tc.attach(o) : tc.detach(); outline(); objPanel(); if (curTool === 'move' && (pv || PLK.includes(o?.userData?.kind) || charOf(o))) { if (painted(o)) B.paint = brushFrom(o); toolUI(); } else if (curTool === 'brush' && isBL(o)) bsUI(); refreshMarks(); if (!tool && mode === 'edit') hint(selHint());
}
// Layers panel: newest on top, eye toggles visibility, double-click renames
const ICON = { trees: '♣', figure: '♟', person: '♟', group: '⚇', scatter: '⁂', trail: '∴', prop: '⌂', model: '◆', render: '◫' }, EYE = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M2 12s3.5-6.5 10-6.5S22 12 22 12s-3.5 6.5-10 6.5S2 12 2 12z"/><circle cx="12" cy="12" r="2.8"/></svg>';
function outline() {
 const items = [[pcam, 'Camera', 'render'], ...objs.children.slice().reverse().map(o => [o, o.name, o.userData.kind])];
 $('out').innerHTML = items.map(([o, n, k], i) => `<div class="it${o === sel ? ' sel' : ''}${o.visible ? '' : ' hid'}" data-i="${i}"><b class="eye" title="Show / hide">${i && o.visible ? EYE : ''}</b><i class="ic">${ICON[k] ?? '•'}</i><span title="Double-click to rename">${esc(n)}</span><em>${k}</em></div>`).join('');
 $('out').querySelectorAll('.it').forEach(el => {
  const o = items[+el.dataset.i][0], sp = el.querySelector('span');
  el.onclick = e => { if (e.target.closest('.eye') && o !== pcam) { o.visible = !o.visible; dirty('scene'); refreshMarks(); outline(); } else if (!sp.isContentEditable) select(o); };
  if (o !== pcam) sp.ondblclick = () => { sp.contentEditable = 'true'; sp.focus(); getSelection().selectAllChildren(sp); };
  sp.onblur = () => { sp.contentEditable = 'false'; o.name = sp.textContent.trim() || o.name; outline(); objPanel(); commit(); };
  sp.onkeydown = e => { if (e.key === 'Enter') { e.preventDefault(); sp.blur(); } };
 });
}

// ---------- GUI ----------
const gui = new GUI({ container: $('adj') }), sync = () => gui.controllersRecursive().forEach(c => c.updateDisplay());
let objGui = null;
function objPanel() {
 objGui?.destroy(); objGui = null; $('propT').textContent = sel ? (sel === pcam ? 'Camera' : sel.name) : ''; if (!sel) return;
 objGui = new GUI({ container: $('props') });
 const re = () => build(sel), rot = { get y() { return Math.round(sel.rotation.y / D2R); }, set y(v) { sel.rotation.y = v * D2R; } };
 if (sel === pcam) { objGui.add(pcam.position, 'y', .2, 60, .1).name('Height').onChange(() => dirty('cam')).onFinishChange(() => { camSettled(); commit(); }); return; }
 objGui.add(rot, 'y', -180, 180, 1).name('Rotation').onFinishChange(re);
 const p = sel.userData.p, area = (cMax, wMax, dMax) => p.pts ? objGui.add({ b: startPaint }, 'b').name(`Paint more (${p.pts.length} placed)`) : (objGui.add(p, 'count', 1, cMax, 1).name('Count'), objGui.add(p, 'width', 0, wMax, 1).name('Spread width'), objGui.add(p, 'depth', 0, dMax, 1).name('Spread depth'));
 const f = { trees: () => {
   objGui.add(p, 'preset', PRESETS).name('Species'); area(200, 300, 150);
   objGui.add(p, 'scale', .2, 2, .01).name('Size (1 = real)'); objGui.add(p, 'vary', 0, .8, .01).name('Size variation'); objGui.add(p, 'seed', 1, 999, 1).name('Seed'); objGui.add(p, 'lean', 0, 20, .5).name('Lean °'); objGui.add(p, 'twigs', .5, 2.5, .05).name('Twig density'); objGui.add(p, 'snow', 0, 1, .01).name('Snow on branches');
   objGui.addColor(p, 'bark').name('Bark'); objGui.add(p, 'leaves').name('Leaves'); objGui.addColor(p, 'leaf').name('Leaf colour');
  }, figure: () => {
   objGui.add(p, 'height', .8, 2.1, .01).name('Height'); objGui.add(p, 'pose', ['stand', 'walk', 'hand in hand']).name('Pose'); objGui.add(p, 'coat', ['coat', 'long coat', 'dress']).name('Clothing');
   objGui.add(p, 'hat').name('Hat'); objGui.add(p, 'scarf').name('Scarf'); objGui.addColor(p, 'color').name('Colour');
  }, person: () => {
   objGui.add({ e: () => editPose(sel) }, 'e').name('Pose…'); objGui.add(p, 'who', { Woman: 'woman', Man: 'man', Child: 'child' }).name('Figure'); objGui.add(p, 'pose', POSES).name('Pose'); objGui.add(p, 'mirror').name('Mirror'); objGui.add(p, 'tone', 0, 1, .01).name('Clothing darkness');
  }, model: () => {
   objGui.add(p, 'asset', [...MODELS.keys()]).name('Model'); objGui.add(p, 'scale', .01, 10, .01).name('Scale');
   if (modelRig(p.asset)) { objGui.add({ e: () => editPose(sel) }, 'e').name('Pose…'); objGui.add(p, 'pose', { 'As modelled': '', ...POSES }).name('Pose'); objGui.add(p, 'mirror').name('Mirror'); }
  }, scatter: () => {
   objGui.add(p, 'type', ['dry grass', 'reeds', 'branches', 'rocks']).name('Type'); area(2000, 200, 200);
   objGui.add(p, 'scale', .2, 3, .01).name('Size'); objGui.add(p, 'seed', 1, 999, 1).name('Seed'); objGui.add(p, 'snow', 0, 1, .01).name('Snow cover'); objGui.addColor(p, 'color').name('Colour');
  }, prop: () => {
   objGui.add(p, 'type', PROPS).name('Type'); objGui.add(p, 'scale', .3, 3, .01).name('Size (1 = real)'); objGui.add(p, 'seed', 1, 999, 1).name('Seed'); objGui.add(p, 'snow', 0, 1, .01).name('Snow cover');
  }, trail: () => {
   p.path || objGui.add(p, 'length', 2, 120, 1).name('Length'); objGui.add(p, 'walkers', 1, 4, 1).name('Walkers'); objGui.add(p, 'stride', .4, 1.2, .01).name('Stride');
   objGui.add(p, 'wander', 0, 1, .01).name('Wander'); objGui.add(p, 'seed', 1, 999, 1).name('Seed'); objGui.addColor(p, 'color').name('Print shade'); objGui.add(p, 'depth', .02, .3, .005).name('Snow depth'); objGui.add(p, 'drag', 0, 1, .01).name('Drag trench'); objGui.add(p, 'age', 0, 1, .01).name('Age (fresh → old)');
   objGui.add({ r: () => startDraw(sel) }, 'r').name(p.path ? 'Redraw path' : 'Draw a path for it'); if (p.path) objGui.add({ f: () => figAtEnd(sel) }, 'f').name('Figure at trail end');
  } };
 f[sel.userData.kind](); if (isBL(sel) && sel.userData.p.pts) objGui.add({ s: () => newBR(brushFrom(sel), 'Save this layer\'s look as brush preset') }, 's').name('Save as brush preset…'); else if (['trees', 'scatter', 'figure', 'person', 'prop'].includes(sel.userData.kind)) objGui.add({ s: () => newBR({ name: sel.name, kind: 'place', obj: sel.userData.kind, p: structuredClone(sel.userData.p), rot: 0 }, 'Save this object as a place preset') }, 's').name('Save as place preset…'); objGui.onFinishChange(e => { if (e.object === p) re(); commit(); });
 objGui.add({ dup: () => dup(sel) }, 'dup').name('Duplicate'); objGui.add({ d: () => del(sel) }, 'd').name('Delete');
}
const dup = o => { if (!o?.userData.kind) return; select(addObj(o.userData.kind, structuredClone(o.userData.p), [o.position.x + 3, 0, o.position.z], o.rotation.y, o.scale.x)); commit(); };
{
 const w = gui.addFolder('World');
 const tf = w.addFolder('Terrain'), re = () => buildTerrain();
 tf.add(EV, 'on').name('Elevation map (H)').onChange(evApply).listen(); tf.add(EV, 'step', { auto: 0, '0.5 m': .5, '1 m': 1, '2 m': 2, '5 m': 5, '10 m': 10 }).name('Contour step').onChange(() => EV.on && drawElev()); tf.add(S.terrain, 'hills', 0, 20, .1).name('Hills'); tf.add(S.terrain, 'drifts', 0, 2, .05).name('Wind drifts'); tf.add(S.terrain, 'tex', 0, 1.5, .05).name('Snow texture').onChange(() => { snowLook(); dirty('mat'); }); tf.add(S.terrain, 'scale', .002, .03, .001).name('Hill size'); tf.add(S.terrain, 'seed', 1, 99, 1).name('Seed');
 tf.add(S.terrain, 'lake').name('Lake'); tf.add(S.terrain, 'lakeX', -150, 150, 1).name('Lake X'); tf.add(S.terrain, 'lakeZ', -200, 50, 1).name('Lake Z');
 tf.add(S.terrain, 'lakeR', 8, 120, 1).name('Lake radius'); tf.add(S.terrain, 'mirror', 0, 1, .01).name('Water mirror'); tf.add(S.terrain, 'ripples', 0, 1, .01).name('Ripples'); tf.add(S.terrain, 'ice', 0, 1, .01).name('Shore ice'); tf.add(S.terrain, 'reeds', 0, 600, 1).name('Shore reeds'); tf.add({ c: () => { S.terrain.sculpt = ''; buildTerrain(); commit(); } }, 'c').name('Clear sculpted hills'); tf.onFinishChange(re);
 const sk = w.addFolder('Sky'); sk.addColor(S.sky, 'top').name('Zenith'); sk.addColor(S.sky, 'bottom').name('Horizon'); sk.add(S.sky, 'exponent', .3, 6, .1).name('Falloff'); sk.add(S.sky, 'intensity', 0, 3, .01).name('Strength'); sk.onChange(applySky);
 const sn = w.addFolder('Sun'); sn.add(S.sun, 'elev', -5, 90, .5).name('Elevation'); sn.add(S.sun, 'azim', 0, 360, 1).name('Direction'); sn.add(S.sun, 'intensity', 0, 5, .01).name('Strength'); sn.addColor(S.sun, 'color').name('Colour'); sn.onChange(applySun);
 const fg = w.addFolder('Fog volume'); fg.add(S.fog, 'on').name('On'); fg.add(S.fog, 'density', 0, .12, .001).name('Density'); fg.addColor(S.fog, 'color').name('Colour'); fg.add(S.fog, 'glow', 0, 3, .01).name('Brightness'); fg.add(S.fog, 'height', 5, 200, 1).name('Height'); fg.add(S.fog, 'falloff', 0, 1, .01).name('Ground hugging'); fg.add(S.fog, 'aniso', -.9, .9, .01).name('Forward scatter'); fg.add(S.fog, 'pockets', 0, 16, 1).name('Valley pockets'); fg.onChange(applyFog);
 const sf = w.addFolder('Snowfall'); sf.add(S.snowfall, 'on').name('On'); sf.add(S.snowfall, 'count', 100, 20000, 100).name('Flakes'); sf.add(S.snowfall, 'size', .002, .05, .001).name('Flake size'); sf.add(S.snowfall, 'area', 5, 150, 1).name('Depth'); sf.add(S.snowfall, 'streak', 0, 1, .01).name('Motion streak'); sf.add(S.snowfall, 'wind', -45, 45, 1).name('Wind angle'); sf.onFinishChange(buildSnow);
 const c = gui.addFolder('Camera'); c.add(S.cam, 'focal', 12, 300, 1).name('Focal length mm'); c.add(S.cam, 'fStop', .9, 32, .1).name('F-stop'); c.add(S.cam, 'focus', .3, 400, .01).name('Focus distance');
 c.add(S.cam, 'af').name('Autofocus centre'); c.add(S.cam, 'eye', .3, 3, .01).name('Walk eye height'); c.add(S.cam, 'blades', 0, 9, 1).name('Aperture blades'); c.add(S.cam, 'aspect', ['3:2', '4:5', '1:1', '16:9', '2:3', '21:9', ...(S.cam.aspect.match(/^(3:2|4:5|1:1|16:9|2:3|21:9)$/) ? [] : [S.cam.aspect])]).name('Frame').onChange(layout); c.onChange(applyCam);
 const r = gui.addFolder('Render (path traced)'); r.add(S.render, 'samples', 0, 4096, 16).name('Samples (0 = until stopped)'); r.add(S.render, 'bounces', 1, 20, 1).name('Light bounces'); r.add(S.render, 'fogBounces', 0, 8, 1).name('Fog bounces'); r.add(S.render, 'draft').name('Draft (fast)'); r.add(S.render, 'filter', 0, 1.5, .05).name('Pixel filter (soft edges, px)').onChange(v => { PXF.value = v; pt?.reset(); }); r.add(S.render, 'edAO').name('Ambient occlusion while editing').onChange(() => dirty('cam')); r.add(S.render, 'lod').name('LOD (distance)').onChange(() => { lodP = null; dirty('scene'); });
 r.add(S.render, 'res', .5, 2, .25).name('Resolution ×'); r.add(S.render, 'speed', 16, 200, 1).name('GPU ms per frame'); r.add(S.render, 'exposure', .2, 3, .01).name('Exposure'); r.add(S.render, 'tone', ['AgX', 'ACESFilmic', 'Neutral']).name('View transform'); r.add(S.render, 'denoise').name('AI denoise (OIDN)').onChange(setDenoise); r.onFinishChange(applyRender);
 const a = gui.addFolder('Art finish'); a.add(S.art, 'preset', Object.keys(ART)).name('Look').onChange(v => { Object.assign(S.art, ART[v]); sync(); });
 a.add(S.art, 'inEditor').name('Show while editing'); a.add(S.art, 'mono', 0, 1, .01).name('Monochrome'); a.add(S.art, 'sepia', 0, 1, .01).name('Warmth'); a.add(S.art, 'contrast', .5, 2, .01).name('Contrast'); a.add(S.art, 'bright', .5, 1.6, .01).name('Brightness');
 a.add(S.art, 'lift', 0, .4, .01).name('Lift blacks'); a.addColor(S.art, 'tint').name('Toning'); a.add(S.art, 'tintAmt', 0, 1, .01).name('Toning amount'); a.add(S.art, 'paper', 0, 1, .01).name('Paper'); a.add(S.art, 'grain', 0, 1, .01).name('Grain'); a.add(S.art, 'vignette', 0, 1, .01).name('Vignette'); a.onChange(applyArt);
 [tf, sn, sf, r].forEach(f => f.close()); gui.onFinishChange(() => commit());
}

// ---------- scene presets ----------
const SCENES = {
 'Return Home': { s: {}, cam: [0, 1.4, 4, .8, 1.1, -15], objs: [
  ['person', { who: 'woman', pose: 'walk_hold_r', tone: .95 }, [.4, 0, -14], Math.PI], ['person', { who: 'child', pose: 'walk_hold_l', tone: .95 }, [1.02, 0, -14], Math.PI], ['scatter', { count: 400, width: 40, depth: 25 }, [0, 0, -20], 0],
  ['trail', { length: 17, walkers: 2, wander: .15 }, [.8, 0, 2.2], 0],
  ['trees', { preset: 'Ash Small', count: 7, width: 140, depth: 30 }, [10, 0, -110]], ['trees', { preset: 'Oak Medium', scale: .4 }, [-28, 0, -62]],
  ['trees', { preset: 'Pine Medium', leaves: true, count: 16, width: 120, depth: 26, vary: .4, seed: 3, scale: .45 }, [-22, 0, -96]], ['trees', { preset: 'Pine Large', leaves: true, count: 5, width: 140, depth: 20, vary: .35, seed: 8, scale: .45 }, [8, 0, -128]],
  ['trees', { preset: 'Pine Small', leaves: true, scale: .4, seed: 5 }, [-23.5, 0, -59]],
  ['scatter', { type: 'dry grass', count: 260, width: 130, depth: 16, seed: 21, scale: 1.3, snow: .22, color: '#4f4536' }, [-18, 0, -82]], ['trees', { preset: 'Pine Small', leaves: true, count: 10, width: 130, depth: 12, scale: .22, vary: .55, seed: 22, well: .5 }, [-18, 0, -84]], ['trees', { preset: 'Hornbeam Small', count: 8, width: 130, depth: 10, scale: .3, vary: .5, seed: 23, well: .3 }, [-18, 0, -81]], ['scatter', { type: 'rocks', count: 14, width: 60, depth: 30, seed: 6, scale: .7, snow: .8 }, [-5, 0, -36]],
  ['trail', { length: 30, stride: .38, wander: .35, depth: .05, drag: .1, seed: 4 }, [-9, 0, -22], .9]] },
 'Fog Grove': { s: { fog: { density: .02, pockets: 10 }, cam: { focal: 50, aspect: '4:5' } }, cam: [0, 1.6, 8, 0, 5, -40], objs: [
  ['trees', { preset: 'Pine Large', leaves: true, count: 3, width: 30, depth: 10, scale: .3, vary: .3, seed: 41 }, [4, 0, -38]], ['trees', { preset: 'Pine Medium', leaves: true, count: 6, width: 50, depth: 20, scale: .35, vary: .35, seed: 42 }, [-6, 0, -30]],
  ['trees', { preset: 'Pine Small', leaves: true, count: 5, width: 30, depth: 14, scale: .45, vary: .4, seed: 43 }, [0, 0, -18]], ['trees', { preset: 'Pine Small', leaves: true, count: 6, width: 20, depth: 10, scale: .06, vary: .5, seed: 44, well: .3 }, [-3, 0, -14]],
  ['trees', { preset: 'Pine Medium', leaves: true, count: 14, width: 120, depth: 30, scale: .4, vary: .4, seed: 45 }, [0, 0, -70]],
  ['scatter', { type: 'dry grass', count: 120, width: 40, depth: 20, seed: 46, scale: 1.1, snow: .3, color: '#4f4536' }, [0, 0, -20]], ['scatter', { type: 'dry grass', count: 60, width: 14, depth: 8, seed: 49, scale: .8, snow: .4, color: '#5a4c3a' }, [-5, 0, -9]],
  ['scatter', { type: 'branches', count: 40, width: 30, depth: 16, seed: 47, scale: .8, snow: .5, color: '#4a3f35' }, [0, 0, -16]], ['scatter', { type: 'rocks', count: 12, width: 30, depth: 16, seed: 48, scale: .45, snow: .75, color: '#5d5a55' }, [2, 0, -18]],
  ['trail', { length: 25, stride: .3, wander: .5, depth: .04, drag: .05, seed: 9 }, [-2, 0, -6], .6]] },
 'Lone Walker': { s: { terrain: { hills: 2 }, fog: { density: .016 }, snowfall: { on: true, count: 9000, size: .007, area: 40 }, cam: { focal: 85, fStop: 2.8, aspect: '3:2' }, art: { preset: 'Snowfall Silver', ...ART['Snowfall Silver'] } },
  cam: [0, 1.6, 6, 1.5, 1.2, -12], objs: [
  ['trees', { preset: 'Aspen Medium', bark: '#d9d5cc', count: 45, width: 150, depth: 26, scale: .5 }, [0, 0, -48]],
  ['person', { who: 'man', pose: 'walk', tone: .95 }, [1.5, 0, -12], Math.PI / 2], ['trail', { length: 30, wander: .1 }, [1.3, 0, -12], Math.PI / 2]] },
 'Still Water': { s: { terrain: { hills: 3, lake: true, lakeX: 0, lakeZ: -52, lakeR: 42 }, fog: { density: .017 }, sun: { intensity: 0 }, cam: { focal: 40, fStop: 11, aspect: '3:2', af: false, focus: 60 }, art: { preset: 'Etching', ...ART['Etching'] } },
  cam: [0, 1.5, 0, 0, 7, -80], objs: [
  ['trees', { preset: 'Ash Medium', count: 16, width: 120, depth: 16 }, [0, 0, -112]], ['trees', { preset: 'Oak Small', count: 6, width: 60, depth: 10, seed: 4 }, [-34, 0, -100]],
  ['trees', { preset: 'Ash Large', scale: .5, seed: 9 }, [20, 0, -94]]] },
 'Hill Line': { s: { terrain: { hills: 9, scale: .008 }, fog: { density: .011 }, cam: { focal: 70, aspect: '3:2' } }, cam: [0, 2, 10, 4, 3, -30], objs: [
  ['trees', { preset: 'Pine Medium', leaves: true, count: 34, width: 170, depth: 30, scale: .4, vary: .4 }, [0, 0, -125]], ['trees', { preset: 'Pine Small', leaves: true, count: 12, width: 160, depth: 50, scale: .3, vary: .5, seed: 7, well: .4 }, [0, 0, -112]],
  ['scatter', { type: 'dry grass', count: 340, width: 170, depth: 16, seed: 31, scale: 1.3, snow: .22, color: '#4f4536' }, [0, 0, -108]], ['trees', { preset: 'Pine Small', leaves: true, count: 14, width: 170, depth: 12, scale: .22, vary: .55, seed: 32, well: .5 }, [0, 0, -110]], ['trees', { preset: 'Hornbeam Small', count: 10, width: 170, depth: 10, scale: .3, vary: .5, seed: 33, well: .3 }, [0, 0, -107]],
  ['trees', { preset: 'Pine Medium', leaves: false, snow: .15, scale: .38, seed: 11, lean: 9 }, [-22, 0, -108]], ['trees', { preset: 'Oak Medium', scale: .35, seed: 5 }, [7, 0, -30]],
  ['person', { who: 'woman', pose: 'walk', tone: .75 }, [3.5, 0, -29], Math.PI / 2 + .3], ['trail', { length: 26, wander: .15 }, [3.3, 0, -28.9], Math.PI / 2 + .3]] },
};
function applyState(st) {
 endTool(); objs.children.slice().forEach(del); const d = DEF();
 if (!st.u) st = { ...st, objs: st.objs.map(o => o[0] === 'trees' ? [o[0], { ...o[1], scale: Math.min(2, (o[1].scale ?? .45) / .45) }, ...o.slice(2)] : o) };
 for (const k in d) Object.assign(S[k], d[k], st.s?.[k] || {});
 S.shots = structuredClone(st.s?.shots ?? []);
 buildTerrain(); st.objs.forEach(o => addObj(...o));
 const [x, y, z, tx, ty, tz] = st.cam; pcam.position.set(x, y + H(x, z), z); ctlC.target.set(tx, ty + H(tx, tz), tz); pcam.lookAt(ctlC.target);
 ecam.position.set(x + 25, y + 18 + H(x, z), z + 30); ctlE.target.copy(ctlC.target);
 applySky(); applySun(); applyFog(); applyRender(); applyCam(); buildSnow(); applyArt(); layout(); sync(); setView('cam');
 ctlT.target.set(tx, 0, tz); tcam.position.set(tx, 600, tz); tcam.zoom = 1; tcam.updateProjectionMatrix(); select(null); renderShots(); hist = []; hi = -1; commit();
}
const serialize = () => ({ u: 2, s: structuredClone(S), cam: [...pcam.position.toArray(), ...ctlC.target.toArray()].map((v, i) => i % 3 === 1 ? v - H(i < 3 ? pcam.position.x : ctlC.target.x, i < 3 ? pcam.position.z : ctlC.target.z) : v),
 objs: objs.children.map(o => [o.userData.kind, o.userData.p, o.position.toArray(), o.rotation.y, o.scale.x]) });
$('preset').innerHTML = '<option disabled>Scene presets</option>' + Object.keys(SCENES).map(k => `<option>${k}</option>`).join('');
$('preset').onchange = e => { applyState(SCENES[e.target.value]); e.target.blur(); };

// ---------- io ----------
async function saveFile(name, blob) {
 const d = window.claude?.use ? await window.claude.use('downloads').catch(() => null) : null;
 if (d) return d.save({ filename: name, data: blob }).catch(e => e.code !== 'declined' && fail('Could not save here: ' + e.code));
 const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}
$('save').onclick = () => saveFile('forest-scene.json', new Blob([JSON.stringify(serialize())], { type: 'application/json' }));
$('load').onclick = () => $('file').click();
$('file').onchange = async e => { const f = e.target.files[0]; if (f) applyState(JSON.parse(await f.text())); e.target.value = ''; };
let wantCap = false;
// ---------- AI denoise: the path tracer's own OIDN pass (HDR, with albedo + normal guides), run when sampling stops ----------
const OIDNW = 'https://cdn.jsdelivr.net/npm/oidn-weights@2.3.0-1/';
let denoiser = null, rc = null, tDone = 0, rPaused = false, rStopped = false;
function grainMap(src, w, h, out = document.createElement('canvas')) {
 const s = 4, sw = Math.max(1, w / s | 0), sh = Math.max(1, h / s | 0), lc = Object.assign(document.createElement('canvas'), { width: sw, height: sh }), lx = lc.getContext('2d', { willReadFrequently: true });
 lx.drawImage(src, 0, 0, sw, sh); const L = lx.getImageData(0, 0, sw, sh).data; out.width = w; out.height = h;
 const x = out.getContext('2d'), id = x.createImageData(w, h), d = id.data, r = Math.random, cw = (w >> 1) + 1, co = Float32Array.from({ length: cw * ((h >> 1) + 1) }, () => r() + r() - 1);
 for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
  const q = (Math.min(sh - 1, j / s | 0) * sw + Math.min(sw - 1, i / s | 0)) * 4, l = (L[q] * .2126 + L[q + 1] * .7152 + L[q + 2] * .0722) / 255;
  const g = (r() + r() + r() - 1.5) * .8 + co[(j >> 1) * cw + (i >> 1)] * .6, v = 128 + g * 120 * Math.min(1, 1.6 * (1 - l) ** 1.2), o = (j * w + i) * 4;
  d[o] = d[o + 1] = d[o + 2] = v; d[o + 3] = 255;
 }
 x.putImageData(id, 0, 0); return out;
}
let gT = -1e9; const grainTick = t => { if (!S.art.grain || !(mode === 'render' || S.art.inEditor) || t - gT < 1500) return; gT = t; const k = Math.min(1, 1600 / Math.max(canvas.width, canvas.height)); grainMap(canvas, canvas.width * k | 0, canvas.height * k | 0, $('grain')); };
function setDenoise() {
 if (!pt) return;
 if (S.render.denoise && !denoiser) { denoiser = new OIDNDenoiser({ initUNetFromURL, auxWeightsUrl: OIDNW + 'rt_hdr_alb_nrm.tza', colorWeightsUrl: OIDNW + 'rt_hdr.tza' }); denoiser.addEventListener('error', e => fail('AI denoise failed: ' + (e.error?.message ?? e.message ?? 'unknown error'))); }
 pt.setDenoiser(S.render.denoise ? denoiser : null);
}
// stop sampling at the current count; the attached denoiser then runs on what is there
function denoiseNow() {
 if (mode !== 'render') return setMode('render');
 if (!S.render.denoise) { S.render.denoise = true; setDenoise(); sync(); return hint('AI denoise turned on: it runs when sampling stops'); }
 pt.pause = rPaused = false; pt.maxSamples = Math.max(1, Math.floor(rc?.min ?? 1)); rStopped = true; rbarUI();
}
function stopToggle() {
 if (mode !== 'render' || !pt) return;
 if (rPaused || rStopped || pt.complete) { pt.pause = rPaused = false; if (rStopped || pt.complete) { pt.maxSamples = maxS() > (rc?.n ?? 0) || !maxS() ? maxS() : 0; rStopped = false; } }
 else pt.pause = rPaused = true;
 rbarUI();
}
let bwLook = 'Return Home';
function colourToggle() {
 const col = S.art.mono < .5; if (!col) bwLook = S.art.preset;
 S.art.preset = col ? (ART[bwLook] && ART[bwLook].mono > .5 ? bwLook : 'Return Home') : 'Overcast photo'; Object.assign(S.art, ART[S.art.preset]); applyArt(); sync(); commit(); rbarUI();
}
function rbarUI() {
 $('rStop').textContent = rPaused || rStopped || pt?.complete ? '▶ Continue' : '■ Stop'; $('rS').value = S.render.samples; $('rCol').textContent = S.art.mono < .5 ? 'Black & white' : 'Colour';
 $('rDn').disabled = !!pt?.complete && S.render.denoise;
 const { outW: w, outH: h } = S.render, k = `${w}x${h}`; $('rRes').value = [...$('rRes').options].some(o => o.value === k) ? k : 'c'; if (document.activeElement !== $('rW') && document.activeElement !== $('rH')) { $('rW').value = w || ''; $('rH').value = h || ''; }
}
$('dnBtn').onclick = $('rDn').onclick = denoiseNow; $('mStop').onclick = $('rStop').onclick = stopToggle; $('mCol').onclick = $('rCol').onclick = colourToggle;
$('rS').onchange = e => { S.render.samples = +e.target.value; rStopped = false; applyRender(); sync(); commit(); };
$('rSave').onclick = () => $('snap').click();
function setOut(w, h) {
 w = Math.min(8192, Math.max(0, w | 0)); h = Math.min(8192, Math.max(0, h | 0)); Object.assign(S.render, w && h ? { outW: w, outH: h } : { outW: 0, outH: 0 });
 if (w && h) { const g = (a, b) => b ? g(b, a % b) : a, d = g(w, h); S.cam.aspect = `${w / d}:${h / d}`; }
 layout(); dirty('cam'); dirty('reset'); rbarUI(); sync(); commit();
}
$('rRes').onchange = e => { if (e.target.value !== 'c') setOut(...e.target.value.split('x').map(Number)); else $('rW').focus(); };
$('rW').onchange = $('rH').onchange = () => setOut(+$('rW').value, +$('rH').value);
$('snap').onclick = () => { if (view === 'split' && mode === 'edit') setView('cam'); wantCap = true; };
function compose(src) {
 const ex = mode === 'render' && S.render.outW, w = ex ? S.render.outW : src.width, h = ex ? S.render.outH : src.height, c = document.createElement('canvas'), x = c.getContext('2d'), A = S.art, art = mode === 'render' || A.inEditor;
 c.width = w; c.height = h; if (art) x.filter = filt(); x.drawImage(src, 0, 0, w, h); x.filter = 'none';
 if (art) {
  const L = (op, a, f) => { x.globalCompositeOperation = op; x.globalAlpha = a; f(); };
  if (A.ca) { const k = A.ca * 1e-3, ch = (sc, m) => { const t = document.createElement('canvas'); t.width = w; t.height = h; const y = t.getContext('2d'); y.drawImage(c, (w - w * sc) / 2, (h - h * sc) / 2, w * sc, h * sc); y.globalCompositeOperation = 'multiply'; y.fillStyle = m; y.fillRect(0, 0, w, h); return t; }, R_ = ch(1 + k, '#f00'), G_ = ch(1, '#0f0'), B_ = ch(1 - k, '#00f'); x.globalCompositeOperation = 'copy'; x.drawImage(R_, 0, 0); x.globalCompositeOperation = 'lighter'; x.drawImage(G_, 0, 0); x.drawImage(B_, 0, 0); }
  L('screen', 1, () => { x.fillStyle = liftRGB(A); x.fillRect(0, 0, w, h); });
  L('color', A.tintAmt, () => { x.fillStyle = A.tint; x.fillRect(0, 0, w, h); });
  L('multiply', A.paper, () => x.drawImage(paper, 0, 0, w, h));
  L('overlay', A.grain, () => x.drawImage(grainMap(c, w, h), 0, 0));
  L('multiply', A.vignette, () => { const g = x.createRadialGradient(w / 2, h / 2, 0, w / 2, h / 2, Math.hypot(w, h) / 2); VIG.forEach(([t, v]) => g.addColorStop(t, `rgb(${v},${v},${v})`)); x.fillStyle = g; x.fillRect(0, 0, w, h); });
 }
 c.toBlob(b => saveFile(`forest-studio-${new Date().toISOString().slice(0, 19).replace(/:/g, '-')}.png`, b), 'image/png');
}

// ---------- buttons / keys ----------
$('mEdit').onclick = () => setMode('edit'); $('mRender').onclick = () => setMode('render');
document.querySelectorAll('#views button').forEach(b => b.onclick = () => { setView(b.dataset.v); select(sel); });
$('undo').onclick = () => undo(-1); $('redo').onclick = () => undo(1);
document.querySelectorAll('.vv').forEach(b => b.onclick = () => { setView(b.dataset.v); select(sel); });
$('mDesel').onclick = () => select(null); $('mDup').onclick = $('lDup').onclick = () => dup(sel); $('mDel').onclick = $('lDel').onclick = () => { del(sel); commit(); };
$('mGuides').onclick = () => $('guide').click(); $('mRender2').onclick = () => setMode('render');
$('newS').onclick = () => applyState({ s: {}, cam: SCENES['Return Home'].cam, objs: [] });
$('mHelp').onclick = () => fail(`<b>Tools</b> (left strip)<br><kbd>V</kbd> move/select · <kbd>O</kbd> place trees, cover, figures · <kbd>Y</kbd> people and poses · <kbd>B</kbd> forest brush · <kbd>E</kbd> eraser · <kbd>U</kbd> sculpt hills · <kbd>P</kbd> trail pen · <kbd>I</kbd> focus picker · <kbd>C</kbd> camera<br>
Every tool's settings sit in the bar at the top: drag a label sideways to change its value, like Photoshop. <kbd>[</kbd> <kbd>]</kbd> brush size, <kbd>Shift</kbd> <kbd>[</kbd> <kbd>]</kbd> hardness, <kbd>Alt</kbd> flips paint/erase and raise/lower while held, <kbd>Shift</kbd>-drag a label for 10× steps, <kbd>Enter</kbd>/<kbd>Esc</kbd> accept/revert a typed value. Brush presets are in the Brushes panel on the right; <b>＋ New preset</b> saves your own.<br><br>
<b>Views</b> <kbd>1</kbd> 3D · <kbd>2</kbd> top · <kbd>3</kbd> top + camera · <kbd>0</kbd> camera. In the top view drag the yellow rings to move the camera and its aim.<br>
<b>Camera</b> <kbd>W A S D</kbd> fly, <kbd>Q</kbd>/<kbd>E</kbd> down/up, <kbd>Shift</kbd> faster, right-drag to look (3D view: middle-drag orbits, right-drag pans; left click only selects), wheel zooms the lens, <kbd>Ctrl</kbd>+wheel moves. <kbd>Alt 1-9</kbd> recalls shots.<br>
<b>Edit</b> <kbd>G</kbd> <kbd>R</kbd> <kbd>S</kbd> move/rotate/scale · <kbd>Ctrl J</kbd> duplicate · <kbd>Ctrl D</kbd> deselect · <kbd>Del</kbd>/<kbd>Backspace</kbd> delete · <kbd>Ctrl Z</kbd> undo (mid-stroke it takes the stroke back) · <kbd>Ctrl Shift Z</kbd> redo · <kbd>Space</kbd>-drag pan · <kbd>Ctrl +/-/0</kbd> zoom · <kbd>Ctrl S</kbd> save · <kbd>Ctrl O</kbd> open · <kbd>V</kbd> back to Move · <kbd>Esc</kbd> cancel<br>
<b>Render</b> <kbd>Ctrl Enter</kbd> render / back to edit · <kbd>N</kbd> AI denoise now · <kbd>Space</kbd> stop / continue. The colour button in the render bar switches the finish between colour and black &amp; white.<br><br><span style="color:#8e8e8e">Click to close</span>`);
const near = () => { const t = (active === pcam ? ctlC : active === tcam ? ctlT : ctlE).target; return [t.x, 0, t.z]; };

// import: models become Model objects; texture slot from the file name, channel from the Megascans suffix
const gltf = new GLTFLoader();
// stand it on the ground; scans without normals (e.g. Meshy) get smooth ones
function addModel(name, root) { root.traverse(c => { if (c.isMesh && !c.geometry.attributes.normal) { c.geometry.computeVertexNormals(); c.material.flatShading = false; } if (c.isMesh && !c.material.map) c.material.color.set('#4a4642'); }); root.updateMatrixWorld(true); root.position.y -= new THREE.Box3().setFromObject(root).min.y; MODELS.set(name, root); RIGS.delete('asset:' + name); for (const k of PMESH.keys()) k.startsWith('asset:' + name + '|') && PMESH.delete(k); objs.children.filter(o => o.userData.p?.asset === name).forEach(build); if (curTool === 'people' || charOf(sel)) toolUI(); }
async function importFiles(files) {
 const skip = [];
 for (const f of files) {
  const n = f.name.toLowerCase();
  if (/\.(glb|gltf)$/.test(n)) { const buf = await f.arrayBuffer(); keepModel(f.name, buf.slice(0)); const g = await gltf.parseAsync(buf, ''); addModel(f.name, g.scene); const st = await modelPose(f.name); if (st) { if (modelRig(f.name)) { Object.assign(PP, { who: '@' + f.name, pose: st.pose, mirror: st.mirror, scale: st.scale }); setTool('people'); } else startPlace('model', st, Math.PI); } continue; }
  const slot = /snow/.test(n) ? 'snow' : /bark|trunk|wood/.test(n) ? 'bark' : /ice|frost|frozen/.test(n) ? 'ice' : null, ch = /normal|nrm/.test(n) ? 'normalMap' : /rough/.test(n) ? 'roughnessMap' : /albedo|basecolor|base_color|diffuse|color/.test(n) ? 'map' : null;
  slot && ch ? setTex(slot, ch, URL.createObjectURL(f)) : skip.push(f.name);
 }
 if (skip.length) fail('Not used (name needs snow/bark/ice and albedo/normal/roughness): ' + skip.join(', '));
}
$('imp').onclick = () => $('impF').click(); $('impF').onchange = e => { importFiles([...e.target.files]); e.target.value = ''; };
$('main').addEventListener('dragover', e => e.preventDefault()); $('main').addEventListener('drop', e => { e.preventDefault(); importFiles([...e.dataTransfer.files]); });
// imported models stay in this browser (IndexedDB, newest 12), so they come back after a reload and in Recent
const MDB = new Promise(r => { try { const q = indexedDB.open('fs-models', 1); q.onupgradeneeded = () => q.result.createObjectStore('m'); q.onsuccess = () => r(q.result); q.onerror = () => r(null); } catch { r(null); } });
const mdb = async (mode, fn) => { const d = await MDB; if (!d) return; return new Promise((ok, no) => { const t = d.transaction('m', mode), q = fn(t.objectStore('m')); t.oncomplete = () => ok(q?.result); t.onerror = () => no(t.error); }); };
async function keepModel(name, buf) {
 try { await mdb('readwrite', st => st.put({ buf, t: Date.now() }, name)); const ks = await mdb('readonly', st => st.getAllKeys()), vs = await mdb('readonly', st => st.getAll());
  const old = ks.map((k, i) => [k, vs[i].t]).sort((a, b) => b[1] - a[1]).slice(12); if (old.length) await mdb('readwrite', st => old.forEach(([k]) => st.delete(k))); } catch (e) { console.warn('could not keep model', e); }
}
mdb('readonly', st => st.getAllKeys()).then(async ks => { for (const k of ks ?? []) { if (MODELS.has(k)) continue; const v = await mdb('readonly', st => st.get(k)); try { addModel(k, (await gltf.parseAsync(v.buf, '')).scene); } catch { } } });
// recently placed people and models (figure + pose), newest first
let RECENT = JSON.parse(localStorage.getItem('fs-recent') || '[]');
// People panel view, like Photoshop's Brushes panel: thumbnail size / list, folded groups, search
const PV = Object.assign({ view: 'large', fold: {}, q: '' }, JSON.parse(localStorage.getItem('fs-pview') || '{}')), pvSave = () => localStorage.setItem('fs-pview', JSON.stringify({ view: PV.view, fold: PV.fold }));
function addRecent(kind, p) {
 const r = kind === 'person' ? { who: p.who, pose: p.pose, mirror: !!p.mirror, tone: p.tone ?? 0 } : { who: '@' + p.asset, pose: p.pose ?? '', mirror: !!p.mirror, scale: p.scale ?? 1 }, k = r.who + '|' + r.pose + '|' + r.mirror;
 RECENT = [r, ...RECENT.filter(x => x.who + '|' + x.pose + '|' + x.mirror !== k)].slice(0, 8); localStorage.setItem('fs-recent', JSON.stringify(RECENT));
}
// characters: the bundled people plus every imported model with a skeleton we can pose ('@' + file name)
const charOf = o => o && (o.userData?.kind === 'person' || o.userData?.kind === 'model' && modelRig(o.userData.p.asset)) ? o : null;
const figures = () => [...FIG, ...[...MODELS.keys()].filter(n => modelRig(n)).map(n => ['@' + n, n.replace(/\.(glb|gltf)$/i, '')])];
const modelScale = a => { const h = modelRig(a)?.height ?? 1.75; return h > .5 && h < 2.4 ? 1 : +(1.75 / h).toFixed(4); };
const poseName = id => poseLib()?.poses.find(q => q.id === id)?.name ?? (id ? id : 'As modelled');
// what the People tool places next
function placePP() {
 if (PP.who.startsWith('@')) { const a = PP.who.slice(1); if (!modelRig(a)) PP.who = 'woman'; else return startPlace('model', { asset: a, pose: PP.pose, mirror: PP.mirror, scale: PP.scale ?? modelScale(a) }, Math.PI); }
 startPlace('person', { who: PP.who, pose: PP.pose || 'stand', mirror: PP.mirror, tone: PP.tone }, Math.PI);
}
// the People panel and [ ] act on the selected character: pose, mirror and (people) figure change at once, one undo step each
function setChar(o, s) { const p = o.userData.p; if (s.who && o.userData.kind === 'person' && !s.who.startsWith('@')) p.who = s.who; if ('pose' in s) p.pose = s.pose; if ('mirror' in s) p.mirror = s.mirror; build(o); commit(); objPanel(); }
function stepPose(d) {
 const L = poseLib(); if (!L) return; const P = [...new Set(L.poses.map(q => q.cat))].flatMap(c => L.poses.filter(q => q.cat === c)); // the panel's order
 const T = curTool === 'move' ? charOf(sel) : null, cur = T ? T.userData.p.pose : PP.pose, i = P.findIndex(q => q.id === cur), q = P[(i + d + P.length) % P.length];
 if (T) setChar(T, { pose: q.id }); else { PP.pose = q.id; setTool('people'); } renderBrushes('people'); hint(q.name);
}
// ---------- pose dialog glue ----------
async function ppDialog() {
 const a = PP.who.startsWith('@') && PP.who.slice(1), s = a ? await modelPose(a, { pose: PP.pose, mirror: PP.mirror, scale: PP.scale }) : await personPose(PP);
 if (!s) return; Object.assign(PP, a ? { pose: s.pose, mirror: s.mirror, scale: s.scale } : s); setTool('people'); renderBrushes('people');
}
const FIG = [['woman', 'Woman'], ['man', 'Man'], ['child', 'Child']];
const personPose = (p, change) => poseDialog({ title: 'Pose — Person', state: { who: whoOf(p.who), pose: p.pose, mirror: !!p.mirror, tone: p.tone ?? 0 }, figures: FIG, tone: true, change,
 preview: s => meshGroup(personMeshes(s.who, s.pose, s.mirror), s.tone) });
// an imported model: a rig we recognise gets the dialog (Cancel = don't place it); anything else is placed as it is
async function modelPose(asset, p = {}, change) {
 const rig = modelRig(asset); if (!rig) return change ? null : { asset };
 const h0 = rig.height, hum = h0 > .5 && h0 < 2.4, H0 = p.scale ? h0 * p.scale : hum ? h0 : 1.75; // a rig in centimetres or inches starts at a person's height
 const st = await poseDialog({ title: 'Pose — ' + asset, state: { pose: p.pose ?? 'stand', mirror: !!p.mirror, height: H0 }, height: true, asModelled: true,
  change: change && (s => change({ pose: s.pose, mirror: s.mirror, scale: s.height / h0 })),
  preview: s => s.pose ? meshGroup(posed('asset:' + asset, rig, s.pose, s.mirror), 0, s.height / h0) : Object.assign(SkeletonUtils.clone(MODELS.get(asset)), { scale: new THREE.Vector3().setScalar(s.height / h0) }) });
 return st && { asset, pose: st.pose, mirror: st.mirror, scale: +(st.height / h0).toFixed(4) };
}
// re-pose a placed person or model; the scene object follows the dialog live, Cancel puts it back
async function editPose(o) {
 if (!o) return; const p = o.userData.p, live = s => { Object.assign(p, s); build(o); };
 const s = o.userData.kind === 'person' ? await personPose(p, live) : await modelPose(p.asset, p, live);
 if (s) { live(o.userData.kind === 'person' ? { who: s.who, pose: s.pose, mirror: s.mirror, tone: s.tone } : { pose: s.pose, mirror: s.mirror, scale: s.scale }); commit(); objPanel(); }
}
POSEP.then(L => { for (const k in POSES) delete POSES[k]; L.poses.forEach(p => POSES[p.name] = p.id); rebuildPeople(); objPanel(); if (curTool === 'people') toolUI(); }).catch(e => fail('Could not load the pose library: ' + e.message));
// bundled assets, if present: { textures: { snow: { map, normalMap, roughnessMap }, ... }, models: { name: file } }, paths relative to assets/
fetch('assets/manifest.json', { cache: 'no-cache' }).then(r => r.ok ? r.json() : {}).then(m => {
 for (const [slot, chs] of Object.entries(m.textures || {})) for (const [ch, u] of Object.entries(chs)) TEX[slot] && setTex(slot, ch, 'assets/' + u);
 for (const [name, u] of Object.entries(m.models || {})) loadGLB('assets/' + (u.file ?? u)).then(g => addModel(name, g.scene), e => fail(`Could not load ${name}: ${e.message}`));
}).catch(() => {});
addEventListener('keydown', e => {
 if (e.target.isContentEditable || e.target.closest?.('input,select,textarea,[contenteditable]')) return; const k = e.key.toLowerCase(), ctl = e.ctrlKey || e.metaKey, rp = e.repeat;
 if (ctl && (k === 'z' || k === 'y')) { e.preventDefault(); if (tool?.on) { const h0 = hi; cancelStroke(); if (hi === h0) return; } return undo(k === 'y' || e.shiftKey ? 1 : -1); } // mid-stroke: finish it, then undo takes it back
 if (ctl && { s: 1, o: 1, d: 1, j: 1, enter: 1 }[k]) { e.preventDefault(); if (rp) return; return k === 'enter' ? setMode(mode === 'render' ? 'edit' : 'render') : k === 'j' ? mode === 'edit' && sel && dup(sel) : k === 'd' ? select(null) : $(k === 's' ? 'save' : 'load').click(); }
 if (ctl && (k === '0' || k === '=' || k === '+' || k === '-')) { e.preventDefault(); if (mode === 'render') { k === '0' ? rViewReset() : (rz = Math.min(16, Math.max(1, rz * (k === '-' ? 1 / 1.25 : 1.25))), rz === 1 && (rt = [0, 0]), rView()); } else if (k !== '0') { S.cam.focal = Math.round(Math.max(14, Math.min(300, S.cam.focal * (k === '-' ? 1 / 1.15 : 1.15)))); applyCam(); sync(); commit(); } return; }
 if (k === ' ' && mode === 'edit' && !e.repeat) { e.preventDefault(); return spacePan(true); }
 if (e.altKey && k >= '1' && k <= '9') { e.preventDefault(); return recall(+k - 1); }
 if (mode === 'render' && (k === 'n' || k === ' ')) { e.preventDefault(); return k === 'n' ? denoiseNow() : stopToggle(); }
 if ((e.code === 'BracketLeft' || e.code === 'BracketRight') && !ctl && mode === 'edit' && (curTool === 'people' || curTool === 'move' && charOf(sel))) { e.preventDefault(); return stepPose(e.code === 'BracketRight' ? 1 : -1); }
 if ((e.code === 'BracketLeft' || e.code === 'BracketRight') && !ctl && mode === 'edit' && ['brush', 'erase', 'sculpt'].includes(curTool)) { e.preventDefault(); const b = curTool === 'erase' ? B.paint : br(), up = e.code === 'BracketRight'; e.shiftKey ? b.hard = Math.max(0, Math.min(100, b.hard + (up ? 10 : -10))) : b.size = +Math.max(1, Math.min(80, b.size * (up ? 1.15 : 1 / 1.15))).toFixed(1); if (tool?.at) ringAt(tool.at); bsGui?.controllersRecursive().forEach(c => c.updateDisplay()); return optsUI(); } // e.code: Shift turns [ into {
 if (tool?.type === 'place' && k === 'r' && !ctl) { if (rp) return; tool.rot += Math.PI / 4; tool.ghost.rotation.y = tool.rot; return; }
 if (e.key === 'F12') { e.preventDefault(); setMode('render'); }
 else if (e.key === 'Escape') tool?.on ? cancelStroke() : tool && (tool.type === 'focus' || tool.type === 'draw' && tool.target) ? endTool() : tool ? select(null) : mode === 'render' ? setMode('edit') : select(null);
 else if (k === 'shift') keys.add(k);
 else if (k.length === 1 && 'wasdqe'.includes(k) && !ctl && flyable()) { keys.add(k); e.preventDefault(); }
 else if (mode !== 'edit') return;
 else if ('1230'.includes(k) && k.length === 1) { setView({ 1: '3d', 2: 'top', 3: 'split', 0: 'cam' }[k]); select(sel); }
 else if (!ctl && !e.altKey && k === 'h') { if (rp) return; EV.on = !EV.on; evApply(); }
 else if (!ctl && !e.altKey && { v: 1, o: 1, y: 1, b: 1, e: 1, u: 1, p: 1, t: 1, i: 1, c: 1 }[k]) rp || setTool({ v: 'move', o: 'place', y: 'people', b: 'brush', e: 'erase', u: 'sculpt', p: 'trail', t: 'trail', i: 'focus', c: 'cam' }[k]);
 else if (k === 'g' || k === 'r' || k === 's') { tc.setMode({ g: 'translate', r: 'rotate', s: 'scale' }[k]); tc.showY = tc.camera !== tcam || tc.mode !== 'translate'; optsUI(); }
 else if (k === 'x' || e.key === 'Delete' || e.key === 'Backspace') { if (!rp && sel && sel !== pcam) { del(sel); commit(); } }
 else if (k === 'd' && e.shiftKey) rp || dup(sel);
 else if (k === 'f' && sel && sel !== pcam) { const { x, z } = sel.position; if (active === ecam) ctlE.target.copy(sel.position); else if (active === tcam) { ctlT.target.set(x, 0, z); tcam.position.set(x, 600, z); } }
});
addEventListener('keyup', e => { if (e.key === ' ' && panK && e.target.tagName === 'BUTTON') e.preventDefault(); if (e.key === ' ') spacePan(false); if (e.key === 'Alt' && tool?.alt) tool.alt = false; keys.delete(e.key.toLowerCase()); if (flying && ![...'wasdqe'].some(c => keys.has(c))) flyEnd(); });
addEventListener('blur', () => { spacePan(false); if (tool?.alt) tool.alt = false; keys.clear(); if (flying) flyEnd(); });

// ---------- undo / redo: JSON snapshots, restored by diff so only changed objects rebuild ----------
let hist = [], hi = -1;
const snap = () => JSON.stringify({ s: S, cam: [pcam.position.toArray(), ctlC.target.toArray()], o: objs.children.map(o => [o.userData.uid, o.userData.kind, o.userData.p, o.position.toArray(), o.rotation.y, o.scale.x, o.name]) });
function commit() { const s = snap(); if (s === hist[hi]) return; hist.splice(hi + 1); hist.push(s); if (hist.length > 100) hist.shift(); hi = hist.length - 1; }
function undo(dir) { const j = hi + dir; if (j < 0 || j >= hist.length) return; hi = j; restore(JSON.parse(hist[j])); }
function restore(st) {
 const t0 = tool && curTool; endTool(); const ch = Object.keys(st.s).filter(k => JSON.stringify(S[k]) !== JSON.stringify(st.s[k])), terr = ch.includes('terrain');
 for (const k of ch) Array.isArray(st.s[k]) ? S[k] = st.s[k] : Object.assign(S[k], st.s[k]);
 const have = new Map(objs.children.map(o => [o.userData.uid, o])), keep = new Set(st.o.map(r => r[0]));
 have.forEach((o, u) => keep.has(u) || del(o));
 for (const [uid, kind, p, pos, rot, sc, name] of st.o) {
  const o = have.get(uid);
  if (!o) { addObj(kind, p, pos, rot, sc, uid).name = name; continue; }
  if (JSON.stringify([o.userData.p, o.position.toArray(), o.rotation.y, o.scale.x]) === JSON.stringify([p, pos, rot, sc])) continue;
  o.userData.p = p; o.position.fromArray(pos); o.rotation.y = rot; o.scale.setScalar(sc); if (!terr) build(o);
 }
 if (terr) buildTerrain();
 pcam.position.fromArray(st.cam[0]); ctlC.target.fromArray(st.cam[1]); pcam.lookAt(ctlC.target);
 const fn = { sky: applySky, sun: applySun, fog: applyFog, render: applyRender, art: applyArt, snowfall: buildSnow, cam: () => { applyCam(); layout(); } };
 ch.forEach(k => fn[k]?.()); if (!ch.includes('snowfall') && S.snowfall.on) buildSnow();
 dirty('cam'); sync(); outline(); renderShots(); select(objs.children.includes(sel) ? sel : null); if (t0 && t0 !== 'focus' && t0 !== 'cam') setTool(t0);
}

// ---------- viewport tools: place, draw trail, paint, handles, focus pick ----------
const V3 = THREE.Vector3, ACC = '#b8e07a', lineMat = c => new THREE.LineBasicMaterial({ color: c, transparent: true, opacity: .85, depthTest: false });
const marks = new THREE.Group(), dyn = new THREE.Group(), tools = new THREE.Group(), hnd = new THREE.Group(); marks.add(dyn); tools.add(hnd); overlay.add(marks, tools); // marks: top view only
{ const g = new THREE.GridHelper(900, 90, '#ffffff', '#ffffff'); Object.assign(g.material, { transparent: true, opacity: .1, depthTest: false }); marks.add(g); }
const dotG = new THREE.CircleGeometry(1, 12).rotateX(-Math.PI / 2), ringG = new THREE.RingGeometry(.6, 1, 24).rotateX(-Math.PI / 2), ring = c => new THREE.Mesh(ringG, new THREE.MeshBasicMaterial({ color: c, transparent: true, depthTest: false }));
const tgt = ring('#ffd27a'), camR = ring('#ffd27a'); tgt.userData.h = 'tgt'; camR.userData.h = 'cam'; marks.add(tgt, camR);
const preview = new THREE.Line(new THREE.BufferGeometry(), lineMat(ACC)), brush = new THREE.Line(new THREE.BufferGeometry(), lineMat('#ffffff'));
const setLine = (l, P) => { l.geometry.dispose(); l.geometry = new THREE.BufferGeometry().setFromPoints(P); };
const wp = (o, x, z) => { const v = o.localToWorld(new V3(x, 0, z)); v.y = Ht(v.x, v.z) + .1; return v; };
let tool = null, drag = null, hoverCam = false, flying = false, tween = null, toolGui = null; const keys = new Set();
const hint = t => { ui.hint = t; };
const pathSel = () => sel?.userData.kind === 'trail' && sel.userData.p.path ? sel : null;
const selHint = () => pathSel() ? 'Drag the points to reshape · Shift-click extends · Alt-click removes a point' : '';
// spread areas and trail lines on the map; the selected trail's points as handles in every view
function refreshMarks() {
 [...dyn.children, ...hnd.children].forEach(c => { if (c.geometry !== ringG && c.geometry !== dotG) c.geometry.dispose(); c.material.dispose(); c.removeFromParent(); });
 for (const o of objs.children) {
  const p = o.userData.p, k = o.userData.kind, col = o === sel ? ACC : '#a7b4a6'; o.updateMatrixWorld(); if (!o.visible) continue;
  if (p.pts?.length) { const im = new THREE.InstancedMesh(dotG, new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: .55, depthTest: false }), p.pts.length), m4 = new THREE.Matrix4(), rr = k === 'trees' ? 2.2 * p.scale / .45 : .35; p.pts.forEach(([x, z], i) => im.setMatrixAt(i, m4.makeScale(rr, 1, rr).setPosition(wp(o, x, z)))); dyn.add(im); }
  const w = p.width / 2, d = p.depth / 2, P = (k === 'trees' || k === 'scatter') && !p.pts && (w || d) ? [[-w, -d], [w, -d], [w, d], [-w, d]] : k === 'trail' && p.path?.length > 1 ? trailCurve(p).getSpacedPoints(64).map(v => [v.x, v.z]) : null;
  if (!P) continue; const line = () => new THREE.Line(new THREE.BufferGeometry().setFromPoints((k === 'trail' ? P : [...P, P[0]]).map(([x, z]) => wp(o, x, z))), lineMat(col));
  dyn.add(line()); if (o === sel && k === 'trail') { hnd.add(line()); p.path.forEach(([x, z], i) => { const h = ring(ACC); h.position.copy(wp(o, x, z)); h.userData.h = i + 1; hnd.add(h); }); }
 }
}
function pick(e) {
 const el = e.target.closest?.('.surf'); if (!el?.cam) return null; const b = el.getBoundingClientRect(); el.cam.updateMatrixWorld();
 ray.setFromCamera(new THREE.Vector2((e.clientX - b.left) / b.width * 2 - 1, -(e.clientY - b.top) / b.height * 2 + 1), el.cam); return el;
}
// ray against the height field: march, then bisect (no triangle raycast against the 180k-triangle terrain)
function hitGround(e) {
 if (!pick(e)) return null; const o = ray.ray.origin, d = ray.ray.direction, at = t => o.clone().addScaledVector(d, t), on = q => (q.y = Ht(q.x, q.z), q);
 if (d.y < -.999) return on(o.clone());
 for (let t = 0, pv = 0; t < 1500; pv = t, t += .3 + t * .02) { const q = at(t); if (q.y < Ht(q.x, q.z)) { let a = pv, b = t; for (let k = 0; k < 20; k++) { const m = (a + b) / 2, s = at(m); s.y < Ht(s.x, s.z) ? b = m : a = m; } return on(at(b)); } }
 return null;
}
const toScr = (v, el) => { const p = v.clone().project(el.cam), b = el.getBoundingClientRect(); return [b.left + (p.x + 1) / 2 * b.width, b.top + (1 - p.y) / 2 * b.height]; };
const rdp = (P, e) => { let k = 0, m = 0; const a = P[0], b = P.at(-1); for (let i = 1; i < P.length - 1; i++) { const d = segD(P[i].x, P[i].z, a.x, a.z, b.x, b.z); if (d > m) { m = d; k = i; } } return m > e ? [...rdp(P.slice(0, k + 1), e).slice(0, -1), ...rdp(P.slice(k), e)] : [a, b]; };
const loc = (o, v) => { o.updateMatrixWorld(); const l = o.worldToLocal(v.clone()); return [+l.x.toFixed(2), +l.z.toFixed(2)]; };
function endTool() {
 if (tool?.ghost) { clear(tool.ghost); tool.ghost.removeFromParent(); }
 tool = drag = null; brush.removeFromParent(); preview.removeFromParent(); toolGui?.destroy(); toolGui = null; $('tool').classList.remove('on');
 curTool = 'move'; toolUI(); hint(selHint());
}
function begin(t, tn, h) { endTool(); if (mode !== 'edit') setMode('edit'); tool = t; curTool = tn; toolUI(); hint(h); }
// click-to-place: a half-transparent copy follows the snow under the pointer
function startPlace(kind, p, rot = 0) {
 begin({ type: 'place', kind, p, rot }, kind === 'person' || kind === 'model' && modelRig(p.asset) ? 'people' : 'place', 'Click to place · R turns the next one 45° · Space-drag pans · V to stop');
 const g = tool.ghost = new THREE.Group(); g.userData = { kind, p: { ...KIND[kind].p, ...p } }; g.rotation.y = rot; g.visible = false; g.position.set(...near()); ground(g); scene.add(g); build(g);
 if (kind !== 'model') g.traverse(c => c.material && (c.material = Object.assign(c.material.clone(), { transparent: true, opacity: .5, depthWrite: false }))); // own copies: people/trees share materials with every placed copy
}
function placeAt(v, more) {
 const { kind, p, rot } = tool, o = addObj(kind, structuredClone(p), [v.x, 0, v.z], rot);
 if (kind === 'person' || kind === 'model' && modelRig(p.asset)) addRecent(kind, p);
 if (KIND[kind].p.seed !== undefined) tool.p = { ...p, seed: 1 + Math.random() * 998 | 0 };
 select(o); commit();
}
function startDraw(target) { begin({ type: 'draw', pts: [], target }, 'trail', target ? 'Drag a new path for this trail · Esc cancels' : 'Drag on the snow to draw a trail · V to stop (then drag its points to edit)'); setLine(preview, []); tools.add(preview); }
function finishDraw() {
 const { pts, target: T } = tool, P = rdp(pts, .25); endTool(); if (P.length < 2 || P[0].distanceTo(P.at(-1)) + pts.length * .1 < 1) return T || startDraw();
 if (T) { T.userData.p.path = P.map(v => loc(T, v)); build(T); select(T); }
 else { const a = P[0]; select(addObj('trail', { ...TRL, path: P.map(v => [+(v.x - a.x).toFixed(2), +(v.z - a.z).toFixed(2)]) }, [a.x, 0, a.z], 0)); }
 commit(); if (!T) startDraw();
}
function figAtEnd(o) { o.updateMatrixWorld(); const c = trailCurve(o.userData.p), e = o.localToWorld(c.getPointAt(1)), d = c.getTangentAt(1).transformDirection(o.matrixWorld); select(addObj('person', { who: 'man', pose: 'walk' }, [e.x, 0, e.z], Math.atan2(d.x, d.z))); commit(); }
// ---------- brushes (Photoshop-style presets): forest/cover paint, eraser, terrain sculpt ----------
const BRUSHES0 = [
 { name: 'Dense stand', kind: 'trees', species: 'Aspen Large', size: 10, spacing: 2.6, hard: 60, scale: 1, vary: .3 },
 { name: 'Open woodland', kind: 'trees', species: 'Ash Large', size: 18, spacing: 7, hard: 30, scale: 1, vary: .3 },
 { name: 'Tree line', kind: 'trees', species: 'Ash Medium', size: 5, spacing: 3, hard: 80, scale: 1, vary: .25 },
 { name: 'Lone trees', kind: 'trees', species: 'Oak Medium', size: 3, spacing: 25, hard: 100, scale: 1, vary: .2 },
 { name: 'Saplings', kind: 'trees', species: 'Aspen Small', size: 6, spacing: 1.6, hard: 40, scale: .8, vary: .4 },
 { name: 'Pine wood', kind: 'trees', species: 'Pine Medium', size: 12, spacing: 3.2, hard: 50, scale: 1, vary: .4 },
 { name: 'Dry grass', kind: 'scatter', type: 'dry grass', size: 4, spacing: .5, hard: 30, scale: 1 },
 { name: 'Reeds', kind: 'scatter', type: 'reeds', size: 3, spacing: .35, hard: 50, scale: 1 },
 { name: 'Branches', kind: 'scatter', type: 'branches', size: 6, spacing: 1.2, hard: 20, scale: 1 },
 { name: 'Rocks', kind: 'scatter', type: 'rocks', size: 5, spacing: 2, hard: 40, scale: 1 },
 { name: 'Winter ground', kind: 'scatter', type: 'dry grass', size: 10, spacing: 2.2, hard: 15, scale: .8 },
 { name: 'Single tree', kind: 'place', obj: 'trees', p: { preset: 'Ash Medium' } },
 { name: 'Big oak', kind: 'place', obj: 'trees', p: { preset: 'Oak Large', scale: 1.1 } },
 { name: 'Young aspen', kind: 'place', obj: 'trees', p: { preset: 'Aspen Small', scale: .8 } },
 { name: 'Pine', kind: 'place', obj: 'trees', p: { preset: 'Pine Medium' } },
 { name: 'Grove', kind: 'place', obj: 'trees', p: { count: 25, width: 80, depth: 20 } },
 { name: 'Small copse', kind: 'place', obj: 'trees', p: { preset: 'Aspen Large', count: 8, width: 15, depth: 10 } },
 { name: 'Grass patch', kind: 'place', obj: 'scatter', p: {} },
 { name: 'Reed bed', kind: 'place', obj: 'scatter', p: { type: 'reeds', count: 500, width: 12, depth: 6 } },
 { name: 'Rock pile', kind: 'place', obj: 'scatter', p: { type: 'rocks', count: 40, width: 6, depth: 6 } },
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
 { name: 'Cairn', kind: 'place', obj: 'prop', p: { type: 'cairn' } },
 { name: 'Bird feeder', kind: 'place', obj: 'prop', p: { type: 'bird feeder' } },
 { name: 'Snowman', kind: 'place', obj: 'prop', p: { type: 'snowman' } },
 { name: 'Broken branch', kind: 'place', obj: 'prop', p: { type: 'broken branch' } },
 { name: 'Soft hill', kind: 'sculpt', mode: 'raise', size: 30, hard: 10, strength: 40 },
 { name: 'Ridge', kind: 'sculpt', mode: 'raise', size: 10, hard: 50, strength: 60 },
 { name: 'Dip', kind: 'sculpt', mode: 'lower', size: 18, hard: 20, strength: 40 },
 { name: 'Smooth', kind: 'sculpt', mode: 'smooth', size: 15, hard: 30, strength: 60 },
 { name: 'Flatten', kind: 'sculpt', mode: 'flatten', size: 12, hard: 60, strength: 60 },
].map(b => b.kind === 'place' ? { ...b, p: { ...KIND[b.obj].p, ...b.p, ...(b.obj === 'trees' && { preset: PRESETS.includes(b.p.preset ?? KIND.trees.p.preset) ? b.p.preset ?? KIND.trees.p.preset : PRESETS[0] }) } } : b.kind === 'sculpt' ? b : { flow: 14, ...Object.fromEntries((b.kind === 'trees' ? ['vary', 'lean', 'twigs', 'snow', 'bark', 'leaves', 'leaf'] : ['snow', 'color']).map(k => [k, KIND[b.kind].p[k]])), ...b, species: PRESETS.includes(b.species) ? b.species : PRESETS[0] });
let BRUSHES = [...BRUSHES0, ...JSON.parse(localStorage.getItem('fs-brushes') || '[]').map(b => b.kind === 'trees' && !b.u ? { ...b, scale: Math.min(2, b.scale / .45), u: 1 } : b)], curTool = 'move';
const PLK = ['trees', 'scatter', 'figure', 'person', 'prop'], painted = o => isBL(o) && !!o.userData.p.pts, placed = o => PLK.includes(o?.userData?.kind) && !o.userData.p.pts, applyMode = () => curTool === 'move' && placed(sel);
const catOf = b => b.kind === 'sculpt' || b.kind === 'place' ? b.kind : 'paint', cat = () => curTool === 'sculpt' || curTool === 'place' ? curTool : applyMode() ? 'place' : 'paint';
const B = Object.fromEntries(['paint', 'sculpt', 'place'].map(c => [c, structuredClone(BRUSHES0.find(b => catOf(b) === c))])), br = () => B[cat()];
const ER = { what: 'Trees & cover' }, TRL = { walkers: 1, stride: .75, depth: .09, drag: .5, wander: .25, age: .15 }, PP = { who: 'woman', pose: 'stand', mirror: false, tone: 0 }; let PL = ['trees', {}, 0];
function startPaint() { if (sel?.userData.p.pts) B.paint = brushFrom(sel); setTool('brush'); }
const LOOK = { trees: ['preset', 'scale', 'vary', 'lean', 'twigs', 'snow', 'bark', 'leaves', 'leaf'], scatter: ['type', 'scale', 'snow', 'color'] };
const brushLook = b => { const d = KIND[b.kind].p, q = { ...Object.fromEntries(LOOK[b.kind].map(k => [k, b[k] ?? d[k]])) }; if (b.kind === 'trees') q.preset = b.species; return q; };
const brushFrom = o => { const p = o.userData.p, k = o.userData.kind, b = { ...structuredClone(B.paint.kind === k ? B.paint : BRUSHES.find(x => x.kind === k)), ...Object.fromEntries(LOOK[k].map(q => [q, p[q]])) }; if (k === 'trees') { b.species = p.preset; delete b.preset; } return b; };
function startBrush(tn) {
 const s = sel?.userData, t = tn === 'brush' && s?.p.pts && s.kind === B.paint.kind ? sel : null;
 begin({ type: tn === 'sculpt' ? 'sculpt' : 'paint', erase: tn === 'erase', target: t, dirty: new Set() }, tn, { brush: 'Drag to paint · Alt-drag erases · [ ] brush size · Shift [ ] hardness', erase: 'Drag to erase painted trees and ground cover · Alt-drag paints · [ ] size', sculpt: 'Drag to sculpt the snow · hold to build up · Alt inverts · [ ] size' }[tn]);
 tools.add(brush);
}
const soon = () => tool.pt ??= setTimeout(() => { if (!tool) return; tool.pt = null; tool.dirty.forEach(build); tool.dirty.clear(); }, 120); // throttled rebuild while dragging
function brushAt(v) {
 const b = B.paint, erase = !!tool.erase !== !!tool.alt; // Alt flips paint <-> erase, as in Photoshop
 if (erase) {
  const what = tool.erase ? ER.what : b.kind === 'trees' ? 'Trees' : 'Cover';
  for (const o of objs.children) {
   const k = o.userData.kind, p = o.userData.p; if (!p.pts || !(k === 'trees' && what !== 'Cover' || k === 'scatter' && what !== 'Trees')) continue;
   const [cx, cz] = loc(o, v), R = b.size / o.scale.x, n = p.pts.length; p.pts = p.pts.filter(([x, z]) => Math.hypot(x - cx, z - cz) > R); if (p.pts.length !== n) { p.count = p.pts.length; tool.dirty.add(o); }
  }
  return soon();
 }
 let o = tool.target;
 if (!o?.parent) o = tool.target = addObj(b.kind, { pts: [], count: 0, ...brushLook(b) }, [v.x, 0, v.z]);
 const p = o.userData.p, [cx, cz] = loc(o, v), R = b.size / o.scale.x, sp = b.spacing / o.scale.x, h = b.hard / 100;
 for (let i = 0; i < (b.flow ?? 14); i++) {
  const a = Math.random() * 6.283, d = R * Math.sqrt(Math.random()); if (d > R * h && Math.random() > sstep(R, R * h, d)) continue; // soft edge: fewer dabs toward the rim
  const x = cx + Math.cos(a) * d, z = cz + Math.sin(a) * d; if (p.pts.every(([u, w]) => Math.hypot(u - x, w - z) >= sp)) p.pts.push([+x.toFixed(2), +z.toFixed(2)]);
 }
 p.count = p.pts.length; tool.dirty.add(o); soon();
}
function strokeEnd() {
 clearTimeout(tool.pt); tool.pt = null; tool.dirty.forEach(build); tool.dirty.clear();
 objs.children.filter(o => o.userData.p.pts && !o.userData.p.pts.length).forEach(o => { if (tool.target === o) tool.target = null; del(o); });
 if (tool.target) select(tool.target); outline(); commit();
}
// sculpt: raise / lower / smooth / flatten the grid offsets under the brush, applied every frame while held
function sculptStart(g) { tool.at = g; tool.flatY = Ht(g.x, g.z); tool.box = [g.x, g.x, g.z, g.z]; }
function sculptAt(dt) {
 const b = B.sculpt, v = tool.at, g = terrain.geometry, p = g.attributes.position, base = g.userData.base, R = b.size, h = b.hard / 100, st = b.strength / 100;
 const md = tool.alt ? { raise: 'lower', lower: 'raise' }[b.mode] ?? b.mode : b.mode, bx = tool.box;
 bx[0] = Math.min(bx[0], v.x); bx[1] = Math.max(bx[1], v.x); bx[2] = Math.min(bx[2], v.z); bx[3] = Math.max(bx[3], v.z);
 const i0 = Math.max(1, Math.floor((v.x - R + 450) / 3)), i1 = Math.min(299, Math.ceil((v.x + R + 450) / 3)), k0 = Math.max(1, Math.floor((v.z - R + 450) / 3)), k1 = Math.min(299, Math.ceil((v.z + R + 450) / 3));
 for (let k = k0; k <= k1; k++) for (let i = i0; i <= i1; i++) {
  const x = -450 + i * 3, z = -450 + k * 3, d = Math.hypot(x - v.x, z - v.z); if (d > R) continue;
  const w = d < R * h ? 1 : sstep(R, R * h, d), a = k * N1 + i, cur = base[a * 3 + 1];
  if (md === 'raise' || md === 'lower') SC[a] += (md === 'raise' ? 1 : -1) * w * st * dt * 5;
  else { const tg = md === 'smooth' ? (base[(a - 1) * 3 + 1] + base[(a + 1) * 3 + 1] + base[(a - N1) * 3 + 1] + base[(a + N1) * 3 + 1]) / 4 : tool.flatY; SC[a] += (tg - cur) * w * Math.min(1, st * dt * 8); }
  const nh = H(x, z); base[a * 3 + 1] = nh; p.setY(a, nh);
 }
 p.needsUpdate = true; g.boundsTree = null; g.computeVertexNormals(); if (EV.on && performance.now() - evT > 150) { evT = performance.now(); drawElev(); }
}
function sculptEnd() {
 S.terrain.sculpt = scKey = scEnc(); carve(); const [x0, x1, z0, z1] = tool.box, m = B.sculpt.size + 60;
 objs.children.forEach(o => { if (o.position.x > x0 - m && o.position.x < x1 + m && o.position.z > z0 - m && o.position.z < z1 + m) { ground(o); build(o); } });
 dirty('scene'); commit();
}
const ringAt = g => setLine(brush, [...Array(65)].map((_, i) => { const a = i / 64 * 6.283, R = curTool === 'erase' ? B.paint.size : br().size, x = g.x + Math.cos(a) * R, z = g.z + Math.sin(a) * R; return new V3(x, Ht(x, z) + .15, z); }));
// ---------- toolbar, options bar, brushes panel ----------
const mk = (tag, props = {}, kids = []) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e; };
// Photoshop scrubby field: drag the label sideways or type a value
function num(label, o, k, min, max, step, unit = '', cb) {
 const i = mk('input', { type: 'number', min, max, step, value: o[k] }), l = mk('label', { className: 'sc', textContent: label, title: 'Drag sideways to change · Shift = 10× faster' });
 const set = v => { v = Math.min(max, Math.max(min, Math.round(v / step) * step)); o[k] = +v.toFixed(4); i.value = +v.toFixed(3); cb?.(o[k]); };
 i.onchange = () => isFinite(parseFloat(i.value)) ? set(+i.value) : i.value = o[k];
 i.onkeydown = e => { if (e.key === 'Enter') { i.onchange(); i.blur(); } else if (e.key === 'Escape') { i.value = +(+o[k]).toFixed(3); i.blur(); } };
 l.onpointerdown = e => { l.setPointerCapture(e.pointerId); let x = e.clientX, v = +o[k]; l.onpointermove = m => { v += (m.clientX - x) / 3 * step * (m.shiftKey ? 10 : 1); x = m.clientX; set(v); }; l.onpointerup = l.onpointercancel = () => l.onpointermove = null; }; // Shift = 10x
 return mk('span', { className: 'f' }, [l, i, unit ? mk('em', { textContent: unit }) : '']);
}
// opts: a list of values, or { label: value }
function choose(label, o, k, opts, cb) { const sl = mk('select'); (Array.isArray(opts) ? opts.map(v => [v, v]) : Object.entries(opts)).forEach(([t, v]) => sl.append(mk('option', { value: v, textContent: t }))); sl.value = o[k]; sl.onchange = () => { o[k] = sl.value; cb?.(o[k]); }; return mk('span', { className: 'f' }, [label ? mk('label', { textContent: label }) : '', sl]); }
const chk = (label, o, k, cb) => { const i = mk('input', { type: 'checkbox', checked: !!o[k] }); i.onchange = () => { o[k] = i.checked; cb?.(o[k]); }; return mk('label', { className: 'f' }, [i, label]); };
const btn = (t, fn, on, title = '') => { const b = mk('button', { textContent: t, title, onclick: fn }); b.classList.toggle('on', !!on); return b; };
const grp = (...b) => mk('span', { className: 'grp' }, b), dim = t => mk('span', { className: 'd', textContent: t });
// prop palette icons: line drawings in a 100x100 box, ground at y 82
const el = (x, y, a, b) => `M${x - a} ${y}a${a} ${b} 0 1 0 ${2 * a} 0a${a} ${b} 0 1 0 ${-2 * a} 0`, PICON = { 'fallen log': 'M8 82H92M14 70Q50 60 86 66M14 80Q50 74 86 78M86 66l-4 5 5 3-1 4' + el(14, 75, 4, 5) + 'M40 63l-6-10M62 62l4-9', 'tree stump': 'M8 82H92M34 80V50M66 80V48M34 80Q26 82 18 84M66 80Q74 82 84 84' + el(50, 49, 16, 5) + el(50, 49, 7, 2), woodpile: 'M8 82H92' + [0, 1, 2].map(r => [0, 1, 2, 3, 4].slice(0, 5 - r).map(i => el(22 + i * 14 + r * 7, 74 - r * 12, 6, 6)).join('')).join(''), bench: 'M8 82H92M18 58H82M18 52H82M24 58V80M76 58V80M24 46V30M76 46V30M20 36H80M20 44H80', 'split-rail fence': 'M8 82H92M22 82V34M78 82V34M10 48Q50 45 90 48M10 66Q50 63 90 66', 'wire fence': 'M8 82H92M16 82V36M50 82V34M84 82V36M16 44Q33 47 50 42Q67 47 84 44M16 58Q33 61 50 56Q67 61 84 58M16 72Q33 74 50 70Q67 74 84 72', signpost: 'M8 82H92M50 82V18M50 26H80l8 6-8 6H50M50 44H22l-8 6 8 6H50', 'lamp post': 'M8 82H92M44 82H56M50 80V30M42 30H58l3-14H39zM38 16H62L50 6z', 'hunting hut': 'M8 82H92M20 82V48M80 82V48M12 50L50 22 88 50M44 82V60H56V82M64 58H74V66H64z', sled: 'M8 82H92M16 74H74Q86 74 86 64Q86 56 78 58M20 64H76M28 74V64M64 74V64', boulder: 'M8 82H92M18 82Q16 56 34 46Q50 36 66 44Q84 52 84 82', cairn: 'M8 82H92' + el(50, 74, 24, 8) + el(50, 59, 18, 7) + el(50, 46, 12, 6) + el(50, 35, 7, 5), 'bird feeder': 'M8 82H92M50 82V48M30 48H70M32 48V38M68 48V38M24 40L50 24 76 40', snowman: 'M8 82H92' + el(50, 66, 18, 16) + el(50, 38, 13, 12) + el(50, 18, 9, 8) + 'M50 18H62M37 38L20 28M63 38L80 28', 'broken branch': 'M8 82H92M12 74L88 64M12 74l-3-6 6 2M40 70L52 52M52 52l8-6M64 67L78 54M70 61l6 4' };
function thumb(b, px = 92) {
 const c = mk('canvas', { width: px, height: px }), x = c.getContext('2d'), r = mul([...b.name].reduce((a, ch) => a + ch.charCodeAt(0), 7)), m = px / 2, h = (b.hard ?? 50) / 100;
 if (b.kind === 'sculpt') { const g = x.createRadialGradient(m, m, 0, m, m, m * .9); g.addColorStop(0, '#e8e8e8'); g.addColorStop(Math.max(.01, h * .98), '#e8e8e8'); g.addColorStop(1, 'rgba(232,232,232,0)'); x.fillStyle = g; x.fillRect(0, 0, px, px); x.fillStyle = '#1b1b1b'; x.font = `bold ${px * .32}px sans-serif`; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText({ raise: '+', lower: '−', smooth: '≈', flatten: '=' }[b.mode], m, m); return c; }
 if (b.kind === 'place' && b.obj === 'prop') { x.scale(px / 100, px / 100); x.strokeStyle = '#d8d8d8'; x.lineWidth = 3.4; x.lineCap = x.lineJoin = 'round'; x.stroke(new Path2D(PICON[b.p.type] ?? PICON.boulder)); return c; }
 if (b.kind === 'place') { const p = b.p; return thumb(b.obj === 'trees' ? { name: b.name, kind: 'trees', size: p.count > 1 ? Math.min(14, 4 + p.count / 3) : 1, spacing: p.count > 1 ? 2.4 : 9, hard: 60, scale: p.scale } : b.obj === 'scatter' ? { name: b.name, kind: 'scatter', type: p.type, size: 4, spacing: .5, hard: 30 } : { name: b.name, members: [['p', 0, 0, 0, (p.height ?? 1.75) / 1.75]] }, px); }
 const n = b.kind === 'trees' ? Math.max(1, Math.min(34, Math.round(b.size * b.size / (b.spacing * b.spacing) * 1.3))) : Math.min(90, Math.round(b.size * b.size / (b.spacing * b.spacing) * .5) + 12);
 const P = []; for (let t = 0; t < 400 && P.length < n; t++) { const a = r() * 6.283, d = Math.sqrt(r()); if (d > h && r() > sstep(1, h, d)) continue; P.push([m + Math.cos(a) * d * m * .78, m + Math.sin(a) * d * m * .55 + px * .1]); }
 P.sort((p, q) => p[1] - q[1]).forEach(([px_, py]) => {
  if (b.kind === 'trees') { const tl = px * .26 * b.scale * (.8 + r() * .4); x.strokeStyle = '#d8d8d8'; x.lineWidth = Math.max(1, px * .018); x.beginPath(); x.moveTo(px_, py); x.lineTo(px_, py - tl); x.moveTo(px_, py - tl * .45); x.lineTo(px_ - tl * .22, py - tl * .8); x.moveTo(px_, py - tl * .6); x.lineTo(px_ + tl * .2, py - tl * .9); x.stroke(); }
  else { x.fillStyle = '#cfcfcf'; x.beginPath(); b.type === 'rocks' ? x.arc(px_, py, px * .03, 0, 7) : b.type === 'branches' ? x.rect(px_ - px * .05, py, px * .1, 1.5) : x.rect(px_, py - px * .06, 1.2, px * .06); x.fill(); }
 });
 return c;
}
const isBL = o => ['trees', 'scatter'].includes(o?.userData?.kind), saveBR = () => localStorage.setItem('fs-brushes', JSON.stringify(BRUSHES.filter(x => x.custom || x.edited)));
const same = (a, b) => JSON.stringify({ ...a, custom: 0, edited: 0 }) === JSON.stringify({ ...b, custom: 0, edited: 0 });
let bsGui = null;
function bsUI() {
 bsGui?.destroy(); bsGui = null; const b = br(), ft = $('bsFoot'); ft.innerHTML = ''; $('bsT').textContent = b.name;
 bsGui = new GUI({ container: $('bset') }); const g = bsGui, done = () => { renderGrid(); optsUI(); }, bl = isBL(sel) && sel.userData.kind === b.kind ? sel : null;
 if (b.kind === 'place') { placeGui(g, b); g.onFinishChange(() => { renderGrid(); if (curTool === 'place') startPlace(b.obj, structuredClone(b.p), b.rot ?? 0); }); return; }
 const tip = g.addFolder('Brush tip'); tip.add(b, 'size', 1, 80, .5).name('Size (m)'); tip.add(b, 'hard', 0, 100, 1).name('Hardness %');
 if (b.kind === 'sculpt') { tip.add(b, 'mode', ['raise', 'lower', 'smooth', 'flatten']).name('Mode'); tip.add(b, 'strength', 1, 100, 1).name('Strength %'); }
 else {
  b.flow ??= 14; tip.add(b, 'spacing', .1, 40, .05).name('Spacing (m)'); tip.add(b, 'flow', 1, 60, 1).name('Flow (dabs/tick)');
  const lk = g.addFolder(b.kind === 'trees' ? 'Trees' : 'Ground cover'), d = KIND[b.kind].p; LOOK[b.kind].forEach(k => b[k] ??= d[k]);
  if (b.kind === 'trees') { lk.add(b, 'species', PRESETS).name('Species'); lk.add(b, 'scale', .2, 2, .01).name('Tree size (1 = real)'); lk.add(b, 'vary', 0, .8, .01).name('Size jitter'); lk.add(b, 'lean', 0, 20, .5).name('Lean jitter °'); lk.add(b, 'twigs', .5, 2.5, .05).name('Twig density'); lk.add(b, 'snow', 0, 1, .01).name('Snow on branches'); lk.addColor(b, 'bark').name('Bark'); lk.add(b, 'leaves').name('Leaves'); lk.addColor(b, 'leaf').name('Leaf colour'); }
  else { lk.add(b, 'type', ['dry grass', 'reeds', 'branches', 'rocks']).name('Type'); lk.add(b, 'scale', .2, 3, .05).name('Size'); lk.add(b, 'snow', 0, 1, .01).name('Snow cover'); lk.addColor(b, 'color').name('Colour'); }
  if (bl) { ft.append(btn('Paint into layer', () => { B.paint = structuredClone(b); setTool('brush'); tool.target = bl; }, 0, 'Next strokes add to the selected layer'), btn('Apply to layer', () => { Object.assign(bl.userData.p, brushLook(b)); build(bl); objPanel(); commit(); }, 0, 'Give the selected layer this brush\'s look')); }
  if (isBL(sel)) ft.append(btn('From layer', () => { B.paint = brushFrom(sel); renderBrushes('brush'); optsUI(); }, 0, 'Load the selected layer\'s look into the brush'));
 }
 g.onFinishChange(done);
}
const RNG = { count: [1, 300, 1], width: [0, 300, 1], depth: [0, 150, 1], seed: [1, 999, 1], scale: [.1, 3, .01], vary: [0, .8, .01], lean: [0, 20, .5], twigs: [.5, 2.5, .05], snow: [0, 1, .01], well: [0, 2, .01], height: [.8, 2.1, .01], tone: [0, 1, .01] };
const OPTS = { preset: PRESETS, type: ['dry grass', 'reeds', 'branches', 'rocks'], coat: ['coat', 'long coat', 'dress'], who: PEOPLE }, NAMES = { preset: 'Species', count: 'Count', width: 'Spread width', depth: 'Spread depth', vary: 'Size variation', lean: 'Lean °', twigs: 'Twig density', snow: 'Snow', well: 'Tree well & litter', bark: 'Bark', leaves: 'Leaves', leaf: 'Leaf colour', type: 'Type', color: 'Colour', height: 'Height', pose: 'Pose', coat: 'Clothing', hat: 'Hat', scarf: 'Scarf', who: 'Person', tone: 'Clothing darkness' };
function placeGui(g, b) {
 const rt = { get r() { return Math.round((b.rot ?? 0) / D2R); }, set r(v) { b.rot = v * D2R; } }, f = g.addFolder({ trees: 'Trees', scatter: 'Ground cover', figure: 'Figure', person: 'Person', prop: 'Prop' }[b.obj] ?? b.obj);
 for (const [k, v] of Object.entries(b.p)) {
  if (k === 'pts') continue; const n = NAMES[k] ?? k[0].toUpperCase() + k.slice(1), op = k === 'pose' ? (b.obj === 'person' ? POSES : ['stand', 'walk', 'hand in hand']) : k === 'type' && b.obj === 'prop' ? PROPS : OPTS[k];
  op ? f.add(b.p, k, op).name(n) : typeof v === 'boolean' ? f.add(b.p, k).name(n) : typeof v === 'string' && v[0] === '#' ? f.addColor(b.p, k).name(n) : typeof v === 'number' ? f.add(b.p, k, ...(RNG[k] ?? [0, Math.max(1, v * 4), .01])).name(n) : 0;
 }
 f.add(rt, 'r', -180, 180, 1).name('Facing °');
}
function renderGrid() {
 const el = $('brushes'); el.innerHTML = ''; const list = BRUSHES.filter(b => catOf(b) === cat());
 if (applyMode()) return BRUSHES.filter(b => b.kind === 'place' && b.obj === sel.userData.kind).forEach(b => { const t = mk('div', { className: 'bt', title: 'Apply “' + b.name + '” to ' + sel.name }, [thumb(b), mk('span', { textContent: b.name })]); t.onclick = () => { Object.assign(sel.userData.p, structuredClone(b.p)); build(sel); objPanel(); commit(); }; el.append(t); });
 list.forEach(b => { const on = br().name === b.name, t = mk('div', { className: 'bt' + (on ? ' on' : '') + (on && !same(b, br()) ? ' mod' : ''), title: b.name + (b.custom ? ' (yours)' : '') + ' · double-click to rename' }, [thumb(on ? br() : b), mk('span', { textContent: b.name })]); t.onclick = () => useBrush(b); t.ondblclick = () => b.custom && renBR(b); el.append(t); });
}
function renBR(b = BRUSHES.find(x => x.name === br().name)) {
 if (!b?.custom) return hint('Built-in presets keep their name: Save makes a copy you can rename');
 const n = prompt('Rename brush preset', b.name)?.trim(); if (!n || n === b.name) return; if (BRUSHES.some(x => x.name === n)) return hint('A preset with that name exists');
 if (br().name === b.name) br().name = n; b.name = n; saveBR(); renderBrushes('brush'); optsUI();
}
function newBR(src = br(), ask = 'Name for the new brush preset') {
 let n = prompt(ask, src.name + ' 2')?.trim(); if (!n) return; while (BRUSHES.some(x => x.name === n)) n += ' 2';
 const b = { ...structuredClone(src), name: n, custom: true }; delete b.edited; BRUSHES.push(b); B[catOf(b)] = structuredClone(b); saveBR(); if (!['brush', 'sculpt', 'place'].includes(curTool) && !isBL(sel)) setTool({ sculpt: 'sculpt', place: 'place' }[b.kind] ?? 'brush'); else renderBrushes('brush'), optsUI(); hint(`Saved brush “${n}”`);
}
function useBrush(b) { if (b.kind === 'place') { B.place = structuredClone(b); return setTool('place'); } const tn = b.kind === 'sculpt' ? 'sculpt' : 'brush'; B[tn === 'sculpt' ? 'sculpt' : 'paint'] = structuredClone(b); if (curTool !== tn) setTool(tn); else { if (tool) tool.target = null; toolUI(); } }
function renderBrushes(which) {
 $('bFoot').style.display = which === 'people' ? 'none' : ''; $('pFoot').style.display = $('pMenu').style.display = which === 'people' ? '' : 'none'; $('brushes').className = which === 'people' ? 'pv-' + PV.view : ''; $('pBS').style.display = which === 'people' ? 'none' : '';
 if (which !== 'people') { renderGrid(); ['bSave', 'bRen', 'bDel'].forEach(i => $(i).style.display = applyMode() ? 'none' : ''); if (applyMode()) return $('pBS').style.display = 'none'; return bsUI(); }
 const el = $('brushes'); el.innerHTML = '';
 const L = poseLib(), T = curTool === 'move' ? charOf(sel) : null, tp = T?.userData.p;
 const cur = T ? { who: T.userData.kind === 'model' ? '@' + tp.asset : tp.who, pose: tp.pose ?? '', mirror: !!tp.mirror } : PP;
 const set = st => { if (T) setChar(T, st); else { Object.assign(PP, st); setTool('people'); } renderBrushes('people'); };
 const head = el.appendChild(mk('div', { className: 'phead' })), row = (cls, kids) => head.appendChild(mk('div', { className: 'prow ' + cls }, kids)), b = (t, on, fn, title = '') => { const x = mk('button', { className: on ? 'on' : '', textContent: t, title }); x.onclick = fn; return x; };
 const sr = mk('input', { type: 'search', placeholder: 'Search poses', value: PV.q, spellcheck: false }); row('psrch', [sr]);
 // figure: a segmented control, as in Photoshop's options bar; imported rigs join the bundled people
 const figs = T ? (T.userData.kind === 'person' ? FIG : []) : figures();
 if (figs.length) row('pfig', figs.map(([w, n]) => b(n, cur.who === w, () => set({ who: w, ...(w.startsWith('@') && !cur.who.startsWith('@') && { scale: modelScale(w.slice(1)) }) }), w.startsWith('@') ? n + ' (imported)' : n)));
 if (!T) { // recently used figure + pose, like Photoshop's recent brushes strip
  const rc = RECENT.filter(r => !r.who.startsWith('@') || modelRig(r.who.slice(1)));
  if (L && rc.length) row('prec', [mk('em', { textContent: 'Recent' }), ...rc.map(r => { const cv = mk('canvas', { width: 64, height: 64 }), fig = figures().find(f => f[0] === r.who)?.[1] ?? r.who.replace(/^@/, ''), t = mk('div', { className: 'rc' + (r.who === cur.who && r.pose === cur.pose && r.mirror === !!cur.mirror ? ' on' : ''), title: `${fig} · ${poseName(r.pose)}${r.mirror ? ' · mirrored' : ''}` }, [cv]); drawPose(cv, r.pose, { mirror: r.mirror }); t.onclick = () => set({ ...r }); return t; })]);
 }
 // poses in folders by category: click folds, Alt-click folds them all
 const cats = [...new Set((L?.poses ?? []).map(q => q.cat))];
 for (const c of cats) {
  const qs = L.poses.filter(q => q.cat === c), hd = mk('div', { className: 'pgrp' + (PV.fold[c] ? ' closed' : ''), title: 'Click to open or close · Alt-click: all groups' }, [mk('span', { textContent: c }), mk('i', { textContent: qs.length })]);
  hd.dataset.c = c; hd.onclick = e => { const v = !PV.fold[c]; (e.altKey ? cats : [c]).forEach(k => PV.fold[k] = v); pvSave(); renderBrushes('people'); }; el.append(hd);
  for (const q of qs) { const cv = mk('canvas', { width: 128, height: 128 }), t = mk('div', { className: 'bt' + (cur.pose === q.id ? ' on' : ''), title: `${q.name} · ${q.cat}${T ? ' · click applies it to ' + sel.name : ''} · double-click: pose browser` }, [cv, mk('span', { textContent: q.name })]); Object.assign(t.dataset, { p: q.id, c, n: (q.name + ' ' + c).toLowerCase() }); drawPose(cv, q.id, { mirror: cur.mirror }); t.onclick = () => set({ pose: q.id }); t.ondblclick = () => T ? editPose(T) : ppDialog(); el.append(t); }
 }
 const none = el.appendChild(mk('div', { className: 'pnone', textContent: 'No poses match' }));
 const filt = () => { const q = sr.value.trim().toLowerCase(); PV.q = sr.value;
  el.querySelectorAll('.bt[data-p]').forEach(t => t.style.display = (q ? t.dataset.n.includes(q) : !PV.fold[t.dataset.c]) ? '' : 'none');
  el.querySelectorAll('.pgrp').forEach(g => g.style.display = !q || el.querySelector(`.bt[data-c="${g.dataset.c}"]:not([style*="none"])`) ? '' : 'none'); none.style.display = q && !el.querySelector('.bt[data-p]:not([style*="none"])') ? '' : 'none'; };
 sr.oninput = filt; sr.onkeydown = e => { e.stopPropagation(); if (e.key === 'Escape') { sr.value = ''; filt(); sr.blur(); } }; filt();
 // footer, Photoshop-style icon buttons
 const F = $('pFoot'); F.innerHTML = '';
 const fb = (t, title, fn, on) => { const x = mk('button', { textContent: t, title, className: on ? 'on' : '' }); x.onclick = fn; F.append(x); };
 fb('⇋', 'Mirror (swap left and right)', () => set({ mirror: !cur.mirror }), cur.mirror);
 F.append(mk('span', { className: 'sp' }));
 fb('Pose browser…', T ? 'Open ' + sel.name + ' in the pose browser' : 'Pick a pose in the large browser with a 3D preview', () => T ? editPose(T) : ppDialog());
 if (!T) fb('Import…', 'Import a rigged GLB (Mixamo, VRM, MakeHuman, ...): it gets the pose browser, joins the figures and stays in this browser', () => $('impF').click());
 const on = el.querySelector('.bt.on:not([style*="none"])'); if (on) { const top = on.offsetTop - head.offsetHeight - 4, bot = on.offsetTop + on.offsetHeight - el.clientHeight; if (el.scrollTop > top) el.scrollTop = top; else if (el.scrollTop < bot) el.scrollTop = bot; }
}
// the People panel's flyout menu (☰), like a Photoshop panel menu
$('pMenu').onclick = e => {
 e.stopPropagation(); document.querySelector('.flyout')?.remove(); const r = e.currentTarget.getBoundingClientRect(), m = mk('div', { className: 'flyout' });
 const it = (t, fn, on) => { const x = mk('button', { className: on === undefined ? '' : on ? 'chk on' : 'chk' }, [t]); x.onclick = () => { m.remove(); fn(); }; m.append(x); }, hr = () => m.append(mk('hr')), re = () => renderBrushes('people');
 it('Import model…', () => $('impF').click()); it('Pose browser…', () => charOf(sel) && curTool === 'move' ? editPose(sel) : ppDialog()); hr();
 [['small', 'Small thumbnails'], ['large', 'Large thumbnails'], ['list', 'List']].forEach(([v, t]) => it(t, () => { PV.view = v; pvSave(); re(); }, PV.view === v)); hr();
 it('Open all groups', () => { PV.fold = {}; pvSave(); re(); }); it('Close all groups', () => { (poseLib()?.poses ?? []).forEach(q => PV.fold[q.cat] = true); pvSave(); re(); }); hr();
 it('Clear recent', () => { RECENT = []; localStorage.removeItem('fs-recent'); re(); });
 it('Forget imported models', async () => { await mdb('readwrite', st => st.clear()); const used = new Set(objs.children.map(o => o.userData.p?.asset)); for (const k of [...MODELS.keys()]) if (modelRig(k) && !used.has(k)) MODELS.delete(k); if (PP.who.startsWith('@') && !MODELS.has(PP.who.slice(1))) PP.who = 'woman'; toolUI(); });
 document.body.append(m); m.style.left = Math.min(r.right - m.offsetWidth, innerWidth - m.offsetWidth - 4) + 'px'; m.style.top = r.bottom + 2 + 'px';
 setTimeout(() => addEventListener('pointerdown', function off(ev) { if (!m.contains(ev.target)) { m.remove(); removeEventListener('pointerdown', off, true); } }, true));
};
$('bNew').onclick = () => applyMode() ? newBR({ name: sel.name, kind: 'place', obj: sel.userData.kind, p: structuredClone(sel.userData.p), rot: 0 }, 'Save the selected object as a preset') : newBR();
$('bSave').onclick = () => { const i = BRUSHES.findIndex(x => x.name === br().name); if (i < 0 || !BRUSHES[i].custom) return newBR(br(), 'Built-in preset: save your version as'); BRUSHES[i] = { ...structuredClone(br()), custom: true }; saveBR(); renderGrid(); hint(`Saved “${br().name}”`); };
$('bRen').onclick = () => renBR();
$('bDel').onclick = () => {
 const i = BRUSHES.findIndex(x => x.name === br().name); if (i < 0) return; const b = BRUSHES[i];
 if (!b.custom) { const d = BRUSHES0.find(x => x.name === b.name); B[catOf(b)] = structuredClone(d); hint('Built-in preset reset to default'); }
 else { if (!confirm(`Delete brush preset “${b.name}”?`)) return; BRUSHES.splice(i, 1); saveBR(); const nx = BRUSHES.find(x => catOf(x) === catOf(b)); B[catOf(b)] = structuredClone(nx); }
 renderBrushes('brush'); optsUI();
};
const TNAME = { move: 'Move', place: 'Place', people: 'People', brush: 'Forest brush', erase: 'Eraser', sculpt: 'Sculpt terrain', trail: 'Trail pen', focus: 'Focus picker', cam: 'Camera' };
function optsUI() {
 const t = curTool, O = $('optL'), add = (...e) => O.append(...e), b = br(), re = () => { if (tool) tool.target = null; renderBrushes(t === 'people' ? 'people' : 'brush'); };
 O.innerHTML = ''; add(mk('span', { className: 'ti', innerHTML: document.querySelector(`#tools [data-t="${t}"]`).innerHTML + TNAME[t] }));
 if (t === 'move') add(grp(...[['translate', 'Move', 'G'], ['rotate', 'Rotate', 'R'], ['scale', 'Scale', 'S']].map(([m, l, k]) => btn(l, () => { tc.setMode(m); tc.showY = tc.camera !== tcam || m !== 'translate'; optsUI(); }, tc.mode === m, k))), btn('Duplicate', () => dup(sel), 0, 'Ctrl J'), btn('Delete', () => { del(sel); commit(); }, 0, 'Del'), dim(sel ? 'Drag the gizmo, or use the Properties panel' : 'Click an object or a layer to select it'));
 if (t === 'place') { add(choose('Preset', { v: B.place.name }, 'v', BRUSHES.filter(x => x.kind === 'place').map(x => x.name), v => useBrush(BRUSHES.find(x => x.name === v))), ...(MODELS.size ? [choose('Model', { m: '' }, 'm', ['', ...MODELS.keys()], v => v && startPlace('model', { asset: v }, Math.PI))] : []), dim('Click in any view · R turns it · V to stop')); }
 if (t === 'people') { const go = () => { setTool('people'); renderBrushes('people'); }; add(choose('Figure', PP, 'who', Object.fromEntries(figures().map(([w, n]) => [n, w])), go), choose('Pose', PP, 'pose', POSES, go), chk('Mirror', PP, 'mirror', go), ...(PP.who.startsWith('@') ? [] : [num('Clothing darkness', PP, 'tone', 0, 1, .05, '', go)]), btn('Pose…', ppDialog, 0, 'Pick from the pose browser'), dim('Click to place · R turns it · [ ] steps the pose · V to stop')); }
 if (t === 'brush' || t === 'sculpt' || t === 'move' && painted(sel)) {
  const ch = mk('button', { className: 'chip', title: 'Brush presets panel' }, [thumb(b, 48), b.name]); if (t === 'move') return add(ch, btn('Paint more', startPaint), dim('Brush settings are in the right panel')); ch.onclick = () => $('pBrush').classList.remove('closed'); add(ch, num('Size', b, 'size', 1, 80, .5, 'm', () => bsGui?.controllersRecursive().forEach(c => c.updateDisplay())), num('Hardness', b, 'hard', 0, 100, 1, '%', re));
  if (t === 'sculpt') add(choose('Mode', b, 'mode', ['raise', 'lower', 'smooth', 'flatten']), num('Strength', b, 'strength', 1, 100, 1, '%'));
  else if (b.kind === 'trees') add(num('Spacing', b, 'spacing', .5, 40, .1, 'm', re), choose('Species', b, 'species', PRESETS, re), num('Tree size', b, 'scale', .2, 2, .01, '', re), num('Size jitter', b, 'vary', 0, .8, .01, '', re));
  else add(num('Spacing', b, 'spacing', .1, 10, .05, 'm', re), choose('Type', b, 'type', ['dry grass', 'reeds', 'branches', 'rocks'], re), num('Size', b, 'scale', .2, 3, .05, '×', re));
  if (t === 'brush') add(btn('New group', re, 0, 'Next stroke starts a new layer'));
 }
 if (t === 'erase') add(num('Size', B.paint, 'size', 1, 80, .5, 'm'), choose('Erase', ER, 'what', ['Trees & cover', 'Trees', 'Cover']), dim('Erases painted trees and cover'));
 if (t === 'trail') add(num('Walkers', TRL, 'walkers', 1, 4, 1), num('Stride', TRL, 'stride', .4, 1.2, .01, 'm'), num('Depth', TRL, 'depth', .02, .3, .005, 'm'), num('Drag trench', TRL, 'drag', 0, 1, .01), num('Wander', TRL, 'wander', 0, 1, .01), num('Age', TRL, 'age', 0, 1, .01));
 if (t === 'focus') add(dim('Click what should be sharp, in the camera view'), choose('Aperture', S.cam, 'fStop', [1.4, 2, 2.8, 4, 5.6, 8, 11, 16, 22].map(String), v => { S.cam.fStop = +v; applyCam(); sync(); commit(); }));
 if (t === 'cam') add(num('Focal', S.cam, 'focal', 14, 300, 1, 'mm', () => { applyCam(); sync(); }), num('Eye height', S.cam, 'eye', .3, 3, .01, 'm'), btn('Walk', () => $('walk').click(), S.cam.walk, 'Keep the camera at eye height above the snow'), btn('Guides', () => { $('guide').click(); optsUI(); }, guides), dim('W A S D fly · Q E down/up · right-drag look · wheel zoom'));
}
function toolUI() {
 document.querySelectorAll('#tools [data-t]').forEach(b => b.classList.toggle('on', b.dataset.t === curTool));
 const pc = curTool === 'move' && charOf(sel), pb = curTool === 'people' || pc ? 'people' : ['brush', 'sculpt', 'place'].includes(curTool) || curTool === 'move' && (painted(sel) || placed(sel)) ? 'brush' : null; $('pBS').style.display = pb === 'brush' && !applyMode() ? '' : 'none';
 $('pBrush').style.display = pb ? '' : 'none'; if (pb) { $('pBrushT').textContent = pb === 'people' ? (pc ? `Pose · ${sel.name} · [ ] steps` : 'People') : applyMode() ? 'Presets · click to apply to selection' : { sculpt: 'Sculpt brushes', place: 'Place presets' }[curTool] ?? 'Brushes'; renderBrushes(pb); }
 optsUI();
}
function setTool(t) {
 ({ move: endTool, place: () => startPlace(B.place.obj, structuredClone(B.place.p), B.place.rot ?? 0), people: placePP,
  brush: () => startBrush('brush'), erase: () => startBrush('erase'), sculpt: () => startBrush('sculpt'), trail: () => startDraw(),
  focus: () => { if (view !== 'cam' && view !== 'split') setView('split'); $('fpick').click(); curTool = 'focus'; toolUI(); },
  cam: () => { endTool(); if (mode === 'edit') setView('cam'); curTool = 'cam'; toolUI(); } })[t]();
}
document.querySelectorAll('#tools [data-t]').forEach(b => b.onclick = () => setTool(b.dataset.t));
document.querySelectorAll('.pn>h5').forEach(h => h.onclick = () => h.parentElement.classList.toggle('closed'));
// camera: fly with WASD/QE, look with right drag, wheel = lens zoom, Ctrl+wheel = move
const flyable = () => mode === 'render' || view === 'cam' || (view === 'split' && hoverCam);
const eyeLevel = () => { const dy = Ht(pcam.position.x, pcam.position.z) + S.cam.eye - pcam.position.y; pcam.position.y += dy; ctlC.target.y += dy; };
function fly(dt) {
 const f = keys.has('w') - keys.has('s'), sd = keys.has('d') - keys.has('a'), up = keys.has('e') - keys.has('q'); if (!(f || sd || up) || !flyable()) return;
 const sp = dt * (keys.has('shift') ? 16 : 4), fw = pcam.getWorldDirection(new V3()); if (S.cam.walk) fw.setY(0).normalize();
 const d = fw.clone().multiplyScalar(f * sp).addScaledVector(new V3().crossVectors(fw, pcam.up).normalize(), sd * sp); if (!S.cam.walk) d.y += up * sp;
 pcam.position.add(d); ctlC.target.add(d); if (S.cam.walk) eyeLevel(); flying = true; dirty('cam');
}
function flyEnd() { flying = false; camSettled(); commit(); }
function look(dx, dy) {
 const e = new THREE.Euler().setFromQuaternion(pcam.quaternion, 'YXZ'), k = .0025 * pcam.fov / 50, dist = Math.max(2, pcam.position.distanceTo(ctlC.target));
 e.y -= dx * k; e.x = Math.max(-1.5, Math.min(1.5, e.x - dy * k)); e.z = 0; pcam.quaternion.setFromEuler(e);
 ctlC.target.copy(pcam.position).add(new V3(0, 0, -dist).applyQuaternion(pcam.quaternion)); dirty('cam');
}
const frame = $('frame'); let wheelT = 0;
frame.addEventListener('contextmenu', e => e.preventDefault());
// render mode: wheel zooms and drag pans the finished pixels on screen (like an image viewer), so sampling never restarts; double-click resets
let rz = 1, rt = [0, 0], rpan = null; $('main').append($('hud')); // HUD stays readable while the frame is zoomed
const rView = () => frame.style.transform = rz === 1 ? '' : `translate(${rt[0]}px,${rt[1]}px) scale(${rz})`, rViewReset = () => { rz = 1; rt = [0, 0]; rView(); };
frame.addEventListener('pointerdown', e => { if (mode !== 'render' || rz === 1 || e.button > 1) return; e.stopImmediatePropagation(); e.preventDefault(); rpan = [e.clientX - rt[0], e.clientY - rt[1]]; frame.setPointerCapture(e.pointerId); }, { capture: true });
frame.addEventListener('pointermove', e => { if (!rpan) return; e.stopImmediatePropagation(); rt = [e.clientX - rpan[0], e.clientY - rpan[1]]; rView(); }, { capture: true });
frame.addEventListener('pointerup', e => { if (!rpan) return; e.stopImmediatePropagation(); rpan = null; }, { capture: true });
frame.addEventListener('dblclick', e => { if (mode === 'render') { e.stopImmediatePropagation(); rViewReset(); } }, { capture: true });
// double-click a person or a rigged model: the pose dialog
frame.addEventListener('dblclick', e => { if (mode !== 'edit' || tool || !pick(e)) return; let o = ray.intersectObjects(objs.children, true)[0]?.object; while (o && o.parent !== objs) o = o.parent; const k = o?.userData.kind; if (k === 'person' || k === 'model' && modelRig(o.userData.p.asset)) { select(o); editPose(o); } });
frame.addEventListener('wheel', e => {
 if (mode === 'render') {
  e.preventDefault(); e.stopPropagation(); const b = frame.getBoundingClientRect(), px = e.clientX - (b.left + b.width / 2 - rt[0]), py = e.clientY - (b.top + b.height / 2 - rt[1]), z = Math.min(16, Math.max(1, rz * Math.exp(-e.deltaY * .0015)));
  rt = z === 1 ? [0, 0] : [px - (px - rt[0]) * z / rz, py - (py - rt[1]) * z / rz]; rz = z; rView(); return;
 }
 if (e.target.cam !== pcam) return; e.preventDefault(); e.stopPropagation();
 if (e.ctrlKey) { const d = pcam.getWorldDirection(new V3()).multiplyScalar(-Math.sign(e.deltaY) * (e.shiftKey ? 5 : 1)); pcam.position.add(d); ctlC.target.add(d); if (S.cam.walk) eyeLevel(); dirty('cam'); }
 else { S.cam.focal = Math.round(Math.max(14, Math.min(300, S.cam.focal * Math.exp(-e.deltaY * .0012)))); applyCam(); sync(); }
 clearTimeout(wheelT); wheelT = setTimeout(() => { camSettled(); commit(); }, 400);
}, { capture: true, passive: false });
// capture phase: tools and handles take the press before the orbit/gizmo controls see it
frame.addEventListener('pointerdown', e => {
 const el = e.target.closest?.('.surf'); if (!el || panK) return;
 const stop = () => { e.stopPropagation(); el.setPointerCapture(e.pointerId); down = null; };
 if (e.button === 2) { if (el.cam === pcam) { drag = { type: 'look', x: e.clientX, y: e.clientY }; stop(); } return; }
 if (e.button) return;
 if (tool?.type === 'focus') { if (pick(e)?.cam === pcam) { const h = ray.intersectObjects([...objs.children, terrain, water], true)[0]; if (h) { S.cam.af = false; S.cam.focus = +h.distance.toFixed(2); applyCam(); sync(); commit(); } endTool(); } return stop(); }
 if (mode !== 'edit') return;
 const g = tool && hitGround(e);
 if (tool?.type === 'place') { if (g) placeAt(g); return stop(); }
 if (tool?.type === 'draw' || tool?.type === 'paint' || tool?.type === 'sculpt') { if (g) { tool.on = true; tool.alt = e.altKey; tool.type === 'draw' ? tool.pts = [g] : tool.type === 'paint' ? brushAt(g) : sculptStart(g); } return stop(); }
 const tr = pathSel(), h = [...(el.cam === tcam ? [tgt, camR] : []), ...hnd.children.filter(c => c.userData.h)].find(c => { const [x, y] = toScr(c.position, el); return Math.hypot(x - e.clientX, y - e.clientY) < 10; });
 if (h && typeof h.userData.h === 'number') { const P = tr.userData.p.path; if (!e.altKey) drag = { type: 'pt', i: h.userData.h - 1, o: tr }; else if (P.length > 2) { P.splice(h.userData.h - 1, 1); build(tr); commit(); } return stop(); }
 if (h) { drag = { type: h.userData.h }; return stop(); }
 if (tr && e.shiftKey) { const v = hitGround(e); if (v) { tr.userData.p.path.push(loc(tr, v)); build(tr); commit(); } return stop(); }
}, true);
frame.addEventListener('pointermove', e => {
 if (drag?.type === 'look') { look(e.clientX - drag.x, e.clientY - drag.y); drag.x = e.clientX; drag.y = e.clientY; return; }
 if (!(drag || tool) || mode !== 'edit' && !drag) return;
 const g = hitGround(e); if (!g) return;
 if (drag?.type === 'pt') { drag.o.userData.p.path[drag.i] = loc(drag.o, g); refreshMarks(); }
 else if (drag) { const v = drag.type === 'cam' ? pcam.position : ctlC.target; v.set(g.x, g.y + v.y - Ht(v.x, v.z), g.z); pcam.lookAt(ctlC.target); dirty('cam'); }
 else if (tool.type === 'place') { tool.ghost.position.copy(g); tool.ghost.visible = true; }
 else if (tool.type === 'draw' && tool.on && g.distanceTo(tool.pts.at(-1)) > .4) { tool.pts.push(g); setLine(preview, tool.pts.map(v => v.clone().setY(v.y + .1))); }
 else if (tool.type === 'paint' || tool.type === 'sculpt') { tool.alt = e.altKey; ringAt(g); tool.at = g; if (tool.on && tool.type === 'paint') brushAt(g); }
});
let stT = 0, panK = false; const PANL = new Map();
function spacePan(on) { if (panK === on) return; panK = on; for (const c of [ctlE, ctlT]) on ? (PANL.set(c, c.mouseButtons.LEFT), c.mouseButtons.LEFT = THREE.MOUSE.PAN) : PANL.has(c) && (c.mouseButtons.LEFT = PANL.get(c)); frame.style.cursor = on ? 'grab' : ''; }
function cancelStroke() { const t = tool; t.on = false; if (t.type === 'draw') { t.pts = []; setLine(preview, []); } else if (t.type === 'sculpt') sculptEnd(); else strokeEnd(); }
frame.addEventListener('pointermove', e => { if (mode !== 'edit' || e.timeStamp - stT < 60) return; stT = e.timeStamp; const g = hitGround(e); ui.xy = g ? `X ${g.x.toFixed(1)}   Z ${g.z.toFixed(1)}   height ${g.y.toFixed(1)} m` : ''; });
setInterval(() => ui.view = `${{ '3d': '3D view', top: 'Top view', split: 'Top + camera', cam: 'Camera view' }[view]} · ${S.cam.focal} mm · ${objs.children.length} layers${EV.on ? ` · contours every ${EV.cur} m` : ''}`, 400);
frame.addEventListener('pointerup', e => {
 if (drag) { const d = drag; drag = null; d.type === 'pt' ? build(d.o) : camSettled(); commit(); return e.stopPropagation(); }
 if (!tool?.on) return; tool.on = false; e.stopPropagation();
 if (tool.type === 'draw') finishDraw(); else if (tool.type === 'sculpt') sculptEnd(); else strokeEnd();
}, true);
// lens bar, guides, walk
function lensUI() {
 document.querySelectorAll('#lens [data-f]').forEach(b => b.classList.toggle('on', +b.dataset.f === Math.round(S.cam.focal)));
 $('fst').value = S.cam.fStop; $('walk').classList.toggle('on', S.cam.walk); $('guide').classList.toggle('on', guides);
}
document.querySelectorAll('#lens [data-f]').forEach(b => b.onclick = () => { S.cam.focal = +b.dataset.f; applyCam(); sync(); commit(); });
$('fst').onchange = e => { S.cam.fStop = +e.target.value; applyCam(); sync(); commit(); };
$('fpick').onclick = () => { endTool(); tool = { type: 'focus' }; hint('Click on what should be sharp'); };
$('live').onclick = () => { S.render.live = !S.render.live; if (S.render.live && view !== 'cam') setView('cam'); liveSync(); commit(); };
$('walk').onclick = () => { S.cam.walk = !S.cam.walk; if (S.cam.walk) { eyeLevel(); dirty('cam'); camSettled(); } lensUI(); commit(); };
$('guide').onclick = () => { guides = !guides; $('guides').classList.toggle('on', guides && mode !== 'render' && (view === 'cam' || view === 'split')); lensUI(); };
// camera shots, saved with the scene in S.shots
const esc = t => t.replace(/[&<>"]/g, c => `&#${c.charCodeAt(0)};`);
const shot = () => ({ name: 'Shot ' + (S.shots.length + 1), pos: pcam.position.toArray(), target: ctlC.target.toArray(), cam: { focal: S.cam.focal, fStop: S.cam.fStop, focus: S.cam.focus, af: S.cam.af } });
function renderShots() { ui.v++; }
mount(Shots, { target: $('shotsPb'), props: { shots: () => S.shots, recall, add: () => { S.shots.push(shot()); renderShots(); commit(); },
 update: i => { S.shots[i] = { ...shot(), name: S.shots[i].name }; commit(); }, del: i => { S.shots.splice(i, 1); renderShots(); commit(); },
 rename: (i, n) => { if (S.shots[i]) S.shots[i].name = n || S.shots[i].name; renderShots(); commit(); } } });
mount(Status, { target: $('status') });
function recall(i) {
 const s = S.shots[i]; if (!s) return; const to = () => { Object.assign(S.cam, s.cam); applyCam(); sync(); camSettled(); commit(); };
 if (mode === 'render') { pcam.position.fromArray(s.pos); ctlC.target.fromArray(s.target); pcam.lookAt(ctlC.target); return to(); }
 tween = { p0: pcam.position.clone(), t0: ctlC.target.clone(), p1: new V3().fromArray(s.pos), t1: new V3().fromArray(s.target), s: performance.now(), to };
}
function tweenStep() {
 if (!tween) return; const k = Math.min(1, (performance.now() - tween.s) / 400), e = k * k * (3 - 2 * k);
 pcam.position.lerpVectors(tween.p0, tween.p1, e); ctlC.target.lerpVectors(tween.t0, tween.t1, e); pcam.lookAt(ctlC.target); dirty('cam'); if (k === 1) { const f = tween.to; tween = null; f(); }
}
// one viewport: scene, then overlay (gizmo, helpers, marks) on top
const AOP = new Map(), aoPipe = cam => AOP.get(cam) ?? AOP.set(cam, (() => { const rp = new THREE.RenderPipeline(renderer), sp = scenePass(scene, cam); sp.setMRT(mrt({ output, normal: packNormalToRGB(normalView) })); const n = sp.getTextureNode('normal'), a = ao(sp.getTextureNode('depth'), sample(uv => unpackRGBToNormal(n.sample(uv))), cam); a.resolutionScale = .5; wake = performance.now() + 5000; const ov = scenePass(overlay, cam).getTextureNode(); rp.outputColorTransform = false; rp.outputNode = mix(renderOutput(sp.getTextureNode('output').mul(vec4(vec3(a.getTextureNode().r), 1))), renderOutput(ov, THREE.NoToneMapping), ov.a); return rp; })()).get(cam); // GTAO: contact darkening under trees, in wells and between rocks, like the traced light
function pass(cam, r, trc) {
 if (r) { renderer.setViewport(...r); renderer.setScissor(...r); }
 const isP = cam === pcam, isT = cam === tcam; allFog().forEach(b => b.visible = S.fog.on && isP && !!trc); FOGD.value = S.fog.on && isP && !trc ? fogD0 : 0; FOGH.value = Math.max(1, S.fog.height - 4 - cam.position.y); if (snowMesh) snowMesh.visible = isP;
 const A = !trc && S.render.edAO && !r && cam !== tcam && !wantCap; trc ? pt.renderSample() : A || renderer.render(scene, cam);
 if (wantCap && !r) { wantCap = false; return compose(canvas); }
 camProxy.far = isT ? Math.min(150, Math.max(8, S.cam.focus)) : 6; camProxy.updateProjectionMatrix(); camHelper.update(); camHelper.visible = !isP;
 marks.visible = isT; tgt.position.copy(ctlC.target); camR.position.copy(pcam.position);
 const pxW = (tcam.top - tcam.bottom) / tcam.zoom / (r ?? VP.L)[3];
 [tgt, camR, ...hnd.children.filter(c => c.userData.h)].forEach(h => h.scale.setScalar(isT ? 7 * pxW : h.position.distanceTo(cam.position) * .012));
 tc.getHelper().visible = !!tc.object && tc.camera === cam;
 if (isP && guides) { const x = new THREE.Euler().setFromQuaternion(pcam.quaternion, 'YXZ').x, y = 50 + Math.tan(x) / Math.tan(pcam.fov * D2R / 2) * 50; $('hz').style.top = y + '%'; $('hz').style.display = y > 0 && y < 100 ? '' : 'none'; }
 if (A) return aoPipe(cam).render();
 renderer.clearDepth(); renderer.render(overlay, cam);
}

// ---------- loop ----------
let last = 0; ['pointermove', 'pointerdown', 'wheel', 'keydown', 'input', 'change'].forEach(e => addEventListener(e, () => wake = performance.now(), true));
['click', 'change', 'input', 'wheel', 'keyup'].forEach(e => addEventListener(e, () => setTimeout(() => wake = performance.now(), 30), true)); // any UI action (lens buttons, menus...) wakes the on-demand editor after its handler ran
renderer.setAnimationLoop(t => {
 const dt = Math.min(.1, (t - last) / 1000); last = t; fly(dt); tweenStep(); if (tool?.type === 'sculpt' && tool.on) sculptAt(dt);
 if (mode === 'render' && pt) { pt.renderSample(); grainTick(t); if (wantCap) { wantCap = false; compose(canvas); } return; }
 const L = live() && pt; L || lodTick(t); for (const c of [ctlE, ctlT, ctlC]) if (c.enabled && c.update()) wake = t;
 if (!L && t - wake > 1500 && !tween && !drag && !tool) return grainTick(t); // editor renders on demand: an idle view costs no GPU
 camProxy.position.copy(pcam.position); camProxy.quaternion.copy(pcam.quaternion); camProxy.fov = pcam.fov; camProxy.aspect = pcam.aspect;
 renderer.clear();
 if (VP.R) { renderer.setScissorTest(true); pass(tcam, VP.L); renderer.clearDepth(); pass(pcam, VP.R); renderer.setScissorTest(false); const z = renderer.getSize(new THREE.Vector2()); renderer.setViewport(0, 0, z.x, z.y); }
 else pass(active, undefined, L);
 grainTick(t);
});
applyState(SCENES['Return Home']); $('preset').selectedIndex = 1;
