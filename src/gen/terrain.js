// Terrain erosion + frozen streams. Both techniques are adapted from Infinigen (Princeton, BSD-3-Clause, https://github.com/princeton-vl/infinigen):
// its terrain "erosion" element (flow routing, stream-power gullies, sediment deposited where the slope relaxes, thermal talus) and its river / ice-water surfaces.
// GT.prep(T, noise, H) once per buildTerrain: erosion field (cached per seed + hills + scale), then the stream paths. H() adds GT.dh (erosion) and runs its result through GT.cut (stream bed).
import { createNoise2D } from 'simplex-noise';
import { mul, sstep, wrapA } from '../lib/util.js';
import { SNOW } from './snow.js';
import { MF, flatLake, riverT } from '../macro/field.js';
import { ribbonGround } from '../macro/apron.js';
import { erodeGrid, dhAt, buildStreams, makeCut, rptsOf, nearest, CS, G, CO } from '../graph/lib/erode.js';

const N1 = 301, NN = N1 * N1, lerp = (a, b, t) => a + (b - a) * t, cl = (v, a, b) => Math.min(b, Math.max(a, v));
let EC = { key: '', f: null }, T0 = null, ST = null, HFN = null, CUT = (x, z, h) => h;
const Q = { d: 0, k: 0, i: 0, t: 0, ex: 0 };
const DX = [1, -1, 0, 0, 1, 1, -1, -1], DZ = [0, 0, 1, -1, 1, -1, 1, -1], DD = [1, 1, 1, 1, 1.414, 1.414, 1.414, 1.414];

/* The erosion field, the traced streams and rivers, the stream cells, the nearest-segment search and the bed cut are src/graph/lib/erode.js (the graph's terrain.riverCarve reads the same functions): this file used to hold its own copy of each, which fell behind (a stale river(), no tributaries, a hard 16 m slump) and carved the grid along a different river than the ribbon followed. */
function near(x, z, R = 8.6) { return nearest(ST, Q, x, z, R); } // nearest stream segment within R m (8.6 + a river's extra half-width) -> Q

// ice strip texture: u across (-1..1 over the channel), v along. Layers: snow-covered ice (drifts, thicker at the banks), dark clear ice with two crack sets and bubbles,
// a few open dark-water riffles with a thin grey ice rim. Plain colour / roughness / normal maps (the tracer reads no nodes).
function iceTex(THREE, n2, L, ae) {
 /* texels of 0.1 m both ways (the strip was 64 wide and 2048 long over the whole course: 28 x 60 cm texels, which smeared into long streaks). A course over 80 m repeats one 80 m tile (the uv runs in metres, seamless: the tile end is cross-faded into its start), so memory stays about what it was */
 const W = Math.max(32, Math.min(256, Math.round(2 * ae / .1))), TL = Math.min(L, 80), tiled = L > 80, Hh = Math.max(64, Math.ceil(TL / .1)), mk = () => Object.assign(document.createElement('canvas'), { width: W, height: Hh }), [cc, rr, nn] = [0, 1, 2].map(mk), [ic, ir, inn] = [cc, rr, nn].map(c => c.getContext('2d').createImageData(W, Hh)), HI = new Float32Array(W * Hh), col = [0, 0, 0], mix = (r, g, b, f) => { col[0] += (r - col[0]) * f; col[1] += (g - col[1]) * f; col[2] += (b - col[2]) * f; };
 const F = (s, c) => { /* colour, roughness and height at s metres along, c across (-1..1) */
  const ac = Math.abs(c);
  const DR = (s, c) => n2(s / 6 + 3, c * 1.3) * .6 + n2(s / 2.2 - 9, c * 3.5) * .3 + n2(s / 40 + 5, .5) * .35 + n2(s / 60 + 2, 7) * .3, dr = DR(s, c), thr = .6 - .6 * ac * ac;
  /* drifts: one wind for the whole course (across the channel, a little downstream). The edge of a drift is soft on the windward side (the field rises along the wind: about 0.5 m) and crisp on the lee side (it drops along the wind: about 7 cm). The distance to the edge is the field over its gradient in metres */
  const e = .25, ds = (DR(s + e, c) - DR(s - e, c)) / (2 * e), dx = (DR(s, c + e / ae) - DR(s, c - e / ae)) / (2 * e), gl = Math.hypot(ds, dx) || 1e-4, wc = (ds * .35 + dx * -.94) / gl, hw = .07 + .43 * sstep(-.3, .3, wc), dd = (dr - thr) / gl, dft = sstep(-hw, hw, dd);
  const rf = n2(s / 3.2 + 40, c * 1.6 + 4) * .7 + n2(s / 9 + 11, c * .8) * .4, th = sstep(.62, .7, rf) * sstep(1, .55, ac), rim = sstep(.57, .62, rf) * (1 - th) * sstep(1, .55, ac);
  const sn = Math.max(dft, sstep(.86, .97, ac) * (.65 + .35 * n2(s * .9 + c * 8, 9 + s * .3))) * (1 - th), g = n2(s * 3, c * 9) * 3;
  const xm = c * ae, k1 = n2((s * .8 + xm * .45) / 1.4 + 7, (xm * .7 - s * .4) / 1.4), k2 = n2((s * .5 - xm * .6) / 2.1 + 20, (xm * .5 + s * .55) / 2.1 + 1), cr = Math.max((1 - Math.abs(k1)) ** 40 * .9, (1 - Math.abs(k2)) ** 40 * .7) * sstep(.28, .56, n2(s / 11 + 30, xm / 6 + 5)) /* cracks only in patches */ * (1 - sn) * (1 - th) * (.5 + .5 * sstep(-.2, .4, n2(s / 7, c))), tn = n2(s / 3 + 3, c * 3) * .6 + n2(s * 1.5, c * 6) * .4, bb = sstep(.82, .94, n2(s * 3.3, c * 14)) * .5;
  col[0] = 38 + 4 * tn; col[1] = 46 + 4 * tn; col[2] = 54 + 4 * tn; mix(165, 175, 184, bb * (1 - sn)); mix(205, 212, 220, cr); mix(88, 98, 106, rim); mix(8, 20, 24, th); mix(SNOW[0] * 255 + g, SNOW[1] * 255 + g, SNOW[2] * 255 + g, sn * .92);
  let ro = (.1 + .03 * n2(s * 2.5, c * 8) + .3 * bb + .45 * cr) * (1 - sn) + .85 * sn; ro = ro * (1 - th) + .03 * th; ro += (.4 - ro) * rim;
  return [col[0], col[1], col[2], ro, sn * (.05 + .02 * n2(s * 2, c * 5)) - th * .02 - cr * .004 + rim * .01 + n2(s * 4, c * 12) * .001];
 };
 for (let j = 0; j < Hh; j++) for (let i = 0; i < W; i++) {
  const c = (i + .5) / W * 2 - 1, s = (1 - (j + .5) / Hh) * TL, o = (j * W + i) * 4, w = tiled ? sstep(.8, 1, s / TL) : 0, A = F(s, c), B = w > 0 ? F(s - TL, c) : A, V = A.map((v, k) => v + (B[k] - v) * w);
  ic.data[o] = V[0]; ic.data[o + 1] = V[1]; ic.data[o + 2] = V[2]; ic.data[o + 3] = 255; ir.data[o + 1] = V[3] * 255; ir.data[o + 3] = 255; HI[j * W + i] = V[4];
 }
 const pa = 2 * ae / W, ps = TL / Hh, jm = j => (tiled ? (j + Hh) % Hh : Math.max(0, Math.min(Hh - 1, j)));
 for (let j = 0; j < Hh; j++) for (let i = 0; i < W; i++) { const p = j * W + i, gx = (HI[p - (i > 0)] - HI[p + (i < W - 1)]) / (2 * pa), gy = (HI[jm(j + 1) * W + i] - HI[jm(j - 1) * W + i]) / (2 * ps), l = Math.hypot(gx, gy, 1); const d = inn.data; d[p * 4] = (gx / l * .5 + .5) * 255; d[p * 4 + 1] = (gy / l * .5 + .5) * 255; d[p * 4 + 2] = (.5 / l + .5) * 255; d[p * 4 + 3] = 255; }
 const T = [cc, rr, nn].map((c, m) => { c.getContext('2d').putImageData([ic, ir, inn][m], 0, 0); const t = new THREE.CanvasTexture(c); t.anisotropy = 8; t.colorSpace = m ? THREE.NoColorSpace : THREE.SRGBColorSpace; t.userData.own = true; /* main.js clear(shore) frees own textures */ if (tiled) t.wrapT = THREE.RepeatWrapping; return t; });
 T.tl = tiled ? TL : 0; /* metres of one tile along the flow, 0 = the texture covers the whole course */
 return T;
}

// ---------- river: open water bake, channel boulders ----------
// Rocks in the channel: [s (m along), x (m across from the centre line), radius]. Shared by the water bake (V wakes behind them) and the boulder mesh (snow-capped).
function rvRocks(s, rnd) {
 const out = [];
 let d = 8 + rnd() * 20;
 while (d < s.n - 6) {
  const k = 1 + ((rnd() * 2.4) | 0);
  for (let j = 0; j < k; j++) {
   const ss = d + (rnd() - 0.5) * 6,
    a = s.w[Math.min(s.n - 1, ss | 0)] / 2,
    r = 0.35 + rnd() ** 2 * 0.9;
   out.push([ss, (rnd() * 2 - 1) * Math.max(0, a - r - 0.4), r]);
  }
  d += 12 + rnd() * 40;
 }
 return out;
}
// Open-water strip bake (u across -1..1 over the channel, v along the flow). Near-black sky-mirroring water with silty shallows at the edge; flow ripples stretched along the current
// (stronger in riffles, calm behind rocks, V-shaped wakes off every rock); a ragged shelf of snow-covered ice along both banks that thickens in slow reaches and closes the channel in frozen stretches,
// its outer rim thin and glassy. Plain colour / roughness / normal maps (the tracer reads no nodes). Ripple layering after Infinigen's water (BSD-3); shelf ice after river photographs.
function rvTex(THREE, n2, L, ae, rocks) {
 const W = 256,
  Hh = Math.min(4096, Math.max(256, Math.ceil(L / 0.2))),
  mk = () => Object.assign(document.createElement('canvas'), { width: W, height: Hh }),
  cvs3 = [mk(), mk(), mk()],
  [ic, ir, inn] = cvs3.map(c => c.getContext('2d').createImageData(W, Hh)),
  HI = new Float32Array(W * Hh),
  WK = new Float32Array(W * Hh),
  CA = new Float32Array(W * Hh),
  ps = L / Hh,
  px = (2 * ae) / W,
  SN = SNOW.map(v => v * 255);
 // wakes: two arms at 0.9 r + 0.3 dt either side of each rock, 20 m long, with a calm tongue between
 for (const [sr, xr, r] of rocks) {
  for (let dt = 0.3; dt < 20; dt += ps) {
   const j = Math.round((1 - (sr + dt) / L) * Hh - 0.5);
   if (j < 0 || j >= Hh) continue;
   const am = r * 0.9 + 0.3 * dt,
    fd = (1 - dt / 20) * sstep(0, 0.8, dt),
    wd = 0.16 + 0.02 * dt;
   for (let i = 0; i < W; i++) {
    const x = (((i + 0.5) / W) * 2 - 1) * ae,
     ax = Math.abs(x - xr),
     da = Math.abs(ax - am),
     p = j * W + i;
    WK[p] = Math.max(WK[p], Math.exp(-((da / wd) ** 2)) * fd);
    CA[p] = Math.max(CA[p], sstep(am, am * 0.4, ax) * fd);
   }
  }
 }
 for (let j = 0; j < Hh; j++) {
  const s = (1 - (j + 0.5) / Hh) * L,
   fz = sstep(0.3, 0.55, n2(s / 70 + 11, 5) * 0.8 + n2(s / 23, 2) * 0.3),
   rif = sstep(0.5, 0.75, n2(s / 18 + 40, 3)),
   swL = (0.35 + 1.1 * (0.5 + 0.5 * n2(s / 45 + 3, 1)) + 0.5 * n2(s / 2.6, 4) + 0.2 * n2(s / 0.9, 9)) * (1 - 0.5 * rif) + fz * ae * 2,
   swR = (0.35 + 1.1 * (0.5 + 0.5 * n2(s / 45 + 83, 1)) + 0.5 * n2(s / 2.6, 14) + 0.2 * n2(s / 0.9, 19)) * (1 - 0.5 * rif) + fz * ae * 2;
  for (let i = 0; i < W; i++) {
   const c = ((i + 0.5) / W) * 2 - 1,
    x = c * ae,
    bd = (1 - Math.abs(c)) * ae,
    sw = (c < 0 ? swL : swR) + 0.15 * n2(s * 1.7, bd * 2),
    m = sstep(sw + 0.03, sw - 0.03, bd),
    rim = m * (1 - sstep(sw - 0.35, sw - 0.1, bd)),
    p = j * W + i,
    o = p * 4,
    wk = WK[p],
    calm = CA[p],
    sh = Math.exp(-bd / 0.9) * (0.35 + 0.3 * n2(s / 5, 3)),
    sn = sstep(sw - 0.25, sw - 0.6, bd) * (0.92 - 0.25 * sstep(0.3, 0.8, n2(s * 1.3, bd * 3))) * (1 - fz * 0.55 * sstep(0.1, 0.5, n2(s / 3, x / 1.2 + 4))),
    amp = (0.35 + 0.65 * sstep(0.2, 1.8, bd - sw)) * (1 + 1.6 * rif) * (1 - 0.7 * calm),
    wx = x + 0.45 * n2(s / 7 + 5, x / 1.6) + 0.12 * n2(s / 1.8, x / 0.5),
    ws = s + 0.6 * n2(s / 3.3 + 9, x / 0.9),
    rp = n2(ws / 2.2, wx / 0.35) * 0.35 + n2(ws / 0.9 + 17, wx / 0.15) * 0.2 + n2(ws / 6, wx / 0.8) * 0.2 + n2(ws / 14 + 3, wx / 2.2) * 0.3 + n2(ws / 0.45 + 31, wx / 0.09) * 0.12,
    dp = sstep(0.3, 2.2, bd - sw),
    ti = n2(s * 2, x * 3) * 6,
    g = n2(s * 6, x * 12) * 3,
    k = sh * 0.6 * (1 - m),
    /* clear shallows: the stony bed shows through next to the bank and the water darkens smoothly with depth */
    shal = (1 - m) * (1 - sstep(0.05, 1.7, bd - sw)),
    sv = n2(s * 2.6 + 60, x * 2.6) * 0.6 + n2(s * 7, x * 7 + 5) * 0.4,
    stone = sstep(0.1, 0.32, sv) * shal,
    pb = (0.5 + 0.5 * n2(s * 15, x * 15)) * 14;
   const dk = 1 - 0.4 * dp,
    rr = 8 * rp * amp;
   /* broad tonal drift (sky mirror patches, lighter shallows toward the bank), stretched along the current */
   const tv = n2(s / 12 + 7, x / 1.3) * 0.5 + n2(s / 4 + 21, x / 0.6) * 0.3 + n2(s / 1.6 + 5, x / 0.5) * 0.2,
    sky = (0.5 + 0.5 * tv) * (1 - 0.6 * dp),
    fo = (1 - m) * (Math.exp(-(((bd - sw - 0.04) / 0.1) ** 2)) * sstep(-0.15, 0.3, n2(s * 4, x * 9)) * 0.9 + Math.min(1, wk * 1.3) * sstep(0.1, 0.45, n2(s * 5 + 9, x * 11)) * 0.6);
   const bk = (1 - m) * Math.exp(-Math.max(0, bd - sw) / 1.1) * (0.5 + 0.5 * sstep(-0.2, 0.5, rp + 0.4 * n2(s / 1.5 + 2, x / 0.4))) * (0.6 + 0.4 * sstep(0.2, 0.7, n2(s / 5 + 14, 3))); // bank mirror, broken by ripples
   let R = (11 + rr + 7 * sky + 5 * tv) * dk + 15 * wk,
    G = (19 + rr + 9 * sky + 5 * tv) * dk + 18 * wk,
    B = (23 + rr + 13 * sky + 6 * tv) * dk + 20 * wk;
   R += (44 - R) * k;
   G += (46 - G) * k;
   B += (40 - B) * k;
   {
    const tr = shal * 0.8,
     sr = 52 + pb + 40 * stone,
     sgc = 49 + pb + 38 * stone,
     sb = 43 + pb + 34 * stone;
    R += (sr - R) * tr;
    G += (sgc - G) * tr;
    B += (sb - B) * tr;
   }
   R += (82 - R) * bk * 0.5;
   G += (92 - G) * bk * 0.5;
   B += (100 - B) * bk * 0.5;
   R += (170 - R) * fo * 0.75;
   G += (180 - G) * fo * 0.75;
   B += (186 - B) * fo * 0.75;
   // shelf: blue-grey ice under snow, glassy rim
   R += (60 + ti - R) * m;
   G += (72 + ti - G) * m;
   B += (80 + ti - B) * m;
   R += (96 - R) * rim * 0.7;
   G += (110 - G) * rim * 0.7;
   B += (118 - B) * rim * 0.7;
   R += (SN[0] + g - R) * sn * m;
   G += (SN[1] + g - G) * sn * m;
   B += (SN[2] + g - B) * sn * m;
   ic.data[o] = R;
   ic.data[o + 1] = G;
   ic.data[o + 2] = B;
   ic.data[o + 3] = 255;
   let ro = 0.045 + 0.05 * rif + 0.45 * fo + 0.08 * wk + 0.03 * Math.abs(rp) * amp;
   ro += (0.4 - ro) * stone * 0.6;
   ro = ro * (1 - m) + (0.85 * sn + 0.25 * (1 - sn)) * m;
   ro += (0.2 - ro) * rim * 0.6;
   ir.data[o + 1] = ro * 255;
   ir.data[o + 3] = 255;
   HI[p] = m * (0.05 + 0.02 * n2(s * 3, x * 5) + sn * 0.015 * n2(s * 9, x * 18)) + (1 - m) * (rp * 0.014 * amp * (1 - shal * 0.6) + wk * 0.015 + stone * 0.035 + shal * 0.004 * n2(s * 15, x * 15)) - rim * 0.01;
  }
 }
 for (let j = 0; j < Hh; j++)
  for (let i = 0; i < W; i++) {
   const p = j * W + i,
    gx = (HI[p - (i > 0)] - HI[p + (i < W - 1)]) / (2 * px),
    gy = (HI[p + W * (j < Hh - 1)] - HI[p - W * (j > 0)]) / (2 * ps),
    l = Math.hypot(gx, gy, 1),
    d = inn.data;
   d[p * 4] = (gx / l * 0.5 + 0.5) * 255;
   d[p * 4 + 1] = (gy / l * 0.5 + 0.5) * 255;
   d[p * 4 + 2] = (0.5 / l + 0.5) * 255;
   d[p * 4 + 3] = 255;
  }
 return cvs3.map((c, m) => {
  c.getContext('2d').putImageData([ic, ir, inn][m], 0, 0);
  const t = new THREE.CanvasTexture(c);
  t.anisotropy = 8;
  t.colorSpace = m ? THREE.NoColorSpace : THREE.SRGBColorSpace;
  t.userData.own = true; /* main.js clear(shore) frees own textures */
  return t;
 });
}
// Boulders in the channel: smooth deformed spheres, wet dark rock below, a snow pillow on every upward face (the same normal-based cap as the field rocks). One merged geometry,
// vertex colours, world uv like the bank ribbon.
function rvRockGeo(TH, rocks, s, n2, y0) {
 const P = [],
  C = [],
  U = [],
  I = [];
 rocks.forEach(([ss, x, r], k) => {
  const g = new TH.SphereGeometry(1, 16, 10),
   p = g.attributes.position,
   i = Math.min(s.n - 2, ss | 0),
   cx = s.x[i] - s.tz[i] * x,
   cz = s.z[i] + s.tx[i] * x,
   wy = s.bed[i] + y0,
   sx = r * (1 + 0.4 * n2(k, 1)),
   sy = r * (0.5 + 0.3 * n2(k, 2)),
   sz = r * (1 + 0.4 * n2(k, 3));
  for (let v = 0; v < p.count; v++) {
   const vx = p.getX(v),
    vy = p.getY(v),
    vz = p.getZ(v),
    d = 1 + 0.2 * n2(vx * 1.6 + k * 7, vy * 1.6 + vz * 1.6) + 0.07 * n2(vx * 5 + k, vz * 5);
   p.setXYZ(v, cx + vx * d * sx, wy - 0.12 * r + Math.max(vy * d, -0.5) * sy + sy * 0.45, cz + vz * d * sz);
  }
  g.computeVertexNormals();
  const nr = g.attributes.normal,
   w = [];
  for (let v = 0; v < p.count; v++) w.push(sstep(0.12, 0.5, nr.getY(v) + 0.3 * n2(p.getX(v) * 3 + k, p.getZ(v) * 3)));
  for (let v = 0; v < p.count; v++) {
   const q = 0.09 * Math.sqrt(r) * w[v];
   p.setXYZ(v, p.getX(v) + nr.getX(v) * q, p.getY(v) + nr.getY(v) * q, p.getZ(v) + nr.getZ(v) * q);
  }
  const base = P.length / 3,
   tn = 0.8 + 0.4 * n2(k * 3, 7);
  for (let v = 0; v < p.count; v++) {
   const px = p.getX(v),
    py = p.getY(v),
    pz = p.getZ(v),
    wet = 0.55 + 0.45 * sstep(wy + 0.1, wy + 0.5, py),
    q = w[v];
   P.push(px, py, pz);
   C.push(0.2 * tn * wet + (SNOW[0] - 0.2 * tn * wet) * q, 0.19 * tn * wet + (SNOW[1] - 0.19 * tn * wet) * q, 0.18 * tn * wet + (SNOW[2] - 0.18 * tn * wet) * q);
   U.push(0.5 + px / 900, 0.5 - pz / 900);
  }
  for (const idx of g.index.array) I.push(base + idx);
 });
 const g = new TH.BufferGeometry();
 g.setAttribute('position', new TH.BufferAttribute(new Float32Array(P), 3));
 g.setAttribute('color', new TH.BufferAttribute(new Float32Array(C), 3));
 g.setAttribute('uv', new TH.BufferAttribute(new Float32Array(U), 2));
 g.setIndex(new TH.BufferAttribute(new Uint32Array(I), 1));
 g.computeVertexNormals();
 return g;
}

/* the height y0 of river k's bank at (x, z), no higher than the bank slope of any other river there (the slope makeCut carves, lib/erode.js nearest), 15 cm under the bed on that river's water */
function otherBank(k, x, z, y0) {
 const cx = ((x + CO) / CS) | 0, cz = ((z + CO) / CS) | 0; let y = y0; if (cx < 0 || cz < 0 || cx >= G || cz >= G) return y;
 for (const c of ST.cells[cz * G + cx] ?? []) {
  const s = ST.str[c >> 11], i = c & 2047; if (c >> 11 === k || !s.slump || i >= s.n - 1) continue;
  const dx = s.x[i + 1] - s.x[i], dz = s.z[i + 1] - s.z[i], u = ((x - s.x[i]) * dx + (z - s.z[i]) * dz) / (dx * dx + dz * dz), t = cl(u, 0, 1);
  if ((i === 0 && u < 0) || (i === s.n - 2 && u > 1)) continue; /* past its end there is no other river */
  const d = Math.hypot(x - s.x[i] - dx * t, z - s.z[i] - dz * t), e = d - lerp(s.w[i], s.w[i + 1], t) / 2, pl = lerp(s.bed[i], s.bed[i + 1], t) + (e <= 0 ? -.15 : .55 * e + .4 * Math.max(0, e - 8) - .15 * (1 - Math.min(1, e)));
  if (pl < y0) y = Math.min(y, y0 + (pl - y0) * (1 - sstep(6.5 + s.ex, 10.5 + s.ex, d))); /* none past its own ribbon: there the ground is the hillside again */
 }
 return y;
}

export const GT = {
 snk: null, ms: 0, lens: () => ST?.str.map(s => s.n),
 /* how far (m) the ground under (x, z) is sunk where a fine ribbon lies over it: the window ground's own rule (vertices within 5.8 m of a macro river, 3.2 m of a stream sink 3 m); the apron beyond the window takes it too (apron.js) */
 sink: (x, z) => (ST && near(x, z) && Q.d < (T0?.macro && ST.str[Q.k].river ? 5.8 : 3.2) + Q.ex ? 3 : 0),
 /* the apron's own sink: the ribbon's whole footprint (its rim at 8.6 m + ex), not only the 3 m grid's 5.8 m: the drawn ribbon there is not the window's Ht, so the apron stays under it */
 sinkApron: (x, z) => (ST && near(x, z) && Q.d < 6.4 + Q.ex + 1.7 * sstep(450, 460, Math.max(Math.abs(x), Math.abs(z))) ? 4.6 * (1 - sstep(5.8 + Q.ex, 6.4 + Q.ex + 1.7 * sstep(450, 460, Math.max(Math.abs(x), Math.abs(z))), Q.d)) * (1 - sstep(478, 488, Math.max(Math.abs(x), Math.abs(z)))) : 0), /* full under the water and the walls, none at the rim (so the drawn apron meets the rim), none at the river's far end */
 rivers: () => ST?.str.filter(q => q.river) ?? [], /* every river of the window: x, z, w, bed arrays (tools/graph/macro-window-edge-check.mjs) */
 // the river's centre line every 4 m: [x, z, normal x, normal z, half width]
 rpts() { return rptsOf(ST); },
 // distance (m) from a point to the river's water edge (negative on the water), 99 beyond ~16 m
 wd(x, z) { const cx = (x + CO) / CS | 0, cz = (z + CO) / CS | 0; if (!ST || cx < 0 || cz < 0 || cx >= G || cz >= G) return 99; let bd = 99;
  for (const c of ST.cells[cz * G + cx] ?? []) { const s = ST.str[c >> 11], i = c & 2047; if (!s.river || i >= s.n - 1) continue; const ax = s.x[i], az = s.z[i], dx = s.x[i + 1] - ax, dz = s.z[i + 1] - az, t = cl(((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz), 0, 1); bd = Math.min(bd, Math.hypot(x - ax - dx * t, z - az - dz * t) - lerp(s.w[i], s.w[i + 1], t) / 2); }
  return bd; },
 // erosion offset (m) at a point, faded out toward the lake so it never raises ground into it
 dh(x, z) { return dhAt(EC.f, T0, x, z); },
 // stream bed carved into the height: a smooth bowl (width a, 0.4-1 m deep) below the centre-line level
 cut(x, z, h) { return CUT(x, z, h); }, /* lib/erode.js makeCut, built by prep over the streams below */
 // height as rendered inside the fine stream ribbon (else null: the caller falls back to the 3 m grid)
 ht(x, z, Hg) {
  if (ST?.on && ST.tri && Math.abs(x) < 450 && Math.abs(z) < 450) { /* the walking and placing height is the drawn top surface: the bank ribbon or the drawn grid (its sunk vertices included), whichever is higher */ let y = -1e9; for (const q of ST.tri.get(Math.floor(x / 2) * 4096 + Math.floor(z / 2)) ?? []) { const d = (q[5] - q[8]) * (q[0] - q[6]) + (q[6] - q[3]) * (q[2] - q[8]); if (!d) continue; const l1 = ((q[5] - q[8]) * (x - q[6]) + (q[6] - q[3]) * (z - q[8])) / d, l2 = ((q[8] - q[2]) * (x - q[6]) + (q[0] - q[6]) * (z - q[8])) / d, l3 = 1 - l1 - l2; if (l1 >= -1e-9 && l2 >= -1e-9 && l3 >= -1e-9) y = Math.max(y, l1 * q[1] + l2 * q[4] + l3 * q[7]); } return y > -1e8 ? Math.max(y, ST.drawn(x, z)) : ST.drawn(x, z); }
  if (!ST?.on || !near(x, z)) return null; const g = Hg(x, z), tg = ST.str[Q.k].slump ? Math.min(g, Q.sl) : HFN(x, z); /* a macro river's ribbon follows the drawn 3 m grid, never above the slump plane (hr() in build): that is what is drawn there, not the analytic H (it differs from the grid by up to 0.8 m on a bend) */ return g + (tg - g) * (1 - sstep(4 + Q.ex, 8.6 + Q.ex, Q.d)); },
 prep(T, noise, H) {
  T = { ...T, mkNoise: createNoise2D }; /* the shared code of lib/erode.js makes its noise with the simplex-noise package here (70.0), the graph with its own 70.148 */
  const t0 = performance.now(); T0 = T; ST = null; CUT = (x, z, h) => h; /* no cut while the courses are traced over H */ HFN = H; this.snk = null; EC.f = erodeGrid(T, noise); this.ms = performance.now() - t0;
  const S0 = buildStreams(T, H); /* world.on: only the macro river (3b) and its other runs, no auto-streams (riverT inside) */
  if (S0?.str.length) ST = { ...S0, on: false };
  CUT = makeCut(ST); /* also sets MF.bank */
 },
 /* the banks of a macro river, faired along the water: the window's relief (spurs and rills of up to 2 m, 5 to 10 m apart) ran straight into the bank, and a 3 m grid turns that into a row of teeth along the ribbon's rim.
    b0 = the 301 x 301 grid as it comes from the graph (x, y, z per vertex), changed in place: a vertex near the water takes the height its neighbours within some FAIR m have at the same distance from the water
    (a weighted line fit over that distance, so the bank's cross profile stays and only its change along the river is smoothed). Full up to R0 m from the water, none at R1 m, none on the window's border (the fade starts at 444 m). After prep; graph/sinks/terrain.js calls it on every new grid. */
 fairBanks(b0, FAIR = 14, BL = 2.5, R0 = 21, R1 = 32) {
  const RV = ST?.str.filter(s => s.slump) ?? [], N = 301, V = N * N;
  this.fd = null; /* what it added per vertex (m), for the app's H (terrainField.js) */
  if (!RV.length) return b0;
  const B0 = Float32Array.from({ length: V }, (_, v) => b0[v * 3 + 1]);
  const D = new Float32Array(V).fill(1e3), Y = new Float32Array(V), WT = new Float32Array(V), n = Math.ceil(FAIR * 2.2 / 3);
  for (let v = 0; v < V; v++) Y[v] = b0[v * 3 + 1];
  for (const s of RV) for (let i = 0; i < s.n; i++) {
   const hw = s.ex + 1.5 /* one half-width per river (its widest): the edge's own raggedness must not reach the rim, which runs at one distance from the centre line */, R = hw + R1 + 6, i0 = Math.max(0, Math.ceil((s.x[i] - R + 450) / 3)), i1 = Math.min(N - 1, Math.floor((s.x[i] + R + 450) / 3)), j0 = Math.max(0, Math.ceil((s.z[i] - R + 450) / 3)), j1 = Math.min(N - 1, Math.floor((s.z[i] + R + 450) / 3));
   for (let j = j0; j <= j1; j++) for (let q = i0; q <= i1; q++) { const d = Math.hypot(q * 3 - 450 - s.x[i], j * 3 - 450 - s.z[i]) - hw, v = j * N + q; if (d < D[v]) D[v] = d; }
  }
  const KX = Float32Array.from({ length: n + 1 }, (_, k) => Math.exp(-.5 * (k * 3 / FAIR) ** 2));
  for (let j = 1; j < N - 1; j++) for (let i = 1; i < N - 1; i++) {
   const v = j * N + i, W = sstep(1, 5, D[v]) * (1 - sstep(R0, R1, D[v])) * (1 - sstep(444, 450, Math.max(Math.abs(i * 3 - 450), Math.abs(j * 3 - 450))));
   if (!W) continue;
   let w0 = 0, w1 = 0, w2 = 0, h0 = 0, h1 = 0;
   for (let b = Math.max(-n, -j); b <= Math.min(n, N - 1 - j); b++) for (let a = Math.max(-n, -i); a <= Math.min(n, N - 1 - i); a++) {
    const q = v + b * N + a, e = D[q] - D[v]; if (Math.abs(e) > 5) continue;
    const w = KX[Math.abs(a)] * KX[Math.abs(b)] * Math.exp(-.5 * (e / 1.7) ** 2);
    w0 += w; w1 += w * e; w2 += w * e * e; h0 += w * Y[q]; h1 += w * e * Y[q];
   }
   const dt = w0 * w2 - w1 * w1, h = dt > 1e-3 * w0 * w0 ? (w2 * h0 - w1 * h1) / dt : h0 / w0;
   b0[v * 3 + 1] = Y[v] + (h - Y[v]) * W; WT[v] = W;
  }
  /* the inside of a bend and a neck between two reaches keep a crease (the distance has a ridge there): a plain blur of BL m, same fade */
  const nb = Math.ceil(BL * 2.2 / 3), KB = Float32Array.from({ length: nb + 1 }, (_, k) => Math.exp(-.5 * (k * 3 / BL) ** 2));
  for (let v = 0; v < V; v++) Y[v] = b0[v * 3 + 1];
  for (let j = nb; j < N - nb; j++) for (let i = nb; i < N - nb; i++) {
   const v = j * N + i; if (!WT[v]) continue;
   let w0 = 0, h0 = 0; for (let b = -nb; b <= nb; b++) for (let a = -nb; a <= nb; a++) { const w = KB[Math.abs(a)] * KB[Math.abs(b)]; w0 += w; h0 += w * Y[v + b * N + a]; }
   b0[v * 3 + 1] = Y[v] + (h0 / w0 - Y[v]) * WT[v];
  }
  this.fd = B0.map((h, v) => b0[v * 3 + 1] - h);
  return b0;
 },
 // fine meshes: snow bank ribbon (undercut cornice along both edges, the bed, blend back into the 3 m grid) and the ice strip. ctx: { THREE, group, Hg, tCol, snow (the lake-skirt snow material), carve }
 build(c) { 
  if (!ST) return; const { THREE: TH, group, Hg: Hw, tCol, snow } = c, Hg = (x, z) => (Math.max(Math.abs(x), Math.abs(z)) > 450 && MF.M ? ribbonGround(Hw, MF.M, x, z, true) : Hw(x, z)) /* the rim row's ground: past the dents of the sunk vertices it is the plain grid inside and the apron's drawn surface outside */, HgN = (x, z) => (Math.max(Math.abs(x), Math.abs(z)) > 450 && MF.M ? ribbonGround(Hw, MF.M, x, z, true) : Hw(x, z)) /* without the sink: the ground the banks rise to */, H = HFN, n2 = createNoise2D(mul(T0.seed * 5 + 3)), b0 = c.base; this.snk = []; const sk = new Set(), drawnIn = (x, z) => { const gx = (x + 450) / 3, gz = (z + 450) / 3, ix = Math.max(0, Math.min(299, Math.floor(gx))), iz = Math.max(0, Math.min(299, Math.floor(gz))), fx = gx - ix, fz = gz - iz, h = (i, k) => b0[(k * 301 + i) * 3 + 1] - (sk.has(k * 301 + i) ? 3 : 0); return fx + fz <= 1 ? h(ix, iz) + (h(ix + 1, iz) - h(ix, iz)) * fx + (h(ix, iz + 1) - h(ix, iz)) * fz : h(ix + 1, iz + 1) + (h(ix, iz + 1) - h(ix + 1, iz + 1)) * (1 - fx) + (h(ix + 1, iz) - h(ix + 1, iz + 1)) * (1 - fz); }; /* the 3 m grid as rendered: the vertices under the ribbon are sunk 3 m, so the triangles beside the ribbon dip */
  for (let i = 0; i < b0.length / 3; i++) { near(b0[i * 3], b0[i * 3 + 2]) && Q.d < (T0?.macro && ST.str[Q.k >> 11].river ? 5.8 : 3.2) + Q.ex && sk.add(i); } this.snk = [...sk]; c.carve(); // vertices within 5.8 m (the slumped wall is up to 3.7 m wide) sink 3 m under the ribbon
  ST.tri = new Map(); ST.drawn = drawnIn; /* the bank ribbons' triangles by 2 m cell: ht() reads the drawn surface itself */
  ST.str.forEach(s => {
   const SM = 12, wide = !!(T0?.macro && s.river), Hs = wide ? HgN : H, /* a macro river: the ground as drawn (the 3 m grid under the window blend, with the cut) - the plain H is not what stands there */ L = s.n, FAR = [1.3, 2.4, 4.2, 5.6, 8, 10.2, 12.5].map(o => o + s.ex) /* the rim lies past the 3 m grid's dents beside the ribbon (the sunk vertices reach 5.8 m, their triangles 4.3 m further): 10.4 m, where the ground is the plain grid again */, M = 1 + 2 * (8 + FAR.length), P = new Float32Array(L * M * 3), C = new Float32Array(L * M * 3), U = new Float32Array(L * M * 2), I = new Uint32Array((L - 1) * (M - 1) * 6);
   const LP = new Float32Array(L * 6); /* per station and side: snow lip thickness, overhang, sag (applied after the column smoothing) */
   for (let i = 0; i < L; i++) {
    const nx = -s.tz[i], nz = s.tx[i], a = s.w[i] / 2, bed = s.bed[i], at = (o, sg) => [s.x[i] + nx * o * sg, s.z[i] + nz * o * sg];
    /* on the outside of a sharp bend that average pulls the rim in over the grid's sunk vertices (it hung up to 40 cm in the air): the last two rows keep R m (+ ex) from the course */
    const clear = (i, R, p) => { if (!R) return p; let b = 1e9, k = i; for (let q = Math.max(0, i - 16); q <= Math.min(L - 1, i + 16); q++) { const d = Math.hypot(p[0] - s.x[q], p[1] - s.z[q]); if (d < b) b = d, k = q; } const f = (R + s.ex) / (b || 1); return f > 1 ? [s.x[k] + (p[0] - s.x[k]) * f, s.z[k] + (p[1] - s.z[k]) * f] : p; };
    const side = sg => {
     /* ragged bank: the edge wanders in and out, mostly inward so the snow lip overhangs the water. cb breaks the cornice in places: the snow has fallen away and dark soil shows */
     const bn = n2(i / 9, sg * 7.3 + 2) * .5 + n2(i / 2.7, sg * 3.1 + 4) * .2,
      ab = a + (bn - .35) * .4,
      cb = sstep(.55, .78, n2(i / 6 + 40, sg * 2.9 + 13)),
      lip = (.12 + .22 * (.5 + .5 * n2(i / 6, sg * 5.1 + 8))) * (1 - .8 * cb),
      sl = .3 + .2 * (.5 + .5 * n2(i / 8, sg * 4.4 + 1)),
      [tx, tz] = at(a + (wide ? 3 : 2.6), sg),
      top = Math.max(Hs(tx, tz), bed + .3) + .1 * n2(i / 5, sg * 2.3 + 6),
      hg = top - bed,
      /* slumped bank: snow does not stand steeper than about 50 degrees, so the wall runs out at 30-40 degrees (run = height x 1.2-1.9), the lip is rounded and broken (cb), not an overhang */
      run = wide ? Math.max(sl + .4, hg * (1.5 + .35 * n2(i / 14, sg * 1.7 + 9))) * (1 - .12 * cb) : 0, /* only a river in a macro world (T0.macro, passed in by riverT) gets the slumped bank; scenes and streams keep the undercut cornice */
      wob = (f, k) => .16 * n2(i / 1.8 + k * 5, f * 4 + sg * 3 + k),
      ledge = (f, k) => .07 * hg * n2(i / 2.4 + k * 9, f * 3 + sg),
      [cx, cz] = at(ab + run + .55 + cb * .3, sg),
      crest = .5 * (top + Hs(cx, cz)) + .05 + .05 * n2(i / 4, sg * 1.9 + 3) - cb * .1,
      /* a wall row follows the ground H the trees and the walker stand on (cut() gives the same 35 degree slump) to within 3 cm below it: a row is lifted to H - 3 cm, never lowered */
      hr = (o, y, tt, sc) => { const g = Hs(...at(o, sg)); return [o, Math.min(Math.max(y, (pl => pl + Math.max(0, g - pl) /* the drawn grid is the chord of the 3 m cells: over the slump's rounded shoulder it lies up to 0.3 m above the plane, and a ribbon on the plane lay under it (the grey teeth along the bank); from 2-5 m off the water edge the ribbon follows the drawn ground */ * sstep(1, 2.5, o - a))(bed + .55 * Math.max(0, o - a) + .4 * Math.max(0, o - a - 8)) - .03), g + .08), tt, sc]; }, /* within [the ground (never above the 35 degree slump) - 3 cm, the ground + 8 cm]: a row above the ground made a step down to the next ground row */ /* the ground, but never above the cut's own 35 degree slump from the water edge (the 3 m grid smears a 2 m step into a wall at the first row) */
      /* snow lip with real thickness (wide banks): the tip row splits in three (dark recess under the slab, the slab front, the roll), all at one place here so the column smoothing leaves them alone; the thickness, overhang and sag are put on after the smoothing */
      tipR = hr(ab + run * .95 - lip * .3, top - .12 - cb * .22, 2, 0),
      gp = sstep(.5, .92, n2(i / 5 + 120, sg * 2.2 + 17)),
      br = Math.max(cb, gp),
      brs = [1, 2, 3, 2, 1].reduce((u, w, k) => u + w * Math.max(sstep(.55, .78, n2((i + k - 2) / 6 + 40, sg * 2.9 + 13)), sstep(.5, .92, n2((i + k - 2) / 5 + 120, sg * 2.2 + 17))), 0) / 9, /* the broken stretches fade in over a few stations */
      th = (.2 + .28 * (.5 + .5 * n2(i / 5.2 + 130, sg * 3.3 + 21))) * (1 - .85 * brs),
      ov = (.12 + .22 * (.5 + .5 * n2(i / 5.5 + 140, sg * 4.1 + 23))) * (1 - brs),
      sag = .14 * sstep(-.2, .6, n2(i / 7 + 150, sg * 1.9 + 29)) * (1 - brs) + .05 * (.5 + .5 * n2(i / 1.7 + 160, sg * 5.3)),
      rows = [
       ...(wide ? [
[a * .5, bed + .02, 1, 0],
       [ab + .1, Math.max(bed + .04, Math.min(drawnIn(...at(ab + .1, sg)) + .02, bed + .04 + .3)), 1, 0], /* the wall's foot never lies under the drawn grid: the 3 m sink is a fixed 3 m, a bed deeper than that (3.13 m at (37, 450)) let the sunk grid show through the foot */
       hr(ab + run * .46 + wob(.4, 2), bed + .5 * hg + ledge(.5, 2), 1, .25),
       hr(ab + run * .76 + wob(.7, 3), bed + .78 * hg + ledge(.8, 3), 1, .5),
       tipR,
       [tipR[0], tipR[1], br > .5 ? 1 : 0, br > .5 ? .1 : 1],
       hr(ab + run + .12 + cb * .3 + .1 * n2(i / 2.2 + 55, sg * 1.7), top + .04 - cb * .1 + .09 * n2(i / 3.1 + 61, sg * 2.1) + .04 * n2(i / .9, sg + 9), 0, 1),
       hr(ab + run + .55 + cb * .3 + .18 * n2(i / 3.4 + 77, sg * 2.6), crest + .1 * n2(i / 4.3 + 83, sg * 1.3) + .05 * n2(i / 1.3 + 3, sg * 4.1), 0, 1),
       ] : [
[a * .5, bed + .02, 1, 0],
       [ab + .1, bed + .04, 1, 0],
       [ab + .1 + (sl - .1) * .5 + wob(.2, 1), bed + .22 * hg + ledge(.2, 1), 1, .05],
       [ab + sl + wob(.4, 2), bed + .5 * hg + ledge(.5, 2), 1, .25],
       [ab + sl * .5 - lip * .4 + wob(.7, 3), bed + .76 * hg + ledge(.8, 3), 1, .5],
       [ab - lip, top - .1 - cb * .22, 1, .85 * (1 - cb) + .1],
       [ab + .12 + cb * .3 + .1 * n2(i / 2.2 + 55, sg * 1.7), top + .04 - cb * .1 + .09 * n2(i / 3.1 + 61, sg * 2.1) + .04 * n2(i / .9, sg + 9), 0, 1],
       [ab + .55 + cb * .3 + .18 * n2(i / 3.4 + 77, sg * 2.6), crest + .1 * n2(i / 4.3 + 83, sg * 1.3) + .05 * n2(i / 1.3 + 3, sg * 4.1), 0, 1]
       ])]; /* bed, toe, three undercut wall rows, cornice tip (overhangs the water edge), roll, crest. The 4th value is the snow cover on the wall */
     FAR.forEach((o, fi) => {
      const o2 = Math.max(o, ab + run + .85 + fi * .3),
       /* inside a hairpin the rim path (one offset along every station's normal) folds into cusps that reach the bank of the river's other leg (0.6 m teeth): the outer rows' places are averaged along the stations, the rim's over 2 SM + 1 of them */
       [x, z] = clear(i, wide ? [0, 9, 10.4][Math.max(0, fi + 3 - FAR.length)] : 0, (n => { let u = 0, v = 0, c = 0; for (let k = Math.max(0, i - n); k <= Math.min(L - 1, i + n); k++) { u += s.x[k] - s.tz[k] * o2 * sg; v += s.z[k] + s.tx[k] * o2 * sg; c++; } return [u / c, v / c]; })(wide ? Math.round(SM * Math.max(0, fi - 2) / (FAR.length - 3)) : 0)),
       g = Hg(x, z),
       f = Hs(x, z),
       fl = 1 - sstep(4 + s.ex, 8.6 + s.ex, o2);
      rows.push([o2, fi >= FAR.length - 2 ? g - (fi === FAR.length - 1 ? .15 : .04) : g + (f - g) * fl + .01 - .03 * (1 - fl), 0, 0, [x, z]]); /* the last two rows run from just under the drawn ground to 15 cm under it: the ribbon crosses the ground at a shallow angle instead of ending above it (no step, no slit) */ /* the outer rim ends 2 cm under the ground (the bank check wants it within 3 cm): overlap, not a lip or a slit */
     });
     if (wide) LP.set([th, ov, sag], (i * 2 + (sg < 0 ? 0 : 1)) * 3);
     return rows;
    };
    const R = side(-1).reverse().map(([o, y, t, sc, xz]) => [-o, y, t, sc, xz]).concat([[0, bed, 1, 0]], side(1));
    /* soil shows only in patches (about a third of the bank): the outer side of a bend (undercut), tall banks, and a slow noise; elsewhere the snow runs down to the ice */
    const i3 = Math.min(L - 1, i + 3), i0 = Math.max(0, i - 3), kb = (s.tx[i3] - s.tx[i0]) * nx + (s.tz[i3] - s.tz[i0]) * nz,
     sF = [-1, 1].map(sg => .5 + .5 * n2(i / 21 + 200, sg * 3.7 + 31) + .28 * sstep(.005, .05, -sg * kb) + .14 * sstep(1.6, 3, R[sg < 0 ? 0 : R.length - 1][1] - bed) - .45); /* soil only on the tall or undercut banks: snow banks are soft and run down to the water */
    R.forEach(([o, y, t, sc, xz], j) => {
     const [x, z] = xz ?? at(o, 1),
      q = (i * M + j) * 3,
      hh = y - bed,
      kk = sstep(.08, .3, hh);
     let col0 = tCol(x, z, y), pv = 1;
     if (t) {
      /* bank face: dark soil in strata with rusty root seams, snow draped in patches that thickens toward the cornice */
      const st = n2(i / 11 + 70, hh * 7 + o * .3),
       pt = .6 * n2(i / 4 + 20, hh * 2.5 + o) + .4 * n2(i / 1.9 + 33, hh * 4 + o * 1.5),
       rt = sstep(.55, .9, n2(i / 2 + 90, hh * 3 + o)) * .8,
       sf = sstep(.1, .9, pt + (sc - .5) * 1.5) * kk * .8,
       PP = pv = t === 2 ? 1 : sstep(.5, .58, sF[o < 0 ? 0 : 1] + .14 * n2(i / 1.6 + 210, hh * 3.5 + o * .7)), /* 1 in a soil patch */
       stn = sstep(.72, .86, n2(i / .8 + 230, hh * 5 + o * 2.3)), dust = sstep(.55, .85, n2(i / .9 + 240, hh * 6 + o)) * .75,
       sn0 = col0.map((v, d) => v * [.96, .98, 1][d]); /* the snow on the wall is the ground's own snow colour, not a grey */
      col0 = [.1, .085, .07].map((v, d) => {
       const sv = ((v + kk * [.13, .08, .06][d] * (.7 + .5 * st)) * (1 - .5 * rt)) * (1 - stn * .5) + stn * [.3, .29, .27][d] * .5;
       if (t === 2) return sv * .45;
       const so = sv + (sn0[d] - sv) * Math.max(sf, dust);
       return sn0[d] * (1 - PP) * .97 + so * PP;
      });
     }
     const wet = t ? (1 - sstep(.12, .42, Math.abs(hh - .75))) * (.55 + .45 * n2(i / 3, o * .5 + 3)) * .8 * pv : 0,
      col = col0.map(v => v + (.04 - v) * wet);
     P.set([x, y, z], q);
     C.set(col, q);
     U.set([.5 + x / 900, .5 - z / 900], (i * M + j) * 2);
    });
   }
   /* lumps, not teeth: the rows are built station by station from noise and the ground under them, which at 1 m spacing turns the bank edge into a row of 0.5-1.5 m teeth (bends of 50-60 degrees between neighbours). Every column but the bed, the centre and the outer ground rows is smoothed along the stations (offset across the stream and height, 7 stations: features under about 4 m go, the bends and the slow width stay); the lip rows are only smoothed where the macro world's slumped bank is built (wide) */
   if (wide) {
    const KW = [1, 2, 3, 4, 3, 2, 1], KS = 16, JS = [], C0 = 8 + FAR.length; for (let j = 0; j < M; j++) if (j >= 2 && j <= 2 * (8 + FAR.length) - 2 && j !== C0) JS.push(j);
    const off = new Float32Array(L), hy = new Float32Array(L);
    for (const j of JS) {
     if (Math.abs(j - C0) > 8) continue; /* the 8 rows each side of the centre: bed to crest; the FAR rows keep following the ground */
     for (let i = 0; i < L; i++) { const q = (i * M + j) * 3; off[i] = (P[q] - s.x[i]) * -s.tz[i] + (P[q + 2] - s.z[i]) * s.tx[i]; hy[i] = P[q + 1]; }
     for (let i = 0; i < L; i++) { let so = 0, sh = 0, sw = 0; for (let k = -3; k <= 3; k++) { const ii = i + k; if (ii < 0 || ii >= L) continue; const w = KW[k + 3]; so += w * off[ii]; sh += w * hy[ii]; sw += w; } const q = (i * M + j) * 3, o = so / sw; P[q] = s.x[i] - s.tz[i] * o; P[q + 2] = s.z[i] + s.tx[i] * o; P[q + 1] = sh / sw; }
    }
   }
   if (wide) {
    /* the lip: dark recess under the slab, the slab front overhangs the soil, the roll sags */
    const C0 = 8 + FAR.length, ob = (q, i, sn) => ((P[q] - s.x[i]) * -s.tz[i] + (P[q + 2] - s.z[i]) * s.tx[i]) * sn, put = (q, i, sn, o, y) => { P[q] = s.x[i] - s.tz[i] * o * sn; P[q + 2] = s.z[i] + s.tx[i] * o * sn; P[q + 1] = y; };
    for (let i = 0; i < L; i++) for (let sd = 0; sd < 2; sd++) {
     const sn = sd ? 1 : -1, [th, ov, sag] = [LP[(i * 2 + sd) * 3], LP[(i * 2 + sd) * 3 + 1], LP[(i * 2 + sd) * 3 + 2]], qR = (i * M + C0 + sn * 5) * 3, qE = qR + sn * 3 * M * 0 + sn * 3, qL = qR + sn * 6, oR = ob(qR, i, sn), yR = P[qR + 1], oL = ob(qL, i, sn), yL = P[qL + 1];
     put(qR, i, sn, oR + th * .4, yR - th);
     put(qE, i, sn, oR - ov, yR - th * .4 - sag);
     put(qL, i, sn, oL, yL);
    }
   }
   if (wide) for (let i = 0; i < L; i++) { /* the hand-over to the painted river: the banks' last 10 m sink to just under the ground (the macro chunk), so the wall, lip and bed fade out instead of ending in a cut */ const fe = sstep(478, 488, Math.max(Math.abs(s.x[i]), Math.abs(s.z[i]))); if (fe > 0) for (let j = 0; j < M; j++) { const q = (i * M + j) * 3, off = Math.abs((P[q] - s.x[i]) * -s.tz[i] + (P[q + 2] - s.z[i]) * s.tx[i]); if (off < s.w[i] / 2 + .3) { P[q + 1] -= .35 * fe; continue; } /* the bed dives with the water (.35 m, the ice mesh below) and stays under it */ /* the channel columns stay down: the bed rising to the ground put a strip of snow over the water before the painted river begins (K export: ribbon over water at 467-476 m) */ const gy = Hg(P[q], P[q + 2]) - .02; P[q + 1] += (gy - P[q + 1]) * fe; } }
   if (wide && ST.str.length > 1) { const k = ST.str.indexOf(s); for (let q = 0; q < P.length; q += 3) P[q + 1] = otherBank(k, P[q], P[q + 2], P[q + 1]); } /* where two rivers meet, neither one's bank stands in the other's water or over its bank */
   if (wide) for (let i = 0; i < L; i++) {
    /* a river that runs along the border: the row nearest to it (within half a row) moves onto it, or the ribbon cuts the corner of the ground's bend there (a step of up to 12 cm) */
    if (Math.abs(Math.abs(s.x[i]) > Math.abs(s.z[i]) ? s.tz[i] : s.tx[i]) > .85) for (const sg of [-1, 1]) for (let k = 9; k < 7 + FAR.length; k++) {
     const j0 = 8 + FAR.length + sg * k, q0 = (i * M + j0) * 3, q1 = q0 + sg * 3, e0 = Math.max(Math.abs(P[q0]), Math.abs(P[q0 + 2])) - 450, e1 = Math.max(Math.abs(P[q1]), Math.abs(P[q1 + 2])) - 450;
     if (e0 * e1 >= 0) continue; const t = e0 / (e0 - e1), q = t < .5 ? q0 : q1, x = P[q0] + (P[q1] - P[q0]) * t, z = P[q0 + 2] + (P[q1 + 2] - P[q0 + 2]) * t; P[q] = x; P[q + 2] = z; P[q + 1] = HgN(cl(x, -450, 450), cl(z, -450, 450)) + .01; break;
    }
    /* past the sunk vertices the bank lies on the drawn 3 m grid, not up to 60 cm under it (the crest of a high wall stands further out than they reach) */
    for (let j = 2; j < M - 2; j++) { const q = (i * M + j) * 3, x = P[q], z = P[q + 2], ch = Math.max(Math.abs(x), Math.abs(z)), of = Math.hypot(x - s.x[i], z - s.z[i]); if (ch > 470 || of < (ch > 450 ? 6.4 + 1.7 * sstep(450, 460, ch) : 4) + s.ex) continue; const y = (ch > 450 ? HgN(x, z) /* the strip past the border, where it is not sunk (sinkApron) */ : drawnIn(x, z)) + .01; if (P[q + 1] < y && y - P[q + 1] < 1.5) P[q + 1] = y; }
   }
   /* and halfway to the next row, the next station and across the quad, where steep ground bends between them */
   if (wide) for (const [di, dj] of [[0, 1], [1, 0], [1, 1], [1, -1]]) for (let i = 0; i < L - di; i++) for (let j = 1; j < M - 1; j++) {
    if (Math.abs(j - 8 - FAR.length) < 9 || j + dj > M - 2 || j + dj < 1) continue; const eq = j < 2 || j > M - 3, er = j + dj < 2 || j + dj > M - 3; if (eq && er) continue; /* the last rows stay just under the grid: there only the inner end rises */ const q = (i * M + j) * 3, r = q + (di * M + dj) * 3, x = (P[q] + P[r]) / 2, z = (P[q + 2] + P[r + 2]) / 2, ch = Math.max(Math.abs(x), Math.abs(z));
    if (ch > (eq || er ? 446 : 460) || Math.hypot(x - s.x[i], z - s.z[i]) < 5.8 + s.ex) continue; const d = (ch > 450 ? HgN(x, z) : drawnIn(x, z)) - (P[q + 1] + P[r + 1]) / 2; if (d > (eq || er ? .04 : .02) && d < 1.5) { if (!eq) P[q + 1] += er ? 2 * d : d; if (!er) P[r + 1] += eq ? 2 * d : d; }
   }
   for (let i = 0, n = 0; i < L - 1; i++) for (let j = 0; j < M - 1; j++) { const A = i * M + j, B = (i + 1) * M + j; let o = 0;
    if (wide && Math.abs(j + .5 - 8 - FAR.length) > 8) { /* the bank's quads fold along the diagonal that lies nearer to the drawn ground: on a ridge or a gully across the bank the fixed one cut up to 1 m under the strip beside it */
     const e = (a, b) => { const x = (P[a * 3] + P[b * 3]) / 2, z = (P[a * 3 + 2] + P[b * 3 + 2]) / 2; return Math.abs((P[a * 3 + 1] + P[b * 3 + 1]) / 2 - (Math.max(Math.abs(x), Math.abs(z)) > 450 ? HgN(x, z) : Math.max(drawnIn(x, z), HgN(x, z)))); };
     o = e(A, B + 1) < e(A + 1, B) - .05;
    }
    I.set(o ? [A, A + 1, B + 1, A, B + 1, B] : [A, A + 1, B, B, A + 1, B + 1], n); n += 6; }
   const g = new TH.BufferGeometry(); g.setAttribute('position', new TH.BufferAttribute(P, 3)); g.setAttribute('color', new TH.BufferAttribute(C, 3)); g.setAttribute('uv', new TH.BufferAttribute(U, 2)); g.setIndex(new TH.BufferAttribute(I, 1)); g.computeVertexNormals();
   { /* the last 3 m before the crossing take the ground's own shading normal (from the drawn ground), so the ribbon's rim has no lighter or darker line against the ground beside it: the outermost column fully, the next one half */
    const Nn = g.attributes.normal.array;
    for (let i = 0; i < L; i++) for (const [j, w] of [[0, 1], [1, .55], [M - 1, 1], [M - 2, .55]]) {
     const q = (i * M + j) * 3, x = P[q], z = P[q + 2], hx = (Hg(x + 1.5, z) - Hg(x - 1.5, z)) / 3, hz = (Hg(x, z + 1.5) - Hg(x, z - 1.5)) / 3, l = Math.hypot(hx, 1, hz);
     const a0 = Nn[q] * (1 - w) - hx / l * w, a1 = Nn[q + 1] * (1 - w) + 1 / l * w, a2 = Nn[q + 2] * (1 - w) - hz / l * w, ln = Math.hypot(a0, a1, a2) || 1;
     Nn[q] = a0 / ln; Nn[q + 1] = a1 / ln; Nn[q + 2] = a2 / ln;
    }
   }
   if (wide) { /* the lip's rolled edge folds back over itself by up to 0.3 m (the slab overhang), which put a 40-58 degree crease between neighbouring columns in the normals: the thin wavy line along every bank. The geometry stays; the normals of the lip columns (3 each side of the roll) are smoothed across the columns, eight passes (mean angle 51 to 6 degrees) */
    const Nn = g.attributes.normal.array, C0 = 8 + FAR.length;
    for (let pass = 0; pass < (globalThis.LIPPASS ?? 8); pass++) for (let i = 0; i < L; i++) for (const sn of [-1, 1]) { const js = [3, 4, 5, 6, 7, 8].map(k => C0 + sn * k), old = js.concat([C0 + sn * 2, C0 + sn * 9]).map(j => Nn.slice((i * M + j) * 3, (i * M + j) * 3 + 3)), at = j => old[js.indexOf(j) >= 0 ? js.indexOf(j) : j === C0 + sn * 2 ? 6 : 7];
     for (const j of js) { const a = at(j - sn), b = at(j), d = at(j + sn), v = [0, 1, 2].map(k => .25 * a[k] + .5 * b[k] + .25 * d[k]), l = Math.hypot(...v) || 1, q = (i * M + j) * 3; Nn[q] = v[0] / l; Nn[q + 1] = v[1] / l; Nn[q + 2] = v[2] / l; } }
   }
   const m = new TH.Mesh(g, wide && c.bank ? c.bank : snow); if (wide && c.bank) m.userData.ptMat = snow; /* the path tracer takes no node material */ m.castShadow = m.receiveShadow = true; group.add(m);
   for (let k = 0; k < I.length; k += 3) { const a = I[k] * 3, b = I[k + 1] * 3, d = I[k + 2] * 3, q = [P[a], P[a + 1], P[a + 2], P[b], P[b + 1], P[b + 2], P[d], P[d + 1], P[d + 2]]; for (let u = Math.floor(Math.min(q[0], q[3], q[6]) / 2); u <= Math.floor(Math.max(q[0], q[3], q[6]) / 2); u++) for (let v = Math.floor(Math.min(q[2], q[5], q[8]) / 2); v <= Math.floor(Math.max(q[2], q[5], q[8]) / 2); v++) { const key = u * 4096 + v; (ST.tri.get(key) ?? ST.tri.set(key, []).get(key)).push(q); } }
   // ice strip, .09 m over the bed, the full channel width
   const wa = s.w.reduce((u, v) => u + v, 0) / L / 2, ae = wa + (s.open ? .35 : .05), rocks = s.river ? rvRocks(s, mul(T0.seed * 131 + 7)) : [], TX = s.open ? rvTex(TH, n2, L, ae, rocks) : iceTex(TH, n2, L, ae), [tx, rx, nx] = TX, K = 9, IP = new Float32Array(L * K * 3), IU = new Float32Array(L * K * 2), IC = new Float32Array(L * K * 3), II = new Uint32Array((L - 1) * (K - 1) * 6);
   for (let i = 0; i < L; i++) { const e = s.w[i] / 2 + (s.open ? .35 : .05); for (let j = 0; j < K; j++) { const u = j / (K - 1), o = (u * 2 - 1) * e; IP.set([s.x[i] - s.tz[i] * o, s.bed[i] + (s.open ? .75 : .09) - .35 * sstep(478, 488, Math.max(Math.abs(s.x[i]), Math.abs(s.z[i]))) /* the last 10 m dive under the macro's own water: no straight end line */, s.z[i] + s.tx[i] * o], (i * K + j) * 3); IU.set([u, TX.tl ? i / TX.tl : i / (L - 1)], (i * K + j) * 2); const vv = TX.tl ? .9 + .1 * (.5 + .5 * n2(i / 37 + 300, u * .7 + 5)) * (.7 + .3 * n2(i / 13 + 330, u * 2 + 1)) / .85 : 1; IC.set([Math.min(1, vv * .985), Math.min(1, vv), 1], (i * K + j) * 3); } } /* a second, slow noise by course metres hides the 80 m repeat of the tile */
   for (let i = 0, n = 0; i < L - 1; i++) for (let j = 0; j < K - 1; j++) { const A = i * K + j, B = (i + 1) * K + j; II.set([A, A + 1, B, B, A + 1, B + 1], n); n += 6; }
   const ig = new TH.BufferGeometry(); ig.setAttribute('position', new TH.BufferAttribute(IP, 3)); ig.setAttribute('uv', new TH.BufferAttribute(IU, 2)); ig.setAttribute('color', new TH.BufferAttribute(IC, 3)); ig.setIndex(new TH.BufferAttribute(II, 1)); ig.computeVertexNormals();
   const im = new TH.Mesh(ig, s.open ? new TH.MeshPhysicalMaterial({ map: tx, roughnessMap: rx, roughness: 1, metalness: 0, ior: 1.33, normalMap: nx, normalScale: new TH.Vector2(1.2, 1.2), polygonOffset: true, polygonOffsetFactor: -2 }) : new TH.MeshPhysicalMaterial({ map: tx, roughnessMap: rx, vertexColors: true, roughness: 1, ior: 1.31, normalMap: nx, normalScale: new TH.Vector2(1, 1), polygonOffset: true, polygonOffsetFactor: -2 })); im.receiveShadow = true; group.add(im);
   if (rocks.length) { const rm = new TH.Mesh(rvRockGeo(TH, rocks, s, n2, s.open ? .75 : .09), snow); rm.castShadow = rm.receiveShadow = true; group.add(rm); }
  });
  ST.on = true;
 },
};

// ---------- ground snow normal: one large non-repeating bake ----------
// The tracer reads only standard maps, so the blend is baked once into a single tile instead of living in a shader. The tile covers GT_TILE m (5.9 mm/texel) and mixes the procedural snow
// normal (12 m tile, the ripple field) with three CC0 scans (Poly Haven snow_field_aerial, snow_03, snow_02) at unrelated scales (11 m, 3.7 m, 1.4 m across one scan). Each scan layer is cut into
// hashed cells; every cell gets its own rotation and offset, and neighbouring cells cross-fade with variance-preserving weights, so no scan tile shows twice in a row. Low-frequency masks decide
// where each layer is felt (wind-scoured vs drifted zones). Everything wraps on the tile. Slopes are blended (UDN style) and re-normalised. Cell blending after Deliot and Heitz 2019 and
// Mikkelsen 2022 (hex-tiling), simplified. The pixel work runs in a few Blob workers (the function below is stringified, so it must stay self-contained).
export const GT_TILE = 24;
function gnWorker() {
  const lerp = (a, b, t) => a + (b - a) * t,
    sstep = (a, b, x) => {
      const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
      return t * t * (3 - 2 * t);
    },
    hz = (a, b, c, s) => {
      let h = Math.imul(a + 374761393, 668265263) ^ Math.imul(b + 1274126177, 2246822519) ^ Math.imul(c + 97, 3266489917) ^ Math.imul(s + 31, 40503);
      h = Math.imul(h ^ (h >>> 15), 2246822519);
      h = Math.imul(h ^ (h >>> 13), 3266489917);
      return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
    },
    // periodic value noise, n cells per tile, smooth, 0..1
    pnz = (x, y, n, s) => {
      x *= n;
      y *= n;
      const i = Math.floor(x),
        j = Math.floor(y),
        fx = x - i,
        fy = y - j,
        u = fx * fx * (3 - 2 * fx),
        v = fy * fy * (3 - 2 * fy),
        g = (a, b) => hz(((a % n) + n) % n, ((b % n) + n) % n, n, s);
      return lerp(lerp(g(i, j), g(i + 1, j), u), lerp(g(i, j + 1), g(i + 1, j + 1), u), v);
    },
    // normal-map pixels -> slopes (nx/nz, -ny/nz) per texel in image-row coordinates, box-filtered by f
    slopesOf = (d, W, f) => {
      const M = W / f,
        o = new Float32Array(M * M * 2);
      for (let j = 0; j < M; j++)
        for (let i = 0; i < M; i++) {
          let a = 0,
            b = 0;
          for (let v = 0; v < f; v++)
            for (let u = 0; u < f; u++) {
              const q = ((j * f + v) * W + i * f + u) * 4,
                z = Math.max(0.2, (d[q + 2] / 255) * 2 - 1);
              a += ((d[q] / 255) * 2 - 1) / z;
              b -= ((d[q + 1] / 255) * 2 - 1) / z;
            }
          o[(j * M + i) * 2] = a / (f * f);
          o[(j * M + i) * 2 + 1] = b / (f * f);
        }
      let s = 0;
      for (let k = 0; k < o.length; k++) s += o[k] * o[k];
      return { a: o, M, rms: Math.sqrt((s / o.length) * 2) };
    },
    // bilinear wrapped fetch of slopes at (u, v), tile units
    fetch2 = (S, u, v, o) => {
      const M = S.M,
        x = (u - Math.floor(u)) * M,
        y = (v - Math.floor(v)) * M,
        i = x | 0,
        j = y | 0,
        fx = x - i,
        fy = y - j,
        i1 = (i + 1) % M,
        j1 = (j + 1) % M,
        a = S.a,
        p = (j * M + i) * 2,
        q = (j * M + i1) * 2,
        r = (j1 * M + i) * 2,
        s = (j1 * M + i1) * 2,
        w0 = (1 - fx) * (1 - fy),
        w1 = fx * (1 - fy),
        w2 = (1 - fx) * fy,
        w3 = fx * fy;
      o[0] = a[p] * w0 + a[q] * w1 + a[r] * w2 + a[s] * w3;
      o[1] = a[p + 1] * w0 + a[q + 1] * w1 + a[r + 1] * w2 + a[s + 1] * w3;
    };
  onmessage = e => {
    const { base: bd, BW, scans: sc0, seed, N, T, y0, y1 } = e.data,
      texel = T / N,
      scans = [{ d: bd, W: BW }, ...sc0],
      base = slopesOf(bd, BW, 1),
      cfg = [
        { sc: 12, cell: 8, gain: 1, rot: 3.1, mk: 4 }, // the procedural tile itself, now cell-hashed (offset + any rotation) instead of tiled
        { sc: 11, cell: 6, gain: 0.7, rot: 0.9, mk: 3 },
        { sc: 3.7, cell: 3, gain: 0.8, rot: 1.1, mk: 5 },
        { sc: 1.4, cell: 1.5, gain: 0.55, rot: 1.4, mk: 8 }
      ],
      L = cfg.map((c, k) => {
        const { d, W } = scans[k],
          r = texel / (c.sc / W); // scan texels per output texel: box-filter down to about one
        c.S = slopesOf(d, W, r < 2 ? 1 : 2 ** Math.floor(Math.log2(r)));
        c.n = Math.round(T / c.cell);
        c.k = k;
        c.h = new Float32Array(c.n * c.n * 3);
        c.cs = new Float32Array(c.n * c.n);
        c.sn = new Float32Array(c.n * c.n);
        for (let j = 0; j < c.n; j++)
          for (let i = 0; i < c.n; i++) {
            const q = j * c.n + i,
              o = q * 3;
            c.h[o] = (hz(i, j, 1, seed + k * 17) - 0.5) * 2 * c.rot;
            c.h[o + 1] = hz(i, j, 2, seed + k * 17);
            c.h[o + 2] = hz(i, j, 3, seed + k * 17);
            c.cs[q] = Math.cos(c.h[o]);
            c.sn[q] = Math.sin(c.h[o]);
          }
        return c;
      }),
      out = new Uint8ClampedArray((y1 - y0) * N * 4),
      tmp = [0, 0],
      bn = base.rms,
      MG = 256,
      MK = new Float32Array(MG * MG * 4); // low-frequency masks on a coarse wrapped grid: base gain, then one amplitude per scan layer
    for (let j = 0; j < MG; j++)
      for (let i = 0; i < MG; i++) {
        const ux = i / MG,
          uy = j / MG,
          // scoured (strong relief) vs drifted (smooth) zones, ~9 m and ~3.6 m
          sco = 0.65 + 0.8 * sstep(0.3, 0.7, pnz(ux, uy, 2, seed + 91) * 0.65 + pnz(ux, uy, 5, seed + 92) * 0.35),
          o = (j * MG + i) * 4;
        for (const l of L) MK[o + l.k] = l.gain * bn * (0.15 + 1.1 * sstep(0.25, 0.75, pnz(ux, uy, l.mk, seed + 100 + l.k))) * sco;
      }
    const mk = (ux, uy, c) => {
      const x = ux * MG,
        y = uy * MG,
        i = x | 0,
        j = y | 0,
        fx = x - i,
        fy = y - j,
        i1 = (i + 1) % MG,
        j1 = (j + 1) % MG;
      return (MK[(j * MG + i) * 4 + c] * (1 - fx) + MK[(j * MG + i1) * 4 + c] * fx) * (1 - fy) + (MK[(j1 * MG + i) * 4 + c] * (1 - fx) + MK[(j1 * MG + i1) * 4 + c] * fx) * fy;
    };
    // one hashed-cell layer at world pos (wx, wy), added into acc; the base tile runs at full res, the three smooth scan layers on a half-res grid (interpolated below)
    const acc = [0, 0],
      lay = (l, wx, wy, ux, uy) => {
        const n = l.n,
          cx = wx / l.cell - 0.5,
          cy = wy / l.cell - 0.5,
          i0 = Math.floor(cx),
          j0 = Math.floor(cy);
        // cross-fade only in the middle band between cell centres, so most texels read one cell
        let fx = Math.min(1, Math.max(0, (cx - i0 - 0.35) / 0.3)),
          fy = Math.min(1, Math.max(0, (cy - j0 - 0.35) / 0.3)),
          ax = 0,
          ay = 0,
          ws = 0;
        fx = fx * fx * (3 - 2 * fx);
        fy = fy * fy * (3 - 2 * fy);
        for (let k = 0; k < 4; k++) {
          const di = k & 1,
            dj = k >> 1,
            w = (di ? fx : 1 - fx) * (dj ? fy : 1 - fy);
          if (w < 1e-4) continue;
          const c = ((((j0 + dj) % n) + n) % n) * n + ((((i0 + di) % n) + n) % n),
            o = c * 3,
            co = l.cs[c],
            si = l.sn[c];
          // coordinates relative to the cell centre (not world) so the pattern wraps seamlessly at the tile edge
          const rx = wx - (i0 + di + 0.5) * l.cell,
            ry = wy - (j0 + dj + 0.5) * l.cell;
          fetch2(l.S, (co * rx - si * ry) / l.sc + l.h[o + 1], (si * rx + co * ry) / l.sc + l.h[o + 2], tmp);
          ax += w * (co * tmp[0] + si * tmp[1]); // slope back to world frame: rotate by -th
          ay += w * (-si * tmp[0] + co * tmp[1]);
          ws += w * w;
        }
        const g = mk(ux, uy, l.k) / ((l.S.rms || 1) * Math.sqrt(ws || 1));
        acc[0] += ax * g;
        acc[1] += ay * g;
      },
      H = N / 2,
      hy0 = y0 >> 1,
      hy1 = (y1 >> 1) + 1,
      D = new Float32Array((hy1 - hy0 + 1) * H * 2);
    for (let hy = hy0; hy <= hy1; hy++)
      for (let hx = 0; hx < H; hx++) {
        acc[0] = acc[1] = 0;
        for (let k = 1; k < L.length; k++) lay(L[k], hx * 2 * texel, hy * 2 * texel, hx / H, (hy % H) / H);
        D[((hy - hy0) * H + hx) * 2] = acc[0];
        D[((hy - hy0) * H + hx) * 2 + 1] = acc[1];
      }
    for (let y = y0; y < y1; y++)
      for (let x = 0; x < N; x++) {
        const wx = x * texel,
          wy = y * texel,
          hx = x >> 1,
          hx1 = (hx + 1) % H,
          fx = (x & 1) / 2,
          hr = (y >> 1) - hy0,
          fy = (y & 1) / 2,
          p = (hr * H + hx) * 2,
          q = (hr * H + hx1) * 2,
          r = ((hr + 1) * H + hx) * 2,
          s = ((hr + 1) * H + hx1) * 2;
        acc[0] = (D[p] * (1 - fx) + D[q] * fx) * (1 - fy) + (D[r] * (1 - fx) + D[s] * fx) * fy;
        acc[1] = (D[p + 1] * (1 - fx) + D[q + 1] * fx) * (1 - fy) + (D[r + 1] * (1 - fx) + D[s + 1] * fx) * fy;
        lay(L[0], wx, wy, x / N, y / N);
        const sx = acc[0],
          sy = acc[1];
        const z = 1 / Math.sqrt(1 + sx * sx + sy * sy),
          o = ((y - y0) * N + x) * 4;
        out[o] = (sx * z * 0.5 + 0.5) * 255;
        out[o + 1] = (-sy * z * 0.5 + 0.5) * 255;
        out[o + 2] = (z * 0.5 + 0.5) * 255;
        out[o + 3] = 255;
      }
    postMessage({ y0, out }, [out.buffer]);
  };
}
const imgData = src =>
  new Promise((ok, no) => {
    const im = new Image();
    im.onload = () => {
      const c = document.createElement('canvas');
      c.width = c.height = im.width;
      const x = c.getContext('2d', { willReadFrequently: true });
      x.drawImage(im, 0, 0);
      ok({ d: x.getImageData(0, 0, im.width, im.width).data, W: im.width });
    };
    im.onerror = no;
    im.src = src;
  });
// TH: three namespace; baseCanvas: the procedural snow normal canvas (12 m tile); urls: [aerial, snow_03, snow_02]. Resolves with a CanvasTexture; repeat it 900 / GT_TILE times over the terrain uv.
export async function bakeGroundNormal(TH, baseCanvas, urls, seed = 7, N = 4096) {
  const BW = baseCanvas.width,
    base = baseCanvas.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, BW, BW).data,
    scans = await Promise.all(urls.map(imgData)),
    K = Math.max(1, Math.min(4, (navigator.hardwareConcurrency || 4) - 1)),
    blob = URL.createObjectURL(new Blob([`(${gnWorker})()`], { type: 'text/javascript' })),
    out = new Uint8ClampedArray(N * N * 4);
  await Promise.all(
    Array.from({ length: K }, (_, k) => {
      const w = new Worker(blob);
      return new Promise((ok, no) => {
        w.onmessage = e => {
          out.set(e.data.out, e.data.y0 * N * 4);
          w.terminate();
          ok();
        };
        w.onerror = no;
        w.postMessage({ base, BW, scans, seed, N, T: GT_TILE, y0: Math.round((k * N) / K), y1: Math.round(((k + 1) * N) / K) });
      });
    })
  );
  URL.revokeObjectURL(blob);
  const c = document.createElement('canvas');
  c.width = c.height = N;
  c.getContext('2d').putImageData(new ImageData(out, N, N), 0, 0);
  const t = new TH.CanvasTexture(c);
  Object.assign(t, { wrapS: TH.RepeatWrapping, wrapT: TH.RepeatWrapping, colorSpace: TH.NoColorSpace, anisotropy: 16 });
  return t;
}
