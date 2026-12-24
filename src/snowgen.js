// the five procedural snow maps of snowmat.js (snowN, snowF, snowC, snowA, snowR) as raw RGBA pixels, and the heights of water.js ripple map. Pure (no three.js, no DOM), so it runs in a worker
// that home.js starts at page load: its ~12 s of noise no longer freeze the page, and overlap the engine's download. Same code, seeds and output as before.
import { mul, sstep, normH } from './lib/util.js';
import SN from './snow.json' with { type: 'json' }; /* drift wind and relief amplitudes (snowmat.js reads the same file) */

export function snowPixels(createNoise4D) {
  const rdg = (x, p) => Math.max(0, (1 - Math.sqrt(x * x + 0.04)) / 0.8) ** p, /* ridged noise with rounded creases: |x| gave knife-edge V lines (mitred chevrons at grazing light); n(2,7) ran axis-aligned streaks, off the wind */
   N = 2048,
   M = N - 1,
   px = 12 / N,
   L = 1024,
   r = mul(4242),
   lo = normH(createNoise4D,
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
   );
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
    cw = Math.cos(SN.wind) * 0.0125,
    sw = Math.sin(SN.wind) * 0.0125;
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
     (((Math.sin(T * ph) + 0.35 * Math.sin(2 * T * ph)) * g1 * 1.25 + 0.7 * Math.sin(T * ph2) * g2 * 1.2 + 0.4 * Math.sin(T * ph3) * g3 * 1.2) * SN.relief.ripple * rm * (0.3 + 0.7 * pm) * sstep(-0.2, 0.5, tn(u + 0.5, v, 1.4)) +
      rdg(a / 4, 4) * SN.relief.sastrugi * (0.2 + 1.2 * pm) * (0.15 + 0.85 * Math.max(zA, zB, zC)) +
      rdg(b / 4, 4) * SN.relief.sastrugiFine * (0.2 + 0.8 * Math.max(zA, zB, zC)) +
      /* r5: broad soft drifts, 0.5-3 m, ~1-2 cm tall: dominate the smooth mid-range */
      (tn(u + 0.3, v + 0.2, 0.8) * 0.5 + tn(u + 0.6, v + 0.7, 1.6) * 0.32 + tn(u + 0.1, v + 0.45, 3.2) * 0.18) * SN.relief.drifts) /
     SN.relief.norm;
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
  const [a, f, d] = [0, 1, 2].map(() => new ImageData(N, N)),
   e = v => v * 127.5 + 127.5;
  for (let j = 0; j < N; j++)
   for (let i = 0; i < N; i++) {
    const q = j * N + i,
     o = q * 4,
     nx = (h[id(i - 1, j)] - h[id(i + 1, j)]) / (2 * px),
     ny = (h[id(i, j + 1)] - h[id(i, j - 1)]) / (2 * px) /* +v = up the canvas: snowmat.js uploads it flipY, as propmats.js / life.js */,
     l = Math.hypot(nx, ny, 1),
     k = cm[q * 2];
    a.data.set([e(nx / l), e(ny / l), e(1 / l), 255], o);
    f.data.set(k ? [e(fn[q * 3]), e(fn[q * 3 + 1]), e(fn[q * 3 + 2]), 255] : [128, 128, 255, 255], o);
    d.data.set([k, k ? cm[q * 2 + 1] : 255, 0, 255], o);
   }
  // snowA albedo + snowR roughness, 1024² over one 45 m tile (4.4 cm texels, u along the wind): wind crust vs powder in ~20×8 m and ~5×2 m patches with sharp-ish edges.
  // crust = sintered coarser grains: linear albedo -4.5%, a touch bluer, roughness × .6 (glazed); powder bright and matte; + ~.5 m mottling (±3%), 4 cm grain (±2%), rare needle/bark specks
  const G = 1024,
   [ad, rd] = [0, 1].map(() => new ImageData(G, G)),
   rs = mul(77),
   nz = F => {
    const k = F.reduce((a, x) => Math.max(a, Math.abs(x)), 0) || 1;
    return F.map(x => x / k);
   },
   bc = nz(normH(createNoise4D, 256, n => n(2, 5) * 0.55 + n(5, 11) * 0.3 + n(11, 23) * 0.15, 1)),
   md = nz(normH(createNoise4D, 256, n => n(16, 24) * 0.6 + n(37, 53) * 0.4, 3)),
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
  return { a: a.data, f: f.data, d: d.data, ad: ad.data, rd: rd.data };
}
// water.js's ripple normal map heights (normTex recipe, 512²)
export const rippleH = createNoise4D =>
 normH(
  createNoise4D,
  512,
  (n, u, v) => {
   let f = 0;
   for (let o = 0, a = 0.5, s = 13; o < 5; o++, a *= 0.5, s *= 1.9) f += n(s, s) * a;
   return (n(5, 20) * 0.6 + n(11, 44) * 0.25 + n(40, 80) * 0.15) * 0.6 + f * (0.25 + 0.75 * sstep(-0.4, 0.6, n(3, 3, 1.3))) * 0.5;
  },
  0.8
 );
export const JOBS = { snow: snowPixels, ripple: rippleH };
// worker: the page posts simplex-noise's URL (workers have no import map) and a job name, gets the pixels back.
// The result is kept in Cache Storage, keyed by a hash of the code that makes it (the job, util.js's helpers, the noise URL, snow.json): later boots skip the ~13 s
const cached = async (job, url, make) => {
 const v = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode([JOBS[job], mul, sstep, normH, url, JSON.stringify(SN)].join(' ')))),
  key = `${self.location.origin}/snowgen/${job}/${[...v.slice(0, 8)].map(x => x.toString(16).padStart(2, '0')).join('')}`,
  c = await caches.open('snowgen').catch(() => null),
  hit = await c?.match(key);
 if (hit) {
  const b = await hit.arrayBuffer(),
   n = JSON.parse(hit.headers.get('x-parts'));
  let o = 0;
  const p = Object.fromEntries(n.map(([k, len, T]) => [k, new (T === 'f' ? Float32Array : Uint8ClampedArray)(b.slice(o, (o += len)))]));
  return p.h ?? p;
 }
 const p = await make(),
  parts = p.buffer ? { h: p } : p;
 try {
  for (const r of await c.keys()) if (r.url.startsWith(`${self.location.origin}/snowgen/${job}/`)) await c.delete(r); /* an older build of this job */
  await c.put(key, new Response(new Blob(Object.values(parts)), { headers: { 'x-parts': JSON.stringify(Object.entries(parts).map(([k, a]) => [k, a.byteLength, a instanceof Float32Array ? 'f' : 'u'])) } }));
 } catch {} /* no Cache Storage (private window, quota): the next boot builds them again */
 return p;
};
if (typeof WorkerGlobalScope !== 'undefined' && self instanceof WorkerGlobalScope)
 self.onmessage = async e => {
  try {
   const { job, url } = e.data,
    p = await cached(job, url, async () => JOBS[job]((await import(url)).createNoise4D));
   self.postMessage(p, p.buffer ? [p.buffer] : Object.values(p).map(x => x.buffer));
  } catch {
   self.postMessage(null); /* the page builds them itself */
  }
 };
