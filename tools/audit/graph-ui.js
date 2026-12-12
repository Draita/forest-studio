// L9 UI loop: drives the Node Graph panel like a user and checks that nothing breaks. Run in the page at http://localhost:<port>/#dev (needs globalThis.fsGraph from src/graph/ui/store.svelte.js).
//
//   1. open the Node Graph panel (View > Node Graph, or it is already docked) so the canvas has a size
//   2. in the console (or the browser tool's javascript runner):
//        const U = await import('/tools/audit/graph-ui.js'); const R = await U.run(); console.table(R.steps); R.pass
//      one line: (await (await import('/tools/audit/graph-ui.js')).run()).pass
//
// Steps (each recorded as { name, ok, detail }):
//   tab search     Tab on the canvas opens the add-node palette, typing filters it, picking a result adds a node (twice: a generator and a consumer)
//   wire           links the generator's output to the consumer (store.linkNodes, the call the canvas makes when a wire is dropped)
//   set param      changes a Number param inside its range; the graph hash changes
//   group          Ctrl+G on the selected nodes makes a group; the graph hash changes
//   ungroup        Ctrl+Shift+G on the group card dissolves it; the graph hash is the one from before the group
//   undo all       every step of this run undone; the graph hash is exactly the one from the start
//   redo all       every step redone; the graph hash is the one from before the undo
//   console        no console.error, window error or unhandled rejection during the whole run
// The graph is restored at the end (undo all, redo all, undo all). The hash is graphHash() of src/graph/core/graph.js (order and content of nodes, links, groups, exposed sliders).
const sleep = ms => new Promise(r => setTimeout(r, ms));
const waitFor = async (f, ms = 3000) => {
 const t0 = performance.now();
 for (;;) {
  const v = f();
  if (v) return v;
  if (performance.now() - t0 > ms) return null;
  await sleep(30);
 }
};
const key = (k, o = {}) => window.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true, ...o }));

export async function run() {
 const steps = [];
 const errors = [];
 const step = (name, ok, detail = '') => (steps.push({ name, ok: !!ok, detail: String(detail) }), !!ok);
 const onErr = e => errors.push('error: ' + (e.message || e.reason?.message || e.reason || e));
 const oldErr = console.error;
 console.error = (...a) => (errors.push('console.error: ' + a.map(x => x?.message || String(x)).join(' ')), oldErr.apply(console, a));
 addEventListener('error', onErr);
 addEventListener('unhandledrejection', onErr);
 try {
  const F = globalThis.fsGraph;
  if (!F) return { pass: false, steps: [{ name: 'fsGraph', ok: false, detail: 'globalThis.fsGraph missing: open the app at /#dev' }], errors };
  const { graphHash } = await import('/src/graph/core/graph.js');
  const { registry } = await import('/src/graph/core/registry.js');
  const hash = () => graphHash(F.store.g);
  const ids = () => new Set(F.store.g.nodes.map(n => n.id));
  const host = document.querySelector('#graphPanel .fl');
  if (!step('canvas', host, 'no #graphPanel .fl: open the Node Graph panel first')) return { pass: false, steps, errors };

  const h0 = hash();
  const undo0 = F.st.undoN;
  const addViaPalette = async (query, want) => {
   const before = ids();
   host.dispatchEvent(new PointerEvent('pointerenter'));
   key('Tab');
   const input = await waitFor(() => host.querySelector('.pal input'));
   if (!input) return step('tab search ' + want, false, 'Tab did not open the palette');
   input.value = query;
   input.dispatchEvent(new Event('input', { bubbles: true }));
   await sleep(60);
   const btn = [...host.querySelectorAll('.pal button')].find(b => b.textContent.toLowerCase().includes(query));
   if (!btn) return step('tab search ' + want, false, `no result for "${query}"`);
   btn.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, cancelable: true }));
   await sleep(60);
   const added = [...ids()].filter(i => !before.has(i));
   step('tab search ' + want, added.length === 1, `added ${added}`);
   return added[0];
  };

  /* a generator (no required inputs, a Field output) and a consumer with a Field input socket, found through the registry so the loop survives renames */
  const defs = registry.list();
  const gen = defs.find(d => /noise/.test(d.id) && Object.keys(d.sockets).length === 0 && Object.values(d.outs).some(o => o.id === 'Field'));
  const con = defs.find(d => /math/.test(d.id) && Object.values(d.sockets).some(t => t.id === 'Field'));
  if (!step('node types', gen && con, `generator ${gen?.id}, consumer ${con?.id}`)) return { pass: false, steps, errors };
  const a = await addViaPalette(gen.id.split('.').pop().toLowerCase(), 'generator');
  const b = await addViaPalette(con.id.split('.').pop().toLowerCase(), 'consumer');
  if (!a || !b) return { pass: false, steps, errors };

  const out = Object.entries(registry.get(F.store.g.nodes.find(n => n.id === a).type).outs).find(([, t]) => t.id === 'Field')[0];
  const inp = Object.entries(registry.get(F.store.g.nodes.find(n => n.id === b).type).sockets).find(([, t]) => t.id === 'Field')[0];
  const hLinked0 = hash();
  F.linkNodes(a, out, b, inp);
  step('wire', F.store.g.links.some(l => l.from[0] === a && l.to[0] === b && l.to[1] === inp) && hash() !== hLinked0, `${a}.${out} -> ${b}.${inp}`);

  const numParam = Object.entries(registry.get(F.store.g.nodes.find(n => n.id === b).type).params).find(([, p]) => p.type === 'Number');
  if (numParam) {
   const [pn, p] = numParam;
   const cur = F.store.g.nodes.find(n => n.id === b).params[pn];
   const v = Math.min(p.max, Math.max(p.min, cur === p.max ? p.min : p.max));
   const hp = hash();
   F.setParam(b, pn, v);
   step('set param', F.store.g.nodes.find(n => n.id === b).params[pn] === v && hash() !== hp, `${b}.${pn} ${cur} -> ${v}`);
  } else step('set param', true, 'consumer has no Number param (skipped)');
  await sleep(50);

  const hBeforeGroup = hash();
  const g0 = new Set(Object.keys(F.store.g.groups));
  F.st.sel = [a, b];
  host.dispatchEvent(new PointerEvent('pointerenter'));
  key('g', { ctrlKey: true });
  await sleep(60);
  /* the new group (a loaded scene can already hold groups of two nodes) */
  const gid = Object.keys(F.store.g.groups).find(g => !g0.has(g) && F.store.g.nodes.filter(n => n.group === g).length === 2);
  step('group', gid && hash() !== hBeforeGroup, `group ${gid}`);
  if (gid) {
   F.st.sel = ['g:' + gid];
   key('g', { ctrlKey: true, shiftKey: true });
   await sleep(60);
   step('ungroup', !(gid in F.store.g.groups) && hash() === hBeforeGroup, `hash ${hash() === hBeforeGroup ? 'matches' : 'differs from'} the one before the group`);
  }

  const hEnd = hash();
  let n = 0;
  while (F.st.undoN > undo0 && n++ < 100) F.undo();
  step('undo all', hash() === h0, `${n} undo steps, hash ${hash() === h0 ? 'matches' : 'differs from'} the start`);
  let m = 0;
  while (F.st.redoN > 0 && m++ < 100) F.redo();
  step('redo all', hash() === hEnd, `${m} redo steps`);
  n = 0;
  while (F.st.undoN > undo0 && n++ < 100) F.undo();
  step('restored', hash() === h0, 'graph back to the start');
  await sleep(100);
 } catch (e) {
  step('exception', false, e.stack || e.message);
 } finally {
  console.error = oldErr;
  removeEventListener('error', onErr);
  removeEventListener('unhandledrejection', onErr);
 }
 step('console', !errors.length, errors.slice(0, 5).join(' | ') || 'no errors');
 const pass = steps.every(s => s.ok);
 globalThis.__graphUi = { pass, steps, errors };
 console.log(pass ? 'graph-ui: PASS' : 'graph-ui: FAIL', steps.filter(s => !s.ok));
 return { pass, steps, errors };
}
