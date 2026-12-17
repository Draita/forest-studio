/*
 * city-check - headless exit tests for the city nodes (phase 1b / 2a). node tools/graph/city-check.mjs
 *  old town   ~300 buildings, every lot touches a street, no overlaps, gates connect to the market, build < 3 s, deterministic
 *  modern     grid bends around the river (streets near the bank run parallel / perpendicular to it), road graph connected, roadGrowth connected
 */
import { join } from 'node:path';
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { loadNodes, rootDir } from './loadNodes.mjs';

const imp = p => import(pathToFileURL(join(rootDir, p)).href);
const reg = await loadNodes();
const G = await imp('src/graph/core/graph.js');
const { createEvaluator } = await imp('src/graph/core/eval.js');
const { TiledField } = await imp('src/graph/core/tiles.js');
const { setExternal } = await imp('src/graph/lib/externals.js');
const geo = await imp('src/graph/lib/citygeo.js');
const { hashAny } = await imp('src/graph/core/types.js');

let bad = 0;
const ok = (c, m) => {
 if (!c) {
  bad++;
  console.error('FAIL ' + m);
 } else console.log('ok   ' + m);
};
const load = f => G.loadGraph(JSON.parse(readFileSync(join(rootDir, 'src/graph/graphs', f), 'utf8')), reg).graph;
const field = (fn, x0 = -400, n = 200, cell = 4) => {
 const f = new TiledField({ nx: n, nz: n, x0, z0: x0, cell, tile: 32 });
 f.fill(fn);
 f.takeDirty();
 return f;
};
const hills = field((x, z) => 6 * Math.sin(x / 70) * Math.cos(z / 90) + 0.02 * x);
/* river: diagonal band, centre line z = 0.7 x + off, half-width 12 m, soft banks */
const riverLine = off => (x, z) => Math.abs(z - 0.7 * x - off) / Math.hypot(0.7, 1);
const river = off => field((x, z) => riverLine(off)(x, z) < 12 ? 1 : 0);
const setParams = (g, id, p) => Object.entries(p).forEach(([k, v]) => G.setParam(g, id, k, v, reg));
const T0 = () => performance.now();

/* ---- old town ---- */
for (const seed of [5, 11, 23, 42, 77]) {
 console.log('seed', seed);
 setExternal('height', hills);
 setExternal('river', river(520));
 const g = load('town-old.json');
 setParams(g, 'sites', { radius: 175, cells: 125 });
 const t0 = T0();
 const ev = createEvaluator(g, reg, { seed });
 const r = ev.run();
 const ms = T0() - t0;
 ok(!Object.keys(r.errors).length, 'old town: no node errors ' + JSON.stringify(r.errors));
 const specs = ev.get('specs', 'specs');
 const lots = ev.get('lots', 'lots');
 const streets = ev.get('streets', 'streets');
 console.log(`     ${specs.length} buildings in ${ms.toFixed(0)} ms, ${streets.edges.length} street edges`);
 ok(specs.length >= (seed === 5 ? 280 : 220) && specs.length <= 440, `old town: ~300 buildings (${specs.length})`);
 ok(ms < 3000, `old town: build under 3 s (${ms.toFixed(0)} ms)`);
 /* every lot touches a street */
 const segs = streets.edges.map(e => [streets.verts[e.a], streets.verts[e.b], e.w]);
 let floating = 0;
 for (const l of lots) {
  let touch = false;
  l.p.forEach((a, k) => {
   if (!l.street[k]) return;
   const b = l.p[(k + 1) % l.p.length];
   const m = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
   if (segs.some(([s0, s1, w]) => geo.segDist(m, s0, s1) <= w / 2 + 2.6)) touch = true;
  });
  if (!touch) {
   floating++;
   if (process.env.CITY_DEBUG) console.log('floating', l.id, l.ward, l.style, JSON.stringify(l.street), l.p.map(q => q.map(v => v.toFixed(1)).join(',')).join(' '));
  }
 }
 ok(floating === 0, `old town: every lot touches a street (${floating} do not)`);
 /* no overlaps (grid hash + SAT) */
 const cellH = new Map();
 const key = (x, z) => Math.floor(x / 20) * 100003 + Math.floor(z / 20);
 lots.forEach((l, k) => {
  const [x0, z0, x1, z1] = geo.bbox(l.p);
  for (let u = Math.floor(x0 / 20); u <= Math.floor(x1 / 20); u++) for (let v = Math.floor(z0 / 20); v <= Math.floor(z1 / 20); v++) {
   const kk = u * 100003 + v;
   if (!cellH.has(kk)) cellH.set(kk, []);
   cellH.get(kk).push(k);
  }
 });
 let overl = 0;
 const seen = new Set();
 for (const list of cellH.values()) for (let a = 0; a < list.length; a++) for (let b = a + 1; b < list.length; b++) {
  const pk = list[a] * 100000 + list[b];
  if (seen.has(pk)) continue;
  seen.add(pk);
  if (geo.overlap(lots[list[a]].p, lots[list[b]].p) > 0.05) overl++;
 }
 ok(overl === 0, `old town: no overlapping buildings (${overl})`);
 /* gates connect to the market through the street graph */
 const adj = new Map();
 for (const e of streets.edges) {
  (adj.get(e.a) || adj.set(e.a, []).get(e.a)).push(e.b);
  (adj.get(e.b) || adj.set(e.b, []).get(e.b)).push(e.a);
 }
 const market = new Set(ev.get('wards', 'wards').cells.find(c => c.ward === 'market').v);
 const reach = new Set(streets.gates.length ? [streets.gates[0]] : []);
 const st = [...reach];
 while (st.length) for (const w of adj.get(st.pop()) || []) if (!reach.has(w)) {
  reach.add(w);
  st.push(w);
 }
 ok(streets.gates.length >= 2 && streets.gates.every(gv => reach.has(gv)) && [...market].some(v => reach.has(v)), `old town: ${streets.gates.length} gates connect to the market`);
 ok(streets.edges.length > 0 && [...adj.keys()].every(v => reach.has(v)), 'old town: street network is one connected piece');
 const g2 = load('town-old.json');
 setParams(g2, 'sites', { radius: 175, cells: 125 });
 const ev2 = createEvaluator(g2, reg, { seed });
 ev2.run();
 ok(hashAny(ev2.get('specs', 'specs')) === hashAny(specs), 'old town: deterministic');
 /* a river through the town still gives a connected network */
 setExternal('river', river(0));
 const g3 = load('town-old.json');
 setParams(g3, 'sites', { radius: 175, cells: 125 });
 const ev3 = createEvaluator(g3, reg, { seed });
 const r3 = ev3.run();
 const s3 = ev3.get('streets', 'streets');
 ok(!Object.keys(r3.errors).length && s3.edges.length > 0, 'old town with a river through it builds');
}

/* ---- modern: streamlines bend around the river ---- */
{
 const off = 40;
 setExternal('river', river(off));
 const g = load('town-modern.json');
 setParams(g, 'tensor', { size: 500, angle: -20, res: 128 });
 const t0 = T0();
 const ev = createEvaluator(g, reg, { seed: 3 });
 const r = ev.run();
 const ms = T0() - t0;
 ok(!Object.keys(r.errors).length, 'modern: no node errors ' + JSON.stringify(r.errors));
 const roads = ev.get('roads', 'roads');
 const specs = ev.get('specs', 'specs');
 console.log(`     ${roads.verts.length} verts, ${roads.edges.length} edges, ${specs.length} buildings, ${ms.toFixed(0)} ms`);
 const conn = rd => {
  const adj = new Map();
  for (const e of rd.edges) {
   (adj.get(e.a) || adj.set(e.a, []).get(e.a)).push(e.b);
   (adj.get(e.b) || adj.set(e.b, []).get(e.b)).push(e.a);
  }
  if (!adj.size) return false;
  const seen = new Set([rd.edges[0].a]);
  const st = [rd.edges[0].a];
  while (st.length) for (const w of adj.get(st.pop())) if (!seen.has(w)) {
   seen.add(w);
   st.push(w);
  }
  return seen.size === adj.size;
 };
 ok(roads.edges.length > 40, `modern: streamlines made a network (${roads.edges.length} edges)`);
 ok(conn(roads), 'modern: streamline road graph is connected');
 ok(specs.length > 30, `modern: lots and buildings from the road blocks (${specs.length})`);
 /* near the bank the streets must run parallel or perpendicular to the river; away from it they follow the grid angle */
 const rt = Math.atan2(0.7, 1);
 const angDiff = (a, b) => {
  let d = Math.abs(a - b) % Math.PI;
  return Math.min(d, Math.PI - d);
 };
 let near = 0;
 let nearOk = 0;
 let far = 0;
 let farGrid = 0;
 let farRiver = 0;
 for (const e of roads.edges) {
  if (e.bridge) continue;
  const a = roads.verts[e.a];
  const b = roads.verts[e.b];
  if (geo.dist(a, b) < 6) continue;
  const m = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
  const th = Math.atan2(b[1] - a[1], b[0] - a[0]);
  const d = riverLine(off)(m[0], m[1]);
  const par = Math.min(angDiff(th, rt), angDiff(th, rt + Math.PI / 2));
  if (d < 30) {
   near++;
   if (par < 0.35) nearOk++;
  } else if (d > 120) {
   far++;
   const g0 = -20 * Math.PI / 180;
   if (Math.min(angDiff(th, g0), angDiff(th, g0 + Math.PI / 2)) < 0.35) farGrid++;
   if (par < 0.12) farRiver++;
  }
 }
 ok(near > 8 && nearOk / near > 0.8, `modern: streets near the river follow its bank (${nearOk}/${near})`);
 ok(far > 8 && farGrid / far > 0.7, `modern: streets far from the river follow the grid angle (${farGrid}/${far})`);
 ok(far > 8 && farRiver / far < 0.3, `modern: the grid is not parallel to the river far away (${farRiver}/${far} parallel)`);
 const crosses = roads.edges.filter(e => !e.bridge).some(e => {
  const a = roads.verts[e.a];
  const b = roads.verts[e.b];
  return riverLine(off)((a[0] + b[0]) / 2, (a[1] + b[1]) / 2) < 8;
 });
 ok(!crosses, 'modern: no street lies in the water');
 /* roadGrowth */
 const gg = G.createGraph(1);
 G.add(gg, 'city.input', { id: 'river', params: { name: 'river' } }, reg);
 G.add(gg, 'city.input', { id: 'height', params: { name: 'height' } }, reg);
 G.add(gg, 'city.roadGrowth', { id: 'grow', params: { size: 500, maxSegs: 600 } }, reg);
 G.link(gg, 'river', 'field', 'grow', 'river', reg);
 G.link(gg, 'height', 'field', 'grow', 'height', reg);
 const eg = createEvaluator(gg, reg, { seed: 4 });
 const rr = eg.run();
 const gr = eg.get('grow', 'roads');
 console.log(`     roadGrowth ${gr ? gr.verts.length : 0} verts, ${gr ? gr.edges.length : 0} edges`);
 ok(!Object.keys(rr.errors).length && gr.edges.length > 40, 'roadGrowth: grows a network');
 ok(conn(gr), 'roadGrowth: graph is connected');
}

console.log(bad ? `city-check: ${bad} FAILED` : 'city-check: ok');
process.exit(bad ? 1 : 0);
