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
import { sstep, isUnset } from '../../lib/fields.js';
import { fbm } from '../../lib/noise.js';
/* one source with gen/forest.js: the species registry (gen/forestSpecies.json), the mix presets, site and age rules (gen/forestMixes.json) */
import { SP, SPECIES as KEYS, MIXES, SHORE, AGE_NOISE, mixWeights, siteWeights, maturity, isVeteran, spacingOf, sizeOf } from '../../../gen/forest.js';

/* spacing range, mature height (m) and real height of the preset, by species index */
export const SPECIES = KEYS.map(id => ({ id, d: SP[id].d, h: SP[id].h, real: SP[id].real }));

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
  mix: enumOf(Object.keys(MIXES), 'mixed'),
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
   const w = siteWeights(mix === 'custom' ? wt.slice() : mixWeights(mix, q), c, core, wet ? 1 - sstep(SHORE.from, SHORE.to, i.shore.sample(x, z)) : undefined);
   let t = r() * w.reduce((a, b) => a + b, 0);
   let sp = 0;
   for (let j = 0; j < KEYS.length; j++) {
    sp = j;
    if ((t -= w[j]) <= 0) break;
   }
   const nz = fbm(x / AGE_NOISE[0] + AGE_NOISE[1], z / AGE_NOISE[0] + AGE_NOISE[2], AGE_NOISE[3]);
   const m = maturity(core, c, nz, gauss());
   species[k] = sp;
   mat[k] = m;
   spacing[k] = spacingOf(KEYS[sp], m);
   vet[k] = isVeteran(m, r) ? 1 : 0;
   o.scale[k] = sizeOf(KEYS[sp], m, gauss(), vet[k]);
  }
  Object.assign(o.attrs, { species, mat, spacing, vet });
  return { points: o };
 }
});
