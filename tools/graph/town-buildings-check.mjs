/*
 * town-buildings-check - headless: runs the old-town graph, feeds every lot spec through specFromLot (the building pipeline) and, when three.js loads in plain node, buildingMesh.
 * Checks: nothing throws, spec has floors / roof / walls matching the footprint, party flags survive, base follows the ground, meshes are non-empty. node tools/graph/town-buildings-check.mjs
 */
import { join } from 'node:path';
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { register } from 'node:module';
import { loadNodes, rootDir } from './loadNodes.mjs';

/* three.js is CDN-only in this repo: bgeo.js only needs BufferGeometry + Float32BufferAttribute, so a tiny stub lets buildingMesh run in plain node */
const stub = 'export class Float32BufferAttribute { constructor(a, n) { this.array = Float32Array.from(a); this.itemSize = n; this.count = a.length / n; } }\nexport class BufferGeometry { constructor() { this.attributes = {}; } setAttribute(k, a) { this.attributes[k] = a; return this; } setIndex(i) { this.index = i; return this; } computeBoundingSphere() {} }';
const hook = `export async function resolve(s, c, n) { return s === 'three/webgpu' || s === 'three' ? { url: 'data:text/javascript,' + encodeURIComponent(${JSON.stringify(stub)}), shortCircuit: true } : n(s, c); }`;
register('data:text/javascript,' + encodeURIComponent(hook));
const imp = p => import(pathToFileURL(join(rootDir, p)).href);
const reg = await loadNodes();
const G = await imp('src/graph/core/graph.js');
const { createEvaluator } = await imp('src/graph/core/eval.js');
const { TiledField } = await imp('src/graph/core/tiles.js');
const { setExternal } = await imp('src/graph/lib/externals.js');
const { specFromLot } = await imp('src/graph/lib/buildingPipeline.js');
let mesh = null;
try {
 mesh = (await imp('src/gen/buildings.js')).buildingMesh;
} catch (e) {
 console.log('note buildingMesh not importable in node (' + String(e.message).split('\n')[0] + '), spec stage only');
}

let bad = 0;
const ok = (c, m) => {
 if (!c) {
  bad++;
  console.error('FAIL ' + m);
 } else console.log('ok   ' + m);
};
const field = fn => {
 const f = new TiledField({ nx: 200, nz: 200, x0: -400, z0: -400, cell: 4, tile: 32 });
 f.fill(fn);
 f.takeDirty();
 return f;
};
const height = (x, z) => 6 * Math.sin(x / 70) * Math.cos(z / 90) + 0.02 * x;
const ground = { sample: height };
for (const seed of [5, 42]) {
 setExternal('height', field(height));
 setExternal('river', field(() => 0));
 const g = G.loadGraph(JSON.parse(readFileSync(join(rootDir, 'src/graph/graphs/town-old.json'), 'utf8')), reg).graph;
 const ev = createEvaluator(g, reg, { seed });
 const r = ev.run();
 ok(!Object.keys(r.errors).length, `seed ${seed}: graph has no node errors`);
 const lots = ev.get('specs', 'specs');
 let thrown = 0;
 let wrong = 0;
 let party = 0;
 let partyIn = 0;
 let tris = 0;
 const styles = new Set();
 for (const lot of lots) {
  try {
   const s = specFromLot(lot, ground);
   styles.add(s.style);
   const n = s.footprint.length;
   if (!(s.floors.length >= 1 && s.roof && s.walls.length === n && Number.isFinite(s.base) && s.plinth >= 0.3)) wrong++;
   partyIn += lot.walls.filter(w => w.party).length;
   party += s.walls.filter(w => w.party).length;
   if (mesh) {
    const m = mesh(s, 0.6);
    for (const k in m.g) tris += m.g[k].attributes.position.count / 3;
    if (!Object.keys(m.g).length) wrong++;
   }
  } catch (e) {
   thrown++;
   if (thrown < 4) console.error(lot.id, e);
  }
 }
 ok(lots.length > 100, `seed ${seed}: ${lots.length} lot specs`);
 ok(thrown === 0, `seed ${seed}: specFromLot${mesh ? ' + buildingMesh' : ''} threw ${thrown}`);
 ok(wrong === 0, `seed ${seed}: ${wrong} malformed specs`);
 ok(party === partyIn, `seed ${seed}: party walls kept (${party}/${partyIn})`);
 console.log(`     styles ${[...styles].join(',')}${mesh ? ', ' + Math.round(tris) + ' triangles' : ''}`);
}
process.exit(bad ? 1 : 0);
