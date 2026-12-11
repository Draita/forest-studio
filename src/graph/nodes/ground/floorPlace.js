/* ground.floorPlace - forest-floor placement data (logs, stumps, ferns, small litter): matrices + colours per mesh group, no three.js (lib/floorPlace.js placeFloor, identical to the
   original gen/floor.js buildFloor, see tools/graph/ground-floor-check.mjs). The sink builds the InstancedMeshes from `placement`.
   Inputs: stands (the per-layer tree rows [{ W: [[x,z,crown,h]], con, sn }], host/forest supplied), height / depth / wet (Field or function (x,z)), cam {x,z} + fw {x,z}|null,
   life (legacy.life output: amount + a.un / a.pl), scans (optional (type, vi, sn) -> { L, n, P, N } scan arrays; without them logs use L = 4 and decorations are skipped), seed, reach. */
import { defineNode, num } from '../../core/define.js';
import { T } from '../../core/types.js';
import { floorRules, placeFloor } from '../../lib/floorPlace.js';

const fn = f => (f && typeof f.sample === 'function' ? (x, z) => f.sample(x, z) : typeof f === 'function' ? f : () => 0);

export default defineNode({
 id: 'ground.floorPlace',
 title: 'Floor Placement',
 domain: 'ground',
 version: 1,
 cost: 'slow',
 inputs: { stands: T.Any, height: T.Any, depth: T.Any, wet: T.Any, cam: T.Any, fw: T.Any, life: T.Any, scans: T.Any, seed: num(0, { min: 0, max: 1e9 }), reach: num(60, { min: 10, max: 200, unit: 'm' }) },
 outputs: { placement: T.Any },
 run(i) {
  const stands = Array.isArray(i.stands) ? i.stands : [];
  const TR = stands.flatMap(s => s.W.map(w => [...w, s.con]));
  const ht = fn(i.height);
  const depth = fn(i.depth);
  const wet = fn(i.wet);
  const a = i.life?.a ?? {};
  const k = i.life && typeof i.life.amount === 'number' ? i.life.amount : 1;
  const amt = { un: a.un ?? 0.8 * k, pl: a.pl ?? k };
  const R = floorRules({ TR, ht, depth, wet, sd: i.seed });
  return { placement: placeFloor({ R, stands, TR, amt, cam: i.cam ?? { x: 0, z: 0 }, fw: i.fw ?? null, ht, depth, sd: i.seed, reach: i.reach, scan: i.scans || undefined }) };
 }
});
