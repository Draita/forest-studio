/*
 * forest/speciesMix - give every candidate tree a species, a maturity and a spacing, after the site rules of gen/forest.js.
 *   species by site   spruce on higher, steeper, north-facing ground; beech / hornbeam on the lower flats; birch in clearings, at the edge and by
 *                     the water; alder right behind the bank strip (a linked shore Field switches the water rules on)
 *   maturity `mat`    core stands are old, edges and gaps young, plus a log-normal spread; ~7 % of old trees are veterans
 *   spacing           the species' min distance, wider for older trees (feeds scatter.filter mode dart)
 * Output keeps the input attrs and adds species (0 spruce, 1 beech, 2 hornbeam, 3 birch, 4 alder), mat, spacing, vet, and sets `scale` to the
 * tree height factor (height / the preset's real height, 0.1..1.6).
 */
import { defineNode, num, enumOf } from '../../core/define.js';
import { T } from '../../core/types.js';
import { copy } from '../../lib/points.js';
import { sstep, clamp, isUnset } from '../../lib/fields.js';
import { fbm } from '../../lib/noise.js';

/* spacing range, mature height (m) and real height of the preset */
export const SPECIES = [
 { id: 'spruce', d: [2.5, 4], h: 30, real: 26 },
 { id: 'beech', d: [4, 7], h: 27, real: 28 },
 { id: 'hornbeam', d: [3.8, 6], h: 21, real: 18 },
 { id: 'birch', d: [3, 5], h: 20, real: 20 },
 { id: 'alder', d: [3.2, 5.5], h: 16, real: 20 }
];
const CAT = {
 spruce: () => [1, 0.04, 0.02, 0.12, 0],
 mixed: q => [0.35 + 0.6 * q.e + 0.5 * Math.min(1, q.s * 2.5) + 0.3 * q.nf, 0.65 * (1 - q.e) + 0.1, 0.25 * (1 - q.e), 0.15, 0],
 broadleaf: q => [0.06 + 0.15 * q.e, 0.8 * (1 - q.e) + 0.25, 0.45, 0.1, 0],
 birch: q => [0.15 + 0.15 * q.e, 0.05, 0.02, 1, 0.05]
};

export default defineNode({
 id: 'forest.speciesMix',
 title: 'Species Mix',
 domain: 'forest',
 version: 1,
 cost: 'fast',
 inputs: {
  points: T.Points,
  height: T.Field,
  core: T.Field,
  clearing: T.Field,
  shore: T.Field,
  mix: enumOf(['spruce', 'mixed', 'broadleaf', 'birch', 'custom'], 'mixed'),
  wSpruce: num(0, { min: 0, max: 100, unit: '%' }),
  wBeech: num(0, { min: 0, max: 100, unit: '%' }),
  wHornbeam: num(0, { min: 0, max: 100, unit: '%' }),
  wBirch: num(0, { min: 0, max: 100, unit: '%' }),
  wAlder: num(0, { min: 0, max: 100, unit: '%' })
 },
 outputs: { points: T.Points },
 examples: [{
  params: { mix: 'spruce' },
  inputs: { points: T.Points.random(() => 0.5, 40) },
  expect: o => o.points.attrs.species.length === 40 && o.points.attrs.species.every(s => s < 5) || 'species per point'
 }],
 run(i, ctx) {
  const o = copy(i.points);
  const n = o.n;
  const r = ctx.rng;
  const hasH = !isUnset(i.height);
  const hasCore = !isUnset(i.core);
  const hasClear = !isUnset(i.clearing);
  const wet = !isUnset(i.shore);
  const wt = [i.wSpruce, i.wBeech, i.wHornbeam, i.wBirch, i.wAlder].map(v => Math.max(0, v) / 100);
  const mix = i.mix === 'custom' && !wt.some(v => v > 0) ? 'spruce' : i.mix;
  const h = new Float32Array(n);
  const s = new Float32Array(n);
  const nf = new Float32Array(n);
  let hlo = Infinity;
  let hhi = -Infinity;
  for (let k = 0; k < n; k++) {
   const x = o.P[3 * k];
   const z = o.P[3 * k + 2];
   if (hasH) {
    h[k] = i.height.sample(x, z);
    const gx = (i.height.sample(x + 2, z) - i.height.sample(x - 2, z)) / 4;
    const gz = (i.height.sample(x, z + 2) - i.height.sample(x, z - 2)) / 4;
    s[k] = Math.hypot(gx, gz);
    nf[k] = sstep(-0.3, 0.3, gz);
   } else nf[k] = 0.5;
   hlo = Math.min(hlo, h[k]);
   hhi = Math.max(hhi, h[k]);
  }
  const gauss = () => Math.sqrt(-2 * Math.log(1 - r() * 0.9999)) * Math.cos(6.2832 * r());
  const species = new Uint8Array(n);
  const mat = new Float32Array(n);
  const spacing = new Float32Array(n);
  const vet = new Uint8Array(n);
  for (let k = 0; k < n; k++) {
   const x = o.P[3 * k];
   const z = o.P[3 * k + 2];
   const c = hasClear ? i.clearing.sample(x, z) : 0;
   const core = hasCore ? i.core.sample(x, z) : 1;
   const q = { e: (h[k] - hlo) / Math.max(hhi - hlo, 1), s: s[k], nf: nf[k] };
   const w = (mix === 'custom' ? wt : CAT[mix](q)).slice();
   w[3] += 0.9 * c + 0.7 * (1 - core);
   w[0] *= 1 - 0.5 * c;
   if (wet) {
    const sh = i.shore.sample(x, z);
    const m = 1 - sstep(8, 30, sh);
    w[4] += 1.4 * m;
    w[3] += 0.9 * m;
    w[0] *= 1 - 0.8 * m;
    w[1] *= 1 - 0.6 * m;
   }
   let t = r() * w.reduce((a, b) => a + b, 0);
   let sp = 0;
   for (let j = 0; j < 5; j++) {
    sp = j;
    if ((t -= w[j]) <= 0) break;
   }
   const nz = fbm(x / 40 + 5, z / 40 + 8, 44);
   const m = clamp(0.18 + 0.85 * core * (0.7 + 0.3 * (0.5 + 0.5 * nz)) - 0.55 * c + 0.1 * gauss(), 0.05, 1.05);
   const d = SPECIES[sp].d;
   species[k] = sp;
   mat[k] = m;
   spacing[k] = d[0] + (d[1] - d[0]) * Math.min(1, m);
   vet[k] = m > 0.8 && r() < 0.07 ? 1 : 0;
   const hgt = SPECIES[sp].h * (0.16 + 0.84 * Math.min(1, m)) * Math.exp(0.17 * gauss()) * (vet[k] ? 1.22 : 1);
   o.scale[k] = clamp(hgt / SPECIES[sp].real, 0.1, 1.6);
  }
  Object.assign(o.attrs, { species, mat, spacing, vet });
  return { points: o };
 }
});
