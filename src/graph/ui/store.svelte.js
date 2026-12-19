// World Graph UI state: the graph JSON being edited, undo/redo (through src/history.js once it registers with useHistory, else the graph.js inverse commands), the layer rows, selection, hidden nodes.
// gs.rev bumps on structure changes (nodes, links, groups), gs.pv on every change including params. Listeners get 'rev' | 'pv'.
import { createGraph, exec, nodeOf, add as gAdd, linkId } from '../core/graph.js';
import { registry } from '../core/registry.js';
import { createEvaluator } from '../core/eval.js';

// layer rows config: key -> { t: title, d: the node domains that belong to it, i: icon, o: order }. Domains outside every row (field, curve, math...) show in every view.
// Add a row here (and a roots entry for it in sinks/layerView.js) to get a new layer; nothing else in the UI names a layer.
export const LAYER_CONFIG = {
 terrain: { t: 'Terrain', d: ['terrain'], i: '⛰', o: 0 },
 water: { t: 'Water', d: ['water'], i: '💧', o: 1 },
 forest: { t: 'Forest', d: ['forest', 'tree', 'scatter', 'legacy'], i: '🌲', o: 2 },
 houses: { t: 'Houses', d: ['building'], i: '🏠', o: 2.5 },
 ground: { t: 'Ground', d: ['ground'], i: '🍂', o: 3 },
 foliage: { t: 'Foliage', d: ['foliage'], i: '🌿', o: 4 },
 atmosphere: { t: 'Atmosphere', d: ['atmosphere'], i: '🌫', o: 5 },
 sky: { t: 'Sky', d: ['env', 'sky'], i: '☁', o: 6 }
};
export const LAYERS = Object.entries(LAYER_CONFIG)
 .sort((a, b) => a[1].o - b[1].o)
 .map(([k, c]) => ({ k, ...c }));
export const layerOf = domain => LAYERS.find(l => l.d.includes(domain))?.k ?? null;
// st is the reactive record; the graph itself (store.g) stays a plain object so exec() and xyflow work on it directly
const freshLayers = () => Object.fromEntries(LAYERS.map(l => [l.k, { eye: true, solo: false, op: 1 }]));
export const st = $state({
 rev: 0,
 pv: 0,
 path: [] /* [{ t: 'd', id: layerKey } | { t: 'g', id: groupId }] */,
 sel: [],
 hidden: {},
 layers: freshLayers(),
 undoN: 0,
 redoN: 0,
 note: null /* null | { text, btn, on }: a banner above the canvas (wire.js api.note) */
});
/* exposedRev / layersRev: bumped when the exposed list / the layer rows can have changed, so subscribers compare numbers instead of stringifying */
export const store = { g: createGraph(1), exposedRev: 0, layersRev: 0 };
const U = [],
 R = [],
 subs = new Set();
let evc = null,
 evG = null,
 evKey = '',
 lastKey = '',
 lastT = 0,
 H = null,
 edited = false,
 ct = 0;
/* src/history.js registers { commit, undo(dir) -> bool, counts() -> [steps back, steps forward] }: the graph then has no stack of its own, every edit becomes a step of the shared history */
export const useHistory = h => (H = h);
export const isEdited = () => edited;
/* a caller that just committed the whole state (wire.js flush) cancels the pending 350 ms commit: it would stringify the same snapshot again */
export const settle = () => (clearTimeout(ct), (ct = 0));
export const clearEdited = () => (edited = false);
/* a setParam, or a batch of only those: a value tick, no structure change */
export const isTick = c => !!c && (c.op === 'setParam' || (c.op === 'batch' && c.cmds.every(isTick)));
/* cmd (when the change is one command) rides along to the subscribers: a setParam tick needs no diff of the whole graph */
const fire = (k, own = true, cmd = null) => {
 if (H && own) {
  edited = true;
  clearTimeout(ct);
  ct = setTimeout(() => ((ct = 0), H.commit()), 350);
 }
 /* a group that no longer exists (undo of its creation, ungroup) cannot stay in the breadcrumb path */
 const bad = st.path.findIndex(p => p.t === 'g' && !(p.id in store.g.groups));
 if (bad >= 0) st.path = st.path.slice(0, bad);
 if (k === 'rev') st.rev++;
 if (k === 'rev' || !isTick(cmd)) store.exposedRev++;
 st.pv++;
 [st.undoN, st.redoN] = H ? H.counts() : [U.length, R.length];
 for (const f of subs) f(k, cmd);
};
/* the group ids a group sits in, innermost first: [gid, parent, grandparent ...] (groups nest through groups[id].parent) */
export const groupChain = gid => {
 const o = [];
 for (let g = gid; g && store.g.groups[g] && !o.includes(g); g = store.g.groups[g].parent) o.push(g);
 return o;
};
/* a part group (groups[id].ref: the species a crown / foliage / bark part comes from) points at another species: the layer swaps that part (ui/wire.js) */
export function setRef(gid, ref) {
 const gr = store.g.groups[gid];
 if (!gr || gr.ref === ref) return;
 gr.ref = ref;
 fire('rev');
}
/* history restored a graph: swap it in without touching the panel path / selection and without a new history step */
export function replace(g, e = true) {
 store.g = g;
 edited = e;
 evc = null;
 lastKey = '';
 fire('rev', false, { op: 'replace' });
}
export const subscribe = f => (subs.add(f), () => subs.delete(f));
export const defOf = id => registry.get(nodeOf(store.g, id)?.type);
export function setGraph(g) {
 store.g = g;
 U.length = R.length = 0;
 lastKey = '';
 evc = null;
 const first = LAYERS.find(l => g.nodes.some(n => layerOf(registry.get(n.type)?.domain) === l.k));
 st.path = first ? [{ t: 'd', id: first.k }] : []; /* open inside the first layer that has nodes, the World root only shows the layers */
 st.sel = [];
 st.hidden = {};
 st.layers = freshLayers();
 store.layersRev++;
 fire('rev');
}
// run a command: apply it, keep its inverse for undo (a repeated key within 0.7 s, like a slider drag, stays one step)
export function run(cmd, struct = true, key = '') {
 const inv = exec(store.g, cmd);
 const now = performance.now();
 if (!H && !(key && key === lastKey && now - lastT < 700 && U.length)) U.push(inv);
 lastKey = key;
 lastT = now;
 R.length = 0;
 fire(struct ? 'rev' : 'pv', true, cmd);
 return inv;
}
/* node moves are not graph commands: { mv: [[id, [x, y]]...] } swaps positions and returns the opposite move */
const play = c => {
 if (!c.mv) return exec(store.g, c);
 return { mv: c.mv.map(([id, p]) => {
  const n = nodeOf(store.g, id),
   o = n ? [...n.pos] : p;
  if (n) n.pos = [...p];
  return [id, o];
 }) };
};
/* only an edit still waiting for its commit becomes a step first: an unconditional commit after a restore re-serializes the graph (a loaded preset's text differs from JSON.stringify), pushes a step and cuts the redo, so undo bounced between the last two states */
const viaHistory = dir => {
 if (ct) clearTimeout(ct), (ct = 0), H.commit();
 return H.undo(dir);
};
export function undo() {
 if (H) return viaHistory(-1);
 const c = U.pop();
 if (!c) return false;
 R.push(play(c));
 lastKey = '';
 fire('rev');
 return true;
}
export function redo() {
 if (H) return viaHistory(1);
 const c = R.pop();
 if (!c) return false;
 U.push(play(c));
 lastKey = '';
 fire('rev');
 return true;
}
const freeId = (base, taken) => {
 for (let n = 1; ; n++) if (!taken(`${base}${n}`)) return `${base}${n}`;
};
export function addNode(type, pos = [0, 0]) {
 const id = freeId(type.split('.').pop(), x => !!nodeOf(store.g, x));
 const inv = gAdd(store.g, type, { id, pos: [Math.round(pos[0]), Math.round(pos[1])] }, registry);
 lastKey = '';
 /* a node added inside a group joins it: the inverse (remove) still undoes it */
 const grp = [...st.path].reverse().find(p => p.t === 'g');
 if (grp) nodeOf(store.g, id).group = grp.id;
 H || U.push(inv);
 R.length = 0;
 fire('rev');
 return id;
}
export const setParam = (id, name, value) => run({ op: 'setParam', id, name, value }, false, `${id}.${name}`);
/* the same param on several nodes as ONE command (one exec, one notification): ids = node ids */
export const setParams = (ids, name, value) => run({ op: 'batch', cmds: ids.map(id => ({ op: 'setParam', id, name, value })) }, false, `*.${name}`);
export const linkNodes = (a, as, b, bs) => run({ op: 'link', link: { from: [a, as], to: [b, bs] } });
export function groupNodes(ids, name) {
 ids = ids.filter(id => nodeOf(store.g, id));
 if (!ids.length) return null;
 const id = freeId('group', x => x in store.g.groups);
 run({ op: 'group', id, name: name || `Group ${id.slice(5)}`, nodes: ids });
 return id;
}
export const ungroupId = id => id in store.g.groups && run({ op: 'ungroup', id });
export const removeAll = (nodeIds, linkIds = []) => {
 const cmds = [...linkIds.filter(l => store.g.links.some(k => linkId(k) === l)).map(id => ({ op: 'unlink', id })), ...nodeIds.map(id => ({ op: 'remove', id }))];
 if (cmds.length) run({ op: 'batch', cmds });
};
export const toggleHidden = ids => {
 for (const id of ids) st.hidden[id] = !st.hidden[id];
 fire('rev');
};
// move nodes (one undo step): moves = [[id, x, y]...]
export function moveNodes(moves) {
 const mv = [],
  inv = [];
 for (const [id, x, y] of moves) {
  const n = nodeOf(store.g, id),
   p = [Math.round(x), Math.round(y)];
  if (!n || (n.pos[0] === p[0] && n.pos[1] === p[1])) continue;
  inv.push([id, [...n.pos]]);
  mv.push([id, p]);
 }
 if (!mv.length) return;
 play({ mv });
 H || U.push({ mv: inv });
 R.length = 0;
 lastKey = '';
 fire('pv');
}
export const setPos = (id, x, y) => moveNodes([[id, x, y]]);
// a group card drags as one: its member nodes keep their offsets from each other
export function moveGroup(gid, x, y) {
 const ms = store.g.nodes.filter(n => groupChain(n.group).includes(gid));
 if (!ms.length) return;
 const cx = ms.reduce((a, n) => a + n.pos[0], 0) / ms.length,
  cy = ms.reduce((a, n) => a + n.pos[1], 0) / ms.length;
 moveNodes(ms.map(n => [n.id, n.pos[0] + x - cx, n.pos[1] + y - cy]));
}
// layer state read by the sinks: visible (eye and solo logic) and the strength
export const layerVisible = k => {
 const L = st.layers;
 return L[k].eye && (!Object.values(L).some(l => l.solo) || L[k].solo);
};
export const layerStrength = k => st.layers[k].op;
/* eye / solo / strength edits go through here so the sinks (sinks/layerView.js, a store subscriber) follow */
export function setLayer(k, patch) {
 Object.assign(st.layers[k], patch);
 store.layersRev++;
 for (const f of subs) f('layer');
}
/* a copy of the nodes (one undo step) with fresh ids: links between them are kept, links from outside nodes keep feeding the copy. Returns the new ids */
export function duplicateNodes(ids, dx = 0, dy = 0) {
 const sel = ids.map(id => nodeOf(store.g, id)).filter(Boolean);
 if (!sel.length) return [];
 const map = {},
  taken = id => !!nodeOf(store.g, id) || Object.values(map).includes(id),
  cmds = [];
 for (const n of sel) {
  map[n.id] = freeId(n.type.split('.').pop(), taken);
  cmds.push({ op: 'add', node: { ...JSON.parse(JSON.stringify(n)), id: map[n.id], pos: [Math.round(n.pos[0] + dx), Math.round(n.pos[1] + dy)] } });
 }
 for (const l of store.g.links) if (map[l.to[0]]) cmds.push({ op: 'link', link: { from: [map[l.from[0]] ?? l.from[0], l.from[1]], to: [map[l.to[0]], l.to[1]] } });
 run({ op: 'batch', cmds });
 return Object.values(map);
}
// the value of a node output (evaluates the graph once per change; for field preview)
/* runs only upstream(id) ∪ {id} (tree layers outside it never run) on a persistent evaluator: node keys encode params + inputs, so unchanged nodes are cache hits across pv bumps.
 * The evaluator is rebuilt only when store.g is swapped (the graph is edited in place, topo order is re-read each run). full = whole graph, for peekNode's budget shares:
 * an upstream-only run sees a different instance-budget remainder when a non-upstream node would have drawn before id. */
const peekRun = (id, full) => {
 if (!evc || evG !== store.g) (evc = createEvaluator(store.g, registry, {})), (evG = store.g), (evKey = '');
 const k = `${st.pv}:${full ? '*' : id}`;
 if (evKey !== k) (evc.run(full ? undefined : id), (evKey = k));
 return evc;
};
export function peek(id, sock) {
 try {
  return peekRun(id, false).get(id, sock);
 } catch {
  return null;
 }
}
/* the outputs of one node plus its share of the instance budget: { out, used, total } (null when the node did not run); runs the whole graph so shares keep full-run semantics */
export function peekNode(id) {
 try {
  peekRun(id, true);
 } catch {
  return null;
 }
 const r = evc?.result,
  out = r?.out.get(id);
 return out ? { out, used: r.budget?.shares.get(id) ?? 0, total: r.budget?.total ?? 0 } : null;
}
globalThis.fsGraph = { setParams, setLayer, duplicateNodes, setRef, groupChain, moveNodes, st, store, run, undo, redo, addNode, setParam, linkNodes, groupNodes, ungroupId, setGraph, peek, removeAll, toggleHidden };
