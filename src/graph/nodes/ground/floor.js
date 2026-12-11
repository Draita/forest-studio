/* ground.floor - the forest-floor switch (fallen logs, stumps, moss, mushrooms, evergreen ferns). Fine replacement of legacy.floor: same `feature` output
   ({ key: 'floor', early: true, floor }), runs before the other life layers. The placement rules are ground.layerStack + ground.logs (groups/legacyFloor.json);
   sinks/ground.js builds the meshes from the feature. Pure: no three.js. */
import { featureNode } from '../../lib/featureNode.js';
import { bool } from '../../core/define.js';

export default featureNode({ id: 'ground.floor', title: 'Forest Floor', key: 'floor', early: true, domain: 'ground', params: { floor: bool(true) } });
