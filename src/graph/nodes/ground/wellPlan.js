/* ground.wellPlan - snow wells and litter under the stands: on / amount. Fine replacement of legacy.wells (same `feature` output); the well mask itself is
   ground.treeWells, the trees sink applies the amount per layer. Pure: no three.js. */
import { featureNode } from '../../lib/featureNode.js';
import { bool, num } from '../../core/define.js';

export default featureNode({ id: 'ground.wellPlan', title: 'Under Trees', key: 'under', domain: 'ground', params: { under: bool(true), underAmt: num(0.8, { min: 0, max: 1 }) } });
