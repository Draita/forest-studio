/* legacy.floor - gen/floor.js floorRules + buildFloor through features/floor.js (fallen logs, stumps, moss, mushrooms, evergreen ferns). Runs before the other life layers (early):
   logs and stumps claim their ground spots and the plants keep clear. The rule set + spatial hash is built by the sink (it needs the terrain sampler Ht and snDepth). */
import { featureNode } from '../../lib/featureNode.js';
import { bool } from '../../core/define.js';

export default featureNode({ id: 'legacy.floor', title: 'Forest floor (legacy)', key: 'floor', early: true, params: { floor: bool(true) } });
