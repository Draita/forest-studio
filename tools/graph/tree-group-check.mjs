/*
 * tree-group-check - the live tree layers grown from their Pine / Oak group (src/graph/lib/treeGroups.js) instead of the legacy treeGeo.
 *   node tools/graph/tree-group-check.mjs
 * 1. migrate.buildWorld with tree layers: every Pine / broadleaf layer gets its group (layerN.* nodes, group named after the layer, exposed sliders), ez-tree and drawn layers stay legacy.tree only, loads without warnings
 * 2. old saves: a layer without p.grp / p.gp keeps grp off and its legacy.tree params; the world without layers is unchanged
 * 3. growGroup is deterministic per seed, differs per seed, and an edit of a group node (p.gp) changes the tree; twigs / branches density scale the cards and limbs
 * 4. L3: Pine / Oak grown through the live path vs the legacy treeGeo numbers (tools/graph/legacyTrees.json, means over 24 seeds): triangles, width, top.
 *    Medium is the fitted shape (tight limits); Small / Large reuse it at another height (loose limits).
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { loadNodes, rootDir } from './loadNodes.mjs';

const imp = p => import(pathToFileURL(join(rootDir, p)).href);
const reg = await loadNodes();
const G = await imp('src/graph/core/graph.js');
const { hashAny } = await imp('src/graph/core/types.js');
const { buildWorld } = await imp('src/graph/migrate.js');
const { growGroup, editTree, groupOf } = await imp('src/graph/lib/treeGroups.js');
const legacy = JSON.parse(readFileSync(join(rootDir, 'tools/graph/legacyTrees.json'), 'utf8'));

export function treeGroupCheck(ok) {
 const P = (preset, extra = {}) => ({ preset, count: 5, width: 20, depth: 20, seed: 3, scale: 1, vary: 0.25, lean: 5, twigs: 1.3, branches: 1, snow: 0.5, well: 1, bark: '#4b4640', leaves: false, leaf: '#56604a', ...extra });
 /* 1 */
 const objs = [
  ['trees', P('Pine Medium'), [0, 0, 0], 0, 1, 'Pine stand'],
  ['trees', P('Birch Large'), [5, 0, 5], 0.5, 1, 'Birches'],
  ['trees', P('Bush Small'), [1, 0, 1], 0, 1, 'Shrub'],
  ['trees', P('Oak Medium', { sk: { S: [{ P: [] }], g: {} } }), [0, 0, 0], 0, 1, 'Drawn']
 ];
 const { graph, warnings } = G.loadGraph(buildWorld({}, { objs }), reg);
 ok(!warnings.length, 'tree-group: world with layers loads with warnings ' + warnings);
 const grp = id => graph.nodes.filter(n => n.group === id);
 ok(grp('layer1').length === 8 && grp('layer2').length === 10, `tree-group: layer groups have ${grp('layer1').length} / ${grp('layer2').length} nodes (want 8 / 10)`);
 ok(!grp('layer3').length && !grp('layer4').length, 'tree-group: ez-tree and drawn layers must stay legacy.tree only');
 ok(graph.groups.layer1?.name === 'Pine stand' && graph.groups.layer2?.name === 'Birches', 'tree-group: groups are named after the layers');
 ok(G.nodeOf(graph, 'layer1').type === 'legacy.tree' && G.nodeOf(graph, 'layer3').type === 'legacy.ezTree', 'tree-group: layer node types');
 ok(graph.links.some(l => l.from[0] === 'layer1.out' && l.to[0] === 'layer1' && l.to[1] === 'tree'), 'tree-group: group output is wired to the layer (tree sink)');
 for (const k of ['scale', 'vary', 'lean', 'twigs', 'branches', 'snow', 'bark', 'leaf']) ok(graph.exposed.some(e => e.node === 'layer1' && e.param === k && e.label.startsWith('Pine stand')), 'tree-group: layer param not exposed: ' + k);
 ok(graph.exposed.some(e => e.node === 'layer1.trunk' && e.param === 'height'), 'tree-group: group slider (trunk height) not exposed');
 /* 2 */
 ok(G.nodeOf(graph, 'layer1').params.grp === false, 'tree-group: an old save starts on the legacy tree (grp off)');
 const g2 = G.loadGraph(buildWorld({}, { objs: [['trees', P('Pine Medium', { grp: true, gp: { whorls: { count: 6 } } }), [0, 0, 0], 0, 1]] }), reg).graph;
 ok(G.nodeOf(g2, 'layer1').params.grp === true && G.nodeOf(g2, 'layer1.whorls').params.count === 6, 'tree-group: p.grp / p.gp reach the graph');
 ok(!buildWorld({}).nodes.some(n => /^layer/.test(n.id)), 'tree-group: the default world has no layers');
 /* 3 */
 const pp = P('Pine Medium', { twigs: 1, snow: 0 });
 const A = growGroup(pp, 4, 0);
 const B = growGroup(pp, 4, 0);
 const C = growGroup(pp, 5, 0);
 ok(hashAny(A.position) === hashAny(B.position), 'tree-group: growGroup is not deterministic');
 ok(hashAny(A.position) !== hashAny(C.position), 'tree-group: another seed gives the same tree');
 const e = { ...pp };
 editTree(e, 'whorls', 'lengthRel', 0.3);
 ok(e.grp === true && hashAny(growGroup(e, 4, 0).position) !== hashAny(A.position), 'tree-group: a group node edit does not change the tree');
 ok(growGroup({ ...pp, twigs: 2 }, 4, 0).index.length > A.index.length, 'tree-group: twig density does not add needles');
 ok(growGroup({ ...pp, branches: 2 }, 4, 0).index.length !== A.index.length, 'tree-group: branch density does not change the limbs');
 ok(groupOf('Ash Large') === 'oak' && groupOf('Pine Small') === 'pine' && groupOf('Bush Small') === null, 'tree-group: species -> group');
 /* 4 */
 for (const [kind, preset] of [['pine', 'Pine'], ['oak', 'Oak']])
  for (const size of ['Medium', 'Small', 'Large']) {
   const L = legacy[kind][size];
   const m = { tris: 0, width: 0, top: 0 };
   const N = 24;
   for (let s = 1; s <= N; s++) {
    const geo = growGroup(P(`${preset} ${size}`, { twigs: 1, snow: 0 }), s, L.H);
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
   const tol = size === 'Medium' ? { tris: 0.07, width: 0.05, top: 0.08 } : { tris: 0.8, width: 0.5, top: 0.12 };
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
