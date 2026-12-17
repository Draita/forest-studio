/*
 * atmosphere.pockets - how many separate fog banks hang low in the hollows (S.fog.pockets). Link it into atmosphere.fog.
 *   pockets  Volume  items[0] = { kind:'pockets', pockets }
 */
import { defineNode, num } from '../../core/define.js';
import { T } from '../../core/types.js';

export default defineNode({
 id: 'atmosphere.pockets',
 title: 'Fog Pockets',
 domain: 'atmosphere',
 version: 1,
 cost: 'fast',
 inputs: {
  pockets: num(8, { min: 0, max: 12, step: 1 })
 },
 outputs: {
  pockets: T.Volume
 },
 run(i) {
  return { pockets: { items: [{ kind: 'pockets', pockets: i.pockets }] } };
 }
});
