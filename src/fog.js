// ---------- fog / snowfall: height-falloff fog (editor TSL node + traced volumes), valley pockets, visibility, falling snow ----------
import { cvs } from './lib/dom.js';
import * as THREE from 'three/webgpu';
import {
 mix,
 vec2 as tV2,
 fog as tFog,
 uniform as tUni,
 float as tF,
 exp as tExp,
 positionView as tPV,
 texture as tTex,
 equirectUV,
 positionWorldDirection as tDir,
 smoothstep as tSmooth,
 positionWorld as tPW,
 cameraPosition as tCP,
 renderGroup
} from 'three/tsl';
import { FogVolumeNodeMaterial } from 'gpt/webgpu/materials/FogVolumeNodeMaterial.js';
import { FogVolumeMaterial } from 'gpt/materials/surface/FogVolumeMaterial.js';
import { fogMain, fogEnergy } from 'gpt/webgpu/nodes/medium.wgsl.js';
import { createNoise3D, createNoise4D } from 'simplex-noise';
import { D2R, mul } from './lib/util.js';
import { S, clampS } from './state.js';
import { pcam, ctlC, scene, sky } from './view.js';
import { H, Ht } from './terrainField.js';
import { ampAt } from './graph/lib/windstate.js';
import { stillNode } from './graph/sinks/windsway.js';
import { dirty, V3, terrain, traced, active } from './main.js';
import { MF } from './macro/field.js';
import { valleyOff, setValleyRef } from './macro/atmos.js';
import { groundH } from './macro/wire.js';
import FOGP from './fog.json' with { type: 'json' };

// ---------- fog / snowfall ----------
// fog density by height: exp(-k (y - base)) from -4 m to the fog height, the same in the editor and the tracer (vendor/gpt patched to integrate it exactly). FT / FKN / fogW only set the
// falloff (from the old hand-tuned profile) and the normalisation that keeps the density slider's total column of fog
// render-group uniforms: written every render call. Default (object-group) uniforms only reach the GPU when the mesh/material changes, so the fog froze at its load-time value and a split view's top pass (FOGD 0) never differed
const FT = FOGP.profile.t /* height share of the fog layer */,
 FKN = FOGP.profile.k /* relative density there at Ground hugging 1 (fog.json) */,
 fogW = fo => FT.map((t, i) => (1 + (FKN[i] - 1) * fo) * (t <= 0.7 ? 1 : (s => s * s * (3 - 2 * s))((1 - t) / 0.3))),
 fogAvg = w => w.reduce((a, x, i) => (i ? a + ((FT[i] - FT[i - 1]) * (x + w[i - 1])) / 2 : 0), 0);
const rUni = v => tUni(v).setGroup(renderGroup),
 FB0 = rUni(-4),
 FTOP = rUni(66),
 FKK = rUni(0.04),
 FOGK = rUni(0.6),
 /* world.on (10 km macro world): FARK 1 drops the hard 2.4-3.1 km fade to solid fog, so the haze is the optical depth law all the way to 60 km; FOGCAP raises the 440 m caps of the sky and reflection haze */
 FARK = rUni(0),
 FOGCAP = rUni(440),
 fogOD = (() => {
  const vo = valleyOff(tPW.xz) /* phase 5: the layer drapes over the low-passed macro land at the point (0 without the world) */,
   b0 = FB0.add(vo),
   b1 = FTOP.add(vo),
   m = tCP.y.add(tPW.y).mul(0.5),
   hh = tCP.y.sub(tPW.y).abs().mul(0.5).max(0.5),
   a = m.sub(hh).clamp(b0, b1),
   b = m.add(hh).clamp(b0, b1),
   x = b.sub(a).mul(FKK).max(1e-5);
  return tExp(a.sub(b0).mul(FKK).negate())
   .mul(b.sub(a))
   .mul(tF(1).sub(tExp(x.negate())).div(x))
   .div(hh.mul(2));
 })(); // mean of exp(-k (y - base)) over the height span the camera->point ray crosses (0 outside the layer)
export const FOGC = rUni(new THREE.Color()),
 FOGD = rUni(0),
 FOGE = rUni(1); /* editor haze on (1) / off (0) per pass: a Live pane draws its own fog, the Editor panes beside it keep this one */
export let fogD0 = 0;
export { FB0, FTOP, FKK, FOGK, FOGCAP, FARK };
export const FPK = 0.3 / 0.65; /* tracer fog slab / editor haze density with valley pockets on (applyFog); Live's froxel fogDk uses the same ratio */
export const fogWorld = on => ((FARK.value = on ? 1 : 0), (FOGCAP.value = on ? 60000 : 440)); // height-falloff uniforms for live/volfog.js
scene.fogNode = tFog(
 FOGC,
 tF(1)
  .sub(tExp(tPV.length().negate().mul(FOGD).mul(fogOD)))
  .max(tSmooth(2400, 3100, tPV.length()).mul(FOGD.sign()).mul(tF(1).sub(FARK)))
  .mul(FOGE)
); // by distance, not view depth, so the haze doesn't shift as the camera turns; the terrain's far edge (450 m) melts fully into the fog
// the edit-view sky gets the same haze, for the fog a ray crosses up to the slab tops (FOGK = column mean / bottom density) (all of it at and below the horizon), so sky and fogged ground meet without a seam
export const FOGH = rUni(0),
 BGI = rUni(1),
 BGF = rUni(1),
 BGD = rUni(1),
 BGS = rUni(0); /* Live: the haze veil never darkens the sky (the tracer's in-scatter is lit by the same env, so fog only adds light to the sky) */ /* likewise the haze density scale (Live: the tracer's thinner slab) */ /* scale of the sky haze colour: 1 in the editor, Live dims it by the fog layer's diffuse transmission (live/froxel.js ambT) */
// clouds over the edit / Live sky (S.clouds; the env and the tracer keep the cloudless sky, so ground light and exposure hold): a baked tiling fBm on a
// plane above the camera, its coordinates squeezed along the wind (streak) and smeared by 5 taps for the long-exposure look; cover thresholds it, dark shades the cloud base.
// After three.js SkyMesh (MIT, examples/jsm/objects/SkyMesh.js: clouds from a baked tiling noise texture on a sky plane), reimplemented for this sky.
const CLU = { cover: rUni(0), dark: rUni(0), streak: rUni(0), dir: rUni(new THREE.Vector2(1, 0)) },
 /* full size and repeat wrap from the start (a 1x1 placeholder kept a clamped sampler); the data is filled on first use */
 clTex = Object.assign(new THREE.DataTexture(new Uint8Array(256 * 256 * 4), 256, 256), { wrapS: THREE.RepeatWrapping, wrapT: THREE.RepeatWrapping, magFilter: THREE.LinearFilter, minFilter: THREE.LinearMipmapLinearFilter, generateMipmaps: true }),
 clMake = () => {
  /* 256² periodic fBm: 4D simplex on a torus, so the texture tiles; 5 octaves, built once on first use (~0.2 s) */
  const N = 256,
   n4 = createNoise4D(mul(911)),
   d = clTex.image.data;
  for (let y = 0; y < N; y++)
   for (let x = 0; x < N; x++) {
    const a = (x / N) * 6.2832,
     b = (y / N) * 6.2832;
    let v = 0,
     A = 0.5;
    for (let o = 0, f = 1; o < 5; o++, f *= 2, A *= 0.5) v += A * n4(Math.cos(a) * f, Math.sin(a) * f, Math.cos(b) * f, Math.sin(b) * f);
    d.fill(Math.max(0, Math.min(255, (v * 0.6 + 0.5) * 255)), (y * N + x) * 4, (y * N + x) * 4 + 4);
   }
  clTex.needsUpdate = true;
  clTex.made = true;
 },
 clouds = (() => {
  const y = tDir.y,
   h = y.max(0.03).add(0.1),
   px = tDir.x.div(h),
   pz = tDir.z.div(h),
   u = px.mul(CLU.dir.x).add(pz.mul(CLU.dir.y)),
   v = pz.mul(CLU.dir.x).sub(px.mul(CLU.dir.y)),
   q = tV2(u.mul(tF(1).sub(CLU.streak.mul(0.92))), v).mul(0.06);
  let n = tF(0);
  for (let k = 0; k < 5; k++) {
   const o = tV2(CLU.streak.mul((k - 2) * 0.05), 0);
   n = n.add(tTex(clTex, q.add(o)).r.mul(0.65).add(tTex(clTex, q.mul(2.3).add(o.mul(2.3)).add(0.37)).r.mul(0.35)));
  }
  n = n.div(5);
  const fade = tSmooth(0, 0.18, y),
   c = tSmooth(tF(1).sub(CLU.cover).sub(0.12), tF(1.2).sub(CLU.cover), n).mul(fade);
  return tF(1).sub(c.mul(CLU.dark)).add(tF(1).sub(c).mul(CLU.cover).mul(fade).mul(0.08));
 })();
export function applyClouds() {
 clampS('clouds');
 const c = S.clouds;
 if (c.cover > 0 && !clTex.made) clMake();
 CLU.cover.value = c.cover;
 CLU.dark.value = c.dark;
 CLU.streak.value = c.streak;
 CLU.dir.value.set(Math.cos(c.dir * D2R), Math.sin(c.dir * D2R));
 dirty('env');
}
/* the sky as a cubic B-spline over its 256-row texture (4 bilinear taps, Sigg & Hadwiger 2005): plain bilinear made the gradient piecewise linear in elevation, a slope kink every 0.7 deg that read as
 concentric rings around the zenith in Live's sky and fog (the tracer's noise hides them). Level 0: the texture has no mips */
const skyBs = (uvN) => {
 const sz = tV2(sky.image.width, sky.image.height);
 const p = uvN.mul(sz).sub(0.5);
 const i = p.floor();
 const f = p.sub(i);
 const f2 = f.mul(f);
 const f3 = f2.mul(f);
 const w0 = f.negate().add(1).pow(3).div(6);
 const w1 = f3.mul(3).sub(f2.mul(6)).add(4).div(6);
 const w2 = f3.mul(-3).add(f2.mul(3)).add(f.mul(3)).add(1).div(6);
 const w3 = f3.div(6);
 const g0 = w0.add(w1);
 const g1 = w2.add(w3);
 const u0 = i.add(w1.div(g0)).sub(0.5).div(sz);
 const u1 = i.add(w3.div(g1)).add(1.5).div(sz);
 const t = (x, y) => tTex(sky, tV2(x, y)).level(0);
 return t(u0.x, u0.y).mul(g0.x).add(t(u1.x, u0.y).mul(g1.x)).mul(g0.y).add(t(u0.x, u1.y).mul(g0.x).add(t(u1.x, u1.y).mul(g1.x)).mul(g1.y));
};
const skyC = skyBs(equirectUV(tDir)).mul(BGI).mul(clouds);
scene.backgroundNode = mix(
 skyC,
 mix(FOGC.mul(BGF), FOGC.mul(BGF).max(skyC), BGS),
 tF(1).sub(
  tExp(
   FOGD.mul(BGD)
    .mul(FOGK)
    .negate()
    .mul(FOGH.div(tDir.y.max(1e-3)).min(FOGCAP))
  )
 )
);
// fog as visibility: meteorological range V = 3.912 / extinction (2% contrast, Koschmieder) at eye height, i.e. in the bottom slab (density × its normalised weight)
export const fogK = () => {
  const w = fogW(S.fog.falloff);
  return w[0] / fogAvg(w);
 },
 fogVis2m = d => 3.912 / (d * fogK()),
 FV = {
  get m() {
   const v = fogVis2m(S.fog.density);
   return v < 100 ? Math.round(v * 10) / 10 : Math.round(v);
  },
  set m(v) {
   S.fog.density = +(3.912 / (v * fogK())).toPrecision(6);
   S.fog.on = true; /* a visibility was asked for: with the fog switched off the slider did nothing */
  }
 };
// the tracer's fog: a single round layer (48-gon: a square's corners made the horizon haze thicker looking diagonally) with height falloff (vendor/gpt, patched: heightFalloff / heightBase)
let fogFall = [0.04, -4],
 fogAt = null; /* 10 km map: where the layer was last anchored */
/* the layer sits on the ground under the camera there (a layer fixed at the map's centre was left behind: no visibility setting did anything a few km out or up a mountain). True when it moved */
export const fogFollow = () => {
 if (!MF.M) return false;
 const p = pcam.position;
 if (fogAt && Math.hypot(p.x - fogAt[0], p.z - fogAt[1]) < 60 && Math.abs(p.y - fogAt[2]) < 12) return false;
 applyFog();
 return true;
};
/* the 10 km map's main layer in the tracer is decided from the ray's height (vendor/gpt nodes/medium.wgsl.js "fogMain"), not by hitting its cylinder: the mesh is hidden there and its numbers go in as uniforms. Pockets, wisps and banks stay meshes */
export const fogAnalytic = (t = traced()) => !!(t && MF.M);
const fogBoxes = [0].map(() => {
 const b = new THREE.Mesh(new THREE.CylinderGeometry(0.5, 0.5, 1, 48), new FogVolumeNodeMaterial());
 b.userData.raster = b.material;
 b.userData.trace = new FogVolumeMaterial();
 scene.add(b);
 return b;
});
// flakes: camera-facing quads with a soft gaussian alpha (no hard edges), so near ones read as soft specks/streaks, not opaque chips
import WX from './gen/weather.json' with { type: 'json' };
const FK = WX.flake; /* near-flake size / stretch / tone: gen/weather.json flake */
/* flakes are re-anchored to the camera every frame: their last-frame instance matrix is another place, so velocity (TRAA, motion blur) must take this frame's */
export const flakeMat = new THREE.MeshStandardMaterial({
 color: '#ffffff',
 emissive: '#c8d0dc',
 emissiveIntensity: 0.6,
 roughness: 0.9,
 transparent: true,
 opacity: 0.85,
 /* a flake writes its depth and discards its thin rim: Live's AO, GI and fog read the depth buffer, and a depth-less flake took the light of the ground behind it (dark specks, and near flakes as squares) */
 depthWrite: true,
 alphaTest: 0.3,
 side: THREE.DoubleSide,
 map: (() => {
  const N = 64,
   c = cvs(N),
   x = c.getContext('2d'),
   id = x.createImageData(N, N);
  for (let j = 0; j < N; j++)
   for (let i = 0; i < N; i++) {
    const d = Math.hypot(i - N / 2 + 0.5, j - N / 2 + 0.5) / (N / 2);
    id.data.set([255, 255, 255, (255 * Math.exp(-d * d * 3.2) * (1 - d * d) ** 2 * (d < 1)) | 0], (j * N + i) * 4);
   }
  x.putImageData(id, 0, 0);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
 })()
});
flakeMat.positionNode = stillNode();
export let snowMesh = null;
export function buildSnow() {
 if (snowMesh) {
  scene.remove(snowMesh);
  snowMesh.geometry.dispose();
  snowMesh.dispose();
  snowMesh = null;
 }
 clampS('snowfall');
 const F = S.snowfall;
 if (!F.on) return dirty('scene');
 pcam.updateMatrixWorld();
 const r = mul(11),
  tv = Math.tan((pcam.fov * D2R) / 2) * 1.15,
  th = tv * pcam.aspect,
  m = new THREE.Matrix4(),
  q = new THREE.Quaternion(),
  v = new THREE.Vector3(),
  sc = new THREE.Vector3(),
  qr = new THREE.Quaternion(),
  wh = new THREE.Color(1, 1, 1),
  wn = new THREE.Color(FK.nearTone, FK.nearTone, FK.nearTone);
 snowMesh = new THREE.InstancedMesh(new THREE.PlaneGeometry(2, 2), flakeMat, F.count);
 const dd = new Float32Array(F.count),
  cq = pcam.getWorldQuaternion(new THREE.Quaternion());
 for (let i = 0; i < F.count; i++) {
  const nr = i < F.count * 0.002,
   md = !nr && i < F.count * 0.07,
   /* a few near (.5-3 m) big soft out-of-focus flakes, a thin band at 3-12 m (the flakes that read as flakes in photographs: 2-4 px, sharp enough to see); the rest even in volume (d ∝ cbrt) */ d = nr
    ? 0.5 + r() * 2.5
    : md
     ? 3 + r() * 9
     : Math.cbrt(27 + r() * (F.area ** 3 - 27));
  v.set((r() * 2 - 1) * d * th, (r() * 2 - 1) * d * tv, -d).applyMatrix4(pcam.matrixWorld);
  dd[i] = d;
  const z = F.size * 0.9 *(0.25 + r() ** 2.5 * 1.35) * (nr ? FK.nearSize : d > F.area * 0.5 ? 0.7 : 1);
  const ang = F.streak > 0 ? (F.wind + (r() - 0.5) * 8) * D2R : r() * 6.2832;
  q.copy(cq).multiply(qr.set(0, 0, Math.sin(ang / 2), Math.cos(ang / 2))); // real flakes 2-5 mm, a few clumps, more tiny far ones; full random roll unless streaked by wind
  snowMesh.setMatrixAt(i, m.compose(v, q, sc.set(z, z * (nr ? FK.nearStretch : 1) + (F.streak > 0 ? 0.05 * F.streak * (0.8 + r() * 0.4) : 0), z)));
  snowMesh.setColorAt(i, nr ? wn : wh); // streak: fall ~1 m/s × shutter (slider = shutter × 10 s); white, sky glow (emissive) so no grey specks in shade
 }
 snowMesh.computeBoundingSphere();
 snowMesh.userData.b = { m: snowMesh.instanceMatrix.array.slice(), d: dd, h: tv, q0: pcam.quaternion.clone(), p0: pcam.position.clone() };
 snowMesh.frustumCulled = false;
 scene.add(snowMesh);
 if (S.anim.t) snowAt(S.anim.t);
 dirty('scene');
}
// timeline: flakes fall and sway, drift with the wind roll, and ride along with the camera (its rotation and move since the build) so the frame stays full; each wraps in a band around its own start, so t = 0 is exactly the built layout
const hsh = i => (Math.sin(i * 12.9898) * 43758.5453) % 1,
 wrapB = (s, h) => {
  s %= 2 * h;
  return s > h ? s - 2 * h : s;
 };
export function snowAt(t) {
 const m = snowMesh,
  b = m?.userData.b;
 if (!b) return;
 const A = m.instanceMatrix.array,
  dq = pcam.quaternion.clone().multiply(b.q0.clone().invert()),
  v = new V3(),
  a = S.snowfall.wind * D2R,
  cx = Math.cos(a),
  cz = Math.sin(a);
 for (let i = 0; i < m.count; i++) {
  const o = i * 16,
   h = 1 + b.d[i] * b.h * 1.2,
   r = Math.abs(hsh(i)),
   r2 = Math.abs(hsh(i + 0.5)),
   fall = wrapB((0.7 + 0.5 * r) * t, h),
   dr = wrapB((0.3 + 0.5 * r2) * t, h) + 0.12 * (Math.sin(t * 1.3 + i) - Math.sin(i));
  for (let c = 0; c < 3; c++) {
   v.fromArray(b.m, o + c * 4)
    .applyQuaternion(dq)
    .toArray(A, o + c * 4);
  }
  v.set(b.m[o + 12] - b.p0.x, b.m[o + 13] - b.p0.y, b.m[o + 14] - b.p0.z).applyQuaternion(dq);
  const k = ampAt(pcam.position.x + v.x, pcam.position.z + v.z); /* leeward shelter (windField Region): flakes inside it drift less */
  A[o + 12] = pcam.position.x + v.x + dr * cx * k;
  A[o + 13] = pcam.position.y + v.y - fall;
  A[o + 14] = pcam.position.z + v.z + dr * cz * k;
 }
 m.instanceMatrix.needsUpdate = true;
 dirty('xf');
}

// editor fog is unlit, so tint it by sky + sun strength (defaults give 1); the path tracer lights its fog for real
// fog colour = the picker as a tint on the horizon light (sky bottom + some sun, hue only), so fog and sky meet without a seam
const fogCol = c => {
 const b = new THREE.Color(S.sky.bottom).add(new THREE.Color(S.sun.color).multiplyScalar(Math.min(1, S.sun.intensity) * 0.35)),
  l = b.r * 0.2126 + b.g * 0.7152 + b.b * 0.0722 || 1;
 return c.set(S.fog.color).multiply(b.multiplyScalar(1 / l).lerp(new THREE.Color(1, 1, 1), 0.4));
};
// trace albedo: neutral water droplets (white, .995), the traced sky + sun light colours the fog for real (a tint here counted that colour twice and made the other channels absorb); glow < 1 dims it. The picker tint stays on the editor preview
const fogTr = (m, k) => m.color.setScalar(0.995 * Math.min(1, k));
export const tintFog = () => {
 const k = (S.sky.intensity * 0.8 + S.sun.intensity * 0.57) * Math.min(1, S.fog.glow * 1.4);
 fogCol(FOGC.value).multiplyScalar(k);
 allFog().forEach(b => {
  fogCol(b.userData.raster.color).multiplyScalar(k);
  fogTr(b.userData.trace, b.userData.tk ?? S.fog.glow);
 });
 syncFogMain();
};
// valley-fog pockets: 2 nested domes (bigger = thinner) per hollow of the terrain, so fog pools and edges fade instead of a flat sheet.
// the tracer sums nested volumes (stack of 4: slab + 3 layers), so pockets are kept apart and every layer gets its own material
const pockets = new THREE.Group();
const FVM = new WeakMap(),
 fvS = new THREE.Sphere();
scene.add(pockets);
export const allFog = () => [...fogBoxes, ...pockets.children],
 /* the pockets, wisps and banks as ellipsoids for the Live froxel fog: per volume 3 rows of the world -> unit-sphere map (its mesh's bounding box) and (density, ground height); empty when the fog is off, as in the tracer */
 fogVols = (n, fr) => {
  const out = [];
  if (!S.fog.on) return out;
  for (const b of pockets.children) {
   if (out.length >= n) break;
   const g = b.geometry;
   g.boundingSphere ?? g.computeBoundingSphere();
   b.updateMatrixWorld();
   if (!fr.intersectsSphere(fvS.copy(g.boundingSphere).applyMatrix4(b.matrixWorld))) continue;
   /* the map is kept per volume until it moves: Live asks every frame, and building it anew (a matrix inverse and ten objects per volume) fed the garbage collector */
   let v = FVM.get(b);
   if (!v || v.g !== g || !v.m.equals(b.matrixWorld)) {
    g.boundingBox ?? g.computeBoundingBox();
    const c = g.boundingBox.getCenter(new THREE.Vector3());
    const h = g.boundingBox.getSize(new THREE.Vector3()).multiplyScalar(0.5);
    const e = new THREE.Matrix4().multiplyMatrices(b.matrixWorld, new THREE.Matrix4().makeTranslation(c.x, c.y, c.z).scale(h)).invert().elements;
    FVM.set(b, (v = { g, m: b.matrixWorld.clone(), r: [0, 1, 2].map(r => new THREE.Vector4(e[r], e[4 + r], e[8 + r], e[12 + r])).concat([new THREE.Vector4()]) }));
   }
   v.r[3].set(S.fog.density * b.userData.dk, b.userData.hy, 0, 0);
   out.push(v.r);
  }
  return out;
 },
 AIR = 1200,
 fogShow = b => S.fog.on || fogBoxes.includes(b); // fog off still leaves clear winter air (~1.2 km visibility, no pockets): real air always fades distance
// forward-scatter glow: the traced sun lights the fog, a mild forward bias (0 -> 0.22) brightens fog looking toward the sun and leaves it flatter away from it
const fogAn = a => Math.min(0.9, a + 0.22 * (1 - a));
const fogDens = () => (S.fog.on ? S.fog.density : 3.912 / ((MF.M ? 12000 : AIR) * fogK())); // world.on: clear air carries 12 km, so the far mountains fade instead of vanishing at 1.2 km
let pockK = '',
 slabK = '';
// pockets are placed again only when their count or the terrain changed; slider ticks just set the material values (no new shaders)
export function buildPockets() {
 const f = S.fog,
  cp = pcam.position,
  cd = pcam.getWorldDirection(new THREE.Vector3()),
  key = [f.pockets, S.terrain.seed, terrain.geometry.id, Math.round(cp.x / 40), Math.round(cp.z / 40), Math.round(Math.atan2(cd.x, cd.z) * 2)].join();
 if (key === pockK)
  return pockets.children.forEach(b => {
   for (const m of [b.userData.raster, b.userData.trace]) {
    m.density = f.density * b.userData.dk;
    m.color.set(f.color);
    m.scatterAnisotropy = fogAn(f.aniso);
   }
   b.userData.tk = f.glow;
   fogTr(b.userData.trace, f.glow);
   fogHF(b);
  });
 pockK = key;
 pockets.children.forEach(b => {
  b.geometry.dispose();
  b.userData.raster.dispose();
  b.userData.trace.dispose();
 });
 pockets.clear();
 const r = mul(S.terrain.seed * 31 + 5),
  P = [];
 for (let x = -330; x <= 330; x += 30)
  for (let z = -330; z <= 330; z += 30) {
   const px = x + (r() - 0.5) * 20,
    pz = z + (r() - 0.5) * 20,
    h = H(px, pz);
   let s = 0,
    low = true;
   for (let a = 0; a < 8; a++) {
    const n = H(px + Math.cos(a * 0.785) * 30, pz + Math.sin(a * 0.785) * 30);
    s += n - h;
    if (n < h) low = false;
   }
   if (low || r() < 0.12) P.push({ x: px, z: pz, h, d: s / 8 + r() * 0.3 });
  }
 P.sort((a, b) => b.d - a.d);
 const keep = [];
 for (const p of P) {
  if (keep.length >= (f.pockets ?? 0)) break;
  p.R = 15 + r() * 45;
  if (keep.every(q => Math.hypot(p.x - q.x, p.z - q.z) > 2.1 * (p.R + q.R))) keep.push(p);
 }
 for (const p of keep) {
  const k = 0.8 + r() * 2.2,
   ht = 3 + r() * 9;
  [
   [2, 2.2, 0.3],
   [1, 1.1, 0.55]
  ].forEach(([w, hh, d]) => {
   // domes (ellipsoids centred on the ground): the path through one thins to 0 at its rim and top, where a box's flat top and walls cut a hard line
   const b = new THREE.Mesh(new THREE.SphereGeometry(0.5, 32, 16), new FogVolumeNodeMaterial());
   b.userData.raster = b.material;
   b.userData.trace = new FogVolumeMaterial();
   const y1 = p.h + ht * hh,
    y0 = 2 * p.h - y1;
   b.scale.set(2 * p.R * w * (0.8 + r() * 0.4), y1 - y0, 2 * p.R * w * (0.8 + r() * 0.4));
   b.position.set(p.x, (y0 + y1) / 2, p.z);
   b.rotation.y = r() * 3;
   for (const m of [b.userData.raster, b.userData.trace]) {
    m.density = f.density * k * d;
    m.color.set(f.color);
    m.scatterAnisotropy = fogAn(f.aniso);
   }
   b.userData.tk = f.glow;
   fogTr(b.userData.trace, f.glow);
   b.userData.dk = k * d;
   b.userData.hy = p.h;
   fogHF(b);
   pockets.add(b);
  });
 }
 // ground wisps (28-128 m out: the near field stays clear so close trunks keep their darks, the banks step the depth): low, snaking, noise-edged streamers of denser fog; never overlap each other (slab + 2 pocket boxes + 1 wisp = the tracer's 4-volume stack)
 const n3 = createNoise3D(mul(S.terrain.seed * 13 + 1)),
  W = [];
 for (let t = 0; W.length < (f.pockets ?? 0) && t < 3000; t++) {
  const a = 6 + r() ** 1.5 * 12,
   R = a * 1.6,
   dd = 20 + r() * 108,
   an = Math.atan2(cd.x, cd.z) + (r() - 0.5) * 1.6,
   x = cp.x + Math.sin(an) * dd,
   z = cp.z + Math.cos(an) * dd;
  if (W.every(w => Math.hypot(w.x - x, w.z - z) > w.R + R)) W.push({ x, z, a, R });
 }
 const mkW = (x, z, a, b, c, o, k, rot) => {
  const g = new THREE.IcosahedronGeometry(1, 2),
   P = g.attributes.position;
  for (let i = 0; i < P.count; i++) {
   const vx = P.getX(i),
    vy = P.getY(i),
    vz = P.getZ(i),
    m = 1 + 0.3 * n3(vx * 1.1 + o, vy * 1.1, vz * 1.1);
   P.setXYZ(i, vx * a * m, vy * c * m, vz * b * m);
  }
  const w = new THREE.Mesh(g, new FogVolumeNodeMaterial());
  w.userData.raster = w.material;
  w.userData.trace = new FogVolumeMaterial();
  w.position.set(x, H(x, z) + c * 0.3, z);
  w.rotation.y = rot;
  for (const m of [w.userData.raster, w.userData.trace]) {
   m.density = f.density * k;
   m.color.set(f.color);
   m.scatterAnisotropy = fogAn(f.aniso);
  }
  w.userData.tk = f.glow;
  fogTr(w.userData.trace, f.glow);
  w.userData.dk = k;
  w.userData.hy = H(x, z);
  fogHF(w);
  pockets.add(w);
 };
 for (const { x, z, a } of W) {
  const b = a * (0.3 + r() * 0.25),
   c = 0.5 + r() * Math.min(2.2, a * 0.2),
   ph = r() * 6.283,
   o = r() * 99,
   k = 1.8 + r() * 3.6; // patchier: denser banks, thinner slab between
  mkW(x, z, a, b, c, o, k, r() * 6.283);
 }
 // depth layering (own hash RNG, no r() draws): the slab is thin near the viewer so close trunks keep contrast; many more small/medium pockets between the trunks (8-125 m, non-overlapping with every other wisp so the tracer's
 // 4-volume stack never overflows) with a wide density range (some near-clear, some banks) and denser the farther out, so far trunks fade while near ones stay dark. Count 2x the pockets slider on top of the base wisps
 const hr = (i, j) => {
  const v = Math.sin(i * 127.1 + j * 311.7 + S.terrain.seed * 17.3) * 43758.5453;
  return v - Math.floor(v);
 };
 for (let t = 0, n = 0; n < 2 * (f.pockets ?? 0) && t < 1500; t++) {
  const a = 3 + hr(t, 1) ** 1.5 * 9,
   R = a * 1.6,
   dd = 8 + hr(t, 2) ** 1.3 * 117,
   an = Math.atan2(cd.x, cd.z) + (hr(t, 3) - 0.5) * 1.8,
   x = cp.x + Math.sin(an) * dd,
   z = cp.z + Math.cos(an) * dd;
  if (!W.every(w => Math.hypot(w.x - x, w.z - z) > w.R + R)) continue;
  W.push({ x, z, a, R });
  n++;
  const k = (0.4 + hr(t, 4) ** 1.4 * 5) * (0.5 + dd / 60); // far pockets denser: near field stays crisp, distance fades
  mkW(x, z, a, a * (0.35 + hr(t, 5) * 0.4), 0.8 + hr(t, 6) * Math.min(3.5, a * 0.45), hr(t, 7) * 99, k, hr(t, 8) * 6.283);
 }
 // distant fog banks (their near end 160 m+ out, up to 1.4 km: past the wisps so the tracer's 4-volume stack never overflows): long flat lenses lying low along the far land, thicker in
 // the valleys, so ridges behind each other separate into layers of haze instead of one even fade. Same height falloff as the main layer, so they thin upward too
 for (let i = 0, t = 0; i < Math.ceil((f.pockets ?? 0) * 0.75) && t < 200; t++) {
  const L = 140 + r() * 380,
   dd = 160 + L / 2 + r() ** 0.8 * 900,
   an = Math.atan2(cd.x, cd.z) + (r() - 0.5) * 2.2,
   x = cp.x + Math.sin(an) * dd,
   z = cp.z + Math.cos(an) * dd,
   Wd = L * (0.25 + r() * 0.3),
   ht = 10 + r() * 22;
  if (pockets.children.some(o => o.userData.bank && Math.hypot(o.position.x - x, o.position.z - z) < (o.userData.bank + L) * 0.5)) continue;
  const g = new THREE.IcosahedronGeometry(0.5, 3),
   P = g.attributes.position,
   o = r() * 99;
  for (let j = 0; j < P.count; j++) {
   const vx = P.getX(j),
    vy = P.getY(j),
    vz = P.getZ(j),
    m = 1 + 0.18 * n3(vx * 2 + o, vy * 2, vz * 2);
   P.setXYZ(j, vx * L * m, vy * ht * 2 * m, vz * Wd * m);
  }
  const b = new THREE.Mesh(g, new FogVolumeNodeMaterial()),
   y = Math.min(H(x, z), H(x + 60, z), H(x - 60, z), H(x, z + 60), H(x, z - 60)),
   k = 0.5 + r() * 2.2;
  b.userData.raster = b.material;
  b.userData.trace = new FogVolumeMaterial();
  b.position.set(x, y, z);
  b.rotation.y = an + Math.PI / 2 + (r() - 0.5) * 0.8;
  for (const m of [b.userData.raster, b.userData.trace]) {
   m.density = f.density * k;
   m.color.set(f.color);
   m.scatterAnisotropy = fogAn(f.aniso);
  }
  b.userData.tk = f.glow;
  fogTr(b.userData.trace, f.glow);
  Object.assign(b.userData, { dk: k, hy: y, bank: L });
  fogHF(b);
  pockets.add(b);
  i++;
 }
}
// pockets, wisps and banks share the main layer's falloff (from their own ground): the tracer sums volumes with one falloff exactly
const fogHF = b => Object.assign(b.userData.trace, { heightFalloff: fogFall[0], heightBase: b.userData.hy });
export const fogVis = (t = traced()) => {
 pockets.visible = t;
 allFog().forEach(b => {
  b.visible = fogShow(b) && (t || active === pcam) && !(t && MF.M && b === fogBoxes[0]); /* a render always looks through the camera, whatever view the editor had active: without the t it lost its fog there */
  b.material = b.userData[t ? 'trace' : 'raster'];
 });
 syncFogMain(t); /* with the mesh: hidden here without the uniforms switched on, Render had no main layer at all */
}; // editor preview: slabs only, the tracer adds the pockets (t: per pane, so Live / editor panes beside a Render pane keep the raster fog)
/* the main layer's material as the kernels derive it (GLTFShadingModel writeMaterialsBuffer / getMaterialMedium): extinction = density, falloff and base height, albedo = colour, anisotropy; its height range is the mesh's.
   Fog off: no layer, as in Live (froxel.js fogDk is 0 there): the 12 km clear air, flat and up to 4 x denser on the valley floor, put 28 % haze on the forest 1.5 km away. Camera rays never sample it (b.w): they get Live's own layer, macro/cloudRender.js */
export const syncFogMain = (t = traced()) => {
 const b = fogBoxes[0], m = b.userData.trace, on = fogAnalytic(t) && S.fog.on && b.scale.y > 1;
 fogMain.a.value.set(m.density, m.density, m.density, m.heightFalloff ?? 0);
 fogMain.b.value.set(m.heightBase ?? 0, b.position.y + b.scale.y / 2, on ? 1 : 0, 1);
 fogMain.c.value.set(m.color.r, m.color.g, m.color.b, m.scatterAnisotropy ?? 0);
};
/* Render: the light of the fog bounces a path no longer makes (fog albedo .995, S.render.fogBounces of them): the sky's mean radiance, a third zenith and two thirds horizon, times how much a thick fog returns of it */
export const FOG_FILL = 0.5;
export const syncFogEnergy = sky => {
 const z = sky.zenith, h = sky.horizon, k = sky.k ?? 1;
 fogEnergy.value.set(((z.r + 2 * h.r) / 3) * k, ((z.g + 2 * h.g) / 3) * k, ((z.b + 2 * h.b) / 3) * k, FOG_FILL);
};
export const applyFog = () => {
 clampS('fog');
 const f = S.fog,
  w = fogW(f.falloff),
  avg = fogAvg(w);
 fogVis();
 const fd = fogDens();
 const pk = f.on && (f.pockets ?? 0); /* the tracer's slab is half density with pockets (the pockets add the rest, but only locally); the editor has no pockets, so at 100% its near field was 2x as foggy as the render: it gets 65% */
 fogD0 = ((fd * w[0]) / avg) * (pk ? 0.65 : 1);
 const E = FT.map(t => -4 + t * f.height),
  E1 = -4 + 0.085 * f.height;
 // ground mist follows the land: lift every slab top so the dense bottom layer covers the hills around the scene (75th percentile of terrain within 240 m + 2 m), else trees up a slope stand above the haze and read as pasted on
 const hs = [],
  W = MF.M,
  G = W ? groundH(Ht) : Ht,
  o = W ? pcam.position : ctlC.target;
 for (let x = -240; x <= 240; x += 30) for (let z = -240; z <= 240; z += 30) hs.push(G(o.x + x, o.z + z));
 hs.sort((a, b) => a - b);
 const lift = Math.max(0, hs[Math.floor(hs.length * 0.75)] + 2 - E1);
 if (W) {
  /* anchored: from 4 m under the ground at the camera (or the land around it, when that is higher) up through the fog height */
  const g = Math.max(hs[Math.floor(hs.length * 0.75)], G(o.x, o.z));
  for (let i = 0; i < E.length; i++) E[i] += g;
  fogAt = [o.x, o.z, o.y];
 } else for (let i = 1; i < E.length; i++) E[i] += lift;
 // one fog layer whose density falls off exponentially with height (the tracer integrates it exactly: no slab steps). The falloff follows the profile's drop from the ground to 60% of its height, and at least
 // to 1/6 at the top so the layer's lid never reads as an edge; ground density stays fd * w0 / avg, so eye-level visibility (the slider) is unchanged
 const y0 = E[0],
  y1 = E[7],
  k = Math.max(Math.log(w[0] / w[4]) / (E[4] - y0), Math.log(6) / (y1 - y0)),
  D = W ? 40000 : 5600,
  b = fogBoxes[0];
 FB0.value = y0;
 FTOP.value = y1;
 setValleyRef(o.x, o.z); /* phase 5: the valley offset is 0 at the target, where y0 / y1 were measured */
 FKK.value = k;
 FOGK.value = (1 - Math.exp(-k * (y1 - y0))) / (k * (y1 - y0));
 /* the tracer's layer is flat, the editor's follows the valleys: on the 10 km map it reaches down to the lowest land within 2.5 km, thinner per metre (at most 4 x denser down there), with the
    same density at the camera's eye */
 let yb = y0, kt = k, dt = 1;
 if (W) {
  for (let x = -2500; x <= 2500; x += 250) for (let z = -2500; z <= 2500; z += 250) yb = Math.min(yb, G(o.x + x, o.z + z) - 4);
  kt = Math.min(k, Math.log(4) / Math.max(1, y0 - yb));
  dt = Math.exp(kt * (y0 - yb + 5.6) - k * 5.6);
 }
 fogFall = [kt, yb];
 b.scale.set(D, y1 - yb, D);
 b.position.set(W ? o.x : 0, (yb + y1) / 2, W ? o.z : 0); // 2.8 km radius: past the far hills (.5-2.5 km), so farther ridges fade more, like the editor's distance fog
 for (const m of [b.userData.raster, b.userData.trace]) {
  m.density = fogD0 * (pk ? FPK : 1) * dt;
  m.color.set(f.color);
  m.scatterAnisotropy = fogAn(f.aniso);
 }
 Object.assign(b.userData.trace, { heightFalloff: kt, heightBase: yb });
 b.userData.tk = f.glow * 1.3;
 fogTr(b.userData.trace, b.userData.tk); // the old bottom slabs glowed up to 1.4x: most of the fog's light now scatters near the ground
 const k0 = pockK + slabK;
 slabK = [f.on, f.height, lift.toFixed(1), ...(W && traced() ? fogAt.map(Math.round) : [])].join(); /* only a running render has to rebuild for a moved layer: the editor and Live read it from uniforms */
 buildPockets();
 fogVis();
 tintFog();
 syncFogMain();
 dirty(k0 === pockK + slabK ? 'mat' : 'scene');
};
