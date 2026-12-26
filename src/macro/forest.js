// Macro forest (plan 4b-4c): mid-tier impostors outside the window, streamed per 312 m chunk from workers, one instanced draw per tree shape, drawn as baked 16-view impostors
// of the window's own grown trees (view picked per instance in the vertex shader), shader silhouettes only for a kind the window has no tree of.
// Pure logic lives in forestCore.js (tested by tools/graph/macro-forest-check.mjs); this file is the three.js and worker side.
// Main-thread work per frame is capped at BUDGET_MS: result intake, then the culling plan (a diff against the active set).
import * as THREE from 'three/webgpu';
import { Fn, positionPrevious, positionGeometry, vertexColor, materialColor, normalWorld, attribute, uv, vec2, vec3, vec4, float, fract, sin, cos, mix, smoothstep, cameraPosition, cameraViewMatrix, positionLocal, positionWorld, atan, clamp, texture, uniform, normalMap, normalize, fwidth, log2, select, normalView, screenCoordinate, hash, frameId, instanceColor } from 'three/tsl';
import { potential, thresholdFor, thresholdAt, bakeSnow, snowCard, SHARE, CLUMP, SNOW_LIN, COVER_W, knots, potMips, meanTexels, FAR_TX } from './pineSnow.js';
import { LODK, lodGeo, noFoot, slimFoot, snowLOD } from '../gen/lod.js';
import FW from './forestWorker.js?worker&inline';
import { macro, onMacro } from './world.js';
import { treeSky, crownBounce } from './skybake.js';
import { S as AS } from '../state.js';
import { REAL } from '../gen/trees.js';
import { SP, SPECIES, FAR } from '../gen/forest.js';
import { plain } from './height.js';
import { Ht } from '../terrainField.js';
import { setCrowns, CMJ } from './canopy.js';
import { buildSpruce, spruceMats, sprayAtlas, snowAmt, SNOW, NV } from './spruce.js';
import LOD from './presets/lod.json' with { type: 'json' };
import FORMS from '../gen/treeForms.json' with { type: 'json' };
import { SHAPE_OPEN, SHAPE_YOUNG, SLEND, LEAN, TONE, TONEB } from './trees.js';
import { pickNear } from './nearPick.js';
import { needleNodes, needleRgb } from '../live/needleCut.js';
import { OFFSET } from './shadowTree.js';
import { footBegin, footAdd, footEnd } from './footTex.js';
import { footData, lineTSL, grainTSL, WIND as FWIND, SNOWC, RING } from './treeFoot.js';
import { casterOf, castersReady, castSun, keep as keepCasters, CAST_LAYER } from './shadowCast.js';
import { floorTrees } from './floor.js';
import { farStands, standsMat } from './farStands.js';
import { CardMaterial, ORDER } from './cardMat.js';
import { NS, keyOf, order, plan, LRU, Streamer, freezeWindowTrees as freeze } from './forestCore.js';

const CAP = 48000, // instances per shape buffer (16 B each)
 BUDGET_MS = 4;
/* ---- the forest inside the 900 m editable window: the streamed trees grow there as well, unless the scene holds the generated window layers (freezeWindowTrees). Each chunk is fitted
   on arrival and again when an object is placed, moved or removed: trees stand on the window's own ground, and none within an object's reach (w = 0: skipped everywhere) */
const WIN = LOD.window;
let fill = false, objSig = '', keepOut = [];
const scanObjs = () => {
 const a = [];
 let gen = false;
 ST.scene.traverse(o => {
  const k = o.userData?.kind, p = o.userData?.p;
  if (!k) return;
  if (p?.gen) gen = true;
  else if (k !== 'trees') a.push([Math.round(o.position.x), Math.round(o.position.z), Math.round(3 + Math.max(p?.radius ?? 0, p?.width ?? 0, p?.depth ?? 0, p?.length ?? 0, p?.size ?? 0) * (o.scale?.x ?? 1))]);
 });
 const sig = gen + a.join('|');
 if (sig === objSig) return;
 objSig = sig;
 keepOut = a;
 if (fill !== !gen) return (fill = !gen), reset();
 for (const r of lru.values()) if (r.o) fit(r), sm.act.has(keyOf(r.ix, r.iz)) && sm.drop(keyOf(r.ix, r.iz));
};
const fit = r => {
 const b = r.bb;
 if (!r.n || b[0] > WIN || b[3] < -WIN || b[2] > WIN || b[5] < -WIN) return r;
 r.o ??= r.data.slice();
 for (let i = 0; i < r.n; i++) {
  const x = r.o[i * 4], z = r.o[i * 4 + 2];
  if (Math.max(Math.abs(x), Math.abs(z)) >= WIN) continue;
  r.data[i * 4 + 1] = r.o[i * 4 + 1] + Ht(x, z) - macro.S.M(x, z);
  r.data[i * 4 + 3] = keepOut.some(([a, c, R]) => (x - a) ** 2 + (z - c) ** 2 < R * R) ? 0 : r.o[i * 4 + 3];
 }
 return r;
};
const worldOf = () => ({ ...macro.world, fill, windDir: ((AS.wind?.dir ?? 0) * Math.PI) / 180 });
// the GUI's "Generate world": objs in, objs out (unedited frozen layers replaced, everything else kept). The app applies the list.
export const freezeWindowTrees = (objs = [], cap = 6000) => freeze(worldOf(), macro.S, objs, cap);

const bufs = [], /* shape s's instance buffer, 768 KB, made on first use: the 17 of them (13 MB) were allocated at boot, also when the 10 km world is never turned on */
 buf = s => (bufs[s] ??= new Float32Array(CAP * 4)),
 shapes = [], // shape s's mesh, made when its first instances arrive
 dirty = new Set(),
 lru = new LRU(512),
 ST = { gen: 0, scene: null, R: null, workers: [], inflight: new Map(), q: [], qAt: -1e9, done: [], ms: 0, n: 0, last: { x: 1e9, z: 1e9 }, snags: 0 };
floorTrees((ix, iz) => lru.get(keyOf(ix, iz)), (ix, iz) => lru.has(keyOf(ix, iz))); /* the litter on the snow reads the trees from this cache (floor.js) */
const sm = new Streamer(CAP, {
 write: (s, o, a) => (buf(s).set(a, o * 4), dirty.add(s)),
 clear: (s, o, n) => (buf(s).fill(0, o * 4, (o + n) * 4), dirty.add(s))
});

// ---- far trees: one camera-facing quad per instance, the silhouette is drawn in the fragment shader (no bakes, no grown shapes).
// shape s = species * 3 + 0..2, 15 / 16 snags. Quad height = scale x the species' real height, width 0.6 x height.
export const HCAP = s => (kindOf(s) ? 22 : 35); // realistic tallest tree per kind, m
/* the lean of a tree (trees.js LEAN, the window layers' pts[5]): its crown tilts a few degrees from the foot, towards (-sin yaw, cos yaw) */
const tiltQ = new THREE.Quaternion(),
 tiltA = new THREE.Vector3(),
 leanQ = (q, w) => q.premultiply(tiltQ.setFromAxisAngle(tiltA.set(Math.cos(((w % 512) / 512) * Math.PI * 2), 0, Math.sin(((w % 512) / 512) * Math.PI * 2)), LEAN(w % 512)));
/* the species of shape s: 0-14 three each, the snags 15-16 stand for the shape's own pick, 17 and 18 (the spruce's open grown and young forms) are the spruce */
const spOf = s => (s < 15 ? (s / 3) | 0 : s > 16 ? 0 : s - 15);
export const HT = s => (s === SHAPE_YOUNG ? FORMS.young.height : REAL[SP[SPECIES[spOf(s)]].preset] ?? 12);
const nz = x => fract(sin(x.mul(12.9898)).mul(43758.5453));
/* stochastic coverage noise, as Live's cards (live/pipe.js LQN): a white per-pixel hash stepped by the golden ratio each frame, so TRAA and the quick
   render's frame average resolve hashed coverage into smooth partial cover (a fixed pattern stayed a visible stipple). And the trees' fade-out over the far
   canopy's fade-in (lod.json fade, chunks.js), per pixel: the trees dissolve into a canopy of their own tone instead of thinning to a strip of whole dots */
const ign = () => fract(hash(screenCoordinate.x.add(screenCoordinate.y.mul(4099))).add(float(frameId.mod(4096)).mul(0.6180339887))),
 farOut = () => smoothstep(LOD.fade[0], LOD.fade[1], positionWorld.xz.sub(cameraPosition.xz).length()).oneMinus();
// per-kind tone and coverage of the baked impostors (overcast winter: conifers read near black-green against snow, bare crowns a grey-brown twig mass, not pale haze)
const GAIN = [0.9, 0.8, 0.8, 0.8],
 COVK = [1, 2.4, 2, 1],
 CROP = [0, 0.3, 0.3, 0]; // the lower share of a bake dropped (the window trees' bare trunk): the crown then reaches the ground, no stilts
// the dithered fade-in (150-300 m) hands over to the window's real trees, so it only applies while the camera is in the window; outside it nothing replaces the impostors
const LIMBR = uniform(0); // bare broadleaf: the painted bough cards give way to the real limb mesh inside this distance (0: no limb mesh, cards all the way in)
const nearFade = () => float(1).sub(smoothstep(0, 150, cameraPosition.x.abs().max(cameraPosition.z.abs()).sub(LOD.window))),
 FIG = FAR.color; // spruce, broadleaf, birch, snag (dark, as the window trees): gen/forestSpecies.json `far`
/* a card is put in place by its positionNode, which three's velocity does not know: it took the bare quad at the world origin as last frame's position, so still trees had a huge false
   speed and Live's motion blur smeared every far tree into a tall streak. Last frame's position is set to this one's; the camera's own motion still counts */
const placed = p =>
 Fn(() => {
  const q = p.toVar();
  positionPrevious.assign(q);
  return q;
 })();
/* level direction from the surface to the camera (world) */
const toCam = () => cameraPosition.sub(positionWorld).mul(vec3(1, 0, 1)).normalize();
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
  clump = float(1),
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
  m = ax.lessThan(float(0.02).mul(float(1).sub(v.mul(0.5)))).and(v.lessThan(float(0.8).add(r.mul(0.15)))).and(cameraPosition.y.sub(positionWorld.y).div(dist).lessThan(0.6)); // a snag seen from above is a bar: gone
 } else {
  const R = (kind === 1 ? vec2(0.46, 0.3) : vec2(0.28, 0.33)).mul(fract(hash(r2.mul(917.3).add(r.mul(31.7)))).mul(0.45).add(0.6)),
   e = vec2(x, v.sub(kind === 1 ? 0.68 : 0.66)).div(R),
   edge = e.length().mul(rag.mul(0.25).add(1)),
   tk = ax.lessThan(float(0.016).mul(float(1).sub(v))).and(v.lessThan(0.5)).and(cameraPosition.y.sub(positionWorld.y).div(dist).lessThan(0.6)); // no trunk stick from above
  inner = smoothstep(1, 0.8, edge);
  tr = tk.select(1, 0);
  /* leafless crown: dithered twig mass, sparser toward the rim, sky shows through */
  const   fine = fract(hash(screenCoordinate.x.add(screenCoordinate.y.mul(4099)))); // per-pixel twig dither (a cell grid read as blocks up close)
  const cp = vec2(x.add(v.mul(0.37)), v.sub(x.mul(0.41))).add(r2.mul(9)), // skewed, per-tree offset: no visible grid
   h1 = fract(hash(cp.x.mul(7).floor().add(cp.y.mul(7).floor().mul(131.7)))),
   h2 = fract(hash(cp.x.mul(17).floor().add(cp.y.mul(17).floor().mul(77.3)).add(5.5)));
  clump = h1.mul(0.6).add(h2.mul(0.4)); // twig clumps with dark gaps between them
  /* branches, not per-pixel dust: radial boughs that fork (two angular scales, swirled by the radius), at least ~1.6 px wide at any distance (fwidth), thicker toward the centre */
  const pw = fwidth(x).max(0.006), // never a hairline: up close the limbs stay a few cm thick, not aliased rings
   eo = vec2(x, v.sub(0.45)).div(R), // boughs fan out from the top of the trunk, not from the crown's middle
   rr = eo.length(),
   ang = atan(eo.y, eo.x).div(Math.PI * 2).add(sin(rr.mul(6).add(r2.mul(9))).mul(0.05).add(sin(eo.x.mul(9).add(eo.y.mul(5))).mul(0.025))), // warped: boughs bend
   bough = (K, sw, o) => fract(ang.mul(K).add(rr.mul(sw)).add(o).add(r2.mul(7))).sub(0.5).abs().mul(2 * Math.PI / K).mul(rr.max(0.08)).mul(R.x), // distance to the bough, in x units
   main = bough(5, 0.5, 0).lessThan(pw.mul(float(1.3).add(float(1).sub(rr).mul(2.2)))),
   fork = bough(13, 1.1, 0.31).lessThan(pw.mul(float(0.9).add(float(1).sub(rr).mul(0.8)))).and(rr.greaterThan(0.4)),
   twig = bough(31, 2.3, 0.57).lessThan(pw.mul(0.9)).and(rr.greaterThan(0.8)).and(fwidth(x).greaterThan(0.004)).and(clump.greaterThan(0.55)),
   tw = main.or(fork).or(twig);
  m = edge.lessThan(1).and(tw).and(fine.greaterThan(edge.mul(0.12))).or(tk);
 }
 m = m.and(kind === 0 ? smoothstep(6, 22, dist).greaterThan(ign()) : smoothstep(18, 45, dist).mul(smoothstep(LIMBR.sub(30), LIMBR, dist)).greaterThan(ign())).and(mix(float(1), smoothstep(60, 120, dist), nearFade()).greaterThan(ign())).and(farOut().greaterThan(ign())); // dithered fade-in 150-300 m, fade-out 2.2-2.6 km
 const base = vec3(...FIG[kind]).mul(r.mul(0.4).add(0.8)).mul(vec3(r2.mul(0.2).add(0.9), 1, float(1.1).sub(r2.mul(0.2)))),
  c0 = tr.greaterThan(0.5).select(vec3(...FAR.trunk[kind]).mul(1.1), base), // dark bark: the pale trunk read as grey poles and slabs
  side = r2.greaterThan(0.5).select(1, -1),
  lit = smoothstep(-0.4, 0.4, x.mul(side)).mul(0.3).add(0.7), // fixed left-right gradient, side keyed per instance
  vert = smoothstep(0, 0.7, v).mul(0.4).add(0.6),
  c = c0.mul(lit).mul(vert).mul(inner.mul(0.5).add(0.5)), // darkest at the rim
  mat = new THREE.MeshStandardNodeMaterial({ roughness: 0.9, metalness: 0, side: THREE.DoubleSide });
 const tsk = treeSky(attribute('inst', 'vec4'), v); // the sky view at the tree's base
 mat.colorNode = mix(kind === 1 || kind === 2 ? mix(c, vec3(0.085, 0.08, 0.075).mul(clump.mul(1.2).add(0.5)), tr.greaterThan(0.5).select(0, 0.88)) : c, vec3(0.8, 0.84, 0.9), snow).mul(tsk); // bare crowns: dark twiggy brown-grey
 mat.emissiveNode = tr.greaterThan(0.5).select(vec3(0.07, 0.06, 0.05).mul(tsk), vec3(0, 0, 0)); // trunks never go black in shadow
 mat.opacityNode = m.select(1, 0);
 mat.alphaTest = 0.5; /* three r187 node materials ignore alphaHash */
 mat.normalNode = cameraViewMatrix.mul(vec4(toCam().mul(0.8).add(vec3(0, 0.55, 0)), 0)).xyz.normalize(); /* the side you see, tipped up to the sky: straight up lit the shadow side in full, so a wood seen against the sun turned pale brown */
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
// the macro forest's own spruces (spruce.js): NV variants, each with its LOD 0-2 foliage meshes and the trunk + limbs; near meshes and impostor bakes both come from them
const SPR = { v: null };
sprayAtlas().then(map => {
 if (!map) return;
 const M = spruceMats(map);
 SPR.v = Array.from({ length: NV }, (_, i) => {
  const G = [0, 1, 2].map(l => buildSpruce(i + 1, l)),
   fol = { geo: G[0].fol, G: G.map(g => g.fol), mat: M.fol, ms: [{ parent: true }], own: true, vox: {} },
   bark = { geo: G[0].bark, G: G.map(g => g.bark), mat: M.bark, ms: [{ parent: true }], own: true, vox: { d: 1 } };
  return { get: fol, P: 'Spruce', cards: 1, h: 16, parts: [fol, bark], snag: false, adult: true };
 });
});
/* the forest grows what the scene grows: a scene with pines only gets a pure pine forest (every shape a conifer), one with broadleaves too gets its mixed kinds */
let mixed = false;
/* the grown needles are toned for fog and dusk (albedo ~0.02): in open daylight a crown read as a black cut-out. Lifted to a real conifer's ~0.05, in the near meshes, the cutouts and Render mode alike */
export const LIFT = new THREE.Color(5, 5, 4.9);
/* winter bark: grey-brown. The grown pine's has bright orange plates, toned for the small scenes' dusk */
export const PINE_BARK = new THREE.Color(0.6, 0.6, 0.6);
/* ---- snow on the grown pines (pineSnow.js): the rule lives in the card texture's snow potential; the near mesh reads the potential in its material with a threshold per tree, the cutout bake and Render mode
   (forestPT.js) use the card texture with the snow baked in at the middle threshold, so all three show the same amount */
const SNOWD = new WeakMap(), SNOWB = new WeakMap(), SNOWF = new WeakMap(), SNOWN = new WeakMap();
/* a texture like `map` over other pixels, in the map's own form: the grown pines' needles are raw data (gen/trees.js), a canvas would refuse them */
const likeMap = (map, px, w, h, cs) => {
 let t;
 if (map.image.data) t = new THREE.DataTexture(px, w, h);
 else {
  const c = Object.assign(document.createElement('canvas'), { width: w, height: h });
  c.getContext('2d').putImageData(new ImageData(new Uint8ClampedArray(px.buffer), w, h), 0, 0);
  t = new THREE.CanvasTexture(c);
 }
 for (const k of ['flipY', 'wrapS', 'wrapT', 'minFilter', 'magFilter', 'generateMipmaps', 'anisotropy']) t[k] = map[k];
 t.colorSpace = cs;
 t.needsUpdate = true;
 return t;
};
const snowData = map => {
 if (!map?.image || !(map.image.width > 1) || map.image.complete === false) return null;
 let e = SNOWD.get(map);
 if (e) return e;
 const im = map.image, w = im.width, h = im.height;
 let d = im.data;
 if (!d) {
  const g = Object.assign(document.createElement('canvas'), { width: w, height: h }).getContext('2d', { willReadFrequently: true });
  g.drawImage(im, 0, 0);
  d = g.getImageData(0, 0, w, h).data;
 }
 const pot = potential(d, w, h), hi = thresholdFor(pot, SHARE[0]), lo = thresholdFor(pot, SHARE[1]), T = knots(hi, lo), mips = potMips(pot.P, pot.al, w, h, T);
 e = { d, w, h, pot, hi, lo, T, potTex: likeMap(map, mips[0].data, w, h, THREE.NoColorSpace) };
 if (im.data) Object.assign(e.potTex, { mipmaps: mips, generateMipmaps: false, minFilter: THREE.LinearMipmapLinearFilter, needsUpdate: true }); /* the potential gets its own mips (mean cover at four thresholds): without them a minified card read one texel per pixel, a white speck every 3 to 6 px */
 SNOWD.set(map, e);
 return e;
};
/* the card texture with snow baked in at the middle threshold (Render mode), the snow as white and its brightness in the card colour (pineSnow.js snowCard) */
const meanTint = g => {
 const a = g?.attributes.color, t = [0, 0, 0];
 if (!a) return [1, 1, 1];
 for (let i = 0; i < a.count; i++) (t[0] += a.getX(i)), (t[1] += a.getY(i)), (t[2] += a.getZ(i));
 const l = 0.2126 * t[0] + 0.7152 * t[1] + 0.0722 * t[2] || 1;
 return t.map(v => Math.max(0.05, v / l));
};
export const snowBaked = (m, geo, far) => {
 const e = snowData(m.map);
 if (!e) return null;
 const B = far ? SNOWF : SNOWB; /* far: the card for trees past forestPT.js FULL, its colour averaged (pineSnow.js meanTexels) */
 let r = B.get(m);
 if (r) return r;
 const g = m.vertexColors ? meanTint(geo) : [1, 1, 1], /* a plain texture has no vertex colour to divide by: the crown's mean green instead */
  k = snowCard(m.color.toArray(), [LIFT.r * g[0], LIFT.g * g[1], LIFT.b * g[2]]),
  o = bakeSnow(e.d, e.pot, thresholdAt(e.hi, e.lo, 0.5), SNOW_LIN, k.mul);
 r = { map: likeMap(m.map, new Uint8Array((far ? meanTexels(o, e.w, e.h, FAR_TX) : o).buffer), e.w, e.h, m.map.colorSpace), color: new THREE.Color(...k.color) };
 B.set(m, r);
 return r;
};
/* Render mode: a clone of the pine card material over the baked texture */
export const snowCardPT = (m, geo, far) => {
 const t = snowBaked(m, geo, far), B = far ? SNOWF : SNOWB;
 if (!t) return m;
 let c = B.get(m.userData);
 if (!c) (c = Object.assign(m.clone(), { ...t, alphaTest: 0, transparent: true, transmission: 0.2, ior: 1, thickness: 0 })), B.set(m.userData, c); /* soft edges and a little light through, as main.js cardMats gives the scene's own cards */
 return c;
};
/* cover of a card texel at threshold thr, moved a little by clumps in the tree's own metres (CLUMP): more snow on some boughs, no bough all white; near mesh
   and cutout bake read the same clumps, so they stay on their boughs at the switch */
const coverAt = (e, thr) => {
 const p = positionGeometry, clump = sin(p.x.mul(2.3).add(p.y.mul(1.1))).add(sin(p.y.mul(3.1).sub(p.z.mul(1.7)))).add(sin(p.z.mul(2.7).add(p.x.mul(1.3)).add(2))).div(3),
  t = thr.sub(clump.mul(CLUMP));
 /* a minified card reads the mean cover over its pixel's texels (pineSnow.js potMips): four thresholds in the channels as sqrt, this tree's between its two nearest. Mip 0 is the cover of the texel, as it was */
 const q = texture(e.potTex, uv()), T = e.T, u = t.sub(T[0]).div(T[3] - T[0]).mul(3).clamp(0, 3), w = i => float(1).sub(u.sub(i).abs()).max(0);
 const c = q.x.mul(w(0)).add(q.y.mul(w(1))).add(q.z.mul(w(2))).add(q.w.mul(w(3)));
 return c.mul(c);
};
/* the cards' vertex colours carry the needles' green and the crown's shade: snow keeps the shade, the green is divided out (it came out teal) */
const greyOf = m => {
 if (!m.vertexColors) return vec3(1);
 const c = vertexColor().rgb.max(0.02);
 return vec3(c.dot(vec3(0.2126, 0.7152, 0.0722))).div(c);
};
const HV = uniform(new THREE.Vector2(0, 1)).onObjectUpdate(({ object }, self) => { const h = object.userData.hv; h ? self.value.set(h[0], h[1]) : self.value.set(0, 1); }); /* the crown height of the template being drawn (updateNear writes im.userData.hv: per mesh, as shapes share a template's geometries and the LOD geometries are other objects) */
/* the near mesh: the same cover function in TSL with a threshold per tree, read from the instance colour (forest.js writes LIFT.r x (1 + 0.04 (k - 0.5)), k from the tree's w; the wobble is divided out here) */
export const snowNear = m => {
 let n = SNOWN.get(m);
 if (n !== undefined) return n ?? m;
 const e = snowData(m.map);
 if (!e) return m; // texture not ready yet: ask again next time
 try {
  n = new THREE.MeshPhysicalNodeMaterial();
  n.setValues({ color: m.color.clone(), map: m.map, normalMap: m.normalMap, normalScale: m.normalScale?.clone(), alphaTest: m.alphaTest, side: m.side, roughness: m.roughness, metalness: m.metalness, vertexColors: m.vertexColors, sheen: m.sheen, sheenRoughness: m.sheenRoughness, sheenColor: m.sheenColor?.clone(), transparent: m.transparent, alphaHash: m.alphaHash });
  n.userData = { ...m.userData };
  Object.assign(n, needleNodes(m)); /* the cut and the cover: the same as the scene's own pines */
  const base = needleRgb(m),
   f = instanceColor.x.div(LIFT.r),
   k = f.sub(1).div(0.04).add(0.5).clamp(0, 1),
   thr = mix(float(e.hi), float(e.lo), k),
   cov = coverAt(e, thr),
   snow = vec3(SNOW_LIN[0] / LIFT.r, SNOW_LIN[1] / LIFT.g, SNOW_LIN[2] / LIFT.b).mul(greyOf(m));
  n.colorNode = vec4(mix(base, snow, cov).mul(vec3(instanceColor.y.div(LIFT.g).div(f), 1, 1)), 1); /* red takes the tree's tone as green and blue do (the instance colour multiplies them): lightness varies, the hue does not shift to green */
  n.emissiveNode = crownBounce(mix(base, snow, cov).mul(instanceColor.y), positionGeometry.y.mul(HV.x).add(HV.y).clamp(0, 1)); /* the crown's own albedo (the instance colour's green carries LIFT x the tree's tone) */
 } catch {
  n = null;
 }
 SNOWN.set(m, n);
 return n ?? m;
};
export const leafy = L => !L.own && !!(L.mat.alphaTest > 0 || L.mat.userData.at > 0);
const light = e => e.parts.reduce((a, L) => a + (L.geo.index?.count ?? L.geo.attributes.position.count), 0);
export const kindOf = s => (!mixed ? 0 : s > 16 ? 0 : s > 14 ? 3 : SP[SPECIES[(s / 3) | 0]].far);
// the window's tree shapes: one entry per impostor getter (shared by the shape's parts), adult crowns vs snags (no alpha-tested cards) vs juveniles (under 60 % of the layer's tallest)
function windowShapes() {
 const m = new Map();
 ST.scene.traverse(o => {
  const L = o.userData?.lod;
  if (!L?.vox) return;
  const P = L.par.userData.p?.preset;
  if (!P || L.par.userData.p.sk) return;
  let e = m.get(L.vox.get);
  if (!e) m.set(L.vox.get, (e = { get: L.vox.get, P, par: L.par, cards: 0, h: 0, parts: [], form: L.vox.form ?? 0, v: L.vox.v }));
  e.parts.push(L);
  if (L.mat.alphaTest > 0 || L.mat.userData?.at) e.cards++;
  if (L.vox.d) e.h = (L.geo.boundingBox ?? (L.geo.computeBoundingBox(), L.geo.boundingBox)).max.y;
 });
 const top = new Map();
 for (const e of m.values()) top.set(e.par, Math.max(top.get(e.par) ?? 0, e.h));
 return [...m.values()].map(e => ({ ...e, snag: !e.cards, adult: e.cards > 0 && e.h >= 0.6 * top.get(e.par) })).sort((a, b) => (REAL[b.P] ?? 12) - (REAL[a.P] ?? 12) || b.h - a.h);
}
/* for Render mode (forestPT.js): the scene's grown pines, and every loaded forest chunk */
/* a grown tree's snow without the flat ring round its foot: made for level ground, on a slope it stood out of the snow as a jagged sheet */
const BARE = new WeakMap();
const bare = L => {
 if (leafy(L) || L.own) return L;
 let b = BARE.get(L);
 if (b) return b;
 if (L.vox?.d) return BARE.set(L, (b = { ...L, geo: slimFoot(L.geo), G: [slimFoot(L.geo)], lod: (_, k, t) => slimFoot((L.lod ?? lodGeo)(L.geo, k, t)) })), b;
 const g = noFoot(L.geo);
 BARE.set(L, (b = { ...L, geo: g, G: [g], lod: null }));
 return b;
};
/* the stand shapes of a generated window (layers of freezeWindowTrees tag their variants: vox.v): variants 0-2, the three trees the window itself stands with (chunkTrees shape 0-2 = variant 0-2), one entry each */
const standSet = W => [0, 1, 2].map(v => W.find(e => e.v === v && !e.form && famOf(e.P) === 'Pine')).filter(Boolean);
export const grown = W => (ST.scene ? ((W ??= windowShapes()), standSet(W).length === 3 ? standSet(W).map(e => ({ ...e, adult: true, parts: e.parts.map(bare) })) : W.filter(e => e.adult && !e.form && e.v === undefined && famOf(e.P) === 'Pine').sort((a, b) => light(a) - light(b)).slice(0, 6).map(e => ({ ...e, parts: e.parts.map(bare) }))) : []);
/* the window's open grown (form 1) or young (form 2) pine: the lightest of them, with its parts as grown() has them. null while the scene has none (forms go as the stand shapes then) */
export const formShape = (f, W) => {
 const e = (W ?? (ST.scene ? windowShapes() : [])).filter(e => e.form === f && famOf(e.P) === 'Pine').sort((a, b) => light(a) - light(b))[0];
 return e ? { ...e, adult: true, parts: e.parts.map(bare) } : null;
};
export const chunksPT = () => (ST.on ? lru.values() : []);
/* the scene has a pine layer: its trees are (or will be) the forest's, so nothing stands in for them meanwhile. The cone silhouettes flashed up between the first baked trees after every load */
let pines = false;
function pick(s, W) {
 if (s >= SHAPE_OPEN) return formShape(s === SHAPE_OPEN ? FORMS.open.form : FORMS.young.form, W) ?? pick(s - SHAPE_OPEN, W);
 if (kindOf(s) === 0) {
  // the scene's own grown pines (whole tree, bark included) while it has any; the macro spruces of spruce.js only as the fallback. Each shape takes another of the six lightest (5 is coprime with 6), so neighbouring shapes do not repeat
  const P = grown(W);
  return P.length ? P[(s * 5) % P.length] : pines ? null : (SPR.v?.[s % NV] ?? null);
 }
 const k = kindOf(s),
  fam = k === 3 ? null : famOf(SP[SPECIES[spOf(s)]].preset),
  ok = e => (k === 3 ? e.snag : k === 0 ? e.adult : e.adult || e.snag), // a leafless broadleaf has no cards (reads as a snag): its twig crown is the bake
  c = W.filter(e => ok(e) && famOf(e.P) === fam),
  f = c.length ? c : W.filter(e => ok(e) && (k === 3 || (famOf(e.P) === 'Pine') === (k === 0)));
 return f.length ? f[(k === 3 ? s - 15 : s % 3) % f.length] : null;
}
// the impostor material of shape s: textures and the bake's box are uniforms, so a re-bake swaps them without a recompile
const HG = 8, // hemi-octahedral impostors: HG x HG frames over the upper hemisphere (elevation 0-90 degrees, straight down included), after Ryan Brucks' octahedral impostor method
 PPM = 12, // texels per metre of a frame (the crown's own size, not a square round it); the whole albedo atlas is held to ATLAS texels, normals bake at half that. The old square 128 px frames (22 m wide round a 26 m pine: 6 px/m, 1 px = 17 cm) drew a crown as hard-edged balls
 ATLAS = 1.7e6,
 Y3 = new THREE.Vector3(0, 1, 0);
// the material of shape s over its hemi-oct atlases: per instance the view direction (in the tree's own frame) picks the 3 nearest frames and blends them on a camera-facing quad
function impMatFor(s) {
 const inst = attribute('inst', 'vec4'),
  w = inst.w,
  U = { tA: texture(new THREE.Texture()), tN: texture(new THREE.Texture()), spr: uniform(0), R: uniform(1), Rw: uniform(1), cw: uniform(128), ch: uniform(128), yc: uniform(0), hc: uniform(1), cut: uniform(0), win: uniform(1) },
  yaw = w.mod(512).div(512).mul(TAU),
  kd = kindOf(s),
  sc = w.div(512).floor().div(600).mul(HT(s)).min(HCAP(s)).div(U.hc), // the bake at the macro tree's own height: the same as its near mesh, so nothing grows or shrinks at the swap
  ctr = inst.xyz.add(vec3(0, U.yc.mul(sc), 0)),
  d = cameraPosition.sub(ctr),
  vw = d.normalize(),
  hd = vec2(vw.x, vw.z).length().max(1e-3),
  rw = vec3(vw.z, 0, vw.x.negate()).div(hd).normalize(), // billboard right (Y x v) and up (v x right) in the world
  uw = vw.cross(rw),
  ph = atan(vw.x, vw.z).sub(yaw), // view azimuth in the tree's own frame
  vl = vec3(sin(ph).mul(hd), vw.y.max(0), cos(ph).mul(hd)),
  n1 = vl.x.abs().add(vl.y).add(vl.z.abs()),
  g = vec2(vl.x.add(vl.z), vl.x.sub(vl.z)).div(n1).mul(0.5).add(0.5).mul(HG - 1),
  i0 = g.x.floor().min(HG - 2),
  j0 = g.y.floor().min(HG - 2),
  fx = g.x.sub(i0),
  fy = g.y.sub(j0),
  tri = fx.add(fy).lessThan(1),
  F0 = select(tri, vec2(i0, j0), vec2(i0.add(1), j0.add(1))),
  F1 = vec2(i0.add(1), j0),
  F2 = vec2(i0, j0.add(1)),
  w0 = select(tri, float(1).sub(fx).sub(fy), fx.add(fy).sub(1)),
  w1 = select(tri, fx, float(1).sub(fy)),
  w2 = select(tri, fy, float(1).sub(fx)),
  q = uv(),
  fuv = F => vec2(F.x.add(q.x), F.y.add(float(1).sub(q.y))).div(HG),
  ml = log2(fwidth(q.x).mul(U.cw).max(fwidth(q.y).mul(U.ch)).max(1)),
  lv = (kd === 0 ? ml.sub(0.5).max(0) : ml).min(3), // no coarser than 8 px of a frame, the cells keep apart
  sA = F => U.tA.sample(fuv(F)).level(lv),
  sN = F => U.tN.sample(fuv(F)).level(lv.sub(1).max(0)),
  A0 = sA(F0), A1 = sA(F1), A2 = sA(F2),
  A = A0.mul(w0).add(A1.mul(w1)).add(A2.mul(w2)),
  N0 = sN(F0), N1 = sN(F1), N2 = sN(F2),
  Nt = N0.mul(w0).add(N1.mul(w1)).add(N2.mul(w2)),
  nq = Nt.xyz.div(Nt.a.max(1e-3)).mul(2).sub(1),
  nW = rw.mul(nq.x).add(uw.mul(nq.y)).add(vw.mul(nq.z)),
  r = nz(w.mod(512)),
  r2 = nz(w.div(512).floor()),
  leanA = fract(w.mod(512).mul(0.5698402909).add(0.43)).sub(0.5).mul(0.1), // trees.js LEAN and TONE
  tone = fract(w.mod(512).mul(0.7548776662).add(0.17)).mul(0.1).add(0.95),
  slend = fract(w.mod(512).mul(0.6180339).add(0.31)).mul(0.24).add(0.88), // trees.js SLEND: the slenderness of this tree, as its window tree and near mesh have it
  dist = positionWorld.sub(cameraPosition).length(),
  /* coverage lift (thin needles and twigs bake as faint alpha, mips average it further) */
  cov0 = kd > 0 ? smoothstep(0.03, 0.3, A.a.mul(ml.mul(0.5).add(1.4))).mul(0.92) : kd === 0 ? A.a.mul(mix(mix(1.15, 1.5, smoothstep(100, 400, dist)), mix(1.05, 1.75, smoothstep(40, 260, dist)), U.spr)).min(1) : A.a.mul(ml.mul(0.35).add(1.3)).mul(COVK[kd]).min(1), // bare crowns: twig contrast, not haze
  /* spruce: drooping tiers. The bake is a column of round clumps; boughs sloping down away from the axis cut gaps in its edge, so it reads as a cone of skirts */
  ax = q.x.sub(0.5).abs().mul(2),
  tier = fract(q.y.mul(r.mul(7).add(14)).mul(sin(q.y.mul(5).add(r2.mul(6))).mul(0.12).add(1)).add(ax.mul(r2.mul(1.8).add(1.6))).add(r.mul(5)).add(nz(q.x.mul(14).floor().add(q.y.mul(9).floor().mul(31.7)).add(r2.mul(40))).mul(0.35))),
  tierAmt = smoothstep(0.9, 0.5, vw.y).mul(smoothstep(0.22, 0.55, ax)), // the V cut is for a side view: it fades out looking down, and never crosses the crown's middle
  cov = cov0, // spruce: the bake of the real tree already has its gaps
  tint = kd === 0 ? mix(tone, r.mul(0.3).add(0.85), U.spr).mul(vec3(1, 1, 1)) : r.mul(0.3).add(0.85).mul(vec3(r2.mul(0.08).add(0.96), 1, float(1.04).sub(r2.mul(0.08)))), // per-tree tint, like the window's instance colours
  mat = new CardMaterial();
 // spruce: the 128 px bake cell loses about 7 % of the crown's width at the twig tips (measured near 44.3 vs impostor 41 of 128), so the card is 7 % wider
 mat.positionNode = placed(ctr.add(rw.mul(positionLocal.x.mul(U.Rw).mul(2).mul(sc).mul(slend).mul(kd === 0 ? mix(float(1), float(1.07), U.spr) : 1))).add(uw.mul(positionLocal.y.sub(0.5).mul(U.R).mul(2).mul(sc))).add(vec3(sin(yaw).negate(), 0, cos(yaw)).mul(sin(leanA)).mul(positionLocal.y.sub(0.5).mul(U.R).mul(2).mul(sc).mul(uw.y).add(U.yc.mul(sc)).max(0))));
 const cb0 = A.rgb.div(A.a.max(1e-3)).mul(tint),
  lum0 = cb0.dot(vec3(0.3, 0.59, 0.11)),
  /* the spruce bake is pale (needle card x snow, mean lum 0.8) where the window's trees read dark green: its tone is kept as the shading only, over the window's green; snow only on the brightest texels */
  cb = kd === 0 ? cb0.mul(mix(float(1), r.mul(0.2).add(0.9), U.spr)) : cb0, // the scene's own pines (spr 0): their baked albedo as it is, snow included // the bake is the spruce's own albedo (AO included): the same colour as the near cards // dark desaturated green, a different depth per tree
  lum = kd === 0 ? lum0 : cb.dot(vec3(0.3, 0.59, 0.11)),
  sn = kd === 0 ? U.spr.mul(mix(snowAmt(nW.y, positionWorld), smoothstep(0.25, 0.85, tier.mul(0.55).add(nW.y.mul(0.6))).mul(r2.mul(0.3).add(0.45)), smoothstep(40, 260, dist))) : /* far: the averaged normal no longer reaches the threshold, so the snow lies on the upper side of each tier */ smoothstep(0.3, 0.6, lum).mul(0.7); // spruce snow lies on the upward side of the boughs (spruce.js: world normal x low-frequency noise)
 mat.colorNode = mix(cb, kd === 0 ? SNOW : vec3(lum.mul(1.1).add(0.1)), sn).mul(mix(mix(mix(float(1), float(0.95), U.spr), float(GAIN[kd]), smoothstep(200, 800, dist)), float(1), sn)).mul(treeSky(inst, uv().y));
 if (kd === 0) mat.emissiveNode = crownBounce(mat.colorNode, uv().y); /* the snow's bounce, as the near meshes have it */
 /* hashed alpha against the coverage: a leafless crown bakes as faint twig alpha that a plain alphaTest .5 cut to bare trunks (hashed it reads as the grey twig haze it is) */
 const fadeIn = mix(float(1), smoothstep(U.cut.mul(0.4).min(60), U.cut.min(120).max(1), dist), nearFade().mul(U.win)).greaterThan(ign());
 /* the ground hides the sunk foot (forestCore.js): the card lies in front of the snow when seen from above, so its buried part is cut here, under the trunk's near edge */
 const kk = w.div(512).floor().div(600), py = positionLocal.y.sub(0.5).mul(U.R).mul(2).mul(sc),
  cutY = uw.y.mul(kk.mul(0.8).sub(U.yc.mul(sc))).sub(vw.y.max(0).mul(kk)),
  above = py.greaterThan(cutY);
 /* the snow line on the lowest bark (treeFoot.js), as the near mesh has it: across the card instead of round the trunk, no wind or slope side (the view turns, the card has no ground plane) */
 if (kd === 0) {
  const ln = lineTSL(py.sub(cutY), q.x.mul(6.2832), float(0.4), float(0), float(0), fract(r2.mul(7.31)).mul(6.28), sin(q.x.mul(997)).mul(sin(py.mul(433))));
  mat.colorNode = mix(mat.colorNode, vec3(...SNOWC), ln.snow);
 }
 /* per tree, on the map: a card tilted at the camera has pixels nearer and farther than its tree, and drew half of itself over the real mesh */
 const dT = inst.xz.sub(cameraPosition.xz).length();
 mat.opacityNode = fadeIn.and(above).and(mix(float(2), smoothstep(8, 30, dist), U.win).greaterThan(ign())).and(dT.greaterThan(U.cut)).and(cov.mul(farOut()).greaterThan(kd === 0 ? ign() : /* a conifer: its baked alpha is the coverage (the mips keep it), hashed at every distance: a fixed cut of a lifted alpha made the crown hard-edged balls */ mix(float(0.3), ign(), smoothstep(300, 1000, dist)))).select(1, 0); // spruce: the bake alpha is the spray coverage (MSAA), so it is a probability at every distance (a fixed 0.3 cut kept only the solid trunk)
 mat.alphaTest = 0.5;
 mat.normalNode = cameraViewMatrix.mul(vec4(kd === 0 ? nW.add(toCam().mul(0.35)) : nW.mul(0.3).add(toCam().mul(0.7)).add(vec3(0, 0.25, 0)), 0)).xyz.normalize(); /* twigs average to a normal that says nothing: bare crowns take the side you see */
 mat.name = 'macroTreesImp';
 mat.userData.U = U;
 mat.userData.kd = kd;
 return mat;
}
// the hemi-oct bake of a window tree shape (its LOD 0 parts, the lower share cr cropped): HG x HG frames of one ortho camera, each a copy of the tree turned to face it.
// albedo 768 px square (sRGB), normals 384 (frame axes), 8 bit with mips: ~3.1 MB + 0.8 MB a shape source
const HB = new Map(), // window shape getter -> bake
 hbMats = (m, yCut, wood, snowy) => {
  const own = !!m.userData?.soft, soft = own || m.alphaTest > 0 || m.userData?.at > 0, // spruce foliage: the bake blends the spray coverage (a 6 px card would alpha-test to a few dots, and the crown bakes as a bare trunk)
   o = { side: THREE.DoubleSide, alphaTest: soft ? 0 : Math.max(m.alphaTest || 0, 0.01), vertexColors: m.vertexColors, transparent: soft, depthWrite: !soft },
   cut = positionLocal.y.greaterThan(yCut).select(1, 0),
   a = new THREE.MeshBasicNodeMaterial({ ...o, map: m.map, color: soft && !own ? m.color.clone().multiply(LIFT) : wood ? m.color.clone().multiply(PINE_BARK) : m.color }),
   n = new THREE.MeshBasicNodeMaterial(o),
   v = normalView.normalize();
  n.colorNode = vec4(select(v.z.lessThan(0), v.negate(), v).mul(0.5).add(0.5), 1);
  /* a grown pine's needles bake opaque where the near mesh draws them (its cut): blended at their raw alpha they let the snow and bark behind shine through, a grey speckle */
 const al = m.map ? texture(m.map).a : float(1), sol = soft && !own ? smoothstep(0.1, 0.32, al) : al;
  const sd = snowy && soft && !own ? snowData(m.map) : null;
  if (sd) a.colorNode = vec4(mix(materialColor.rgb, vec3(...SNOW_LIN).mul(greyOf(m)), coverAt(sd, float(thresholdAt(sd.hi, sd.lo, 0.5)))), 1);
 a.opacityNode = sol.mul(cut);
  n.opacityNode = sol.mul(cut);
  return [a, n];
 },
 hemiDir = (i, j) => {
  const ex = (i / (HG - 1)) * 2 - 1,
   ey = (j / (HG - 1)) * 2 - 1,
   x = (ex + ey) / 2,
   z = (ex - ey) / 2;
  return new THREE.Vector3(x, 1 - Math.abs(x) - Math.abs(z), z).normalize();
 };
/* a generator: one row of frames a step (2 x HG steps). All HG x HG copies of a grown tree in one render held the card at full load for over a second */
function* bakeHemi(R, e, cr) {
 const parts = e.parts.map(L => [L.geo, L.mat, !L.own && L.vox?.d]),
  snowyBake = famOf(e.P) === 'Pine' && !e.parts.some(L => L.own); // the grown pines of the 10 km map carry snow in the bake too
 if (!parts.every(([, m]) => !m.map || (m.map.image?.width > 1 && m.map.image.complete !== false))) return null;
 const bb = new THREE.Box3();
 parts.forEach(([g]) => bb.union((g.boundingBox ?? (g.computeBoundingBox(), g.boundingBox))));
 const y0 = bb.min.y,
  h = bb.max.y - y0,
  yc = y0 + h / 2,
  yCut = y0 + cr * h,
  rm = parts.reduce((m, [g]) => { const a = g.attributes.position.array; for (let i = 0; i < a.length; i += 3) m = Math.max(m, a[i] * a[i] + a[i + 2] * a[i + 2]); return m; }, 0) ** 0.5 * 1.08, /* the widest reach of the crown from the trunk, with a margin the mips do not bleed over */
  hw = rm, /* a frame is as wide as the crown and as tall as the tree turned up to the view (half a height, the radius): not a square round the whole tree */
  hh = Math.hypot(h / 2, rm) * 1.02,
  ppm = Math.min(PPM, Math.sqrt(ATLAS / (HG * HG * 4 * hw * hh))),
  cw = Math.max(8, Math.round(2 * hw * ppm)),
  ch = Math.max(8, Math.round(2 * hh * ppm)),
  rr = hh,
  W = HG * cw,
  Hp = HG * ch,
  cam = new THREE.OrthographicCamera(-HG * hw, HG * hw, HG * hh, -HG * hh, 0.01, 8 * rr + 10),
  cs = [THREE.SRGBColorSpace, THREE.NoColorSpace],
  mk = (c, o, sw, sh) => {
   const t = new THREE.RenderTarget(sw, sh, o);
   Object.assign(t.texture, { colorSpace: c, generateMipmaps: !o.samples, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter, anisotropy: 4 });
   return t;
  },
  rts = [mk(cs[0], { depthBuffer: false }, W, Hp), mk(cs[1], { depthBuffer: false }, W >> 1, Hp >> 1)],
  mats = [];
 cam.position.z = 4 * rr + 5;
 cam.updateMatrixWorld();
 /* the renderer's state is the frame's own again after every step */
 const draw = (tmp, sc, first) => {
  const prt = R.getRenderTarget(), pc = R.getClearColor(new THREE.Color()), pa = R.getClearAlpha(), pt = R.toneMapping, ac = R.autoClear;
  R.setClearColor(0, 0);
  R.toneMapping = THREE.NoToneMapping;
  R.autoClear = false;
  R.setRenderTarget(tmp);
  if (first) R.clear();
  R.render(sc, cam);
  R.setRenderTarget(prt);
  R.setClearColor(pc, pa);
  R.toneMapping = pt;
  R.autoClear = ac;
 };
 const M4 = new THREE.Matrix4(),
  rg = new THREE.Vector3(),
  up = new THREE.Vector3();
 for (const w of [0, 1]) {
  const bm = new Map(),
   scs = [],
   tmp = mk(cs[w], { samples: 4 }, w ? W >> 1 : W, w ? Hp >> 1 : Hp);
  for (let j = 0; j < HG; j++) {
   const sc = new THREE.Scene();
   scs.push(sc);
   for (let i = 0; i < HG; i++) {
    const d = hemiDir(i, j);
    rg.crossVectors(Y3, d);
    if (rg.lengthSq() < 1e-8) rg.set(1, 0, 0);
    rg.normalize();
    up.crossVectors(d, rg);
    const c = new THREE.Group(),
     inner = new THREE.Group();
    c.quaternion.setFromRotationMatrix(M4.makeBasis(rg, up, d).transpose());
    c.position.set((i + 0.5 - HG / 2) * 2 * hw, (HG / 2 - j - 0.5) * 2 * hh, 0);
    inner.position.set(0, -yc, 0);
    parts.forEach(([g, m, wood]) => {
     if (!bm.has(m)) (bm.set(m, hbMats(m, yCut, wood, snowyBake)), mats.push(...bm.get(m)));
     inner.add(new THREE.Mesh(g, bm.get(m)[w]));
    });
    c.add(inner);
    sc.add(c);
   }
   draw(tmp, sc, !j);
   if (j < HG - 1) yield;
  }
  R.initRenderTarget(rts[w]);
  R.copyTextureToTexture(tmp.texture, rts[w].texture); // level 0: the copy rebuilds the mips
  tmp.dispose();
  setTimeout(() => scs.forEach(sc => sc.traverse(o => o.isMesh && o.dispatchEvent({ type: 'dispose' }))), 2000);
  if (!w) yield;
 }
 setTimeout(() => mats.forEach(m => m.dispose()), 2000);
 return { rts, R: rr, Rw: hw, cw, ch, yc: yc - yCut, hc: h * (1 - cr), parts: e.parts };
}
// every 2 s while the world is on (200 ms while a bake is still to come): bake (within impostor.js's 20 ms / 150 ms budget) and take up the window's shapes; true while one is still waiting for its bake
let JOB = null; /* the bake under way { key, cr, it } */
function takeBakes() {
 const t = performance.now(),
  off = !!globalThis.fs?.noMacroImp;
 shapes.forEach((h, s) => h && IMP[s] && (h.material.name === 'macroTreesImp') === off && (off ? (h.material = silMat(s)) : (h.material.dispose(), (h.material = IMP[s].mat))));
 if (off !== wasOff) (wasOff = off), crowns();
 if (JOB && !off) {
  const { value: I, done } = JOB.it.next();
  if (!done) return true;
  if (I) (I.cr = JOB.cr), HB.set(JOB.key, I);
  JOB = null;
  scanAt = 0; /* take it up now */
 }
 if (off || t - scanAt < scanDt) return false;
 scanAt = t;
 scanObjs();
 const W = windowShapes();
 pines = false;
 ST.scene.traverse(o => (pines ||= famOf(o.userData?.p?.preset) === 'Pine'));
 mixed = W.some(e => famOf(e.P) !== 'Pine');
 let wait = false,
  baked = false;
 for (let s = 0; s < NS; s++) {
  const e = pick(s, W),
   cur = IMP[s];
  if (!e) continue;
  const cr = CROP[kindOf(s)],
   key = e.get;
  if (cur) cur.parts = e.parts;
  if (cur?.src === key && cur.cr === cr) continue;
  let I = HB.get(key);
  if (!I || I.cr !== cr) {
   if (baked) {
    wait = true; // one bake a pass (64 frames each)
    continue;
   }
   JOB = { key, cr, it: bakeHemi(ST.R, e, cr) };
   const n = JOB.it.next();
   if (n.done) JOB = null; /* its textures are not loaded yet */
   else baked = true;
   wait = true;
   continue;
  }
  const rt = I.rts,
   mat = cur?.mat.userData.kd === kindOf(s) ? cur.mat : impMatFor(s),
   U = mat.userData.U;
  U.tA.value = rt[0].texture;
  U.tN.value = rt[1].texture;
  U.R.value = I.R;
  U.Rw.value = I.Rw;
  U.cw.value = I.cw;
  U.ch.value = I.ch;
  U.yc.value = I.yc;
  U.hc.value = I.hc;
  U.spr.value = e.get.own ? 1 : 0;
  IMP[s] = { src: key, cr, rt, mat, from: e.P, parts: e.parts };
  meanOf(s, rt[0]);
  if (shapes[s] && shapes[s].material !== mat) (shapes[s].material.dispose(), (shapes[s].material = mat)); // the silhouette clone goes
 }
 shapes.forEach((h, s) => h && !IMP[s] && (h.material.visible = !pines));
 for (const [k, I] of HB) if (!IMP.some(o => o?.src === k && o.cr === I.cr)) (I.rts.forEach(o => o.dispose()), HB.delete(k));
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
  k = w.div(512).floor().div(600).mul(HT(s)).min(HCAP(s)), // height in m
  d = cameraPosition.sub(inst.xyz),
  right = vec3(d.z, 0, d.x.negate()).normalize(),
  hd = vec2(d.x, d.z).length().max(0.01),
  tilt = clamp(atan(d.y, hd).mul(0.5), 0, 0.6), // top leans away from a high camera, pivot at the base
  away = vec3(d.x.negate(), 0, d.z.negate()).div(hd),
  asp = nz(w.mod(512)).mul(0.4).add(0.8), // width / height ratio per instance
  y = positionLocal.y,
  lean = nz(w.div(512).floor()).sub(0.5).mul(0.16).mul(y), // the top leans up to 8 % of the height
  mat = mats[kindOf(s)].clone();
 mat.positionNode = placed(inst.xyz.add(right.mul(positionLocal.x.mul(asp).mul(0.6).add(lean).mul(k))).add(away.mul(y.mul(tilt.sin()).mul(k))).add(vec3(0, y.mul(tilt.cos()).mul(k), 0)));
 mat.name = 'macroTrees';
 mat.visible = !pines;
 return mat;
}
/* the bake a tree of a far group is drawn from (farStands.js): its own shape's, else another of its kind, else any conifer's */
const standTree = s => {
 const e = IMP[s] ?? IMP.find((o, i) => o && kindOf(i) === kindOf(s)) ?? IMP.find((o, i) => o && kindOf(i) === 0);
 return e ? { rt: e.rt, U: e.mat.userData.U, kd: e.mat.userData.kd } : null;
};
const matOf = s => (IMP[s] && !globalThis.fs?.noMacroImp ? IMP[s].mat : silMat(s)); // fs.noMacroImp (console): the old silhouettes, for before / after views
function makeMesh(s) {
 const mat = matOf(s),
  g = new THREE.InstancedBufferGeometry(),
  a = new THREE.InstancedBufferAttribute(buf(s), 4); /* not DynamicDrawUsage: three uploads such a buffer in every frame it is drawn, changed or not (19 of 768 KB = 14.6 MB a frame); flush() marks what changed */
 for (const n of ['position', 'uv', 'normal']) g.setAttribute(n, quad.attributes[n]);
 g.setIndex(quad.index);
 g.setAttribute('inst', a);
 g.instanceCount = 0;
 const m = new THREE.Mesh(g, mat);
 m.frustumCulled = false; // culling is per chunk, on the CPU
 m.userData.noTrace = true; // raster only: the path tracer never sees macro trees
 m.renderOrder = ORDER.trees;
 m.name = 'macro-trees-' + s;
 ST.scene.add(m);
 return (shapes[s] = m);
}

// ---- near band: real meshes of the window's own grown trees (their geometry and materials, simplified by the window's LOD levels) for the macro trees closer than NR[2],
// instanced per shape part (bark, twig cards, snow...) and LOD band; the impostors dissolve out under them (U.cut). Rebuilt when the camera moved NMOVE m or turned, or the instances changed.
const NR = [14, 45, 85], // band edges (m): LOD 0 full, 1 the 30 % mesh, 2 the 8 % mesh
 NMAX = 700, // real trees at most, all shapes together
 CMAX = 1400, // light shadow casters at most (3,000 triangles each): every tree of a dense stand whose shadow can be seen, those behind the camera too
 NMOVE = 8,
 NEAR = [], // shape s -> { ims: part x band InstancedMesh, cast: the InstancedMesh of its light shadow caster }
 nm = new THREE.Matrix4(),
 nq = new THREE.Quaternion(),
 nv = new THREE.Vector3(),
 ns = new THREE.Vector3(),
 nY = new THREE.Vector3(0, 1, 0),
 nat = { x: 1e9, z: 1e9, a: 9 },
 nc = new THREE.Color(),
 n3 = g => g.index?.count ?? g.attributes.position.count,
 /* a part whose own LOD keeps (nearly) everything, a pine's snow pads, is simplified here: it was half the triangles of a far tree */
 geoAt = (L, l) => {
  if (!l) return L.geo;
  const g = (L.G[l] ??= (L.lod ?? lodGeo)(L.geo, LODK[l], L.thin));
  return n3(g) > 6000 && n3(g) > 0.6 * n3(L.geo) ? snowLOD(L.geo, LODK[l]) : g;
 };
// bare-bark darkening for the broadleaf near meshes (stray branch sticks must not glow orange)
const NDARK = new Map(),
 /* twig cards past the first band: the texture's smaller mips average the alpha below the cut and the crown went to a see-through haze, so the cut drops with it. The needle atlas keeps its cover down the mips:
    its own cut (at 0.24 it covered 1.5 times too much, and the sprays read as holly leaves) */
 MID = new WeakMap(),
 midMat = m => {
  let c = MID.get(m);
  if (!c) (c = m.clone()), (c.alphaTest = m.map?.userData.needle ? 0.35 : 0.24), (c.transparent = false), (c.userData = { ...m.userData, at: undefined }), MID.set(m, c);
  return c;
 },
 darkMat = m => {
  if (!m?.color || m.alphaTest > 0) return m;
  let b = NDARK.get(m);
  if (!b) (b = m.clone()), b.color.setRGB(0.16, 0.135, 0.115), b.map = null, b.emissive?.setRGB(0, 0, 0), (b.emissiveMap = null), (b.vertexColors = false), (b.sheen = 0), NDARK.set(m, b);
  return b;
 };
// a broadleaf's lighter near LODs: the card set thinned to every n-th card pair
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
 };
/* the sun's shadow map is cached (main.js shadowTick): it is drawn again after every change of the trees that cast into it */
const sunOf = () => (ST.sun?.parent ? ST.sun : (ST.sun = ST.scene?.getObjectByProperty('isDirectionalLight', true) ?? null));
const shadowDirty = () => {
 const L = sunOf();
 if (L) L.userData.shF = true;
};
/* the near conifer bark: the snow line on its lowest 5 to 40 cm (treeFoot.js). Per instance 'ft' = (ground height in the tree's frame, ground slope x, z in it, scale), written by nearUpdate; a geometry of its own shares the template's buffers */
const FOOTM = new WeakMap(),
 footNear = m => {
  let n = FOOTM.get(m);
  if (n !== undefined) return n ?? m;
  try {
   n = m.clone();
   const ft = attribute('ft', 'vec4'), fg = attribute('fg', 'vec2'), lp = positionGeometry /* not positionLocal: the instance matrix is already in that one, so the line was measured from the map's origin and whole trunks went white */, gl = ft.x.add(ft.y.mul(lp.x)).add(ft.z.mul(lp.z)), h = lp.y.sub(gl).mul(ft.w), rad = lp.xz.div(lp.xz.length().max(1e-3)), sl = ft.yz.length(),
    seed = fract(sin(ft.x.mul(127.1).add(ft.y.mul(311.7)).add(ft.z.mul(74.7))).mul(43758.5453)).mul(6.2832),
    ln = lineTSL(h, atan(lp.z, lp.x), normalWorld.x.mul(Math.cos(FWIND)).add(normalWorld.z.mul(Math.sin(FWIND))), rad.dot(ft.yz.div(sl.max(1e-3))), sl, seed, grainTSL(lp)),
    base = materialColor,
    ic = instanceColor.max(0.05).mul(m.vertexColors ? vertexColor().rgb.max(0.05) : float(1)),
    fade = float(1).sub(smoothstep(RING.near, RING.far, positionWorld.sub(cameraPosition).length())),
    snow = vec3(...SNOWC).mul(mix(vec3(1, 1, 1), vec3(...RING.dark), float(1).sub(smoothstep(0.05, 0.6, h)).mul(fade))).div(ic), // in the contact shade like the ground beside it
    dark = float(1).sub(ln.damp.mul(float(1).sub(ln.snow)).mul(0.3)), // the damp band above the line
    bn = m.normalMap ? normalMap(texture(m.normalMap, uv()), vec2(m.normalScale?.x ?? 1, m.normalScale?.y ?? 1)) : normalView,
    gn = normalize(cameraViewMatrix.mul(vec4(fg.x.negate(), 1, fg.y.negate(), 0)).xyz); // the snow on the bark is lit as the ground beside it is
   n.colorNode = vec4(mix(base.rgb.mul(dark), snow, ln.snow), base.a);
   n.normalNode = normalize(mix(bn, gn, ln.snow));
   n.roughnessNode = mix(float(m.roughness ?? 0.9), float(0.85), ln.snow);
  } catch {
   n = null;
  }
  FOOTM.set(m, n);
  return n ?? m;
 },
 footGeo = g => {
  const t = new THREE.BufferGeometry();
  for (const a in g.attributes) t.setAttribute(a, g.attributes[a]);
  if (g.index) t.setIndex(g.index);
  t.boundingBox = g.boundingBox; t.boundingSphere = g.boundingSphere; t.userData = g.userData;
  t.setAttribute('ft', new THREE.InstancedBufferAttribute(new Float32Array(NMAX * 4), 4));
  t.setAttribute('fg', new THREE.InstancedBufferAttribute(new Float32Array(NMAX * 2), 2));
  return t;
 };
/* the drawn ground under (x, z): the snow top; inside the editable window the window's own ground (forestCore.js fits the trees to it the same way) */
const groundOf = () => {
 const S = macro.S, T = S.top ? (x, z) => S.top(x, z, 1.2) /* the fine ground the near chunks draw (their 5 m default smooths a bank away) */ : S.M; // fill: this file's own flag (macro.world has none: the trunks in the window took the uncut mountain as their ground and went white up to 2 m above the snow)
 return fill ? (x, z) => (Math.max(Math.abs(x), Math.abs(z)) < WIN ? Ht(x, z) : T(x, z)) : T;
};
const nearMeshes = n => (n?.cast ? [...n.ims, n.cast] : n?.ims ?? []);
const castFree = n => {
 if (!n?.cast) return;
 n.cast.removeFromParent();
 n.cast.dispose();
 n.cast = null;
};
function nearFree(s) {
 const n = NEAR[s];
 if (!n) return;
 if (nearMeshes(n).some(im => im.visible)) shadowDirty();
 n.ims.forEach(im => (im.removeFromParent(), im.dispose()));
 castFree(n);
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
    const key = L.geo.id + '|' + kind + '|' + k;
    if (warmed.has(key)) continue;
    warmed.add(key);
    L.geo.boundingBox ?? L.geo.computeBoundingBox();
    kind === 0 || !k ? geoAt(L, k) : thin(L.geo, k === 1 ? 2 : 3);
    return; // one a call
   }
  }
}
function nearHide(s) {
 if (nearMeshes(NEAR[s]).some(im => im.visible)) shadowDirty();
 nearMeshes(NEAR[s]).forEach(im => (im.visible = false));
 const m = IMP[s]?.mat;
 if (m) (m.userData.U.cut.value = 0), (m.userData.U.win.value = 0); // no real meshes of this shape: the impostor stays all the way in
}

// ---- bare broadleaf limbs: inside LIMR m the card's painted boughs give way to a cheap real mesh (trunk + 3 levels of tapered 4-sided limbs, 4 seeded variants, instanced)
const LIMR = 125,
 LIMN = 300,
 LV = [],
 LIMB = [];
export function limbGeo(seed) {
 const h = k => (((Math.sin((k + 1) * 12.9898 + seed * 78.233) * 43758.5453) % 1) + 1) % 1,
  P = [],
  I = [];
 let n = 0;
 const seg = (a, b, r0, r1) => {
  const d = new THREE.Vector3().subVectors(b, a).normalize(),
   u = new THREE.Vector3(0, 1, 0).cross(d);
  if (u.lengthSq() < 1e-4) u.set(1, 0, 0);
  u.normalize();
  const w = new THREE.Vector3().crossVectors(d, u),
   o = P.length / 3;
  for (let q = 0; q < 4; q++) {
   const t = (q / 4) * TAU,
    c = Math.cos(t),
    sn = Math.sin(t);
   for (const [pt, r] of [[a, r0], [b, r1]]) P.push(pt.x + (u.x * c + w.x * sn) * r, pt.y + (u.y * c + w.y * sn) * r, pt.z + (u.z * c + w.z * sn) * r);
  }
  for (let q = 0; q < 4; q++) {
   const i0 = o + q * 2,
    i1 = o + ((q + 1) % 4) * 2;
   I.push(i0, i1, i0 + 1, i1, i1 + 1, i0 + 1);
  }
 },
  grow = (a, d, len, r, lv) => {
   // a limb is 1-2 gently bent, drooping segments tapering from r to 0.3 r; forks leave from points along it, fine twigs at the tips
   const ns = lv < 3 ? 2 : 1,
    pts = [a.clone()],
    dir = d.clone();
   for (let g = 0; g < ns; g++) {
    dir.x += (h(n++) - 0.5) * 0.5;
    dir.z += (h(n++) - 0.5) * 0.5;
    dir.y += (lv > 1 ? -0.1 : 0.02) + (h(n++) - 0.5) * 0.2;
    dir.normalize();
    const e = pts[g].clone().addScaledVector(dir, len / ns);
    seg(pts[g], e, r * (1 - (0.7 * g) / ns), r * (1 - (0.7 * (g + 1)) / ns));
    pts.push(e);
   }
   if (lv > 3) return;
   const b = pts[ns],
    nk = lv === 0 ? 5 + Math.floor(h(n++) * 3) : 2 + Math.floor(h(n++) * 1.8);
   for (let i = 0; i < nk; i++) {
    const t = lv === 0 ? 0.55 + 0.45 * (i / nk) : 0.35 + 0.65 * ((i + h(n++) * 0.6) / nk),
     o = a.clone().lerp(b, t),
     az = (i / nk) * TAU + h(n++) * 1.2,
     el = lv === 0 ? 0.6 + h(n++) * 0.5 : 0.3 + h(n++) * 0.6,
     nd = new THREE.Vector3(Math.cos(az) * Math.cos(el), Math.sin(el) * 0.8 + 0.1, Math.sin(az) * Math.cos(el)).add(dir.clone().multiplyScalar(lv === 0 ? 0 : 1.1)).normalize();
    grow(o, nd, len * (lv === 0 ? 0.62 : 0.6) * (0.75 + 0.5 * h(n++)), r * (1 - 0.7 * t) * 0.62 + r * 0.04, lv + 1);
   }
  };
 // a leaning, slightly bent trunk (not a straight pole); forks start low and climb, a few limbs long and a few short
 const th = 0.38 + 0.2 * h(77),
  lean = new THREE.Vector3((h(80) - 0.5) * 0.2, 0, (h(81) - 0.5) * 0.2),
  tp = f => new THREE.Vector3(lean.x * f * f + Math.sin(f * 5 + h(82) * 6) * 0.016, th * f, lean.z * f * f + Math.cos(f * 4 + h(83) * 6) * 0.016);
 for (let i = 0; i < 6; i++) seg(i ? tp(i / 6) : new THREE.Vector3(0, -0.02, 0), tp((i + 1) / 6), [0.03, 0.017, 0.0125, 0.0105, 0.0085, 0.0065][i], [0.017, 0.0125, 0.0105, 0.0085, 0.0065, 0.0045][i]); // root flare, then a steady taper
 const nl = 6 + Math.floor(h(84) * 4);
 for (let i = 0; i < nl; i++) {
  const f = 0.32 + 0.68 * ((i + h(n++) * 0.8) / nl),
   az = i * 2.4 + h(n++) * 1.2,
   el = 0.3 + h(79) * 0.5 + h(n++) * 0.7,
   o = tp(Math.min(f, 1));
  grow(o, new THREE.Vector3(Math.cos(az) * Math.cos(el), Math.sin(el), Math.sin(az) * Math.cos(el)).normalize(), (0.12 + 0.3 * h(78) * (1.1 - f * 0.5)) + 0.12 * h(n++), 0.0045, 1);
 }
 const g = new THREE.BufferGeometry();
 g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
 g.setIndex(I);
 g.computeVertexNormals();
 return g;
}
const trunkGeo = (() => {
 const P = [],
  I = [];
 for (let q = 0; q < 5; q++) {
  const t = (q / 5) * TAU;
  P.push(Math.cos(t) * 0.008, -0.03, Math.sin(t) * 0.008, Math.cos(t) * 0.0025, 0.97, Math.sin(t) * 0.0025);
 }
 for (let q = 0; q < 5; q++) {
  const i0 = q * 2,
   i1 = ((q + 1) % 5) * 2;
  I.push(i0, i1, i0 + 1, i1, i1 + 1, i0 + 1);
 }
 const g = new THREE.BufferGeometry();
 g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
 g.setIndex(I);
 g.computeVertexNormals();
 return g;
})();
const limbMat = (() => {
 const m = new THREE.MeshStandardNodeMaterial({ roughness: 0.95, metalness: 0, side: THREE.DoubleSide });
 m.colorNode = mix(vec3(0.12, 0.108, 0.1), vec3(0.8, 0.84, 0.9), smoothstep(0.55, 0.9, normalWorld.y).mul(0.55));
 return m;
})();
function nearLimbs(cp, off) {
 const on = !off && !globalThis.fs?.noNearMesh;
 for (let s = 0; s < NS; s++) {
  if (kindOf(s) > 2) continue;
  const con = kindOf(s) === 0,
   L = (LIMB[s] ??= { ms: null });
  if (con && !IMP[s]?.parts?.[0]?.own) { // a grown pine has its own trunk and boughs
   L.ms?.forEach(m => (m.visible = false));
   continue;
  }
  if (on && !L.ms) {
   L.ms = (con ? [0] : [0, 1, 2, 3]).map(v => {
    const g = con ? trunkGeo : (LV[v] ??= limbGeo(v + 1)),
     m = new THREE.InstancedMesh(g, limbMat, LIMN);
    m.frustumCulled = false;
    m.userData.noTrace = true;
    m.name = 'macro-limbs-' + s + '-' + v;
    m.count = 0;
    ST.scene.add(m);
    return m;
   });
  }
  if (!L.ms) continue;
  const b = shapes[s] && buf(s),
   end = b ? sm.slots[s].end : 0,
   cnt = [0, 0, 0, 0],
   R = con ? 100 : LIMR;
  for (let i = 0; i < end && on; i++) {
   const w = b[i * 4 + 3];
   if (!w) continue;
   const dx = b[i * 4] - cp.x,
    dz = b[i * 4 + 2] - cp.z;
   if (dx * dx + dz * dz > R * R || (con && dx * dx + dz * dz < NR[0] * NR[0])) continue; // a spruce's own bark part draws inside the nearest band
   const v = con ? 0 : ((w * 7) | 0) & 3,
    m = L.ms[v];
   if (cnt[v] >= LIMN) continue;
   const H = Math.min((Math.floor(w / 512) / 600) * HT(s), HCAP(s)) * (kindOf(s) === 1 ? 1 : 0.95);
   leanQ(nq.setFromAxisAngle(nY, ((w % 512) / 512) * TAU), w);
   nm.compose(nv.set(b[i * 4], b[i * 4 + 1], b[i * 4 + 2]), nq, ns.set(H * SLEND(w % 512), H, H * SLEND(w % 512)));
   nm.toArray(m.instanceMatrix.array, cnt[v]++ * 16);
  }
  L.ms.forEach((m, v) => ((m.count = cnt[v]), (m.instanceMatrix.needsUpdate = true), (m.visible = cnt[v] > 0)));
 }
 LIMBR.value = on ? LIMR : 0;
}
/* the sun as nearPick.js takes it, null when it casts no shadow; and rounded, so the casters are picked again when it moved (a degree or so) */
const sunCast = () => {
 const L = sunOf(), d = L?.userData.dir, c = L?.target.position;
 return d && L.visible && L.castShadow ? { d: [d.x, d.y, d.z], c: [c.x, c.y, c.z], half: L.shadow.camera.right + NMOVE } : null; /* + NMOVE: the box goes on with the camera until the next pick */
};
const sunKey = () => {
 const s = sunCast();
 return s ? s.d.map(v => Math.round(v * 50)) : [0];
};
/* the light shadow casters of shape s: the trees of l on their caster's mesh, OFFSET m away from the sun (d), which moves nothing in their shadow on the ground */
function castUpdate(s, c, l, d, place) {
 const n = NEAR[s];
 if (n.cast && n.cast.geometry !== c.geo) castFree(n);
 if (!n.cast) {
  const im = (n.cast = new THREE.InstancedMesh(c.geo, c.mat, CMAX));
  im.layers.set(CAST_LAYER);
  im.frustumCulled = false;
  im.castShadow = true;
  im.receiveShadow = false;
  im.userData.noTrace = true;
  im.name = 'macro-near-cast-' + s;
  ST.scene.add(im);
 }
 sunOf()?.shadow.camera.layers.enable(CAST_LAYER);
 castSun(c, d);
 l.forEach((i, j) => {
  place(i);
  nm.elements[12] -= d[0] * OFFSET;
  nm.elements[13] -= d[1] * OFFSET;
  nm.elements[14] -= d[2] * OFFSET;
  nm.toArray(n.cast.instanceMatrix.array, j * 16);
 });
 n.cast.instanceMatrix.needsUpdate = true;
 n.cast.count = l.length;
 n.cast.visible = l.length > 0 && !ST.tracing && !globalThis.fs?.noNearMesh;
}
function nearUpdate(cp, ca, changed) {
 const off = !!globalThis.fs?.noMacroImp || globalThis.fs?.noNear;
 const fl = [globalThis.fs?.noNearMesh, globalThis.fs?.noNearCone, globalThis.fs?.noNearAO, ...IMP.map((e, s) => (e?.mean && shapes[s]?.visible ? e.parts.length : 0)), ...sunKey(), castersReady(), globalThis.fs?.noLightCast].join(); // console profiling switches, and which shapes are ready: a camera that stood still while the last bake came in kept the blurred cutouts right in front of it for good
 if (!changed && !off && fl === nat.fl && Math.hypot(cp.x - nat.x, cp.z - nat.z) < NMOVE && Math.abs(ca - nat.a) < 0.08) return;
 nat.fl = fl;
 nearLimbs(cp, off);
 nat.x = cp.x;
 nat.z = cp.z;
 nat.a = ca;
 const P = [], // per shape: its live window parts, or null
  Q = [], // the shapes to pick from
  LC = [], // per shape: its light shadow caster, or null: the real meshes cast
  used = new Set(); // the templates in use
 for (let s = 0; s < NS; s++) {
  const e = IMP[s],
   parts = e?.parts?.filter(L => L.ms[0].parent);
  const bark = kindOf(s) ? null : parts?.find(L => L.vox?.d)?.geo;
  if (bark) used.add(bark);
  if (off || !parts?.length || !shapes[s] || !shapes[s].visible || !e.mean) {
   nearHide(s);
   continue;
  }
  P[s] = parts;
  LC[s] = kindOf(s) || globalThis.fs?.noLightCast ? null : casterOf(parts, leafy);
  Q.push({ s, light: !!LC[s], b: buf(s), end: sm.slots[s].end, h: w => Math.min((Math.floor(w / 512) / 600) * HT(s), HCAP(s)) });
 }
 /* the trees in view, then those out of view whose shadow can fall into it: a tree behind the camera with a low sun at its back */
 keepCasters(used); // a template that left the scene takes its caster along
 const sun = sunCast(), { list: C, casters, cut2 } = pickNear(Q, { x: cp.x, z: cp.z, R: NR[2], near: 30, planes: fr.planes.map(p => [p.normal.x, p.normal.y, p.normal.z, p.constant]), sun, max: NMAX, maxCast: CMAX }); // the nearest NMAX trees of every shape together: the part meshes are ~100k triangles a tree
 const lists = P.map(() => [[], [], []]), cl = P.map(() => []);
 footBegin(cp.x, cp.z, !!globalThis.fs?.noFootShade); // the contact shade of the near trees, in the ground's own colour (footTex.js)
 casters.forEach(([s, i]) => cl[s].push(i));
 C.forEach(([s, i, d2, caster]) => lists[s][caster ? 2 : d2 < (kindOf(s) === 1 || kindOf(s) === 2 ? 144 : NR[0] * NR[0]) ? 0 : d2 < NR[1] * NR[1] ? 1 : 2].push(i)); // bare broadleaf: the full branch mesh (a few thick straight sticks) only inside 12 m, the finer 30 % mesh beyond
 for (let s = 0; s < NS; s++) {
  const parts = P[s];
  if (!parts) continue;
  const e = IMP[s],
   b = buf(s),
   cr = CROP[kindOf(s)],
   ymax = parts.reduce((m, L) => Math.max(m, (L.geo.boundingBox ?? (L.geo.computeBoundingBox(), L.geo.boundingBox)).max.y), 0) || 1,
   n = (NEAR[s] ??= { ims: [], parts: null });
  /* hv: the height in the crown the far card has as its v (0 at the sunk foot's crop line, 1 at the top), for the near and middle meshes of this template: hv = y * a + b, read per object (HV). Not a vertex
     attribute: with the instance matrix, its colour and the motion pass that is a ninth vertex buffer, and WebGPU allows 8 (the draw is invalid and the whole frame is lost) */
  const hvPair = [1 / (ymax * (1 - cr)), -cr / (1 - cr)];
  if (n.parts?.length !== parts.length || n.parts.some((L, j) => L !== parts[j])) {
   n.ims.forEach(im => (im.removeFromParent(), im.dispose()));
   n.ims = [];
   n.parts = parts;
  }
  /* nm: where tree i stands */
  const place = i => {
   const w = b[i * 4 + 3],
    sc0 = Math.min((Math.floor(w / 512) / 600) * HT(s), HCAP(s)) / (ymax * (1 - cr)),
    sc = kindOf(s) ? Math.min(sc0, HCAP(s) / 25) : sc0; // the broadleaf bark mesh is natively 25 m: its total height must obey the cap
   leanQ(nq.setFromAxisAngle(nY, ((w % 512) / 512) * TAU), w);
   nv.set(b[i * 4], b[i * 4 + 1] - cr * ymax * sc, b[i * 4 + 2]);
   ns.set(sc * SLEND(w % 512), sc, sc * SLEND(w % 512));
   return nm.compose(nv, nq, ns);
  };
  if (LC[s]) castUpdate(s, LC[s], cl[s], sun?.d ?? [0, 0, 0], place);
  else castFree(n);
  lists[s].forEach((l, k) => {
   const nn = l.length,
    A = new Float32Array(nn * 16),
    AOA = new Float32Array(nn * 16),
    Cc = new Float32Array(nn * 3),
    FT = kindOf(s) === 0 && macro.S && !globalThis.fs?.noFootLine ? groundOf() : null,
    FA = new Float32Array(nn * 4),
    FB = new Float32Array(nn * 2),
    FTMP = [0, 0, 0, 0, 0, 0];
   for (let j = 0; j < nn; j++) {
    const i = l[j],
     w = b[i * 4 + 3];
    place(i).toArray(A, j * 16);
    if (FT) {
     footData(FT, nv.x, nv.y, nv.z, ns.y, ((w % 512) / 512) * TAU, FTMP);
     FTMP[1] *= ns.x / ns.y; FTMP[2] *= ns.x / ns.y;
     FA.set(FTMP.slice(0, 4), j * 4); FB.set(FTMP.slice(4, 6), j * 2);
     const dx = nv.x - cp.x, dz = nv.z - cp.z;
     if (k < 2 && dx * dx + dz * dz < RING.far * RING.far && !globalThis.fs?.noFootShade) footAdd(b[i * 4], b[i * 4 + 2], ns.y, ((w % 512) / 512) * TAU);
    }
    const t = 0.85 + 0.3 * ((((w * 0.6180339) % 1) + 1) % 1);
    (kindOf(s) ? nc.setRGB(t, t * (0.97 + 0.06 * ((w * 0.3819) % 1)), t) : nc.setRGB(1, 1, 1)).toArray(Cc, j * 3);
   }
   parts.forEach((L, pj) => {
    let im = n.ims[pj * 3 + k];
    if (!im) {
     im = new THREE.InstancedMesh(kindOf(s) === 0 || !k ? geoAt(L, k === 1 && leafy(L) ? 0 : k) : thin(L.geo, k === 1 ? 2 : 3), k && leafy(L) ? (kindOf(s) === 0 && !L.own ? snowNear(midMat(L.mat)) : midMat(L.mat)) : L.own || kindOf(s) === 0 ? (kindOf(s) === 0 && leafy(L) && !L.own ? snowNear(L.mats?.[k] ?? L.mat) : (L.mats?.[k] ?? L.mat)) : darkMat(L.mats?.[k] ?? L.mat), NMAX); // a conifer is shown untouched: its own LOD mesh and material, every part at every LOD
     if (kindOf(s) === 0 && !leafy(L) && !globalThis.fs?.noFootLine) (im.geometry = footGeo(im.geometry)), (im.material = footNear(im.material)), (im.userData.foot = true);
     im.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(NMAX * 3), 3);
     im.frustumCulled = false;
     im.receiveShadow = true;
     im.castShadow = true; /* the near band (85 m) is all inside the +-60 m sun box: these real trees cast; without it the trees there threw no shadow at all (the window's own trees did) */
     im.userData.noTrace = true;
     im.name = 'macro-near-' + s + '-' + pj + '-' + k;
     ST.scene.add(im);
     n.ims[pj * 3 + k] = im;
    }
    im.userData.hv = hvPair; /* the pair of this shape's template: set on the mesh, not the geometry (shapes share geometries, LOD geometries are other objects) */
    im.castShadow = !LC[s]; /* a light caster stands in for it */
    if (im.userData.foot) (im.geometry.attributes.ft.array.set(FA), im.geometry.attributes.fg.array.set(FB), (im.geometry.attributes.ft.needsUpdate = im.geometry.attributes.fg.needsUpdate = true));
    im.instanceMatrix.array.set(A);
    shadowDirty();
    const tn = leafy(L) ? LIFT : !L.own && L.vox?.d && kindOf(s) === 0 ? PINE_BARK : null;
    if (tn) for (let j = 0; j < nn; j++) tn.toArray(im.instanceColor.array, j * 3);
    if (tn === LIFT && kindOf(s) === 0 && !L.own) for (let j = 0; j < nn; j++) ((im.instanceColor.array[j * 3] = LIFT.r * (1 + 0.04 * ((((b[l[j] * 4 + 3] * 0.7548776662) % 1) + 1) % 1 - 0.5))), (im.instanceColor.array[j * 3 + 1] = LIFT.g * TONE(b[l[j] * 4 + 3] % 512)), (im.instanceColor.array[j * 3 + 2] = LIFT.b * TONE(b[l[j] * 4 + 3] % 512) * TONEB(b[l[j] * 4 + 3] % 512))); // the snow amount of this tree, read by snowNear
    else im.instanceColor.array.set(Cc);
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
  // the impostors dissolve out under the real trees only while this cap holds them all (past it the farthest keep their impostor: cut shrinks to the farthest real tree)
  e.mat.userData.U.win.value = 1;
  e.mat.userData.U.cut.value = cut2 !== null ? Math.max(0, Math.min(NR[2] - NMOVE - 1, Math.sqrt(cut2) - 4)) : NR[2] - NMOVE - 1; // the list is NMOVE m old at most: no tree is ever without mesh and card
 }
 footEnd();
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
 farStands.reset();
 const S = macro.S;
 if (!S || !macro.world?.on) {
  /* world off: the workers (each holds a sampler over the grid) go; the next publish starts new ones */
  ST.workers.forEach(w => w.terminate());
  ST.workers = [];
  /* the near trees and their casters go too: nothing updates them from here on */
  NEAR.forEach((_, s) => nearFree(s));
  keepCasters(new Set());
  return;
 }
 if (!ST.workers.length) {
  /* first world publish: the workers start now, not at init */
  const n = Math.max(1, Math.min(3, (navigator.hardwareConcurrency || 4) - 2));
  ST.workers = [...Array(n)].map(() => {
   const w = new FW();
   w.onmessage = ({ data }) => ((w.busy = false), data.stand ? data.gen === ST.gen && farStands.put(data.stand) : !data.canopy ? ST.done.push(data) : data.gen === CMJ.gen && CMJ.job?.put(data.st, data.j0, data.canopy));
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
  farStands.init({ scene, R: renderer, quad, placed, ign, kindOf, HG, fig: FIG, dirs: [...Array(HG * HG)].map((_, k) => [k % HG, (k / HG) | 0, hemiDir(k % HG, (k / HG) | 0).y]), treeOf: standTree, sig: () => 'a' + [0, 1, 17, 3, 6, 9].map(s => standTree(s)?.rt[0].texture.id ?? '-').join() });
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
   if (ST.inflight.get(k) === r.gen) (ST.inflight.delete(k), lru.set(k, fit(r), q => sm.act.has(q)));
  }
  // 2 requests: re-order when the camera moved 60 m, keep every worker busy
  camera.getWorldDirection(dir);
  if (Math.hypot(cp.x - ST.last.x, cp.z - ST.last.z) > 60 || ST.q.length === 0) {
   ST.last = { x: cp.x, z: cp.z };
   ST.q = order(cp.x, cp.z, dir.x, dir.z, { has: k => lru.has(k) || ST.inflight.has(k), fill });
  }
  for (const w of ST.workers) {
   if (w.busy) continue;
   /* the far canopy's map (canopy.js): its first piece at once, the others when no chunk waits or every third job */
   const J = CMJ.job;
   if (J?.q.length && (J.q[0][0] > 1 || !ST.q.length || ++ST.n % 3 === 0)) {
    const [st, j0, j1] = J.q.shift();
    w.busy = true;
    w.postMessage({ st, j0, j1, gen: CMJ.gen });
    continue;
   }
   /* the far stands' tiles, once the map is whole: when no chunk waits, or every third job */
   const F = !ST.q.length || ++ST.n % 3 === 0 ? farStands.next() : null;
   if (F) {
    w.busy = true;
    w.postMessage({ ...F, gen: ST.gen }, [F.slice.buffer]);
    continue;
   }
   if (!ST.q.length) continue;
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
  if (farStands.update(cp, planes, macro.world.wx, macro.world.wz, busy)) busy = true; /* their picture waits for the bakes */
  this.flush();
  this.ms = performance.now() - t0;
  return busy || ST.inflight.size > 0 || ST.q.length > 0 || !!CMJ.job;
 },
 /* a render reads the forest once, so it waits here until every chunk round its camera is grown (10 s at most) */
 async ready(camera) {
  for (const t = performance.now(); ST.on && macro.S && performance.now() - t < 10000; await new Promise(r => setTimeout(r, 30))) {
   this.update(camera, true);
   if (!ST.q.length && !ST.inflight.size && !ST.done.length) return;
  }
 },
 flush() {
  if (!ST.scene) return;
  for (const s of dirty) {
   const h = shapes[s] ?? makeMesh(s);
   const A = h.geometry.attributes.inst, end = sm.slots[s].end;
   A.clearUpdateRanges();
   if (end) A.addUpdateRange(0, end * 4); /* the drawn part; what lies past the end is not drawn, and comes along when the end grows over it */
   A.needsUpdate = true;
   h.geometry.instanceCount = end;
   h.visible = !ST.tracing && end > 0;
  }
  dirty.clear();
 },
 /* the path tracer walks the scene: impostors stay out of its BVH (hidden while it builds) */
 trace(on) {
  ST.tracing = on;
  farStands.trace(on);
  shapes.forEach((h, s) => (h.visible = !on && sm.slots[s].end > 0));
  NEAR.forEach(n => nearMeshes(n).forEach(im => (im.visible = !on && im.count > 0)));
  shadowDirty();
 }
};
/* test only (tools/graph/macro-limits-check.mjs builds these materials in node to count what the graphics card limits see); the app does not use it */
export const matProbe = { HV, snowNear, footNear, footGeo, midMat, makeMat, quad: () => quad, standsMat: () => standsMat({ placed, ign }, texture(new THREE.Texture()), texture(new THREE.Texture())) };
