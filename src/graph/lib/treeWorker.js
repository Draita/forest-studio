/* treeWorker.js - grows species group trees (treeGroups.js growGroup) off the main thread for sinks/groupGeo.js treeNeed: { id, p, seed, hh, tint, k } in, { id, g, s, k } out:
   g the tree.treeOutput geometry, s its parts shaded for the layer (groupShade.js shadeGroup with the bark tint; groupGeo.js groupShape wraps them when its key is still k).
   The arrays of g are copied, not transferred: they stay in this worker's evaluator cache, so the same shape sent here again reruns only from the edited node down (groupGeo.js sends a seed to the same worker). */
import { growGroup, clearGroups } from './treeGroups.js';
import { shadeGroup, shadeBufs } from './groupShade.js';

self.onmessage = ({ data: { id, p, seed, hh, tint, k, clear } }) => {
 if (clear) return void clearGroups(); /* { clear: 1 }: groupGeo.js shapesFrom, a scene replace */
 try {
  const g = growGroup(p, seed, hh),
   s = g && shadeGroup(g, p, tint);
  self.postMessage({ id, g, s, k }, s ? shadeBufs(s) : []);
 } catch (e) {
  self.postMessage({ id, error: e.message || String(e) });
 }
};
