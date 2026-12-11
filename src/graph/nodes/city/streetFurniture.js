/*
 * city.streetFurniture - Curves (+ optional building walls and town anchors) -> Points with a `type` attribute: lanterns, wall lanterns, hanging lamps, LED poles,
 * traffic lights, benches, bollards, fountains, stalls, barrels, cars, hydrants ... Pure; the sink (gen/streets.js) grounds them on Ht and builds the meshes.
 * walls: [[x1, z1, x2, z2]..] building facade segments (any), anchors: Points with attrs.type gate | church | market.
 * Points: rot = yaw (rad, prop front +z), scale = 1 (hanging-lamp: wire span in m), attrs.type[] string, attrs.v Float32Array 0..1 variant seed.
 */
import { defineNode, enumOf, num, int, bool } from '../../core/define.js';
import { T, makePoints } from '../../core/types.js';
import { curvesToList, planStreets, findJunctions } from '../../../lib/streetPlan.js';
import { placeFurniture } from '../../../lib/streetPlace.js';

export default defineNode({
 id: 'city.streetFurniture',
 title: 'Street Furniture',
 domain: 'city',
 version: 1,
 cost: 'fast',
 inputs: {
  curves: T.Curves,
  anchors: T.Points,
  walls: T.Any,
  era: enumOf(['old', 'modern', 'mixed'], 'old'),
  coreX: num(0, { min: -2000, max: 2000, unit: 'm' }),
  coreZ: num(0, { min: -2000, max: 2000, unit: 'm' }),
  coreR: num(60, { min: 5, max: 1000, unit: 'm' }),
  lamps: bool(true),
  furniture: bool(true),
  lampSpacing: num(30, { min: 12, max: 80, unit: 'm' }),
  density: num(1, { min: 0.2, max: 3 }),
  cap: int(2000, { min: 1, max: 5000 })
 },
 outputs: {
  points: T.Points
 },
 run(i, ctx) {
  const rng = ctx.rng;
  const seed = Math.floor(rng() * 1e6);
  const specs = planStreets(curvesToList(i.curves), { era: i.era, coreX: i.coreX, coreZ: i.coreZ, coreR: i.coreR, seed });
  const J = findJunctions(specs);
  const A = i.anchors;
  const anchors = [];
  for (let k = 0; k < (A?.n ?? 0); k++) if (A.attrs?.type?.[k]) anchors.push({ type: A.attrs.type[k], x: A.P[3 * k], z: A.P[3 * k + 2] });
  const walls = Array.isArray(i.walls) ? i.walls.filter(w => Array.isArray(w) && w.length === 4 && w.every(Number.isFinite)) : [];
  const list = placeFurniture(specs, J, { lamps: i.lamps, furniture: i.furniture, lampSpacing: i.lampSpacing, density: i.density, walls, anchors }, rng).slice(0, i.cap);
  const out = makePoints(list.length);
  const type = [];
  const v = new Float32Array(list.length);
  list.forEach((o, k) => {
   out.P[3 * k] = o.x;
   out.P[3 * k + 2] = o.z;
   out.N[3 * k + 1] = 1;
   out.rot[k] = o.rot;
   out.scale[k] = o.scale;
   out.id[k] = k;
   type.push(o.type);
   v[k] = o.v;
  });
  out.attrs = { type, v };
  return { points: out };
 }
});
