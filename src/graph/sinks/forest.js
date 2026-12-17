/*
 * sinks/forest.js - applies legacy.forest outputs to the scene.
 *
 * apply(outputs, ctx)   outputs = evaluator result.out (Map nodeId -> { socket: value }), ctx = { graph, host }
 * dispose()             forget the last applied scene
 *
 * host (supplied by main.js, see the integration list in the phase 0b report):
 *   host.growForest(scene, terrainPatch) -> info   main.js growForest() lines 4560-4571 without the forest() call (that is the node now):
 *        delete every object in `objs`, S.terrain = DEF().terrain + terrainPatch, buildTerrain(), applyState(scene, keep), returns { ...scene.info, cam }
 *   host.clearObjs()                               objs.children.slice().forEach(del)
 * The terrain is built by legacy.terrain / legacy.erosion upstream; its patch (forestTerrain) arrives here only to be assigned into S.terrain before applyState.
 */
import { hashAny } from '../core/types.js';
import { pick } from '../lib/legacy.js';

let last = '';

export function apply(outputs, ctx) {
 const nodes = pick(outputs, ctx.graph, 'legacy.forest');
 if (!nodes.length) {
  if (last) ctx.host.clearObjs();
  last = '';
  return null;
 }
 const n = nodes[0];
 const k = hashAny([n.out.scene, n.out.terrain]);
 if (k === last) return null;
 last = k;
 return ctx.host.growForest(n.out.scene, n.out.terrain);
}

export function dispose() {
 last = '';
}
