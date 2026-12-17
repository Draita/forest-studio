/*
 * featureNode.js - factory of the coarse wrappers for the src/features/* registry entries (tracks, wells, plants, floor, frost, weather).
 * One node per feature: its S.nature / S.snowfall settings as parameters (names, defaults and limits copied from the feature file's `defaults` and `lim`),
 * output `feature` = { key, early, ...settings }. legacy.life collects them; sinks/ground.js and sinks/foliage.js run the feature's life() builder.
 * `stands` is a dependency only (the forest scene / tree layers the feature reads in main.js buildLife): linking it makes the feature re-run when the stands change.
 */
import { defineNode } from '../core/define.js';
import { T } from '../core/types.js';

export const featureNode = ({ id, title, key, early = false, params, cost = 'fast', domain = 'legacy' }) =>
 defineNode({
  id,
  title,
  domain,
  version: 1,
  cost,
  inputs: { stands: T.Any, ...params },
  outputs: { feature: T.Any },
  run(i) {
   const f = { key, early };
   for (const k of Object.keys(params)) f[k] = i[k];
   return { feature: f };
  }
 });
