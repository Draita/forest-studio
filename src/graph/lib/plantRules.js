/* plantRules - the numbers of the ground-plants layer (features/plants.js lifePlants), shared by foliage.plantPoints / plantFit and the foliage sink.
   Kinds: 0 grass tuft, 1 bracken frond, 2 bramble, 3 young spruce. Five candidate slots per 3 m cell: grass twice, then fern, bramble, spruce. */
import { sstep } from '../../lib/util.js';
import PK from './plantKinds.json' with { type: 'json' };

/* the per-kind numbers live in plantKinds.json (variants, clearance, sink, density map, colours); kind 4 is the optional seedling */
export const PLANT_KINDS = PK.kinds;
export const CELL = PK.cell;
export const KINDS = PK.kinds.slice(0, 4).map(k => k.name);
export const VARIANTS = PK.kinds.map(k => k.variants);
/* optional kind 4 (foliage.seedling): a sixth slot per cell, only when foliage.plantPoints `seedlings` > 0 (default 0: the five slots and every stream stay as they were) */
export const SEEDLING_SLOT = PK.seedlingSlot;
export const SLOTS = PK.slots;
export const MAXU = PK.maxU;
/* snow depth (m) sinks the plant to its tips: min(max, base + depth x rate); sink [max, rate, base, size] - a size factor scales the max with the plant (the spruce) */
const SINK = PK.kinds.map(k => k.sink);
export const sinkOf = (kind, dp, sc) => {
 const [mx, k, b = 0, s = 0] = SINK[kind] ?? SINK[3];
 return Math.min(s ? mx * s * sc : mx, b + dp * k);
};
/* clearance round a trunk / prop before a plant of this kind fits (R_.put in the ground reserve) */
export const REACH = PK.kinds.slice(0, 4).map(k => k.reach);

/* spatial hash over rows [x, z, ...]: q(x, z, f) visits the rows in the 3x3 cells around (x, z) (nature.js hashQ) */
export const hashQ = (L, c) => {
 const m = new Map();
 for (const t of L) {
  const k = Math.floor(t[0] / c) * 7919 + Math.floor(t[1] / c);
  (m.get(k) ?? m.set(k, []).get(k)).push(t);
 }
 return (x, z, f) => {
  const i = Math.floor(x / c);
  const j = Math.floor(z / c);
  for (let a = i - 1; a <= i + 1; a++) for (let b = j - 1; b <= j + 1; b++) m.get(a * 7919 + b)?.forEach(f);
 };
};
/* rows [x, z, crown, height, con] of a stands Points (attrs r, h, con) */
export const standRows = p => Array.from({ length: p.n }, (_, k) => [p.P[3 * k], p.P[3 * k + 2], p.attrs?.r ? p.attrs.r[k] : 2, p.attrs?.h ? p.attrs.h[k] : 10, p.attrs?.con ? p.attrs.con[k] : 0]);
/* the density helpers of one stands set: rho(x, z) tree shade density, big(x, z) closeness to a big spruce's crown ring, hit(x, z) inside a trunk / prop */
export function densities(TR, O) {
 const tq = hashQ(TR, 12);
 const bq = hashQ(TR.filter(t => t[4] && t[3] > 6), 12);
 const oq = hashQ(O, 8);
 const rho = (x, z) => {
  let s = 0;
  tq(x, z, t => {
   const d2 = (x - t[0]) ** 2 + (z - t[1]) ** 2;
   if (d2 < 144) s += Math.exp(-d2 / 25) * Math.min(1.5, 0.4 + t[2] / 3);
  });
  return s;
 };
 const big = (x, z) => {
  let y = 0;
  bq(x, z, t => {
   const dd = Math.hypot(x - t[0], z - t[1]);
   if (dd > t[2]) y += Math.exp(-(((dd - t[2] * 1.8) / (t[2] * 0.8)) ** 2));
  });
  return Math.min(1, y);
 };
 const hit = (x, z, pad = 0.2) => {
  let h = 0;
  oq(x, z, t => (h ||= Math.hypot(x - t[0], z - t[1]) < t[2] + pad));
  return !!h;
 };
 return { rho, big, hit };
}
/* the density map per kind (before the slot rate): open ground for grass, forest edges for fern and bramble, around big spruces for the young spruces */
const DENS = PK.kinds.map(k => k.density);
export const densityOf = (kind, rh, bg) => {
 const [t, a, b, c, e] = DENS[kind] ?? DENS[1];
 return t === 'open' ? 1 - sstep(a, b, rh) : t === 'big' ? bg : sstep(a, b, rh) * (1 - sstep(c, e, rh));
};

/* the decision of foliage.plantFit on plain functions, so the editor sink can run it with the real trees / terrain of the grown scene:
   env = { rho, big, hit, ground, depth, wet(bool), amount } -> { keep: Uint8Array, density: Float32Array (rate x density x amount, for the ground reserve), y: Float32Array (ground - sink) } */
export function fitPlants(p, env) {
 const keep = new Uint8Array(p.n);
 const density = new Float32Array(p.n);
 const y = new Float32Array(p.n);
 for (let k = 0; k < p.n; k++) {
  const x = p.P[3 * k];
  const z = p.P[3 * k + 2];
  const kd = p.attrs.kind?.[k] ?? 0;
  const u = p.attrs.u?.[k] ?? 0;
  y[k] = env.ground(x, z) - sinkOf(kd, env.depth(x, z), p.scale[k]);
  if (u > MAXU * env.amount) continue;
  const d = kd === 3 ? env.big(x, z) : densityOf(kd, env.rho(x, z), 0);
  density[k] = d * (kd === 4 ? SEEDLING_SLOT : SLOTS[kd === 0 ? 0 : kd + 1])[1] * env.amount;
  if (u > density[k] || env.wet(x, z) || env.hit(x, z)) continue;
  keep[k] = 1;
 }
 return { keep, density, y };
}
