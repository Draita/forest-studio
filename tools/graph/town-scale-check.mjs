/*
 * town-scale-check - headless: build time and triangle count of towns at ~100, ~300 and ~400 buildings for the old, modern and mixed eras (seeds 3/4/6).
 * Searches the radius deterministically for each target, then measures (median of 3 runs): graph eval ms (runTown), specFromLot + buildingMesh ms, buildings, triangles total / per building,
 * top 5 material keys by triangles, merged draw-call estimate (distinct material keys = meshes a merging sink makes; unmerged = keys summed per building), heap MB.
 * Pass/fail: 300 buildings old < 3000 ms total, any era 400 < 5000 ms; warns when triangles per building > 3000.
 *   node tools/graph/town-scale-check.mjs [--json]     (--json writes tools/graph/town-scale.json)
 */
import { join } from 'node:path';
import { writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { register } from 'node:module';
import { loadNodes, rootDir } from './loadNodes.mjs';

const stub = 'export class Float32BufferAttribute { constructor(a, n) { this.array = Float32Array.from(a); this.itemSize = n; this.count = a.length / n; } }\nexport class BufferGeometry { constructor() { this.attributes = {}; } setAttribute(k, a) { this.attributes[k] = a; return this; } setIndex(i) { this.index = i; return this; } computeBoundingSphere() {} }';
const hook = `export async function resolve(s, c, n) { return s === 'three/webgpu' || s === 'three' ? { url: 'data:text/javascript,' + encodeURIComponent(${JSON.stringify(stub)}), shortCircuit: true } : n(s, c); }`;
register('data:text/javascript,' + encodeURIComponent(hook));
const imp = p => import(pathToFileURL(join(rootDir, p)).href);
await loadNodes();
const { runTown } = await imp('src/graph/sinks/townRun.js');
const { TiledField } = await imp('src/graph/core/tiles.js');
const { setExternal } = await imp('src/graph/lib/externals.js');
const { specFromLot } = await imp('src/graph/lib/buildingPipeline.js');
const { buildingMesh } = await imp('src/gen/buildings.js');
const { planStreets, findJunctions } = await imp('src/lib/streetPlan.js');
const { placeFurniture } = await imp('src/lib/streetPlace.js');
const { mul } = await imp('src/lib/util.js');

const height = (x, z) => 3 * Math.sin(x / 70) * Math.cos(z / 90);
const field = fn => {
 const f = new TiledField({ nx: 400, nz: 400, x0: -800, z0: -800, cell: 4, tile: 32 });
 f.fill(fn);
 f.takeDirty();
 return f;
};
setExternal('height', field(height));
setExternal('river', field(() => 0));
const ground = { sample: height };
const P = (era, seed, radius) => ({ seed, era, radius, cells: 125, wall: false, gates: 4, lanes: 0.4, streetW: 6, coreR: radius * 0.4 });
const run = p => runTown(p, { H: height, wet: () => false, at: [0, 0] });
const SEEDS = { old: 3, modern: 4, mixed: 6 };
const TARGETS = [100, 300, 400];
const med = a => [...a].sort((x, y) => x - y)[a.length >> 1];

/* deterministic radius search: bisect on integer radius for the building count closest to the target */
const findRadius = (era, target) => {
 const seed = SEEDS[era];
 let lo = 60;
 let hi = 900;
 const memo = new Map();
 const cnt = r => (memo.has(r) ? memo.get(r) : (memo.set(r, run(P(era, seed, r)).specs.length), memo.get(r)));
 while (hi - lo > 2) {
  const m = (lo + hi) >> 1;
  if (cnt(m) < target) lo = m;
  else hi = m;
 }
 const r = Math.abs(cnt(lo) - target) <= Math.abs(cnt(hi) - target) ? lo : hi;
 return { radius: r, count: cnt(r) };
};

const measure = (era, radius) => {
 const t0 = performance.now();
 const t = run(P(era, SEEDS[era], radius));
 const evalMs = performance.now() - t0;
 const t1 = performance.now();
 const keyTris = {};
 const keys = new Set();
 let tris = 0;
 let unmerged = 0;
 let thrown = 0;
 for (const lot of t.specs) {
  try {
   const m = buildingMesh(specFromLot(lot, ground), +process.env.SNOW || 0);
   for (const k in m.g) {
    const n = m.g[k].attributes.position.count / 3;
    tris += n;
    keyTris[k] = (keyTris[k] || 0) + n;
    keys.add(k);
    unmerged++;
   }
  } catch {
   thrown++;
  }
 }
 const meshMs = performance.now() - t1;
 /* the street layer's furniture pass (what the streets sink runs for modern / mixed towns): parked cars and bare bays counted, time in ms */
 let cars = 0;
 let bare = 0;
 let parkMs = 0;
 if (era !== 'old' && t.list?.length) {
  const specs = planStreets(t.list, { era, coreX: 0, coreZ: 0, coreR: Math.round(radius * 0.4), seed: SEEDS[era] });
  const J = findJunctions(specs);
  const t2 = performance.now();
  const fur = placeFurniture(specs, J, { lampSpacing: 30 }, mul(SEEDS[era] * 7 + 1));
  parkMs = performance.now() - t2;
  cars = fur.filter(o => o.type === 'car-capped' || o.type === 'car-dusted').length;
  bare = fur.filter(o => o.type === 'bare-bay').length;
 }
 return { cars, bare, parkMs, evalMs, meshMs, buildings: t.specs.length, tris, keyTris, drawMerged: keys.size, drawUnmerged: unmerged, heap: process.memoryUsage().heapUsed / 1048576, thrown };
};

const rows = [];
for (const era of ['old', 'modern', 'mixed']) {
 for (const target of TARGETS) {
  const { radius } = findRadius(era, target);
  const rs = [0, 1, 2].map(() => measure(era, radius));
  const r0 = rs[0];
  const top = Object.entries(r0.keyTris)
   .sort((a, b) => b[1] - a[1])
   .slice(0, 5)
   .map(([k, v]) => [k, Math.round(v)]);
  const evalMs = med(rs.map(r => r.evalMs));
  const meshMs = med(rs.map(r => r.meshMs));
  rows.push({
   era,
   target,
   seed: SEEDS[era],
   radius,
   buildings: r0.buildings,
   evalMs: Math.round(evalMs),
   meshMs: Math.round(meshMs),
   totalMs: Math.round(evalMs + meshMs),
   tris: Math.round(r0.tris),
   trisPerBuilding: Math.round(r0.tris / r0.buildings),
   topKeys: top,
   drawMerged: r0.drawMerged,
   drawUnmerged: r0.drawUnmerged,
   heapMB: Math.round(med(rs.map(r => r.heap))),
   thrown: r0.thrown,
   parked: r0.cars,
   bareBays: r0.bare,
   furnitureMs: Math.round(med(rs.map(r => r.parkMs))),
  });
 }
}

console.log('| era | target | radius | buildings | eval ms | mesh ms | total ms | tris | tris/bld | draws merged | draws unmerged | heap MB | parked cars | bare bays | furniture ms | top 5 keys (tris) |');
console.log('|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|');
for (const r of rows) console.log(`| ${r.era} | ${r.target} | ${r.radius} | ${r.buildings} | ${r.evalMs} | ${r.meshMs} | ${r.totalMs} | ${r.tris} | ${r.trisPerBuilding} | ${r.drawMerged} | ${r.drawUnmerged} | ${r.heapMB} | ${r.parked} | ${r.bareBays} | ${r.furnitureMs} | ${r.topKeys.map(([k, v]) => k + ' ' + v).join(', ')} |`);

let bad = 0;
const ok = (c, m) => {
 if (!c) bad++;
 console.log((c ? 'ok   ' : 'FAIL ') + m);
};
const old300 = rows.find(r => r.era === 'old' && r.target === 300);
ok(old300.totalMs < 3000, `old ~300 (${old300.buildings}) builds in ${old300.totalMs} ms (< 3000)`);
for (const r of rows.filter(r => r.target === 400)) ok(r.totalMs < 5000, `${r.era} ~400 (${r.buildings}) builds in ${r.totalMs} ms (< 5000)`);
for (const r of rows) if (r.trisPerBuilding > 3000) console.log(`warn ${r.era} ${r.target}: ${r.trisPerBuilding} triangles per building (> 3000)`);
for (const r of rows) if (r.thrown) ok(false, `${r.era} ${r.target}: ${r.thrown} buildings threw`);
if (process.argv.includes('--json')) writeFileSync(join(rootDir, 'tools/graph/town-scale.json'), JSON.stringify(rows, null, 1) + '\n');
process.exit(bad ? 1 : 0);
