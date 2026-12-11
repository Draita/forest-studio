/*
 * city.streetSurface - Curves (+ width / class attrs) -> street ribbon specs and junctions. Pure: no heights, no meshes (the sink lays them on Ht + 0.05).
 * ribbon { id, pts [[x, z]..], width, cls main|lane|alley|plaza|court, era, surface cobble|setts|herringbone|fan|asphalt|pavers, pattern, gutter center|edge,
 *          kerb, sidewalk (m, modern), markings, seed }.   era: old (cobbles), modern (asphalt, sidewalks, markings), mixed (cobble core inside coreR, asphalt ring).
 * Planning code lives in src/lib/streetPlan.js (shared with the mesh sink).
 */
import { defineNode, enumOf, num, bool } from '../../core/define.js';
import { T } from '../../core/types.js';
import { curvesToList, planStreets, findJunctions } from '../../../lib/streetPlan.js';

export default defineNode({
 id: 'city.streetSurface',
 title: 'Street Surface',
 domain: 'city',
 version: 1,
 cost: 'fast',
 inputs: {
  curves: T.Curves,
  era: enumOf(['old', 'modern', 'mixed'], 'old'),
  coreX: num(0, { min: -2000, max: 2000, unit: 'm' }),
  coreZ: num(0, { min: -2000, max: 2000, unit: 'm' }),
  coreR: num(60, { min: 5, max: 1000, unit: 'm' }),
  kerbs: bool(true),
  sidewalks: bool(true),
  markings: bool(true)
 },
 outputs: {
  ribbons: T.Any,
  junctions: T.Any
 },
 run(i, ctx) {
  const specs = planStreets(curvesToList(i.curves), { ...i, seed: Math.floor(ctx.rng() * 1e6) });
  return { ribbons: specs, junctions: findJunctions(specs) };
 }
});
