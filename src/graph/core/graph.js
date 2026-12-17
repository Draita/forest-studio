/*
 * graph.js - graph JSON model and undoable commands (pure).
 *
 * Graph JSON: { version, seed, nodes:[{ id, type, v, params, pos:[x,y], group? }]   sorted by id
 *               links:[{ from:[nodeId,socket], to:[nodeId,socket] }]   one link per input (link id = 'toNode.toInput'), sorted by id
 *               groups:{ id:{ id, name, exposed:[{node,param,label}] } },  exposed:[{node,param,label}] }   (graph-level sliders)
 *
 * createGraph(seed = 1)
 * loadGraph(json, reg = registry) -> { graph, warnings }   migrates graph version + each node's params (def.migrate), fills defaults
 * saveGraph(g) -> plain JSON object      graphHash(g) -> hex
 * Commands - each applies the change to g AND returns the inverse command (feed it to exec() to undo; exec(inverse) returns the redo):
 *   add(g, type, { id?, params?, pos? }, reg)   inverse = { op:'remove', id }  (read the new id from it)
 *   remove(g, id)    link(g, fromNode, fromSocket, toNode, toSocket, reg)    unlink(g, toNode, toSocket)
 *   setParam(g, id, name, value)     group(g, name, nodeIds, id?)    ungroup(g, groupId)    expose(g, node, param, label|null, groupId?)
 *   exec(g, cmd, reg)   apply any command object { op, ... } or { op:'batch', cmds:[] }
 * Queries: topoOrder(g), downstream(g, id) -> Set, upstream(g, ids) -> Set, inLinks(g, id), isLinked(g, id, input)
 */
import { cloneAny, hashAny, canLink } from './types.js';
import { defaultParams } from './define.js';
import { registry } from './registry.js';
import { NODE_ALIAS } from '../lib/aliases.js';

export const GRAPH_VERSION = 1;
/* GRAPH_MIGRATIONS[v] upgrades graph JSON of version v to v+1 */
export const GRAPH_MIGRATIONS = {};

export const createGraph = (seed = 1) => ({ version: GRAPH_VERSION, seed, nodes: [], links: [], groups: {}, exposed: [] });
const json = o => JSON.parse(JSON.stringify(o));
export const saveGraph = g => json(g);
export const graphHash = g => hashAny(g);
const byId = (a, b) => a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
export const linkId = l => `${l.to[0]}.${l.to[1]}`;
const byLink = (a, b) => linkId(a) < linkId(b) ? -1 : 1;
/* index of the graph: id -> node and per-node in / out links (link order kept). Rebuilt only when g.nodes / g.links changed identity or length (every structural exec replaces or resizes them), so lookups are O(1) per tick */
const IDX = new WeakMap();
const index = g => {
 let x = IDX.get(g);
 if (x && x.nodes === g.nodes && x.links === g.links && x.nn === g.nodes.length && x.nl === g.links.length) return x;
 x = { nodes: g.nodes, links: g.links, nn: g.nodes.length, nl: g.links.length, byId: new Map(), ins: new Map(), outs: new Map(), topo: null };
 for (const n of g.nodes) x.byId.set(n.id, n);
 for (const l of g.links) {
  (x.ins.get(l.to[0]) || x.ins.set(l.to[0], []).get(l.to[0])).push(l);
  (x.outs.get(l.from[0]) || x.outs.set(l.from[0], []).get(l.from[0])).push(l);
 }
 IDX.set(g, x);
 return x;
};
export const nodeOf = (g, id) => {
 const n = index(g).byId.get(id);
 /* a node object swapped in place (same array and length) would leave the index stale: verify, then fall back to the scan */
 return n && n.id === id ? n : g.nodes.find(m => m.id === id);
};
const byExp = (a, b) => `${a.node}.${a.param}` < `${b.node}.${b.param}` ? -1 : 1;

export function normalizeNode(n, reg = registry, warnings = []) {
 n = NODE_ALIAS[n.type] && reg.has(NODE_ALIAS[n.type]) ? { ...n, type: NODE_ALIAS[n.type] } : n;
 const def = reg.get(n.type);
 const node = { id: n.id, type: n.type, v: n.v || 1, params: json(n.params || {}), pos: n.pos ? [...n.pos] : [0, 0] };
 if (n.group) node.group = n.group;
 if (!def) {
  warnings.push(`unknown node type ${n.type} (${n.id})`);
  return node;
 }
 if (node.v < def.version) {
  if (def.migrate) node.params = def.migrate(node.params, node.v) || node.params;
  else warnings.push(`${n.id}: v${node.v} -> v${def.version} without migrate()`);
  node.v = def.version;
 }
 const p = defaultParams(def);
 for (const k of Object.keys(node.params)) {
  if (k in p) p[k] = node.params[k];
  else warnings.push(`${n.id}: dropped unknown param ${k}`);
 }
 node.params = p;
 return node;
}

export function loadGraph(src, reg = registry) {
 const warnings = [];
 let j = json(src);
 let v = j.version || 1;
 while (v < GRAPH_VERSION) {
  const m = GRAPH_MIGRATIONS[v];
  if (!m) {
   warnings.push(`no graph migration from v${v}`);
   break;
  }
  j = m(j);
  v++;
 }
 if (v > GRAPH_VERSION) warnings.push(`graph v${v} is newer than this build (v${GRAPH_VERSION})`);
 const g = createGraph(j.seed ?? 1);
 for (const n of j.nodes || []) g.nodes.push(normalizeNode(n, reg, warnings));
 g.nodes.sort(byId);
 const byIdm = new Map(g.nodes.map(n => [n.id, n]));
 for (const l of j.links || []) {
  if (!byIdm.has(l.from[0]) || !byIdm.has(l.to[0])) {
   warnings.push(`dropped dangling link ${l.to[0]}.${l.to[1]}`);
   continue;
  }
  const fd = reg.get(byIdm.get(l.from[0]).type);
  const td = reg.get(byIdm.get(l.to[0]).type);
  if (fd && !fd.outs[l.from[1]] || td && !td.ins[l.to[1]]) {
   warnings.push(`dropped link to unknown socket ${l.from[0]}.${l.from[1]} -> ${l.to[0]}.${l.to[1]}`);
   continue;
  }
  /* one link per input: a later duplicate replaces the earlier one (as exec 'link' does) */
  const dup = g.links.findIndex(x => linkId(x) === `${l.to[0]}.${l.to[1]}`);
  if (dup >= 0) {
   warnings.push(`duplicate link into ${l.to[0]}.${l.to[1]}: kept the last`);
   g.links.splice(dup, 1);
  }
  g.links.push({ from: [...l.from], to: [...l.to] });
 }
 g.links.sort(byLink);
 g.groups = json(j.groups || {});
 g.exposed = json(j.exposed || []).sort(byExp);
 return { graph: g, warnings };
}

export const inLinks = (g, id) => index(g).ins.get(id) || [];
export const isLinked = (g, id, input) => inLinks(g, id).some(l => l.to[1] === input);

/* the order is Kahn's with the smallest ready id first (a binary heap: no re-sort per step); cached on the index, a copy is returned */
export function topoOrder(g) {
 const x = index(g);
 if (x.topo) return x.topo.slice();
 const ids = g.nodes.map(n => n.id).sort();
 const deg = new Map(ids.map(i => [i, 0]));
 for (const l of g.links) deg.set(l.to[0], deg.get(l.to[0]) + 1);
 const h = [];
 const push = v => {
  let i = h.push(v) - 1;
  while (i > 0) {
   const p = (i - 1) >> 1;
   if (h[p] <= v) break;
   h[i] = h[p];
   i = p;
  }
  h[i] = v;
 };
 const pop = () => {
  const top = h[0];
  const v = h.pop();
  if (h.length) {
   let i = 0;
   for (;;) {
    let c = 2 * i + 1;
    if (c >= h.length) break;
    if (c + 1 < h.length && h[c + 1] < h[c]) c++;
    if (h[c] >= v) break;
    h[i] = h[c];
    i = c;
   }
   h[i] = v;
  }
  return top;
 };
 for (const i of ids) if (!deg.get(i)) push(i);
 const order = [];
 while (h.length) {
  const i = pop();
  order.push(i);
  for (const l of x.outs.get(i) || []) {
   const t = l.to[0];
   deg.set(t, deg.get(t) - 1);
   if (!deg.get(t)) push(t);
  }
 }
 if (order.length !== ids.length) throw new Error('graph has a cycle');
 x.topo = order;
 return order.slice();
}

function reach(g, start, key, nxt) {
 const x = index(g);
 const adj = x[key];
 const s = new Set(start);
 const q = [...s];
 for (let i = 0; i < q.length; i++) for (const l of adj.get(q[i]) || []) {
  const t = l[nxt][0];
  if (!s.has(t)) (s.add(t), q.push(t));
 }
 return s;
}
export const downstream = (g, id) => reach(g, [id], 'outs', 'to');
export const upstream = (g, ids) => reach(g, ids, 'ins', 'from');

const freeId = (map, base) => {
 for (let n = 1; ; n++) if (!(`${base}${n}` in map)) return `${base}${n}`;
};

export function exec(g, c, reg = registry) {
 switch (c.op) {
  case 'batch': {
   const inv = c.cmds.map(x => exec(g, x, reg));
   return { op: 'batch', cmds: inv.reverse() };
  }
  case 'add': {
   if (nodeOf(g, c.node.id)) throw new Error(`node ${c.node.id} exists`);
   g.nodes.push(normalizeNode(c.node, reg));
   g.nodes.sort(byId);
   return { op: 'remove', id: c.node.id };
  }
  case 'remove': {
   const n = nodeOf(g, c.id);
   if (!n) throw new Error(`no node ${c.id}`);
   const links = g.links.filter(l => l.from[0] === c.id || l.to[0] === c.id);
   const exposed = g.exposed.filter(e => e.node === c.id);
   const cmds = [{ op: 'add', node: cloneAny(n) }, ...links.map(l => ({ op: 'link', link: cloneAny(l) })), ...exposed.map(e => ({ op: 'expose', ...e }))];
   const gexp = [];
   for (const gr of Object.values(g.groups)) for (const e of gr.exposed || []) if (e.node === c.id) gexp.push({ op: 'expose', ...e, group: gr.id });
   g.links = g.links.filter(l => !links.includes(l));
   g.exposed = g.exposed.filter(e => e.node !== c.id);
   for (const gr of Object.values(g.groups)) if (gr.exposed) gr.exposed = gr.exposed.filter(e => e.node !== c.id);
   g.nodes = g.nodes.filter(x => x !== n);
   return { op: 'batch', cmds: [...cmds, ...gexp] };
  }
  case 'link': {
   const { from, to } = c.link;
   const fd = nodeOf(g, from[0]) && reg.get(nodeOf(g, from[0]).type);
   const td = nodeOf(g, to[0]) && reg.get(nodeOf(g, to[0]).type);
   if (!fd || !td) throw new Error(`link: unknown node in ${from[0]}->${to[0]}`);
   const out = fd.outs[from[1]];
   const inn = td.ins[to[1]];
   if (!out) throw new Error(`link: ${from[0]} has no output ${from[1]}`);
   if (!inn || (inn.param && !inn.desc.socketable)) throw new Error(`link: ${to[0]}.${to[1]} cannot take a link`);
   if (!canLink(out.id, inn.type)) throw new Error(`link: ${out.id} -> ${inn.type}`);
   if (downstream(g, to[0]).has(from[0])) throw new Error('link: would create a cycle');
   const id = `${to[0]}.${to[1]}`;
   const old = g.links.find(l => linkId(l) === id);
   g.links = g.links.filter(l => l !== old);
   g.links.push({ from: [from[0], from[1]], to: [to[0], to[1]] });
   g.links.sort(byLink);
   return old ? { op: 'link', link: cloneAny(old) } : { op: 'unlink', id };
  }
  case 'unlink': {
   const old = g.links.find(l => linkId(l) === c.id);
   if (!old) throw new Error(`no link ${c.id}`);
   g.links = g.links.filter(l => l !== old);
   return { op: 'link', link: cloneAny(old) };
  }
  case 'setParam': {
   const n = nodeOf(g, c.id);
   if (!n) throw new Error(`no node ${c.id}`);
   const def = reg.get(n.type);
   if (def && !(c.name in def.params)) throw new Error(`${n.type} has no param ${c.name}`);
   const old = cloneAny(n.params[c.name]);
   const v = c.value;
   n.params[c.name] = typeof v === 'number' ? (Number.isFinite(v) ? v : null) : v !== null && typeof v === 'object' ? json({ v }).v : v;
   return { op: 'setParam', id: c.id, name: c.name, value: old };
  }
  case 'group': {
   const restore = {};
   for (const id of c.nodes) {
    const n = nodeOf(g, id);
    if (!n) throw new Error(`no node ${id}`);
    if (n.group) restore[id] = n.group;
    n.group = c.id;
   }
   g.groups[c.id] = { id: c.id, name: c.name, exposed: json(c.exposed || []), ...(c.parent && { parent: c.parent }), ...(c.ref && { ref: c.ref }) };
   /* a group inside a group: kids (group ids) hang on the new group again (the inverse of an ungroup) */
   for (const k of c.kids || []) if (g.groups[k]) g.groups[k].parent = c.id;
   return { op: 'ungroup', id: c.id, restore };
  }
  case 'ungroup': {
   const gr = g.groups[c.id];
   if (!gr) throw new Error(`no group ${c.id}`);
   const nodes = g.nodes.filter(n => n.group === c.id).map(n => n.id).sort();
   for (const id of nodes) {
    if (c.restore && c.restore[id]) nodeOf(g, id).group = c.restore[id];
    else delete nodeOf(g, id).group;
   }
   /* the groups inside it move up to its parent */
   const kids = Object.values(g.groups).filter(h => h.parent === c.id).map(h => h.id);
   for (const k of kids) gr.parent ? (g.groups[k].parent = gr.parent) : delete g.groups[k].parent;
   delete g.groups[c.id];
   return { op: 'group', id: c.id, name: gr.name, nodes, exposed: cloneAny(gr.exposed), restore: undefined, ...(gr.parent && { parent: gr.parent }), ...(gr.ref && { ref: gr.ref }), kids };
  }
  case 'expose': {
   const list = c.group ? (g.groups[c.group].exposed ||= []) : g.exposed;
   const i = list.findIndex(e => e.node === c.node && e.param === c.param);
   const old = i < 0 ? null : list[i].label;
   if (i >= 0) list.splice(i, 1);
   if (c.label !== null && c.label !== undefined) list.push({ node: c.node, param: c.param, label: c.label });
   list.sort(byExp);
   return { op: 'expose', node: c.node, param: c.param, label: old, group: c.group };
  }
  default:
   throw new Error(`unknown command ${c.op}`);
 }
}

export const add = (g, type, o = {}, reg = registry) => {
 const id = o.id || freeId(Object.fromEntries(g.nodes.map(n => [n.id, 1])), type.split('.').pop());
 return exec(g, { op: 'add', node: { id, type, v: reg.get(type)?.version || 1, params: o.params || {}, pos: o.pos || [0, 0] } }, reg);
};
export const remove = (g, id, reg) => exec(g, { op: 'remove', id }, reg);
export const link = (g, fromNode, fromSocket, toNode, toSocket, reg) => exec(g, { op: 'link', link: { from: [fromNode, fromSocket], to: [toNode, toSocket] } }, reg);
export const unlink = (g, toNode, toSocket, reg) => exec(g, { op: 'unlink', id: `${toNode}.${toSocket}` }, reg);
export const setParam = (g, id, name, value, reg) => exec(g, { op: 'setParam', id, name, value }, reg);
export const group = (g, name, nodeIds, id, reg) => exec(g, { op: 'group', id: id || freeId(g.groups, 'group'), name, nodes: nodeIds }, reg);
export const ungroup = (g, id, reg) => exec(g, { op: 'ungroup', id }, reg);
export const expose = (g, node, param, label, groupId, reg) => exec(g, { op: 'expose', node, param, label, group: groupId }, reg);
