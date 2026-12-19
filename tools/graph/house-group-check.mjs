/*
 * house-group-check - every 'building' layer grows from its house group (src/graph/lib/houseGroups.js) and gives the same BuildingSpec as the old makeBuildingSpec path.
 *   node tools/graph/house-group-check.mjs
 * 1. every style x shape x 4 seeds, flat and sloped ground: growHouse == makeBuildingSpec (whole spec, by hash)
 * 2. a node edit (p.gp) changes the house; the layer's floors / roof sliders still reach the nodes
 * 4. swapping: a church roof / walls, a barn shape on a cottage evaluate, differ from the cottage, keep the cottage's style with spec.looks for the mesh; swapPart(null) puts it back
 * 5. drawn houses (p.fp): an L outline (with a duplicate and a collinear corner) gives that footprint, floors, a roof and a mesh; a 2-corner outline falls back to the style's footprint; the world graph shows building.drawnFootprint
 * 3. migrate.buildWorld with building layers: houseN + houseN.* nodes, group, link to the layer; loads without warnings
 */
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { register } from 'node:module';
import { loadNodes, rootDir } from './loadNodes.mjs';

/* the three.js stub of town-buildings-check: bgeo.js only needs BufferGeometry + Float32BufferAttribute */
const stub = 'export class Float32BufferAttribute { constructor(a, n) { this.array = Float32Array.from(a); this.itemSize = n; this.count = a.length / n; } }\nexport class BufferGeometry { constructor() { this.attributes = {}; } setAttribute(k, a) { this.attributes[k] = a; return this; } setIndex(i) { this.index = i; return this; } computeBoundingSphere() {} }';
register('data:text/javascript,' + encodeURIComponent(`export async function resolve(s, c, n) { return s === 'three/webgpu' || s === 'three' ? { url: 'data:text/javascript,' + encodeURIComponent(${JSON.stringify(stub)}), shortCircuit: true } : n(s, c); }`));

const imp = p => import(pathToFileURL(join(rootDir, p)).href);
const reg = await loadNodes();
const { hashAny } = await imp('src/graph/core/types.js');
const { loadGraph } = await imp('src/graph/core/graph.js');
const { makeBuildingSpec } = await imp('src/graph/lib/buildingPipeline.js');
const { growHouse, HOUSE_LIST, kindOf, swapPart, editHouse } = await imp('src/graph/lib/houseGroups.js');
const { STYLE_IDS } = await imp('src/graph/nodes/building/styles/index.js');
const { buildWorld } = await imp('src/graph/migrate.js');

let bad = 0;
const fail = m => (bad++, console.log('FAIL', m));
const slope = { sample: (x, z) => 3 + 0.12 * x - 0.05 * z + 0.3 * Math.sin(z) };

/* 1 */
let n = 0;
for (const style of STYLE_IDS) {
 if (!HOUSE_LIST.includes(kindOf({ style }))) fail(`${style}: no group`);
 for (const shape of ['auto', 'rect', 'L', 'T', 'U'])
  for (const seed of [1, 7, 42, 311])
   for (const ground of [null, slope]) {
    const p = { style, shape, seed, w: 0, d: 0, floors: 0, roof: 'auto', pitch: 0, overhang: -1, party: seed & 3 };
    const a = makeBuildingSpec({ ...p, x: 0, z: 0, rot: 0 }, ground);
    const b = growHouse(p, ground);
    n++;
    if (!b || hashAny(a) !== hashAny(b)) fail(`${style} ${shape} seed ${seed} ${ground ? 'slope' : 'flat'}: spec differs`);
   }
}
console.log(`1. ${n} houses compared`);

/* 2 */
const p0 = { style: 'cottage', seed: 3 };
const h0 = hashAny(growHouse(p0));
if (hashAny(growHouse({ ...p0, gp: { roof: { type: 'flat' } } })) === h0) fail('gp roof edit did nothing');
if (growHouse({ ...p0, gp: { roof: { type: 'flat' } } }).roof?.type !== 'flat') fail('gp roof type not applied');
if (growHouse({ ...p0, floors: 2 }).floors.length !== 2) fail('layer floors not applied');
if (hashAny(growHouse(p0)) !== h0) fail('not deterministic');
/* a saved design brush carries fp / parts / gp as null when unset (main.js 'Save as brush'): same house */
if (hashAny(growHouse({ ...p0, fp: null, parts: null, gp: null })) !== h0) fail('null fp / parts / gp changed the house');

/* 3 */
const objs = [['building', { style: 'church', seed: 2 }, [10, 0, 5], 0.5, 1, 'Church'], ['building', { style: 'barn', seed: 9, gp: { mass: { floors: 2 } } }, [0, 0, 0], 0, 1]];
const w = buildWorld({}, { objs });
for (const id of ['house1', 'house2', 'house1.fp', 'house1.roof', 'house2.out']) if (!w.nodes.some(x => x.id === id)) fail(`world: no ${id}`);
if (!w.groups.house1 || w.groups.house1.name !== 'Church') fail('world: house1 group');
if (!w.links.some(l => l.from[0] === 'house2.out' && l.to[0] === 'house2')) fail('world: house2.out -> house2');
if (w.nodes.find(x => x.id === 'house2.mass').params.floors !== 2) fail('world: gp not on the node');
const L = loadGraph(w, reg);
if (L.warnings.length) fail('world load: ' + L.warnings.join('; '));

/* 4 */
{
 const { buildingMesh } = await imp('src/gen/buildings.js');
 const base = { style: 'cottage', seed: 5 };
 const h = hashAny(growHouse(base));
 for (const [slot, from] of [['roof', 'church'], ['walls', 'church'], ['shape', 'barn']]) {
  const q = { ...base };
  swapPart(q, slot, from);
  const s2 = growHouse(q);
  if (!s2 || hashAny(s2) === h) fail(`swap ${slot} ${from}: same house`);
  if (s2?.style !== 'cottage') fail(`swap ${slot}: spec.style ${s2?.style}`);
  if (slot !== 'shape' && s2?.looks?.[slot] !== from) fail(`swap ${slot}: no looks`);
  if (!Object.keys(buildingMesh(s2, 0.5).g).length) fail(`swap ${slot}: empty mesh`);
  editHouse(q, '@part', slot, null);
  if (q.parts || hashAny(growHouse(q)) !== h) fail(`swap ${slot} back: not the cottage`);
 }
 const w2 = buildWorld({}, { objs: [['building', { style: 'cottage', seed: 1, parts: { roof: 'church' } }, [0, 0, 0], 0, 1]] });
 const rg = w2.groups['house1.roof'];
 if (!rg || rg.ref !== 'church' || rg.parent !== 'house1' || w2.nodes.find(x => x.id === 'house1.roof').group !== 'house1.roof') fail('world: roof part group');
 if (w2.groups['house1.walls']?.ref !== 'cottage') fail('world: walls part ref');
 if (w2.nodes.find(x => x.id === 'house1.roof').params.style !== 'church') fail('world: roof node style');
}

/* 5 */
{
 const { buildingMesh } = await imp('src/gen/buildings.js');
 const L = [[-6, -4], [6, -4], [6, -3.99], [6, 1], [0, 1], [0, 6], [-6, 6], [-6, 1]];
 for (const style of ['cottage', 'halfTimber', 'church', 'brickApartment']) {
  const s5 = growHouse({ style, seed: 4, fp: L });
  if (!s5 || s5.footprint.length !== 6) fail(`drawn ${style}: footprint ${s5?.footprint.length} corners`);
  if (!s5?.floors.length || !s5?.roof) fail(`drawn ${style}: no floors / roof`);
  if (!Object.keys(buildingMesh(s5, 0.5).g).length) fail(`drawn ${style}: empty mesh`);
 }
 const cw = growHouse({ style: 'cottage', seed: 4, fp: L.slice().reverse() });
 if (cw?.footprint.length !== 6) fail('drawn: clockwise outline');
 if (hashAny(growHouse({ style: 'cottage', seed: 4, fp: [[0, 0], [5, 0]] })) !== hashAny(growHouse({ style: 'cottage', seed: 4 }))) fail('drawn: 2 corners should fall back to the style footprint');
 /* snapping (drawnFootprint snapRing): the hand-clicked L from the Live test comes out square; a real 45 deg corner stays */
 const { cleanRing } = await imp('src/graph/nodes/building/drawnFootprint.js');
 const turns = r => r.map((b, i) => {
  const a = r[(i + r.length - 1) % r.length], c = r[(i + 1) % r.length], u = [b[0] - a[0], b[1] - a[1]], v = [c[0] - b[0], c[1] - b[1]];
  return (Math.acos((u[0] * v[0] + u[1] * v[1]) / Math.hypot(...u) / Math.hypot(...v)) * 180) / Math.PI;
 });
 const hand = cleanRing([[-5.48, -4.94], [5.47, -4.33], [5.51, 0.09], [0.05, 0.44], [0.05, 4.78], [-5.6, 3.96]]);
 if (!hand || turns(hand).some(t => Math.abs(t - 90) > 0.05)) fail('snap: hand-drawn L not square ' + (hand && turns(hand).map(t => t.toFixed(1))));
 const cut = cleanRing([[0, 0], [10, 0], [10, 6], [6, 10], [0, 10]]);
 if (!cut || cut.length !== 5 || !turns(cut).some(t => Math.abs(t - 45) < 1)) fail('snap: the 45 deg corner was lost');
 const w5 = buildWorld({}, { objs: [['building', { style: 'cottage', seed: 4, fp: L }, [0, 0, 0], 0, 1]] });
 const fn = w5.nodes.find(x => x.id === 'house1.fp');
 if (fn?.type !== 'building.drawnFootprint' || fn.params.ring.pts.length !== L.length) fail('world: drawn footprint node');
 if (loadGraph(w5, reg).warnings.length) fail('world: drawn house load warnings');
}

console.log(bad ? `${bad} failures` : 'house groups OK');
process.exit(bad ? 1 : 0);
