// Save points in IndexedDB.
// 'saves': { id, t, name, auto, thumb, sid, trees, state }, state = the scene JSON string. Autosaves roll over, named ones stay.
// 'meta': the same without state, so the home screen lists hundreds of MB of scenes without loading one.
// 'thumbs': thumbnails of the built-in presets { name, data, len }, drawn by the engine once and cached.
// sid = the scene session an autosave belongs to (consecutive autosaves of one scene collapse into one card).
const db = new Promise((ok, no) => {
 const r = indexedDB.open('forest-studio', 2);
 r.onupgradeneeded = () => {
  const d = r.result,
   t = r.transaction;
  if (!d.objectStoreNames.contains('saves')) d.createObjectStore('saves', { keyPath: 'id', autoIncrement: true });
  if (d.objectStoreNames.contains('meta')) return;
  const meta = d.createObjectStore('meta', { keyPath: 'id' });
  d.createObjectStore('thumbs', { keyPath: 'name' });
  const c = t.objectStore('saves').openCursor();
  c.onsuccess = () => {
   const cur = c.result;
   if (!cur) return;
   const { state, ...m } = cur.value;
   meta.put(m);
   cur.continue();
  };
 };
 r.onsuccess = () => ok(r.result);
 r.onerror = () => no(r.error);
 r.onblocked = () => no(new Error('the scene store is held open by another Forest Studio tab'));
});
const wait = q =>
 new Promise((ok, no) => {
  q.onsuccess = () => ok(q.result);
  q.onerror = () => no(q.error);
 });
// run f(stores) inside one transaction; resolves with f's request result
const run = async (names, mode, f) => {
 const t = (await db).transaction(names, mode),
  done = new Promise((ok, no) => {
   t.oncomplete = ok;
   t.onerror = t.onabort = () => no(t.error);
  }),
  out = await f(...names.map(n => t.objectStore(n)));
 await done;
 return out;
};
const strip = ({ state, ...m }) => m;
export const list = async () => (await run(['meta'], 'readonly', m => wait(m.getAll()))).sort((a, b) => b.t - a.t);
export const get = id => run(['saves'], 'readonly', s => wait(s.get(id)));
export const del = id =>
 run(['saves', 'meta'], 'readwrite', (s, m) => {
  s.delete(id);
  m.delete(id);
 });
export async function add(p, keep = 30) {
 const id = await run(['saves', 'meta'], 'readwrite', async (s, m) => {
  const id = await wait(s.add(p));
  m.put({ ...strip(p), id });
  return id;
 });
 for (const o of (await list()).filter(o => o.auto).slice(keep)) await del(o.id);
 return id;
}
export const rename = (id, name) =>
 run(['saves', 'meta'], 'readwrite', async (s, m) => {
  const o = await wait(s.get(id));
  if (!o) return;
  o.name = name;
  s.put(o);
  m.put(strip(o));
 });
// a copy as a named save point
export const dup = async id => {
 const { id: _, ...o } = await get(id);
 return add({ ...o, t: Date.now(), name: o.name + ' copy', auto: false }, 1e9);
};
export const thumbs = async () => Object.fromEntries((await run(['thumbs'], 'readonly', t => wait(t.getAll()))).map(o => [o.name, o]));
export const thumbPut = o => run(['thumbs'], 'readwrite', t => void t.put(o));
// The world graph stored in a scene's state (state.graph): { v, g }, v = GRAPH_SAVE_V. Wrapper nodes are rebuilt from S on load; the user's own nodes, links, groups and exposed sliders come from g.
export const GRAPH_SAVE_V = 1;
export const packGraph = g => ({ v: GRAPH_SAVE_V, g: JSON.parse(JSON.stringify(g)) });
export const unpackGraph = o => {
 if (!o || typeof o !== 'object' || !o.g) return null;
 if (o.v > GRAPH_SAVE_V) console.warn(`saved graph v${o.v} is newer than this build (v${GRAPH_SAVE_V}), ignored`);
 return o.v >= 1 && o.v <= GRAPH_SAVE_V ? o.g : null;
};
