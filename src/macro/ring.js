/* Horizon ring mesh (plan 2g): one static mesh of square rings from 5 km to 60 km, a square hole at the macro edge. Heights come from horizon.js ringH (altitude - L0 = scene y),
   the macro's own eroded ground; positions are offset by -wx, -wz like the macro chunks. The raster look is ringLook (rock, snow and gullies per pixel); the vertex colours
   serve Render mode only. Rebuilt on onHorizon (new grid or window). */
import * as THREE from 'three/webgpu';
import { uv, attribute, vertexColor, mix as tMix, float, vec2, vec3, vec4, positionWorld, cameraPosition, cameraViewMatrix, exp, uniform, normalWorld, smoothstep, mx_noise_float, texture } from 'three/tsl';
import { macro, onHorizon, onShade } from './world.js';
import { ringH, ringMix, ringShadow, TILE, RIN, HH } from './horizon.js';
import { fineT, rockT, macroBright } from './chunks.js';
import { HALF } from './height.js';
import { NF, FCELL } from './fine.js';
import { S } from '../state.js';
import { sstep } from '../lib/util.js';
import { vn } from './height.js';
import LOOK from './presets/look.json' with { type: 'json' };
import { canopyCol, onCrowns } from './canopy.js';
import { FOGC } from '../fog.js';
import { sssN } from '../snowmat.js';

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
const SNOWG = [0.9, 0.93, 0.98];
const ringForest = () => canopyCol({ ...LOOK.ring.forest, snag: 0 }, LOOK.layer.forest),
 FOREST = ringForest();
/* the vertex colours hold FOREST (the default crowns) with its weight in 'fw': a new crown colour (canopy.js onCrowns: the mid tier's bakes) adds fw x the change */
const dF = uniform(new THREE.Vector3());
onCrowns(() => dF.value.fromArray(ringForest().map((v, i) => v - FOREST[i])));
/* the mountains' sun-shadow albedo factor (macro ground and ring): LOOK.shadow is tuned for a full sun (intensity >= 1); a weaker sun (overcast, haze)
   gives a weaker shadow, as the window's own shadow map does, so a shaded slope under a dull sky stays snow-grey instead of near black */
export const shadowK = uniform(LOOK.shadow).onRenderUpdate(() => (shadowK.value = 1 - (1 - LOOK.shadow) * Math.min(1, Math.max(0, S.sun?.intensity ?? 1))));
const wxu = uniform(0), wzu = uniform(0);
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
 const amp = new Float32Array(K * P * 4); /* slope of the ring's broad shape (x, z) and the weights of the two copies of the macro ground */
 const m0 = [0, 0, 0], m1 = [0, 0, 0];
 wxu.value = wx;
 wzu.value = wz;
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
  {
   /* h = B + A1 M1 + A2 M2: what the changing B, A1 and A2 add to the slope (the M gradients come from the texture) */
   ringMix(hz, x, z, m0);
   const a1 = m0[1], a2 = m0[2], b = m0[0], M = a2 > 0 ? (h - b) / (a1 + a2) : 0;
   ringMix(hz, x + 100, z, m1);
   amp[i * 4] = (m1[0] - b + (m1[1] - a1 + m1[2] - a2) * M) / 100;
   ringMix(hz, x, z + 100, m1);
   amp[i * 4 + 1] = (m1[0] - b + (m1[1] - a1 + m1[2] - a2) * M) / 100;
   amp[i * 4 + 2] = a1;
   amp[i * 4 + 3] = a2;
  }
  c[0] *= k * 0.995;
  c[1] *= k;
  c[2] *= k * 1.015;
  col.set(c, i * 3);
  fw[i] = f * (1 - Math.min(1, steep) * 0.85) * (1 - sn);
 }
 geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
 geo.setAttribute('amp', new THREE.BufferAttribute(amp, 4));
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
/* The ring's look in the raster: the near ground's rule (chunks.js groundNodes) at the sizes a pixel shows out here. Slope and ribs come per pixel from the macro's 5 m slope texture,
   read at the two places ringH takes its heights from, so the gullies are lit and hold snow like those inside the 10 km square */
function ringLook() {
 const m = new THREE.MeshPhysicalNodeMaterial();
 m.roughness = 0.9;
 m.metalness = 0;
 const P = positionWorld.add(vec3(wxu, 0, wzu)), A = attribute('amp', 'vec4'), fw = attribute('fw', 'float'), dist = positionWorld.sub(cameraPosition).length(),
  at = p => texture(fineT(), p.add(HALF).div(FCELL).add(0.5).div(NF)),
  /* 1: mirrored at the edge */
  o1 = P.xz.abs().greaterThan(HALF), f1 = vec2(o1.x.select(-1, 1), o1.y.select(-1, 1)),
  p1 = vec2(o1.x.select(P.x.sign().mul(2 * HALF).sub(P.x), P.x), o1.y.select(P.z.sign().mul(2 * HALF).sub(P.z), P.z)),
  s1 = at(p1.clamp(-HALF, HALF)),
  /* 2: turned, larger, folded (horizon.js fold) */
  q = vec2(P.x.mul(TILE.c).add(P.z.mul(TILE.n)).div(TILE.s).add(TILE.ox), P.z.mul(TILE.c).sub(P.x.mul(TILE.n)).div(TILE.s).add(TILE.oz)).add(TILE.L).div(2 * TILE.L),
  tri = q.mul(0.5).fract().mul(2), up = tri.lessThan(1), f2 = vec2(up.x.select(1, -1), up.y.select(1, -1)),
  s2 = at(float(1).sub(tri.sub(1).abs()).mul(2).sub(1).mul(TILE.L)),
  g2 = s2.xy.mul(f2).div(TILE.s),
  gr = A.xy.add(s1.xy.mul(f1).mul(A.z)).add(vec2(g2.x.mul(TILE.c).sub(g2.y.mul(TILE.n)), g2.x.mul(TILE.n).add(g2.y.mul(TILE.c))).mul(A.w)),
  rib = s1.z.div(3).add(s1.w.div(11)).mul(A.z).add(s2.z.div(3).add(s2.w.div(11)).mul(A.w.div(TILE.s))).clamp(-1.5, 1.5),
  nW = vec3(gr.x.negate(), 1, gr.y.negate()).normalize(),
  sl = float(1).sub(nW.y),
  nw = nW.abs().pow(4), nws = nw.div(nw.x.add(nw.y).add(nw.z)),
  ph = sc => texture(rockT.d, P.zy.div(sc)).r.mul(nws.x).add(texture(rockT.d, P.xz.div(sc)).r.mul(nws.y)).add(texture(rockT.d, P.xy.div(sc)).r.mul(nws.z)).sub(0.2773),
  b1 = ph(230), b2 = ph(870),
  chute = mx_noise_float(vec3(P.x.div(60), P.y.div(420), P.z.div(60)).add(17.3)).mul(0.07),
  bw = tMix(0.035, 0.09, smoothstep(5000, 30000, dist)),
  t = sl.mul(1.08).add(rib.mul(0.19)).add(b1.mul(1.3)).add(b2.mul(0.9)).add(chute),
  rock = smoothstep(bw.negate().add(0.338), bw.add(0.338), t),
  rockC = vec3(0.15, 0.147, 0.144).mul(b1.mul(3).add(b2.mul(2.5)).add(1).clamp(0.4, 1.8)),
  a = exp(dist.sub(4500).max(0).div(-AER.dist)).oneMinus(), haze = vec3(...AER.tint),
  /* open ground is snow, as inside 5 km; the forest stands on it in dark stands with ragged edges and clearings, not as one even tint */
  wood = smoothstep(0.5, 0.62, fw.mul(0.62).add(mx_noise_float(vec3(P.x.div(900), 3.3, P.z.div(900))).mul(0.3)).add(mx_noise_float(vec3(P.x.div(210), 8.1, P.z.div(210))).mul(0.17)).add(b1.mul(0.5)).add(rib.mul(-0.06))).mul(smoothstep(0.03, 0.2, fw)).mul(0.8),
  gnd = tMix(vec3(...SNOWG), vec3(...FOREST).add(dF).mul(0.36), wood),
  c = tMix(gnd, rockC, rock).mul(tMix(0.8, 1.05, smoothstep(-1.1, 0.9, rib))).mul(macroBright).mul(tMix(shadowK, float(1), attribute('shade')));
 /* aerial perspective: lighter and bluer with distance (1 - e^(-d / AER.dist), counted from the 5 km edge: the ground inside it has none, so a start at the camera drew a tone step there), under the pipeline's own height fog */
 m.normalNode = cameraViewMatrix.mul(vec4(nW, 0)).xyz.normalize();
 m.colorNode = tMix(c, haze.mul(0.75), a.mul(AER.k));
 m.emissiveNode = FOGC.mul(haze).mul(a.mul(AER.k * 0.5)).add(sssN.mul(rock.oneMinus()).mul(wood.oneMinus())); /* the near snow's own glow */
 return m;
}
/* tr: the path tracer's form: fw in uv.x, no baked sun shadow */
function ringMat(tr) {
  if (!tr) return ringLook();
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
