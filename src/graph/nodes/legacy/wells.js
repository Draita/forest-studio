/* legacy.wells - features/wells.js (snow wells and litter under the stands: wells / wellGeo in main.js, applied per tree layer). */
import { featureNode } from '../../lib/featureNode.js';
import { bool, num } from '../../core/define.js';

export default featureNode({ id: 'legacy.wells', title: 'Tree wells (legacy)', key: 'under', params: { under: bool(true), underAmt: num(0.8, { min: 0, max: 1 }) } });
