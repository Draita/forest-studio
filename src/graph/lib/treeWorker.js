/* treeWorker.js - grows species group trees (treeGroups.js growGroup) off the main thread for sinks/groupGeo.js treeNeed: { id, p, seed, hh } in, { id, g } (the tree.treeOutput geometry) out.
   The arrays are copied, not transferred: they stay in this worker's evaluator cache, so the same shape sent here again reruns only from the edited node down (groupGeo.js sends a seed to the same worker). */
import { growGroup } from './treeGroups.js';

self.onmessage = ({ data: { id, p, seed, hh } }) => {
 try {
  self.postMessage({ id, g: growGroup(p, seed, hh) });
 } catch (e) {
  self.postMessage({ id, error: e.message || String(e) });
 }
};
