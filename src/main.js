import { provide } from './home.js'; /* first, so the home screen is drawn before the engine's own top-level awaits start */
import { cvs, lsArr, mk } from './lib/dom.js';
import { mount } from 'svelte';
import { ui } from './ui/bridge.svelte.js';
import Shots from './ui/Shots.svelte';
import Status from './ui/Status.svelte';
import SavePoints from './ui/SavePoints.svelte';
import Timeline from './ui/Timeline.svelte';
import Canvas from './graph/ui/Canvas.svelte';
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
import { diffuseColor as tDiff, normalWorld as tNW, max as tMax, dot as tDot, float as tFloat } from 'three/tsl';
import { ao } from 'three/addons/tsl/display/GTAONode.js';
import { lqPipe, LQE, LQT, LQA, LQB, LQD } from './live/pipe.js';
import { FXT, ambT, fogDk } from './live/froxel.js';
import { planarSet } from './live/planar.js';
import { ddgi } from './live/gi.js';
import { applySnowSparkle } from './live/sparkle.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { MeshoptSimplifier } from 'three/addons/libs/meshopt_simplifier.module.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { acceleratedRaycast, SAH } from 'three-mesh-bvh';
import { GenerateMeshBVHWorker } from 'https://cdn.jsdelivr.net/npm/three-mesh-bvh@0.10.0/src/workers/GenerateMeshBVHWorker.js';
import * as SkeletonUtils from 'three/addons/utils/SkeletonUtils.js';
import { PEOPLE, whoOf, loadPoses, poseLib, makeRig, applyPose, bakePose } from './gen/pose.js';
import { poseDialog } from './ui/posedlg.js';
import { GT, bakeGroundNormal, GT_TILE } from './gen/terrain.js';
import { WebGPUPathTracer } from 'gpt/webgpu/WebGPUPathTracer.js';
import { PhysicalCamera } from 'gpt/objects/PhysicalCamera.js';
import 'gpt/webgpu/shims/PhysicalCameraShim.js'; // ray generation with depth of field (not pulled in by the direct WebGPUPathTracer import)
import { wgslTagFn, rayStruct } from 'three-mesh-bvh/webgpu';
import GUI from 'lil-gui';
import { createNoise2D, createNoise4D } from 'simplex-noise';
import { D2R, mul, sstep } from './lib/util.js';
import { normTex, whiteBark, coverTex, AS } from './lib/tex.js';
import { LODK, lodV, lodGeo, cardLOD, woodLOD, blurMat, voxTree, VOXM } from './gen/lod.js';
import { bld, grassGeo, moundGeo, propGeo, PROPS, propC, propMake } from './gen/props.js';
import { floorRules } from './gen/floor.js';
import { PRESETS, REAL, TWIG, needleTex, coneTex, treeGeo, treeCache, SCAN, SCANA, RY, HGT, scanBark, dryLeafTex } from './gen/trees.js';
import { inspire } from './inspire.js';
import { SCENES } from './scenes.js';
import { SKY } from './gen/moods.js';
import { gz } from './lib/gz.js';
import { dng } from './lib/dng.js';
import { forest, forestTerrain } from './gen/forest.js';
import { cardRime } from './gen/frost.js';
import { buildBirds, BIRDS_P, SPECIES, loadCrow, flockAt } from './gen/birds.js';
loadCrow().catch(() => {}); /* fetch + parse the baked crow at boot, so a flock placed later is not a still procedural stand-in until it arrives */
import { WIND } from './gen/trees.js';
import { loadBark } from './gen/barkrelief.js';
import { lodC } from './gen/lod.js';
import { litterAtlas } from './gen/life.js';
import { undo, commit, realism, resetHist, hovS, undoPane } from './history.js';
import { FEATURES } from './features.js';
import { bakeTreeWind, applySway, setWind, windTime } from './graph/sinks/windsway.js';
import { WIND_DEFAULT } from './graph/lib/windfn.js';
import { applyTown, clearTown, townPush, townStreetAt, specToBuilding } from './graph/sinks/city.js';
import { runTown } from './graph/sinks/townRun.js';
import { S, tameP, DEF, clampS, grainMin, OLIM, LIM, ART, SHUTTER, SHUTTERS } from './state.js';
import { $, boot, fail, busy, paint } from './ui/boot.js';
import { ecam, pcam, ctlE, ctlC, renderer, scene, objs, tcam, sky, sun, canvas, sL, sR, tc, ctlT, overlay, camProxy, camHelper } from './view.js';
import { snDepth, setBank, setSink, setNoise, scKey, scDec, setScKey, noise, H, tCol, carve, bumpN, Hg, Ht, N1, SC, scEnc } from './terrainField.js';
import { waterMat, waterPT, buildShore, skirtMat, LK, startLake, lakeAt, lakeEnd } from './water.js';
import { buildSnow, applyFog, BGI, tintFog, fogVis, buildPockets, FV, fogVis2m, AIR, snowAt, allFog, fogShow, FOGD, fogD0, FOGH, snowMesh } from './fog.js';
import { vigA, VIG, setDenoise, applyArt, compose, grainTick } from './film.js';
import { toolUI, isBL, bsUI, newBR, bsGui, optsUI } from './ui/toolbar.js';
import { rockMat, PM, propMesh, clothMat } from './gen/propmats.js';
import { buildStreets } from './gen/streets.js';
import { sceneHash } from './devhash.js';
import { makeBuildingSpec } from './graph/lib/buildingPipeline.js';
import { buildingMesh } from './gen/buildings.js';
import { STYLE_IDS } from './graph/nodes/building/styles/index.js';
import { ROOF_TYPES } from './graph/nodes/building/roofs/index.js';
import { SKPRE, SKSP, smooth as skSm } from './gen/sketchtree.js';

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
  lodNow: () => applyLOD(active === tcam ? pcam : active),
  sceneHash: () => sceneHash(scene),
  lqReset: () => (lqReset(), lqMats()),
  lqDbg: () => ({ LQD, ambT, fogDk, cardNode: n => ((lqAN = n === undefined ? LQA : n), lqCards()), FXT, fogD: FOGD.value, fogD0, LQT, LQE, LQB, giOk: lqGiOk, fog: !!scene.fogNode, env: scene.environmentIntensity, bounce: bounce.visible, gi: giObj }),
  lqPipes: c => lqPipes(c),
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

// ---------- terrain ----------
// snow, 3 × 2048² procedural maps. snowN (tile 12 m, 5.9 mm/texel): wind ripples/sastrugi (normTex lows, upsampled) + clumps + grains.
// Crystals (tile 1.5 m, 0.7 mm/texel): ~10% of the surface is 0.5-2 mm ice plates, mostly lying flat, each texel a facet; they live
// only in a sparse clearcoat layer (snowF = facet normals, snowC: R = coat, G = roughness) so they glint toward sun/sky without
// greying the diffuse snow. Sparse discrete microfacets as in Wang & Bowles 2016 "A Robust and Flexible Real-Time Sparkle Effect"
// and Zirr & Kaplanyan 2016. the tracer's atlas has no mips: far off, lone crystals keep glinting in the sun's mirror direction (the editor mipmaps snowC: no shimmer)
export const [snowN, snowF, snowC, snowA, snowR] = (() => {
  const rdg = (x, p) => Math.max(0, (1 - Math.sqrt(x * x + 0.04)) / 0.8) ** p, /* ridged noise with rounded creases: |x| gave knife-edge V lines (mitred chevrons at grazing light); n(2,7) ran axis-aligned streaks, off the wind */
   N = 2048,
   M = N - 1,
   px = 12 / N,
   L = 1024,
   r = mul(4242),
   lo = normTex(
    L,
    (n, u, v) =>
     n(4, 4) * 0.18 +
     n(8, 8) * 0.12 +
     rdg(n(12, 12), 2) * 0.3 +
     n(20, 20) * 0.17 +
     n(36, 36) * 0.08 +
     rdg(n(20, 24), 3) * 0.14 +
     rdg(n(100, 100), 4) * 0.05 +
     n(160, 160) * 0.025,
    1
   ).userData.h;
  let gm, tnO; /* grain/clump clustering mask, 256² over the tile */
  {
   // + wind layer along the drift wind (.52 rad, as H()'s drifts and the skirt map): ripples ~19 cm (crests across the wind on integer lattices, ≈.52 rad, so it still tiles), sastrugi
   // ridges 2-4 cm tall, ~40 cm wide, stretched to ~1.2 m along the wind (noise averaged over ±60 cm downwind); the 10 cm-1 m scale on all terrain snow, baked into snowN so the tracer sees it.
   // The tile is 12 m: every feature keeps its size (lattices and noise frequencies x4 on a 4x larger tile) while the patch masks (ripple strength, sastrugi vs powder, fade) vary only x2,
   // so one 12 m tile holds several differently rippled areas and no single 3 m patch repeats. Computed on a 512² grid (2.3 cm) and bilinearly upsampled into lo (1024², 1.2 cm).
   const n4 = createNoise4D(mul(521)),
    T = 6.2832,
    K = 512,
    wl = new Float32Array(K * K),
    tn = (u, v, f) => n4(Math.cos(u * T) * f, Math.sin(u * T) * f, Math.cos(v * T) * f, Math.sin(v * T) * f),
    cw = Math.cos(0.52) * 0.0125,
    sw = Math.sin(0.52) * 0.0125;
   tnO = tn;
   for (let q = 0; q < K * K; q++) {
    const u = (q & (K - 1)) / K,
     v = (q / K | 0) / K,
     ph = 2 * (28 * u + 16 * v) + tn(u, v, 6) * 1.3 + tn(u + 0.3, v, 12.4) * 0.4 + tn(u + 0.15, v + 0.55, 2.6) * 3.2, /* + metre-scale warp: wavelength and crest direction drift */ /* strong phase warp: ripples fork and fade, never an even comb (read as sand dunes) */
     ph2 = 2 * (20 * u + 12 * v) + tn(u + 0.1, v + 0.4, 7.6) * 1.7 + tn(u + 0.6, v + 0.2, 3.1) * 3.6, /* second and third ripple trains on other integer lattices (still tile, still near the .52 rad wind): spacings in ratio 1 : 1.38 : .58, so no one wavelength repeats */
     ph3 = 2 * (48 * u + 28 * v) + tn(u + 0.8, v + 0.1, 9.2) * 2.1 + tn(u + 0.35, v + 0.75, 3.4) * 3,
     /* each train gets its own patchy amplitude (zero in ~40% of the area) and its crests are broken by an elongated mask */
     zA = sstep(0.1, 0.5, tn(u + 0.15, v + 0.6, 1.3) * 0.75 + tn(u + 0.5, v + 0.1, 2.9) * 0.25), zB = sstep(0.15, 0.55, tn(u + 0.7, v + 0.35, 1.1) * 0.75 + tn(u + 0.2, v + 0.85, 3.3) * 0.25), zC = sstep(0.2, 0.6, tn(u + 0.4, v + 0.75, 1.5) * 0.75 + tn(u + 0.85, v + 0.4, 2.4) * 0.25), /* r5: three separate big zone masks (~25-30% each, so ~60-70% of the tile has no ripples) pick which wavelength lives where (lattices 20/28/48 = 2.4x range) */
     g1 = zA * sstep(-0.1, 0.45, tn(u + 0.45, v + 0.3, 2.3)) * (0.35 + 0.65 * sstep(-0.35, 0.3, tn(u + 0.05, v + 0.9, 14))),
     g2 = zB * sstep(-0.3, 0.3, tn(u + 0.9, v + 0.65, 2.9)) * (0.3 + 0.7 * sstep(-0.3, 0.3, tn(u + 0.4, v + 0.15, 17))),
     g3 = zC * sstep(0, 0.5, tn(u + 0.25, v + 0.5, 3.3)) * (0.3 + 0.7 * sstep(-0.3, 0.3, tn(u + 0.7, v + 0.35, 21))),
     rm = 0.45 + 0.55 * sstep(-0.4, 0.4, tn(u + 0.2, v + 0.9, 1.8)), /* low-frequency roughness mask: wide smooth areas between rippled ones */
     pm = sstep(-0.35, 0.35, tn(u + 0.7, v + 0.2, 2.2) * 0.7 + tn(u, v + 0.6, 5.2) * 0.3); /* carved sastrugi field vs smoother rippled powder, in patches: an even comb of ridges read as a uniform grain */
    let a = 0,
     b = 0;
    for (let k = -4; k <= 4; k++) ((a += tn(u + k * cw, v + k * sw, 4.8)), (b += tn(u + k * cw * 0.5 + 0.3, v + k * sw * 0.5, 9.6)));
    wl[q] =
     (((Math.sin(T * ph) + 0.35 * Math.sin(2 * T * ph)) * g1 * 1.25 + 0.7 * Math.sin(T * ph2) * g2 * 1.2 + 0.4 * Math.sin(T * ph3) * g3 * 1.2) * 0.0011 * rm * (0.3 + 0.7 * pm) * sstep(-0.2, 0.5, tn(u + 0.5, v, 1.4)) +
      rdg(a / 4, 4) * 0.035 * (0.2 + 1.2 * pm) * (0.15 + 0.85 * Math.max(zA, zB, zC)) +
      rdg(b / 4, 4) * 0.012 * (0.2 + 0.8 * Math.max(zA, zB, zC)) +
      /* r5: broad soft drifts, 0.5-3 m, ~1-2 cm tall: dominate the smooth mid-range */
      (tn(u + 0.3, v + 0.2, 0.8) * 0.5 + tn(u + 0.6, v + 0.7, 1.6) * 0.32 + tn(u + 0.1, v + 0.45, 3.2) * 0.18) * 0.03) /
     0.055;
   }
   for (let j = 0; j < L; j++) {
    const fy = (j + 0.5) / 2 - 0.5,
     y0 = Math.floor(fy),
     ty = fy - y0;
    for (let i = 0; i < L; i++) {
     const fx = (i + 0.5) / 2 - 0.5,
      x0 = Math.floor(fx),
      tx = fx - x0,
      a0 = (y0 & (K - 1)) * K,
      a1 = ((y0 + 1) & (K - 1)) * K,
      c0 = x0 & (K - 1),
      c1 = (x0 + 1) & (K - 1);
     lo[j * L + i] += (wl[a0 + c0] * (1 - tx) + wl[a0 + c1] * tx) * (1 - ty) + (wl[a1 + c0] * (1 - tx) + wl[a1 + c1] * tx) * ty;
    }
   }
   // + irregular micro relief (lo unit = 5.5 cm): broken wind-crust plates (jittered-grid Voronoi, cells ~25 cm, each lifted/tilted 1-3 mm, 2 mm cracks) in ~1 m crust patches,
   // and pocks / clumps 1.5-4 cm (sublimation pits with a raised rim, fallen clumps), not isotropic noise
   const rp = mul(808),
    GC = 48,
    cs = L / GC,
    sd = Array.from({ length: GC * GC }, (_, s) => [((s % GC) + rp()) * cs, (((s / GC) | 0) + rp()) * cs, (rp() - 0.5) * 0.05, (rp() - 0.5) * 0.004, (rp() - 0.5) * 0.004]),
    wr = x => x - L * Math.round(x / L);
   for (let q = 0; q < L * L; q++) {
    const x = q & (L - 1),
     y = q >> 10,
     cm = sstep(0.05, 0.35, tn(x / L + 0.2, y / L, 4.4) * 0.7 + tn(x / L, y / L + 0.4, 10) * 0.3);
    if (!cm) continue;
    const gx = Math.floor(x / cs),
     gy = Math.floor(y / cs);
    let d1 = 1e9,
     d2 = 1e9,
     c = 0,
     cx = 0,
     cy = 0;
    for (let oy = -1; oy <= 1; oy++)
     for (let ox = -1; ox <= 1; ox++) {
      const s = (((gy + oy + GC) % GC) * GC) + ((gx + ox + GC) % GC),
       dx = wr(x - sd[s][0]),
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
   for (let p = 0; p < 4160; p++) {
    const x = rp() * L,
     y = rp() * L,
     R = 1.3 + rp() ** 2 * 2.2,
     pk = sstep(0.05, 0.4, tn(x / L + 0.35, y / L + 0.15, 2.1) * 0.7 + tn(x / L, y / L + 0.5, 5) * 0.3), /* r5: pocks/clumps cluster in patches instead of a uniform stipple */
     dp = (rp() < 0.7 ? -1 : 0.8) * (0.03 + 0.05 * rp()) * (0.1 + 0.9 * pk);
    for (let j = Math.floor(y - 2 * R); j <= y + 2 * R; j++)
     for (let i = Math.floor(x - 2 * R); i <= x + 2 * R; i++) {
      const t = Math.hypot(i - x, j - y) / R;
      lo[(j & (L - 1)) * L + (i & (L - 1))] += dp * (Math.exp(-t * t * 1.5) - (dp < 0 ? 0.25 * Math.exp(-((t - 1.3) ** 2) * 4) : 0));
     }
   }
  }
  const GK = 256,
   gmA = new Float32Array(GK * GK);
  for (let q = 0; q < GK * GK; q++) {
   const u = (q & (GK - 1)) / GK,
    v = (q / GK | 0) / GK;
   gmA[q] = sstep(0.12, 0.5, tnO(u + 0.55, v + 0.35, 3.6) * 0.65 + tnO(u + 0.1, v + 0.8, 9.5) * 0.35); /* clusters: ~30% of the area carries grains, the rest is smooth */
  }
  gm = (i, j) => {
   const x = (i / N) * GK - 0.5,
    y = (j / N) * GK - 0.5,
    x0 = Math.floor(x),
    y0 = Math.floor(y),
    fx = x - x0,
    fy = y - y0,
    I = (a, b) => (b & (GK - 1)) * GK + (a & (GK - 1));
   return (gmA[I(x0, y0)] * (1 - fx) + gmA[I(x0 + 1, y0)] * fx) * (1 - fy) + (gmA[I(x0, y0 + 1)] * (1 - fx) + gmA[I(x0 + 1, y0 + 1)] * fx) * fy;
  };
  const h = new Float32Array(N * N),
   w = Float32Array.from(h, () => r()),
   fn = new Float32Array(N * N * 3),
   cm = new Uint8Array(N * N * 2),
   id = (i, j) => (j & M) * N + (i & M);
  // Catmull-Rom 1024 -> 2048 (separable): bilinear heights gave piecewise-constant normals, blocks that read as mitred hatching at grazing light
  const CR = [...Array(2)].map((_, f) => {
    const t = f / 2;
    return [(-t * t * t + 2 * t * t - t) / 2, (3 * t * t * t - 5 * t * t + 2) / 2, (-3 * t * t * t + 4 * t * t + t) / 2, (t * t * t - t * t) / 2];
   }),
   hx = new Float32Array(N * L);
  for (let j = 0; j < L; j++)
   for (let i = 0; i < N; i++) {
    const c = CR[i & 1],
     x0 = (i >> 1) - 1;
    hx[j * N + i] = c[0] * lo[j * L + (x0 & (L - 1))] + c[1] * lo[j * L + ((x0 + 1) & (L - 1))] + c[2] * lo[j * L + ((x0 + 2) & (L - 1))] + c[3] * lo[j * L + ((x0 + 3) & (L - 1))];
   }
  for (let j = 0; j < N; j++)
   for (let i = 0; i < N; i++) {
    // + clumps (3x3 blur of w, ~4 mm) + single-texel grains
    const c = CR[j & 1],
     y0 = (j >> 1) - 1;
    const gc = 0.12 + 1.5 * gm(i, j);
    let b = 0;
    for (let v = -1; v <= 1; v++) for (let u = -1; u <= 1; u++) b += w[id(i + u, j + v)];
    h[j * N + i] =
     (c[0] * hx[(y0 & (L - 1)) * N + i] + c[1] * hx[((y0 + 1) & (L - 1)) * N + i] + c[2] * hx[((y0 + 2) & (L - 1)) * N + i] + c[3] * hx[((y0 + 3) & (L - 1)) * N + i]) * 0.055 +
     gc * ((b / 9 - 0.5) * 0.012 + ((w[id(i * 7 + 3, j * 5 + 1)] - 0.5) * 2) ** 3 * 0.0045); /* grain heights x4 with the texel (1.5 -> 5.9 mm); clustered by gm, cubed so only sparse peaks stand out */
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
  const C = [0, 1, 2].map(() => cvs(N)),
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
   [A, R] = [0, 1].map(() => cvs(G)),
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
   t.repeat.setScalar(i ? 600 : 75);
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
 const c = sssMat(THREE.MeshPhysicalMaterial.prototype.clone.call(this));
 if (c.normalMap === groundN) c.normalMap = snowN; // clones (rocks, props) keep the 12 m tile their uv expects; only the terrain takes the big ground bake
 return c;
}; // every snow clone (rocks, wells, props, skirt) keeps the look
let groundN = null;
// the terrain's own non-repeating normal (bakeGroundNormal in src/gen/terrain.js): swapped in once the scans have loaded and the bake is done, unless an imported snow normal map is in use
bakeGroundNormal(
 THREE,
 snowN.image,
 ['snow_field_aerial', 'snow_03', 'snow_02'].map(n => `${AS}textures/${n}_nor_gl_2k.jpg`)
)
 .then(t => {
  groundN = t;
  SNL = null; // footprint patches rebuilt later read the big bake
  t.repeat.setScalar(900 / GT_TILE);
  if (TEX.snow.normalMap) return;
  snowMat.normalMap = t;
  snowMat.needsUpdate = true;
  dirty('scene');
 })
 .catch(e => console.warn('ground normal bake failed', e));
snowMat.roughnessMap = snowR; // crust / powder roughness, same tile as snowA (glossy crust .85 × .6, matte powder)
const snowLook = () => {
 const k = S.terrain.tex ?? 1;
 snowMat.normalScale.setScalar(k);
 snowMat.clearcoat = Math.min(1, k);
 snowMat.map = k > 0.05 ? (TEX.snow.map ?? snowA) : null;
 snowMat.needsUpdate = true;
};
// external textures (assets/manifest.json or Import): slot -> { map, normalMap, roughnessMap }. Ice takes normal/roughness only (its map is the edge mask)
export const TEX = { snow: {}, bark: {}, ice: {} },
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
export function buildTerrain() {
 snowLook();
 setBank(null);
 setSink(null);
 const T = S.terrain;
 setNoise(createNoise2D(mul(T.seed * 7919)));
 if (T.sculpt !== scKey) {
  scDec(T.sculpt);
  setScKey(T.sculpt);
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
 if (T.stream || T.river) GT.build({ THREE, group: shore, Hg, tCol, snow: skirtMat(), base: terrain.geometry.userData.base, carve });
 objs.children.forEach(o => {
  ground(o);
  build(o);
 });
 if (S.fog) applyFog();
}

let TSNOW, DLM, CONEM;
let swayBuilt = false;
const applySwayWind = () => setWind({ ...WIND_DEFAULT(), amp: S.wind.strength, dir: [Math.cos((S.wind.dir * Math.PI) / 180), Math.sin((S.wind.dir * Math.PI) / 180)] }, S.wind.sway);
function swaySync() {
 applySwayWind();
 wake = performance.now();
 if (S.wind.sway > 0 === swayBuilt) return;
 objs.children.filter(o => o.userData.kind === 'trees').forEach(build);
 dirty('scene');
}
const TWT = {},
 twigTex = (sp, sn) =>
  TWIG[sp] &&
  (TWT[TWIG[sp].f ?? sp] ??= (() => {
   const n = TWIG[sp].f ?? sp.toLowerCase(),
    L = (f, srgb) => {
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
    c = cvs(w, h),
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
await Promise.all([[['Oak', 'Ash'], 'bark_brown_02_disp_2k.jpg'], ['Pine', 'pine_bark_disp_2k.jpg']].map(([sp, f, lum]) => loadBark(sp, `${AS}textures/${f}`, lum).catch(e => console.warn('bark relief', sp, e))));
export const BARK = {},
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
        c = cvs(N),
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
export const LQLOD = { k: 2 }; /* Live LOD distance scale (console: fs.LQLOD) */
function lodRec(L, cp) {
 // R: the trace keeps full geometry, but twig cards past ~40 m (L.tb) go on a prefiltered-alpha twin (blurMat). V: editor raster may drop whole trees to voxel stand-ins (level 3) far out
 const fc = lodFC ?? S.cam.focal / 35, // zoom of the camera actually viewing (the editor camera is a 50° lens, not the render focal)
  f = fc * (L.k ?? 1) * (lq ? LQLOD.k : 1), // Live keeps full trees further: the tracer never simplifies them, and at 110 m+ the simplified crowns read as bare skeletons next to its render
  R = L.k && mode === 'render',
  V = cp && L.vox && mode === 'edit' && !live() && !multi() && active !== tcam,
  D = [(30 * f) ** 2, (110 * f) ** 2, V ? (240 * f) ** 2 : Infinity], // high and sky views see the whole stand past 80 m: simplified crowns and voxels read as grey fuzz there
  B = [[], [], [], []];
 L.par.updateWorldMatrix(true, false);
 const F = cp && lodF,
  bs = F && (L.geo.boundingSphere ?? (L.geo.computeBoundingSphere(), L.geo.boundingSphere)),
  sph = lodS,
  tb = R && cp && L.tb && blurMat(L.tb),
  TC = R && cp && tcl,
  tbs = TC && (L.geo.boundingSphere ?? (L.geo.computeBoundingSphere(), L.geo.boundingSphere));
 let vg; // voxel geometry built on first need
 L.M.forEach((m, i) => {
  const d = cp && ((S.render.lod && !R) || tb || TC) ? lodV.setFromMatrixPosition(m).applyMatrix4(L.par.matrixWorld).distanceToSquared(cp) : 0;
  if (R) {
   const c = TC ? traceCull(lodV, d, tbs, m.getMaxScaleOnAxis() * L.par.matrixWorld.getMaxScaleOnAxis()) : 0;
   return c < 0 || B[c ? 2 : tb && d > (40 * fc) ** 2 ? 1 : 0].push(i);
  }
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
  if (l === 2 && L.mats) im.material = R ? tb || L.mat : L.mats[2]; /* trace proxies wear the full-alpha card material (the blurred twin for twig cards) */
  im.geometry = b.length && l && (!R || l === 2) ? (l > 2 ? vg : (L.G[l] ??= (L.lod ?? lodGeo)(L.geo, LODK[l], L.thin))) : L.geo;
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
export function lodInst(par, geo, mat, M, thin, o) {
 /* a rebuilt layer takes back its old InstancedMeshes (same geometry, material and level set, room for the new count) instead of making ~230 new ones: new meshes cost ~100 ms of render-object setup in the next frame */
 const pool = par.userData.pool,
  key = geo.id + '|' + mat.id + '|' + (o?.mats ?? []).map(m => m.id) + (o?.vox?.call ? 'v' : ''),
  old = pool?.get(key);
 let ms = old?.every(m => m.instanceMatrix.count >= M.length) && old;
 if (ms) {
  pool.delete(key);
  ms.forEach(m => par.add(m));
 } else
  ms = (o?.vox?.call ? [...LODK, 0] : LODK).map((_, l) => {
   const im = new THREE.InstancedMesh(geo, l > 2 ? VOXM : (o?.mats?.[l] ?? mat), pool ? Math.ceil(M.length * 1.25) + 4 : M.length); /* spare room: painting grows a layer */
   im.receiveShadow = true;
   im.castShadow = l < 2; /* forest-studio: the sun shadow box is +-60 m, so far levels never fill it */
   par.add(im);
   return im;
  });
 const L = { ms, M, par, geo, mat, thin, G: [geo], key, ...o };
 ms[0].userData.lod = L;
 lodRec(L, null);
 lodKey = ''; // re-bucket from the view on the next frame: a new build otherwise stays all level 0 until the camera moves
}
let lodAt = 0,
 lodFC = null,
 lodP = null,
 lodKey = '',
 lodQ = new THREE.Vector3(),
 lodF = null,
 tcl = null; // trace culling state (render mode, camera frame only), see traceCull
const lodS = new THREE.Sphere(),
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
 tcW.far = 6000;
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
 if (t.sun) {
  const len = Math.min(100, ((bs.center.y + bs.radius) * sc) / t.tn);
  tcS.radius = r * 0.7;
  for (let k = 1; k <= 4; k++) {
   tcS.center.set(p.x + (t.sx * len * k) / 4, p.y, p.z + (t.sz * len * k) / 4);
   if (tcFr.intersectsSphere(tcS)) return 0;
  }
 }
 return d > t.vis2 ? -1 : 2;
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
 scene.traverse(o => (o.userData.lod && lodRec(o.userData.lod, cp), o.userData.bv?.()));
 warmBVH();
}
// editor: re-bucket from the viewing camera (top view uses the render camera) when it moved or turned, at most every 200 ms
function lodTick(t) {
 if (t - lodAt < 200) return;
 const c = active === tcam ? pcam : active,
  p = c.getWorldPosition(lodV);
 const k = active.id + '' + multi() + mode + live() + lq;
 if (k === lodKey && lodP && p.distanceTo(lodP) < 2 && c.getWorldDirection(lodS.center).dot(lodQ) > 0.985) return;
 lodKey = k;
 lodAt = t;
 applyLOD(c);
}
// instance 8 variants of a prop at world points [x, z, scale], sunk slightly into the snow
export function scatterInto(parent, type, color, snow, seed, pts) {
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
  smat = Object.assign(snowMat.clone(), { vertexColors: false }); // any prop geo may carry a snow shell (rocks, grass mounds, stick drifts)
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
const rebuildPeople = () => objs.children.filter(o => ['person', 'group', 'model'].includes(o.userData.kind)).forEach(build);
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
 town: { name: 'Town', p: { seed: 1, era: 'old', radius: 175, cells: 125, wall: true, gates: 4, lanes: 0.4, streetW: 6 } },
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
let DWM = {},
 WELLM,
 LITM,
 LTRM,
 SPRM;
/* a generator so the layer rebuild can run it in time slices (it yields at every tree once past the deadline WD); wellGeo runs it to the end */
let WD = Infinity;
function* wellGen(W, con, k, seed, inv, dk0 = 1) {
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
  if (performance.now() > WD) yield;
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
    hm * sstep(0.12, 0.8, d) * (1 - sstep(0.95, 2.2, d)) * (1 + 0.25 * Math.max(0, c)) +
    hg * (1 + 0.5 * Math.max(0, c) ** 2) * sstep(0.22, 0.8, d) * (1 - sstep(1, 2.3, d)) * (1 + 0.3 * noise(px * 0.9 + 17, pz * 0.9)) +
    (bw ? 0 : 0.05 * k) * Math.exp(-(((d * Rw - rt) / 0.08) ** 2)); /* outer flank runs out over ~1.3 Rw (the old .5 Rw ramp stood as a cliff with the texture streaked down it); no melt band: a small collar of snow banked against the bark */
  for (let j = 0; j <= RG; j++)
   for (let s = 0; s < SG; s++) {
    const t = (s / SG) * 6.2832,
     c = Math.cos(t - wa),
     u = (j / RG) ** 1.7,
     rad = rt * 0.7 + u * (Rw * 2.4 - rt * 0.7),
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
  TS.push({ x, z, Rw, rt, surf, R: con ? Math.max(Rw * 1.1, 1) : Math.max(cr * 0.8, 1) });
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
     if (d < t.Rw * 2.4) m = Math.max(m, t.surf(px, pz, d / t.Rw, (dx * wx + dz * wz) / (d || 1)));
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
  if (performance.now() > WD) yield;
  const A = Math.min(4, t.R / 1.5),
   dk = Math.hypot(t.x - pcam.position.x, t.z - pcam.position.z) < 50 ? 1 : dk0 * dk0; /* forest-studio: big scenes keep full litter near the camera only */
  // conifer: shed needles and twigs heaped right around the trunk, inside the well where the crown kept the snow off (the drop() scatter leaves the trunk itself clear)
  if (con && k > 0.05) {
   for (let n = 3 + ((r() * 3) | 0); n-- > 0;) {
    const a = r() * 6.283,
     d = t.rt + 0.05 + r() * Math.min(0.6, t.Rw * 0.3);
    patch([t.x + Math.cos(a) * d, t.z + Math.sin(a) * d], 0.3 + r() * 0.3, (r() * 12) | 0);
   }
   for (let n = 2 + ((r() * 3) | 0); n-- > 0;) {
    const a = r() * 6.283,
     d = t.rt + 0.1 + r() * Math.min(0.9, t.Rw * 0.4);
    L.push(twig([t.x + Math.cos(a) * d, t.z + Math.sin(a) * d], 0.08 + r() * 0.25, 0.002 + r() * 0.004));
   }
  }
  if (UN)
   for (let n = Math.round(UN * (con ? 1.6 : 0.7) * t.R * t.R * (0.6 + r() * 0.8) * dk); n-- > 0;) {
    const p = drop(t);
    if (p) patch(p, 0.5 + r() * 0.7, con ? (r() * 12) | 0 : 12 + ((r() * 4) | 0));
   }
  for (let n = Math.round(k * (con ? 3.5 : 1.5) * A * (0.5 + r()) * dk); n-- > 0;) {
   const p = drop(t, 1.15);
   if (p) for (let m = 1 + ((r() * 3) | 0); m-- > 0;) L.push(twig(near(p, 0.35), 0.1 + r() ** 1.6 * 0.55, 0.003 + r() * 0.006));
  }
  if (con)
   for (let n = Math.round(k * 1.6 * A * (0.3 + r()) * dk); n-- > 0;) {
    const p = drop(t, 0.8);
    if (p) for (let m = 2 + ((r() * 4) | 0); m-- > 0;) L.push(cone(near(p, 0.25), r() < 0.15));
   }
  if (UN && con)
   for (let n = Math.round(UN * 1.2 * A * r() * 1.5 * dk); n-- > 0;) {
    const p = drop(t, 1.3);
    if (p) spray(p);
   }
  if (UN && r() < UN * 0.35 * A) {
   const p = drop(t, 1.2);
   if (p) L.push(lichen(p));
  }
  for (let n = Math.round((con ? 2 : 3.5) * k * (0.4 + r()) * dk); n-- > 0;) {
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
function wellGeo(...a) {
 WD = Infinity;
 const it = wellGen(...a);
 let s;
 while (!(s = it.next()).done);
 return s.value;
}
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
  applyTown(o, t, { ground: (x, z) => Ht(x + at[0], z + at[1]) - gy, groundY: gy });
 },
 trees(o, p) {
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
   NJ = !p.sk && /^(Ash|Oak|Aspen|Alder|Beech|Hornbeam|Birch) /.test(p.preset) && hw > 4.5 && (N > 4 || p.pts?.some(t => t[6] >= 200)) ? 3 : 0,
   HJ = [1.9, 2.9, 3.9].map((x, n) => Math.round(Math.min(x, hw * [0.3, 0.42, 0.55][n]) * 10) / 10), // NJ juveniles grown at their own height (true young form, not a shrunk adult): a multi-stem bush and two saplings
   EC = N > 4 && V > 1 && NJ,
   G = [...Array(V + NSG + NJ)].map((_, i) =>
    treeGeo(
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
   HN = G.map(
    (g, i) =>
     p.sk ? 1 : (i >= V + NSG ? HJ[i - V - NSG] / p.scale : hh ? hh / p.scale : (REAL[p.preset] ?? 12)) /
     (i < V || i >= V + NSG ? (g.b.boundingBox ?? (g.b.computeBoundingBox(), g.b.boundingBox)).max.y : hh || (REAL[p.preset] ?? 12))
   );
  if (!N) return;
  windG(G, bc, p.snow ?? 0.5); // nature details: wind plastering
  const bt = scanBark(p.preset.split(' ')[0]) || barkTex(p.preset.split(' ')[0]),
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
     userData: { leaf: /^(Pine|Spruce|Fir)/.test(p.preset), layer: 1 },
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
  }
  const tsp = p.preset.split(' ')[0],
   tsn = (p.snow ?? 0.5) > 0.05,
   tw = twigTex(tsp, tsn),
   twP = tsn ? twigTex(tsp, false) : tw,
   far = m => m && (m.userData.far ??= Object.assign(m.clone(), { alphaTest: 0.02, alphaHash: true })),
   twF = far(twP),
   twS = far(tw); // far twig cards: plain (rimless) texture, hashed alpha: the mip-averaged ~5% twig coverage stays a grey haze instead of failing alphaTest .5 and vanishing
  swayBuilt = S.wind.sway > 0; // wind sway (off by default): bake the pivots once per tree shape and give the wood and card materials the sway node
  if (swayBuilt) {
   applySwayWind();
   G.forEach(bakeTreeWind);
  }
  G.forEach((g, i) =>
   [
    [g.b, bark],
    ...(g.t ? [[g.t, twP]] : []),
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
    ...(g.s ? [[g.s, (TSNOW ??= snowMat.clone())]] : []),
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
    lodInst(o, geo, mat, L, false, {
     k: 2,
     C,
     lod: mat === bark ? woodLOD : mat.alphaTest ? cardLOD : mat === TSNOW ? (g, k) => g.userData.lo?.[k < 0.1 ? 1 : 0] ?? g : null,
     /* limb snow never meshopt-simplified (it flattened into ribbons floating off the woodLOD limbs): spruce pillows bring their own coarser LOD sets */ vox:
      mat !== bark ||
      (() =>
       voxTree(
        g.b,
        [
         [g.t, twP],
          [g.l, leaf],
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
  const on = !!(p.light && G.lt),
   y = Math.max(-0.5, lo - o.position.y) / s;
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
  const key = JSON.stringify([p, Math.round(Ht(o.position.x, o.position.z) * 20), Math.round(o.rotation.y * 100), s]);
  let G = o.userData.bc?.key === key ? o.userData.bc.G : null;
  if (!G) {
   const spec = makeBuildingSpec({ ...p, x: 0, z: 0, rot: 0 }, ground);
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
 // street layer: planned ribbons, junctions, kerbs, snow ruts, banks, lamps and furniture (gen/streets.js); lit lamps = nearest 8 point lights (editor only, the tracer lights from the emissive bulbs)
 streets(o, p) {
  const ox = o.position.x,
   oz = o.position.z,
   R = buildStreets(p, { Ht: (x, z) => Ht(x + ox, z + oz), tCol: (x, z, h) => tCol(x + ox, z + oz, h) }),
   G = { g: R.g, pv: { seed: p.seed, dust: p.snow * 0.5 } };
  for (const k in R.g) {
   const m = propMesh(G, k, !!p.light);
   m.position.y = -o.position.y;
   o.add(m);
   R.g[k].dispose();
  }
  if (p.snow > 0.2) R.walks.slice(0, 3).forEach((w, i) => builders.trail(o, { ...KIND.trail.p, seed: p.seed * 7 + i, path: w.filter((_, j) => j % 3 === 0), depth: 0.05, age: 0.1 }));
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
      L[i].color.set(l.k === 'cool' ? '#f4f1e6' : '#ffb070');
      L[i].intensity = l.k === 'cool' ? 8 : 1.6;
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
   const mkC = () => cvs(fx + 1, fz + 1),
    ac = mkC(),
    acx = ac.getContext('2d'),
    aim = acx.createImageData(fx + 1, fz + 1);
   const A32 = new Uint32Array(aim.data.buffer);
   for (let k = 0; k < FH.length; k++) {
    const a = FH[k] < 0 ? (255 * (1 - 0.78 * Math.min(1, -FH[k] / p.depth) ** 0.5)) | 0 : 255;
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
   const nt = new THREE.CanvasTexture(cv);
   nt.anisotropy = 8;
   nt.userData.own = true;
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
    const tc = tCol(v.x, v.z);
    v.y = Ht(v.x, v.z) + 0.012 + q;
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
// people / model meshes share cached geometry and materials (PMESH, MODELS): only their own snow patches, placeholders and a People group's trees (userData.sub, freed like a Trees layer) are disposed
const clear = (o, kind = o.userData.kind) =>
 kind === 'town' ? clearTown(o) : o.children.slice().forEach(c => {
  o.remove(c);
  if (c.userData.sub) return clear(c, 'trees');
  if ((['model', 'person', 'group'].includes(kind) && !c.userData.patch) || !c.material) return;
  if (kind !== 'trees' || c.material.userData.layer) {
   /* a trees layer disposes only its own bark and leaf materials: twig, snow, well and prop materials are shared module caches, and disposing one makes every layer using it recompile */
   for (const k in c.material) {
    const t = c.material[k];
    t?.isTexture && t.userData.own && t.dispose();
   }
   c.material.dispose();
  }
  if (kind !== 'trees' || c.userData.well) c.geometry.dispose(); /* forest-studio: a layer's well/litter geometry is its own (the old code leaked it on delete) */
 });
// tree / prop geometry caches, bounded: past the high-water mark the oldest entries no mesh in the scene uses are dropped and their geometry (and LOD twins) freed
let trimT = 0,
 trimHi = 0;
function trimCaches() {
 const n = treeCache.size + propC.size;
 if (n <= Math.max(400, trimHi)) return;
 const used = new Set(),
  geos = v => Object.values(v.g ?? v).filter(g => g?.isBufferGeometry),
  drop = [];
 scene.traverse(c => {
  if (c.geometry) used.add(c.geometry);
  if (c.userData.lod) used.add(c.userData.lod.geo);
 });
 for (const [C, cap] of [
  [treeCache, 320],
  [propC, 80]
 ])
  for (const [k, v] of C) {
   if (C.size <= cap) break;
   if (geos(v).some(g => used.has(g))) continue;
   C.delete(k);
   drop.push(v);
  }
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
export function build(o) {
 const old = lazyW() ? o.children.filter(c => c.userData.well) : []; /* the old wells stay until the sliced rebuild replaces them */
 old.forEach(c => o.remove(c));
 const pool = (o.userData.pool = o.userData.kind === 'trees' ? new Map() : null);
 pool && o.children.slice().forEach(c => c.userData.lod?.key && (pool.set(c.userData.lod.key, c.userData.lod.ms), c.userData.lod.ms.forEach(m => o.remove(m))));
 o.userData.kind === 'town' || clear(o); /* a town layer diffs its buildings by id instead */
 o.updateMatrixWorld(true);
 tameP(o.userData.kind, o.userData.p);
 builders[o.userData.kind](o, o.userData.p);
 old.forEach(c => (WJ.has(o) ? o.add(c) : c.geometry.dispose()));
 if (pool) {
  const used = new Set(o.children.map(c => c.material)),
   tmp = new THREE.Group();
  pool.forEach(ms => ms.forEach(m => used.has(m.material) || tmp.add(m))); /* meshes nobody took back: free their own materials */
  clear(tmp, 'trees');
  o.userData.pool = null;
 }
 lodP = null;
 dirty('scene');
 lifeQ();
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
export const ground = o => (flyingBirds(o) && o.userData.p.org ? o.position.y : (o.position.y = H(o.position.x, o.position.z)));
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
export function del(o) {
 if (!o?.userData.kind) return;
 const selectedFollower = flockRoute(sel) === o;
 if (o.userData.kind === 'flight') {
  for (const b of objs.children) {
   if (flockRoute(b) === o) changeFlockPath(b, null);
  }
 }
 if (sel === o) select(null);
 clear(o);
 objs.remove(o);
 if (selectedFollower) select(sel);
 if (o.userData.rects) carve();
 outline();
 dirty('scene');
 lifeQ();
}
// ---------- nature details: an automatic life layer from what the scene already has (seed, trees, wind, snow, terrain, lakes); S.nature only sets amounts ----------
// tracks and plants live in LIFE (outside objs: never saved, rebuilt ~0.4 s after any change); litter rides on the tree wells (wells), wind plastering on the shared tree geometry's colours (windG)
export const LIFE = new THREE.Group();
scene.add(LIFE);
let lifeT = 0,
 lifeC = null,
 NK = {};
export const NAT = () => {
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
// forest-studio: litter density falls with the scene's tree count (1 up to ~900 trees, 0.4 at 6k): wells + debris were ~0.12 MB and ~6 ms per tree, the bulk of a big forest's memory and build time
let NTH = 0;
const sceneTrees = () => {
 let n = 0;
 objs.children.forEach(c => c.userData.kind === 'trees' && (n += c.userData.p.pts?.length ?? c.userData.p.count));
 return Math.max(n, NTH);
};
const debrisK = () => Math.max(0.4, Math.min(1, Math.sqrt(900 / Math.max(sceneTrees(), 1))));
// tree wells + litter (wellGeo); with the layer's wells off, conifer stands still get a faint well while Under trees is on
// while a brush stroke is held (and in its closing rebuild) a layer keeps its old wells and the new ones are made in 6 ms slices once the stroke is over: the wells of a 350-tree layer cost ~600 ms per rebuild
const WJ = new Map(),
 WW = [];
let WT = 0;
const lazyW = () => tool?.type === 'paint' && (tool.on || tool.fin);
function wellPump() {
 clearTimeout(WT);
 if (lazyW()) return;
 if (!WJ.size) return WW.splice(0).forEach(f => f());
 WT = setTimeout(() => {
  WD = performance.now() + 6;
  for (const [o, j] of WJ) {
   if (!o.parent) WJ.delete(o);
   else {
    const r = j.it.next();
    if (r.done) {
     WJ.delete(o);
     putWells(o, r.value);
     dirty('scene');
    }
   }
   if (performance.now() > WD) break;
  }
  wellPump();
 });
}
const wellsIdle = () => WJ.size && new Promise(r => (WW.push(r), wellPump()));
const putWells = (o, G) => {
 o.children
  .filter(c => c.userData.well)
  .forEach(c => {
   o.remove(c);
   c.geometry.dispose();
  });
 G?.forEach(
  (g, i) =>
   g && o.add(Object.assign(new THREE.Mesh(g, [WELLM, LITM, LTRM, SPRM][i]), { castShadow: i === 1 || i === 3, receiveShadow: true, userData: { well: 1 } }))
 );
};
function wells(o) {
 const p = o.userData.wp,
  W = o.userData.W,
  k = (p.well ?? 1) || (CON(p) ? 0.35 * NAT().un : 0);
 WJ.delete(o);
 if (!W?.length || !k) return putWells(o);
 o.updateMatrixWorld(true);
 const a = [W, CON(p), k, p.seed * 31 + 3, o.matrixWorld.clone().invert(), debrisK()];
 if (lazyW()) WJ.set(o, { it: wellGen(...a) });
 else putWells(o, wellGeo(...a));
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
  for (const t of [g.t, g.l])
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
export const wet = (x, z) => (S.terrain.lake && Ht(x, z) < -0.65) || LK?.wv?.[Math.round((z + 450) / 3) * N1 + Math.round((x + 450) / 3)] >= 0;
// spatial hash over [x, z, ...] rows: q(x, z, f) visits rows in the 3×3 cells around (x, z)
export const hashQ = (L, c) => {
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
export const smooth = (A, w) => {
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
function buildLife() {
 LIFE.children.slice().forEach(c => {
  LIFE.remove(c);
  c.traverse(m => (m.isInstancedMesh ? m.dispose() : m.isMesh && m.geometry.dispose()));
 });
 lifeC = pcam.position.clone();
 const a = NAT();
 let st = null;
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
   if (['prop', 'building', 'person', 'group', 'model'].includes(o.userData.kind)) {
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
   R_ = floorRules({ TR, ht: Ht, depth: (x, z) => snDepth(x, z, s), wet, sd: S.terrain.seed * 101 + (S.nature.reroll | 0) * 7919 });
  st = { TR, ob, rho, s, R_, ST, t0 };
 }
 // the registered layers (src/features.js); early ones first
 for (const f of FEATURES.filter(f => f.early).concat(FEATURES.filter(f => !f.early))) {
  f.life?.({ a, st });
  if (st && f.key === 'plants') window.fsLife = { ms: performance.now() - st.t0 };
 }
 lodKey = '';
 dirty('scene');
}
export const lifeQ = () => {
 clearTimeout(lifeT);
 lifeT = setTimeout(() => (lazyW() ? lifeQ() : buildLife()), 400); /* not while a brush stroke is held: it would rebuild the tracks and plants under every pause */
};
// on commit / undo: re-well, re-plaster or rebuild only what the changed settings touch
export function natSync() {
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

// ---------- apply settings ----------
// sky radiance = CIE overcast luminance L(h) = Lz(1 + 2 sin h)/3 (zenith 3x the horizon; the fog makes the bright horizon), hue blended horizon -> zenith from the pickers,
// Lz set so the ground gets the same irradiance as the old horizon-bright gradient (exposure holds). Plus the sun seen through cloud: a soft ~1° disc and a ~5° aureole
// (15% + 30% of the sun light's irradiance; texel -> direction as the tracer's equirectUvToDirection, not Spherical), so a low sun reads through the fog and the env adds a soft penumbra to the tracer's hard directional shadow
const lumC = c => c.r * 0.2126 + c.g * 0.7152 + c.b * 0.0722,
 _sd = new THREE.Vector3();
const LQSKY = { zenith: new THREE.Color(), horizon: new THREE.Color(), k: 1 }; /* sky radiance for the Live GI cache */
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
 LQSKY.zenith.copy(tn).multiplyScalar(Lz);
 LQSKY.horizon.copy(bn).multiplyScalar(Lz / 3);
 LQSKY.k = k.intensity;
 bounce.intensity = lumC(g);
 bounce.groundColor.copy(g.multiplyScalar(1 / (bounce.intensity || 1)));
};
const bounce = new THREE.HemisphereLight(0, 0xffffff, 0);
scene.add(bounce);
export const applySky = () => {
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
export const applySun = () => {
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
// Live preview: crude (0.4 scale, 12 spp, 3 bounces, 1 fog bounce) only while the view or scene is changing; still for 0.7 s, it switches to the full Render settings and keeps refining
let liveHi = false,
 liveHT = 0;
const lo = () => live() && !liveHi,
 fast = () => S.render.draft || lo(),
 maxS = () => (fast() && S.render.denoise ? Math.min(S.render.samples || 16, lo() ? 12 : 16) : S.render.samples); // draft / live preview: stop early (16 / 12) so the denoiser runs within seconds
const ptQ = () => {
 const r = S.render;
 pt.renderScale = lo() ? 0.4 : r.draft ? 0.5 : 1;
 pt.maxBounces = fast() ? Math.min(r.bounces, 3) : r.bounces;
 pt.maxFogBounces = lo() ? Math.min(r.fogBounces, 1) : r.fogBounces;
 pt.maxSamples = maxS();
};
const liveQ = () => {
 clearTimeout(liveHT);
 liveHT = setTimeout(() => {
  liveHi = true;
  if (pt && live()) {
   ptQ();
   pt.reset();
  }
 }, 700);
 if (!liveHi) return;
 liveHi = false;
 ptQ();
};
/* adaptive sampling targets: the standard error a pixel retires under; it stops the render once every pixel has */
const NOISE = { None: 0, Low: 0.01, Medium: 0.02, High: 0.04 };
export const applyRender = () => {
 clampS('render');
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
// ---------- layout ----------
// one camera pane (and render mode): canvas = camera frame. Otherwise the canvas fills the area and is cut into panes; camera panes letterbox to the frame aspect
let layKey = '';
const box = (el, r) => r && Object.assign(el.style, { left: r[0] + 'px', top: r[1] + 'px', width: r[2] + 'px', height: r[3] + 'px' });
export function layout() {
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
  return;
 } // window resize while rendering: rescale on screen only, keep the samples
 layKey = key;
 if (fixed) {
  renderer.setDrawingBufferSize(outW, outH, 1);
  Object.assign(renderer.domElement.style, { width: w + 'px', height: h + 'px' });
 } else {
  renderer.setPixelRatio(devicePixelRatio * S.render.res);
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
 dirty('reset');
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
 FEATURES.forEach(f => f.pt?.(on));
 objs.traverse(o => o.userData.lamp && (o.visible = !on));
 objs.traverse(o => o.userData.ed !== undefined && (o.visible = on || o.userData.ed)); /* bird motion blur copies: the tracer sees every time slot, the editor only the shown ones */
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
 (PTQ = PTQ.catch(() => {}).then(wellsIdle).then(() => {
  applyLOD(pcam);
  cardMats(true);
  return pt.setScene(scene, pcam);
 }).catch(e => {
  if (e?.tooLarge) fail(e.message); /* forest-studio: the tracer refuses scenes past the GPU buffer limit (vendor/gpt) */
  throw e;
 }));
export function dirty(k) {
 wake = performance.now();
 if (pt && !traced() && lqOn() && k === 'scene') {
  clearTimeout(rebuildT);
  rebuildT = setTimeout(() => lqScene().catch(lqErr), 300);
  return;
 }
 if (!pt || !traced()) return;
 if (live()) liveQ();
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
 renderer.backend.device.addEventListener('uncapturederror', e => gpuErr++ || fail('The path tracer hit a GPU error: ' + e.error.message.slice(0, 300) + ' Try fewer trees.'));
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
// Live quality: edit mode plus the real-time pipeline (see live/pipe.js). Shadows go VSM, snow gets sparkle, clothing sheen
let lqWas = false,
 shadow0 = null;
let lqAN = LQA;
const lqSheen = new Map(),
 /* Live: cards (alpha-tested) get a per-pixel temporal noise threshold instead of the hard cut (shadows keep material.alphaTest), so TRAA resolves soft edges like the tracer's stochastic alpha */
 lqCards = () =>
  objs.traverse(o => {
   if (!o.isMesh) return;
   [o.material].flat().forEach(m => {
    if (!m || !(m.alphaTest > 0 || m.userData.at != null)) return;
    const w = lqWas ? lqAN : null;
    if (m.alphaTestNode === w) return;
    m.alphaTestNode = w;
    m.needsUpdate = true;
   });
  }),
 lqUI = () => {
  $('mEdit').classList.toggle('on', mode === 'edit' && !lq);
  $('mLive').classList.toggle('on', mode === 'edit' && lq);
 },
 lqMats = () => {
  snowMat.roughnessNode = null;
  snowMat.emissiveNode = sssN;
  if (lqWas && S.render.lq.sparkle) applySnowSparkle(snowMat, { sunDir: sunU, strength: 1.2 });
  snowMat.needsUpdate = true;
  /* branch snow (TSNOW) is a clone made at tree build: it follows snowMat's Live nodes like the terrain, else the clumps on the crowns missed the sparkle and read dimmer than the ground */
  if (TSNOW) {
   TSNOW.roughnessNode = snowMat.roughnessNode;
   TSNOW.emissiveNode = snowMat.emissiveNode;
   TSNOW.needsUpdate = true;
  }
  objs.traverse(o => {
   const m = o.isMesh && o.material;
   if (!m?.isMeshPhysicalMaterial) return;
   /* a person's trail patch is snow, not clothing: no sheen (glowed as a pale square at grazing angles), and it follows snowMat's Live nodes like the terrain */
   if (o.userData.patch) {
    m.roughnessNode = snowMat.roughnessNode;
    m.emissiveNode = snowMat.emissiveNode;
    m.needsUpdate = true;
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
  planarSet(lqWas && S.render.lq.planar, waterMat);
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
const lqOn = () => lqWas && S.render.lq.gi !== false;
/* the DDGI kernel binds 41 sampled textures and 9 storage buffers next to the tracer's own: below that the pipeline fails to build, so GI goes off with a toast instead */
const lqLimitsOk = () => {
 const L = renderer.backend?.device?.limits;
 return !L || (L.maxSampledTexturesPerShaderStage >= 41 && L.maxStorageBuffersPerShaderStage >= 9);
};
function lqErr(e) {
 console.warn('lq setScene', e);
 if (S.render.lq.gi === false) return;
 S.render.lq.gi = false;
 lqGiOk = false;
 lqReset();
 toast('Live GI is off: this GPU or browser cannot build the GI cache');
}
let giObj = null,
 lqGiOk = false;
const lqGi = () => (giObj ??= ddgi({ renderer, scene, sun, sky: LQSKY })),
 lqScene = () =>
  (PTQ = PTQ.catch(() => {}).then(wellsIdle).then(async () => {
   if (!lqOn()) return;
   if (!lqLimitsOk()) {
    S.render.lq.gi = false;
    lqReset();
    return toast('Live GI is off: this GPU has too few texture / buffer slots (needs 41 / 9)');
   }
   ensurePT();
   applyLOD(pcam);
   cardMats(true);
   const fg = allFog();
   fg.forEach(b => ((b.material = b.userData.trace), (b.visible = false))); /* the raster volume material's screen-depth graph can't compile in a compute kernel */
   try {
    await pt.setScene(scene, pcam);
    lqGi().update(pcam, pt); /* the cache kernel builds its material graphs on first use: do it while the tracer's materials are on, not the raster TSL ones */
    lqGiOk = true;
   } finally {
    if (!traced()) fg.forEach(b => (b.material = b.userData.raster));
    if (!traced()) cardMats(false);
    lqCards();
    lodP = null;
    wake = performance.now();
   }
  })),
 fogOn = scene.fogNode,
 lqFog = () => {
  const w = lqWas && S.render.lq.froxel !== false ? null : fogOn;
  if (scene.fogNode === w) return;
  scene.fogNode = w;
  scene.traverse(o => o.material && [o.material].flat().forEach(m => (m.needsUpdate = true)));
 };
function lqSync() {
 const on = lq && mode === 'edit';
 lqUI();
 if (on === lqWas) return;
 lqWas = on;
 lqFog();
 if (on && S.render.lq.gi !== false) {
  ensurePT();
  clearTimeout(rebuildT);
  rebuildT = setTimeout(() => lqScene().catch(lqErr), 100);
 }
 if (!on) lqGiOk = false;
 shadow0 ??= renderer.shadowMap.type;
 renderer.shadowMap.type = on ? THREE.VSMShadowMap : shadow0;
 scene.traverse(o => o.material && [o.material].flat().forEach(m => (m.needsUpdate = true)));
 lqMats();
 lqCards();
 applyArt(); /* Live shows the art grade like Render: the look is part of the final image */
 if (!on) {
  lqReset();
  scene.environmentIntensity = S.sky.intensity;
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
 if (mode !== 'edit') return (PN = normPanes(P)), (lq = on), setMode('edit');
 setPanes(P);
}
async function setMode(m) {
 if (m === mode) return;
 mode = m;
 rPaused = false;
 if (pt) pt.pause = false;
 $('app').classList.toggle('rendering', m === 'render');
 $('mRender').classList.toggle('on', m === 'render');
 lqSync();
 evApply();
 if (m === 'render') {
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
  clearTimeout(rebuildT);
  applyLOD(pcam);
  cardMats(true);
   await ptScene().catch(e => {
   if (!e?.tooLarge) throw e;
   return setMode('edit');
  }); /* already reported through fail() */
  t0 = performance.now();
 } else {
  lodP = null;
  cardMats(false);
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
 localStorage.setItem('fs.panes', JSON.stringify(PN));
 const E = eff(),
  f = E.p[E.f];
 view = f.c;
 active = CAMS[f.c];
 if (mode === 'edit') {
  S.render.live = live();
  const l = visP().some(q => q.sh === 'live');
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
 const o = $('panes').getBoundingClientRect(),
  mv = ev => {
   PN[ax] = Math.min(0.85, Math.max(0.15, ax === 'x' ? (ev.clientX - o.left) / o.width : (ev.clientY - o.top) / o.height));
   layout();
  },
  up = () => (removeEventListener('pointermove', mv), removeEventListener('pointerup', up), setPanes(PN));
 addEventListener('pointermove', mv);
 addEventListener('pointerup', up);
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
SURF.forEach(el => {
 el.addEventListener('pointerenter', () => {
  hovI = el.pane;
  hoverCam = el.cam === pcam;
  const c = el.cam === ecam ? ctlE : el.cam === tcam ? ctlT : ctlC;
  if (c.domElement !== el && !(c.state > -1)) c.connect(el);
  fitCam(PR[el.pane]);
  tcTo(el);
 });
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
const camSettled = () => {
 if (lifeC && pcam.position.distanceTo(lifeC) > 15) lifeQ();
 aimSun();
 if (S.cam.af) applyCam();
 if (S.snowfall.on) buildSnow();
 objs.traverse(o => o.userData.relight?.());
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
 if (o?.userData.kind === 'trees' && (e.ctrlKey || e.metaKey || (sel === o && selT >= 0))) return selectTree(o, nearT(o, h.point)); // Ctrl-click (Photoshop auto-select) or a click while inside the layer picks one tree
 o ??= hit(flyL.children)?.object.userData.path;
 !o && selT >= 0 ? select(sel) : select(o || null);
});
$('frame').addEventListener('dblclick', e => {
 if (mode !== 'edit' || tool || !pick(e)) return;
 const h = hit(objs.children);
 let o = h?.object;
 while (o && o.parent !== objs) o = o.parent;
 if (o?.userData.kind === 'trees') selectTree(o, nearT(o, h.point));
});
export function select(o) {
 selT = -1;
 if (o !== sel) skSel = 0;
 if (o?.userData.p?.sk) Object.assign(SKT, { pr: o.userData.p.sk.pr ?? '', sp: o.userData.p.sk.sp, gn: o.userData.p.sk.gn, fu: o.userData.p.sk.fu, tw: o.userData.p.twigs, snow: o.userData.p.snow, seed: o.userData.p.seed });
 const pv = PLK.includes(sel?.userData?.kind);
 sel = o;
 if (mode === 'edit' && flyingBirds(o) && !flockRoute(o) && !o.userData.p.anchor) {
  anchorFlockAt(o, flockCentre(o));
 }
 selectionGizmo();
 outline(true);
 objPanel();
 if (curTool === 'move' && (pv || PLK.includes(o?.userData?.kind))) {
  if (painted(o)) B.paint = brushFrom(o);
  toolUI();
 } else if (curTool === 'brush' && isBL(o)) bsUI();
 refreshMarks();
 if (!tool && mode === 'edit') hint(selHint());
 curTool === 'move' && optsUI();
 if (o?.userData.kind === 'trees' && !localStorage.fsTreeHint) {
  localStorage.fsTreeHint = 1; /* shown once, then remembered */
  setTimeout(() => toast('Click = whole group · Double-click = one tree', false, 4000));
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
function selectTree(o, i) {
 if (!o.userData.W?.[i]) return select(o);
 if (sel !== o) select(o);
 selT = i;
 openT.add(o.userData.uid);
 syncPx(o);
 mode === 'edit' && !tool ? tc.attach(tpx) : tc.detach();
 outline(true);
 objPanel();
 refreshMarks();
 curTool === 'move' && optsUI();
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
const shapeNext = o => {
 const t = freeze(o)[selT];
 t[6] = (t[6] + 1) % TCAP(o.userData.p);
 build(o);
 syncPx(o);
 outline();
 commit();
};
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
  shape: () => shapeNext(o),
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
  .add({ f: () => shapeNext(o) }, 'f')
  .name('Another shape');
 objGui.add({ f: () => detachTree(o, selT) }, 'f').name('Detach as own layer  (Ctrl+Shift+J)');
 objGui.add({ f: () => delTree(o, selT) }, 'f').name('Delete tree  (Del)');
 const gs = objGui.addFolder('Group settings (all trees)').close();
 gs.add({ f: () => select(o) }, 'f').name('Edit group settings');
 treeShape(gs, o.userData.p);
 gs.controllersRecursive().slice(1).forEach(c => c.disable());
}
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
  ...layers
   .reverse()
   .flatMap(o => {
    const n = o.userData.kind === 'trees' ? (o.userData.W?.length ?? 0) : 0,
     op = n > 1 && openT.has(o.userData.uid);
    return [[o, o.name, o.userData.kind, -1, n, op], ...(op ? [...Array(Math.min(n, 300))].map((_, j) => [o, `Tree ${j + 1}`, 'tree', j]) : [])];
   })
 ];
 out.innerHTML = items
  .map(([o, n, k, j, c, op], i) =>
   j >= 0
    ? `<div class="it sub${o === sel && selT === j ? ' sel' : ''}${o.visible ? '' : ' hid'}" data-i="${i}"><b class="eye"></b><i class="ic">♣</i><span>${n}</span></div>`
    : `<div class="it${o === sel ? (selT >= 0 ? ' psel' : ' sel') : ''}${o.visible ? '' : ' hid'}" data-i="${i}"><b class="eye" title="Show / hide">${o !== pcam && o.visible ? EYE : ''}</b>${c > 1 ? `<b class="tw" title="Show the trees">${op ? '▾' : '▸'}</b>` : ''}<i class="ic">${ICON[k] ?? '•'}</i><span title="Double-click to rename">${esc(n)}</span><em>${c > 1 ? c + ' trees' : k}</em></div>`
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
    // only the panel title shows the name: a full rebuild here destroyed the dropdown whose click ended the rename, so its pick jumped back
    if (o === sel) {
     $('propT').textContent = o.name + (selT >= 0 ? ` · Tree ${selT + 1}` : '');
     $('props').querySelector('.phd .pt b')?.replaceChildren(o.name);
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
  gui.controllersRecursive().forEach(c => c.updateDisplay());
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
 return mk('div', { className: 'phd' }, [
  mk('button', { type: 'button', className: 'prop-back', textContent: one ? '← Back to group' : '← Back to layers', onclick: () => {
   if (mode === 'edit' && (tool || curTool !== 'move')) backToEditor();
   if (one) select(sel);
   else {
    select(null);
    $('pLayers').classList.remove('closed');
    $('right').scrollTop = 0;
   }
  } }),
  mk('div', { className: 'pt' }, [mk('i', { className: 'ic', textContent: ICON[k] ?? '•' }), mk('b', { textContent: sel === pcam ? 'Camera' : sel.name }), mk('em', { textContent: k === 'render' ? '' : k })]),
  ...(k === 'trees'
   ? [
      mk('span', { className: 'seg' }, [seg('Group', !one, () => select(sel)), seg('This tree', one, () => selectTree(sel, nearT(sel, ctlE.target)), !N)]),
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
 a.add(p, 'lean', ...OLIM.trees.lean, 0.5).name('Lean °');
 a.add(p, 'twigs', ...OLIM.trees.twigs, 0.05).name('Twig density');
 a.add(p, 'branches', ...OLIM.trees.branches, 0.05).name('Branch density');
 b.add(p, 'snow', 0, 1, 0.01).name('Snow on branches');
 b.addColor(p, 'bark').name('Bark');
 b.add(p, 'leaves').name('Leaves');
 b.addColor(p, 'leaf').name('Leaf colour');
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
 objGui?.destroy();
 objGui = null;
 $('props').querySelector('.phd')?.remove();
 $('propT').textContent = sel ? (sel === pcam ? 'Camera' : sel.name + (selT >= 0 ? ` · Tree ${selT + 1}` : '')) : '';
 propDock();
 if (!sel) return;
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
   if (p.sk) {
    objGui.add(p.sk, 'sp', SKSP).name('Species').onChange(v => (p.preset = v + ' Medium'));
    objGui.add(p.sk, 'gn', 0, 2, 0.05).name('Gnarl');
    objGui.add(p.sk, 'fu', 0.3, 3, 0.05).name('Crown fullness');
    objGui.add(p, 'twigs', ...OLIM.trees.twigs, 0.05).name('Twig density');
    objGui.add(p, 'branches', ...OLIM.trees.branches, 0.05).name('Branch density');
    objGui.add(p, 'snow', 0, 1, 0.01).name('Snow on branches');
    objGui.add(p, 'seed', 1, 999, 1).name('Seed');
    objGui.add({ s: () => startSketch(sel) }, 's').name('Draw more strokes');
    return;
   }
   treeShape(objGui, p);
   const ly = objGui.addFolder('Layout');
   rotC(ly);
   area(200, 300, 150, ly);
   ly.add(p, 'seed', 1, 999, 1).name('Seed');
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
  streets: () => {
   objGui.add(p, 'era', ['old', 'modern', 'mixed']).name('Era');
   objGui.add(p, 'layout', ['cross', 'lane', 'avenue']).name('Layout');
   objGui.add(p, 'seed', 1, 999, 1).name('Seed');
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
   objGui.add(p, 'floors', 0, 5, 1).name('Floors (0 = style)');
   objGui.add(p, 'roof', ['auto', ...ROOF_TYPES]).name('Roof');
   objGui.add(p, 'seed', 1, 999, 1).name('Seed');
   objGui.add(p, 'snow', 0, 1, 0.01).name('Snow cover');
   objGui.add(p, 'party', 0, 15, 1).name('Party walls (mask)');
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
   advanced.add(p, 'seed', 1, 999, 1).name('Seed');
   if (!flyingBirds(o)) return;
   if (!flockRoute(o)) advanced.add(p, 't', ...OLIM.birds.t, 0.1).name('Pose time (s)');
   advanced.add(p, 'pace', ...OLIM.birds.pace, 0.01).name('Speed ×');
   if (flockRoute(o)) advanced.add(p, 'follow', ...OLIM.birds.follow, 0.01).name('Follow strength');
  },
  town: () => {
   objGui.add(p, 'radius', ...OLIM.town.radius, 1).name('Radius (m)');
   objGui.add(p, 'cells', ...OLIM.town.cells, 1).name('Districts');
   objGui.add(p, 'wall').name('City wall');
   objGui.add(p, 'gates', 1, 8, 1).name('Gates');
   objGui.add(p, 'lanes', 0, 1, 0.01).name('Lanes');
   objGui.add(p, 'streetW', 3, 12, 0.5).name('Street width (m)');
   objGui.add(p, 'seed', 1, 999, 1).name('Seed');
   objGui.add({ r: () => startDraw(sel) }, 'r').name('Draw boundary');
   objGui.add({ r: () => bakeTown(sel) }, 'r').name('Bake to buildings');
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
 tf.add(S.terrain, 'river').name('River');
 tf.add(S.terrain, 'riverW', ...LIM.terrain.riverW, 0.5).name('River width (m)');
 tf.add(S.terrain, 'riverIce').name('River frozen');
 tf.add(S.terrain, 'shape', ['none', 'flat', 'rolling', 'round hill', 'ridge', 'valley', 'basin']).name('Landform');
 tf.add(S.terrain, 'shapeH', ...LIM.terrain.shapeH, 1).name('Landform height (m)');
 tf.add(S.terrain, 'shapeR', ...LIM.terrain.shapeR, 5).name('Landform radius (m)');
 tf.add(S.terrain, 'shapeX', -450, 450, 5).name('Landform X');
 tf.add(S.terrain, 'shapeZ', -450, 450, 5).name('Landform Z');
 tf.add(S.terrain, 'shapeA', 0, 3.1416, 0.01).name('Landform angle');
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
 const wf = w.addFolder('Wind');
 wf.add(S.wind, 'sway', ...LIM.wind.sway, 0.05).name('Tree sway (0 = off)').onFinishChange(swaySync);
 wf.add(S.wind, 'strength', ...LIM.wind.strength, 0.05).name('Strength').onChange(applySwayWind);
 wf.add(S.wind, 'dir', -180, 180, 1).name('Direction °').onChange(applySwayWind);
 wf.close();
 const sf = w.addFolder('Snowfall');
 sf.add(S.snowfall, 'on').name('On');
 sf.add(S.snowfall, 'count', ...LIM.snowfall.count, 100).name('Flakes');
 sf.add(S.snowfall, 'size', ...LIM.snowfall.size, 0.001).name('Flake size (m)');
 sf.add(S.snowfall, 'area', ...LIM.snowfall.area, 1).name('Depth (m)');
 sf.add(S.snowfall, 'streak', ...LIM.snowfall.streak, 0.01).name('Motion streak');
 sf.add(S.snowfall, 'wind', -45, 45, 1).name('Wind angle °');
 FEATURES.forEach(f => f.gui?.snowfall?.(sf, S.snowfall));
 sf.onFinishChange(() => {
  buildSnow();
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
  .name('Re-roll tracks');
 nd.close();
 const c = gui.addFolder('Camera');
 c.add(S.cam, 'focal', ...LIM.cam.focal, 1).name('Focal length (mm)');
 c.add(S.cam, 'fStop', ...LIM.cam.fStop, 0.1).name('F-stop');
 c.add(SHUTTER, 'v', SHUTTERS).name('Shutter (motion blur)');
 c.add(S.cam, 'mbPrev').name('Preview motion blur');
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
 r.add(S.render, 'res', 0.5, 2, 0.25).name('Screen scale ×');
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
 const lg = gui.addFolder('Live quality');
 const LQG = new Proxy({}, { get: (_, k) => S.render.lq[k], set: (_, k, v) => ((S.render.lq[k] = v), true) }); /* S.render.lq is replaced on load: bind through S */
 for (const [k, n] of [['ssgi', 'Global illumination + AO'], ['ssr', 'Reflections (water, ice)'], ['planar', 'Planar water reflections'],['vol', 'Volumetric fog + sun shafts'], ['bloom', 'Bloom'], ['sparkle', 'Snow sparkle'], ['gi', 'Probe GI (DDGI + screen probes)'], ['froxel', 'Froxel fog'], ['dof', 'Depth of field + motion blur'], ['sharpen', 'Sharpen'], ['contact', 'Contact shadows'], ['fogblur', 'Fog blur (multiple scattering)']])
  lg.add(LQG, k).name(n).onChange(() => (lqReset(), lqMats()));
 lg.add(LQG, 'scale', ...LIM.render.lq.scale, 0.25).name('Resolution ×').onChange(lqReset);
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

// ---------- scene presets: SCENES lives in src/scenes.js ----------
function applyState(st, keepHist) {
 /* keepHist: stay one undoable step instead of starting a new history */
 endTool();
 if (!keepHist) {
  $('layerFilter').value = '';
  $('out').scrollTop = 0;
 }
 objs.children.slice().forEach(del);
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
 for (const k in d) Object.assign(S[k], d[k], st.s?.[k] || {});
 clampS(...Object.keys(d));
 const arr = x => (Array.isArray(x) ? structuredClone(x) : []);
 S.shots = arr(st.s?.shots);
 S.anim.keys = arr(st.s?.anim?.keys);
 buildTerrain();
 st.objs.forEach(o => addObj(...o));
 NTH = 0;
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
 setPanes(legacyPanes(st));
 ctlT.target.set(tx, 0, tz);
 tcam.position.set(tx, 600, tz);
 tcam.zoom = 1;
 tcam.updateProjectionMatrix();
 select(null);
 renderShots();
 keepHist || resetHist();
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
const doInspire = (seed, mood) => {
 const st = inspire(seed, { mood }),
  a = st.s.art.preset;
 st.s.art = { preset: a, ...ART[a] };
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
  busy(spec.type === 'preset' ? 'Building ' + spec.name + '…' : 'Growing the scene…', () => {
   startScene(spec.type === 'preset' ? spec.name : spec.type === 'blank' ? 'Blank scene' : '');
   if (spec.type === 'preset') applyState(SCENES[spec.name]);
   else if (spec.type === 'blank') applyState(blankScene(spec));
   else if (spec.type === 'inspire') doInspire(spec.seed, spec.mood);
   else {
    const i = growForest(spec.seed, spec.opts, false);
    toast(i.trees + ' trees in ' + i.layers + ' layers, seed ' + spec.seed);
   }
   lastSaved = '';
  })
 );
};
export const openState = async (name, st, id, saved) => {
 thumbStop = true;
 await flush();
 return exclusive(() =>
  busy('Opening ' + name + '…', () => {
   startScene(name, id);
   applyState(st);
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
  setView: v => setView(v),
  layout: () => layout(),
  pass: () => ((wake = performance.now()), pass(pcam)),
  ptScene: () => ptScene(),
  grab: () => new Promise(r => (wantCap = c => c.toBlob(r, 'image/png'))),
  snapNow: () => new Promise(r => compose(canvas, true).toBlob(r, 'image/png')),
  edSnap: () =>
   new Promise(r => {
    wantCap = c => c.toBlob(r, 'image/png');
    pass(pcam);
   })
 });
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
let wantCap = false;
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
 if (selT >= 0) return delTree(sel, selT);
 if (sel.userData.p?.sk && skSel > 0) return skDel();
 del(sel);
 commit();
}
$('mDel').onclick = $('lDel').onclick = deleteSelection;
$('mHelp').onclick = () =>
 fail(`<b>Tools</b> (left strip)<br><kbd>V</kbd> move/select · <kbd>O</kbd> place trees, cover, figures · <kbd>Y</kbd> people and poses · <kbd>B</kbd> forest brush · <kbd>E</kbd> eraser · <kbd>U</kbd> sculpt hills · <kbd>L</kbd> paint lakes &amp; ice ·<kbd>P</kbd> trail pen · <kbd>I</kbd> focus picker · <kbd>C</kbd> camera<br>
Every tool's settings sit in the bar at the top: drag a label sideways to change its value, like Photoshop. <kbd>[</kbd> <kbd>]</kbd> brush size, <kbd>Shift</kbd> <kbd>[</kbd> <kbd>]</kbd> hardness, <kbd>Alt</kbd> flips paint/erase and raise/lower while held, <kbd>Shift</kbd>-drag a label for 10× steps, <kbd>Enter</kbd>/<kbd>Esc</kbd> accept/revert a typed value. Brush presets are in the Brushes panel on the right; <b>＋ New preset</b> saves your own.<br><br>
<b>Views</b> 1 to 4 panes (layout buttons in the options bar); each pane picks its camera and shading (Editor, Live, Render) in its header or right-click menu; drag the gaps to resize. <kbd>1</kbd> 3D · <kbd>2</kbd> top · <kbd>0</kbd> camera set the pane under the pointer, <kbd>3</kbd> top + camera.<br><b>Panels</b> drag tabs or headers to dock left, right, bottom, tab or float; Window menu shows panels and workspaces. <kbd>Tab</kbd> hides panels, <kbd>F</kbd> cycles screen modes. In the top view drag the yellow rings to move the camera and its aim.<br>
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
  for (const [name, u] of Object.entries(m.models || {}))
   loadGLB(AS + (u.file ?? u)).then(
    g => addModel(name, g.scene),
    e => fail(`Could not load ${name}: ${e.message}`)
   );
 })
 .catch(() => {});
addEventListener('keydown', e => {
 if (e.target.isContentEditable || e.target.closest?.('input,select,textarea,[contenteditable],dialog[open]')) return;
 const k = e.key.toLowerCase(),
  ctl = e.ctrlKey || e.metaKey,
  rp = e.repeat;
 if (tool?.type === 'draw' && !ctl && (k === 'enter' || k === 'backspace')) {
  e.preventDefault();
  return k === 'enter' ? finishDraw() : (tool.pts.pop(), drawPreview());
 }
 if (k === 'tab' && !ctl && !e.altKey) return e.preventDefault(), togglePanels(); // Photoshop: Tab hides the panels, F cycles the screen modes (F with a selection frames it, Shift F always cycles)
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
 else if (k.length === 1 && 'wasdqe'.includes(k) && !ctl && flyable()) {
  keys.add(k);
  e.preventDefault();
 } else if (mode === 'edit' && e.shiftKey && !ctl && !e.altKey && k === 'l') setLq(!lq);
 else if (mode !== 'edit') return;
 else if ('1230'.includes(k) && k.length === 1) {
  setView({ 1: '3d', 2: 'top', 3: 'split', 0: 'cam' }[k]);
  selT >= 0 ? selectTree(sel, selT) : select(sel);
 } else if (!ctl && !e.altKey && k === 'h') {
  if (rp) return;
  EV.on = !EV.on;
  evApply();
 } else if (!ctl && !e.altKey && { v: 1, o: 1, y: 1, b: 1, e: 1, u: 1, l: 1, p: 1, t: 1, i: 1, c: 1, m: 1 }[k])
  rp || setTool({ v: 'move', o: 'place', y: 'people', b: 'brush', e: 'erase', u: 'sculpt', l: 'lake', p: 'trail', t: 'trail', i: 'focus', c: 'cam', m: 'sketch' }[k]);
 else if (k === 'g' || k === 'r' || k === 's') {
  tc.setMode({ g: 'translate', r: 'rotate', s: 'scale' }[k]);
  tc.showY = tc.camera !== tcam || tc.mode !== 'translate';
  optsUI();
 } else if (!ctl && (k === 'x' || e.key === 'Delete' || e.key === 'Backspace')) {
 if (!rp) deleteSelection();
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
const selHint = () =>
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
export function endTool() {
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
 hint(h);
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
 skP = sk => ({ preset: sk.sp + ' Medium', count: 1, seed: SKT.seed, scale: 1, twigs: SKT.tw, snow: SKT.snow, pts: [[0, 0, 1, 0, 0, 0, 0, 1, 1, 1]], sk }),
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
export function startSketch(o) {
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
 if (e.altKey && o) {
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
    sp: SKT.sp,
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
  k === 'flight' ? 'Click two or more points, then choose Finish path' : `Click points for the ${{ trail: 'trail', fence: 'fence', river: 'river course', town: 'town boundary' }[k]} · drag for freehand · double-click or Enter finishes · Backspace removes the last point · Esc cancels`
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
if (window.fs) Object.assign(window.fs, { DP, objs, build, startDraw, finishDraw, drawPreview, addPt, flockOn, clearRiver, startPlace, sel: () => sel, tool: () => tool }); // dev: drive the path pen from the console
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
export const BRUSHES0 = [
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
 { name: 'Old town streets', kind: 'place', obj: 'streets', p: { era: 'old' } },
 { name: 'Modern streets', kind: 'place', obj: 'streets', p: { era: 'modern' } },
 { name: 'Old house', kind: 'place', obj: 'building', p: { style: 'plasterTown' } },
 { name: 'Half-timber', kind: 'place', obj: 'building', p: { style: 'halfTimber' } },
 { name: 'Church', kind: 'place', obj: 'building', p: { style: 'church' } },
 { name: 'Hunting hut', kind: 'place', obj: 'prop', p: { type: 'hunting hut' } },
 { name: 'Sled', kind: 'place', obj: 'prop', p: { type: 'sled' } },
 { name: 'Boulder', kind: 'place', obj: 'prop', p: { type: 'boulder' } },
 { name: 'Outcrop', kind: 'place', obj: 'prop', p: { type: 'outcrop' } },
 { name: 'Cairn', kind: 'place', obj: 'prop', p: { type: 'cairn' } },
 { name: 'Bird feeder', kind: 'place', obj: 'prop', p: { type: 'bird feeder' } },
 { name: 'Snowman', kind: 'place', obj: 'prop', p: { type: 'snowman' } },
 { name: 'Broken branch', kind: 'place', obj: 'prop', p: { type: 'broken branch' } },
 { name: 'Old town', kind: 'place', obj: 'town', p: {} },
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
         (b.kind === 'trees' ? ['vary', 'lean', 'twigs', 'branches', 'snow', 'bark', 'leaves', 'leaf'] : ['snow', 'color']).map(k => [k, KIND[b.kind].p[k]])
        ),
        ...b,
        species: PRESETS.includes(b.species) ? b.species : PRESETS[0]
       }
 );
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
 tool.fin = true;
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
 tool.fin = false;
 wellPump();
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
   bumpN(A, v, P[v * 3], P[v * 3 + 2], P[v * 3 + 1]);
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
 S.terrain.sculpt = setScKey(scEnc());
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
// editor preview: blue = water mask, pale = ice, drawn over the terrain while the tool is active
const lkC = cvs(N1),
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
// r = [i0, i1, k0, k1]: a brush dab's grid rectangle, merged and redrawn once per frame (pointermove fires faster); no r: the whole grid now
let lkQ = 0,
 lkR = null;
export function lkTintDraw(r, now) {
 if (r && !now) {
  lkR = lkR ? [Math.min(lkR[0], r[0]), Math.max(lkR[1], r[1]), Math.min(lkR[2], r[2]), Math.max(lkR[3], r[3])] : r;
  lkQ ||= requestAnimationFrame(() => {
   lkQ = 0;
   const b = lkR;
   lkR = null;
   lkTintDraw(b, 1);
  });
  return;
 }
 const x = lkC.getContext('2d'),
  im = (LK.img ??= x.createImageData(N1, N1)),
  d = im.data,
  W = LK.W,
  I = LK.I,
  [i0, i1, k0, k1] = r ?? [0, N1 - 1, 0, N1 - 1];
 for (let k = k0; k <= k1; k++)
  for (let a = k * N1 + i0; a <= k * N1 + i1; a++) {
   const w = W[a] / 255,
    c = I[a] / 255,
    o = a * 4;
   d[o] = 40 + 200 * c;
   d[o + 1] = 125 + 115 * c;
   d[o + 2] = 240;
   d[o + 3] = Math.max(w * 130, c * 170);
  }
 x.putImageData(im, 0, 0, i0, k0, i1 - i0 + 1, k1 - k0 + 1);
 lkTex.needsUpdate = true;
 wake = performance.now();
}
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
const eyeLevel = () => {
 const dy = Ht(pcam.position.x, pcam.position.z) + S.cam.eye + (townLayers().some(o => townStreetAt(o, pcam.position.x - o.position.x, pcam.position.z - o.position.z)) ? 0.05 : 0) - pcam.position.y;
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
 if (S.cam.walk)
  for (const o of townLayers()) {
   const [dx, dz] = townPush(o, pcam.position.x - o.position.x, pcam.position.z - o.position.z, 0.3); /* the camera circle leaves house footprints and wall ribbons; gates are open */
   pcam.position.x += dx;
   pcam.position.z += dz;
   d.x += dx;
   d.z += dz;
  }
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
  (ui.view = `${PR.map(q => CAMN[q.c] + (q.sh !== 'ed' ? ' ' + SHN[q.sh] : '')).join(' | ')} · ${S.cam.focal} mm · ${objs.children.length} layers${EV.on ? ` · contours every ${EV.cur} m` : ''}`),
 400
);
frame.addEventListener(
 'pointerup',
 e => {
  if (drag) {
   const d = drag;
   drag = null;
   d.type === 'pt' || d.type === 'skh' ? build(d.o) : camSettled();
   commit();
   return e.stopPropagation();
  }
  if (!tool?.on) return;
  tool.on = false;
  e.stopPropagation();
  if (tool.type === 'draw') drawPreview();
  else if (tool.type === 'sketch') skEnd();
  else if (tool.type === 'sculpt') sculptEnd();
  else if (tool.type === 'lake') lakeEnd();
  else strokeEnd();
 },
 true
);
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
fieldPreview.attach(scene, Ht);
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
 Edit: { layout: { L: { g: [{ t: ['tools'] }] }, R: { w: 300, g: [{ t: ['layers', 'shots'], h: 280 }, { t: ['props', 'brushes', 'bset'], h: 340 }, { t: ['adjust'], h: 380 }] }, B: { g: [{ t: ['render'] }, { t: ['timeline'], h: 170 }, { t: ['status'] }] } }, panes: { s: '1', p: [{ c: 'cam', sh: 'ed' }] } },
 Render: { layout: { L: { g: [{ t: ['tools'] }] }, R: { w: 320, g: [{ t: ['adjust', 'props'], h: 620 }, { t: ['shots', 'layers'], h: 300 }] }, B: { g: [{ t: ['render'] }, { t: ['status'] }] } }, panes: { s: '1', p: [{ c: 'cam', sh: 'render' }] } },
 Compare: { layout: { L: { g: [{ t: ['tools'] }] }, R: { w: 280, g: [{ t: ['layers', 'props', 'shots'], h: 420 }, { t: ['adjust', 'brushes', 'bset'], h: 420 }] }, B: { g: [{ t: ['render'] }, { t: ['status'] }] } }, panes: { s: 'h2', p: [{ c: 'cam', sh: 'live' }, { c: 'cam', sh: 'render' }] } }
};
panels({ host: $('app'), store: $('pnStore'), regions: { L: $('dkL'), R: $('dkR'), B: $('dkB') }, float: $('dkF'), main: $('main'), menu: $('mWin'), presets: WS, panes: { get: () => structuredClone(PN), set: P => setPanes(P) } });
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
const LQP = new Map(),
 lqPipes = cam => {
  const key = [S.cam.focal, S.cam.fStop, renderer.domElement.width].join();
  if (LQP.get(cam)?.key !== key && LQP.has(cam)) {
   LQP.get(cam).dispose();
   LQP.delete(cam);
  }
  return LQP.get(cam) ?? ((p => ((p.key = key), LQP.set(cam, p), p))(lqPipeNew(cam)));
 },
 lqPipeNew = cam => lqPipe({ renderer, scene, overlay, cam, sun, isCam: cam === pcam, gi: S.render.lq.gi !== false ? lqGi() : null, giReady: () => lqGiOk, sky: LQSKY, q: { gi: true, froxel: true, dof: true, sharpen: true, contact: true, fogblur: true, ...S.render.lq, scale: Math.min(1, Math.max(0.5, S.render.lq.scale || 1)) } });
function lqReset() {
 lqFog();
 if (lqWas && S.render.lq.gi !== false && !lqGiOk) dirty('scene');
 LQP.forEach(p => p.dispose());
 LQP.clear();
 wake = performance.now();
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
// Live in a pane: a pipeline drawn straight to the canvas overwrites the other panes, so it renders linear colour (lin) into a canvas-sized target and PQ draws that
// into the pane rect through the normal output pass, which tone maps and encodes it once (the pipeline's own encoded output got it twice: washed white)
const PRT = new THREE.RenderTarget(1, 1, { type: THREE.HalfFloatType }),
 PQ = new THREE.QuadMesh(new THREE.MeshBasicNodeMaterial({ map: PRT.texture, depthTest: false, depthWrite: false }));
function pass(cam, r, trc, lv) {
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
 const Q = lv && lq && mode === 'edit' && !trc && cam !== tcam,
  A = !trc && !Q && S.render.edAO && cam !== tcam && !wantCap;
 // the AO pipeline draws the whole canvas: widen the frustum so the pane rect shows the camera view (the scissor keeps the rest)
 if (A && multi()) {
  const z = renderer.getSize(new THREE.Vector2());
  cam.setViewOffset(r[2], r[3], -r[0], -r[1], z.x, z.y);
 }
 if (!Q) {
  scene.environmentIntensity = S.sky.intensity;
  bounce.visible = true;
 }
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
  wake = performance.now(); /* TAA converges over frames: keep drawing while Live is on */
  const gOn = lqGiOk && S.render.lq.gi !== false;
  scene.environmentIntensity = S.sky.intensity * (gOn ? LQE.env : 1); /* the cache supplies the sky light and the bounce: the env and the hemisphere stand-in would count twice */
  bounce.visible = !gOn;
  if (gOn) giObj?.update(cam, pt);
  const sub = multi(),
   lp = lqPipes(cam);
  lp.lin(sub);
  if (sub) {
   const z = renderer.getDrawingBufferSize(new THREE.Vector2());
   PRT.setSize(z.x, z.y);
   renderer.setRenderTarget(PRT);
  }
  const out = lp.render(); /* export after the Live pipeline has drawn, so the file is what Live shows */
  grainTick(performance.now());
  if (sub) {
   renderer.setRenderTarget(null);
   renderer.setViewport(...r);
   renderer.setScissor(...r);
   PQ.render(renderer);
  }
  if (wantCap && !multi()) {
   const f = wantCap;
   wantCap = false;
   cap(f);
  }
  return out;
 }
 if (A) return aoPipe(cam).render();
 renderer.clearDepth();
 renderer.render(overlay, cam);
}

// ---------- loop ----------
let last = 0;
['pointermove', 'pointerdown', 'wheel', 'keydown', 'input', 'change'].forEach(e => addEventListener(e, () => (wake = performance.now()), true));
['pointerdown', 'pointermove', 'wheel', 'keydown'].forEach(e => addEventListener(e, ev => (ev.type !== 'pointermove' || ev.buttons) && (inT = performance.now()), true)); // hands-on input, for the Render pane pause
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
   cap(f);
  }
  return thumbTick();
 }
 const L = live() && pt;
 L || lodTick(t);
 if (S.wind.sway > 0) {
  windTime.value = t / 1000;
  wake = t;
 }
 for (const c of [ctlE, ctlT, ctlC]) if (c.enabled && c.update()) wake = t;
 if (!L && t - wake > 1500 && !tween && !drag && !tool) return; // editor renders on demand: an idle view costs no GPU (and its canvas reads back blank, so grain is rebuilt only on drawn frames)
 camProxy.position.copy(pcam.position);
 camProxy.quaternion.copy(pcam.quaternion);
 camProxy.fov = pcam.fov;
 camProxy.aspect = pcam.aspect;
 renderer.clear();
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
  pass(q.cam, q.r, L && q.sh === 'render', q.sh === 'live');
  if (q.cam.view?.enabled) q.cam.clearViewOffset();
 }
 if (L) fogVis();
 renderer.setScissorTest(false);
 const z = renderer.getSize(new THREE.Vector2());
 renderer.setViewport(0, 0, z.x, z.y);
 renderer.setScissor(0, 0, z.x, z.y);
 fitCam(PR[hovI]);
 if (snapBack && !wantCap) setView(snapBack), (snapBack = null);
 grainTick(t);
 thumbTick();
});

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
  await SP.add({ t: Date.now(), name: name || sceneName, auto: !manual, thumb: await canvasThumb(), sid: sceneId, trees: treeCount(), state });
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
export const presetThumbs = async onThumb => {
 const have = await SP.thumbs();
 for (const k of Object.keys(SCENES)) {
  const len = JSON.stringify(SCENES[k]).length;
  if (have[k]?.len === len) continue;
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

// the engine starts out with an empty field; the home screen (src/home.js) picks the scene
applyState({ s: {}, cam: SCENES['Return Home'].cam, objs: [] });

// hand the engine to the home screen
provide({ createScene, openState, openSave, flush, hasScene, presetThumbs, hooks });
