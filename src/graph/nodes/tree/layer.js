/* tree.layer - one 'trees' layer of the scene (preset, count, area, seed, size, lean, density, snow, colours + its transform) wired to its species group (migrate.js: layerN.* -> layerN.tree).
   Plans the layer's variants (pure); sinks/trees.js grows them from the group (lib/treeGroups.js). See lib/treeNode.js for the output. */
import { treeNode } from '../../lib/treeNode.js';
import { TREE_PRESETS, EZ_PRESETS } from '../../lib/legacy.js';

export default treeNode('tree.layer', 'Tree layer', [...TREE_PRESETS, ...EZ_PRESETS], 'Ash Medium', 'tree');
