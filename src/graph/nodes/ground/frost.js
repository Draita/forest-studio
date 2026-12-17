/* ground.frost - rime on grass / reed tips and fence faces, icicles: the rime strength (scaled by the nature amount in legacy.life). Fine replacement of
   legacy.frost (same `feature` output); sinks/foliage.js tints and hangs the icicles. Pure: no three.js. */
import { featureNode } from '../../lib/featureNode.js';
import { num } from '../../core/define.js';

export default featureNode({ id: 'ground.frost', title: 'Rime and Icicles', key: 'frost', domain: 'ground', params: { rime: num(0.5, { min: 0, max: 1 }) } });
