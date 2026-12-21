// ---------- water: lake materials, the round lake's shore (bank skirt, reeds, rocks, ice), painted lakes and ice (masks, basins, ice sheets) and the lake brush ----------
import { cvs } from './lib/dom.js';
import * as THREE from 'three/webgpu';
import { createNoise2D } from 'simplex-noise';
import { mul, sstep } from './lib/util.js';
import { normTex, hNorm } from './lib/tex.js';
import { rippleJob } from './snowjobs.js';
import { yieldNow } from './ui/boot.js';
import { commit } from './history.js';
import { S } from './state.js';
import WP from './waterPresets.json' with { type: 'json' };
import { scene, objs } from './view.js';
import { scatterInto } from './gen/scatterInto.js';
import { bil, setLakeH, setBank, setSink, noise, H, tCol, carve, Hg, Ht, setHF, SINK, SPS, SPU, SPL, lakeLo, N1 } from './terrainField.js';
import {
 snowMat,
 shore,
 terrain,
 TEX,
 dirty,
 warmBVH,
 buildTerrain,
 ground,
 build,
 B,
 begin,
 tools,
 brush,
 lkTintDraw,
 tool,
 hint
} from './main.js';
/* shore clutter and ice recipe numbers (round lake + painted lakes): src/waterPresets.json */
const SH = WP.shore,
 RL = SH.round,
 SP = SH.painted,
 FF = WP.fracture.feather,
 FP = WP.fracture.planes;

// water (baked maps, not TSL nodes: the path tracer reads plain material maps). ripple: wind-stretched capillary crests (~4:1) + a fine 2:1 layer, no isotropic blobs
// to smear reflections into vertical streaks; mipmaps flatten it with distance, so the far water stays a crisp mirror
// + mm-scale capillary fBm (tile ≈2.6 m at lakeR 42: base 13/tile ≈ 5 /m, 5 octaves, lacunarity 1.9, gain .5) whose amplitude a broad ~.9 m noise modulates, so calm and choppy patches alternate
// after Infinigen (Princeton, BSD-3)
const ripple = hNorm(512, await rippleJob, 0.8); /* heights: snowgen.js rippleH, in a worker home.js started at page load */
ripple.repeat.set(40, 40);
// body colour over the disc uv: silty brown-grey shallows at the rim, near-black blue-green deep water in the middle (multiplied by the mirror-driven base colour)
const lakeCol = (() => {
 const N = 256,
  n = createNoise2D(mul(57)),
  c = cvs(N),
  x = c.getContext('2d'),
  d = x.createImageData(N, N);
 for (let j = 0; j < N; j++)
  for (let i = 0; i < N; i++) {
   const u = (i / N) * 2 - 1,
    v = (j / N) * 2 - 1,
    t = sstep(0.3, 0.8, Math.hypot(u, v) + n(u * 4, v * 4) * 0.05);
   d.data.set([38 + 110 * t, 58 + 86 * t, 56 + 66 * t, 255], (j * N + i) * 4);
  }
 x.putImageData(d, 0, 0);
 const t = new THREE.CanvasTexture(c);
 t.colorSpace = THREE.SRGBColorSpace;
 return t;
})();
// roughness over the disc uv (shore at radius .82): mostly dead calm (.06) with a few wind-ruffled cat's-paw patches and streaks, fading to calm in the sheltered rim
// so tree reflections stay crisp at the waterline and only soften with distance (the tracer's own spread), not smeared from the bank down
const wind = await (async () => {
 const n = createNoise2D(mul(91)),
  N = 512,
  c = cvs(N),
  x = c.getContext('2d'),
  d = x.createImageData(N, N);
 for (let j = 0; j < N; j++) {
  if (!(j & 63)) await yieldNow(); /* 8 slices: no long task while the engine loads behind home */
  for (let i = 0; i < N; i++) {
   const u = (i / N) * 2 - 1,
    v = (j / N) * 2 - 1,
    rr = Math.hypot(u, v) * 1.22,
    w = n(u * 1.6, v * 1.6) * 0.55 + n(u * 5 + 9, v * 5) * 0.3 + n(u * 9, v * 30 + 3) * 0.15,
    k = (255 * (0.06 + 0.94 * sstep(0.2, 0.7, w) * sstep(0.97, 0.55 + 0.2 * n(u * 3 + 40, v * 3), rr))) | 0;
   d.data.set([k, k, k, 255], (j * N + i) * 4);
  }
 }
 x.putImageData(d, 0, 0);
 return new THREE.CanvasTexture(c);
})();
export const waterMat = new THREE.MeshPhysicalMaterial({
 roughness: 0.02,
 ior: 1.33,
 metalness: 0,
 map: lakeCol,
 normalMap: ripple,
 roughnessMap: wind,
 side: THREE.DoubleSide,
 userData: { c: 0.144 }
});
// render only (raster keeps the opaque lakeCol look): white transmissive surface, colour only from volume absorption (dark teal-brown, 5 m), so the silt bed shows in the
// shallows and depth goes dark. DoubleSide: the tracer must see the plane from below to leave the volume. after Infinigen (Princeton, BSD-3)
waterMat.attenuationColor.setHSL(0.47, 0.45, 0.28); // 5 m: dark peaty water, the bed fades within a metre or two
// the tracer samples the ripple map unfiltered (no mips), so far off the full-strength ripples tilt grazing reflections by degrees: tree crowns smeared into blobs while trunks stayed sharp. Traced: ripples at 1.5%, roughness 10% (grazing GGX lobes stretch vertically too): even 6% jittered reflected rays ~25 cm at 100 m, dissolving twig crowns into haze
export const waterPT = on => {
 const w = waterMat,
  t = on ? 1 : 0;
 Object.assign(w, { map: on ? null : lakeCol, thickness: t, attenuationDistance: on ? 5 : Infinity });
 w.color.setScalar(on ? 1 : w.userData.c);
 w.normalScale.setScalar((w.userData.ns ?? 0.02) * (on ? 0.03 : 1)); /* 3%: faint ripple tilt so reflections are not a perfect mirror */
 w.roughness = (w.userData.r ?? 0.02) * (on ? 0.2 : 1);
 if (w.transmission !== t) {
  w.transmission = t;
  w.needsUpdate = true;
 }
};
// lake shore, all keyed to E (waterline radius on the rendered terrain at 720 angles): reed beds of every size, clustered rocks / dry grass / fallen branches at the waterline,
// a dark wet ice-free strip at the bank under an undercut snow lip of wandering height, and ice on the flat water plane: hard-edged zones of black ice (long dark cracks, fracture planes, bubbles), rarer milky ice, soft wind-drifted snow and open-water holes, a ragged melt edge breaking into floes
// ice relief, 512² over a 3 m tile (heights in m): 3 cm fine bumps (~10 /m, 3 octaves) + 2.5 cm low swells (~4 /m, 3 octaves, domain-distorted); no broad swells, whose 4 m repeat read as stamped scallops under the snow. after Infinigen (Princeton, BSD-3)
let ICEN;
const iceN = () =>
 (ICEN ??= normTex(
  512,
  n => {
   let f = 0,
    b = 0;
   for (let o = 0, a = 0.5, s = 32; o < 3; o++, a *= 0.5, s *= 2) f += n(s, s) * a;
   for (let o = 0, a = 0.5, s = 14, w = 1 + 0.35 * n(3, 3); o < 3; o++, a *= 0.5, s *= 2) b += n(s, s, w) * a;
   return 0.03 * 0.25 * f + 0.025 * 0.25 * b;
  },
  64
 ));
// skirt snow: snowMat + its own normal map (tile 4 m, 8 mm/texel, u along the wind): wind ripples ~17 cm, sastrugi ridges ~1.3 m long × 40 cm, 2-7 cm tall, scoops.
// snowN's 12 m tile is too faint to read the 10-50 cm scale on the foreground drift
let SKM;
export const skirtMat = () => {
 const m = (SKM ??= Object.assign(snowMat.clone(), {
  normalMap: Object.assign(
   normTex(
    512,
    (n, u) => {
     const ph = u * 24 + n(2, 3) * 0.9 + n(5, 6) * 0.3;
     return (
      (Math.sin(6.2832 * ph) + 0.35 * Math.sin(12.566 * ph)) * 0.005 * (0.6 + 0.4 * n(3, 2)) +
      (1 - Math.abs(n(3, 10))) ** 4 * 0.05 +
      (1 - Math.abs(n(6, 20))) ** 4 * 0.02 +
      n(4, 4) * 0.015 +
      n(64, 64) * 0.001
     );
    },
    64
   ),
   { rotation: -0.52, anisotropy: 16 }
  )
 }));
 m.userData.shared = true; /* one cached material for every skirt: a shore rebuild's clear() must not dispose it */
 m.normalMap.repeat.setScalar(225);
 Object.assign(m, { map: snowMat.map, clearcoat: snowMat.clearcoat });
 m.normalScale.copy(snowMat.normalScale);
 m.needsUpdate = true;
 return m;
};
export function buildShore(T) {
 const r = mul(T.seed * 3 + 1),
  R = T.lakeR,
  n2 = createNoise2D(r),
  we = (a, f, o = 0) => n2(Math.cos(a) * f + o, Math.sin(a) * f - o),
  X = (a, d) => T.lakeX + Math.cos(a) * d,
  Z = (a, d) => T.lakeZ + Math.sin(a) * d,
  K = 720;
 const edge = a => {
  let d = R * 1.3;
  while (d > R * 0.4 && Ht(X(a, d), Z(a, d)) > -0.8) d -= 0.5;
  d += 0.5;
  while (d > R * 0.4 && Ht(X(a, d), Z(a, d)) > -0.8) d -= 0.04;
  return d + 0.04;
 }; // coarse march in from the land (past the spit), then 4 cm
 const E = Float32Array.from({ length: K + 1 }, (_, k) => edge((k / K) * 6.283));
 {
  // the march crosses -0.8 anywhere along a gentle slope: single angles jump by a metre or more, and the skirt window / lip / waterline rows then tore radial grooves and sawtooth spikes into the bank. Median (kills spikes), then a few binomial passes (angles wrap, E[K] = E[0])
  for (let pass = 0; pass < 2; pass++) {
   const m = E.slice(0, K);
   for (let k = 0; k < K; k++) {
    const w = [];
    for (let j = -4; j <= 4; j++) w.push(m[(k + j + K) % K]);
    E[k] = w.sort((p, q) => p - q)[4];
   }
  }
  for (let pass = 0; pass < 6; pass++) {
   const m = E.slice(0, K);
   for (let k = 0; k < K; k++) E[k] = (m[(k + K - 1) % K] + 2 * m[k] + m[(k + 1) % K]) / 4;
  }
  E[K] = E[0];
 }
 const Ea = a => {
   const f = ((((a / 6.283) % 1) + 1) % 1) * K,
    k = f | 0;
   return E[k] + (E[k + 1] - E[k]) * (f - k);
  };
 // fine bank skirt over E-16 .. E+14 m (inner part: the spit, shelf) (~.3 m × .15-1.8 m cells): the 3 m grid drew the bank as straight-edged wedges. Redrawn from H at full detail, shifted into coves / points (sh, ±3 m, ~10-30 m apart),
 // plus crumbly lumps at the waterline, small wind drifts and dm relief; blended back into the grid at both edges. Grid vertices a full cell inside sink 1.5 m (SINK, in carve), Ht reads the skirt (BANK)
 const E0 = E.slice(),
  E0a = a => {
   const f = ((((a / 6.283) % 1) + 1) % 1) * K,
    k = f | 0;
   return E0[k] + (E0[k + 1] - E0[k]) * (f - k);
  },
  wc = Math.cos(0.52),
  ws = Math.sin(0.52);
 const kk = s => sstep(-16, -13, s) * sstep(14, 9, s),
  sh = a => Math.tanh((we(a, R / 16, 21) * 0.65 + we(a, R / 6, 7) * 0.35) * 1.6) * 3; // points / bays ±3 m, features ~16 / 6 m of arc (we(a, f): noise unit = R / f m) (water disc reaches 1.22 R); smooth (no clamp, no ~5 m term): shifting a steep bank faster than this cut angular cliffs with straight edges
 let CS = 0;
 const hb = (x, z) => {
  CS = 0;
  const dx = x - T.lakeX,
   dz = z - T.lakeZ,
   r0 = Math.hypot(dx, dz),
   a = Math.atan2(dz, dx),
   s = r0 - E0a(a);
  if (!(s >= -16 && s <= 14)) return null;
  const w = kk(s),
   ha = sh(a) * w,
   q = (r0 - ha) / r0,
   sb = s - ha,
   up = sstep(-0.3, 0.5, sb),
   g = Hg(x, z);
  const Hr = (ox, oz) => H(T.lakeX + dx * q + ox, T.lakeZ + dz * q + oz);
  // snow lip: a rounded roll (~.8 m wide) just above the waterline, 3-30 cm, height wandering at 3-10 m, slumped low in places; never a riser
  const lh =
    (0.04 + 0.12 * sstep(-0.35, 0.6, n2(x * 0.17 + 5, z * 0.17 - 8) * 0.8 + n2(x * 0.35, z * 0.35 + 21) * 0.2)) *
    (1 - 0.6 * sstep(-0.1, 0.6, n2(x * 0.25 - 44, z * 0.25))),
   c0 = 0.8 + 0.3 * n2(x * 0.12 + 9, z * 0.12 - 3),
   t = (sb - c0) / (sb > c0 ? 2.4 : 0.9),
   lip = lh * (sb > c0 ? 0.5 + 0.5 * Math.cos(Math.PI * Math.min(1, t)) : Math.sqrt(Math.max(0, 1 - t * t))); // drift crest: long windward slope, rounded crest (cosine, no cusp: the old (1 - t)^2 roof drew sawtooth peaks), convex cornice lip dropping to the water
  CS = sb < c0 ? sstep(0.15, 0.45, -t) * sstep(1.1, 0.85, -t) * sstep(0.05, 0.2, lh) : 0; // shade under the lip
  const calm = sstep(1.8, 0.5, Math.abs(sb)); // at the waterline the dm-scale relief goes: a +-5 cm ripple around the ice / water plane cut it into polygon shards and a sawtooth line
  let hf;
  setHF(true);
  try { hf = Hr(0, 0); } finally { setHF(false); } // a throw must not leave the terrain in skirt mode
  if (calm > 0) hf += (Hr(0, 0) - hf) * calm;
  if (!up) return g + (hf + lip - g) * w; // under the waterline the bank relief (and its 4 slope samples, ~80% of the cost) is multiplied by up = 0
  const ru = x * wc + z * ws,
   rv = z * wc - x * ws;
  const lump = (n2(x * 0.3 + 40, z * 0.3) * 0.5 + 0.5) ** 2 * 0.14 * sstep(3.5, 0.8, sb),
   drift = (1 - n2(ru / 2.5 + 7, rv / 8) ** 2) ** 3 * 0.2 * sstep(0.8, 3, sb),
   bk = 1.2 * sstep(0.25, 0.7, we(a, R / 14, 31)) * sstep(0.3, 3.5, sb),
   /* raised bank sections 0-1.2 m, ~14 m of arc */ fine = n2(x * 2.2 - 30, z * 2.2) * 0.03 + n2(x * 0.6 + 13, z * 0.6) * 0.12; // all rounded (no max / abs creases), nothing finer than ~1.5 m: the rows can't hold it without facets
  let sl;
  setHF(true);
  try { sl = Math.hypot(Hr(0.6, 0) - Hr(-0.6, 0), Hr(0, 0.6) - Hr(0, -0.6)) / 1.2; } finally { setHF(false); }
  const cru = (n2(x * 0.5 - 13, z * 0.5 + 5) * 0.65 + n2(x * 1.1 + 3, z * 1.1 - 50) * 0.35) * 0.3 * sstep(0.2, 0.7, sl); // steep banks slump (±30 cm, rounded, 3-6 m): breaks the ruler crest without facets
  return g + (hf + up * ((lump + fine + cru) * (1 - 0.85 * calm) + drift + bk) + lip - g) * w;
 };
 {
  const KS = Math.min(2400, Math.ceil((6.283 * R) / 0.3)),
   SR = [
    ...Array.from({ length: 24 }, (_, i) => -16 + i * 0.6),
    -1.7,
    -1.1,
    -0.7,
    -0.4,
    -0.2,
    -0.05,
    ...Array.from({ length: 22 }, (_, i) => 0.1 + i * 0.075),
    ...Array.from({ length: 8 }, (_, i) => 1.9 + i * 0.3),
    ...Array.from({ length: 20 }, (_, i) => 4.5 + i * 0.5)
   ],
   M = SR.length,
   P = new Float32Array(KS * M * 3),
   C = new Float32Array(KS * M * 3),
   U = new Float32Array(KS * M * 2),
   I = new Uint32Array(KS * (M - 1) * 6),
   CSA = new Float32Array(KS * M);
  for (let k = 0; k < KS; k++) {
   const a = (k / KS) * 6.283,
    e = E0a(a),
    h0 = sh(a);
   SR.forEach((s, j) => {
    const d = e + s + h0 * kk(s),
     x = X(a, d),
     z = Z(a, d),
     o = k * M + j;
    P.set([x, 0, z], o * 3);
    U.set([0.5 + x / 900, 0.5 - z / 900], o * 2);
   });
  }
  setBank(hb);
  for (let o = 0; o < KS * M; o++) {
   const x = P[o * 3],
    z = P[o * 3 + 2],
    c = tCol(x, z, (P[o * 3 + 1] = Ht(x, z))),
    cs = (CSA[o] = CS),
    s = SR[o % M],
    e =
     sstep(0.45, 0.65, n2(x * 0.45 + 70, z * 0.45) * 0.7 + n2(x * 2, z * 2 - 33) * 0.3) *
     sstep(0.1, 0.45, n2(x * 0.07 - 3, z * 0.07 + 8)) *
     sstep(-0.1, 0.2, s) *
     sstep(2.2, 0.6, s),
    k = 1 - 0.1 * sstep(-0.3, 0.8, n2(x * 0.12 - 9, z * 0.12 + 4));
   C.set(
    c.map((v, i) => v * k + ([0.07, 0.062, 0.05][i] - v * k) * e),
    o * 3
   );
  } // tint from the skirt's own height (silt only under water), broad tonal patches, earth showing through near the water
  for (let k = 0, n = 0; k < KS; k++)
   for (let j = 0; j < M - 1; j++) {
    const p = k * M + j,
     q = ((k + 1) % KS) * M + j;
    I.set([p, q, p + 1, p + 1, q, q + 1], n);
    n += 6;
   }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(P, 3));
  g.setAttribute('color', new THREE.BufferAttribute(C, 3));
  g.setAttribute('uv', new THREE.BufferAttribute(U, 2));
  g.setIndex(new THREE.BufferAttribute(I, 1));
  g.computeVertexNormals();
  const Nn = g.attributes.normal.array;
  for (let o = 0; o < KS * M; o++) {
   const t = Math.min(1, 1 - sstep(0.35, 0.9, Nn[o * 3 + 1]) + CSA[o]);
   for (let i = 0; i < 3; i++) C[o * 3 + i] *= 1 - t * [0.26, 0.21, 0.12][i];
  } // steep faces and the cornice's shadow blue-grey
  const m = new THREE.Mesh(g, skirtMat());
  m.castShadow = m.receiveShadow = true;
  shore.add(m);
  const b = terrain.geometry.userData.base;
  setSink([]);
  for (let i = 0; i < b.length / 3; i++) {
   const dx = b[i * 3] - T.lakeX,
    dz = b[i * 3 + 2] - T.lakeZ,
    s = Math.hypot(dx, dz) - E0a(Math.atan2(dz, dx));
   if (s > -12.9 && s < 9.7) SINK.push(i);
  }
  carve();
  for (let k = 0; k <= K; k++) {
   const a = (k / K) * 6.283;
   let d = E0[k] - 2.2 + sh(a);
   while (d < E0[k] + 8 && Ht(X(a, d), Z(a, d)) <= -0.8) d += 0.04;
   E[k] = d;
  }
 } // waterline on the skirt: bands, reeds and clutter follow the coves
 // reeds: beds along the waterline, lone stems to dense 40-clump beds, bunched into stretches; tall in the middle, short at the ends, mostly out in the shallows
 const rp = [];
 for (let a0 = r() * 6.283; rp.length < T.reeds;) {
  a0 = r() < 0.45 ? r() * 6.283 : a0 + ((r() - 0.5) * 18) / R;
  const z = r(),
   n = z < 0.25 ? 1 : z < 0.5 ? (2 + r() * 3) | 0 : (5 + r() ** 2 * 40) | 0,
   L = 0.5 + Math.sqrt(n) * 1.1,
   W = 0.3 + Math.sqrt(n) * 0.3,
   hs = 0.7 + r() * 0.6,
   o = (r() - 0.6) * 2;
  for (let m = 0; m < n && rp.length < T.reeds; m++) {
   const t = r() + r() - 1,
    a = a0 + (t * L) / Ea(a0),
    d = Ea(a) + o + (r() + r() - 1) * W;
   rp.push([X(a, d), Z(a, d), hs * (1 - 0.4 * Math.abs(t)) * (0.8 + r() * 0.4)]);
  }
 }
 if (T.reeds)
  for (let b = 0; b < 4; b++) {
   const t0 = 0.2 + r() * 0.6,
    sd = r() < 0.5 ? -1 : 1;
   for (let m = 0, n = (6 + r() * 12) | 0; m < n; m++) {
    const t = t0 + (r() - 0.5) * 0.12,
     e = 0.05 * Math.sin(Math.PI * t) + (sd * (1.6 + r() * 1.6) * (1 - 0.45 * t)) / R;
    rp.push([T.lakeX + (SPS[0] + SPU[0] * t * SPL + SPU[1] * e) * R, T.lakeZ + (SPS[1] + SPU[1] * t * SPL - SPU[0] * e) * R, 0.6 + r() * 0.6]);
   }
  } // reed beds along the spit's edges blur its waterline
 if (rp.length) scatterInto(shore, 'reeds', SH.reeds.color, SH.reeds.snow, T.seed + RL.reeds.seed, rp);
 // clutter in irregular clusters (1 to k+1 per cluster, cluster count from the shore length): rocks half-buried at the waterline, dry tufts and fallen branches on the bank, some branches trailing into the water
 const rr = r;
 const clus = (G, k, d0, d1, s0, s1, r = rr) => {
   const p = [];
   for (let g = 0; g < G; g++) {
    const a0 = r() * 6.283,
     n = (1 + r() ** 2 * k) | 0;
    for (let m = 0; m < n; m++) {
     const a = a0 + ((r() - 0.5) * (1 + n * 0.7)) / Ea(a0),
      d = Ea(a) + d0 + r() * (d1 - d0);
     p.push([X(a, d), Z(a, d), s0 + r() ** 2 * (s1 - s0)]);
    }
   }
   return p;
  },
  G = Math.max(2, Math.round(R / RL.clusterDiv)),
  clu = (c, rn) => clus(G * c[0], c[1], c[2], c[3], c[4], c[5], rn);
 /* rocks, broken row: clusters thin out where a slow shore noise is low, sizes are heavy-tailed (mostly pebbles, rare boulders), burial varies from shallow to mostly buried
    (a buried rock is a low snow-capped hump, not a fin), and the radial spread runs from the shallows to well up the bank */
 clu(RL.burn); // burns the draws the old rock layout took, so the dry grass / branches after it lay out as before
 const rr2 = mul(T.seed * 5 + 77),
  rk = clu(RL.rocks.clus, rr2)
  .filter(p => we(Math.atan2(p[1] - T.lakeZ, p[0] - T.lakeX), 1.3, 31) > -0.15)
  .map(p => {
   const big = rr2() < 0.12 ? 1.6 + rr2() * 1.4 : 1;
   return [p[0], p[1], p[2] * big, p[2] * big * (0.15 + rr2() * 0.75)];
  });
 scatterInto(shore, 'rocks', RL.rocks.color, RL.rocks.snow, T.seed + RL.rocks.seed, rk); // mid-grey under the dark scan, snow-capped
 scatterInto(shore, 'dry grass', RL.dryGrass.color, RL.dryGrass.snow, T.seed + RL.dryGrass.seed, clu(RL.dryGrass.clus)); // fewer, bigger, deeper clusters: gaps between, some up the bank / in the water, mixed sizes // dense / big enough to read at 40-80 m
 scatterInto(shore, 'branches', RL.branches.color, RL.branches.snow, T.seed + RL.branches.seed, clu(RL.branches.clus));
 // bank bands draped on the terrain, rows of [radial offset from E, lift, colour] per angle. Wet strip (wd wide, wider in the low spots) from under the water up the bank: the
 // dark contact line the reflection needs. It drapes the skirt's snow lip face
 const band = (f, mat) => {
  const P = [],
   C = [],
   U = [],
   I = [];
  let M = 0;
  const bad = new Uint8Array(K); // columns where the waterline jumps (pits behind the lip) or the strip climbs the bank top: no quad there, it stretched into flat dark shards over the snow
  for (let k = 0; k < K; k++) {
   const a = (k / K) * 6.283,
    e = E[k],
    rows = f(a, lakeLo(a));
   M = rows.length;
   if (Math.abs(E[k + 1] - e) > 0.5 || Math.abs(E[(k + K - 1) % K] - e) > 0.5) bad[k] = 1;
   rows.forEach(([dd, dy, c]) => {
    const x = X(a, e + dd),
     z = Z(a, e + dd);
    if (Ht(x, z) > 0.2) bad[k] = 1;
    P.push(x, Math.max(Ht(x, z), -0.83) + dy, z);
    C.push(...c);
    U.push(0.5 + x / 900, 0.5 - z / 900);
   });
  }
  for (let k = 0; k < K; k++)
   for (let j = 0; j < M - 1; j++) {
    if (bad[k] || bad[(k + 1) % K]) continue;
    const p = k * M + j,
     q = ((k + 1) % K) * M + j;
    I.push(p, q, p + 1, p + 1, q, q + 1);
   }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(C, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(U, 2));
  g.setIndex(I);
  g.computeVertexNormals();
  const m = new THREE.Mesh(g, mat);
  m.castShadow = m.receiveShadow = true;
  shore.add(m);
 };
 const wd = (a, lo) => 0.12 + 0.55 * sstep(-0.3, 0.7, we(a, 3.7, 11)) + 0.45 * sstep(0, 0.8, we(a, R * 0.35, 4)) + 0.15 * we(a, R * 1.1, 8) + 0.4 * lo; // .1-1.5 m, uneven at 2-10 m too: reads as a broken dark line from across the lake
 band(
  (a, lo) => {
   const w = wd(a, lo),
    m = 0.7 + 0.25 * we(a, 23, 5) + 0.45 * sstep(0.2, 0.9, we(a, R * 0.5, 12)),
    c0 = [0.035, 0.033, 0.03].map(x => x * m),
    c1 = [0.075, 0.07, 0.062].map(x => x * m);
   return [
    [-0.2, 0, c0],
    [0, 0.02, c0],
    [w * 0.5, 0.02, c1],
    [w + 0.05, 0.02, c1]
   ];
  },
  new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.3 })
 );
 // (the snow lip is part of the skirt now: a draped band drew it as a smooth white wedge with a ruler edge)
 if (T.ice <= 0) return;
 // ice canvas over Ro: q = radius / waterline radius (1 = bank), qe = ragged melt edge (more ice -> further out). Separate colour and roughness canvases
 const N = 1024,
  Ro = R * 1.3,
  IC = WP.ice,
  qi = Math.max(0, 1 - T.ice * IC.meltEdge),
  pm = N / 2 / Ro,
  cv = () => cvs(N),
  cp = (x, z) => [((x / Ro + 1) * N) / 2, ((z / Ro + 1) * N) / 2];
 // crack mask (R = dark crack, G = faint sub-surface fracture plane): few long near-straight cracks of short jittered dm steps (jagged, heading drifts slowly), width and depth wander along them and taper
 // at the tips, rare short side branches that end free (no closed cells). Sub-pixel widths fade in intensity instead of thinning, so mips average them without shimmer
 const KC = cv(),
  kx = KC.getContext('2d');
 kx.fillRect(0, 0, N, N);
 kx.globalCompositeOperation = 'lighter';
 kx.lineCap = 'round';
 const seg = (x, z, x1, z1, w, R0, G0) => {
  const px = w * pm,
   k = Math.min(1, px / 0.8);
  kx.lineWidth = Math.max(0.8, px);
  kx.strokeStyle = `rgb(${(R0 * k) | 0},${(G0 * k) | 0},0)`;
  kx.beginPath();
  kx.moveTo(...cp(x, z));
  kx.lineTo(...cp(x1, z1));
  kx.stroke();
 };
 const crack = (x, z, h, L, w, c0, br) => {
  const o = r() * 99;
  for (let s = 0; s < L;) {
   const l = 0.2 + r() * 0.5,
    j = (r() - 0.5) * 0.12,
    x1 = x + Math.cos(h + j) * l,
    z1 = z + Math.sin(h + j) * l,
    tp = sstep(0, 0.06, s / L) * sstep(1, 0.7, s / L);
   seg(x, z, x1, z1, w * tp * (0.3 + 0.7 * sstep(-0.6, 0.6, n2(o, s * 0.2))), 255 * c0 * tp * (0.4 + 0.6 * sstep(-0.5, 0.5, n2(o + 40, s * 0.12))), 0);
   if (r() < FF.p) {
    const b = h + (r() < 0.5 ? 1 : -1) * (FF.turn[0] + r() * FF.turn[1]),
     m = FF.len[0] + r() * FF.len[1];
    seg(x1, z1, x1 + Math.cos(b) * m, z1 + Math.sin(b) * m, FF.width[0] + r() * FF.width[1], 0, FF.g[0] + r() * FF.g[1]);
   } // fracture plane feathering off the crack
   if (br && r() < 0.025) crack(x1, z1, h + (r() < 0.5 ? 1 : -1) * (0.5 + r() * 0.6), (L - s) * (0.1 + r() * 0.25), w * 0.6, c0 * 0.8, 0);
   x = x1;
   z = z1;
   s += l;
   h += (r() - 0.5) * 0.05;
  }
 };
 const ring = () => {
  const a = r() * 6.283,
   d = Ea(a) * (qi + r() * (1 - qi));
  return [Math.cos(a) * d, Math.sin(a) * d, a];
 };
 for (let k = 0, n = (IC.leads[0] + IC.leads[1] * T.ice) | 0; k < n; k++) {
  const [x, z, a] = ring();
  crack(x, z, r() < 0.45 ? a + 1.571 + (r() - 0.5) * 0.8 : 2.09 + (r() - 0.5) * 0.5, 15 + r() * R, 0.15 + r() * 0.25, 0.8 + r() * 0.2, 0);
 } // a few long, near-straight white leads / pressure ridges, along the sheet or across the wind
 for (let k = 0, n = (IC.faint[0] + IC.faint[1] * T.ice) | 0; k < n; k++) {
  const [x, z] = ring();
  crack(x, z, r() < 0.5 ? 2.09 + (r() - 0.5) * 0.6 : r() * 6.283, 1.5 + r() * 5, 0.03 + r() * 0.05, 0.1 + r() * 0.25, 0);
 } // short faint ones
 for (let k = 0, n = (IC.planes[0] + IC.planes[1] * T.ice) | 0; k < n; k++) {
  const [x, z] = ring(),
   b = r() * 6.283,
   m = FP.len[0] + r() * FP.len[1];
  seg(x, z, x + Math.cos(b) * m, z + Math.sin(b) * m, FP.width[0] + r() * FP.width[1], 0, FP.g[0] + r() * FP.g[1]);
 } // loose fracture planes
 /* fracture network (Voronoi edges on an integer hash, so it never touches the seeded RNG): irregular polygons of varying size, in patches over the sheet; Fx returns edge distance and cell id */
 const hh = (x, y, t) => {
  let h = Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ Math.imul(t, 2246822519);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
 };
 const Fx = (x, y, t) => {
  const ix = Math.floor(x),
   iy = Math.floor(y);
  let f1 = 9,
   f2 = 9,
   id = 0;
  for (let dy = -1; dy <= 1; dy++)
   for (let dx = -1; dx <= 1; dx++) {
    const cx = ix + dx,
     cy = iy + dy,
     d = Math.hypot(cx + hh(cx, cy, t) - x, cy + hh(cx, cy, t + 7) - y);
    if (d < f1) {
     f2 = f1;
     f1 = d;
     id = hh(cx, cy, t + 13);
    } else if (d < f2) f2 = d;
   }
  return [f2 - f1, id];
 };
 const HI = new Float32Array(N * N),
  kd = kx.getImageData(0, 0, N, N).data,
  C = [cv(), cv()],
  [ci, cr] = C.map(c => c.getContext('2d').createImageData(N, N)),
  cw = Math.cos(0.52),
  sw = Math.sin(0.52),
  L = (c, t, f) => c.map((x, m) => x + (t[m] - x) * f),
  [B0, TN, DR] = [IC.black, IC.tone, IC.drift];
 for (let j = 0; j < N; j++)
  for (let i = 0; i < N; i++) {
   const u = (i / N) * 2 - 1,
    v = 1 - (j / N) * 2,
    a = Math.atan2(-v, u),
    e = Ea(a),
    q = (Math.hypot(u, v) * Ro) / e,
    o = (j * N + i) * 4,
    qe = qi + we(a, 3) * 0.07 + we(a, 9, 4) * 0.025 + n2(u * 25, v * 25) * 0.015 + n2(u * 80, v * 80) * 0.005;
   if (q > 1 || q < qe - 0.08) continue;
   // hard zones (alpha 0/1 with a texel of AA, never a veil over the water): melt edge + warped two-scale floes beyond it, ragged open-water holes (more toward the melt edge), crisp ice-free strip of .15-.75 m at the bank; thin grey rim on every ice edge
   const dl = Math.max(0.06, 0.15 + 0.6 * sstep(-0.3, 0.6, we(a, 6, 13)) + n2(u * 18 + 5, v * 18) * 0.2 + n2(u * 60, v * 60 + 9) * 0.07) / e, // warped by two noises so the strip's outer edge wanders instead of following the ring
    fv = q < qe ? n2(u * 30 + n2(u * 8, v * 8 + 50) * 0.6, v * 30) * 0.65 + n2(u * 95, v * 95 + 9) * 0.35 - (qe - q) * 9 : -1,
    fl = sstep(0.2, 0.23, fv);
   /* ragged, angular hole outlines: ridged creases and fine grain on the field */
   const ho = n2(u * 7 + n2(u * 22, v * 22 + 7) * 0.3, v * 7 + 13) * 0.75 + n2(u * 31 + 5, v * 31) * 0.25 + (1 - Math.abs(n2(u * 70 + 3, v * 70))) * 0.1 + (1 - Math.abs(n2(u * 19 + 8, v * 17 - 3))) * 0.12 + n2(u * 150, v * 150 + 4) * 0.02,
    th = 0.3 + 0.3 * sstep(qe, qe + 0.15, q),
    rim = Math.max(1 - sstep(qe, qe + 0.006, q), sstep(th - 0.1, th - 0.015, ho), sstep(0.255, 0.232, fv) * fl);
   // edge band inside every ice edge (melt edge, floes, holes): wind-blown snow piles against the lip, so the slabs read thick
   const es = Math.max(sstep(qe + 0.03, qe + 0.006, q) * (q >= qe), sstep(0.34, 0.25, fv) * fl, sstep(th - 0.24, th - 0.05, ho));
   const al = Math.max(sstep(qe - 0.002, qe + 0.002, q), fl) * (1 - sstep(th - 0.022, th + 0.022, ho)) * (1 - sstep(1 - dl - 0.005, 1 - dl + 0.005, q)); // ramps 3-4 texels wide: the hashed alpha dithers them, a 1-texel ramp stair-stepped
   // even dark-grey black ice (~.03 albedo, roughness ~.1), faint broad tone; a few long white leads / pressure ridges (kd R); sparse bubble and frost dots (no milky / frosted blotches)
   const tn = n2(u * 3 + 3, v * 3) * 0.6 + n2(u * 9, v * 9 - 8) * 0.4,
    wu = u * 22 + n2(u * 9, v * 9 + 5) * 1.2,
    wv = v * 22 + n2(u * 9 - 4, v * 9) * 1.2,
    sc = n2(u * 2.3 + 41, v * 2.3 - 17),
    [fe, fid] = sc > 0 ? Fx(wu * 2.4, wv * 2.4, 3) : Fx(wu, wv, 1),
    fp = sstep(-0.2, 0.35, n2(u * 3.1 - 9, v * 3.1 + 23)),
    fk = (1 - sstep(0.015, 0.07, fe)) * fp * (0.35 + 0.65 * sstep(-0.3, 0.5, n2(u * 60, v * 60))),
    cx = 1 - Math.abs(n2(u * 6 + n2(u * 40, v * 40) * 0.12 + 3, v * 6 - 4)), cy = 1 - Math.abs(n2(u * 11 - 6 + n2(u * 55, v * 55 + 2) * 0.1, v * 9 + 7)), cl = Math.max(sstep(0.97, 0.993, cx), sstep(0.98, 0.995, cy)) * sstep(-0.3, 0.3, n2(u * 2 + 8, v * 2)), // pressure ridges / fracture lines: thin, jagged, broken
    dk = Math.max(kd[o] / 255, fk * 0.6, cl * 0.85),
    bc = sstep(-0.1, 0.5, n2(u * 5 + 70, v * 5 - 3)),
    bb = (sstep(0.8, 0.92, n2(u * 170, v * 170)) * 0.5 + sstep(0.9, 0.97, n2(u * 420 + 7, v * 420)) * 0.35) * (0.25 + 1.5 * bc) + sstep(0.55, 0.75, n2(u * 130 + 9, v * 260)) * 0.45 * bc * (1 - dk);
   const fv2 = sstep(0.45, 0.8, n2(u * 13 + 4, v * 13 - 2) * 0.6 + n2(u * 41, v * 41 + 6) * 0.4) * 0.45; // grey frost veils drifting over the black ice
   let c = L(L(L(L([B0[0] + TN[0] * tn, B0[1] + TN[1] * tn, B0[2] + TN[2] * tn], IC.veil, fv2), IC.bubble, bb), IC.lead, dk), IC.rim, rim * IC.rimMix),
    ro = 0.1 + 0.03 * n2(u * 40, v * 40) + 0.3 * bb + 0.45 * dk + 0.25 * fv2;
   // wear: fine wind-direction scratches (thin streaks, sparse) and rough frosted patches, so near ice is not uniformly glossy
   const scr = sstep(0.82, 0.95, n2(wu * 9 + 3, wv * 0.9 + 1)) * sstep(-0.2, 0.4, n2(u * 7 + 2, v * 7 + 9)) * 0.35,
    fpt = sstep(0.3, 0.7, n2(u * 11 + 21, v * 11 - 5) * 0.6 + n2(u * 37, v * 37 + 3) * 0.4) * 0.3;
   ro += scr + fpt + 0.04 * n2(u * 150, v * 150);
   ro += (0.4 - ro) * rim;
   // drifted snow, world-space: domain-warped, wind-stretched (2:1) soft patches with ~2 m soft edges (.52 rad, as the terrain drifts); more toward the bank and with more ice; piled against slab edges
   const ru = u * cw + v * sw,
    rv = v * cw - u * sw,
    pu = ru + n2(u * 4 + 11, v * 4 - 7) * 0.07,
    pv = rv + n2(u * 4 - 31, v * 4 + 5) * 0.07,
    tt = DR.t0 - DR.bank * sstep(qi, 1, q) * T.ice - DR.ice * T.ice;
   const dr = n2(pu * 3, pv * 6) * 0.5 + n2(pu * 8 + 7, pv * 14) * 0.25 + n2(u * 2.2 + 60, v * 2.2) * 0.35,
    sk = 0.5 + 0.5 * n2(pu * 12 + 17, pv * 20),
    g = n2(pu * 25, pv * 40) * 3;
   const sn = Math.max(sstep(tt - 0.05, tt + 0.3, dr), es * (1 - 0.8 * rim) * (0.45 + 0.55 * sk) * sstep(-0.6, 0.3, n2(pu * 9 + 3, pv * 27)));
   c = L(c, [IC.driftSnow[0] + g, IC.driftSnow[1] + g, IC.driftSnow[2] + g], sn * (0.7 + 0.3 * sk));
   ro += (0.85 - ro) * sn;
   // shore shelf: ice grown on the bank is thick, grey-white and snow-dusted (0.8-3 m wide), ended by a tide crack (dark core, white frost either side) that follows the bank, as in real lake photos
   const shw = (0.8 + 2.2 * sstep(-0.3, 0.6, we(a, 5, 17))) / e,
    qt = 1 - dl - shw + (n2(u * 14 + 2, v * 14) * 0.35 + n2(u * 55, v * 55 + 4) * 0.12) / e, // the tide crack meanders (m / e)
    sf = sstep(qt, qt + shw * 0.5, q) * sstep(1 - dl + 0.004, 1 - dl - 0.012, q),
    dt = Math.abs(q - qt) * e,
    tk = (1 - sstep(0.07, 0.26, dt)) * sstep(0.12, 0.35, n2(a * 9, 3.3) * 0.5 + 0.5 + n2(u * 60, v * 60) * 0.2) * (0.55 + 0.45 * n2(u * 40 + 3, v * 40)), // crack >= 2 texels wide (sub-texel width aliased into a dotted line) and broken up
    fr = (1 - sstep(0.1, 0.34, dt)) * (1 - tk) * sstep(0.1, 0.5, n2(a * 14 + 9, 1.7) * 0.5 + 0.5);
   const gs = n2(u * 110, v * 110 + 1) * 9 + n2(u * 28, v * 28 + 2) * 12 + n2(u * 9 + 6, v * 9) * 10; // shelf mottling: not one flat tone
   c = L(c, [172 + g + gs, 180 + g + gs, 190 + g + gs], sf * Math.min(1, 0.5 + 0.3 * sk + 0.2 * n2(u * 16 + 8, v * 16)) * (1 - sn * 0.5));
   c = L(L(L(c, [190, 198, 208], fr * 0.6), [14, 18, 22], tk * 0.85), [226, 232, 238], cl * sf * 0.7);
   ro += (0.55 - ro) * sf * (1 - tk) + (0.5 - ro) * fr;
   ci.data.set([...c, 255 * al], o);
   cr.data.set([0, ro * 255, 0, 255], o);
   HI[j * N + i] = al * (0.07 - 0.035 * rim + dk * 0.04 + sf * 0.03 - tk * 0.03) + sn * (0.1 + 0.05 * sk) + n2(u * 420, v * 420) * 0.003 + al * fp * ((fid - 0.5) * 0.02 - fk * 0.012) + cl * al * 0.012 + (1 - Math.abs(n2(u * 90, v * 90 + 2))) * 0.01 * (sn + fk) + (1 - Math.abs(n2(u * 230 + 5, v * 230))) * 0.006 * sn; // m: slabs ~7 cm with a sagging wet rim, raised ridges, snow piled on them, dm grain
  }
 C.forEach((c, m) => c.getContext('2d').putImageData([ci, cr][m], 0, 0));
 const [tx, rx] = C.map(c => new THREE.CanvasTexture(c));
 tx.colorSpace = THREE.SRGBColorSpace;
 tx.anisotropy = rx.anisotropy = 8;
 tx.userData.own = rx.userData.own = true;
 // lake-wide normal map from HI (~11 cm texels): floe and hole edges step, snow piles round over, so the sheet reads thick instead of painted on
 const NC = cv(),
  nd = NC.getContext('2d').createImageData(N, N),
  tl = ((Ro * 2) / N) * 2;
 for (let j = 0; j < N; j++)
  for (let i = 0; i < N; i++) {
   const p = j * N + i,
    gx = (HI[p - (i > 0)] - HI[p + (i < N - 1)]) / tl,
    gy = (HI[p + N * (j < N - 1)] - HI[p - N * (j > 0)]) / tl,
    l = Math.hypot(gx, gy, 1);
   nd.data.set([((gx / l) * 0.5 + 0.5) * 255, ((gy / l) * 0.5 + 0.5) * 255, (0.5 / l + 0.5) * 255, 255], p * 4);
  }
 NC.getContext('2d').putImageData(nd, 0, 0);
 const nx = new THREE.CanvasTexture(NC);
 nx.colorSpace = THREE.NoColorSpace;
 nx.anisotropy = 8;
 nx.userData.own = true;
 const ice = new THREE.Mesh(
  new THREE.PlaneGeometry(Ro * 2, Ro * 2).rotateX(-Math.PI / 2),
  new THREE.MeshPhysicalMaterial({
   map: tx,
   roughnessMap: rx,
   roughness: 1,
   ior: 1.31,
   normalMap: nx,
   normalScale: new THREE.Vector2(1, 1),
   alphaHash: true,
   transparent: true,
   polygonOffset: true,
   polygonOffsetFactor: -2,
   ...TEX.ice
  })
 ); // transparent: the tracer's stochastic alpha
 ice.position.set(T.lakeX, -0.73, T.lakeZ);
 ice.receiveShadow = true;
 shore.add(ice);
 // thickness: the same outline 6 cm lower in dark wet blue-grey, so every floe and hole edge shows a side face and a wet edge where it meets the water
 {
  const sc = cv(),
   sx = sc.getContext('2d'),
   sd = sx.createImageData(N, N),
   D = sd.data,
   A = ci.data;
  for (let p = 0; p < N * N * 4; p += 4) {
   D[p] = 34;
   D[p + 1] = 42;
   D[p + 2] = 48;
   D[p + 3] = A[p + 3];
  }
  sx.putImageData(sd, 0, 0);
  const st = new THREE.CanvasTexture(sc);
  st.colorSpace = THREE.SRGBColorSpace;
  st.anisotropy = 8;
  st.userData.own = true;
  const sm = new THREE.Mesh(
   ice.geometry,
   new THREE.MeshPhysicalMaterial({ map: st, roughness: 0.12, ior: 1.31, alphaHash: true, transparent: true, polygonOffset: true, polygonOffsetFactor: -1 })
  );
  sm.material.userData.skirt = true; /* Live drops it: its 6 cm side face is under a pixel, but hashed against the top sheet it shows as a dark stipple along every floe edge */
  sm.position.set(T.lakeX, -0.79, T.lakeZ);
  shore.add(sm);
 }
 const gp = [],
  n0 = shore.children.length,
  TF = IC.tufts;
 for (let k = 0; k < TF.tries * T.ice && gp.length < TF.max; k++) {
  const a = r() * 6.283,
   d = Ea(a) * (0.86 + r() * 0.11),
   x = X(a, d),
   z = Z(a, d),
   h = H(x, z);
  if (h > TF.h[0] && h < TF.h[1]) gp.push([x, z, 0.7 + r() * 0.6]);
 }
 if (gp.length) {
  scatterInto(shore, 'dry grass', TF.color, TF.snow, T.seed + TF.seed, gp);
  shore.children.slice(n0).forEach(c => (c.position.y = TF.lift));
 } // dry tufts rooted on the -1 shelf, lifted to poke through the ice
}
// ---------- lake & ice brush ----------
// water mask + ice cover / snow masks on the 301×301 terrain grid (3 m cells), run-length + base64 in S.terrain.water / S.terrain.frozen.
// Every connected water patch gets an automatic level (lowest ground on the ring just outside it, -15 cm). Inside is carved to a basin
// (shelf, drop-off, depth from the patch's half width), the bank outside eases down toward the level within ~16 m, so a lake on a slope
// gets a cut bank instead of a pit or a wall. H() adds the per-vertex change D. Surfaces: a flat waterMat plane per lake, hidden by the
// banks; a thin alpha-hashed ice sheet (black / milky ice, cracks, drifted snow) wherever the ice mask lies on water (painted lakes or the round lake)
export var LK = null;
/* fn: called after every painted-lake ice rebuild (main.js re-applies the Live materials to the new meshes) */
export const lkHook = { fn: null };
export const NN = N1 * N1,
 Q4 = [
  [0, 0],
  [3, 0],
  [0, 3],
  [3, 3]
 ],
 LKN = createNoise2D(mul(4243)),
 LKG = new THREE.Group(),
 LKI = new THREE.Group();
scene.add(LKG, LKI);
const lkEnc = u => {
 if (u.every(v => !v)) return '';
 const o = [];
 for (let i = 0; i < u.length;) {
  if (u[i]) {
   o.push(u[i++]);
   continue;
  }
  let n = 0;
  while (i < u.length && !u[i] && n < 255) (i++, n++);
  o.push(0, n);
 }
 let t = '';
 for (let i = 0; i < o.length; i += 8192) t += String.fromCharCode(...o.slice(i, i + 8192));
 return btoa(t);
};
const lkDec = (t, n) => {
 const u = new Uint8Array(n);
 if (!t) return u;
 const b = atob(t);
 for (let i = 0, j = 0; i < b.length && j < n; i++) {
  const v = b.charCodeAt(i);
  if (v) u[j++] = v;
  else j += b.charCodeAt(++i);
 }
 return u;
};
LK = {
 noise: null,
 off: false,
 kw: '',
 ki: '',
 W: new Uint8Array(NN),
 I: new Uint8Array(NN * 2),
 D: null,
 LV: new Float32Array(NN).fill(NaN),
 lab: new Int32Array(NN).fill(-1),
 circ: new Uint8Array(NN),
 wet: new Uint8Array(NN),
 lakes: []
};
export function lkH(x, z, h) {
 if (!LK || LK.off) return h;
 if (LK.noise !== noise) lkPrep();
 const D = LK.D;
 if (!D) return h;
 const d = bil(D, x, z);
 return d === undefined ? h : h + d;
}
setLakeH(lkH);
// water surface height at (x, z): a painted lake's level, else the round lake's (-0.8, where buildShore puts its edge), else -Infinity (dry land)
export function waterY(x, z) {
 const v = LK?.LV && bil(LK.LV, x, z);
 if (v === v && v !== undefined) return v;
 const T = S.terrain;
 return T.lake && Math.hypot(x - T.lakeX, z - T.lakeZ) < T.lakeR * 1.3 && Ht(x, z) < -0.8 ? -0.8 : -Infinity;
}
// masks -> lakes (components, level, size), per-vertex height change D, water level LV, wet vertices (where ice may form)
/* LK.off is true while it runs (H() without the lake): a throw left it on for good */
function lkPrep() {
 try {
  lkPrep0();
 } finally {
  LK.off = false;
 }
}
function lkPrep0() {
 const T = S.terrain;
 LK.noise = noise;
 if (T.water !== LK.kw) {
  LK.W = lkDec(T.water, NN);
  LK.kw = T.water;
 }
 if (T.frozen !== LK.ki) {
  LK.I = lkDec(T.frozen, NN * 2);
  LK.ki = T.frozen;
 }
 const W = LK.W,
  lab = new Int32Array(NN).fill(-1),
  olab = new Int32Array(NN).fill(-1),
  dI = new Float32Array(NN),
  dO = new Float32Array(NN),
  h0 = new Float32Array(NN).fill(NaN),
  LV = new Float32Array(NN).fill(NaN),
  circ = new Uint8Array(NN),
  lakes = [];
 const XZ = a => [-450 + (a % N1) * 3, -450 + ((a / N1) | 0) * 3],
  g0 = a => (h0[a] === h0[a] ? h0[a] : (h0[a] = H(...XZ(a))));
 LK.off = true;
 for (let s = 0; s < NN; s++)
  if (W[s] >= 128 && lab[s] < 0) {
   // 8-connected patches
   const id = lakes.length,
    q = [s],
    L = { n: 0, cx: 0, cz: 0, w: 0, ring: Infinity, cells: [], shore: [] };
   lab[s] = id;
   lakes.push(L);
   while (q.length) {
    const a = q.pop(),
     i = a % N1,
     k = (a / N1) | 0;
    L.n++;
    L.cx += i;
    L.cz += k;
    for (let dk = -1; dk <= 1; dk++)
     for (let di = -1; di <= 1; di++) {
      const ii = i + di,
       kk = k + dk,
       b = kk * N1 + ii;
      if (ii >= 0 && kk >= 0 && ii <= 300 && kk <= 300 && W[b] >= 128 && lab[b] < 0) {
       lab[b] = id;
       q.push(b);
      }
     }
   }
   L.cx = -450 + (L.cx / L.n) * 3;
   L.cz = -450 + (L.cz / L.n) * 3;
  }
 if (T.lake) {
  const R = T.lakeR * 1.4,
   i0 = Math.max(0, Math.floor((T.lakeX - R + 450) / 3)),
   i1 = Math.min(300, Math.ceil((T.lakeX + R + 450) / 3)),
   k0 = Math.max(0, Math.floor((T.lakeZ - R + 450) / 3)),
   k1 = Math.min(300, Math.ceil((T.lakeZ + R + 450) / 3));
  for (let k = k0; k <= k1; k++)
   for (let i = i0; i <= i1; i++) {
    const a = k * N1 + i,
     [x, z] = XZ(a);
    if (Math.hypot(x - T.lakeX, z - T.lakeZ) < R && g0(a) < -0.8) circ[a] = 1;
   }
 }
 if (lakes.length) {
  // chamfer distances (m): dI inside to the nearest dry vertex, dO outside to the nearest water vertex (+ which lake)
  const cham = (d, L) => {
   for (const s of [1, -1])
    for (let k = s > 0 ? 0 : 300; k >= 0 && k <= 300; k += s)
     for (let i = s > 0 ? 0 : 300; i >= 0 && i <= 300; i += s) {
      const a = k * N1 + i;
      for (const [di, dk, w] of [
       [-1, 0, 3],
       [-1, -1, 4.243],
       [0, -1, 3],
       [1, -1, 4.243]
      ]) {
       const ii = i + di * s,
        kk = k + dk * s;
       if (ii < 0 || ii > 300 || kk < 0 || kk > 300) continue;
       const b = kk * N1 + ii,
        v = d[b] + w;
       if (v < d[a]) {
        d[a] = v;
        if (L) L[a] = L[b];
       }
      }
     }
  };
  for (let a = 0; a < NN; a++) {
   const in_ = W[a] >= 128;
   dI[a] = in_ ? 1e9 : 0;
   dO[a] = in_ ? 0 : 1e9;
   olab[a] = lab[a];
  }
  cham(dI);
  cham(dO, olab);
  for (let a = 0; a < NN; a++)
   if (W[a] >= 128) lakes[lab[a]].w = Math.max(lakes[lab[a]].w, dI[a]);
   else if (dO[a] <= 4.5) {
    const L = lakes[olab[a]];
    L.ring = Math.min(L.ring, circ[a] ? Math.max(g0(a), -0.65) : g0(a));
   } // the round lake's water counts as ground at its level, so a lake dug beside it joins it
  for (const L of lakes) {
   L.y = (isFinite(L.ring) ? L.ring : 0) - 0.15; // no dry cell in reach (water everywhere): ground level
   L.dm = Math.min(4, 0.4 + L.w * 0.12 + Math.sqrt((L.n * 9) / Math.PI) * 0.015);
   L.sh = Math.min(1.5 + L.w * 0.08, L.w * 0.35);
   L.dw = Math.max(2.5, L.w * 0.5);
  }
  // signed shore distance s (m, + = water), box-blurred twice so the waterline follows a smooth curve through the cells instead of the mask's 3 m steps, plus noise
  const sd = new Float32Array(NN),
   tp = new Float32Array(NN),
   D = new Float32Array(NN),
   wv = new Int32Array(NN).fill(-1),
   nz = (x, z) => 0.7 * noise(x / 9 + 71, z / 9 - 33) + 0.25 * noise(x / 3.3 - 17, z / 3.3 + 9);
  for (let a = 0; a < NN; a++) sd[a] = W[a] >= 128 ? dI[a] - 1.5 : 1.5 - Math.min(dO[a], 40);
  for (let p = 0; p < 2; p++) {
   tp.set(sd);
   for (let k = 1; k < 300; k++)
    for (let i = 1; i < 300; i++) {
     const a = k * N1 + i;
     if (dO[a] > 30) continue;
     let s = 0;
     for (let o = -N1; o <= N1; o += N1) s += tp[a + o - 1] + tp[a + o] + tp[a + o + 1];
     sd[a] = s / 9;
    }
  }
  for (let a = 0; a < NN; a++) {
   const id = W[a] >= 128 ? lab[a] : dO[a] < 24 ? olab[a] : -1;
   if (id < 0) continue;
   const L = lakes[id],
    [x, z] = XZ(a),
    h = g0(a),
    y = L.y,
    s = sd[a] + nz(x, z);
   let nh;
   if (s > 0) {
    nh = Math.min(h, y - 0.45 * (1 - Math.exp(-s / 0.9)) - (L.dm - 0.45) * sstep(L.sh, L.sh + L.dw, s) + 0.12 * noise(x / 6 + 5, z / 6) * sstep(1, 4, s));
    LV[a] = y;
    wv[a] = id;
   } // shelf, then drop-off
   else {
    const k = 0.3 + 0.14 * noise(x / 23 + 3, z / 23 - 8);
    nh = h + (Math.min(h, y + 0.02 - s * k) - h) * sstep(16, 6, -s);
   } // bank eased toward the level (rounded: linear rise, blended back to the ground)
   D[a] = nh - h;
  }
  for (let k = 0; k < 300; k++)
   for (let i = 0; i < 300; i++) {
    const a = k * N1 + i,
     q = [a, a + 1, a + N1, a + N1 + 1],
     c = q.find(c => wv[c] >= 0);
    if (c === undefined) continue;
    const L = lakes[wv[c]];
    L.cells.push(a);
    for (const e of q) if (wv[e] < 0) D[e] = Math.max(g0(e) + D[e], L.y + 0.04) - g0(e);
   } // dry corners of a water cell stay above the water: the plane's edge is always hidden
  for (let a = 0; a < NN; a++)
   if (wv[a] < 0 && h0[a] === h0[a]) {
    const i = a % N1,
     k = (a / N1) | 0,
     ha = h0[a] + D[a];
    for (const [di, dk] of [
     [1, 0],
     [-1, 0],
     [0, 1],
     [0, -1]
    ]) {
     if (k + dk < 0 || k + dk > 300 || i + di < 0 || i + di > 300) continue; /* a lake at the grid edge: no neighbour there (b ran off the grid and threw) */
     const b = (k + dk) * N1 + i + di;
     if (wv[b] < 0) continue;
     const L = lakes[wv[b]],
      t = (ha - L.y) / (ha - h0[b] - D[b]),
      [x, z] = XZ(a);
     L.shore.push([x + di * 3 * t, z + dk * 3 * t, di, dk]);
     break;
    }
   } // waterline points
  LK.D = D;
  LK.wv = wv;
 } else LK.D = null;
 const wet = new Uint8Array(NN);
 for (let a = 0; a < NN; a++)
  if (W[a] >= 128 || circ[a]) {
   const i = a % N1,
    k = (a / N1) | 0;
   for (let dk = -1; dk <= 1; dk++)
    for (let di = -1; di <= 1; di++) {
     const ii = i + di,
      kk = k + dk;
     if (ii >= 0 && kk >= 0 && ii <= 300 && kk <= 300) wet[kk * N1 + ii] = 1;
    }
  }
 Object.assign(LK, { off: false, lab, olab, LV, circ, wet, lakes });
 if (!LK.q) {
  LK.q = 1;
  queueMicrotask(() => {
   LK.q = 0;
   lkBuild();
  });
 } // after buildTerrain has the new grid
}
const lkDrop = G =>
 G.children.slice().forEach(c => {
  G.remove(c);
  c.traverse(m => {
   if (!m.isMesh) return;
   m.geometry.dispose();
   if (m.material === waterMat) return;
   for (const t of ['map', 'roughnessMap', 'normalMap']) m.material[t]?.userData.lk && m.material[t].dispose();
   m.material.dispose();
  });
 });
const lkQuads = (cells, y, uv) => {
 const P = [],
  N = [],
  U = [],
  I = [];
 for (const a of cells) {
  const x = -450 + (a % N1) * 3,
   z = -450 + ((a / N1) | 0) * 3,
   b = P.length / 3;
  for (const [dx, dz] of Q4) {
   P.push(x + dx, y(a), z + dz);
   N.push(0, 1, 0);
   U.push(...uv(x + dx, z + dz, a));
  }
  I.push(b, b + 2, b + 1, b + 1, b + 2, b + 3);
 }
 const g = new THREE.BufferGeometry();
 g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
 g.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3));
 g.setAttribute('uv', new THREE.Float32BufferAttribute(U, 2));
 g.setIndex(I);
 return g;
};
// terrain under painted water: silt bed colour + bed material (no snow glints); flat water planes; shore reeds and rocks; ice
function lkBuild() {
 const g = terrain.geometry,
  b = g.userData.base,
  LV = LK.LV,
  T = S.terrain;
 if (!b || !g.groups.length) return;
 const col = g.attributes.color.array;
 for (let a = 0; a < NN; a++)
  if (LV[a] === LV[a]) {
   const w = sstep(LV[a] + 0.02, LV[a] - 0.3, b[a * 3 + 1]);
   [0.08, 0.072, 0.06].forEach((s, c) => (col[a * 3 + c] += (s - col[a * 3 + c]) * w));
  }
 g.attributes.color.needsUpdate = true;
 const ix = g.index.array,
  A = [],
  Bd = [],
  wt = q => b[q * 3 + 1] < LV[q] - 0.03; // same split as buildTerrain (fully drowned below -.8) + fully under a painted lake
 for (let t = 0; t < ix.length; t += 3) {
  const p = ix[t],
   q = ix[t + 1],
   r = ix[t + 2];
  ((T.lake && Math.max(b[p * 3 + 1], b[q * 3 + 1], b[r * 3 + 1]) < -0.8) || (wt(p) && wt(q) && wt(r)) ? Bd : A).push(p, q, r);
 }
 g.setIndex(A.concat(Bd));
 g.clearGroups();
 g.addGroup(0, A.length, 0);
 g.addGroup(A.length, Bd.length, 1);
 g.boundsTree = null;
 lkDrop(LKG);
 const L = LK.lakes;
 if (L.length) {
  const rc = T.lakeR * 1.22,
   mg = l => T.lake && Math.abs(l.y + 0.8) < 0.02,
   own = new Int32Array(NN);
  L.forEach((l, id) => l.cells.forEach(a => (own[a] = id)));
  const cells = L.flatMap(l =>
   l.cells.filter(a => {
    if (!mg(l)) return true;
    const x = -450 + (a % N1) * 3,
     z = -450 + ((a / N1) | 0) * 3;
    return !Q4.every(([dx, dz]) => Math.hypot(x + dx - T.lakeX, z + dz - T.lakeZ) < rc - 1);
   })
  ); // joined to the round lake: its disc already covers the overlap
  const w = new THREE.Mesh(
   lkQuads(
    cells,
    a => L[own[a]].y,
    (x, z, a) => {
     const l = L[own[a]],
      m = mg(l),
      cx = m ? T.lakeX : l.cx,
      cz = m ? T.lakeZ : l.cz,
      r = rc;
     return [0.5 + (x - cx) / (2 * r), 0.5 - (z - cz) / (2 * r)];
    }
   ),
   waterMat
  ); // the round lake's uv scale (its disc radius): same ripple size
  w.receiveShadow = true;
  if (cells.length) LKG.add(w);
  const r = mul(T.seed * 31 + L.length),
   rp = [],
   rk = [];
  for (const l of L) {
   const sh = l.shore;
   if (sh.length < 4) continue;
   for (let c = 0, n = Math.max(1, (sh.length / SP.reeds.every) | 0); c < n; c++) {
    const [x, z, nx, nz] = sh[(r() * sh.length) | 0],
     m = r() < 0.3 ? 1 : (3 + r() ** 2 * 18) | 0,
     hs = 0.7 + r() * 0.5;
    for (let q = 0; q < m; q++) {
     const o = r() * 1.6 - 0.4;
     rp.push([x + nx * o + (r() - 0.5) * 2.4 * Math.abs(nz), z + nz * o + (r() - 0.5) * 2.4 * Math.abs(nx), hs * (0.8 + r() * 0.4)]);
    }
   } // reed beds at the waterline
   for (let c = 0, n = Math.max(1, (sh.length / SP.rocks.every) | 0); c < n; c++) {
    const [x, z, nx, nz] = sh[(r() * sh.length) | 0];
    for (let q = 0, m = (1 + r() * 3) | 0; q < m; q++)
     rk.push([x - nx * r() * 0.8 + (r() - 0.5) * 1.5, z - nz * r() * 0.8 + (r() - 0.5) * 1.5, 0.3 + r() ** 2 * 1.1]);
   } // rocks half in the bank
  }
  if (rp.length) scatterInto(LKG, 'reeds', SH.reeds.color, SH.reeds.snow, T.seed + SP.reeds.seed, rp);
  if (rk.length) scatterInto(LKG, 'rocks', SP.rocks.color, SP.rocks.snow, T.seed + SP.rocks.seed, rk);
 }
 lkIce();
}
// ice sheets: one per water body (painted lake or the round lake), on the grid cells under the ice mask; ragged noisy edge, floes where cover < 100 %
function lkIce() {
 lkDrop(LKI);
 const T = S.terrain,
  I = LK.I,
  lab = LK.lab,
  circ = LK.circ,
  bodies = new Map();
 if (I.some(v => v))
  for (let k = 0; k < 300; k++)
   for (let i = 0; i < 300; i++) {
    const a = k * N1 + i,
     q = [a, a + 1, a + N1, a + N1 + 1];
    if (!q.some(c => I[c])) continue;
    let o = -1;
    for (const c of q)
     if (lab[c] >= 0) {
      o = lab[c];
      break;
     }
    if (o < 0) {
     if (!T.lake || !q.some(c => circ[c])) continue;
     o = -2;
    }
    let B = bodies.get(o);
    if (!B) bodies.set(o, (B = { cells: [], i0: i, i1: i, k0: k, k1: k }));
    B.cells.push(a);
    B.i0 = Math.min(B.i0, i);
    B.i1 = Math.max(B.i1, i);
    B.k0 = Math.min(B.k0, k);
    B.k1 = Math.max(B.k1, k);
   }
 for (const [o, B] of bodies) lkSheet(o < 0 ? -0.765 : LK.lakes[o].y + 0.03, B);
 dirty('scene');
 warmBVH();
 lkHook.fn?.();
}
function lkSheet(y, B) {
 const I = LK.I,
  n2 = LKN,
  x0 = -450 + B.i0 * 3,
  z0 = -450 + B.k0 * 3,
  w = (B.i1 - B.i0 + 1) * 3,
  d = (B.k1 - B.k0 + 1) * 3,
  pm = Math.min(5, 1024 / Math.max(w, d)),
  NW = Math.ceil(w * pm),
  NH = Math.ceil(d * pm),
  r = mul(B.cells[0] * 13 + 7);
 const at = (x, z, o) => {
  const gx = (x + 450) / 3,
   gz = (z + 450) / 3,
   i = Math.min(299, Math.floor(gx)),
   k = Math.min(299, Math.floor(gz)),
   fx = gx - i,
   fz = gz - k,
   a = k * N1 + i + o;
  return ((I[a] * (1 - fx) + I[a + 1] * fx) * (1 - fz) + (I[a + N1] * (1 - fx) + I[a + N1 + 1] * fx) * fz) / 255;
 };
 const cv = () => cvs(NW, NH),
  KC = cv(),
  kx = KC.getContext('2d'),
  cp = (x, z) => [(x - x0) * pm, (z - z0) * pm];
 kx.fillRect(0, 0, NW, NH);
 kx.globalCompositeOperation = 'lighter';
 kx.lineCap = 'round';
 const seg = (x, z, x1, z1, wd, R0, G0) => {
  const px = wd * pm,
   k = Math.min(1, px / 0.8);
  kx.lineWidth = Math.max(0.8, px);
  kx.strokeStyle = `rgb(${(R0 * k) | 0},${(G0 * k) | 0},0)`;
  kx.beginPath();
  kx.moveTo(...cp(x, z));
  kx.lineTo(...cp(x1, z1));
  kx.stroke();
 };
 const pick = () => {
  const a = B.cells[(r() * B.cells.length) | 0];
  return [-450 + (a % N1) * 3 + r() * 3, -450 + ((a / N1) | 0) * 3 + r() * 3];
 };
 // cracks as on the round lake: long jagged near-straight runs of short jittered steps, width / depth wander and taper, fracture planes feather off; they stop at the ice edge
 for (let c = 0, n = Math.min(40, (2 + B.cells.length / 25) | 0); c < n; c++) {
  let [x, z] = pick(),
   h = r() * 6.283;
  const L = 4 + r() * Math.min(60, Math.sqrt(B.cells.length) * 2.5),
   wd = 0.03 + r() * 0.07,
   o = r() * 99;
  for (let s = 0; s < L && at(x, z, 0) > 0.3;) {
   const l = 0.2 + r() * 0.5,
    j = (r() - 0.5) * 0.6,
    x1 = x + Math.cos(h + j) * l,
    z1 = z + Math.sin(h + j) * l,
    tp = sstep(0, 0.06, s / L) * sstep(1, 0.7, s / L);
   seg(x, z, x1, z1, wd * tp * (0.3 + 0.7 * sstep(-0.6, 0.6, n2(o, s * 0.2))), 255 * tp * (0.5 + 0.5 * sstep(-0.5, 0.5, n2(o + 40, s * 0.12))), 0);
   if (r() < FF.p) {
    const b2 = h + (r() < 0.5 ? 1 : -1) * (FF.turn[0] + r() * FF.turn[1]),
     m = FF.len[0] + r() * FF.len[1];
    seg(x1, z1, x1 + Math.cos(b2) * m, z1 + Math.sin(b2) * m, FF.width[0] + r() * FF.width[1], 0, FF.g[0] + r() * FF.g[1]);
   }
   x = x1;
   z = z1;
   s += l;
   h += (r() - 0.5) * 0.05;
  }
 }
 for (let c = 0, n = (B.cells.length / 3) | 0; c < n; c++) {
  const [x, z] = pick(),
   b2 = r() * 6.283,
   m = FP.len[0] + r() * FP.len[1];
  seg(x, z, x + Math.cos(b2) * m, z + Math.sin(b2) * m, FP.width[0] + r() * FP.width[1], 0, FP.g[0] + r() * FP.g[1]);
 } // loose fracture planes
 const kd = kx.getImageData(0, 0, NW, NH).data,
  C = [cv(), cv()],
  [ci, cr] = C.map(c => c.getContext('2d').createImageData(NW, NH)),
  cw = Math.cos(0.52),
  sw = Math.sin(0.52),
  L = (c, t, f) => c.map((x, m) => x + (t[m] - x) * f);
 for (let j = 0; j < NH; j++)
  for (let i = 0; i < NW; i++) {
   const x = x0 + (i + 0.5) / pm,
    z = z0 + (j + 0.5) / pm,
    cov = at(x, z, 0),
    o = (j * NW + i) * 4;
   if (cov <= 0) continue;
   const e = cov - 0.5 + 0.25 * n2(x / 2.6 + 13, z / 2.6) + 0.1 * n2(x / 0.8, z / 0.8 - 5);
   if (e < -0.02) continue; // full cover: a solid sheet; partial: floes; the brush falloff: a ragged edge
   const al = sstep(-0.015, 0.015, e),
    rim = 1 - sstep(0, 0.05, e),
    sv = at(x, z, NN);
   const wh = sstep(0.15, 0.65, n2(x / 12 + 3, z / 12) * 0.7 + n2(x / 4, z / 4 - 8) * 0.3),
    dk = kd[o] / 255,
    fp = kd[o + 1] / 255,
    bb = sstep(0.72, 0.9, n2(x * 3, z * 3)) * sstep(0.2, 0.6, n2(x / 12 + 20, z / 12)) * 0.35,
    fr = sstep(0.15, 0.7, n2(x / 4.5 + 31, z / 4.5 - 17) * 0.75 + n2(x / 1.4 - 5, z / 1.4) * 0.25);
   // snow from the brush's Snow on ice: wind-stretched (3:1, .52 rad like the terrain drifts) domain-warped fields, soft edges thinning to a streaky dusting
   const ru = x * cw + z * sw,
    rv = z * cw - x * sw,
    pu = ru + n2(x / 14 + 11, z / 14 - 7) * 2,
    pv = rv + n2(x / 14 - 31, z / 14 + 5) * 2,
    tt = 0.9 - 1.25 * sv;
   const dr = n2(pu / 14, pv / 4.6) * 0.45 + n2(pu / 5 + 7, pv / 1.7) * 0.28 + n2(x / 25 + 60, z / 25) * 0.35 + n2(pu / 1.9 - 3, pv / 0.6) * 0.1,
    sk = sstep(-0.3, 0.7, n2(pu / 1.4 + 17, pv / 0.33)),
    g = n2(pu, pv / 0.4) * 6;
   const sn = Math.max(sstep(tt, tt + 0.2, dr) * (0.8 + 0.2 * sk), sstep(tt - 0.22, tt + 0.02, dr) * (0.08 + 0.3 * sk) * sstep(0, 0.15, sv));
   let c = L(
     L(
      L(L([46 + 72 * wh, 52 + 74 * wh, 56 + 76 * wh], [96, 102, 108], fr * 0.3), [150, 158, 166], Math.max(fp * 0.55, bb) * (1 - wh)),
      [14, 17, 19],
      dk * (0.75 + 0.25 * wh) * (1 - sstep(0.1, 0.45, sn)) /* snow buries cracks: no dark lines through the cover */
     ),
     [88, 94, 98],
     rim * 0.6
    ),
    ro = 0.11 + 0.03 * n2(x * 1.5, z * 1.5) + 0.25 * wh + 0.35 * fr * (0.4 + 0.6 * wh) + 0.15 * dk;
   ro += (0.4 - ro) * rim;
   c = L(L(c, [240, 243, 247], dk * sstep(0.05, 0.3, sn) * (1 - sstep(0.6, 0.9, sn)) * 0.8), [236 + g, 239 + g, 244 + g], sn);
   ro += (0.85 - ro) * sn;
   ci.data.set([...c, 255 * al], o);
   cr.data.set([0, ro * 255, 0, 255], o);
  }
 C.forEach((c, m) => c.getContext('2d').putImageData([ci, cr][m], 0, 0));
 const [tx, rx] = C.map(c => new THREE.CanvasTexture(c)),
  nm = iceN().clone();
 tx.colorSpace = THREE.SRGBColorSpace;
 tx.anisotropy = rx.anisotropy = 8;
 nm.repeat.set(w / 1.5, d / 1.5);
 nm.needsUpdate = true;
 [tx, rx, nm].forEach(t => (t.userData = { lk: 1 }));
 const m = new THREE.Mesh(
  lkQuads(
   B.cells,
   () => y,
   (x, z) => [((x - x0) * pm) / NW, 1 - ((z - z0) * pm) / NH]
  ),
  new THREE.MeshPhysicalMaterial({
   map: tx,
   roughnessMap: rx,
   roughness: 1,
   ior: 1.31,
   normalMap: nm,
   normalScale: new THREE.Vector2(0.6, 0.6),
   alphaHash: true,
   transparent: true,
   polygonOffset: true,
   polygonOffsetFactor: -3
  })
 );
 m.receiveShadow = true;
 LKI.add(m);
}
// after a water stroke: patch the grid like sculptEnd instead of a full buildTerrain (no rebuild of every layer)
function lkRefresh() {
 const g = terrain.geometry,
  b = g.userData.base,
  oD = LK.D,
  oLV = LK.LV;
 if (!b) return buildTerrain();
 lkPrep();
 const D = LK.D,
  LV = LK.LV,
  col = g.attributes.color,
  ch = [],
  bx = [1e9, -1e9, 1e9, -1e9];
 for (let a = 0; a < NN; a++) {
  const d = (D?.[a] ?? 0) - (oD?.[a] ?? 0);
  if (!d && LV[a] !== LV[a] && oLV[a] !== oLV[a]) continue;
  b[a * 3 + 1] += d;
  ch.push(a);
 }
 for (const a of ch) {
  const x = -450 + (a % N1) * 3,
   z = -450 + ((a / N1) | 0) * 3;
  col.setXYZ(a, ...tCol(x, z));
  bx[0] = Math.min(bx[0], x);
  bx[1] = Math.max(bx[1], x);
  bx[2] = Math.min(bx[2], z);
  bx[3] = Math.max(bx[3], z);
 }
 carve();
 objs.children.forEach(o => {
  if (o.position.x > bx[0] - 30 && o.position.x < bx[1] + 30 && o.position.z > bx[2] - 30 && o.position.z < bx[3] + 30) {
   ground(o);
   build(o);
  }
 });
 dirty('scene');
}
export const lkHint = () =>
 ({
  water: 'Drag to dig a pond or lake: water level and banks follow the ground · Alt-drag erases · [ ] size · Shift [ ] hardness · Frozen paints it iced',
  ice: 'Drag over water to freeze it · Ice 0% opens holes · Alt-drag thaws · dry land stays dry · [ ] size · Shift [ ] hardness',
  erase: 'Drag to remove water and its ice · Alt-drag paints water · [ ] size · Shift [ ] hardness'
 })[B.lake.mode];
export function startLake() {
 begin({ type: 'lake' }, 'lake', lkHint());
 tools.add(brush);
 if (LK.noise !== noise) lkPrep();
 lkTintDraw();
}
export function lakeAt(v) {
 const b = B.lake,
  md = tool.alt ? { water: 'erase', erase: 'water', ice: 'thaw' }[b.mode] : b.mode,
  R = Math.max(md === 'water' ? 4 : 1.5, b.size),
  h = b.hard / 100,
  W = LK.W,
  I = LK.I;
 let any = 0,
  wh = 0; // min 4 m radius: no water thinner than a pond
 const i0 = Math.max(1, Math.floor((v.x - R + 450) / 3)),
  i1 = Math.min(299, Math.ceil((v.x + R + 450) / 3)),
  k0 = Math.max(1, Math.floor((v.z - R + 450) / 3)),
  k1 = Math.min(299, Math.ceil((v.z + R + 450) / 3));
 for (let k = k0; k <= k1; k++)
  for (let i = i0; i <= i1; i++) {
   const dd = Math.hypot(-450 + i * 3 - v.x, -450 + k * 3 - v.z);
   if (dd > R) continue;
   const w = dd < R * h ? 1 : sstep(R, R * h, dd),
    a = k * N1 + i;
   any++;
   if (md === 'water') {
    W[a] = Math.max(W[a], Math.round(w * 255));
    if (b.frozen) {
     I[a] = Math.max(I[a], Math.round(b.ice * 2.55 * w));
     I[NN + a] += Math.round((b.snow * 2.55 - I[NN + a]) * w);
    }
    tool.wd = 1;
   } else if (md === 'erase') {
    W[a] = Math.min(W[a], Math.round((1 - w) * 255));
    I[a] = Math.min(I[a], Math.round((1 - w) * 255));
    tool.wd = 1;
   } else if (W[a] >= 128 || LK.wet[a]) {
    wh++;
    I[a] += Math.round(((md === 'thaw' ? 0 : b.ice * 2.55) - I[a]) * w);
    if (md === 'ice') I[NN + a] += Math.round((b.snow * 2.55 - I[NN + a]) * w);
    tool.id = 1;
   }
  }
 if (md === 'ice' || md === 'thaw') hint(any && !wh ? 'Ice only forms on water: this is dry land. Paint water first (Mode: water), then freeze it' : lkHint());
 lkTintDraw([i0, i1, k0, k1]);
}
export function lakeEnd() {
 const T = S.terrain;
 if (tool.wd) {
  T.water = LK.kw = lkEnc(LK.W);
  T.frozen = LK.ki = lkEnc(LK.I);
  lkRefresh();
 } else if (tool.id) {
  T.frozen = LK.ki = lkEnc(LK.I);
  lkIce();
 }
 tool.wd = tool.id = 0;
 commit();
}
export function lkClear() {
 if (!S.terrain.water && !S.terrain.frozen) return hint('No painted lakes or ice to clear');
 LK.W.fill(0);
 LK.I.fill(0);
 S.terrain.water = S.terrain.frozen = LK.kw = LK.ki = '';
 lkRefresh();
 commit();
 if (tool?.type === 'lake') lkTintDraw();
 hint('Cleared all painted lakes and ice · Ctrl Z brings them back');
}
