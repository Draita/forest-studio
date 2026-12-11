/*
 * treeGroups.js - the Pine / Oak groups (src/graph/groups/pine.json, oak.json) as the live scene's tree source. Pure (no three.js): migrate.js, the checks and main.js share it.
 *
 *   groupOf(preset) -> 'pine' | 'oak' | null    conifer species -> Pine, broadleaf species -> Oak, anything else keeps legacy.tree
 *   groupParts(kind, p) -> { nodes, links, exposed, name }   the group's nodes (template params + the layer's overrides p.gp[nodeId]), links and exposed sliders, local ids
 *   growGroup(p, seed, hh) -> treeOutput geometry | null     one tree of the layer: evaluates the group with the layer's twig / branch density, seed and height
 *   editTree(p, local, key, value)   a panel edit of the layer node (local = null) or of one of its group nodes: writes p (p.gp[local][key], p.grp = true)
 *
 * p.grp (bool) switches the layer from the legacy treeGeo to the group; editing any group node turns it on. p.gp = { nodeId: { param: value } } keeps the edits, so saves and undo carry them.
 * twigs / branches scale needles.density | leaves.along and whorls | limbs count at grow time (their template numbers stay what the panel shows).
 */
import { createGraph, add, link } from '../core/graph.js';
import { Evaluator } from '../core/eval.js';
import { registry } from '../core/registry.js';
import pine from '../groups/pine.json' with { type: 'json' };
import oak from '../groups/oak.json' with { type: 'json' };

const TPL = { pine, oak };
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
 ['leaves', 'Leaves'],
 ['grp', 'Use graph tree']
];
const CONIFER = /^Pine/;
const BROAD = /^(Ash|Aspen|Birch|Oak|Alder|Beech|Hornbeam)/;
export const groupOf = preset => (CONIFER.test(preset || '') ? 'pine' : BROAD.test(preset || '') ? 'oak' : null);
const clone = o => JSON.parse(JSON.stringify(o));

export function groupParts(kind, p = {}) {
 const t = TPL[kind];
 const nodes = clone(t.nodes).map(n => ({ ...n, params: { ...n.params, ...(p.gp?.[n.id] || {}) } }));
 const gr = Object.values(t.groups)[0];
 return { nodes, links: clone(t.links), exposed: clone(gr.exposed), name: gr.name };
}

/* the group's graph for one tree of a layer: node params with the layer's density factors and the variant height applied */
function treeGraph(kind, p, seed, hh) {
 const { nodes, links } = groupParts(kind, p);
 const by = id => nodes.find(n => n.id === id).params;
 const f = (p.twigs ?? TWIG0) / TWIG0;
 const b = p.branches ?? 1;
 if (kind === 'pine') {
  by('needles').density *= f;
  by('whorls').count = Math.max(1, Math.round(by('whorls').count * b));
 } else {
  by('leaves').along *= f;
  by('limbs').count = Math.max(1, Math.round(by('limbs').count * b));
 }
 if (hh > 0) by('trunk').height = hh;
 const g = createGraph(seed | 0);
 for (const n of nodes) add(g, n.type, { id: n.id, params: n.params, pos: n.pos }, registry);
 for (const l of links) link(g, l.from[0], l.from[1], l.to[0], l.to[1], registry);
 return g;
}

const evs = new Map();
export function growGroup(p, seed, hh = 0) {
 const kind = groupOf(p.preset);
 if (!kind) return null;
 const g = treeGraph(kind, p, seed, hh);
 const ev = evs.get(kind) || evs.set(kind, new Evaluator(g, { reg: registry })).get(kind);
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
 if (!local) {
  p[key] = value;
  return;
 }
 (p.gp ??= {})[local] = { ...(p.gp[local] || {}), [key]: value };
 p.grp = true;
}

