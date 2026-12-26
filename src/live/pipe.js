// Live preview pipeline: scene MRT (fog-free) -> AO (SSGI) + GI (DDGI cache + screen probes, SSGI as fallback) -> SSR blend (water / ice)
// -> froxel fog (sun shafts, height falloff) -> DOF + motion blur -> bloom -> TRAA -> light sharpen -> overlay mix.
import { lampGlow } from './lampGlowPass.js';
import * as THREE from 'three/webgpu';
import { nodeObject, Fn, max, min, select, If, pass, mrt, output, normalView, diffuseColor, velocity, roughness, packNormalToRGB, unpackRGBToNormal, sample, vec2, vec3, vec4, mix, smoothstep, renderOutput, screenUV, screenSize, uniform, float, exp, dot, normalize, getViewPosition, convertToTexture, hash, fract, frameId, projectionDepth, screenCoordinate, materialAlphaTest, reflect, positionView, texture, rtt, uv, materialReference } from 'three/tsl';
import { ssgi } from 'three/addons/tsl/display/SSGINode.js';
import { ssr } from 'three/addons/tsl/display/SSRNode.js';
import { bloom } from 'three/addons/tsl/display/BloomNode.js';
import { traa } from './traa.js'; /* three's TRAANode plus a current-weight floor (see traa.js) */
import { volFog } from './volfog.js';
import { froxelFog, ambT, fogDk, FAR, FXT, fxA } from './froxel.js';
import { contactShadow, fogBlur } from './contact.js';
import { screenProbes } from './screenprobes.js';
import { camFx, cocPx, dofOn } from './camfx.js';
import { multiBounceAO, SpecularAO_Lagarde } from './filament.js';
import { FB0, FTOP, FKK, FOGD, FOGC, FOGH, FOGK, FOGCAP, FARK, BGF, BGD, BGS } from '../fog.js';
import { valleyOff, cloudCover, cloudBounds, cloudVo, cloudCoverSoft, softOf, cloudYRange, CLD, CLY } from '../macro/atmos.js';
import { S } from '../state.js';
import { FE, farForest, FOREST_TINT } from '../macro/farEdge.js';
import { LQN, LQN0 } from './needleCut.js';
import LQ from './quality.json' with { type: 'json' }; /* Live tuning start values (lqb, lqd, lqta, lqt) */

/* tuning handles (console: (await import('/src/live/pipe.js')).LQT.giMax.value = ...). volAdd only acts in the volFog fallback (q.froxel false). Lamp glare (art 'Lamp glare' > 0): glowK / glowR = extra bloom strength / radius per unit glare, starK / starL = star ray strength / length (frame heights) */
/* the low cloud's optical depth along the ray from t0 to t1 in n segments (see fogAt); a scene without low cloud (CLD 0) skips it all */
const cloudOD = n => Fn(([cp, dir, t0, t1]) => {
 const tot = float(0).toVar(), F = t => t.mul(t).mul(2).sub(t.mul(t).mul(t).mul(4 / 3));
 If(CLD.greaterThan(0), () => {
  /* only the ray's part inside the band's possible heights (cloudLayer.js clipBand), then the segments over that part */
  const yr = cloudYRange(), dd = dir.y.abs().lessThan(1e-4).select(dir.y.lessThan(0).select(-1e-4, 1e-4), dir.y), u0 = yr.lo.sub(cp.y).div(dd), u1 = yr.hi.sub(cp.y).div(dd);
  const s0 = max(t0, min(u0, u1)).toVar(), s1 = max(s0, min(t1, max(u0, u1))).toVar();
  for (let k = 0; k < n; k++) {
   const a0 = s0.add(s1.sub(s0).mul(Math.pow(k / n, 1.5))).toVar(), b0t = s0.add(s1.sub(s0).mul(Math.pow((k + 1) / n, 1.5))).toVar(), tm = a0.add(b0t).mul(0.5).toVar(), xzm = cp.xz.add(dir.xz.mul(tm)).toVar(), soft = softOf(b0t.sub(a0)).toVar();
   const ya = cp.y.add(dir.y.mul(a0)), yb = cp.y.add(dir.y.mul(b0t)), mm = ya.add(yb).mul(0.5).toVar(), h2 = yb.sub(ya).abs().mul(0.5).max(0.5).toVar();
   const cb = cloudBounds(xzm, cloudVo(xzm), { CLY }, soft), c0 = cb.b0.toVar(), bw = cb.b1.sub(c0).toVar();
   const ta = mm.sub(h2).sub(c0).div(bw).clamp(0, 1), tb = mm.add(h2).sub(c0).div(bw).clamp(0, 1);
   tot.addAssign(CLD.mul(F(tb).sub(F(ta)).mul(bw).div(h2.mul(2))).mul(cloudCoverSoft(xzm, soft)).mul(float(1).sub(tm.sub(15000).div(45000).clamp(0, 1))).mul(b0t.sub(a0)));
  }
 });
 return tot;
});
const cloudOD6 = cloudOD(6), cloudOD2 = cloudOD(2);
export const LQE = { env: 0 }; /* env light scale while the probe GI runs: 0, the probes carry the sky light (sky radiance on misses); the specular sky reflection comes back in the SSR blend, weighted by the probe sky visibility */
/* per-pixel temporal noise threshold: alphaTestNode of the cards in Live, so TRAA resolves soft edges like the tracer's stochastic alpha (three r187 has no alphaHash on node materials) */
/* white per-pixel hash + golden-ratio step per frame: interleaved-gradient noise here left its diagonal grid on far twig cards as a halftone hatch that the frame average never removed */
/* LQN and LQN0 (the same hash without the per-frame step: a fixed screen pattern) live in needleCut.js, which has the needle cards' own rule */
/* the tracer reads the needle alpha unfiltered (nearly 0 or 1), the raster reads a mip chain whose edge pixels are fractions: a threshold spread over 0..1 turns those fractions into a thin see-through crown. The threshold dithers around the 0.5 cut by +-band/2 instead (band 1 = the full 0..1 spread) */
export const LQB = uniform(LQ.lqb); /* quality.json lqb 0: near cards cut at a fixed 0.5. The per-frame spread re-rolled which edge pixels of every near needle card were kept, and TRAA's neighbourhood clip let it through: half of the still-camera edge flicker on Forest Path (tools/live-audit/passes.py: edge flips 3.4% -> 1.8%). Far cards keep the full spread, their coverage needs it */
export const LQD = { near: uniform(LQ.lqd.near), far: uniform(LQ.lqd.far), c: uniform(LQ.lqd.c), t: uniform(LQ.lqd.t ?? 1) }; /* t: 1 = the far cards' threshold re-rolls every frame, 0 = a fixed screen pattern (TRAA's jitter still moves the card under it) */ /* c: the far threshold's centre. Mips average the needles' soft alpha down below the tracer's full-res coverage, so 0.25 matched Render's crown coverage on sunny Hill Line (0.5 gave half) */ /* card distance (m) over which the threshold spread widens from LQB to the full 0-1 */
const lqS = smoothstep(LQD.near, LQD.far, positionView.z.negate());
export const LQA = mix(float(0.5), LQD.c, lqS).add(mix(LQN0, LQN, LQD.t).sub(0.5).mul(mix(LQB, 1, lqS))); /* far off, mip-averaged needle alpha (~.1-.3) failed every threshold near .5 and far spruce read as bare stems: a 0-1 spread keeps each pixel with odds = coverage, as the tracer's stochastic alpha does (near cards keep the tight spread) */ /* interleaved gradient noise (Jimenez 2014) + golden-ratio step per frame: each pixel's threshold sequence is equidistributed, so TRAA's history converges in a few frames (white per-frame noise never did: the needles crawled on a still camera) */
const RAMP = 14; /* frames of the post-hand-over current-weight ramp (see ramp in lqPipe) */
export const LQTA = { ...LQ.lqta }; /* TRAA build settings (read when a pipeline is built): sub, three's subpixel correction (raises the current-frame weight by up to .25 under sub-pixel motion); maxV, pixels of motion at which history is dropped */
/* per-material scale of the MRT reflection weight (normal.a): planar.js sets 0 on the materials that read a mirror, so SSR does not reflect them twice. A prototype default, so every material reads 1 (a material mrtNode replaced the whole output in a pass without MRT, as the reflector's own draw) */
THREE.Material.prototype.lqSSR = 1;
THREE.Material.prototype.lqRoad = 0; /* 1 on the wet asphalt (gen/propmats.js): flags its pixels in the MRT reflection weight */
/* the froxel ambient takes FXT.a of the sky's share of FOGC's light level (sky .8 + sun .57): FC, the colour far surfaces and the grid's tail fade to, takes the same, else snow past the grid stood out as a bright strip on the horizon */
export const fcA = () => (S.sky.intensity * 0.8 * fxA() + S.sun.intensity * 0.57) / Math.max(1e-3, S.sky.intensity * 0.8 + S.sun.intensity * 0.57);
/* Live fog colour (FOGC dimmed by the diffuse light that gets down through the fog layer to height y) and extinction (FOGD scaled to the tracer's slab): pipe.js FC / FDl, planar.js */
export const fcK = y => ambT(y, FXT.kc) * FXT.L * fcA();
export const fdK = () => FOGD.value * fogDk();
export const LQT = Object.fromEntries(Object.entries(LQ.lqt).map(([k, v]) => [k, uniform(v)]));

/* lamp star: diffraction spikes of a 6-blade aperture (3 lines = 6 rays, turned 15 deg), one pass at quarter resolution, read from the bloom's own blur mips (no extra bright pass).
   Source = mip 1 (quarter res, lightly blurred) minus 1.5 x mip 3 (its wide blur): a lamp bulb stands far above its own surroundings, a lit wall or a bright snowfield does not, so only small bright sources get rays.
   Each ray: 12 bilinear taps, spacing growing outward (t^1.5), exponential falloff; starL = ray length as a fraction of the frame height. Same idea as the streak / star filter in Kawase 2003 ("Frame buffer postprocessing effects in DOUBLE-S.T.E.A.L"), without its iterated passes */
const lampStar = (bl, cam) => {
 const m1 = texture(bl._renderTargetsVertical[1].texture);
 const m3 = texture(bl._renderTargetsVertical[3].texture);
 const asp = uniform(1).onRenderUpdate(() => (asp.value = cam.aspect || 1));
 const src = p => m1.sample(p).rgb.sub(m3.sample(p).rgb.mul(1.5)).max(0);
 const N = 12;
 let sum = vec3(0);
 for (let r = 0; r < 3; r++) {
  const a = 0.26 + (r * Math.PI) / 3;
  const d = vec2(Math.cos(a), Math.sin(a)).mul(vec2(float(1).div(asp), 1)).mul(LQT.starL);
  for (let i = 1; i <= N; i++) {
   const t = (i / N) ** 1.5;
   const o = d.mul(t);
   sum = sum.add(src(uv().add(o)).add(src(uv().sub(o))).mul(Math.exp(-4 * t)));
  }
 }
 return rtt(vec4(sum, 1), null, null, { resolutionScale: 0.25 });
};

/* hand-over between the settled and the moving pipeline (main.js LQM): the new one's TRAA history starts from the other's resolved image, resampled to its size,
   instead of from its own raw jittered frame (that restart popped: aliased needles, a brightness step, then ~15 frames crawling back). One frame with the
   disocclusion test off, as the history depth is from the other size; the velocity reprojects it and the variance clip keeps it honest */
let SEED = null; /* built on first use: three's node classes are not ready while this module loads */
const seedQ = () => {
 if (SEED) return SEED;
 const t0 = new THREE.Texture();
 const t = texture(t0);
 const k = uniform(new THREE.Vector2(1, 1)); /* this buffer's frame fit / the other's (traa.js fit): the moving buffer runs half a pixel past the frame */
 const q = new THREE.QuadMesh(new THREE.NodeMaterial());
 q.material.colorNode = t.sample(screenUV.mul(k));
 q.name = 'TRAA seed';
 return (SEED = { q, t, t0, k });
};
/* one fog grid per camera, shared by its settled and its moving pipeline: the grid has its own size (froxel.js), so the two held the same 75 MB of 3D textures
   twice, and each kept its own fog history, which was a few hundred ms stale at every hand-over. It is freed with the last pipeline that uses it */
const FXS = new Map(); /* camera -> (grid scale xy -> { fx, n }): the moving pipeline's smaller grid (q.fxy) is its own entry */
const fxGet = (cam, xy, mk) => {
 let m = FXS.get(cam);
 if (!m) FXS.set(cam, (m = new Map()));
 let e = m.get(xy);
 if (!e) m.set(xy, (e = { fx: mk(), n: 0 }));
 e.n++;
 return e.fx;
};
const fxPut = (cam, xy) => {
 const m = FXS.get(cam);
 const e = m?.get(xy);
 if (e && !--e.n) e.fx.dispose(), m.delete(xy), m.size || FXS.delete(cam);
};
/* whether this lens blurs anything at this frame width: asked every frame, the blur's passes are skipped while it says no (camfx.js) */
export const LQF = { dof: false }; /* main.js lqWarm: true for the start-up warm draws, so the blur's quads (CoC, Blur64, Blur16, Composite) compile before the first long lens */
const lqDof = w => LQF.dof || dofOn(S.cam.focal, S.cam.fStop, S.cam.focus, w);
/* the macro ground's baked sky view (macro/skybake.js): the material's node m.lqSky (1 = open sky) read into the diffuse target's alpha. Thin foliage cards write 1 there; everything else 0.49 x (1 - sky view),
   so a byte holds both (decoded below: a > 0.75 is a card). Materials without lqSky write 0. */
class MatSky extends THREE.Node {
 constructor() { super('float'); }
 setup(builder) { return builder.material?.lqSky ?? float(1); }
}
const matSky = nodeObject(new MatSky());
export function lqPipe({ renderer, scene, overlay, cam, sun, q, isCam = false, gi = null, giReady = () => false, sky: SK = null, shot = () => true }) {
 const rp = new THREE.RenderPipeline(renderer);
 const sp = pass(scene, cam);
 const own = [sp]; /* nodes with render targets of their own: RenderPipeline.dispose only frees its last quad, so each rebuild (lens, size, a setting) left ~20 full-size targets on the GPU */
 sp.setMRT(
  mrt({
   output,
   diffuseColor: vec4(diffuseColor.rgb, materialAlphaTest.greaterThan(0).select(1, float(0.49).mul(float(1).sub(matSky)))) /* a: 1 = thin foliage card (alpha-tested), lit from both sides by the probes; else 0.49 x (1 - baked sky view) */,
   normal: vec4(packNormalToRGB(normalView), (() => { const road = materialReference('lqRoad', 'float'); const w = smoothstep(0.1, mix(float(0.35), LQT.ssrHi, road), roughness).oneMinus().mul(0.8).mul(materialReference('lqSSR', 'float')); return select(road.greaterThan(0.5), w.mul(0.19 / 0.8).add(0.81), w); })()) /* a (road pixels, the wet asphalt: 0.81 + weight x 0.19 / 0.8, above the 0.8 maximum of every other material; they alone use the wider ramp and the vertical streak): reflection weight, only low roughness (water, ice) reflects; kept in this attachment because 5 would exceed 32 bytes per sample */,
   velocity
  })
 );
 for (const k of ['diffuseColor', 'normal']) sp.getTexture(k).type = THREE.UnsignedByteType;
 const rtt = n => {
  const t = convertToTexture(n);
  if (t !== n) own.push(t);
  return t;
 };
 const col = sp.getTextureNode('output');
 const depth = sp.getTextureNode('depth');
 const dif = sp.getTextureNode('diffuseColor');
 const thinA = dif.a.greaterThan(0.75).select(1, 0), skyV = dif.a.greaterThan(0.75).select(float(1), float(1).sub(dif.a.div(0.49)).clamp(0, 1));
 const vel = sp.getTextureNode('velocity');
 const nrm = sp.getTextureNode('normal');
 const normal = sample(uv => unpackRGBToNormal(nrm.sample(uv)));
 const camP = uniform(new THREE.Vector3()).onRenderUpdate(() => camP.value.setFromMatrixPosition(cam.matrixWorld));
 const camM = uniform(new THREE.Matrix4()).onRenderUpdate(() => camM.value.copy(cam.matrixWorld));
 /* Live fog colour: the editor's FOGC dimmed by the diffuse light that gets down through the fog layer to the eye (the tracer lights its fog for real, the editor colour is the unattenuated horizon) */
 const FC = uniform(new THREE.Color()).onRenderUpdate(() => FC.value.copy(FOGC.value).multiplyScalar(fcK(cam.position.y)));
 const EXP = uniform(1).onRenderUpdate(() => (EXP.value = renderer.toneMappingExposure));
 /* the renderer runs a logarithmic depth buffer (view.js): the pass depth texture holds log depth, which projectionDepth turns into the perspective depth that getViewPosition / perspectiveDepthToViewZ expect (the three SSR / SSGI nodes do the same internally) */
 const camN = uniform(cam.near).onRenderUpdate(() => (camN.value = cam.near));
 const camF = uniform(cam.far).onRenderUpdate(() => (camF.value = cam.far));
 const depthP = sample(uv => vec4(projectionDepth(depth.sample(uv).r, camN, camF)));
 const FDl = uniform(0).onRenderUpdate(() => (FDl.value = fdK())); /* Live extinction: the editor's FOGD scaled to the tracer's slab */
 const PJu = uniform(cam.projectionMatrix);
 const PIu = uniform(cam.projectionMatrixInverse); /* a live reference: the raw Matrix4 went in as a constant fixed at build */
 /* fog transmittance at a screen uv, same law as fog.js (distance, mean density over the height span), from the depth buffer: the fog blur weighs its taps with it */
 const fogAt = (uv, rough = false) => { /* rough: the low cloud in 2 segments over the whole ray, for the fog blur's taps (they only weigh the blur) */
  const dpRaw = depth.sample(uv).r;
  const vp = getViewPosition(uv, depthP.sample(uv).r, PIu);
  const wp = camM.mul(vec4(vp, 1));
  const wy = wp.y;
  /* phase 5 valley fog: the layer's base and top follow the low-passed macro land at the point (0 without the world) */
  const vo = valleyOff(wp.xz);
  const b0 = FB0.add(vo);
  const b1 = FTOP.add(vo);
  const m = camP.y.add(wy).mul(0.5);
  const hh = camP.y.sub(wy).abs().mul(0.5).max(0.5);
  const a = m.sub(hh).clamp(b0, b1);
  const b = m.add(hh).clamp(b0, b1);
  const xx = b.sub(a).mul(FKK).max(1e-5);
  const od = exp(a.sub(b0).mul(FKK).negate()).mul(b.sub(a)).mul(float(1).sub(exp(xx.negate())).div(xx)).div(hh.mul(2));
  const sky = dpRaw.greaterThanEqual(0.9999).select(1, 0);
  /* phase 5 low cloud: extinction per metre of ray = CLD x the band's mean profile 4t(1-t) over the height span the ray crosses (exact: F(t) = 2t^2 - 4t^3/3) x the cover where the ray crosses the band's middle. Sky rays too, capped at 30 km */
  /* the band's optical depth along the ray by segments (cloudLayer.js tailOD is the CPU twin): in each the exact mean profile of a planar band over the segment's height span, with the base, top, cover and valley offset
     of the place at its middle (the far land through cloudVo). Nothing depends on the ray's elevation alone. [0, tF] (the froxel's part, for the editor law T below) in 2 segments, [tF, tE] past the grid in 6;
     far segments fade out over 15 - 60 km, so a sky ray has no cap that shows as a level line */
  const len = vp.length();
  const dv = wp.xyz.sub(camP), dir = dv.div(dv.length().max(1e-3)), fwd = camM.mul(vec4(0, 0, -1, 0)).xyz;
  const tE = len.min(60000), tF = float(FAR).div(dot(dir, fwd).max(0.05)).min(tE);
  const odTail = rough ? null : cloudOD6(camP, dir, tF, tE), odAll = rough ? cloudOD2(camP, dir, float(0), tE) : cloudOD2(camP, dir, float(0), tF).add(odTail);
  const cod = odAll.div(len.min(30000).max(1)); /* per metre over the ray the editor law T covers */
  return { vp, sky, len, od, cod, odTail, T: mix(exp(len.negate().mul(FDl).mul(od)), 1, sky).mul(exp(len.min(30000).mul(cod).negate())) };
 };
 const dp = depthP.sample(screenUV).r;
 const { vp, sky, len, od, cod, odTail, T } = fogAt(screenUV);
 let c = col.rgb;
 let aoV = float(1);
 let probes = null;
 let ind = null;
 const gk = uniform(0).onRenderUpdate(() => (gk.value = giReady() ? 1 : 0)); /* the probe GI and its contact shadows stay out until the GI cache is ready */
 if (q.gi && gi) {
  probes = screenProbes({ renderer, cam, depthNode: depthP, normalNode: normal, colorNode: col, velocityNode: vel, cache: gi, thinNode: thinA, cap: q.fxy ?? 1, cell: q.probeStore ? Math.round(16 * (q.fxy ?? 1)) : 16, store: q.probeStore ?? null }); /* probeStore: shared with this view's other pipeline (main.js lqStore) */
  ind = dif.rgb.mul(probes.node.mul(LQT.giK).min(LQT.giMax)).mul(multiBounceAO(skyV, dif.rgb)).mul(sky.oneMinus()).mul(gk); /* x the baked sky view with the multi-bounce curve on the albedo (macro ground only: others have skyV 1) */ /* albedo x irradiance / pi; the scene colour has its env ambient and hemisphere bounce turned down while this runs */
 }
 /* contact shadows take sun light out of the scene colour, which holds only the direct light while the probe GI runs (env and hemisphere are off then): what the sun map already shadowed is not darkened twice */
 if (q.contact && ind) c = c.mul(float(1).sub(contactShadow({ cam, sun, depthP, vp, camN, camF, nrm: unpackRGBToNormal(nrm.rgb), fade: LQT.cfa, thin: thinA }).mul(sky.oneMinus()).mul(gk)));
 if (q.ssgi) {
  const g = ssgi(col, depth, normal, cam);
  own.push(g);
  aoV = g.getAONode();
  g.sliceCount.value = q.ssgiLite ? 1 : 3; /* ssgiLite: the moving pipeline keeps the AO (dropping it brightened every move by ~4 levels and darkened every stop) at a third of the cost */
  g.stepCount.value = q.ssgiLite ? 8 : 12;
  g.resolutionScale = q.scale * (q.full ? 1 : 0.5); /* pass-level scale breaks the depth copies, so only the heavy passes scale; half resolution, TRAA hides the upscale */
  const ao = g.getAONode();
  if (ind) c = c.add(ind).mul(multiBounceAO(ao, dif.rgb));
  else c = c.mul(mix(1, ao, T)).add(dif.rgb.mul(g.getGINode().rgb.min(LQT.giMax)).mul(T)); /* old path: the scene colour holds the editor fog, so only the light that survives it is occluded */
 } else if (ind) c = c.add(ind);
 if (q.ssr) {
  const isRoad = nrm.a.greaterThan(0.806);
  const wa = select(isRoad, nrm.a.sub(0.81).mul(0.8 / 0.19), nrm.a).max(0);
  const r = ssr(col, depth, normal, { metalnessNode: wa, roughnessNode: wa.div(0.8).oneMinus().mul(0.25).add(0.1) });
  own.push(r);
  r.resolutionScale = q.scale * (q.full ? 1 : 0.5);
  r.maxDistance.value = 400; /* default 1 m: only reflects what touches the water; trunks and banks stand tens of metres off */
  r.thickness.value = 0.6;
  /* r.rgb = reflected colour x metalness(weight) x (1 - d/max)^2 x (1 - NoV^2); a = hit distance. Undo the weight and the grazing term, then blend by Schlick (F0 .02) so a dark reflection darkens the water */
  const N = unpackRGBToNormal(nrm.rgb);
  const nov = dot(N, normalize(vp.negate())).abs().clamp(0, 1);
  const fr = float(0.02).add(float(0.98).mul(float(1).sub(nov).pow(5)));
  /* wet-road streaks: a lamp or signal head is a few pixels in the half-res reflection, which the roughness blur dilutes to a smudge. Sample the reflection along screen y (the mirror image of a tall emitter is a vertical streak on a road), length ~ ssrSL of the frame height, growing with the surface roughness; the streak is gain ssrSG over the plain average, never below the mirror tap */
  const rt = r.getTextureNode();
  const rg = float(1).sub(wa.div(0.8)).clamp(0, 1);
  const sl = LQT.ssrSL.mul(rg.add(0.25));
  /* only the wet-road pixels take the 6 extra fetches (level 0: no derivatives inside the branch); If/toVar need a Fn context */
  const streak = Fn(() => {
   const sAcc = vec3(0).toVar();
   const sW = float(0).toVar();
   const sA = r.a.toVar();
   If(isRoad, () => {
    for (let i = -3; i <= 3; i++) {
     const w = Math.exp(-(i * i) / 5);
     const t = rt.sample(screenUV.add(vec2(0, sl.mul(i / 3)))).level(0);
     sAcc.addAssign(t.rgb.mul(w));
     sW.addAssign(w);
     sA.assign(max(sA, t.a));
    }
   });
   return vec4(sAcc.div(sW.max(1e-3)), sA);
  })();
  const sA0 = streak.a;
  /* firefly clamp: the mirror tap may not exceed ssrFF x the vertical local mean (+ ssrFB), so single bright texels stop speckling the wet road (quality.json lqt) */
  const tap = min(r.rgb, streak.rgb.mul(LQT.ssrFF).add(LQT.ssrFB));
  const rgbS = select(isRoad, max(tap, streak.rgb.mul(LQT.ssrSG)), r.rgb);
  const refl0 = rgbS.div(wa.max(0.05)).div(float(1).sub(nov.mul(nov)).max(0.05));
  const hit0 = sA0.mul(20).min(1); /* r.a is the hit's world distance in metres (0 on a miss): a 5 cm hit counts in full */
  /* the hit flag alone is a hard 0 / 1 on a half-res, stair-stepped grid: water showed pale sky fallback with dark islands of hits. Water and ice average the reflection over a disc
     (12 gaussian taps on a golden-angle spiral, turned per pixel and per frame by interleaved gradient noise, so no contour lines: TRAA turns the dither into a smooth edge). Its radius follows the
     roughness (3 px glossy, 17 px rough) and the hit distance (+8 px by 150 m). Each tap is premultiplied by its own hit, un-weighted by its own distance fade (1 - d / 400)^2 and fogged over its own
     leg before it is averaged, so the colour and the flag move together. The wet road keeps its single tap and its streak path. */
  const dfade = d => float(1).sub(d.div(400)).max(0.2).pow(2);
  const fogd = (col, d) => mix(FC, col, exp(FDl.mul(FOGK).mul(d.min(FOGCAP)).negate()));
  const soft = Fn(() => {
   const cA = vec3(fogd(refl0.div(dfade(sA0)), sA0).mul(hit0)).toVar(), hA = float(hit0).toVar(), wS = float(1).toVar();
   If(isRoad.not().and(wa.greaterThan(0.05)), () => {
    const q = float(1).sub(wa.div(0.8)).clamp(0, 1), rad = float(3).add(q.mul(14)).add(smoothstep(5, 150, sA0).mul(8));
    const ang0 = fract(float(52.9829189).mul(fract(dot(screenCoordinate.xy, vec2(0.06711056, 0.00583715)))).add(frameId.mul(0.61803399))).mul(6.2831853);
    for (let i = 0; i < 12; i++) {
     const rr = Math.sqrt((i + 0.5) / 12), w = Math.exp(-2 * rr * rr), th = ang0.add(i * 2.39996323);
     const t = rt.sample(screenUV.add(vec2(th.cos(), th.sin()).mul(rr).mul(rad).div(screenSize))).level(0), h = t.a.mul(20).min(1).mul(w);
     cA.addAssign(fogd(t.rgb.div(wa.max(0.05)).div(float(1).sub(nov.mul(nov)).max(0.05)).div(dfade(t.a)), t.a).mul(h));
     hA.addAssign(h);
     wS.addAssign(w);
    }
   });
   return vec4(cA.div(hA.max(1e-3)), hA.div(wS));
  })();
  const roadF = fogd(refl0, sA0);
  const rfl = select(isRoad, roadF, soft.rgb);
  const hit = select(isRoad, hit0, soft.a);
  const rough = wa.div(0.8).oneMinus().mul(0.25).add(0.1);
  /* a miss reflects the sky (the env map is off in Live): sky radiance x haze along the reflected ray x sky visibility, which comes from the probes (their irradiance over the unoccluded sky irradiance) */
  let skyRefl = vec3(0);
  if (SK) {
   const sz = uniform(new THREE.Color()).onRenderUpdate(() => sz.value.copy(SK.zenith).multiplyScalar(SK.k));
   const sh = uniform(new THREE.Color()).onRenderUpdate(() => sh.value.copy(SK.horizon).multiplyScalar(SK.k));
   const skyAt = d => mix(sh, sz, d.y.clamp(0, 1).sqrt()).mul(d.y.lessThan(0).select(0.6, 1));
   const Rw = camM.mul(vec4(reflect(vp.normalize(), N), 0)).xyz.normalize();
   const haze = float(1).sub(exp(FDl.mul(FOGK).mul(FOGH.div(Rw.y.max(1e-3)).min(FOGCAP)).negate()));
   const Nw = camM.mul(vec4(N, 0)).xyz.normalize();
   const eSky = skyAt(vec3(0, 1, 0)).mul(Nw.y.mul(0.5).add(0.5)).add(sh.mul(Nw.y.negate().mul(0.5).add(0.5)).mul(0.6)); /* hemisphere sky radiance for this normal, unoccluded */
   const lum = x => dot(x, vec3(0.2126, 0.7152, 0.0722));
   const vis = probes ? lum(probes.node).div(lum(eSky).max(1e-3)).clamp(0, 1) : float(1);
   skyRefl = mix(skyAt(Rw), FC, haze).mul(vis);
   /* off screen: the sky alone left out every tree, bank or wall just outside the frame (the SSR only sees the frame). The screen probes' radiance towards the
      reflected ray (their off-screen rays are BVH traced, gi.js dg_ofs) carries them, softly; ssrPr (quality.json lqt) blends it in, 0 = the sky as before */
   const skyBase = skyRefl;
   if (probes) skyRefl = mix(skyRefl, probes.radiance(Rw), LQT.ssrPr.mul(gk));
   /* the 10 km world only (FE.on 0 elsewhere, the mix is then exactly skyRefl): a ray that left the frame meets the far forest, read from the canopy map: dark forest tone below its edge, sky above. A ray that stays
      in the frame and hit nothing really sees the sky */
   const wpos = camM.mul(vec4(vp, 1)).xyz;
   const fFor = select(isRoad, float(0), farForest(wpos, Rw, t => PJu.mul(vec4(vp.add(reflect(vp.normalize(), N).mul(t)), 1))));
   skyRefl = mix(skyRefl, skyBase.mul(FOREST_TINT), fFor.mul(0.9));
  }
  const sao = q.ssgi ? SpecularAO_Lagarde(nov, aoV, rough) : float(1);
  const wf = fr.mul(wa.div(0.8)).mul(LQT.ssrK).mul(sao).clamp(0, 1);
  /* the reflected colour is fog-free (the MRT is): fog it over the reflected leg, r.a = the hit's world distance, at the layer's mean density as the sky haze above. Without it trees mirrored in the ice stayed dark speckles where the tracer shows pale haze */
  c = mix(c, mix(skyRefl, rfl, hit), wf);
 }
 let vf = null;
 let fx = null;
 if (q.froxel) {
  fx = fxGet(cam, q.fxy ?? 1, () => froxelFog({ renderer, cam, sun, ambient: new THREE.Color(4 * Math.PI, 4 * Math.PI, 4 * Math.PI), xy: q.fxy ?? 1 })); /* the pass depth is given to fx.apply below, so the shared grid holds no pipeline's depth node */
  const fa = mix(FC, c, T);
  const fogged = mix(fa, fx.apply(vec4(c, 1), dp, vec4(fa, 1)).rgb, LQT.fxK); /* c * T + in-scatter at the pixel's depth (sun shafts, ambient), T = the editor law; fxK 0 = the editor's plain haze (A/B handle) */
  const tK = uniform(1).onRenderUpdate(() => (tK.value = S.fog.on ? FXT.tf : FARK.value ? 1 : FXT.air)); /* fog off (clear air, fog.js AIR): past the grid the height-limited law left ridges above the thin air layer dark at the horizon, where the tracer fades them out; FXT.air x on the tail only matches it (calibrated on Forest Path; nearer hills inside the grid keep the grid's fog) */
  const te = exp(len.mul(float(1).sub(float(FAR).div(vp.z.negate().max(1e-3)))).max(0).negate().mul(FDl).mul(od).mul(tK));
  const tc = exp(odTail.negate()); /* phase 5 low cloud past the grid (the froxel holds the near part); 1 without the world */ /* the grid ends at view depth FAR (the ray's length past that plane): past it the old law carries on, so far hills melt into the haze as in the editor */
  const skF = uniform(1).onRenderUpdate(() => (skF.value = FXT.sky)); /* sky pixels go through the froxel fog too: the tracer's view rays cross the fog layer on the way to the sky, so the sky above the haze dims toward the fog's own light (FXT.sky 0 = the old unfogged sky) */
  /* past the grid, fade to the grid's own fog radiance on this ray, not FC: FC came out brighter than the froxel fog around it, so snowy far hills (.5-2.5 km) showed as white bars on the horizon */
  c = mix(mix(fogged, fx.farFog(FC), float(1).sub(te).mul(sky.oneMinus())), c, sky.mul(skF.oneMinus()));
  c = mix(c, fx.farFog(FC), float(1).sub(tc)); /* the cloud band in front of ground and sky alike */
 } else if (q.vol) {
  vf = volFog({ scene, camera: cam, sun, depthNode: dp, density: FDl }); /* perspective depth: the pass depth is logarithmic and the volume pass reads it as perspective */
  c = mix(FC, c, T).add(vf.node.rgb.mul(LQT.volAdd)); /* fallback: Live's own haze law and colour (main.js lqFog drops the editor haze) plus the sun shafts */
 }
 /* street lamp air glow: screen space, after the fog and before DoF / bloom (live/lampGlowPass.js) */
 c = c.add(lampGlow({ cam, camP, wp: camM.mul(vec4(getViewPosition(screenUV, float(0.5), PIu), 1)).xyz /* a finite point on the pixel's ray: only its direction is used, and sky pixels reconstruct at infinity (NaN direction blacked the frame through TRAA) */, dist: len.lessThan(1e6).select(len, 1e6) /* NaN-safe: a sky pixel's reconstructed length can be NaN, and a NaN distance poisoned every lamp term */, sky }));
 let n = vec4(c, col.a);
 let dofT = false; /* the DoF node renders into its own texture */
 if (q.dof && isCam) {
  const fd = uniform(15).onRenderUpdate(() => (fd.value = S.cam.focus));
  /* the blur circle follows the lens as a uniform: it was a number read at build, so every focal length or f-stop built a new pipeline (a shader build per step of
     a lens slider) and a focus change did not reach it at all */
  const coc = uniform(0).onRenderUpdate(() => (coc.value = cocPx(S.cam.focal, S.cam.fStop, S.cam.focus, renderer.domElement.width)));
  let t0 = 0;
  /* the velocity is this frame's motion: the shutter's share of it is shutter / frame time. A fixed 30 fps assumed it, and Live, slower than that while the camera moves, smeared each frame's larger motion several times longer than the shutter */
  const sh = uniform(0).onRenderUpdate(() => {
   const t = performance.now();
   if (t - t0 < 4) return; /* a second draw of this graph in the same frame (warm-up, a mirror) measured a near-zero frame time: full blur */
   /* shot(): the shutter belongs to the shot, so it shows while the timeline plays. A camera moved by hand smeared every frame: snow dragged through the trees, streaks along the move */
   sh.value = shot() && S.cam.mbPrev !== false ? S.cam.shutter / Math.max(1 / 120, (t - t0) / 1000) : 0;
   t0 = t;
  });
  const cf = camFx({ cam, colorNode: rtt(n), depthNode: dp, velocityNode: vel.sample(screenUV).xy.mul(vec2(0.5, -0.5)) /* the MRT velocity is an NDC delta (TRAA converts it the same way) */, focusDist: fd, shutter: sh, fps: 1, samples: 12, coc, useDof: () => lqDof(renderer.domElement.width), own });
  dofT = !!cf.getTextureNode; /* camFx returns the bare motion blur graph when the DoF gate is off */
  n = vec4(cf.rgb, col.a);
 }
 /* bloom + lamp glare: with TRAA on they read the RESOLVED frame (below, after sharpen / fog blur): on the jittered frame a sub-pixel lamp was hit in only some jitter frames and its whole halo pulsed, which TRAA's small variance box could not hold. TRAA off (quick render): in the unresolved frame as before */
 const addBloom = src => {
  /* only true highlights (sun disk and glints, ice / water speculars): the threshold is a post-exposure luminance (LQT.bloomT), well above exposed snow white, with a wide soft knee */
  /* lamp glare (q.glare, the art setting 'Lamp glare' > 0): a wider, stronger bloom (the veiling halo) plus a faint 6-ray star; the default path is unchanged */
  const gA = uniform(0).onRenderUpdate(() => (gA.value = S.art.glare ?? 0));
  const bl = q.glare ? bloom(src, LQT.bloomK.add(gA.mul(LQT.glowK)), float(0.2).add(gA.mul(LQT.glowR)), LQT.bloomT.div(EXP)) : bloom(src, LQT.bloomK, 0.2, LQT.bloomT.div(EXP));
  own.push(bl);
  bl.setResolutionScale(Math.min(1, 0.5 / (q.fxy ?? 1))); /* the bloom keeps the settled size in pixels: its blur widths are texel counts, so on the smaller moving frame the halo had another size on screen and changed when the camera stopped */
  bl.smoothWidth = LQT.bloomKnee.div(EXP);
  let add = bl.rgb;
  if (q.glare) add = add.add(lampStar(bl, cam).sample(screenUV).rgb.mul(gA.mul(LQT.starK)));
  return add;
 };
 if (q.bloom && q.traa === false) {
  if (!dofT) n = convertToTexture(n); /* perf-live: without the camera effects n is still the whole composite graph, which the bloom's bright pass re-ran at half size: evaluate it once */
  n = vec4(n.rgb.add(addBloom(n)), n.a);
 }
 let ta = null;
 const DT = uniform(0.0005); /* the TRAA disocclusion threshold as a uniform, so a seeded frame can switch the test off without a rebuild */
 let seeded = false; /* the frame after a seed: DT is off for it */
 let ramp = 0; /* frames since a seed or restart: the current frame's weight is floored at 1/(ramp+3) for RAMP frames, a running mean, so the other pipeline's softer image (or a raw jittered restart) is gone in ~8 frames; at the fixed 5% the seed still made up 2/3 of the image 8 frames later (ghosted edges, a slow sharpen-up after every stop) */
 /* q.traa false (quick render): the app jitters the camera itself and averages the frames, TRAA would overwrite that jitter with its own */
 if (q.traa !== false) {
  ta = n = traa(rtt(n), depth, vel, cam);
  own.push(ta);
  /* three's setViewOffset sets cam.aspect to the drawing buffer's aspect, which a smaller pane kept for the rest of the frame (squeezed): put the pane's aspect back, the view offset (jitter) stays on */
  const so = ta.setViewOffset.bind(ta);
  ta.setViewOffset = (w, h) => {
   const a = cam.aspect;
   so(w, h);
   cam.aspect = a;
   cam.updateProjectionMatrix();
  };
  ta.depthThreshold = DT; /* the disocclusion threshold as a uniform, so a seeded frame can switch the test off without a rebuild */
  n.useSubpixelCorrection = LQTA.sub;
  n.maxVelocityLength = LQTA.maxV;
 }
 const SHC = 8; /* sharpen Laplacian compression: lap / (1 + |lap| * SHC) */
 if (q.sharpen || q.fogblur) {
  /* one texture for both: thick fog spreads a far object's image as well as fading it (the blur's own copy of the frame cost ~48 ms on Hill Line, as the extra pass re-ran upstream work), then a light sharpen that fades with fog */
  const t = n === ta ? ta.getTextureNode() : convertToTexture(n); /* perf-live: TRAA already resolves into a texture; convertToTexture copied it into another full-size one first */
  const px = vec2(1).div(screenSize);
  /* sharpen in a compressed domain x / (1 + x), then back: on linear HDR a highlight's neighbours went black in a ring */
  const tm = x => x.div(x.add(1));
  const tS = o => tm(t.sample(screenUV.add(o)).rgb);
  const n0 = tS(vec2(px.x, 0));
  const n1 = tS(vec2(px.x.negate(), 0));
  const n2 = tS(vec2(0, px.y));
  const n3 = tS(vec2(0, px.y.negate()));
  const nb = n0.add(n1).add(n2).add(n3);
  const c0 = tm(t.sample(screenUV).rgb);
  const cc = q.fogblur ? fogBlur({ tex: t, sAt: uv => fogAt(uv, true).T.oneMinus(), s0: T.oneMinus(), radius: LQT.fbr, taps: 8, rot01: LQN0 /* a fixed pattern: this blur runs after TRAA, so a rotation that changed every frame was never averaged and thick fog shimmered on a still camera */ }) : t.sample(screenUV).rgb;
  const ct = tm(cc);
  /* the sharpen stays inside its 5 taps' range (AMD RCAS's limiter): unclamped below, it drew dark rims along every trunk and twig (halo p95 11-20 levels on Forest Path) that also flickered as TRAA's jitter moved the edge; the top clamp also stops y near 1 inverting to ~1e4 */
  const lo = min(min(min(n0, n1), min(n2, n3)), c0).min(ct);
  const hi = max(max(max(n0, n1), max(n2, n3)), c0).max(ct);
  const lap = ct.mul(4).sub(nb); /* the Laplacian is compressed (SHC): a thin bright edge has a huge one, and amplified it flickered with TRAA's jitter */
  const y = ct.add(lap.mul(LQT.sharp.mul(T.mul(T))).div(lap.abs().mul(SHC).add(1))).clamp(lo, hi);
  n = q.sharpen ? vec4(y.div(float(1).sub(y).max(1e-4)), 1) : vec4(cc, 1); /* sharpen 0.1 and fades with fog (T^2): Render (denoised) has about half Live's edge energy on Forest Path (mean |dx| 1.45 vs 2.98 at 0.25), and fogged plants read soft there */
 }
 if (q.bloom && q.traa !== false) n = vec4(n.rgb.add(addBloom(ta.getTextureNode())), n.a); /* resolved frame in, added once after sharpen / fog blur: the tone map, exposure and the lin() output all come after it, as before */
 const op = pass(overlay, cam);
 own.push(op);
 const ov = op.getTextureNode();
 rp.outputColorTransform = false;
 const dN = mix(LQN0, LQN, LQT.dzT);
 const dz = dN.add(fract(dN.mul(7.13).add(0.37))).sub(1).div(255); /* ~1 level of triangular dither after the sRGB encode: the 8-bit canvas stepped the smooth fog and sky gradients into visible contour bands (the tracer's noise dithers them) */
 const OUT = [mix(renderOutput(n).add(vec4(vec3(dz), 0)), renderOutput(ov, THREE.NoToneMapping), ov.a), mix(n, ov, ov.a)];
 rp.outputNode = OUT[0];
 const hist = () => ta?._historyRenderTarget?.setSize(1, 1); /* TRAA sees a size change next frame and refills its history from this frame */
 let pu = false; /* the probes have run for this pipeline since it last drew (main.js restarts a pipeline it switches to) */
 let pr = false; /* the probes were first filled after the last frame: drop the TRAA history (flat ambient) before the next */
 let sf = null; /* the pipeline this one was last seeded from, until its probes have refilled */
 const restart = () => {
  hist();
  pu = false;
  sf = null;
  ramp = 1;
 };
 /* copy the other pipeline's resolved TRAA history, resampled to this buffer and frame fit, into this one's (one frame with the disocclusion test off: the
    history depth is from the other size; the velocity reprojects it and the variance clip keeps it honest) */
 let dead = false;
 const seedFrom = from => {
  const z = renderer.getDrawingBufferSize(new THREE.Vector2());
  ta.setSize(z.x, z.y);
  const Q = seedQ();
  Q.t.value = from.ta._historyRenderTarget.texture;
  Q.k.value.set(ta.fit[0] / from.ta.fit[0], ta.fit[1] / from.ta.fit[1]);
  const rt = renderer.getRenderTarget();
  renderer.setRenderTarget(ta._historyRenderTarget);
  Q.q.render(renderer);
  renderer.setRenderTarget(rt);
  Q.t.value = Q.t0;
  DT.value = 1e9;
  seeded = true;
  ramp = 1;
 };
 return {
  fx,
  /* lin(true): linear, untone-mapped output, for a pane that draws it into a target which the canvas output pass then tone maps and encodes once */
  restart,
  /* a real camera cut: the fog grid's history is from the old view too (a still / moving switch keeps it, its reset flashed the grain) */
  cut: () => {
   restart();
   fx?.reset?.();
  },
  ta,
  fit: (x, y) => ta && ((ta.fit[0] = x), (ta.fit[1] = y)) /* drawing buffer / frame, traa.js */,
  /* a still / moving pipeline switch (main.js LQM.seed): start this pipeline's TRAA history from the image the other one just showed (see seedQ), not from
     its own raw jittered frame. No TRAA (quick render) or no usable source: restart */
  seed: from => {
   if (!ta || from?.dead || !(from?.ta?._historyRenderTarget?.width >= 4)) return restart(); /* a disposed source's history targets are freed (dead): start from the own one */
   seedFrom(from);
   pu = !!(q.probeStore && probes?.warm()); /* shared probes (q.probeStore) hold the other pipeline's last frame: warm, no refill. Own probes are from the last time this one drew, at another view: they refill after this frame, as on a restart */
   sf = from; /* and the history drop that refill asks for (pr) re-seeds from the same image instead, else the seed lasted one frame */
  },
  lin: on => rp.outputNode !== OUT[+on] && ((rp.outputNode = OUT[+on]), (rp.needsUpdate = true)),
  render: () => {
   BGF.value = fcK(cam.position.y); /* the same factors as FC */
   BGD.value = fx && FXT.sky > 0 ? 0 : fogDk(); /* the froxel path fogs sky pixels itself (fx.apply): the sky column's haze counted twice */
   BGS.value = 1;
   fx?.update(cam);
   vf?.update(cam);
   if (pr) (sf ? seedFrom(sf) : hist()), (sf = null); /* after a seeded switch the other pipeline has not drawn since: its image is still the right start */
   pr = false;
   /* first GI frame of this pipeline (or after a still / moving switch): the probes read the buffers of a frame that was drawn (an update before it read a never-drawn G-buffer), so this frame draws, the probes fill after it, and the next one starts a fresh TRAA history, else TRAA kept the flat ambient. A second draw in the same frame would not help: the passes and TRAA update once per node frame */
   if (probes && giReady() && !pu) pr = true;
   if (ta) {
    ta.minWeight.value = ramp && ramp <= RAMP ? 1 / (ramp + 3) : 0; /* the seed counts as 3 frames */
    ramp = ramp && ramp <= RAMP ? ramp + 1 : 0;
   }
   try {
    rp.render();
   } catch (e) {
    cam.clearViewOffset(); /* TRAA jitters the camera before the draw and clears it after: a draw that threw left the editor and the tracer a sub-pixel off */
    throw e;
   } finally {
    if (seeded) (DT.value = 0.0005), (seeded = false); /* the seeded frame is drawn (else a failed frame left the disocclusion test off for good): the test is back on */
    /* the editor panes must not inherit Live's background fog (in finally: a throwing draw left it on them) */
    BGF.value = 1;
    BGD.value = 1;
    BGS.value = 0;
   }
   if (probes && giReady()) {
    probes.update();
    pu = true;
   } /* after the frame: it reads this frame's buffers, not the last one's (stale after a still / moving pipeline switch) */
  },
  get dead() {
   return dead;
  },
  dispose: () => {
   dead = true;
   BGF.value = 1;
   BGD.value = 1;
   BGS.value = 0;
   vf?.dispose();
   if (fx) fxPut(cam, q.fxy ?? 1);
   probes?.dispose();
   rp.dispose?.();
   /* the scene / overlay passes, SSGI, SSR, bloom, DoF, TRAA and convertToTexture nodes own render targets that RenderPipeline.dispose leaves behind: every lens or canvas-width change leaked a set (render targets 60 -> 293 over 6 scene loads) */
   const seen = new Set(),
    st = [...OUT];
   while (st.length) {
    const x = st.pop();
    if (!x || seen.has(x)) continue;
    seen.add(x);
    if (Object.values(x).some(v => v?.isRenderTarget)) x.dispose();
    st.push(...(x.getChildren?.() ?? []));
   }
   setTimeout(() => own.forEach(n => n.dispose())); /* a task later: seed() still reads this pipeline's last image for the frame that replaces it; the DoF's own blur targets are only reachable from here */
  }
 };
}
