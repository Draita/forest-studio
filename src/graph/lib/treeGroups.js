/*
 * treeGroups.js - the species groups (src/graph/groups/{pine,spruce,fir,oak,ash,aspen,birch,alder,beech,hornbeam,bush,trellis}.json, written by tools/graph/treeGroups.mjs) as the live scene's tree source.
 * Pure (no three.js): migrate.js, the checks and main.js share it. Every 'trees' layer grows from its species group; see src/graph/groups/TREES.md.
 *
 *   kindOf(p) -> species key of a layer (p.species or the preset's)
 *   groupOf(preset) -> species key ('pine', 'oak', 'bush' ...) | null    'Ash Large' -> 'ash', 'Bush 2' -> 'bush', 'Trellis' -> 'trellis'
 *   groupParts(kind, p) -> { nodes, links, exposed, name }   the group's nodes (template + the size fit + the layer's overrides p.gp[nodeId] + swapped parts p.parts), links and exposed sliders, local ids
 *   growGroup(p, seed, hh) -> treeOutput geometry | null     one tree of the layer: evaluates the group with the layer's twig / branch density, seed and height
 *   editTree(p, local, key, value)   a panel edit of the layer node (local = null) or of one of its group nodes: writes p (p.gp[local][key])
 *   swapPart(p, slot, species)       use another species' crown | foliage | bark on this layer (species null = the layer's own)
 *   foliageOf(p) -> 'needle' | 'leaf'   which card texture the layer's foliage wants (follows a swapped foliage part)
 *
 * p.gp = { nodeId: { param: value } } keeps the edits, p.parts = { crown, foliage, bark } the swapped parts, so saves and undo carry them.
 * The size fit (lib/treeFit.json, tools/graph/fitSpecies.mjs) is the per-preset Small / Large / Bush n numbers on top of the Medium template: height, limb length, density.
 * twigs / branches scale needles.density | leaves.along and the level-1 branch count at grow time (their template numbers stay what the panel shows).
 */
import { createGraph, add, link } from '../core/graph.js';
import { Evaluator } from '../core/eval.js';
import { registry } from '../core/registry.js';
import { REAL } from './legacy.js';
import { sstep } from '../../lib/util.js';
import FIT from './treeFit.json' with { type: 'json' };
import pine from '../groups/pine.json' with { type: 'json' };
import spruce from '../groups/spruce.json' with { type: 'json' };
import fir from '../groups/fir.json' with { type: 'json' };
import oak from '../groups/oak.json' with { type: 'json' };
import ash from '../groups/ash.json' with { type: 'json' };
import aspen from '../groups/aspen.json' with { type: 'json' };
import birch from '../groups/birch.json' with { type: 'json' };
import alder from '../groups/alder.json' with { type: 'json' };
import beech from '../groups/beech.json' with { type: 'json' };
import hornbeam from '../groups/hornbeam.json' with { type: 'json' };
import bush from '../groups/bush.json' with { type: 'json' };
import trellis from '../groups/trellis.json' with { type: 'json' };

const TPL = { pine, spruce, fir, oak, ash, aspen, birch, alder, beech, hornbeam, bush, trellis };
export const SPECIES_LIST = Object.keys(TPL);
const TWIG0 = 1;
export const LAYER_EXPOSED = [
 ['scale', 'Size'],
 ['vary', 'Size variation'],
 ['lean', 'Lean'],
 ['twigs', 'Twig density'],
 ['branches', 'Branch density'],
 ['snow', 'Snow'],
 ['bark', 'Bark colour'],
 ['leaf', 'Leaf colour'],
 ['leaves', 'Leaves']
];
/* the slots a part swap replaces: node types of the crown (silhouette + branch levels), the foliage and the bark */
const SLOT = {
 crown: new Set(['tree.silhouette', 'tree.branchLevel', 'tree.branchProfile']),
 foliage: new Set(['tree.needles', 'tree.leaves']),
 bark: new Set(['tree.bark'])
};
export const SLOTS = Object.keys(SLOT);
const clone = o => JSON.parse(JSON.stringify(o));
export const groupOf = preset => {
 const k = String(preset || '').split(' ')[0].toLowerCase();
 return TPL[k] ? k : null;
};
/* the species of a layer: p.species (a group name) wins over the preset's, so a Pine Large can grow as a Spruce */
export const kindOf = p => (p.species && TPL[p.species] ? p.species : groupOf(p.preset));
const sizeOf = preset => {
 const m = /(Small|Medium|Large)$/.exec(preset || '') || /(\d)$/.exec(preset || '');
 return (m ? m[1] : 'Medium').toLowerCase();
};
const CONIFERS = new Set(['pine', 'spruce', 'fir']);
export const heightOf = preset => REAL[preset] ?? REAL['Pine ' + (/(Small|Medium|Large)$/.exec(preset || '')?.[1] || 'Medium')] ?? 12;

/* a species template with the size fit applied: { nodes, links, exposed, name } */
function template(kind, preset) {
 const t = TPL[kind];
 const gr = Object.values(t.groups)[0];
 const fit = FIT[`${kind}-${sizeOf(preset)}`] || {};
 const nodes = clone(t.nodes).map(n => ({ ...n, params: { ...n.params, ...(n.type === 'tree.needles' || (n.type === 'tree.branchLevel' && n.params.level === 1) ? { treeVar: 1 } : {}), ...(n.id === 'trunk' && fit.height != null ? { height: fit.height } : {}), ...(fit[n.id] || {}) } }));
 /* kH: how tall the group's trunk grows per metre of the preset's legacy height (the legacy trees top out above their nominal height) */
 const kH = nodes.find(n => n.id === 'trunk').params.height / heightOf(preset);
 return { nodes, links: clone(t.links), exposed: clone(gr.exposed), name: gr.name, kH };
}

/* the species' crown / foliage / bark replaced by another species' (same node types, same ids for trunk / radius / stiff / out, so the donor's links fit) */
function swapParts(base, parts, preset) {
 let { nodes, links, exposed } = base;
 for (const slot of SLOTS) {
  const from = parts?.[slot];
  if (!from || !TPL[from]) continue;
  const d = template(from, preset);
  const is = n => SLOT[slot].has(n.type);
  const drop = new Set(nodes.filter(is).map(n => n.id));
  const take = new Set(d.nodes.filter(is).map(n => n.id));
  if (!take.size) continue;
  nodes = [...nodes.filter(n => !drop.has(n.id)), ...d.nodes.filter(is)];
  links = [...links.filter(l => !drop.has(l.from[0]) && !drop.has(l.to[0])), ...d.links.filter(l => take.has(l.from[0]) || take.has(l.to[0]))];
  exposed = [...exposed.filter(e => !drop.has(e.node)), ...d.exposed.filter(e => take.has(e.node))];
 }
 /* foliage sits on the deepest branch level of whatever crown it ended up on */
 const deep = Math.max(1, ...nodes.filter(n => n.type === 'tree.branchLevel').map(n => n.params.level));
 if (parts && Object.keys(parts).length) for (const n of nodes) if (SLOT.foliage.has(n.type)) n.params.level = deep;
 return { ...base, nodes, links, exposed: exposed.filter(e => nodes.some(n => n.id === e.node)) };
}

/* the part (sub group) a node belongs to: crown | foliage | bark | null (trunk, radius, snow load, stiffness, output stay in the species group itself) */
export const slotOf = n => SLOTS.find(s => SLOT[s].has(n.type)) || null;

/* nodes carry .slot; refs = the species each part comes from (the layer's own unless swapped) */
export function groupParts(kind, p = {}) {
 const b = swapParts(template(kind, p.preset), p.parts, p.preset);
 const nodes = b.nodes.map(n => ({ ...n, slot: slotOf(n), params: { ...n.params, ...(p.gp?.[n.id] || {}) } }));
 return { ...b, nodes, refs: Object.fromEntries(SLOTS.map(sl => [sl, p.parts?.[sl] && TPL[p.parts[sl]] ? p.parts[sl] : kind])) };
}

export const foliageOf = p => {
 const f = p.parts?.foliage && TPL[p.parts.foliage] ? p.parts.foliage : kindOf(p);
 return CONIFERS.has(f) ? 'needle' : 'leaf';
};

const SPRAY = { oak: 0.14, ash: 0.47, aspen: 0.12, birch: 0.62, beech: 0.66, alder: 0.21, hornbeam: 0.3 };

/* card area the group still lacks (>1) or has too much of (<1) against legacy treeGeo at rel = hh / h0 = .35, .6, 1.6 (tools/graph scratch twig-card area, 6 seeds); log-rel interpolation, 1 at the preset height */
const CARD_AREA = { oak: [1, 0.5, 1.79], ash: [1.79, 1, 1.53], aspen: [0.56, 1, 1.76], birch: [2.25, 1.33, 1], beech: [1, 0.8, 1], alder: [0.24, 1, 1.74], hornbeam: [1.29, 1, 1.89] };
const cardArea = (kind, rel) => {
 const m = CARD_AREA[kind];
 if (!m || rel === 1) return 1;
 const x = Math.log(rel), a = [Math.log(0.35), Math.log(0.6), 0, Math.log(1.6)], y = [m[0], m[1], 1, m[2]];
 if (x <= a[0]) return y[0];
 if (x >= a[3]) return y[3];
 let i = 0;
 while (x > a[i + 1]) i++;
 return y[i] + ((y[i + 1] - y[i]) * (x - a[i])) / (a[i + 1] - a[i]);
};

/* gen/trees.js growConifer's spray scale: bigger trees get bigger sprays, not more of them */
const sprayF = H => (H < 7 ? Math.max(0.3, H / 7) : Math.max(1, H / 16) ** 0.7);

/* the group's graph for one tree of a layer: node params with the layer's density factors and the variant height applied */
function treeGraph(kind, p, seed, hh) {
 const { nodes, links, kH } = groupParts(kind, p);
 const f = (p.twigs ?? TWIG0) / TWIG0;
 const b = p.branches ?? 1;
 /* bigger-than-preset trees: bigger sprays, same card count (density follows the spray scale back down) */
 const h0 = heightOf(p.preset);
 const sz = hh > 0 ? sprayF(hh) / sprayF(h0) : 1;
 const con0 = nodes.some(n => n.type === 'tree.needles');
 /* a conifer grown past its preset: fewer needle cards up to ~30 m (legacy Forest Path pines read lighter, less packed) */
 const cnt = hh > h0 ? (h0 / hh) ** (con0 ? 0.5 + 0.25 * sstep(35, 20, hh) : 0.5) : hh > 0 && hh < 6 ? (h0 / hh) ** (con0 ? 0.1 : 0.25) : 1;
 /* legacy conifers 3-10 m carry fewer needle cards than the group's (Pine Large 0.3 / Medium 0.35 spread check) */
 const cnt2 = con0 && hh > 3 && hh < 10 ? 1 - 0.15 * Math.min(1, (hh - 3) / 3) : 1;
 /* smaller than the preset: tighter whorls (legacy spacing goes with (H / 16) ^ .3), a juvenile conifer's wider crown, a broadleaf's wider spread, the snow tufts keep their number (legacy tufts are not scaled with the tree) */
 const rel = hh > 0 ? hh / h0 : 1;
 const jv = hh > 0 ? sstep(4, 1.5, hh) : 0;
 const con = nodes.some(n => n.type === 'tree.needles');
 const wide2 = (con ? 1 + 1.4 * jv : rel < 1 ? rel ** -0.25 : rel ** -0.2);
 for (const n of nodes) {
  /* a broadleaf grown past its preset height: sub branches thin out with the size (legacy counts hardly follow the height), so does the snow on them */
  /* a broadleaf smaller than its preset: finer sub branches (legacy keeps its twig crown dense at any size) */
  if (!con && rel < 1 && n.type === 'tree.branchLevel' && n.params.level >= 2) n.params.spacing *= Math.max(0.55, rel ** 0.5);
  if (!con && rel > 1) {
   if (n.type === 'tree.branchLevel' && n.params.level >= 2) n.params.spacing *= rel ** 1.3;
   if (n.type === 'tree.snowCover') n.params.rate /= rel;
  }
  if (n.type === 'tree.needles') (n.params.density *= (Math.sqrt(f) * cnt * cnt2) / sz), (n.params.length *= sz), (n.params.width *= sz);
  else if (n.type === 'tree.leaves') {
   n.params.along *= f;
   /* legacy shoot sprays grow with the tree (count and size at the preset height: the templates and treeFit, tools/graph twig fit vs gen/trees.js treeGeo) */
   if (hh > 0 && SPRAY[kind]) n.params.size *= (hh / h0) ** SPRAY[kind] * Math.sqrt(cardArea(kind, hh / h0));
   /* a tree grown below its preset keeps fewer tips than the legacy one: more sprays per tip (twig fit, x1.9 at 0.6 h0) */
   if (hh > 0 && hh < h0 && SPRAY[kind] && kind !== 'oak' && kind !== 'hornbeam') n.params.along = Math.min(40, Math.round(n.params.along * Math.min(2, (h0 / hh) ** 1.2)));
  }
  else if (n.type === 'tree.branchLevel' && n.params.level === 1) (n.params.count = Math.max(1, Math.round(n.params.count * b))), (n.params.lengthRel *= wide2), (n.params.mode === 'rings' && rel < 1 && (n.params.spacing *= rel ** 0.3));
  else if (n.id === 'trunk' && hh > 0) {
   n.params.height = hh * kH * (con || kind === 'bush' || kind === 'trellis' ? 1 : 1 + (kind === 'oak' ? 0.22 : 0.1) * sstep(9, 3, hh));
   /* legacy growBroad oak: 60 % of trees over 5 m split into 3-4 co-dominant leaders at .4-.52 of the height, the wide sprawling crown */
   if (kind === 'oak' && !n.params.leaders && !p.gp?.trunk?.leaders && hh > 8) {
    const u = (Math.imul(seed | 0, 0x9e3779b1) >>> 0) / 4294967296, v = (Math.imul((seed | 0) ^ 0x5bd1e995, 0x85ebca6b) >>> 0) / 4294967296;
    if (u < 0.6) (n.params.leaders = v < 0.5 ? 3 : 4), (n.params.forkHeight = 0.4 + 0.12 * v), (n.params.forkAngle = 44), (n.params.leaderBend = 0.04 + 0.12 * sstep(12, 18, hh));
   }
  }
  /* the layer's snow: tufts on the limbs and the foot bank (tree.snowCover), a panel edit of the node wins */
  else if (n.type === 'tree.snowCover') (n.params.twigRate *= 1 + ((kind === 'oak' ? 0.3 : 9) - 1) * (hh > 0 ? sstep(9, 3, hh) : 0)), (n.params.amount = p.gp?.[n.id]?.amount ?? p.snow ?? 0.5), (n.params.step = rel < 1 ? Math.max(0.012, n.params.step * rel ** 1.5) : n.params.step), (n.params.rate = (con ? 0.95 : 1) * (hh > 0 ? n.params.rate * (1 + (con ? 8 : (kind === 'oak' ? 1.5 : 0)) * sstep(con ? 6 : 9, 3, hh)) : n.params.rate));
 }
 /* a forked oak's upper limbs reach out level like the lower ones (legacy ang 64 on every limb), not up into a vase */
 if (kind === 'oak' && nodes.some(n => n.id === 'trunk' && n.params.forkAngle === 44)) for (const n of nodes) if (n.type === 'tree.branchLevel' && n.params.level === 1 && !p.gp?.[n.id]?.angleTop) n.params.angleTop = (n.params.angle + n.params.angleTop) / 2;
 const g = createGraph(seed | 0);
 for (const n of nodes) add(g, n.type, { id: n.id, params: n.params, pos: n.pos }, registry);
 for (const l of links) link(g, l.from[0], l.from[1], l.to[0], l.to[1], registry);
 return g;
}

const evs = new Map();
export function growGroup(p, seed, hh = 0) {
 const kind = kindOf(p);
 if (!kind) return null;
 const g = treeGraph(kind, p, seed, hh);
 /* one evaluator per species and swap set: its node cache only fits graphs of the same shape */
 const key = kind + JSON.stringify(p.parts || '');
 const ev = evs.get(key) || evs.set(key, new Evaluator(g, { reg: registry })).get(key);
 ev.g = g;
 const r = ev.evaluate({ seed: g.seed });
 const out = r.out.get('out');
 /* keep the cache to this run's entries only (a forest of shapes would otherwise fill it) */
 const live = new Set(r.keys.values());
 for (const [k, e] of ev.cache) if (!live.has(k)) (ev.cache.delete(k), (ev.bytes -= e.bytes));
 if (Object.keys(r.errors).length) console.warn('tree group', r.errors);
 return out ? out.geometry : null;
}

export function editTree(p, local, key, value) {
 /* '@part': a part card of the canvas was set to another species (key = slot) */
 if (local === '@part') return swapPart(p, key, value);
 if (!local) {
  p[key] = value;
  return;
 }
 (p.gp ??= {})[local] = { ...(p.gp[local] || {}), [key]: value };
}

/* species = null puts the layer's own part back */
export function swapPart(p, slot, species) {
 const o = { ...(p.parts || {}) };
 if (species && TPL[species] && species !== kindOf(p)) o[slot] = species;
 else delete o[slot];
 if (Object.keys(o).length) p.parts = o;
 else delete p.parts;
}
