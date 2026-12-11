/*
 * sinks/foliage.js - the rest of main.js buildLife: ground plants (legacy.plants), light weather (legacy.weather), rime and icicles (legacy.frost).
 * Runs after sinks/ground.js, which cleared LIFE and built the stands context (ctx.life = { a, st }); it closes the pass (lodKey = '', dirty('scene')).
 *
 * apply(outputs, ctx)   ctx = { graph, host, life }
 * dispose()
 *
 * host: host.feature(key), host.frostPlaced({ tint, icicles }) (features/frost.js frostPlaced, fine graph), host.lifeDone()   (lodKey = ''; dirty('scene'), buildLife lines 2863-2864; also window.fsLife = { ms } after the plants as buildLife does)
 * The feature life() builders keep reading S.nature / S.snowfall (synced by sinks/ground.js through host.syncNature) and the scene through main.js, as today.
 */
import { pick } from '../lib/legacy.js';

const KEYS = ['plants', 'weather', 'frost'];

export function apply(outputs, ctx) {
 const n = pick(outputs, ctx.graph, 'legacy.life')[0];
 if (!ctx.life) return;
 const { host } = ctx;
 const { a, st } = ctx.life;
 const fr = pick(outputs, ctx.graph, 'ground.frostPlace')[0]?.out;
 for (const f of n ? n.out.life.features.filter(f => KEYS.includes(f.key)) : []) {
  /* fine graph: ground.frostPlace holds the rime strength and the icicle points, the sink builds the tint and the mesh */
  if (f.key === 'frost' && fr && host.frostPlaced) host.frostPlaced(fr);
  else host.feature(f.key)?.life?.({ a, st });
 }
 host.lifeDone();
 ctx.life = null;
}

export function dispose() {}
