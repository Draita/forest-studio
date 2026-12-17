/* edit-bench - what one tree edit costs: grows V shape variants of a layer (as builders.trees does) and splits the time per node and per stage.
 *   node tools/graph/edit-bench.mjs [preset] [V]
 */
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { loadNodes, rootDir } from './loadNodes.mjs';
const imp = p => import(pathToFileURL(join(rootDir, p)).href);
await import('./threeLoader.mjs').catch(() => {});
await loadNodes();
const TG = await imp('src/graph/lib/treeGroups.js');
const preset = process.argv[2] || 'Hornbeam Small', V = +(process.argv[3] || 16);
const p = { preset, count: 8, width: 20, depth: 20, seed: 3, scale: 1, vary: 0.25, lean: 5, twigs: 1.3, branches: 1, snow: 0.5, well: 1, bark: '#4b4640', leaves: true, leaf: '#556b2f' };
TG.groupOf?.(p);
const ms = {}, tick = () => performance.now();
const { Evaluator } = await imp('src/graph/core/eval.js');
const orig = Evaluator.prototype.evaluate;
Evaluator.prototype.evaluate = function (o) { const r = orig.call(this, o); for (const [k, v] of Object.entries(r.ms)) { const t = k.split('.').pop(); ms[t] = (ms[t] || 0) + v; } return r; };
const nodes = TG.groupParts(TG.kindOf(p), p).nodes, br = nodes.find(n => n.type === 'tree.branchLevel')?.id;
const run = lbl => { for (const k in ms) delete ms[k]; const t0 = tick(); for (let i = 0; i < V; i++) TG.growGroup(p, p.seed + i * 17, 0); const t = tick() - t0; console.log(`${lbl}: ${t.toFixed(0)} ms for ${V} variants (${(t / V).toFixed(1)} each)`); console.log('  ' + Object.entries(ms).sort((a, b) => b[1] - a[1]).slice(0, 8).map(([k, v]) => `${k} ${v.toFixed(0)}`).join(' · ')); };
run('cold');
run('same params (cache)');
TG.editTree(p, br, 'angle', (nodes.find(n => n.id === br).params.angle ?? 50) + 3);
run('after a limb edit');
/* the live preview path: one variant, wood only, repeated edits of the limb angle (as a drag does) */
const a0 = nodes.find(n => n.id === br).params.angle ?? 50;
TG.growLimbs(p, p.seed, 0);
const t1 = tick(), K = 30;
for (let k = 0; k < K; k++) { TG.editTree(p, br, 'angle', a0 + k * 0.3); TG.growLimbs(p, p.seed, 0); }
const lt = (tick() - t1) / K;
console.log(`live preview (1 variant, wood only, per drag step): ${lt.toFixed(1)} ms`);
for (const k in ms) delete ms[k];
for (let k = 0; k < K; k++) { TG.editTree(p, 'silhouette', 'crownBase', 0.05 + k * 0.002); TG.growLimbs(p, p.seed, 0); }
console.log('  wood per node (ms per step): ' + Object.entries(ms).sort((a, b) => b[1] - a[1]).map(([k, v]) => `${k} ${(v / K).toFixed(1)}`).join(' · '));
/* the mesh step after the graph (sinks/groupGeo.js groupVariant: per-part vertex sets, card shading), graph output cached */
const { groupVariant } = await imp('src/graph/sinks/groupGeo.js');
const host = { needleTex: () => null, frostTex: () => null, twigTex: () => null };
groupVariant(p, p.seed, 0, null, host);
const t2 = tick();
for (let k = 0; k < 5; k++) groupVariant(p, p.seed, 0, null, host);
console.log(`groupVariant (graph cached): ${((tick() - t2) / 5).toFixed(1)} ms per shape`);
/* the live preview of a foliage edit after its first step: that node alone (TG.growNode) and its one mesh (groupVariant on the node's own geometry) */
for (const f of nodes.filter(n => ['tree.needles', 'tree.leaves', 'tree.snowCover', 'tree.cones'].includes(n.type))) {
 const k0 = Object.keys(f.params).find(k => typeof f.params[k] === 'number' && !['level', 'max'].includes(k));
 if (!k0) continue;
 TG.growNode(p, p.seed, 0, f.id); /* the first step grows the shape (the wood edits above changed it) */
 const t3 = tick();
 for (let k = 0; k < 10; k++) {
  TG.editTree(p, f.id, k0, f.params[k0] * (1 + 0.01 * (k + 1)));
  groupVariant(p, p.seed, 0, null, host, { geo: TG.growNode(p, p.seed, 0, f.id), top: 10 });
 }
 console.log(`live preview of a ${f.type} edit (${k0}, per drag step): ${((tick() - t3) / 10).toFixed(1)} ms`);
}
