import * as THREE from 'three/webgpu';
import { createNoise4D } from 'simplex-noise';
import { cvs } from './lib/dom.js';
import { uniform as tUni } from 'three/tsl';
import { diffuseColor as tDiff, normalWorld as tNW, max as tMax, dot as tDot, float as tFloat, vec3 as tV3, materialRoughness, positionWorld, fwidth, length as tLen, smoothstep as tSS } from 'three/tsl';
import { glint } from './live/sparkle.js';
import { bakeGroundNormal, GT_TILE } from './gen/terrain.js';
import { normTex, AS } from './lib/tex.js';
import { mul, sstep } from './lib/util.js';
import { S } from './state.js';
import { dirty } from './main.js';

let ctx = {};
export const init = c => (ctx = c); // { resetSNL, buildTerrain }
// snow, 3 × 2048² procedural maps. snowN (tile 12 m, 5.9 mm/texel): wind ripples/sastrugi (normTex lows, upsampled) + clumps + grains.
// Crystals (tile 1.5 m, 0.7 mm/texel): ~10% of the surface is 0.5-2 mm ice plates, mostly lying flat, each texel a facet; they live
// only in a sparse clearcoat layer (snowF = facet normals, snowC: R = coat, G = roughness) so they glint toward sun/sky without
// greying the diffuse snow. Sparse discrete microfacets as in Wang & Bowles 2016 "A Robust and Flexible Real-Time Sparkle Effect"
// and Zirr & Kaplanyan 2016. the tracer's atlas has no mips: far off, lone crystals keep glinting in the sun's mirror direction (the editor mipmaps snowC: no shimmer)
export const [snowN, snowF, snowC, snowA, snowR] = (() => {
  const rdg = (x, p) => Math.max(0, (1 - Math.sqrt(x * x + 0.04)) / 0.8) ** p, /* ridged noise with rounded creases: |x| gave knife-edge V lines (mitred chevrons at grazing light); n(2,7) ran axis-aligned streaks, off the wind */
   N = 2048,
   M = N - 1,
   px = 12 / N,
   L = 1024,
   r = mul(4242),
   lo = normTex(
    L,
    (n, u, v) =>
     n(4, 4) * 0.18 +
     n(8, 8) * 0.12 +
     rdg(n(12, 12), 2) * 0.3 +
     n(20, 20) * 0.17 +
     n(36, 36) * 0.08 +
     rdg(n(20, 24), 3) * 0.14 +
     rdg(n(100, 100), 4) * 0.05 +
     n(160, 160) * 0.025,
    1
   ).userData.h;
  let gm, tnO; /* grain/clump clustering mask, 256² over the tile */
  {
   // + wind layer along the drift wind (.52 rad, as H()'s drifts and the skirt map): ripples ~19 cm (crests across the wind on integer lattices, ≈.52 rad, so it still tiles), sastrugi
   // ridges 2-4 cm tall, ~40 cm wide, stretched to ~1.2 m along the wind (noise averaged over ±60 cm downwind); the 10 cm-1 m scale on all terrain snow, baked into snowN so the tracer sees it.
   // The tile is 12 m: every feature keeps its size (lattices and noise frequencies x4 on a 4x larger tile) while the patch masks (ripple strength, sastrugi vs powder, fade) vary only x2,
   // so one 12 m tile holds several differently rippled areas and no single 3 m patch repeats. Computed on a 512² grid (2.3 cm) and bilinearly upsampled into lo (1024², 1.2 cm).
   const n4 = createNoise4D(mul(521)),
    T = 6.2832,
    K = 512,
    wl = new Float32Array(K * K),
    tn = (u, v, f) => n4(Math.cos(u * T) * f, Math.sin(u * T) * f, Math.cos(v * T) * f, Math.sin(v * T) * f),
    cw = Math.cos(0.52) * 0.0125,
    sw = Math.sin(0.52) * 0.0125;
   tnO = tn;
   for (let q = 0; q < K * K; q++) {
    const u = (q & (K - 1)) / K,
     v = (q / K | 0) / K,
     ph = 2 * (28 * u + 16 * v) + tn(u, v, 6) * 1.3 + tn(u + 0.3, v, 12.4) * 0.4 + tn(u + 0.15, v + 0.55, 2.6) * 3.2, /* + metre-scale warp: wavelength and crest direction drift */ /* strong phase warp: ripples fork and fade, never an even comb (read as sand dunes) */
     ph2 = 2 * (20 * u + 12 * v) + tn(u + 0.1, v + 0.4, 7.6) * 1.7 + tn(u + 0.6, v + 0.2, 3.1) * 3.6, /* second and third ripple trains on other integer lattices (still tile, still near the .52 rad wind): spacings in ratio 1 : 1.38 : .58, so no one wavelength repeats */
     ph3 = 2 * (48 * u + 28 * v) + tn(u + 0.8, v + 0.1, 9.2) * 2.1 + tn(u + 0.35, v + 0.75, 3.4) * 3,
     /* each train gets its own patchy amplitude (zero in ~40% of the area) and its crests are broken by an elongated mask */
     zA = sstep(0.1, 0.5, tn(u + 0.15, v + 0.6, 1.3) * 0.75 + tn(u + 0.5, v + 0.1, 2.9) * 0.25), zB = sstep(0.15, 0.55, tn(u + 0.7, v + 0.35, 1.1) * 0.75 + tn(u + 0.2, v + 0.85, 3.3) * 0.25), zC = sstep(0.2, 0.6, tn(u + 0.4, v + 0.75, 1.5) * 0.75 + tn(u + 0.85, v + 0.4, 2.4) * 0.25), /* r5: three separate big zone masks (~25-30% each, so ~60-70% of the tile has no ripples) pick which wavelength lives where (lattices 20/28/48 = 2.4x range) */
     g1 = zA * sstep(-0.1, 0.45, tn(u + 0.45, v + 0.3, 2.3)) * (0.35 + 0.65 * sstep(-0.35, 0.3, tn(u + 0.05, v + 0.9, 14))),
     g2 = zB * sstep(-0.3, 0.3, tn(u + 0.9, v + 0.65, 2.9)) * (0.3 + 0.7 * sstep(-0.3, 0.3, tn(u + 0.4, v + 0.15, 17))),
     g3 = zC * sstep(0, 0.5, tn(u + 0.25, v + 0.5, 3.3)) * (0.3 + 0.7 * sstep(-0.3, 0.3, tn(u + 0.7, v + 0.35, 21))),
     rm = 0.45 + 0.55 * sstep(-0.4, 0.4, tn(u + 0.2, v + 0.9, 1.8)), /* low-frequency roughness mask: wide smooth areas between rippled ones */
     pm = sstep(-0.35, 0.35, tn(u + 0.7, v + 0.2, 2.2) * 0.7 + tn(u, v + 0.6, 5.2) * 0.3); /* carved sastrugi field vs smoother rippled powder, in patches: an even comb of ridges read as a uniform grain */
    let a = 0,
     b = 0;
    for (let k = -4; k <= 4; k++) ((a += tn(u + k * cw, v + k * sw, 4.8)), (b += tn(u + k * cw * 0.5 + 0.3, v + k * sw * 0.5, 9.6)));
    wl[q] =
     (((Math.sin(T * ph) + 0.35 * Math.sin(2 * T * ph)) * g1 * 1.25 + 0.7 * Math.sin(T * ph2) * g2 * 1.2 + 0.4 * Math.sin(T * ph3) * g3 * 1.2) * 0.0011 * rm * (0.3 + 0.7 * pm) * sstep(-0.2, 0.5, tn(u + 0.5, v, 1.4)) +
      rdg(a / 4, 4) * 0.035 * (0.2 + 1.2 * pm) * (0.15 + 0.85 * Math.max(zA, zB, zC)) +
      rdg(b / 4, 4) * 0.012 * (0.2 + 0.8 * Math.max(zA, zB, zC)) +
      /* r5: broad soft drifts, 0.5-3 m, ~1-2 cm tall: dominate the smooth mid-range */
      (tn(u + 0.3, v + 0.2, 0.8) * 0.5 + tn(u + 0.6, v + 0.7, 1.6) * 0.32 + tn(u + 0.1, v + 0.45, 3.2) * 0.18) * 0.03) /
     0.055;
   }
   for (let j = 0; j < L; j++) {
    const fy = (j + 0.5) / 2 - 0.5,
     y0 = Math.floor(fy),
     ty = fy - y0;
    for (let i = 0; i < L; i++) {
     const fx = (i + 0.5) / 2 - 0.5,
      x0 = Math.floor(fx),
      tx = fx - x0,
      a0 = (y0 & (K - 1)) * K,
      a1 = ((y0 + 1) & (K - 1)) * K,
      c0 = x0 & (K - 1),
      c1 = (x0 + 1) & (K - 1);
     lo[j * L + i] += (wl[a0 + c0] * (1 - tx) + wl[a0 + c1] * tx) * (1 - ty) + (wl[a1 + c0] * (1 - tx) + wl[a1 + c1] * tx) * ty;
    }
   }
   // + irregular micro relief (lo unit = 5.5 cm): broken wind-crust plates (jittered-grid Voronoi, cells ~25 cm, each lifted/tilted 1-3 mm, 2 mm cracks) in ~1 m crust patches,
   // and pocks / clumps 1.5-4 cm (sublimation pits with a raised rim, fallen clumps), not isotropic noise
   const rp = mul(808),
    GC = 48,
    cs = L / GC,
    sd = Array.from({ length: GC * GC }, (_, s) => [((s % GC) + rp()) * cs, (((s / GC) | 0) + rp()) * cs, (rp() - 0.5) * 0.05, (rp() - 0.5) * 0.004, (rp() - 0.5) * 0.004]),
    wr = x => x - L * Math.round(x / L);
   for (let q = 0; q < L * L; q++) {
    const x = q & (L - 1),
     y = q >> 10,
     cm = sstep(0.05, 0.35, tn(x / L + 0.2, y / L, 4.4) * 0.7 + tn(x / L, y / L + 0.4, 10) * 0.3);
    if (!cm) continue;
    const gx = Math.floor(x / cs),
     gy = Math.floor(y / cs);
    let d1 = 1e9,
     d2 = 1e9,
     c = 0,
     cx = 0,
     cy = 0;
    for (let oy = -1; oy <= 1; oy++)
     for (let ox = -1; ox <= 1; ox++) {
      const s = (((gy + oy + GC) % GC) * GC) + ((gx + ox + GC) % GC),
       dx = wr(x - sd[s][0]),
       dy = wr(y - sd[s][1]),
       dd = dx * dx + dy * dy;
      if (dd < d1) {
       d2 = d1;
       d1 = dd;
       c = s;
       cx = dx;
       cy = dy;
      } else if (dd < d2) d2 = dd;
     }
    lo[q] += cm * (sd[c][2] + sd[c][3] * cx + sd[c][4] * cy - 0.04 * (1 - sstep(0, 1.5, Math.sqrt(d2) - Math.sqrt(d1))));
   }
   for (let p = 0; p < 4160; p++) {
    const x = rp() * L,
     y = rp() * L,
     R = 1.3 + rp() ** 2 * 2.2,
     pk = sstep(0.05, 0.4, tn(x / L + 0.35, y / L + 0.15, 2.1) * 0.7 + tn(x / L, y / L + 0.5, 5) * 0.3), /* r5: pocks/clumps cluster in patches instead of a uniform stipple */
     dp = (rp() < 0.7 ? -1 : 0.8) * (0.03 + 0.05 * rp()) * (0.1 + 0.9 * pk);
    for (let j = Math.floor(y - 2 * R); j <= y + 2 * R; j++)
     for (let i = Math.floor(x - 2 * R); i <= x + 2 * R; i++) {
      const t = Math.hypot(i - x, j - y) / R;
      lo[(j & (L - 1)) * L + (i & (L - 1))] += dp * (Math.exp(-t * t * 1.5) - (dp < 0 ? 0.25 * Math.exp(-((t - 1.3) ** 2) * 4) : 0));
     }
   }
  }
  const GK = 256,
   gmA = new Float32Array(GK * GK);
  for (let q = 0; q < GK * GK; q++) {
   const u = (q & (GK - 1)) / GK,
    v = (q / GK | 0) / GK;
   gmA[q] = sstep(0.12, 0.5, tnO(u + 0.55, v + 0.35, 3.6) * 0.65 + tnO(u + 0.1, v + 0.8, 9.5) * 0.35); /* clusters: ~30% of the area carries grains, the rest is smooth */
  }
  gm = (i, j) => {
   const x = (i / N) * GK - 0.5,
    y = (j / N) * GK - 0.5,
    x0 = Math.floor(x),
    y0 = Math.floor(y),
    fx = x - x0,
    fy = y - y0,
    I = (a, b) => (b & (GK - 1)) * GK + (a & (GK - 1));
   return (gmA[I(x0, y0)] * (1 - fx) + gmA[I(x0 + 1, y0)] * fx) * (1 - fy) + (gmA[I(x0, y0 + 1)] * (1 - fx) + gmA[I(x0 + 1, y0 + 1)] * fx) * fy;
  };
  const h = new Float32Array(N * N),
   w = Float32Array.from(h, () => r()),
   fn = new Float32Array(N * N * 3),
   cm = new Uint8Array(N * N * 2),
   id = (i, j) => (j & M) * N + (i & M);
  // Catmull-Rom 1024 -> 2048 (separable): bilinear heights gave piecewise-constant normals, blocks that read as mitred hatching at grazing light
  const CR = [...Array(2)].map((_, f) => {
    const t = f / 2;
    return [(-t * t * t + 2 * t * t - t) / 2, (3 * t * t * t - 5 * t * t + 2) / 2, (-3 * t * t * t + 4 * t * t + t) / 2, (t * t * t - t * t) / 2];
   }),
   hx = new Float32Array(N * L);
  for (let j = 0; j < L; j++)
   for (let i = 0; i < N; i++) {
    const c = CR[i & 1],
     x0 = (i >> 1) - 1;
    hx[j * N + i] = c[0] * lo[j * L + (x0 & (L - 1))] + c[1] * lo[j * L + ((x0 + 1) & (L - 1))] + c[2] * lo[j * L + ((x0 + 2) & (L - 1))] + c[3] * lo[j * L + ((x0 + 3) & (L - 1))];
   }
  for (let j = 0; j < N; j++)
   for (let i = 0; i < N; i++) {
    // + clumps (3x3 blur of w, ~4 mm) + single-texel grains
    const c = CR[j & 1],
     y0 = (j >> 1) - 1;
    const gc = 0.12 + 1.5 * gm(i, j);
    let b = 0;
    for (let v = -1; v <= 1; v++) for (let u = -1; u <= 1; u++) b += w[id(i + u, j + v)];
    h[j * N + i] =
     (c[0] * hx[(y0 & (L - 1)) * N + i] + c[1] * hx[((y0 + 1) & (L - 1)) * N + i] + c[2] * hx[((y0 + 2) & (L - 1)) * N + i] + c[3] * hx[((y0 + 3) & (L - 1)) * N + i]) * 0.055 +
     gc * ((b / 9 - 0.5) * 0.012 + ((w[id(i * 7 + 3, j * 5 + 1)] - 0.5) * 2) ** 3 * 0.0045); /* grain heights x4 with the texel (1.5 -> 5.9 mm); clustered by gm, cubed so only sparse peaks stand out */
   }
  for (let c = (N * N * 0.1) / 4; c-- > 0;) {
   // tilt tail to ~35°, per-texel facet jitter, coat .35-.7, roughness .04-.14 (sharp sun glints). Steeper facets at grazing view had Fresnel ≈ 1: the coat hid the
   // snow under it and mirrored the dim ground-side env, so crystals read as grey specks; these still catch the low sun from most views, as bright points
   const x = r() * N,
    y = r() * N,
    R = 0.7 + r() ** 3 * 1.8,
    t = Math.acos(1 - r() ** 2 * 0.18),
    p = r() * 6.2832,
    k = (90 + r() * 90) | 0,
    g = (10 + r() * 26) | 0;
   for (let v = Math.floor(y - R); v <= y + R; v++)
    for (let u = Math.floor(x - R); u <= x + R; u++)
     if ((u + 0.5 - x) ** 2 + (v + 0.5 - y) ** 2 <= R * R) {
      const q = id(u, v),
       T = t + (r() - 0.5) * 0.25,
       P = p + (r() - 0.5) * 0.5;
      fn.set([Math.sin(T) * Math.cos(P), Math.sin(T) * Math.sin(P), Math.cos(T)], q * 3);
      cm[q * 2] = k;
      cm[q * 2 + 1] = g;
     }
  }
  const C = [0, 1, 2].map(() => cvs(N)),
   [a, f, d] = C.map(c => c.getContext('2d').createImageData(N, N)),
   e = v => v * 127.5 + 127.5;
  for (let j = 0; j < N; j++)
   for (let i = 0; i < N; i++) {
    const q = j * N + i,
     o = q * 4,
     nx = (h[id(i - 1, j)] - h[id(i + 1, j)]) / (2 * px),
     ny = (h[id(i, j - 1)] - h[id(i, j + 1)]) / (2 * px),
     l = Math.hypot(nx, ny, 1),
     k = cm[q * 2];
    a.data.set([e(nx / l), e(ny / l), e(1 / l), 255], o);
    f.data.set(k ? [e(fn[q * 3]), e(fn[q * 3 + 1]), e(fn[q * 3 + 2]), 255] : [128, 128, 255, 255], o);
    d.data.set([k, k ? cm[q * 2 + 1] : 255, 0, 255], o);
   }
  // snowA albedo + snowR roughness, 1024² over one 45 m tile (4.4 cm texels, u along the wind): wind crust vs powder in ~20×8 m and ~5×2 m patches with sharp-ish edges.
  // crust = sintered coarser grains: linear albedo -4.5%, a touch bluer, roughness × .6 (glazed); powder bright and matte; + ~.5 m mottling (±3%), 4 cm grain (±2%), rare needle/bark specks
  const G = 1024,
   [A, R] = [0, 1].map(() => cvs(G)),
   [ad, rd] = [A, R].map(c => c.getContext('2d').createImageData(G, G)),
   rs = mul(77),
   nz = F => {
    const k = F.reduce((a, x) => Math.max(a, Math.abs(x)), 0) || 1;
    return F.map(x => x / k);
   },
   bc = nz(normTex(256, n => n(2, 5) * 0.55 + n(5, 11) * 0.3 + n(11, 23) * 0.15, 1).userData.h),
   md = nz(normTex(256, n => n(16, 24) * 0.6 + n(37, 53) * 0.4, 3).userData.h),
   s8 = x => (255 * Math.min(1, x) ** (1 / 2.2)) | 0;
  for (let q = 0; q < G * G; q++) {
   const x = (q & 1023) / 4,
    y = (q >> 10) / 4,
    x0 = x | 0,
    y0 = y | 0,
    fx = x - x0,
    fy = y - y0,
    I = (a, b) => (b & 255) * 256 + (a & 255),
    bl = F => (F[I(x0, y0)] * (1 - fx) + F[I(x0 + 1, y0)] * fx) * (1 - fy) + (F[I(x0, y0 + 1)] * (1 - fx) + F[I(x0 + 1, y0 + 1)] * fx) * fy;
   const m = sstep(-0.08, 0.22, bl(bc)),
    t = bl(md),
    sp = rs() < 0.0004 ? 0.45 + rs() * 0.3 : 1,
    al = Math.min(1, 0.99 - 0.045 * m + 0.03 * t + 0.04 * (rs() - 0.5)) * sp,
    k = (255 * Math.max(0.4, Math.min(1, 1 - 0.4 * m + 0.1 * t + 0.14 * (rs() - 0.5)))) | 0;
   ad.data.set([s8(al * (1 - 0.012 * m) * (sp < 1 ? 1.15 : 1)), s8(al * (1 - 0.005 * m)), s8(al * (sp < 1 ? 0.8 : 1)), 255], q * 4);
   rd.data.set([k, k, k, 255], q * 4);
  }
  A.getContext('2d').putImageData(ad, 0, 0);
  R.getContext('2d').putImageData(rd, 0, 0);
  C.push(A, R);
  return C.map((c, i) => {
   if (i > 2) {
    const t = new THREE.CanvasTexture(c);
    Object.assign(t, {
     wrapS: THREE.RepeatWrapping,
     wrapT: THREE.RepeatWrapping,
     colorSpace: i === 3 ? THREE.SRGBColorSpace : THREE.NoColorSpace,
     anisotropy: 16,
     rotation: -0.52
    });
    t.repeat.setScalar(20);
    return t;
   }
   c.getContext('2d').putImageData([a, f, d][i], 0, 0);
   const t = new THREE.CanvasTexture(c);
   Object.assign(t, { wrapS: THREE.RepeatWrapping, wrapT: THREE.RepeatWrapping, colorSpace: THREE.NoColorSpace, anisotropy: 16 });
   t.repeat.setScalar(i ? 600 : 75);
   return t;
  }); // snowC mipmapped: in the editor far crystals fade to a faint even coat instead of shimmering; the tracer's atlas has no mips, so traced glints keep going
 })();
export const snowMat = new THREE.MeshPhysicalMaterial({
  vertexColors: true,
  color: '#fbfcfd',
  map: snowA,
  roughness: 0.85,
  sheen: 0.35,
  sheenRoughness: 0.7,
  sheenColor: '#dde8f3',
  normalMap: snowN,
  clearcoat: 1,
  clearcoatMap: snowC,
  clearcoatRoughness: 1,
  clearcoatRoughnessMap: snowC,
  clearcoatNormalMap: snowF
 });
// 'Snow texture' slider: 0 = smooth fresh powder, 1 = default wind-worn crust, >1 = rougher
// snow subsurface scatter (light enters a few cm, comes out wrapped past the terminator and bluer). Render: snow materials carry userData.sss, the patched tracer's diffuse lobe wraps per channel
// (red least) and loses a little red per bounce (vendor/gpt GLTFShadingModel). Editor: the same wrap as an emissive term from the sun (plain materials only, the tracer ignores the node).
const SSS = 0.6;
export const sunU = tUni(new THREE.Vector3(0, 1, 0));
export const sunC = tUni(new THREE.Color());
const sssW = tUni(new THREE.Vector3(0.2, 0.45, 0.8).multiplyScalar(SSS));
export const sssN = tDiff.rgb
  .mul(sunC)
  .mul(
   tMax(tDot(tNW, sunU).add(sssW), 0)
    .div(sssW.add(1))
    .sub(tMax(tDot(tNW, sunU), 0))
  )
  .div(Math.PI);
const sssMat = m => ((m.userData.sss = SSS), (m.emissiveNode = sssN), m);
/* Live sparkle on roof / prop snow (propmats.js snowClone, main.js lqMats): the terrain's glint (live/sparkle.js) at full density and 1.2 strength turned whole tilted roofs into
   white salt from afar and, as its cells grow with the pixel footprint, into 0.3-1 m blotches on street snow at grazing view. Here: 1 cell in 5, dimmer, faded out by the footprint
   (gone past ~3 cm per pixel: ~30 m head-on, sooner at grazing), so crystals only wink up close. One shared node: one shader for all prop snow, the terrain keeps its own */
let propGlint = null;
export const snowLiveN = () =>
 snowMat.emissiveNode === sssN
  ? sssN
  : (propGlint ??= sssN.add(
     tV3(1, 0.95, 0.85)
      .mul(glint({ roughness: materialRoughness, density: 0.2, sunDir: sunU }))
      .mul(tFloat(1).sub(tSS(0.006, 0.03, tLen(fwidth(positionWorld)))))
      .mul(0.45)
    ));
sssMat(snowMat);
snowMat.clone = function () {
 const c = sssMat(THREE.MeshPhysicalMaterial.prototype.clone.call(this));
 if (c.normalMap === groundN) c.normalMap = snowN; // clones (rocks, props) keep the 12 m tile their uv expects; only the terrain takes the big ground bake
 return c;
}; // every snow clone (rocks, wells, props, skirt) keeps the look
export let groundN = null;
// the terrain's own non-repeating normal (bakeGroundNormal in src/gen/terrain.js): swapped in once the scans have loaded and the bake is done, unless an imported snow normal map is in use
bakeGroundNormal(
 THREE,
 snowN.image,
 ['snow_field_aerial_nor_gl_2k.jpg', 'snow_03_nor_gl_2k.jpg', 'snow_02_nor_gl_256.webp'].map(f => `${AS}textures/${f}`) /* snow_02: its 8:1 averaged slopes, made by tools/shrink.py */
)
 .then(t => {
  groundN = t;
  ctx.resetSNL(); // footprint patches rebuilt later read the big bake
  t.repeat.setScalar(900 / GT_TILE);
  if (TEX.snow.normalMap) return;
  snowMat.normalMap = t;
  snowMat.needsUpdate = true;
  dirty('scene');
 })
 .catch(e => console.warn('ground normal bake failed', e));
snowMat.roughnessMap = snowR; // crust / powder roughness, same tile as snowA (glossy crust .85 × .6, matte powder)
export const snowLook = () => {
 const k = S.terrain.tex ?? 1;
 snowMat.normalScale.setScalar(k);
 snowMat.clearcoat = Math.min(1, k);
 snowMat.map = k > 0.05 ? (TEX.snow.map ?? snowA) : null;
 snowMat.needsUpdate = true;
};
// external textures (assets/manifest.json or Import): slot -> { map, normalMap, roughnessMap }. Ice takes normal/roughness only (its map is the edge mask)
export const TEX = { snow: {}, bark: {}, ice: {} },
 REP = { snow: [300, 300], bark: [2, 6], ice: [40, 40] },
 MODELS = Object.assign(new Map(), { lazy: new Map() }); // lazy: bundled models (assets/manifest.json) not fetched yet, name -> url; main.js needModel loads one on first use
let rebT;
export function setTex(slot, ch, url) {
 if (slot === 'ice' && ch === 'map') return;
 new THREE.TextureLoader().load(url, t => {
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(...REP[slot]);
  if (ch === 'map') t.colorSpace = THREE.SRGBColorSpace;
  TEX[slot][ch] = t;
  if (slot === 'snow') {
   snowMat[ch] = t;
   snowMat.needsUpdate = true;
  }
  clearTimeout(rebT);
  rebT = setTimeout(() => ctx.buildTerrain(), 150); // one rebuild per batch of textures
 });
}