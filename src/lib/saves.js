// save points in IndexedDB: { id, t, name, auto, thumb, state } (state = scene JSON string); autosaves roll over, named ones stay
const db = new Promise((ok, no) => { const r = indexedDB.open('forest-studio', 1); r.onupgradeneeded = () => r.result.createObjectStore('saves', { keyPath: 'id', autoIncrement: true }); r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
const req = async (mode, f) => { const q = f((await db).transaction('saves', mode).objectStore('saves')); return new Promise((ok, no) => { q.onsuccess = () => ok(q.result); q.onerror = () => no(q.error); }); };
export const all = async () => (await req('readonly', s => s.getAll())).sort((a, b) => b.t - a.t);
export const get = id => req('readonly', s => s.get(id));
export const del = id => req('readwrite', s => s.delete(id));
export async function add(p, keep = 30) { const id = await req('readwrite', s => s.add(p)); for (const o of (await all()).filter(o => o.auto).slice(keep)) await del(o.id); return id; }
