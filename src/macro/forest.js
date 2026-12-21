// Macro forest (plan 4b-4c): mid-tier impostors outside the window, streamed per 312 m chunk from workers, one instanced draw per tree shape, drawn as baked 16-view impostors
// of the window's own grown trees (view picked per instance in the vertex shader), shader silhouettes only for a kind the window has no tree of.
// Pure logic lives in forestCore.js (tested by tools/graph/macro-forest-check.mjs); this file is the three.js and worker side.
// Main-thread work per frame is capped at BUDGET_MS: result intake, then the culling plan (a diff against the active set).
import * as THREE from 'three/webgpu';
import { attribute, uv, vec2, vec3, vec4, float, fract, sin, cos, mix, smoothstep, cameraPosition, cameraViewMatrix, positionLocal, positionWorld, atan, clamp, texture, uniform, fwidth, log2, round, screenCoordinate, hash, frameId } from 'three/tsl';
import { IMPN } from '../gen/impostor.js';
import { LODK, lodGeo } from '../gen/lod.js';
import FW from './forestWorker.js?worker&inline';
import { macro, onMacro } from './world.js';
import { S as AS } from '../state.js';
import { REAL } from '../gen/trees.js';
import { SP, SPECIES, FAR } from '../gen/forest.js';
import { plain } from './height.js';
import { setCrowns } from './canopy.js';
import LOD from './presets/lod.json' with { type: 'json' };
import { NS, keyOf, order, plan, LRU, Streamer, freezeWindowTrees as freeze } from './forestCore.js';

const CAP = 48000, // instances per shape buffer (16 B each)
 BUDGET_MS = 4;
const worldOf = () => ({ ...macro.world, windDir: ((AS.wind?.dir ?? 0) * Math.PI) / 180 });
// the GUI's "Generate world": objs in, objs out (unedited frozen layers replaced, everything else kept). The app applies the list.
export const freezeWindowTrees = (objs = [], cap = 6000) => freeze(worldOf(), macro.S, objs, cap);

const bufs = [], /* shape s's instance buffer, 768 KB, made on first use: the 17 of them (13 MB) were allocated at boot, also when the 10 km world is never turned on */
 buf = s => (bufs[s] ??= new Float32Array(CAP * 4)),
 shapes = [], // shape s's mesh, made when its first instances arrive
 dirty = new Set(),
 lru = new LRU(512),
 ST = { gen: 0, scene: null, R: null, workers: [], inflight: new Map(), q: [], qAt: -1e9, done: [], ms: 0, last: { x: 1e9, z: 1e9 }, snags: 0 };
const sm = new Streamer(CAP, {
 write: (s, o, a) => (buf(s).set(a, o * 4), dirty.add(s)),
 clear: (s, o, n) => (buf(s).fill(0, o * 4, (o + n) * 4), dirty.add(s))
});

// ---- far trees: one camera-facing quad per instance, the silhouette is drawn in the fragment shader (no bakes, no grown shapes).
// shape s = species * 3 + 0..2, 15 / 16 snags. Quad height = scale x the species' real height, width 0.6 x height.
const HT = s => REAL[SP[SPECIES[s < 15 ? (s / 3) | 0 : s - 15]].preset] ?? 12;
const nz = x => fract(sin(x.mul(12.9898)).mul(43758.5453));
/* stochastic coverage noise, as Live's cards (live/pipe.js LQN): a white per-pixel hash stepped by the golden ratio each frame, so TRAA and the quick
   render's frame average resolve hashed coverage into smooth partial cover (a fixed pattern stayed a visible stipple). And the trees' fade-out over the far
   canopy's fade-in (lod.json fade, chunks.js), per pixel: the trees dissolve into a canopy of their own tone instead of thinning to a strip of whole dots */
const ign = () => fract(hash(screenCoordinate.x.add(screenCoordinate.y.mul(4099))).add(float(frameId.mod(4096)).mul(0.6180339887))),
 farOut = () => smoothstep(LOD.fade[0], LOD.fade[1], positionWorld.xz.sub(cameraPosition.xz).length()).oneMinus();
// per-kind tone and coverage of the baked impostors (overcast winter: conifers read near black-green against snow, bare crowns a grey-brown twig mass, not pale haze)
const GAIN = [0.7, 0.8, 0.8, 0.8],
 COVK = [1, 2.4, 2, 1],
 CROP = [0.4, 0.3, 0.3, 0]; // the lower share of a bake dropped (the window trees' bare trunk): the crown then reaches the ground, no stilts
// the dithered fade-in (150-300 m) hands over to the window's real trees, so it only applies while the camera is in the window; outside it nothing replaces the impostors
const nearFade = () => float(1).sub(smoothstep(0, 150, cameraPosition.x.abs().max(cameraPosition.z.abs()).sub(LOD.window))),
 FIG = FAR.color; // spruce, broadleaf, birch, snag (dark, as the window trees): gen/forestSpecies.json `far`
// kind: 0 conifer, 1 broadleaf, 2 birch, 3 snag. Returns the material: the mask is the alphaTest, the colour comes from the silhouette
function makeMat(kind) {
 const w = attribute('inst', 'vec4').w,
  r = nz(w.mod(512)), // per-instance seed from the yaw bits
  r2 = nz(w.div(512).floor()),
  x = uv().x.sub(0.5),
  v = uv().y,
  ax = x.abs(),
  rag = nz(v.mul(22).floor().add(r.mul(50))).sub(0.5),
  px = nz(x.mul(61).floor().add(v.mul(97).floor().mul(57.3)).add(r.mul(40))), // per-cell noise for dither and twigs
  dist = positionWorld.sub(cameraPosition).length();
 let m,
  inner = float(1), // 0 at the silhouette edge, 1 deeper than ~15 % in
  snow = float(0),
  tr = float(0); // trunk
 if (kind === 0) {
  const N = r.mul(4).floor().add(5), // 5-8 drooping tiers
   f = fract(v.add(ax.mul(0.14)).mul(N)),
   hw = float(0.46).mul(float(1).sub(v)).mul(float(0.55).add(float(0.45).mul(float(1).sub(f)))).mul(rag.mul(0.2).add(1));
  m = ax.lessThan(hw).and(v.greaterThan(0.04)).or(ax.lessThan(0.012).and(v.lessThan(0.1)));
  inner = smoothstep(0, 0.15, hw.sub(ax).div(hw.max(0.02)));
  /* patches on the upper face of each tier, inside the silhouette only */
  snow = smoothstep(0.5, 0.75, f).mul(smoothstep(0.3, 0.7, px.add(r2.mul(0.3)))).mul(smoothstep(0.1, 0.3, v)).mul(inner).mul(0.75);
 } else if (kind === 3) {
  m = ax.lessThan(float(0.02).mul(float(1).sub(v.mul(0.5)))).and(v.lessThan(float(0.8).add(r.mul(0.15))));
 } else {
  const R = kind === 1 ? vec2(0.46, 0.3) : vec2(0.28, 0.33),
   e = vec2(x, v.sub(kind === 1 ? 0.68 : 0.66)).div(R),
   edge = e.length().mul(rag.mul(0.25).add(1)),
   tk = ax.lessThan(float(0.016).mul(float(1).sub(v))).and(v.lessThan(0.5));
  inner = smoothstep(1, 0.8, edge);
  tr = tk.select(1, 0);
  /* leafless crown: dithered twig mass, sparser toward the rim, sky shows through */
  m = edge.lessThan(1).and(px.greaterThan(float(0.3).add(edge.mul(0.35)))).or(tk);
 }
 m = m.and(mix(float(1), smoothstep(60, 120, dist), nearFade()).greaterThan(ign())).and(farOut().greaterThan(ign())); // dithered fade-in 150-300 m, fade-out 2.2-2.6 km
 const base = vec3(...FIG[kind]).mul(r.mul(0.4).add(0.8)).mul(vec3(r2.mul(0.2).add(0.9), 1, float(1.1).sub(r2.mul(0.2)))),
  c0 = tr.greaterThan(0.5).select(vec3(...FAR.trunk[kind]), base),
  side = r2.greaterThan(0.5).select(1, -1),
  lit = smoothstep(-0.4, 0.4, x.mul(side)).mul(0.3).add(0.7), // fixed left-right gradient, side keyed per instance
  vert = smoothstep(0, 0.7, v).mul(0.4).add(0.6),
  c = c0.mul(lit).mul(vert).mul(inner.mul(0.5).add(0.5)), // darkest at the rim
  mat = new THREE.MeshStandardNodeMaterial({ roughness: 0.9, metalness: 0, side: THREE.DoubleSide });
 mat.colorNode = mix(c, vec3(0.8, 0.84, 0.9), snow);
 mat.opacityNode = m.select(1, 0);
 mat.alphaTest = 0.5; /* three r187 node materials ignore alphaHash */
 mat.normalNode = cameraViewMatrix.mul(vec4(0, 1, 0, 0)).xyz; /* fixed up-facing normal: sun and sky from above */
 return mat;
}
const quad = new THREE.PlaneGeometry(1, 1).translate(0, 0.5, 0),
 mats = [0, 1, 2, 3].map(makeMat);

// ---- baked impostors (plan 4b): shape s takes the 16-view bake (gen/impostor.js) of a window tree of its species (same preset family: Pine = spruce, Beech, Birch...), else of
// its kind (any conifer / any broadleaf / any snag). The atlases are copied (~1 MB a shape), so a scene switch that frees the window's bake keeps the forest; the next window
// tree of that family replaces them. Per instance the vertex shader picks the view nearest the camera (as impostor.js bill does on the CPU) and turns the quad to it.
const IMP = [], // shape s -> { src, I: { r, y0, h }, rt: [albedo, normal], mat }
 TAU = Math.PI * 2;
let scanAt = -1e9,
 scanDt = 0,
 waits = 0, // scans in a row with a bake still to come
 wasOff = false;
const famOf = P => P?.split(' ')[0];
const kindOf = s => (s > 14 ? 3 : SP[SPECIES[(s / 3) | 0]].far);
// the window's tree shapes: one entry per impostor getter (shared by the shape's parts), adult crowns vs snags (no alpha-tested cards) vs juveniles (under 60 % of the layer's tallest)
function windowShapes() {
 const m = new Map();
 ST.scene.traverse(o => {
  const L = o.userData?.lod;
  if (!L?.vox) return;
  const P = L.par.userData.p?.preset;
  if (!P || L.par.userData.p.sk) return;
  let e = m.get(L.vox.get);
  if (!e) m.set(L.vox.get, (e = { get: L.vox.get, P, par: L.par, cards: 0, h: 0, parts: [] }));
  e.parts.push(L);
  if (L.mat.alphaTest > 0 || L.mat.userData?.at) e.cards++;
  if (L.vox.d) e.h = (L.geo.boundingBox ?? (L.geo.computeBoundingBox(), L.geo.boundingBox)).max.y;
 });
 const top = new Map();
 for (const e of m.values()) top.set(e.par, Math.max(top.get(e.par) ?? 0, e.h));
 return [...m.values()].map(e => ({ ...e, snag: !e.cards, adult: e.cards > 0 && e.h >= 0.6 * top.get(e.par) })).sort((a, b) => (REAL[b.P] ?? 12) - (REAL[a.P] ?? 12) || b.h - a.h);
}
function pick(s, W) {
 const k = kindOf(s),
  fam = k === 3 ? null : famOf(SP[SPECIES[(s / 3) | 0]].preset),
  ok = e => (k === 3 ? e.snag : e.adult),
  c = W.filter(e => ok(e) && famOf(e.P) === fam),
  f = c.length ? c : W.filter(e => ok(e) && (k === 3 || (famOf(e.P) === 'Pine') === (k === 0)));
 return f.length ? f[(k === 3 ? s - 15 : s % 3) % f.length] : null;
}
const copyRT = (R, t, w, h) => {
 const o = new THREE.RenderTarget(w, h, { depthBuffer: false });
 Object.assign(o.texture, { colorSpace: t.colorSpace, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter, anisotropy: 4 });
 R.initRenderTarget(o);
 R.copyTextureToTexture(t, o.texture); // level 0: the copy rebuilds the mips
 return o;
};
// the impostor material of shape s: textures and the bake's box are uniforms, so a re-bake swaps them without a recompile
function impMatFor(s) {
 const inst = attribute('inst', 'vec4'),
  w = inst.w,
  U = { tA: texture(new THREE.Texture()), tN: texture(new THREE.Texture()), r: uniform(1), y0: uniform(0), h: uniform(1), dw: uniform(1), dh: uniform(1), cut: uniform(0), win: uniform(1) },
  yaw = w.mod(512).div(512).mul(TAU),
  cr = CROP[kindOf(s)],
  sc = w.div(512).floor().div(600).mul(HT(s)).div(U.h.mul(1 - cr)), // the bake's top at the macro tree's height, its cropped base on the ground
  d = cameraPosition.sub(inst.xyz),
  hd = vec2(d.x, d.z).length().max(0.01),
  iv = round(atan(d.x, d.z).sub(yaw).mul(IMPN / TAU)).add(IMPN * 2).mod(IMPN), // the view nearest the camera (impostor.js bill)
  th = yaw.add(iv.mul(TAU / IMPN)),
  ct = cos(th),
  st = sin(th),
  pitch = atan(d.y, hd),
  fl = smoothstep(0.75, 1.2, pitch), // 43-69 deg: the side picture lies down into a round crown seen from above (the bake has no view from above)
  tilt = mix(clamp(pitch.mul(0.5), 0, 0.6), float(Math.PI / 2), fl), // the top leans away from a high camera (the side views hold to ~20 deg; the old silhouettes did the same)
  away = vec3(d.x.negate(), 0, d.z.negate()).div(hd),
  x = positionLocal.x.mul(U.r.mul(mix(float(2), float(1.1).mul(r2.mul(0.5).add(0.8)), fl))).mul(sc), // seen from above the crown is about half the side picture's width
  y = positionLocal.y.mul(mix(U.h.mul(1 - cr), U.r.mul(1.1).mul(r2.mul(0.5).add(0.8)), fl)).mul(sc),
  Zw = vec3(st, 0, ct),
  u2 = vec2(uv().x.add(iv).div(IMPN), uv().y.mul(1 - cr).add(cr).oneMinus()),
  ml = log2(fwidth(u2.x).mul(U.dw).max(fwidth(u2.y).mul(U.dh)).max(1)),
  cap = log2(U.dw.div(IMPN)).sub(1), // no coarser mip than ~2 texels a view: further down the 16 views blend side by side into horizontal smears
  lv = ml.min(cap), // full-res mip up close: sharp needles
  A = U.tA.sample(u2).level(lv),
  Nt = U.tN.sample(u2).level(lv),
  /* near crowns: the alpha is dilated over four taps ~1.5 texels out (fading out by 500 m), so needle gaps close into a dense serrated cone */
  dl = float(1.0).mul(float(1).sub(smoothstep(150, 500, positionWorld.sub(cameraPosition).length()))),
  oo = vec2(dl.div(U.dw), dl.div(U.dh)),
  T1 = U.tA.sample(u2.add(vec2(oo.x, 0))).level(lv),
  T2 = U.tA.sample(u2.sub(vec2(oo.x, 0))).level(lv),
  T3 = U.tA.sample(u2.add(vec2(0, oo.y))).level(lv),
  T4 = U.tA.sample(u2.sub(vec2(0, oo.y))).level(lv),
  aMax = A.a.max(T1.a).max(T2.a).max(T3.a).max(T4.a),
  rgbS = A.rgb.add(T1.rgb).add(T2.rgb).add(T3.rgb).add(T4.rgb),
  aS = A.a.add(T1.a).add(T2.a).add(T3.a).add(T4.a),
  a = A.a.max(1e-3),
  nq = Nt.xyz.div(Nt.a.max(1e-3)).mul(2).sub(1),
  Z = cameraViewMatrix.mul(vec4(Zw, 0)).xyz.normalize(),
  X = cameraViewMatrix.mul(vec4(0, 1, 0, 0)).xyz.cross(Z).normalize(),
  r = nz(w.mod(512)),
  r2 = nz(w.div(512).floor()),
  px = nz(u2.x.mul(173).floor().add(u2.y.mul(91).floor().mul(57.3)).add(r.mul(40))),
  dist = positionWorld.sub(cameraPosition).length(),
  /* coverage lift as impostor.js impMat (thin needles bake as faint alpha, mips average it further), then the dithered fade-in 150-300 m */
  cov = aMax.mul(ml.mul(0.35).add(1.3)).mul(COVK[kindOf(s)]).min(1),
  tint = r.mul(0.3).add(0.85).mul(vec3(r2.mul(0.08).add(0.96), 1, float(1.04).sub(r2.mul(0.08)))), // per-tree tint, like the window's instance colours
  mat = new THREE.MeshStandardNodeMaterial({ roughness: 0.9, metalness: 0, side: THREE.DoubleSide });
 mat.positionNode = inst.xyz.add(vec3(x.mul(ct), 0, x.mul(st).negate())).add(away.mul(y.mul(tilt.sin()).sub(U.r.mul(0.55).mul(sc).mul(fl)))).add(vec3(0, y.mul(tilt.cos()).add(U.h.mul(sc).mul(0.5 * (1 - cr)).mul(fl)), 0));
 const cb0 = rgbS.div(aS.max(1e-3)).mul(tint),
  lum0 = cb0.dot(vec3(0.3, 0.59, 0.11)),
  // conifer needles: dark blue-green keyed by the bake's own shading, the brown of twigs and trunk only near the base
  ndl = vec3(0.045, 0.075, 0.07).mul(lum0.mul(2.4).add(0.45)),
  cb = kindOf(s) === 0 ? mix(cb0, ndl, smoothstep(0.0, 0.12, uv().y).mul(0.9)) : cb0,
  lum = cb.dot(vec3(0.3, 0.59, 0.11)),
  sn = smoothstep(0.3, 0.6, lum).mul(0.7); // snow on the branches: white with soft shading, not blue-grey blotches
const e2 = uv().sub(0.5),
  rr = e2.length().mul(2),
  cell2 = nz(e2.x.mul(13).floor().mul(7.7).add(e2.y.mul(13).floor().mul(31.1)).add(r2.mul(40))),
  SA = U.tA.sample(vec2(iv.add(0.5).div(IMPN), 0.72)).level(lv.add(3)), // one smooth crown colour per tree from the side bake (a per-texel sample read as pixel noise)
  cF0 = SA.rgb.div(SA.a.max(1e-3)).mul(tint),
  lF = cF0.dot(vec3(0.3, 0.59, 0.11)),
  ang = atan(e2.y, e2.x),
  sun = positionWorld.xz.sub(inst.xz).div(U.r.mul(sc).mul(0.6)).dot(vec2(0.6, 0.8)), // fixed world light direction: a sunlit and a shaded side
  sh = sun.mul(0.35).add(0.85).clamp(0.55, 1.2),
  lobe = ang.mul(r.mul(3).floor().add(5)).add(r2.mul(6)).sin().mul(0.5).add(0.5), // 5-7 sub-clumps
  star = float(0.7).add(ang.mul(float(3).add(r.mul(3).floor())).add(r2.mul(6)).sin().abs().mul(0.2)).add(nz(ang.mul(31 / TAU).floor().add(r.mul(50))).sub(0.5).mul(0.12)), // branch tips: a serrated star
  tip = smoothstep(star.sub(0.2), star, rr),
  cF = kindOf(s) === 0 ? vec3(0.06, 0.11, 0.09).mul(lF.mul(2.4).add(0.45)).mul(float(0.5).add(rr.mul(0.7))).mul(tip.mul(0.9).add(1)) : mix(cF0, vec3(lF), 0.5).mul(float(0.72).add(lobe.mul(0.5).mul(smoothstep(0.1, 0.7, rr)))),
  flatM = kindOf(s) === 0 ? rr.lessThan(star) : rr.lessThan(float(0.66).add(lobe.mul(0.3))).and(cell2.greaterThan(rr.mul(0.4).add(0.1))),
  isF = fl.greaterThan(0.5);
 mat.colorNode = isF.select(cF.mul(sh).mul(float(GAIN[kindOf(s)])), mix(cb, vec3(lum.mul(1.1).add(0.1)), sn).mul(mix(mix(float(0.95), float(GAIN[kindOf(s)]), smoothstep(200, 800, dist)), float(1), sn)));
 /* hashed alpha (per screen pixel) against the coverage: a leafless crown bakes as faint twig alpha that a plain alphaTest .5 cut to bare trunks; hashed it reads as the grey twig haze it is */
 mat.opacityNode = mix(float(1), smoothstep(U.cut.mul(0.4).min(60), U.cut.min(120).max(1), dist), nearFade().mul(U.win)).greaterThan(ign()).and(smoothstep(U.cut.sub(25), U.cut, dist).greaterThan(ign())).and(isF.select(flatM, cov.mul(farOut()).greaterThan(mix(float(0.3), ign(), smoothstep(300, 1000, dist))))).select(1, 0);
 mat.alphaTest = 0.5;
 mat.normalNode = isF.select(cameraViewMatrix.mul(vec4(0, 1, 0, 0)).xyz, X.mul(nq.x).add(Z.cross(X).mul(nq.y)).add(Z.mul(nq.z)).normalize());
 mat.name = 'macroTreesImp';
 mat.userData.U = U;
 return mat;
}
// every 2 s while the world is on (200 ms while a bake is still to come): bake (within impostor.js's 20 ms / 150 ms budget) and take up the window's shapes; true while one is still waiting for its bake
function takeBakes() {
 const t = performance.now(),
  off = !!globalThis.fs?.noMacroImp;
 shapes.forEach((h, s) => h && IMP[s] && (h.material.name === 'macroTreesImp') === off && (off ? (h.material = silMat(s)) : (h.material.dispose(), (h.material = IMP[s].mat))));
 if (off !== wasOff) (wasOff = off), crowns();
 if (off || t - scanAt < scanDt) return false;
 scanAt = t;
 const W = windowShapes();
 let wait = false;
 for (let s = 0; s < NS; s++) {
  const e = pick(s, W),
   cur = IMP[s];
  if (!e) continue;
  const I = e.get(ST.R);
  if (!I) {
   wait = true;
   continue;
  }
  if (cur) cur.parts = e.parts;
  if (cur?.src === I) continue;
  const rt = I.tex.map((tx, i) => copyRT(ST.R, tx, i ? I.dim[0] / 2 : I.dim[0], i ? I.dim[1] / 2 : I.dim[1])),
   mat = cur?.mat ?? impMatFor(s),
   U = mat.userData.U;
  U.tA.value = rt[0].texture;
  U.tN.value = rt[1].texture;
  U.r.value = I.r;
  U.y0.value = I.ym - I.h / 2;
  U.h.value = I.h;
  U.dw.value = I.dim[0];
  U.dh.value = I.dim[1];
  cur?.rt.forEach(o => o.dispose());
  IMP[s] = { src: I, rt, mat, from: e.P, parts: e.parts };
  meanOf(s, rt[0]);
  if (shapes[s] && shapes[s].material.name !== 'macroTreesImp') (shapes[s].material.dispose(), (shapes[s].material = mat)); // the silhouette clone goes
 }
 scanDt = wait ? 200 : 2000; // a bake still to come: look again soon
 waits = wait ? waits + 1 : 0;
 return wait && waits < 50; // keeps the editor awake for it, ~10 s at most (a bake that never comes must not hold it awake)
}
/* the mean albedo of shape s's bake (coverage-weighted over all 16 views: sum of the premultiplied linear colour / sum of alpha), read back once a bake,
   then crowns(): the far canopy and the ring take the mean per kind */
const lin = b => ((b /= 255) <= 0.04045 ? b / 12.92 : ((b + 0.055) / 1.055) ** 2.4);
async function meanOf(s, rt) {
 const px = await ST.R.readRenderTargetPixelsAsync(rt, 0, 0, rt.width, rt.height),
  m = [0, 0, 0];
 let a = 0;
 for (let i = 0; i < px.length; i += 4) if (px[i + 3]) for (let k = 0; k < 4; k++) k < 3 ? (m[k] += lin(px[i + k])) : (a += px[i + 3] / 255);
 if (IMP[s]?.rt[0] !== rt || a < 1) return;
 IMP[s].mean = m.map(v => (v / a) * GAIN[kindOf(s)]);
 crowns();
}
/* canopy.js crown colours from the bakes: conifer = the spruce shapes, broadleaf = the broadleaf and birch shapes, snag = the snags; each the mean of its
   distinct bakes, the default (FAR.color with snow) where a kind has none or the silhouettes are on */
function crowns() {
 if (globalThis.fs?.noMacroImp) return setCrowns(null);
 const g = { con: new Map(), brd: new Map(), sng: new Map() };
 IMP.forEach((e, s) => e?.mean && g[['con', 'brd', 'brd', 'sng'][kindOf(s)]].set(e.src, e.mean));
 const c = {};
 for (const k in g) if (g[k].size) c[k] = [0, 1, 2].map(i => [...g[k].values()].reduce((t, v) => t + v[i], 0) / g[k].size);
 setCrowns(c);
}
// the fallback silhouette of shape s (no window tree of its kind to bake from)
function silMat(s) {
 const inst = attribute('inst', 'vec4'),
  w = inst.w,
  k = w.div(512).floor().div(600).mul(HT(s)), // height in m
  d = cameraPosition.sub(inst.xyz),
  right = vec3(d.z, 0, d.x.negate()).normalize(),
  hd = vec2(d.x, d.z).length().max(0.01),
  pitch = atan(d.y, hd), // this tree's own view elevation
  fl = smoothstep(0.75, 1.2, pitch),
  tilt = mix(clamp(pitch.mul(0.5), 0, 0.6), float(Math.PI / 2), fl), // top leans away from a high camera, pivot at the base
  away = vec3(d.x.negate(), 0, d.z.negate()).div(hd),
  asp = nz(w.mod(512)).mul(0.4).add(0.8), // width / height ratio per instance
  y = positionLocal.y,
  lean = nz(w.div(512).floor()).sub(0.5).mul(0.16).mul(y), // the top leans up to 8 % of the height
  kd = kindOf(s),
  mat = mats[kd].clone(),
  wid = asp.mul(0.6).mul(k),
  yl = mix(k, wid, fl);
 mat.positionNode = inst.xyz.add(right.mul(positionLocal.x.mul(asp).mul(0.6).add(lean.mul(float(1).sub(fl))).mul(k))).add(away.mul(y.mul(tilt.sin()).mul(yl).sub(wid.mul(0.5).mul(fl)))).add(vec3(0, y.mul(tilt.cos()).mul(yl).add(k.mul(kd === 3 ? 0.8 : 0.67).mul(fl)), 0));
 // seen from above: a twig disc (denser and darker toward the centre, ragged rim), a dot for a snag; no trunk
 const e2 = uv().sub(0.5),
  rr = e2.length().mul(2),
  rw = nz(w.mod(512)),
  cell = nz(e2.x.mul(13).floor().add(e2.y.mul(13).floor().mul(57.3)).add(rw.mul(40))),
  ang = atan(e2.y, e2.x),
  isF = fl.greaterThan(0.5),
  lobe = ang.mul(rw.mul(3).floor().add(5)).add(rw.mul(9)).sin().mul(0.5).add(0.5),
  star = float(0.7).add(ang.mul(float(3).add(rw.mul(3).floor())).add(rw.mul(9)).sin().abs().mul(0.2)),
  sun = positionWorld.xz.sub(inst.xz).div(wid.mul(0.5).max(0.5)).dot(vec2(0.6, 0.8)),
  sh = sun.mul(0.35).add(0.85).clamp(0.55, 1.2),
  fm = kd === 3 ? rr.lessThan(0.14) : kd === 0 ? rr.lessThan(star) : rr.lessThan(float(0.66).add(lobe.mul(0.3))).and(cell.greaterThan(rr.mul(0.4).add(0.1))),
  b0 = vec3(...FIG[kd]).mul(float(0.75).add(rw.mul(0.4))),
  fc = (kd === 0 ? b0.mul(float(0.6).add(rr.mul(0.8))).mul(smoothstep(star.sub(0.2), star, rr).mul(0.9).add(1)) : mix(b0, vec3(b0.dot(vec3(0.3, 0.59, 0.11))), 0.5).mul(float(0.72).add(lobe.mul(0.5).mul(smoothstep(0.1, 0.7, rr))))).mul(sh);
 mat.colorNode = isF.select(fc, mat.colorNode);
 mat.opacityNode = isF.select(fm.and(farOut().greaterThan(ign())).select(1, 0), mat.opacityNode);
 mat.normalNode = isF.select(cameraViewMatrix.mul(vec4(0, 1, 0, 0)).xyz, cameraViewMatrix.mul(vec4(0, 1, 0, 0)).xyz);
 mat.name = 'macroTrees';
 return mat;
}
const matOf = s => (IMP[s] && !globalThis.fs?.noMacroImp ? IMP[s].mat : silMat(s)); // fs.noMacroImp (console): the old silhouettes, for before / after views
function makeMesh(s) {
 const mat = matOf(s),
  g = new THREE.InstancedBufferGeometry(),
  a = new THREE.InstancedBufferAttribute(buf(s), 4).setUsage(THREE.DynamicDrawUsage);
 for (const n of ['position', 'uv', 'normal']) g.setAttribute(n, quad.attributes[n]);
 g.setIndex(quad.index);
 g.setAttribute('inst', a);
 g.instanceCount = 0;
 const m = new THREE.Mesh(g, mat);
 m.frustumCulled = false; // culling is per chunk, on the CPU
 m.userData.noTrace = true; // raster only: the path tracer never sees macro trees
 m.name = 'macro-trees-' + s;
 ST.scene.add(m);
 return (shapes[s] = m);
}

// ---- near band: real meshes of the window's own grown trees (their geometry and materials, simplified by the window's LOD levels) for the macro trees closer than NR[2],
// instanced per shape part (bark, twig cards, snow...) and LOD band; the impostors dissolve out under them (U.cut). Rebuilt when the camera moved NMOVE m or turned, or the instances changed.
const NR = [35, 100, 210], // band edges (m): LOD 0 full, 1 the 30 % mesh, 2 the 8 % mesh
 NMAX = 700, // real trees at most, all shapes together
 NMOVE = 8,
 NEAR = [], // shape s -> { ims: part x band InstancedMesh }
 nm = new THREE.Matrix4(),
 nq = new THREE.Quaternion(),
 nv = new THREE.Vector3(),
 ns = new THREE.Vector3(),
 nY = new THREE.Vector3(0, 1, 0),
 nsph = new THREE.Sphere(),
 nat = { x: 1e9, z: 1e9, a: 9 },
 nc = new THREE.Color(),
 geoAt = (L, l) => (l ? (L.G[l] ??= (L.lod ?? lodGeo)(L.geo, LODK[l], L.thin)) : L.geo);
// the winter-frosted window cards read pale next to the impostors' dark needles: a conifer's needle cards get a darker clone (cached per source material)
const NDARK = new Map(),
 darkMat = (m, kind) => {
  if (kind || !m?.map || !(m.alphaTest > 0) || !m.color) return m;
  let c = NDARK.get(m);
  if (!c) (c = m.clone()), c.color.multiplyScalar(0.72), NDARK.set(m, c);
  return c;
 };
// a conifer's lighter near LODs: the bark part drops out (the cone hides the trunk) and the needle cards are thinned to every n-th card pair (the cone behind them keeps the crown dense)
const THIN = new Map(),
 thin = (g, n) => {
  const k = g.id + '|' + n;
  let t = THIN.get(k);
  if (!t) {
   t = new THREE.BufferGeometry();
   for (const a in g.attributes) t.setAttribute(a, g.attributes[a]);
   const I = g.index ? g.index.array : Uint32Array.from({ length: g.attributes.position.count }, (_, i) => i),
    o = [];
   for (let i = 0; i + 5 < I.length; i += 6) if (((i / 6) | 0) % n === 0) o.push(I[i], I[i + 1], I[i + 2], I[i + 3], I[i + 4], I[i + 5]);
   t.setIndex(o);
   t.boundingBox = g.boundingBox;
   t.boundingSphere = g.boundingSphere;
   THIN.set(k, t);
  }
  return t;
 },
 // the dense dark core of a spruce: a tiered drooping cone (tree-local metres, ground at y0, top at y1, crown radius R), hides the trunk and the sky between the cards
 coneGeo = (R, y0, y1, sd) => {
  // irregular tiers: random spacing and skirt length, an uneven radius around the axis, drooping and sticking-out branches, a crooked top
  const h = x => (((Math.sin(x * 12.9898 + sd * 78.233) * 43758.5453) % 1) + 1) % 1,
   P = [],
   T = [0];
  while (T[T.length - 1] < 1) T.push(T[T.length - 1] + 0.05 + 0.08 * h(T.length * 3.7));
  T[T.length - 1] = 1;
  T.forEach((t, k) => {
   const rr = R * (1 - t) ** 0.9 * (0.78 + 0.3 * h(k * 5.1)),
    y = y0 + (y1 - y0) * t,
    t1 = k < T.length - 1 ? T[k + 1] : 1;
   P.push(new THREE.Vector2(Math.max(0.02, rr), y), new THREE.Vector2(Math.max(0.02, rr * (0.45 + 0.2 * h(k * 7.3))), y + (y1 - y0) * (t1 - t) * (0.55 + 0.3 * h(k * 2.9))));
  });
  P.push(new THREE.Vector2(0.01, y1));
  const g = new THREE.LatheGeometry(P, 20),
   pos = g.attributes.position;
  for (let i = 0; i < pos.count; i++) {
   const x = pos.getX(i),
    z = pos.getZ(i),
    y = pos.getY(i),
    t = (y - y0) / (y1 - y0),
    a = Math.atan2(z, x),
    f = 1 + 0.3 * Math.sin(a * 3 + h(1) * 6.28 + t * 9) * Math.sin(a * 2 + h(2) * 6.28) + 0.14 * Math.sin(a * 7 + y * 4 + sd);
   pos.setXYZ(i, x * f + 0.05 * R * t * t, y, z * f);
  }
  g.computeVertexNormals();
  return g;
 },
 coneMat = (() => {
  const m = new THREE.MeshStandardNodeMaterial({ roughness: 1, metalness: 0, side: THREE.DoubleSide }),
   q = positionLocal.mul(vec3(7, 9, 7)),
   n1 = nz(q.x.floor().add(q.y.floor().mul(57.3)).add(q.z.floor().mul(131.1))),
   q2 = positionLocal.mul(vec3(1.3, 1.1, 1.3)),
   n2 = nz(q2.x.floor().add(q2.y.floor().mul(91.7)).add(q2.z.floor().mul(17.9)));
  m.opacityNode = smoothstep(40, 60, positionWorld.sub(cameraPosition).length()).greaterThan(ign()).select(1, 0); // gone within the full-detail band (LOD 0 under 35 m): up close the real cards carry the crown and the solid core read as stacked grey cones
  m.alphaTest = 0.5;
  m.colorNode = vec3(0.012, 0.02, 0.019).mul(n1.mul(0.9).add(0.45)).mul(n2.mul(0.5).add(0.75)); // near-black blue-green, only a backdrop for the cards
  return m;
 })();
// soft blue-grey contact shadow under every near spruce (a flat radial-alpha disc on the ground, ~0.95 crown radius), so the stand does not end in a clean cut along the snow
const aoMesh = (() => {
  const m = new THREE.MeshBasicNodeMaterial({ polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 }),
   r = uv().sub(0.5).length().mul(2);
  m.colorNode = vec3(0.045, 0.06, 0.085);
  m.opacityNode = smoothstep(0.2, 1, r).oneMinus().mul(0.85).greaterThan(ign()).select(1, 0); // hashed coverage (as the trees): the transparent path did not blend here
  m.alphaTest = 0.5;
  const o = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), m, 0);
  return o;
 })(),
 aoOn = () => {
  if (!aoMesh.parent && aoMesh.count === 0 && aoMesh.instanceMatrix.count !== NMAX) {
   aoMesh.instanceMatrix = new THREE.InstancedBufferAttribute(new Float32Array(NMAX * 16), 16);
   aoMesh.frustumCulled = false;
   aoMesh.renderOrder = 1;
   aoMesh.userData.noTrace = true;
   aoMesh.name = 'macro-near-ao';
  }
  if (!aoMesh.parent) ST.scene.add(aoMesh);
 };
function nearFree(s) {
 const n = NEAR[s];
 if (!n) return;
 n.ims.forEach(im => (im.removeFromParent(), im.dispose()));
 NEAR[s] = null;
}
// the lower LODs (meshopt simplification, the thinned card sets) are built ahead, one per update, as soon as a shape's window parts are known: the first near view then has no hitch
const warmed = new Set();
function warmNear() {
 if (!ST.on || globalThis.fs?.noNear) return;
 for (let s = 0; s < NS; s++)
  for (const L of IMP[s]?.parts ?? []) {
   if (!L.ms[0].parent) continue;
   const kind = kindOf(s);
   for (const k of [1, 2]) {
    if (!kind && L.vox?.d) continue;
    const key = L.geo.id + '|' + kind + '|' + k;
    if (warmed.has(key)) continue;
    warmed.add(key);
    L.geo.boundingBox ?? L.geo.computeBoundingBox();
    kind || !k ? geoAt(L, k) : thin(L.geo, k === 1 ? 2 : 3);
    return; // one a call
   }
  }
}
function nearHide(s) {
 NEAR[s]?.ims.forEach(im => (im.visible = false));
 if (NEAR[s]?.cone) NEAR[s].cone.visible = false;
 const m = IMP[s]?.mat;
 if (m) (m.userData.U.cut.value = 0), (m.userData.U.win.value = 0); // no real meshes of this shape: the impostor stays all the way in
}
function nearUpdate(cp, ca, changed) {
 const off = !!globalThis.fs?.noMacroImp || globalThis.fs?.noNear;
 const fl = [globalThis.fs?.noNearMesh, globalThis.fs?.noNearCone, globalThis.fs?.noNearAO].join(); // console profiling switches
 if (!changed && !off && fl === nat.fl && Math.hypot(cp.x - nat.x, cp.z - nat.z) < NMOVE && Math.abs(ca - nat.a) < 0.08) return;
 nat.fl = fl;
 nat.x = cp.x;
 nat.z = cp.z;
 nat.a = ca;
 const R2 = NR[2] * NR[2],
  P = [], // per shape: its live window parts, or null
  C = []; // candidates [shape, instance, d2]
 for (let s = 0; s < NS; s++) {
  const e = IMP[s],
   parts = e?.parts?.filter(L => L.ms[0].parent);
  if (off || !parts?.length || !shapes[s] || !shapes[s].visible || !e.mean) {
   nearHide(s);
   continue;
  }
  P[s] = parts;
  const b = buf(s),
   end = sm.slots[s].end;
  for (let i = 0; i < end; i++) {
   if (!b[i * 4 + 3]) continue;
   const dx = b[i * 4] - cp.x,
    dz = b[i * 4 + 2] - cp.z,
    d2 = dx * dx + dz * dz;
   if (d2 > R2) continue;
   nsph.center.set(b[i * 4], b[i * 4 + 1] + 10, b[i * 4 + 2]);
   nsph.radius = 48;
   if (d2 > 900 && !fr.intersectsSphere(nsph)) continue;
   C.push([s, i, d2]);
  }
 }
 if (C.length > NMAX) C.sort((a, c) => a[2] - c[2]).length = NMAX; // the nearest NMAX trees of every shape together: the part meshes are ~100k triangles a tree
 const lists = P.map(() => [[], [], []]);
 C.forEach(([s, i, d2]) => lists[s][d2 < NR[0] * NR[0] ? 0 : d2 < NR[1] * NR[1] ? 1 : 2].push(i));
 aoOn();
 let aoN = 0;
 for (let s = 0; s < NS; s++) {
  const parts = P[s];
  if (!parts) continue;
  const e = IMP[s],
   b = buf(s),
   cr = CROP[kindOf(s)] + (kindOf(s) ? 0 : 0.1), // a little deeper than the bake: the grown spruce's bare trunk goes under the ground
   rb = parts.reduce((m, L) => Math.max(m, L.geo.boundingBox.max.x, -L.geo.boundingBox.min.x, L.geo.boundingBox.max.z, -L.geo.boundingBox.min.z), 0),
   ymax = parts.reduce((m, L) => Math.max(m, (L.geo.boundingBox ?? (L.geo.computeBoundingBox(), L.geo.boundingBox)).max.y), 0) || 1,
   n = (NEAR[s] ??= { ims: [], parts: null });
  if (n.parts?.length !== parts.length || n.parts.some((L, j) => L !== parts[j])) {
   n.ims.forEach(im => (im.removeFromParent(), im.dispose()));
   n.ims = [];
   n.parts = parts;
   n.cone?.removeFromParent();
   n.cone?.geometry.dispose();
   n.cone = null;
  }
  if (!kindOf(s) && !n.cone) {
   const bb = parts.reduce((m, L) => m.union(L.geo.boundingBox), new THREE.Box3()),
    c = (n.cone = new THREE.InstancedMesh(coneGeo(0.42 * Math.max(bb.max.x, -bb.min.x, bb.max.z, -bb.min.z), cr * ymax, 0.94 * ymax, s), coneMat, NMAX));
   c.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(NMAX * 3), 3);
   c.frustumCulled = false;
   c.userData.noTrace = true;
   c.name = 'macro-near-cone-' + s;
   ST.scene.add(c);
  }
  const AA = [],
   CC = [];
  lists[s].forEach((l, k) => {
   const nn = l.length,
    A = new Float32Array(nn * 16),
    CA = new Float32Array(nn * 16),
    AOA = new Float32Array(nn * 16),
    Cc = new Float32Array(nn * 3);
   for (let j = 0; j < nn; j++) {
    const i = l[j],
     w = b[i * 4 + 3],
     sc = (Math.floor(w / 512) / 600) * HT(s) / (ymax * (1 - cr));
    nq.setFromAxisAngle(nY, ((w % 512) / 512) * TAU);
    nv.set(b[i * 4], b[i * 4 + 1] - cr * ymax * sc, b[i * 4 + 2]);
    ns.setScalar(sc);
    nm.compose(nv, nq, ns).toArray(A, j * 16);
    const hh = x => (((Math.sin(w * x) * 43758.5453) % 1) + 1) % 1,
     wj = (hh(0.37) > 0.82 ? 0.62 : 0.82 + 0.34 * hh(1.13)) * sc,
     la = hh(2.71) * TAU;
    nq.multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(Math.cos(la), 0, Math.sin(la)), (hh(3.3) - 0.5) * 0.1));
    nm.compose(nv, nq, ns.set(wj, sc * (0.9 + 0.1 * hh(4.9)), wj)).toArray(CA, j * 16);
    if (!kindOf(s) && aoN < NMAX) {
     const d = 3.2 * rb * wj;
     nm.compose(nv.set(b[i * 4], b[i * 4 + 1] + 0.1, b[i * 4 + 2]), nq.identity(), ns.set(d, 1, d)).toArray(aoMesh.instanceMatrix.array, aoN++ * 16);
    }
    const t = 0.85 + 0.3 * ((((w * 0.6180339) % 1) + 1) % 1);
    nc.setRGB(t, t * (0.97 + 0.06 * ((w * 0.3819) % 1)), t).toArray(Cc, j * 3);
   }
   AA.push(CA);
   CC.push(Cc);
   parts.forEach((L, pj) => {
    if (!kindOf(s) && k && L.vox?.d) return; // conifer LOD 1 / 2: no bark part
    let im = n.ims[pj * 3 + k];
    if (!im) {
     im = new THREE.InstancedMesh(kindOf(s) || !k ? geoAt(L, k) : thin(L.geo, k === 1 ? 2 : 3), darkMat(L.mats?.[k] ?? L.mat, kindOf(s)), NMAX);
     im.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(NMAX * 3), 3);
     im.frustumCulled = false;
     im.receiveShadow = true;
     im.userData.noTrace = true;
     im.name = 'macro-near-' + s + '-' + pj + '-' + k;
     ST.scene.add(im);
     n.ims[pj * 3 + k] = im;
    }
    im.instanceMatrix.array.set(A);
    im.instanceColor.array.set(Cc);
    im.instanceMatrix.needsUpdate = im.instanceColor.needsUpdate = true;
    // first time: one far-away, tiny instance is drawn so the pipeline compiles now, not at the first near view
    const prime = !nn && !im.userData.primed;
    if (prime) {
     im.userData.primed = 1;
     im.instanceMatrix.array.set([1e-4, 0, 0, 0, 0, 1e-4, 0, 0, 0, 0, 1e-4, 0, 0, -1e5, 0, 1]);
    }
    im.count = prime ? 1 : nn;
    im.visible = (nn > 0 || prime) && !ST.tracing && !globalThis.fs?.noNearMesh;
   });
  });
  if (n.cone) {
   let o = 0;
   AA.forEach((A, k) => (n.cone.instanceMatrix.array.set(A, o * 16), n.cone.instanceColor.array.set(CC[k], o * 3), (o += A.length / 16)));
   n.cone.instanceMatrix.needsUpdate = n.cone.instanceColor.needsUpdate = true;
   const pc = !o && !n.cone.userData.primed;
   if (pc) (n.cone.userData.primed = 1, n.cone.instanceMatrix.array.set([1e-4, 0, 0, 0, 0, 1e-4, 0, 0, 0, 0, 1e-4, 0, 0, -1e5, 0, 1]), (n.cone.instanceMatrix.needsUpdate = true));
   n.cone.count = pc ? 1 : o;
   n.cone.visible = (o > 0 || pc) && !ST.tracing && !globalThis.fs?.noNearCone;
  }
  // the impostors dissolve out under the real trees only while this cap holds them all (past it the farthest keep their impostor: cut shrinks to the farthest real tree)
  e.mat.userData.U.win.value = 1;
  e.mat.userData.U.cut.value = C.length >= NMAX ? Math.max(0, Math.min(NR[2] - 25, Math.sqrt(C[NMAX - 1][2]) - 4)) : NR[2] - 25;
 }
 const pa = !aoN && !aoMesh.userData.primed;
 if (pa) (aoMesh.userData.primed = 1, aoMesh.instanceMatrix.array.set([1e-4, 0, 0, 0, 0, 1e-4, 0, 0, 0, 0, 1e-4, 0, 0, -1e5, 0, 1]));
 aoMesh.count = pa ? 1 : aoN;

 aoMesh.visible = (aoN > 0 || pa) && !ST.tracing && !globalThis.fs?.noNearAO;
 aoMesh.instanceMatrix.needsUpdate = true;
}
// ---- streaming
function reset() {
 ST.on = false;
 ST.gen++;
 ST.inflight.clear();
 ST.q = [];
 ST.qAt = -1e9;
 ST.done = [];
 for (const k of [...sm.act.keys()]) sm.drop(k);
 lru.clear();
 const S = macro.S;
 if (!S || !macro.world?.on) {
  /* world off: the workers (each holds a sampler over the grid) go; the next publish starts new ones */
  ST.workers.forEach(w => w.terminate());
  ST.workers = [];
  return;
 }
 if (!ST.workers.length) {
  /* first world publish: the workers start now, not at init */
  const n = Math.max(1, Math.min(3, (navigator.hardwareConcurrency || 4) - 2));
  ST.workers = [...Array(n)].map(() => {
   const w = new FW();
   w.onmessage = ({ data }) => (ST.done.push(data), (w.busy = false));
   return w;
  });
 }
 const m = { grid: plain(macro.grid), world: worldOf(), wx: macro.world.wx, wz: macro.world.wz, L0: S.alt(0, 0) - S.M(0, 0) };
 ST.workers.forEach(w => ((w.busy = false), w.postMessage(m)));
 ST.on = true;
}
const fr = new THREE.Frustum(),
 pm = new THREE.Matrix4(),
 dir = new THREE.Vector3();
export const macroForest = {
 ms: 0, // main-thread ms of the last update()
 imp: IMP, // shape s -> its taken bake { src, rt, mat, from: the window preset } (checks, console)
 init(scene, renderer) {
  ST.scene = scene;
  ST.R = renderer;
  onMacro(reset);
  reset();
 },
 /* noCull: no frustum culling (every pane draws the same instances, e.g. several views at once) */
 update(camera, noCull = false) {
  if (!ST.on || !macro.S) {
   this.flush();
   return false;
  }
  const t0 = performance.now(),
   cp = camera.position;
  let busy = ST.done.length > 0;
  // 1 results -> LRU
  while (ST.done.length && performance.now() - t0 < BUDGET_MS) {
   const r = ST.done.shift(),
    k = keyOf(r.ix, r.iz);
   if (ST.inflight.get(k) === r.gen) (ST.inflight.delete(k), lru.set(k, r, q => sm.act.has(q)));
  }
  // 2 requests: re-order when the camera moved 60 m, keep every worker busy
  camera.getWorldDirection(dir);
  if (Math.hypot(cp.x - ST.last.x, cp.z - ST.last.z) > 60 || ST.q.length === 0) {
   ST.last = { x: cp.x, z: cp.z };
   ST.q = order(cp.x, cp.z, dir.x, dir.z, { has: k => lru.has(k) || ST.inflight.has(k) });
  }
  for (const w of ST.workers) {
   if (w.busy || !ST.q.length) continue;
   const c = ST.q.shift();
   ST.inflight.set(keyOf(c.ix, c.iz), ST.gen);
   w.busy = true;
   w.postMessage({ ix: c.ix, iz: c.iz, gen: ST.gen });
  }
  // 4 culling plan -> slot diff -> GPU
  camera.updateMatrixWorld();
  fr.setFromProjectionMatrix(pm.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse), ST.R.coordinateSystem);
  const planes = noCull ? null : fr.planes.map(p => [p.normal.x, p.normal.y, p.normal.z, p.constant]);
  const sy = sm.sync(plan(lru.values(), cp, planes));
  busy ||= sy.written + sy.freed > 0 || sy.compacted;
  warmNear();
  nearUpdate(cp, Math.atan2(dir.x, dir.z), sy.written + sy.freed > 0 || sy.compacted);
  busy ||= dirty.size > 0;
  busy ||= takeBakes();
  this.flush();
  this.ms = performance.now() - t0;
  return busy || ST.inflight.size > 0 || ST.q.length > 0;
 },
 flush() {
  if (!ST.scene) return;
  for (const s of dirty) {
   const h = shapes[s] ?? makeMesh(s);
   h.geometry.attributes.inst.needsUpdate = true;
   h.geometry.instanceCount = sm.slots[s].end;
   h.visible = !ST.tracing && sm.slots[s].end > 0;
  }
  dirty.clear();
 },
 /* the path tracer walks the scene: impostors stay out of its BVH (hidden while it builds) */
 trace(on) {
  ST.tracing = on;
  shapes.forEach((h, s) => (h.visible = !on && sm.slots[s].end > 0));
  aoMesh.visible = !on && aoMesh.count > 0;
  NEAR.forEach(n => (n?.ims.forEach(im => (im.visible = !on && im.count > 0)), n?.cone && (n.cone.visible = !on && n.cone.count > 0)));
 }
};
