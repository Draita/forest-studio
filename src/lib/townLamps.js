/*
 * townLamps.js - street lamps of the old town sink (graph/sinks/city.js). Pure placement: the old-era rules of lib/streetPlace.js placeFurniture (lantern posts along the lanes and at the crossings,
 * wall lanterns on street-facing facades, hanging lamps over the narrow lanes) run on the town's own road graph, then lamps too near a door, a well / stall, a parked car or a footprint are dropped.
 * townLamps(town, specs, chain) -> [{ type, x, z, rot, v, scale }] in the propSet shape; specs = the finished BuildingSpecs (modules); chain = chainEdges (sinks/townRun.js), passed in so this file stays free of the graph code.
 * Tuning: streetKit.json oldLamps (+ the lamps block). The pool of each lamp: gen/poolLight.js, wall lanterns moved oldLamps.wallOut out from the facade.
 */
import { mul } from './util.js';
import { planStreets, findJunctions } from './streetPlan.js';
import { placeFurniture } from './streetPlace.js';
import { floorRing } from '../graph/nodes/building/common.js';
import { segDist } from '../graph/lib/citygeo.js';
import { inside } from '../graph/lib/townGrid.js';
import KIT from './streetKit.json' with { type: 'json' };

const OL = KIT.oldLamps;

/* world positions [x, z] of the ground-floor doors on the street walls of the finished specs */
export function doorSpots(specs) {
 const out = [];
 for (const spec of specs) {
  if (!spec?.footprint) continue;
  const R = floorRing(spec, 0);
  for (const m of spec.modules ?? []) {
   if (m.type !== 'door' || m.floor !== 0) continue;
   const a = R[m.wall];
   const b = R[(m.wall + 1) % R.length];
   if (!a || !b) continue;
   const len = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
   out.push([a[0] + ((b[0] - a[0]) / len) * m.u, a[1] + ((b[1] - a[1]) / len) * m.u]);
  }
 }
 return out;
}
export function townLamps(town, specs, chain) {
 const S = town?.streets;
 if (!S?.edges?.length) return [];
 const edges = S.edges.filter(e => e.cls !== 'track');
 const list = chain({ verts: S.verts, edges });
 const streets = planStreets(list, { era: 'old', seed: 1 });
 const J = findJunctions(streets);
 /* street-facing facade segments: the wall lanterns and the hanging lamps' wires find them */
 const walls = [];
 for (const s of town.specs ?? []) for (const w of s.walls ?? []) if (w.street) walls.push([w.a[0], w.a[1], w.b[0], w.b[1]]);
 const rng = mul(S.verts.length * 613 + 29);
 const all = placeFurniture(streets, J, { lamps: true, furniture: false, people: false, lampSpacing: OL.lampSpacing, walls }, rng).filter(o => OL.types.includes(o.type));
 const doors = doorSpots(specs);
 const fps = specs.map(s => s?.footprint).filter(Boolean);
 const spec = (town.specials ?? []).map(s => s.p);
 const cars = town.life?.cars ?? [];
 const out = [];
 for (const o of all) {
  if (out.length >= OL.cap) break;
  if (doors.some(d => Math.hypot(d[0] - o.x, d[1] - o.z) < OL.doorClear)) continue;
  if (spec.some(p => Math.hypot(p[0] - o.x, p[1] - o.z) < OL.specialClear)) continue;
  if (cars.some(c => Math.hypot(c.x - o.x, c.z - o.z) < OL.carClear)) continue;
  if (fps.some(f => inside(o.x, o.z, f))) continue;
  /* posts stand clear of the walls; wall lanterns and hanging lamps hang on / between them */
  if (o.type === 'lantern-post' && fps.some(f => f.some((p, i) => segDist([o.x, o.z], p, f[(i + 1) % f.length]) < OL.footprintClear))) continue;
  out.push(o);
 }
 return out;
}
