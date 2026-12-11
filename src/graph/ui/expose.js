// Exposed graph parameters in the lil-gui quick panel: exposeToGui(gui) adds a "World Graph" folder with one control per entry of graph.exposed.
// A control edits through the same undoable setParam as the canvas; undo / redo and canvas edits refresh the controls.
import { store, subscribe, setParam, defOf, st } from './store.svelte.js';
import { nodeOf } from '../core/graph.js';

export function exposeToGui(gui, title = 'World Graph') {
 let folder = null,
  ctls = [];
 const rebuild = () => {
  folder?.destroy();
  ctls = [];
  folder = null;
  const list = store.g.exposed.filter(e => nodeOf(store.g, e.node) && defOf(e.node)?.params[e.param]);
  if (!list.length) return;
  folder = gui.addFolder(title);
  for (const e of list) {
   const p = defOf(e.node).params[e.param],
    node = nodeOf(store.g, e.node),
    o = {
     get v() {
      return nodeOf(store.g, e.node)?.params[e.param];
     },
     set v(x) {
      setParam(e.node, e.param, x);
     }
    };
   let c;
   if (p.widget === 'slider') c = folder.add(o, 'v', p.min, p.max, p.step);
   else if (p.widget === 'select') c = folder.add(o, 'v', p.options);
   else if (p.widget === 'toggle') c = folder.add(o, 'v');
   else if (p.widget === 'color') c = folder.addColor(o, 'v');
   else continue;
   c.name(e.label || `${node.id} ${e.param}`);
   ctls.push(c);
  }
 };
 let sig = '';
 const signature = () => JSON.stringify(store.g.exposed);
 rebuild();
 sig = signature();
 /* the pin buttons fire 'pv' (no structure change), so compare the exposed list too */
 const off = subscribe(k => {
  const n = signature();
  if (k === 'rev' || n !== sig) (sig = n), rebuild();
  else ctls.forEach(c => c.updateDisplay());
 });
 return () => (off(), folder?.destroy());
}
export const exposedCount = () => (st.rev, store.g.exposed.length);
