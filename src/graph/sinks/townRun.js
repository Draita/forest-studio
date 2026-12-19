/*
 * sinks/townRun.js - evaluates the default old-town graph for a `town` layer. runTown(p, { H, wet, at }) samples the host height / water into Fields
 * (group-local x/z, `at` = the layer position), feeds them to the graph through lib/externals.js, and returns { specs, streets, wall, specials, lots, life, trails } (trails = seeded boot prints in the snow, lib/townTrails.js, drawn by sinks/townPrints.js).
 * p.era picks the graph: 'old' = town-old.json (walled medieval town), 'modern' = town-modern.json (tensor field -> streamlines -> road blocks -> lots, no wall),
 * 'mixed' = the modern graph with an old core: blocks within p.coreR (default 40% of the radius) of the centre get old lots and styles (nodes/city/lotPresets.json "era").
 * Modern and mixed also return list = the street polylines [{ pts, width, cls }] chained from the road graph, for the street layer build in main.js (era / coreR follow the town).
 */
import { registry } from '../core/registry.js';
import * as G from '../core/graph.js';
import { createEvaluator } from '../core/eval.js';
import { TiledField } from '../core/tiles.js';
import { setExternal } from '../lib/externals.js';
import oldGraph from '../graphs/town-old.json' with { type: 'json' };
import modernGraph from '../graphs/town-modern.json' with { type: 'json' };
import { townLife } from '../../lib/oldTownCars.js';
import { townTrails } from '../../lib/townTrails.js';

const CELL = 4;
const set0 = (g, id, k, v) => G.setParam(g, id, k, v, registry);

function field(R, at, fn) {
 const n = Math.ceil((2 * R + 80) / CELL);
 const f = new TiledField({ nx: n, nz: n, x0: -R - 40, z0: -R - 40, cell: CELL });
 for (let j = 0; j < n; j++) {
  for (let i = 0; i < n; i++) f.set(i, j, fn(f.x0 + (i + 0.5) * CELL + at[0], f.z0 + (j + 0.5) * CELL + at[1]));
 }
 return f;
}

/* the road graph's edges chained into polylines through degree-2 vertices of one class (a street = one polyline, so junctions form only at real crossings) */
export function chainEdges(roads) {
 const { verts, edges } = roads;
 const adj = new Map();
 edges.forEach((e, k) => {
  for (const v of [e.a, e.b]) (adj.get(v) || adj.set(v, []).get(v)).push(k);
 });
 const used = new Set();
 const out = [];
 const walk = (k0, from) => {
  const pts = [verts[from]];
  let k = k0;
  let v = from;
  for (;;) {
   used.add(k);
   const e = edges[k];
   v = e.a === v ? e.b : e.a;
   pts.push(verts[v]);
   const nx = adj.get(v);
   if (nx.length !== 2) break;
   const n = nx[0] === k ? nx[1] : nx[0];
   if (used.has(n) || edges[n].cls !== e.cls || edges[n].w !== e.w) break;
   k = n;
  }
  out.push({ pts, width: edges[k0].w, cls: edges[k0].cls === 'main' ? 'main' : 'lane' });
 };
 /* chains start at junctions and dead ends first, then the leftover loops */
 edges.forEach((e, k) => {
  if (used.has(k)) return;
  for (const v of [e.a, e.b]) if (adj.get(v).length !== 2) return walk(k, v);
 });
 edges.forEach((e, k) => !used.has(k) && walk(k, e.a));
 return out;
}

/* p: { seed, era, radius, cells, wall, gates, lanes, streetW, coreR }; returns data in layer-local x/z, y absolute world */
export function runTown(p, { H, wet, at }) {
 const R = p.radius;
 const era = p.era === 'modern' || p.era === 'mixed' ? p.era : 'old';
 if (era !== 'old') return runModern(p, { H, wet, at }, era);
 const { graph: g } = G.loadGraph(structuredClone(oldGraph), registry);
 const set = (id, k, v) => G.setParam(g, id, k, v, registry);
 const rev = (Math.round(at[0] * 10) ^ Math.round(at[1] * 10) ^ ((p.seed * 7919) | 0)) >>> 0;
 setExternal('height', field(R, at, H));
 setExternal('river', field(R, at, (x, z) => (wet(x, z) ? 1 : 0)));
 set('height', 'rev', rev);
 set('river', 'rev', rev);
 set('sites', 'radius', R);
 set('sites', 'cells', Math.round(p.cells));
 set('wall', 'enabled', !!p.wall);
 set('wall', 'gates', Math.round(p.gates));
 set('streets', 'lanes', p.lanes);
 set('streets', 'mainW', p.streetW);
 set('streets', 'laneW', p.streetW * 0.65);
 const ev = createEvaluator(g, registry, { seed: p.seed | 0 });
 ev.run();
 const lots = ev.get('lots', 'lots');
 const t = { specs: ev.get('specs', 'specs'), streets: ev.get('streets', 'streets'), wall: ev.get('wall', 'wall'), specials: ev.get('lots', 'specials'), lots };
 /* parked cars and a few passers-by (lib/oldTownCars.js), from the town's own seed */
 t.life = townLife(t, p.seed | 0);
 t.trails = townTrails(t, p.seed | 0, { wet: (x, z) => wet(x + at[0], z + at[1]), snow: p.snow ?? 0.6 });
 return t;
}

/* modern / mixed town: one evaluator run of town-modern.json over the radius */
function runModern(p, { H, wet, at }, era) {
 const R = p.radius;
 const { graph: g } = G.loadGraph(structuredClone(modernGraph), registry);
 const rev = (Math.round(at[0] * 10) ^ Math.round(at[1] * 10) ^ ((p.seed * 7919) | 0)) >>> 0;
 setExternal('height', field(R, at, H));
 setExternal('river', field(R, at, (x, z) => (wet(x, z) ? 1 : 0)));
 set0(g, 'height', 'rev', rev);
 set0(g, 'river', 'rev', rev);
 const size = 2 * R + 40;
 set0(g, 'tensor', 'size', size);
 set0(g, 'tensor', 'res', Math.min(192, Math.max(64, Math.round(size / 4))));
 set0(g, 'roads', 'widthMain', p.streetW * 1.3);
 set0(g, 'roads', 'widthMinor', p.streetW * 0.85);
 set0(g, 'blocks', 'radius', R);
 set0(g, 'blocks', 'coreR', era === 'mixed' ? p.coreR ?? Math.round(R * 0.4) : 0);
 const ev = createEvaluator(g, registry, { seed: p.seed | 0 });
 ev.run();
 const lots = ev.get('lots', 'lots');
 const roads = ev.get('roads', 'roads');
 const t = { era, specs: ev.get('specs', 'specs'), streets: roads, wall: null, specials: [], lots, list: chainEdges(roads), coreR: era === 'mixed' ? p.coreR ?? Math.round(R * 0.4) : 0 };
 t.life = townLife(t, p.seed | 0, 8, { cars: false });
 t.trails = townTrails(t, p.seed | 0, { wet: (x, z) => wet(x + at[0], z + at[1]), snow: p.snow ?? 0.6 });
 return t;
}
