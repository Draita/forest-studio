/*
 * street-furniture-probe - placeFurniture on modern and mixed layouts: counts per prop type, props in the road, NaN, determinism.
 *   node tools/graph/street-furniture-probe.mjs
 */
import { planStreets, findJunctions, nearestOn, demoCurves } from '../../src/lib/streetPlan.js';
import { placeFurniture } from '../../src/lib/streetPlace.js';
import { mul } from '../../src/lib/util.js';

const grid = () => {
 const L = [];
 for (let k = -2; k <= 2; k++) {
  L.push({ pts: [[-150, k * 50], [0, k * 50 + 2], [150, k * 50]], width: k === 0 ? 8 : 6, cls: k % 2 === 0 ? 'main' : 'lane' });
  L.push({ pts: [[k * 50, -150], [k * 50 + 1, 0], [k * 50, 150]], width: k === 0 ? 8 : 5, cls: k === 0 ? 'main' : 'lane' });
 }
 return L;
};
/* cars and manholes belong on the asphalt; old-town clutter and hanging lamps are old-era rules, not checked here */
const IN_ROAD_OK = new Set(['car', 'car-modern', 'car-capped', 'car-dusted', 'bare-bay', 'manhole', 'hanging-lamp', 'barrel', 'crate', 'sled', 'woodpile', 'handcart', 'lantern-post', 'bollard', 'signpost', 'bench']);
let bad = 0;
const layouts = [
 ['modern avenue', demoCurves('avenue').map(c => c), { era: 'modern' }],
 ['modern grid', grid(), { era: 'modern' }],
 ['mixed grid', grid(), { era: 'mixed', coreX: 0, coreZ: 0, coreR: 70 }],
 ['old grid', grid(), { era: 'old' }]
];
for (const [name, list, opts] of layouts) {
 const specs = planStreets(list, { seed: 3, ...opts });
 const run = () => placeFurniture(specs, findJunctions(specs), { lampSpacing: 30 }, mul(11));
 const J = findJunctions(specs);
 const out = run();
 const again = run();
 const counts = {};
 let road = 0;
 const roadBy = {};
 let nan = 0;
 for (const o of out) {
  counts[o.type] = (counts[o.type] ?? 0) + 1;
  if (![o.x, o.z, o.rot, o.scale].every(Number.isFinite)) nan++;
  if (!IN_ROAD_OK.has(o.type) && specs.some(s => nearestOn(s.pts, o.x, o.z).d < s.width / 2 - 0.05)) {
   road++;
   roadBy[o.type] = (roadBy[o.type] ?? 0) + 1;
  }
 }
 const det = JSON.stringify(out) === JSON.stringify(again);
 if (road || nan || !det) bad++;
 console.log(`${name}: ${J.length} junctions, ${out.length} props, inRoad ${road} ${JSON.stringify(roadBy)}, NaN ${nan}, deterministic ${det}`);
 console.log('  ' + Object.entries(counts).sort().map(([k, v]) => `${k}:${v}`).join(' '));
}
process.exit(bad ? 1 : 0);
