// Macro tree placement: pure (no three.js, no DOM), runs in Node and a Worker. See docs/giant-forest-plan.md 4a-4c, G3, G9.
// Matern type II thinning on a global 2 m candidate grid. Every candidate blocks; it survives if it passes the density test p
// and no higher-priority candidate lies within its own species spacing. Local rule: chunks agree with no shared state.
import { vn, SP, SPECIES } from '../gen/forest.js';
import { mul } from '../lib/util.js';
import SPZ from './presets/species.json' with { type: 'json' };
import REG from './presets/regions.json' with { type: 'json' };
import FORMS from '../gen/treeForms.json' with { type: 'json' };

const cl = (v, a, b) => Math.min(b, Math.max(a, v));
const ss = (a, b, x) => {
 const t = cl((x - a) / (b - a), 0, 1);
 return t * t * (3 - 2 * t);
};
const fr = v => v - Math.floor(v);
const fbm = (x, z, s) => vn(x, z, s) * 0.65 + vn(x * 2.1 + 7, z * 2.1, s + 1) * 0.35;
const TAU = Math.PI * 2;
export const ROW = 8; // [x, y, z, yaw, scale, shape, species, flags]; y = S.M (relative height)
export const FLAG = { VET: 1, SNAG: 2, KRUM: 4, BIRCH_GROUP: 8, WIDE: 16 };
export const SHAPES_PER_SPECIES = 3; // shape = species * 3 + 0..2; snag shapes are 15 and 16; 17 = open grown spruce, 18 = young spruce (gen/treeForms.json): 19 shapes in all
export const SHAPE_OPEN = FORMS.open.shape,
 SHAPE_YOUNG = FORMS.young.shape;
export const variantOf = shape => (shape === SHAPE_OPEN ? FORMS.open.variant : shape === SHAPE_YOUNG ? FORMS.young.variant : shape % SHAPES_PER_SPECIES); // the shape's index in its window layer (pts[6])
export const SLEND = yi => 0.88 + 0.24 * fr(yi * 0.6180339 + 0.31); // slenderness of a tree from its quantised yaw (0-511): the width factor of its crown, the same in the chunk instances, the impostors and the window layers
export const LEAN = yi => (fr(yi * 0.5698402909 + 0.43) - 0.5) * 0.1; // the lean of a tree in rad (+-2.9 deg) towards (-sin yaw, cos yaw), yaw = yi / 512 x TAU: the window layers' pts[5], the near meshes and the impostors
export const TONE = yi => 0.88 + 0.24 * fr(yi * 0.7548776662 + 0.17); // the tone (lightness) of a tree's crown, +-12 %: neighbours differ, a stand does not read as one mass
export const TONEB = yi => 0.97 + 0.06 * fr(yi * 0.3819660113 + 0.61); // a little hue: the blue share of a crown, +-3 %
const PAD = 6.5; // birch group radius: survivors this far outside the chunk can still spawn children inside it
const BPAD = 5; // cells beyond the survivor pad, enough to see every blocker (7 m spacing max)
const CELL = 2;
const D = 8;
const CLUMP = 0.45, KD = 1.08;
/* clustered placement (a Cox process with a hard core): the chance of a candidate follows a cluster field, groups of 4-12 m radius (the 8 m term, thresholded) inside the gaps of 8-25 m (the 22 m term), floor CF.floor between;
   inside a group the hard core is CF.core of the stand's, so neighbours' crowns touch and overlap. CF.norm keeps the mean density: the density is that of the stand model (canopy), only its pattern is clumped. */
export const CF = { floor: 0.03, norm: 0.44, core: 0.36, seed: 600, coreOther: 1, coverK: 0.35, gap: [-0.15, 0.35], grp: [0.1, 0.35] };
const CFMAX = 1 / CF.norm;
export const clusterAt = (x, z, s, o) => { // o = [gap share 0 in a gap .. 1 outside]; returns the density factor
 const g = ss(CF.gap[0], CF.gap[1], vn(x / 22 + 5, z / 22, s + 81 + CF.seed)), c = ss(CF.grp[0], CF.grp[1], vn(x / 8 + 3, z / 8, s + 83 + CF.seed));
 if (o) o[0] = g;
 return (CF.floor + (1 - CF.floor) * g * c) / CF.norm;
}; // clumps and gaps: the hard-core radius is KD x (1 + CLUMP x vn), vn in -1..1: +-30 % on a 14 m scale, never below 0.7 KD (KD keeps the stand's density), so trees stand in groups with open ground between, not in an even net (Clark-Evans 1.18 -> 1.0) // clumps and gaps: the stand's density swings by +-CLUMP on a 14 m scale (mean 1), so trees stand in groups with open ground between, not in an even net
/* the rules chunkTrees and the far canopy (canopy.js canopyAt, the same forest in expectation) share, so a change here reaches both */
export const coreOf = (sp, cover = 0.6) => KD * (sp === 0 ? CF.core * (1 + (CF.coverK * Math.max(0, cover - 0.6)) / 0.3) : CF.coreOther); // the hard core of a species as a share of its spacing; wider for spruce in a denser world (cover over 0.6)
export const clustered = (sp, isK) => sp === 0 && !isK; // whose density follows clusterAt
/* the height (m) of a tree before its own random factors: pnR = its density, then stand age, hollow, ridge, the treeline's dwarfing, the rim of a glade (gl). HJIT: the ranges of the two random factors exp(+-a) */
export const HJIT = [SPZ.height.jitter, 0.16];
export const standHeight = (spc, pnR, age, hol, rdg, tlb, gl) =>
 spc.h * (HT.base[0] + HT.base[1] * (HT.mature[0] + HT.mature[1] * 0.5)) * /* the old 150 m maturity noise is the stand age below */
 (HT.edge[0] + HT.edge[1] * ss(HT.edgeBand[0], HT.edgeBand[1], pnR)) *
 // stand age (young stands low, old ones tall), taller in hollows, shorter on ridges and wind-exposed crests, dwarfed toward the treeline, young regrowth round glades
 (1.2 * (0.58 + 0.62 * age) * (1 + 0.18 * hol - 0.3 * rdg) * (1 - 0.55 * tlb) * (gl > 0.02 && gl < 0.98 ? 0.6 : 1));
/* the growth forms of the spruces at a point in expectation (chunkTrees picks one by the same odds, FORMS.pick): ts = the stand strength, pi = the first probe ring on weak ground (-1 none), cg = clusterAt's gap share.
   add(shape, share of w, mean square of the height factor, or for the young trees, which have a height of their own, 0 and their mean squared height in m2) */
export function formOdds(ts, pi, cg, w, add) {
 const FP = FORMS.pick, y2 = (FP.youngH[0] ** 2 + FP.youngH[0] * FP.youngH[1] + FP.youngH[1] ** 2) / 3, sq = (a, b) => a * a + a * b + (b * b) / 3; // mean of (a + b u)^2
 if (ts < FP.weak) return add(SHAPE_YOUNG, w * FP.lone * FP.loneYoung, 0, y2), add(SHAPE_OPEN, w * FP.lone * (1 - FP.loneYoung), 1, 0), add(0, w * (1 - FP.lone), 1, 0);
 const gy = cg < FP.gapYoung[0] ? FP.gapYoung[1] : 0, yo = pi >= 0 ? FP.young[pi] : 0, op = pi >= 0 ? FP.open[pi] : 0, st = w * (1 - gy) * (1 - yo - op);
 add(SHAPE_YOUNG, w * (gy + (1 - gy) * yo), 0, y2);
 if (op) add(SHAPE_OPEN, w * (1 - gy) * op, 1, 0);
 if (pi >= 0) return add(0, st * FP.shade[pi], 1, 0), add(1, st * (1 - FP.shade[pi]), 1, 0);
 const h2 = FP.emergent[0] * sq(FP.emergent[1], FP.emergent[2]) + FP.suppressed[0] * sq(FP.suppressed[1], FP.suppressed[2]) + 1 - FP.emergent[0] - FP.suppressed[0];
 add(2, st * FP.deep, h2, 0), add(0, st * FP.low, h2, 0), add(1, st * (1 - FP.deep - FP.low), h2, 0);
}
/* the probe ring of chunkTrees for one turn a0 of the probes: t(x, z) = the stand strength */
export const probeRing = (x, z, a0, t) => { const FP = FORMS.pick; for (let i = 0; i < FP.probes.length; i++) for (let q = 0; q < 4; q += i === 2 ? 2 : 1) if (t(x + Math.cos(a0 + q * 1.5708) * FP.probes[i], z + Math.sin(a0 + q * 1.5708) * FP.probes[i]) < FP.edge) return i; return -1; };
const KX = 1.7; // the most the stand, hollow and treeline factors add to the density over the clump noise (the cheap early reject needs the bound)

// clump noise of forest.js:143 plus 150 m stands and 600 m patches, normalised to mean 1 (sampled once, seed-free)
const clump0 = (x, z, s) =>
 cl(0.55 + 0.45 * fbm(x / 26 + 3, z / 26, 33 + s), 0.1, 1) * cl(0.6 + 0.6 * fbm(x / 150, z / 150, 41 + s), 0.1, 1.5) * cl(0.65 + 0.7 * fbm(x / 600, z / 600, 47 + s), 0.1, 1.6) * (0.2 + 0.8 * ss(-0.32, 0.05, fbm(x / 320 + 9 + vn(x / 55, z / 55, 57 + s) * 0.5, z / 320 + vn(x / 55 + 5, z / 55, 58 + s) * 0.5, 53 + s) + 0.1 * vn(x / 16, z / 16, 59 + s))); // + glades and ragged stand edges at 200-600 m
let CM = 0;
for (let n = 0; n < 4000; n++) CM += clump0(n * 37.31 + 11, n * 53.17 - 5000 * ((n * 7) % 13), 0);
CM /= 4000;
const clump = (x, z, s) => clump0(x, z, s) / CM;
// meadow mask 0..1: open ground by 220 m noise, the 0.03 threshold band is about 6 m wide on the ground (the feathered edge)
const meadow = (x, z, s) => ss(-0.34, -0.37, fbm(x / 220 + 5, z / 220, 71 + s));

// species zoning (presets/species.json), names resolved to SPECIES indices once; a mix is [[species, cutoff], ...], the first cutoff above v wins
const ZN = SPZ.zones,
 spi = n => SPECIES.indexOf(n),
 mixOf = m => m.map(([n, c]) => [spi(n), c]),
 Z = { burn: spi(ZN.burn.species), alder: spi(ZN.alder.species), high: spi(ZN.high.species), low: mixOf(ZN.low.mix), mid: mixOf(ZN.mid) },
 pick = (m, v) => {
  for (const [sp, c] of m) if (v < c) return sp;
  return m[m.length - 1][0];
 };
const ALT = SPZ.altitude, TLZ = SPZ.treeline, HT = SPZ.height, DIS = REG.effect;
// species at a point: altitude zones on aEff (true altitude + wobble + aspect shift), 20 m transitions
function pickSpecies(u, aEff, water, burn) {
 const z = fr(u * 131.7),
  v = fr(u * 977.3);
 if (burn && v < ZN.burn.odds) return Z.burn;
 const pLow = 1 - ss(ZN.low.band[0], ZN.low.band[1], aEff),
  pHigh = ss(ZN.high.band[0], ZN.high.band[1], aEff);
 if (aEff < ZN.alder.below && water < ZN.alder.water && fr(u * 17.9) < ZN.alder.odds) return Z.alder;
 if (z < pLow) return pick(Z.low, v);
 if (z > 1 - pHigh) return Z.high;
 return pick(Z.mid, v);
}

// stands of 60-300 m: age (0 young .. 1 old), a density patch (young stands dense, old ones open) and glades of 30-120 m with ragged edges (the 17 m term)
export function standLite(x, z, s, flat, o) { // o = [age, dpatch, gl]
 if (flat) return ((o[0] = 0.5), (o[1] = 1), (o[2] = 0), o);
 const age = ss(-0.4, 0.4, 0.75 * vn(x / 120 + 31, z / 120, 211 + s) + 0.4 * vn(x / 47, z / 47 + 5, 213 + s));
 o[0] = age;
 o[1] = (1.3 - 0.55 * age) * cl(1 + 0.55 * vn(x / 85 + 7, z / 85, 217 + s), 0.45, 1.5) * 1.32;
 o[2] = ss(0.3, 0.4, 0.8 * vn(x / 75 + 17, z / 75, 227 + s) + 0.2 * vn(x / 17, z / 17, 229 + s) + 0.04);
 return o;
}
/* closed stands with clear edges (the audit: the forest was a scatter, 55-70 stems a ha on average, 6-9 % of the hectares closed): the stand strength q0 = clump x patch x (1 - glade) sharpens the density: weak spots
   (q0 < 0.75) lose most of their trees (lone trees stay only where a stand thins out), strong ones gain up to 2.3x and stand 22 % closer: a quarter of the low ground closed at about 260 stems a ha, up to 530 */
export const standBoost = q0 => {
 const t = ss(STB[0], STB[1], q0);
 return [STB[2] + (STB[3] - STB[2]) * t, 1 - STB[4] * t];
};
const STB = [0.75, 1.7, 0.03, 2.3, 0.22];
/* forest belts: the large-scale structure of an alpine valley forest. b 0..1 is the share of a point that lies in a belt (a smooth 0.8 km noise with 240 m ragged edges, wider on north faces: nth = cos aspect,
   +1 north): inside, the stand strength is lifted to BELT[0] (closed forest at the stand boost's top), glades are rarer (BELT[1]), meadows and the altitude thinning weaker (BELT[2]), and steep ground and avalanche
   tracks (the open strips) tolerate more (groundOk). trees, canopyAt and the shader (through canopyAt's map) all read these, so they agree. */
export const BELT = { on: true, win: [450, 900], q: 1.9, c: 0.85, gl: 0.7, soft: 0.7, thr: [-0.4, -0.1], north: 0.3, slope: [0.3, 0.4], rock: 0.2, av: 0.2, floor: 0.75, flat: 0.45, dens: 1.8, track: [0.0, 0.12, 200, 0.5] };
export const beltAt = (x, z, s, nth) => {
 if (!BELT.on) return 0;
 const n = fbm(x / 800 + 13, z / 800, 91 + s) + 0.45 * vn(x / 230 + 3, z / 230, 93 + s);
 return ss(BELT.thr[0] - BELT.north * nth, BELT.thr[1] - BELT.north * nth, n) * ss(BELT.win[0], BELT.win[1], Math.hypot(x, z)); // not in the 450 m window and the ring round it (the opening view keeps its forest)
};
// the ground a tree can stand on: water, steep ground, rock and avalanche tracks (belts allow steeper slopes and fewer tracks: b)
/* avalanche tracks: clear strips running down the fall line from the gullies on slopes over about 30 degrees, 30-120 m wide, every 300-900 m (value noise stretched 5:1 along the fall line, in the frame of the local aspect) */
export const trackAt = (x, z, s, aspDeg, slope) => {
 if (!BELT.on || slope < BELT.track[3]) return 0;
 const th = (aspDeg * Math.PI) / 180, sn = Math.sin(th), cs = Math.cos(th), along = x * sn - z * cs, across = x * cs + z * sn;
 return ss(BELT.track[0], BELT.track[1], vn(across / BELT.track[2] + 17, along / (BELT.track[2] * 5), 97 + s)) * ss(BELT.track[3], BELT.track[3] + 0.1, slope) * ss(BELT.win[0], BELT.win[1], Math.hypot(x, z));
};
/* the slope the forest mask reads: over 60 m (a 20 m grid's slope jumps from cell to cell where the ground sits at one angle, and the threshold then flipped per cell: a lattice of dots) */
export const slopeSm = (S, x, z) => Math.hypot(S.M(x + 30, z) - S.M(x - 30, z), S.M(x, z + 30) - S.M(x, z - 30)) / 60;
const BANKJ = 5; // m: the bank's stand edge wanders by this much (low-frequency noise on the water distance), else a straight bank gave a ruler-straight stand edge
export const groundOk = (water, slope, rock, av, b, alder, tr = 0) => {
 const m = (alder ? ss(1, 2.5, water) : ss(2, 5.5, water)) * (1 - ss(0.75 + BELT.slope[0] * b, 0.97 + BELT.slope[1] * b, slope)) * (1 - ss(0.4 + BELT.rock * b, 0.7 + BELT.rock * b, rock)) * (1 - ss(0.3 + BELT.av * b, 0.6 + BELT.av * b, av));
 // in a belt broken rock and short steep pitches between the trees do not end the forest: a floor under the water, true cliff and track tests
 const open = 1 - BELT.flat * b * (1 - ss(0.05, 0.15, slope)); // the flat valley floor keeps meadows
 return (1 - tr) * open * (b > 0 ? Math.max(m, BELT.floor * b * (alder ? ss(1, 2.5, water) : ss(2, 5.5, water)) * (1 - ss(1, 1.35, slope)) * (1 - ss(0.8, 0.95, rock)) * (1 - ss(0.55, 0.85, av))) : m);
};
// the stand strength 0..1 (smoothstep of q0) at a point: the growth form of a tree follows it (gen/treeForms.json pick)
export const tAt = (x, z, s, o, S) => {
 standLite(x, z, s, false, o);
 const asp = S ? S.aspect(x, z) : 0, sl = S ? slopeSm(S, x, z) : 0, b = S ? beltAt(x, z, s, Math.cos((asp * Math.PI) / 180)) : 0, t = ss(STB[0], STB[1], Math.max(clump(x, z, s) * o[1] * (1 - 0.97 * o[2]), b * BELT.q * (1 - BELT.gl * o[2])));
 // the ground the forest stops at as well: water, rock and steep faces end a stand as sharply as a glade (chunkTrees mk)
 return S ? t * groundOk(S.water(x, z) + BANKJ * vn(x / 20 + 5, z / 20, s + 31), sl, S.rock(x, z), 0, b, false, trackAt(x, z, s, asp, sl)) : t;
};
// the rest of the stand density factor (extra, <= KX): gullies (concave channels on steep ground), hollows denser, the treeline dissolving into clumps; cv: shelter()'s curvature at 70 m
export function standFull(S, x, z, s, flat, TL, aT, slope, cv, isK, dpatch, gl, o) { // o = [extra, hollow, ridge, treeline share]
 const gu = flat ? 0 : slope > 0.4 ? ss(0.7, 1.9, -(S.M(x, z) - (S.M(x + 14, z) + S.M(x - 14, z) + S.M(x, z + 14) + S.M(x, z - 14)) / 4)) * ss(0.4, 0.55, slope) : 0,
  hol = flat ? 0 : ss(0, 24, -cv), // hollow 0..1
  rdg = flat ? 0 : ss(6, 36, cv), // ridge 0..1
  tlb = flat ? 0 : ss(-140, -5, aT - TL), // 0 well below the zone change .. 1 at it (aT: the wobbled altitude that switches to krummholz)
  isl = tlb < 0.02 ? 1 : isK ? ss(-0.15, 0.2, vn(x / 14 + 41, z / 14, 233 + s) + 0.2) : ss(0.02, 0.3, vn(x / 16 + 41, z / 16, 233 + s) + 0.5 - 1.1 * tlb ** 1.3); // clumps of dwarfed trees
 o[0] = cl(dpatch * (1 + 0.3 * hol) * (1 - 0.97 * gl) * (1 - gu) * (1 - tlb * 0.9 + tlb * 0.9 * isl), 0, KX);
 o[1] = hol;
 o[2] = rdg;
 o[3] = tlb;
 return o;
}

// shelter and altitude factor 0..1 on the tree density: crests and exposed shoulders thin out (curvature against the ground 70 m around), hollows and
// valley sides keep their trees, the density falls toward the treeline from 450 m below it, steep ground thins before it goes bare.
const EX = { r: 70, crest: [6, 36], alt: [-450, -60], slope: [0.5, 0.85] };
export function shelter(S, x, z, alt, TL, slope, out, b = 0) {
 const r = EX.r,
  m = S.M(x, z),
  cv = m - (S.M(x + r, z) + S.M(x - r, z) + S.M(x, z + r) + S.M(x, z - r)) / 4;
 if (out) out[0] = cv;
 return (1 - 0.92 * ss(EX.crest[0], EX.crest[1], cv)) * (1 - 0.75 * (1 - BELT.soft * b) * ss(EX.alt[0], EX.alt[1], alt - TL)) * (1 - 0.5 * ss(EX.slope[0], EX.slope[1], slope));
}

const hgtOk = (S, x, z) => { // true: the drawn ground is too steep or broken at the stem
 const c = S.top(x, z, 1.2), r = 1.2;
 return Math.abs(S.top(x + r, z, 1.2) - c) > r || Math.abs(S.top(x - r, z, 1.2) - c) > r || Math.abs(S.top(x, z + r, 1.2) - c) > r || Math.abs(S.top(x, z - r, 1.2) - c) > r;
};
/* the share of trees hgtOk leaves standing on macro ground of this slope, for the far canopy (canopy.js), which cannot read the fine ground per texel: measured on 270 000 trees of seeds 1, 7 and 42, within 0.06 of each other (the rock detail comes in over
   slope 0.7 to 1; curvature, rock and the slope 10 m around explain no more). macro-canopy-check holds it against the planted trees */
export const standShare = slope => (slope > 0.5 ? 0.97 - 0.82 * ss(0.7, 1, slope) - 0.1 * ss(1, 1.4, slope) : 1);
export function chunkTrees(world, S, x0, z0, size) {
 const { seed, cover, treeline: TL, windDir = 0 } = world,
  s = seed & 0xffff,
  flat = !!world.noClump;
 const si0 = Math.floor((x0 - PAD) / CELL),
  si1 = Math.floor((x0 + size + PAD) / CELL),
  sj0 = Math.floor((z0 - PAD) / CELL),
  sj1 = Math.floor((z0 + size + PAD) / CELL),
  ei0 = si0 - BPAD,
  ej0 = sj0 - BPAD,
  W = si1 + BPAD - ei0 + 1,
  H = sj1 + BPAD - ej0 + 1;
 // hashed draws per cell: 0 rx, 1 rz, 2 priority, 3 density, 4 species, 5 spacing, 6 extras, 7 child seed
 const Dr = new Float64Array(W * H * D);
 for (let j = 0; j < H; j++) {
  for (let i = 0; i < W; i++) {
   const r = mul(seed ^ Math.imul(ei0 + i, 73856093) ^ Math.imul(ej0 + j, 19349663)),
    o = (j * W + i) * D;
   for (let k = 0; k < D; k++) Dr[o + k] = r();
  }
 }
 const px = (i, o) => (ei0 + i + Dr[o]) * CELL;
 const pz = (j, o) => (ej0 + j + Dr[o + 1]) * CELL;
 const cvo = [0], // shelter's curvature out
  SL = [0, 0, 0],
  SF = [0, 0, 0, 0],
  SQ = [0, 0, 0],
  CG = [1],
  sv = [], // survivors in the pad: [x, z, species, pri, flags, k, shape, birchGroupSeed or -1]
  grid = new Map();
 for (let j = sj0 - ej0; j <= sj1 - ej0; j++) {
  for (let i = si0 - ei0; i <= si1 - ei0; i++) {
   const o = (j * W + i) * D,
    x = px(i, o),
    z = pz(j, o),
    uDen = Dr[o + 3],
    uSp = Dr[o + 4],
    uX = Dr[o + 6];
   const c = flat ? 1 : clump(x, z, s),
    [age, dpatch, gl] = standLite(x, z, s, flat, SL),
    mead = meadow(x, z, s),
    mv = mead > 0.5 && uX < 2e-4; // a lone veteran in a meadow, about 1 per 2 ha
   const asp = S.aspect(x, z); // four heights of the ground: once a candidate
   const bb = flat ? 0 : beltAt(x, z, s, Math.cos((asp * Math.PI) / 180)), glB = gl * (1 - BELT.gl * bb), q0 = Math.max(c * dpatch * (1 - 0.97 * gl), bb * BELT.q * (1 - 0.97 * glB)), [boost, dsc] = flat ? [1, 1] : standBoost(q0);
   if (!mv && uDen >= cover * Math.max(c * dpatch * (1 - 0.97 * gl) * 1.3, bb * KX * BELT.c) * boost * BELT.dens * CFMAX) continue;
   const R = S.region(x, z),
    alt = S.alt(x, z),
    slope = S.slope(x, z),
    burn = R.kind === 'burn' && R.disturbance > DIS.threshold,
    wt = R.kind === 'windthrow' && R.disturbance > DIS.threshold,
    water = S.water(x, z),
    rock = S.rock(x, z),
    av = S.avalanche(x, z);
   const wob = ALT.wobble * vn(x / ALT.wobbleScale, z / ALT.wobbleScale, s + 5),
    aEff = alt + ALT.aspect * Math.cos((asp * Math.PI) / 180) * Math.min(1, slope / ALT.aspectSlope) + wob,
    aT = aEff + ALT.treelineWobble * vn(x / ALT.treelineWobbleScale, z / ALT.treelineWobbleScale, s + 9) - wob;
   const kr = ss(TL + TLZ.edge[0], TL + TLZ.edge[1], aT),
    fade = 1 - ss(TL + TLZ.fade[0], TL + TLZ.fade[1], aT),
    zf = 1 - kr + kr * TLZ.krummholz * fade;
   if (zf <= 0) continue;
   const isK = fr(uSp * 53.1) * zf < kr * TLZ.krummholz * fade;
   const sp = isK ? 0 : pickSpecies(uSp, aEff, water, burn);
   // edges of contrast: water, rock/steep and avalanche gullies cut p to 0 over 3-6 m; meadows by noise
   const slm = flat ? slope : slopeSm(S, x, z), mk = groundOk(water + BANKJ * vn(x / 20 + 5, z / 20, s + 31), slm, rock, av, bb, sp === 4, flat ? 0 : trackAt(x, z, s, asp, slm));
   // gullies: concave channels on steep ground carry no trees (snow slides down them); hollows and lower slopes are denser, ridges thinner
   let pn = Math.max(c, BELT.c * bb);
   if (wt) pn *= 1 - DIS.windthrow.cut * ss(DIS.windthrow.band[0], DIS.windthrow.band[1], fbm((Math.cos(windDir) * x + Math.sin(windDir) * z) / DIS.windthrow.along, (-Math.sin(windDir) * x + Math.cos(windDir) * z) / DIS.windthrow.across, 83 + s));
   if (burn) pn *= DIS.burnDensity;
   const sh = shelter(S, x, z, alt, TL, slope, cvo, bb),
    cfv = isK || flat ? 1 : clusterAt(x, z, s, CG),
    [extra, hol, rdg, tlb] = standFull(S, x, z, s, flat, TL, aT, slope, cvo[0], isK, dpatch, glB, SF),
    p = cover * pn * R.density * zf * mk * (flat || !clustered(sp, isK) ? 1 : cfv) * (1 - mead * (1 - BELT.soft * bb)) * sh * extra * boost * (1 + (BELT.dens - 1) * bb);
   if (mv ? mk < 0.5 : uDen >= p) continue;
   // Matern II: any candidate (passed or not) with higher priority inside this candidate's spacing blocks it
   const spc = SP[SPECIES[sp]],
    matN = 0.5 + 0.5 * cl(fbm(x / 150, z / 150, 61 + s) * 2, -1, 1),
    d = isK ? TLZ.krumSpacing : (spc.d[0] + (spc.d[1] - spc.d[0]) * Dr[o + 5]) * (0.85 + 0.15 * matN) * dsc * (flat ? KD : coreOf(sp, cover)) * (1 + 0.2 * vn(x / 14, z / 14, s + 77)),
    pr = Dr[o + 2],
    nc = Math.ceil(d / CELL) + 1;
   let blocked = false;
   for (let b = j - nc; b <= j + nc && !blocked; b++) {
    for (let a = i - nc; a <= i + nc; a++) {
     if (a === i && b === j) continue;
     const q = (b * W + a) * D;
     if (Dr[q + 2] > pr && Math.hypot(px(a, q) - x, pz(b, q) - z) < d) {
      blocked = true;
      break;
     }
    }
   }
   if (blocked) continue;
   /* no lone tree on a rock summit: the ground 24 m away lies 12 m lower on average */
   if (!flat && S.M(x, z) - (S.M(x + 24, z) + S.M(x - 24, z) + S.M(x, z + 24) + S.M(x, z - 24)) / 4 > 12) continue;
   /* no thick conifer on snow steeper than 45 degrees or at the edge of a cut bank, on the ground that is drawn (S.top at the 1.2 m cells of the near chunks; M alone smooths a bank away): the ground 1.2 m from the stem lies
      more than 1.2 m higher or lower in any of four directions. Only where the macro ground is already steep (the detail only matters there), and after the blocking above, so the survivors of the neighbours stay as they were. */
   if (!flat && !isK && S.top && slope > 0.5 && hgtOk(S, x, z)) continue;
   // size: stand maturity, edge gradient (k x 0.6-1 where p is low), veterans x1.2-1.35
   let flags = isK ? FLAG.KRUM : 0,
    hgt = standHeight(spc, pn * R.density, age, hol, rdg, tlb, gl) * Math.exp(HJIT[0] * (Dr[o + 6] * 2 - 1)) * Math.exp(HJIT[1] * (fr(uX * 61.3) * 2 - 1));
   if (isK) hgt = TLZ.krumHeight[0] + TLZ.krumHeight[1] * fr(uX * 91.7);
   const u2 = fr(uX * 997.13),
    u3 = fr(uX * 7717.7);
   if (!isK && (mv || u3 < HT.veteran.odds)) {
    hgt *= HT.veteran.scale[0] + HT.veteran.scale[1] * u2;
    flags |= FLAG.VET | FLAG.WIDE;
   }
   let shape = sp * SHAPES_PER_SPECIES + Math.floor(u2 * SHAPES_PER_SPECIES);
   // snags: on crests within 150 m of the treeline, and 15 % in burns
   let snag = burn && fr(uX * 313.7) < 0.15;
   if (!snag && !isK && Math.abs(alt - TL) < 150 && fr(uX * 211.3) < 0.2) {
    const cv = (S.M(x + 8, z) + S.M(x - 8, z) + S.M(x, z + 8) + S.M(x, z - 8) - 4 * S.M(x, z)) / 64;
    snag = cv < -0.02;
   }
   if (!snag && !isK && age > 0.45 && fr(uX * 443.1) < 0.03) snag = true; // a few standing dead
   if (snag) {
    flags |= FLAG.SNAG;
    shape = 15 + (u2 < 0.5 ? 0 : 1);
   }
   /* growth form of a spruce from the stand strength round it: lone and edge trees are open grown (crown to the snow), a mantle of young trees stands within ~12 m of a stand edge,
      inside the heights differ (a few emergent tops, some suppressed) */
   let base = spc.real;
   if (sp === 0 && !snag && !isK && !flat && !(flags & FLAG.VET)) {
    const FP = FORMS.pick,
     ts = tAt(x, z, s, SQ, S),
     u = fr(uX * 131.7);
    let pi = -1;
    if (ts >= FP.weak) {
     const a0 = fr(uX * 17.3) * TAU;
     pi = probeRing(x, z, a0, (a, b) => tAt(a, b, s, SQ, S));
    }
    // young trees where the light is: the fringe of a gap between the clusters (CG[0] small), in groups since the gap field is smooth
    const gy = ts >= FP.weak && CG[0] < FP.gapYoung[0] && fr(uX * 173.3) < FP.gapYoung[1];
    if (gy || (ts < FP.weak ? u < FP.lone : pi >= 0 && u < FP.young[pi] + FP.open[pi])) {
     if (gy || (ts >= FP.weak ? u < FP.young[pi] : fr(uX * 257.3) < FP.loneYoung)) (shape = SHAPE_YOUNG), (base = FORMS.young.height), (hgt = FP.youngH[0] + (FP.youngH[1] - FP.youngH[0]) * fr(uX * 53.3));
     else shape = SHAPE_OPEN;
    } else if (ts >= FP.weak) {
     /* the stand trees take their crown base from the light: the shaded edge (variant 0, crown from 16-30 %), inside (variant 1, 34-50 %), deep inside (variant 2, 46-62 %) */
     const v = fr(uX * 337.9);
     shape = sp * SHAPES_PER_SPECIES + (pi >= 0 ? (v < FP.shade[pi] ? 0 : 1) : v < FP.deep ? 2 : v < FP.deep + FP.low ? 0 : 1); // inside: crown bases differ, some trees keep a low crown (FP.low)
     if (pi < 0) {
      const w = fr(uX * 29.9);
      if (w < FP.emergent[0]) hgt *= FP.emergent[1] + FP.emergent[2] * fr(uX * 71.9);
      else if (w > 1 - FP.suppressed[0]) hgt *= FP.suppressed[1] + FP.suppressed[2] * fr(uX * 83.1);
     }
    }
   }
   const k = cl(hgt / base, 0.1, 1.6),
    clear = burn || pn * R.density < 0.3;
   const e = [x, z, sp, pr, flags, k, shape, !isK && !snag && clear && fr(uX * 53.9) < 0.35 ? Dr[o + 7] : -1];
   sv.push(e);
   const key = Math.floor(x / 2) + ',' + Math.floor(z / 2);
   if (!grid.has(key)) grid.set(key, []);
   grid.get(key).push(e);
  }
 }
 // output: survivors inside the chunk, then birch groups (2 or 4 birches 1.5-6 m from a survivor, >= 1.5 m from any survivor)
 const out = [],
  pri = [],
  inC = (x, z) => x >= x0 && x < x0 + size && z >= z0 && z < z0 + size;
 const push = (x, z, sp, kk, shape, flags, pr, yaw) => {
  out.push(x, S.M(x, z), z, yaw, kk, shape, sp, flags);
  pri.push(pr);
 };
 for (const e of sv) {
  const [x, z, sp, pr, flags, k, shape, cs] = e;
  if (inC(x, z)) push(x, z, sp, k, shape, flags, pr, mul(Math.floor(pr * 4294967296) ^ seed)() * TAU);
  if (cs < 0) continue;
  const g = mul(Math.floor(cs * 4294967296)),
   n = g() < 0.5 ? 2 : 4,
   kids = []; // birches of this group, kept 1.5 m apart too
  for (let t = 0; t < n; t++) {
   const a = g() * TAU,
    rad = 1.5 + 4.5 * g(),
    bx = x + Math.cos(a) * rad,
    bz = z + Math.sin(a) * rad,
    bk = cl(0.3 + 0.5 * g(), 0.1, 1.6),
    by = g() * TAU,
    bs = 9 + Math.floor(g() * 3);
   // decided for the whole group (siblings outside the chunk included), so neighbouring chunks agree
   let near = kids.some(([cx, cz]) => Math.hypot(cx - bx, cz - bz) < 1.5);
   for (let a2 = -1; a2 <= 1 && !near; a2++) {
    for (let b2 = -1; b2 <= 1; b2++) {
     const L = grid.get(Math.floor(bx / 2) + a2 + ',' + (Math.floor(bz / 2) + b2));
     if (L && L.some(q => q !== e && Math.hypot(q[0] - bx, q[1] - bz) < 1.5)) {
      near = true;
      break;
     }
    }
   }
   if (near) continue;
   kids.push([bx, bz]);
   if (inC(bx, bz)) push(bx, bz, 3, bk, bs, FLAG.BIRCH_GROUP, pr * 0.5, by);
  }
 }
 const rows = new Float32Array(out);
 rows.pri = Float32Array.from(pri);
 return rows;
}

// 16 bytes per tree: x, y, z float32, then one uint32: yaw 9 bits | scale 10 (k x 600) | shape 5 | species 3 | flags 5
export function pack16(rows) {
 const n = rows.length / ROW,
  buf = new ArrayBuffer(n * 16),
  f = new Float32Array(buf),
  u = new Uint32Array(buf);
 for (let i = 0; i < n; i++) {
  const r = i * ROW;
  f[i * 4] = rows[r];
  f[i * 4 + 1] = rows[r + 1];
  f[i * 4 + 2] = rows[r + 2];
  u[i * 4 + 3] = ((Math.round((rows[r + 3] / TAU) * 512) & 511) | (Math.min(1023, Math.round(rows[r + 4] * 600)) << 9) | (rows[r + 5] << 19) | (rows[r + 6] << 24) | (rows[r + 7] << 27)) >>> 0;
 }
 return buf;
}

// forest.js pts rows [x, z, k, lean, yaw, bend, shape, sx, sy, sz], x/z relative to the window centre, grouped by species.
// Over the cap the lowest-priority trees go first. Returns { cx, cz, groups: { spruce: pts, ... }, total }.
export function windowPts(world, S, tileX0, tileZ0, size, cap = 6000) {
 const rows = chunkTrees(world, S, tileX0, tileZ0, size),
  n = rows.length / ROW,
  cx = tileX0 + size / 2,
  cz = tileZ0 + size / 2,
  idx = Array.from({ length: n }, (_, i) => i);
 if (n > cap) idx.sort((a, b) => rows.pri[b] - rows.pri[a]).length = cap;
 const groups = {};
 for (const i of idx) {
  const r = i * ROW,
   fl = rows[r + 7],
   g = mul(Math.imul(Math.round(rows[r] * 64), 73856093) ^ Math.imul(Math.round(rows[r + 2] * 64), 19349663) ^ world.seed),
   w = fl & FLAG.WIDE ? 1.25 + 0.2 * g() : 1;
  (groups[SPECIES[rows[r + 6]]] ??= []).push([
   +(rows[r] - cx).toFixed(2),
   +(rows[r + 2] - cz).toFixed(2),
   +rows[r + 4].toFixed(3),
   +((g() * 2 - 1) * 0.436).toFixed(3),
   +rows[r + 3].toFixed(3),
   +LEAN(Math.round((rows[r + 3] / TAU) * 512) & 511).toFixed(4),
   fl & FLAG.SNAG ? 100 + (rows[r + 5] - 15) : variantOf(rows[r + 5]),
   +(SLEND(Math.round((rows[r + 3] / TAU) * 512) & 511) * w).toFixed(3),
   +(0.85 + g() * 0.3).toFixed(3),
   +(SLEND(Math.round((rows[r + 3] / TAU) * 512) & 511) * w).toFixed(3)
  ]);
 }
 return { cx, cz, groups, total: Math.min(n, cap) };
}

// exported for canopy.js (same density rules, no tree lists)
export { cl, ss, fbm, clump, meadow, pickSpecies };
