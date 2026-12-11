/*
 * sinks/ground.js - the ground layers of main.js buildLife: forest floor (legacy.floor, early), animal tracks (legacy.tracks) and tree wells (legacy.wells, applied per tree layer).
 * Runs first of the two life sinks: it clears LIFE and builds the stands context `st` (buildLife lines 2813-2857) that sinks/foliage.js reuses through ctx.life.
 *
 * apply(outputs, ctx)   ctx = { graph, host, life: {} (scratch shared by ground and foliage within one pass) }
 * dispose()
 *
 * host:
 *   host.syncNature(life)    write life.amount / life.reroll and every feature's settings into S.nature (and weather's into S.snowfall): the feature builders still read S in phase 0
 *   host.lifeClear()         buildLife lines 2813-2817 (remove and dispose LIFE children, lifeC = camera position)
 *   host.lifeStands(a) -> st | null   lines 2818-2857: TR / O / ST from the tree layers, floorRules, only when a.tr || a.pl || a.un
 *   host.floorPlaced(placement) / host.trackMesh(quads)   features/floor.js lifeFloorPlaced, features/tracks.js trackMesh: meshes from the ground.floorPlace / ground.trackQuads outputs (fine graph)
 *   host.feature(key) -> the entry of src/features.js ({ life, pt, ... })
 *   host.rewell()            natSync: objs.traverse(o => o.userData.wp && wells(o)); dirty('scene')   (when the Under trees amount changed)
 */
import { hashAny } from '../core/types.js';
import { pick } from '../lib/legacy.js';

let last = '';
let lastUn = null;

export function apply(outputs, ctx) {
 const n = pick(outputs, ctx.graph, 'legacy.life')[0];
 if (!n) return;
 const { host } = ctx;
 const life = n.out.life;
 const plaster = pick(outputs, ctx.graph, 'legacy.windPlaster')[0]?.out.plaster;
 const a = { ...life.a, wd: plaster?.wd ?? 0 };
 /* the stands come from the tree layers and the forest scene, so their params and outputs are part of the key */
 const stands = ['tree.layer', 'legacy.tree', 'legacy.ezTree', 'legacy.forest'].flatMap(t => pick(outputs, ctx.graph, t).map(m => [m.id, m.node.params, m.out]));
 const k = hashAny([life, a, stands]);
 if (k === last && !ctx.force) return;
 last = k;
 host.syncNature(life);
 if (lastUn != null && lastUn !== a.un) host.rewell();
 lastUn = a.un;
 host.lifeClear();
 const st = host.lifeStands(a);
 ctx.life = { a, st, plaster };
 /* the builders test their own on / amount (a.tr, a.un, a.pl, S.nature.floor), as in buildLife */
 /* fine graph: the placement nodes already ran (matrices / quads in their outputs), the sink only builds the meshes; legacy graph: the feature builders do both */
 const fp = pick(outputs, ctx.graph, 'ground.floorPlace')[0]?.out.placement;
 const tq = pick(outputs, ctx.graph, 'ground.trackQuads')[0]?.out.quads;
 for (const f of life.features.filter(f => f.key === 'floor' || f.key === 'tracks')) {
  if (f.key === 'floor' && fp && host.floorPlaced) st && f.floor !== false && (a.un || a.pl) && host.floorPlaced(fp);
  else if (f.key === 'tracks' && tq && host.trackMesh) st && a.tr && host.trackMesh(tq);
  else host.feature(f.key)?.life?.({ a, st });
 }
}

export function dispose(ctx) {
 ctx?.host.lifeClear();
 last = '';
 lastUn = null;
}
