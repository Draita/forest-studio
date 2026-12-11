/*
 * tree-group-check - every live tree layer is grown from its species group (src/graph/lib/treeGroups.js, src/graph/groups/TREES.md), no legacy tree node left in the default graph.
 *   node tools/graph/tree-group-check.mjs
 * 1. migrate.buildWorld with tree layers: every layer of every species (conifer, broadleaf, bush, trellis) gets its group (layerN.* nodes, group named after the layer, exposed sliders); drawn layers (p.sk) stay a bare tree.layer; loads without warnings
 * 2. old saves: layers without p.grp / p.gp / p.parts still load and get a group; the default world has no legacy.tree / legacy.ezTree
 * 3. growGroup is deterministic per seed, differs per seed, an edit of a group node (p.gp) changes the tree, twigs / branches density scale the cards and limbs
 * 4. swapping: Oak crown / foliage / bark on a Pine trunk evaluates and builds, and differs from both parents
 * 5. L3: every species x size grown through the live path vs the legacy treeGeo numbers (tools/graph/legacyTrees.json, means over 24 seeds): triangles, width, top.
 *    Medium is tight, Small / Large looser, Bush (ez-tree, raw units) loosest on triangles.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { loadNodes, rootDir } from './loadNodes.mjs';

const imp = p => import(pathToFileURL(join(rootDir, p)).href);
const reg = await loadNodes();
const G = await imp('src/graph/core/graph.js');
const { hashAny } = await imp('src/graph/core/types.js');
const { Evaluator } = await imp('src/graph/core/eval.js');
const { buildWorld } = await imp('src/graph/migrate.js');
const { growGroup, editTree, groupOf, swapPart, groupParts, foliageOf, SPECIES_LIST } = await imp('src/graph/lib/treeGroups.js');
const legacy = JSON.parse(readFileSync(join(rootDir, 'tools/graph/legacyTrees.json'), 'utf8'));
const SIZES = ['Medium', 'Small', 'Large'];
const NAME = { pine: 'Pine', spruce: 'Spruce', fir: 'Fir', oak: 'Oak', ash: 'Ash', aspen: 'Aspen', birch: 'Birch', alder: 'Alder', beech: 'Beech', hornbeam: 'Hornbeam' };

export function treeGroupCheck(ok) {
 const P = (preset, extra = {}) => ({ preset, count: 5, width: 20, depth: 20, seed: 3, scale: 1, vary: 0.25, lean: 5, twigs: 1.3, branches: 1, snow: 0.5, well: 1, bark: '#4b4640', leaves: false, leaf: '#56604a', ...extra });
 /* 1 */
 const objs = [
  ['trees', P('Pine Medium'), [0, 0, 0], 0, 1, 'Pine stand'],
  ['trees', P('Birch Large'), [5, 0, 5], 0.5, 1, 'Birches'],
  ['trees', P('Bush Small'), [1, 0, 1], 0, 1, 'Shrub'],
  ['trees', P('Oak Medium', { sk: { S: [{ P: [] }], g: {} } }), [0, 0, 0], 0, 1, 'Drawn'],
  ['trees', P('Trellis'), [0, 0, 3], 0, 1, 'Trellis'],
  ['trees', P('Spruce Large', { parts: { foliage: 'oak' } }), [0, 0, 6], 0, 1, 'Mixed']
 ];
 const { graph, warnings } = G.loadGraph(buildWorld({}, { objs }), reg);
 ok(!warnings.length, 'tree-group: world with layers loads with warnings ' + warnings);
 const grp = id => graph.nodes.filter(n => n.id.startsWith(id + '.'));
 ok(grp('layer1').length === 11 && grp('layer2').length === 12, `tree-group: layer groups have ${grp('layer1').length} / ${grp('layer2').length} nodes (want 11 / 12: the snow cover and cones nodes ride along)`);
 ok(grp('layer3').length > 0 && grp('layer5').length > 0, 'tree-group: bush and trellis layers have no group');
 ok(grp('layer4').some(n => n.id === 'layer4.sketch' && n.type === 'tree.sketchSkeleton'), 'tree-group: a drawn layer has its Drawn group (sketchSkeleton)');
 ok(graph.groups.layer1?.name === 'Pine stand' && graph.groups.layer2?.name === 'Birches', 'tree-group: groups are named after the layers');
 ok(graph.nodes.filter(n => /^layer\d$/.test(n.id)).every(n => n.type === 'tree.layer'), 'tree-group: layer node types');
 ok(!graph.nodes.some(n => n.type === 'legacy.tree' || n.type === 'legacy.ezTree'), 'tree-group: legacy tree node in the graph');
 ok(graph.links.some(l => l.from[0] === 'layer1.out' && l.to[0] === 'layer1' && l.to[1] === 'tree'), 'tree-group: group output is wired to the layer (tree sink)');
 for (const k of ['scale', 'vary', 'lean', 'twigs', 'branches', 'snow', 'bark', 'leaf']) ok(graph.exposed.some(e => e.node === 'layer1' && e.param === k && e.label.startsWith('Pine stand')), 'tree-group: layer param not exposed: ' + k);
 ok(graph.exposed.some(e => e.node === 'layer1.trunk' && e.param === 'height'), 'tree-group: group slider (trunk height) not exposed');
 const mixed = G.nodeOf(graph, 'layer6.leaves');
 ok(mixed && !G.nodeOf(graph, 'layer6.needles'), 'tree-group: a swapped foliage part did not reach the layer group');
 /* nested groups: the species group holds crown / foliage / bark part groups, a part's ref is the species it comes from */
 const gs = graph.groups;
 ok(gs['layer1.crown']?.parent === 'layer1' && gs['layer1.crown'].ref === 'pine' && gs['layer1.foliage']?.ref === 'pine' && gs['layer1.bark']?.slot === 'bark', 'tree-group: layer1 has no nested crown / foliage / bark part groups');
 ok(gs['layer6.foliage']?.ref === 'oak' && gs['layer6.crown']?.ref === 'spruce', 'tree-group: swapped part ref not carried by its part group');
 ok(graph.nodes.filter(n => n.group === 'layer1.crown').some(n => n.type === 'tree.branchLevel') && graph.nodes.some(n => n.id === 'layer1.snow' && n.type === 'tree.snowLoad' && n.group === 'layer1'), 'tree-group: crown part / snow load node not in the group');
 /* opened = collapsed: the species group's nodes of the world graph evaluate to the same geometry as the collapsed growGroup path */
 for (const k of SPECIES_LIST) {
  const preset = k === 'trellis' ? 'Trellis' : `${k[0].toUpperCase()}${k.slice(1)} Medium`;
  const pk = P(preset, { twigs: 1, branches: 1, snow: 0 });
  const w = G.loadGraph(buildWorld({}, { objs: [['trees', pk, [0, 0, 0], 0, 1, k]] }), reg).graph;
  const sub = G.createGraph(4);
  for (const n of w.nodes.filter(m => m.id.startsWith('layer1.') && m.group)) G.add(sub, n.type, { id: n.id.slice(7), params: n.params, pos: n.pos }, reg);
  for (const l of w.links.filter(m => m.from[0].startsWith('layer1.') && m.to[0].startsWith('layer1.'))) G.link(sub, l.from[0].slice(7), l.from[1], l.to[0].slice(7), l.to[1], reg);
  const r = new Evaluator(sub, { reg }).evaluate({ seed: 4 });
  const o = r.out.get('out');
  ok(o && hashAny(o.geometry.position) === hashAny(growGroup(pk, 4, 0).position), `tree-group: opened ${k} group does not give the collapsed tree`);
 }
 /* 2 */
 const g2 = G.loadGraph(buildWorld({}, { objs: [['trees', P('Pine Medium', { grp: true, gp: { whorls: { count: 6 } } }), [0, 0, 0], 0, 1]] }), reg).graph;
 ok(G.nodeOf(g2, 'layer1.whorls').params.count === 6 && G.nodeOf(g2, 'layer1').type === 'tree.layer', 'tree-group: an old save (p.grp / p.gp) does not load into the group');
 const def = buildWorld({});
 ok(def.nodes.some(n => n.id === 'layer0.trunk') && def.nodes.some(n => n.id === 'tree' && n.type === 'tree.layer') && !def.nodes.some(n => n.type === 'legacy.tree' || n.type === 'legacy.ezTree'), 'tree-group: the default world template tree has no group or has legacy tree nodes');
 /* 3 */
 const pp = P('Pine Medium', { twigs: 1, snow: 0 });
 const A = growGroup(pp, 4, 0);
 const B = growGroup(pp, 4, 0);
 const C = growGroup(pp, 5, 0);
 ok(hashAny(A.position) === hashAny(B.position), 'tree-group: growGroup is not deterministic');
 ok(hashAny(A.position) !== hashAny(C.position), 'tree-group: another seed gives the same tree');
 const e = { ...pp };
 editTree(e, 'whorls', 'lengthRel', 0.3);
 ok(!e.grp && hashAny(growGroup(e, 4, 0).position) !== hashAny(A.position), 'tree-group: a group node edit does not change the tree');
 ok(growGroup({ ...pp, twigs: 2 }, 4, 0).index.length > A.index.length, 'tree-group: twig density does not add needles');
 ok(growGroup({ ...pp, branches: 2 }, 4, 0).index.length !== A.index.length, 'tree-group: branch density does not change the limbs');
 ok(groupOf('Ash Large') === 'ash' && groupOf('Pine Small') === 'pine' && groupOf('Bush Small') === 'bush' && groupOf('Trellis') === 'trellis' && groupOf('Nope') === null, 'tree-group: species -> group');
 /* 4 */
 for (const slot of ['crown', 'foliage', 'bark']) {
  const q = { ...pp };
  swapPart(q, slot, 'oak');
  const parts = groupParts('pine', q);
  const geo = growGroup(q, 4, 0);
  ok(geo && geo.index.length > 0 && !geo.position.some(v => !Number.isFinite(v)), `tree-group: oak ${slot} on a pine trunk builds nothing`);
  ok(hashAny(geo.position) !== hashAny(A.position), `tree-group: swapping the ${slot} changes nothing`);
  ok(parts.nodes.some(n => n.id === 'trunk' && n.type === 'tree.trunk'), 'tree-group: the host trunk is gone after a swap');
 }
 const all = { ...pp };
 for (const s of ['crown', 'foliage', 'bark']) swapPart(all, s, 'oak');
 ok(foliageOf(all) === 'leaf' && foliageOf(pp) === 'needle', 'tree-group: foliageOf does not follow the swapped foliage');
 const oakOnPine = growGroup(all, 4, 0);
 ok(oakOnPine && oakOnPine.index.length > 0, 'tree-group: oak branches on a pine trunk do not build');
 swapPart(all, 'crown', null);
 swapPart(all, 'foliage', null);
 swapPart(all, 'bark', null);
 ok(!all.parts && hashAny(growGroup(all, 4, 0).position) === hashAny(A.position), 'tree-group: swapping the own parts back does not restore the tree');
 for (const k of SPECIES_LIST) ok(growGroup(P(k === 'trellis' ? 'Trellis' : `${k[0].toUpperCase()}${k.slice(1)} Medium`, { twigs: 1, snow: 0 }), 1, 0)?.index.length > 0, `tree-group: ${k} builds nothing`);
 /* 5 */
 const rows = [];
 for (const [kind, name] of Object.entries(NAME)) rows.push([kind, name, legacy[kind] || legacy[['spruce', 'fir'].includes(kind) ? 'pine' : kind]]);
 rows.push(['bush', 'Bush', legacy.bush]);
 for (const [kind, name, table] of rows)
  for (const size of kind === 'bush' ? ['1', '2', '3'] : SIZES) {
   const L = table[size];
   const m = { tris: 0, width: 0, top: 0 };
   const N = 24;
   for (let s = 1; s <= N; s++) {
    const geo = growGroup(P(`${name} ${size}`, { twigs: 1, snow: 0 }), s, L.H);
    const lo = [1e9, 1e9, 1e9];
    const hi = [-1e9, -1e9, -1e9];
    for (let k = 0; k < geo.position.length; k += 3)
     for (let d = 0; d < 3; d++) {
      lo[d] = Math.min(lo[d], geo.position[k + d]);
      hi[d] = Math.max(hi[d], geo.position[k + d]);
     }
    m.tris += geo.index.length / 3 / N;
    m.width += Math.max(hi[0] - lo[0], hi[2] - lo[2]) / N;
    m.top += hi[1] / N;
   }
   const dev = { tris: m.tris / L.tris - 1, width: m.width / L.width - 1, top: m.top / L.top - 1 };
   const tol = kind === 'bush' ? { tris: 0.8, width: 0.2, top: 0.12 } : size === 'Medium' ? { tris: 0.07, width: 0.05, top: 0.08 } : { tris: 0.8, width: 0.5, top: 0.12 };
   console.log(`tree-group ${kind}-${size.toLowerCase().padEnd(6)} tris ${(dev.tris * 100).toFixed(1)}%  width ${(dev.width * 100).toFixed(1)}%  top ${(dev.top * 100).toFixed(1)}%`);
   for (const k of Object.keys(tol)) ok(Math.abs(dev[k]) <= tol[k], `tree-group ${kind}-${size}: ${k} deviates ${(dev[k] * 100).toFixed(1)}% from the legacy tree (limit ${tol[k] * 100}%)`);
  }
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
 let bad = 0;
 treeGroupCheck((c, m) => {
  if (!c) {
   bad++;
   console.error('FAIL ' + m);
  }
 });
 console.log(bad ? `tree-group-check: ${bad} failure(s)` : 'tree-group-check: ok');
 process.exit(bad ? 1 : 0);
}
