// Far canopy (plan 4b far tier, 4c): the expected forest at a point from the analytic density field of trees.js, no tree lists.
// Pure (no three.js, no DOM). The macro chunks bake canopyCol into their far colour (chunks.js), so the far tier costs no draws.
// The density p, the treeline fade and the contrast edges repeat chunkTrees' rules term for term; Matérn II is taken in expectation.
import { SP, SPECIES, FAR, vn } from '../gen/forest.js';
import SPZ from './presets/species.json' with { type: 'json' };
import REG from './presets/regions.json' with { type: 'json' };
import { cl, ss, fbm, clump, meadow, shelter, standLite, standFull, standBoost, beltAt, groundOk, trackAt, slopeSm, BELT } from './trees.js';

const ZN = SPZ.zones,
 ALT = SPZ.altitude,
 TLZ = SPZ.treeline,
 DIS = REG.effect,
 LAM = 1 / 4, // candidates per m2 (one per 2 m cell)
 dOf = n => SP[n].d[0] * 0.5 + SP[n].d[1] * 0.5,
 conOf = n => (SP[n].conifer ? 1 : 0),
 /* mean spacing and conifer share of each zone mix (the mix lists are cumulative cutoffs) */
 mixStats = m => {
  let lo = 0,
   d = 0,
   c = 0;
  for (const [n, hi] of m) {
   const w = Math.min(hi, 1) - lo;
   d += w * dOf(n);
   c += w * conOf(n);
   lo = Math.min(hi, 1);
  }
  return [d, c];
 },
 LOW = mixStats(ZN.low.mix),
 MID = mixStats(ZN.mid),
 HIGH = [dOf(ZN.high.species), conOf(ZN.high.species)],
 BURN = [dOf(ZN.burn.species), conOf(ZN.burn.species)];
/* Matérn II survival of a passed candidate with spacing d on the jittered 2 m candidate grid, simulated (60000 draws per row): [d, share]. A formula fitted at 2.5-7 m was up to 17 % off
   in closed stands, whose spacing the stand boost shrinks */
const KT = [[0, 1], [1, 0.8551], [1.25, 0.7419], [1.5, 0.6063], [1.75, 0.4731], [2, 0.3578], [2.25, 0.2732], [2.5, 0.2189], [2.75, 0.1726], [3, 0.1472], [3.5, 0.1074], [4, 0.0794], [4.5, 0.0639], [5, 0.0515], [6, 0.0355], [7, 0.0264], [8, 0.0203]];
const keep = d => {
 let i = 0;
 while (i < KT.length - 2 && KT[i + 1][0] < d) i++;
 const [a, b] = [KT[i], KT[i + 1]];
 return Math.max(0.01, a[1] + ((b[1] - a[1]) * (d - a[0])) / (b[0] - a[0]));
};
/* mean survival of a mix at a spacing factor f (standBoost's second value), over each species' spacing range (x 0.925: chunkTrees' 0.85 + 0.15 matN, matN ~ 0.5): a table over f = 0.5 .. 1 */
const NF = 20,
 keepRow = m => {
  const row = new Float64Array(NF + 1);
  for (let k = 0; k <= NF; k++) {
   let lo = 0;
   for (const [n, hi] of m) {
    const w = Math.min(hi, 1) - lo, [d0, d1] = SP[n].d;
    for (let q = 0; q < 16; q++) row[k] += (w / 16) * keep((d0 + ((d1 - d0) * (q + 0.5)) / 16) * 0.925 * (0.5 + (0.5 * k) / NF));
    lo = Math.min(hi, 1);
   }
  }
  return row;
 },
 KLOW = keepRow(ZN.low.mix),
 KMID = keepRow(ZN.mid),
 KHIGH = keepRow([[ZN.high.species, 1]]),
 KBURN = keepRow([[ZN.burn.species, 1]]),
 KKRUM = keep(TLZ.krumSpacing),
 at = (row, f) => {
  const t = cl((f - 0.5) * 2 * NF, 0, NF), i = Math.min(NF - 1, Math.floor(t));
  return row[i] + (row[i + 1] - row[i]) * (t - i);
 };
// crown radius as a share of the spacing, and how much more of the ground a low view hides than a top view
export const CROWN = 0.45,
 VIEW = 5;

/* pre = { alt, slope, aspect } at (x, z) when the caller has them (the chunk build does: its heights and normals), else read from S.
   { n: trees per m2, cover: 0..1 share of the ground hidden by crowns from a low far view, con: conifer share, snag: snag share } */
export function canopyAt(world, S, x, z, pre) {
 const { seed, cover, treeline: TL, windDir = 0 } = world,
  s = seed & 0xffff,
  c = world.noClump ? 1 : clump(x, z, s),
  mead = meadow(x, z, s),
  R = S.region(x, z),
  alt = pre ? pre.alt : S.alt(x, z),
  slope = pre ? pre.slope : S.slope(x, z),
  burn = R.kind === 'burn' && R.disturbance > DIS.threshold,
  wt = R.kind === 'windthrow' && R.disturbance > DIS.threshold,
  water = S.water(x, z),
  wob = ALT.wobble * vn(x / ALT.wobbleScale, z / ALT.wobbleScale, s + 5),
  aEff = alt + ALT.aspect * Math.cos(((pre ? pre.aspect : S.aspect(x, z)) * Math.PI) / 180) * Math.min(1, slope / ALT.aspectSlope) + wob,
  aT = aEff + ALT.treelineWobble * vn(x / ALT.treelineWobbleScale, z / ALT.treelineWobbleScale, s + 9) - wob,
  kr = ss(TL + TLZ.edge[0], TL + TLZ.edge[1], aT),
  fade = 1 - ss(TL + TLZ.fade[0], TL + TLZ.fade[1], aT),
  zf = 1 - kr + kr * TLZ.krummholz * fade;
 if (zf <= 0) return { n: 0, cover: 0, con: 0, snag: 0 };
 // species shares (pickSpecies in expectation); alder is broadleaf like the low mix, so it only moves the water edge a little
 const pLow = 1 - ss(ZN.low.band[0], ZN.low.band[1], aEff),
  pHigh = Math.min(ss(ZN.high.band[0], ZN.high.band[1], aEff), 1 - pLow),
  pMid = 1 - pLow - pHigh,
  pB = burn ? ZN.burn.odds : 0,
  kShare = (kr * TLZ.krummholz * fade) / zf,
  sh = (a, b) => (1 - kShare) * ((1 - pB) * (pLow * LOW[a] + pMid * MID[a] + pHigh * HIGH[a]) + pB * BURN[a]) + kShare * b;
 const d = sh(0, TLZ.krumSpacing),
  con = sh(1, 1);
 const bb = world.noClump ? 0 : beltAt(x, z, s, Math.cos(((pre ? pre.aspect : S.aspect(x, z)) * Math.PI) / 180)),
  slm = world.noClump ? slope : slopeSm(S, x, z),
  mk = groundOk(water, slm, S.rock(x, z), S.avalanche(x, z), bb, false, world.noClump ? 0 : trackAt(x, z, s, pre ? pre.aspect : S.aspect(x, z), slm));
 let pn = Math.max(c, BELT.c * bb);
 if (wt) pn *= 1 - DIS.windthrow.cut * ss(DIS.windthrow.band[0], DIS.windthrow.band[1], fbm((Math.cos(windDir) * x + Math.sin(windDir) * z) / DIS.windthrow.along, (-Math.sin(windDir) * x + Math.cos(windDir) * z) / DIS.windthrow.across, 83 + s));
 if (burn) pn *= DIS.burnDensity;
 const cvo = [0],
  shl = shelter(S, x, z, alt, TL, slope, cvo, bb),
  [, dpatch, gl] = standLite(x, z, s, !!world.noClump, [0, 0, 0]),
  glB = gl * (1 - BELT.gl * bb),
  extra = standFull(S, x, z, s, !!world.noClump, TL, aT, slope, cvo[0], false, dpatch, glB, [0, 0, 0, 0])[0],
  [boost, dsc] = world.noClump ? [1, 1] : standBoost(Math.max(c * dpatch * (1 - 0.97 * gl), bb * BELT.q * (1 - 0.97 * glB))),
  p = cl(cover * pn * R.density * zf * mk * (1 - mead * (1 - BELT.soft * bb)) * shl * extra * boost * (1 + (BELT.dens - 1) * bb), 0, 1),
  /* birch groups: 35 % of the survivors in clear stands (burn or pn x density < 0.3) bring 2 or 4 birches */
  grp = burn || pn * R.density < 0.3 ? 1 + 0.35 * 3 * (1 - kShare) : 1,
  kp = (1 - kShare) * ((1 - pB) * (pLow * at(KLOW, dsc) + pMid * at(KMID, dsc) + pHigh * at(KHIGH, dsc)) + pB * at(KBURN, dsc)) + kShare * KKRUM,
  n = LAM * p * kp * grp,
  r = CROWN * d * (1 - 0.6 * kShare);
 return { n, cover: 1 - Math.exp(-VIEW * n * Math.PI * r * r), con, snag: burn ? 0.15 : 0 };
}

// far crown colours as the mid-tier silhouettes draw them (gen/forestSpecies.json far.color), with their snow patches (~20 % of a conifer, more on bare crowns)
const SNOW = [0.8, 0.84, 0.9],
 mixc = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t),
 DEF = { con: mixc(FAR.color[0], SNOW, 0.18), brd: mixc(FAR.color[1], SNOW, 0.3), sng: FAR.color[3] };
/* the crown colours in use: DEF until the mid tier has bakes of the window's own trees, then their mean albedo per kind (forest.js), so the far canopy
   and the ring match the impostors in tone. setCrowns(null) goes back to DEF; onCrowns(f) runs f after a change (the chunk and ring uniforms) */
export const CROWNS = { ...DEF };
const subs = [];
export const onCrowns = f => subs.push(f);
export function setCrowns(c) {
 const n = { ...DEF, ...c };
 if (Object.keys(DEF).every(k => n[k].every((v, i) => Math.abs(v - CROWNS[k][i]) < 1e-3))) return;
 Object.assign(CROWNS, n);
 subs.forEach(f => f(CROWNS));
}
/* the crowns as they read from the air: the bakes' mean carries the snow of every view, straight down included, and came out at 0.2-0.3, where the impostors' own pixels sit at 0.05-0.08 (the stands of a Live picture): a pale
   grey-green moss next to dark trees. The snow share s that leaves the bare crown at the luminance LUM[k] is taken out of the colour (c = (1 - s) bare + s SNOW); a darker bake stays as it is. The hue is
   pulled 60 % of the way to HUE, as a warm bake with its white taken out turns olive: blue-green for needles through a kilometre of air, grey for bare twigs */
const LUM = { con: 0.07, brd: 0.13, sng: 0.09 }, HUE = { con: [0.62, 1.08, 1.2], brd: [1, 1, 1], sng: [1, 1, 1] }, lumOf = c => 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
export const farCrown = C => Object.fromEntries(Object.keys(LUM).map(k => {
 const c = C[k], L = lumOf(c), s = Math.max(0, (L - LUM[k]) / (lumOf(SNOW) - LUM[k])), b = c.map((v, i) => Math.max(0.35 * LUM[k], (v - s * SNOW[i]) / (1 - s))), l = lumOf(b), t = Math.min(l, LUM[k]);
 return [k, b.map((v, i) => t * (0.4 * v / l + 0.6 * HUE[k][i]))];
}));
/* the crown colour of a canopy (con, snag shares) */
export const crownOf = (c, C = CROWNS) => mixc(mixc(C.brd, C.con, c.con), C.sng, c.snag);
/* the ground colour g (the macro vertex tint, a snow-material multiplier ~1) under the canopy c (C: other crown colours, farCrown), returned as a new array */
export function canopyCol(c, g, C) {
 return mixc(g, crownOf(c, C), c.cover);
}

/* ---- the canopy map: canopyAt on a grid of the whole macro world (one RGBA8 texture, chunks.js packs it with the sun-shadow grid: R = shadow, G = cover, B = conifer share, A = snag share).
   The far tiers read it per pixel (a stand's edge, a glade of 20 m show up) where the per-vertex bake of the chunks (cells of 40-150 m) smeared them. CELL 8 m, N x N texels over [-HALF, HALF) in macro coordinates. */
export const CM = { N: 1250, CELL: 8, HALF: 5000, STRIDE: 5 };
/* rows j0 .. j1 of the map at every st-th texel: Uint8Array of (cover, conifer share, snag share); pure, runs in the chunk workers (forestWorker.js). world.wx / wz: macro coordinates minus them are the
   sampler's scene coordinates */
export function canopyRows(world, S, st, j0, j1, g = CM) {
 const { N, CELL, HALF } = g, n = Math.ceil(N / st), o = new Uint8Array(n * (j1 - j0) * 3), wx = world.wx ?? 0, wz = world.wz ?? 0;
 /* above the treeline's fade (and its wobbles) canopyAt is zero: the altitude test alone skips those texels */
 const top = world.treeline + TLZ.fade[1] + ALT.wobble + ALT.treelineWobble + ALT.aspect;
 for (let j = j0, q = 0; j < j1; j++) for (let i = 0; i < n; i++, q += 3) {
  const x = -HALF + (i + 0.5) * st * CELL - wx, z = -HALF + (j + 0.5) * st * CELL - wz;
  if (S.alt(x, z) > top) continue;
  const c = canopyAt(world, S, x, z);
  o[q] = Math.round(c.cover * 255); o[q + 1] = Math.round(c.con * 255); o[q + 2] = Math.round(c.snag * 255);
 }
 return o;
}
/* the map's work list for data (Uint8Array N x N x 4, channel R left alone): q = [st, j0, j1] pieces, first the whole map at 40 m (put() spreads it bilinearly), then strips of every texel; left = pieces not back yet */
export function canopyJob(data, g = CM) {
 const { N, STRIDE } = g, n = Math.ceil(N / STRIDE), q = [[STRIDE, 0, n]];
 for (let j = 0; j < N; j += 25) q.push([1, j, Math.min(N, j + 25)]);
 return {
  q, left: q.length, dirty: false,
  put(st, j0, r) {
   if (st === 1) for (let k = 0, o = j0 * N * 4; k < r.length; k += 3, o += 4) (data[o + 1] = r[k]), (data[o + 2] = r[k + 1]), (data[o + 3] = r[k + 2]);
   else for (let j = 0; j < N; j++) {
    const v = Math.min(n - 1.001, Math.max(0, (j + 0.5) / st - 0.5)), b = v | 0, fz = v - b;
    for (let i = 0; i < N; i++) {
     const u = Math.min(n - 1.001, Math.max(0, (i + 0.5) / st - 0.5)), a = u | 0, fx = u - a, p = (b * n + a) * 3, o = (j * N + i) * 4;
     for (let c = 0; c < 3; c++) data[o + 1 + c] = (r[p + c] * (1 - fx) + r[p + 3 + c] * fx) * (1 - fz) + (r[p + n * 3 + c] * (1 - fx) + r[p + n * 3 + 3 + c] * fx) * fz + 0.5;
    }
   }
   this.left--;
   this.dirty = true;
  }
 };
}
export const CMJ = { job: null, gen: 0 }; /* the running job: chunks.js starts it, forest.js hands its pieces to the workers */
