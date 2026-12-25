/* The baked sky view of the macro terrain in the renderer (the bake itself is skyview.js, run by the macro worker, mx.sky): one byte a texel at 10 m, mips, terrain only.
   Live lit every macro point as if it saw the whole sky (the GI cache has no probe past ~250 m and falls back to the open sky, the environment / hemisphere light do the same), so gullies and
   valleys came out flat where Render darkens them by itself. Here the factor goes on the SKY and BOUNCED light only, never the direct sun:
     - the macro chunks carry it per vertex ('sky' attribute, filled on the main thread from the pyramid at the vertex spacing: the 5 m near chunks read the 10 m grid, a 80 m far vertex the 80 m mip),
       so the ground material reads no new sampler (its 16 are tight: shTex, grTex and fnTex have no free channel);
     - the window ground and the other macro meshes read the byte texture (skyTex), they have the room;
     - on the material it is aoNode (env + hemisphere light, the Live pass without GI) and material.lqSky (a node the Live pipeline reads into the diffuse target's alpha, live/pipe.js: the screen-probe
       GI is albedo x irradiance there, and the factor multiplies that irradiance with the multi-bounce curve on the albedo, so snow in a gully takes light back from the snow round it and does not go grey).
   skyK fades in over FADE ms once the worker has the grid (1 until then = no occlusion) and is 0 with globalThis.fs.noSkyBake (the before / after pictures).
   Never in the path tracer (tr): it traces the sky itself. */
import * as THREE from 'three/webgpu';
import { texture, vec2, vec3, float, uniform, mix, smoothstep, varying, positionWorld, max, textureLoad, ivec2 } from 'three/tsl';
import { skyPyramid, skyAt } from './skyview.js';
import { HALF } from './height.js';
import { onSky, macro } from './world.js';
import { S } from '../state.js';
import { FE, coverAt } from './farEdge.js';

export const SK = {
 mean: 0.93, /* the world's mean sky view (macro-skyview-check: 0.929), what the ring past 5 km uses */
 fade: 1200, /* ms from the grid arriving to the whole factor */
 window: 0.5, /* strength inside the 450 m window: its probes already see the window's own geometry */
 steepCut: 0.35, /* the steep-face shade (chunks.js slopeF / steepK) stood in for sky occlusion: its depth is cut by this share where the bake is on */
 ribCut: 0.5, /* the gully (rib) factor in lightK: cut by this share */
};
let pyr = null, tex = null, t0 = 0, ready = false;
const skyTexture = () => {
 if (tex) return tex;
 const n = 1001, a = new Uint8Array(n * n).fill(255);
 tex = new THREE.DataTexture(a, n, n, THREE.RedFormat, THREE.UnsignedByteType);
 tex.minFilter = THREE.LinearMipmapLinearFilter;
 tex.magFilter = THREE.LinearFilter;
 tex.generateMipmaps = true;
 tex.wrapS = tex.wrapT = THREE.ClampToEdgeWrapping;
 tex.needsUpdate = true;
 return tex;
};
export const skyReady = () => ready;
const subs = new Set();
export const onSkyBake = fn => (subs.add(fn), () => subs.delete(fn));
onSky(sky => {
 ready = !!sky;
 pyr = sky ? skyPyramid(sky) : null;
 if (sky) {
  const t = skyTexture();
  if (t.image.width === sky.n) { t.image.data.set(sky.v); t.needsUpdate = true; if (texP) texP.needsUpdate = true; } else console.warn('sky view grid size', sky.n);
  t0 = performance.now();
 }
 subs.forEach(f => f(!!sky));
});
/* 0 until the grid is there, then 0 to 1 over SK.fade ms; 0 with fs.noSkyBake */
let kNow = 0;
const kOf = () => (globalThis.fs?.noSkyBake || !ready ? 0 : Math.min(1, (performance.now() - t0) / SK.fade));
export const skyKnum = () => (kNow = kOf());
export const skyK = uniform(0).onRenderUpdate(() => (skyK.value = skyKnum()));
/* the sky share of the light now (sky + bounce against sun), for colour factors that cannot split direct and indirect (macroLit users) */
export const skyShare = uniform(0.35).onRenderUpdate(() => {
 const sun = S.sun?.visible === false ? 0 : (S.sun?.intensity ?? 1), sky = S.sky?.intensity ?? 1;
 skyShare.value = Math.min(0.9, Math.max(0.1, sky / Math.max(0.05, sky + sun * 1.6)));
});
/* JS: the sky view (0..1) at macro grid coordinates x, z (metres from the centre of the 10 km world) with vertex spacing sp; 1 without a grid */
export const skyVis = (x, z, sp = 0) => (pyr ? skyAt(pyr, x, z, sp, HALF) : 1);
/* fill a chunk's per-vertex attribute: pos = scene xyz of NV vertices, (wx, wz) = scene -> macro grid offset, sp = vertex spacing (m) */
export function fillSkyAttr(out, pos, wx, wz, sp) {
 for (let p = 0; p < out.length; p++) out[p] = skyVis(pos[p * 3] + wx, pos[p * 3 + 2] + wz, sp);
}
/* TSL: the byte texture at macro grid coordinates (x, z nodes) */
export const skyTexAt = (gx, gz) => texture(skyTexture()).sample(vec2(gx.add(HALF).div(10).add(0.5).div(1001), gz.add(HALF).div(10).add(0.5).div(1001))).r;
/* the same bytes read point by point (nearest filter, no sampler), blended by hand: for the window ground, whose shader sits at the 16 sampler limit. One sampler more and the graphics card
   refuses the whole material: the window ground silently was not drawn, and the macro ground 3 m under it showed */
let texP = null;
export const skyTexPoint = (gx, gz) => {
 if (!texP) {
  texP = new THREE.DataTexture(skyTexture().image.data, 1001, 1001, THREE.RedFormat, THREE.UnsignedByteType);
  texP.minFilter = texP.magFilter = THREE.NearestFilter;
  texP.needsUpdate = true;
 }
 const u = gx.add(HALF).div(10).clamp(0, 999.99), v = gz.add(HALF).div(10).clamp(0, 999.99), i = u.floor(), j = v.floor(), fx = u.sub(i), fz = v.sub(j),
  at = (a, b) => textureLoad(texP, ivec2(i.add(a), j.add(b))).r;
 return mix(mix(at(0, 0), at(1, 0), fx), mix(at(0, 1), at(1, 1), fx), fz);
};
/* multi-bounce on the albedo (Jimenez et al. 2016, the same curve live/filament.js multiBounceAO uses): a bright surface takes the light of its surroundings back, so snow in a gully stays white */
export const multiBounce = (v, albedo) => {
 const a = albedo.mul(2.0404).sub(0.3324), b = albedo.mul(-4.7951).add(0.6417), c = albedo.mul(2.7552).add(0.6903);
 return max(v, v.mul(a).add(b).mul(v).add(c).mul(v));
};
/* the occlusion node of a material: s = the raw sky view (node, 1 = open), albedo a scalar node, strength 0..1. Returns { occ: what the pipeline and aoNode use (1 open), raw } */
export const skyOcc = (s, strength = 1) => mix(float(1), s, skyK.mul(strength));
/* a colour factor for meshes lit by macroLit (rocks, ribbons): the sky share of the light is darkened by the sky view at the mesh's xz, the sun share is not */
export const skyLitFactor = (wxu, wzu) => {
 const gx = positionWorld.x.add(wxu), gz = positionWorld.z.add(wzu), s = skyOcc(skyTexAt(gx, gz));
 return float(1).sub(float(1).sub(s).mul(skyShare));
};

/* far trees and impostors: the sky view at the tree's base (one sample per instance, from its world position) darkens the sky share of the light, most at the base (trunk, lower crown) and not at all at the top: hv = height fraction 0..1 of the card pixel */
const offX = uniform(0).onRenderUpdate(() => (offX.value = macro.world?.wx ?? 0)), offZ = uniform(0).onRenderUpdate(() => (offZ.value = macro.world?.wz ?? 0));
/* the window ground's sky occlusion (chunks.js groundNodes lqSky) at a scene position, for things laid on that ground */
export const groundSky = P => skyOcc(skyTexPoint(P.x.add(offX), P.z.add(offZ)), SK.window);
export const treeSky = (base, hv) => {
 const s = skyOcc(skyTexAt(base.x.add(offX), base.z.add(offZ)));
 return float(1).sub(float(1).sub(s).mul(skyShare).mul(float(1).sub(hv.mul(0.7).clamp(0, 1))));
};

/* The snow's bounce on a conifer crown (the same in the near meshes, the middle level and the far cards, so nothing jumps at the hand-over). A needle on a vertical surface sees half sky and half snow lit by that sky:
   the snow adds snowAlbedo x 0.5 x the sky light x the sky view there, as an emissive term of the crown's own albedo (no sun in it: the sunlit side gains only this much). 0 outside the 10 km world (FE.on): the city, other scenes and bare ground
   keep their result exactly. Part of it is neutral (needles scatter grey off their sheen, so the green of the lit crown thins towards the traced picture's grey). */
const BOUNCE = 0.8 * 0.5, GREY = 0.6, CLOSED = 0.6; /* GREY: the bounce is nearly neutral (thins the green of the lit crown); CLOSED: how much of the bounce a low branch loses inside a fully closed stand */
const bounceK = uniform(0).onRenderUpdate(() => (bounceK.value = FE.on.value * BOUNCE * S.sky.intensity));
/* hv = 0..1 height in the crown (far cards: the card's v; near and middle meshes: metres over the foot / 22). Low branches in a closed stand lose CLOSED of the bounce (they look up at crowns, not at snow lit by the open sky), tree tops
   and edge trees (cover < 1 there) keep it. The same rule in all three levels. */
export const crownBounce = (alb, hv) => {
 const l = alb.dot(vec3(0.2126, 0.7152, 0.0722)),
  /* per vertex, not per pixel (the stand hardly changes inside one crown): the sky view and the cover, both by texel loads (no sampler) */
  ctx = varying(vec2(skyTexPoint(positionWorld.x.add(offX), positionWorld.z.add(offZ)), coverAt(positionWorld.xz))),
  cover = smoothstep(0.25, 0.85, ctx.y),
  closed = float(1).sub(cover.mul(CLOSED).mul(float(1).sub(smoothstep(0.35, 0.9, hv))));
 return mix(alb, vec3(l), GREY).mul(ctx.x.mul(bounceK)).mul(closed);
};
