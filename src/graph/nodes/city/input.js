/*
 * city.input - hands a host Field (terrain height, river mask) to the graph. Reads src/graph/lib/externals.js; `rev` must change when the
 * host Field changes so the evaluator cache is invalidated. Unset names give the 1x1 default Field (treated as flat / dry by city nodes).
 */
import { defineNode, enumOf, int } from '../../core/define.js';
import { T } from '../../core/types.js';
import { getExternal } from '../../lib/externals.js';

export default defineNode({
 id: 'city.input',
 title: 'Host Field',
 domain: 'city',
 version: 1,
 cost: 'fast',
 inputs: {
  name: enumOf(['height', 'river'], 'height', { socketable: false }),
  rev: int(0, { min: 0, max: 2147483647, socketable: false })
 },
 outputs: { field: T.Field },
 run(i) {
  const f = getExternal(i.name);
  return { field: f || T.Field.default };
 }
});
