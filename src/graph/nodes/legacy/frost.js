/* legacy.frost - features/frost.js (rime on grass / reed tips and fence faces, icicles; gen/frost.js). S.nature.rime scaled by the nature amount. */
import { featureNode } from '../../lib/featureNode.js';
import { num } from '../../core/define.js';

export default featureNode({ id: 'legacy.frost', title: 'Rime and icicles (legacy)', key: 'frost', params: { rime: num(0.5, { min: 0, max: 1 }) } });
