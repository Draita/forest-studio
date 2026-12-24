// "Random forest": a seed plus a few options -> a whole forest scene (landform, water, tens to thousands of trees, camera, mood).
// Pure like inspire.js: no THREE, no Math.random (every draw comes from the seeded mul()), same seed + options + terrain gives the same scene.
// The terrain is chosen first (forestTerrain), the app builds it, then forest() reads its heights and water through `env`:
//   env = { H(x, z) height, wd(x, z) distance to the river's water edge (99 = none near), rpts() river centre line [x, z, nx, nz, half width] }.
// Forest rules (all of them ours, nothing borrowed):
// - Placement: a jittered grid of candidates, thinned by a density field, then dart-thrown in random order with a species- and age-dependent minimum spacing
//   (spruce 2.5-4 m, birch / alder 3-5.5 m, broadleaf 4-7 m: young trees stand closer). The density is low-frequency noise (clumps), cut by clearings, faded at the forest edge,
//   and zero on steep ground and near water (4-10 m clear bank strip, wandering along the shore).
// - Species by site: spruce on higher, steeper, north-facing ground; beech / hornbeam on the lower flats; birch in clearings, at the edge and by the water; alder right behind the bank strip.
// - Size: mature trees in the core, young ones at the edge and in gaps; a log-normal spread on top; ~3 % dead snags among the old trees; some veterans.
// - Trees are split by species and ~130-300 m tile (3x3 at most: each layer costs ~0.5 s) into 'trees' layers with frozen pts (so LOD and culling work per layer, and the layer list reads "Spruce · NW").
//   Geometry seeds are the same for every tile of a species, so the geometry cache is shared: layers only differ in where their trees stand.
// - Extras: fallen logs and stumps near old trees, outcrops and boulders on steep ground, rocks, dry grass in the clearings, reeds along the river bank.
import { mul, sstep } from '../lib/util.js';
import { SKY, M, rg, ri, pk, f1 } from './moods.js';
/* the data: species registry, mix presets with their site and age rules, option defaults, sun presets (all plain JSON, shared with the forest.* nodes and the macro trees) */
import SPJ from './forestSpecies.json' with { type: 'json' };
import MIXJ from './forestMixes.json' with { type: 'json' };
import DEF from './forestDefaults.json' with { type: 'json' };
import SUNJ from './sunPresets.json' with { type: 'json' };

// mix: 'spruce' | 'mixed' | 'broadleaf' | 'birch' (the species follow the site), or 'custom' with weights { spruce, beech, hornbeam, birch, alder } in percent
// riverW: metres (0 = by map size); frozen: 'auto' | 'yes' | 'no' (the river's ice); weather: 'auto' | 'clear' | 'mist' | 'fog' | 'snowfall'; sun: 'auto' | 'dawn' | 'morning' | 'midday' | 'dusk' | 'overcast'
export const FOREST_OPT = { ...DEF.opt };
export const FOREST_AREAS = DEF.areas;
export const FOREST_TREES = DEF.trees;
/* { spruce: { name, preset, real, h, d: [young, mature] spacing, conifer, far } ... }: key order = species index */
export const SP = SPJ.species;
export const SPECIES = Object.keys(SP);
export const SHAPES = ['flat', 'rolling', 'round hill', 'ridge', 'valley', 'basin'];
export const CROWN = SPJ.crown;
export const FAR = SPJ.far;
const strip_ = ({ about, ...o }) => o;
export const MIXES = MIXJ.mixes;
export const WEATHER = strip_(DEF.weather);
export const SUN = strip_(SUNJ);
export const STAND = strip_(DEF.stand);
export const CLEARINGS = strip_(DEF.clearings);
export const EDGE = strip_(DEF.edge);
const KEYS = SPECIES;
const cl = (v, a, b) => Math.min(b, Math.max(a, v));
/* ---- shared stand rules (forest.speciesMix runs the same ones); weights are arrays in SPECIES order */
const SITE = MIXJ.site,
 AGE = MIXJ.age,
 LAYER = SPJ.layer;
const term = (t, q) => {
 let v = t.c ?? 0;
 if (t.e) v += t.e * q.e;
 if (t.ie) v += t.ie * (1 - q.e);
 if (t.steep) v += t.steep * Math.min(1, q.s * MIXJ.steepK);
 if (t.nf) v += t.nf * q.nf;
 return v;
};
/* species weights of a preset mix at a site q = { e elevation 0..1, s slope, nf north-facing } */
export const mixWeights = (mix, q) => KEYS.map(k => term(MIXES[mix].w[k], q));
/* clearing c, core, and (wet only) the water closeness k = 1 - smoothstep(shore.from, shore.to, distance); changes w in place */
export const siteWeights = (w, c, core, wetK) => {
 const CA = SITE.clearing.add,
  CC = SITE.clearing.cut,
  EA = SITE.edge.add,
  SA = SITE.shore.add,
  SC = SITE.shore.cut;
 KEYS.forEach((k, j) => {
  if (CA[k] || EA[k]) w[j] += (CA[k] ?? 0) * c + (EA[k] ?? 0) * (1 - core);
  if (CC[k]) w[j] *= 1 - CC[k] * c;
 });
 if (wetK === undefined) return w;
 KEYS.forEach((k, j) => {
  if (SA[k]) w[j] += SA[k] * wetK;
  if (SC[k]) w[j] *= 1 - SC[k] * wetK;
 });
 return w;
};
export const SHORE = SITE.shore;
/* maturity from core, clearing, the age noise value n and a gauss draw g */
export const AGE_NOISE = AGE.noiseAt;
export const maturity = (core, c, n, g) => cl(AGE.base + AGE.coreW * core * (AGE.coreFloor + AGE.noise * (0.5 + 0.5 * n)) - AGE.clear * c + AGE.spread * g, AGE.min, AGE.max);
export const isVeteran = (m, r) => m > AGE.vetFrom && r() < AGE.vetChance;
export const spacingOf = (sp, m) => SP[sp].d[0] + (SP[sp].d[1] - SP[sp].d[0]) * Math.min(1, m);
/* height factor (rendered height / the preset's real height) */
export const sizeOf = (sp, m, g, vet) => cl((SP[sp].h * (AGE.young + AGE.grow * Math.min(1, m)) * Math.exp(AGE.heightSpread * g) * (vet ? AGE.vetBoost : 1)) / SP[sp].real, AGE.kMin, AGE.kMax);
// value noise in -1..1 (own, so this file needs neither simplex-noise nor three)
const hs = (i, j, s) => {
 let h = (Math.imul(i, 374761393) + Math.imul(j, 668265263) + Math.imul(s, 1274126177)) | 0;
 h = Math.imul(h ^ (h >>> 13), 1274126177);
 return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
};
export const vn = (x, z, s = 0) => {
 const i = Math.floor(x),
  j = Math.floor(z),
  u = x - i,
  v = z - j,
  a = u * u * (3 - 2 * u),
  b = v * v * (3 - 2 * v),
  m = (p, q) => hs(i + p, j + q, s) * 2 - 1;
 return (m(0, 0) * (1 - a) + m(1, 0) * a) * (1 - b) + (m(0, 1) * (1 - a) + m(1, 1) * a) * b;
};
const fbm = (x, z, s) => vn(x, z, s) * 0.65 + vn(x * 2.1 + 7, z * 2.1, s + 1) * 0.35;
const norm = o => {
 const O = { ...FOREST_OPT, ...o };
 O.area = FOREST_AREAS.reduce((b, a) => (Math.abs(a - O.area) < Math.abs(b - O.area) ? a : b));
 O.trees = Math.round(cl(+O.trees || 0, FOREST_TREES[0], FOREST_TREES[1]));
 O.snow = cl(+O.snow, 0, 1);
 O.clearings = cl(+O.clearings, 0, 1);
 O.riverW = +O.riverW ? cl(+O.riverW, DEF.riverW[0], DEF.riverW[1]) : 0;
 if (O.mix === 'custom' && !SPECIES.some(k => O.weights?.[k] > 0)) O.mix = 'spruce';
 return O;
};
// landform and water: the terrain section of the state
export function forestTerrain(seed, o = {}) {
 const O = norm(o),
  A = O.area,
  r = mul((seed | 0) * 104729 + 31),
  sh = O.shape === 'random' ? pk(r, SHAPES) : O.shape,
  ang = rg(r, [0, 3.14]),
  ox = rg(r, [-0.12, 0.12]) * A,
  oz = rg(r, [-0.12, 0.12]) * A,
  k = rg(r, [0, 1]),
  t = { hills: f1(rg(r, [0.8, 1.8]), 1), drifts: f1(0.3 + 0.9 * O.snow), seed: ri(r, [1, 99]), scale: f1(rg(r, [0.007, 0.012]), 4), shape: sh };
 if (sh === 'rolling') {
  Object.assign(t, { shapeH: f1(rg(r, [5, 9]) * (0.6 + A / 900), 1), shapeR: ri(r, [70, 110]) });
 } else if (sh === 'round hill') {
  const R = Math.max(45, A * 0.3);
  Object.assign(t, { shapeR: Math.round(R), shapeH: Math.round(Math.min(75, R * (0.16 + 0.1 * k))), shapeX: Math.round(ox), shapeZ: Math.round(oz) });
 } else if (sh === 'ridge') {
  const R = Math.max(35, A * 0.12);
  Object.assign(t, { shapeR: Math.round(R), shapeH: Math.round(Math.min(75, R * (0.25 + 0.15 * k))), shapeX: Math.round(ox), shapeZ: Math.round(oz), shapeA: f1(ang) });
 } else if (sh === 'valley') {
  const R = Math.max(30, A * 0.13);
  Object.assign(t, { shapeR: Math.round(R), shapeH: Math.round(Math.min(75, R * (0.22 + 0.13 * k))), shapeX: Math.round(ox), shapeZ: Math.round(oz), shapeA: f1(ang) });
 } else if (sh === 'basin') {
  const R = Math.max(40, A * 0.22);
  Object.assign(t, { shapeR: Math.round(R), shapeH: Math.round(Math.min(75, R * (0.18 + 0.1 * k))), shapeX: Math.round(ox), shapeZ: Math.round(oz) });
 }
 const w = O.water;
 if (w === 'river' || w === 'both') {
  const rw = f1(A <= 150 ? rg(r, [4, 6]) : A <= 300 ? rg(r, [5, 8]) : rg(r, [7, 12]), 1),
   ice = r() < 0.7;
  Object.assign(t, { river: true, riverW: O.riverW || rw, riverIce: O.frozen === 'yes' || (O.frozen !== 'no' && ice) });
 }
 if (w === 'lake' || w === 'both') {
  const R = Math.round(cl(A * rg(r, [0.07, 0.1]), 14, Math.min(90, A / 3.2))),
   lim = A / 2 - R * 1.4,
   a2 = rg(r, [0, 6.28]),
   dd = A * rg(r, [0.12, 0.24]);
  let x = Math.cos(a2) * dd,
   z = Math.sin(a2) * dd;
  if (sh === 'basin') {
   x = ox;
   z = oz;
  } else if (sh === 'valley') {
   x = ox + Math.cos(t.shapeA) * dd * 1.2;
   z = oz + Math.sin(t.shapeA) * dd * 1.2;
  } else if (sh === 'round hill' || sh === 'ridge') {
   x = ox + Math.cos(a2) * (t.shapeR * 1.7 + R);
   z = oz + Math.sin(a2) * (t.shapeR * 1.7 + R);
  }
  Object.assign(t, { lake: true, lakeX: Math.round(cl(x, -lim, lim)), lakeZ: Math.round(cl(z, -lim, lim)), lakeR: R, reeds: ri(r, [60, 160]) });
 }
 return t;
}
// the whole scene (applyState shape); env: see the top
export function forest(seed, o = {}, env) {
 const O = norm(o),
  A = O.area,
  half = A / 2,
  T = forestTerrain(seed, o),
  r = mul((seed | 0) * 7919 + 4217),
  { H, wd, rpts } = env,
  lake = T.lake ? { x: T.lakeX, z: T.lakeZ, R: T.lakeR } : null,
  wetMode = !!(T.river || T.lake);
 // metres from the nearest water's edge (negative on the water); the lake edge is taken at 1.12 R (its shore wanders ±10 %)
 const shore = (x, z) => Math.min(T.river ? wd(x, z) : 99, lake ? Math.hypot(x - lake.x, z - lake.z) - lake.R * 1.12 : 99);
 const strip = (x, z) => STAND.stripMin + (STAND.stripMax - STAND.stripMin) * (0.5 + 0.5 * vn(x / 23 + 3, z / 23 - 9, 5)); // clear bank strip width, 4-10 m
 const edgeW = cl(half * EDGE.share, EDGE.min, EDGE.max);
 const clearAt = (x, z) => sstep(CLEARINGS.lo - CLEARINGS.widen * O.clearings, CLEARINGS.hi - CLEARINGS.widen * O.clearings, fbm(x / CLEARINGS.scale + 11, z / CLEARINGS.scale - 3, CLEARINGS.seed));
 const slopeAt = (x, z) => Math.hypot(H(x + 2, z) - H(x - 2, z), H(x, z + 2) - H(x, z - 2)) / 4;
 // ---- candidates: jittered grid, density from clumps / clearings / edge / water (no height needed yet)
 const cs = cl(Math.sqrt((A * A) / (3 * O.trees)), 1.5, 5),
  nc = Math.ceil(A / cs),
  C = [];
 let sum = 0;
 for (let j = 0; j < nc; j++) {
  for (let i = 0; i < nc; i++) {
   const x = -half + (i + r()) * cs,
    z = -half + (j + r()) * cs,
    u = r();
   if (x > half || z > half) continue;
   const e = Math.min(half - Math.abs(x), half - Math.abs(z)),
    core = sstep(0, edgeW, e),
    c = clearAt(x, z),
    sh = wetMode ? shore(x, z) : 99;
   if (sh < strip(x, z)) continue;
   const rho = (STAND.base + (1 - STAND.base) * core) * cl(1 - STAND.clumpAmount + STAND.clumpAmount * fbm(x / STAND.clumpScale + 3, z / STAND.clumpScale, 33), 0.1, 1) * (1 - STAND.clearCut * c);
   sum += rho;
   C.push({ x, z, u, rho, core, c, sh });
  }
 }
 // ---- sites: height, slope, aspect; only for candidates that can still be picked
 const LMAX = (2.5 * O.trees) / Math.max(sum, 1e-6),
  K = C.filter(q => q.rho * LMAX > q.u);
 let hlo = 1e9,
  hhi = -1e9;
 for (const q of K) {
  q.h = H(q.x, q.z);
  const gx = (H(q.x + 2, q.z) - H(q.x - 2, q.z)) / 4,
   gz = (H(q.x, q.z + 2) - H(q.x, q.z - 2)) / 4;
  q.s = Math.hypot(gx, gz);
  q.nf = sstep(-0.3, 0.3, gz); // slope descends toward -z (north): north-facing
  hlo = Math.min(hlo, q.h);
  hhi = Math.max(hhi, q.h);
 }
 const mix = O.mix;
 const wt = O.weights;
 const CAT = mix === 'custom' ? () => SPECIES.map(k => Math.max(0, +wt?.[k] || 0) / 100) : q => mixWeights(mix, q);
 const gauss = () => Math.sqrt(-2 * Math.log(1 - r() * 0.9999)) * Math.cos(6.2832 * r());
 for (const q of K) {
  q.e = (q.h - hlo) / Math.max(hhi - hlo, 1);
  q.rho *= 1 - sstep(STAND.slopeFrom, STAND.slopeTo, q.s);
  const w = siteWeights(CAT(q), q.c, q.core, wetMode ? 1 - sstep(SHORE.from, SHORE.to, q.sh) : undefined);
  let t = r() * w.reduce((a, v) => a + v, 0),
   sp = KEYS[0];
  for (let j = 0; j < KEYS.length; j++) {
   sp = KEYS[j];
   if ((t -= w[j]) <= 0) break;
  }
  const n = fbm(q.x / AGE_NOISE[0] + AGE_NOISE[1], q.z / AGE_NOISE[0] + AGE_NOISE[2], AGE_NOISE[3]),
   mat = maturity(q.core, q.c, n, gauss());
  q.sp = sp;
  q.mat = mat;
  q.d = spacingOf(sp, mat);
  q.vet = isVeteran(mat, r);
  q.g = gauss();
 }
 // ---- dart throwing in random order against a spatial hash; the acceptance scale (lam) is tuned so the count lands near the request
 const ord = K.map((_, i) => i);
 for (let i = ord.length - 1; i > 0; i--) {
  const j = (r() * (i + 1)) | 0;
  [ord[i], ord[j]] = [ord[j], ord[i]];
 }
 const run = lam => {
  const hash = new Map(),
   out = [];
  for (const idx of ord) {
   const q = K[idx];
   if (Math.min(1, lam * q.rho) <= q.u) continue;
   const ci = Math.floor(q.x / 8),
    cj = Math.floor(q.z / 8);
   let ok = true;
   for (let b = -1; b <= 1 && ok; b++) {
    for (let a = -1; a <= 1 && ok; a++) {
     for (const p of hash.get((ci + a + 128) * 512 + cj + b + 128) ?? []) {
      const m = (q.d + p.d) / 2;
      if ((q.x - p.x) ** 2 + (q.z - p.z) ** 2 < m * m) {
       ok = false;
       break;
      }
     }
    }
   }
   if (!ok) continue;
   const key = (ci + 128) * 512 + cj + 128;
   if (!hash.has(key)) hash.set(key, []);
   hash.get(key).push(q);
   out.push(q);
  }
  return out;
 };
 let lam = (1.3 * O.trees) / Math.max(
   K.reduce((a, q) => a + q.rho, 0),
   1e-6
  ),
  T0 = run(lam);
 for (let it = 0; it < 4 && Math.abs(T0.length - O.trees) > 0.04 * O.trees; it++) {
  lam *= O.trees / Math.max(T0.length, 1);
  T0 = run(lam);
 }
 let P = T0.length > O.trees ? T0.slice(0, O.trees) : T0;
 // ---- camera: score candidate spots (clearing edge, river bank, shore) by the forest ahead, the open ground around and a view of water
 const G10 = new Int16Array(Math.ceil(A / 10) ** 2),
  n10 = Math.ceil(A / 10),
  cell = (x, z) => {
   const i = Math.floor((x + half) / 10),
    j = Math.floor((z + half) / 10);
   return i < 0 || j < 0 || i >= n10 || j >= n10 ? -1 : j * n10 + i;
  };
 P.forEach(q => {
  const c = cell(q.x, q.z);
  if (c >= 0) G10[c]++;
 });
 const cnt = (x, z) => {
  const c = cell(x, z);
  return c < 0 ? 0 : G10[c];
 };
 const spots = [];
 for (let i = 0; i < 40; i++) spots.push([rg(r, [-0.7, 0.7]) * half, rg(r, [-0.7, 0.7]) * half]);
 if (T.river) {
  const R = rpts().filter(p => Math.abs(p[0]) < half - 12 && Math.abs(p[1]) < half - 12);
  for (let i = 0; i < 16 && R.length; i++) {
   const p = R[Math.floor(rg(r, [0.1, 0.9]) * R.length)],
    sg = r() < 0.5 ? -1 : 1,
    d = p[4] + rg(r, [5, 9]);
   spots.push([p[0] + p[2] * sg * d, p[1] + p[3] * sg * d]);
  }
 }
 if (lake) {
  for (let i = 0; i < 14; i++) {
   const a = rg(r, [0, 6.28]),
    d = lake.R * 1.12 + rg(r, [6, 10]);
   spots.push([lake.x + Math.cos(a) * d, lake.z + Math.sin(a) * d]);
  }
 }
 const near = (x, z, R) => P.reduce((n, q) => n + ((q.x - x) ** 2 + (q.z - z) ** 2 < R * R ? 1 : 0), 0);
 let best = null;
 for (const [x, z] of spots) {
  if (Math.abs(x) > half - 8 || Math.abs(z) > half - 8 || slopeAt(x, z) > 0.35 || (wetMode && shore(x, z) < 3.5)) continue;
  const nr = Math.min(near(x, z, 12), 30);
  for (let k = 0; k < 16; k++) {
   const a = (k / 16) * 6.2832,
    fx = Math.cos(a),
    fz = Math.sin(a);
   let F = 0,
    wet = 0;
   for (const d of [10, 18, 28, 40]) {
    for (const l of [-0.3, 0, 0.3]) {
     const px = x + fx * d - fz * d * l,
      pz = z + fz * d + fx * d * l;
     F += Math.min(cnt(px, pz), 40) / (d > 20 ? 1.5 : 1);
     if (wetMode && d < 32 && shore(px, pz) < 0) wet = 1;
    }
   }
   const sc = F - 6 * nr + (wetMode ? 25 * wet : 0) + 8 * clearAt(x, z);
   if (!best || sc > best.sc) best = { sc, x, z, a };
  }
 }
 best ??= { x: 0, z: half * 0.4, a: -1.57, sc: 0 };
 const { x: cx, z: cz, a: ca } = best;
 P = P.filter(q => (q.x - cx) ** 2 + (q.z - cz) ** 2 > 4 * 4);
 const fx = Math.cos(ca),
  fz = Math.sin(ca);
 let foc = 20;
 {
  let bd = 1e9;
  for (const q of P) {
   const dx = q.x - cx,
    dz = q.z - cz,
    d = dx * fx + dz * fz,
    l = Math.abs(dx * -fz + dz * fx);
   if (d > 10 && d < 35 && l < 4 && d < bd) bd = d;
  }
  if (bd < 1e8) foc = bd;
 }
 // ---- layers: species x tile
 let nT = cl(Math.round(A / 130), 1, 3),
  ts = A / nT,
  L;
 const group = () => {
  ts = A / nT;
  L = new Map();
  for (const q of P) {
   const ti = Math.min(nT - 1, Math.floor((q.x + half) / ts)),
    tj = Math.min(nT - 1, Math.floor((q.z + half) / ts)),
    key = q.sp + '|' + ti + '|' + tj;
   if (!L.has(key)) L.set(key, { sp: q.sp, cx: -half + (ti + 0.5) * ts, cz: -half + (tj + 0.5) * ts, T: [] });
   L.get(key).T.push(q);
  }
 };
 group();
 while (L.size > 28 && nT > 1) {
  nT--;
  group();
 }
 const snowV = f1(0.1 + 0.5 * O.snow, 2),
  SEED = Object.fromEntries(KEYS.map((k, i) => [k, 1 + ((seed * 7 + i * 131) % 9000)])),
  COMP = ['E', 'SE', 'S', 'SW', 'W', 'NW', 'N', 'NE'];
 const objs = [],
  used = {},
  dirOf = (x, z) => (nT === 1 || Math.hypot(x, z) < A * 0.12 ? 'C' : COMP[Math.round(Math.atan2(z, x) / (Math.PI / 4) + 8) % 8]);
 for (const sp of KEYS) {
  for (const l of [...L.values()].filter(v => v.sp === sp)) {
   const N = l.T.length,
    con = SP[sp].conifer,
    Vc = Math.min(N, LAYER.variants[con ? 'conifer' : 'broadleaf']),
    EC = N > 4 && Vc > 1 && !con,
    base = SP[sp].name + ' · ' + dirOf(l.cx, l.cz),
    nm = (used[base] = (used[base] ?? 0) + 1) > 1 ? base + ' ' + used[base] : base,
    rk = mul(SEED[sp] * 131 + Math.round(l.cx) * 7 + Math.round(l.cz) * 13);
   const pts = l.T.map(q => {
    let shape = (rk() * Vc) | 0;
    if (EC) {
     shape = (shape & ~1) | (q.core < 0.45 ? 1 : 0);
     if (shape >= Vc) shape -= 2;
    }
    const k = sizeOf(sp, q.mat, q.g, q.vet);
    if (q.mat > 0.4 && rk() < 0.03) shape = 100 + ((rk() * 3) | 0); // dead snag (0-2: no neighbour-leaning one)
    return [
     +(q.x - l.cx).toFixed(2),
     +(q.z - l.cz).toFixed(2),
     +k.toFixed(3),
     +((rk() * 2 - 1) * 0.436).toFixed(3),
     +(rk() * 6.283).toFixed(3),
     +((rk() * 2 - 1) * 0.05).toFixed(4),
     shape,
     +(0.9 + rk() * 0.2).toFixed(3),
     +(0.85 + rk() * 0.3).toFixed(3),
     +(0.9 + rk() * 0.2).toFixed(3)
    ];
   });
   objs.push([
    'trees',
    {
     name: nm,
     preset: SP[sp].preset,
     leaves: con,
     count: N,
     width: f1(ts, 0),
     depth: f1(ts, 0),
     seed: SEED[sp],
     scale: 1,
     vary: 0.25,
     snow: f1(snowV + (con ? LAYER.coniferSnow : 0), 2),
     well: 0.6,
     pts
    },
    [f1(l.cx, 1), 0, f1(l.cz, 1)],
    0
   ]);
  }
 }
 // ---- extras
 const tileOf = (x, z) => [Math.min(nT - 1, Math.floor((x + half) / ts)), Math.min(nT - 1, Math.floor((z + half) / ts))];
 const SC = new Map(); // scatter points per (type, tile)
 const addSc = (type, x, z) => {
  const [ti, tj] = tileOf(x, z),
   key = type + '|' + ti + '|' + tj;
  if (!SC.has(key)) SC.set(key, { type, cx: -half + (ti + 0.5) * ts, cz: -half + (tj + 0.5) * ts, p: [] });
  const s = SC.get(key);
  s.p.push([+(x - s.cx).toFixed(2), +(z - s.cz).toFixed(2)]);
 };
 const props = [];
 const maxProps = Math.min(70, Math.round(P.length / 40) + 4);
 for (const q of P) {
  if (props.length >= maxProps || q.mat < 0.75) continue;
  const t = r();
  if (t > 0.025) continue;
  const a = rg(r, [0, 6.283]),
   d = rg(r, [2.5, 5]),
   x = q.x + Math.cos(a) * d,
   z = q.z + Math.sin(a) * d;
  if (Math.abs(x) > half - 2 || Math.abs(z) > half - 2 || (wetMode && shore(x, z) < strip(x, z)) || (x - cx) ** 2 + (z - cz) ** 2 < 25) continue;
  props.push(['prop', { type: t < 0.014 ? 'fallen log' : 'tree stump', seed: ri(r, [1, 999]), scale: f1(rg(r, [0.8, 1.2])), snow: 0.6 }, [f1(x, 1), 0, f1(z, 1)], f1(rg(r, [0, 6.28]), 2)]);
 }
 // steep ground: outcrops and boulders (from the picked sites, at least 22 m apart); rocks and grass on a coarse jittered grid
 const big = [];
 const st = K.filter(q => q.s > 0.4 && q.s < 1.2);
 for (let i = st.length - 1; i > 0; i--) {
  const j = (r() * (i + 1)) | 0;
  [st[i], st[j]] = [st[j], st[i]];
 }
 for (const q of st) {
  if (big.length >= 12) break;
  if (big.every(b => (b[0] - q.x) ** 2 + (b[1] - q.z) ** 2 > 22 * 22)) big.push([q.x, q.z]);
 }
 for (const [x, z] of big) props.push(['prop', { type: r() < 0.6 ? 'outcrop' : 'boulder', seed: ri(r, [1, 999]), scale: f1(rg(r, [0.8, 1.4])), snow: 0.7 }, [f1(x, 1), 0, f1(z, 1)], f1(rg(r, [0, 6.28]), 2)]);
 const gs = A > 300 ? 12 : 8;
 let nRock = 0,
  nGrass = 0;
 for (let z0 = -half; z0 < half; z0 += gs) {
  for (let x0 = -half; x0 < half; x0 += gs) {
   const x = x0 + r() * gs,
    z = z0 + r() * gs,
    t = r(),
    t2 = r();
   if (wetMode && shore(x, z) < 2) continue;
   const c = clearAt(x, z);
   if (nGrass < 2500 && t2 < c * 0.35) {
    /* clumping: pull each tuft toward one of two clump centres (own hash RNG; the r draws stay exactly as before so seeds do not shift) */
    const gc = mul((Math.round(x * 100) * 73856093) ^ (Math.round(z * 100) * 19349663)),
     cc = [
      [rg(gc, [-2.5, 2.5]), rg(gc, [-2.5, 2.5])],
      [rg(gc, [-2.5, 2.5]), rg(gc, [-2.5, 2.5])]
     ],
     /* Poisson-like gaps: a coarse-cell hash empties ~40% of 3-cell blocks, the rest keep fat clumps with a few strays (hash only, the r draws are unchanged) */
     bh = mul((Math.floor(x / (gs * 2.5)) * 73856093) ^ (Math.floor(z / (gs * 2.5)) * 19349663) ^ 5381),
     bare = bh() < 0.4,
     tc = 0.12 + gc() * 0.3;
    for (let i = 0; i < 6; i++) {
     const ox = rg(r, [-3, 3]),
      oz = rg(r, [-3, 3]),
      k = i % 2,
      tight = i < 5 ? tc : 1;
     if (bare && i < 5) continue;
     if (!bare && i === 5 && gc() < 0.5) continue;
     addSc('dry grass', x + cc[k][0] * (1 - tight) + ox * tight, z + cc[k][1] * (1 - tight) + oz * tight);
    }
    nGrass += 6;
   }
   if (nRock < 400 && t < 0.06 + 0.8 * sstep(0.22, 0.5, slopeAt(x, z))) {
    for (let i = 0, n = ri(r, [3, 7]); i < n; i++) addSc('rocks', x + rg(r, [-2, 2]), z + rg(r, [-2, 2]));
    nRock += 5;
   }
  }
 }
 if (T.river) {
  const R = rpts();
  for (let i = 0; i < R.length; i += 2) {
   if (r() > 0.6) continue;
   const p = R[i],
    sg = r() < 0.5 ? -1 : 1;
   for (let k = 0, n = ri(r, [3, 6]); k < n; k++) {
    const d = p[4] + 0.5 + r() * 2.5,
     x = p[0] + p[2] * sg * d + rg(r, [-0.8, 0.8]),
     z = p[1] + p[3] * sg * d + rg(r, [-0.8, 0.8]);
    if (Math.abs(x) < half && Math.abs(z) < half) addSc('reeds', x, z);
   }
  }
 }
 const COL = { 'dry grass': '#4f4536', rocks: '#5d5a55', reeds: '#7a6c55' },
  SCN = { 'dry grass': 'Dry grass', rocks: 'Rocks', reeds: 'Reeds' };
 for (const s of SC.values()) {
  objs.push([
   'scatter',
   { name: SCN[s.type] + ' · ' + dirOf(s.cx, s.cz), type: s.type, count: s.p.length, width: f1(ts, 0), depth: f1(ts, 0), seed: ri(r, [1, 999]), scale: s.type === 'rocks' ? 0.7 : 1.1, snow: s.type === 'rocks' ? 0.8 : 0.3, color: COL[s.type], pts: s.p },
   [f1(s.cx, 1), 0, f1(s.cz, 1)],
   0
  ]);
 }
 objs.push(...props);
 // ---- mood: a foggy grove for the dark woods, a thin mist for the light ones; the fog never thins below what hides the map edge
 const MX = MIXES[mix],
  dark = MX.dark || Object.entries(MX.darkAt ?? {}).some(([k, v]) => wt[k] >= v),
  m = M[MIXJ.moods[dark ? 'dark' : 'light']],
  sky = SKY[m.sky],
  art = pk(r, m.art),
  s = {
   terrain: T,
   sky: { top: sky[0], bottom: sky[1] },
   sun: { elev: f1(rg(r, m.sun[0]), 1), azim: ri(r, [0, 359]), intensity: f1(rg(r, m.sun[1])) },
   fog: { density: Math.max(f1(rg(r, m.fog[0]), 4), 0.006), height: ri(r, m.fog[1]), pockets: ri(r, m.fog[2]), color: sky[2], glow: f1(rg(r, [1.2, 1.9])) },
   cam: { focal: ri(r, [35, 50]), fStop: f1(rg(r, [4, 8]), 1), aspect: '3:2', af: false, focus: f1(foc, 1), eye: 1.7 },
   art: { preset: art }
  };
 // weather and time of day override the mood's fog and sun
 const WX = WEATHER[O.weather],
  SU = SUN[O.sun];
 if (WX) {
  s.fog.density = f1(rg(r, WX.fog), 4);
  s.sun.intensity = f1(Math.min(2, s.sun.intensity * WX.sun));
 }
 if (SU) Object.assign(s.sun, { elev: f1(rg(r, SU.elev), 1), intensity: SU.intensity, color: SU.color });
 if (O.weather === 'snowfall' || (O.weather === 'auto' && O.snow > 0.85)) s.snowfall = { on: true, count: ri(r, [5000, 9000]), size: f1(rg(r, [0.006, 0.009]), 4), area: ri(r, [35, 50]), streak: f1(rg(r, [0.1, 0.3])) };
 // cam heights are relative to the ground (applyState adds H)
 return { u: 2, mood: 'random forest', s, cam: [f1(cx, 1), 1.7, f1(cz, 1), f1(cx + fx * 28, 1), 2.1, f1(cz + fz * 28, 1)], objs, info: { trees: P.length, props: props.length, scatter: [...SC.values()].reduce((a, v) => a + v.p.length, 0), layers: objs.filter(o => o[0] === 'trees').length } };
}
