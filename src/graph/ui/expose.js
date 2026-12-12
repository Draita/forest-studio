// Exposed graph parameters in the lil-gui quick panel: exposeToGui(gui) adds a "World Graph" folder with one control per entry of graph.exposed.
// A control edits through the same undoable setParam as the canvas; undo / redo and canvas edits refresh the controls.
// Layout: a search box, then "Trees" (an "All tree layers" row, then one folder per tree layer: its main sliders with Shape and Colour folded away),
// then the world's own controls sorted into a few topic folders. Folders keep their open / closed state across rebuilds.
import { store, subscribe, setParam, setParams, defOf, st } from './store.svelte.js';
import { nodeOf } from '../core/graph.js';
import { labelFor, isRad, radToDeg, degToRad } from '../labels.js';

/* a tree layer's own sliders (tree.layer params): main ones stay in view, the rest go in Shape / Colour; the species group's sliders (layerN.<node>) go in Shape */
const MAIN = ['scale', 'vary', 'lean', 'snow', 'leaves'],
 COLOUR = new Set(['bark', 'leaf']);
/* "All tree layers": one control sets that param on every tree layer */
const ALL = [
 ['scale', 'Size'],
 ['snow', 'Snow'],
 ['twigs', 'Twig density'],
 ['branches', 'Branch density'],
 ['leaves', 'Leaves']
];
const TOPIC = {
 'Land': ['terrain', 'landform', 'sculpt', 'mesh', 'floor', 'paint', 'wells'],
 'Water': ['rivers', 'shore', 'frozen'],
 'Sky & weather': ['sky', 'fog', 'pockets', 'snowfall', 'weather', 'windPlaster', 'frost'],
 'Ground life': ['life', 'plants', 'tracks']
};
const topicOf = id => Object.keys(TOPIC).find(k => TOPIC[k].includes(id)) || 'Other';
const layerOf = id => /^layer\d+/.exec(id)?.[0];
/* a label from the table in ../labels.js (a pinned param keeps its own "Node: label" text) */
const labelOfExposed = e => (e.label?.includes(':') ? e.label : labelFor(store.g, e.node, e.param, defOf(e.node)?.params[e.param]));

export function exposeToGui(gui, title = 'World Graph') {
 let folder = null,
  ctls = [];
 const open = new Map([[title, true]]),
  q = { s: '' },
  path = f => (f.parent?.parent ? path(f.parent) + '/' : '') + f._title,
  fold = (parent, name, def = false) => {
   const f = parent.addFolder(name),
    k = path(f);
   if (!open.has(k)) open.set(k, def);
   f.open(open.get(k));
   f.onOpenClose(x => x === f && !q.s && open.set(k, !x._closed));
   return f;
  },
  add = (f, e, label) => {
   const p = defOf(e.node).params[e.param],
    /* radians are shown as degrees */
    k = p.widget === 'slider' && isRad(e.param, p) ? radToDeg : 1,
    o = {
     get v() {
      const v = nodeOf(store.g, e.node)?.params[e.param];
      return k === 1 ? v : v * k;
     },
     set v(x) {
      setParam(e.node, e.param, k === 1 ? x : x * degToRad);
     }
    };
   let c;
   if (p.widget === 'slider') (c = f.add(o, 'v', p.min * k, p.max * k, p.step && p.step * k)), c.decimals?.(2);
   else if (p.widget === 'select') c = f.add(o, 'v', p.options);
   else if (p.widget === 'toggle') c = f.add(o, 'v');
   else if (p.widget === 'color') c = f.addColor(o, 'v');
   else return;
   c.name(label);
   c.$key = `${e.node}.${e.param}`;
   c.$hay = (label + ' ' + e.node).toLowerCase();
   ctls.push(c);
  };
 /* search: show only matching controls (by label or folder title), open the folders that hold one, hide the rest; empty restores the saved state */
 const filter = () => {
  const s = q.s.trim().toLowerCase(),
   walk = f => {
    const hit = s && f !== folder && f._title.toLowerCase().includes(s);
    let n = 0;
    for (const c of f.controllers) {
     if (c.property === 's' && c.object === q) continue;
     const ok = !s || hit || (c.$hay || c._name.toLowerCase()).includes(s);
     c.show(ok);
     n += ok;
    }
    for (const g of f.folders) n += walk(g);
    if (f !== folder) f.show(!s || n > 0), f.open(s ? n > 0 : (open.get(path(f)) ?? false));
    return n;
   };
  if (folder) walk(folder);
 };
 /* what the folder layout depends on: the exposed list, its labels, and the tree layers' folder names */
 const sigOf = list => JSON.stringify(list.map(e => [e.node, e.param, e.label, labelOfExposed(e), layerOf(e.node) && [store.g.groups?.[layerOf(e.node)]?.name, nodeOf(store.g, layerOf(e.node))?.params.preset]]));
 let lsig = '';
 const rebuild = () => {
  const list = store.g.exposed.filter(e => nodeOf(store.g, e.node) && defOf(e.node)?.params[e.param]),
   s = sigOf(list);
  /* same list and names: keep the folder, only refresh the control values */
  if (folder && s === lsig) return ctls.forEach(c => c.updateDisplay());
  lsig = s;
  folder?.destroy();
  ctls = [];
  folder = null;
  if (!list.length) return;
  folder = gui.addFolder(title);
  folder.open(open.get(title));
  folder.onOpenClose(x => x === folder && open.set(title, !x._closed));
  folder.add(q, 's').name('Search').onChange(filter);
  const layers = [...new Set(list.map(e => layerOf(e.node)).filter(Boolean))];
  if (layers.length) {
   const T = fold(folder, 'Trees', true);
   if (layers.length > 1) {
    const A = fold(T, 'All tree layers');
    for (const [k, label] of ALL) {
     const ids = layers.filter(l => defOf(l)?.params[k]),
      p = ids.length && defOf(ids[0]).params[k];
     if (!p) continue;
     const o = {
       get v() {
        return nodeOf(store.g, ids[0])?.params[k];
       },
       set v(x) {
        setParams(ids, k, x);
       }
      },
      c = p.widget === 'toggle' ? A.add(o, 'v') : A.add(o, 'v', p.min, p.max, p.step);
     c.decimals?.(2);
     c.name(label);
     ctls.push(c);
    }
   }
   for (const l of layers) {
    const own = list.filter(e => layerOf(e.node) === l),
     name = store.g.groups?.[l]?.name || l,
     pre = nodeOf(store.g, l)?.params.preset,
     L = fold(T, pre ? `${name} · ${pre}` : name),
     lab = e => (e.label ? e.label.replace(/^[^:]*:\s*/, '') : labelOfExposed(e)),
     mine = own.filter(e => e.node === l),
     S = own.filter(e => e.node !== l || (!MAIN.includes(e.param) && !COLOUR.has(e.param))),
     C = mine.filter(e => COLOUR.has(e.param));
    for (const k of MAIN) for (const e of mine.filter(e => e.param === k)) add(L, e, lab(e));
    if (S.length) {
     const f = fold(L, 'Shape');
     S.forEach(e => add(f, e, lab(e)));
    }
    if (C.length) {
     const f = fold(L, 'Colour');
     C.forEach(e => add(f, e, lab(e)));
    }
   }
  }
  const rest = list.filter(e => !layerOf(e.node)),
   by = {};
  for (const e of rest) (by[topicOf(e.node)] ||= []).push(e);
  for (const t of [...Object.keys(TOPIC), 'Other'].filter(t => by[t])) {
   const f = fold(folder, t);
   for (const e of by[t]) add(f, e, labelOfExposed(e));
  }
  filter();
 };
 let sig = -1;
 rebuild();
 sig = store.exposedRev;
 /* the store bumps exposedRev on structure changes and on the pin buttons (a plain param tick leaves it): rebuild the folder then; a param tick refreshes only the control(s) of that param (the "All tree layers" rows have no key: they follow every tick) */
 const off = subscribe((k, cmd) => {
  if (k === 'layer') return;
  if (store.exposedRev !== sig) return ((sig = store.exposedRev), rebuild());
  const key = cmd?.op === 'setParam' ? `${cmd.id}.${cmd.name}` : null;
  for (const c of ctls) if (!key || !c.$key || c.$key === key) c.updateDisplay();
 });
 return () => (off(), folder?.destroy());
}
export const exposedCount = () => (st.rev, store.g.exposed.length);
