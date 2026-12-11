/*
 * Builds the tree group graphs (src/graph/groups/*.json) out of generic nodes.
 *   node tools/graph/treeGroups.mjs        rewrite src/graph/groups/*.json
 * Every graph here is a loadGraph() file: nodes + links + one group with its exposed sliders.
 * The numbers follow src/gen/trees.js growConifer (Pine) and growBroad (Oak), see docs/world-graph.md section 7.
 */
import { writeFileSync, mkdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { loadNodes, rootDir } from './loadNodes.mjs';

const imp = p => import(pathToFileURL(join(rootDir, p)).href);
const G = await imp('src/graph/core/graph.js');
const reg = await loadNodes();

/* chain of nodes along the curves socket: [id, type, params, socketIn='curves'] */
function chain(g, steps, x0 = 0, y = 0) {
 let prev = null;
 steps.forEach(([id, type, params, inSock], k) => {
  G.add(g, type, { id, params, pos: [x0 + k * 240, y] }, reg);
  if (prev) G.link(g, prev, 'curves', id, inSock || (type === 'tree.branchLevel' ? 'parents' : 'curves'), reg);
  prev = id;
 });
 return prev;
}

const CONIFER_REACH = [[0, 0.885], [0.25, 0.68], [0.5, 0.47], [0.75, 0.26], [1, 0.04]];

export function pine(P = {}) {
 const g = G.createGraph(1);
 const H = P.height || 16;
 const steps = [
  ['trunk', 'tree.trunk', { height: H, leaders: 0, segment: 0.3, ...(P.trunk || {}) }],
  ['silhouette', 'tree.silhouette', { crownBase: 0.12, crownTop: 0.97, profile: { pts: CONIFER_REACH }, ...(P.silhouette || {}) }],
  ['whorls', 'tree.branchLevel', { level: 1, mode: 'rings', count: 4, spacing: 0.65, start: 0.12, end: 1, angle: 97, angleTop: 54, angleJitter: 8, length: 0, lengthRel: 0.19, variation: 0.35, asymmetry: 0.2, segment: 0.28, momentum: 0.5, wander: 0.1, gravity: -0.09, gravityTop: -0.03, tipUp: 0.12, kink: 0.1, stubs: 0, ...(P.whorls || {}) }],
  ['radius', 'curve.pipeRadius', { mode: 'taper', tip: 0.004, slenderness: 33, flare: 0.55, limbRatio: 0.2, limbPerMeter: 0.016, taperExp: 1.8, ...(P.radius || {}) }],
  ['stiff', 'tree.stiffness', {}]
 ];
 const prev = chain(g, steps, 0, 0);
 G.add(g, 'tree.bark', { id: 'bark', params: { sidesTrunk: 56, sidesThick: 8, sidesMid: 5, sidesThin: 3, ...(P.bark || {}) }, pos: [1440, -120] }, reg);
 G.add(g, 'tree.needles', { id: 'needles', params: { level: 1, density: 32, max: 12000, ...(P.needles || {}) }, pos: [1440, 0] }, reg);
 G.add(g, 'tree.treeOutput', { id: 'out', params: {}, pos: [1700, 0] }, reg);
 G.link(g, prev, 'curves', 'bark', 'curves', reg);
 G.link(g, prev, 'curves', 'needles', 'curves', reg);
 G.link(g, prev, 'curves', 'out', 'curves', reg);
 G.link(g, 'bark', 'geometry', 'out', 'bark', reg);
 G.link(g, 'needles', 'geometry', 'out', 'needles', reg);
 G.group(g, 'Pine', g.nodes.map(n => n.id), 'pine', reg);
 for (const [n, p, l] of [['trunk', 'height', 'Height'], ['whorls', 'spacing', 'Whorl spacing'], ['whorls', 'count', 'Limbs per whorl'], ['whorls', 'lengthRel', 'Limb length'], ['silhouette', 'crownBase', 'Crown base'], ['needles', 'density', 'Needle density']]) G.expose(g, n, p, l, 'pine', reg);
 return g;
}

export function oak(P = {}) {
 const g = G.createGraph(1);
 const H = P.height || 12;
 const steps = [
  ['trunk', 'tree.trunk', { height: H, leaders: 0, segment: 0.4, wander: 0.04, lean: 0.12, sweep: 0.05, ...(P.trunk || {}) }],
  ['silhouette', 'tree.silhouette', { crownBase: 0.34, crownTop: 0.68, profile: { pts: [[0, 0.62], [0.35, 1], [0.7, 0.8], [1, 0.3]] }, ...(P.silhouette || {}) }],
  ['limbs', 'tree.branchLevel', { level: 1, mode: 'spiral', count: 1, spacing: 0.65, offset: 137.5, start: 0, end: 1, angle: 64, angleTop: 45, angleJitter: 14, length: 0, lengthRel: 0.5, variation: 0.3, asymmetry: 0.2, segment: 0.45, momentum: 0.7, wander: 0.25, gravity: -0.02, gravityTop: 0.03, tipUp: 0.0, kink: 0.15, ...(P.limbs || {}) }],
  ['boughs', 'tree.branchLevel', { level: 2, mode: 'alternate', count: 1, spacing: 0.3, start: 0.1, end: 0.95, angle: 55, angleTop: 50, angleJitter: 14, childRatio: 0.55, shorten: 0.5, variation: 0.3, asymmetry: 0, segment: 0.25, momentum: 0.6, wander: 0.25, gravity: -0.01, gravityTop: 0.01, tipUp: 0.05, kink: 0.15, ...(P.boughs || {}) }],
  ['twigs', 'tree.branchLevel', { level: 3, mode: 'alternate', count: 1, spacing: 0.3, start: 0.1, end: 1, angle: 50, angleTop: 45, angleJitter: 14, childRatio: 0.42, shorten: 0.4, variation: 0.3, asymmetry: 0, segment: 0.2, momentum: 0.55, wander: 0.3, gravity: 0.01, gravityTop: 0.03, tipUp: 0.05, kink: 0.1, ...(P.twigs || {}) }],
  ['radius', 'curve.pipeRadius', { mode: 'pipe', tip: 0.0048, slenderness: 27, flare: 0.35, ...(P.radius || {}) }],
  ['stiff', 'tree.stiffness', {}]
 ];
 const prev = chain(g, steps, 0, 0);
 G.add(g, 'tree.bark', { id: 'bark', params: { sidesTrunk: 64, sidesThick: 12, sidesMid: 6, sidesThin: 4, thick: 0.05, mid: 0.019, ...(P.bark || {}) }, pos: [1700, -120] }, reg);
 G.add(g, 'tree.leaves', { id: 'leaves', params: { level: 3, along: 6, size: 0.5, ...(P.leaves || {}) }, pos: [1700, 0] }, reg);
 G.add(g, 'tree.treeOutput', { id: 'out', params: {}, pos: [1960, 0] }, reg);
 G.link(g, prev, 'curves', 'bark', 'curves', reg);
 G.link(g, prev, 'curves', 'leaves', 'curves', reg);
 G.link(g, prev, 'curves', 'out', 'curves', reg);
 G.link(g, 'bark', 'geometry', 'out', 'bark', reg);
 G.link(g, 'leaves', 'geometry', 'out', 'leaves', reg);
 G.group(g, 'Oak', g.nodes.map(n => n.id), 'oak', reg);
 for (const [n, p, l] of [['trunk', 'height', 'Height'], ['limbs', 'lengthRel', 'Limb length'], ['limbs', 'count', 'Limbs per ring'], ['leaves', 'size', 'Leaf size'], ['silhouette', 'crownBase', 'Crown base']]) G.expose(g, n, p, l, 'oak', reg);
 return g;
}

/* whorls: a trunk with rings of limbs, nothing else (the building block of the Pine group) */
export function whorls() {
 const g = G.createGraph(1);
 const end = chain(g, [
  ['trunk', 'tree.trunk', { height: 10 }],
  ['silhouette', 'tree.silhouette', { crownBase: 0.12, profile: { pts: CONIFER_REACH } }],
  ['whorls', 'tree.branchLevel', { level: 1, mode: 'rings', count: 5, spacing: 0.6 }],
  ['radius', 'curve.pipeRadius', { mode: 'taper', slenderness: 33 }]
 ]);
 void end;
 G.group(g, 'Whorls', g.nodes.map(n => n.id), 'whorls', reg);
 for (const [n, p, l] of [['whorls', 'spacing', 'Spacing'], ['whorls', 'count', 'Limbs per whorl'], ['whorls', 'angle', 'Angle'], ['whorls', 'lengthRel', 'Length']]) G.expose(g, n, p, l, 'whorls', reg);
 return g;
}

/* needle tufts: limbs of the Pine whorls dressed with needle cards */
export function needleTufts() {
 const g = G.createGraph(1);
 const end = chain(g, [
  ['trunk', 'tree.trunk', { height: 8 }],
  ['silhouette', 'tree.silhouette', { crownBase: 0.1, profile: { pts: CONIFER_REACH } }],
  ['whorls', 'tree.branchLevel', { level: 1, mode: 'rings', count: 4, spacing: 0.65 }],
  ['radius', 'curve.pipeRadius', { mode: 'taper', slenderness: 33 }]
 ]);
 G.add(g, 'tree.needles', { id: 'needles', params: { level: 1, density: 9.5 }, pos: [1200, 0] }, reg);
 G.link(g, end, 'curves', 'needles', 'curves', reg);
 G.group(g, 'Needle tufts', g.nodes.map(n => n.id), 'needle-tufts', reg);
 for (const [n, p, l] of [['needles', 'density', 'Density'], ['needles', 'length', 'Tuft length'], ['needles', 'width', 'Tuft width'], ['needles', 'angle', 'Angle']]) G.expose(g, n, p, l, 'needle-tufts', reg);
 return g;
}

/*
 * exit demo (design doc phase 3): a tree whose branch profile is drawn, only the branches heading 20-50 deg are bent, bent up.
 */
export function branchProfileDemo() {
 const g = G.createGraph(1);
 const end = chain(g, [
  ['trunk', 'tree.trunk', { height: 12, leaders: 2, forkHeight: 0.3 }],
  ['silhouette', 'tree.silhouette', { crownBase: 0.3, crownTop: 1, profile: { pts: [[0, 0.7], [0.4, 1], [1, 0.4]] } }],
  ['limbs', 'tree.branchLevel', { level: 1, mode: 'spiral', count: 3, spacing: 0.9, lengthRel: 0.5, angle: 70, angleTop: 50 }],
  ['profile', 'tree.branchProfile', { level: 1, profile: { pts: [[0, 0], [0.45, 0.05], [0.75, 0.35], [1, 1]] }, amount: 0.5, axis: 'up', useMask: true, mask: { cx: 0, cz: 0, rMin: 0, rMax: 1000, a0: 20, a1: 50, hMin: 0, hMax: 1000 } }],
  ['radius', 'curve.pipeRadius', { mode: 'pipe', slenderness: 27 }]
 ]);
 G.add(g, 'tree.bark', { id: 'bark', params: { sidesTrunk: 24, sidesThick: 10, sidesMid: 6, sidesThin: 4 }, pos: [1200, 0] }, reg);
 G.add(g, 'tree.treeOutput', { id: 'out', params: {}, pos: [1450, 0] }, reg);
 G.link(g, end, 'curves', 'bark', 'curves', reg);
 G.link(g, end, 'curves', 'out', 'curves', reg);
 G.link(g, 'bark', 'geometry', 'out', 'bark', reg);
 G.group(g, 'Branch profile demo', g.nodes.map(n => n.id), 'branch-profile', reg);
 for (const [n, p, l] of [['profile', 'amount', 'Bend amount'], ['profile', 'mask', 'Direction mask'], ['profile', 'profile', 'Branch profile']]) G.expose(g, n, p, l, 'branch-profile', reg);
 return g;
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
 const dir = join(rootDir, 'src/graph/groups');
 mkdirSync(dir, { recursive: true });
 const pr = JSON.parse(readFileSync(join(rootDir, 'tools/graph/treePresets.json'), 'utf8'));
 const files = { 'pine.json': pine(pr['pine-medium'].params), 'oak.json': oak(pr['oak-medium'].params), 'whorls.json': whorls(), 'needle-tufts.json': needleTufts(), 'branch-profile.json': branchProfileDemo() };
 for (const [f, g] of Object.entries(files)) writeFileSync(join(dir, f), JSON.stringify(G.saveGraph(g), null, 1) + '\n');
 console.log('wrote ' + Object.keys(files).join(', '));
}
