/* ground.trackPlan - animal tracks in the snow: on / count. Fine replacement of legacy.tracks (same `feature` output); the trail walk itself is ground.tracks,
   sinks/ground.js lays the footprint quads. Pure: no three.js. */
import { featureNode } from '../../lib/featureNode.js';
import { bool, num } from '../../core/define.js';

export default featureNode({ id: 'ground.trackPlan', title: 'Animal Tracks', key: 'tracks', domain: 'ground', params: { tracks: bool(true), trackN: num(3, { min: 0, max: 8, step: 1 }) } });
