/*
 * houseGroups - writes src/graph/groups/house-<style>.json, one house group per building style (src/graph/nodes/building/styles), the house counterpart of treeGroups.mjs.
 *   node tools/graph/houseGroups.mjs
 * Chain: ground -> mass ; fp (building.footprint) -> mass -> facade -> roof -> out (building.assemble). Node params are today's makeBuildingSpec numbers (lib/buildingPipeline.js),
 * so a house grown from its group equals the old one (tools/graph/house-group-check.mjs). The "house" block names the group; lib/houseGroups.js finds the files.
 */
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { rootDir } from './loadNodes.mjs';

const { STYLES } = await import(pathToFileURL(join(rootDir, 'src/graph/nodes/building/styles/index.js')).href);
const N = (id, type, params, x, g) => ({ id, type, v: 1, params, pos: [x, 0], group: g });

for (const [style, S] of Object.entries(STYLES)) {
 const g = 'house-' + style;
 const json = {
  house: { name: S.title || style, style },
  version: 1,
  seed: 1,
  nodes: [
   N('ground', 'building.ground', {}, 0, g),
   N('fp', 'building.footprint', { style, shape: 'auto', w: 0, d: 0, x: 0, z: 0, rot: 0, seed: 1 }, 0, g),
   N('mass', 'building.mass', { style, floors: 0, storeyH: 0, jetty: -1, groundH: 0, partyMask: 0 }, 260, g),
   N('facade', 'building.facade', { style, density: 1, door: true, shutters: -1, signs: -1 }, 520, g),
   N('roof', 'building.roof', { style, type: 'auto', pitch: 0, overhang: -1, dormers: -1, chimneys: -1 }, 780, g),
   N('out', 'building.assemble', { enforceParty: true }, 1040, g)
  ],
  links: [
   { from: ['fp', 'spec'], to: ['mass', 'spec'] },
   { from: ['ground', 'ground'], to: ['mass', 'ground'] },
   { from: ['mass', 'spec'], to: ['facade', 'spec'] },
   { from: ['facade', 'spec'], to: ['roof', 'spec'] },
   { from: ['roof', 'spec'], to: ['out', 'spec'] }
  ],
  groups: {
   [g]: {
    id: g,
    name: S.title || style,
    exposed: [
     { node: 'mass', param: 'storeyH', label: 'Storey height' },
     { node: 'facade', param: 'density', label: 'Window density' },
     { node: 'facade', param: 'shutters', label: 'Shutters' },
     { node: 'roof', param: 'dormers', label: 'Dormers' },
     { node: 'roof', param: 'chimneys', label: 'Chimneys' }
    ]
   }
  },
  exposed: []
 };
 writeFileSync(join(rootDir, 'src/graph/groups', g + '.json'), JSON.stringify(json, null, 1) + '\n');
 console.log('wrote', g);
}
