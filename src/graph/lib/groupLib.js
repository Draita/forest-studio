/*
 * groupLib.js - the group library: saved groups (src/graph/groups/*.json plus the ones kept in localStorage) as pasteable building blocks.
 *
 *   listGroups() -> [{ key, name, json, src: 'file' | 'local' }]   the bundled files first (import.meta.glob), then the browser's own
 *   extractGroup(g, gid) -> json | null        a group (with the groups inside it) as standalone graph JSON { version, seed, nodes, links, groups, exposed }
 *   saveGroup(g, gid) -> name                  keep it in localStorage AND download <name>.json (copy it to src/graph/groups/ to bundle it)
 *   importGroupFile(file) -> Promise<name>     read a .json the user picked into the localStorage library
 *   removeLocal(name)
 *   instantiateCmd(g, json, { name, pos, parent }) -> { cmd, id }   one undoable batch for store.run: fresh ids, positions moved to pos, the groups rebuilt, inside group `parent`
 * Pure apart from localStorage and the download.
 */
const FILES = import.meta.glob('../groups/*.json', { eager: true, import: 'default' });
const KEY = 'fsGroupLib';
const clone = o => JSON.parse(JSON.stringify(o));
const readLocal = () => {
 try {
  return JSON.parse(localStorage.getItem(KEY) || '{}');
 } catch {
  return {};
 }
};
const writeLocal = o => {
 try {
  localStorage.setItem(KEY, JSON.stringify(o));
 } catch {
  /* private mode / quota: the download still happened */
 }
};
const isGraph = j => j && Array.isArray(j.nodes) && Array.isArray(j.links);
export const safeName = s => String(s || 'group').trim().replace(/[^\w.-]+/g, '-').replace(/^-+|-+$/g, '') || 'group';

export function listGroups() {
 const out = Object.entries(FILES)
  .filter(([, j]) => isGraph(j))
  .map(([p, json]) => ({ key: 'file:' + p, name: p.split('/').pop().replace(/\.json$/, ''), json, src: 'file' }));
 for (const [name, json] of Object.entries(readLocal())) if (isGraph(json)) out.push({ key: 'local:' + name, name, json, src: 'local' });
 return out;
}

/* the chain of parents of group id h up to the root, h first */
const chain = (groups, h) => {
 const o = [];
 for (let k = h; k && groups[k] && !o.includes(k); k = groups[k].parent) o.push(k);
 return o;
};
export function extractGroup(g, gid) {
 if (!g.groups[gid]) return null;
 const inside = id => chain(g.groups, id).includes(gid);
 const nodes = g.nodes.filter(n => n.group && inside(n.group));
 if (!nodes.length) return null;
 const ids = new Set(nodes.map(n => n.id));
 const groups = {};
 for (const k of Object.keys(g.groups)) if (inside(k)) groups[k] = clone(g.groups[k]);
 delete groups[gid].parent;
 return clone({ version: g.version, seed: g.seed, nodes, links: g.links.filter(l => ids.has(l.from[0]) && ids.has(l.to[0])), groups, exposed: [] });
}

export function saveGroup(g, gid, download = true) {
 const json = extractGroup(g, gid);
 if (!json) return null;
 const name = safeName(g.groups[gid].name);
 writeLocal({ ...readLocal(), [name]: json });
 if (download && typeof document !== 'undefined') {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([JSON.stringify(json, null, 1)], { type: 'application/json' }));
  a.download = name + '.json';
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
 }
 return name;
}
export async function importGroupFile(file) {
 const json = JSON.parse(await file.text());
 if (!isGraph(json)) throw new Error('not a graph / group JSON');
 const name = safeName(file.name.replace(/\.json$/i, ''));
 writeLocal({ ...readLocal(), [name]: json });
 return name;
}
export function removeLocal(name) {
 const o = readLocal();
 delete o[name];
 writeLocal(o);
}

/* the commands that paste a saved group into graph g */
export function instantiateCmd(g, json, { name, pos = [0, 0], parent = null } = {}) {
 let n = 1;
 const taken = new Set([...g.nodes.map(x => x.id), ...Object.keys(g.groups)]);
 const base = safeName(name || 'grp').replace(/[^\w]/g, '');
 while (taken.has(`${base}${n}`)) n++;
 const pre = `${base}${n}_`;
 const gid = k => pre + k;
 const nodes = json.nodes.map(x => clone(x));
 const cx = nodes.reduce((a, x) => a + (x.pos?.[0] ?? 0), 0) / (nodes.length || 1),
  cy = nodes.reduce((a, x) => a + (x.pos?.[1] ?? 0), 0) / (nodes.length || 1);
 const groups = clone(json.groups || {});
 const roots = Object.keys(groups).filter(k => !groups[k].parent);
 const single = roots.length === 1 && nodes.every(x => x.group && groups[x.group]);
 const top = single ? gid(roots[0]) : `${base}${n}`;
 const cmds = [];
 for (const x of nodes) {
  const group = x.group && groups[x.group] ? gid(x.group) : top;
  cmds.push({ op: 'add', node: { ...x, id: gid(x.id), group, pos: [Math.round((x.pos?.[0] ?? 0) - cx + pos[0]), Math.round((x.pos?.[1] ?? 0) - cy + pos[1])] } });
 }
 for (const l of json.links) cmds.push({ op: 'link', link: { from: [gid(l.from[0]), l.from[1]], to: [gid(l.to[0]), l.to[1]] } });
 /* outer groups first so the parents exist; a group of the file with no parent hangs on the wrapper group */
 for (const [k, gr] of Object.entries(groups)) {
  const root = single && gid(k) === top;
  const p = root ? parent : gr.parent && groups[gr.parent] ? gid(gr.parent) : top;
  cmds.push({ op: 'group', id: gid(k), name: root ? name || gr.name : gr.name, nodes: [], ...(p && { parent: p }), exposed: (gr.exposed || []).map(e => ({ ...e, node: gid(e.node) })), ...(gr.ref && { ref: gr.ref }) });
 }
 if (!single) cmds.push({ op: 'group', id: top, name: name || 'Group', nodes: [], ...(parent && { parent }) });
 return { cmd: { op: 'batch', cmds }, id: top };
}
