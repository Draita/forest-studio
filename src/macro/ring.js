/* Horizon ring mesh (plan 2g): one static mesh, 70 square rings from 5 km to 60 km x 288 points (about 40k triangles), a square hole at the macro edge.
   Heights come from horizon.js ringH (altitude - L0 = scene y); positions are offset by -wx, -wz like the macro chunks. Vertex colour: snow above a snowline that rises
   with distance, grey rock on steep faces, a dark forest tint below the treeline. Lit by the sun and sky from the normals only. Rebuilt on onHorizon (new grid or window). */
import * as THREE from 'three/webgpu';
import { uv, attribute, vertexColor, mix as tMix, float, vec3, positionWorld, cameraPosition, exp, uniform, normalWorld, smoothstep, mx_noise_float } from 'three/tsl';
import { macro, onHorizon, onShade } from './world.js';
import { ringH, ringShadow, RIN, HH } from './horizon.js';
import { S } from '../state.js';
import { sstep } from '../lib/util.js';
import { vn } from './height.js';
import LOOK from './presets/look.json' with { type: 'json' };
import { canopyCol, onCrowns } from './canopy.js';
import { FOGC } from '../fog.js';

/* ring radii: 1.8 % steps, at most 350 m apart (wider steps sampled a distant crest into evenly spaced teeth) */
const RAD = [];
for (let r = RIN; r < HH; r += Math.min(r * 0.018, 350)) RAD.push(r);
RAD.push(HH);
const K = RAD.length;
const SIDE = 260;
const P = SIDE * 4;
const { snow: SNOW, rock: ROCK, aerial: AER } = LOOK.ring;
/* the ring's forest = the 2.5-5 km far canopy's colour (canopy.js canopyCol: mostly-conifer crowns with their snow patches at LOOK.ring.forest cover over the
   snowy forest floor), so the land past 5 km continues the canopy instead of turning near black */
const ringForest = () => canopyCol({ ...LOOK.ring.forest, snag: 0 }, LOOK.layer.forest),
 FOREST = ringForest();
/* the vertex colours hold FOREST (the default crowns) with its weight in 'fw': a new crown colour (canopy.js onCrowns: the mid tier's bakes) adds fw x the change */
const dF = uniform(new THREE.Vector3());
onCrowns(() => dF.value.fromArray(ringForest().map((v, i) => v - FOREST[i])));
/* the mountains' sun-shadow albedo factor (macro ground and ring): LOOK.shadow is tuned for a full sun (intensity >= 1); a weaker sun (overcast, haze)
   gives a weaker shadow, as the window's own shadow map does, so a shaded slope under a dull sky stays snow-grey instead of near black */
export const shadowK = uniform(LOOK.shadow).onRenderUpdate(() => (shadowK.value = 1 - (1 - LOOK.shadow) * Math.min(1, Math.max(0, S.sun?.intensity ?? 1))));
let mesh = null;
let tracing = false;
let sc = null;
const mix = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);

function build() {
 const hz = macro.hz;
 const on = !!(hz && macro.world && macro.grid);
 if (mesh) mesh.visible = on && !tracing;
 if (!on) return;
 const { wx, wz, L0 } = macro.world;
 const g = macro.grid;
 const pos = new Float32Array(K * P * 3);
 const col = new Float32Array(K * P * 3);
 const fw = new Float32Array(K * P);
 const flat = new Float32Array(K * P * 3); /* the colour without the painted key light: Render mode has real light */
 for (let k = 0; k < K; k++) {
  const r = RAD[k];
  for (let p = 0; p < P; p++) {
   const s = (p / SIDE) | 0;
   const t = (((p % SIDE) / SIDE) * 2 - 1) * r;
   const x = s === 0 ? t : s === 1 ? r : s === 2 ? -t : -r;
   const z = s === 0 ? -r : s === 1 ? t : s === 2 ? r : -t;
   const c = (k * P + p) * 3;
   pos[c] = x - wx;
   pos[c + 1] = ringH(hz, g, x, z) - L0;
   pos[c + 2] = z - wz;
  }
 }
 const idx = [];
 for (let k = 0; k < K - 1; k++) {
  for (let p = 0; p < P; p++) {
   const a = k * P + p;
   const b = k * P + ((p + 1) % P);
   idx.push(a, b, a + P, b, b + P, a + P); /* counter-clockwise seen from above: normals up */
  }
 }
 const geo = new THREE.BufferGeometry();
 geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
 geo.setIndex(idx);
 geo.computeVertexNormals();
 const ny = geo.attributes.normal.array;
 const W = S.world;
 const sd = (typeof W.seed === 'string' ? [...W.seed].reduce((q, ch) => (Math.imul(q, 31) + ch.charCodeAt(0)) | 0, 7) : W.seed | 0) + 900;
 for (let i = 0; i < K * P; i++) {
  const x = pos[i * 3] + wx, z = pos[i * 3 + 2] + wz;
  const r = Math.max(Math.abs(x), Math.abs(z));
  const h = pos[i * 3 + 1] + L0;
  const n1 = vn(x / 2600, z / 2600, sd) - 0.5, n2 = vn(x / 650, z / 650, sd + 3) - 0.5, n3 = vn(x / 3800 + 7, z / 3800, sd + 5);
  /* ragged snowline: follows the terrain (noise, higher on gentler/sun slopes), never one altitude */
  const sl = W.snowline - 520 + (r - RIN) * 0.006 + n1 * 520 + n2 * 240 + (ny[i * 3 + 1] - 0.7) * 300 ;
  const steepRaw = 1 - sstep(0.5 + n2 * 0.25, 0.88 + n2 * 0.2, ny[i * 3 + 1]);
  const steep = steepRaw * (0.55 + 0.9 * Math.abs(vn(x / 420, z / 1500, sd + 8) - 0.5) * 2);
  const tl = W.treeline - 120 + n1 * 330 + n3 * 120;
  const f = (1 - sstep(tl - 260, tl, h)) * sstep(0.2, 0.55, n3 + n2 * 0.6) , sn = sstep(sl - 260, sl + 120, h) * (1 - 0.8 * Math.min(1, steep));
  const base = mix(mix(SNOW, ROCK, 0.18 + 0.2 * (n3 > 0.5 ? 1 : 0)), mix(ROCK, FOREST, f), 1 - sn);
  const c = mix(base, ROCK, Math.min(1, steep) * 0.85 * (0.3 + 0.7 * (1 - f * 0.6)) * (1 - 0.25 * sn));
  /* fixed key light (from the north-west, low): lit faces brighter, turned-away faces and gully walls clearly darker and bluer; fine ridged streaks on steep faces read as gullies and ribs */
  const lit = Math.max(0, ny[i * 3] * -0.55 + ny[i * 3 + 1] * 0.55 + ny[i * 3 + 2] * -0.62);
  const gul = 1 - Math.abs(2 * vn(x / 230, z / 230 + 4, sd + 11) - 1);
  const k = (0.74 + 0.6 * lit) * (1 - 0.35 * Math.min(1, steepRaw * 1.5) * gul * gul);
  const kf = 0.95 * (1 - 0.35 * Math.min(1, steepRaw * 1.5) * gul * gul);
  flat.set([c[0] * kf * 0.995, c[1] * kf, c[2] * kf * 1.015], i * 3);
  c[0] *= k * 0.995;
  c[1] *= k;
  c[2] *= k * 1.015;
  col.set(c, i * 3);
  fw[i] = f * (1 - Math.min(1, steep) * 0.85) * (1 - sn);
 }
 geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
 geo.setAttribute('shade', new THREE.BufferAttribute(new Float32Array(K * P).fill(1), 1));
 geo.setAttribute('fw', new THREE.BufferAttribute(fw, 1));
 geo.computeBoundingSphere();
 geo.userData.flat = flat;
 if (!mesh) {
  mesh = new THREE.Mesh(geo, ringMat());
  mesh.name = 'horizonRing';
  mesh.userData.noTrace = true;
  mesh.frustumCulled = false;
  sc.add(mesh);
 } else {
  mesh.geometry.dispose();
  mesh.geometry = geo;
 }
 mesh.visible = !tracing;
 shadeRing();
}
/* tr: the path tracer's form: fw in uv.x, no baked sun shadow */
function ringMat(tr) {
  const m = new THREE.MeshPhysicalNodeMaterial();
  m.vertexColors = true;
  m.roughness = 0.9;
  m.metalness = 0;
  /* aerial perspective: past the canopy the ring goes lighter and bluer with distance (1 - e^(-d / AER.dist), a Rayleigh-tinted share of the fog colour added
     as in-scatter and the albedo pulled toward it), under the pipeline's own height fog; shadows fade with it */
  const a = exp(positionWorld.sub(cameraPosition).length().div(-AER.dist)).oneMinus();
  const haze = vec3(...AER.tint);
  const base = tMix(vertexColor().add(dF.mul(tr ? uv(0).x : attribute('fw', 'float'))).mul(tr ? float(1) : tMix(shadowK, float(1), attribute('shade'))), haze.mul(0.75), a.mul(AER.k)); /* 2g: the mountains' sun shadow, as the macro ground's (chunks.js shade) */
  /* per-pixel gullies: noise stretched along the fall line (couloirs and ribs) darkens steep faces to rock and brightens the gentle snow between; the same rock/snow language as the near terrain, 1.0 -> 0.35 with distance */
  const pw = positionWorld;
  const q = vec3(pw.x.mul(1 / 140), pw.y.mul(1 / 900), pw.z.mul(1 / 140));
  const g1 = mx_noise_float(q).mul(0.5).add(0.5);
  const g2 = mx_noise_float(q.mul(vec3(3.1, 2.3, 3.1)).add(7.3)).mul(0.5).add(0.5);
  const stp = smoothstep(0.93, 0.62, normalWorld.y);
  const rib = smoothstep(0.38, 0.62, g1.mul(0.65).add(g2.mul(0.35)));
  const dk = stp.mul(rib).mul(0.62).mul(float(1).sub(a.mul(0.5)));
  const snowUp = float(1).add(g2.sub(0.5).mul(0.16).mul(stp.oneMinus()));
  const cn = base.mul(snowUp).mul(float(1).sub(dk)).mul(tr ? vertexColor() : vec3(1)); /* raster multiplies the vertex colour in again */
  m.colorNode = cn;
  m.emissiveNode = FOGC.mul(haze).mul(a.mul(AER.k * 0.5)).add(cn.mul(tr ? 0 : 0.08)); /* self-fill: far faces turned from the sky stay readable with the sun off */
  return m;
}
/* the ring as the path tracer draws it (tracer.js); make = build it when missing or out of date */
let pm = null;
export const ringPT = make => {
 if (!make) return pm;
 if (!mesh || !macro.hz) return null;
 const g = mesh.geometry;
 if (pm?.userData.src === g) return pm;
 pm?.parent?.remove(pm);
 const q = new THREE.BufferGeometry(), fw = g.attributes.fw.array, w = new Float32Array(fw.length * 2);
 fw.forEach((v, i) => (w[i * 2] = v));
 q.setAttribute('position', g.attributes.position);
 q.setAttribute('normal', g.attributes.normal);
 q.setAttribute('color', new THREE.BufferAttribute(g.userData.flat, 3));
 q.setAttribute('uv', new THREE.BufferAttribute(w, 2));
 q.setIndex(g.index);
 pm = new THREE.Mesh(q, pm?.material ?? new THREE.MeshPhysicalMaterial({ vertexColors: true, roughness: 0.9 }));
 pm.name = 'horizonTracer';
 pm.userData.src = g;
 return pm;
};
/* 2g: the ring's sun shadow (horizon.js ringShadow over the ring and the macro grid), again when the sun moves */
function shadeRing() {
 if (!mesh || !macro.hz || !macro.world) return;
 const { wx, wz, L0 } = macro.world, p = mesh.geometry.attributes.position.array, q = new Float32Array(p.length);
 for (let i = 0; i < p.length; i += 3) (q[i] = p[i] + wx), (q[i + 1] = p[i + 1] + L0), (q[i + 2] = p[i + 2] + wz);
 const a = mesh.geometry.attributes.shade;
 a.array.set(ringShadow(macro.hz, macro.grid, q, (180 - S.sun.azim + 360) % 360, S.sun.elev));
 a.needsUpdate = true;
}

export const initRing = scene => {
 sc = scene;
 onHorizon(build);
 onShade(shadeRing);
};
export const ringTrace = t => {
 tracing = t;
 if (mesh) mesh.visible = !t && !!macro.hz;
};
