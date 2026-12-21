/* Macro river paint: the rivers drawn into the ground material itself, so they cannot float, tear or clip like a ribbon mesh.
   A signed distance field on the 5 m eroded grid (fine.js NF, FCELL) holds the metres from each river's drawn edge (negative inside, clamped to +-40),
   from the same polylines and widths the old ribbon used (rivers.js ribbons, Chaikin smoothing, half width 2-7 m). chunks.js groundNodes reads
   riverWater(P): 0 on snow and ice, 1 in open dark water. The banks are displaced by 40-150 m and 6-15 m noise so they wander and look ragged,
   open water sits only in the middle of the channel and ice / snow bridges close it over about a third of its length; toward the banks the channel is
   snow-covered ice, which is simply the ground snow, so only the open water is painted. */
import * as THREE from 'three/webgpu';
import { texture, vec2, vec3, uniform, mx_noise_float, smoothstep } from 'three/tsl';
import { NF, FCELL } from './fine.js';
import { HALF } from './height.js';
import { macro, onMacro } from './world.js';
import { ribbons } from './rivers.js';

/* Chaikin corner cutting (3 passes) so the bends are round, then a slow width swell along the flow */
const smooth = l => {
 let q = l;
 for (let it = 0; it < 3; it++) {
  const o = [q[0]];
  for (let i = 0; i < q.length - 1; i++) {
   const a = q[i], b = q[i + 1];
   o.push([a[0] * 0.75 + b[0] * 0.25, a[1] * 0.75 + b[1] * 0.25, a[2] * 0.75 + b[2] * 0.25], [a[0] * 0.25 + b[0] * 0.75, a[1] * 0.25 + b[1] * 0.75, a[2] * 0.25 + b[2] * 0.75]);
  }
  o.push(q[q.length - 1]);
  q = o;
 }
 return q.map((p, i) => [p[0], p[1], p[2] * (0.75 + 0.5 * (0.5 + 0.5 * Math.sin(i * 0.11 + p[0] * 0.003)))]);
};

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

/* P: the position in macro coordinates (world + wx, wz). Returns { water, ice }: the open-water weight 0..1 and the shelf-ice weight (the grey ice rim along the banks and under the bridges) */
export const riverNodes = P => {
 tex ??= makeTex();
 const d = texture(tex, vec2(P.x.add(HALF).div(FCELL).add(0.5).div(NF), P.z.add(HALF).div(FCELL).add(0.5).div(NF))).x;
 /* the banks wander: 40-150 m swings of a few metres, 6-15 m ragged edges */
 const n1 = mx_noise_float(vec3(P.x.div(97), 3.1, P.z.div(97))),
  n2 = mx_noise_float(vec3(P.x.div(41), 8.3, P.z.div(41))),
  n3 = mx_noise_float(vec3(P.x.div(13), 5.7, P.z.div(13))),
  n4 = mx_noise_float(vec3(P.x.div(7), 1.9, P.z.div(7)));
 const dd = d.add(n1.mul(3.2)).add(n2.mul(1.8)).add(n3.mul(1.0)).add(n4.mul(0.4));
 /* open water only in the middle; ice and snow bridges close it over about a third of the length */
 const open = smoothstep(-0.5, -1.4, dd);
 const shelf = smoothstep(1.2, -0.2, dd);
 const bridge = smoothstep(-0.02, 0.1, mx_noise_float(vec3(P.x.div(83), 11.3, P.z.div(83))).add(mx_noise_float(vec3(P.x.div(29), 2.2, P.z.div(29))).mul(0.25)));
 const alt = smoothstep(tl.add(100), tl, P.y);
 const water = open.mul(bridge.oneMinus()).mul(alt);
 return { water, ice: shelf.mul(water.oneMinus()).mul(alt) };
};
