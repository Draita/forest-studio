/* Macro river paint: the rivers drawn into the ground material itself, so they cannot float, tear or clip like a ribbon mesh.
   A field on the 5 m eroded grid (fine.js NF, FCELL), four half floats a cell, from the drawn lines (riverLine.js, g.rl: smooth, meandering, 3.6-30 m wide, the same lines the bed is carved along and
   the trees keep clear of): R the metres from the drawn edge (negative inside, clamped +-40), G the signed offset from the centre line (+ to the left of the flow), B the curvature x 100 (signed),
   A the braid share of the reach (wide river on flat ground). chunks.js groundNodes reads riverNodes(P): water 0..1 (open dark water: smooth, reflective), paint 0..1 (water or gravel bar: replaces
   the ground colour, no snow coat), ice (the grey-blue snow-covered shelf ice), col, nrm.
   What the channel shows: a shelf of snow-covered ice along both banks, thicker on the inside of bends, with a ragged edge; open dark water in the middle, broken by ice bridges along about a third
   of its length, and split by snow islands on the braided reaches; grey gravel bars, dusted with snow, on the inside of bends. The water is shallow brown-grey at the shelf and dark green-blue
   at the thalweg: no outline. All the noise sits behind the distance test, so ground away from a river pays one texture read. */
import * as THREE from 'three/webgpu';
import { Fn, If, texture, vec2, vec3, vec4, float, mix, uniform, mx_noise_float, mx_worley_noise_float, cameraPosition, smoothstep } from 'three/tsl';
import { NF, FCELL } from './fine.js';
import { HALF } from './height.js';
import { macro, onMacro } from './world.js';
import { bakeField } from './riverLine.js';

const FAR = 40;
let tex = null;
const tl = uniform(1900);

const makeTex = () => {
 const t = new THREE.DataTexture(new Uint16Array(NF * NF * 4), NF, NF, THREE.RGBAFormat, THREE.HalfFloatType);
 t.minFilter = t.magFilter = THREE.LinearFilter;
 t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping;
 t.generateMipmaps = false;
 return t;
};

/* bake: every segment stamps the cells within its half width + FAR metres; the minimum of (distance to the segment - interpolated half width) wins, with its centre offset, curvature and braid */
export let bakeMs = 0;
const bake = () => {
 const g = macro.grid;
 if (!g?.rl) return;
 const t0 = performance.now();
 const H = THREE.DataUtils.toHalfFloat;
 const { d, o, kc, bd } = bakeField(g.rl, NF, FCELL, HALF, FAR);
 const out = tex.image.data, h40 = H(FAR);
 for (let c = 0; c < d.length; c++) {
  const far = d[c] >= FAR;
  out[c * 4] = far ? h40 : H(Math.max(-FAR, d[c]));
  out[c * 4 + 1] = far ? 0 : H(o[c]);
  out[c * 4 + 2] = far ? 0 : H(Math.max(-8, Math.min(8, kc[c])));
  out[c * 4 + 3] = far ? 0 : H(bd[c]);
 }
 tex.needsUpdate = true;
 bakeMs = performance.now() - t0;
 tl.value = (macro.world.treeline ?? 1800) + 100;
};
export const initRiverPaint = () => onMacro(() => {
 if (!(macro.S && macro.grid)) return;
 tex ??= makeTex();
 bake();
});

/* the channel at P (macro coordinates), s the baked texel: (open water 0..1, shelf ice 0..1, depth 0..1 from the shelf's edge to the thalweg, gravel bar 0..1). */
const channel = Fn(([P, s]) => {
 const o = vec4(0, 0, 0, 0).toVar();
 If(s.x.lessThan(9), () => {
  const n = (k, y) => mx_noise_float(vec3(P.x.div(k), y, P.z.div(k)));
  const hw = s.y.abs().sub(s.x).max(1.2); /* half width here */
  /* the banks wander: 40-100 m swings of a couple of metres, 5-15 m ragged edges, a broken rim; in metres in from the bank */
  const wob = n(97, 3.1).mul(2.4).add(n(41, 8.3).mul(1.5)).add(n(13, 5.7)).add(n(5, 1.9).mul(0.6)).add(n(1.7, 6.4).mul(0.3)),
   m = s.x.add(wob.mul(hw.div(12).min(1))).negate(),
   bend = s.z.div(1.5).clamp(-1, 1),
   sideIn = s.y.div(hw).clamp(-1, 1).mul(bend); /* + on the inside of a bend, - on the outside */
  /* the ice shelf: 20-40 % of the half width each side, thicker on the inside of bends where the water is slow */
  const shelf = hw.mul(float(0.2).add(sideIn.max(0).mul(0.16)).add(n(37, 2.2).mul(0.06))).clamp(0.5, hw.mul(0.5));
  /* ice and snow bridges close the water over about a third of the length; the braided reaches split it round snow islands */
  const br = n(83, 11.3).add(n(29, 2.2).mul(0.25)).add(n(11, 3.3).mul(0.18)).add(n(4.5, 4.4).mul(0.12)).add(n(2, 9.1).mul(0.05)),
   kb = smoothstep(3, 8, hw), /* narrow streams are rarely bridged */
   bb = smoothstep(0.35, 0.7, s.w),
   isl = n(31, 4.1).add(n(11, 6.2).mul(0.4)),
   island = bb.mul(smoothstep(0.25, 0.45, isl)).mul(smoothstep(0.75, 0.25, s.y.abs().div(hw)));
  const alt = smoothstep(tl.add(100), tl, P.y),
   water = smoothstep(shelf.sub(0.3), shelf.add(0.6), m).mul(smoothstep(mix(float(0.6), float(0.05), kb), mix(float(0.55), float(-0.02), kb), br)).mul(island.oneMinus()).mul(alt);
  /* gravel bars on the inside of bends, in lumps, dusted with snow */
  const lump = n(9, 7.7).mul(0.6).add(n(3.3, 1.3).mul(0.4)),
   dust = smoothstep(0.0, 0.5, n(2.1, 3.3).add(n(0.7, 5.5).mul(0.3))),
   bar = smoothstep(0.0, 0.4, sideIn).mul(smoothstep(-0.3, 0.2, lump)).mul(smoothstep(0.3, 1.5, m)).mul(water.oneMinus()).mul(island.oneMinus()).mul(dust.mul(0.7).oneMinus()).mul(alt);
  o.assign(vec4(water, smoothstep(-0.6, 0.8, m).mul(water.oneMinus()).mul(island.oneMinus()).mul(alt), smoothstep(shelf, hw, m), bar));
 });
 return o;
});
/* the surface colour: shallow pebble bed at the shelf, dark green-blue at the thalweg; gravel where a bar is */
const waterCol = Fn(([P, c]) => {
 const o = vec3(0.05, 0.07, 0.085).toVar();
 If(c.x.greaterThan(0.001).or(c.w.greaterThan(0.001)), () => {
  const near = smoothstep(260, 60, P.sub(cameraPosition).length());
  const w = mx_worley_noise_float(P.xz.div(0.75)), t = mx_noise_float(vec3(P.x.div(3.1), 2.7, P.z.div(3.1))),
   bed = mix(vec3(0.125, 0.112, 0.092), vec3(0.18, 0.168, 0.145), t.mul(0.5).add(0.5)).mul(mix(float(1), smoothstep(0.75, 0.2, w).mul(0.8).add(0.55), near)),
   deep = vec3(0.034, 0.058, 0.068),
   wc = mix(bed, deep, smoothstep(0.0, 0.9, c.z.add(t.mul(0.15)))),
   gravel = mix(vec3(0.17, 0.162, 0.15), vec3(0.26, 0.25, 0.235), t.mul(0.5).add(0.5)).mul(mix(float(1), smoothstep(0.7, 0.15, w).mul(0.7).add(0.6), near));
  o.assign(mix(gravel, wc, c.x.div(c.x.max(c.w).max(1e-3))));
 });
 return o;
});
const ripple = Fn(([P, c]) => {
 const o = vec3(0, 1, 0).toVar();
 If(c.x.greaterThan(0.001), () => {
  const q = vec3(P.x.div(1.6), 0.3, P.z.div(1.6)), h = mx_noise_float(q);
  o.assign(vec3(mx_noise_float(q.add(vec3(0.2, 0, 0))).sub(h), 0.2, mx_noise_float(q.add(vec3(0, 0, 0.2))).sub(h)).mul(vec3(0.05, 1, 0.05).mul(5)).normalize());
 });
 return o;
});
/* P: the position in macro coordinates (world + wx, wz). Returns { water, paint, ice, col, nrm } (see the top) */
export const riverNodes = P => {
 tex ??= makeTex();
 const s = texture(tex, vec2(P.x.add(HALF).div(FCELL).add(0.5).div(NF), P.z.add(HALF).div(FCELL).add(0.5).div(NF))),
  c = channel(P, s).toVar();
 return { water: c.x, paint: c.x.max(c.w.mul(0.9)), ice: c.y, col: waterCol(P, c), nrm: ripple(P, c) };
};
