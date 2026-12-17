// Far canopy (plan 4b, Far tier): crown cover and colour from the analytic density of trees.js, no tree lists. Pure.
// The terrain material samples canopyAt(x, z). Same terms as chunkTrees' density test p (clump, meadows, treeline, water, slope, rock, avalanche, burns, windthrow).
import { vn } from '../gen/forest.js';
import { cl, ss, fbm, clump } from './trees.js';

let W = null,
 S = null;
export const canopyBind = (world, sampler) => ((W = world), (S = sampler)); // forest.js calls this on every macro rebuild
const lerp = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);
const BEECH = [0.26, 0.36, 0.13],
 SPRUCE = [0.09, 0.17, 0.1],
 ALPINE = [0.36, 0.36, 0.2],
 BURN = [0.1, 0.08, 0.07];

// -> { cover 0..1 (crown cover), tint [r, g, b] linear }
export function canopyAt(x, z, world = W, sampler = S) {
 const s = world.seed & 0xffff,
  TL = world.treeline,
  wd = world.windDir ?? 0,
  c = world.noClump ? 1 : clump(x, z, s),
  mead = ss(-0.34, -0.37, fbm(x / 220 + 5, z / 220, 71 + s)),
  R = sampler.region(x, z),
  alt = sampler.alt(x, z),
  slope = sampler.slope(x, z),
  burn = R.disturbance === 'burn',
  wob = 40 * vn(x / 90, z / 90, s + 5),
  aEff = alt + 100 * Math.cos(sampler.aspect(x, z)) * Math.min(1, slope / 10) + wob,
  aT = aEff + 40 * vn(x / 110, z / 110, s + 9) - wob,
  kr = ss(TL - 10, TL + 10, aT),
  fade = 1 - ss(TL + 100, TL + 150, aT),
  zf = 1 - kr + kr * 0.15 * fade,
  mk = ss(2, 5.5, sampler.water(x, z)) * (1 - ss(36, 38, slope)) * (1 - ss(0.4, 0.7, sampler.rock(x, z))) * (1 - ss(0.3, 0.6, sampler.avalanche(x, z)));
 let pn = c;
 if (R.disturbance === 'windthrow') pn *= 1 - 0.9 * ss(0.3, 0.5, fbm((Math.cos(wd) * x + Math.sin(wd) * z) / 160, (-Math.sin(wd) * x + Math.cos(wd) * z) / 25, 83 + s));
 if (burn) pn *= 0.45;
 const p = Math.max(0, world.cover * pn * R.density * zf * mk * (1 - mead));
 let tint = lerp(BEECH, SPRUCE, ss(490, 910, aEff));
 tint = lerp(tint, ALPINE, kr * 0.7);
 if (burn) tint = lerp(tint, BURN, 0.7);
 return { cover: cl(1 - Math.exp(-1.6 * p), 0, 1), tint };
}
