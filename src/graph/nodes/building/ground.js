/*
 * building.ground - the terrain under one house, as a Field for building.mass (base, plinth, wall ground).
 * The host hands it in through lib/externals.js ('houseGround', set by lib/houseGroups.js growHouse for the one house it grows); without one it is the 1 x 1 "no ground" Field, so mass uses groundH.
 */
import { defineNode } from '../../core/define.js';
import { T } from '../../core/types.js';
import { getExternal } from '../../lib/externals.js';

export default defineNode({
 id: 'building.ground',
 title: 'House Ground',
 domain: 'building',
 version: 1,
 cost: 'fast',
 inputs: {},
 outputs: { ground: T.Field },
 run() {
  return { ground: getExternal('houseGround') || T.Field.default };
 }
});
