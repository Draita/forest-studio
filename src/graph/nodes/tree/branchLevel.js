/*
 * tree/branchLevel - one level of branches: points along every curve of level-1 (rings = whorls, spiral, opposite, alternate, random), each grown as a momentum-walk curve.
 * Points on Curve + Grow Curve fused, so the Whorls / Pine / Oak groups need one node per level. Reads the silhouette (tree/silhouette) from the trunk when present.
 * length: metres (0 = lengthRel of the tree height) times the silhouette; childRatio > 0 instead sizes a child from its parent (parent length x ratio x (1 - shorten t)).
 * Irregularity (gen/trees.js, all 0 = off): skipRing = chance a whole whorl is missing, sparseRing = chance a whorl keeps only 1-2 limbs, dropLimb = chance a single limb is missing, tiers = length swing of tiers up the trunk (amplitude, tierFreq waves per tree height, random phase per tree),
 * sectors = azimuth sector gaps (limbs where a two-wave pattern, random per tree, rises above 1 - sectors are left out) and lopsided lobes (asymmetry).
 * bend: the branch curve, a side view of the average limb (x along the limb 0..1, y = rise: 0.5 level, 1 = up one limb length); set, it replaces gravity / gravityTop / tipUp (bendK = how hard limbs follow it).
 * rules: range adjustments (Shape mode): limbs between two heights (m) or compass headings (deg, the tree's frame) turn up by lift deg, grow length x, thin to density.
 * droopVar: how far the sag follows growConifer: a droopiness per tree, a spread per limb, and long limbs bowing more than short ones (0 = every limb gets the same gravity). shoots: up to n shorter limbs between two whorls.
 * mask: azimuth sector (deg), height range and radius of the branch heading that may carry a branch.
 */
import { defineNode, num, int, enumOf, bool, region, curve1d, rules } from '../../core/define.js';
import { T } from '../../core/types.js';
import { mul, sstep } from '../../../lib/util.js';
import { toList, fromList, pointsAlong, growWalk, jit, lvOf, treeVar } from '../../lib/curves.js';

export default defineNode({
 id: 'tree.branchLevel',
 title: 'Branch Level',
 domain: 'tree',
 version: 1,
 cost: 'slow',
 inputs: {
  parents: T.Curves,
  level: int(1, { min: 1, max: 5 }),
  mode: enumOf(['rings', 'spiral', 'opposite', 'alternate', 'random'], 'rings'),
  count: int(5, { min: 1, max: 12 }),
  spacing: num(0.6, { min: 0.1, max: 3, unit: 'm' }),
  offset: num(137.5, { min: 0, max: 360, unit: '°' }),
  start: num(0.15, { min: 0, max: 1 }),
  end: num(1, { min: 0, max: 1 }),
  angle: num(95, { min: 0, max: 180, unit: '°' }),
  angleTop: num(55, { min: 0, max: 180, unit: '°' }),
  angleJitter: num(12, { min: 0, max: 60, unit: '°' }),
  length: num(0, { min: 0, max: 30, unit: 'm' }),
  lengthRel: num(0.29, { min: 0.01, max: 1 }),
  childRatio: num(0, { min: 0, max: 1.2 }),
  shorten: num(0.55, { min: 0, max: 0.95 }),
  variation: num(0.35, { min: 0, max: 0.8 }),
  asymmetry: num(0.25, { min: 0, max: 0.6 }),
  segment: num(0.28, { min: 0.05, max: 1, unit: 'm' }),
  momentum: num(0.5, { min: 0, max: 1 }),
  wander: num(0.1, { min: 0, max: 1 }),
  gravity: num(-0.12, { min: -0.4, max: 0.4 }),
  gravityTop: num(-0.03, { min: -0.4, max: 0.4 }),
  tipUp: num(0.12, { min: -0.3, max: 1 }),
  kink: num(0.1, { min: 0, max: 0.5 }),
  flat: num(0, { min: 0, max: 1 }),
  stubs: int(0, { min: 0, max: 8 }),
  useMask: bool(false),
  mask: region(),
  treeVar: num(0, { min: 0, max: 1 }),
  skipRing: num(0, { min: 0, max: 0.5 }),
  sparseRing: num(0, { min: 0, max: 0.5 }),
  dropLimb: num(0, { min: 0, max: 0.5 }),
  tiers: num(0, { min: 0, max: 0.6 }),
  tierFreq: num(2.5, { min: 0.5, max: 8 }),
  sectors: num(0, { min: 0, max: 1 }),
  droopVar: num(0, { min: 0, max: 1 }),
  shoots: int(0, { min: 0, max: 4 }),
  bend: curve1d([]),
  bendK: num(0.6, { min: 0, max: 1 }),
  rules: rules()
 },
 outputs: { curves: T.Curves },
 run(i, ctx) {
  const r = ctx.rng;
  const list = toList(i.parents);
  const nb = list.length;
  const pts = pointsAlong(list, { level: i.level - 1, mode: i.mode, count: i.count, spacing: i.spacing, offset: i.offset, start: i.start, end: i.end, angle: i.angle, angleTop: i.angleTop, angleJitter: i.angleJitter, useMask: i.useMask, mask: i.mask, skipRing: i.skipRing, sparseRing: i.sparseRing, dropLimb: i.dropLimb, shoots: i.shoots, rules: i.rules?.list, max: 700 }, r);
  const n = ctx.budget.take(pts.n);
  const asA = r() * 6.283;
  const wide = treeVar(ctx.seed, i.treeVar).wide;
  const rq = mul((ctx.seed | 0) * 6151 + i.level * 977 + 5);
  const tp = [(0.5 + rq()) * i.tiers, rq() * 6.283, (0.6 + 0.8 * rq()) * i.tierFreq];
  const sp = [rq() * 6.283, rq() * 6.283, rq() * 6.283, rq() * 6.283];
  const dT = 0.5 + 0.65 * rq();
  const sec = (a, y) => 0.6 * Math.sin(2 * a + sp[0] + 2 * y) + 0.4 * Math.sin(3 * a + sp[1] - 3 * y);
  for (let q = 0; q < n; q++) {
   const par = list[Math.round(pts.attrs.parent[q])];
   const Hh = par.at.height || 0;
   const t = pts.attrs.t[q];
   const u = pts.attrs.u[q];
   const dir = [pts.N[3 * q], pts.N[3 * q + 1], pts.N[3 * q + 2]];
   const az = Math.atan2(dir[2], dir[0]);
   let len;
   if (i.childRatio > 0) len = pts.attrs.len[q] * i.childRatio * (1 - i.shorten * t);
   else len = (i.length > 0 ? i.length : i.lengthRel * wide * (Hh || pts.attrs.len[q])) * pts.attrs.sil[q];
   if (i.sectors > 0 && sec(az, u) > 1 - i.sectors) continue;
   if (i.tiers > 0) len *= 1 + tp[0] * Math.sin(((pts.P[3 * q + 1] / (Hh || 1)) * tp[2]) * 6.283 + tp[1]);
   len *= jit(r, 1 - i.variation, 1 + i.variation * 0.7) * (1 + i.asymmetry * Math.cos(az - asA));
   len = Math.max(len, 0.1);
   const p0 = [pts.P[3 * q], pts.P[3 * q + 1], pts.P[3 * q + 2]];
   const lh = len / (Hh || 1);
   const g = (i.gravity + (i.gravityTop - i.gravity) * u) * (i.droopVar > 0 ? 1 + i.droopVar * (dT * jit(rq, 0.6, 1.4) * Math.min(1.6, 0.6 + lh / 0.2) * (1 + 0.6 * sstep(0.08, 0.24, lh)) - 1) : 1);
   const walk = growWalk(r, p0, dir, len, { seg: i.segment, momentum: i.momentum, wander: i.wander, gravity: g, tipUp: i.tipUp * (0.4 + 0.6 * u), kink: i.kink, flat: i.flat, minY: 0.07, bend: i.bend?.pts?.length > 1 ? i.bend : null, bendK: i.bendK });
   list.push({ pts: walk, rr: walk.map(() => 0), par: Math.round(pts.attrs.parent[q]), t, at: { level: i.level, age: (par.at.age || 0) + 1, height: Hh }, pa: {} });
  }
  /* old snapped-off stubs on the lower trunk: short, dead, thin */
  for (let s = 0; s < i.stubs; s++) {
   const par = list.findIndex((b, bi) => bi < nb && lvOf(b) === i.level - 1);
   if (par < 0) break;
   const b = list[par];
   const cb = b.at.crownBase || 0;
   const y = jit(r, 0.4, Math.max(0.6, cb));
   const t = Math.min(1, y / Math.max(b.pts[b.pts.length - 1][1], 0.1));
   const az = r() * 6.283;
   const p0 = b.pts[Math.min(b.pts.length - 1, Math.round(t * (b.pts.length - 1)))];
   const el = jit(r, -0.4, 0.1);
   const d = [Math.cos(el) * Math.cos(az), Math.sin(el), Math.cos(el) * Math.sin(az)];
   const walk = growWalk(r, p0, d, jit(r, 0.06, 0.3), { seg: 0.1, momentum: 0.6, wander: 0.1, gravity: -0.1 });
   list.push({ pts: walk, rr: walk.map(() => 0), par, t, at: { level: i.level, age: 1, height: b.at.height || 0, dead: 1, brk: 1 }, pa: {} });
  }
  return { curves: fromList(list) };
 },
 examples: [{ params: {}, inputs: {}, expect: o => (o.curves.count === 0 ? true : 'no parents, no children') }]
});
