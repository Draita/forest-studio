/*
 * sinks/trees.js - applies tree.layer (and old legacy.tree / legacy.ezTree) layers: grows each plan's variants with treeGeo (gen/trees.js: growBroad, growConifer, sketch skeletons, ez-tree presets)
 * and hands them to the layer builder, which keeps placement, materials and lodInst exactly as main.js builders.trees does (that part stays in main.js for phase 0:
 * it is ~250 lines of scene glue around wells, snags, juveniles and the stand lattice; it moves into sinks/trees.js once the tree nodes are split).
 *
 * apply(outputs, ctx)   ctx = { graph, host }
 * dispose()             remove every layer this sink made
 *
 * host:
 *   host.treeGeo(preset, seed, twigs, snow, base, hh, cls, sk, br)   gen/trees.js treeGeo (cached by its own key)
 *   host.barkBase(plan) -> THREE.Color | null    null when a bark map / scan applies (main.js: TEX.bark.map || scanBark(species)), else new THREE.Color(plan.bark)
 *   host.setLayer(id, layer, G, bc)    create or update the objs entry `id` (userData.kind 'trees', p = layer.p, position layer.pos, rotation.y = layer.rot * D2R, scale layer.scale)
 *                                      and run the rest of builders.trees (from `if (!N) return` on) with the grown variants G
 *   host.removeLayer(id)
 * The wind plaster is baked here through sinks/wind.js windG (the windG call that builders.trees makes after growing).
 */
import { hashAny } from '../core/types.js';
import { pick } from '../lib/legacy.js';
import { windG } from './wind.js';

const made = new Map();

export function apply(outputs, ctx) {
 const { graph, host } = ctx;
 const layers = ['tree.layer', 'legacy.tree', 'legacy.ezTree'].flatMap(t => pick(outputs, graph, t));
 const plaster = pick(outputs, graph, 'legacy.windPlaster')[0]?.out.plaster ?? null;
 const alive = new Set();
 for (const n of layers) {
  const layer = n.out.layer;
  alive.add(layer.id);
  const k = hashAny([layer, plaster]);
  if (made.get(layer.id) === k) continue;
  const plan = layer.plan;
  const bc = host.barkBase(plan);
  const G = plan.variants.map(v => host.treeGeo(plan.preset, v.seed, v.twigs, plan.snow, bc, v.hh, v.cls, plan.sk, plan.branches));
  windG(G, bc, layer.p.snow ?? 0.5, plaster);
  host.setLayer(layer.id, layer, G, bc);
  made.set(layer.id, k);
 }
 for (const id of [...made.keys()])
  if (!alive.has(id)) {
   made.delete(id);
   host.removeLayer(id);
  }
}

export function dispose(ctx) {
 for (const id of made.keys()) ctx?.host.removeLayer(id);
 made.clear();
}
