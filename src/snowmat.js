import * as THREE from 'three/webgpu';
import { cvs } from './lib/dom.js';
import { uniform as tUni } from 'three/tsl';
import { nodeObject as tNode, diffuseColor as tDiff, normalWorld as tNW, max as tMax, dot as tDot, float as tFloat, vec3 as tV3, materialRoughness, positionWorld, fwidth, length as tLen, smoothstep as tSS } from 'three/tsl';
import { pinGlint } from './live/sparkle.js';
import PAVE from './lib/paving.json' with { type: 'json' };
import { bakeGroundNormal, GT_TILE } from './gen/terrain.js';
import { AS } from './lib/tex.js';
import { snowJob } from './snowjobs.js';
import { S } from './state.js';
import { dirty } from './main.js';
import SN from './snow.json' with { type: 'json' }; /* snow look: material, SSS, tile repeats, drift wind (shared with snowgen.js) */

let ctx = {};
let ctxReady;
const ctxP = new Promise(r => (ctxReady = r)); /* the ground bake can resolve before main.js calls init: it waits here */
export const init = c => (ctx = c, ctxReady()); // { resetSNL, buildTerrain }
// snow, 3 × 2048² procedural maps. snowN (tile 12 m, 5.9 mm/texel): wind ripples/sastrugi (normTex lows, upsampled) + clumps + grains.
// Crystals (tile 1.5 m, 0.7 mm/texel): ~10% of the surface is 0.5-2 mm ice plates, mostly lying flat, each texel a facet; they live
// only in a sparse clearcoat layer (snowF = facet normals, snowC: R = coat, G = roughness) so they glint toward sun/sky without
// greying the diffuse snow. Sparse discrete microfacets as in Wang & Bowles 2016 "A Robust and Flexible Real-Time Sparkle Effect"
// and Zirr & Kaplanyan 2016. the tracer's atlas has no mips: far off, lone crystals keep glinting in the sun's mirror direction (the editor mipmaps snowC: no shimmer)
export const [snowN, snowF, snowC, snowA, snowR] = await (async () => {
  const { a, f, d, ad, rd } = await snowJob, /* the pixels, from snowgen.js (in a worker home.js started at page load) */
   N = 2048,
   G = 1024,
   C = [0, 1, 2].map(() => cvs(N)),
   [A, R] = [0, 1].map(() => cvs(G));
  A.getContext('2d').putImageData(new ImageData(ad, G, G), 0, 0);
  R.getContext('2d').putImageData(new ImageData(rd, G, G), 0, 0);
  C.push(A, R);
  return C.map((c, i) => {
   if (i > 2) {
    const t = new THREE.CanvasTexture(c);
    Object.assign(t, {
     wrapS: THREE.RepeatWrapping,
     wrapT: THREE.RepeatWrapping,
     colorSpace: i === 3 ? THREE.SRGBColorSpace : THREE.NoColorSpace,
     anisotropy: 16,
     rotation: -SN.wind
    });
    t.repeat.setScalar(SN.repeat.albedo);
    return t;
   }
   c.getContext('2d').putImageData(new ImageData([a, f, d][i], N, N), 0, 0);
   const t = new THREE.CanvasTexture(c);
   Object.assign(t, { wrapS: THREE.RepeatWrapping, wrapT: THREE.RepeatWrapping, colorSpace: THREE.NoColorSpace, anisotropy: 16 });
   t.repeat.setScalar(i ? SN.repeat.crystal : SN.repeat.normal);
   return t;
  }); // snowC mipmapped: in the editor far crystals fade to a faint even coat instead of shimmering; the tracer's atlas has no mips, so traced glints keep going
 })();
export const snowMat = new THREE.MeshPhysicalMaterial({
  vertexColors: true,
  ...SN.material /* color, roughness, sheen, sheenRoughness, sheenColor, clearcoat, clearcoatRoughness */,
  map: snowA,
  normalMap: snowN,
  clearcoatMap: snowC,
  clearcoatRoughnessMap: snowC,
  clearcoatNormalMap: snowF
 });
// 'Snow texture' slider: 0 = smooth fresh powder, 1 = default wind-worn crust, >1 = rougher
// snow subsurface scatter (light enters a few cm, comes out wrapped past the terminator and bluer). Render: snow materials carry userData.sss, the patched tracer's diffuse lobe wraps per channel
// (red least) and loses a little red per bounce (vendor/gpt GLTFShadingModel). Editor: the same wrap as an emissive term from the sun (plain materials only, the tracer ignores the node).
const SSS = SN.sss;
export const sunU = tUni(new THREE.Vector3(0, 1, 0));
export const sunC = tUni(new THREE.Color());
/* Live's glow has one profile and one colour: with a wrap per channel (as Render has it, where light really scatters) the glow lost its red, then its green, then its blue as a slope turned from the sun, so shaded snow at 10 m stood in lilac and
   blue-green patches with pale veins on every small ridge. The profile is their luminance: in the sun what the wrapped light has over the plain one, past the terminator a smooth tail. SN.glowTint: the hue of snow in open shade, luminance 1 */
const sssK = SN.sssWrap.reduce((s, w, i) => s + ([0.2126, 0.7152, 0.0722][i] * w * SSS) / (1 + w * SSS), 0), sssE = Math.max(...SN.sssWrap) * SSS;
/* the sun's visibility for the glow: a material may carry it as sssGate (the macro ground: the mountains' shadow grid, chunks.js). No sun, no glow */
class SunGate extends THREE.Node {
 static get type() { return 'SunGate'; }
 constructor() { super('float'); }
 setup(builder) { return builder.material.sssGate ?? tFloat(1); }
}
export const sssN = tDiff.rgb
  .mul(sunC)
  .mul(tV3(...SN.glowTint))
  .mul(tMax(tDot(tNW, sunU), 0).oneMinus().mul(tMax(tDot(tNW, sunU).min(0).div(sssE).add(1), 0).pow(2)).mul(sssK))
  .mul(tNode(new SunGate()))
  .div(Math.PI);
const sssMat = m => ((m.userData.sss = SSS), (m.emissiveNode = sssN), m);
/* Live sparkle on roof / prop snow (propmats.js snowClone, main.js lqMats): the terrain's glint (live/sparkle.js) at full density and 1.2 strength turned whole tilted roofs into
   white salt from afar and, as its cells grow with the pixel footprint, into 0.3-1 m blotches on street snow at grazing view. Here: 1 cell in 5, dimmer, faded out by the footprint
   (gone past ~3 cm per pixel: ~30 m head-on, sooner at grazing), so crystals only wink up close. One shared node: one shader for all prop snow, the terrain keeps its own */
let propGlint = null;
export const snowLiveN = () =>
 snowMat.emissiveNode === sssN
  ? sssN
  : (propGlint ??= sssN.add(
     sunC /* follows the sun like the terrain glint; sunC = colour * intensity, so /0.35 keeps the default sun (0.35) at the old 0.45 */
      .mul(pinGlint(PAVE.snowLook.sparkle, sunU))
      .mul(PAVE.snowLook.sparkle.strength)
    ));
sssMat(snowMat);
snowMat.clone = function () {
 const c = sssMat(THREE.MeshPhysicalMaterial.prototype.clone.call(this));
 c.roughnessNode = this.roughnessNode; /* a clone made while Live is on takes the Live nodes like propmats.js snowClone; outside Live these are null / sssN (main.js lqMats), so nothing changes */
 c.emissiveNode = this.emissiveNode;
 c.userData.snowL = true; /* main.js lqMats finds every snow clone by this */
 if (c.normalMap === groundN) c.normalMap = snowN; // clones (rocks, props) keep the 12 m tile their uv expects; only the terrain takes the big ground bake
 return c;
}; // every snow clone (rocks, wells, props, skirt) keeps the look
export let groundN = null;
// the terrain's own non-repeating normal (bakeGroundNormal in src/gen/terrain.js): swapped in once the scans have loaded and the bake is done, unless an imported snow normal map is in use
bakeGroundNormal(
 THREE,
 snowN.image,
 ['snow_field_aerial_nor_gl_2k.jpg', 'snow_03_nor_gl_2k.jpg', 'snow_02_nor_gl_256.webp'].map(f => `${AS}textures/${f}`) /* snow_02: its 8:1 averaged slopes, made by tools/shrink.py */
)
 .then(t => {
  groundN = t;
  return ctxP.then(() => t);
 })
 .then(t => {
  ctx.resetSNL(); // footprint patches rebuilt later read the big bake
  t.repeat.setScalar(900 / GT_TILE);
  if (TEX.snow.normalMap) return;
  snowMat.normalMap = t;
  snowMat.needsUpdate = true;
  dirty('scene');
 })
 .catch(e => console.warn('ground normal bake failed', e));
snowMat.roughnessMap = snowR; // crust / powder roughness, same tile as snowA (glossy crust .85 × .6, matte powder)
export const snowLook = () => {
 const k = S.terrain.tex ?? 1;
 snowMat.normalScale.setScalar(k);
 snowMat.clearcoat = Math.min(1, k);
 snowMat.map = k > 0.05 ? (TEX.snow.map ?? snowA) : null;
 snowMat.needsUpdate = true;
};
// external textures (assets/manifest.json or Import): slot -> { map, normalMap, roughnessMap }. Ice takes normal/roughness only (its map is the edge mask)
export const TEX = { snow: {}, bark: {}, ice: {} },
 REP = { snow: [300, 300], bark: [2, 6], ice: [40, 40] },
 MODELS = Object.assign(new Map(), { lazy: new Map() }); // lazy: bundled models (assets/manifest.json) not fetched yet, name -> url; main.js needModel loads one on first use
let rebT;
export function setTex(slot, ch, url) {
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
  rebT = setTimeout(() => ctx.buildTerrain(), 150); // one rebuild per batch of textures
 });
}