// Connects the Node Graph panel to the engine (main.js hands in the rebuild hooks):
//   load(state)   before a scene builds: the world adopts the saved graph (or a fresh one, so user nodes never leak across scenes)
//   synced()      after the terrain built: the panel shows the engine's graph
//   pack()        the graph for the scene save, or undefined while it was never edited
//   hot()         the pointer or focus is in the graph panel (global shortcuts must stay out)
// A tree layer's nodes (layerN, layerN.<node> of its Pine / Oak group) are different: rebuild.treeEdit(n, local, key, value) records the edit on the layer (lib/treeGroups.js editTree), rebuild.trees() regrows those layers.
// House layers (houseN, houseN.<node> of its house group) the same way: rebuild.houseEdit(n, local, key, value) (lib/houseGroups.js editHouse), rebuild.houses().
// A panel edit pushes the changed wrapper params into S (world.push), then rebuilds only what the edit reaches, debounced.
import { createGraph, nodeOf, downstream } from '../core/graph.js';
import { SECTION_MAP } from '../migrate.js';
import { packGraph, unpackGraph } from '../../lib/saves.js';
import { setGraph, replace, isEdited, settle, store, subscribe, st, groupChain, isTick } from './store.svelte.js';
import { exposeToGui } from './expose.js';

const SUN = new Set(['sunElev', 'sunAzim', 'sunIntensity', 'sunColor']);
// which rebuild a wrapper node's change needs (the others only update S)
const KIND = { terrain: 'terrain', landform: 'terrain', sculpt: 'terrain', rivers: 'terrain', paint: 'terrain', mesh: 'terrain', shore: 'terrain', frozen: 'terrain', sky: 'sky', sun: 'sun', fog: 'fog', pockets: 'fog', snowfall: 'snow', weather: 'snow', windField: 'wind' };
// scene layer kind -> graph layer key (the Node Graph follows the scene selection)
const FOLLOW = { building: 'houses', trees: 'forest', scatter: 'forest', birds: 'forest', terrain: 'terrain', water: 'water', river: 'water', lake: 'water', ground: 'ground', cover: 'ground', foliage: 'foliage', atmosphere: 'atmosphere', fog: 'atmosphere', snow: 'atmosphere', sky: 'sky' };
const LAYER = /^layer(\d+)(?:\.(.+))?$/;
const HOUSE = /^house(\d+)(?:\.(.+))?$/;
const wrapper = id => id === 'sky' || id in SECTION_MAP;
/* src/history.js undo: a panel edit's 180 ms flush still pending runs now (its rebuild and commit), so the undo takes it back instead of the flush committing it over the undo */
let flushing = () => {};
export const flushNow = () => flushing();

export function wireGraph({ world, gui, panel, rebuild, commit, sync }) {
 let edited = false,
  quiet = false,
  base = new Map(),
  struct = '',
  baseStale = false,
  timer = 0,
  rt = 0;
 const need = new Set();
 const snapshot = () => new Map(store.g.nodes.map(n => [n.id, JSON.stringify(n.params)]));
 /* the part refs are not structure: a swap rebuilds the layer, not the world */
 const structOf = (g = store.g) => JSON.stringify([g.nodes.map(n => [n.id, n.type, n.group]), g.links, Object.values(g.groups).map(x => [x.id, x.name, x.parent])]);
 const refsOf = () => new Map(Object.values(store.g.groups).filter(g => g.slot).map(g => [g.id, g.ref]));
 let refBase = new Map(),
  swapped = false;
 const flush = () => {
  timer = 0;
  const t0 = performance.now();
  const all = need.has('all'),
   f = new Set(need);
  need.clear();
  /* a plain param edit (no structure change): the wrapper params are already in S (world.push), so the runs of this flush reuse the graph instead of pulling S into it again for every sink */
  const go = ks => {
   for (const k of ks) if (all || f.has(k)) rebuild[k]?.();
  };
  if (all) go(['terrain', 'sky', 'sun', 'fog', 'snow', 'wind', 'trees', 'houses']);
  else (world.pin ? world.pin(() => go(['terrain', 'sky', 'sun', 'fog', 'snow', 'wind'])) : go(['terrain', 'sky', 'sun', 'fog', 'snow', 'wind'])), go(['trees', 'houses']);
  /* the setParam ticks skipped the snapshot: take it once for the edit */
  if (baseStale) ((baseStale = false), (base = snapshot()));
  sync?.();
  commit?.();
  /* that commit holds every edit so far: the store's own 350 ms commit would stringify the same state again */
  settle();
  /* performance.getEntriesByType('measure'): graph:flush = a whole rebuild of one edit, graph:tick = the bookkeeping of one setParam */
  performance.measure('graph:flush', { start: t0 });
  /* a part was swapped: the layer's nodes are the donor's now, show them */
  if (swapped) ((swapped = false), api.refresh());
 };
 const later = () => {
  clearTimeout(timer);
  timer = setTimeout(flush, 180);
 };
 flushing = () => timer && (clearTimeout(timer), flush());
 /* one setParam (the store passes the command): O(1), no snapshot or structure diff of the whole graph. Same routing as the diff below */
 const tick = cmd => {
  const id = cmd.id,
   node = nodeOf(store.g, id);
  if (!node) return false;
  const v = node.params[cmd.name],
   ly = LAYER.exec(id),
   hs = HOUSE.exec(id);
  if (ly) {
   if (cmd.name !== 'data') {
    rebuild.treeEdit?.(+ly[1], ly[2] || null, cmd.name, v);
    need.add('trees');
   }
  } else if (hs) {
   if (cmd.name !== 'data') {
    rebuild.houseEdit?.(+hs[1], hs[2] || null, cmd.name, v);
    need.add('houses');
   }
  } else if (wrapper(id)) {
   world.push(id, cmd.name, v);
   need.add(id === 'sky' && SUN.has(cmd.name) ? 'sun' : (KIND[id] ?? 'none'));
  } else for (const d of downstream(store.g, id)) if (wrapper(d)) need.add(KIND[d] ?? 'none');
  baseStale = true;
  later();
  return true;
 };
 const onEdit = (k, cmd) => {
  if (quiet) return;
  /* a history restore swapped the whole graph in (src/history.js): it rebuilds what changed itself, the panel only takes the new graph as its base (no second rebuild and commit) */
  if (cmd?.op === 'replace') return void ((base = snapshot()), (struct = structOf()), (refBase = refsOf()));
  edited = true;
  const t0 = performance.now();
  if (k === 'pv' && isTick(cmd) && (cmd.op === 'batch' ? cmd.cmds.every(c => tick(c)) : tick(cmd))) return void performance.measure('graph:tick', { start: t0 });
  const cur = snapshot();
  for (const [gid, ref] of refsOf()) {
   const m = LAYER.exec(gid),
    h = HOUSE.exec(gid);
   if (m && refBase.get(gid) !== ref) {
    rebuild.treeEdit?.(+m[1], '@part', store.g.groups[gid].slot, ref);
    need.add('trees');
    swapped = true;
   } else if (h && refBase.get(gid) !== ref) {
    rebuild.houseEdit?.(+h[1], '@part', store.g.groups[gid].slot, ref);
    need.add('houses');
    swapped = true;
   }
  }
  refBase = refsOf();
  for (const [id, js] of cur) {
   if (base.get(id) === js) continue;
   const node = nodeOf(store.g, id),
    old = base.has(id) ? JSON.parse(base.get(id)) : {};
   const ly = LAYER.exec(id),
    hs = HOUSE.exec(id);
   if (ly) {
    for (const k in node.params) {
     if (k === 'data' || JSON.stringify(node.params[k]) === JSON.stringify(old[k])) continue;
     rebuild.treeEdit?.(+ly[1], ly[2] || null, k, node.params[k]);
     need.add('trees');
    }
   } else if (hs) {
    for (const k in node.params) {
     if (k === 'data' || JSON.stringify(node.params[k]) === JSON.stringify(old[k])) continue;
     rebuild.houseEdit?.(+hs[1], hs[2] || null, k, node.params[k]);
     need.add('houses');
    }
   } else if (wrapper(id)) {
    for (const k in node.params) {
     if (JSON.stringify(node.params[k]) === JSON.stringify(old[k])) continue;
     world.push(id, k, node.params[k]);
     need.add(id === 'sky' && SUN.has(k) ? 'sun' : (KIND[id] ?? 'none'));
    }
   } else for (const d of downstream(store.g, id)) if (wrapper(d)) need.add(KIND[d] ?? 'none'); /* a user node: whatever wrapper sits downstream rebuilds */
  }
  base = cur;
  baseStale = false;
  const s = structOf();
  if (s !== struct) {
   struct = s;
   need.add('all');
  }
  if (need.size) {
   clearTimeout(timer);
   timer = setTimeout(flush, 180);
  }
 };
 subscribe(onEdit);
 exposeToGui(gui);
 const api = {
  /* a scene layer was picked: show its system, or (group given, e.g. 'layer3') that group inside it */
  follow(kind, group) {
   const k = FOLLOW[kind];
   if (group && store.g.groups[group]) {
    const p = [{ t: 'd', id: k ?? st.path[0]?.id ?? 'forest' }, ...groupChain(group).reverse().map(id => ({ t: 'g', id }))];
    if (JSON.stringify(p) !== JSON.stringify(st.path)) st.path = p;
   } else if (k && st.path[0]?.id !== k) st.path = [{ t: 'd', id: k }];
  },
  /* a slim banner above the canvas: n = null | { text, btn, on } */
  note(n) {
   st.note = n ?? null;
  },
  load(state) {
   const g = unpackGraph(state?.graph);
   world.setGraph(g ?? createGraph(1));
   edited = !!g;
  },
  synced() {
   clearTimeout(timer);
   need.clear();
   baseStale = false;
   quiet = true;
   setGraph(world.graph());
   quiet = false;
   base = snapshot();
   struct = structOf();
   refBase = refsOf();
  },
  /* the engine's graph changed shape (a layer was added, removed or switched species): show it */
  refresh() {
   clearTimeout(rt);
   rt = setTimeout(() => {
    if (need.size || timer) return;
    const g = world.graph();
    /* same structure: nothing for the panel to redraw. Changed: swap the graph in but keep the open path, selection and layer state (synced() resets them) */
    if (g === store.g && structOf(g) === struct) return;
    quiet = true;
    replace(g, isEdited());
    quiet = false;
    st.sel = st.sel.filter(id => nodeOf(g, id));
    base = snapshot();
    struct = structOf();
    refBase = refsOf();
   }, 400);
  },
  pack: () => (edited ? packGraph(world.graph()) : undefined),
  hot() {
   const el = panel();
   return !!el && (el.matches(':hover') || el.contains(document.activeElement));
  }
 };
 return api;
}
