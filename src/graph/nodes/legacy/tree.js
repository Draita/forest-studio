/* legacy.tree - phase 0 wrapper around gen/trees.js treeGeo / growBroad / growConifer and gen/sketchtree.js (custom species: Ash Aspen Birch Oak Pine Alder Beech Hornbeam, or a drawn sketch skeleton).
   Plans the layer's variants (pure); sinks/trees.js grows them with treeGeo. See lib/treeNode.js for the output. */
import { treeNode } from '../../lib/treeNode.js';
import { TREE_PRESETS } from '../../lib/legacy.js';

export default treeNode('legacy.tree', 'Tree layer (legacy)', TREE_PRESETS, 'Ash Medium');
