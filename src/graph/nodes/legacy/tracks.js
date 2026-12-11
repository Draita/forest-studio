/* legacy.tracks - features/tracks.js (animal tracks in the snow). Defaults / limits from the feature's `defaults.nature` / `lim.nature`. */
import { featureNode } from '../../lib/featureNode.js';
import { bool, num } from '../../core/define.js';

export default featureNode({ id: 'legacy.tracks', title: 'Tracks (legacy)', key: 'tracks', params: { tracks: bool(true), trackN: num(3, { min: 0, max: 8, step: 1 }) } });
