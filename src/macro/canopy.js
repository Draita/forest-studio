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
// Matérn II survival of a passed candidate: every candidate within d blocks, priorities uniform, ~q = LAM pi d^2 rivals on the grid
const KN = 1.2; // the grid jitter blocks less than a Poisson field: fitted against chunkTrees (tools/graph/macro-forest-check.mjs)
const keep = d => 1 / (1 + LAM * Math.PI * d * d * 0.86 * (d < 2.6 ? 0.15 + 0.85 * (d / 2.6) ** 2 : 1)); // under 2.6 m the 2 m candidate grid cannot place rivals that close: fewer block (the stand boost packs closed stands to 1.5-2.5 m) // d x (0.85 + 0.15 matN), matN ~ 0.5 on average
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
  n = LAM * p * keep(d * dsc) * grp * KN,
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
