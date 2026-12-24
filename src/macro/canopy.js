// Far canopy (plan 4b far tier, 4c): the expected forest at a point from the analytic density field of trees.js, no tree lists.
// Pure (no three.js, no DOM). The macro chunks bake canopyCol into their far colour (chunks.js), so the far tier costs no draws.
// The density p, the treeline fade and the contrast edges repeat chunkTrees' rules term for term; Matérn II is taken in expectation.
import { SP, SPECIES, FAR, vn } from '../gen/forest.js';
import SPZ from './presets/species.json' with { type: 'json' };
import REG from './presets/regions.json' with { type: 'json' };
import { cl, ss, fbm, clump, meadow, shelter, standLite, standFull, standBoost } from './trees.js';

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
 const mk = ss(2, 5.5, water) * (1 - ss(0.75, 0.85, slope)) * (1 - ss(0.4, 0.7, S.rock(x, z))) * (1 - ss(0.3, 0.6, S.avalanche(x, z)));
 let pn = c;
 if (wt) pn *= 1 - DIS.windthrow.cut * ss(DIS.windthrow.band[0], DIS.windthrow.band[1], fbm((Math.cos(windDir) * x + Math.sin(windDir) * z) / DIS.windthrow.along, (-Math.sin(windDir) * x + Math.cos(windDir) * z) / DIS.windthrow.across, 83 + s));
 if (burn) pn *= DIS.burnDensity;
 const cvo = [0],
  shl = shelter(S, x, z, alt, TL, slope, cvo),
  [, dpatch, gl] = standLite(x, z, s, !!world.noClump, [0, 0, 0]),
  extra = standFull(S, x, z, s, !!world.noClump, TL, aT, slope, cvo[0], false, dpatch, gl, [0, 0, 0, 0])[0],
  [boost, dsc] = world.noClump ? [1, 1] : standBoost(c * dpatch * (1 - 0.97 * gl)),
  p = cl(cover * pn * R.density * zf * mk * (1 - mead) * shl * extra * boost, 0, 1),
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
/* the crown colour of a canopy (con, snag shares) */
export const crownOf = c => mixc(mixc(CROWNS.brd, CROWNS.con, c.con), CROWNS.sng, c.snag);
/* the ground colour g (the macro vertex tint, a snow-material multiplier ~1) under the canopy c, returned as a new array */
export function canopyCol(c, g) {
 return mixc(g, crownOf(c), c.cover);
}

/* ---- the canopy map: canopyAt on a grid of the whole macro world (one RGBA8 texture, chunks.js packs it with the sun-shadow grid: R = shadow, G = cover, B = conifer share, A = snag share).
   The far tiers read it per pixel (a stand's edge, a glade of 20 m show up) where the per-vertex bake of the chunks (cells of 40-150 m) smeared them. CELL 8 m, N x N texels over [-HALF, HALF) in macro coordinates. */
export const CM = { N: 1250, CELL: 8, HALF: 5000, STRIDE: 5 };
/* a job that fills data (Uint8Array N x N x 4, channel R left alone): first one canopyAt per 5 x 5 texels (the block takes it, a 40 m picture in ~0.2 s), then every texel.
   step(ms) works for ms and returns the share done 0..1 (1 = finished). world.wx / wz: macro coordinates minus them are the sampler's scene coordinates. */
export function canopyJob(world, S, data, g = CM) {
 const { N, CELL, HALF, STRIDE } = g, NB = Math.ceil(N / STRIDE), wx = world.wx ?? 0, wz = world.wz ?? 0;
 let k = 0, phase = 0;
 const put = (i, j, c) => {
  const o = (j * N + i) * 4;
  data[o + 1] = Math.round(c.cover * 255);
  data[o + 2] = Math.round(c.con * 255);
  data[o + 3] = Math.round(c.snag * 255);
 };
 const top = world.treeline + TLZ.fade[1] + ALT.wobble + ALT.treelineWobble + ALT.aspect, NONE = { cover: 0, con: 0, snag: 0 };
 /* above the treeline's fade (and its wobbles) canopyAt is zero: the altitude test alone skips those texels (half the world) */
 const at = (i, j) => {
  const x = -HALF + (i + 0.5) * CELL - wx, z = -HALF + (j + 0.5) * CELL - wz;
  return S.alt(x, z) > top ? NONE : canopyAt(world, S, x, z);
 };
 return {
  get done() { return phase === 2; },
  step(ms) {
   const t0 = performance.now();
   while (phase < 2 && performance.now() - t0 < ms) {
    for (let n = 0; n < 64 && phase < 2; n++) {
     if (phase === 0) {
      const a = k % NB, b = (k / NB) | 0, c = at(Math.min(N - 1, a * STRIDE + 2), Math.min(N - 1, b * STRIDE + 2));
      for (let j = b * STRIDE; j < Math.min(N, b * STRIDE + STRIDE); j++) for (let i = a * STRIDE; i < Math.min(N, a * STRIDE + STRIDE); i++) put(i, j, c);
      if (++k === NB * NB) (phase = 1), (k = 0);
     } else {
      put(k % N, (k / N) | 0, at(k % N, (k / N) | 0));
      if (++k === N * N) phase = 2;
     }
    }
   }
   return phase === 2 ? 1 : phase === 0 ? (0.05 * k) / (NB * NB) : 0.05 + (0.95 * k) / (N * N);
  }
 };
}
