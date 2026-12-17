/* foliage.plants - the ground plants switch (dead grass, bracken, bramble, young spruces poking through the snow): same `feature` contract as the old legacy.plants, so legacy.life / foliage.life and the foliage sink read it unchanged.
   The assets are foliage.grass / fern / bramble / spruce, the placement foliage.plantScatter. */
import { featureNode } from '../../lib/featureNode.js';
import { bool, num } from '../../core/define.js';

export default featureNode({ id: 'foliage.plants', title: 'Ground plants', key: 'plants', domain: 'foliage', params: { plants: bool(true), plantAmt: num(1, { min: 0, max: 2 }) } });
