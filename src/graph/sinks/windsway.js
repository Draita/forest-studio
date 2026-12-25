/*
 * sinks/windsway - raster tree sway as a TSL vertex position node, driven by one time uniform (the sink side of atmosphere/windField).
 * The maths is src/graph/lib/windfn.js swayDisp(), written once more in TSL: keep both in step (tools/graph/wind-check.mjs tests the JS one).
 *   applySway(material, on)   sets / clears material.positionNode (clearing = exactly today's material)
 *   bakeTreeWind(tree)        writes the wind attributes (two interleaved attributes (windA, windB); cantilever height H is one uniform, the tallest baked tree) on a treeGeo result: bark b, twigs t, needles l, dead leaves d, cones co, snow s
 *   setWind({ sway, strength, dir, gust, ... }) and windTime.value = seconds  drive it
 * positionNode runs after instancing, so positionLocal is already in the world frame of the instance (trees sway the same way whatever their yaw and phase
 * follows the world position); pivots and levers use positionGeometry (the unscaled tree). Far LODs and the sun shadow pass do not sway; the path tracer
 * renders the static pose (a positionNode is not part of the traced geometry buffers).
 */
import * as THREE from 'three/webgpu';
import { Fn, uniform, float, vec3, attribute, sin, clamp, length, max, fract, dot, step, floor, smoothstep, atan, mod, select, positionGeometry, positionLocal, positionPrevious } from 'three/tsl';
import { SWAY, WIND_DEFAULT } from '../lib/windfn.js';
import { setWindNow } from '../lib/windstate.js';
import { lodC } from '../../gen/lod.js';
import { bakeBark, bakeAttrs, bakeCards, packWind, PACK_STRIDE, WIND_ATTRS } from '../lib/windbake.js';

const TAU = Math.PI * 2;
export const windTime = uniform(0);
/* last frame's windTime (set before windTime advances): the sway of positionPrevious, so velocity (TRAA, motion blur) only sees the per-frame motion */
export const windPrev = uniform(0);
const U = {
 sway: uniform(0),
 dx: uniform(1),
 dz: uniform(0),
 amp: uniform(1),
 freq: uniform(0.3),
 gust: uniform(0.5),
 gustFreq: uniform(0.045),
 scroll: uniform(9),
 shelter: uniform(0),
 H: uniform(15),
 cx: uniform(0),
 cz: uniform(0),
 r0: uniform(0),
 r1: uniform(10),
 a0: uniform(0),
 a1: uniform(360)
};
/* the cantilever height (tallest baked tree) and the sway setting the shader runs with: what the tracer's keyframe poses (sinks/shutter.js) must use too */
export const windH = () => U.H.value;
export const swayValue = () => U.sway.value;
let swayOn = false;
const grassMats = new Set();
/* w: a T.Wind value (atmosphere/windField output); sway: the setting, 0 = off */
export function setWind(w0 = WIND_DEFAULT(), sway = 0) {
 const w = { ...WIND_DEFAULT(), ...w0 };
 setWindNow(w);
 U.sway.value = sway;
 swayOn = sway > 0;
 for (const m of grassMats) applyGrass(m);
 U.dx.value = w.dir[0];
 U.dz.value = w.dir[1];
 U.amp.value = w.amp;
 U.freq.value = w.freq;
 U.gust.value = w.gust;
 U.gustFreq.value = w.gustFreq;
 U.scroll.value = w.scroll;
 const r = w.region;
 U.shelter.value = r ? w.shelter : 0;
 if (r) {
  U.cx.value = r.cx;
  U.cz.value = r.cz;
  U.r0.value = r.rMin;
  U.r1.value = r.rMax;
  U.a0.value = r.a0;
  U.a1.value = r.a1;
 }
}
const wave = tt => {
 let s = float(0);
 for (let k = 0; k < 4; k++) s = s.add(sin(U.freq.mul(tt).mul(TAU * SWAY.R[k]).add(SWAY.P[k])).mul(SWAY.A[k]));
 const g = sin(U.gustFreq.mul(tt).mul(TAU)).add(sin(U.gustFreq.mul(tt).mul(TAU * 1.37).add(1.3))).mul(0.5);
 return s.mul(float(1).add(U.gust.mul(g))).mul(SWAY.swing).add(SWAY.base);
};
/* the tree sway offset of position pl at time T */
const barkDisp = (pl, T) => {
  const pg = positionGeometry;
  const tt = T.sub(pl.x.mul(U.dx).add(pl.z.mul(U.dz)).div(U.scroll));
  const dx = pl.x.sub(U.cx);
  const dz = pl.z.sub(U.cz);
  const d = length(vec3(dx, 0, dz));
  const ring = smoothstep(U.r0.sub(1), U.r0, d).mul(float(1).sub(smoothstep(U.r1, U.r1.add(1), d)));
  const a = mod(atan(dz, dx).mul(180 / Math.PI).sub(U.a0).add(720), 360);
  const span = U.a1.sub(U.a0);
  const sector = select(span.greaterThan(359.9), float(1), smoothstep(0, 5, a).mul(float(1).sub(smoothstep(span.sub(5), span, a))));
  const mk = U.amp.mul(float(1).sub(U.shelter.mul(ring).mul(sector)));
  const A = attribute('windA', 'vec4');
  const B = attribute('windB', 'vec4');
  const H = max(U.H, 1e-3);
  const q = max(pg.y, 0).div(H);
  let m = mk.mul(wave(tt)).mul(q).mul(q).mul(H).mul(SWAY.k0);
  const fl = step(10, A.w);
  const r = A.w.sub(fl.mul(10));
  const lev = floor(r.div(2));
  const fmOf = k => select(k.lessThan(0.5), float(SWAY.fm[0]), select(k.lessThan(1.5), float(SWAY.fm[1]), select(k.lessThan(2.5), float(SWAY.fm[2]), float(SWAY.fm[3]))));
  const hash = p => fract(sin(dot(p, vec3(12.9898, 78.233, 37.719))).mul(43758.5453)).mul(TAU);
  const phA = hash(A.xyz);
  const phB = hash(B.xyz);
  const thA = clamp(r.sub(lev.mul(2)).mul(mk).mul(SWAY.gain).mul(wave(tt.mul(fmOf(lev.sub(1))).add(phA))), -SWAY.th0, SWAY.th0);
  const thB = clamp(B.w.mul(mk).mul(SWAY.gain).mul(wave(tt.mul(fmOf(lev.sub(2))).add(phB))), -SWAY.th0, SWAY.th0);
  m = m.add(thA.mul(length(pg.sub(A.xyz))).mul(step(0.5, lev)));
  m = m.add(thB.mul(length(pg.sub(B.xyz))).mul(step(1.5, lev)));
  m = m.add(fl.mul(SWAY.flut).mul(mk).mul(wave(tt.mul(SWAY.flutFm).add(phA))));
  m = m.mul(U.sway);
  return vec3(U.dx.mul(m), 0, U.dz.mul(m));
};
/* three keeps last frame's instance matrix per slot; where the pack is rewritten (tree LODs, re-bucketing) slot i is another tree, so velocity was the distance between two trees.
   Trees stand still but for the sway: last frame's position is this frame's instanced position (plus last frame's sway below). Camera motion still counts. */
const prevIsNow = builder => builder.needsPreviousData() && positionPrevious.assign(positionLocal.toVar());
let still;
export const stillNode = () => (still ??= Fn(builder => (prevIsNow(builder), positionLocal))());
let node;
export const swayNode = () =>
 (node ??= Fn(builder => {
  prevIsNow(builder);
  if (builder.needsPreviousData()) positionPrevious.addAssign(barkDisp(positionPrevious, windPrev));
  return positionLocal.add(barkDisp(positionLocal, windTime));
 })());

/*
 * Grass, ferns and the other low plant instances: the same analytic wind (windTime, scroll, gusts, shelter), the blade bends from its foot, so the displacement grows with the square of the height above the instance's
 * base (positionGeometry.y). Registered materials get the node only while the sway setting is above 0, so a still wind (sway 0) leaves them exactly as they were.
 * Tufts that sit ON a tree (needle and twig cards) are not here: they take their host branch's pivot record from windbake.js bakeCards, so they sway with the parent.
 */
/* the low-plant sway offset of position pl at time T */
const grassDisp = (pl, T) => {
  const h = max(positionGeometry.y, 0);
  const tt = T.sub(pl.x.mul(U.dx).add(pl.z.mul(U.dz)).div(U.scroll));
  const dx = pl.x.sub(U.cx);
  const dz = pl.z.sub(U.cz);
  const d = length(vec3(dx, 0, dz));
  const ring = smoothstep(U.r0.sub(1), U.r0, d).mul(float(1).sub(smoothstep(U.r1, U.r1.add(1), d)));
  const a = mod(atan(dz, dx).mul(180 / Math.PI).sub(U.a0).add(720), 360);
  const span = U.a1.sub(U.a0);
  const sector = select(span.greaterThan(359.9), float(1), smoothstep(0, 5, a).mul(float(1).sub(smoothstep(span.sub(5), span, a))));
  const mk = U.amp.mul(float(1).sub(U.shelter.mul(ring).mul(sector)));
  const ph = fract(sin(dot(vec3(pl.x.floor(), 0, pl.z.floor()), vec3(12.9898, 78.233, 37.719))).mul(43758.5453)).mul(TAU);
  const m = h.mul(h).mul(0.4).mul(mk).mul(wave(tt.add(ph.mul(0.05)))).add(h.mul(0.02).mul(mk).mul(wave(tt.mul(SWAY.flutFm).add(ph)))).mul(U.sway);
  return vec3(U.dx.mul(m), 0, U.dz.mul(m));
};
let gnode;
const grassNode = () =>
 (gnode ??= Fn(builder => {
  if (builder.needsPreviousData()) positionPrevious.addAssign(grassDisp(positionPrevious, windPrev));
  return positionLocal.add(grassDisp(positionLocal, windTime));
 })());
function applyGrass(mat) {
 const want = swayOn ? grassNode() : null;
 if (mat.positionNode !== want) {
  mat.positionNode = want;
  mat.needsUpdate = true;
 }
}
/* a low-plant material (grass, fern clumps): follows the sway setting from now on */
export function registerGrassSway(mat) {
 if (!mat || grassMats.has(mat)) return mat;
 grassMats.add(mat);
 applyGrass(mat);
 return mat;
}

/* sway on or off for a material (and its far twin): off restores the plain material */
export function applySway(mat, on) {
 if (!mat) return;
 const want = on ? swayNode() : stillNode();
 if (mat.positionNode !== want) {
  mat.positionNode = want;
  mat.needsUpdate = true;
 }
 if (mat.userData?.far) applySway(mat.userData.far, on);
}

function attach(geo, data) {
 const ib = new THREE.InterleavedBuffer(packWind(data), PACK_STRIDE);
 for (const [name, off, size] of WIND_ATTRS) geo.setAttribute(name, new THREE.InterleavedBufferAttribute(ib, size, off));
 lodC.delete(geo); /* LOD twins made before the bake lack the wind attributes: gen/lod.js makes them again */
}
const baked = new WeakSet(); /* by bark geometry: groupShape hands out a fresh { ...v } per build around the same geometries */
let bakedH = 0;
/* tree: a treeGeo() result. Idempotent; returns the milliseconds spent. */
export function bakeTreeWind(tree) {
 if (!tree?.b || baked.has(tree.b)) return 0;
 const t0 = performance.now();
 const b = tree.b;
 const nw = b.userData.nodeWind; /* a tree grown from nodes: bake from the Tree Output attributes, else from the geometry (wl / aux) */
 const bark = nw ? bakeAttrs({ position: b.attributes.position.array, index: b.index.array, attrs: nw }) : bakeBark({ position: b.attributes.position.array, index: b.index.array, wl: b.userData.wl, aux: tree.aux });
 U.H.value = Math.max(bakedH, bark.H);
 bakedH = U.H.value;
 attach(b, bark.data);
 for (const g of [tree.t, tree.l, tree.d, tree.co, tree.s]) {
  if (!g?.attributes?.position?.count) continue;
  const P = g.attributes.position.array;
  const index = g.index?.array ?? Uint32Array.from({ length: P.length / 3 }, (_, i) => i);
  attach(g, bakeCards({ position: P, index, curve: g.userData.nodeWind?.curve }, bark).data);
 }
 baked.add(tree.b);
 return performance.now() - t0;
}
