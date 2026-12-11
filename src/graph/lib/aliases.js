/*
 * aliases.js - node ids that were renamed or removed; core/graph.js normalizeNode() maps an old saved node type to its current one at load time (params stay as they were).
 *   legacy.tree / legacy.ezTree   the old tree layer wrappers: tree.layer takes the same layer spec (its preset list holds the Bush presets too)
 *   ground.windPlaster            moved to atmosphere/windPlaster
 */
export const NODE_ALIAS = {
 'legacy.tree': 'tree.layer',
 'legacy.ezTree': 'tree.layer',
 'ground.windPlaster': 'atmosphere.windPlaster'
};
