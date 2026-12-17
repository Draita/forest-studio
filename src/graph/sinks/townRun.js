/*
 * sinks/townRun.js - evaluates the default old-town graph for a `town` layer. runTown(p, { H, wet, at }) samples the host height / water into Fields
 * (group-local x/z, `at` = the layer position), feeds them to the graph through lib/externals.js, and returns { specs, streets, wall, specials, lots, life }.
 * Only the old town graph is wired (phase 1); the modern graph stays available for tools.
 */
import { registry } from '../core/registry.js';
import * as G from '../core/graph.js';
import { createEvaluator } from '../core/eval.js';
import { TiledField } from '../core/tiles.js';
import { setExternal } from '../lib/externals.js';
import oldGraph from '../graphs/town-old.json';
import { townLife } from '../../lib/oldTownCars.js';

const CELL = 4;

function field(R, at, fn) {
 const n = Math.ceil((2 * R + 80) / CELL);
 const f = new TiledField({ nx: n, nz: n, x0: -R - 40, z0: -R - 40, cell: CELL });
 for (let j = 0; j < n; j++) {
  for (let i = 0; i < n; i++) f.set(i, j, fn(f.x0 + (i + 0.5) * CELL + at[0], f.z0 + (j + 0.5) * CELL + at[1]));
 }
 return f;
}

/* p: { seed, radius, cells, wall, gates, lanes, streetW }; returns data in layer-local x/z, y absolute world */
export function runTown(p, { H, wet, at }) {
 const R = p.radius;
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
 return t;
}
