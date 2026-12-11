/*
 * registry.js - node discovery.
 *
 *   registry.register(def) / registry.registerAll(listOfDefsOrModules)   (Node tools use registerAll)
 *   registry.get(id) / has(id) / list() / byDomain() -> { domain: [defs] } / clear()
 * In Vite the glob below loads every src/graph/nodes/**.js (default export = defineNode result) with no manual list.
 * In plain Node import.meta.glob does not exist, so the glob is skipped; tools/graph/loadNodes.mjs walks the folder and calls registerAll.
 */
const defs = new Map();
const isDef = d => d && typeof d.id === 'string' && typeof d.run === 'function' && d.outs;

export const registry = {
 register(d) {
  if (!isDef(d)) throw new Error('registry.register: not a defineNode() result');
  if (defs.has(d.id) && defs.get(d.id) !== d) throw new Error(`duplicate node id ${d.id}`);
  defs.set(d.id, d);
  return d;
 },
 registerAll(list) {
  for (const m of list) {
   const d = m && m.default !== undefined ? m.default : m;
   if (isDef(d)) this.register(d);
  }
  return this;
 },
 get: id => defs.get(id),
 has: id => defs.has(id),
 list: () => [...defs.values()].sort((a, b) => a.id < b.id ? -1 : 1),
 byDomain() {
  const o = {};
  for (const d of this.list()) (o[d.domain] ||= []).push(d);
  return o;
 },
 clear: () => defs.clear()
};

let mods = {};
try {
 mods = import.meta.glob('../nodes/**/*.js', { eager: true });
} catch {
 /* plain Node: no glob */
}
registry.registerAll(Object.values(mods));
