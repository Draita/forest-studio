/* Macro river paint: the rivers drawn into the ground material itself, so they cannot float, tear or clip like a ribbon mesh.
   A signed distance field on the 5 m eroded grid (fine.js NF, FCELL) holds the metres from each river's drawn edge (negative inside, clamped to +-40),
   from the same polylines and widths the old ribbon used (rivers.js ribbons, Chaikin smoothing, half width 2-7 m). chunks.js groundNodes reads
   riverWater(P): 0 on snow and ice, 1 in open dark water. The banks are displaced by 40-150 m and 6-15 m noise so they wander and look ragged,
   open water sits only in the middle of the channel and ice / snow bridges close it over about a third of its length; toward the banks the channel is
   snow-covered ice, which is simply the ground snow, so only the open water is painted. */
import * as THREE from 'three/webgpu';
import { Fn, If, texture, vec2, vec3, vec4, float, mix, uniform, mx_noise_float, mx_worley_noise_float, cameraPosition, smoothstep } from 'three/tsl';
import { NF, FCELL } from './fine.js';
import { HALF } from './height.js';
import { macro, onMacro } from './world.js';
import { smooth } from './riverNear.js';

const FAR = 40;
let tex = null;
const tl = uniform(1900);

const makeTex = () => {
 const t = new THREE.DataTexture(new Uint16Array(NF * NF), NF, NF, THREE.RedFormat, THREE.HalfFloatType);
 t.minFilter = t.magFilter = THREE.LinearFilter;
 t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping;
 t.generateMipmaps = false;
 return t;
};

/* bake: every segment stamps the cells within its half width + FAR metres; the minimum of (distance to the segment - interpolated half width) wins */
export let bakeMs = 0;
const bake = () => {
 const g = macro.grid;
 if (!g?.rivers) return;
 const t0 = performance.now();
 const H = THREE.DataUtils.toHalfFloat;
 const d = new Float32Array(NF * NF).fill(FAR);
 for (const line of g.rivers.filter(l => l.length > 2).map(l => smooth(l))) {
  for (let s = 0; s < line.length - 1; s++) {
   const a = line[s], b = line[s + 1];
   const ra = Math.min(7, Math.max(2, a[2] / 2)), rb = Math.min(7, Math.max(2, b[2] / 2));
   const R = Math.max(ra, rb) + FAR;
   const i0 = Math.max(0, Math.floor((Math.min(a[0], b[0]) - R + HALF) / FCELL)), i1 = Math.min(NF - 1, Math.ceil((Math.max(a[0], b[0]) + R + HALF) / FCELL));
   const j0 = Math.max(0, Math.floor((Math.min(a[1], b[1]) - R + HALF) / FCELL)), j1 = Math.min(NF - 1, Math.ceil((Math.max(a[1], b[1]) + R + HALF) / FCELL));
   const dx = b[0] - a[0], dz = b[1] - a[1], l2 = dx * dx + dz * dz || 1;
   for (let j = j0; j <= j1; j++) {
    const pz = j * FCELL - HALF;
    for (let i = i0; i <= i1; i++) {
     const px = i * FCELL - HALF;
     const u = Math.min(1, Math.max(0, ((px - a[0]) * dx + (pz - a[1]) * dz) / l2));
     const v = Math.hypot(px - a[0] - u * dx, pz - a[1] - u * dz) - (ra + (rb - ra) * u);
     if (v < d[j * NF + i]) d[j * NF + i] = v;
    }
   }
  }
 }
 const out = tex.image.data;
 const h40 = H(FAR);
 for (let c = 0; c < d.length; c++) out[c] = d[c] >= FAR ? h40 : H(Math.max(-FAR, d[c]));
 tex.needsUpdate = true;
 bakeMs = performance.now() - t0;
 tl.value = (macro.world.treeline ?? 1800) + 100;
};
export const initRiverPaint = () => onMacro(() => {
 if (!(macro.S && macro.grid)) return;
 tex ??= makeTex();
 bake();
});

/* the channel at P (macro coordinates), d = the baked distance: (open water 0..1, shelf ice 0..1, metres in from the bank, wet boulder rim 0..1). All the noise sits
   behind the distance test, so ground away from a river pays one texture read */
const channel = Fn(([P, d]) => {
 const o = vec4(0, 0, 0, 0).toVar();
 If(d.lessThan(9), () => {
  /* the banks wander: 40-150 m swings of a few metres, 6-15 m ragged edges, 1-3 m broken rim */
  const n = (k, y) => mx_noise_float(vec3(P.x.div(k), y, P.z.div(k)));
  const dd = d.add(n(97, 3.1).mul(3.2)).add(n(41, 8.3).mul(1.8)).add(n(13, 5.7).mul(1.2)).add(n(5, 1.9).mul(0.7)).add(n(1.7, 6.4).mul(0.35)).toVar();
  /* ice and snow bridges close the water over about a third of the length; their ends are ragged tongues, not a fade across the channel */
  const br = n(83, 11.3).add(n(29, 2.2).mul(0.25)).add(n(6, 4.4).mul(0.12)).add(n(2, 9.1).mul(0.05));
  /* boulders in the bed: one per ~6 m cell on some reaches, a snow cap over a dark wet rim */
  const w = mx_worley_noise_float(P.xz.div(6)).add(n(1.3, 7.7).mul(0.03)),
   some = smoothstep(-0.05, 0.15, n(23, 14.6)),
   cap = smoothstep(0.17, 0.14, w).mul(some), rim = smoothstep(0.24, 0.2, w).mul(some).mul(cap.oneMinus());
  const alt = smoothstep(tl.add(100), tl, P.y),
   water = smoothstep(-0.7, -1.1, dd).mul(smoothstep(0.05, 0.02, br)).mul(cap.oneMinus()).mul(alt);
  o.assign(vec4(water, smoothstep(1.2, -0.2, dd).mul(water.oneMinus()).mul(cap.oneMinus()).mul(alt), dd.negate(), rim));
 });
 return o;
});
/* the water's colour: a pebble bed in the shallows, dark green-blue mid-channel, near black where it sits against a boulder */
const waterCol = Fn(([P, c]) => {
 const o = vec3(0.05, 0.07, 0.085).toVar();
 If(c.x.greaterThan(0.001), () => {
  const near = smoothstep(260, 60, P.sub(cameraPosition).length());
  const w = mx_worley_noise_float(P.xz.div(0.75)), t = mx_noise_float(vec3(P.x.div(3.1), 2.7, P.z.div(3.1))),
   bed = mix(vec3(0.115, 0.1, 0.078), vec3(0.17, 0.158, 0.135), t.mul(0.5).add(0.5)).mul(mix(float(1), smoothstep(0.75, 0.2, w).mul(0.8).add(0.55), near)),
   deep = vec3(0.022, 0.04, 0.045),
   depth = smoothstep(0.7, 4.2, c.z.add(t.mul(0.9)));
  o.assign(mix(bed, deep, depth).mul(mix(1, 0.35, c.w)));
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
/* P: the position in macro coordinates (world + wx, wz). Returns { water, ice }: the open-water weight 0..1 and the shelf-ice weight (the grey ice rim along the banks and
   under the bridges), the water's colour and its world normal */
export const riverNodes = P => {
 tex ??= makeTex();
 const d = texture(tex, vec2(P.x.add(HALF).div(FCELL).add(0.5).div(NF), P.z.add(HALF).div(FCELL).add(0.5).div(NF))).x,
  c = channel(P, d).toVar();
 return { water: c.x, ice: c.y, col: waterCol(P, c), nrm: ripple(P, c) };
};
