/* foliage.plantFit - decides which candidate plants live and sinks the live ones into the snow: the density map (open ground, forest edges, big-spruce rings from the stands),
   water (painted lake mask >= 128, or the lake basin below -0.65 m when `lake`), trunks and props (obstacles, scale = radius) and the snow depth (snowDepth Field, else 0.08 + 0.3 snow).
   Sets attr keep (1 / 0) for scatter.filter and attr density (the acceptance limit, for a ground reserve downstream); P.y = ground - sink for every point.
   stands: Points with attrs r (crown radius), h (height), con (1 conifer). Same rules as the old lifePlants loop (lib/plantRules.js fitPlants). */
import { defineNode, num, bool } from '../../core/define.js';
import { T } from '../../core/types.js';
import { isUnset } from '../../lib/fields.js';
import { asFn } from '../../lib/heightField.js';
import { fitPlants, standRows, densities } from '../../lib/plantRules.js';
import { copy } from '../../lib/points.js';

export default defineNode({
 id: 'foliage.plantFit',
 title: 'Plant Fit',
 domain: 'foliage',
 version: 1,
 cost: 'view',
 inputs: {
  points: T.Points,
  stands: T.Points,
  obstacles: T.Points,
  height: T.Field,
  snowDepth: T.Field,
  mask: T.Field,
  lake: bool(false),
  snow: num(0.5, { min: 0, max: 1 }),
  amount: num(1, { min: 0, max: 2 })
 },
 outputs: { points: T.Points },
 run(i) {
  const p = copy(i.points);
  const ground = isUnset(i.height) ? () => 0 : asFn(i.height);
  const depth = isUnset(i.snowDepth) ? () => 0.08 + 0.3 * i.snow : (x, z) => i.snowDepth.sample(x, z);
  const painted = isUnset(i.mask) ? () => 0 : (x, z) => i.mask.sample(x, z);
  const O = Array.from({ length: i.obstacles.n }, (_, k) => [i.obstacles.P[3 * k], i.obstacles.P[3 * k + 2], i.obstacles.scale[k]]);
  const D = densities(standRows(i.stands), O);
  const r = fitPlants(p, { ...D, ground, depth, wet: (x, z) => (i.lake && ground(x, z) < -0.65) || painted(x, z) >= 128, amount: i.amount });
  p.attrs.keep = r.keep;
  p.attrs.density = r.density;
  for (let k = 0; k < p.n; k++) p.P[3 * k + 1] = r.y[k];
  return { points: p };
 }
});
