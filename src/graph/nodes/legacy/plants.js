/* legacy.plants - features/plants.js (dead grass, bracken, bramble and young spruces poking through the snow, lifePlants). */
import { featureNode } from '../../lib/featureNode.js';
import { bool, num } from '../../core/define.js';

export default featureNode({ id: 'legacy.plants', title: 'Ground plants (legacy)', key: 'plants', params: { plants: bool(true), plantAmt: num(1, { min: 0, max: 2 }) } });
