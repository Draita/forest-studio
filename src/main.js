import { showShortcuts } from './ui/tips.js';
import { envK } from './skyBalance.js';
import { provide } from './home.js'; /* the page's entry (index.html); it imports this file once home is drawn */
import { cvs, lsArr, mk } from './lib/dom.js';
import { mount } from 'svelte';
import { ui } from './ui/bridge.svelte.js';
import Shots from './ui/Shots.svelte';
import Status from './ui/Status.svelte';
import SavePoints from './ui/SavePoints.svelte';
import Timeline from './ui/Timeline.svelte';
import Canvas from './graph/ui/Canvas.svelte';
import { initGraphDraw } from './graph/ui/viewportDraw.js';
import { st as gst, store as gstore } from './graph/ui/store.svelte.js';
import { initLayerView } from './graph/sinks/layerView.js';
import { fieldPreview } from './graph/ui/FieldPreview.js';
import { panels, reveal, togglePanels, cycleScreen, ctxMenu } from './ui/dock.js';
import { SPL, SPLN, CAMN, SHN, normPanes, fromView, cells, fit, chrome, layoutMenu } from './ui/panes.js';
import { anim, camAt } from './anim.js';
import * as SP from './lib/saves.js';
import * as THREE from 'three/webgpu';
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
 uniform as tUni
} from 'three/tsl';
import { float as tFloat, attribute as tAttr, texture as tTex, uv as tUv, positionLocal as tPos, sin as tSin, atan as tAtan, smoothstep as tSm, abs as tAbs } from 'three/tsl';
import { ao } from 'three/addons/tsl/display/GTAONode.js';
import { needleLive, needleNodes, isNeedle } from './live/needleCut.js';
import { lqPipe, LQF, LQE,LQT, LQA, LQB, LQD, LQTA } from './live/pipe.js';
import { QK, quickSetup, finalOk } from './live/quick.js';
import { FXT, ambT, fogDk } from './live/froxel.js';
import { planarSet } from './live/planar.js';
import { ddgi } from './live/gi.js';
import { applySnowSparkle } from './live/sparkle.js';
import PAVE_J from './lib/paving.json' with { type: 'json' };
const PAVE_SPARKLE = PAVE_J.snowLook.sparkle;
import { crumb } from './ui/crumb.js';
import { MeshoptSimplifier } from 'three/addons/libs/meshopt_simplifier.module.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { acceleratedRaycast, SAH } from 'three-mesh-bvh';
import { GenerateMeshBVHWorker } from 'https://cdn.jsdelivr.net/npm/three-mesh-bvh@0.10.0/src/workers/GenerateMeshBVHWorker.js';
import * as SkeletonUtils from 'three/addons/utils/SkeletonUtils.js';
import { PEOPLE, whoOf, loadPoses, poseLib, makeRig, applyPose, bakePose } from './gen/pose.js';
import { poseDialog } from './ui/posedlg.js';
import { GT, GT_TILE } from './gen/terrain.js';
import { WebGPUPathTracer } from 'gpt/webgpu/WebGPUPathTracer.js';
import { PhysicalCamera } from 'gpt/objects/PhysicalCamera.js';
import 'gpt/webgpu/shims/PhysicalCameraShim.js'; // ray generation with depth of field (not pulled in by the direct WebGPUPathTracer import)
import { wgslTagFn, rayStruct } from 'three-mesh-bvh/webgpu';
import GUI from 'lil-gui';
import { logSlider } from './ui/logSlider.js';
import { createNoise2D } from 'simplex-noise';
import { D2R, mul, sstep } from './lib/util.js';
import { AS } from './lib/tex.js';
import { LODK, lodV, lodGeo, noFoot, slimFoot, cardLOD, woodLOD, blurMat } from './gen/lod.js';
import { impostor, impGeo, impWait, impRelease } from './gen/impostor.js';
import { macroForest, freezeWindowTrees, LIFT, PINE_BARK } from './macro/forest.js';
import { worldHash } from './macro/forestCore.js';
import { PROPS, propC, propMake } from './gen/props.js';
import { scatterInto } from './gen/scatterInto.js';
import { PRESETS, REAL, TWIG, needleTex, frostTex, coneTex, treeGeo, treeCache, scanBark, dryLeafTex } from './gen/trees.js';
import { inspire, aimWorld } from './inspire.js';
// u:people
import { SCENES } from './scenes.js';
import { SKY } from './gen/moods.js';
import { TEX, MODELS, snowN, snowF, snowC, snowA, snowR, snowMat, sunU, sunC, sssN, groundN, snowLook, setTex, snowLiveN, init as initSnowmat } from './snowmat.js';
export { TEX, MODELS, snowN, snowF, snowC, snowA, snowR, snowMat, snowLiveN } from './snowmat.js';
import { gz } from './lib/gz.js';
import { dng } from './lib/dng.js';
import { init as nInit, DWM, lifeC, sceneTrees, wells, windG, lazyW, WJ, wellsIdle, wellPump, buildLife, lifeClear, lifeStands, lifeRows, lifeDone, setLifeSink, LIFE, NAT, wet, smooth, hashQ, lifeQ, natSync } from './nature.js';
export { LIFE, NAT, wet, smooth, hashQ, lifeQ, natSync } from './nature.js';
import { forest, forestTerrain } from './gen/forest.js';
import { init as initBrushes, initLake as initBrushesLake, BRUSHES0, startBrush, brushAt, strokeEnd, sculptStart, sculptEnd, gridNormals, sculptAt, ringAt, lkTintDraw } from './brushes.js';
export { lkTintDraw, BRUSHES0 } from './brushes.js';
import { buildBirds, BIRDS_P, SPECIES, loadCrow, flockAt } from './gen/birds.js';
loadCrow().catch(() => {}); /* fetch + parse the baked crow at boot, so a flock placed later is not a still procedural stand-in until it arrives */
import { twigTex, BARK, barkTex, loadBarkTextures } from './gen/barktex.js';
export { BARK, barkTex };
import { lodC } from './gen/lod.js';
import { undo, commit, realism, resetHist, hovS, undoPane, hist } from './history.js';
import { FEATURES } from './features.js';
import { bakeTreeWind, applySway, setWind, windTime, windPrev } from './graph/sinks/windsway.js';
import { shutterPT } from './graph/sinks/shutter.js';
import { WIND_DEFAULT } from './graph/lib/windfn.js';
import { applyTown, clearTown, townPush, townNoGrowAt, townStreetAt, townSurface, specToBuilding, townLight } from './graph/sinks/city.js';
import { applyPrints, livePrint, liveDue } from './graph/sinks/townPrints.js';
import TLIFE from './lib/townLife.json' with { type: 'json' };
import { runTown } from './graph/sinks/townRun.js';
import { S, tameP, DEF, clampS, grainMin, OLIM, LIM, ART, SHUTTER, SHUTTERS } from './state.js';
import { $, boot, fail, busy, paint, yieldNow } from './ui/boot.js';
import { ecam, pcam, ctlE, ctlC, renderer, scene, objs, tcam, sky, sun, canvas, sL, sR, tc, ctlT, overlay, camProxy, camHelper } from './view.js';
import { setBank, setSink, setNoise, scKey, scDec, setScKey, noise, H, tCol, carve, Hg, Ht, snDepth } from './terrainField.js';
import LOOK_BL from './gen/buildingLook.json' with { type: 'json' };
import { waterMat, waterPT, buildShore, skirtMat, lkH, startLake, lakeAt, lakeEnd, waterY, lkHook } from './water.js';
import { buildSnow, applyFog, fogFollow, BGI, tintFog, fogVis, buildPockets, FV, fogVis2m, AIR, snowAt, allFog, fogShow, FOGD, fogD0, FOGH, FOGE, FTOP, FB0, snowMesh, applyClouds, syncFogEnergy } from './fog.js';
import { vigA, VIG, setDenoise, applyArt, compose, grainTick, BW } from './film.js';
import { toolUI, isBL, bsUI, newBR, bsGui, optsUI } from './ui/toolbar.js';
import { PM, propMesh, clothMat } from './gen/propmats.js';
import { coverLook } from './gen/roadNode.js';
import { buildStreets, wetRamp } from './gen/streets.js';
import { isLit, lampDayGate, registerLampHeads } from './gen/lampGlowData.js';
import KIT_STREET from './lib/streetKit.json' with { type: 'json' };
import TREE_FORMS from './gen/treeForms.json' with { type: 'json' };
import { setCrowd } from './lib/streetPeople.js';
import { sceneHash } from './devhash.js';
import { createWorld } from './graph/world.js';
import { sched } from './graph/core/scheduler.js';
import { spawnWorker } from './graph/core/spawn.js';
import { groundEnv, plantEnv } from './features/groundEnv.js';
import { lifeFloorPlaced } from './features/floor.js';
import { trackMesh } from './features/tracks.js';
import { frostPlaced } from './features/frost.js';
import { shapeMode } from './ui/shapeEdit.js';
import { kindOf, growGroup, editTree, growLimbs, growNode, swapPart, groupParts, SLOTS, SPECIES_LIST as GROUPS_LIST } from './graph/lib/treeGroups.js';
import { isConifer, isBroadleaf, SPECIES as TREE_SP, speciesOf } from './graph/lib/species.js';
import { registry as nodeReg } from './graph/core/registry.js';
import { groupVariant, groupShape, treeWorkers, treesAsync, treeNeed, treesWaiting, shapesFrom, shapesPrune } from './graph/sinks/groupGeo.js';
import { MF } from './macro/field.js';
import { worldChanged, macro, onMacro, onShade, buildWorld } from './macro/world.js';
import { updateChunks, macroTrace, drawnH, riverMat } from './macro/chunks.js';
import { cloudSync } from './macro/cloudRender.js';
import { wireMacro, worldGui, topY, groundH, groundFar, traceFar } from './macro/wire.js';
import { spawnTreeWorker } from './graph/lib/treeSpawn.js';
import { wireGraph } from './graph/ui/wire.js';
import { growHouse, editHouse, houseParts, swapPart as swapHousePart, SLOTS as HOUSE_SLOTS } from './graph/lib/houseGroups.js';
import { buildingMesh, ROOF_LOD } from './gen/buildings.js';
import { STYLE_IDS } from './graph/nodes/building/styles/index.js';
import { ROOF_TYPES } from './graph/nodes/building/roofs/index.js';
import { SKPRE, SKSP, smooth as skSm } from './gen/sketchtree.js';
import { tdCard, tdClose, tdForget, tdSp, tdG, tdP, tdBuild, tdPanel } from './ui/treeDraw.js';
import { disposeTree } from './graph/sinks/tree.js';

export const SKT = { pr: '', sp: 'Oak', gn: 1, fu: 1, tw: 1.3, snow: 0.5, seed: 7 };
let skSel = 0,
 skT = 0; // sketch tree: the options-bar values, the selected stroke, the regrow timer (section below)

export const hooks = {}; // the home screen's callbacks: shown() when a scene starts
let sceneName = 'Return Home',
 sceneId = '',
 scened = false,
 lastSaved = '',
 saveT = 0,
 thumbCb = null; // autosave state (see the save points section at the end)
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

export let grainC = null;

if (location.hash === '#dev')
 window.fs = {
  macro /* the 10 km world state (grid, H): a dev import() of world.js after an HMR update gets a separate, empty module */,
  ecam,
  pcam,
  ctlE,
  ctlC,
  Ht /* the walking height, for scripts */,
  S: () => S,
  AOP: () => AOP,
  get SCENES() {
   return SCENES;
  },
  gridNormals: (...a) => gridNormals(...a),
  buildSnow: () => buildSnow(),
  applyState: (...a) => applyState(...a),
  world: on => ((S.world.on = on), worldChanged(), macro) /* the app's own module instance (a dynamic import after an edit gets an HMR twin) */,
  selectTree: (...a) => selectTree(...a),
  focus: () => [sel?.name, selT],
  objs,
  undo: n => undo(n),
  hist: () => hist,
  pt: () => pt,
  rc: () => rc,
  THREE,
  renderer,
  scene,
  addObj: (...a) => addObj(...a),
  applyFog: () => applyFog(),
  applyCam: () => applyCam() /* after a camera move from a script: lens, autofocus */,
  applySun: () => applySun() /* after a change of S.sun from the console or an audit script: light, sky and the macro shadow grid */,
  del: o => (del(o), commit()),
  gstore: () => [gst, gstore, cardG] /* the graph panel's store, this module's instance (a dynamic import gets an HMR twin) */,
  preview: (o, id) => {
   const t = performance.now();
   treePreview(o, id);
   return performance.now() - t;
  },
  rebuild: o => {
   const t = performance.now();
   build(o);
   return performance.now() - t;
  },
  terrain: () => {
   const t = performance.now();
   buildTerrain();
   return performance.now() - t;
  },
  life: () => {
   const t = performance.now();
   buildLife();
   return performance.now() - t;
  },
  lodNow: () => applyLOD(active === tcam ? pcam : active),
  sceneHash: () => sceneHash(scene),
  lqReset: () => (lqReset(), lqMats()),
  lqDbg: () => ({ LQD, ambT, fogDk, cardNode: n => ((lqAN = n === undefined ? LQA : n), lqCards()), LQTA, FXT, fogD: FOGD.value, fogD0, LQT, LQE, LQB, giOk: lqGiOk, fog: !!scene.fogNode, env: scene.environmentIntensity, bounce: bounce.visible, gi: giObj }),
  lqPipes: c => lqPipes(c),
  lqMove: o => Object.assign(LQM, o ?? {}),
  lqGov: o => Object.assign(LQG, o ?? {}),
  lod: () => ({ lodF, lodKey, lodP, active: active.type, PR }),
  panes: P => (P && setPanes(P), structuredClone(PN))
 }; // inspection hook for close-up checks
// viewport panes (ui/panes.js): PN is the edit layout, eff() what is on screen (render mode = one camera pane), PR the panes laid out (rects in canvas px)
const CAMS = { '3d': ecam, top: tcam, cam: pcam },
 SURF = [sL, sR, document.getElementById('s2'), document.getElementById('s3')];
let PN = normPanes((() => { try { return JSON.parse(localStorage.getItem('fs.panes')); } catch { return null; } })() ?? { s: '1', p: [{ c: 'cam', sh: 'ed' }] }),
 PR = [],
 hovI = 0,
 inT = 0;
const eff = () => (mode === 'render' ? normPanes({ s: '1', p: [{ c: 'cam', sh: 'render' }] }) : PN),
 visP = (E = eff()) => E.p.slice(0, SPL[E.s]),
 camVis = () => visP().some(q => q.c === 'cam'),
 multi = () => PR.length > 1;
export const live = () => mode === 'edit' && visP().some(q => q.sh === 'render'),
 traced = () => mode === 'render' || live();
export let lq = false; // Live preview quality: edit mode with the real-time SSGI / SSR / fog / TAA pipeline (S.render.lq)
export let wake = 0,
 active = ecam,
 mode = 'edit',
 pt = null,
 sel = null,
 view = '3d',
 prevView = null,
 guides = false,
 uidN = 0,
 selT = -1; // selT: the single tree picked inside the selected Trees layer, -1 = the whole layer
let isoT = true /* focus isolate: on by default */,
 isoL = false /* layer isolate: the / key */,
 isoTr = null,
 rmb = false; /* right mouse button held: WASD fly only then */
const ms = new Set() /* Shift-click multi-selection (empty, or 2+ layers including sel) */,
 isoHid = new Map(),
 lastT = new Map();

// ---------- terrain ----------
initSnowmat({ resetSNL: () => (SNL = null), buildTerrain: () => buildTerrain() });
const bedMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9 }),
 TMAT = [snowMat, bedMat]; // lake bed (no snow glints under water)
export const terrain = new THREE.Mesh(new THREE.BufferGeometry(), TMAT),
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
export const EV = { on: false, step: 0, cur: 0 },
 evC = cvs(1024),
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
export function drawElev() {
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
export const shore = new THREE.Group();
scene.add(shore);
const treeDirty = new Set(); /* tree layers edited in the node graph, regrown by the trees hook */
const houseDirty = new Set(); /* the same for house layers */
let GW; /* the node-graph panel wiring (graph/ui/wire.js), set once the panel is mounted */
/* the scene's terrain, lake, streams and fog build through the world graph (graph/world.js): S -> migrateState -> evaluator -> sinks */
export const world = createWorld({
 S,
 GT,
 createNoise2D,
 lakeH: lkH,
 spawnWorker,
 /* host.ground / host.plantEnv: the scene env of the ground placement nodes and the plant fit (features/groundEnv.js) */
 ground: groundEnv,
 plantEnv,
 stands: lifeRows,
 terrainCtx: () => ({ S, createNoise2D, mul, terrain, shore, GT, snowLook, buildFar, Hg, tCol, carve, skirtMat, riverMat, tf: { setNoise, setBank, setSink, scDec, getScKey: () => scKey, setScKey } }),
 waterCtx: () => ({ S, water, waterMat, waterPT,
  /* a rebuilt shore has new materials (skirtMat()): Live's nodes go back on */
  buildShore: T => {
   buildShore(T);
   if (lqWas) lqMats();
  },
  clear, shore, circle: (r, n) => new THREE.CircleGeometry(r, n).rotateX(-Math.PI / 2) }),
 atmosCtx: () => ({ S, applyFog, buildSnow }),
 skyCtx: () => ({ sky, sun, bounce, scene, BGI, LQSKY, sunU, sunC, aimSun, tintFog, dirty, clouds: applyClouds }),
 /* the tree and house layers join the graph: every trees layer with its Pine / Oak group, every building with its house group (graph/migrate.js) */
 worldOpts: () => ({ objs: objs.children.filter(o => o.userData.kind === 'trees' || o.userData.kind === 'building').map(o => [o.userData.kind, o.userData.kind === 'trees' ? { ...o.userData.p, pts: undefined, sk: undefined } : o.userData.p, o.position.toArray(), o.rotation.y, o.scale.x, o.name]) })
});
/* the one host of the ground / plant sinks (graph/sinks/ground.js, foliage.js): buildLife = world.life(lifeHost). Wells and the weather sync stay with their feature entries and natSync */
const lifeHost = {
 syncNature: () => {},
 rewell: () => {},
 lifeClear,
 lifeStands,
 lifeDone,
 floorPlaced: lifeFloorPlaced,
 trackMesh,
 frostPlaced,
 plantEnv,
 feature: k => FEATURES.find(f => f.key === k)
};
setLifeSink(() => applied && world.life(lifeHost)); /* nothing to plant before a scene is built */
export function buildTerrain() {
 world.terrain();
 MF.win = (MF.win ?? 0) + 1; /* the window ground changed (grid, ribbons): apron and macro band are rebuilt from it (chunks.js updateChunks) */
 objs.children.forEach(o => {
  ground(o);
  build(o);
 });
 if (S.fog) world.atmosphere('fog');
}

let TSNOW, DLM, CONEM;
let swayBuilt = false;
/* the graph's atmosphere.windField (gusts, speed, shelter region) with the strength and direction sliders on top, which move without a graph run */
const applySwayWind = () => setWind({ ...WIND_DEFAULT(), ...world.wind(), amp: S.wind.strength, dir: [Math.cos((S.wind.dir * Math.PI) / 180), Math.sin((S.wind.dir * Math.PI) / 180)] }, S.wind.sway);
export function swaySync() {
 applySwayWind();
 wake = performance.now();
 if (S.wind.sway > 0 === swayBuilt) return;
 objs.children.filter(o => o.userData.kind === 'trees').forEach(build);
 dirty('scene');
}
await loadBarkTextures();
// ---------- distance LOD ----------
// geometry simplified with meshoptimizer (cached per geometry+ratio); each instanced geometry gets 3 InstancedMeshes (full/30%/8%) and applyLOD rebuckets its instance matrices by camera distance
await MeshoptSimplifier.ready;
/* slow-device switch: a device setting in localStorage, never in the scene (S) or Render. Sets existing knobs only: Live passes off (lqQ), pixel ratio, LOD distance, idle / hidden / frame cap */
let giBad = false;
const LOW = { on: localStorage.getItem('fs.low') === '1', q: { gi: false, ssgi: false, ssr: false, planar: false, froxel: false, vol: true, contact: false, fogblur: false, dof: false, bloom: false, sharpen: false, sparkle: false }, res: 0.5, dpr: 1, lod: 1, fps: 30, shadow: 1024 },
 lqQ = () => ({ ...(LOW.on ? { ...S.render.lq, ...LOW.q } : S.render.lq), ...(giBad ? { gi: false } : {}) }) /* giBad: GI failed to build this session (runtime only, never saved in the scene) */,
 dprC = () => (LOW.on ? Math.min(devicePixelRatio, LOW.dpr) : devicePixelRatio);
export const LQLOD = { k: LOW.on ? LOW.lod : 2 }; /* Live LOD distance scale (console: fs.LQLOD) */
sun.shadow.mapSize.setScalar(LOW.on ? LOW.shadow : 4096); /* view.js sets 4096 */
let noImp = false; // the tracer build: impostors use fwidth (illegal in compute) and the trace keeps full geometry anyway
let lodTr = false; /* set while the tracer reads the scene (Live GI, a Render pane in edit mode): no impostors, it traces real trees */
function lodRec(L, cp) {
 // R: the trace keeps full geometry, but twig cards past ~40 m (L.tb) go on a prefiltered-alpha twin (blurMat). V: raster (editor and Live) draws whole trees as baked impostors (level 3, gen/impostor.js) where level 2 began
 const fc = lodFC ?? S.cam.focal / 35, // zoom of the camera actually viewing (the editor camera is a 50° lens, not the render focal)
  f = fc * (L.k ?? 1) * (lq ? LQLOD.k : 1), // Live keeps full trees further: the tracer never simplifies them, and at 110 m+ the simplified crowns read as bare skeletons next to its render
  R = L.k && mode === 'render',
  V = cp && L.vox && !noImp && mode === 'edit' && !multi() && active !== tcam && !window.fs?.noImp && !lodTr,
  D3 = V ? ((window.fs?.impD ?? 60) * f) ** 2 : Infinity,
  D = [(30 * f) ** 2, Math.min((110 * f) ** 2, D3), D3], // an impostor is baked from the full tree, so past ~120 m (editor) it reads like the 30% mesh at a fraction of the triangles; steep views (> ~20 deg down) keep level 2
  B = [[], [], [], []];
 L.par.updateWorldMatrix(true, false);
 const F = cp && lodF,
  bs = F && (L.geo.boundingSphere ?? (L.geo.computeBoundingSphere(), L.geo.boundingSphere)),
  sph = lodS,
  tb = R && cp && L.tb && blurMat(L.tb),
  TC = R && cp && tcl,
  tbs = TC && (L.geo.boundingSphere ?? (L.geo.computeBoundingSphere(), L.geo.boundingSphere));
 let I, cpl; // the shape's impostor (baked on first need), the camera in the layer's space
 L.M.forEach((m, i) => {
  const d = cp && ((S.render.lod && !R) || tb || TC) ? lodV.setFromMatrixPosition(m).applyMatrix4(L.par.matrixWorld).distanceToSquared(cp) : 0;
  if (R) {
   const c = TC ? traceCull(lodV, d, tbs, m.getMaxScaleOnAxis() * L.par.matrixWorld.getMaxScaleOnAxis()) : 0;
   return c < 0 || B[c ? 2 : tb && d > (40 * fc) ** 2 ? 1 : 0].push(i);
  }
  const l0 = d < D[0] ? 0 : d < D[1] ? 1 : d < D[2] ? 2 : 3,
   pl = (L.pl?.length === L.M.length ? L.pl : (L.pl = new Int8Array(L.M.length).fill(-1)))[i],
   l0p = pl < 0 || l0 === pl ? l0 : l0 > pl ? (d > D[pl] * 1.3 ? l0 : pl) : d < D[l0] * 0.77 ? l0 : pl,
   l = l0p > 2 && (!V || !(I ??= L.vox.get(renderer) || 0) || (cp.y - lodV.y - I.ym * m.getMaxScaleOnAxis() * L.par.matrixWorld.getMaxScaleOnAxis()) ** 2 > 0.13 * ((cp.x - lodV.x) ** 2 + (cp.z - lodV.z) ** 2)) ? 2 : l0p;
  L.pl[i] = l0p; /* the distance level: a level 2 forced by an unbaked impostor (or a steep view) no longer sticks through the hysteresis */
  if (F && d > 625) {
   const sc = L.par.matrixWorld.getMaxScaleOnAxis() * m.getMaxScaleOnAxis();
   sph.center.copy(lodV);
   sph.radius = (bs.radius + bs.center.length()) * sc;
   if (!F.intersectsSphere(sph) && !(l < 2 && sun.visible && shadowIn(F, sph, lodV, bs, sc, 60))) return; /* a caster level keeps an off-screen tree whose shadow reaches the view */
  }
  if ((l === 2 && L.thin && ((i * 2654435761) >>> 0) / 4294967296 >= 0.4) || (l > 2 && !L.vox.d)) return;
  B[l].push(i);
 });
 /* the shadow map only changes when the SET of caster instances (levels 0+1) changes: a 0 <-> 1 swap (full tree to its 30 % mesh) casts the same shadow, and used to redraw the 4096 VSM map + 2 blur passes */
 let ch = 0;
 for (const l of [0, 1]) for (const i of B[l]) ch = (ch + Math.imul(i + 1, 2654435761)) | 0;
 ch += ':' + (B[0].length + B[1].length);
 if (L.ms[0].castShadow && L.ch !== ch) (L.ch = ch), (lodSh = true);
 L.ms.forEach((im, l) => {
  const b = B[l];
  if (l === 1 && L.tb) im.material = tb || (L.mats?.[1] ?? L.mat);
  if (l === 2 && L.mats) im.material = R ? tb || L.mat : L.mats[2]; /* trace proxies wear the full-alpha card material (the blurred twin for twig cards) */
  /* levels 1-2 keep their simplified geometry while empty: swapping back to L.geo made a new render object + shader the first time they filled (a 240 ms frame on the first camera move) */
  if (l > 2 || b.length) im.geometry = l > 2 ? (b.length ? impGeo(im, I) : L.geo) : l && (!R || l === 2) ? (L.G[l] ??= (L.lod ?? lodGeo)(L.geo, LODK[l], L.thin)) : L.geo;
  const iv = l > 2 && b.length && im.geometry.attributes.iv;
  if (l > 2 && !b.length) im.material = L.mats?.[2] ?? L.mat; /* an empty impostor level drops the impostor material: the tracer compiles every mesh's material, and its fwidth is illegal in compute */
  /* userData.trace: the tracer reads hidden meshes too, and a level-3 mesh kept the impostor material after it fell back to the full geometry: its fwidth and iv attribute can't build in the tracer's or the Live GI's compute kernel (GPU validation errors every frame, GI cache frozen) */
  if (iv) (im.userData.trace ??= im.material), (im.material = I.mat), (cpl = lodCp.copy(cp).applyMatrix4(lodIM.copy(L.par.matrixWorld).invert()));
  /* perf-live: the same instances in this level as last time (same matrices, colours and geometry): skip the copy, the full buffer upload and the bounds. Impostor billboards face the camera, so they always rewrite */
  const pb = (L.pb ??= [])[l];
  L.pb[l] = { b, M: L.M, C: L.C, g: im.geometry };
  if (!iv && pb && pb.M === L.M && pb.C === L.C && pb.g === im.geometry && pb.b.length === b.length && b.every((v, j) => v === pb.b[j])) return (im.count = b.length), (im.visible = !!b.length);
  b.forEach((i, j) => {
   iv ? ((iv.array[j] = I.bill(L.M[i], cpl, lodIM)), im.setMatrixAt(j, lodIM)) : im.setMatrixAt(j, L.M[i]);
   L.C && im.setColorAt(j, L.C[i]);
  });
  /* upload only the filled part: the buffer holds spare room for every instance of the layer */
  const rng = (a, n) => (a.clearUpdateRanges(), a.addUpdateRange(0, b.length * n), (a.needsUpdate = true));
  rng(im.instanceMatrix, 16);
  if (iv) rng(iv, 1);
  if (im.instanceColor) rng(im.instanceColor, 3);
  im.count = b.length;
  im.visible = !!b.length;
  im.computeBoundingSphere();
 });
}
// o: k = distance scale, raster only (the trace gets level 0), C = instance colours, lod = simplifier, mats = per-level material override, tb = card material to prefilter for far trace instances,
// vox = impostor level 3: { get: the shape's impostor getter, d: this part draws it (the bark) or just drops out there }
export function lodInst(par, geo, mat, M, thin, o) {
 /* a rebuilt layer takes back its old InstancedMeshes (same geometry, material and level set, room for the new count) instead of making ~230 new ones: new meshes cost ~100 ms of render-object setup in the next frame */
 const pool = par.userData.pool,
  key = geo.id + '|' + mat.id + '|' + (o?.mats ?? []).map(m => m.id) + (o?.vox?.d ? 'v' : ''),
  old = pool?.get(key);
 let ms = old?.every(m => m.instanceMatrix.count >= M.length) && old;
 if (ms) {
  pool.delete(key);
  ms.forEach(m => par.add(m));
 } else
  ms = (o?.vox?.d ? [...LODK, 0] : LODK).map((_, l) => {
   const im = new THREE.InstancedMesh(geo, o?.mats?.[l] ?? mat, pool ? Math.ceil(M.length * 1.25) + 4 : M.length); /* spare room: painting grows a layer */
   im.receiveShadow = true;
   im.castShadow = l < 2; /* forest-studio: the sun shadow box is +-60 m, so far levels never fill it */
   par.add(im);
   return im;
  });
 const L = { ms, M, par, geo, mat, thin, G: [geo], key, ...o };
 ms[0].userData.lod = L;
 if (!old || !ms.every(m => m.userData.g)) ms.forEach((m, l) => l && l < 3 && ((m.userData.g = 1), (m.geometry = L.G[l] ??= (L.lod ?? lodGeo)(geo, LODK[l], thin)))); /* simplified geometry from the start: a level's first fill then changes no render object */
 lodRec(L, null);
 lodKey = ''; // re-bucket from the view on the next frame: a new build otherwise stays all level 0 until the camera moves
}
let lodAt = 0,
 lodSh = false,
 lodFC = null,
 lodP = null,
 lodKey = '',
 lodQ = new THREE.Vector3(),
 lodF = null,
 tcl = null; // trace culling state (render mode, camera frame only), see traceCull
const lodS = new THREE.Sphere(),
 lodCp = new THREE.Vector3(),
 lodIM = new THREE.Matrix4(),
 lodFr = new THREE.Frustum(),
 lodW = new THREE.PerspectiveCamera();
// forest-studio, tracer culling: the trace gets every tree at level 0 (and bounds its BVH, storage buffers and setScene time by the whole forest). Per instance: inside the camera frustum widened 25 %,
// within 30 m, or casting its shadow (sun-extruded, <= 100 m) into that frustum -> level 0, as before; otherwise a LOD2 proxy (sky occlusion and bounce stay roughly right); past ~1.8x the fog
// visibility and not a caster -> dropped. Off for animation (the camera moves between frames: the scene is built once) and with fs.noCull
const tcFr = new THREE.Frustum(),
 tcW = new THREE.PerspectiveCamera(),
 tcP = new THREE.Vector3(),
 tcS = new THREE.Sphere();
const cullKey = () => {
 const s = S.sun,
  p = pcam.position,
  q = pcam.quaternion;
 return [p.x, p.y, p.z, q.x * 100, q.y * 100, q.z * 100, pcam.fov, pcam.aspect, s.elev, s.azim, S.fog.on ? S.fog.density * 1e3 : 0, S.render.lod].map(v => Math.round(v * 20)).join();
};
let ckey = '';
function traceCullSetup(cam, cp) {
 if (mode !== 'render' || cam !== pcam || arBusy || window.fs?.noCull) return (ckey = ''), null;
 ckey = cullKey();
 tcW.copy(cam);
 tcW.fov = Math.min(150, cam.fov * 1.25);
 tcW.far = traceFar();
 tcW.updateProjectionMatrix();
 tcW.updateMatrixWorld();
 tcFr.setFromProjectionMatrix(new THREE.Matrix4().multiplyMatrices(tcW.projectionMatrix, tcW.matrixWorldInverse));
 const dr = sun.userData.dir,
  h = Math.hypot(dr.x, dr.z) || 1,
  vis = (S.fog.on ? fogVis2m(S.fog.density) : AIR) * 1.8;
 return { sx: -dr.x / h, sz: -dr.z / h, tn: Math.max(0.05, dr.y / h), vis2: vis * vis, sun: sun.visible };
}
// world position p, squared camera distance d, geometry bounds bs, instance scale sc: 0 level 0, 2 proxy, -1 drop
function traceCull(p, d, bs, sc) {
 if (d < 900) return 0;
 const r = bs.radius * sc,
  t = tcl;
 tcS.center.copy(p);
 tcS.radius = r;
 if (tcFr.intersectsSphere(tcS)) return 0;
 if (t.sun && shadowIn(tcFr, tcS, p, bs, sc, 100)) return 0;
 return d > t.vis2 ? -1 : 2;
}
// the sun-extruded shadow of an instance at p (bounds bs, scale sc) reaches frustum Fr: 4 spheres (scratch s) along -sun up to mx m. traceCull and applyLOD's culling
function shadowIn(Fr, s, p, bs, sc, mx) {
 const dr = sun.userData.dir;
 if (!dr) return false; /* before the first aimSun */
 const h = Math.hypot(dr.x, dr.z) || 1,
  len = Math.min(mx, ((bs.center.y + bs.radius) * sc) / Math.max(0.05, dr.y / h));
 s.radius = bs.radius * sc * 0.7;
 for (let k = 1; k <= 4; k++) {
  s.center.set(p.x - (dr.x / h) * (len * k) / 4, p.y, p.z - (dr.z / h) * (len * k) / 4);
  if (Fr.intersectsSphere(s)) return true;
 }
 return false;
}
// editor raster view: instances off screen (a widened frustum, so turning doesn't show pop-in before the next re-bucket) and > 25 m away (near ones still cast shadows into view) are skipped. Never in the trace, the top view or split view
function applyLOD(cam) {
 const cp = cam.getWorldPosition(new THREE.Vector3());
 lodFC = cam.isPerspectiveCamera ? Math.max(1, 0.3443 / Math.tan((cam.fov * Math.PI) / 360)) : null; // 1 = a 35 mm lens (37.8° vertical); long lenses keep detail further, wide ones no less than 35 mm
 lodP = cp.clone();
 cam.getWorldDirection(lodQ);
 lodF =
  cam.isPerspectiveCamera && mode === 'edit' && !live() && !multi() && cam === active
   ? (lodW.copy(cam),
     (lodW.fov = Math.min(150, cam.fov * 1.35 + 12)),
     (lodW.aspect = cam.aspect * 1.15),
     lodW.updateProjectionMatrix(),
     lodW.updateMatrixWorld(),
     lodFr.setFromProjectionMatrix(new THREE.Matrix4().multiplyMatrices(lodW.projectionMatrix, lodW.matrixWorldInverse)))
   : null;
 tcl = traceCullSetup(cam, cp);
 lodSh = false;
 scene.traverse(o => (o.userData.lod && lodRec(o.userData.lod, cp), o.userData.bv && ((lodSh = true), o.userData.bv())));
 if (lodSh) shadowDirty(); /* perf-live: only when a shadow-casting level was rewritten (or birds re-bucketed): a re-bucket that left the casters as they were drew the full 4096 map again */
 warmBVH();
}
macroForest.init(scene, renderer); // macro forest impostors (src/macro/forest.js), updated each frame next to lodTick
// editor: re-bucket from the viewing camera (top view uses the render camera) when it moved or turned, at most every 200 ms
/* the camera far detail follows: a Live pane's (what Live shows), else the active view's (the top view uses the render camera) */
const viewCam = () => PR.find(q => q.sh === 'live' && q.cam !== tcam)?.cam ?? (active === tcam ? pcam : active);
function lodTick(t) {
 if (t - lodAt < 200) return;
 const c = viewCam(),
  p = c.getWorldPosition(lodV);
 /* fov / aspect: a zoom or pane resize changes the LOD distances (lodFC) and the culling frustum */
 const k = active.id + '' + multi() + mode + live() + lq + '|' + Math.round((c.fov ?? 0) * 10) + '|' + (c.aspect ?? 1).toFixed(3);
 /* turn threshold: half the widened frustum's margin (applyLOD: fov * 1.35 + 12), so a long lens re-buckets before off-screen trees turn into view */
 const turn = Math.cos(Math.min(0.17, ((c.fov ?? 50) * 0.35 + 12) * Math.PI / 720));
 const still = k === lodKey && lodP && p.distanceTo(lodP) < 2 && c.getWorldDirection(lodS.center).dot(lodQ) > turn;
 if (still && (t - lodAt < 400 || !impWait())) return; /* a still camera re-runs the pass only for impostors baked since, at most every 400 ms (was 200: each pass walks the whole scene) */
 lodKey = k;
 lodAt = t;
 applyLOD(c);
}
const GRAIN = (() => {
 const n = createNoise2D(mul(77)),
  g = new Float32Array(512 * 512);
 for (let j = 0; j < 512; j++)
  for (let i = 0; i < 512; i++) {
   const x = i / 200,
    z = j / 200;
   g[(j << 9) | i] = n(x * 26, z * 26) * 0.0012 + n(x * 48 + 7, z * 48) * 0.0004; /* >= 2 cm features: the patch samples at ~1 cm, 6-14 mm noise aliased into mitred moire lines */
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
export function flightPaths() {
 return objs.children.filter(o => o.userData.kind === 'flight' && o.userData.p.path?.length > 1);
}
const flyingBirds = o => o?.userData.kind === 'birds' && o.userData.p.kind === 'flying';
export const flockRoute = o => flyingBirds(o) && findFlightPath(o.userData.p.route);
function findFlightPath(id) {
 return id ? objs.children.find(f => f.userData.kind === 'flight' && f.userData.p.id === id && f.userData.p.path?.length > 1) : undefined;
}
// people: rigged MakeHuman figures (tools/people/, assets/people/<who>.glb), posed from the pose library (assets/people/poses.json, CC0 MakeHuman
// poses plus a few authored ones). Each (figure, pose, mirror) is baked once into plain meshes shared by every copy; old scenes' scan names map over
export const POSES = Object.fromEntries(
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
export const GROUPS = {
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
const rebuildPeople = () => {
 objs.children.filter(o => ['person', 'group', 'model'].includes(o.userData.kind)).forEach(build);
 objs.children.filter(o => o.userData.kind === 'town').forEach(townFolk);
 objs.children.forEach(mhCrowd);
};
const opaque = m => Object.assign(m, { transparent: false, opacity: 1, depthWrite: true, alphaTest: 0, transmission: 0 });
// a bundled figure's rig, loaded on first use (undefined until then; null if the file has no usable skeleton)
function personRig(who) {
 const k = 'who:' + who;
 if (!RIGS.has(k) && !RLOAD.has(k) && poseLib()) {
  RLOAD.add(k);
  loadGLB(`${AS}people/${who}.glb`)
   .then(g => {
    g.scene.updateMatrixWorld(true);
    const ms = [];
    g.scene.traverse(c => c.isMesh && ms.push(c));
    ms.forEach(c => {
     c.material = clothMat(opaque(c.material), ms);
    });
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
/* crowd tint: the c_* figures keep their coat (mask R) and scarf (mask G) pale and carry the mask in COLOR_0; a copy of the geometry sharing every attribute but a colour attribute of its own multiplies the palette colour in
   (townLife.json people.coats / scarves / value / hueJitter), cached per source geometry and look */
const TGEO = new WeakMap();
const tintCol = (hex, val, hue) => {
 const c = new THREE.Color(hex);
 const hsl = {};
 c.getHSL(hsl);
 return c.setHSL((hsl.h + hue + 1) % 1, hsl.s, Math.min(1, hsl.l * val)).multiplyScalar(1.4);
};
const tintedGeo = (g, T) => {
 const m = g.attributes.color;
 if (!m || !T) return g;
 let c = TGEO.get(g);
 if (!c) TGEO.set(g, (c = new Map()));
 if (!c.has(T.key)) {
  const n = m.count,
   col = new Float32Array(n * 3),
   a = tintCol(T.coat, T.val, T.hue),
   b = tintCol(T.scarf, 1, 0);
  for (let i = 0; i < n; i++) {
   const r = m.getX(i),
    gg = m.getY(i);
   col[i * 3] = (1 + (a.r - 1) * r) * (1 + (b.r - 1) * gg);
   col[i * 3 + 1] = (1 + (a.g - 1) * r) * (1 + (b.g - 1) * gg);
   col[i * 3 + 2] = (1 + (a.b - 1) * r) * (1 + (b.b - 1) * gg);
  }
  const t = new THREE.BufferGeometry();
  for (const k in g.attributes) if (k !== 'color') t.setAttribute(k, g.attributes[k]);
  t.setAttribute('color', new THREE.BufferAttribute(col, 3));
  const sk = new Float32Array(n);
  for (let i = 0; i < n; i++) sk[i] = m.getZ(i);
  t.setAttribute('skin', new THREE.BufferAttribute(sk, 1)); /* mask B = bare skin: roughness and warm wrap in crowdMat */
  t.setIndex(g.index);
  t.groups = g.groups;
  c.set(T.key, t);
 }
 return c.get(T.key);
};
/* crowd material: the figure's atlas material with a skin mask (vertex attribute 'skin'): skin gets people.skin.roughness and a faint warm wrap (a subsurface-like glow that stops shadowed faces going grey/dead); cloth keeps the baked roughness. A node material, lit by the scene lights and AO/GI like every other surface */
const CMAT = new WeakMap();
const crowdMat = m => {
 if (!CMAT.has(m)) {
  const S = TLIFE.people.skin ?? { roughness: 0.5, wrap: [0.05, 0.02, 0.01] },
   n = new THREE.MeshStandardNodeMaterial({ map: m.map, vertexColors: true, side: m.side, roughness: m.roughness, metalness: 0 }),
   sk = tAttr('skin', 'float');
  n.roughnessNode = mix(tFloat(m.roughness), tFloat(S.roughness), sk);
  n.emissiveNode = vec3(...S.wrap).mul(sk);
  const F = TLIFE.people.folds;
  if (F) {
   // cloth shading on the bind pose: vertical pleats round the body (stronger below the belt), a dark belt line and an AO strip under each arm; skin is left alone
   const p = tPos,
    y = p.y,
    ang = tAtan(p.x, p.z),
    pl = tSin(ang.mul(F.count).add(tSin(y.mul(9)).mul(1.2)).add(tSin(ang.mul(5)).mul(0.8))).mul(0.5).add(0.5),
    band = tSm(F.from, F.from + 0.08, y).mul(tFloat(1).sub(tSm(F.to - 0.08, F.to, y))),
    skirt = tFloat(1).sub(tSm(F.belt - 0.02, F.belt + 0.02, y)),
    pleat = tFloat(1).sub(pl.mul(mix(tFloat(F.upper), tFloat(F.skirt), skirt)).mul(band)),
    belt = tFloat(1).sub(tFloat(F.beltDark).mul(tFloat(1).sub(tSm(0, F.beltW, tAbs(y.sub(F.belt)))))),
    arm = tFloat(1).sub(tFloat(F.armDark).mul(tFloat(1).sub(tSm(0, F.armW, tAbs(y.sub(F.arm))))).mul(tSm(F.armX, F.armX + 0.05, tAbs(p.x)))),
    k = mix(tFloat(1), pleat.mul(belt).mul(arm), tFloat(1).sub(sk));
   n.aoNode = k; // ambient occlusion input: colorNode on this skinned atlas material turned the coat black, so the pleats go through AO and the belt/arm strips ride along
  }
  CMAT.set(m, n);
 }
 return CMAT.get(m);
};
const pickW = (list, r) => {
 let a = r * list.reduce((s, e) => s + e[1], 0);
 for (const e of list) if ((a -= e[1]) <= 0) return e[0];
 return list[list.length - 1][0];
};
const meshGroup = (list, tone = 0, s = 1, tint = null) => {
 if (!list) return null;
 const g = new THREE.Group();
 for (const { geometry, material } of list) {
  const tg = tintedGeo(geometry, tint),
   m = new THREE.Mesh(tg, tg.attributes.skin ? crowdMat(toneMat(material, tone)) : toneMat(material, tone));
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
 v.y = Ht(v.x, v.z) - 0.06 * s; // soles sit a little in the snow so the boots meet it instead of floating on it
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
// a town layer's passers-by (town.life.people, lib/oldTownCars.js): the person layers' baked figures (shared geometry, no new downloads), sunk like addPerson; rebuilt when a rig loads
function townFolk(o) {
 if (o.userData.folk) o.remove(o.userData.folk);
 const g = (o.userData.folk = new THREE.Group());
 for (const f of o.userData.town?.life?.people ?? []) {
  const m = meshGroup(personMeshes(f.who, f.pose, false), f.tone);
  if (!m) continue;
  m.position.set(f.x, Ht(f.x + o.position.x, f.z + o.position.z) - o.position.y - 0.06, f.z);
  m.rotation.y = f.rot;
  g.add(m);
 }
 o.add(g);
}
/* the street crowd as real MakeHuman figures (tools/people/build.py variants c_*, baked to 4000 triangles, CC0 MakeHuman base + CC0/CC-BY clothes, see CREDITS.md): the sinks keep the placement as records on the
   procedural crowd meshes (userData.people); once every crowd rig is loaded each tier's merged mesh is swapped for a group of shared baked poses (stand / walk / talk), same crowdTier, so setCrowd still thins it at night */
const CROWD = ['c_man', 'c_woman', 'c_man2', 'c_woman2', 'c_man3', 'c_woman3', 'c_man4', 'c_woman4', 'c_man5', 'c_woman5', 'c_man6', 'c_woman6']; /* man6 / woman6 wear the short jacket, the rest the long coat */
const LODS = ['', '_l1', '_l2']; /* 4000 / 1200 / 300 triangles per figure; switch distances (m) in townLife.json people.lod */
const hsh = (x, z, k) => {
 let h = Math.imul(Math.round(x * 37) ^ Math.imul(Math.round(z * 91), 668265263) ^ Math.imul(k + 1, 374761393), 2246822519);
 h ^= h >>> 13;
 h = Math.imul(h, 3266489917);
 return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
};
function lookOf(q, k) {
 const P = TLIFE.people,
  coat = pickW(P.coats, hsh(q.x, q.z, k + 31)),
  scarf0 = pickW(P.scarves, hsh(q.x, q.z, k + 41)),
  val = P.value[0] + (P.value[1] - P.value[0]) * (Math.floor(hsh(q.x, q.z, k + 51) * 6) / 5),
  hue = (Math.floor(hsh(q.x, q.z, k + 61) * 3) - 1) * P.hueJitter,
  scarf = hsh(q.x, q.z, k + 71) < (P.scarfNone ?? 0) ? coat : scarf0;
 return { coat, scarf, val, hue, key: coat + scarf + val.toFixed(2) + hue.toFixed(3) };
}
let SHADOW;
/* soft dark disk under a figure (radial falloff), parented to the LOD so it follows the figure; not a level, so it stays at every distance */
function shadowBlob(r, a) {
 if (!SHADOW) {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const x = c.getContext('2d'),
   gr = x.createRadialGradient(32, 32, 0, 32, 32, 32);
  gr.addColorStop(0, 'rgba(0,0,0,1)');
  gr.addColorStop(0.55, 'rgba(0,0,0,.55)');
  gr.addColorStop(1, 'rgba(0,0,0,0)');
  x.fillStyle = gr;
  x.fillRect(0, 0, 64, 64);
  const t = new THREE.CanvasTexture(c);
  SHADOW = { geo: new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), mat: new THREE.MeshBasicMaterial({ map: t, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, fog: true }) };
 }
 const m = new THREE.Mesh(SHADOW.geo, SHADOW.mat.clone());
 m.material.opacity = a;
 m.scale.set(r * 2, 1, r * 2);
 m.position.y = 0.05;
 m.renderOrder = 1;
 return m;
}
function mhFigs(q) {
 const who = k => CROWD[Math.floor(hsh(q.x, q.z, k) * CROWD.length)];
 const c = Math.cos(q.rot),
  n = Math.sin(q.rot);
 const at0 = (lx, lz, yl, k, pose, mirror = hsh(q.x, q.z, k + 9) < 0.5) => ({ who: who(k), pose, mirror, x: q.x + lx * c + lz * n, z: q.z - lx * n + lz * c, y: q.y, rot: q.rot + yl, s: 0.97 + hsh(q.x, q.z, k + 17) * 0.06, tint: lookOf(q, k) });
 const stance = (k, p) => (p === 'stand' && TLIFE.people.stances ? pickW(TLIFE.people.stances, hsh(q.x, q.z, k + 81)) : p);
 const at = (lx, lz, yl, k, pose, mirror) => at0(lx, lz, yl, k, stance(k, pose), mirror);
 if (q.type === 'person-pair') return [at(-0.45, 0, Math.PI / 2 + 0.12, 1, 'talk'), at(0.45, 0, -Math.PI / 2 - 0.1, 2, 'stand')];
 if (q.type === 'person-trio') {
  const a0 = hsh(q.x, q.z, 5) * 6.2832;
  return [0, 1, 2].map(i => {
   const a = a0 + (i * 6.2832) / 3;
   return at(Math.sin(a) * 0.55, Math.cos(a) * 0.55, Math.atan2(-Math.sin(a), -Math.cos(a)), 3 + i, i ? 'stand' : 'talk');
  });
 }
 return [at(0, 0, 0, 1, q.type === 'person-walk' ? (TLIFE.people.walks ? pickW(TLIFE.people.walks, hsh(q.x, q.z, 91)) : 'walk') : 'stand')];
}
/* boot prints behind the crowd's walkers (the always-visible night tier 0), appended to the town's trails: townLife.json trails.crowd = prints per walker, step (m), side offset (m) */
function crowdPrints(o, tr) {
 const C = TLIFE.trails.crowd;
 if (!tr || !C) return tr;
 const p = [...(tr.p ?? [])];
 const era = o.userData.town?.era === 'old' ? 1 : 2;
 o.traverse(m => {
  if (m.userData.crowdTier !== 0) return;
  for (const q of m.userData.people ?? [])
   if (q.type === 'person-walk')
    for (let k = 1; k <= C.n; k++) {
     const d = C.start + k * C.step,
      sd = k % 2 ? 1 : -1;
     p.push([q.x - Math.sin(q.rot) * d + Math.cos(q.rot) * sd * C.side, q.z - Math.cos(q.rot) * d - Math.sin(q.rot) * sd * C.side, q.rot, sd, C.len, C.wid, era, 1e6 + Math.round(q.x * 7 + q.z * 13)]);
    }
 });
 return { ...tr, n: p.length, p };
}
/* no rigged person within townLife.json people.camClear metres (plan view) of any preset camera: a figure standing in the lens clips the near plane */
const PCAMS = Object.values(SCENES).map(v => v.cam).filter(c => Array.isArray(c) && c.length > 2);
const nearPresetCam = (par, x, z) => {
 const w = par.localToWorld(new THREE.Vector3(x, 0, z)),
  r2 = TLIFE.people.camClear ** 2;
 return PCAMS.some(c => (c[0] - w.x) ** 2 + (c[2] - w.z) ** 2 < r2);
};
function mhCrowd(o) {
 const list = [];
 o.traverse(m => m.userData.people && m.userData.crowdTier != null && m.parent && list.push(m));
 if (!list.length) return;
 if (!poseLib()) return void POSEP.then(rebuildPeople);
 const all = CROWD.flatMap(w => LODS.map(l => w + l));
 for (const w of all) personRig(w);
 if (all.some(w => !RIGS.get('who:' + w))) return; // each load calls rebuildPeople: the swap happens when the last rig is in
 for (const m of list) {
  const g = new THREE.Group();
  g.position.copy(m.position);
  g.userData.crowdTier = m.userData.crowdTier;
  for (const q of m.userData.people)
   for (const f of mhFigs(q)) {
    if (nearPresetCam(m.parent, m.position.x + f.x, m.position.z + f.z)) continue;
    const lod = new THREE.LOD();
    LODS.forEach((l, i) => lod.addLevel(meshGroup(personMeshes(f.who + l, f.pose, f.mirror), 0, 1, f.tint), i ? TLIFE.people.lod[i - 1] : 0, TLIFE.people.lod[2] ?? 0.1));
    const sh = TLIFE.people.shadow;
    if (sh) lod.add(shadowBlob(sh[0], sh[1]));
    crowdLods.push(lod);
    lod.autoUpdate = false;
    lod.position.set(f.x, f.y - 0.03, f.z);
    lod.rotation.y = f.rot;
    lod.scale.setScalar(f.s);
    g.add(lod);
   }
  const par = m.parent;
  par.remove(m);
  m.geometry.dispose();
  par.add(g);
 }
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
export const KIND = {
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
   branches: 1,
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
 building: { name: 'Building', p: { style: 'plasterTown', seed: 1, shape: 'auto', w: 0, d: 0, floors: 0, roof: 'auto', pitch: 0, overhang: -1, party: 0, snow: 0.6 } },
 prop: { name: 'Prop', p: { type: 'fallen log', seed: 1, scale: 1, snow: 0.6 } },
 birds: { name: 'Birds', p: BIRDS_P },
 fence: { name: 'Fence', p: { style: 'wire fence', height: 1.2, spacing: 3, seed: 1, snow: 0.6 } },
 flight: { name: 'Flight path', p: { loop: false, id: '' } },
 trail: { name: 'Footprints', p: { length: 14, stride: 0.75, wander: 0.25, walkers: 1, seed: 1, color: '#c9d0d6', depth: 0.09, drag: 0.5, age: 0.15 } },
 streets: { name: 'Streets', p: { era: 'old', layout: 'cross', seed: 1, snow: 0.7, lamps: true, furniture: true, light: false, houses: false, density: 1 } },
 town: { name: 'Town', p: { seed: 1, era: 'old', radius: 175, cells: 125, wall: true, gates: 4, lanes: 0.4, streetW: 6, coreR: 70 } },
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
// snowN slopes box-filtered to 1024² (1.2 cm, 12 m tile, its ripples without the aliasing grains) for baking into footprint patch normals: [-du, -dv] tilt per texel
// once the ground bake (24 m tile, 4096²) exists the patches take their relief from it too, so the footprint patches, which cover the terrain, do not repeat every 12 m
let SNL,
 SPAN = 12,
 SNM = 1024,
 SNB = 10;
const snowSlope = () =>
 (SNL ??= (() => {
  const src = groundN?.image ?? snowN.image,
   N = src.width,
   M = N >> 1,
   d = src.getContext('2d').getImageData(0, 0, N, N).data,
   o = new Float32Array(M * M * 2);
  SPAN = groundN ? GT_TILE : 12;
  SNM = M;
  SNB = Math.log2(M);
  for (let j = 0; j < N; j++)
   for (let i = 0; i < N; i++) {
    const q = (j * N + i) * 4,
     b = Math.max(0.05, d[q + 2] / 127.5 - 1),
     k = ((j >> 1) * M + (i >> 1)) * 2;
    o[k] += (d[q] / 127.5 - 1) / b / 4;
    o[k + 1] += (d[q + 1] / 127.5 - 1) / b / 4;
   }
  return o;
 })());
// a layer's bark / leaf material survives its rebuilds while its settings are unchanged (the meshes taken back by lodInst keep it, and the renderer keeps its compiled state)
const layerMat = (o, name, Cls, opts) => {
 const k = Object.entries(opts)
   .map(([n, v]) => n + (v?.isTexture ? v.uuid : v?.isVector2 ? v.x + ',' + v.y : v?.isColor ? v.getHex() : v && typeof v === 'object' ? JSON.stringify(v) : v))
   .join(),
  c = (o.userData.mc ??= {});
 return (c[name]?.k === k ? c[name] : (c[name] = { k, m: new Cls(opts) })).m;
};
/* a card material's far twin: hashed alpha at .02. Made while cardMats(true) holds the cards (m.userData.at set, alphaTest 0), it stays at 0 for the tracer and keeps its own .02 for cardMats(false), not the inherited .5 */
function farTwin(m) {
 const c = m.clone();
 delete c.userData.at;
 delete c.userData.far;
 c.alphaHash = true;
 if (m.userData.at == null) c.alphaTest = 0.02;
 else c.userData.at = 0.02;
 return c;
}
const builders = {
 // a town: the old-town graph (src/graph/graphs/town-old.json) sampled on the rendered ground and water, drawn by the city sink; layer-local x/z, no rotation or scale
 town(o, p) {
  o.rotation.set(0, 0, 0);
  o.scale.setScalar(1);
  o.updateMatrixWorld(true);
  const at = [o.position.x, o.position.z],
   gy = o.position.y;
  const t = runTown(p, { H: Ht, wet, at });
  o.userData.town = t;
  applyTown(o, t, { ground: (x, z) => Ht(x + at[0], z + at[1]) - gy, groundY: gy, depth: (x, z) => snDepth(x + at[0], z + at[1], LOOK_BL.wallBase.depthSn) });
  /* modern / mixed: the street layer (kerbs, lamps, furniture) follows the town's era and road graph, built on a stand-in host and kept in one child group */
  if (o.userData.tsGroup) (o.remove(o.userData.tsGroup), freeGroup(o.userData.tsGroup), (o.userData.tsGroup = null));
  o.userData.relight = null;
  if (t.era && t.era !== 'old' && t.list?.length) {
   const host = new THREE.Group();
   host.position.copy(o.position);
   host.updateMatrixWorld(true);
   try {
    builders.streets(host, { ...KIND.streets.p, era: t.era, coreX: 0, coreZ: 0, coreR: p.coreR ?? Math.round(p.radius * 0.4), seed: p.seed, snow: 0.6, light: p.light === 'on', list: t.list, footprints: (t.specs ?? []).map(sp => sp.footprint) });
    const ts = new THREE.Group();
    host.children.slice().forEach(c => ts.add(c));
    o.add(ts);
    o.userData.tsGroup = ts;
    o.userData.relight = host.userData.relight;
    o.userData.lampMats = host.userData.lampMats ?? [];
   } catch (e) {
    console.warn('town streets', e);
   }
  }
  townLit(o);
  setCrowd(o, S.sun.elev);
  townFolk(o);
  mhCrowd(o);
  applyPrints(o, crowdPrints(o, t.trails), (x, z) => Ht(x + at[0], z + at[1]) - gy); /* seeded boot prints in the snow (lib/townTrails.js) */
 },
 trees(o, p) {
  if (p.sk?.g) return (tdBuild(o, p, { layerMat, barkTex, twigTex, TEX }), wells(o)); // a drawn tree: grown by the tree graph (ui/treeDraw.js)
  const hw = (REAL[p.preset] ?? 12) * p.scale,
   hq = hw < 3 ? 10 : 2,
   hh = Math.abs(p.scale - 1) > 0.15 && p.scale > 0 ? Math.max(0.2, Math.round(hw * hq) / hq) : 0;
  const r = mul(p.seed * 999 + 7),
   N = p.pts?.length ?? p.count,
   V = p.sk ? 1 : Math.min(Math.max(N, 1 + (p.pts?.reduce((m, t) => Math.max(m, t[6] < 100 ? t[6] : -1), -1) ?? -1)), (sceneTrees() > 2500 ? 8 : /^Pine/.test(p.preset) ? 12 : 16)), /* forest-studio: a forest of thousands needs fewer distinct shapes: each is ~15 s to grow and ~25 MB with its LOD sets */
   bc =
    TEX.bark.map || scanBark(p.preset.split(' ')[0])
     ? null
     : new THREE.Color(
        p.bark === KIND.trees.p.bark && /^(Aspen|Birch|Beech|Hornbeam)/.test(p.preset) ? (/^(As|Bi)/.test(p.preset) ? '#d9d5cc' : '#8c8a84') : p.bark
       );
  // dead snags, recorded in pts as shape 100+n: 0/1 bare snapped top, 2 weathered grey trunk with broken stubs (conifer: jagged snap), 3 dead and unbroken, leaning 15-35 deg into a neighbour's crown (N > 14)
  const SGK = !p.sk && /^(Ash|Oak|Aspen|Alder|Beech|Hornbeam|Birch|Pine) /.test(p.preset),
   SG0 = Math.max(N > 4 ? 1 + (N > 14) : 0, ...(p.pts ?? []).map(t => (t[6] >= 100 && t[6] < 200 ? t[6] - 99 : 0))),
   NSG0 = SGK ? SG0 : 0,
   /* NSG0: the old snag count, kept so juvenile seeds (and old saves) don't shift */ NSG = SGK ? Math.max(N > 4 ? 1 + (N > 14) + 2 * (N > 10) : 0, SG0) : 0,
   NJ = !p.sk && isBroadleaf(p.preset) && hw > 4.5 && (N > 4 || p.pts?.some(t => t[6] >= 200)) ? 3 : 0,
   HJ = [1.9, 2.9, 3.9].map((x, n) => Math.round(Math.min(x, hw * [0.3, 0.42, 0.55][n]) * 10) / 10), // NJ juveniles grown at their own height (true young form, not a shrunk adult): a multi-stem bush and two saplings
   EC = N > 4 && V > 1 && NJ,
   /* every layer is grown from its species group (see graph/lib/treeGroups.js); dead snags stay legacy */
   /* the macro forest's growth forms (gen/treeForms.json): the stand variants 0-2 of its generated spruce layers grow with the stand's crown base, 3 open grown, 4 young (own height), the same group, only gp and height differ */
   FRM = p.gen && /^Pine/.test(p.preset) && !p.sk ? [...TREE_FORMS.stand.variants.map(variant => ({ ...TREE_FORMS.stand, variant, gp: { ...TREE_FORMS.stand.gp, silhouette: { ...TREE_FORMS.stand.gp.silhouette, ...TREE_FORMS.stand.byVariant?.[variant]?.silhouette } } })), TREE_FORMS.open, TREE_FORMS.young] : [],
   fv = i => (i < V ? FRM.find(f => f.variant === i) : undefined),
   formP = f => ({ ...p, gp: Object.fromEntries([...new Set([...Object.keys(p.gp ?? {}), ...Object.keys(f.gp)])].map(k => [k, { ...p.gp?.[k], ...f.gp[k] }])) }),
   gv = (i, ...a) => {
    const f = fv(i),
     q = f ? formP(f) : p,
     h = f?.height || a[5];
    return (a[2] >= 0 && kindOf(q) && (PROBE ? (PROBE.push(treeNeed(q, a[1], h, a[4])), PSTUB) : groupShape(q, a[1], h, a[4], { needleTex, frostTex, twigTex }))) || treeGeo(...a);
   },
   G = [...Array(V + NSG + NJ)].map((_, i) =>
    gv(
     i,
     p.preset,
     p.seed + (i >= V + NSG ? i - NSG + NSG0 : i >= V + 2 ? i + 40 : i) * 17,
     i < V ? p.twigs : i < V + NSG ? -Math.max(p.twigs, 0.01) : p.twigs,
     p.snow,
     bc,
     p.sk ? p.sk.H : i < V + NSG ? hh : HJ[i - V - NSG],
     i >= V + 2 && i < V + NSG ? i - V + 1 : EC && i < V ? 1 + ((i + 1) % 2) : 0,
     p.sk,
     p.branches ?? 1
    )
   ),
   /* EC: odd variants grow as stand-edge trees, even ones as interior trees */ M = G.map(() => []),
   TIX = G.map(() => []) /* instance j of shape s belongs to tree TIX[s][j]: the focus isolate hides the others */,
   HN = G.map(
    (g, i) =>
     p.sk ? 1 : (i >= V + NSG ? HJ[i - V - NSG] / p.scale : fv(i)?.height || hh ? (fv(i)?.height || hh) / p.scale : (REAL[p.preset] ?? 12)) /
     (i < V || i >= V + NSG ? (g.b.boundingBox ?? (g.b.computeBoundingBox(), g.b.boundingBox)).max.y : hh || (REAL[p.preset] ?? 12))
   );
  if (PROBE || !N) return;
  windG(G, bc, p.snow ?? 0.5); // nature details: wind plastering
  const bt = scanBark(p.preset.split(' ')[0], S.world.on && isConifer(p.preset)) || barkTex(p.preset.split(' ')[0]),
   bark = layerMat(o, 'bark', THREE.MeshStandardMaterial, {
    userData: { layer: 1 },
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
    layerMat(o, 'leaf', THREE.MeshPhysicalMaterial, {
     userData: { leaf: isConifer(p.preset), layer: 1 },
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
   W.push([wx, wz, sc * Math.max(bb.max.x, -bb.min.x, bb.max.z, -bb.min.z), sc * bb.max.y, sc * j[1]]); /* [4]: world m per tree metre (Shape mode) */
   T.push(
    [v.x, v.z, k, ro, la, lt]
     .map((x, n) => +x.toFixed(n < 2 ? 3 : 5))
     .concat(
      s < V ? s : s < V + NSG ? 100 + s - V : 200 + s - V - NSG,
      j.map(x => +x.toFixed(4))
     )
   );
   /* on the 10 km map a stand grows on slopes: the foot goes into the snow by the slope, as the macro forest's (forestCore.js), so its downhill edge does not hang in the air */
   if (S.world.on) v.y -= sc * (0.3 + 0.65 * Math.min(1.3, Math.hypot(Ht(wx + 1.5, wz) - Ht(wx - 1.5, wz), Ht(wx, wz + 1.5) - Ht(wx, wz - 1.5)) / 3));
   q.setFromAxisAngle(Y, ro).premultiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(Math.cos(la), 0, Math.sin(la)), lt));
   M[s].push(new THREE.Matrix4().compose(v, q, new THREE.Vector3(sc * j[0], sc * j[1], sc * j[2])));
   TIX[s].push(i);
  }
  /* a template-only species borrows its "twig" texture (graph/lib/species.js) */
  const tsp = (w => (TWIG[w] || !TREE_SP[speciesOf(p.preset)]?.heights ? w : TREE_SP[speciesOf(p.preset)].twig))(p.preset.split(' ')[0]),
   tsn = (p.snow ?? 0.5) > 0.05,
   tw = twigTex(tsp, tsn),
   twP = tsn ? twigTex(tsp, false) : tw,
   far = m => m && (m.userData.far ??= farTwin(m)),
   twF = far(twP),
   twS = far(tw); // far twig cards: plain (rimless) texture, hashed alpha: the mip-averaged ~5% twig coverage stays a grey haze instead of failing alphaTest .5 and vanishing
  swayBuilt = S.wind.sway > 0; // wind sway (off by default): bake the pivots once per tree shape and give the wood and card materials the sway node
  if (swayBuilt) {
   applySwayWind();
   G.forEach(bakeTreeWind);
  }
  const gTw = g => !leaf && g.grp && !isConifer(p.preset) && g.l?.attributes.position.count;
  /* what the live preview (treePreview) needs to redraw one shape at every tree without this builder */
  o.userData.TM = V && G[0]?.grp && { M, Y: G.map(g => g.b.boundingBox?.max.y || 1), S: T.map(t => t[6]), V, hh, bc, mats: { b: bark, l: leaf || (gTw(G[0]) ? twP : null), t: twP, co: CONEM, s: (TSNOW ??= snowMat.clone()) } };
  G.forEach((g, i) =>
   [
    [S.world.on && isConifer(p.preset) ? slimFoot(g.b) : g.b, bark],
    /* a group broadleaf's shoot cards (g.l, twig texture) are its twig cards: drawn as twigs when the layer has no leaves */ ...(g.t ? [[g.t, twP]] : gTw(g) ? [[g.l, twP]] : []),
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
    ...(g.co ? [[g.co, (CONEM ??= new THREE.MeshStandardMaterial({ map: coneTex(), normalMap: coneTex().userData.nor, roughness: 0.85 }))]] : []),
    ...(g.s ? [[S.world.on ? noFoot(g.s) : g.s, (TSNOW ??= snowMat.clone())]] : []),
    ...(leaf ? [[g.l, leaf]] : [])
   ].forEach(([geo, mat, L = M[i]]) => {
    // editor-only LOD (the path tracer always gets the full trees): cards thinned and tubes/snow simplified past ~70 m at 50 mm
    if (!L.length || !geo.attributes.position.count) return;
    const a = mat === bark || mat === leaf || mat === tw || mat === twP ? 0.3 : 0.12,
     C = L.map(() => {
      const v = 1 - a / 2 + a * rc(),
       h = a > 0.2 ? (rc() - 0.5) * 0.08 : 0;
      return new THREE.Color(v * (1 + h), v, v * (1 - h));
     }); // per-tree tint on every part (snow only faintly)
    /* on the 10 km map the scene's own pines take the macro forest's tones, or they stand out of it */
    if (S.world.on && isConifer(p.preset) && (mat === bark || (mat === leaf && mat))) C.forEach(c => c.multiply(mat === bark ? PINE_BARK : LIFT));
    lodInst(o, geo, mat, L, false, {
     k: 2,
     C,
     ti: TIX[i],
     lod: mat === bark ? woodLOD : (mat.userData.at ?? mat.alphaTest) ? cardLOD : /* userData.at: the cut cardMats(true) holds while tracing */ mat === TSNOW ? (g, k) => g.userData.lo?.[k < 0.1 ? 1 : 0] ?? g : null,
     /* limb snow never meshopt-simplified (it flattened into ribbons floating off the woodLOD limbs): spruce pillows bring their own coarser LOD sets */ vox: {
      get: impostor(
       [
        [g.b, bark],
        [g.t || (gTw(g) && g.l), twP],
        [g.l, leaf],
        [g.s, TSNOW],
        [g.d, DLM],
        [g.co, CONEM]
       ].filter(([a, m]) => m && a?.attributes.position.count)
      ).get,
      d: mat === bark,
      form: fv(i)?.form ?? 0,
      v: FRM.length && i < V ? i : undefined
     },
     ...((mat === tw || mat === twP || (mat === leaf && G[0].grp && !leaf.userData.leaf)) && { tb: mat }),
     /* group broadleaf shoot cards are the twig cards: same far hashed-alpha twin, or they fail alphaTest .5 on the mips and the crowns go bare */ ...(mat === leaf && G[0].grp && !leaf.userData.leaf && { mats: [leaf, far(leaf), far(leaf)] }),
     ...(mat === tw && { mats: [tw, twS, twS] }),
     ...(mat === twP && mat !== tw && { mats: [twP, twF, twF] })
    }); // far levels keep each set's own texture (snowy or plain), hashed alpha
   })
  );
  [bark, leaf, tw, twP, DLM, CONEM, TSNOW].forEach(m => applySway(m, swayBuilt));
  if (N > 4 && p.scale > 0.45) {
   // deadwood: a few fallen logs, ~5% stumps and branch litter among the stand (the placeable props), half sunk in the snow
   const DW = {},
    rd = mul(p.seed * 53 + 11),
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
     const mx = new THREE.Matrix4().compose(ps, q.setFromAxisAngle(Y, ry), new THREE.Vector3(sc, sc, sc));
     for (const k in G.g) {
      /* forest-studio: one InstancedMesh + shared material per prop part (was a Mesh and a material per item: ~0.35 per tree, thousands in a forest) */
      const e = (DW[key + k] ??= { g: G.g[k], m: (DWM[key + k] ??= new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9, ...(PM[k] ?? PM.snow)(G) })), L: [] });
      e.L.push(mx);
     }
    };
   for (let q = Math.round(N / 14 + rd() * 1.2); q-- > 0;) put('fallen log', 1.5, 6);
   for (let q = Math.round(N * 0.05 + rd() * 0.7); q-- > 0;) put('tree stump', 2, 7);
   for (let q = Math.round(N / 6 + (rd() * N) / 6); q-- > 0;) put('broken branch', 0.6, 4);
   for (const k in DW) {
    const { g, m, L } = DW[k],
     im = Object.assign(new THREE.InstancedMesh(g, m, L.length), { castShadow: true, receiveShadow: true });
    L.forEach((x, i) => im.setMatrixAt(i, x));
    im.computeBoundingSphere();
    o.add(im);
   }
  }
  o.userData.T = T;
  o.userData.W = W;
  o.userData.wp = p;
  wells(o);
 // tree wells, + litter (nature details)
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
  for (const [i, [w, x, z, r = 0, sc = 1]] of (GROUPS[p.variant] ?? []).entries()) {
   if (w !== 'tree') {
    // each member built like a single person, so it gets its own footprints and sinks into them
    const s = new THREE.Group();
    s.userData.sub = 1;
    s.userData.uid = (o.userData.uid ?? 1) * 7 + i;
    s.position.set(x, 0, z);
    s.rotation.y = r * D2R;
    s.scale.setScalar(sc * p.scale);
    o.add(s);
    s.updateMatrixWorld(true);
    builders.person(s, { ...mem(w), tone: p.tone });
    continue;
   }
   const t = new THREE.Group();
   t.userData.sub = 1;
   t.position.set(x, 0, z);
   o.add(t);
   t.updateMatrixWorld(true);
   builders.trees(t, { ...KIND.trees.p, preset: 'Ash Large', count: 1, scale: 0.5 * sc, seed: (3 + x * 7) | 0 });
  }
 },
 model(o, p) {
  const src = MODELS.get(p.asset);
  if (!src) {
   needModel(p.asset);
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
  // rock snow (caps, contact drift) on the ground snow's own terms: world-aligned uv and tint (tCol) like the terrain, normals bent to the terrain's within 5 cm of it, so the drift runs out without a seam
  const snowFit = (m, o) => {
   o.updateWorldMatrix(true, false);
   m.updateMatrix();
   const g = m.geometry,
    P = g.attributes.position,
    N = g.attributes.normal,
    M = o.matrixWorld.clone().multiply(m.matrix),
    q = o.getWorldQuaternion(new THREE.Quaternion()).invert(),
    v = new THREE.Vector3(),
    w = new THREE.Vector3(),
    U = new Float32Array(P.count * 2),
    C = new Float32Array(P.count * 3);
   for (let i = 0; i < P.count; i++) {
    v.fromBufferAttribute(P, i).applyMatrix4(M);
    const h = Ht(v.x, v.z),
     t = sstep(0, 0.05, v.y - h);
    w.set(Ht(v.x - 1.5, v.z) - Ht(v.x + 1.5, v.z), 3, Ht(v.x, v.z - 1.5) - Ht(v.x, v.z + 1.5)).normalize().applyQuaternion(q);
    N.setXYZ(i, ...w.multiplyScalar(1 - t).addScaledVector(new THREE.Vector3().fromBufferAttribute(N, i), t).normalize().toArray());
    U.set([0.5 + v.x / 900, 0.5 - v.z / 900], i * 2);
    C.set(tCol(v.x, v.z, h), i * 3);
   }
   g.setAttribute('uv', new THREE.BufferAttribute(U, 2));
   g.setAttribute('color', new THREE.BufferAttribute(C, 3));
  };
  const key = p.type + '|' + p.seed + '|' + p.snow;
  let G = propC.get(key);
  if (!G) {
   G = propMake(p.type, p.seed, p.snow);
   propC.set(key, G);
  }
  const s = o.scale.x,
   R = G.r * p.scale * s;
  let lo = Ht(o.position.x, o.position.z);
  for (let k = 0; k < 8; k++) lo = Math.min(lo, Ht(o.position.x + Math.cos(k * 0.785) * R, o.position.z + Math.sin(k * 0.785) * R));
  /* a jetty stands on the water at its far end (deck ~0.1 m + its own height over the surface), not on the lake bed */
  const wj = p.type === 'jetty' ? waterY(o.position.x + Math.sin(o.rotation.y) * R * 1.6, o.position.z + Math.cos(o.rotation.y) * R * 1.6) : -Infinity,
   on = !!(p.light && G.lt),
   y = (wj > -1e9 ? wj + 0.1 - o.position.y : Math.max(-0.5, lo - o.position.y)) / s;
  for (const k in G.g) {
   const m = propMesh(G, k, on);
   m.scale.setScalar(p.scale);
   m.position.y = y;
   if (k === 'rsnow') snowFit(m, o);
   o.add(m);
  }
  // lit lamp, editor only (hidden for the tracer, which lights from the glowing bulb): warm ~2700 K point light, inverse-square
  if (on)
   o.add(Object.assign(new THREE.PointLight('#ffb070', 1.6, 0, 2), { userData: { lamp: 1 } }))
    .children.at(-1)
    .position.set(G.lt[0] * p.scale, G.lt[1] * p.scale + y, G.lt[2] * p.scale);
 },
 building(o, p) {
  /* a BuildingSpec built on the terrain under the object (plinth absorbs the slope); geometry is local, y = 0 at spec.base. Same snow handling as props (rsnow follows the terrain's snow) */
  const s = o.scale.x,
   c = Math.cos(o.rotation.y),
   n = Math.sin(o.rotation.y),
   ground = { sample: (x, z) => Ht(o.position.x + x * c * s + z * n * s, o.position.z - x * n * s + z * c * s) };
  const key = JSON.stringify([p, Math.round(Ht(o.position.x, o.position.z) * 20), Math.round(o.rotation.y * 100), s, Math.round(o.position.x * 20), Math.round(o.position.z * 20)]);
  let G = o.userData.bc?.key === key ? o.userData.bc.G : null;
  if (!G) {
   const spec = growHouse(p, ground); /* the layer's house group (graph/lib/houseGroups.js) */
   G = Object.assign(buildingMesh(spec, p.snow), { spec });
   o.userData.bc = { key, G };
  }
  const snowFit = (m, o) => {
   o.updateWorldMatrix(true, false);
   m.updateMatrix();
   const g = m.geometry,
    P = g.attributes.position,
    N = g.attributes.normal,
    M = o.matrixWorld.clone().multiply(m.matrix),
    q = o.getWorldQuaternion(new THREE.Quaternion()).invert(),
    v = new THREE.Vector3(),
    w = new THREE.Vector3(),
    U = new Float32Array(P.count * 2),
    C = new Float32Array(P.count * 3);
   for (let i = 0; i < P.count; i++) {
    v.fromBufferAttribute(P, i).applyMatrix4(M);
    const h = Ht(v.x, v.z),
     t = sstep(0, 0.05, v.y - h);
    w.set(Ht(v.x - 1.5, v.z) - Ht(v.x + 1.5, v.z), 3, Ht(v.x, v.z - 1.5) - Ht(v.x, v.z + 1.5)).normalize().applyQuaternion(q);
    N.setXYZ(i, ...w.multiplyScalar(1 - t).addScaledVector(new THREE.Vector3().fromBufferAttribute(N, i), t).normalize().toArray());
    U.set([0.5 + v.x / 900, 0.5 - v.z / 900], i * 2);
    C.set(tCol(v.x, v.z, h), i * 3);
   }
   g.setAttribute('uv', new THREE.BufferAttribute(U, 2));
   g.setAttribute('color', new THREE.BufferAttribute(C, 3));
  };
  const y = (G.spec.base - o.position.y) / s;
  for (const k in G.g) {
   const m = propMesh(G, k, false);
   m.position.y = y;
   if (k === 'rsnow') snowFit(m, o);
   o.add(m);
  }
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
   const f = flockRoute(o);
  blurKey = `${S.cam.shutter}|${S.cam.mbPrev}`;
   buildBirds(o, p, { objs, ground: Ht, route: f && { pts: flightPts(f), loop: f.userData.p.loop }, shutter: S.cam.shutter, preview: S.cam.mbPrev, again: () => o === tool?.ghost ? buildPlaceGhost(o) : build(o), view: () => ({ pos: (mode === 'render' || active === tcam ? pcam : active).getWorldPosition(new THREE.Vector3()), focal: S.cam.focal }) });
   o.userData.birdsT = p.t;
 }, // perched on the trees layers' limb tops, or a flock stepped to p.t (gen/birds.js)
 scatter(o, p) {
  // clumped placement: most points land near the previous clump centre
  const r = mul(p.seed * 77 + 1);
  let cx = 0,
   cz = 0;
  /* pattern: 'ring' = evenly round an ellipse of width x depth (a stone circle), 'line' = evenly along the width (a breakwater); default = clumps */
  const lay = (u, w) => {
   const v = new THREE.Vector3(u, 0, w).applyMatrix4(o.matrixWorld);
   return [v.x, v.z, p.scale];
  };
  const pts = p.pts
   ? p.pts.map(([x, z]) => lay(x, z))
   : p.pattern === 'ring'
   ? [...Array(p.count)].map((_, i) => {
      const a = ((i + (r() - 0.5) * 0.3) / p.count) * 6.283;
      return lay(Math.cos(a) * p.width * 0.5 + (r() - 0.5) * 0.3, Math.sin(a) * p.depth * 0.5 + (r() - 0.5) * 0.3);
     })
   : p.pattern === 'line'
   ? [...Array(p.count)].map((_, i) => lay(((i + 0.5) / p.count - 0.5) * p.width + (r() - 0.5) * 0.4, (r() - 0.5) * p.depth))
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
 // street layer: planned ribbons, junctions, kerbs, snow ruts, banks, lamps and furniture (gen/streets.js); lit lamps = nearest 8 point lights (editor only, the tracer lights from the emissive bulbs)
 streets(o, p) {
  const LAMPC = { warm: '#ffb070', sodium: '#ff8a2c', led: '#e6ecff', cool: '#f4f1e6' };
  const ox = o.position.x,
   oz = o.position.z,
   /* layer-local x/z to world, through the layer's rotation and scale */
   c = Math.cos(o.rotation.y),
   n = Math.sin(o.rotation.y),
   sc = o.scale.x,
   wx = (x, z) => ox + (x * c + z * n) * sc,
   wz = (x, z) => oz + (z * c - x * n) * sc,
   R = buildStreets(p, { Ht: (x, z) => Ht(wx(x, z), wz(x, z)), tCol: (x, z, h) => tCol(wx(x, z), wz(x, z), h) }),
   G = { g: R.g, pv: { seed: p.seed, dust: p.snow * 0.5 } };
  for (const k in R.g) {
   /* rwet: the snow material with the wet ramp as its roughness map on uv1 (replaces the crust map on the trodden carriageway only) */
   const m = k === 'rwet' ? propMesh({ g: { rsnow: R.g.rwet } }, 'rsnow', false) : propMesh(G, k, !!p.light);
   if (k === 'rwet') {
    m.material.roughnessMap = wetRamp();
    Object.assign(m.material, coverLook(KIT_STREET.road.roadSnow.edgeNoise, KIT_STREET.road.roadSnow.grit));
    m.material.customProgramCacheKey = () => `rwetLook:${JSON.stringify([KIT_STREET.road.roadSnow.edgeNoise, KIT_STREET.road.roadSnow.grit])}`;
   }
   /* lamp head emitters: remembered so a town's photocell (townLit) can dim them by day */
   if (p.light && LAMP_EMIT.has(k)) {
    m.material.userData.lampGain = m.material.emissiveIntensity;
    m.material.userData.lampDay = k === 'bulbLant' ? KIT_STREET.streetLight.lanternDay : 0;
    (o.userData.lampMats ??= []).push(m.material);
   }
   m.position.y = -o.position.y;
   o.add(m);
   R.g[k].dispose();
  }
  for (const t in R.crowd)
   for (const k in R.crowd[t]) {
    const m = propMesh({ g: { [k]: R.crowd[t][k] }, pv: G.pv }, k, !!p.light);
    m.position.y = -o.position.y;
    m.userData.crowdTier = +t;
    m.userData.people = R.crowdP[t] ?? []; /* records for the rigged crowd (mhCrowd) */
    o.add(m);
    R.crowd[t][k].dispose();
   }
  setCrowd(o, S.sun.elev);
  mhCrowd(o);
  for (const b of R.buildings)
   for (const k in b.G.g) {
    const m = propMesh(b.G, k, !!p.light);
    m.position.y = b.base - o.position.y;
    o.add(m);
   }
  if (p.snow > 0.2) R.walks.slice(0, 3).forEach((w, i) => builders.trail(o, { ...KIND.trail.p, seed: p.seed * 7 + i, path: w.filter((_, j) => j % 3 === 0), depth: 0.05, age: 0.1 }));
  registerLampHeads(o, R.lamps.filter(l => isLit(l.t)).map(l => ({ x: l.x, z: l.z, y: l.y - o.position.y, gy: l.gy - o.position.y, type: l.t })));
  if (p.light && R.lamps.length) {
   const L = [...Array(Math.min(8, R.lamps.length))].map(() => o.add(Object.assign(new THREE.PointLight('#ffb070', 1.6, 0, 2), { userData: { lamp: 1 } })).children.at(-1));
   o.userData.relight = () => {
    const c = o.worldToLocal(pcam.position.clone());
    R.lamps
     .map(l => [l, (l.x - c.x) ** 2 + (l.z - c.z) ** 2 + (l.y - o.position.y - c.y) ** 2])
     .sort((a, b) => a[1] - b[1])
     .slice(0, L.length)
     .forEach(([l], i) => {
      L[i].position.set(l.x, l.y - o.position.y, l.z);
      /* same colour classes as the bulbs (streets.js lampVar, propmats bulb / bulbNa / bulbLed): cool = the 8 m LED poles */
      L[i].color.set(LAMPC[l.k] ?? LAMPC.warm);
      L[i].intensity = (l.k === 'cool' ? 8 : 1.6) * (l.b ?? 1);
     });
   };
   o.userData.relight();
  } else o.userData.relight = null;
 },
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
      d: p.depth * 1.25 * (0.75 + r() * 0.5) * (1 + wn(i * 0.04 + 50, k + 9) * 0.35),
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
  /* the stamped prints (height offsets, mask, occlusion and normal canvases) depend on the trail and its place, not on the terrain under it: a terrain edit re-drapes the patch and reuses them.
     Kept on the layer (a People group's members are rebuilt each time), only what the current build uses (build() drops the rest) */
  const sl = snowSlope(),
   sk = S.terrain.tex ?? 1,
   tk = JSON.stringify([p, o.matrixWorld.elements, sk]),
   LY = (() => {
    let l = o;
    while (l.userData.sub && l.parent) l = l.parent;
    return l;
   })(),
   SC = (LY.userData.stC ??= new Map()),
   TC = SC.get(tk)?.sl === sl ? SC.get(tk) : null,
   TN = { sl, gen: LY.userData.stG, P: [] };
  SC.set(tk, TN);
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
   const fw = (i, j, S) => sstep(0, 0.5, Math.min(i, S[0] - i, j, S[1] - j) * S[2]),
    id = (i, j) => j * (nx + 1) + i,
    wo = v.set(x0, 0, z0).applyMatrix4(o.matrixWorld).clone();
   const stamp = () => {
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
    const hv = k => { const z = Math.sin((qi + 1) * 12.9898 + k * 78.233 + p.seed * 3.1) * 43758.5453; return z - Math.floor(z); }, /* per-print hash: shape, rotation, depth and crumble differ, no extra r() draws */
     ra = q.a + (hv(3) - 0.5) * 0.3,
     sa = Math.sin(ra),
     ca = Math.cos(ra),
     sc = 0.9 + 0.2 * hv(1),
     cr = 0.8 + 2.2 * hv(4) ** 2,
     nq = P[qi + 2]?.k === q.k ? P[qi + 2] : null,
     hl = q.L / 2,
     e1 = hl + 0.24,
     dn = nq && p.drag > 0 ? nq : null,
     D1 = q.d * (1 - ag * 0.5) * (0.65 + 0.7 * hv(2));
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
       ww = q.L * (0.155 + 0.03 * rr + 0.02 * (hv(5) - 0.5)) * sc - 0.008 * ar,
       e0 = out ? 9 : (Math.abs(rr) ** 2.6 + Math.abs((w - q.sd * 0.006 * ar) / ww) ** 2.6) ** (1 / 2.6);
      if (e0 > 1.7 && dd > 0.15 && !nearCl) continue;
      const e = e0 + (mn(X * 14, Z * 14) * 0.07 + mn(X * 41 + 9, Z * 41) * 0.04 + mn(X * 95 + 3, Z * 95) * 0.025 + mn(X * 60 + 5, Z * 60 + 7) * 0.05 * (cr - 0.8)) * crisp * cr;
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
   /* feather: every print effect (depth, tint, occlusion, grain, lift) fades to neutral over the last 0.5 m of the patch, so its border can never read as an edge */
   const FS = [fx, fz, F];
   for (let j = 0; j <= fz; j++)
    for (let i = 0; i <= fx; i++) {
     const k = fid(i, j),
      w = fw(i, j, FS);
     FH[k] *= w;
     FM[k] *= w;
    }
   // coarse mesh takes the field at its vertices; what it cannot hold (plus snow grain) goes into a normal map
   const off = new Float32Array((nx + 1) * (nz + 1)),
    msk = new Float32Array(off.length);
   for (let j = 0; j <= nz; j++)
    for (let i = 0; i <= nx; i++) {
     const k = fid(Math.min(fx, Math.round((i * c) / F)), Math.min(fz, Math.round((j * c) / F)));
     off[id(i, j)] = FH[k];
     msk[id(i, j)] = FM[k];
    }
   // occlusion: overcast sky light barely reaches into a print, so its floor reads as a soft blue-grey shadow (the path tracer finds this itself)
   const ac = cvs(fx + 1, fz + 1),
    acx = ac.getContext('2d'),
    aim = acx.createImageData(fx + 1, fz + 1);
   const A32 = new Uint32Array(aim.data.buffer);
   for (let k = 0; k < FH.length; k++) {
    const a = FH[k] < 0 ? (255 * (1 - 0.78 * sstep(0.3, 1, -FH[k] / p.depth))) | 0 : 255; // shallow drag trenches stay lit, only real prints shade
    A32[k] = 0xff000000 | (a << 16) | (a << 8) | a;
   }
   acx.putImageData(aim, 0, 0);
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
     FH[row + i] += (GRAIN[gz | GX[i]] - b) * fw(i, j, FS);
    }
   }
   const cv = cvs(fx + 1, fz + 1),
    cx2 = cv.getContext('2d'),
    im = cx2.createImageData(fx + 1, fz + 1),
    N32 = new Uint32Array(im.data.buffer);
   for (let j = 0, S1 = fx + 1; j <= fz; j++)
    for (let i = 0, k = j * S1, up = j < fz ? S1 : 0, dn = j ? S1 : 0, zz = ((wo.z + j * F) / SPAN) * SNM - 0.5, z0 = Math.floor(zz), tz = zz - z0; i <= fx; i++, k++) {
     /* bilinear over the 1024² slopes: nearest gave 1.2 cm blocks that lit as mitred hatching */
     const xx = ((wo.x + i * F) / SPAN) * SNM - 0.5,
      x0 = Math.floor(xx),
      tx = xx - x0,
      sm = c => {
       const m = SNM - 1,
        a = (((z0 & m) << SNB) | (x0 & m)) * 2 + c,
        b = (((z0 & m) << SNB) | ((x0 + 1) & m)) * 2 + c,
        e = ((((z0 + 1) & m) << SNB) | (x0 & m)) * 2 + c,
        f = ((((z0 + 1) & m) << SNB) | ((x0 + 1) & m)) * 2 + c;
       return (sl[a] * (1 - tx) + sl[b] * tx) * (1 - tz) + (sl[e] * (1 - tx) + sl[f] * tx) * tz;
      },
      hx = (FH[i < fx ? k + 1 : k] - FH[i ? k - 1 : k]) / (2 * F) - sm(0) * sk,
      hz = (FH[k + up] - FH[k - dn]) / (2 * F) + sm(1) * sk,
      l = 1 / Math.sqrt(hx * hx + hz * hz + 1); // + the terrain's snowN relief, so the patch normal keeps it
     N32[k] = 0xff000000 | (((l * 127.5 + 127.5) | 0) << 16) | (((hz * l * 127.5 + 127.5) | 0) << 8) | ((-hx * l * 127.5 + 127.5) | 0);
    }
   cx2.putImageData(im, 0, 0);
   return { off, msk, ac, cv };
   };
   const T = (TN.P[ci] = TC?.P[ci] ?? stamp()),
    { off, msk } = T,
    tex = c => {
     const t = new THREE.CanvasTexture(c);
     t.userData.own = true;
     return t;
    },
    at = tex(T.ac),
    nt = tex(T.cv);
   nt.anisotropy = 8;
   /* the terrain's tint lives on a 3 m lattice (vertex colours, triangles split b-d); sampling tCol at fine points instead showed its slope-rock grey as a hard-edged dark wedge, so interpolate the same lattice */
   const tcM = new Map(),
    tcL = (a, b) => {
     const key = a * 1000 + b;
     return tcM.get(key) ?? (tcM.set(key, tCol(-450 + a * 3, -450 + b * 3)), tcM.get(key));
    },
    tcT = (x, z) => {
     const gx = (x + 450) / 3,
      gz = (z + 450) / 3,
      ix = Math.floor(gx),
      iz = Math.floor(gz),
      u = gx - ix,
      t = gz - iz,
      lo = u + t <= 1,
      c0 = lo ? tcL(ix, iz) : tcL(ix + 1, iz + 1),
      c1 = lo ? tcL(ix + 1, iz) : tcL(ix, iz + 1),
      c2 = lo ? tcL(ix, iz + 1) : tcL(ix + 1, iz),
      a1 = lo ? u : 1 - u,
      a2 = lo ? t : 1 - t;
     return c0.map((q, n) => q + (c1[n] - q) * a1 + (c2[n] - q) * a2);
    };
   const g = new THREE.PlaneGeometry(W, D, nx, nz).rotateX(-Math.PI / 2).translate((x0 + x1) / 2, 0, (z0 + z1) / 2),
    pos = g.attributes.position,
    col = new Float32Array(pos.count * 3),
    wt = new Uint8Array(pos.count); // vertices over water: a trail patch must never cover a lake, river or ice
   for (let k = 0; k < pos.count; k++) {
    const i = Math.round((pos.getX(k) - x0) / c),
     j = Math.round((pos.getZ(k) - z0) / c),
     q = off[id(i, j)] ?? 0,
     s = (msk[id(i, j)] ?? 0) * 0.35; // prints darken mostly through occlusion, a faint tint in the colour
    v.set(pos.getX(k), 0, pos.getZ(k)).applyMatrix4(o.matrixWorld);
    const tc = tcT(v.x, v.z);
    v.y = Ht(v.x, v.z) + 0.004 + 0.008 * fw(i, j, [nx, nz, c]) + q; // lift fades to 4 mm at the border
    wt[k] = wet(v.x, v.z) ? 1 : 0;
    v.applyMatrix4(inv);
    pos.setY(k, v.y);
    col.set([(1 + (sh.r - 1) * s) * tc[0], (1 + (sh.g - 1) * s) * tc[1], (1 + (sh.b - 1) * s) * tc[2]], k * 3); // terrain tint underneath, so the patch edge doesn't show
   }
   g.setAttribute('color', new THREE.BufferAttribute(col, 3));
   {
    const ia = g.index.array,
     keep = [];
    for (let t = 0; t < ia.length; t += 3) if (!(wt[ia[t]] && wt[ia[t + 1]] && wt[ia[t + 2]])) keep.push(ia[t], ia[t + 1], ia[t + 2]);
    if (keep.length < ia.length) g.setIndex(keep);
   }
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
     /* the source's uv matrix (with its rotation, -0.52 on snowA / snowR) times the patch-uv → terrain-uv map: repeat / offset alone ignored the rotation and the pattern jumped at the patch edge (the tracer reads texture.matrix too) */
     if (s.matrixAutoUpdate) s.updateMatrix();
     t.matrixAutoUpdate = false;
     t.matrix.copy(s.matrix).multiply(new THREE.Matrix3().set(W / 900, 0, 0.5 + wo.x / 900, 0, D / 900, 0.5 - (wo.z + D) / 900, 0, 0, 1));
     t.needsUpdate = true;
    }
   mesh.receiveShadow = mesh.castShadow = true;
   mesh.userData.patch = true;
   o.add(mesh); // offset: continue the terrain's snow pattern across the patch edge
  }
  carve();
 }
};
// people / model meshes share cached geometry and materials (PMESH, MODELS): only their own snow patches, placeholders and a People group's trees (userData.sub, freed like a Trees layer) are disposed
/* every mesh leaving: the 'dispose' event frees three's render object for it, which otherwise stays in RenderObjects._renderObjects (a strong Set) and keeps the mesh, its geometry and arrays alive while the geometry and material are shared caches (~600 MB after 5 scene switches) */
/* a town's street layer (builders.streets output): its geometry is its own, tree.js disposeTree only frees userData.tdG, so the merged street / snow meshes (millions of vertices) stayed on the GPU after every scene switch */
const freeGroup = g => g.traverse(m => m.geometry && (m.dispatchEvent({ type: 'dispose' }), m.geometry.dispose()));
const clear = (o, kind = o.userData.kind) => (
 o.traverse(m => m !== o && m.isMesh && (m.dispatchEvent({ type: 'dispose' }), m.userData.ig?.dispose())) /* ig: the level-3 impostor geometry (impostor.js impGeo) */,
 /* crows: their InstancedMeshes sit in per-slot Groups (no material on o's children), birds.js crowBuild lists the per-set materials in o.userData.mats */
 kind === 'birds' && (o.userData.mats?.forEach(m => m.dispose()), (o.userData.mats = null)),
 kind === 'town' ? (clearTown(o), o.userData.tsGroup && (o.remove(o.userData.tsGroup), freeGroup(o.userData.tsGroup), (o.userData.tsGroup = null))) : (o.userData.tdG && disposeTree(o), o.children.slice().forEach(c => {
  o.remove(c);
  if (c.userData.sub) return clear(c, 'trees');
  if ((['model', 'person', 'group'].includes(kind) && !c.userData.patch) || !c.material) return;
  /* userData.shared: a module-wide material (water.js SKM): disposing it recompiles every user; the geometry still goes */
  if ((kind !== 'trees' || c.material.userData.layer) && !c.material.userData?.shared) {
   /* a trees layer disposes only its own bark and leaf materials: twig, snow, well and prop materials are shared module caches, and disposing one makes every layer using it recompile */
   for (const k in c.material) {
    const t = c.material[k];
    t?.isTexture && t.userData.own && t.dispose();
   }
   c.material.dispose();
  }
  if (kind !== 'trees' || c.userData.well) c.geometry.dispose(); /* forest-studio: a layer's well/litter geometry is its own (the old code leaked it on delete) */
 })));
// tree / prop geometry caches, bounded: past the high-water mark the oldest entries no mesh in the scene uses are dropped and their geometry (and LOD twins) freed
let trimT = 0,
 trimHi = 0;
/* shapes (a scene replace: groupGeo.js shapesPrune): also keep only the cache entries the new scene uses */
function trimCaches(shapes) {
 const n = treeCache.size + propC.size;
 if (!shapes && n <= Math.max(400, trimHi)) return;
 const used = new Set(),
  geos = v => Object.values(v.g ?? v).filter(g => g?.isBufferGeometry),
  drop = [];
 scene.traverse(c => {
  if (c.geometry) used.add(c.geometry);
  if (c.userData.lod) used.add(c.userData.lod.geo);
 });
 for (const [C, cap] of [
  [treeCache, shapes ? 0 : 320],
  [propC, shapes ? 0 : 80]
 ])
  for (const [k, v] of C) {
   if (C.size <= cap) break;
   if (geos(v).some(g => used.has(g))) continue;
   C.delete(k);
   drop.push(v);
  }
 drop.push(...(shapes ?? []));
 for (const C of [treeCache, propC]) for (const v of C.values()) geos(v).forEach(g => used.add(g));
 for (const v of drop) {
  for (const g of geos(v)) {
   if (used.has(g)) continue;
   used.add(g);
   lodC.get(g)?.forEach(l => l !== g && !used.has(l) && l.dispose());
   g.userData.lo?.forEach(l => l?.dispose?.());
   g.dispose();
  }
  v.rt?.dispose();
 }
 trimHi = treeCache.size + propC.size + 60; // everything left is in use: wait for real growth before the next scene walk
}
/* tree shapes grow in workers (graph/lib/treeWorker.js): a trees layer first runs its builder as a probe (PROBE: each group shape it would use, asked of groupGeo.js treeNeed), and builds
   once they are all grown; until then the old meshes stay. TB: those waits, treesDone() resolves when none is left (scene open, render and the dev snapshot wait on it) */
let PROBE = null;
const PSTUB = { b: { boundingBox: { max: { y: 1 } } } },
 TB = new Set();
export const treesDone = async () => {
 while (TB.size) await Promise.all([...TB]);
};
typeof Worker !== 'undefined' && !localStorage.fsNoTW /* set: grow here, for A/B timing */ && treeWorkers(spawnTreeWorker, Math.max(1, Math.min(4, (navigator.hardwareConcurrency || 4) - 2)));
/* the focused tree's shape also grown here (idle), so the first step of a live edit preview (treePreview, main-thread evaluator) is not a cold grow */
const warmTree = o => {
 const T = o?.userData.TM;
 if (!treesAsync() || !T) return;
 const s0 = o === sel && T.S[selT] < T.V ? T.S[selT] : 0;
 (window.requestIdleCallback ?? setTimeout)(() => o.parent && growGroup(o.userData.p, o.userData.p.seed + s0 * 17, T.hh));
};
export function build(o) {
 if (OQ && !OQ.go) return void OQ.s.add(o); /* a scene is opening: its layers build in openPump */
 shadowDirty();
 if (o.userData.kind === 'trees' && treesAsync() && !o.userData.p.sk?.g) {
  tameP('trees', o.userData.p);
  PROBE = [];
  let w;
  try {
   builders.trees(o, o.userData.p);
  } finally {
   w = PROBE.filter(Boolean);
   PROBE = null;
  }
  if (w.length) {
   const t = (o.userData.tw = {}),
    pr = Promise.all(w).then(() => o.userData.tw === t && o.parent && (build(o), o === sel && warmTree(o)));
   TB.add(pr);
   pr.finally(() => TB.delete(pr));
   return;
  }
 }
 o.userData.tw = null;
 pvEnd(o);
 const old = lazyW() ? o.children.filter(c => c.userData.well) : []; /* the old wells stay until the sliced rebuild replaces them */
 old.forEach(c => o.remove(c));
 const pool = (o.userData.pool = o.userData.kind === 'trees' ? new Map() : null);
 pool && o.children.slice().forEach(c => c.userData.lod?.key && (pool.set(c.userData.lod.key, c.userData.lod.ms), c.userData.lod.ms.forEach(m => o.remove(m))));
 o.userData.kind === 'town' || clear(o); /* a town layer diffs its buildings by id instead */
 o.updateMatrixWorld(true);
 tameP(o.userData.kind, o.userData.p);
 o.userData.stG = (o.userData.stG ?? 0) + 1;
 builders[o.userData.kind](o, o.userData.p);
 o.userData.stC?.forEach((e, k, m) => e.gen !== o.userData.stG && m.delete(k)); /* trail stamps this build did not use */
 old.forEach(c => (WJ.has(o) ? o.add(c) : c.geometry.dispose()));
 if (pool) {
  const used = new Set(o.children.map(c => c.material)),
   tmp = new THREE.Group();
  /* meshes nobody took back (lodInst deletes taken keys from the pool): free their own materials; one whose material a new mesh still uses is freed as a mesh only (InstancedMesh.dispose fires 'dispose', its render object goes) */
  pool.forEach(ms => ms.forEach(m => (used.has(m.material) ? (m.dispose(), m.userData.ig?.dispose()) : tmp.add(m))));
  clear(tmp, 'trees');
  o.userData.pool = null;
 }
 lodP = null;
 if (o === sel && selT >= 0 && o.userData.kind === 'trees' && isoOn()) {
  isoTrees(o, selT);
  isoTr = o;
  lodKey = '';
 }
 dirty('scene');
 LIFEK.has(o.userData.kind) && lifeQ();
 ['trees', 'building'].includes(o.userData.kind) && GW?.refresh(); /* the graph panel lists this layer's tree or house group */
 refreshMarks();
 warmBVH();
 clearTimeout(trimT);
 trimT = setTimeout(trimCaches, 2000);
}
// mesh BVHs (shared by picking, autofocus and the path tracer, which skips geometry that has one) are built in workers while editing,
// like async asset loading, so Render starts without a main-thread build. A result is dropped if the positions changed meanwhile
THREE.Mesh.prototype.raycast = acceleratedRaycast;
let warmT = 0,
 warmOn = false;
export function warmBVH() {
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
     await yieldNow();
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
/* scene open (applyState): every layer is queued and built one per task, nearest the camera first, so the page draws between them; with a 10 km world to come
   (OQ.v: the MF.ver it waits past) nothing builds before it publishes, since the wireMacro rebuild would build every layer again on the new ground */
var OQ = null, /* var: build() can run before this line */
 OPN = false; /* from an open until its trees are grown: tree wells are made in slices (nature.js wells) */
const openPump = () => {
 const q = OQ;
 if (!q) return;
 if (q.v === MF.ver && performance.now() - q.t < 30000) return void setTimeout(openPump, 50); /* ponytail: a world build that never publishes lets the layers build after 30 s */
 let b = null,
  d = Infinity;
 for (const o of q.s) {
  const e = o.parent ? o.position.distanceToSquared(pcam.position) : -1;
  if (e < 0) q.s.delete(o);
  else if (e < d) ((d = e), (b = o));
 }
 if (b) {
  q.s.delete(b);
  q.go = true;
  try {
   build(b);
  } finally {
   q.go = false;
  }
  return void setTimeout(openPump);
 }
 OQ = null;
 if (S.cam.af) applyCam(); /* autofocus casts at the built layers */
 q.done();
 treesDone().then(() => OQ || ((OPN = false), lifeQ()));
};
const openQueue = v => {
 if (OQ) OQ.v = v;
 else {
  OQ = { s: new Set(), v, t: performance.now(), go: false };
  OPN = true;
  const pr = new Promise(r => (OQ.done = r));
  TB.add(pr);
  pr.finally(() => TB.delete(pr));
  setTimeout(openPump);
 }
};
export const ground = o => (flyingBirds(o) && o.userData.p.org ? o.position.y : (o.position.y = Ht(o.position.x, o.position.z))); /* Ht: the drawn ground (bank ribbon, drawn grid); H is the analytic height, which differs from it by up to 2 m beside a river */
export function addObj(kind, p = {}, pos = [0, 0, -10], rot = 0, scale = 1, uid = ++uidN) {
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
 o.name = p.name ?? KIND[kind].name + ' ' + (objs.children.filter(c => c.userData.kind === kind).length + 1); /* p.name: generated layers (Random forest) keep their own label */
 o.position.set(pos[0], pos[1] ?? 0, pos[2]);
 o.rotation.y = rot;
 o.scale.setScalar(scale);
 objs.add(o);
 ground(o);
 build(o);
 outline();
 return o;
}
/* the kinds LIFE reads (nature.js lifeStands, gen/frost.js, gen/weather.js, features/groundEnv.js): a town, fence, bird or trail build does not rebuild the ground plants */
const LIFEK = new Set(['trees', 'scatter', 'prop', 'building', 'person', 'group', 'model']);
export function del(o) {
 if (!o?.userData.kind) return;
 const selectedFollower = flockRoute(sel) === o;
 if (o.userData.kind === 'flight') {
  for (const b of objs.children) {
   if (flockRoute(b) === o) changeFlockPath(b, null);
  }
 }
 if (sel === o) select(null);
 delete o.userData.tdEv;
 tdForget(o);
 clear(o);
 objs.remove(o);
 ['trees', 'building'].includes(o.userData.kind) && GW?.refresh();
 if (selectedFollower) select(sel);
 if (o.userData.rects) carve();
 outline();
 dirty('scene');
 LIFEK.has(o.userData.kind) && lifeQ();
}
let NTH = 0;
nInit({
 uvAt: (x, z) => uvAt(x, z),
 nth: () => NTH,
 lodKeyReset: () => (lodKey = ''),
 lodPReset: () => (lodP = null),
 opening: () => OPN
});

// ---------- apply settings ----------
// sky radiance = CIE overcast luminance L(h) = Lz(1 + 2 sin h)/3 (zenith 3x the horizon; the fog makes the bright horizon), hue blended horizon -> zenith from the pickers,
// Lz set so the ground gets the same irradiance as the old horizon-bright gradient (exposure holds). Plus the sun seen through cloud: a soft ~1° disc and a ~5° aureole
// (15% + 30% of the sun light's irradiance; texel -> direction as the tracer's equirectUvToDirection, not Spherical), so a low sun reads through the fog and the env adds a soft penumbra to the tracer's hard directional shadow
const LQSKY = { zenith: new THREE.Color(), horizon: new THREE.Color(), k: 1 }; /* sky radiance for the Live GI cache */
const bounce = new THREE.HemisphereLight(0, 0xffffff, 0);
scene.add(bounce);
export const applySky = () => {
 clampS('sky');
 world.sky('sky');
};
// a weak overcast sun (< .3) casts no shadow in the preview: its shadows don't show, and the shadow pass redraws every caster
// shadow box (±60 m) follows the render camera, centred 35 m ahead of it, so shadows stay sharp where you look.
// It moves in whole shadow texels across the light: a box sliding by fractions of a texel made every shadow edge, and Live's fog sun shafts in the sky, crawl and flicker as the camera moved
/* sun shadow cache: the 4096 shadow map was redrawn every frame, and once more for every other camera drawing the scene (Live's mirror and probes): ~90% of an editor frame
   (Return Home 325-680 ms of GPU per frame, ~50 ms without), and wind sway keeps the editor drawing every frame. It now redraws when the sun box moves, after an edit, a rebuild
   or an LOD change (shadowDirty), while something is dragged, sculpted or a sequence renders, and as a safety redraw for casters that moved without a shadowDirty():
   once a second while trees sway (they move every frame), else every 10 s. Without sway every caster change already calls shadowDirty() (edits, rebuilds, LOD swaps,
   bird re-buckets, the sun box), and the once-a-second redraw of an unchanged 4096 map was only a GPU hitch every second on a settled Live frame */
sun.shadow.autoUpdate = false;
const shPeriod = () => (swayBuilt ? 1000 : 10000);
function shadowDirty() {
 sun.userData.shF = true; /* a function on sun.userData: build() and applyLOD() may run before this line */
}
let shK = new Float64Array(7).fill(NaN),
 shT = -1e9;
const shadowTick = t => {
 /* perf-live: the sun / target / cast key compared in place, not joined into a string every frame */
 const P = sun.position,
  T = sun.target.position,
  k = shK;
 if (!(sun.userData.shF !== false || k[0] !== P.x || k[1] !== P.y || k[2] !== P.z || k[3] !== T.x || k[4] !== T.y || k[5] !== T.z || k[6] !== +sun.castShadow || drag || tween || tool?.on || tc.dragging || anim.busy || anim.playing || t - shT > shPeriod())) return;
 sun.shadow.needsUpdate = true;
 (k[0] = P.x), (k[1] = P.y), (k[2] = P.z), (k[3] = T.x), (k[4] = T.y), (k[5] = T.z), (k[6] = +sun.castShadow);
 shT = t;
 sun.userData.shF = false;
};
const aimSun = () => {
 const d = sun.userData.dir;
 if (!d) return;
 const vc = viewCam(); /* the Live pane's camera, else the one in view */
 const c = vc.getWorldDirection(new THREE.Vector3()).setY(0).normalize().multiplyScalar(35).add(vc.position);
 c.y = H(c.x, c.z);
 const sc = sun.shadow.camera,
  tx = (sc.right - sc.left) / sun.shadow.mapSize.x,
  u = new THREE.Vector3(0, 1, 0).cross(d),
  v = new THREE.Vector3();
 if (u.lengthSq() > 1e-6) {
  u.normalize();
  v.crossVectors(d, u).normalize();
  for (const a of [u, v]) {
   const k = c.dot(a);
   c.addScaledVector(a, Math.round(k / tx) * tx - k);
  }
 }
 sun.target.position.copy(c);
 sun.position.copy(c).addScaledVector(d, 250);
 sun.target.updateMatrixWorld();
};
// a town's string bulbs and shop glow: p.light 'auto' follows the sun (on below 4 deg), 'on' / 'off' force it; uniforms only, no rebuild
const LAMP_EMIT = new Set(['bulb', 'bulbLant', 'bulbNa', 'bulbLed', 'bulbSod', 'bulbWarm', 'led']);
const townLit = o => {
 const on = o.userData.p.light === 'on' || (o.userData.p.light !== 'off' && S.sun.elev < 4);
 /* lamp pools fade in with the dusk (streetKit.json road.poolLight: 0 at dayElev, 1 at fullElev), 'on' forces them full */
 const PL = KIT_STREET.road.poolLight;
 const k = o.userData.p.light === 'on' ? 1 : o.userData.p.light === 'off' ? 0 : Math.min(1, Math.max(0, (PL.dayElev - S.sun.elev) / (PL.dayElev - PL.fullElev)));
 /* photocell: lamp heads and pools follow the sun even when the preset forces 'on' (gain.dayFull / dayOff of gen/lampGlow.json) */
 const pc = lampDayGate(S.sun.elev);
 townLight(o, on, k * k * (3 - 2 * k) * pc, pc);
 for (const m of o.userData.lampMats ?? []) m.emissiveIntensity = (o.userData.p.light === 'off' ? 0 : (m.userData.lampGain ?? 0) * pc) + (m.userData.lampDay ?? 0) * (1 - pc);
};
export const applySun = () => {
 clampS('sun');
 world.sky('sun');
 objs.children.forEach(o => o.userData.kind === 'town' && townLit(o));
 objs.traverse(o => o.userData.crowdTier != null && setCrowd(o, S.sun.elev));
 S.world.on && worldChanged(false, true);
};
// Live preview: crude (0.4 scale, 12 spp, 3 bounces, 1 fog bounce) only while the view or scene is changing; still for 0.7 s, it switches to the full Render settings and keeps refining
let liveHi = false;
const lo = () => live() && !liveHi,
 fast = () => S.render.draft || lo(),
 maxS = () => (fast() && S.render.denoise ? Math.min(S.render.samples || 16, lo() ? 12 : 16) : S.render.samples); // draft / live preview: stop early (16 / 12) so the denoiser runs within seconds
const ptQ = () => {
 const r = S.render;
 pt.renderScale = lo() ? 0.4 : r.draft ? 0.5 : 1;
 pt.maxBounces = fast() ? Math.min(r.bounces, 3) : r.bounces;
 pt.maxFogBounces = lo() ? Math.min(r.fogBounces, 1) : r.fogBounces; syncFogEnergy(LQSKY);
 pt.maxSamples = maxS();
};
const liveQ = () => {
 sched.request(
  'tracer',
  () => {
   liveHi = true;
   if (pt && live()) {
    ptQ();
    pt.reset();
   }
  },
  'live',
  700
 );
 if (!liveHi) return;
 liveHi = false;
 ptQ();
};
/* adaptive sampling targets: the standard error a pixel retires under; it stops the render once every pixel has */
const NOISE = { None: 0, Low: 0.01, Medium: 0.02, High: 0.04 };
let lqKey0 = null; /* S.render.lq as Live was last built: undo and scene open replace it without the GUI's lqReset */
export const applyRender = () => {
 clampS('render');
 const lk = JSON.stringify(S.render.lq);
 if (lqKey0 === null) lqKey0 = lk;
 else if (lk !== lqKey0) lqReset(), lqMats();
 const r = S.render;
 r.noise = Object.values(NOISE).reduce((a, v) => (Math.abs(v - r.noise) < Math.abs(a - r.noise) ? v : a), 0);
 PXF.value = r.filter ?? 0.5;
 renderer.toneMapping = THREE[r.tone + 'ToneMapping'];
 renderer.toneMappingExposure = r.exposure;
 layout();
 if (pt) {
  ptQ();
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
let blurKey = '';
export function applyCam() {
 clampS('cam');
 const c = S.cam;
 const bk = `${c.shutter}|${c.mbPrev}`;
 if (bk !== blurKey) {
  /* shutter or blur preview changed: the flocks' time slot copies depend on them */ blurKey = bk;
  objs.children.forEach(b => b.userData.kind === 'birds' && b.userData.p.kind === 'flying' && build(b));
 }
 gauge();
 $('vig').style.opacity = vigA();
 pcam.fStop = c.fStop;
 pcam.apertureBlades = c.blades;
 if (c.af && !OQ) autofocus(); /* an opening scene focuses once its layers are built (openPump) */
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
  /* the 10 km world is no mesh here: march its height. The sky in the middle = far away. Without this the focus stayed at its last value (15 m) and a 35 mm lens blurred every mountain */
  if (!h && MF.M) {
   const g = marchGround();
   h = { distance: Math.min(5000, g ? g.distanceTo(ray.ray.origin) : 5000) };
  }
 }
 if (h) {
  S.cam.focus = +h.distance.toFixed(2);
  gui?.controllersRecursive().forEach(c => c.updateDisplay());
 }
}
// ---------- layout ----------
// one camera pane (and render mode): canvas = camera frame. Otherwise the canvas fills the area and is cut into panes; camera panes letterbox to the frame aspect
let layKey = '';
const box = (el, r) => r && Object.assign(el.style, { left: r[0] + 'px', top: r[1] + 'px', width: r[2] + 'px', height: r[3] + 'px' });
export function layout() {
 wake = performance.now(); /* a resize clears the canvas: a settled Live view (lqIdle) must draw again */
 const m = $('main'),
  E = eff(),
  [aw, ah] = S.cam.aspect.split(':').map(Number),
  outW = Math.min(8192, S.render.outW | 0),
  outH = Math.min(8192, S.render.outH | 0),
  fixed = mode === 'render' && outW > 0 && outH > 0,
  a = fixed ? outW / outH : aw / ah,
  W = m.clientWidth - 40,
  Hh = m.clientHeight - 40,
  one = SPL[E.s] === 1 && E.p[0].c === 'cam';
 if (W < 16 || Hh < 16) return; // view squeezed to nothing (tiny window, docked panels): a negative size reset the canvas to 300×150 against 1×1 render targets, and every frame threw GPU validation errors
 const cw = Math.max(1, Math.floor(Math.min(W, Hh * a))),
  ch = Math.max(1, Math.min(Hh, Math.floor(cw / a))),
  w = one ? cw : W,
  h = one ? ch : Hh;
 const key = [mode, JSON.stringify(E), S.cam.aspect, S.render.res, S.render.outW, S.render.outH].join();
 if (mode === 'render' && key === layKey) {
  for (const el of [renderer.domElement, sL]) Object.assign(el.style, { width: cw + 'px', height: ch + 'px' });
  return caFit();
 } // window resize while rendering: rescale on screen only, keep the samples
 layKey = key;
 lqUnclip(); /* also for a fixed render size: a Render started while the moving Live pipeline drew left #frame clipped to the old size */
 if (fixed) {
  renderer.setDrawingBufferSize(outW, outH, 1);
  Object.assign(renderer.domElement.style, { width: w + 'px', height: h + 'px' });
 } else {
  renderer.setPixelRatio(dprC() * S.render.res * (lq && LOW.on ? LOW.res : 1)); /* the ratio Live's pass() sets: else every layout reallocated the canvas twice */
  renderer.setSize(w, h);
 }
 const { C, D } = cells(E, w, h);
 PR = visP(E).map((q, i) => ({ ...q, i, cam: CAMS[q.c], cell: C[i], r: q.c === 'cam' && !one ? fit(C[i], a) : C[i], el: SURF[i] }));
 SURF.forEach((el, i) => {
  const q = PR[i];
  el.style.display = q ? 'block' : 'none';
  if (q) box(el, q.r), (el.cam = q.cam), (el.pane = i);
 });
 const G = PR.find(q => q.c === 'cam')?.r;
 box($('guides'), G);
 $('guides').classList.toggle('on', !!G && guides && mode !== 'render');
 document.querySelectorAll('#frame .ov').forEach(el => (multi() && G ? box(el, G) : ['left', 'top', 'width', 'height'].forEach(k => (el.style[k] = ''))));
 chrome($('panes'), C, D, E, { menu: paneMenu, drag: paneDrag });
 $('panes').hidden = mode === 'render';
 pcam.aspect = a;
 gauge();
 PR.forEach(fitCam);
 fitCam(PR[hovI] ?? PR[0]);
 $('vig').style.background = `radial-gradient(circle farthest-corner,${VIG.map(([t, v]) => `rgb(${v},${v},${v}) ${t * 100}%`).join()})`;
 caFit();
 dirty('reset');
}
/* the CA filter's displacement is in canvas CSS px (film.js applyArt): rescale it with the canvas. Only this part: applyArt also resets the grain and the grade tables */
function caFit() {
 const k = (S.art.ca ?? 0) * 1e-3 * (canvas.clientWidth || 1000);
 document.querySelectorAll('#fsCA feDisplacementMap').forEach((e, i) => e.setAttribute('scale', i ? k : -k));
}
// ecam / tcam take the aspect of the pane they draw (per pass, and the hovered pane's for picking and gizmos)
function fitCam(q) {
 if (!q) return;
 const ta = q.r[2] / q.r[3];
 if (q.cam === ecam && ecam.aspect !== ta) (ecam.aspect = ta), ecam.updateProjectionMatrix();
 if (q.cam === tcam && tcam.right !== 60 * ta) Object.assign(tcam, { left: -60 * ta, right: 60 * ta, top: 60, bottom: -60 }).updateProjectionMatrix();
 if (q.cam === pcam) pcam.updateProjectionMatrix();
}
new ResizeObserver(layout).observe($('main'));
/* the window moved to a monitor of another pixel ratio: no resize fires, so the canvas kept the old ratio. The query matches the current ratio only: re-armed per change */
const dprWatch = () => matchMedia(`(resolution: ${devicePixelRatio}dppx)`).addEventListener('change', () => (layout(), dprWatch()), { once: true });
dprWatch();

// ---------- path tracer sync ----------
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
/* swaying trees: K posed copies over the shutter for the tracer's time sample (S.wind.keys, 1 = off); run last, so the copies carry the tracer's material tweaks */
const shutterSync = on => shutterPT(on, objs, S.wind.keys || 1, S.cam.shutter);
/* userData.noTrace (macro terrain, skirt, forest impostors): out of the scene while the tracer builds from it. Hidden is not enough: its BVH and material pass walk invisible meshes too */
const ntHeld = [];
let ntOn = false;
/* one added while the tracer reads the scene (the macro forest's makeMesh during an async setScene) is held too: in the tracer it warned "Vertex attribute inst not found" */
scene.addEventListener('childadded', e => ntOn && e.child.userData.noTrace && (ntHeld.push(e.child), scene.remove(e.child)));
const noTrace = on => {
 ntOn = on;
 if (on) scene.children.filter(o => o.userData.noTrace).forEach(o => (ntHeld.push(o), scene.remove(o)));
 else ntHeld.splice(0).forEach(o => scene.add(o));
};
const cardMats = on => {
 /* noImp stays on until cardMats(false): setScene reads materials asynchronously, and a LOD pass in between (a camera move, a layer the open queue builds late) put the impostor material (fwidth, illegal in compute) back */
 if (on) (noImp = true), scene.traverse(o => o.userData.lod && lodRec(o.userData.lod, lodP));
 else (noImp = false), (lodKey = ''); /* raster re-buckets impostors back */
 macroTrace(on, traced() && pcam, renderer);
 macroForest.trace(on);
 noTrace(on);
 waterPT(on);
 parkBlank(on);
 FEATURES.forEach(f => f.pt?.(on));
 objs.traverse(o => o.userData.lamp && (o.visible = !on));
 /* lit windows: the tracer cannot run the interior-mapping node (nor read vertex colour as emission), so it gets a flat warm room glow at room-average brightness; townLight's on/off stays (intensity > 0 = lit) */
 objs.traverse(o => {
  const m = o.userData.winLit && o.userData.room && o.material;
  if (!m) return;
  if (on && m.userData.ptE == null) (m.userData.ptE = m.emissive.getHex()), m.emissive.set('#ffc080'), (m.emissiveIntensity = m.emissiveIntensity > 0 ? 0.8 : 0);
  else if (!on && m.userData.ptE != null) (m.emissive.setHex(m.userData.ptE), (m.emissiveIntensity = m.emissiveIntensity > 0 ? 2.4 : 0), delete m.userData.ptE);
 });
 /* old-town shop windows (interior-mapped, facadeGlow): the tracer gets the old flat amber glow */
 objs.traverse(o => {
  const m = o.userData.oldShop && o.material;
  if (!m) return;
  if (on && m.userData.ptE == null) (m.userData.ptE = m.emissive.getHex()), m.emissive.set('#ffb46a'), (m.emissiveIntensity = m.emissiveIntensity > 0.5 ? 1.8 : 0.08);
  else if (!on && m.userData.ptE != null) (m.emissive.setHex(m.userData.ptE), (m.emissiveIntensity = m.emissiveIntensity > 0.5 ? 2.4 : 0.08), delete m.userData.ptE);
 });
 objs.traverse(o => o.userData.ed !== undefined && (o.visible = on || o.userData.ed)); /* bird motion blur copies: the tracer sees every time slot, the editor only the shown ones */
 /* lit lamps: the tracer lights from the emissive bulb, not the editor point light */ const S = new Set();
 /* LIFE: the ground plants' cards too */ [objs, LIFE].forEach(g => g.traverse(o => o.material && [o.material].flat().forEach(m => (m.alphaTest || m.userData.at != null || m.userData.thin) && S.add(m))));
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
 shutterSync(on);
};
/* setScene calls run one after another: two overlapping builds mutated cards and LOD under each other */
let PTQ = Promise.resolve();
const ptScene = () =>
 (PTQ = PTQ.catch(() => {}).then(wellsIdle).then(() => traced() && macroForest.ready(pcam)).then(() => {
  if (!traced()) return; /* left Render while queued: cardMats(true) would stick in the editor */
  lodTr = true;
  applyLOD(pcam);
  cardMats(true);
  return pt.setScene(scene, pcam).finally(() => ((lodTr = false), (lodP = null)));
 }).catch(e => {
  if (e?.tooLarge) fail(e.message); /* forest-studio: the tracer refuses scenes past the GPU buffer limit (vendor/gpt) */
  throw e;
 }));
export function dirty(k) {
 wake = performance.now();
 if (k !== 'cam') shadowDirty(); /* an orbit frame doesn't redraw the whole shadow map (shadowTick follows the camera) */
 if (lqWas && k === 'scene') lqCards(); /* rebuilt flocks, tree layers and people get Live's card materials, GI on or off */
 if (pt && !traced() && lqOn() && k === 'mat') {
  sched.request('tracer', () => lqMat().catch(lqErr), 'lqmat'); /* a fog or colour slider: the tracer re-reads the materials, no scene rebuild */
  return;
 }
 if (pt && !traced() && lqOn() && k === 'scene') {
  /* the build holds the page for seconds (Forest Path: 3.6 s of BVH build, then a 1.9 s frame), and it used to start 300 ms after any change, in the middle of
     a slider drag or between two brush strokes. It now waits until the hands have been off for 800 ms; the cache it replaces lights the view until then */
  const go = () => (performance.now() - inT < 800 || drag || tween ? sched.request('tracer', go, 'rebuild', 400) : lqScene().catch(lqErr));
  sched.request('tracer', go, 'rebuild', 400);
  return;
 }
 if (!pt || !traced()) return;
 if (live()) liveQ();
 if (k === 'scene') {
  sched.request('tracer', () => ptScene().catch(e => console.warn('setScene', e)), 'rebuild');
 } else
  ({
   cam: () => pt.updateCamera(),
   env: () => pt.updateEnvironment(),
   lights: () => pt.updateLights(),
   mat: () => pt.updateMaterials(),
   reset: () => pt.reset(),
   xf: () => pt.updateTransforms()
  })[k]();
  if (k !== 'scene' && tcl && ckey && cullKey() !== ckey) dirty('scene'); /* the culled set no longer matches the view / sun */
}
let gpuErr = 0,
 t0 = 0,
 stage = '',
 liveWas = false;
function ensurePT() {
 if (pt) return;
 pt = new WebGPUPathTracer(renderer);
 pt.setBVHWorker(GenerateMeshBVHWorker);
 /* forest-studio: a GPU validation error while tracing (an oversized texture, a bad bind group) used to leave "compiling…" up forever with only console noise */
 renderer.backend.device.addEventListener('uncapturederror', e => {
  /* switching Live off (VSM shadows back to the normal type) can still send a draw or two bound to the old, destroyed shadow map: that frame is dropped and the next is fine, so it isn't a tracer failure */
  if (/Destroyed texture \[Texture "ShadowDepthTexture"\]/.test(e.error.message)) return console.warn('Dropped one frame after a shadow type switch');
  gpuErr++ || fail('The path tracer hit a GPU error: ' + e.error.message.slice(0, 300) + ' Try fewer trees.');
 });
 /* the tracer reads every mesh's material, hidden ones too (they stay in its BVH behind a visible flag). A raster fog volume (FogVolumeNodeMaterial: screen depth and uv) can't build in a compute kernel, and the
    pockets rebuilt during an async setScene, or the editor's material updates, left theirs on: the Live GI kernel bound one depth texture per pocket, 61 sampled textures over the 48 limit, and failed on fragCoord.
    Every object's tracer material (userData.trace, fog.js) is on while the tracer reads them, the raster one back after */
 const sm = pt._shadingModel;
 const um = sm.updateMaterials.bind(sm);
 sm.updateMaterials = (root, r) => {
  const sw = [];
  root.traverse(o => {
   if (!o.userData.trace || o.material === o.userData.trace) return;
   sw.push([o, o.material]);
   o.material = o.userData.trace;
  });
  try {
   return um(root, r);
  } finally {
   sw.forEach(([o, m]) => (o.material = m));
  }
 };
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
  liveHi = false;
  applyRender();
  liveQ();
  sched.cancel('rebuild');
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
// Live quality: edit mode plus the real-time pipeline (see live/pipe.js). Shadows go VSM, snow gets sparkle, clothing sheen
let lqWas = false,
 shadow0 = null;
let lqAN = LQA;
const lqHide = tFloat(0).greaterThan(1); /* a maskNode that drops every fragment */
const lqSheen = new Map(),
 /* Live: cards (alpha-tested) get a per-pixel temporal noise threshold instead of the hard cut (shadows keep material.alphaTest), so TRAA resolves soft edges like the tracer's stochastic alpha */
 lqCards = () =>
  [objs, LIFE].forEach(g => g.traverse(o => {
   if (!o.isMesh) return;
   [o.material].flat().forEach(m => {
    if (m?.userData.tslot && (m.alphaHash || m.userData.ah)) return lqSlot(m);
    if (!m || !(m.alphaTest > 0 || m.userData.at != null)) return;
    if (isNeedle(m)) {
     /* the needles have one rule for every scene (live/needleCut.js) */
     if (lqWas === !!m.colorNode) return;
     Object.assign(m, lqWas ? needleNodes(m) : { alphaTestNode: null, colorNode: null, opacityNode: null });
     m.needsUpdate = true;
     return;
    }
    const w = lqWas && !m.alphaHash ? lqAN : null; /* hashed-alpha far twins already discard stochastically: a second noise cut thinned them twice */
    if (m.alphaTestNode === w) return;
    m.alphaTestNode = w;
    m.needsUpdate = true;
   });
  })),
 /* Live: the editor's bird motion blur is K time-slot copies dithered by alphaHash (birds.js, tslot = K * 16 + i + 1). Live's TRAA can't resolve that noise on a bird that moves every frame
    (grainy birds), so Live draws only the middle slot, solid, and its camera pass blurs the motion */
 lqSlot = m => {
  const t = m.userData.tslot - 1,
   k = t >> 4,
   ah = !lqWas,
   op = lqWas ? 1 : 1 / k,
   mk = lqWas && (t & 15) !== k >> 1 ? lqHide : null;
  m.userData.ah = true;
  if (m.alphaHash === ah && m.opacity === op && m.maskNode === mk) return;
  m.alphaHash = ah;
  m.opacity = op;
  m.maskNode = mk;
  m.needsUpdate = true;
 },
 lqUI = () => {
  $('mEdit').classList.toggle('on', mode === 'edit' && !lq);
  $('mLive').classList.toggle('on', mode === 'edit' && lq);
 },
 lqMats = () => {
  /* needsUpdate only where a node changes: each one recompiles the material's pipelines */
  const sn = (m, r, e) => (m.roughnessNode !== r || m.emissiveNode !== e) && Object.assign(m, { roughnessNode: r, emissiveNode: e, needsUpdate: true });
  sn(snowMat, null, sssN);
  /* sunC = sun colour × intensity: / 0.35 keeps the default sun (0.35) at the old fixed-colour strength 1.2, as snowLiveN does */
  if (lqWas && lqQ().sparkle) applySnowSparkle(snowMat, { sunDir: sunU, sunColor: sunC, strength: PAVE_SPARKLE.strength, pin: PAVE_SPARKLE });
  /* branch snow (TSNOW) is a clone made at tree build: it follows snowMat's Live nodes like the terrain, else the clumps on the crowns missed the sparkle and read dimmer than the ground */
  if (TSNOW) sn(TSNOW, snowMat.roughnessNode, snowMat.emissiveNode);
  /* snow clones elsewhere (lake / stream bank skirt, tree wells, rock / spruce snow, macro skirt, track prints: snowmat.js's snowMat.clone flags them userData.snowL) take the nodes like a patch. scene: objs, LIFE, shore, macro all sit under it */
  scene.traverse(o => {
   const m = o.isMesh && o.material;
   if (!m?.isMeshPhysicalMaterial) return;
   /* a person's trail patch is snow, not clothing: no sheen (glowed as a pale square at grazing angles), and it follows snowMat's Live nodes like the terrain */
   /* roof / prop snow (propmats.js snowClone) too, but with the sparse, dimmer, footprint-faded glint (snowmat.js snowLiveN): the ground's read as salt on far roofs */
   if (o.userData.patch || m.userData.snowW || m.userData.snowL) {
    sn(m, snowMat.roughnessNode, m.userData.snowW ? (m.userData.poolE ? snowLiveN().add(m.userData.poolE) : snowLiveN()) : snowMat.emissiveNode);
    return;
   }
   let p = o;
   while (p && !p.userData.kind) p = p.parent;
   if (lqWas && p?.userData.kind === 'person' && !lqSheen.has(m)) {
    lqSheen.set(m, [m.sheen, m.sheenRoughness]);
    m.sheen = 0.5;
    m.sheenRoughness = 0.6;
   }
  });
  if (!lqWas) {
   lqSheen.forEach(([s, r], m) => ((m.sheen = s), (m.sheenRoughness = r)));
   lqSheen.clear();
  }
  planarSet(lqWas && lqQ().planar, waterMat);
  scene.traverse(
   o =>
    o.isMesh &&
    [o.material].flat().forEach(m => {
     if (!m?.userData?.skirt) return;
     m.alphaTestNode = lqWas ? tFloat(2) : null;
     m.needsUpdate = true;
    })
  );
 };
/* Live GI needs the tracer's BVH: keep a path-tracer scene built in edit mode. cardMats(true) swaps the water / card materials for the tracer's during setScene, back afterwards */
const lqOn = () => lqWas && lqQ().gi !== false;
/* the DDGI kernel binds 41 sampled textures and 9 storage buffers next to the tracer's own: below that the pipeline fails to build, so GI goes off with a toast instead */
const lqLimitsOk = () => {
 const L = renderer.backend?.device?.limits;
 return !L || (L.maxSampledTexturesPerShaderStage >= 41 && L.maxStorageBuffersPerShaderStage >= 9);
};
function lqErr(e) {
 console.warn('lq setScene', e);
 lqBuild = false;
 lqGiOk = false;
 if (e?.tooLarge) return fail(e.message); /* the scene is too big for the tracer: the next scene change retries */
 if (giBad) return;
 giOff('Live GI is off: this GPU or browser cannot build the GI cache');
}
/* GI off for this session only (giBad, see lqQ); the saved scene keeps its setting */
function giOff(msg) {
 giBad = true;
 lqGiOk = false;
 giObj?.dispose();
 giObj = null;
 lqReset();
 toast(msg);
}
let giObj = null,
 lqGiOk = false,
 lqBuild = false;
const lqGi = () => (giObj ??= ddgi({ renderer, scene, sun, sky: LQSKY, ground: Ht })),
 lqScene = () =>
  (PTQ = PTQ.catch(() => {}).then(wellsIdle).then(treesDone).then(async () => {
   /* treesDone: an opening scene's layers are all built (open queue) before the GI scene is, so no layer lands mid-setScene and GI builds once, not per layer */
   if (!lqOn()) return;
   if (!lqLimitsOk()) return giOff('Live GI is off: this GPU has too few texture / buffer slots (needs 41 / 9)');
   ensurePT();
   lodTr = true;
   applyLOD(pcam);
   lqBuild = true; /* the loop skips Live frames while the tracer's materials are on (loopFn) */
   cardMats(true);
   const fg = allFog();
   fg.forEach(b => ((b.material = b.userData.trace), (b.visible = false))); /* the raster volume material's screen-depth graph can't compile in a compute kernel */
   try {
    await pt.setScene(scene, pcam);
    const ok = lqGi().update(giCamOf(), pt); /* the cache kernel builds its material graphs on first use: do it while the tracer's materials are on, not the raster TSL ones */
    if (lqOn() && ok !== false) lqGiOk = true; /* Live left during the build, or the update did not run: stays off */
   } finally {
    if (!traced()) fg.forEach(b => (b.material = b.userData.raster));
    if (!traced()) cardMats(false);
    lqBuild = false;
    lqCards();
    lodTr = false;
    lodP = null;
    wake = performance.now();
    lqWarm(); /* pipelines, tree levels and DoF built now, while the app waits for lqReady (a no-op when the build failed) */
   }
  })),
 /* 'mat' in Live with GI: the tracer re-reads the materials (vendor/gpt updateMaterials), with its card / impostor materials on like setScene; after any queued build */
 lqMat = () =>
  (PTQ = PTQ.catch(() => {}).then(() => {
   if (!lqOn() || !lqGiOk) return;
   lqBuild = true; /* like lqScene: the loop draws nothing while the tracer's materials are on */
   cardMats(true);
   const fg = allFog();
   fg.forEach(b => ((b.material = b.userData.trace), (b.visible = false)));
   try {
    pt.updateMaterials();
    giObj?.thaw?.(); /* the probes re-trace the new materials */
    giObj?.update(giCamOf(), pt);
   } catch (e) {
    lqErr(e);
   } finally {
    if (!traced()) fg.forEach(b => (b.material = b.userData.raster));
    if (!traced()) cardMats(false);
    lqBuild = false;
    lqCards();
    wake = performance.now();
   }
  })),
 fogOn = scene.fogNode,
 lqFog = () => {
  const w = fogOn; /* Live keeps the editor fogNode: pass() zeroes it per pane with FOGE where the pipe fogs the frame itself (froxel, or the volume fallback) */
  if (scene.fogNode === w) return;
  scene.fogNode = w;
  scene.traverse(o => o.material && [o.material].flat().forEach(m => (m.needsUpdate = true)));
 };
/* three frees a compiled shader and its pipeline the moment nothing uses them. A Live switch swaps the materials' nodes, so the editor's pipelines were freed on Live on and all built again on Live off
   (measured: 28 pipelines, 2.1 of a 3.0 s frozen frame in Fog Grove; 54 s on the 10 km map). Freed ones now stay in three's caches, the oldest go once more than 600 wait */
let pipeKept = null;
function keepPipes() {
 const P = renderer._pipelines;
 if (pipeKept || !P) return;
 pipeKept = new Set();
 const rp = P._releasePipeline.bind(P),
  rg = P._releaseProgram.bind(P),
  hold = x => {
   pipeKept.delete(x);
   pipeKept.add(x);
   for (const o of pipeKept) {
    if (pipeKept.size <= 600) break;
    pipeKept.delete(o);
    if (o.usedTimes === 0) o.cacheKey !== undefined ? rp(o) : rg(o);
   }
  };
 P._releasePipeline = x => (x.isComputePipeline ? rp(x) : hold(x));
 P._releaseProgram = x => (x.stage === 'compute' ? rg(x) : hold(x));
}
function lqSync() {
 const on = lq && mode === 'edit';
 lqUI();
 if (on === lqWas) return;
 lqWas = on;
 keepPipes();
 needleLive(on);
 lqFog();
 if (on && lqQ().gi !== false) {
  ensurePT();
  sched.request('tracer', () => lqScene().catch(lqErr), 'rebuild', 100);
 }
 if (!on) lqGiOk = false;
 lqMats();
 lqCards();
 applyArt(); /* Live shows the art grade like Render: the look is part of the final image */
 if (!on) {
  lqReset();
  scene.environmentIntensity = S.sky.intensity * envK(S);
  bounce.visible = true;
  if (pt) {
   pt.updateEnvironment(); /* the tracer's scene was built (or updated) while Live had the env and the hemisphere stand-in turned down */
   pt.updateLights();
  }
 }
 wake = performance.now();
}
// Live: every perspective pane in Editor shading goes Live (and back)
function setLq(on) {
 const P = structuredClone(PN);
 P.p.forEach(q => (on ? q.sh === 'ed' && q.c !== 'top' && (q.sh = 'live') : q.sh === 'live' && (q.sh = 'ed')));
 if (!on) P.p.forEach(q => delete q.lv); /* Live off: Top panes forget they were Live */
 if (mode !== 'edit') return (PN = normPanes(P)), (lq = on), setMode('edit');
 setPanes(P);
}
async function setMode(m) {
 if (m === mode) return;
 mode = m;
 isoApply();
 crumbUp();
 rPaused = false;
 if (pt) pt.pause = false;
 $('app').classList.toggle('rendering', m === 'render');
 $('mRender').classList.toggle('on', m === 'render');
 lqSync();
 evApply();
 if (m === 'render') {
  await treesDone(); /* the tracer takes the scene as it is: every tree grown */
  if (mode !== 'render') return;
  prevView = tool?.returnView ?? null;
  endTool();
  setPanes(PN);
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
  sched.cancel('rebuild');
  applyLOD(pcam);
  cardMats(true);
   await ptScene().catch(e => {
   if (!e?.tooLarge) throw e;
   return setMode('edit');
  }); /* already reported through fail() */
  t0 = performance.now();
 } else {
  lodP = null;
  PTQ.catch(() => {}).then(() => !traced() && cardMats(false)); /* after a queued tracer build, which needs its card materials on */
  $('hud').textContent = '';
  rViewReset();
  setPanes(prevView ?? PN);
  prevView = null;
  select(sel);
 }
 applyArt();
}
setInterval(async () => {
 if (mode !== 'render' || !pt) return;
 const renderSize = layKey;
 const c = await pt.getSampleCountsAsync?.().catch(() => null);
 if (mode !== 'render' || renderSize !== layKey) return;
 const n = c ? Math.floor(c.avg) : 0,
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
function setPanes(P) {
 PN = normPanes(P);
 if (mode === 'edit') PN.p.forEach(q => q.lv && q.c !== 'top' && (lq && q.sh === 'ed' && (q.sh = 'live'), delete q.lv)); /* a Live pane that went Top and came back is Live again while Live is on */
 localStorage.setItem('fs.panes', JSON.stringify(PN));
 const E = eff(),
  f = E.p[E.f];
 view = f.c;
 active = CAMS[f.c];
 if (mode === 'edit') {
  S.render.live = live();
  const l = visP().some(q => q.sh === 'live' || q.lv); /* a Live pane gone Top (lv) keeps Live on */
  if (l !== lq) (lq = l), lqSync();
 }
 lqUI();
 layout();
 ctlOn();
 tcTo(PR[hovI]?.el ?? sL);
 fogVis();
 liveSync();
 dirty('cam');
 document.querySelectorAll('#views button').forEach(b => b.classList.toggle('on', SPL[E.s] === 1 && b.dataset.v === view));
 document.querySelectorAll('#paneL button').forEach(b => b.classList.toggle('on', b.dataset.s === E.s));
 $('lens').classList.toggle('on', camVis());
 const hv = SURF[hovI];
 if (hv?.matches(':hover') && hv.style.display !== 'none' && !tc.dragging) paneIn(hv); /* keys or a menu gave the pane under the pointer another camera: its controls and hoverCam follow (paneIn keeps a mid-drag control) */
}
// a pane object, or the old view names: one view ('3d' | 'top' | 'cam'), 'split' = top beside the camera. With several panes a name sets the pane under the pointer (or the focused one)
function setView(v) {
 if (typeof v === 'object' && v) return setPanes(v);
 if (v === 'split') return setPanes(fromView('split', PN));
 const P = structuredClone(PN),
  i = SPL[P.s] === 1 ? 0 : hovS && SURF.includes(hovS) && hovS.style.display !== 'none' ? hovS.pane : P.f,
  q = P.p[i];
 if (v !== 'cam' && q.sh === 'render') q.sh = lq ? 'live' : 'ed';
 q.c = v;
 P.f = i;
 setPanes(P);
}
function setPane(i, o) {
 const P = structuredClone(PN),
  q = P.p[i];
 if (o.sh === 'render') P.p.forEach(p => p.sh === 'render' && (p.sh = lq ? 'live' : 'ed')), (q.c = 'cam');
 if (o.c && o.c !== 'cam' && q.sh === 'render') q.sh = lq ? 'live' : 'ed';
 if (o.sh) delete q.lv; /* a shading picked by hand forgets the Live a Top pane remembers */
 Object.assign(q, o);
 P.f = i;
 setPanes(P);
}
const SHT = { ed: 'Fast editor shading', live: 'Real-time near path-traced look', render: 'Path traced, one view at a time (pauses while you work in another view)' };
function paneMenu(i, k, x, y) {
 const q = PN.p[i],
  C = Object.entries(CAMN).map(([c, t], j) => ({ t, k: '120'[j], on: q.c === c, fn: () => setPane(i, { c }) })),
  H = Object.entries(SHN).map(([sh, t]) => ({ t, on: q.sh === sh, off: sh === 'live' && q.c === 'top', tip: SHT[sh], fn: () => setPane(i, { sh }) })),
  S2 = Object.entries(SPLN).map(([s2, t]) => ({ t, on: PN.s === s2, fn: () => setPanes({ ...PN, s: s2 }) }));
 ctxMenu(x, y, k === 'c' ? C : k === 'sh' ? H : [...C, '-', ...H, '-', ...S2]);
}
function paneDrag(e, ax) {
 e.preventDefault();
 document.documentElement.setPointerCapture(e.pointerId); /* keeps the drag outside the window; not on the divider: layout() rebuilds it each move, which would release the capture */
 const o = $('panes').getBoundingClientRect(),
  mv = ev => {
   PN[ax] = Math.min(0.85, Math.max(0.15, ax === 'x' ? (ev.clientX - o.left) / o.width : (ev.clientY - o.top) / o.height));
   layout();
  },
  up = () => (removeEventListener('pointermove', mv), removeEventListener('pointerup', up), removeEventListener('pointercancel', up), setPanes(PN));
 addEventListener('pointermove', mv);
 addEventListener('pointerup', up);
 addEventListener('pointercancel', up);
}
const ctlOn = (on = true) => {
 const u = c => PR.some(q => q.cam === c);
 ctlE.enabled = on && u(ecam);
 ctlT.enabled = on && u(tcam);
 ctlC.enabled = on && u(pcam);
};
// gizmo follows the viewport under the pointer (not mid-drag; the render camera is never moved from its own view)
function tcTo(el) {
 if (tc.dragging || (el.cam === pcam && tc.object === pcam)) return;
 tc.camera = el.cam;
 if (tc.domElement !== el) tc.connect(el);
 tc.showY = el.cam !== tcam || tc.mode !== 'translate';
}
// orbit / fly controls and the gizmo follow the pane under the pointer; a press focuses it
function paneIn(el) {
 hovI = el.pane;
 hoverCam = el.cam === pcam;
 const c = el.cam === ecam ? ctlE : el.cam === tcam ? ctlT : ctlC;
 if (c.domElement !== el && !(c.state > -1)) c.connect(el);
 fitCam(PR[el.pane]);
 tcTo(el);
}
SURF.forEach(el => {
 el.addEventListener('pointerenter', () => paneIn(el));
 el.addEventListener('pointerleave', () => (hoverCam = false));
 el.addEventListener(
  'pointerdown',
  () => {
   if (PN.f === el.pane || !multi() || mode !== 'edit') return;
   PN.f = el.pane;
   view = PN.p[el.pane].c;
   active = el.cam;
   localStorage.setItem('fs.panes', JSON.stringify(PN));
   document.querySelectorAll('#panes .pfr').forEach((f, i) => f.classList.toggle('on', i === el.pane));
  },
  true
 );
});
/* the view direction the LIFE layer was built at: lifeC is a new vector per build (nature.js lifeClear), and between two settles the camera stood still, so a build since the last settle saw the last settle's direction */
let lifeK = null,
 lifeD = null,
 lastD = null;
const camSettled = () => {
 const dv = pcam.getWorldDirection(new THREE.Vector3());
 if (lifeC !== lifeK) {
  lifeK = lifeC;
  lifeD = (lastD ?? dv).clone();
 }
 lastD = dv;
 fogFollow();
 /* view-tier jobs run when the camera settles: the life layer follows the camera past 15 m, and a turn past ~20 deg (the blown-snow veils are baked to the build camera's orientation) */
 if (lifeC && (pcam.position.distanceTo(lifeC) > 15 || (S.snowfall.blow && dv.dot(lifeD) < 0.94))) sched.request('view', lifeQ, 'life.view');
 aimSun();
 if (S.cam.af) applyCam();
 /* the flakes ride with the camera (fog.js snowAt): a rebuild only for a new lens (the build's spread, userData.b.h = tan(fov / 2) * 1.15), else every flake jumped when the camera stopped */
 const sb = snowMesh?.userData.b;
 if (S.snowfall.on && (!sb || Math.abs(sb.h - Math.tan((pcam.fov * Math.PI) / 360) * 1.15) > 1e-4)) buildSnow();
 else snowAt(S.anim.t);
 objs.traverse(o => o.userData.relight?.());
 sched.camSettled();
};
ctlC.addEventListener('change', () => {
 dirty('cam');
 snowAt(S.anim.t); /* the flakes follow the camera while it moves (no-op without snowfall) */
});
ctlC.addEventListener('end', () => {
 camSettled();
 commit();
});
ctlE.addEventListener('end', aimSun); /* a Live pane on the editor camera: the shadow box follows it (aimSun centres on viewCam) */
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
 if (['trees', 'trail', 'scatter', 'prop', 'fence', 'flight', 'birds', 'streets', 'building', 'town'].includes(o?.userData.kind)) build(o);
 if (o === pcam) camSettled();
 if (flyingBirds(o) && curTool === 'move') optsUI();
 commit();
});
let down = null;
$('frame').addEventListener('pointerdown', e => (down = [e.clientX, e.clientY]));
$('frame').addEventListener('pointerup', e => {
 if (!down || Math.hypot(e.clientX - down[0], e.clientY - down[1]) > 4 || tc.dragging || tool || mode === 'render' || e.button || !pick(e)) return;
 const h = hit(objs.children);
 let o = h?.object;
 while (o && o.parent !== objs) o = o.parent;
 if (e.shiftKey && o && mode === 'edit') return toggleMulti(o); // Shift-click adds or removes a layer in the selection
 if (o?.userData.kind === 'trees' && (e.ctrlKey || e.metaKey || (sel === o && selT >= 0))) return selectTree(o, nearT(o, h.point)); // Ctrl-click (Photoshop auto-select) or a click while inside the layer picks one tree
 o ??= hit(flyL.children)?.object.userData.path;
 select(o || null); /* empty space deselects all, focused tree included (Esc or Tab steps back to the layer) */
});
$('frame').addEventListener('dblclick', e => {
 if (mode !== 'edit' || tool || !pick(e)) return;
 const h = hit(objs.children);
 let o = h?.object;
 while (o && o.parent !== objs) o = o.parent;
 if (o?.userData.kind === 'trees') selectTree(o, nearT(o, h.point), true);
});
// ---- focus, isolate and multi-select helpers (view state only: never saved, never in undo; o.visible edits are only H / Alt+H / Shift+H and the Layers eye) ----
function isoOn() {
 return !!sel && sel !== pcam && mode === 'edit' && (selT >= 0 ? isoT : isoL);
}
function picks() {
 return ms.size > 1 ? [...ms] : sel && sel !== pcam ? [sel] : [];
}
function zeroM(m) {
 return new THREE.Matrix4().compose(new THREE.Vector3().setFromMatrixPosition(m), new THREE.Quaternion(), new THREE.Vector3());
}
/* inside one trees layer: every tree but `keep` gets a zero-scale matrix (the originals stay in L.M0), null puts them back; instances belong to trees through L.ti (see builders.trees) */
function isoTrees(o, keep) {
 const all = new Set();
 for (const c of o.children) c.userData.lod?.ms.forEach(m => all.add(m));
 for (const c of o.children) {
  const L = c.userData.lod;
  if (L?.ti) {
   L.M0 ??= L.M;
   L.M = keep == null ? L.M0 : L.M0.map((m, j) => (L.ti[j] === keep ? m : zeroM(m)));
   if (keep == null) delete L.M0;
   L.pl = null;
  } else if (!all.has(c)) {
   /* deadwood and tree wells of the other trees */
   if (keep == null) {
    if ('_iv' in c.userData) {
     c.visible = c.userData._iv;
     delete c.userData._iv;
    }
   } else if (!('_iv' in c.userData)) {
    c.userData._iv = c.visible;
    c.visible = false;
   }
  }
 }
}
function isoRestore() {
 isoHid.forEach((_, o) => o.parent === objs && !o.visible && (o.visible = true));
 isoHid.clear();
 if (isoTr) {
  isoTrees(isoTr, null);
  isoTr = null;
 }
 lodKey = '';
}
function isoApply() {
 const had = isoHid.size > 0 || !!isoTr;
 isoRestore();
 if (isoOn()) {
  for (const o of objs.children)
   if (o !== sel && !ms.has(o) && o.visible) {
    isoHid.set(o, 1);
    o.visible = false;
   }
  if (selT >= 0 && sel.userData.kind === 'trees' && sel.userData.W) {
   isoTrees(sel, selT);
   isoTr = sel;
  }
 }
 (had || isoHid.size || isoTr) && dirty('scene');
 wake = performance.now();
}
function toggleIso() {
 selT >= 0 ? (isoT = !isoT) : (isoL = !isoL);
 isoApply();
 crumbUp();
 outline();
}
function crumbUp() {
 const o = sel,
  tr = o?.userData?.kind === 'trees';
 crumb.set(
  !o || mode !== 'edit'
   ? null
   : ms.size > 1
     ? { multi: ms.size, iso: isoOn() }
     : { name: o === pcam ? 'Camera' : o.name, preset: tr ? o.userData.p.preset : '', N: tr ? (o.userData.W?.length ?? 0) : 0, tree: selT, iso: isoOn() }
 );
}
/* ease the editor orbit camera to a sphere (centre c, radius r), keeping its viewing direction; the top view only moves its pivot */
let frT = 0;
function frameTo(c, r) {
 if (active === tcam) {
  ctlT.target.set(c.x, 0, c.z);
  tcam.position.set(c.x, topY(), c.z);
  return;
 }
 if (active !== ecam) setView('3d'); /* looking through the shot camera: frame in the 3D view, as Blender's Numpad . leaves camera view */
 if (active !== ecam) return;
 const dir = ecam.position.clone().sub(ctlE.target);
 dir.lengthSq() < 1e-6 && dir.set(0, 0.3, 1);
 dir.normalize();
 const d = Math.min(ctlE.maxDistance, Math.max(ctlE.minDistance, 3, Math.min(1500, (r / Math.sin(((ecam.fov || 50) * Math.PI) / 360)) * 1.1))),
  p0 = ecam.position.clone(),
  t0 = ctlE.target.clone(),
  p1 = c.clone().addScaledVector(dir, d),
  t1 = performance.now(),
  id = ++frT;
 const step = () => {
  if (id !== frT) return;
  const u = Math.min(1, (performance.now() - t1) / 380),
   e = 1 - (1 - u) ** 3;
  ctlE.target.lerpVectors(t0, c, e);
  ecam.position.lerpVectors(p0, p1, e);
  wake = performance.now();
  u < 1 && requestAnimationFrame(step);
 };
 step();
}
function frameSel() {
 if (!sel || sel === pcam) return;
 const W = sel.userData.W;
 let c, r;
 if (selT >= 0 && W?.[selT]) {
  const [x, z, rad, h] = W[selT];
  c = new THREE.Vector3(x, H(x, z) + h / 2, z);
  r = Math.max(h * 0.55, rad, 1);
 } else {
  const b = new THREE.Box3();
  if (sel.userData.kind === 'trees' && W?.length)
   for (const [x, z, rad, h] of W) b.expandByPoint(new THREE.Vector3(x - rad, H(x, z), z - rad)).expandByPoint(new THREE.Vector3(x + rad, H(x, z) + h, z + rad));
  else b.setFromObject(sel);
  if (b.isEmpty() || !isFinite(b.min.x + b.max.x + b.min.z + b.max.z)) (c = sel.position.clone()), (r = 6);
  else (c = b.getCenter(new THREE.Vector3())), (r = Math.max(1, b.getSize(new THREE.Vector3()).length() / 2));
 }
 frameTo(c, r);
}
function numView(n, opp) {
 if (n === '7') setView('top');
 else {
  setView('3d');
  const t = ctlE.target,
   d = Math.max(3, ecam.position.distanceTo(t)),
   s = opp ? -d : d;
  ecam.position.set(t.x + (n === '3' ? s : 0), t.y, t.z + (n === '1' ? s : 0));
 }
 selT >= 0 ? selectTree(sel, selT) : select(sel);
}
const treeGid = o => 'layer' + (objs.children.filter(c => c.userData.kind === 'trees').indexOf(o) + 1);
function treeNote(o, i) {
 const N = o.userData.W?.length ?? 0;
 GW?.note?.(N > 1 ? { text: `Tree ${i + 1} shares the ${o.userData.p.preset} settings with ${N - 1} other trees: changes apply to all.`, btn: 'Make this tree unique', on: () => makeUnique() } : null);
}
function stepTree(d) {
 const N = sel?.userData.W?.length ?? 0;
 selT >= 0 && N > 1 && selectTree(sel, (selT + d + N) % N, true);
}
function tabFocus() {
 const o = sel;
 if (o?.userData.kind !== 'trees' || !o.userData.W?.length) return;
 if (selT >= 0) return select(o);
 const i = lastT.get(o.userData.uid);
 selectTree(o, o.userData.W[i] ? i : nearT(o, (active === tcam ? ctlT : ctlE).target), true);
}
function toggleMulti(o) {
 if (!sel || sel === pcam || o === pcam) return select(o);
 const s = new Set(ms.size ? ms : [sel]);
 s.has(o) ? s.delete(o) : s.add(o);
 if (s.size < 2) return select(s.size ? [...s][0] : null);
 select(s.has(o) ? o : [...s].pop());
 s.forEach(x => ms.add(x));
 tc.detach();
 isoApply();
 outline();
 objPanel();
}
function selectAll() {
 const L = objs.children.slice();
 if (!L.length) return;
 select(L[L.length - 1]);
 if (L.length < 2) return;
 L.forEach(x => ms.add(x));
 tc.detach();
 isoApply();
 outline();
 objPanel();
}
/* Solo button: view-only isolate of one layer (the `/` logic); a second click leaves it */
function soloLayer(o) {
 if (sel === o && selT < 0 && isoL) return toggleIso();
 select(o);
 isoL = true;
 isoApply();
 crumbUp();
 outline();
}
function hideKey(others) {
 const T = picks();
 if (!T.length) return;
 isoRestore();
 if (others) objs.children.forEach(o => (o.visible = T.includes(o)));
 else T.forEach(o => (o.visible = false));
 isoApply();
 dirty('scene');
 refreshMarks();
 outline();
 commit();
}
function showAll() {
 isoT = isoL = false;
 isoRestore();
 objs.children.forEach(o => (o.visible = true));
 dirty('scene');
 refreshMarks();
 outline();
 crumbUp();
 commit();
}
/* Shape mode on the focused tree (ui/shapeEdit.js): edits the crown silhouette and the level-1 branches of the layer's species group */
function shapeEnter() {
 const o = sel,
  i = selT;
 if (o?.userData.kind !== 'trees' || i < 0 || !o.userData.W?.[i]) return;
 const nodes = () => groupParts(kindOf(o.userData.p), o.userData.p).nodes,
  N0 = nodes(),
  sil = N0.find(n => n.type === 'tree.silhouette')?.id,
  br = N0.find(n => n.type === 'tree.branchLevel' && (n.params.level ?? 1) === 1)?.id;
 if (!sil || !br) return hint('This tree has no crown to shape');
 const w = o.userData.W[i],
  t = trec(o, i);
 shapeMode.enter({
  THREE,
  parent: overlay,
  dom: $('frame'),
  name: `${o.userData.p.preset ?? o.name} · tree ${i + 1}`,
  N: o.userData.W.length,
  base: [w[0], H(w[0], w[1]), w[1]],
  h: w[3],
  r: w[2],
  sY: w[4] || 1,
  turn: (t?.[3] ?? 0) + o.rotation.y,
  sun: () => (((180 - (S.sun?.azim ?? 0)) % 360) + 360) % 360,
  sil,
  br,
  get: (id, k) => nodes().find(n => n.id === id)?.params[k],
  set: (id, k, v, fin) => {
   editTree(o.userData.p, id, k, v);
   if (!fin) return liveT(o, id);
   build(o);
   syncPx(o);
   commit();
  },
  unique: () => (makeUnique(), shapeEnter(), null),
  /* Show siblings: 3 other shapes of the layer as pale limbs beside this tree (left, right, further right in the side view) */
  siblings: () => {
   const TM = o.userData.TM;
   if (!TM || TM.V < 2) return null;
   const s0 = TM.S[i] < TM.V ? TM.S[i] : 0,
    R = Math.max(w[2], 1) * 2.4,
    grp = new THREE.Group();
   [1, 2, 3].map(d => (s0 + d) % TM.V).filter((s, k, a) => s !== s0 && a.indexOf(s) === k).forEach((s, k) => {
    const g = limbGeo(o.userData.p, o.userData.p.seed + s * 17, TM.hh);
    if (!g) return;
    const m = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ color: 0x9ec5ff, transparent: true, opacity: 0.4, depthWrite: false, fog: false, toneMapped: false })),
     x = w[0] + R * [-1, 1, 2][k];
    m.scale.setScalar(w[3] / (g.boundingBox.max.y || 1));
    m.position.set(x, H(x, w[1]), w[1]);
    m.rotation.y = TM.M && t ? (t[3] ?? 0) : 0;
    grp.add(m);
   });
   return grp;
  },
  view: v => {
   /* Side / Top aim the 3D camera at this tree (the 2D map top view has no tree to draw on) */
   setView('3d');
   if (v === 'free') return;
   const c = new THREE.Vector3(w[0], H(w[0], w[1]) + w[3] * 0.5, w[1]);
   ctlE.target.copy(c);
   ecam.position.copy(c).add(v === 'top' ? new THREE.Vector3(0, 1, 0.01) : new THREE.Vector3(0, 0, 1));
   frameTo(c, Math.max(w[3] * 0.6, w[2], 1)); /* keeps that direction, frames the tree and wakes the render */
  },
  redraw: () => (wake = performance.now()),
  exit: () => hint('Shape mode closed · Ctrl+Tab opens it again')
 });
 hint('Shape mode · 1 Crown · 2 Branch curve · 3 Select branches · Esc leaves');
}
function makeUnique() {
 const o = sel,
  i = selT;
 if (!o || i < 0 || (o.userData.W?.length ?? 0) < 2) return;
 const n = cutTree(o, i, `${o.name} · tree ${i + 1}`);
 n.userData.p.parent = o.userData.uid; /* display only: the Layers panel indents it under its source */
 build(o);
 outline();
 selectTree(n, 0, true);
 commit();
}
export function select(o) {
 shapeMode.on && shapeMode.exit(true);
 const was = selT >= 0;
 if (o !== sel) isoL = false; /* the layer isolate ends with the layer */
 ms.clear();
 selT = -1;
 if (o !== sel) skSel = 0;
 if (o?.userData.p?.sk) Object.assign(SKT, { pr: o.userData.p.sk.pr ?? '', sp: o.userData.p.sk.sp, gn: o.userData.p.sk.gn, fu: o.userData.p.sk.fu, tw: o.userData.p.twigs, snow: o.userData.p.snow, seed: o.userData.p.seed });
 const pv = PLK.includes(sel?.userData?.kind);
 sel = o;
 if (mode === 'edit' && flyingBirds(o) && !flockRoute(o) && !o.userData.p.anchor) {
  anchorFlockAt(o, flockCentre(o));
 }
 selectionGizmo();
 isoApply();
 was && GW?.note?.(null);
 outline(true);
 objPanel();
 if (o) GW?.follow(o.userData?.kind);
 if (curTool === 'move' && (pv || PLK.includes(o?.userData?.kind))) {
  if (painted(o)) B.paint = brushFrom(o);
  toolUI();
 } else if (curTool === 'brush' && isBL(o)) bsUI();
 refreshMarks();
 if (!tool && mode === 'edit') hint(selHint());
 curTool === 'move' && optsUI();
 if (o?.userData.kind === 'trees' && !localStorage.fsTreeHint) {
  localStorage.fsTreeHint = 1; /* shown once, then remembered */
  setTimeout(() => toast('Click selects the brush · double-click a tree to focus it', false, 4000));
 }
}
function selectionGizmo() {
 sel && mode === 'edit' && !tool && !flockRoute(sel) && !(sel === pcam && active === pcam) ? tc.attach(sel) : tc.detach();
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
function selectTree(o, i, fr) {
 if (!o.userData.W?.[i]) return select(o);
 const enter = selT < 0 || sel !== o; /* entering focus: frame the tree, point the graph panel at its group */
 if (sel !== o) select(o);
 selT = i;
 warmTree(o);
 lastT.set(o.userData.uid, i);
 openT.add(o.userData.uid);
 syncPx(o);
 mode === 'edit' && !tool ? tc.attach(tpx) : tc.detach();
 isoApply();
 enter && GW?.follow?.('trees', treeGid(o));
 treeNote(o, i);
 (fr ?? enter) && frameSel();
 outline(true);
 objPanel();
 refreshMarks();
 curTool === 'move' && optsUI();
 hint(`Tree ${i + 1} of ${o.userData.W.length} · drag to move · R turn · S size · Del removes · Esc or Tab back to the layer`);
}
/* live preview while a tree setting is dragged (Shape mode, node cards): one shape is regrown from the dragged node down and drawn at every
 * tree of the layer (each scaled to its own height); build() on release puts the real trees back. A wood node (trunk .. bark) regrows the
 * wood alone (~10 ms: no needles, leaves, snow cover or cones). A foliage node (FOL) grows the whole shape on the first step of a drag, then
 * reruns only that node and swaps its one mesh (needles ~40 ms, leaves ~15). The full regrow of every shape takes 0.5-2.5 s (tools/graph/edit-bench.mjs). */
const WOOD = new Set(['tree.trunk', 'tree.silhouette', 'tree.branchLevel', 'curve.pipeRadius', 'tree.snowLoad', 'tree.stiffness', 'tree.bark']),
 FOL = { 'tree.needles': 'l', 'tree.leaves': 'l', 'tree.snowCover': 's', 'tree.cones': 'co' },
 pvQ = new Map();
let pvRaf = 0;
const liveT = (o, id) => {
 if (!o.userData.TM || o.userData.p.sk?.g || !id) return liveB(o);
 pvQ.set(o, id);
 pvRaf ||= requestAnimationFrame(() => {
  pvRaf = 0;
  pvQ.forEach((id, o) => o.parent && treePreview(o, id));
  pvQ.clear();
 });
};
function pvEnd(o) {
 const g = o.userData.pv;
 if (!g) return;
 o.remove(g);
 g.children.forEach(m => m.geometry.dispose());
 o.children.forEach(c => (c.visible = true));
 o.userData.pv = o.userData.pvC = null;
}
/* the limbs of one shape as a mesh geometry (graph/lib/treeGroups.js growLimbs: no foliage, coarse tubes) */
function limbGeo(p, seed, hh) {
 const w = growLimbs(p, seed, hh);
 if (!w) return null;
 const g = new THREE.BufferGeometry();
 g.setAttribute('position', new THREE.BufferAttribute(w.position, 3));
 g.setAttribute('normal', new THREE.BufferAttribute(w.normal, 3));
 g.setAttribute('uv', new THREE.BufferAttribute(w.uv, 2));
 g.setAttribute('color', new THREE.BufferAttribute(new Float32Array(w.position.length).fill(1), 3));
 g.setIndex(new THREE.BufferAttribute(w.index, 1));
 g.computeBoundingBox();
 return g;
}
function treePreview(o, id) {
 const p = o.userData.p,
  { M, Y, S: SH, V, hh, bc, mats } = o.userData.TM,
  type = groupParts(kindOf(p), p).nodes.find(n => n.id === id)?.type,
  s0 = o === sel && SH[selT] < V ? SH[selT] : 0,
  seed = p.seed + s0 * 17,
  parts = [],
  host = { needleTex, frostTex, twigTex },
  C = o.userData.pvC;
 /* a foliage node dragged again on the same shape: rerun that node alone and swap its mesh's geometry */
 if (FOL[type] && C?.id === id && C.seed === seed && o.userData.pv) {
  const k = FOL[type],
   raw = growNode(p, seed, hh, id),
   v = raw && groupVariant(p, seed, hh, bc, host, { geo: raw, top: C.top });
  const im = C.ims[k],
   g = v?.[k];
  v && ['b', 'l', 's', 'co'].forEach(q => q !== k && v[q]?.dispose());
  if (!im || !g?.attributes.position.count) return g?.dispose();
  im.geometry.dispose();
  im.geometry = g;
  dirty('scene');
  wake = performance.now();
  return;
 }
 const ims = {};
 if (WOOD.has(type)) {
  const g = limbGeo(p, seed, hh);
  if (!g) return;
  parts.push([g, mats.b]);
 } else {
  const v = groupVariant(p, seed, hh, bc, host);
  if (!v) return;
  for (const k of ['b', 'l', 't', 'co', 's']) v[k]?.attributes.position.count && mats[k] && parts.push([v[k], mats[k], k]);
  ['d'].forEach(k => v[k]?.dispose());
  for (const k of ['l', 't', 'co', 's']) v[k] && !mats[k] && v[k].dispose();
 }
 if (!parts.length) return;
 const y = parts[0][0].boundingBox?.max.y || 1,
  L = [],
  k = new THREE.Matrix4();
 M.forEach((ms, s) => s < V && ms.forEach(m => L.push(m.clone().multiply(k.makeScale(Y[s] / y, Y[s] / y, Y[s] / y)))));
 pvEnd(o);
 const grp = new THREE.Group();
 for (const [g, mat, k] of parts) {
  const im = (ims[k] = new THREE.InstancedMesh(g, mat, L.length));
  L.forEach((m, i) => im.setMatrixAt(i, m));
  im.castShadow = im.receiveShadow = true;
  im.frustumCulled = false;
  grp.add(im);
 }
 o.children.forEach(c => (c.visible = false));
 o.userData.pv = grp;
 o.userData.pvC = FOL[type] ? { id, seed, top: Math.max(1, parts[0][0].boundingBox?.max.y || 1), ims } : null;
 o.add(grp);
 dirty('scene');
 wake = performance.now();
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
const shapeStep = (o, d, rnd) => {
 const t = freeze(o)[selT],
  cap = TCAP(o.userData.p);
 t[6] = rnd ? (((t[6] % cap) + 1 + Math.floor(Math.random() * (cap - 1))) % cap) : ((((t[6] % cap) + cap) % cap) + d + cap) % cap;
 build(o);
 syncPx(o);
 outline();
 commit();
};
const shapeNext = o => shapeStep(o, 1);
// the Snow and Size fields of the options bar: the whole layer, or the one tree (its own size)
export function treeQuick() {
 const o = sel,
  p = o.userData.p,
  one = selT >= 0;
 let ch = false;
 const fld = (get, set) => ({
  get v() {
   return get();
  },
  set v(x) {
   set(x);
   ch = true;
   liveB(o);
  }
 });
 return {
  one,
  N: o.userData.W?.length ?? 0,
  snow: fld(
   () => p.snow,
   x => (p.snow = x)
  ),
  size: fld(
   () => (one ? trec(o, selT)[2] : p.scale),
   x => (one ? (freeze(o)[selT][2] = x) : (p.scale = x))
  ),
  sizeR: one ? [0.3, 2.5] : OLIM.trees.scale,
  shape: () => shapeStep(o, 0, true),
  done: () => {
   if (!ch) return;
   ch = false;
   build(o);
   one && syncPx(o);
   objGui?.controllersRecursive().forEach(c => c.updateDisplay());
   commit();
  }
 };
}
function treePanel() {
 const o = sel,
  p = o.userData.p,
  N = o.userData.W?.length ?? 1,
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
 objGui.add(m, 'turn', -180, 180, 1).name('Rotation (°)').onFinishChange(done);
 objGui.add(m, 'lean', -20, 20, 0.5).name('Lean (°)').onFinishChange(done);
 const cap = TCAP(p),
  lab = mk('span', { className: 'tl' }),
  btn = (t, title, fn, off = false) => mk('button', { type: 'button', textContent: t, title, onclick: fn, disabled: off }),
  shown = () => (lab.textContent = `Shape ${(((cur()[6] % cap) + cap) % cap) + 1} of ${cap}`),
  step = (d, rnd) => {
   shapeStep(o, d, rnd);
   shown();
  };
 shown();
 objGui.$children.append(
  mk('div', { className: 'trow' }, [lab, btn('◀', 'Previous shape', () => step(-1)), btn('▶', 'Next shape', () => step(1)), btn('New random shape', 'Pick another random shape for this tree', () => step(0, true))]),
  mk('div', { className: 'acts' }, [
   btn('Shape…', 'Shape mode: draw the crown, the branch curve and adjust branches by height or direction  (Ctrl+Tab)', shapeEnter),
   btn('Make unique', N < 2 ? 'This is the only tree in the layer' : 'Give this tree its own layer and settings (it stays listed under this layer)', makeUnique, N < 2),
   btn('Split into own layer', 'Cut this tree out into its own layer  (Ctrl+Shift+J)', () => detachTree(o, selT), N < 2),
   btn('Delete', 'Delete this tree  (Del)', () => delTree(o, selT))
  ]),
  mk('div', { className: 'tinfo' }, [
   mk('span', { textContent: `${N > 1 ? `Shared with all ${N} trees` : 'Layer settings'}: ${p.preset ?? 'drawn tree'} · snow ${+(p.snow ?? 0.5).toFixed(2)}` }),
   btn('Edit all trees', 'Select the whole layer to change every tree', () => select(o))
  ])
 );
}
crumb.mount($('frame'), { home: () => select(null), layer: () => select(sel), step: stepTree, iso: toggleIso });
// Layers panel: newest on top, eye toggles visibility, double-click renames
const ICON = { trees: '♣', person: '♟', group: '⚇', scatter: '⁂', trail: '∴', fence: '#', flight: '⤳', prop: '⌂', building: '⌂', birds: '⌃', streets: '▤', model: '◆', render: '◫', town: '⌂' },
 EYE =
  '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M2 12s3.5-6.5 10-6.5S22 12 22 12s-3.5 6.5-10 6.5S2 12 2 12z"/><circle cx="12" cy="12" r="2.8"/></svg>';
export function outline(reveal = false) {
 const out = $('out');
 const query = $('layerFilter').value.trim().toLowerCase();
 const layers = objs.children.filter(o => !query || `${o.name} ${KIND[o.userData.kind].name}`.toLowerCase().includes(query));
 const total = objs.children.length;
 $('layerCount').textContent = query ? `${layers.length} of ${total}` : String(total);
 $('lDup').disabled = $('lDel').disabled = !sel || sel === pcam;
 const items = [
  ...(!query || 'camera'.includes(query) ? [[pcam, 'Camera', 'render', -1]] : []),
  ...(() => {
   /* a layer made by Make unique (p.parent = its source layer's uid) is listed indented right under that layer */
   const L = layers.reverse(),
    has = new Set(L.map(o => o.userData.uid)),
    kid = new Map();
   for (const o of L) {
    const q = o.userData.p?.parent;
    if (q != null && q !== o.userData.uid && has.has(q)) kid.set(q, [...(kid.get(q) ?? []), o]);
   }
   const rows = (o, ind) => {
     const n = o.userData.kind === 'trees' ? (o.userData.W?.length ?? 0) : 0,
      op = n > 1 && openT.has(o.userData.uid);
     return [[o, o.name, o.userData.kind, -1, n, op, ind], ...(op ? [...Array(Math.min(n, 300))].map((_, j) => [o, `Tree ${j + 1}`, 'tree', j]) : [])];
    },
    emit = (o, d) => [...rows(o, d), ...(kid.get(o.userData.uid) ?? []).flatMap(c => emit(c, d + 1))];
   return L.filter(o => !has.has(o.userData.p?.parent) || o.userData.p.parent === o.userData.uid).flatMap(o => emit(o, 0));
  })()
 ];
 out.innerHTML = items
  .map(([o, n, k, j, c, op, ind], i) =>
   j >= 0
    ? `<div class="it sub${o === sel && selT === j ? ' sel' : ''}${o.visible ? '' : ' hid'}" data-i="${i}"><b class="eye"></b><i class="ic">♣</i><span>${n}</span></div>`
    : `<div class="it${o === sel ? (selT >= 0 ? ' psel' : ' sel') : ms.has(o) ? ' sel' : ''}${ind ? ' kid' : ''}${o.visible ? '' : ' hid'}" data-i="${i}"><b class="eye" title="Show / hide">${o !== pcam && o.visible ? EYE : ''}</b>${o !== pcam ? `<b class="solo${o === sel && isoL && selT < 0 ? ' on' : ''}" title="Solo: show only this layer (view only, click again to leave)">S</b>` : ''}${c > 1 ? `<b class="tw" title="Show the trees">${op ? '▾' : '▸'}</b>` : ''}<i class="ic">${ICON[k] ?? '•'}</i><span title="Double-click to rename">${esc(n)}</span><em>${c > 1 ? c + ' trees' : k}</em></div>`
  )
  .join('') || '<p class="layer-empty">No matching layers</p>';
 out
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
     isoHid.delete(o); /* a hand toggle wins over the isolate's own hiding */
     o.visible = !o.visible;
     dirty('scene');
     refreshMarks();
     outline();
     commit();
    } else if (e.target.closest('.solo') && o !== pcam) {
     soloLayer(o);
    } else if (e.target.closest('.tw')) {
     const u = o.userData.uid;
     openT.has(u) ? openT.delete(u) : openT.add(u);
     outline();
    } else if (!sp.isContentEditable) e.shiftKey ? toggleMulti(o) : select(o);
   };
   const rename = () => {
    sp.contentEditable = 'true';
    sp.focus();
    getSelection().selectAllChildren(sp);
   };
   if (o !== pcam) {
    sp.ondblclick = rename;
    el.oncontextmenu = e => {
     e.preventDefault();
     ms.has(o) && ms.size > 1 ? 0 : sel === o && selT < 0 || select(o);
     const many = o.userData.kind === 'trees' && (o.userData.W?.length ?? 0) > 1;
     ctxMenu(e.clientX, e.clientY, [
      { t: 'Rename', fn: rename },
      { t: 'Duplicate', fn: () => dup(o) },
      '-',
      { t: 'Isolate', k: '/', fn: () => soloLayer(o) },
      { t: 'Hide others', k: 'Shift+H', fn: hideKey.bind(null, true) },
      '-',
      { t: 'Split trees', off: !many, tip: 'Make every tree of this group its own layer', fn: () => ungroupTrees(o) },
      { t: 'Delete', k: 'Del', fn: deleteSelection }
     ]);
    };
   }
   sp.onblur = () => {
    sp.contentEditable = 'false';
    o.name = sp.textContent.trim() || o.name;
    outline();
    // only the panel title shows the name: a full rebuild here destroyed the dropdown whose click ended the rename, so its pick jumped back
    if (o === sel) {
     $('propT').textContent = o.name + (selT >= 0 ? ` · Tree ${selT + 1}` : '');
     $('props').querySelector('.prh .pt b')?.replaceChildren(o.name);
    }
    commit();
   };
   sp.onkeydown = e => {
    if (e.key === 'Enter') {
     e.preventDefault();
     sp.blur();
    }
   };
  });
 if (!reveal) return;
 const row = out.querySelector('.it.sel') ?? out.querySelector('.it.psel');
 if (!row) return;
 const list = out.getBoundingClientRect();
 const active = row.getBoundingClientRect();
 if (active.top < list.top) out.scrollTop -= list.top - active.top;
 else if (active.bottom > list.bottom) out.scrollTop += active.bottom - list.bottom;
}
$('layerFilter').addEventListener('input', () => {
 $('out').scrollTop = 0;
 outline();
});
$('layerFilter').addEventListener('keydown', e => {
 if (e.key !== 'Escape') return;
 e.preventDefault();
 e.stopPropagation();
 e.target.value = '';
 e.target.blur();
 outline(true);
});

// ---------- GUI ----------
export const gui = new GUI({ container: $('adj') }),
 sync = () => {
  /* only a control whose primitive value moved since the last sync redraws (objects such as colour arrays always do) */
  for (const c of gui.controllersRecursive()) {
   const v = c.getValue();
   if (v === c._sv && (v === null || typeof v !== 'object')) continue;
   c._sv = v;
   c.updateDisplay();
  }
  renderResolutionUI();
  realism();
 };
let objGui = null,
 pkOpen = null,
 pObj = null;
$('props').addEventListener(
 'pointerdown',
 e => {
  if (e.target.tagName === 'SELECT') pkOpen = e.target;
 },
 true
);
$('props').addEventListener('change', () => (pkOpen = null), true);
// every dropdown lets go of focus once picked, so shortcut keys don't land in it as type-ahead
document.addEventListener('change', e => {
 const s = e.target;
 if (s.tagName === 'SELECT') setTimeout(() => document.activeElement === s && s.blur());
});
// mouse clicks on any dropdown open an in-page list instead of the browser's native popup, which refused a second pick for the user; touch and keyboard keep the native picker
let ddTouch = false,
 ddBox = null;
const ddClose = () => {
 ddBox?.remove();
 ddBox = null;
};
document.addEventListener('pointerdown', e => {
 ddTouch = e.pointerType === 'touch';
 if (ddBox && !ddBox.contains(e.target)) ddClose();
}, true);
document.addEventListener('mousedown', e => {
 const s = e.target;
 if (s.tagName !== 'SELECT' || s.disabled || s.id === 'rRes' || ddTouch || e.button) return;
 e.preventDefault();
 if (ddBox?.sel === s) return ddClose();
 ddClose();
 const r = s.getBoundingClientRect(),
  b = (ddBox = document.createElement('div'));
 b.sel = s;
 b.className = 'ddList';
 [...s.options].forEach((o, i) => {
  const it = document.createElement('div');
  it.textContent = o.text;
  it.className = i === s.selectedIndex ? 'on' : '';
  if (o.disabled) it.style.opacity = 0.4;
  else
   it.onclick = () => {
    ddClose();
    if (s.selectedIndex === i) return;
    s.selectedIndex = i;
    s.dispatchEvent(new Event('input', { bubbles: true }));
    s.dispatchEvent(new Event('change', { bubbles: true }));
   };
  b.append(it);
 });
 document.body.append(b);
 const h = Math.min(b.scrollHeight, 360),
  up = r.bottom + h > innerHeight && r.top > innerHeight - r.bottom;
 Object.assign(b.style, { left: r.left + 'px', minWidth: r.width + 'px', maxHeight: h + 'px', top: (up ? r.top - h : r.bottom) + 'px' });
 b.querySelector('.on')?.scrollIntoView({ block: 'nearest' });
}, true);
addEventListener('keydown', e => {
 if (e.key !== 'Escape' || !ddBox) return;
 e.preventDefault();
 e.stopImmediatePropagation();
 ddClose();
}, true);
addEventListener('blur', ddClose);
addEventListener('resize', ddClose);
// Properties header: what is selected, and for a Trees layer the Group | This tree switch
function propHead() {
 const k = sel.userData?.kind ?? 'render',
  N = sel.userData?.W?.length ?? 0,
  one = k === 'trees' && selT >= 0,
  seg = (t, on, fn, off) => {
   const b = mk('button', { textContent: t, onclick: fn, disabled: !!off, title: off ? 'This layer has no placed trees' : '' });
   b.classList.toggle('on', on);
   return b;
  };
 return mk('div', { className: 'prh' }, [
  mk('button', { type: 'button', className: 'prop-back', textContent: one ? '← Back to group' : '← Back to layers', onclick: () => {
   if (mode === 'edit' && (tool || curTool !== 'move')) backToEditor();
   if (one) select(sel);
   else {
    select(null);
    $('pLayers')?.classList.remove('closed');
    $('right') && ($('right').scrollTop = 0);
   }
  } }),
  mk('div', { className: 'pt' }, [mk('i', { className: 'ic', textContent: ICON[k] ?? '•' }), mk('b', { textContent: sel === pcam ? 'Camera' : sel.name }), mk('em', { textContent: k === 'render' ? '' : k })]),
  ...(k === 'trees'
   ? [
      mk('span', { className: 'seg' }, [seg('Group', !one, () => select(sel)), seg('This tree', one, () => selectTree(sel, nearT(sel, ctlE.target), true), !N)]),
      mk('div', { className: 'pi', textContent: one ? `Tree ${selT + 1} of ${N} · ${sel.name}` : `Group · ${N} tree${N === 1 ? '' : 's'}` })
     ]
   : [])
 ]);
}
// Keep the panel order fixed so selecting a layer never moves the other panels.
let psel = null;
function propDock() {
 if (sel && sel !== psel) reveal('props');
 psel = sel;
}
// the tree stand's Shape and Snow & colour folders (also shown greyed under "Group settings" in single-tree mode)
function treeShape(g, p) {
 const a = g.addFolder('Shape'),
  b = g.addFolder('Snow & colour');
 a.add(p, 'preset', PRESETS).name('Species');
 a.add(p, 'scale', ...OLIM.trees.scale, 0.01).name('Size (1 = real)');
 a.add(p, 'vary', ...OLIM.trees.vary, 0.01).name('Size variation');
 a.add(p, 'lean', ...OLIM.trees.lean, 0.5).name('Lean (°)');
 a.add(p, 'twigs', ...OLIM.trees.twigs, 0.05).name('Twig density');
 a.add(p, 'branches', ...OLIM.trees.branches, 0.05).name('Branch density');
 b.add(p, 'snow', 0, 1, 0.01).name('Snow on branches');
 b.addColor(p, 'bark').name('Bark');
 b.add(p, 'leaves').name('Leaves');
 b.addColor(p, 'leaf').name('Leaf colour');
 treeParts(g, p);
}
/* the tree layer's group (graph/lib/treeGroups.js) in the friendly form: a species picker, its few sliders and one swap dropdown per part (crown, foliage, bark) */
function treeParts(g, p) {
 const k = kindOf(p);
 if (!k || !sel) return;
 const o = sel,
  f = g.addFolder('Tree group'),
  redo = () => (build(o), commit(), GW?.refresh());
 f.add({ v: k }, 'v', GROUPS_LIST)
  .name('Group')
  .onChange(v => {
   p.species = v === kindOf({ preset: p.preset }) ? undefined : v;
   delete p.gp;
   delete p.parts;
   redo();
  });
 for (const slot of SLOTS)
  f.add({ v: p.parts?.[slot] || k }, 'v', GROUPS_LIST)
   .name('Swap ' + slot)
   .onChange(v => (swapPart(p, slot, v), redo()));
 const gr = groupParts(k, p);
 for (const e of gr.exposed) {
  const n = gr.nodes.find(m => m.id === e.node),
   d = nodeReg.get(n?.type)?.ins[e.param]?.desc || {};
  f.add({ v: n.params[e.param] }, 'v', d.min ?? 0, d.max ?? Math.max(1, n.params[e.param] * 3), d.step ?? 0.01)
   .name(e.label)
   .onFinishChange(v => (editTree(p, e.node, e.param, v), redo()));
 }
}
/* the house layer's group (graph/lib/houseGroups.js): one swap dropdown per part (shape, walls, roof: take it from another style) and the group's few sliders (edits go to p.gp) */
function houseGroupGui(g, p) {
 if (!sel) return;
 const o = sel,
  own = p.style || 'plasterTown',
  f = g.addFolder('House group'),
  redo = () => (build(o), commit(), GW?.refresh());
 for (const slot of HOUSE_SLOTS)
  f.add({ v: p.parts?.[slot] || own }, 'v', STYLE_IDS)
   .name('Swap ' + slot)
   .onChange(v => (swapHousePart(p, slot, v), redo()));
 const gr = houseParts(p);
 for (const e of gr.exposed) {
  const n = gr.nodes.find(m => m.id === e.node),
   d = nodeReg.get(n?.type)?.ins[e.param]?.desc || {};
  f.add({ v: n.params[e.param] }, 'v', d.min ?? 0, d.max ?? Math.max(1, n.params[e.param] * 3), d.step ?? 0.01)
   .name(e.label)
   .onFinishChange(v => (editHouse(p, e.node, e.param, v), redo()));
 }
}
export function objPanel() {
 // one of the panel's native dropdowns is open on the same object: rebuilding now orphans it and the pick lands on the destroyed select (jumps back); rebuild once it closes
 if (pkOpen?.isConnected && document.activeElement === pkOpen && sel === pObj) {
  const s = pkOpen;
  pkOpen = null;
  s.addEventListener('change', objPanel, { once: true });
  s.addEventListener('blur', objPanel, { once: true });
  return;
 }
 pkOpen = null;
 pObj = sel;
 crumbUp();
 objGui?.destroy();
 objGui = null;
 $('props').querySelector('.prh')?.remove();
 $('propT').textContent = sel ? (sel === pcam ? 'Camera' : sel.name + (selT >= 0 ? ` · Tree ${selT + 1}` : '')) : '';
 propDock();
 if (!sel) return;
 if (ms.size > 1) {
  $('propT').textContent = `${ms.size} layers selected`;
  $('props').append(mk('div', { className: 'prh' }, [mk('div', { className: 'pt' }, [mk('b', { textContent: `${ms.size} layers selected` })])]));
  objGui = new GUI({ container: $('props') });
  objGui.add({ f: deleteSelection }, 'f').name('Delete layers').domElement.title = 'Shortcut: Del';
  return;
 }
 $('props').append(propHead());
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
 const p = sel.userData.p,
  isT = sel.userData.kind === 'trees',
  rotC = (g = objGui) => g.add(rot, 'y', -180, 180, 1).name('Rotation').onFinishChange(re),
  area = (cMax, wMax, dMax, g = objGui) =>
   p.pts
    ? g.add({ b: startPaint }, 'b').name(`Paint more (${p.pts.length} placed)`)
    : (g.add(p, 'count', 1, cMax, 1).name('Count'), g.add(p, 'width', 0, wMax, 1).name('Spread width'), g.add(p, 'depth', 0, dMax, 1).name('Spread depth'));
  if (!isT && !flockRoute(sel)) rotC();
 const f = {
  trees: () => {
   if (p.sk?.g) {
    tdPanel(objGui, sel, o => (build(o), commit()), () => startSketch(sel));
    return;
   }
   if (p.sk) {
    objGui.add(p.sk, 'sp', SKSP).name('Species').onChange(v => (p.preset = v + ' Medium'));
    objGui.add(p.sk, 'gn', 0, 2, 0.05).name('Twistiness');
    objGui.add(p.sk, 'fu', 0.3, 3, 0.05).name('Crown fullness');
    objGui.add(p, 'twigs', ...OLIM.trees.twigs, 0.05).name('Twig density');
    objGui.add(p, 'branches', ...OLIM.trees.branches, 0.05).name('Branch density');
    objGui.add(p, 'snow', 0, 1, 0.01).name('Snow on branches');
    objGui.add(p, 'seed', 1, 999, 1).name('Variation (seed)');
    objGui.add({ s: () => startSketch(sel) }, 's').name('Draw more strokes');
    return;
   }
   treeShape(objGui, p);
   const ly = objGui.addFolder('Layout');
   rotC(ly);
   area(200, 300, 150, ly);
   ly.add(p, 'seed', 1, 999, 1).name('Variation (seed)');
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
   objGui.add(p, 'asset', [...MODELS.keys(), ...MODELS.lazy.keys()]).name('Model');
   objGui.add(p, 'scale', 0.01, 10, 0.01).name('Scale');
   if (modelRig(p.asset)) {
    objGui.add({ e: () => editPose(sel) }, 'e').name('Pose…');
    objGui.add(p, 'pose', { 'As modelled': '', ...POSES }).name('Pose');
    objGui.add(p, 'mirror').name('Mirror');
   }
  },
  scatter: () => {
   objGui.add(p, 'type', ['dry grass', 'reeds', 'branches', 'rocks']).name('Type');
   objGui.add(Object.assign(p, { pattern: p.pattern ?? 'clumps' }), 'pattern', ['clumps', 'ring', 'line']).name('Pattern');
   area(2000, 200, 200);
   objGui.add(p, 'scale', ...OLIM.scatter.scale, 0.01).name('Size');
   objGui.add(p, 'seed', 1, 999, 1).name('Variation (seed)');
   objGui.add(p, 'snow', 0, 1, 0.01).name('Snow cover');
   objGui.addColor(p, 'color').name('Colour');
  },
  prop: () => {
   objGui
    .add(p, 'type', PROPS)
    .name('Type')
    .onFinishChange(() => setTimeout(objPanel));
   objGui.add(p, 'scale', ...OLIM.prop.scale, 0.01).name('Size (1 = real)');
   objGui.add(p, 'seed', 1, 999, 1).name('Variation (seed)');
   objGui.add(p, 'snow', 0, 1, 0.01).name('Snow cover');
   if (p.type === 'lamp post') objGui.add(Object.assign(p, { light: !!p.light }), 'light').name('Light on');
  },
  streets: () => {
   objGui.add(p, 'era', ['old', 'modern', 'mixed']).name('Era');
   objGui.add(p, 'layout', ['cross', 'lane', 'avenue']).name('Layout');
   objGui.add(p, 'seed', 1, 999, 1).name('Variation (seed)');
   objGui.add(p, 'snow', 0, 1, 0.01).name('Snow cover');
   objGui.add(p, 'lamps').name('Lamps');
   objGui.add(p, 'light').name('Lamps lit');
   objGui.add(p, 'furniture').name('Furniture');
   objGui.add(p, 'density', 0.2, 3, 0.05).name('Furniture density');
   objGui.add(p, 'houses').name('Demo houses');
  },
  building: () => {
   const rb = () => setTimeout(objPanel);
   objGui.add(p, 'style', STYLE_IDS).name('Style').onFinishChange(rb);
   objGui.add(p, 'shape', ['auto', 'rect', 'L', 'T', 'U']).name('Footprint');
   objGui.add(p, 'floors', 0, 5, 1).name('Floors (0 = from style)');
   objGui.add(p, 'roof', ['auto', ...ROOF_TYPES]).name('Roof');
   objGui.add(p, 'seed', 1, 999, 1).name('Variation (seed)');
   objGui.add(p, 'snow', 0, 1, 0.01).name('Snow cover');
   objGui.add(p, 'party', 0, 15, 1).name('Shared walls');
   objGui.add({ r: () => startDraw(sel) }, 'r').name(p.fp ? 'Redraw outline' : 'Draw outline');
   if (p.fp) objGui.add({ r: () => (delete p.fp, build(sel), commit(), rb()) }, 'r').name('Clear outline');
   /* the whole design (style, outline, swapped parts, node edits) as a place brush under "Yours": each stamp gets the next seed, so copies vary. null clears a part when the brush is applied to another house */
   objGui.add({ r: () => newBR({ name: sel.name || 'My house', kind: 'place', obj: 'building', p: { ...structuredClone(p), fp: p.fp ?? null, parts: p.parts ?? null, gp: p.gp ?? null } }, 'Name for your house design') }, 'r').name('Save as brush');
   houseGroupGui(objGui, p);
  },
  birds: () => {
   const o = sel;
   objGui.add({ kind: p.kind }, 'kind', ['perched', 'flying']).name('Kind').onFinishChange(kind => {
    p.kind = kind;
    if (kind === 'flying' && !flockRoute(o)) anchorFlockAt(o, new V3(o.position.x, Ht(o.position.x, o.position.z) + p.alt, o.position.z));
    else {
     ground(o);
     build(o);
    }
    select(o);
    commit();
   });
   objGui.add(p, 'species', Object.keys(SPECIES)).name('Species');
   objGui.addColor(p, 'tint').name('Plumage tint');
   objGui.add(p, 'count', ...OLIM.birds.count, 1).name('Count');
   objGui.add(p, 'spread', ...OLIM.birds.spread, 1).name('Flock spread (m)');
   const advanced = objGui.addFolder('Advanced').close();
   advanced.add(p, 'seed', 1, 999, 1).name('Variation (seed)');
   if (!flyingBirds(o)) return;
   if (!flockRoute(o)) advanced.add(p, 't', ...OLIM.birds.t, 0.1).name('Pose time (s)');
   advanced.add(p, 'pace', ...OLIM.birds.pace, 0.01).name('Speed (× normal)');
   if (flockRoute(o)) advanced.add(p, 'follow', ...OLIM.birds.follow, 0.01).name('Follow strength');
  },
  town: () => {
   objGui.add(p, 'era', ['old', 'modern', 'mixed']).name('Era');
   if (p.era === 'mixed') objGui.add(p, 'coreR', 20, Math.max(40, p.radius), 1).name('Old core radius (m)');
   objGui.add(p, 'radius', ...OLIM.town.radius, 1).name('Radius (m)');
   objGui.add(p, 'cells', ...OLIM.town.cells, 1).name('Districts');
   objGui.add(p, 'wall').name('City wall');
   objGui.add(p, 'gates', 1, 8, 1).name('Gates');
   objGui.add(p, 'lanes', 0, 1, 0.01).name('Lanes');
   objGui.add(p, 'streetW', 3, 12, 0.5).name('Street width (m)');
   objGui.add(p, 'seed', 1, 999, 1).name('Variation (seed)');
   const o = sel; /* a proxy object, so this change skips the rebuild (onFinishChange rebuilds only when e.object === p) */
   objGui.add({ get light() { return p.light ?? 'auto'; }, set light(v) { p.light = v; townLit(o); dirty('scene'); } }, 'light', ['auto', 'on', 'off']).name('Lights (auto = at dusk)');
   objGui.add({ r: () => startDraw(sel) }, 'r').name('Draw boundary');
   objGui.add({ r: () => bakeTown(sel) }, 'r').name('Bake to buildings');
  },
  fence: () => {
   objGui.add(p, 'style', FENCES).name('Style');
   objGui.add(p, 'height', ...OLIM.fence.height, 0.01).name('Post height (m)');
   objGui.add(p, 'spacing', ...OLIM.fence.spacing, 0.1).name('Post spacing (m)');
   objGui.add(p, 'seed', 1, 999, 1).name('Variation (seed)');
   objGui.add(p, 'snow', 0, 1, 0.01).name('Snow cover');
   objGui.add({ r: () => startDraw(sel) }, 'r').name('Redraw path');
  },
  flight: () => {
   objGui.add(p, 'loop').name('Loop');
   if (p.path?.length) {
    const pf = objGui.addFolder('Point heights above the snow (m)');
    p.path.forEach((q, i) => pf.add(q, 2, 2, 300, 1).name('Point ' + (i + 1)));
    pf.onFinishChange(re);
   }
  },
  trail: () => {
   p.path || objGui.add(p, 'length', 2, 120, 1).name('Length (m)');
   objGui.add(p, 'walkers', 1, 4, 1).name('Walkers');
   objGui.add(p, 'stride', ...OLIM.trail.stride, 0.01).name('Stride (m)');
   objGui.add(p, 'wander', ...OLIM.trail.wander, 0.01).name('Wander');
   objGui.add(p, 'seed', 1, 999, 1).name('Variation (seed)');
   objGui.addColor(p, 'color').name('Print shade');
   objGui.add(p, 'depth', 0.02, 0.3, 0.005).name('Snow depth (m)');
   objGui.add(p, 'drag', 0, 1, 0.01).name('Trench depth');
   objGui.add(p, 'age', 0, 1, 0.01).name('Age (fresh → old)');
   objGui.add({ r: () => startDraw(sel) }, 'r').name(p.path ? 'Redraw path' : 'Draw a path for it');
   if (p.path) objGui.add({ f: () => figAtEnd(sel) }, 'f').name('Figure at trail end');
  }
 };
 f[sel.userData.kind]();
 /* the long flat lists: the most used controls stay up top, the rest fold into a closed "More…" (controls themselves unchanged) */
 {
  const MAIN = {
   building: ['Style', 'Footprint', 'Floors (0 = from style)', 'Roof', 'Snow cover'],
   streets: ['Era', 'Layout', 'Snow cover', 'Lamps lit', 'Furniture'],
   town: ['Era', 'Old core radius (m)', 'Radius (m)', 'Districts', 'Lights (auto = at dusk)', 'Draw boundary', 'Bake to buildings'],
   trail: ['Length (m)', 'Walkers', 'Snow depth (m)', 'Redraw path', 'Draw a path for it', 'Figure at trail end']
  }[sel.userData.kind];
  const rest = MAIN && objGui.controllers.filter(c => !MAIN.includes(c._name));
  if (rest?.length > 2) {
   const more = objGui.addFolder('More…').close();
   /* lil-gui 0.21 has no reparent: detach the controller and attach it to the folder the way its constructor does */
   rest.forEach(c => {
    for (const k of ['children', 'controllers']) c.parent[k].splice(c.parent[k].indexOf(c), 1);
    c.parent = more;
    more.children.push(c);
    more.controllers.push(c);
    more.$children.appendChild(c.domElement);
   });
  }
 }
 if (isBL(sel) && sel.userData.p.pts)
  objGui.add({ s: () => newBR(brushFrom(sel), "Save this layer's look as brush preset") }, 's').name('Save as brush preset…');
 else if (['trees', 'scatter', 'person', 'prop', 'building'].includes(sel.userData.kind))
  objGui
   .add(
    {
     s: () => newBR({ name: sel.name, kind: 'place', obj: sel.userData.kind, p: structuredClone(sel.userData.p), rot: 0 }, 'Save this object as a place preset')
    },
    's'
   )
   .name('Save as place preset…');
 objGui.onFinishChange(e => {
   if (e.object === p && flyingBirds(sel) && p.anchor && !flockRoute(sel)) anchorFlock(p);
  if (e.object === p || e.object === p.sk) re();
  commit();
 });
}
export const dup = o => {
 if (!o?.userData.kind) return;
 select(
  addObj(
   o.userData.kind,
   { ...structuredClone(o.userData.p), ...(o.userData.p.id && { id: fid() }) },
    [o.position.x + 3, o.position.y, o.position.z],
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
 tf.add(EV, 'on').name('Elevation map').onChange(evApply).listen().domElement.title = 'Shortcut: H';
 tf
  .add(EV, 'step', { auto: 0, '0.5 m': 0.5, '1 m': 1, '2 m': 2, '5 m': 5, '10 m': 10 })
  .name('Contour spacing')
  .onChange(() => EV.on && drawElev());
 tf
  .add(S.terrain, 'tex', ...LIM.terrain.tex, 0.05)
  .name('Snow texture')
  .onChange(() => {
   snowLook();
   dirty('mat');
  }); /* the settling bump (scaled by tex) is rebuilt on release: tf.onFinishChange re() */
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
 tf.onFinishChange(e => e.property === 'tex' && re()); /* the elevation map and contour spacing are an overlay: no terrain rebuild */
 const sn = w.addFolder('Sun');
 sn.add(S.sun, 'elev', ...LIM.sun.elev, 0.5).name('Sun height (°)');
 sn.add(S.sun, 'azim', 0, 360, 1).name('Sun direction (°)');
 sn.add(S.sun, 'intensity', ...LIM.sun.intensity, 0.01).name('Sun strength');
 sn.addColor(S.sun, 'color').name('Sun colour');
 sn.onChange(applySun);
 const cl = w.addFolder('Clouds');
 cl.add(S.clouds, 'cover', ...LIM.clouds.cover, 0.01).name('Cloud cover (0 = off)');
 cl.add(S.clouds, 'dark', ...LIM.clouds.dark, 0.01).name('Storm darkness');
 cl.add(S.clouds, 'streak', ...LIM.clouds.streak, 0.01).name('Long-exposure streaks');
 cl.add(S.clouds, 'dir', 0, 360, 1).name('Cloud direction (°)');
 cl.onChange(applyClouds);
 cl.close();
 const fg = w.addFolder('Fog volume');
 logSlider(fg.add(FV, 'm', 3, 10000, 0.1)).name('Visibility (m)'); /* half of the slider is 3-50 m */
 fg.onChange(() => world.atmosphere('fog'));
 const wf = w.addFolder('Wind');
 wf.add(S.wind, 'sway', ...LIM.wind.sway, 0.05).name('Tree sway (0 = off)').onFinishChange(swaySync);
 wf.add(S.wind, 'strength', ...LIM.wind.strength, 0.05).name('Wind strength').onChange(applySwayWind);
 wf.add(S.wind, 'dir', -180, 180, 1).name('Wind direction (°)').onChange(applySwayWind).onFinishChange(() => S.world.on && worldChanged(false, true));
 wf.add(S.wind, 'keys', 1, 9, 2).name('Motion-blur samples (1 = off)').onFinishChange(() => dirty('scene'));
 wf.close();
 worldGui(w, freezeWorld);
 const sf = w.addFolder('Snowfall');
 FEATURES.forEach(f => f.gui?.snowfall?.(sf, S.snowfall));
 sf.onFinishChange(() => {
  world.atmosphere('snow');
  lifeQ();
 });
 const nd = w.addFolder('Nature details'),
  N_ = S.nature;
 nd.add(N_, 'amount', ...LIM.nature.amount, 0.01).name('Amount');
 FEATURES.forEach(f => f.gui?.nature?.(nd, N_));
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
  .name('Re-roll animal tracks');
 nd.close();
 const c = gui.addFolder('Camera');
 c.add(S.cam, 'focal', ...LIM.cam.focal, 1).name('Focal length (mm)');
 c.add(S.cam, 'fStop', ...LIM.cam.fStop, 0.1).name('Aperture (f-stop)');
 c.add(SHUTTER, 'v', SHUTTERS).name('Shutter speed (motion blur)');
 c.add(S.cam, 'mbPrev').name('Preview motion blur');
 c.add(S.cam, 'focus', 0.3, 400, 0.01).name('Focus distance (m)');
 c.add(S.cam, 'af').name('Autofocus centre');
 c.add(S.cam, 'eye', ...LIM.cam.eye, 0.01).name('Walk eye height (m)');
 c.add(S.cam, 'blades', ...LIM.cam.blades, 1).name('Aperture blades (bokeh shape)');
 c.add(S.cam, 'aspect', ['3:2', '4:5', '1:1', '16:9', '2:3', '21:9', ...(S.cam.aspect.match(/^(3:2|4:5|1:1|16:9|2:3|21:9)$/) ? [] : [S.cam.aspect])])
  .name('Aspect ratio')
  .onChange(layout);
 c.onChange(applyCam);
 const r = gui.addFolder('Render (path traced)');
 r.add(S.render, 'samples', 0, 4096, 16).name('Samples (0 = keep going)');
 const ra = r.addFolder('Advanced');
 ra.add(S.render, 'bounces', ...LIM.render.bounces, 1).name('Light bounces');
 ra.add(S.render, 'fogBounces', ...LIM.render.fogBounces, 1).name('Fog bounces');
 r.add(S.render, 'noise', NOISE).name('Noise limit (adaptive)').onChange(applyRender);
 r.add(S.render, 'draft').name('Draft mode (faster, rougher)');
 ra
  .add(S.render, 'filter', ...LIM.render.filter, 0.05)
  .name('Edge softness (px)')
  .onChange(v => {
   PXF.value = v;
   pt?.reset();
  });
 r.add(S.render, 'edAO')
  .name('Contact shading while editing (AO)')
  .onChange(() => dirty('cam'));
 r.add(S.render, 'lod')
  .name('Simplify far objects (LOD)')
  .onChange(() => {
   lodP = null;
   dirty('scene');
  });
 r.add(S.render, 'res', 0.5, 2, 0.25).name('Preview sharpness (× screen)');
 ra.add(S.render, 'speed', 16, 200, 1).name('GPU time per frame (ms)');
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
 ).name('Exposure (stops)');
 /* EV 0 = the default 1.6 */ r.add(S.render, 'tone', ['AgX', 'ACESFilmic', 'Neutral']).name('Tone mapping');
 r.add(S.render, 'denoise').name('AI denoise').onChange(setDenoise);
 r.onFinishChange(applyRender);
 const lg = gui.addFolder('Live quality');
 const LQC = {};
 /* Slow device: the passes it forces (LOW.q) are greyed out, they no longer follow the checkbox */
 const lqLowUI = () => Object.entries(LQC).forEach(([k, c]) => c.enable(!(LOW.on && k in LOW.q)));
 const LQG = new Proxy({}, { get: (_, k) => S.render.lq[k], set: (_, k, v) => ((S.render.lq[k] = v), true) }); /* S.render.lq is replaced on load: bind through S */
 for (const [k, n] of [['ssgi', 'Bounce light + soft shadows (GI, AO)'], ['ssr', 'Reflections (water, ice)'], ['planar', 'Planar water reflections'],['vol', 'Volumetric fog + sun shafts'], ['bloom', 'Bloom'], ['sparkle', 'Snow sparkle'], ['gi', 'Bounce light probes (GI)'], ['froxel', 'Fast fog (froxel)'], ['dof', 'Depth of field + motion blur'], ['sharpen', 'Sharpen'], ['contact', 'Contact shadows'], ['fogblur', 'Soft fog scatter']])
  LQC[k] = lg.add(LQG, k).name(n).onChange(() => (k === "gi" && (giBad = false), lqReset(), lqMats())) /* re-ticking GI retries after a failure */;
 lg.add(LQG, 'scale', ...LIM.render.lq.scale, 0.25).name('Effects resolution (×)').onFinishChange(lqReset); /* on release: every step of the drag rebuilt all pipelines */
 lg.add(LOW, 'on').name('Slow device (this computer only)').onChange(() => {
  lowApply();
  lqLowUI();
 });
 lqLowUI();
 lg.close();
 const a = gui.addFolder('Art finish');
 a.add(S.art, 'preset', Object.keys(ART))
  .name('Look')
  .onChange(v => {
   Object.assign(S.art, ART[v]);
   applyArt();
   sync();
  });
 a.add(S.art, 'inEditor').name('Show while editing');
 a.add(S.art, 'mono', 0, 1, 0.01).name('Black & white');
 a.add(S.art, 'filter', ['none', ...Object.keys(BW)]).name('B&W lens filter');
 a.add(S.art, 'sepia', ...LIM.art.sepia, 0.01).name('Warmth');
 a.add(S.art, 'contrast', ...LIM.art.contrast, 0.01).name('Contrast');
 a.add(S.art, 'pivot', ...LIM.art.pivot, 0.01).name('Contrast centre');
 a.add(S.art, 'hiCon', ...LIM.art.hiCon, 0.01).name('Highlight contrast');
 a.add(S.art, 'bright', ...LIM.art.bright, 0.01).name('Brightness');
 a.add(S.art, 'lift', ...LIM.art.lift, 0.01).name('Raise black level');
 a.addColor(S.art, 'tint').name('Colour toning');
 a.add(S.art, 'tintAmt', ...LIM.art.tintAmt, 0.01).name('Colour toning amount');
 grainC = a.add(S.art, 'grain', grainMin(), LIM.art.grain[1], 0.01).name('Grain');
 a.add(S.art, 'vignette', ...LIM.art.vignette, 0.01).name('Vignette');
 a.add(S.art, 'glare', ...LIM.art.glare, 0.01).name('Lamp glare (Live)');
 const aa = a.addFolder('Advanced');
 aa.add(S.art, 'paper', 0, 1, 0.01).name('Paper texture');
 aa.close();
 a.onChange(applyArt);
 [tf, sn, sf, r].forEach(f => f.close());
 gui.onFinishChange(() => commit());
 /* Adjustments search: filters every folder by label, opens folders holding a match; empty restores the open state */
 {
  const inp = document.createElement('input'),
   saved = new Map(),
   walk = (f, q) => {
    let n = 0;
    for (const c of f.controllers) {
     const ok = !q || c._name.toLowerCase().includes(q) || f._title.toLowerCase().includes(q);
     c.show(ok);
     n += ok;
    }
    for (const g of f.folders) n += walk(g, q);
    if (f !== gui) {
     if (q && !saved.has(f)) saved.set(f, !f._closed);
     f.show(!q || n > 0);
     if (q) f.open(n > 0);
     else if (saved.has(f)) f.open(saved.get(f));
    }
    return n;
   };
  inp.type = 'search';
  inp.id = 'adjSearch';
  inp.placeholder = 'Search settings…';
  inp.title = 'Filter every setting by name';
  inp.addEventListener('input', () => {
   const q = inp.value.trim().toLowerCase();
   walk(gui, q);
   if (!q) saved.clear();
  });
  inp.addEventListener('keydown', e => {
   e.stopPropagation();
   if (e.key === 'Escape') {
    inp.value = '';
    inp.dispatchEvent(new Event('input'));
    inp.blur();
   }
  });
  gui.domElement.before(inp);
  /* folders rebuilt later (World Graph after undo, a preset load) get the current filter too */
  let reF = 0;
  new MutationObserver(() => inp.value.trim() && !reF && (reF = requestAnimationFrame(() => ((reF = 0), walk(gui, inp.value.trim().toLowerCase()))))).observe(gui.domElement, { childList: true, subtree: true });
 }
}

// ---------- scene presets: SCENES lives in src/scenes.js ----------
/* camera on the ground H (pcam/ecam heights are relative); re-run once the world publishes, since H changes then */
function placeCam(cam) {
 const [x, y, z, tx, ty, tz] = cam;
 pcam.position.set(x, y + Ht(x, z), z);
 ctlC.target.set(tx, ty + Ht(tx, tz), tz);
 pcam.lookAt(ctlC.target);
 ecam.position.set(x + 25, y + 18 + Ht(x, z), z + 30);
 ctlE.target.copy(ctlC.target);
}
let pendScene = null, /* the last loaded scene, until the macro world publishes (the world is built 600 ms later) */
 aimed = false; /* applyState of a scene turned toward the published world (reseatScene): that world stays, nothing waits for it */
let applied = false; /* no scene picked yet (boot, home open): the loop draws nothing and nothing is planted */
function applyState(st, keepHist) {
 /* keepHist: stay one undoable step instead of starting a new history */
 applied = true;
 endTool();
 if (anim.playing) anim.pause(); /* a playing timeline would move the old scene's keys over the new one */
 if (lqWas) lqGiOk = false; /* Live: the GI cache is the old scene's until lqScene rebuilds it */
 if (lqWas && !keepHist) giObj?.reset?.(); /* a real scene open: every probe restamped */
 if (!keepHist) {
  $('layerFilter').value = '';
  $('out').scrollTop = 0;
 }
 objs.children.slice().forEach(del);
 const sg = shapesFrom();
 NTH = st?.objs?.reduce?.((n, o) => n + (o?.[0] === 'trees' ? (o[1]?.pts?.length ?? o[1]?.count ?? 0) : 0), 0) ?? 0; /* the whole scene's tree count, known before its layers are built */
 const d = DEF();
 if (!st || typeof st !== 'object') st = {};
 st = {
  ...st,
  objs: (Array.isArray(st.objs) ? st.objs : []).filter(o => Array.isArray(o) && KIND[o[0] === 'figure' ? 'person' : o[0]] && o[1] && typeof o[1] === 'object'),
  cam: Array.isArray(st.cam) && st.cam.length > 5 ? st.cam : SCENES['Return Home'].cam
 };
 if (!st.u)
  st = { ...st, objs: st.objs.map(o => (o[0] === 'trees' ? [o[0], { ...o[1], scale: Math.min(2, (o[1].scale ?? 0.45) / 0.45) }, ...o.slice(2)] : o)) };
 ROOF_LOD.at[0] = [st.cam[0], st.cam[2], ROOF_LOD.at[0][2], ROOF_LOD.at[0][3]]; /* fine roof snow around the scene's saved camera (build time only) */
 GW?.load(st);
 for (const k in d) k === 'graph' ? (S.graph = '') : Object.assign(S[k], d[k], st.s?.[k] || {});
 S.render.lq = { ...d.render.lq, ...st.s?.render?.lq }; /* a save without newer Live keys keeps their defaults (the assign above is shallow) */
 clampS(...Object.keys(d));
 const arr = x => (Array.isArray(x) ? structuredClone(x) : []);
 S.shots = arr(st.s?.shots);
 S.anim.keys = arr(st.s?.anim?.keys);
 const wv = aimed ? -1 : S.world.on || MF.M ? MF.ver : -1; /* the world this scene stands on publishes later: its rebuild builds the terrain then */
 openQueue(wv);
 wv < 0 && buildTerrain();
 GW?.synced();
 st.objs.forEach(o => addObj(...o));
 GW?.synced(); /* the tree layers' graph nodes exist only now */
 NTH = 0;
 const birds = () => objs.children.filter(o => o.userData.kind === 'birds').forEach(build);
 birds(); /* perched birds read the trees layers, which may come later in the list, and grow in the workers: again once they are in */
 TB.size && treesDone().then(birds);
 treesDone().then(() => (trimCaches(shapesPrune(sg)), impRelease())); /* the last scene's tree shapes, cached geometry, BVHs and impostor bake meshes go */
 placeCam(st.cam);
 world.sky('both');
 world.atmosphere('fog');
 applyRender();
 applyCam();
 world.atmosphere('snow');
 applyArt();
 layout();
 sync();
 setPanes(legacyPanes(st));
 const [, , , tx, , tz] = st.cam;
 ctlT.target.set(tx, 0, tz);
 tcam.position.set(tx, topY(), tz);
 tcam.zoom = 1;
 tcam.updateProjectionMatrix();
 select(null);
 renderShots();
 keepHist || resetHist();
 commit();
 if (aimed) return;
 pendScene = S.world.on || MF.M ? structuredClone(st) : null; /* a copy: reseatScene edits it, and presets come straight from SCENES */
 worldChanged();
}
/* world published after a scene load: objects were re-grounded by buildTerrain (wireMacro rebuild); the camera, and an aimWorld scene, follow */
const reseatScene = () => {
 const st = pendScene;
 pendScene = null;
 if (!st) return;
 if (st.aimWorld && macro.S) {
  st.aimWorld = false;
  st.s = { ...st.s, world: { ...S.world, ...st.s?.world, wx: S.world.wx, wz: S.world.wz } };
  if (aimWorld(st, macro.S.M, macro.H)) {
   aimed = true;
   try {
    return applyState(st, true);
   } finally {
    aimed = false;
   }
  }
 }
 placeCam(st.cam);
 pcam.updateMatrixWorld();
 dirty('scene');
};
/* "Generate world": unedited frozen tree layers out, the macro rule's window layers in (forest.js freezeWindowTrees) */
function freezeWorld() {
 const cur = objs.children.map(o => [o.userData.kind, o.userData.p, o.position.toArray(), o.rotation.y, o.scale.x]);
 const next = freezeWindowTrees(cur);
 objs.children.slice().forEach((o, i) => next.includes(cur[i]) || del(o));
 next.filter(o => !cur.includes(o)).forEach(o => addObj(...o));
 commit();
}
const serialize = () => ({
 u: 2,
 s: { ...structuredClone(S), graph: '' },
 graph: GW?.pack(),
 cam: [...pcam.position.toArray(), ...ctlC.target.toArray()].map((v, i) =>
  i % 3 === 1 ? v - Ht(i < 3 ? pcam.position.x : ctlC.target.x, i < 3 ? pcam.position.z : ctlC.target.z) : v
 ),
 objs: objs.children.map(o => [o.userData.kind, o.userData.p, o.position.toArray(), o.rotation.y, o.scale.x])
});
// a loaded scene shows its camera: keep the pane layout when it has a camera pane (else one camera view, or the saved old `view`); a saved S.render.live (trace preview) opens a Render pane
function legacyPanes(st) {
 const P = st.view ? fromView(st.view, PN) : PN.p.slice(0, SPL[PN.s]).some(q => q.c === 'cam') ? structuredClone(PN) : fromView('cam', PN),
  v = P.p.slice(0, SPL[P.s]),
  r = v.some(q => q.sh === 'render');
 if (S.render.live && !r) (v.find(q => q.c === 'cam') ?? v[0]).sh = 'render';
 return P;
}
// New scene (src/home.js, src/ui/newdlg.js): the dialog hands over a spec ({ type: 'preset' | 'forest' | 'inspire' | 'blank', ... }); one applyState builds it, with a fresh history.
// Inspire (src/inspire.js): seed + mood -> a framed scene
/* in the macro world keep the world on; aim: turn the shot toward its most layered skyline (inspire.js aimWorld; only for Inspire scenes, as it does not turn rivers or paths). A no-op without the world */
const inWorld = (st, aim = false) => {
 if (S.world.on && macro.S) {
  st.s.world = { ...S.world };
  if (aim) aimWorld(st, macro.S.M, macro.H);
 }
 return st;
};
/* New scene with a world size (m): the world is built first so the scene can aim at it; 0 turns it off */
const enterWorld = async size => {
 if (!size) return void (S.world.on = false);
 if (S.world.size !== size) S.world.wx = S.world.wz = null;
 S.world.on = true;
 S.world.size = size;
 await buildWorld();
 /* a build already queued (worldChanged's 600 ms timer) can take over from this one: wait for whichever finishes (a new world size builds its grid in a worker: a minute or more on a slow machine) */
 for (let i = 0; i < 1200 && !macro.S && S.world.on; i++) await new Promise(r => setTimeout(r, 250));
};
const doInspire = (seed, mood) => {
 const st = inspire(seed, { mood }),
  a = st.s.art.preset;
 st.s.art = { preset: a, ...ART[a] };
 inWorld(st, true);
 sceneName = 'Inspired ' + seed + ' · ' + st.mood;
 applyState(st);
 toast(st.mood + ', seed ' + seed);
};
// Random forest (src/gen/forest.js): the landform and water are built first so the generator can read the heights, then one applyState.
// keep: one undoable step inside the open scene (the dev hook); otherwise a new history
const growForest = (seed, o, keep = true) => {
 const t0 = performance.now();
 objs.children.slice().forEach(del);
 Object.assign(S.terrain, DEF().terrain, forestTerrain(seed, o));
 buildTerrain();
 const t1 = performance.now(),
  st = forest(seed, o, { H, wd: (x, z) => GT.wd(x, z), rpts: () => GT.rpts() }),
  a = st.s.art.preset;
 st.s.art = { preset: a, ...ART[a] };
 inWorld(st);
 sceneName = 'Forest ' + seed;
 const t2 = performance.now();
 applyState(st, keep);
 return { ...st.info, terrainMs: Math.round(t1 - t0), genMs: Math.round(t2 - t1), buildMs: Math.round(performance.now() - t2), cam: st.cam };
};
// Blank: an empty snow field; ground relief and sky choice
const blankScene = o => {
 const sk = SKY[o.sky] ?? SKY.cool;
 return {
  u: 2,
  s: { terrain: { hills: { flat: 0.3, gentle: 1.5, hilly: 4 }[o.ground] ?? 1.5, drifts: 0.8 }, sky: { top: sk[0], bottom: sk[1] }, fog: { color: sk[2] } },
  cam: SCENES['Return Home'].cam,
  objs: []
 };
};
// scene session: scened turns autosave on (nothing is saved before a scene is picked), sceneId groups the autosaves of one scene
const startScene = (name, id) => {
 sceneName = name;
 sceneId = id || Math.random().toString(36).slice(2, 10);
 scened = true;
 hooks.shown?.();
};
// the engine builds one thing at a time: scene changes and the preset thumbnails queue here
let lock = Promise.resolve(),
 thumbStop = false; /* picking a scene stops the preset thumbnails (they need the empty editor) */
const exclusive = f => {
 const p = lock.then(f);
 lock = p.catch(() => {});
 return p;
};
export const createScene = async spec => {
 thumbStop = true;
 await flush();
 return exclusive(() =>
  busy(spec.type === 'preset' ? 'Building ' + spec.name + '…' : 'Growing the scene…', async () => {
   startScene(spec.type === 'preset' ? spec.name : spec.type === 'blank' ? 'Blank scene' : '');
   if ('world' in spec) await enterWorld(spec.world);
   if (spec.type === 'preset') applyState(inWorld(structuredClone(SCENES[spec.name])));
   else if (spec.type === 'blank') applyState(inWorld(blankScene(spec)));
   else if (spec.type === 'inspire') doInspire(spec.seed, spec.mood);
   else {
    const i = growForest(spec.seed, spec.opts, false);
    toast(i.trees + ' trees in ' + i.layers + ' layers, seed ' + spec.seed);
   }
   lastSaved = '';
   await treesDone();
  })
 );
};
export const openState = async (name, st, id, saved) => {
 thumbStop = true;
 await flush();
 return exclusive(() =>
  busy('Opening ' + name + '…', async () => {
   startScene(name, id);
   applyState(st);
   await treesDone();
   lastSaved = saved ? JSON.stringify(serialize()) : '';
  })
 );
};
// a save point or autosave by id
export const openSave = async id => {
 const s = await SP.get(id);
 if (s) await openState(s.name, JSON.parse(s.state), s.sid, true);
};
if (window.fs)
 Object.assign(window.fs, {
  applyState: (...a) => (hooks.shown?.(), applyState(...a)),
  growForest: (...a) => (hooks.shown?.(), growForest(...a)),
  setMode: (...a) => setMode(...a),
  setLq: on => setLq(on),
  LQLOD,
  LOW,
  lowApply,
  setView: v => setView(v),
  layout: () => layout(),
  quick: o => quick(o),
  pass: () => ((wake = performance.now()), devPass()),
  frame: () => devPass() /* one Live frame without waking the editor loop (tools/live-audit/perf.js times it) */,
  ptScene: () => ptScene(),
  grab: () =>
   new Promise(r => {
    if (multi() && mode === 'edit') {
     snapBack = structuredClone(PN); /* captures run in one view only: as the snap button, the camera view, and the loop puts the panes back once captured */
     setView(fromView('cam', PN));
    }
    wantCap = c => c.toBlob(r, 'image/png');
    wake = performance.now(); /* an idle editor draws no frame to capture */
   }),
  snapNow: () => new Promise(r => compose(canvas, true).toBlob(r, 'image/png')),
  treesDone: () => treesDone(),
  edSnap: async () =>
   (await treesDone(), new Promise(r => {
    wantCap = c => c.toBlob(r, 'image/png');
    devPass();
   })),
  /* one Live frame as the loop draws it, moving pipeline included (edSnap forces the settled one), captured: tools/live-audit/motion.js */
  /* after any queued Live GI build: devPass draws no frame while one runs (lqBuild), and with the recorder's loop paused nothing else would serve the capture */
  liveSnap: async () => {
   await PTQ.catch(() => {});
   return new Promise(r => {
    wantCap = c => c.toBlob(r, 'image/png');
    capMv = true;
    devPass();
    capMv = false;
   });
  },
  lqReady: () => PTQ.catch(() => {}) /* the queued Live GI build is done (tools/live-audit/motion.js waits before its settle frames) */,
  lqState: () => ({ moving: lqMovingNow, pr: renderer.getPixelRatio(), w: renderer.domElement.width })
 });
/* a frame drawn outside renderer.setAnimationLoop: advance the node frame as r187 Animation does each rAF, else per-frame nodes (TRAA jitter, time) never step */
/* the crowd's distance LODs follow the camera pane each frame (the pipeline's cached render list does not run LOD.update itself) */
const crowdLods = [];
let lodN = 0;
function crowdLodTick(cam) {
 cam.updateMatrixWorld();
 if (++lodN % 120 === 0)
  for (let i = crowdLods.length - 1; i >= 0; i--) {
   let a = crowdLods[i];
   while (a.parent) a = a.parent;
   if (a !== scene) crowdLods.splice(i, 1);
  }
 for (const l of crowdLods) l.update(cam);
}
function nfTick() {
 const nf = renderer._nodes.nodeFrame;
 nf.update();
 renderer.info.frame = nf.frameId;
}
/* one frame of the camera pane as the loop draws it (the Live pipeline while Live is on), for the headless audit tools: a hidden page gets no requestAnimationFrame */
function devPass() {
 if (lqBuild) return; /* the tracer's materials are on: no frame (a quick render would accumulate them) */
 nfTick();
 sun.shadow.needsUpdate = true;
 const q = PR.find(x => x.cam === pcam) ?? PR[0];
 fitCam(q);
 crowdLodTick(viewCam());
 return pass(pcam, q.r, false, lq, PR.indexOf(q)); /* the loop's pane key: the same TRAA history */
}
// ---------- io ----------
export async function saveFile(name, blob) {
 const d = window.claude?.use ? await window.claude.use('downloads').catch(() => null) : null;
 if (d) return d.save({ filename: name, data: blob }).catch(e => e.code !== 'declined' && fail('Could not save here: ' + e.code));
 const a = document.createElement('a');
 a.href = URL.createObjectURL(blob);
 a.download = name;
 a.click();
 setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}
$('spSave').onclick = () => scened && savePoint(sceneName, true);
// .forest scene file: the scene JSON, gzipped. Opening also takes plain .json (older exports): gzip is detected by its 1f 8b magic
$('save').onclick = async () =>
 saveFile(
  sceneName.replace(/[\\/:*?"<>|]+/g, '-') + '.forest',
  new Blob([await gz(JSON.stringify(serialize()), new CompressionStream('gzip'))], { type: 'application/x-forest-scene' })
 );
let wantCap = false,
 capMv = false /* liveSnap: a capture that keeps the moving Live pipeline */,
 lqMovingNow = false;
// ---------- AI denoise: the path tracer's own OIDN pass (HDR, with albedo + normal guides), run when sampling stops ----------
let rc = null,
 tDone = 0,
 rPaused = false,
 rStopped = false;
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
}
function renderResolutionUI() {
 const picker = $('rRes');
 const current = $('rCurrentSize');
 const { outW, outH } = S.render;
 const value = outW && outH ? `${outW}x${outH}` : '0x0';
 const preset = Array.from(picker.options).some(option => option.value === value);
 current.hidden = preset;
 if (!preset) current.textContent = `${outW} × ${outH}`;
 picker.value = preset ? value : current.value;
}
$('rDn').onclick = denoiseNow;
$('rStop').onclick = stopToggle;
$('rCol').onclick = colourToggle;
$('rS').onchange = e => {
 S.render.samples = +e.target.value;
 rStopped = false;
 applyRender();
 sync();
 commit();
};
$('rSave').onclick = () => $('snap').click();
function setOut(w, h) {
 if (w === S.render.outW && h === S.render.outH) return;
 Object.assign(S.render, { outW: w, outH: h });
 if (w && h) {
  const g = (a, b) => (b ? g(b, a % b) : a),
   d = g(w, h);
  S.cam.aspect = `${w / d}:${h / d}`;
 }
 if (mode === 'render' && pt) {
  pt.pause = rPaused = false;
  rStopped = false;
  pt.maxSamples = maxS();
  rc = null;
  t0 = performance.now();
  tDone = 0;
  $('rProg').firstChild.style.width = '0%';
 }
 layout();
 dirty('cam');
 rbarUI();
 sync();
 commit();
}
const rSizeDialog = $('rSizeDialog');
$('rRes').onchange = e => {
 const value = e.target.value;
 if (value !== 'c') {
  if (value !== 'current') setOut(...value.split('x').map(Number));
  return;
 }
 $('rW').value = Math.min(8192, Math.max(64, S.render.outW || renderer.domElement.width));
 $('rH').value = Math.min(8192, Math.max(64, S.render.outH || renderer.domElement.height));
 rSizeDialog.showModal();
 $('rW').select();
};
$('rSizeForm').onsubmit = e => {
 e.preventDefault();
 if (!e.currentTarget.reportValidity()) return;
 setOut($('rW').valueAsNumber, $('rH').valueAsNumber);
 rSizeDialog.close();
};
$('rSizeCancel').onclick = () => rSizeDialog.close();
rSizeDialog.onclose = renderResolutionUI;
$('snap').onclick = $('snapF').onclick = e => {
 if (multi() && mode === 'edit') {
  snapBack = structuredClone(PN);
  setView(fromView('cam', PN));
 }
 wantCap = e.currentTarget.id === 'snapF' ? 'film' : true;
};
$('qk').onclick = $('snapQ').onclick = async () => {
 if (!lq || mode !== 'edit') return fail('Quick render needs Live mode');
 const back = PN.s !== '1' || PN.p[0].c !== 'cam' ? structuredClone(PN) : null; /* a single non-camera Live pane switches to the camera view too */
 if (back) setView(fromView('cam', PN));
 const pl = anim.playing;
 anim.pause(); /* a playing timeline would move the scene under the accumulation */
 try {
  saveFile(`forest-studio-quick-${new Date().toISOString().slice(0, 19).replace(/:/g, '-')}.png`, await quick({ preset: $('qkp').value }));
  $('qkp').querySelector('[value=final]').disabled = !finalOk(); /* 1+ Final: offered once a Good run finished in under 60 s */
 } catch (e) {
  if (e.message !== 'quick: cancelled') fail(e.message);
 } finally {
  if (pl) anim.play();
 }
 if (back) setView(back);
};
// Live video: the canvas as Live draws it, WebM at 30 fps and 12 Mbps; click again to stop and save
let recLive = null,
 snapBack = null;
$('recLive').onclick = () => {
 if (recLive) return recLive.stop();
 const mime = ['video/webm;codecs=vp9', 'video/webm'].find(m => MediaRecorder.isTypeSupported(m)), out = [];
 recLive = new MediaRecorder(canvas.captureStream(30), { mimeType: mime, videoBitsPerSecond: 12e6 });
 recLive.ondataavailable = e => e.data.size && out.push(e.data);
 recLive.onstop = () => {
  const name = `forest-studio-${new Date().toISOString().slice(0, 19).replace(/:/g, '-')}-live.webm`;
  recLive.stream.getTracks().forEach(t => t.stop()); /* the canvas capture keeps running otherwise */
  recLive = null;
  $('recLive').classList.remove('on');
  saveFile(name, new Blob(out, { type: 'video/webm' }));
 };
 recLive.start();
 $('recLive').classList.add('on');
};
// raw export: the trace's linear light (denoised once settled) before AgX and the art grade, exposure baked in, so highlights keep their full range for grading elsewhere: a half-float EXR, or a linear float DNG that opens in Camera Raw / Lightroom like a camera raw photo
const rawOut = async dngOut => {
 if (mode !== 'render' || !pt) return toast('Raw export works in Render mode');
 const rt = new THREE.RenderTarget(1, 1, { type: THREE.HalfFloatType, depthBuffer: false });
 pt.renderTo(rt);
 const w = rt.width,
  h = rt.height,
  src = await renderer.readRenderTargetPixelsAsync(rt, 0, 0, w, h),
  st = src.length / h, /* row stride: WebGPU may pad rows */
  n = dngOut ? 3 : 4,
  d = new Float32Array(w * h * n),
  k = renderer.toneMappingExposure;
 rt.dispose();
 for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) for (let c = 0; c < n; c++) d[((dngOut ? y : h - 1 - y) * w + x) * n + c] = c === 3 ? 1 : THREE.DataUtils.fromHalfFloat(src[y * st + x * 4 + c]) * k; /* WebGPU reads rows top-down; DNG stores them top-down, the EXR exporter bottom-up */
 const stamp = 'forest-studio-' + new Date().toISOString().slice(0, 19).replace(/:/g, '-') + '-raw';
 if (dngOut) return saveFile(stamp + '.dng', new Blob([dng(w, h, d)], { type: 'image/x-adobe-dng' }));
 const { EXRExporter } = await import('three/addons/exporters/EXRExporter.js');
 const exr = await new EXRExporter().parse(new THREE.DataTexture(d, w, h, THREE.RGBAFormat, THREE.FloatType));
 saveFile(stamp + '.exr', new Blob([exr], { type: 'image/x-exr' }));
};
$('snapR').onclick = () => rawOut(false);
$('snapD').onclick = () => rawOut(true);
// a capture request: a callback gets the composed canvas, 'film' saves the film layer alone, true saves the graded PNG
const cap = f => (typeof f === 'function' ? f(compose(canvas, true)) : compose(canvas, false, f === 'film'));
// ---------- buttons / keys ----------
$('mEdit').onclick = () => (setLq(false), setMode('edit'));
$('mLive').onclick = () => setLq(true);
$('mRender').onclick = () => setMode('render');
document.querySelectorAll('#views button').forEach(
 b =>
  (b.onclick = () => {
   setView(b.dataset.v);
   select(sel);
  })
);
document.querySelectorAll('#paneL button').forEach(b => (b.onclick = () => setPanes({ ...PN, s: b.dataset.s })));
layoutMenu();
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
function deleteSelection() {
 if (!sel || sel === pcam) return;
 if (ms.size > 1) {
  const L = [...ms];
  select(null);
  L.forEach(del);
  outline();
  return commit();
 }
 if (selT >= 0) return delTree(sel, selT);
 if (sel.userData.p?.sk && skSel > 0) return skDel();
 del(sel);
 commit();
}
$('mDel').onclick = $('lDel').onclick = deleteSelection;
$('mHelp').onclick = showShortcuts; /* searchable sheet (ui/tips.js) */
const near = () => {
 const t = (active === pcam ? ctlC : active === tcam ? ctlT : ctlE).target;
 return [t.x, 0, t.z];
};

// import: models become Model objects; texture slot from the file name, channel from the Megascans suffix
const gltf = new GLTFLoader();
/* embedded textures decode as <img> instead of GLTFLoader's ImageBitmapLoader: with the three figures parsed at once, createImageBitmap on a blob now and then failed
   ("Couldn't load texture blob:"), and the half-made bitmap then broke the upload ("CopyExternalImageToTexture(): Browser fails extracting valid resource") */
gltf.register(parser => {
 parser.textureLoader = new THREE.TextureLoader(parser.options.manager).setCrossOrigin(parser.options.crossOrigin);
 return { name: 'fs_img_textures' };
});
function needModel(name) {
 const u = MODELS.lazy.get(name);
 if (!u) return;
 MODELS.lazy.delete(name);
 loadGLB(u).then(
  g => addModel(name, g.scene),
  e => fail(`Could not load ${name}: ${e.message}`)
 );
}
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
   const g = await gltf.parseAsync(await f.arrayBuffer(), '').catch(() => null);
   if (!g) {
    skip.push(f.name);
    continue;
   } // a broken file is skipped like an unknown one, the rest still import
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
export const personPose = (p, change) =>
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
  for (const [name, u] of Object.entries(m.models || {})) MODELS.lazy.set(name, AS + (u.file ?? u)); /* fetched on first use (needModel), not at boot */
  objs.children.forEach(o => o.userData.kind === 'model' && needModel(o.userData.p.asset));
 })
 .catch(() => {});
addEventListener('keydown', e => {
 if (GW?.hot()) return; /* the node graph panel owns its keys (Delete, G, R, S, V, P ...) */
 if (e.target.isContentEditable || e.target.closest?.('input,select,textarea,[contenteditable],dialog[open]')) return;
 if (shapeMode.on && shapeMode.key(e)) return e.preventDefault();
 const k = e.key.toLowerCase(),
  ctl = e.ctrlKey || e.metaKey,
  rp = e.repeat;
 if (tool?.type === 'draw' && !ctl && (k === 'enter' || k === 'backspace')) {
  e.preventDefault();
  return k === 'enter' ? finishDraw() : (tool.pts.pop(), drawPreview());
 }
 if (k === 'tab' && !e.altKey) {
  e.preventDefault();
  if (rp) return;
  if (ctl && !e.shiftKey && mode === 'edit' && !tool && selT >= 0) return shapeEnter(); /* Ctrl+Tab on a focused tree: Shape mode (Blender's mode switch) */
  return ctl || e.shiftKey || mode !== 'edit' || tool ? togglePanels() : tabFocus(); // Tab focuses a tree / steps back to its layer; Ctrl+Tab or Shift+Tab hides the panels (Photoshop); F cycles the screen modes (F with a selection frames it, Shift F always cycles)
 }
 if (k === 'f' && !ctl && !e.altKey && !rp && (e.shiftKey || !sel || sel === pcam || mode !== 'edit')) return cycleScreen();
 if (ctl && (k === 'z' || k === 'y')) {
  e.preventDefault();
  const rd = k === 'y' || e.shiftKey;
  return !rd && multi() && hovS?.cam ? undoPane(hovS.cam === pcam ? 'c' : 's') : undo(rd ? 1 : -1);
 } // mid-stroke: undo finishes it, then takes it back (history.js midStroke)
 if (ctl && e.shiftKey && (k === 'g' || k === 'j') && mode === 'edit' && sel?.userData.kind === 'trees') {
  e.preventDefault();
  if (!rp) k === 'g' ? ungroupTrees(sel) : selT >= 0 && detachTree(sel, selT);
  return;
 } // Photoshop: Ungroup, Layer via Cut
 if (ctl && !e.shiftKey && !e.altKey && k === 'a' && mode === 'edit' && !tool) {
  e.preventDefault();
  if (!rp) selectAll();
  return;
 }
 if (ctl && { s: 1, o: 1, d: 1, j: 1, enter: 1 }[k]) {
  e.preventDefault();
  if (rp) return;
  return k === 'enter'
   ? setMode(mode === 'render' ? 'edit' : 'render')
   : k === 'j'
     ? mode === 'edit' && sel && dup(sel)
     : k === 'd'
       ? select(null)
       : $(k === 's' ? (e.altKey ? 'mHome' : e.shiftKey ? 'save' : 'spSave') : 'load').click();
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
  if (rp) return;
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
 } else if (e.key === 'Escape') {
  if (!rp) backToEditor();
 }
 else if (k === 'shift') keys.add(k);
 else if (k.length === 1 && 'wasdqe'.includes(k) && !ctl && rmb && flyable()) {
  keys.add(k);
  e.preventDefault();
 } else if (mode === 'edit' && e.shiftKey && !ctl && !e.altKey && k === 'l') setLq(!lq);
 else if (mode !== 'edit') return;
 else if (/^Numpad[137]$/.test(e.code) && !e.altKey) {
  e.preventDefault();
  rp || numView(e.code[6], ctl); // Blender: Numpad 1 front, 3 side, 7 top; Ctrl for the opposite side
 } else if ('1230'.includes(k) && k.length === 1) {
  setView({ 1: '3d', 2: 'top', 3: 'split', 0: 'cam' }[k]);
  selT >= 0 ? selectTree(sel, selT) : select(sel);
 } else if (e.code === 'NumpadDecimal') {
  e.preventDefault();
  rp || frameSel();
 } else if (!ctl && !e.altKey && k === 'h') {
  rp || hideKey(e.shiftKey); // H hides the selected layer(s), Shift+H hides the others
 } else if (!ctl && e.altKey && e.code === 'KeyH') {
  rp || showAll();
 } else if (!ctl && e.altKey && e.code === 'KeyC') {
  if (rp) return;
  EV.on = !EV.on; // elevation contours, was H
  evApply();
 } else if (!ctl && !e.altKey && (k === '/' || e.code === 'NumpadDivide')) {
  e.preventDefault();
  rp || (sel && sel !== pcam && toggleIso());
 } else if (!ctl && !e.altKey && { v: 1, o: 1, y: 1, b: 1, e: 1, u: 1, l: 1, p: 1, t: 1, i: 1, c: 1, m: 1 }[k])
  rp || setTool({ v: 'move', o: 'place', y: 'people', b: 'brush', e: 'erase', u: 'sculpt', l: 'lake', p: 'trail', t: 'trail', i: 'focus', c: 'cam', m: 'sketch' }[k]);
 else if (k === 'g' || k === 'r' || k === 's') {
  tc.setMode({ g: 'translate', r: 'rotate', s: 'scale' }[k]);
  tc.showY = tc.camera !== tcam || tc.mode !== 'translate';
  optsUI();
 } else if (!ctl && (k === 'x' || e.key === 'Delete' || e.key === 'Backspace')) {
 if (!rp) deleteSelection();
 } else if (k === 'd' && e.shiftKey) rp || (ms.size > 1 ? [...ms].forEach(dup) : dup(sel));
 else if (k === 'f' && sel && sel !== pcam) rp || frameSel();
});
addEventListener('pointerdown', e => e.button === 2 && (rmb = true), true);
addEventListener('pointerup', e => e.button === 2 && (rmb = false), true);
addEventListener('pointercancel', () => (rmb = false), true);
addEventListener('keyup', e => {
 if (e.key === ' ' && panK && e.target.tagName === 'BUTTON') e.preventDefault();
 if (e.key === ' ') spacePan(false);
 if (e.key === 'Alt' && tool?.alt) tool.alt = false;
 keys.delete(e.key.toLowerCase());
 if (flying && ![...'wasdqe'].some(c => keys.has(c))) flyEnd();
});
addEventListener('blur', () => {
 rmb = false;
 spacePan(false);
 if (tool?.alt) tool.alt = false;
 keys.clear();
 if (flying) flyEnd();
 if (drag) dragEnd(); /* a drag the window lost mid-way (alt-tab): no pointerup comes */
});

// ---------- viewport tools: place, draw trail, paint, handles, focus pick ----------
export const V3 = THREE.Vector3,
 ACC = '#b8e07a',
 lineMat = c => new THREE.LineBasicMaterial({ color: c, transparent: true, opacity: 0.85, depthTest: false });
export const marks = new THREE.Group(),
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
export const preview = new THREE.Line(new THREE.BufferGeometry(), lineMat(ACC)),
 rvLine = new THREE.Line(new THREE.BufferGeometry(), lineMat('#7ec8ff')),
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
export let tool = null,
 drag = null,
 hoverCam = false,
 flying = false,
 tween = null,
 toolGui = null;
const keys = new Set();
export const hint = t => {
 ui.hint = t;
};
const PK = ['trail', 'fence', 'flight'],
 pathSel = () => (PK.includes(sel?.userData.kind) && sel.userData.p.path ? sel : null);
const selHint0 = () =>
 flyingBirds(sel)
  ? flockRoute(sel) ? 'Use Edit path to move the flight points' : 'Drag the arrows to move the flock · use Flight path to give it a route'
  : pathSel()
  ? 'Drag the points to reshape · Shift-click extends · Alt-click adds or removes a point' +
    (sel.userData.kind === 'flight' ? ' · Shift-drag a point to raise or lower it' : '')
  : sel?.userData.p?.sk
    ? 'Drag a dot to reshape · click a dot then Del removes that limb · M draws more strokes'
    : sel?.userData.kind === 'trees'
    ? 'Click = whole group · Double-click a tree to edit it alone · Esc deselects'
    : '';
/* the status line always names the tool and the next step */
const selHint = () => 'Move · ' + (selHint0() || (sel && sel !== pcam ? 'drag the arrows · R rotate · S scale · Del deletes · Esc deselects' : 'click a layer · double-click a tree to focus'));
const TOOLN = { sketch: 'Draw tree', people: 'Place people', place: 'Place', trail: 'Draw path', focus: 'Focus', brush: 'Brush' };
const flyL = new THREE.Group();
overlay.add(flyL); // flight paths: edit views only (hidden under a live trace, never in Render)
// spread areas and trail lines on the map; the selected trail's points as handles in every view
function refreshMarks() {
 const activeRoute = flockRoute(sel);
 [...dyn.children, ...hnd.children, ...flyL.children].forEach(c => {
  if (c.geometry !== ringG && c.geometry !== dotG && c.geometry !== skG) c.geometry.dispose();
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
  if (k === 'flight' && p.path?.length > 1) flightMarks(o, o === activeRoute ? ACC : col);
  if (p.sk && o === sel) skMarks(o);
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
 refreshHL();
}
// Selection and hover highlight: ground rings under the trees, drawn in the overlay (all editor views, never in the traced frame or an export).
// Solid accent = what is selected, faint white = what a click would pick. Overlay meshes are not in the scene, so LOD and instancing don't matter.
const hlG = new THREE.Group(),
 hlRingG = new THREE.RingGeometry(0.88, 1, 40).rotateX(-Math.PI / 2); // thin outline: the thick handle ring stacked into a white blanket over dense stands
overlay.add(hlG);
/* the selected node card mirrored in 3D (edit views): tree crown and branch zones / range rules as bands on the focused tree, a height band as rings
   at its lo / hi, wind as arrows round the view centre. Checked 5 times a second (a cheap key compare), redrawn only when the card or its values change */
const cardG = new THREE.Group();
cardG.name = 'cardMirror';
overlay.add(cardG);
let cardKey = '';
setInterval(() => {
 const id = gst.sel?.[0] ?? '',
  n = id && gstore.g.nodes?.find(x => x.id === id),
  ly = /^layer(\d+)\.(.+)$/.exec(id),
  o = ly && objs.children.filter(c => c.userData.kind === 'trees')[ly[1] - 1],
  tn = o && groupParts(kindOf(o.userData.p), o.userData.p).nodes.find(x => x.id === ly[2]),
  P = tn?.params ?? n?.params,
  ty = tn?.type ?? n?.type,
  key = `${id}|${ty}|${JSON.stringify(P ?? '')}|${o === sel ? selT : -1}`;
 if (key === cardKey) return;
 cardKey = key;
 cardG.children.slice().forEach(c => (cardG.remove(c), c.isMesh && c.geometry.dispose(), c.traverse(m => m.material?.dispose()))); /* ArrowHelper geometries are shared */
 if (!ty || !P) return (wake = performance.now());
 const mat = (c, a = 0.25) => new THREE.MeshBasicMaterial({ color: c, transparent: true, opacity: a, side: THREE.DoubleSide, depthWrite: false, depthTest: false, fog: false, toneMapped: false }),
  band = (x, y0, y1, z, r, c) => { const m = new THREE.Mesh(new THREE.CylinderGeometry(r, r, Math.max(0.05, y1 - y0), 40, 1, true).translate(x, (y0 + y1) / 2, z), mat(c)); m.renderOrder = 997; cardG.add(m); };
 if (o && ty.startsWith('tree.')) {
  const W = o.userData.W?.[o === sel && selT >= 0 ? selT : 0];
  if (!W) return;
  const [x, z, r, h, sY = 1] = W,
   y = H(x, z),
   R = Math.max(r, 0.5) * 1.15;
  if (ty === 'tree.silhouette') band(x, y + h * (P.crownBase ?? 0.3), y + h * (P.crownTop ?? 0.97), z, R, 0x4caf50);
  else if (ty === 'tree.trunk') band(x, y, y + h, z, Math.max(0.15, r * 0.08), 0x8d6e63);
  else if (ty === 'tree.branchLevel') for (const q of P.rules?.list ?? []) q.on !== false && q.by === 'height' && band(x, y + q.from * sY, y + q.to * sY, z, R, 0xff9800);
 } else if (ty === 'field.heightBand') {
  const c = ctlE.target;
  for (const [hy, a] of [[P.lo, 0.3], [P.hi, 0.3], [P.lo - P.feather, 0.1], [P.hi + P.feather, 0.1]]) {
   const m = new THREE.Mesh(new THREE.RingGeometry(1, 80, 64).rotateX(-Math.PI / 2).translate(c.x, hy, c.z), mat(0xff9800, a));
   m.renderOrder = 997;
   cardG.add(m);
  }
 } else if (ty === 'atmosphere.windField') {
  const c = ctlE.target,
   a = ((P.direction ?? 30) * Math.PI) / 180,
   d = new THREE.Vector3(Math.cos(a), 0, Math.sin(a)),
   L = 4 + 6 * (P.strength ?? 1);
  for (let k = -2; k <= 2; k++) for (let j = -1; j <= 1; j++) {
   const p0 = new THREE.Vector3(c.x + k * 8 * -d.z + j * 12 * d.x, 0, c.z + k * 8 * d.x + j * 12 * d.z);
   p0.y = H(p0.x, p0.z) + 2;
   const ar = new THREE.ArrowHelper(d, p0, L, 0x64b5f6, L * 0.3, L * 0.15);
   ar.traverse(m => m.material && Object.assign(m.material, { depthTest: false, fog: false, toneMapped: false }));
   cardG.add(ar);
  }
 }
 wake = performance.now();
}, 200);
let hov = null; // [Trees layer, tree index or -1 for the whole layer] under the pointer
function hlRings(o, i, col, op) {
 const W = i >= 0 ? [o.userData.W?.[i]] : (o.userData.W ?? []);
 if (!o.visible || !W.length || !W[0]) return;
 const im = new THREE.InstancedMesh(hlRingG, new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: W.length > 1 ? op * 0.6 : op, depthTest: false, depthWrite: false }), W.length),
  m4 = new THREE.Matrix4();
 W.forEach(([x, z, r], j) => {
  const k = Math.min(3, Math.max(0.6, r * 0.55)); // about half the crown: neighbours' rings no longer overlap into a mesh
  im.setMatrixAt(j, m4.makeScale(k, 1, k).setPosition(x, Ht(x, z) + 0.12, z));
 });
 im.frustumCulled = false;
 hlG.add(im);
}
function refreshHL() {
 hlG.children.forEach(c => {
  c.dispose();
  c.material.dispose();
  c.removeFromParent();
 });
 if (sel?.userData.kind === 'trees') hlRings(sel, selT, ACC, 0.85);
 if (hov && !(hov[0] === sel && hov[1] === selT)) hlRings(hov[0], hov[1], '#ffffff', 0.3);
 wake = performance.now();
}
let hovT = 0;
$('frame').addEventListener('pointermove', e => {
 const t = performance.now();
 if (e.buttons || mode !== 'edit' || tool || tc.dragging || t - hovT < 110) return;
 hovT = t;
 let n = null;
 if (pick(e)) {
  const h = hit(objs.children);
  let o = h?.object;
  while (o && o.parent !== objs) o = o.parent;
  if (o?.userData.kind === 'trees') n = [o, sel === o && selT >= 0 ? nearT(o, h.point) : -1];
 }
 if (n?.[0] !== hov?.[0] || n?.[1] !== hov?.[1]) {
  hov = n;
  refreshHL();
 }
});
$('frame').addEventListener('pointerleave', () => hov && ((hov = null), refreshHL()));
// a flight path: a dashed line through the air; selected: handles at its points, with stems down to the snow
function flightMarks(o, col) {
 const cv = new THREE.CatmullRomCurve3(flightPts(o), !!o.userData.p.loop, 'centripetal'),
  n = Math.min(800, Math.max(32, Math.round(cv.getLength() / 1.5))) * 2;
 const line = new THREE.LineSegments(new THREE.BufferGeometry().setFromPoints(cv.getSpacedPoints(n - 1)), lineMat(col));
 line.userData.path = o;
 flyL.add(line);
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
const hitGround = e => (pick(e) ? marchGround() : null);
function marchGround() {
 const o = ray.ray.origin,
  d = ray.ray.direction,
  at = t => o.clone().addScaledVector(d, t),
  Hh = groundH(Ht) /* world.on: M' beyond the window, Ht inside it, marched to 16 km */,
  on = q => ((q.y = Hh(q.x, q.z)), q);
 if (d.y < -0.999) return on(o.clone());
 for (let t = 0, pv = 0; t < groundFar(); pv = t, t += 0.3 + t * 0.02) {
  const q = at(t);
  if (q.y < Hh(q.x, q.z)) {
   let a = pv,
    b = t;
   for (let k = 0; k < 20; k++) {
    const m = (a + b) / 2,
     s = at(m);
    s.y < Hh(s.x, s.z) ? (b = m) : (a = m);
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
export function endTool() {
 tdClose();
 rvLine.removeFromParent();
 const returnView = tool?.returnView;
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
 if (returnView && mode === 'edit') setView(returnView);
 selectionGizmo();
 toolUI();
 hint(selHint());
}
export function backToEditor() {
 if (mode === 'render') return setMode('edit');
 if (tool || curTool !== 'move') {
  if (tool?.on && ['paint', 'sculpt', 'lake'].includes(tool.type)) cancelStroke();
  return endTool();
 }
 if (sel) select(selT >= 0 ? sel : null);
}
export function begin(t, tn, h) {
 endTool();
 if (mode !== 'edit') setMode('edit');
 tool = t;
 curTool = tn;
 selectionGizmo();
 toolUI();
 hint((TOOLN[tn] ?? tn[0].toUpperCase() + tn.slice(1)) + (h ? ' · ' + h : ''));
}
// ---------- sketch tree ----------
// Draw a tree: drag from the snow = the trunk, a freehand 3D stroke on the vertical plane facing the camera (orbit between strokes for other planes); drag from a point on the tree = a limb that snaps to the
// nearest point of the skeleton; Alt-drag a loop = crown envelope the grown twigs stay inside. The strokes are saved in p.sk (tree-local metres, see gen/sketchtree.js), so undo, save and duplicate work.
const skG = new THREE.SphereGeometry(1, 10, 8),
 skB = o => {
  o.updateMatrixWorld();
  return o.worldToLocal(new V3(o.position.x, H(o.position.x, o.position.z) - 0.08, o.position.z));
 },
 skW = (o, P, b = skB(o)) => o.localToWorld(new V3(P[0] + b.x, P[1] + b.y, P[2] + b.z)),
 skL = (o, v, b = skB(o)) => {
  const l = o.worldToLocal(v.clone());
  return [l.x - b.x, l.y - b.y, l.z - b.z].map(x => Math.round(x * 100) / 100);
 },
 skPlane = (el, c) => {
  const d = el.cam.getWorldDirection(new V3());
  return new THREE.Plane().setFromNormalAndCoplanarPoint(Math.abs(d.y) > 0.85 ? new V3(0, 1, 0) : new V3(-d.x, 0, -d.z).normalize(), c);
 },
 sd3 = (p, a, b) => {
  const ab = b.map((x, i) => x - a[i]),
   l = ab[0] ** 2 + ab[1] ** 2 + ab[2] ** 2 || 1,
   f = Math.min(1, Math.max(0, p.reduce((s, x, i) => s + (x - a[i]) * ab[i], 0) / l));
  return Math.hypot(...p.map((x, i) => x - a[i] - ab[i] * f));
 },
 rdp3 = (P, e) => {
  let k = 0,
   m = 0;
  for (let i = 1; i < P.length - 1; i++) {
   const d = sd3(P[i], P[0], P.at(-1));
   if (d > m) {
    m = d;
    k = i;
   }
  }
  return m > e ? [...rdp3(P.slice(0, k + 1), e).slice(0, -1), ...rdp3(P.slice(k), e)] : [P[0], P.at(-1)];
 },
 skSimp = P => {
  for (let e = 0.1; ; e *= 1.4) {
   const S = rdp3(P, e);
   if (S.length <= 18) return S;
  }
 },
 skP = sk => ({ preset: sk.sp + ' Medium', count: 1, seed: SKT.seed, scale: 1, twigs: SKT.tw, snow: SKT.snow, pts: [[0, 0, 1, 0, 0, 0, 0, 1, 1, 1]], sk, ...tdP(sk) }),
 sceneSnow = () => {
  const a = objs.children.filter(o => o.userData.kind === 'trees' && !o.userData.p.sk).map(o => o.userData.p.snow ?? 0.5);
  return a.length ? +(a.reduce((s, x) => s + x, 0) / a.length).toFixed(2) : 0.5;
 };
// skeleton samples (world) with the stroke and arc fraction they belong to: where a new limb can start
function skSnap(o, e, el) {
 const b = skB(o);
 let best = null,
  m = 22;
 o.userData.p.sk.S.forEach((s, si) => {
  const Q = skSm(s.P, 0.35);
  Q.forEach((q, i) => {
   const v = skW(o, q, b),
    [x, y] = toScr(v, el),
    d = Math.hypot(x - e.clientX, y - e.clientY);
   if (d < m) {
    m = d;
    best = { si, t: i / (Q.length - 1), v };
   }
  });
 });
 return best;
}
const skHandle = (e, el) =>
 hnd.children
  .filter(c => c.userData.skh)
  .map(c => [Math.hypot(...toScr(c.position, el).map((x, i) => x - [e.clientX, e.clientY][i])), c])
  .filter(([d]) => d < 10)
  .sort((a, b) => a[0] - b[0])[0]?.[1];
export function startSketch(o, go) {
 if (!go && !(o ?? sel)?.userData.p.sk && tdCard({ go: () => startSketch(o, 1), cancel: endTool })) return; // a new tree: the config card first
 SKT.snow = sceneSnow();
 begin(
  { type: 'sketch', o: o ?? (sel?.userData.p.sk ? sel : null), on: false, pts: [] },
  'sketch',
  'Drag from the snow to draw a trunk · drag from the tree for limbs · Alt-drag a loop = crown outline · drag a dot to reshape · Del removes a limb · Esc ends'
 );
 setLine(preview, []);
 tools.add(preview);
}
const skPrev = () => setLine(preview, tool.lasso && tool.pts.length > 2 ? [...tool.pts, tool.pts[0]] : tool.pts);
function skGrab(e, el, h) {
 skSel = h.userData.skh.si;
 drag = { type: 'skh', o: sel, ...h.userData.skh, pl: new THREE.Plane().setFromNormalAndCoplanarPoint(el.cam.getWorldDirection(new V3()).negate(), h.position) };
 refreshMarks();
}
function skDown(e, el) {
 if (!pick(e)) return;
 let o = tool.o;
 if (o && !objs.children.includes(o)) o = tool.o = null;
 const h = sel?.userData.p.sk && skHandle(e, el);
 if (h) return skGrab(e, el, h);
 tool.lasso = false;
 tool.snap = null;
 let c;
 if (e.altKey && o && !o.userData.p.sk.g) {
  tool.lasso = true;
  const b = skB(o),
   Q = o.userData.p.sk.S.flatMap(s => s.P);
  c = skW(
   o,
   [0, 1, 2].map(d => Q.reduce((s, q) => s + q[d], 0) / Q.length),
   b
  );
  tool.pl = skPlane(el, c);
  c = ray.ray.intersectPlane(tool.pl, new V3());
 } else {
  tool.snap = o && skSnap(o, e, el);
  c = tool.snap ? tool.snap.v.clone() : hitGround(e);
  if (!c) return;
  if (!tool.snap) tool.o = null;
  tool.pl = skPlane(el, c);
 }
 if (!c) return;
 tool.on = true;
 tool.pts = [c];
 tool.s = [e.clientX, e.clientY];
 skPrev();
}
function skMove(e) {
 if (!pick(e) || Math.hypot(e.clientX - tool.s[0], e.clientY - tool.s[1]) < 5) return;
 const q = ray.ray.intersectPlane(tool.pl, new V3());
 if (!q) return;
 q.y = Math.max(q.y, Ht(q.x, q.z) + 0.05);
 tool.pts.push(q);
 tool.s = [e.clientX, e.clientY];
 skPrev();
}
function skDrag(e) {
 if (!pick(e)) return;
 const q = ray.ray.intersectPlane(drag.pl, new V3());
 if (!q) return;
 q.y = Math.max(q.y, Ht(q.x, q.z) + 0.05);
 drag.o.userData.p.sk.S[drag.si].P[drag.pi] = skL(drag.o, q);
 refreshMarks();
}
function skEnd() {
 const t = tool,
  P = t.pts,
  o = t.o;
 t.pts = [];
 setLine(preview, []);
 if (P.length < 3 || P.reduce((a, v, i) => a + (i ? v.distanceTo(P[i - 1]) : 0), 0) < 0.6) return;
 if (t.lasso) {
  const n = t.pl.normal;
  if (Math.abs(n.y) > 0.5 || P.length < 4) return;
  const b = skB(o),
   w0 = skW(o, [0, 0, 0], b),
   l0 = o.worldToLocal(w0.clone()),
   l1 = o.worldToLocal(w0.clone().add(new V3(n.z, 0, -n.x))),
   uu = [l1.x - l0.x, l1.z - l0.z],
   ul = Math.hypot(...uu),
   u = uu.map(x => +(x / ul).toFixed(4)),
   L = P.map(v => skL(o, v, b)),
   A = L.map(q => [+(q[0] * u[0] + q[2] * u[1]).toFixed(2), q[1], 0]),
   ex = Math.max(...A.map(q => q[0])) - Math.min(...A.map(q => q[0]));
  o.userData.p.sk.E = {
   u,
   c: +(L.reduce((s, q) => s + (-q[0] * u[1] + q[2] * u[0]), 0) / L.length).toFixed(2),
   w: Math.max(2.5, +(ex * 0.35).toFixed(1)),
   P: skSimp(A).map(q => [q[0], q[1]])
  };
  build(o);
  select(o);
  refreshMarks();
  return commit();
 }
 if (!o) {
  const g = P[0],
   oy = H(g.x, g.z) - 0.08,
   L = skSimp(P.map(v => [v.x - g.x, v.y - oy, v.z - g.z].map(x => Math.round(x * 100) / 100)));
  L[0] = [0, 0, 0];
  const ex = Math.max(...L.map(q => q[1])),
   hz = Math.max(...L.map(q => Math.hypot(q[0], q[2]))),
   sk = {
    v: 1,
    sp: tdSp(),
    g: tdG(),
    H: Math.min(30, Math.max(5, Math.round(Math.max(ex, hz * 0.8) * 11.5) / 10)),
    gn: SKT.gn,
    fu: SKT.fu,
    hd: Math.round(180 / (1 + 0.8 * SKT.gn)) / 10,
    S: [{ pa: -1, t: 0, P: L }],
    E: null
   };
  t.o = addObj('trees', skP(sk), [g.x, 0, g.z]);
  select(t.o);
  refreshMarks();
  return commit();
 }
 const b = skB(o),
  sk = structuredClone(o.userData.p.sk),
  L = skSimp(P.map(v => skL(o, v, b)));
 sk.S.push({ pa: t.snap.si, t: +t.snap.t.toFixed(3), P: L });
 o.userData.p.sk = sk;
 build(o);
 select(o);
 refreshMarks();
 commit();
}
// handles of the selected sketch tree: the strokes as lines, a dot at every drawn point (the first point of a stroke sits on its parent), the crown outline
function skMarks(o) {
 const b = skB(o),
  sk = o.userData.p.sk,
  hs = Math.min(0.3, Math.max(0.08, sk.H * 0.012));
 sk.S.forEach((s, si) => {
  const col = si === skSel ? '#ffffff' : ACC;
  hnd.add(
   new THREE.Line(
    new THREE.BufferGeometry().setFromPoints(skSm(s.P, 0.3).map(q => skW(o, q, b))),
    lineMat(col)
   )
  );
  s.P.forEach((q, pi) => {
   if (!pi) return;
   const h = new THREE.Mesh(skG, new THREE.MeshBasicMaterial({ color: col, transparent: true, depthTest: false }));
   h.position.copy(skW(o, q, b));
   h.scale.setScalar(hs);
   h.renderOrder = 5;
   h.userData.skh = { si, pi };
   hnd.add(h);
  });
 });
 const E = sk.E;
 if (E)
  hnd.add(
   new THREE.Line(
    new THREE.BufferGeometry().setFromPoints([...E.P, E.P[0]].map(([a, y]) => skW(o, [a * E.u[0] - E.c * E.u[1], y, a * E.u[1] + E.c * E.u[0]], b))),
    lineMat('#ffd27a')
   )
  );
}
// Del on a selected limb dot: drops that stroke and every stroke grown from it
function skDel() {
 const sk = sel.userData.p.sk,
  gone = new Set([skSel]),
  map = [];
 let n = 0;
 sk.S.forEach((s, i) => gone.has(s.pa) && gone.add(i));
 sk.S.forEach((s, i) => gone.has(i) || (map[i] = n++));
 sk.S = sk.S.filter((s, i) => !gone.has(i));
 sk.S.forEach(s => s.pa >= 0 && (s.pa = map[s.pa]));
 skSel = 0;
 build(sel);
 commit();
}
// options bar / properties edits: written back to the layer after a short pause (a regrow takes a moment)
export function skApply() {
 clearTimeout(skT);
 skT = setTimeout(() => {
  const o = tool?.type === 'sketch' ? tool.o : sel?.userData.p.sk ? sel : null;
  if (!o) return;
  const p = o.userData.p;
  Object.assign(p.sk, { sp: SKT.sp, gn: SKT.gn, fu: SKT.fu });
  Object.assign(p, { preset: SKT.sp + ' Medium', twigs: SKT.tw, snow: SKT.snow, seed: SKT.seed });
  build(o);
  commit();
 }, 300);
}
export function skPreset(n) {
 const sk = { ...SKPRE[n](), pr: n };
 Object.assign(SKT, { pr: n, sp: sk.sp, gn: sk.gn, fu: sk.fu, tw: sk.tw ?? SKT.tw });
 const o = addObj('trees', skP(sk), near());
 select(o);
 if (tool?.type === 'sketch') tool.o = o;
 commit();
 optsUI();
}
// The preview and the placed object use the same point and pose.
export function startPlace(kind, p, rot = 0, target = null) {
 const airborne = kind === 'birds' && p.kind === 'flying';
 const height = target ? flockHeight(target).value : p.alt ?? BIRDS_P.alt;
 begin(
  { type: 'place', kind, p, rot, airborne, height, target },
  kind === 'group' || kind === 'person' ? 'people' : 'place',
  airborne ? 'Move the preview, then click to place the flock · Esc cancels' : 'Click to place · R turns the next one 45° · Space-drag pans · V to stop'
 );
 const g = (tool.ghost = new THREE.Group());
 g.userData = { kind, p: { ...KIND[kind].p, ...p } };
 if (airborne) {
  g.userData.p.route = '';
  anchorFlock(g.userData.p);
 }
 g.rotation.y = rot;
 if (target) g.scale.copy(target.scale);
 g.visible = false;
 g.position.set(...near());
 ground(g);
 scene.add(g);
 buildPlaceGhost(g);
}
function buildPlaceGhost(g) {
 build(g);
 const kind = g.userData.kind;
 if (kind === 'model') return;
 const materials = new Map();
 g.traverse(c => {
  if (!c.material) return;
  const m = c.material;
  if (!materials.has(m)) materials.set(m, Object.assign(kind === 'birds' ? m : m.clone(), { transparent: true, opacity: 0.5, depthWrite: false }));
  c.material = materials.get(m);
 });
}
function anchorFlock(p) {
 tameP('birds', p);
 const { n, pos } = flockAt(p);
 const c = new V3();
 const v = new V3();
 for (let i = 0; i < pos.length; i += 3) c.add(v.fromArray(pos, i));
 c.divideScalar(n);
 p.org = c.toArray();
 p.anchor = true;
}
function flockCentre(o) {
 if (o.userData.birdsT !== o.userData.p.t) build(o);
 const birds = o.userData.birds;
 if (!birds?.length) return o.position.clone();
 const c = new V3();
 for (const b of birds) c.add(new V3(...b.pos));
 return o.localToWorld(c.divideScalar(birds.length));
}
function anchorFlockAt(o, at) {
 const p = o.userData.p;
 p.route = '';
 anchorFlock(p);
 o.position.copy(at);
 build(o);
}
export function flockHeight(o) {
 return {
  get value() {
   return Math.round(o.position.y - Ht(o.position.x, o.position.z));
  },
  set value(height) {
   o.position.y = Ht(o.position.x, o.position.z) + height;
   dirty('scene');
   objGui?.controllersRecursive().forEach(c => c.updateDisplay());
  }
 };
}
export function repositionFlock(o) {
 startPlace('birds', o.userData.p, o.rotation.y, o);
}
function updatePlacePoint(e) {
 const g = hitGround(e);
 if (!tool.airborne) return g;
 if (!e.target.closest?.('.surf')?.cam) return null;
 tool.placeRay = ray.ray.clone();
 tool.placeGround = g;
 return birdPlacementPoint();
}
function birdPlacementPoint() {
 const r = tool.placeRay;
 if (!r) return null;
 const g = tool.placeGround;
 const q = r.at(80, new V3());
 const height = (g?.y ?? Ht(q.x, q.z)) + tool.height;
 const t = (height - r.origin.y) / r.direction.y;
 if (t > 0 && t <= (g ? g.distanceTo(r.origin) + 1 : 160)) {
  r.at(t, q);
  if (q.y >= Ht(q.x, q.z) + 2) return q;
  r.at(80, q);
 }
 if (g) return new V3(g.x, height, g.z);
 q.y = Math.max(q.y, Ht(q.x, q.z) + 2);
 return q;
}
export function updatePlacePreview(v = birdPlacementPoint()) {
 if (!v) {
  tool.ghost.visible = false;
  return;
 }
 tool.ghost.position.copy(v);
 tool.ghost.visible = true;
 wake = performance.now();
}
function placeAt(v) {
 if (tool.airborne) {
  const { target, ghost, rot } = tool;
  const o = target ?? addObj('birds', structuredClone(ghost.userData.p), v.toArray(), rot);
  if (target) {
   target.rotation.y = rot;
   anchorFlockAt(target, v);
  }
  endTool();
  select(o);
  commit();
  return;
 }
 const { kind, p, rot } = tool,
  o = addObj(kind, structuredClone(p), [v.x, 0, v.z], rot);
 if (KIND[kind].p.seed !== undefined) tool.p = { ...p, seed: (1 + ((p.seed * 7919 + 13) % 998)) | 0 };
 select(o);
 commit();
}
// the path pen (like Photoshop's pen tool): click points on the snow, or press and drag for a freehand run; double-click or Enter finishes, Backspace drops the last point, Esc the path.
// DP.type says what the path becomes: a footprint trail (TRL options), a fence (style, post height, spacing) or a flight path for birds (new points DP.fly m above the snow)
export const DP = { type: 'trail', style: 'wire fence', height: 1.2, spacing: 3, fly: 30, loop: false },
 FENCES = ['wire fence', 'split-rail fence'];
let fidN = 0;
const fid = () => 'f' + Date.now().toString(36) + fidN++;
export function startDraw(target, kind, flock) {
 const k = target?.userData.kind ?? kind ?? DP.type;
 const c = flock && flockCentre(flock);
 const fly = c ? Math.max(2, Math.min(300, Math.round(c.y - Ht(c.x, c.z)))) : k === 'flight' ? target?.userData.p.path?.[0]?.[2] : undefined;
 begin(
  { type: 'draw', pts: [], target, k, flock, fly },
  'trail',
  k === 'flight' ? 'Click two or more points, then choose Finish path' : `Click points for the ${{ trail: 'trail', fence: 'fence', river: 'river course', town: 'town boundary', building: 'house corners' }[k]} · drag for freehand · double-click or Enter finishes · Backspace removes the last point · Esc cancels`
 );
 setLine(preview, []);
 tools.add(preview);
 rvShow(k === 'river');
}
// the drawn river course (S.terrain.riverPath) as a blue line while the River pen is active; "Clear drawn course" goes back to the procedural river
function rvShow(on) {
 const P = S.terrain.riverPath;
 if (!on || P.length < 2) return rvLine.removeFromParent();
 const cv = new THREE.CatmullRomCurve3(
  P.map(q => new V3(q[0], 0, q[1])),
  false,
  'centripetal'
 );
 setLine(
  rvLine,
  cv.getSpacedPoints(Math.min(400, P.length * 16)).map(v => v.setY(Ht(v.x, v.z) + 0.3))
 );
 tools.add(rvLine);
}
export function clearRiver() {
 S.terrain.riverPath = [];
 rvShow(false);
 buildTerrain();
 applyFog();
 commit();
}
// the smooth curve through the points so far (and the pointer): on the snow, or DP.fly m above it for a flight path
export function drawPreview() {
 if (tool?.type !== 'draw') return;
 if ((tool.k === 'river') !== !!rvLine.parent) rvShow(tool.k === 'river');
 const air = tool.k === 'flight',
  C = [...tool.pts, ...(tool.at && !tool.on ? [tool.at] : [])];
 /* a house outline: straight walls, closed back to the first corner */
 if (tool.k === 'building') return setLine(preview, C.length > 1 ? [...C, C[0]].map(v => new V3(v.x, Ht(v.x, v.z) + 0.1, v.z)) : []);
 const cv = new THREE.CatmullRomCurve3(
  C.map(v => new V3(v.x, air ? v.y + (tool.fly ?? DP.fly) : 0, v.z)),
  false,
  'centripetal'
 );
 setLine(preview, C.length > 1 ? cv.getSpacedPoints(Math.min(400, C.length * 16)).map(v => (air ? v : v.setY(Ht(v.x, v.z) + 0.1))) : []);
}
// a town drawn with the path pen: the layer sits at the boundary's centre and takes its radius; the boundary is kept in p.boundary (layer-local)
function townFrom(P, T) {
 endTool();
 const c = P.reduce((a, v) => a.add(v), new V3()).divideScalar(P.length),
  r = Math.min(600, Math.max(30, Math.round(Math.max(...P.map(v => Math.hypot(v.x - c.x, v.z - c.z)))))),
  b = P.map(v => [+(v.x - c.x).toFixed(1), +(v.z - c.z).toFixed(1)]);
 if (T) T.position.set(c.x, 0, c.z);
 const o = T ?? addObj('town', {}, [c.x, 0, c.z]);
 Object.assign(o.userData.p, { radius: r, cells: Math.round(Math.min(400, Math.max(6, 125 * (r / 175) ** 2))), boundary: b });
 ground(o);
 build(o);
 select(o);
}
// a drawn house: the building moves to the outline's centre and keeps the corners in p.fp (house-local; graph/lib/houseGroups.js grows it with building.drawnFootprint)
function houseFrom(P, T) {
 endTool();
 if (!T) return;
 const c = P.reduce((a, v) => a.add(v), new V3()).divideScalar(P.length);
 T.position.set(c.x, T.position.y, c.z);
 /* the house turns to its longest drawn wall, so the outline sits square in the house's own frame (the roof snow mesh and the corner snap of building.drawnFootprint work along those axes) */
 let ax = 0,
  best = -1;
 P.forEach((a, i) => {
  const b = P[(i + 1) % P.length],
   l = Math.hypot(b.x - a.x, b.z - a.z);
  if (l > best) ((best = l), (ax = Math.atan2(-(b.z - a.z), b.x - a.x)));
 });
 T.rotation.y = ax;
 T.userData.p.fp = P.map(v => loc(T, v));
 ground(T);
 build(T);
 select(T);
}
// Bake to buildings: each lot spec becomes its own KIND.building layer (oriented rect on the ridge axis, same style / floors / roof / party walls / seed); the town layer is removed
function bakeTown(o) {
 const t = o?.userData.town;
 if (!t) return;
 for (const s of t.specs) {
  const b = specToBuilding(s);
  addObj('building', b.p, [o.position.x + b.pos[0], 0, o.position.z + b.pos[1]], b.rot);
 }
 del(o);
 commit();
}
export function finishDraw() {
 if (tool?.type !== 'draw') return;
 const { pts, target: T, k, flock, fly = DP.fly } = tool,
  P = pts.length > 2 ? rdp(pts, k === 'river' ? 2 : 0.25) : pts;
 if (k === 'flight' && (P.length < 2 || P[0].distanceTo(P.at(-1)) + P.length * 0.1 < 1)) return hint('Add two points a little farther apart to finish the flight path');
 if (P.length < 2 || P[0].distanceTo(P.at(-1)) + P.length * 0.1 < 1) return T ? endTool() : cancelStroke();
 if (k === 'river') {
  endTool();
  S.terrain.riverPath = P.slice(0, 200).map(v => [+v.x.toFixed(1), +v.z.toFixed(1)]);
  S.terrain.river = true;
  buildTerrain();
  applyFog();
  commit();
  return;
 }
 const air = k === 'flight',
  pt = (o, v) => (air ? [...loc(o, v), fly] : loc(o, v));
 endTool();
 if (k === 'town') {
  townFrom(P, T);
  return commit();
 }
 if (k === 'building') {
  houseFrom(P, T);
  return commit();
 }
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
  p.path = P.map(v => [+(v.x - a.x).toFixed(2), +(v.z - a.z).toFixed(2), ...(air ? [fly] : [])]);
  const f = addObj(k, p, [a.x, 0, a.z], 0);
  if (flock) changeFlockPath(flock, f);
  select(flock ?? f);
 }
 commit();
 if (!air && !T && !flock) startDraw();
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
export function flockOn(f) {
 const v = flightPts(f)[0];
 f.userData.p.id ||= fid();
 select(addObj('birds', { kind: 'flying', count: 14, spread: 12, t: 0, route: f.userData.p.id }, [v.x, 0, v.z]));
 commit();
}
function changeFlockPath(o, f) {
 if (f) {
  f.userData.p.id ||= fid();
  const p = o.userData.p;
  p.route = f.userData.p.id;
  p.t = 0;
  build(o);
 } else anchorFlockAt(o, flockCentre(o));
}
export function setFlockPath(o, f) {
 changeFlockPath(o, f);
 select(o);
 commit();
}
if (window.fs) Object.assign(window.fs, { DP, objs, build, startDraw, finishDraw, drawPreview, addPt, flockOn, clearRiver, startPlace, sel: () => sel, tool: () => tool, selectTree, select }); // dev: drive the path pen from the console
function figAtEnd(o) {
 o.updateMatrixWorld();
 const c = trailCurve(o.userData.p),
  e = o.localToWorld(c.getPointAt(1)),
  d = c.getTangentAt(1).transformDirection(o.matrixWorld);
 select(addObj('person', { who: 'man', pose: 'walk' }, [e.x, 0, e.z], Math.atan2(d.x, d.z)));
 commit();
}
// ---------- brushes (Photoshop-style presets): forest/cover paint, eraser, terrain sculpt ----------
initBrushes({ setWake: v => (wake = v), wellPump: () => wellPump(), setLine: (l, P) => setLine(l, P), loc: (o, v) => loc(o, v) });
export let BRUSHES = [
  ...BRUSHES0,
  ...lsArr('fs-brushes')
   .filter(b => typeof b === 'object')
   .map(b => (b.kind === 'trees' && !b.u ? { ...b, scale: Math.min(2, b.scale / 0.45), u: 1 } : b))
 ],
 curTool = 'move';
export const PLK = ['trees', 'scatter', 'person', 'prop', 'building', 'birds'],
 painted = o => isBL(o) && !!o.userData.p.pts && !o.userData.p.sk,
 placed = o => PLK.includes(o?.userData?.kind) && !o.userData.p.pts,
 applyMode = () => curTool === 'move' && placed(sel);
export const catOf = b => (b.kind === 'sculpt' || b.kind === 'place' || b.kind === 'lake' ? b.kind : 'paint'),
 cat = () => (curTool === 'sculpt' || curTool === 'place' || curTool === 'lake' ? curTool : applyMode() ? 'place' : 'paint');
export const B = Object.fromEntries(['paint', 'sculpt', 'place', 'lake'].map(c => [c, structuredClone(BRUSHES0.find(b => catOf(b) === c))])),
 br = () => B[cat()];
export const ER = { what: 'Trees & cover' },
 TRL = { walkers: 1, stride: 0.75, depth: 0.09, drag: 0.5, wander: 0.25, age: 0.15 },
 PP = { variant: 'Mother and child', who: 'woman', pose: 'stand', mirror: false, tone: 0, scale: 1 };
let PL = ['trees', {}, 0];
export function startPaint() {
 if (sel?.userData.p.pts) B.paint = brushFrom(sel);
 setTool('brush');
}
export const LOOK = { trees: ['preset', 'scale', 'vary', 'lean', 'twigs', 'branches', 'snow', 'bark', 'leaves', 'leaf'], scatter: ['type', 'scale', 'snow', 'color'] };
export const brushLook = b => {
 const d = KIND[b.kind].p,
  q = { ...Object.fromEntries(LOOK[b.kind].map(k => [k, b[k] ?? d[k]])) };
 if (b.kind === 'trees') q.preset = b.species;
 return q;
};
export const brushFrom = o => {
 const p = o.userData.p,
  k = o.userData.kind,
  b = { ...structuredClone(B.paint.kind === k ? B.paint : BRUSHES.find(x => x.kind === k)), ...Object.fromEntries(LOOK[k].map(q => [q, p[q]])) };
 if (k === 'trees') {
  b.species = p.preset;
  delete b.preset;
 }
 return b;
};
initBrushesLake();
// ---------- toolbar, options bar, brushes panel ----------
export function setTool(t) {
 ({
  move: endTool,
  place: () => startPlace(B.place.obj, structuredClone(B.place.p), B.place.rot ?? 0),
  people: () => startPlace('group', { variant: PP.variant, scale: PP.scale, tone: PP.tone }, Math.PI),
  brush: () => startBrush('brush'),
  erase: () => startBrush('erase'),
  sculpt: () => startBrush('sculpt'),
  lake: () => startLake(),
  trail: () => startDraw(),
  sketch: () => startSketch(),
  focus: () => {
   const returnView = tool?.returnView ?? structuredClone(PN);
   begin({ type: 'focus', returnView }, 'focus', 'Click what should be sharp in the camera view');
   if (!camVis()) setView('split');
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
// camera: fly with WASD/QE, look with right drag (or left drag with the Camera tool), Shift/Space+drag = move sideways, wheel = move forward, Alt/Ctrl+wheel = lens zoom
const flyable = () => mode === 'render' || hoverCam || (!multi() && view === 'cam');
const townLayers = () => objs.children.filter(o => o.userData.kind === 'town' && o.userData.townSink);
/* ground cover keeps off every town layer's streets, plaza, footprints and yards (features/groundEnv.js plantEnv) */
export const townNoGrow = (x, z) => townLayers().some(o => townNoGrowAt(o, x - o.position.x, z - o.position.z));
/* Walk stands on the ground anywhere on the 10 km map (Ht alone is the 450 m window's: past it the camera sank under the terrain) */
const standH = (x, z) => Math.max(groundH(Ht)(x, z), S.world.on ? drawnH(x, z) : -Infinity);
const eyeLevel = () => {
 const dy = standH(pcam.position.x, pcam.position.z) + S.cam.eye + (townLayers().some(o => townStreetAt(o, pcam.position.x - o.position.x, pcam.position.z - o.position.z)) ? 0.05 : 0) - pcam.position.y;
 pcam.position.y += dy;
 ctlC.target.y += dy;
};
/* the walker's own prints in a town's snow: one every ~0.7 m, a 400 print ring (sinks/townPrints.js); none on water or on a ploughed modern carriageway */
const townWalk = o => {
 const x = pcam.position.x - o.position.x,
  z = pcam.position.z - o.position.z;
 if (!liveDue(o, x, z, o.userData.p.radius)) return;
 const k = townSurface(o, x, z);
 if (k < 0 || wet(pcam.position.x, pcam.position.z)) return;
 livePrint(o, x, z, Ht(pcam.position.x, pcam.position.z) - o.position.y, k);
};
function fly(dt) {
 const f = keys.has('w') - keys.has('s'),
  sd = keys.has('d') - keys.has('a'),
  up = keys.has('e') - keys.has('q');
 if (!(f || sd || up) || !rmb || !flyable()) return;
 const sp = dt * (keys.has('shift') ? 16 : 4),
  fw = pcam.getWorldDirection(new V3());
 if (S.cam.walk) fw.setY(0).normalize();
 const d = fw
  .clone()
  .multiplyScalar(f * sp)
  .addScaledVector(new V3().crossVectors(fw, pcam.up).normalize(), sd * sp);
 if (!S.cam.walk) d.y += up * sp;
 pcam.position.add(d);
 if (S.cam.walk)
  for (const o of townLayers()) {
   const [dx, dz] = townPush(o, pcam.position.x - o.position.x, pcam.position.z - o.position.z, 0.3); /* the camera circle leaves house footprints and wall ribbons; gates are open */
   pcam.position.x += dx;
   pcam.position.z += dz;
   d.x += dx;
   d.z += dz;
   townWalk(o);
  }
 ctlC.target.add(d);
 if (S.cam.walk) eyeLevel();
 else {
  const up = standH(pcam.position.x, pcam.position.z) + 0.3 - pcam.position.y; /* flying never goes under the ground */
  if (up > 0) (pcam.position.y += up, ctlC.target.y += up);
 }
 flying = true;
 dirty('cam');
}
/* every frame on the 10 km map: whatever moved the camera (wheel, drag, a tile that loaded higher), it never stays in the ground; Walk keeps its eye height */
const keepAbove = () => {
 if (!S.world.on || mode !== 'edit' || !macro.S) return;
 const up = standH(pcam.position.x, pcam.position.z) + (S.cam.walk ? S.cam.eye : 0.3) - pcam.position.y;
 if (!(up > 0.02)) return;
 pcam.position.y += up;
 ctlC.target.y += up;
 dirty('cam');
};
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
let wheelT = 0,
 focA = 0; /* the wheel lens zoom's unrounded focal */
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
   const d = pcam.getWorldDirection(new V3()).multiplyScalar(-Math.max(-4, Math.min(4, e.deltaY * (e.deltaMode === 1 ? 16 : 1) * 0.02)) * (e.shiftKey ? 5 : 1)); /* deltaMode 1 = lines (Firefox) */
   pcam.position.add(d);
   ctlC.target.add(d);
   if (S.cam.walk) eyeLevel();
   dirty('cam');
  } else {
   if (Math.round(focA) !== S.cam.focal) focA = S.cam.focal; /* the focal changed elsewhere (slider, keys, a shot) */
   focA = Math.max(14, Math.min(300, focA * Math.exp(-e.deltaY * (e.deltaMode === 1 ? 16 : 1) * 0.0012))); /* unrounded: small trackpad-pinch steps add up; deltaMode 1 = lines (Firefox) */
   S.cam.focal = Math.round(focA);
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
      endTool();
     }
   }
   return stop();
  }
  if (mode !== 'edit') return;
  if (tool?.type === 'sketch') {
   skDown(e, el);
   return stop();
  }
  if (tool?.type === 'place') {
    const point = updatePlacePoint(e);
    if (point) placeAt(point);
   return stop();
  }
   const g = tool && hitGround(e);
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
  const sh = sel?.userData.p?.sk && skHandle(e, el);
  if (sh) {
   skGrab(e, el, sh);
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
  // a real left press only: presses forwarded from the grey margin arrive as orbit / pan buttons and must not drop points outside the canvas
  if (tr && !e.button && (e.shiftKey || e.altKey)) {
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
 if (drag?.type === 'skh') return skDrag(e);
 if (tool?.type === 'sketch') return tool.on && skMove(e);
 if (!drag && tool?.type === 'place') return updatePlacePreview(updatePlacePoint(e));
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
const greySurf = e => {
 const o = canvas.getBoundingClientRect(),
  x = e.clientX - o.left,
  y = e.clientY - o.top,
  d = ([a, b, w, h]) => Math.hypot(Math.max(a - x, 0, x - a - w), Math.max(b - y, 0, y - b - h));
 return PR.reduce((m, q) => (d(q.cell) < d(m.cell) ? q : m), PR[0])?.el ?? sL;
};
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
export function cancelStroke() {
 const t = tool;
 t.on = false;
 if (t.type === 'draw') {
  t.pts = [];
  setLine(preview, []);
 } else if (t.type === 'sketch') {
  t.pts = [];
  setLine(preview, []);
 } else if (t.type === 'sculpt') sculptEnd();
 else if (t.type === 'lake') lakeLq();
 else strokeEnd();
}
/* a painted lake / ice stroke rebuilds the water and ice meshes (lkBuild runs a microtask later): Live's nodes (planar reflections, snow) go back on through water.js lkHook, at the end of every lkIce */
function lakeLq() {
 lakeEnd();
}
lkHook.fn = () => lqWas && lqMats();
frame.addEventListener('pointermove', e => {
 if (mode !== 'edit' || e.timeStamp - stT < 60) return;
 stT = e.timeStamp;
 const g = hitGround(e);
 ui.xy = g ? `X ${g.x.toFixed(1)}   Z ${g.z.toFixed(1)}   height ${g.y.toFixed(1)} m` : '';
});
setInterval(
 () =>
  (ui.view = `${PR.map(q => CAMN[q.c] + (q.sh !== 'ed' ? ' ' + SHN[q.sh] : '')).join(' | ')} · ${S.cam.focal} mm · ${objs.children.length} layers${EV.on ? ` · contours every ${EV.cur} m` : ''}`),
 400
);
frame.addEventListener(
 'pointerup',
 e => {
  if (drag) {
   dragEnd();
   return e.stopPropagation();
  }
  if (!tool?.on) return;
  tool.on = false;
  e.stopPropagation();
  if (tool.type === 'draw') drawPreview();
  else if (tool.type === 'sketch') skEnd();
  else if (tool.type === 'sculpt') sculptEnd();
  else if (tool.type === 'lake') lakeLq();
  else strokeEnd();
 },
 true
);
function dragEnd() {
 const d = drag;
 drag = null;
 d.type === 'pt' || d.type === 'skh' ? build(d.o) : camSettled();
 commit();
}
/* a cancelled touch or a lost capture (alt-tab mid-drag) ends the drag too, else the next plain move kept looking */
['pointercancel', 'lostpointercapture'].forEach(t => frame.addEventListener(t, () => drag && dragEnd(), true));
// lens bar, guides, walk
function lensUI() {
 document.querySelectorAll('#lens [data-f]').forEach(b => b.classList.toggle('on', +b.dataset.f === Math.round(S.cam.focal)));
 // the slider and Inspire me set any f-stop; show the nearest stop (in log terms) instead of a blank box
 $('fst').value = [...$('fst').options].reduce((b, o) => (Math.abs(Math.log(o.value / S.cam.fStop)) < Math.abs(Math.log(b.value / S.cam.fStop)) ? o : b)).value;
 $('walk').classList.toggle('on', S.cam.walk);
 $('mGuides').textContent = guides ? 'Hide composition guides' : 'Show composition guides';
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
// trace preview: the focused camera pane (or the first, or the single view) goes Render; again turns it back
$('live').onclick = () => {
 const v = visP(PN),
  r = v.findIndex(q => q.sh === 'render');
 if (r >= 0) setPane(r, { sh: lq ? 'live' : 'ed' });
 else setPane(v[PN.f].c === 'cam' ? PN.f : Math.max(0, v.findIndex(q => q.c === 'cam')), { sh: 'render' });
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
$('mGuides').onclick = () => {
 guides = !guides;
 $('guides').classList.toggle('on', guides && mode !== 'render' && camVis());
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
export function renderShots() {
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
mount(Canvas, { target: $('graphPanel') });
GW = wireGraph({
 world,
 gui,
 panel: () => $('graphPanel'),
 sync,
 commit,
 rebuild: {
  terrain: () => {
   buildTerrain();
   applyFog();
  },
  /* a panel edit of tree layer n (graph/ui/wire.js): record it on the layer, regrow the touched layers once */
  treeEdit: (n, local, k, v) => {
   const o = objs.children.filter(c => c.userData.kind === 'trees')[n - 1];
   if (!o) return;
   editTree(o.userData.p, local, k, v);
   treeDirty.add(o);
   local && local !== '@part' && o.userData.TM && !o.userData.p.sk?.g && liveT(o, local); /* drawn at once; the regrow of every shape follows when the edits pause */
  },
  trees: () => {
   treeDirty.forEach(o => o.parent && build(o));
   treeDirty.clear();
  },
  /* house layer n the same way (lib/houseGroups.js); its transform stays the object's (moved in the viewport) */
  houseEdit: (n, local, k, v) => {
   const o = objs.children.filter(c => c.userData.kind === 'building')[n - 1];
   if (!o || (!local && ['x', 'z', 'rot'].includes(k))) return;
   editHouse(o.userData.p, local, k, v);
   houseDirty.add(o);
  },
  houses: () => {
   houseDirty.forEach(o => o.parent && build(o));
   houseDirty.clear();
  },
  sky: applySky,
  sun: applySun,
  wind: () => {
   world.run();
   swaySync();
  },
  fog: () => world.atmosphere('fog'),
  snow: () => {
   world.atmosphere('snow');
   lifeQ();
  }
 }
});
GW.synced();
fieldPreview.attach(scene, Ht);
wireMacro({ scene, Ht, tCol, farHills, rebuild: buildTerrain, refog: () => world.atmosphere('fog'), dirty });
onShade(() => traced() && dirty('scene')); /* Render's far rock holds the light of the sun on its relief (macro/chunks.js reliefK): made anew with the mountains' shadow */
onMacro(() => {
 reseatScene(); /* after wireMacro's own handler: the terrain is rebuilt first */
 aimSun(); /* the macro world moved the ground: the shadow box re-aims */
 if (S.cam.af) applyCam(); /* the mountains came or went: focus again */
 /* plan 4a: frozen window layers follow the world. After a seed, cover, treeline or snowline change the unedited ones regenerate (edited layers stay) */
 if (macro.S && objs.children.some(o => o.userData.kind === 'trees' && o.userData.p.gen && o.userData.p.gen.worldHash !== worldHash(macro.world))) freezeWorld();
});
initGraphDraw({ scene, Ht, ground: hitGround, rayOf: e => (pick(e) ? ray.ray : null), startBrush, setBrushSize: r => (B.paint.size = r), wake: () => (wake = performance.now()) });
initLayerView({ scene, wake: () => (wake = performance.now()), roots: { terrain: () => [terrain], water: () => [water, shore], forest: () => objs.children.filter(o => ['trees', 'scatter', 'birds'].includes(o.userData.kind)), houses: () => objs.children.filter(o => o.userData.kind === 'building'), ground: () => LIFE.children.filter(o => o.name !== 'plants'), foliage: () => LIFE.children.filter(o => o.name === 'plants') } });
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
// or, if its builder set o.userData.tick(o, t) and that returns true, only updates in place (transform refit only; false = rebuild). Birds just need a `t` in p
anim.register('follow', t => {
 for (const o of objs.children) {
  const u = o.userData,
   p = u.p;
  if (typeof p?.t !== 'number') continue;
  if (u.tw !== p.t) u.t0 = p.t - anim.prev;
  const n = u.t0 + t;
  if (n === p.t) continue;
  p.t = u.tw = n;
  if (u.tick?.(o, n) ?? false) dirty('xf');
  else {
   build(o);
   anim.geo = true;
  }
 }
});
const camKey = () => ({ t: S.anim.t, pos: pcam.position.toArray(), target: ctlC.target.toArray(), focal: S.cam.focal, focus: S.cam.focus });
let animCancel = false,
 arBusy = false;
const sleep = ms => new Promise(r => setTimeout(r, ms));
async function animRender({ samples, fmt }) {
 // every frame to `samples`, denoised, captured; static geometry stays put: camera frames use updateCamera, flakes a transform refit, only birds / p.t objects rebuild the scene
 if (anim.busy || arBusy) return;
 arBusy = true; /* anim.busy is only set once renderSeq starts: a second click during setMode would start a second run */
 animCancel = false;
 const was = mode;
 try {
  if (mode !== 'render') await setMode('render');
  const out = await anim.renderSeq({
   fmt,
   cancelled: () => animCancel,
   progress: (i, n, m) => (ui.tl = i < n || m ? { i, n, m } : null),
   async setFrame() {
    sched.cancel('rebuild');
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
 arBusy = false;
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
// panels and workspaces (ui/dock.js). A workspace keeps the panel layout and the viewport panes
const WS = {
 Edit: { layout: { L: { g: [{ t: ['tools'] }] }, R: { w: 300, g: [{ t: ['layers'], h: 260 }, { t: ['props'], h: 340 }, { t: ['adjust'], h: 380 }] }, B: { g: [{ t: ['render'] }, { t: ['status'] }] } }, panes: { s: '1', p: [{ c: 'cam', sh: 'ed' }] } },
 Animate: { layout: { L: { g: [{ t: ['tools'] }] }, R: { w: 300, g: [{ t: ['layers', 'shots'], h: 300 }, { t: ['props'], h: 360 }] }, B: { g: [{ t: ['render'] }, { t: ['timeline'], h: 200 }, { t: ['status'] }] } }, panes: { s: '1', p: [{ c: 'cam', sh: 'ed' }] } },
 Render: { layout: { L: { g: [{ t: ['tools'] }] }, R: { w: 320, g: [{ t: ['adjust', 'props'], h: 620 }, { t: ['shots', 'layers'], h: 300 }] }, B: { g: [{ t: ['render'] }, { t: ['status'] }] } }, panes: { s: '1', p: [{ c: 'cam', sh: 'render' }] } },
 Compare: { layout: { L: { g: [{ t: ['tools'] }] }, R: { w: 280, g: [{ t: ['layers', 'props', 'shots'], h: 420 }, { t: ['adjust'], h: 420 }] }, B: { g: [{ t: ['render'] }, { t: ['status'] }] } }, panes: { s: 'h2', p: [{ c: 'cam', sh: 'live' }, { c: 'cam', sh: 'render' }] } },
 Nodes: { layout: { L: { g: [{ t: ['tools'] }] }, R: { w: 300, g: [{ t: ['layers'], h: 240 }, { t: ['props'], h: 300 }, { t: ['adjust'], h: 380 }] }, B: { g: [{ t: ['graph'], h: 460 }, { t: ['status'] }] } }, panes: { s: '1', p: [{ c: 'cam', sh: 'ed' }] } }
};
panels({ host: $('app'), store: $('pnStore'), regions: { L: $('dkL'), R: $('dkR'), B: $('dkB') }, float: $('dkF'), main: $('main'), menu: $('mWin'), presets: WS, panes: { get: () => structuredClone(PN), set: P => setPanes(P) } });
hint(selHint());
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
// Live quality: one pipeline per camera, rebuilt when a toggle changes
/* Live while the camera moves (LQM): a camera that moved in the last LQM.hold ms draws at LQM.scale resolution through a second pipeline without the passes in LQM.q;
   once it stops, the full pipeline takes over again with its TRAA history restarted and converges as before, so the settled image is the same. Both pipelines stay
   built (per camera, kind and size), so switching costs no shader build. console: fs.lqMove() reads / edits it */
const LQM = { on: true, scale: 0.5, hold: 250, gi: true, seed: true, warm: true /* pre-build the moving pipeline while settled (pass) */, share: true /* still and moving pipelines share their screen probes (lqStore) */, slow: 4, d0: 4, q: { ssgiLite: true } },
 lqCamK = new Map(),
  lqLast = new Map(),
 lqMv = new Map(), /* per pane + camera: moving at its last Live pane frame (multi-pane TRAA restart on a cut) */
 lqJp = new Map(); /* per pane + camera: last frame's position and view direction (a jump cuts the history) */
let lqGiN = 0,
 lqFit = [1, 1],
 lqVP = null;
/* var + function: the layout runs lqUnclip before this part of the module has run */
var lqZ = null; /* the canvas's CSS size while the moving pipeline draws into a slightly larger, clipped one */
function lqUnclip() {
 if (!lqZ) return;
 lqZ = null;
 Object.assign(renderer.domElement.parentElement.style, { width: '', height: '', overflow: '' });
}
/* moved: the world matrix or the lens changed. The lens is read from the camera's own fields, not the projection matrix: its [0] holds the aspect, which the
   half-res drawing buffer rounds differently, so every switch between the two pipelines looked like a move and a still camera flipped between them every
   LQM.hold ms (tools/live-audit/motion.py: hold .MMMMM.MMMMM). A pane resize wakes the loop on its own.
   slow: a move under LQM.slow full-res pixels a frame (rotation, plus translation seen at LQM.d0 m) stays on the full pipeline, whose TRAA reprojects it cleanly;
   on the half-res one a slow pan crawled (every edge re-sampled at half res each frame: tools/live-audit/artifacts.py EDGE-CRAWL x6-13 on Forest Path / Hill Line). A held drag
   that pauses stays moving for 1 s, so a hand that stops and goes does not flip the pipelines.
   Per camera, compared in place (perf-live: no per-frame string or matrix clone): k[0..15] the world matrix, [16..21] the lens fields, [22] this camera's last move time */
const lqLens = cam => [cam.fov, cam.zoom, cam.left, cam.right, cam.top, cam.bottom];
/* Live frame-time governor (LQG) and the moving pipeline's resolution: it drew at a fixed LQM.scale (half) however fast the GPU was.
   LQG times the Live pane's frames (EMA of the frame-to-frame interval; pauses over 500 ms are no frame time). At the start of each move it steps the moving scale
   through LQG.steps from the last move's frame time: up when that ran under LQG.lo x the LQG.ms budget, down when it ran over the budget. Each scale keeps its own
   built pipeline (lqPipes key), so a step costs a shader build only the first time. Settled frames over LQG.thin x the budget update the GI cache on every other
   frame, as moving ones do (back to every frame under 0.7 x that). Single pane only: panes and the quick render keep their fixed settings.
   console: fs.lqGov() reads / edits it (on: false = the fixed LQM.scale and the GI cache every settled frame, as before) */
const LQG = { on: true, ms: 33, lo: 0.6, thin: 2, steps: [0.5, 0.625, 0.75], i: 0, ema: 0, emaS: 0, t: -1, mv: false, slow: false };
const lqGovTick = (t, mv) => {
 const dt = LQG.t < 0 ? 0 : t - LQG.t;
 LQG.t = t;
 if (mv !== LQG.mv) {
  if (mv && LQG.ema) LQG.i = Math.max(0, Math.min(LQG.steps.length - 1, LQG.i + (LQG.ema < LQG.ms * LQG.lo ? 1 : LQG.ema > LQG.ms ? -1 : 0)));
  LQG.mv = mv;
  return; /* the switch frame (pipeline change, maybe a resize) is no measure of either */
 }
 if (!(dt > 0 && dt < 500)) return;
 if (mv) LQG.ema = LQG.ema ? LQG.ema * 0.8 + dt * 0.2 : dt;
 else {
  LQG.emaS = LQG.emaS ? LQG.emaS * 0.9 + dt * 0.1 : dt;
  LQG.slow = LQG.emaS > LQG.ms * LQG.thin ? true : LQG.emaS < LQG.ms * LQG.thin * 0.7 ? false : LQG.slow;
 }
};
const lqScale = () => (LQG.on ? LQG.steps[LQG.i] : LQM.scale);
const lqMoving = cam => {
 cam.updateMatrixWorld(); /* the controls moved the camera this frame, but its world matrix is only refreshed by the draw: without this a move was seen a frame late */
 const e1 = cam.matrixWorld.elements,
  Ln = lqLens(cam),
  now = performance.now();
 let k = lqCamK.get(cam);
 if (!k) {
  lqCamK.set(cam, (k = new Float64Array(23)));
  k.set(e1);
  Ln.forEach((v, i) => (k[16 + i] = v ?? 0));
  k[22] = -1e9;
 } else {
  let lc = false,
   mc = false;
  for (let i = 0; i < 6; i++) lc ||= k[16 + i] !== (Ln[i] ?? 0);
  for (let i = 0; i < 16; i++) mc ||= k[i] !== e1[i];
  if (lc || mc) {
   const e0 = k;
   const th = Math.acos(Math.min(1, Math.abs(e0[8] * e1[8] + e0[9] * e1[9] + e0[10] * e1[10]))) + Math.acos(Math.min(1, e0[0] * e1[0] + e0[1] * e1[1] + e0[2] * e1[2])) * 0.5;
   const tr = Math.hypot(e1[12] - e0[12], e1[13] - e0[13], e1[14] - e0[14]);
   const fpx = cam.isPerspectiveCamera ? (0.5 * renderer.domElement.clientHeight * dprC() * S.render.res) / Math.tan((0.5 * cam.fov * Math.PI) / 180 / (cam.zoom || 1)) : 0;
   if (lc || !fpx || (th + tr / LQM.d0) * fpx > LQM.slow) k[22] = now;
   k.set(e1);
   Ln.forEach((v, i) => (k[16 + i] = v ?? 0));
  }
 }
 return LQM.on && (now - k[22] < LQM.hold || (!!drag && now - k[22] < 1000));
};
const LQP = new Map(),
 lqPipes = (cam, mv = false, qk = false, pk = '0:' + cam.uuid, sc = mv ? lqScale() : 1) => {
  /* pk: pane index + camera, so two panes on one camera keep their own TRAA history */
  const key = [renderer.domElement.width, +mv, +qk, qk ? QK.k : '', +(S.art.glare > 0), sc].join(); /* nothing of the lens: it reaches the pipeline as uniforms (pipe.js, camfx.js); qk: the quick render variant (no TRAA, full-size SSGI / SSR); glare: lamp glare on (its passes are only built when used) */
  let m = LQP.get(pk);
  if (!m) LQP.set(pk, (m = new Map()));
  let p = m.get(key);
  if (!p) {
   for (const [k, o] of m) if (k.split(',')[1] === '' + +mv && k.split(',')[2] === '' + +qk && k.split(',')[5] === '' + sc) o.dispose(), m.delete(k); /* the same kind and moving scale at an old size (LQG keeps one per scale) */
   m.set(key, (p = lqPipeNew(cam, mv, qk, sc, pk)));
   p.mv = mv;
  }
  return p;
 },
 /* one screen-probe store per view (pane + camera) and CSS size: its still and moving pipelines share their probes (screenprobes.js store), the quick render
    keeps its own. LQM.share false: each its own, as before. An entry whose pipelines are all gone holds no textures (refs 0) and is refilled by the next */
 LQPS = new Map(),
 lqStore = pk => {
  if (!LQM.share) return null;
  const z = renderer.getSize(new THREE.Vector2()); /* CSS size: the moving pipeline's smaller drawing buffer keeps it (pass() sizes it to cover the same box) */
  const k = pk + ',' + Math.round(z.x) + 'x' + Math.round(z.y);
  for (const [k2, v] of LQPS) if (!v.refs && k2 !== k) LQPS.delete(k2);
  return LQPS.get(k) ?? (LQPS.set(k, {}), LQPS.get(k));
 },
 lqPipeNew = (cam, mv, qk, sc = LQM.scale, pk = '0:' + cam.uuid) => lqPipe({ renderer, scene, overlay, cam, sun, shot: () => anim.playing || anim.busy, isCam: cam === pcam, gi: lqQ().gi !== false ? lqGi() : null, giReady: () => lqGiOk, sky: LQSKY, q: { gi: true, froxel: true, dof: true, sharpen: true, contact: true, fogblur: true, glare: S.art.glare > 0, ...lqQ(), ...(mv ? { fxy: sc, ...LQM.q } : {}), probeStore: qk ? null : lqStore(pk), scale: Math.min(1, Math.max(0.5, S.render.lq.scale || 1)), ...(qk ? { traa: false, full: true, ...QK.q } : {}) } });
function lqReset() {
 lqKey0 = JSON.stringify(S.render.lq);
 lqFog();
 if (lqWas && lqQ().gi !== false && !lqGiOk) ensurePT(), dirty('scene'); /* Live entered with GI off has no tracer yet: dirty() needs one to queue the GI build */
 LQP.forEach(m => m.forEach(p => p.dispose()));
 LQP.clear();
 lqLast.clear();
 wake = performance.now();
}
/* the slow-device switch (LOW) changed: store it on this computer and re-apply the knobs it sets */
function lowApply() {
 localStorage.setItem('fs.low', LOW.on ? '1' : '0');
 LQLOD.k = LOW.on ? LOW.lod : 2;
 sun.shadow.mapSize.setScalar(LOW.on ? LOW.shadow : 4096);
 shadowDirty();
 lodKey = '';
 layKey = '';
 layout();
 lqReset();
 lqMats();
}
// one viewport: scene, then overlay (gizmo, helpers, marks) on top
const AOP = new Map(),
 AOPL = new Map(),
 aoPipe = (cam, lin) =>
  (lin ? AOPL : AOP).get(cam) ??
  (lin ? AOPL : AOP).set(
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
    const c = sp.getTextureNode('output').mul(vec4(vec3(a.getTextureNode().r), 1));
    rp.outputNode = lin ? mix(c, ov, ov.a) : mix(renderOutput(c), renderOutput(ov, THREE.NoToneMapping), ov.a); /* lin: linear for a pane, the output pass encodes it */
    return rp;
   })()
  ).get(cam); // GTAO: contact darkening under trees, in wells and between rocks, like the traced light
// Live in a pane: a pipeline drawn straight to the canvas overwrites the other panes, so it renders linear colour (lin) into a canvas-sized target and PQ draws that
// into the pane rect through the normal output pass, which tone maps and encodes it once (the pipeline's own encoded output got it twice: washed white)
const PRT = new THREE.RenderTarget(1, 1, { type: THREE.HalfFloatType }),
 PQ = new THREE.QuadMesh(new THREE.MeshBasicNodeMaterial({ map: PRT.texture, depthTest: false, depthWrite: false }));
const quick = quickSetup({ renderer, PRT, S, pcam, overlay, canvas, pass: devPass, layout, compose, hud: t => ($('hud').textContent = t),
 wake: () => {
  wake = performance.now();
  /* the quick render is done: free its pipelines (key part 2: qk) */
  LQP.forEach(m => m.forEach((p, k) => k.split(',')[2] === '1' && (p.dispose(), m.delete(k))));
 },
 fog: () => lqFog(),
 ready: async frame => {
  await treesDone();
  await PTQ.catch(() => {}); /* a Live GI build (lqBuild: the tracer's materials on) finishes first; pass() skips Live while one runs */
  applyLOD(pcam);
  for (let i = 0; i < 30; i++) {
   await frame();
   if (!impWait()) break;
   applyLOD(pcam);
  }
 },
 pre: () => {
  const a = updateChunks(pcam);
  return macroForest.update(pcam) || a;
 }
});
// AO in a pane: drawn straight to the canvas, the next pane's output pass copied its own buffer over it (only the last panes showed),
// so like Live it renders linear into PRT and PQ draws that through the same output pass as the plain panes
function aoSub(cam, r) {
 const z = renderer.getDrawingBufferSize(new THREE.Vector2());
 PRT.setSize(z.x, z.y);
 renderer.setRenderTarget(PRT);
 aoPipe(cam, true).render();
 renderer.setRenderTarget(null);
 renderer.setViewport(...r);
 renderer.setScissor(...r);
 PQ.render(renderer);
}
/* one Live draw's set-up of a pane through its settled (mv false) or moving pipeline at moving scale sc: the drawing buffer for that kind, the pipeline (a new one is drawn once first), its fit and the TRAA history hand-over. Returns the pipeline, ready for lin() + render() */
function lqDraw(cam, r, mv, sub, sc, pk) {
 const pf = dprC() * S.render.res * (LOW.on ? LOW.res : 1),
  pr = pf * sc;
 if (renderer.getPixelRatio() !== pr || (!mv && lqZ)) {
  /* moving: the drawing buffer is ceil(W/2) x ceil(H/2) of the full W x H, its CSS box sized so one of its pixels covers exactly 2x2 full ones and #frame clips
     the spare half row / column. floor(size * pr) of the old resize gave 597 rows for 1195 / 2, stretched by the browser over 597.5: every hand-over slid the
     whole image by up to half a pixel (tools/live-audit: the moving frames came out 1 px shorter). Only a single pane moves (mv needs !sub), so r is the whole canvas */
  const z = lqZ && renderer.getPixelRatio() !== pf ? lqZ : renderer.getSize(new THREE.Vector2());
  renderer.setPixelRatio(pr); /* setPixelRatio resizes the canvas itself */
  if (mv) {
   const W = Math.floor(z.x * pf),
    H = Math.floor(z.y * pf),
    bw = Math.ceil(W * sc),
    bh = Math.ceil(H * sc);
   lqZ = z;
   Object.assign(renderer.domElement.parentElement.style, { width: z.x + 'px', height: z.y + 'px', overflow: 'hidden' });
   renderer.setSize((bw + 1e-3) / pr, (bh + 1e-3) / pr);
   lqFit = [bw / (W * sc), bh / (H * sc)];
   lqVP = [0, 0, bw / pr, bh / pr];
  } else {
   lqUnclip();
   renderer.setSize(z.x, z.y);
   renderer.setViewport(...r);
   renderer.setScissor(...r);
  }
 }
 const lp = lqPipes(cam, mv, QK.on, pk, sc);
 if (mv && lqZ) renderer.setViewport(...lqVP), renderer.setScissor(...lqVP);
 lp.fit(...(mv && lqZ ? lqFit : [1, 1])); /* before the seed, which maps between the two fits */
 /* a pipeline's first draw comes out black (every Live feature off still did; the next frame's is right): a new one (lens, size, DOF gate, Live on) flashed a
    black frame, and the seeded switch to it faded in from black over ~6 frames. Draw it once into the same target first and step the node frame (nfTick),
    so the real draw runs its once-per-frame nodes (scene pass, TRAA) again as a frame of its own and replaces it before the canvas is shown; the seed /
    restart below then sets its history as for any switch */
 if (!lp.warm) {
  lp.warm = true;
  lp.lin(sub);
  if (sub) {
   const z = renderer.getDrawingBufferSize(new THREE.Vector2());
   PRT.setSize(z.x, z.y);
   renderer.setRenderTarget(PRT);
  }
  const a = cam.aspect;
  lp.render();
  nfTick();
  if (cam.aspect !== a) (cam.aspect = a), cam.updateProjectionMatrix();
  if (sub) renderer.setRenderTarget(null), renderer.setViewport(...r), renderer.setScissor(...r);
 }
 /* a still / moving switch (or quick render on / off): its TRAA history is from the last time it drew, at another view. LQM.seed starts it from the image the
    other pipeline just showed (pipe.js seed; a restart where that one has no TRAA). Real cuts keep cut() */
 if (lqLast.get(pk) !== lp) (LQM.seed ? lp.seed(lqLast.get(pk)) : lp.restart()), lqLast.set(pk, lp), (lp.age = 0);
 return lp;
}
/* the camera the GI cache follows: the camera's Live pane, else the first Live pane */
function giCamOf(c = pcam) {
 return (PR.find(q => q.sh === 'live' && q.cam === pcam) ?? PR.find(q => q.sh === 'live'))?.cam ?? c;
}
function pass(cam, r, trc, lv, pi = 0) {
 if (r) {
  renderer.setViewport(...r);
  renderer.setScissor(...r);
 }
 const isP = cam === pcam,
  isT = cam === tcam;
 allFog().forEach(b => (b.visible = fogShow(b) && isP && !!trc));
 FOGD.value = isP && !trc ? fogD0 : 0;
 FOGH.value = Math.max(1, FTOP.value - Math.max(cam.position.y, FB0.value)); /* FB0 / FTOP: the fog layer as applyFog lifted it with the terrain */
 if (snowMesh) snowMesh.visible = isP;
 const Q = lv && lq && mode === 'edit' && !trc && cam !== tcam,
  A = !trc && !Q && S.render.edAO && cam !== tcam && !wantCap;
 const fq = { ...lqQ(), ...QK.q };
 FOGE.value = Q && (fq.froxel !== false || fq.vol) ? 0 : 1; /* the Live pipe fogs the frame itself (froxel, or the volume fallback): the editor fogNode stays off there */
 if (!Q) {
  scene.environmentIntensity = S.sky.intensity * envK(S);
  bounce.visible = true;
 }
 if (trc) cloudSync(pt, pcam);
 trc ? pt.renderSample() : A || Q || renderer.render(scene, cam);
 if (wantCap && !multi() && !Q) {
  const f = wantCap;
  wantCap = false;
  return cap(f);
 }
 camProxy.far = isT ? Math.min(150, Math.max(8, S.cam.focus)) : 6;
 camProxy.updateProjectionMatrix();
 camHelper.update();
 camHelper.visible = !isP;
 marks.visible = isT;
 flyL.visible = hlG.visible = !trc;
 tgt.position.copy(ctlC.target);
 camR.position.copy(pcam.position);
 const pxW = (tcam.top - tcam.bottom) / tcam.zoom / r[3];
 [tgt, camR, ...hnd.children.filter(c => c.userData.h)].forEach(h => h.scale.setScalar(isT ? 7 * pxW : h.position.distanceTo(cam.position) * 0.012));
 tc.getHelper().visible = !!tc.object && tc.camera === cam;
 if (isP && guides) {
  const x = new THREE.Euler().setFromQuaternion(pcam.quaternion, 'YXZ').x,
   y = 50 + (Math.tan(x) / Math.tan((pcam.fov * D2R) / 2)) * 50;
  $('hz').style.top = y + '%';
  $('hz').style.display = y > 0 && y < 100 ? '' : 'none';
 }
 if (Q) {
  if (lqBuild) {
   FOGE.value = 1;
   return; /* the Live GI build has the tracer's materials on (cardMats(true)): no Live frame for this pane until it is done; the loop and other panes keep running */
  }
  wake = wakeSelf = performance.now(); /* TAA converges over frames: keep drawing while Live is on (until lqIdle) */
  lqN++;
  if (S.fog.on && !drag && !lqMoving(cam)) buildPockets(); /* the pockets follow the camera once it settles (buildPockets keys on pcam itself) */
  const gOn = lqGiOk && lqQ().gi !== false && QK.q.gi !== false; /* QK.q: the quick render's slow-PC fallback */
  scene.environmentIntensity = S.sky.intensity * envK(S) * (gOn ? LQE.env : 1); /* the cache supplies the sky light and the bounce: the env and the hemisphere stand-in would count twice */
  bounce.visible = !gOn;
  const sub = multi() || QK.on,
   mvd = lqMoving(cam), /* asked in every layout, so its last-seen matrix is not stale when a split view goes back to one pane */
   mv = !sub && (lqWM ?? ((!wantCap || capMv) && mvd)); /* lqWM: the start-up warm (lqWarm) forces a pipeline variant */
  lqMovingNow = mv;
  if (!sub && lqWM === null) lqGovTick(performance.now(), mv);
  const sc = mv ? (lqWS ?? lqScale()) : 1; /* LQG: the moving pipeline's resolution scale for this move (lqWS: the warm-up's scale) */
  /* moving: the probes a move scrolls in are traced on every other frame (their 16 traces spread over twice the time) */
  const giCam = giCamOf(cam); /* one cache: snapped to every Live pane's camera in turn it never froze (no idle) and flickered */
  if (lqWM === null && gOn && cam === giCam && !(((mv && LQM.gi) || (!sub && LQG.on && LQG.slow)) && ++lqGiN % 2)) giObj?.update(cam, pt); /* LQG.slow: a settled frame over budget */
  const pk = pi + ':' + cam.uuid;
  /* the moving pipeline is built here, two frames after its settled twin first drew, by drawing it twice (its probe passes come in two alternating sets) before
     this frame's own draw replaces the picture. It used to be built on the first camera move after Live came on, a resize or a setting change: 1.6 s of
     frozen frames at the start of that drag (818, 397 and 398 ms, Forest Path). The settled pipeline does not draw in between, so its history is untouched (cur.mvb: once) */
  const cur = lqLast.get(pk);
  if (lqWM === null && LQM.on && LQM.warm && !mv && !sub && !wantCap && cur && !cur.mv && !cur.mvb && cur.n >= 2) {
   cur.mvb = true;
   const w = lqDraw(cam, r, true, false, lqScale(), pk);
   w.lin(false);
   w.render();
   nfTick();
   lqLast.set(pk, cur);
  }
  const lp = lqDraw(cam, r, mv, sub, sc, pk);
  lp.n = (lp.n ?? 0) + 1;
  if (sub) {
   if (mvd) lqMvT = performance.now();
   const m = mvd;
   if (m && !lqMv.get(pk)) (lp.cut ?? lp.restart).call(lp), (lp.age = 0); /* a pane's camera cut or started moving: its history (TRAA and froxel) is from the old view */
   lqMv.set(pk, m);
  }
  /* a camera cut (> 20 m or > 60 deg since this pane's last frame): history from the old view, also while already moving */
  const ce = cam.matrixWorld.elements;
  const j = lqJp.get(pk) ?? lqJp.set(pk, new Float64Array([ce[12], ce[13], ce[14], ce[8], ce[9], ce[10]])).get(pk);
  const jump = Math.hypot(ce[12] - j[0], ce[13] - j[1], ce[14] - j[2]) > 20 || ce[8] * j[3] + ce[9] * j[4] + ce[10] * j[5] < 0.5;
  if (jump) (lp.cut ?? lp.restart).call(lp), (lp.age = 0);
  j.set(ce.slice(12, 15));
  j[3] = ce[8];
  j[4] = ce[9];
  j[5] = ce[10];
  lp.age = (lp.age ?? 0) + 1;
  const capNow = wantCap && !multi() && (capMv || lp.age >= 30); /* export a converged frame: 30 frames after a TRAA restart. liveSnap (capMv) takes the frame as drawn: the motion recorder draws one frame per capture, so waiting for 30 deadlocked it after every pipeline switch */
  lp.lin(sub);
  if (sub) {
   const z = renderer.getDrawingBufferSize(new THREE.Vector2());
   PRT.setSize(z.x, z.y);
   renderer.setRenderTarget(PRT);
  }
  const a0 = cam.aspect;
  const ov0 = overlay.visible;
  if (capNow) overlay.visible = false; /* the export leaves out the editor overlay (gizmo, helpers, marks) */
  const out = lp.render(); /* export after the Live pipeline has drawn, so the file is what Live shows */
  overlay.visible = ov0;
  FOGE.value = 1; /* draws outside pass() (thumbnails) keep the editor haze */
  if (!QK.on) {
   /* no Live pane shows these views any more: free their pipelines (dispose releases their share of the screen-probe store), history and move state */
   const lvK = new Set(PR.flatMap((x, i) => (x.sh === 'live' ? [i + ':' + x.cam.uuid] : []))),
    lvC = new Set(PR.filter(x => x.sh === 'live').map(x => x.cam));
   for (const k of [...LQP.keys()]) if (!lvK.has(k)) (LQP.get(k).forEach(o => o.dispose()), LQP.delete(k), lqLast.delete(k), lqMv.delete(k), lqJp.delete(k));
   for (const c of [...lqCamK.keys()]) if (!lvC.has(c)) lqCamK.delete(c);
  }
  /* TRAA's setViewOffset sets aspect = buffer w/h (rounded): at the moving half size that differs from the pane's, lqMoving saw a lens change every frame and Live stayed at half res */
  if (cam.aspect !== a0) (cam.aspect = a0), cam.updateProjectionMatrix();
  if (sub) {
   if (QK.rec) QK.add(); /* quick render: PRT is summed into the accumulation target, not drawn */
   renderer.setRenderTarget(null);
   renderer.setViewport(...r);
   renderer.setScissor(...r);
   if (!QK.on) PQ.render(renderer);
  }
  if (!multi()) grainTick(performance.now()); /* multi: the end-of-loop grainTick reads the finished canvas */
  if (capNow) {
   const f = wantCap;
   wantCap = false;
   cap(f);
  }
  return out;
 }
 if (A && multi()) return aoSub(cam, r);
 if (A) return aoPipe(cam).render();
 renderer.clearDepth();
 renderer.render(overlay, cam);
}

/* Live warm-up: the first camera move, the first long lens and a first look at far trees each cost one 170-400 ms frame (shaders and render objects built on first use).
   Here each Live pane draws its settled and its moving pipeline (at the governor's scale) a few times through pass() with (a) every tree level shown (an empty level is
   visible=false: no render object, so its pipeline built on first fill; here count 1 at a zero matrix, culling off) and (b) the DoF forced on (LQF.dof: its CoC / Blur64 / Blur16 /
   Composite quads). Run at the end of the Live build (before lqReady resolves), and from the loop once the canvas size or the Live quality key has held 400 ms. The warm skips the
   governor, the GI update and the mvb pre-build (lqWM); its pipelines end settled with a restarted history, as after any pipeline change */
let lqWM = null /* null: a normal frame; else the variant pass() must draw (true: moving) */,
 lqWS = null /* the moving scale the warm draws (null: the governor's) */,
 lqWK = '' /* the key the pipelines were last warmed for */,
 lqWK0 = '',
 lqWT = 0,
 lqWarming = false;
/* the pipeline count is in the key: a material that first shows up after the warm (terrain or buildings still loading) has no moving variant yet, and the first move then built it (9 s for the mountain terrain) */
let lqMvT = 0; /* when a Live camera last moved: no warm in the middle of a move */
const lqWKey = () => [renderer.domElement.width, renderer.domElement.height, multi(), PR.map(q => q.sh).join(), JSON.stringify(lqQ()), S.art.glare > 0, LOW.on, renderer._pipelines?.caches?.size ?? 0].join();
function lqWarm() {
 const lv = PR.filter(q => q.sh === 'live');
 if (lqWarming || !lv.length || !lqWas || mode !== 'edit' || lqBuild || QK.on || wantCap || traced() || lqZ || (lqQ().gi !== false && !lqGiOk)) return;
 lqWarming = true;
 lodKey = '';
 lodAt = 0;
 lodTick(performance.now()); /* the first re-bucket from the Live camera (fills the impostor level, bakes it) happens here, not in the first frame of a camera move */
 const F = [],
  G = [],
  sc = renderer.getScissorTest(),
  Lr = live() && pt;
 /* an empty impostor level holds the plain material: force the baked quad + impostor material now, so its pipeline compiles here and not when the level first fills (150-245 ms frame) */
 scene.traverse(o => {
  const L = o.userData.lod,
   I = L?.vox && !noImp && L.vox.get(renderer);
  I && L.ms.forEach((im, l) => l > 2 && !im.count && im.instanceMatrix.count > 0 && G.push([im, im.geometry, im.material, (im.geometry = impGeo(im, I)), (im.material = I.mat)]));
 });
 scene.traverse(o => o.userData.lod?.ms?.forEach(im => im.instanceMatrix.count > 0 && !(im.visible && im.count) && F.push([im, im.count, im.visible, im.frustumCulled, im.instanceMatrix.array.slice(0, 16)])));
 F.forEach(([im]) => ((im.count = 1), (im.visible = true), (im.frustumCulled = false), im.instanceMatrix.array.fill(0, 0, 16), (im.instanceMatrix.needsUpdate = true)));
 LQF.dof = true;
 try {
  renderer.setScissorTest(true);
  /* every scale the governor can pick has its own moving pipeline (own SSGI / SSR nodes: 107-132 ms to build): all are drawn here, or the first move at a new scale built one */
  const scs = LQG.on ? LQG.steps : [null];
  for (const [mv, n, sw] of [[false, 2], ...scs.map(s => [true, 2, s]), [false, 1]])
   for (let i = 0; i < n && (!mv || (!multi() && LQM.on)); i++)
    for (const q of lv) {
     lqWS = sw ?? null;
     nfTick(); /* the passes and TRAA step once per node frame */
     sun.shadow.needsUpdate = true; /* the shadow pass draws the forced levels too */
     fitCam(q);
     renderer.clearDepth();
     renderer.setViewport(...q.r);
     renderer.setScissor(...q.r);
     if (Lr) fogVis(false);
     lqWM = mv;
     pass(q.cam, q.r, false, true, PR.indexOf(q));
     if (q.cam.view?.enabled) q.cam.clearViewOffset();
    }
 } catch (e) {
  console.warn('lq warm', e);
 } finally {
  lqWM = null;
  lqWS = null;
  LQF.dof = false;
  lqWarming = false;
  G.forEach(([im, g, m]) => ((im.geometry = g), (im.material = m)));
  F.forEach(([im, c, v, fc, a]) => ((im.count = c), (im.visible = v), (im.frustumCulled = fc), im.instanceMatrix.array.set(a), (im.instanceMatrix.needsUpdate = true)));
  if (Lr) fogVis();
  renderer.setScissorTest(sc);
  const z = renderer.getSize(new THREE.Vector2());
  renderer.setViewport(0, 0, z.x, z.y);
  renderer.setScissor(0, 0, z.x, z.y);
  lv.forEach(q => {
   const p = lqLast.get(PR.indexOf(q) + ':' + q.cam.uuid);
   if (p) (p.mvb = true), p.restart(); /* the moving twin is built: no mvb pre-build; the history starts fresh from the next real frame */
  });
  shadowDirty();
  lqWK = lqWK0 = lqWKey();
  wake = performance.now();
 }
}

// ---------- loop ----------
let last = 0,
 wakeSelf = -1 /* the wake the Live pass set itself: any other value of wake is a real change */,
 wakeExt = 0,
 lqN = 0 /* Live frames drawn since the last real change */;
/* a settled Live view stops drawing and the canvas keeps its last frame, as Render stops when it is done: 3 s and 60 frames after the last change (TRAA and
   the fog have converged), once the GI probes are frozen, and only while nothing on screen moves by itself (birds, people, water; wind wakes the loop itself) */
const lqIdle = t =>
 t - wakeExt > 3000 &&
 lqN > 60 &&
 !tween &&
 !drag &&
 !tool?.on &&
 PR.some(q => q.sh === 'live') &&
 (!giObj || !lqGiOk || lqQ().gi === false || giObj.frozen()) &&
 (LOW.on ||
  (!objs.children.some(o => ['birds', 'flight', 'person', 'figure'].includes(o.userData.kind)) &&
   !(water.visible && water.geometry.attributes.position?.count))); /* slow device: birds, people and water stop when the view settles */
['pointermove', 'pointerdown', 'wheel', 'keydown', 'input', 'change'].forEach(e => addEventListener(e, () => (wake = performance.now()), true));
['pointerdown', 'pointermove', 'wheel', 'keydown'].forEach(e => addEventListener(e, ev => (ev.type !== 'pointermove' || ev.buttons) && (inT = performance.now()), true)); // hands-on input, for the Render pane pause
['click', 'change', 'input', 'wheel', 'keyup'].forEach(e => addEventListener(e, () => setTimeout(() => (wake = performance.now()), 30), true)); // any UI action (lens buttons, menus...) wakes the on-demand editor after its handler ran
/* axis gizmo in the corner of the free 3D view (Blender style). An SVG overlay: a second renderer.render into the canvas blanked the pane under WebGPU. Click an axis: the matching numpad view */
const vhSvg = document.createElementNS('http://www.w3.org/2000/svg', 'svg'),
 VH = [
  ['X', [1, 0, 0], '#e8616b', () => numView('3')],
  ['Y', [0, 1, 0], '#8cc63f', () => numView('7')],
  ['Z', [0, 0, 1], '#5b9bd5', () => numView('1')],
  ['', [-1, 0, 0], '#e8616b', () => numView('3', 1)],
  ['', [0, 0, -1], '#5b9bd5', () => numView('1', 1)]
 ],
 vhQ = new THREE.Quaternion(),
 vhV = new THREE.Vector3();
vhSvg.id = 'vhGizmo';
vhSvg.setAttribute('viewBox', '-40 -40 80 80');
document.body.append(vhSvg);
let vhOn = false;
function vhDraw(q) {
 const c = renderer.domElement.getBoundingClientRect();
 vhQ.copy(ecam.quaternion).invert();
 const a = VH.map(([l, v, col, on]) => (vhV.set(...v).applyQuaternion(vhQ), { l, col, on, x: vhV.x * 26, y: -vhV.y * 26, z: vhV.z })).sort((p, r) => p.z - r.z);
 vhSvg.innerHTML = a.map(p => (p.l ? `<line x1="0" y1="0" x2="${p.x}" y2="${p.y}" stroke="${p.col}" stroke-width="2"/>` : '') + `<circle cx="${p.x}" cy="${p.y}" r="${p.l ? 8 : 6}" fill="${p.col}" fill-opacity="${p.l ? 1 : 0.45}"/>` + (p.l ? `<text x="${p.x}" y="${p.y + 3.5}" text-anchor="middle">${p.l}</text>` : '')).join('');
 [...vhSvg.querySelectorAll('circle')].forEach((e, k) => ((e.onpointerdown = ev => (ev.stopPropagation(), a[k].on())), e.append(Object.assign(document.createElementNS('http://www.w3.org/2000/svg', 'title'), { textContent: 'Click: look along this axis (numpad 1 / 3 / 7)' }))));
 Object.assign(vhSvg.style, { left: c.left + q.r[0] + q.r[2] - 90 + 'px', top: c.top + q.r[1] + 10 + 'px' });
 vhOn = true;
}
const loopFn = t => {
 if (QK.on) return; /* a quick render drives its own frames */
 if (!applied) return;
 if (LOW.on && t - last < 1000 / LOW.fps - 2) return; /* slow device: frame cap */
 const dt = Math.min(0.1, (t - last) / 1000);
 last = t;
 fly(dt);
 keepAbove();
 tweenStep();
 crowdLodTick(viewCam());
 if (tool?.type === 'sculpt' && tool.on) sculptAt(dt);
 if (mode === 'render' && pt) {
  cloudSync(pt, pcam);
  pt.renderSample();
  grainTick(t);
  if (wantCap) {
   const f = wantCap;
   wantCap = false;
   cap(f);
  }
  return thumbTick();
 }
 const L = live() && pt;
 L || lqBuild || lodTick(t); /* lqBuild: the tracer's materials are on, no LOD swap mid-build */
 const vc = viewCam(); /* streaming follows the Live camera, else the active one (top view: the perspective camera), like lodTick */
 if (!lqBuild && macroForest.update(vc, multi())) wake = t; /* multi: no frustum cull, the other panes look elsewhere */
 if (S.wind.sway > 0) {
  windPrev.value = windTime.value;
  windTime.value = t / 1000;
  /* only a trees layer sways: with none, an idle editor keeps its on-demand rendering */
  if (!LOW.on && objs.children.some(o => o.userData.kind === 'trees')) wake = t; /* slow device: sway only while something else draws */
 }
 for (const c of [ctlE, ctlT, ctlC]) if (c.enabled && c.update()) wake = t;
 if (MF.M && !lqBuild && updateChunks(vc)) wake = t;
 if (wake !== wakeSelf) (wakeExt = wake), (lqN = 0);
 if (!L && lqIdle(t)) return; /* L: a Render pane is sampling, keep going */
 if (!L && t - wake > 1500 && !tween && !drag && !tool?.on) return; // editor renders on demand: an idle view costs no GPU (and its canvas reads back blank, so grain is rebuilt only on drawn frames)
 if (lqBuild && PR.some(q => q.sh === 'live')) return; /* the Live GI build has the tracer's materials on (editor panes too): draw nothing and the canvas keeps the last frame (controls ran above; LOD and streaming wait) */
 shadowTick(t);
 camProxy.position.copy(pcam.position);
 camProxy.quaternion.copy(pcam.quaternion);
 camProxy.fov = pcam.fov;
 camProxy.aspect = pcam.aspect;
 renderer.clear();
 if (lqWas && !lqBuild && !lqZ && !wantCap && PR.some(q => q.sh === 'live')) {
  const k = lqWKey(); /* canvas size or Live quality changed (pipelines rebuild): warm again once it holds 400 ms */
  if (k !== lqWK) k !== lqWK0 ? ((lqWK0 = k), (lqWT = t)) : t - lqWT > 400 && performance.now() - lqMvT > 400 && lqWarm();
 }
 // GPU budget: the Render pane stops sampling (keeps its image) while you work in another pane, then resumes
 if (L) pt.pause = multi() && (t - inT < 400 || !!drag || !!tween) && PR[hovI]?.sh !== 'render';
 else if (pt?.pause && mode === 'edit') pt.pause = false;
 $('panes').classList.toggle('paused', !!(L && pt.pause));
 renderer.setScissorTest(true);
 for (const q of [...PR].sort((a, b) => (b.sh === 'render') - (a.sh === 'render'))) {
  fitCam(q);
  renderer.clearDepth();
  renderer.setViewport(...q.r);
  renderer.setScissor(...q.r);
  if (L) fogVis(q.sh === 'render');
  pass(q.cam, q.r, L && q.sh === 'render', q.sh === 'live', PR.indexOf(q));
  if (q.cam === ecam && q.sh !== 'render' && mode === 'edit') vhDraw(q);
  if (q.cam.view?.enabled) q.cam.clearViewOffset();
 }
 if (L) fogVis();
 renderer.setScissorTest(false);
 if (!PR.some(q => q.cam === ecam && q.sh !== 'render') || mode !== 'edit') vhOn = false;
 vhSvg.style.display = vhOn ? '' : 'none';
 const z = renderer.getSize(new THREE.Vector2());
 renderer.setViewport(0, 0, z.x, z.y);
 renderer.setScissor(0, 0, z.x, z.y);
 fitCam(PR[hovI]);
 if (snapBack && !wantCap) setView(snapBack), (snapBack = null);
 grainTick(t);
 thumbTick();
};
renderer.setAnimationLoop(loopFn);
/* a hidden tab gets no requestAnimationFrame (and throttled timers), which froze Render and animation renders when switching tabs.
   While hidden, a Worker (its timers are not throttled) ticks the same loop, so sampling carries on. Visible again: rAF takes over */
{
 let bg = null,
  bgU = '';
 const stop = () => (bg?.terminate(), (bg = null));
 document.addEventListener('visibilitychange', () => {
  if (!document.hidden) return stop();
  if (bg || (LOW.on && mode !== 'render')) return; /* slow device: a hidden tab draws nothing (Render keeps sampling) */
  bgU ||= URL.createObjectURL(new Blob(['setInterval(()=>postMessage(0),16)'], { type: 'text/javascript' })); /* one URL for every hide */
  bg = new Worker(bgU);
  bg.onmessage = () => {
   if (!document.hidden) return;
   nfTick();
   loopFn(performance.now());
  };
 });
}

// ---------- autosave / save points (IndexedDB, see lib/saves.js) ----------
// every committed change is saved ~1.5 s later with a small canvas thumbnail (320 px). Nothing is saved before a scene is picked on the home screen (src/home.js).
const thumbTick = () => {
 const f = thumbCb;
 thumbCb = null;
 f?.();
}; // right after a frame, while the WebGPU canvas still holds it
const canvasThumb = (w = 320, ms = 1000) =>
 new Promise(r => {
  const to = setTimeout(() => {
   if (thumbCb === cb) thumbCb = null; /* a newer request may own it */
   r(null);
  }, ms);
  wake = performance.now();
  const cb = () => {
   clearTimeout(to);
   /* createImageBitmap + convertToBlob: drawImage / toDataURL on the WebGPU canvas stall the main thread for 150-800 ms waiting for the GPU readback */
   const h = Math.max(1, ((w * canvas.height) / canvas.width) | 0);
   createImageBitmap(canvas, { resizeWidth: w, resizeHeight: h, resizeQuality: 'medium' })
    .then(async b => {
     const c = new OffscreenCanvas(w, h);
     c.getContext('2d').drawImage(b, 0, 0);
     b.close();
     const f = new FileReader();
     f.onload = () => r(f.result);
     f.readAsDataURL(await c.convertToBlob({ type: 'image/jpeg', quality: 0.72 }));
    })
    .catch(() => r(null));
  };
  thumbCb = cb;
 });
const toast = (t, fresh, ms = fresh ? 12000 : 2500) => {
 const o = (ui.toast = { t, fresh });
 setTimeout(() => ui.toast === o && (ui.toast = null), ms);
};
export function autosave() {
 if (!scened) return;
 clearTimeout(saveT);
 saveT = setTimeout(() => savePoint(), 1500);
}
const treeCount = () => objs.children.reduce((n, o) => n + (o.userData.kind === 'trees' ? (o.userData.p.pts?.length ?? o.userData.p.count ?? 0) : 0), 0);
async function savePoint(name, manual) {
 clearTimeout(saveT);
 if (!scened) return;
 const state = JSON.stringify(serialize());
 if (!manual && state === lastSaved) return;
 lastSaved = state;
 try {
  /* read before the thumbnail's await: a scene opened meanwhile would file this save under its id */
  const sid = sceneId;
  const trees = treeCount();
  const nm = name || sceneName;
  await SP.add({ t: Date.now(), name: nm, auto: !manual, thumb: await canvasThumb(), sid, trees, state });
  if (manual) toast('Saved save point “' + (name || sceneName) + '”');
 } catch (e) {
  console.warn('autosave', e);
  if (!manual) lastSaved = ''; /* retry on the next change */
  if (manual) fail('Could not save: ' + e.message);
 }
}
// save what is pending (before the scene is replaced, or the home screen lists the saves)
export const flush = () => savePoint();
export const hasScene = () => scened;
mount(SavePoints, { target: $('spUI') });

// preset thumbnails: each preset drawn once into the still empty editor (only while no scene is open) and cached in IndexedDB; the New dialog shows them as they arrive
export const presetThumbs = async (onThumb, fresh = {}) => {
 const have = await SP.thumbs();
 for (const k of Object.keys(SCENES)) {
  const len = JSON.stringify(SCENES[k]).length;
  if (have[k]?.len === len || fresh[k]) continue; /* fresh: committed in src/scene-thumbs.json */
  if (thumbStop) return;
  const data = await exclusive(async () => {
   if (scened || thumbStop) return 0;
   applyState(SCENES[k]);
   await paint();
   await new Promise(r => setTimeout(r, 500));
   return canvasThumb(320, 8000);
  });
  if (data === 0) return;
  if (!data) continue;
  await SP.thumbPut({ name: k, data, len });
  onThumb(k, data);
 }
};

// the engine starts out with an empty field; the home screen (src/home.js) picks the scene. It is built (the first scene came out different ~1 in 3 times without it: fog over the far hills),
// but not drawn or planted: its first render and life were ~6.6 s of main-thread work behind home
applyState({ s: {}, cam: SCENES['Return Home'].cam, objs: [] });
applied = false;

// hand the engine to the home screen
provide({ createScene, openState, openSave, flush, hasScene, presetThumbs, hooks });
