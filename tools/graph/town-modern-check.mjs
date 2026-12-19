/*
 * town-modern-check - headless: runTown for the modern and mixed eras, every lot spec through specFromLot + buildingMesh.
 * Checks: nothing throws, no NaN in the meshes, the same seed gives the same town, the styles follow the era, a ~300 building modern town builds in under 3 s.
 *   node tools/graph/town-modern-check.mjs
 */
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { register } from 'node:module';
import { loadNodes, rootDir } from './loadNodes.mjs';

/* three.js is CDN-only in this repo: bgeo.js only needs BufferGeometry + Float32BufferAttribute, so a tiny stub lets buildingMesh run in plain node */
const stub = 'export class Float32BufferAttribute { constructor(a, n) { this.array = Float32Array.from(a); this.itemSize = n; this.count = a.length / n; } }\nexport class BufferGeometry { constructor() { this.attributes = {}; } setAttribute(k, a) { this.attributes[k] = a; return this; } setIndex(i) { this.index = i; return this; } computeBoundingSphere() {} }';
const hook = `export async function resolve(s, c, n) { return s === 'three/webgpu' || s === 'three' ? { url: 'data:text/javascript,' + encodeURIComponent(${JSON.stringify(stub)}), shortCircuit: true } : n(s, c); }`;
register('data:text/javascript,' + encodeURIComponent(hook));
const imp = p => import(pathToFileURL(join(rootDir, p)).href);
const reg = await loadNodes();
const { runTown } = await imp('src/graph/sinks/townRun.js');
const { TiledField } = await imp('src/graph/core/tiles.js');
const { setExternal } = await imp('src/graph/lib/externals.js');
const { specFromLot } = await imp('src/graph/lib/buildingPipeline.js');
let mesh = null;
try {
 mesh = (await imp('src/gen/buildings.js')).buildingMesh;
} catch (e) {
 console.log('note buildingMesh not importable in node (' + String(e.message).split('\n')[0] + '), spec stage only');
}
const height = (x, z) => 3 * Math.sin(x / 70) * Math.cos(z / 90);
const field = fn => {
 const f = new TiledField({ nx: 200, nz: 200, x0: -400, z0: -400, cell: 4, tile: 32 });
 f.fill(fn);
 f.takeDirty();
 return f;
};
const ground = { sample: height };
const P = (era, seed, radius) => ({ seed, era, radius, cells: 125, wall: false, gates: 4, lanes: 0.4, streetW: 6, coreR: 80 });
let bad = 0;
const ok = (c, m) => {
 if (!c) {
  bad++;
  console.error('FAIL ' + m);
 } else console.log('ok   ' + m);
};
const build = (era, seed, radius) => {
 const t0 = performance.now();
 const t = runTown(P(era, seed, radius), { H: height, wet: () => false, at: [0, 0] });
 let tris = 0;
 let nan = 0;
 let thrown = 0;
 const styles = {};
 const hs = [];
 for (const lot of t.specs) {
  try {
   const s = specFromLot(lot, ground);
   styles[s.style] = (styles[s.style] || 0) + 1;
   if (mesh) {
    const m = mesh(s, 0.6);
    for (const k in m.g) {
     const a = m.g[k].attributes.position.array;
     tris += a.length / 9;
     for (let i = 0; i < a.length; i++) if (!Number.isFinite(a[i])) (nan++, (i = a.length));
    }
   }
   hs.push(s.footprint.map(p => p.map(v => v.toFixed(3))).join() + s.style + s.floors.length + (s.modules?.length ?? 0));
  } catch (e) {
   thrown++;
   if (thrown < 3) console.error(lot.id, e);
  }
 }
 return { t, ms: performance.now() - t0, tris: Math.round(tris), nan, thrown, styles, key: hs.join('|') };
};
setExternal('height', field(height));
setExternal('river', field(() => 0));
const a = build('modern', 4, 260);
console.log(`     modern r260: ${a.t.specs.length} buildings, ${a.ms.toFixed(0)} ms, ${a.tris} triangles, styles ${JSON.stringify(a.styles)}`);
ok(a.t.specs.length >= 250 && a.t.specs.length <= 400, 'modern town has about 300 buildings');
ok(a.thrown === 0 && a.nan === 0, `no throw (${a.thrown}) and no NaN (${a.nan})`);
ok(a.ms < 3000, 'a ~300 building modern town builds in under 3 s');
ok(!a.styles.plasterTown && !a.styles.halfTimber, 'modern: only modern styles');
const b = build('modern', 4, 260);
ok(a.key === b.key, 'modern: same seed, same town');
const c = build('mixed', 6, 260);
console.log(`     mixed r260: ${c.t.specs.length} buildings, ${c.ms.toFixed(0)} ms, ${c.tris} triangles, styles ${JSON.stringify(c.styles)}`);
ok(c.thrown === 0 && c.nan === 0, 'mixed: no throw, no NaN');
ok((c.styles.plasterTown || 0) + (c.styles.halfTimber || 0) > 10 && (c.styles.brickApartment || 0) + (c.styles.concreteBlock || 0) + (c.styles.curtainWall || 0) > 10, 'mixed: old core and modern ring');
const d = build('modern', 5, 260);
ok(d.key !== a.key, 'modern: another seed, another town');
process.exit(bad ? 1 : 0);
