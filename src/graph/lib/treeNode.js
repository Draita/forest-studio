/*
 * treeNode.js - factory of the tree layer nodes: tree.layer (the live one) and the two old wrappers legacy.tree / legacy.ezTree (kept so old saves load; same layer spec). Every layer grows from its species group (lib/treeGroups.js).
 * A node = one 'trees' layer (KIND.trees.p of main.js plus its transform). Output `layer` = { kind, id, p, pos, rot, scale, plan }:
 *   p     the layer settings exactly as today's S objs hold them (preset, count, width, depth, seed, scale, vary, lean, twigs, branches, snow, well, bark, leaves, leaf, + pts / sk when linked)
 *   plan  treePlan(): the variant list = the argument tuples of treeGeo (gen/trees.js, which grows growBroad / growConifer / sketch skeletons); sinks/trees.js runs them.
 * `tree` takes the geometry of the layer's group instance (migrate.js wires group.out -> layerN.tree); the group's edits ride in data.params.gp, swapped parts in data.params.parts, a species override in data.params.species.
 * Inputs `pts` (frozen positions [x, z, ...] rows) and `sketch` (sketchtree.js sk object) stay null unless linked; a saved layer keeps them in the `data` asset param (data.params.pts, data.params.sk).
 */
import { defineNode, num, int, enumOf, bool, color, asset } from '../core/define.js';
import { T } from '../core/types.js';
import { treePlan, KIND_BARK } from './legacy.js';
import { skKey } from '../../gen/sketchtree.js';

export const treeNode = (id, title, presets, def, domain = 'legacy') =>
 defineNode({
  id,
  title,
  domain,
  version: 1,
  cost: 'fast',
  inputs: {
   pts: T.Any,
   sketch: T.Any,
   tree: T.Any,
   data: asset(),
   preset: enumOf(presets, def),
   count: int(1, { min: 1, max: 400 }),
   width: num(0, { min: 0, max: 400, unit: 'm' }),
   depth: num(0, { min: 0, max: 400, unit: 'm' }),
   seed: int(1, { min: 0, max: 9999 }),
   scale: num(1, { min: 0.1, max: 1.6 }),
   vary: num(0.25, { min: 0, max: 0.6 }),
   lean: num(5, { min: 0, max: 12, unit: '°' }),
   twigs: num(1.3, { min: 0.6, max: 2 }),
   branches: num(1, { min: 0.5, max: 3 }),
   snow: num(0.5, { min: 0, max: 1 }),
   well: num(1, { min: 0, max: 1 }),
   bark: color(KIND_BARK),
   leaves: bool(false),
   leaf: color('#56604a'),
   x: num(0, { min: -450, max: 450, unit: 'm' }),
   z: num(0, { min: -450, max: 450, unit: 'm' }),
   rot: num(0, { min: -360, max: 360, unit: '°' }),
   total: int(0, { min: 0, max: 20000 })
  },
  outputs: { layer: T.Any },
  run(i, ctx) {
   const p = { preset: i.preset, count: i.count, width: i.width, depth: i.depth, seed: i.seed, scale: i.scale, vary: i.vary, lean: i.lean, twigs: i.twigs, branches: i.branches, snow: i.snow, well: i.well, bark: i.bark, leaves: i.leaves, leaf: i.leaf };
   const dp = i.data?.params;
   if (dp?.gp && typeof dp.gp === 'object') p.gp = dp.gp;
   if (dp?.parts && typeof dp.parts === 'object') p.parts = dp.parts;
   if (typeof dp?.species === 'string') p.species = dp.species;
   const pts = Array.isArray(i.pts) && i.pts.length ? i.pts : i.data?.params?.pts;
   if (Array.isArray(pts) && pts.length) p.pts = pts;
   const sk = i.sketch ?? i.data?.params?.sk;
   if (sk && typeof sk === 'object' && Array.isArray(sk.S)) p.sk = sk;
   const plan = treePlan(p, i.total);
   return { layer: { kind: 'trees', id: ctx.nodeId, p, pos: [i.x, 0, i.z], rot: i.rot, scale: 1, plan, key: p.sk ? skKey(p.sk) : '' } };
  }
 });
