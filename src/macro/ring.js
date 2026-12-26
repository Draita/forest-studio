/* Horizon ring mesh (plan 2g): one static mesh of square rings from 5 km to 60 km, a square hole at the macro edge. Heights come from horizon.js ringH (altitude - L0 = scene y),
   the macro's own eroded ground; positions are offset by -wx, -wz like the macro chunks. The raster look is ringLook (rock, snow and gullies per pixel);
   Render mode draws the same rule into maps (tracer.js). Rebuilt on onHorizon (new grid or window). */
import LOD from './presets/lod.json' with { type: 'json' };
import * as THREE from 'three/webgpu';
import { attribute, mix as tMix, float, vec2, vec3, vec4, positionWorld, cameraPosition, cameraViewMatrix, exp, uniform, smoothstep, mx_noise_float, normalWorld, texture, dot, length } from 'three/tsl';
import { macro, onHorizon, onShade } from './world.js';
import { ringH, ringMix, ringShadow, TILE, RIN, HH } from './horizon.js';
import { fineT, rockT, macroBright, topU, TR_ROCK } from './chunks.js';
import { HALF } from './height.js';
import { NF, FCELL } from './fine.js';
import { S } from '../state.js';
import { sstep } from '../lib/util.js';
import { vn } from './height.js';
import LOOK from './presets/look.json' with { type: 'json' };
import { canopyCol, onCrowns, farCrown, CROWNS } from './canopy.js';
import { FOGC } from '../fog.js';
import { sssN, sunU } from '../snowmat.js';
import { skyK, skyShare, SK } from './skybake.js';
import { tangents } from './tracerGround.js';

/* ring radii: 1.8 % steps, at most 350 m apart (wider steps sampled a distant crest into evenly spaced teeth) */
const RAD = [];
for (let r = RIN; r < HH; r += Math.min(r * 0.018, 350)) RAD.push(r);
RAD.push(HH);
const K = RAD.length;
const SIDE = 260;
const P = SIDE * 4;
export const { aerial: AER } = LOOK.ring;
/* the ring's forest = the 2.5-5 km far canopy's colour (canopy.js canopyCol: mostly-conifer crowns with their snow patches at LOOK.ring.forest cover over the
   snowy forest floor), so the land past 5 km continues the canopy instead of turning near black */
const SNOWG = [0.9, 0.93, 0.98];
const ringForest = () => canopyCol({ ...LOOK.ring.forest, snag: 0 }, LOOK.layer.forest, farCrown(CROWNS)),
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

function build() {
 const hz = macro.hz;
 const on = !!(hz && macro.world && macro.grid);
 if (mesh) mesh.visible = on && !tracing;
 if (!on) return;
 const { wx, wz, L0 } = macro.world;
 const g = macro.grid;
 const pos = new Float32Array(K * P * 3);
 const fw = new Float32Array(K * P);
 const amp = new Float32Array(K * P * 4); /* slope of the ring's broad shape (x, z) and the weights of the two copies of the macro ground */
 const m0 = [0, 0, 0], m1 = [0, 0, 0];
 wxu.value = wx;
 wzu.value = wz;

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
  fw[i] = f * (1 - Math.min(1, steep) * 0.85) * (1 - sn);
 }
 geo.setAttribute('amp', new THREE.BufferAttribute(amp, 4));
 geo.setAttribute('shade', new THREE.BufferAttribute(new Float32Array(K * P).fill(1), 1));
 geo.setAttribute('fw', new THREE.BufferAttribute(fw, 1));
 geo.computeBoundingSphere();
 if (!mesh) {
  mesh = new THREE.Mesh(geo, ringLook());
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
/* tr: the colour alone, drawn from above into the path tracer's map (tracer.js): a uniform with the render camera's position */
function ringLook(tr) {
 const m = tr ? new THREE.MeshBasicNodeMaterial({ fog: false, side: THREE.DoubleSide }) : new THREE.MeshPhysicalNodeMaterial({ roughness: 0.9, metalness: 0 });
 const P = positionWorld.add(vec3(wxu, 0, wzu)), A = attribute('amp', 'vec4'), fw = attribute('fw', 'float'), dist = positionWorld.sub(tr ?? cameraPosition).length(),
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
  /* the strip past the border (ringH, horizon.js): the first 900 m go from the edge's slope continued (tapering over 700 m) to the mirrored ground; the shader's slope follows, so lighting and the snow / rock choice match the mesh */
  dxo = P.x.abs().sub(HALF).max(0), dzo = P.z.abs().sub(HALF).max(0), bb = smoothstep(0, 900, dxo.max(dzo)),
  tpd = u => u.lessThan(700).select(float(1).sub(u.div(350)), float(0)),
  cont = s => vec2(dxo.greaterThan(0).select(s.x.clamp(-0.8, 0.8).mul(tpd(dxo)), s.x), dzo.greaterThan(0).select(s.y.clamp(-0.8, 0.8).mul(tpd(dzo)), s.y)),
  strip = (g0, s) => tMix(cont(s), g0, bb),
  gr = strip(A.xy.add(s1.xy.mul(f1).mul(A.z)).add(vec2(g2.x.mul(TILE.c).sub(g2.y.mul(TILE.n)), g2.x.mul(TILE.n).add(g2.y.mul(TILE.c))).mul(A.w)), at(P.xz.clamp(-HALF, HALF)).xy),
  rib = s1.z.div(3).add(s1.w.div(11)).mul(A.z).add(s2.z.div(3).add(s2.w.div(11)).mul(A.w.div(TILE.s))).clamp(-1.5, 1.5),
  nW = vec3(gr.x.negate(), 1, gr.y.negate()).normalize(),
  sl = float(1).sub(nW.y),
  nw = nW.abs().pow(4), nws = nw.div(nw.x.add(nw.y).add(nw.z)),
  ph = sc => texture(rockT.d, P.zy.div(sc)).r.mul(nws.x).add(texture(rockT.d, P.xz.div(sc)).r.mul(nws.y)).add(texture(rockT.d, P.xy.div(sc)).r.mul(nws.z)).sub(0.2773),
  b1 = ph(230), b2 = ph(870),
  chute = mx_noise_float(vec3(P.x.div(60), P.y.div(420), P.z.div(60)).add(17.3)).mul(0.07),
  bw = tMix(0.035, 0.09, smoothstep(5000, 30000, dist)),
  /* wall / snowfield / mixed as in chunks.js groundNodes: the ~160 m slope (a coarse mip of the same texture), wind aspect and altitude pick the face type; rib and chute act on the mixed faces only */
  /* both copies of the ground, as gr above: past ~6 km the second one carries the relief */
  p2 = float(1).sub(tri.sub(1).abs()).mul(2).sub(1).mul(TILE.L),
  mip = (p, l) => texture(fineT(), p.add(HALF).div(FCELL).add(0.5).div(NF)).level(l),
  grAt = l => { const h2 = mip(p2, l).xy.mul(f2).div(TILE.s); return strip(A.xy.add(mip(p1.clamp(-HALF, HALF), l).xy.mul(f1).mul(A.z)).add(vec2(h2.x.mul(TILE.c).sub(h2.y.mul(TILE.n)), h2.x.mul(TILE.n).add(h2.y.mul(TILE.c))).mul(A.w)), mip(P.xz.clamp(-HALF, HALF), l).xy); },
  grL = grAt(5),
  sL = dot(grL, grL).add(1).pow(-0.5).oneMinus(),
  ddL = grL.negate().div(length(grL).max(1e-4)),
  fm = sL.add(mx_noise_float(vec3(P.x.div(420), P.y.div(320), P.z.div(420)).add(37.7)).mul(0.05)).add(dot(ddL, vec2(0.8, 0.6)).mul(0.025)).add(smoothstep(topU.sub(900), topU.sub(150), P.y).mul(0.05)),
  wallF = smoothstep(0.3, 0.4, fm), snowF = smoothstep(0.24, 0.14, fm),
  mixK = tMix(0.3, 1, smoothstep(0.28, 0.2, fm).mul(smoothstep(0.1, 0.18, fm)).max(smoothstep(0.4, 0.3, fm).mul(smoothstep(0.2, 0.28, fm)))),
  /* the rock line as chunks.js groundNodes draws it from 1100 m on (so the 5 km edge shows no seam): the slope over ~40-80 m (a mid mip of the 5 m slope texture) against a 44 degree line, the 160 m slope, the 80 m convexity and the sun side moving it; no photo or chute noise */
  grB = grAt(3),
  thB = float(1 - Math.cos((44 * Math.PI) / 180)),
  tN = dot(grB, grB).add(1).pow(-0.5).oneMinus().add(sL.sub(0.17).mul(0.5).clamp(-0.04, 0.05)).add(s1.w.mul(A.z).add(s2.w.mul(A.w).div(TILE.s)).div(7).clamp(-1, 1).mul(0.034)).add(dot(ddL, vec2(0.8, 0.6)).mul(0.012)),
  bwN = tMix(0.008, 0.014, smoothstep(5000, 30000, dist)),
  t = sl.mul(1.08).add(wallF.mul(0.06)).sub(snowF.mul(0.07)).add(rib.mul(0.19).add(chute).mul(mixK)).add(b1.mul(1.3)).add(b2.mul(0.9)),
  rock = smoothstep(thB.sub(bwN), thB.add(bwN), tN),
  rockC = vec3(0.15, 0.147, 0.144).mul(b1.mul(3).add(b2.mul(2.5)).add(1).clamp(0.4, 1.8)),
  a = exp(dist.sub(4500).max(0).div(-AER.dist)).oneMinus(), haze = vec3(...AER.tint),
  /* open ground is snow, as inside 5 km; the forest stands on it in dark stands with ragged edges and clearings, not as one even tint */
  wood = smoothstep(0.5, 0.62, fw.mul(0.62).add(mx_noise_float(vec3(P.x.div(900), 3.3, P.z.div(900))).mul(0.3)).add(mx_noise_float(vec3(P.x.div(210), 8.1, P.z.div(210))).mul(0.17)).add(mx_noise_float(vec3(P.x.div(55), 2.3, P.z.div(55))).mul(0.1).add(mx_noise_float(vec3(P.x.div(17), 6.2, P.z.div(17))).mul(0.045)).mul(smoothstep(16000, 6000, dist))).add(b1.mul(0.5)).add(rib.mul(-0.06))).mul(smoothstep(0.03, 0.2, fw)).mul(0.8),
  gnd = tMix(vec3(...SNOWG), vec3(...FOREST).add(dF).mul(LOD.canopyLook.ring * (tr ? LOD.canopyLook.traced : 1)), wood),
  /* tracer: the near ground's rock is Live's albedo x steepShade x 0.806 (TR_ROCK 0.5 / 0.62), the ring's rock has no steep shade in Live, so only the 0.806 (it came out 1.6x as bright as the chunks' rock out here, the pale far peaks) */
  /* the border at 5 km: the macro's rock there is 0.185 x steepShade (Live) or x TR_ROCK (bake) = 0.115 / 0.0925, the ring's own 0.15 was 1.31 / 1.62 x as bright (a visible step): the ring's rock takes the macro's albedo at the edge and grows into its own over 2 km */
  rk0 = tr ? 0.185 * TR_ROCK / 0.15 : 0.185 * LOOK.steepShade / 0.15, rk1 = tr ? TR_ROCK / LOOK.steepShade : 1,
  rockK = tMix(rk0, rk1, smoothstep(5000, 7000, P.x.abs().max(P.z.abs()))),
  c = tMix(gnd, rockC.mul(rockK), rock).mul(tMix(0.8, 1.05, smoothstep(-1.1, 0.9, rib)));
 /* aerial perspective: lighter and bluer with distance (1 - e^(-d / AER.dist), counted from the 5 km edge: the ground inside it has none, so a start at the camera drew a tone step there), under the pipeline's own height fog */
 if (tr) {
  /* rock turned from the sun, as chunks.js reliefK: the ring's mesh is 80 m and coarser and shades itself there whatever its normal map says, so the bake holds what the light on the shader's own relief (nW) is of the sky light left; where the mesh is in the sun the normal map does it */
  const a1 = float(1).sub(shadowK).div(1 - LOOK.shadow), sh = attribute('shade'), nl = normalWorld.dot(sunU), g = a1.mul(3.1),
   k = tMix(tMix(shadowK, float(1), sh).mul(g.mul(nW.dot(sunU).max(0)).add(tMix(1, 0.8, a1))), float(1), sh.mul(smoothstep(0, 0.12, nl)));
  m.bakeNormalView = cameraViewMatrix.mul(vec4(nW, 0)).xyz;
  return (m.colorNode = tMix(c.mul(tMix(float(1), k, rock)), haze.mul(0.75), a.mul(AER.k))), m; /* the haze's own light is added by clouds.wgsl.js getCloudVeil (macro/cloudRender.js) */
 }
 m.normalNode = cameraViewMatrix.mul(vec4(nW, 0)).xyz.normalize();
 /* the sky view past 5 km: the mean of the baked world (SK.mean 0.93) on the sky share of the light, so the chunks' fade to their baked value meets the ring without a step */
 const ringSky = float(1).sub(float(1 - SK.mean).mul(skyK).mul(skyShare));
 m.colorNode = tMix(c.mul(macroBright).mul(ringSky).mul(tMix(shadowK, float(1), attribute('shade'))), haze.mul(0.75), a.mul(AER.k));
 m.sssGate = attribute('shade'); /* snowmat.js: no glow in the mountains' shadow */
 m.emissiveNode = FOGC.mul(haze).mul(a.mul(AER.k * 0.5)).add(sssN.mul(rock.oneMinus()).mul(wood.oneMinus())); /* the near snow's own glow */
 return m;
}
/* the ring for the path tracer (tracer.js): its geometry with the uv of the ground maps and the tangents their normals are written in; ringPlan.js cuts it up. ringBake(eye) draws its colour and normal from above */
export const RSPLIT = 16000;
export const ringPT = () => {
 if (!mesh || !macro.hz) return null;
 const g = mesh.geometry, p = g.attributes.position.array, n = p.length / 3, w = new Float32Array(n * 2), q = new THREE.BufferGeometry();
 for (let i = 0; i < n; i++) (w[i * 2] = 0.5 + p[i * 3] / 900), (w[i * 2 + 1] = 0.5 - p[i * 3 + 2] / 900);
 for (const k of ['position', 'normal', 'amp', 'fw', 'shade']) q.setAttribute(k, g.attributes[k]);
 q.setAttribute('uv', new THREE.BufferAttribute(w, 2));
 q.setAttribute('tangent', new THREE.BufferAttribute(tangents(p, g.attributes.normal.array, n, -1, true), 4));
 q.setIndex(g.index);
 return q;
};
export const ringBake = eye => ringLook(eye);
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
