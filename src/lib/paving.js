/*
 * paving.js - procedural street surfaces, baked to tileable diff / nor_gl / arm canvases (the path tracer reads plain maps only).
 *
 * bakePaving(kind, { seed, N, dust }) -> { N, tile, h: Float32Array(N*N) 0..1, rgb: Uint8ClampedArray(N*N*4), arm: Uint8ClampedArray(N*N*4) }   (pure, no DOM)
 * kinds: cobble (Voronoi stones), setts (running bond), herringbone, fan (Bogenpflaster), asphalt, pavers (slabs), granite (kerb), slush
 * PAVE_TILE[kind] = metres per tile (uv = metres / tile). `dust` (0..1) fills the mortar and low spots with packed snow.
 *
 * Credits (see CREDITS.md): tileable Voronoi stones with mortar from F2-F1 and a dome per cell after three.js r187 examples/jsm/tsl/math/voronoiNoise.js (MIT),
 * the cobble_stone and tiles/{brick,herringbone,shell} material graphs of Infinigen (princeton-vl, BSD-3-Clause), and the cellular / tileable pattern noises of
 * stegu/webgl-noise (MIT) and tuxalin/procedural-tileable-shaders (MIT) for the asphalt grain and cracks. All ported to this CPU bake; no code copied verbatim.
 */
export const PAVE_TILE = { cobble: 2, setts: 2, herringbone: 2, fan: 2, asphalt: 3, pavers: 2, granite: 1, slush: 3 };
const hash = (a, b, c = 0, s = 0) => {
 let h = Math.imul(a | 0, 0x27d4eb2d) ^ Math.imul(b | 0, 0x165667b1) ^ Math.imul(c | 0, 0x9e3779b1) ^ Math.imul(s | 0, 0x85ebca6b);
 h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d);
 h = Math.imul(h ^ (h >>> 12), 0x297a2d39);
 return ((h ^ (h >>> 15)) >>> 0) / 4294967296;
}
const sst = (a, b, x) => {
 const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
 return t * t * (3 - 2 * t);
}
const mod = (a, n) => ((a % n) + n) % n;
/* wrapping value noise, period p cells over the unit tile */
const vnoise = (u, v, p, s) => {
 const x = u * p;
 const y = v * p;
 const i = Math.floor(x);
 const j = Math.floor(y);
 const fx = x - i;
 const fy = y - j;
 const a = (m, n) => hash(mod(i + m, p), mod(j + n, p), 7, s);
 const ux = fx * fx * (3 - 2 * fx);
 const uy = fy * fy * (3 - 2 * fy);
 return (a(0, 0) * (1 - ux) + a(1, 0) * ux) * (1 - uy) + (a(0, 1) * (1 - ux) + a(1, 1) * ux) * uy;
}
const fbm = (u, v, p, s) => vnoise(u, v, p, s) * 0.55 + vnoise(u, v, p * 2, s + 1) * 0.3 + vnoise(u, v, p * 4, s + 2) * 0.15;
/* tileable jittered-grid Voronoi on the unit tile: { f1, f2 (tile units), id (cell hash), cx, cy (nearest feature point), pair (hash of the two nearest cells) } */
const vor = (u, v, G, s, jit = 0.9) => {
 const x = u * G;
 const y = v * G;
 const i = Math.floor(x);
 const j = Math.floor(y);
 let f1 = 9;
 let f2 = 9;
 let id = 0;
 let cx = 0;
 let cy = 0;
 let n1 = 0;
 let n2 = 0;
 for (let dj = -1; dj <= 1; dj++)
  for (let di = -1; di <= 1; di++) {
   const ci = mod(i + di, G);
   const cj = mod(j + dj, G);
   const px = i + di + 0.5 + (hash(ci, cj, 1, s) - 0.5) * jit;
   const py = j + dj + 0.5 + (hash(ci, cj, 2, s) - 0.5) * jit;
   const d = Math.hypot(px - x, py - y);
   const k = cj * G + ci;
   if (d < f1) {
    f2 = f1;
    n2 = n1;
    f1 = d;
    id = hash(ci, cj, 3, s);
    cx = px;
    cy = py;
    n1 = k;
   } else if (d < f2) {
    f2 = d;
    n2 = k;
   }
  }
 return { f1: f1 / G, f2: f2 / G, id, cx: cx / G, cy: cy / G, pair: hash(Math.min(n1, n2), Math.max(n1, n2), 4, s) };
}
const mixc = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
const SNOWC = [214, 220, 228];
/* stone colour palettes (sRGB 0..255): granite greys with a warm / cool cast, a few ochre and rust stones */
const STONE = [
 [118, 114, 108],
 [136, 130, 122],
 [102, 104, 106],
 [148, 138, 124],
 [96, 92, 88],
 [128, 122, 112],
 [112, 106, 98],
 [156, 148, 136]
];
const stoneCol = (id, t) => {
 const a = STONE[Math.floor(id * STONE.length) % STONE.length];
 const b = STONE[Math.floor(hash(id * 9973, 5) * STONE.length) % STONE.length];
 return mixc(a, b, t);
}
/* each kind returns per pixel { h 0..1 (stone height), c [r,g,b], rough 0..1, ao 0..1 } */
const KINDS = {
 cobble(u, v, s) {
  const G = 15;
  const c = vor(u, v, G, s, 0.85);
  const e = (c.f2 - c.f1) * 0.5 * G;
  const mortar = 1 - sst(0.03, 0.075, e + (fbm(u, v, 64, s) - 0.5) * 0.04);
  const dome = sst(0.03, 0.34, e) ** 0.7;
  const tilt = (u - c.cx) * (hash(0, 0, 1, c.id * 4096) - 0.5) * 3 + (v - c.cy) * (hash(0, 0, 2, c.id * 4096) - 0.5) * 3;
  const h = Math.max(0, dome * (0.75 + 0.25 * c.id) + tilt * 0.4) * (1 - mortar);
  const grain = fbm(u, v, 96, s + 3);
  const col = stoneCol(c.id, hash(0, 0, 6, c.id * 777));
  const wear = 0.82 + 0.3 * grain + 0.25 * (dome - 0.5) * hash(0, 0, 8, c.id * 99);
  const rgb = mixc(col.map(x => x * wear), [38, 34, 30], mortar * 0.92);
  return { h, c: rgb, rough: 0.82 - 0.15 * dome * hash(0, 0, 9, c.id * 31), ao: 0.35 + 0.65 * (1 - mortar) * sst(0.0, 0.2, e) };
 },
 setts(u, v, s, o = {}) {
  const C = o.cols ?? 8;
  const R = o.rows ?? 16;
  const row = Math.floor(v * R);
  const uu = u * C + (row % 2) * 0.5;
  const fx = uu - Math.floor(uu);
  const fy = v * R - row;
  const bid = hash(mod(Math.floor(uu), C), row, 11, s);
  const e = Math.min(Math.min(fx, 1 - fx) * 2.0, Math.min(fy, 1 - fy));
  const mortar = 1 - sst(0.035, 0.08, e + (fbm(u, v, 64, s) - 0.5) * 0.03);
  const dome = sst(0.05, 0.35, e) ** 0.6;
  const col = stoneCol(bid, hash(row, 3, 3, s));
  const wear = 0.84 + 0.3 * fbm(u, v, 80, s + 3);
  return { h: dome * (0.8 + 0.2 * bid) * (1 - mortar), c: mixc(col.map(x => x * wear * (o.tone ?? 1)), [40, 36, 32], mortar * 0.9), rough: 0.8, ao: 0.4 + 0.6 * (1 - mortar) };
 },
 herringbone(u, v, s) {
  const K = 20;
  const x = u * K;
  const y = v * K;
  const p = Math.floor(x);
  const q = Math.floor(y);
  const m = mod(p - q, 4);
  /* brick anchor cells and orientation: horizontal pairs (m 0,1), vertical pairs (m 2,3) */
  let ax = p;
  let ay = q;
  let hor = true;
  let w = 2;
  let ht = 1;
  if (m === 0) hor = true;
  else if (m === 1) ax = p - 1;
  else if (m === 3) {
   hor = false;
   w = 1;
   ht = 2;
  } else {
   hor = false;
   w = 1;
   ht = 2;
   ay = q - 1;
  }
  const fx = (x - ax) / w;
  const fy = (y - ay) / ht;
  const e = hor ? Math.min(Math.min(fx, 1 - fx) * 2, Math.min(fy, 1 - fy)) : Math.min(Math.min(fx, 1 - fx), Math.min(fy, 1 - fy) * 2);
  const bid = hash(mod(ax, K), mod(ay, K), 12, s);
  const mortar = 1 - sst(0.04, 0.09, e + (fbm(u, v, 64, s) - 0.5) * 0.03);
  const dome = sst(0.06, 0.4, e) ** 0.6;
  const col = stoneCol(bid, 0.5);
  /* clay-brick tint on pavers: warmer, less grey */
  const warm = [col[0] * 1.05, col[1] * 0.92, col[2] * 0.84];
  return { h: dome * (0.8 + 0.2 * bid) * (1 - mortar), c: mixc(warm.map(x => x * (0.85 + 0.3 * fbm(u, v, 80, s + 3))), [44, 40, 36], mortar * 0.9), rough: 0.78, ao: 0.4 + 0.6 * (1 - mortar) };
 },
 fan(u, v, s) {
  /* Bogenpflaster: a staggered lattice of arc centres (3 columns x 6 rows), stones in concentric rings round the nearest centre, half-stone offset per ring */
  const CX = 3;
  const CY = 6;
  const x = u * CX;
  const y = v * CY;
  let best = 9;
  let bi = 0;
  let bj = 0;
  let bx = 0;
  let by = 0;
  for (let dj = -1; dj <= 1; dj++)
   for (let di = -1; di <= 1; di++) {
    const j = Math.floor(y) + dj;
    const i = Math.floor(x) + di;
    const px = i + 0.5 + (mod(j, 2) ? 0.5 : 0);
    const py = j + 0.5;
    const d = Math.hypot((px - x) / 1, (py - y) * 2);
    if (d < best) {
     best = d;
     bi = mod(i, CX);
     bj = mod(j, CY);
     bx = px;
     by = py;
    }
   }
  const rx = ((x - bx) / CX) * 2;
  const ry = ((y - by) / CY) * 2;
  const rho = Math.hypot(rx, ry);
  const th = Math.atan2(ry, rx) / (2 * Math.PI) + 0.5;
  const step = 0.07;
  const ring = Math.floor(rho / step);
  const fr = rho / step - ring;
  const n = Math.max(5, Math.round((2 * Math.PI * (ring + 0.5) * step) / 0.1));
  const tt = th * n + (ring % 2) * 0.5;
  const ft = tt - Math.floor(tt);
  const e = Math.min(Math.min(fr, 1 - fr), Math.min(ft, 1 - ft) * Math.min(1, ((2 * Math.PI * (ring + 0.5) * step) / n / step) * 0.5));
  const bid = hash(bi * 7 + ring, bj * 5 + Math.floor(tt), 13, s);
  const mortar = 1 - sst(0.05, 0.11, e + (fbm(u, v, 64, s) - 0.5) * 0.03);
  const dome = sst(0.07, 0.4, e) ** 0.6;
  const col = stoneCol(bid, 0.4);
  return { h: dome * (0.8 + 0.2 * bid) * (1 - mortar), c: mixc(col.map(q => q * (0.85 + 0.3 * fbm(u, v, 80, s + 3))), [40, 36, 32], mortar * 0.9), rough: 0.8, ao: 0.4 + 0.6 * (1 - mortar) };
 },
 asphalt(u, v, s) {
  /* aggregate grain (cellular), mottling, repair patches, thresholded Voronoi-edge cracks */
  const gr = vor(u, v, 96, s + 20, 1);
  const grain = sst(0.0, 0.006, gr.f1) * 0.5 + (gr.id > 0.82 ? 0.5 : 0);
  const mot = fbm(u, v, 6, s) * 0.5 + fbm(u, v, 24, s + 5) * 0.5;
  let base = 0.19 + 0.07 * mot + 0.05 * (gr.id - 0.5);
  let h = 0.5 + 0.18 * (gr.id - 0.5) - 0.06 * grain;
  let rough = 0.88 - 0.1 * (gr.id > 0.82 ? 1 : 0);
  /* patches: four wrapped rectangles of a smoother, blacker repair */
  for (let k = 0; k < 4; k++) {
   const pu = hash(k, 1, 30, s);
   const pv = hash(k, 2, 30, s);
   const pw = 0.12 + 0.2 * hash(k, 3, 30, s);
   const ph = 0.06 + 0.12 * hash(k, 4, 30, s);
   const du = mod(u - pu + 0.5, 1) - 0.5;
   const dv = mod(v - pv + 0.5, 1) - 0.5;
   if (Math.abs(du) < pw / 2 && Math.abs(dv) < ph / 2 && hash(k, 5, 30, s) < 0.7) {
    base *= 0.78;
    h = 0.55 + 0.05 * (gr.id - 0.5);
    rough = 0.8;
    if (Math.abs(du) > pw / 2 - 0.004 || Math.abs(dv) > ph / 2 - 0.004) base *= 1.3;
   }
  }
  const cr = vor(u, v, 4, s + 40, 1);
  const edge = (cr.f2 - cr.f1) * 4;
  const wob = (fbm(u, v, 40, s + 9) - 0.5) * 0.04;
  const crack = cr.pair < 0.45 ? 1 - sst(0.004, 0.016, edge + wob) : 0;
  const v1 = vor(u, v, 11, s + 50, 1);
  const crack2 = v1.pair < 0.18 ? 1 - sst(0.002, 0.009, (v1.f2 - v1.f1) * 11 + wob) : 0;
  const cc = Math.max(crack, crack2);
  base *= 1 - 0.55 * cc;
  h -= 0.4 * cc;
  const g = base * 255;
  return { h, c: [g * 1.0, g * 1.01, g * 1.04], rough: rough, ao: 1 - 0.5 * cc };
 },
 pavers(u, v, s) {
  const r = KINDS.setts(u, v, s, { cols: 4, rows: 4, tone: 1.15 });
  const g = (r.c[0] + r.c[1] + r.c[2]) / 3;
  return { ...r, c: [g * 1.04, g * 1.02, g * 0.98] };
 },
 granite(u, v, s) {
  const sp = vor(u, v, 48, s, 1);
  const n = fbm(u, v, 32, s + 1);
  const g = 112 + 34 * (n - 0.5) + (sp.id - 0.5) * 60 * (sp.f1 < 0.004 ? 1 : 0.3);
  return { h: 0.5 + 0.2 * (n - 0.5), c: [g * 1.02, g * 0.97, g * 0.95], rough: 0.7, ao: 1 };
 },
 slush(u, v, s) {
  const n = fbm(u, v, 8, s);
  const g = 62 + 22 * n;
  return { h: 0.5 + 0.05 * n, c: [g * 0.96, g * 0.98, g * 1.03], rough: 0.18 + 0.15 * n, ao: 1 };
 }
};
export function bakePaving(kind, { seed = 1, N = 512, dust = 0 } = {}) {
 const f = KINDS[kind];
 if (!f) throw new Error(`paving: unknown kind ${kind}`);
 const s = (seed * 131) | 0;
 const h = new Float32Array(N * N);
 const rgb = new Uint8ClampedArray(N * N * 4);
 const arm = new Uint8ClampedArray(N * N * 4);
 const lowDust = kind === 'cobble' || kind === 'setts' || kind === 'herringbone' || kind === 'fan';
 for (let j = 0; j < N; j++)
  for (let i = 0; i < N; i++) {
   const r = f((i + 0.5) / N, (j + 0.5) / N, s);
   let c = r.c;
   let rough = r.rough;
   let ao = r.ao;
   if (dust > 0 && lowDust) {
    /* packed snow in the joints and the low spots of the stones, a thin dusting on the crowns */
    const cover = Math.min(1, dust * (1.6 * (1 - sst(0.0, 0.35, r.h)) + 0.18 * fbm((i + 0.5) / N, (j + 0.5) / N, 24, s + 77)));
    c = mixc(c, SNOWC.map((x, k) => x * (0.94 + 0.06 * (k === 2))), cover);
    rough = rough + (0.7 - rough) * cover;
    ao = ao + (0.9 - ao) * cover * 0.6;
   }
   h[j * N + i] = r.h;
   const o = (j * N + i) * 4;
   rgb[o] = c[0];
   rgb[o + 1] = c[1];
   rgb[o + 2] = c[2];
   rgb[o + 3] = 255;
   arm[o] = ao * 255;
   arm[o + 1] = rough * 255;
   arm[o + 2] = 0;
   arm[o + 3] = 255;
  }
 return { N, tile: PAVE_TILE[kind], h, rgb, arm };
}
