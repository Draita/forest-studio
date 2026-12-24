/*
 * Builds the tree group graphs (src/graph/groups/*.json) out of generic nodes.
 *   node tools/graph/treeGroups.mjs        rewrite src/graph/groups/*.json
 * Every graph here is a loadGraph() file: nodes + links + one group with its exposed sliders.
 * The numbers follow src/gen/trees.js growConifer (Pine) and growBroad (Oak), see docs/world-graph.md section 7.
 */
import { writeFileSync, mkdirSync, readFileSync, existsSync } from 'node:fs';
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

export function pine(P = {}, name = 'Pine', id = 'pine') {
 const g = G.createGraph(1);
 const H = P.height || 16;
 const steps = [
  ['trunk', 'tree.trunk', { height: H, leaders: 0, segment: 0.3, ...(P.trunk || {}) }],
  ['silhouette', 'tree.silhouette', { crownBase: 0.12, crownTop: 0.97, profile: { pts: CONIFER_REACH }, ...(P.silhouette || {}) }],
  ['whorls', 'tree.branchLevel', { level: 1, mode: 'rings', count: 4, spacing: 0.65, start: 0.12, end: 1, angle: 97, angleTop: 54, angleJitter: 8, length: 0, lengthRel: 0.19, variation: 0.35, asymmetry: 0.2, segment: 0.28, momentum: 0.5, wander: 0.1, gravity: -0.09, gravityTop: -0.03, tipUp: 0.12, kink: 0.1, stubs: 0, ...(P.whorls || {}) }],
  ['radius', 'curve.pipeRadius', { mode: 'taper', tip: 0.004, slenderness: 33, flare: 0.55, limbRatio: 0.2, limbPerMeter: 0.016, taperExp: 1.8, ...(P.radius || {}) }],
  ['snow', 'tree.snowLoad', { amount: 0, sag: 0.12 }],
  ['stiff', 'tree.stiffness', {}]
 ];
 const prev = chain(g, steps, 0, 0);
 G.add(g, 'tree.bark', { id: 'bark', params: { sidesTrunk: 56, sidesThick: 8, sidesMid: 5, sidesThin: 3, ...(P.bark || {}) }, pos: [1440, -120] }, reg);
 G.add(g, 'tree.needles', { id: 'needles', params: { level: 1, density: 32, max: 12000, ...(P.needles || {}) }, pos: [1440, 0] }, reg);
 G.add(g, 'tree.snowCover', { id: 'cover', params: { amount: 0, level: 1, rate: 0.5, ...(P.cover || {}) }, pos: [1440, 120] }, reg);
 G.add(g, 'tree.cones', { id: 'cones', params: { level: 1, ...(P.cones || {}) }, pos: [1440, 240] }, reg);
 G.add(g, 'tree.treeOutput', { id: 'out', params: {}, pos: [1700, 0] }, reg);
 G.link(g, prev, 'curves', 'bark', 'curves', reg);
 G.link(g, prev, 'curves', 'needles', 'curves', reg);
 G.link(g, prev, 'curves', 'cover', 'curves', reg);
 G.link(g, prev, 'curves', 'cones', 'curves', reg);
 G.link(g, prev, 'curves', 'out', 'curves', reg);
 G.link(g, 'bark', 'geometry', 'out', 'bark', reg);
 G.link(g, 'needles', 'geometry', 'out', 'needles', reg);
 G.link(g, 'cover', 'geometry', 'out', 'snow', reg);
 G.link(g, 'cones', 'geometry', 'out', 'cones', reg);
 G.group(g, name, g.nodes.map(n => n.id), id, reg);
 G.expose(g, 'snow', 'amount', 'Snow load', id, reg);
 for (const [n, p, l] of [['trunk', 'height', 'Height'], ['whorls', 'spacing', 'Whorl spacing'], ['whorls', 'count', 'Limbs per whorl'], ['whorls', 'lengthRel', 'Limb length'], ['silhouette', 'crownBase', 'Crown base'], ['needles', 'density', 'Needle density']]) G.expose(g, n, p, l, id, reg);
 return g;
}

export function oak(P = {}, name = 'Oak', id = 'oak') {
 const g = G.createGraph(1);
 const H = P.height || 12;
 const steps = [
  ['trunk', 'tree.trunk', { height: H, leaders: 0, segment: 0.4, wander: 0.04, lean: 0.12, sweep: 0.05, ...(P.trunk || {}) }],
  ['silhouette', 'tree.silhouette', { crownBase: 0.34, crownTop: 0.68, profile: { pts: [[0, 0.62], [0.35, 1], [0.7, 0.8], [1, 0.3]] }, ...(P.silhouette || {}) }],
  ['limbs', 'tree.branchLevel', { level: 1, mode: 'spiral', count: 1, spacing: 0.65, offset: 137.5, start: 0, end: 1, angle: 64, angleTop: 45, angleJitter: 14, length: 0, lengthRel: 0.5, variation: 0.3, asymmetry: 0.2, segment: 0.45, momentum: 0.7, wander: 0.25, gravity: -0.02, gravityTop: 0.03, tipUp: 0.0, kink: 0.15, ...(P.limbs || {}) }],
  ['boughs', 'tree.branchLevel', { level: 2, mode: 'alternate', count: 1, spacing: 0.3, start: 0.1, end: 0.95, angle: 55, angleTop: 50, angleJitter: 14, childRatio: 0.55, shorten: 0.5, variation: 0.3, asymmetry: 0, segment: 0.25, momentum: 0.6, wander: 0.25, gravity: -0.01, gravityTop: 0.01, tipUp: 0.05, kink: 0.15, ...(P.boughs || {}) }],
  ['twigs', 'tree.branchLevel', { level: 3, mode: 'alternate', count: 1, spacing: 0.3, start: 0.1, end: 1, angle: 50, angleTop: 45, angleJitter: 14, childRatio: 0.42, shorten: 0.4, variation: 0.3, asymmetry: 0, segment: 0.2, momentum: 0.55, wander: 0.3, gravity: 0.01, gravityTop: 0.03, tipUp: 0.05, kink: 0.1, ...(P.twigs || {}) }],
  ['radius', 'curve.pipeRadius', { mode: 'pipe', tip: 0.0048, slenderness: 27, flare: 0.35, ...(P.radius || {}) }],
  ['snow', 'tree.snowLoad', { amount: 0, sag: 0.12 }],
  ['stiff', 'tree.stiffness', {}]
 ];
 const prev = chain(g, steps, 0, 0);
 G.add(g, 'tree.bark', { id: 'bark', params: { sidesTrunk: 64, sidesThick: 12, sidesMid: 6, sidesThin: 4, thick: 0.05, mid: 0.019, ...(P.bark || {}) }, pos: [1700, -120] }, reg);
 G.add(g, 'tree.leaves', { id: 'leaves', params: { level: 3, along: 6, size: 0.5, ...(P.leaves || {}) }, pos: [1700, 0] }, reg);
 G.add(g, 'tree.snowCover', { id: 'cover', params: { amount: 0, level: 1, rate: 0.07, ...(P.cover || {}) }, pos: [1700, 120] }, reg);
 G.add(g, 'tree.treeOutput', { id: 'out', params: {}, pos: [1960, 0] }, reg);
 G.link(g, prev, 'curves', 'bark', 'curves', reg);
 G.link(g, prev, 'curves', 'leaves', 'curves', reg);
 G.link(g, prev, 'curves', 'cover', 'curves', reg);
 G.link(g, prev, 'curves', 'out', 'curves', reg);
 G.link(g, 'bark', 'geometry', 'out', 'bark', reg);
 G.link(g, 'leaves', 'geometry', 'out', 'leaves', reg);
 G.link(g, 'cover', 'geometry', 'out', 'snow', reg);
 G.group(g, name, g.nodes.map(n => n.id), id, reg);
 G.expose(g, 'snow', 'amount', 'Snow load', id, reg);
 for (const [n, p, l] of [['trunk', 'height', 'Height'], ['limbs', 'lengthRel', 'Limb length'], ['limbs', 'count', 'Limbs per ring'], ['leaves', 'size', 'Leaf size'], ['silhouette', 'crownBase', 'Crown base']]) G.expose(g, n, p, l, id, reg);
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


/*
 * Species = the two shared builders above (pine = conifer: whorls + needle cards, oak = broadleaf: limbs + boughs + twigs + leaf sprays) with a table of per-species numbers.
 * The numbers are the habits of gen/trees.js HAB / TWIG (cb crown base, ang / g / gt / gn / len per level, rt twig radius, ls * spray scale = leaf size, hd slenderness, ws buttress, fork leaders), read once into this table.
 * Medium heights are REAL (gen/trees.js); the fitted per-size numbers (height, limb length, density) come from fitSpecies.mjs into src/graph/lib/treeFit.json.
 */
const TWIGS = { oak: 3.6, ash: 3.9, aspen: 3.15, birch: 2.16, alder: 3, beech: 2.55, hornbeam: 3 };
const HB = {
 ash: { name: 'Ash', H: 14, cb: 0.4, top: 0.85, opp: 1, len: [1, 0.5, 0.5, 0.38, 0.3], ang: [0, 50, 52, 45, 40], g: [0, -0.05, -0.025, 0.02, 0.05], gt: [0, 0.1, 0.06, 0.05, 0], gn: [0.03, 0.08, 0.12, 0.15, 0.15], rt: 0.0036, ls: 0.2, hd: 33, ws: 0.4, leaders: 0, prof: [[0, 0.55], [0.4, 1], [0.75, 0.7], [1, 0.2]] },
 aspen: { name: 'Aspen', H: 12, cb: 0.35, top: 0.7, len: [1, 0.33, 0.45, 0.38, 0.28], ang: [0, 50, 45, 40, 35], g: [0, 0.02, 0.03, 0.03, 0.03], gt: [0, 0.02, 0.02, 0.02, 0], gn: [0.02, 0.06, 0.09, 0.12, 0.12], rt: 0.0036, ls: 0.07, hd: 36, ws: 0.2, leaders: 0, prof: [[0, 1], [0.5, 1], [1, 0.5]] },
 birch: { name: 'Birch', H: 14, cb: 0.15, len: [1, 0.42, 0.5, 0.45, 0.35], ang: [0, 42, 48, 40, 30], g: [0, 0.05, -0.05, -0.25, -0.3], gt: [0, 0.02, -0.06, -0.08, 0], gn: [0.025, 0.09, 0.12, 0.12, 0.12], rt: 0.0018, ls: 0.06, hd: 46, ws: 0.1, leaders: 0, prof: [[0, 0.45], [0.4, 0.85], [0.75, 0.6], [1, 0.15]] },
 alder: { name: 'Alder', H: 12, cb: 0.1, top: 0.85, len: [1, 0.3, 0.5, 0.4, 0.3], ang: [0, 58, 50, 45, 40], g: [0, -0.01, 0.015, 0.03, 0.04], gt: [0, 0.05, 0.03, 0.02, 0], gn: [0.025, 0.1, 0.14, 0.16, 0.16], rt: 0.0035, ls: 0.09, hd: 36, ws: 0.3, leaders: 0, prof: [[0, 1], [0.35, 0.9], [0.7, 0.65], [1, 0.35]] },
 beech: { name: 'Beech', H: 16, cb: 0.2, len: [1, 0.55, 0.48, 0.4, 0.32], ang: [0, 42, 48, 50, 45], g: [0, 0.03, 0.02, 0.02, 0.03], gt: [0, 0.02, 0.02, 0.02, 0.02], gn: [0.03, 0.08, 0.12, 0.2, 0.26], rt: 0.0026, ls: 0.08, hd: 35, ws: 0.5, leaders: 2, prof: [[0, 0.5], [0.35, 1], [0.7, 0.95], [1, 0.4]] },
 hornbeam: { name: 'Hornbeam', H: 11, cb: 0, len: [1, 0.62, 0.52, 0.42, 0.32], ang: [0, 50, 52, 48, 45], g: [0, 0.025, 0.02, 0.02, 0.03], gt: [0, 0.02, 0.02, 0.02, 0.02], gn: [0.05, 0.14, 0.18, 0.22, 0.25], rt: 0.0028, ls: 0.08, hd: 30, ws: 0.8, leaders: 3, prof: [[0, 1], [0.5, 1], [1, 0.5]] }
};
const r3 = x => Math.round(x * 1000) / 1000;
/* the broadleaf params (oak() overrides) of one HB row at height H; fit numbers (limb length, spacing) start from the oak ones */
function broadP(k, H) {
 const h = HB[k];
 const lvl = (L, o = {}) => ({ angle: h.ang[L], angleTop: Math.round(h.ang[L] * (L === 1 ? 0.7 : 0.9)), wander: r3(h.gn[L] * (L === 1 ? 1.25 : 1)), gravity: h.g[L], gravityTop: r3(Math.max(-0.4, Math.min(0.4, h.g[L] + h.gt[L] * (L === 1 ? 1.5 : 1)))), ...o });
 const op = h.opp ? 'opposite' : null;
 return {
  height: H,
  trunk: { wander: r3(h.gn[0] * 0.8), lean: h.leaders ? 0.04 : 0.1, leaders: h.leaders, forkHeight: 0.4, forkAngle: 30 },
  silhouette: { crownBase: h.cb, crownTop: h.top ?? 0.7, profile: { pts: h.prof } },
  limbs: lvl(1, { ...(op && { mode: op }), childRatio: 0 }),
  boughs: lvl(2, { childRatio: h.len[2], ...(op && { mode: op }) }),
  twigs: lvl(3, { childRatio: h.len[3] }),
  radius: { slenderness: h.hd, tip: h.rt, flare: r3(0.1 + 0.25 * h.ws) },
  leaves: { size: r3(h.ls * TWIGS[k] * 1.07) }
 };
}
/* hand-tuned leaf cards (size, cards per metre along, cap) and the twig snow rate of the broadleaf Medium templates */
/* legacy growBroad extras: second root-collar stem chance (bs: alder .18, hornbeam .3, birch often 2), denser birch crown */
const XTRA = { alder: { trunk: { stems: 0.18 } }, hornbeam: { trunk: { stems: 0.3 } } };
const LEAF = { oak: [0.482, 8], ash: [0.384, 17], aspen: [0.321, 20], beech: [0.554, 25], birch: [0.53, 35], alder: [0.284, 14], hornbeam: [0.438, 13] };
const leafP = k => ({ leaves: { size: LEAF[k][0], along: LEAF[k][1], max: 16000 }, cover: { twigRate: 0.6 } });
const deep = (a, b) => {
 const o = { ...a };
 for (const [k, v] of Object.entries(b || {})) o[k] = v && typeof v === 'object' && !Array.isArray(v) && a?.[k] && typeof a[k] === 'object' ? deep(a[k], v) : v;
 return o;
};
const OAKM = () => JSON.parse(readFileSync(join(rootDir, 'tools/graph/treePresets.json'), 'utf8'))['oak-medium'].params;
const PINEM = () => JSON.parse(readFileSync(join(rootDir, 'tools/graph/treePresets.json'), 'utf8'))['pine-medium'].params;
/* growConifer foliage: hanging branchlets with small sprays (at 16 m: 9.5 branchlets per m of limb, sprays .3 x .25 m) */
const HANG = { reach: 0.34, hang: 1, density: 9.5, length: 0.3, width: 0.25 };
/* params of the Medium template of a species (before the fit) */
export const SPECIES = {
 /* legacy growConifer: a self-pruned crown base that differs tree to tree (.12 .. .52 H), limb length a cone over the whole tree height (shorter lowest whorls), lost and aborted whorls, missing limbs, tiers of uneven length, a thick butt flare */
 pine: { name: 'Pine', build: pine, P: () => deep(PINEM(), { silhouette: { crownBase: 0.3, crownBaseTo: 0.5, crownLow: 0.6, reachAbs: true, baseTaper: 0.1, profile: { pts: [[0, 1.2], [0.25, 0.95], [0.5, 0.64], [0.75, 0.34], [1, 0.06]] } }, whorls: { spacing: 0.5, count: 5, shoots: 3, gravity: -0.12, gravityTop: -0.03, droopVar: 1, tipUp: 0.17, variation: 0.45, skipRing: 0.09, sparseRing: 0.12, dropLimb: 0.1, tiers: 0.17, tierFreq: 2.7 }, radius: { flare: 1.25 }, needles: { ...HANG, tuft: 1 } }), H: 16 },
 spruce: { name: 'Spruce', build: pine, H: 16, P: () => deep(PINEM(), { silhouette: { crownBase: 0.05, profile: { pts: CONIFER_REACH.map(([x, y]) => [x, r3(y * 0.82)]) } }, whorls: { count: 5, spacing: 0.45, start: 0.05, angle: 105, angleTop: 62, gravity: -0.16, tipUp: 0.18 }, needles: { ...HANG } }) },
 fir: { name: 'Fir', build: pine, H: 16, P: () => deep(PINEM(), { silhouette: { crownBase: 0.08, profile: { pts: [[0, 0.7], [0.3, 0.62], [0.6, 0.42], [1, 0.05]] } }, whorls: { spacing: 0.8, angle: 90, angleTop: 80, flat: 0.5, gravity: -0.03, tipUp: 0.08 }, needles: { angle: 62, length: 0.62 } }) },
 oak: { name: 'Oak', build: oak, H: 12, P: () => deep(OAKM(), { ...leafP('oak'), radius: { slenderness: 20, flare: 1 }, silhouette: { crownBase: 0.15, crownTop: 0.7, profile: { pts: [[0, 1], [0.5, 1], [1, 0.6]] } } }) },
 ...Object.fromEntries(Object.entries(HB).map(([k, h]) => [k, { name: h.name, build: oak, H: h.H, P: () => deep(deep(deep(OAKM(), broadP(k, h.H)), leafP(k)), XTRA[k] || {}) }])),
 bush: { name: 'Bush', build: oak, H: 2.2, P: () => deep(OAKM(), { height: 2.2, trunk: { leaders: 4, forkHeight: 0.12, forkAngle: 38, lean: 0.02, segment: 0.2 }, silhouette: { crownBase: 0.02, crownTop: 0.95, profile: { pts: [[0, 0.9], [0.5, 1], [1, 0.45]] } }, limbs: { mode: 'random', count: 4, spacing: 0.2, lengthRel: 0.9, segment: 0.2, angle: 60 }, boughs: { spacing: 0.15, segment: 0.12 }, twigs: { spacing: 0.15, segment: 0.1 }, radius: { slenderness: 14, tip: 0.004 }, bark: { sidesTrunk: 12, sidesThick: 6, sidesMid: 4, sidesThin: 3 }, leaves: { size: 0.3 } }) },
 trellis: { name: 'Trellis', build: oak, H: 2.5, P: () => deep(OAKM(), { height: 2.5, trunk: { leaders: 0, segment: 0.2, wander: 0.01, lean: 0 }, silhouette: { crownBase: 0.08, crownTop: 1, profile: { pts: [[0, 0.7], [0.5, 0.8], [1, 0.6]] } }, limbs: { mode: 'opposite', angle: 88, angleTop: 80, lengthRel: 0.5, flat: 1, spacing: 0.35, segment: 0.2, wander: 0.05 }, boughs: { spacing: 0.25, segment: 0.12 }, twigs: { spacing: 0.25, segment: 0.1 }, radius: { slenderness: 14, tip: 0.004 }, bark: { sidesTrunk: 10, sidesThick: 6, sidesMid: 4, sidesThin: 3 }, leaves: { size: 0.25 } }) }
};
export const speciesGraph = (k, P) => SPECIES[k].build(deep(SPECIES[k].P(), P || {}), SPECIES[k].name, k);

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
 const dir = join(rootDir, 'src/graph/groups');
 mkdirSync(dir, { recursive: true });
 const files = { ...Object.fromEntries(Object.keys(SPECIES).map(k => [k + '.json', speciesGraph(k)])), 'whorls.json': whorls(), 'needle-tufts.json': needleTufts(), 'branch-profile.json': branchProfileDemo() };
 /* a species file keeps its hand-written "species" block (lib/species.js) */
 const old = f => (existsSync(join(dir, f)) ? JSON.parse(readFileSync(join(dir, f), 'utf8')).species : undefined);
 /* params that sit at their node default are left out of the file (an absent key is the default), so a new knob does not touch the species that do not use it */
const OMIT = ['hang', 'curtain', 'droopVar', 'shoots', 'crownLow', 'reach', 'tuft', 'treeVar', 'leaderBend', 'step', 'twigRate', 'crownBaseTo', 'reachAbs', 'baseTaper', 'skipRing', 'sparseRing', 'dropLimb', 'tiers', 'tierFreq', 'sectors', 'stems'];
const slim = j => {
 for (const n of j.nodes || []) for (const k of OMIT) if (n.params && n.params[k] === reg.get(n.type)?.params?.[k]?.default) delete n.params[k];
 return j;
};
for (const [f, g] of Object.entries(files)) writeFileSync(join(dir, f), JSON.stringify(slim({ species: old(f), ...G.saveGraph(g) }), null, 1) + '\n');
 console.log('wrote ' + Object.keys(files).join(', '));
}
