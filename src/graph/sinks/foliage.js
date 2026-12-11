/*
 * sinks/foliage.js - the rest of main.js buildLife: ground plants (foliage.plants), light weather (legacy.weather), rime and icicles (legacy.frost).
 * Runs after sinks/ground.js, which cleared LIFE and built the stands context (ctx.life = { a, st }); it closes the pass (lodKey = '', dirty('scene')).
 *
 * apply(outputs, ctx)   ctx = { graph, host, life }
 * dispose()
 *
 * Ground plants: the placement comes from the plant nodes (foliage.plantPoints -> foliage.plantFit -> scatter.filter -> one scatter.instanceOnPoints per asset, ids plantPts / plantFit / plantKeep / <kind>Inst).
 *   - Without host.plantEnv the kept Points of the four *Inst nodes are instanced as they are (the graph's own stands estimate, terrain and snow depth).
 *   - With host.plantEnv(st) -> { ground(x, z), depth(x, z), wet(x, z) } the decision of plantFit (lib/plantRules.js fitPlants) is re-run on the plantPts candidates with the real
 *     stands of the grown trees (st.rho, st.TR, st.ob), terrain, snow depth and water. Either way features/plants.js only culls to the camera (60 m, in front), applies the ground reserve and builds the LOD meshes.
 * host: host.feature(key), host.frostPlaced({ tint, icicles }) (features/frost.js frostPlaced, fine graph), host.lifeDone()   (lodKey = ''; dirty('scene'), buildLife lines 2863-2864; also window.fsLife = { ms } after the plants as buildLife does), optional host.plantEnv(st)
 * The other feature life() builders keep reading S.nature / S.snowfall (synced by sinks/ground.js through host.syncNature) and the scene through main.js, as today.
 */
import { pick } from '../lib/legacy.js';
import { pick as take } from '../lib/points.js';
import { fitPlants, densities, KINDS } from '../lib/plantRules.js';

const KEYS = ['plants', 'weather', 'frost'];

/* the plant Points per kind [grass, fern, bramble, spruce] or null when the graph has no plant chain */
export function plantInstances(outputs, ctx) {
 const env = ctx.host.plantEnv?.(ctx.life.st);
 const cand = outputs.get('plantPts')?.points;
 if (env && cand && ctx.life.st) {
  const { st, a } = ctx.life;
  const O = [];
  const D = densities(st.TR, O);
  const r = fitPlants(cand, { rho: st.rho, big: D.big, hit: (x, z, pad = 0.2) => { let h = 0; st.ob(x, z, t => (h ||= Math.hypot(x - t[0], z - t[1]) < t[2] + pad)); return !!h; }, ground: env.ground, depth: env.depth, wet: env.wet, amount: a.pl });
  const kept = take(cand, Array.from(r.keep.keys()).filter(k => r.keep[k]));
  const idx = Array.from(r.keep.keys()).filter(k => r.keep[k]);
  kept.attrs.density = Float32Array.from(idx, k => r.density[k]);
  idx.forEach((k, j) => (kept.P[3 * j + 1] = r.y[k]));
  const per = [...KINDS, 'seedling'].map((_, kd) => take(kept, Array.from(kept.attrs.kind.keys()).filter(j => kept.attrs.kind[j] === kd)));
  return per[4].n ? per : per.slice(0, 4); /* the optional seedling kind rides along only when it has points */
 }
 const out = KINDS.map(k => outputs.get(k + 'Inst')?.points);
 const sd = outputs.get('seedlingInst')?.points;
 return out.every(Boolean) ? (sd?.n ? [...out, sd] : out) : null;
}

export function apply(outputs, ctx) {
 const n = pick(outputs, ctx.graph, 'legacy.life')[0];
 if (!ctx.life) return;
 const { host } = ctx;
 const { a, st } = ctx.life;
 for (const f of n ? n.out.life.features.filter(f => KEYS.includes(f.key)) : []) host.feature(f.key)?.life?.({ a, st, inst: f.key === 'plants' ? plantInstances(outputs, ctx) : undefined });
 host.lifeDone();
 ctx.life = null;
}

export function dispose() {}
