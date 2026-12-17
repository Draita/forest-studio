/*
 * lib/sketchTree.js - the tree graph behind the draw tool (pure, no three.js, runs in Node too).
 *
 *   SPECIES                       the choices of the config card (family conifer | broad, bark / twig texture species, look)
 *   DEF_CFG                       { sp, size, crown, density, snow, leaves, seed }  (the card's controls)
 *   sketchTreeGraph(cfg, stroke, reg?) -> graph JSON   tree.sketchSkeleton -> tree.silhouette -> branch levels -> snowLoad -> pipeRadius -> stiffness -> bark (+ needles | leaves) -> treeOutput
 *   evalSketchTree(cfg, stroke, ev?) -> { geometry, errors, ev }   evaluates it; pass the returned ev back to reuse the node cache (a slider edit reruns only the changed nodes)
 * stroke = { pts:[[x,y,z]..], strokes:[{pts}] }: the first stroke is the trunk, the rest hang on the nearest point of it (tree/sketchSkeleton).
 * Numbers follow tools/graph/treeGroups.mjs (the Pine and Oak groups, fitted to the legacy trees in treePresets.json); the other species are habit variants of the same two.
 * Limbs drawn by hand replace the generated first level (only the trunk drawn = a whole procedural tree on it).
 */
import * as G from '../core/graph.js';
import { Evaluator } from '../core/eval.js';
import { registry } from '../core/registry.js';

const CONIFER_REACH = [[0, 0.885], [0.25, 0.68], [0.5, 0.47], [0.75, 0.26], [1, 0.04]];
/* fam: conifer | broad; tex: species name the bark and twig textures know; preset: legacy preset name kept on the layer (bark, wells, snow) */
export const SPECIES = {
 Pine: { fam: 'conifer', tex: 'Pine' },
 Spruce: { fam: 'conifer', tex: 'Pine' },
 Oak: { fam: 'broad', tex: 'Oak' },
 Beech: { fam: 'broad', tex: 'Beech' },
 Ash: { fam: 'broad', tex: 'Ash' },
 Birch: { fam: 'broad', tex: 'Birch' }
};
export const SPECIES_LIST = Object.keys(SPECIES);
export const DEF_CFG = { sp: 'Oak', size: 1, crown: 1, density: 1, snow: 0.5, leaves: false, seed: 7 };
export const CFG_LIM = { size: [0.5, 1.6, 0.05], crown: [0.5, 1.6, 0.05], density: [0.4, 2, 0.05], snow: [0, 1, 0.01], seed: [1, 999, 1] };
export const cleanCfg = c => {
 const o = { ...DEF_CFG, ...(c || {}) };
 if (!SPECIES[o.sp]) o.sp = DEF_CFG.sp;
 for (const [k, [a, b]] of Object.entries(CFG_LIM)) o[k] = Math.min(b, Math.max(a, Number.isFinite(+o[k]) && o[k] !== '' && o[k] !== null ? +o[k] : DEF_CFG[k]));
 o.leaves = !!o.leaves;
 return o;
};

/* piecewise-linear table lookup: [[x, y]..] */
const tab = (T, x) => {
 if (x <= T[0][0]) return T[0][1];
 for (let i = 1; i < T.length; i++) if (x <= T[i][0]) return T[i - 1][1] + ((T[i][1] - T[i - 1][1]) * (x - T[i - 1][0])) / (T[i][0] - T[i - 1][0]);
 return T[T.length - 1][1];
};
const R2 = x => Math.round(x * 1000) / 1000;

/* strokes with a drawn limb: whether to keep the generated first level */
export const nLimbs = stroke => (Array.isArray(stroke?.strokes) ? stroke.strokes.filter(s => s?.pts?.length >= 2).length : 0);

export function sketchTreeGraph(cfg, stroke, reg = registry) {
 const c = cleanCfg(cfg);
 const sp = SPECIES[c.sp];
 const g = G.createGraph(c.seed);
 const P = stroke?.pts || [];
 const H = Math.max(1, P.reduce((m, p) => Math.max(m, p[1]), 0));
 const drawn = nLimbs(stroke) > 0;
 const add = (id, type, params, x) => G.add(g, type, { id, params, pos: [x * 240, 0] }, reg);
 const link = (a, b, inSock = 'curves', outSock = 'curves') => G.link(g, a, outSock, b, inSock, reg);
 const chain = [];
 const step = (id, type, params, inSock) => {
  add(id, type, params, chain.length);
  if (chain.length) link(chain[chain.length - 1], id, inSock || 'curves');
  chain.push(id);
 };
 step('sketch', 'tree.sketchSkeleton', { stroke: { pts: P, strokes: stroke?.strokes || [] }, step: Math.max(0.12, Math.min(0.4, H / 45)) });
 let bark;
 let foliage;
 let radius;
 if (sp.fam === 'conifer') {
  const sp2 = c.sp === 'Spruce';
  const small = H < 10;
  step('silhouette', 'tree.silhouette', { crownBase: sp2 ? 0.05 : 0.12, crownTop: 0.97, profile: { pts: CONIFER_REACH.map(([x, y]) => [x, sp2 ? y * 0.82 : y]) } });
  if (!drawn) {
   step(
    'whorls',
    'tree.branchLevel',
    {
     level: 1, mode: 'rings', count: sp2 ? 5 : 4, spacing: R2((sp2 ? 0.45 : 0.65) / c.density), offset: 137.5, start: sp2 ? 0.05 : 0.12, end: 1,
     angle: sp2 ? 105 : 97, angleTop: sp2 ? 62 : 54, angleJitter: 8, length: 0, lengthRel: R2((small ? 0.135 : 0.165) * (sp2 ? 0.88 : 1) * c.crown), variation: 0.35, asymmetry: 0.2,
     segment: 0.28, momentum: 0.5, wander: 0.1, gravity: sp2 ? -0.16 : -0.09, gravityTop: -0.03, tipUp: sp2 ? 0.18 : 0.12, kink: 0.1, stubs: 0
    },
    'parents'
   );
  }
  radius = 'radius';
  step('radius', 'curve.pipeRadius', { mode: 'taper', tip: 0.004, slenderness: R2(33 / c.size), flare: 0.55, limbRatio: 0.2, limbPerMeter: 0.016, taperExp: 1.8 });
 } else {
  const fx = {
   Oak: { cb: 0.34, ct: 0.68, prof: [[0, 0.62], [0.35, 1], [0.7, 0.8], [1, 0.3]], ang: 64, angT: 45, lr: [[6, 0.692], [12, 0.683], [20, 0.61]], leaf: 0.5, mode: 'spiral', grav: -0.02, wan: 0.25, lean: 0.12, sl: 27 },
   Beech: { cb: 0.3, ct: 0.7, prof: [[0, 0.7], [0.4, 1], [0.75, 0.8], [1, 0.3]], ang: 48, angT: 40, lr: [[6, 0.6], [12, 0.58], [20, 0.52]], leaf: 0.38, mode: 'spiral', grav: 0.02, wan: 0.18, lean: 0.05, sl: 30 },
   Ash: { cb: 0.42, ct: 0.7, prof: [[0, 0.55], [0.4, 0.95], [0.75, 0.8], [1, 0.35]], ang: 52, angT: 42, lr: [[6, 0.5], [12, 0.46], [20, 0.4]], leaf: 0.42, mode: 'opposite', grav: 0, wan: 0.2, lean: 0.06, sl: 31 },
   Birch: { cb: 0.4, ct: 0.75, prof: [[0, 0.5], [0.4, 0.8], [0.75, 0.7], [1, 0.25]], ang: 38, angT: 30, lr: [[6, 0.4], [12, 0.38], [20, 0.34]], leaf: 0.28, mode: 'spiral', grav: -0.06, wan: 0.3, lean: 0.1, sl: 40 }
  }[c.sp];
  const sp3 = tab([[6, 0.12], [12, 0.308], [20, 0.801]], H) / c.density;
  const lr = tab(fx.lr, H) * c.crown;
  step('silhouette', 'tree.silhouette', { crownBase: fx.cb, crownTop: fx.ct, profile: { pts: fx.prof } });
  if (!drawn) {
   step('limbs', 'tree.branchLevel', { level: 1, mode: fx.mode, count: 1, spacing: R2(0.65 / c.density), offset: 137.5, start: 0, end: 1, angle: fx.ang, angleTop: fx.angT, angleJitter: 14, length: 0, lengthRel: R2(lr), variation: 0.3, asymmetry: 0.2, segment: 0.45, momentum: 0.7, wander: fx.wan, gravity: fx.grav, gravityTop: 0.03, tipUp: 0, kink: 0.15 }, 'parents');
  }
  step('boughs', 'tree.branchLevel', { level: 2, mode: 'alternate', count: 1, spacing: R2(sp3), start: 0.1, end: 0.95, angle: 55, angleTop: 50, angleJitter: 14, childRatio: 0.55, shorten: 0.5, variation: 0.3, asymmetry: 0, segment: 0.25, momentum: 0.6, wander: 0.25, gravity: -0.01, gravityTop: 0.01, tipUp: 0.05, kink: 0.15 }, 'parents');
  step('twigs', 'tree.branchLevel', { level: 3, mode: 'alternate', count: 1, spacing: R2(sp3), start: 0.1, end: 1, angle: 50, angleTop: 45, angleJitter: 14, childRatio: 0.42, shorten: 0.4, variation: 0.3, asymmetry: 0, segment: 0.2, momentum: 0.55, wander: 0.3, gravity: 0.01, gravityTop: 0.03, tipUp: 0.05, kink: 0.1 }, 'parents');
  radius = 'radius';
  step('radius', 'curve.pipeRadius', { mode: 'pipe', tip: 0.0048, slenderness: R2(fx.sl / c.size), flare: 0.35 });
  if (c.leaves) foliage = { id: 'leaves', type: 'tree.leaves', params: { level: 3, along: 6, size: fx.leaf, max: 8000 }, sock: 'leaves' };
 }
 if (c.snow > 0.02) step('snow', 'tree.snowLoad', { amount: R2(c.snow), sag: 0.12 });
 step('stiff', 'tree.stiffness', {});
 const last = chain[chain.length - 1];
 void radius;
 const bk = sp.fam === 'conifer' ? { sidesTrunk: 40, sidesThick: 8, sidesMid: 5, sidesThin: 3 } : { sidesTrunk: 48, sidesThick: 12, sidesMid: 6, sidesThin: 4, thick: 0.05, mid: 0.019 };
 add('bark', 'tree.bark', bk, chain.length + 1);
 link(last, 'bark');
 bark = 'bark';
 add('out', 'tree.treeOutput', {}, chain.length + 3);
 link(last, 'out');
 link(bark, 'out', 'bark', 'geometry');
 if (sp.fam === 'conifer') {
  add('needles', 'tree.needles', { level: 1, density: R2(Math.min(90, (600 / Math.max(H, 4)) * c.density)), start: 0.06, angle: 52, angleJitter: 20, length: 0.55, width: 0.5, sag: 0.18, rods: true, max: 12000 }, chain.length + 2);
  link(last, 'needles');
  link('needles', 'out', 'needles', 'geometry');
 } else if (foliage) {
  add(foliage.id, foliage.type, foliage.params, chain.length + 2);
  link(last, foliage.id);
  link(foliage.id, 'out', foliage.sock, 'geometry');
 }
 return G.saveGraph(g);
}

/* evaluate; reuses ev (the node cache) while the previous graph had the same shape */
export function evalSketchTree(cfg, stroke, prev, reg = registry, gp = null) {
 const json = sketchTreeGraph(cfg, stroke, reg);
 /* gp = the canvas edits of the Drawn group { nodeId: { param: value } } */
 if (gp) for (const n of json.nodes) Object.assign(n.params, gp[n.id] || {});
 const { graph } = G.loadGraph(json, reg);
 const ev = prev && prev.ev ? prev.ev : new Evaluator(graph, { reg });
 ev.g = graph;
 const r = ev.evaluate({ seed: graph.seed });
 /* keep only this run's cache entries: the per-tree cache otherwise grows towards 256 MB */
 const live = new Set(r.keys.values());
 for (const [k, e] of ev.cache) if (!live.has(k)) (ev.cache.delete(k), (ev.bytes -= e.bytes));
 const out = r.out.get('out');
 return { geometry: out ? out.geometry : null, errors: r.errors, ev, graph: json, ms: Object.values(r.ms).reduce((a, b) => a + b, 0) };
}
