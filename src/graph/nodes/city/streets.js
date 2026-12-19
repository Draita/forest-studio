/*
 * city.streets - street network on the patch edges. Idea after TownGeneratorOS (GPL-3, no code copied): main streets run from each gate
 * to the market plaza; the plaza is ringed by main street; every built patch gets at least one street edge; extra lanes are kept with
 * probability `lanes`; farmsteads get a track. Every piece is joined to the main network (A* / Dijkstra, src/graph/lib/astar.js).
 * Edge cost = length * (1 + slopeK * slope) with slope from the `height` Field, x4 along the wall, x riverCost across the `river` Field (> 0.5).
 * Output `streets` = { verts (same indexing as wards), edges:[{ a, b, cls:'main'|'lane'|'track', w }], gates:[v], market:{ cell, c, plaza:[[x,z]] } }
 */
import { defineNode, num } from '../../core/define.js';
import { T } from '../../core/types.js';
import { astar, dijkstraAll } from '../../lib/astar.js';
import { ekey, fs, insetTagged, tagged, dist } from '../../lib/citygeo.js';
import RC from '../../../lib/roadClasses.json' with { type: 'json' };

const RANK = { track: 1, lane: 2, main: 3 };

export default defineNode({
 id: 'city.streets',
 title: 'Streets',
 domain: 'city',
 version: 1,
 cost: 'slow',
 inputs: {
  wards: T.Any,
  wall: T.Any,
  height: T.Field,
  river: T.Field,
  lanes: num(0.4, { min: 0, max: 1, step: 0.01 }),
  slopeK: num(6, { min: 0, max: 30 }),
  riverCost: num(25, { min: 1, max: 100 }),
  mainW: num(RC.town.main, { min: 3, max: 12, unit: 'm' }),
  laneW: num(RC.town.lane, { min: 2, max: 8, unit: 'm' })
 },
 outputs: { streets: T.Any },
 run(i, ctx) {
  const w = i.wards;
  const empty = { streets: { verts: [], edges: [], gates: [], market: null } };
  if (!w || !w.cells || !w.cells.length) return empty;
  const rng = ctx.rng;
  const V = w.verts;
  const N = V.length;
  const wallEdges = new Set(i.wall && i.wall.enabled ? i.wall.edges || [] : []);
  const gates = (i.wall && i.wall.gates || []).map(g => g.v);
  const adj = Array.from({ length: N }, () => []);
  const seen = new Set();
  const cellEdges = [];
  for (const c of w.cells) {
   const es = [];
   for (let k = 0; k < c.v.length; k++) {
    const a = c.v[k];
    const b = c.v[(k + 1) % c.v.length];
    es.push([a, b]);
    const key = ekey(a, b);
    if (seen.has(key)) continue;
    seen.add(key);
    const len = dist(V[a], V[b]);
    const mid = [(V[a][0] + V[b][0]) / 2, (V[a][1] + V[b][1]) / 2];
    const slope = Math.abs(fs(i.height, V[a][0], V[a][1]) - fs(i.height, V[b][0], V[b][1])) / Math.max(len, 1e-3);
    let cost = len * (1 + i.slopeK * slope);
    if (wallEdges.has(key)) cost *= 4;
    if (fs(i.river, mid[0], mid[1]) > 0.5 || fs(i.river, V[a][0], V[a][1]) > 0.5) cost *= i.riverCost;
    adj[a].push([b, cost]);
    adj[b].push([a, cost]);
   }
   cellEdges.push(es);
  }
  const nbrs = u => adj[u];
  const st = new Map();
  const add = (a, b, cls) => {
   if (a === b) return;
   const key = ekey(a, b);
   const o = st.get(key);
   if (!o) st.set(key, { a: Math.min(a, b), b: Math.max(a, b), cls });
   else if (RANK[cls] > RANK[o.cls]) o.cls = cls;
  };
  const verts = () => {
   const s = new Set();
   for (const e of st.values()) {
    s.add(e.a);
    s.add(e.b);
   }
   return s;
  };
  const market = w.cells.find(c => c.ward === 'market') || w.cells[0];
  const mset = new Set(market.v);
  const mr = Math.max(...market.v.map(v => dist(V[v], market.c)));
  /* plaza ring and gate -> market mains */
  market.v.forEach((v, k) => add(v, market.v[(k + 1) % market.v.length], 'main'));
  for (const g of gates) {
   const r = astar({ n: N, starts: [g], goal: u => mset.has(u), nbrs, h: u => Math.max(0, dist(V[u], market.c) - mr) });
   if (r) for (let k = 0; k + 1 < r.path.length; k++) add(r.path[k], r.path[k + 1], 'main');
  }
  const toNet = (a, b, cls) => {
   const net = verts();
   if (!net.size) return;
   const { d, parent } = dijkstraAll({ n: N, sources: [...net], nbrs });
   const x = d[a] <= d[b] ? a : b;
   if (!Number.isFinite(d[x])) return;
   add(a, b, cls);
   for (let v = x; parent[v] !== -1; v = parent[v]) add(v, parent[v], cls);
  };
  /* every built patch (inside out) gets a street edge; farmsteads get a track */
  const order = w.cells.map((c, k) => k).sort((p, q) => w.cells[p].r - w.cells[q].r);
  const has = k => cellEdges[k].some(([a, b]) => st.has(ekey(a, b)));
  const ensure = (k, cls) => {
   if (has(k)) return;
   const net = verts();
   if (!net.size) return;
   const { d } = dijkstraAll({ n: N, sources: [...net], nbrs });
   let best = null;
   let bs = Infinity;
   for (const [a, b] of cellEdges[k]) {
    const s = Math.min(d[a], d[b]) + dist(V[a], V[b]) * 0.5;
    if (s < bs) {
     bs = s;
     best = [a, b];
    }
   }
   if (best && Number.isFinite(bs)) toNet(best[0], best[1], cls);
  };
  for (const k of order) {
   const c = w.cells[k];
   if (c.ward === 'market') continue;
   if (c.ward === 'farm') {
    if (c.farmstead) ensure(k, 'track');
   } else ensure(k, 'lane');
  }
  /* extra lanes */
  for (const k of order) {
   if (w.cells[k].ward === 'farm') continue;
   for (const [a, b] of cellEdges[k]) {
    const key = ekey(a, b);
    if (st.has(key) || wallEdges.has(key)) continue;
    if (rng() < i.lanes) add(a, b, 'lane');
   }
  }
  /* join stray pieces to the component of the market */
  for (let guard = 0; guard < 400; guard++) {
   const par = new Map();
   const f = x => {
    while (par.get(x) !== x) {
     par.set(x, par.get(par.get(x)));
     x = par.get(x);
    }
    return x;
   };
   for (const v of verts()) par.set(v, v);
   for (const e of st.values()) par.set(f(e.a), f(e.b));
   const root = f(market.v[0]);
   const stray = [...par.keys()].filter(v => f(v) !== root);
   if (!stray.length) break;
   const main = [...par.keys()].filter(v => f(v) === root);
   const { d, parent } = dijkstraAll({ n: N, sources: main, nbrs });
   let bv = -1;
   let bd = Infinity;
   for (const v of stray) {
    if (d[v] < bd) {
     bd = d[v];
     bv = v;
    }
   }
   if (bv < 0) break;
   for (let v = bv; parent[v] !== -1; v = parent[v]) add(v, parent[v], 'lane');
  }
  const W = { main: i.mainW, lane: i.laneW, track: Math.max(RC.track.min, i.laneW * RC.track.ofLane) };
  const edges = [...st.values()].sort((p, q) => p.a - q.a || p.b - q.b).map(e => ({ a: e.a, b: e.b, cls: e.cls, w: W[e.cls] }));
  const half = market.v.map((v, k) => {
   const e = st.get(ekey(v, market.v[(k + 1) % market.v.length]));
   return (e ? W[e.cls] : RC.town.lane) / 2 + 0.4;
  });
  const pl = insetTagged(tagged(market.v.map(v => V[v])), half);
  return { streets: { verts: V, edges, gates, market: { cell: market.id, c: market.c, plaza: pl ? pl.p : market.v.map(v => V[v]) } } };
 }
});
