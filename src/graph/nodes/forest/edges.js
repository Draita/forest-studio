/*
 * forest/edges - "core" mask of a stand: 0 at the map edge rising to 1 over `width` metres (0 = auto: 30 % of the half size, 25..70 m).
 * Same fade as gen/forest.js (smoothstep of the distance to the nearest map edge). Grid follows `like`, else size x res.
 */
import { defineNode, num, int } from '../../core/define.js';
import { T } from '../../core/types.js';
import { makeLike, sstep, clamp } from '../../lib/fields.js';
import { EDGE } from '../../../gen/forest.js'; /* gen/forestDefaults.json `edge` */

export default defineNode({
 id: 'forest.edges',
 title: 'Stand Edges',
 domain: 'forest',
 version: 1,
 cost: 'slow',
 inputs: {
  like: T.Field,
  width: num(0, { min: 0, max: 200, unit: 'm' }),
  size: num(300, { min: 10, max: 1000, unit: 'm' }),
  res: int(64, { min: 2, max: 512 })
 },
 outputs: { core: T.Field },
 examples: [{
  params: { size: 200, res: 50, width: 40 },
  expect: o => o.core.sample(0, 0) === 1 && o.core.sample(99, 0) < 0.1 || 'centre 1, edge near 0'
 }],
 run(i) {
  const f = makeLike(i.like, i.size, i.res);
  const half = f.nx * f.cell / 2;
  const w = i.width > 0 ? i.width : clamp(half * EDGE.share, EDGE.min, EDGE.max);
  const cx = f.x0 + f.nx * f.cell / 2;
  const cz = f.z0 + f.nz * f.cell / 2;
  f.fill((x, z) => sstep(0, w, Math.min(half - Math.abs(x - cx), f.nz * f.cell / 2 - Math.abs(z - cz))));
  f.takeDirty();
  return { core: f };
 }
});
