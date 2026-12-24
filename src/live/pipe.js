// Live preview pipeline: scene MRT (fog-free) -> AO (SSGI) + GI (DDGI cache + screen probes, SSGI as fallback) -> SSR blend (water / ice)
// -> froxel fog (sun shafts, height falloff) -> DOF + motion blur -> bloom -> TRAA -> light sharpen -> overlay mix.
// Follows three.js r187 examples webgpu_postprocessing_ssgi / ssr / traa (MIT, three.js authors).
import * as THREE from 'three/webgpu';
import { texture, pass, mrt, output, normalView, diffuseColor, velocity, roughness, packNormalToRGB, unpackRGBToNormal, sample, vec2, vec3, vec4, mix, smoothstep, renderOutput, screenUV, screenSize, uniform, float, exp, dot, normalize, getViewPosition, convertToTexture, fract, frameId, projectionDepth, screenCoordinate, materialAlphaTest, reflect, positionView, min, max } from 'three/tsl';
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
import { FB0, FTOP, FKK, FOGD, FOGC, FOGH, FOGK, BGF, BGD, BGS } from '../fog.js';
import { S } from '../state.js';

/* tuning handles (console: (await import('/src/live/pipe.js')).LQT.giMax.value = ...). volAdd / volSub only act in the volFog fallback (q.froxel false) */
export const LQE = { env: 0 }; /* env light scale while the probe GI runs: 0, the probes carry the sky light (sky radiance on misses); the specular sky reflection comes back in the SSR blend, weighted by the probe sky visibility */
/* per-pixel temporal noise threshold: alphaTestNode of the cards in Live, so TRAA resolves soft edges like the tracer's stochastic alpha (three r187 has no alphaHash on node materials) */
const LQN0 = fract(float(52.9829189).mul(fract(screenCoordinate.x.mul(0.06711056).add(screenCoordinate.y.mul(0.00583715))))); /* the same, without the per-frame step */
const LQN = fract(float(52.9829189).mul(fract(screenCoordinate.x.mul(0.06711056).add(screenCoordinate.y.mul(0.00583715)))).add(float(frameId.mod(4096)).mul(0.6180339887)));
/* the tracer reads the needle alpha unfiltered (nearly 0 or 1), the raster reads a mip chain whose edge pixels are fractions: a threshold spread over 0..1 turns those fractions into a thin see-through crown. The threshold dithers around the 0.5 cut by +-band/2 instead (band 1 = the full 0..1 spread) */
export const LQB = uniform(0); /* 0: near cards cut at a fixed 0.5 (was 0.25 of spread). The per-frame spread re-rolled which edge pixels of every near needle card were kept, and TRAA's neighbourhood clip let it through: half of the still-camera edge flicker on Forest Path (tools/live-audit/passes.py: edge flips 3.4% -> 1.8%). Far cards keep the full spread, their coverage needs it */
export const LQD = { near: uniform(15), far: uniform(60), c: uniform(0.25), t: uniform(1) }; /* t: 1 = the far cards' threshold re-rolls every frame, 0 = a fixed screen pattern (TRAA's jitter still moves the card under it) */ /* c: the far threshold's centre. Mips average the needles' soft alpha down below the tracer's full-res coverage, so 0.25 matched Render's crown coverage on sunny Hill Line (0.5 gave half) */ /* card distance (m) over which the threshold spread widens from LQB to the full 0-1 */
const lqS = smoothstep(LQD.near, LQD.far, positionView.z.negate());
export const LQA = mix(float(0.5), LQD.c, lqS).add(mix(LQN0, LQN, LQD.t).sub(0.5).mul(mix(LQB, 1, lqS))); /* far off, mip-averaged needle alpha (~.1-.3) failed every threshold near .5 and far spruce read as bare stems: a 0-1 spread keeps each pixel with odds = coverage, as the tracer's stochastic alpha does (near cards keep the tight spread) */ /* interleaved gradient noise (Jimenez 2014) + golden-ratio step per frame: each pixel's threshold sequence is equidistributed, so TRAA's history converges in a few frames (white per-frame noise never did: the needles crawled on a still camera) */
const RAMP = 14;
export const LQTA = { sub: true, maxV: 128 }; /* TRAA build settings (read when a pipeline is built): sub, three's subpixel correction (raises the current-frame weight by up to .25 under sub-pixel motion); maxV, pixels of motion at which history is dropped */
export const LQT = { fbr: uniform(0.01), volAdd: uniform(0.2), volSub: uniform(0.3), giMax: uniform(4), giK: uniform(1), bloomT: uniform(3), bloomK: uniform(0.04), bloomKnee: uniform(1.5), sharp: uniform(0.1), fogAmb: uniform(1), ssrK: uniform(1), fxK: uniform(1), dzT: uniform(0) }; /* dzT: 0 = the output dither is a fixed screen pattern, 1 = it changes every frame. Per frame it made every pixel of a still view shimmer by a level (flat temporal noise 0.56 -> 0.22, edge flips -25%); fixed, it still breaks the 8-bit gradients into grain */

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
const FXS = new Map();
const fxGet = (cam, mk) => {
 let e = FXS.get(cam);
 if (!e) FXS.set(cam, (e = { fx: mk(), n: 0 }));
 e.n++;
 return e.fx;
};
const fxPut = cam => {
 const e = FXS.get(cam);
 if (e && !--e.n) e.fx.dispose(), FXS.delete(cam);
};
/* whether this lens blurs anything at this frame width: asked every frame, the blur's passes are skipped while it says no (camfx.js) */
const lqDof = w => dofOn(S.cam.focal, S.cam.fStop, S.cam.focus, w);
export function lqPipe({ renderer, scene, overlay, cam, sun, q, isCam = false, gi = null, giReady = () => false, sky: SK = null }) {
 const rp = new THREE.RenderPipeline(renderer);
 const sp = pass(scene, cam);
 const own = [sp]; /* nodes with render targets of their own: RenderPipeline.dispose only frees its last quad, so each rebuild (lens, size, a setting) left ~20 full-size targets on the GPU */
 sp.setMRT(
  mrt({
   output,
   diffuseColor: vec4(diffuseColor.rgb, materialAlphaTest.greaterThan(0).select(1, 0)) /* a: thin foliage card (alpha-tested), lit from both sides by the probes */,
   normal: vec4(packNormalToRGB(normalView), smoothstep(0.1, 0.35, roughness).oneMinus().mul(0.8)) /* a: reflection weight, only low roughness (water, ice) reflects; kept in this attachment because 5 would exceed 32 bytes per sample */,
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
 const vel = sp.getTextureNode('velocity');
 const nrm = sp.getTextureNode('normal');
 const normal = sample(uv => unpackRGBToNormal(nrm.sample(uv)));
 const camP = uniform(new THREE.Vector3()).onRenderUpdate(() => camP.value.setFromMatrixPosition(cam.matrixWorld));
 const camM = uniform(new THREE.Matrix4()).onRenderUpdate(() => camM.value.copy(cam.matrixWorld));
 /* Live fog colour: the editor's FOGC dimmed by the diffuse light that gets down through the fog layer to the eye (the tracer lights its fog for real, the editor colour is the unattenuated horizon) */
 const FC = uniform(new THREE.Color()).onRenderUpdate(() => FC.value.copy(FOGC.value).multiplyScalar(ambT(cam.position.y, FXT.kc) * FXT.L * fcA()));
 /* the froxel ambient takes FXT.a of the sky's share of FOGC's light level (sky .8 + sun .57): FC, the colour far surfaces and the grid's tail fade to, takes the same, else snow past the grid stood out as a bright strip on the horizon */
 const fcA = () => (S.sky.intensity * 0.8 * fxA() + S.sun.intensity * 0.57) / Math.max(1e-3, S.sky.intensity * 0.8 + S.sun.intensity * 0.57);
 const EXP = uniform(1).onRenderUpdate(() => (EXP.value = renderer.toneMappingExposure));
 /* the renderer runs a logarithmic depth buffer (view.js): the pass depth texture holds log depth, which projectionDepth turns into the perspective depth that getViewPosition / perspectiveDepthToViewZ expect (the three SSR / SSGI nodes do the same internally) */
 const camN = uniform(cam.near).onRenderUpdate(() => (camN.value = cam.near));
 const camF = uniform(cam.far).onRenderUpdate(() => (camF.value = cam.far));
 const depthP = sample(uv => vec4(projectionDepth(depth.sample(uv).r, camN, camF)));
 const FDl = uniform(0).onRenderUpdate(() => (FDl.value = FOGD.value * fogDk())); /* Live extinction: the editor's FOGD scaled to the tracer's slab */
 /* fog transmittance at a screen uv, same law as fog.js (distance, mean density over the height span), from the depth buffer: the fog blur weighs its taps with it */
 const fogAt = uv => {
  const dpRaw = depth.sample(uv).r;
  const vp = getViewPosition(uv, depthP.sample(uv).r, cam.projectionMatrixInverse);
  const wy = camM.mul(vec4(vp, 1)).y;
  const m = camP.y.add(wy).mul(0.5);
  const hh = camP.y.sub(wy).abs().mul(0.5).max(0.5);
  const a = m.sub(hh).clamp(FB0, FTOP);
  const b = m.add(hh).clamp(FB0, FTOP);
  const xx = b.sub(a).mul(FKK).max(1e-5);
  const od = exp(a.sub(FB0).mul(FKK).negate()).mul(b.sub(a)).mul(float(1).sub(exp(xx.negate())).div(xx)).div(hh.mul(2));
  const sky = dpRaw.greaterThanEqual(0.9999).select(1, 0);
  return { vp, sky, len: vp.length(), od, T: mix(exp(vp.length().negate().mul(FDl).mul(od)), 1, sky) };
 };
 const dp = depthP.sample(screenUV).r;
 const { vp, sky, len, od, T } = fogAt(screenUV);
 let c = col.rgb;
 let aoV = float(1);
 let probes = null;
 let ind = null;
 if (q.gi && gi) {
  probes = screenProbes({ renderer, cam, depthNode: depthP, normalNode: normal, colorNode: col, velocityNode: vel, cache: gi, thinNode: dif.a });
  ind = dif.rgb.mul(probes.node.mul(LQT.giK).min(LQT.giMax)).mul(sky.oneMinus()); /* albedo x irradiance / pi; the scene colour has its env ambient and hemisphere bounce turned down while this runs */
 }
 /* contact shadows take sun light out of the scene colour, which holds only the direct light while the probe GI runs (env and hemisphere are off then): what the sun map already shadowed is not darkened twice */
 if (q.contact && ind) c = c.mul(float(1).sub(contactShadow({ cam, sun, depthP, vp, camN, camF }).mul(sky.oneMinus())));
 if (q.ssgi) {
  const g = ssgi(col, depth, normal, cam);
  own.push(g);
  aoV = g.getAONode();
  g.sliceCount.value = q.ssgiLite ? 1 : 3; /* ssgiLite: the moving pipeline keeps the AO (dropping it brightened every move by ~4 levels and darkened every stop) at a third of the cost */
  g.stepCount.value = q.ssgiLite ? 8 : 12;
  g.resolutionScale = q.scale * 0.5; /* pass-level scale breaks the depth copies, so only the heavy passes scale; half resolution, TRAA hides the upscale */
  const ao = g.getAONode();
  if (ind) c = c.add(ind).mul(multiBounceAO(ao, dif.rgb));
  else c = c.mul(mix(1, ao, T)).add(dif.rgb.mul(g.getGINode().rgb.min(LQT.giMax)).mul(T)); /* old path: the scene colour holds the editor fog, so only the light that survives it is occluded */
 } else if (ind) c = c.add(ind);
 if (q.ssr) {
  const r = ssr(col, depth, normal, { metalnessNode: nrm.a, roughnessNode: nrm.a.div(0.8).oneMinus().mul(0.25).add(0.1) });
  own.push(r);
  r.resolutionScale = q.scale * 0.5;
  r.maxDistance.value = 400; /* default 1 m: only reflects what touches the water; trunks and banks stand tens of metres off */
  r.thickness.value = 0.6;
  /* r.rgb = reflected colour x metalness(weight) x (1 - d/max)^2 x (1 - NoV^2); a = hit distance. Undo the weight and the grazing term, then blend by Schlick (F0 .02) so a dark reflection darkens the water */
  const N = unpackRGBToNormal(nrm.rgb);
  const nov = dot(N, normalize(vp.negate())).abs().clamp(0, 1);
  const fr = float(0.02).add(float(0.98).mul(float(1).sub(nov).pow(5)));
  const refl = r.rgb.div(nrm.a.max(0.05)).div(float(1).sub(nov.mul(nov)).max(0.05));
  const hit = r.a.min(1);
  const rough = nrm.a.div(0.8).oneMinus().mul(0.25).add(0.1);
  /* a miss reflects the sky (the env map is off in Live): sky radiance x haze along the reflected ray x sky visibility, which comes from the probes (their irradiance over the unoccluded sky irradiance) */
  let skyRefl = vec3(0);
  if (SK) {
   const sz = uniform(new THREE.Color()).onRenderUpdate(() => sz.value.copy(SK.zenith).multiplyScalar(SK.k));
   const sh = uniform(new THREE.Color()).onRenderUpdate(() => sh.value.copy(SK.horizon).multiplyScalar(SK.k));
   const skyAt = d => mix(sh, sz, d.y.clamp(0, 1).sqrt()).mul(d.y.lessThan(0).select(0.6, 1));
   const Rw = camM.mul(vec4(reflect(vp.normalize(), N), 0)).xyz.normalize();
   const haze = float(1).sub(exp(FDl.mul(FOGK).mul(FOGH.div(Rw.y.max(1e-3)).min(440)).negate()));
   const Nw = camM.mul(vec4(N, 0)).xyz.normalize();
   const eSky = skyAt(vec3(0, 1, 0)).mul(Nw.y.mul(0.5).add(0.5)).add(sh.mul(Nw.y.negate().mul(0.5).add(0.5)).mul(0.6)); /* hemisphere sky radiance for this normal, unoccluded */
   const lum = x => dot(x, vec3(0.2126, 0.7152, 0.0722));
   const vis = probes ? lum(probes.node).div(lum(eSky).max(1e-3)).clamp(0, 1) : float(1);
   skyRefl = mix(skyAt(Rw), FC, haze).mul(vis);
  }
  const sao = q.ssgi ? SpecularAO_Lagarde(nov, aoV, rough) : float(1);
  const wf = fr.mul(nrm.a.div(0.8)).mul(LQT.ssrK).mul(sao).clamp(0, 1);
  /* the reflected colour is fog-free (the MRT is): fog it over the reflected leg, r.a = the hit's world distance, at the layer's mean density as the sky haze above. Without it trees mirrored in the ice stayed dark speckles where the tracer shows pale haze */
  const rT = exp(FDl.mul(FOGK).mul(r.a.min(440)).negate());
  c = mix(c, mix(skyRefl, mix(FC, refl, rT), hit), wf);
 }
 let vf = null;
 let fx = null;
 if (q.froxel) {
  fx = fxGet(cam, () => froxelFog({ renderer, cam, sun, ambient: new THREE.Color(4 * Math.PI, 4 * Math.PI, 4 * Math.PI) }));
  const fa = mix(FC, c, T);
  const fogged = mix(fa, fx.apply(vec4(c, 1), dp, vec4(fa, 1)).rgb, LQT.fxK); /* c * T + in-scatter at the pixel's depth (sun shafts, ambient), T = the editor law; fxK 0 = the editor's plain haze (A/B handle) */
  const tK = uniform(1).onRenderUpdate(() => (tK.value = S.fog.on ? FXT.tf : FXT.air)); /* fog off (clear air, fog.js AIR): past the grid the height-limited law left ridges above the thin air layer dark at the horizon, where the tracer fades them out; FXT.air x on the tail only matches it (calibrated on Forest Path; nearer hills inside the grid keep the grid's fog) */
  const te = exp(len.sub(FAR).max(0).negate().mul(FDl).mul(od).mul(tK)); /* the grid ends at FAR: past it the old law carries on, so far hills melt into the haze as in the editor */
  const skF = uniform(1).onRenderUpdate(() => (skF.value = FXT.sky)); /* sky pixels go through the froxel fog too: the tracer's view rays cross the fog layer on the way to the sky, so the sky above the haze dims toward the fog's own light (FXT.sky 0 = the old unfogged sky) */
  c = mix(mix(fogged, FC, float(1).sub(te).mul(sky.oneMinus())), c, sky.mul(skF.oneMinus()));
 } else if (q.vol) {
  vf = volFog({ scene, camera: cam, sun, depthNode: dp }); /* perspective depth (as the froxel path gets): the volume material runs linearDepth() on it, the raw log depth marched the rays to the wrong distance */
  const haze = T.oneMinus().mul(sky.oneMinus());
  c = c.sub(FOGC.mul(haze).mul(LQT.volSub)).add(vf.node.rgb.mul(LQT.volAdd)); /* fallback: the editor haze is on, the volume replaces part of it and adds the sun shafts */
 }
 let n = vec4(c, col.a);
 if (q.dof && isCam) {
  const fd = uniform(15).onRenderUpdate(() => (fd.value = S.cam.focus));
  /* the blur circle follows the lens as a uniform: it was a number read at build, so every focal length or f-stop built a new pipeline (a shader build per step of
     a lens slider) and a focus change did not reach it at all */
  const coc = uniform(0).onRenderUpdate(() => (coc.value = cocPx(S.cam.focal, S.cam.fStop, S.cam.focus, renderer.domElement.width)));
  let t0 = 0;
  /* the velocity is this frame's motion: the shutter's share of it is shutter / frame time. A fixed 30 fps assumed it, and Live, slower than that while the camera moves, smeared each frame's larger motion several times longer than the shutter */
  const sh = uniform(0).onRenderUpdate(() => {
   const t = performance.now();
   sh.value = S.cam.shutter / Math.max(1 / 120, (t - t0) / 1000);
   t0 = t;
  });
  n = vec4(camFx({ cam, colorNode: rtt(n), depthNode: dp, velocityNode: vel.sample(screenUV).xy.mul(vec2(0.5, -0.5)) /* the MRT velocity is an NDC delta (TRAA converts it the same way) */, focusDist: fd, shutter: sh, fps: 1, samples: 12, coc, useDof: () => lqDof(renderer.domElement.width), own }).rgb, col.a);
 }
 if (q.bloom) {
  /* only true highlights (sun disk and glints, ice / water speculars): the threshold is a post-exposure luminance (LQT.bloomT), well above exposed snow white, with a wide soft knee */
  const bl = bloom(n, LQT.bloomK, 0.2, LQT.bloomT.div(EXP));
  own.push(bl);
  bl.smoothWidth = LQT.bloomKnee.div(EXP);
  n = vec4(n.rgb.add(bl.rgb), n.a);
 }
 const ta = (n = traa(rtt(n), depth, vel, cam));
 own.push(ta);
 const DT = uniform(0.0005); /* the TRAA disocclusion threshold as a uniform, so a seeded frame can switch the test off without a rebuild */
 ta.depthThreshold = DT;
 let seeded = false;
 let ramp = 0; /* frames since a seed or restart: the current frame's weight is floored at 1/(ramp+3) for RAMP frames, a running mean, so the other pipeline's softer image (or a raw jittered restart) is gone in ~8 frames; at the fixed 5% the seed still made up 2/3 of the image 8 frames later (ghosted edges, a slow sharpen-up after every stop) */
 n.useSubpixelCorrection = LQTA.sub;
 n.maxVelocityLength = LQTA.maxV;
 if (q.sharpen || q.fogblur) {
  /* one texture for both: thick fog spreads a far object's image as well as fading it (the blur's own copy of the frame cost ~48 ms on Hill Line, as the extra pass re-ran upstream work), then a light sharpen that fades with fog */
  const t = rtt(n);
  const px = vec2(1).div(screenSize);
  const [e, w, s, nn] = [vec2(px.x, 0), vec2(px.x.negate(), 0), vec2(0, px.y), vec2(0, px.y.negate())].map((o) => t.sample(screenUV.add(o)).rgb);
  const nb = e.add(w).add(s).add(nn);
  const c0 = t.sample(screenUV).rgb;
  const lo = min(min(min(e, w), min(s, nn)), c0);
  const hi = max(max(max(e, w), max(s, nn)), c0); /* the sharpen stays inside its 5 taps' range (AMD RCAS's limiter): unclamped, it drew bright/dark rims along every trunk and twig (halo p95 11-20 levels on Forest Path) that also flickered as TRAA's jitter moved the edge */
  const cc = q.fogblur ? fogBlur({ tex: t, sAt: uv => fogAt(uv).T.oneMinus(), s0: T.oneMinus(), radius: LQT.fbr, taps: 8, rot01: LQN0 /* a fixed pattern: this blur runs after TRAA, so a rotation that changed every frame was never averaged and thick fog shimmered on a still camera */ }) : t.sample(screenUV).rgb;
  n = q.sharpen ? vec4(cc.add(cc.mul(4).sub(nb).mul(LQT.sharp.mul(T.mul(T)))).clamp(min(lo, cc), max(hi, cc)), 1) : vec4(cc, 1); /* sharpen 0.1 and fades with fog (T^2): Render (denoised) has about half Live's edge energy on Forest Path (mean |dx| 1.45 vs 2.98 at 0.25), and fogged plants read soft there */
 }
 const op = pass(overlay, cam);
 own.push(op);
 const ov = op.getTextureNode();
 rp.outputColorTransform = false;
 const dN = mix(LQN0, LQN, LQT.dzT);
 const dz = dN.add(fract(dN.mul(7.13).add(0.37))).sub(1).div(255); /* ~1 level of triangular dither after the sRGB encode: the 8-bit canvas stepped the smooth fog and sky gradients into visible contour bands (the tracer's noise dithers them) */
 const OUT = [mix(renderOutput(n).add(vec4(vec3(dz), 0)), renderOutput(ov, THREE.NoToneMapping), ov.a), mix(n, ov, ov.a)];
 rp.outputNode = OUT[0];
 return {
  fx,
  /* lin(true): linear, untone-mapped output, for a pane that draws it into a target which the canvas output pass then tone maps and encodes once */
  ta,
  fit: (x, y) => ((ta.fit[0] = x), (ta.fit[1] = y)) /* drawing buffer / frame, traa.js */,
  restart: () => (ta._historyRenderTarget?.setSize(1, 1), (ramp = 1)) /* TRAA sees a size change next frame and refills its history from this frame */,
  /* start from the other pipeline's image (see seedQ); without one, restart */
  seed: from => {
   const src = from?.ta?._historyRenderTarget;
   ramp = 1;
   if (!src || src.width < 4) return ta._historyRenderTarget.setSize(1, 1);
   const z = renderer.getDrawingBufferSize(new THREE.Vector2());
   ta.setSize(z.x, z.y);
   const Q = seedQ();
   Q.t.value = src.texture;
   Q.k.value.set(ta.fit[0] / from.ta.fit[0], ta.fit[1] / from.ta.fit[1]);
   const rt = renderer.getRenderTarget();
   renderer.setRenderTarget(ta._historyRenderTarget);
   Q.q.render(renderer);
   renderer.setRenderTarget(rt);
   Q.t.value = Q.t0;
   DT.value = 1e9;
   seeded = true;
  },
  lin: on => rp.outputNode !== OUT[+on] && ((rp.outputNode = OUT[+on]), (rp.needsUpdate = true)),
  render: () => {
   BGF.value = ambT(cam.position.y);
   BGD.value = fogDk();
   BGS.value = 1;
   if (probes && giReady()) probes.update();
   fx?.update(cam);
   vf?.update(cam);
   ta.minWeight.value = ramp && ramp <= RAMP ? 1 / (ramp + 3) : 0; /* the seed counts as 3 frames */
   ramp = ramp && ramp <= RAMP ? ramp + 1 : 0;
   try {
    rp.render();
   } catch (e) {
    cam.clearViewOffset(); /* TRAA jitters the camera before the draw and clears it after: a draw that threw left the editor and the tracer a sub-pixel off */
    throw e;
   } finally {
    if (seeded) (DT.value = 0.0005), (seeded = false); /* else a failed frame left the disocclusion test off for good */
   }
  },
  dispose: () => {
   BGF.value = 1;
   BGD.value = 1;
   BGS.value = 0;
   vf?.dispose();
   if (fx) fxPut(cam);
   probes?.dispose();
   rp.dispose?.();
   setTimeout(() => own.forEach(n => n.dispose())); /* a task later: seed() still reads this pipeline's last image for the frame that replaces it */
  }
 };
}
