/*
 * ground/layerStack - density (0..1) of one forest-floor layer (fallen log, stump, moss, mushroom, fern, plant) from site Fields.
 * Rules after the tree-floor scatter of Infinigen (Princeton, BSD-3, https://github.com/princeton-vl/infinigen) as gen/floor.js has them:
 *   noise mask (frequency, smoothstep lo..hi)  x  crown-cover ramp-in  x  distance-to-trunk band  x  slope fade-out
 *   x  snow-depth fade-out (cover shelters snow)  x  hollows weight; zero on wet ground.
 * Unlinked site Fields count as neutral (slope 0, cover 0, no trunks, no snow, no hollows, dry). Grid follows the first linked Field, else size x res.
 */
import { defineNode, num, int, enumOf } from '../../core/define.js';
import { T } from '../../core/types.js';
import { mul } from '../../../lib/util.js';
import { makeLike, firstSet, sstep, isUnset } from '../../lib/fields.js';
import { createNoise2D } from '../../lib/noise.js';

/* sl slope fade-out [from, to]; sh cover ramp-in; td trunk-distance band [in0, in1, out0, out1]; sn snow fade-out; hl hollow weight; nz [freq, lo, hi] */
export const RULES = {
 log: { sl: [0.4, 0.8], nz: [0.04, -0.9, -0.4] },
 stump: { sl: [0.4, 0.8], nz: [0.04, -0.9, -0.4] },
 moss: { sl: [0.5, 1], sh: [0.15, 0.8], sn: [0.4, 1], hl: 0.4, nz: [0.12, -0.6, 0.1] },
 mush: { sl: [0.4, 0.9], sh: [0.3, 1], sn: [0.3, 0.8], hl: 0.6, nz: [0.15, -0.4, 0.2] },
 fern: { sl: [0.35, 0.8], sh: [0.2, 1], td: [0.5, 1.2, 5, 10], sn: [0.12, 0.42], hl: 0.5, nz: [0.1, -0.5, 0.3] },
 plant: { sl: [0.5, 1], nz: [0.2, -0.9, -0.3] }
};

export default defineNode({
 id: 'ground.layerStack',
 title: 'Floor Layer',
 domain: 'ground',
 version: 1,
 cost: 'slow',
 inputs: {
  slope: T.Field,
  cover: T.Field,
  trunkDist: T.Field,
  snow: T.Field,
  hollow: T.Field,
  wet: T.Field,
  layer: enumOf(Object.keys(RULES), 'fern'),
  seed: int(1, { min: 0, max: 99999 }),
  size: num(100, { min: 10, max: 400, unit: 'm' }),
  res: int(50, { min: 2, max: 128 })
 },
 outputs: { density: T.Field },
 examples: [{
  params: { layer: 'log', size: 40, res: 20 },
  expect: o => o.density.tiles.every(t => t.every(v => v >= 0 && v <= 1)) || 'density stays in 0..1'
 }],
 run(i) {
  const q = RULES[i.layer] || RULES.fern;
  const f = makeLike(firstSet(i.slope, i.cover, i.trunkDist, i.snow, i.hollow, i.wet), i.size, i.res);
  const k = i.layer;
  const N = createNoise2D(mul(i.seed + k.length * 977 + k.charCodeAt(0) * 31 + k.charCodeAt(1) * 7));
  const has = { sl: !isUnset(i.slope), cv: !isUnset(i.cover), td: !isUnset(i.trunkDist), sn: !isUnset(i.snow), hl: !isUnset(i.hollow), wet: !isUnset(i.wet) };
  f.fill((x, z) => {
   if (has.wet && i.wet.sample(x, z) > 0.5) return 0;
   let d = sstep(q.nz[1], q.nz[2], N(x * q.nz[0], z * q.nz[0]));
   if (d < 0.02) return 0;
   const cv = (q.sh || q.sn) && has.cv ? i.cover.sample(x, z) : 0;
   if (q.sh) d *= sstep(q.sh[0], q.sh[1], cv);
   if (d < 0.02) return 0;
   if (q.td && has.td) {
    const e = i.trunkDist.sample(x, z);
    d *= sstep(q.td[0], q.td[1], e) * (1 - sstep(q.td[2], q.td[3], e));
    if (d < 0.02) return 0;
   }
   if (q.sl) {
    d *= 1 - sstep(q.sl[0], q.sl[1], has.sl ? i.slope.sample(x, z) : 0);
    if (d < 0.02) return 0;
   }
   if (q.sn && has.sn) d *= 1 - sstep(q.sn[0], q.sn[1], i.snow.sample(x, z) * (1 - 0.45 * cv));
   if (q.hl && d > 0.02) d *= 1 - q.hl + q.hl * (has.hl ? i.hollow.sample(x, z) : 0);
   return d;
  });
  f.takeDirty();
  return { density: f };
 }
});
