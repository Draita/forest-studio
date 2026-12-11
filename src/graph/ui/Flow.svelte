<script>
 // The Svelte Flow surface for the graph level in st.path: root (nodes plus group cards), inside a group, or one layer's nodes.
 // Tab add-node search, Ctrl+G / Ctrl+Shift+G group / ungroup, Ctrl+Z / Ctrl+Y undo / redo, H hide, Delete.
 import { untrack, tick } from 'svelte';
 import { SvelteFlow, Background, Controls, useSvelteFlow } from '@xyflow/svelte';
 import '@xyflow/svelte/dist/style.css';
 import { T, canLink } from '../core/types.js';
 import { linkId, nodeOf } from '../core/graph.js';
 import { registry } from '../core/registry.js';
 import { st, store, layerOf, groupChain, addNode, linkNodes, moveNodes, moveGroup, removeAll, groupNodes, ungroupId, undo, redo, toggleHidden } from './store.svelte.js';
 import NodeCard from './NodeCard.svelte';
 import GroupCard from './GroupCard.svelte';

 const nodeTypes = { card: NodeCard, group: GroupCard };
 let nodes = $state.raw([]),
  edges = $state.raw([]),
  host,
  hov = false,
  mouse = null,
  pal = $state(null),
  q = $state(''),
  pi = $state(0),
  pin = $state();
 const { screenToFlowPosition, fitView } = useSvelteFlow();

 // the id a node has on the current level, or null when this level does not show it
 function vid(n) {
  /* groups nest: a level shows the nodes of the open group and the groups directly inside it as cards (the root and a layer show the outermost groups) */
  const last = st.path.at(-1),
   ch = groupChain(n.group);
  if (last?.t === 'g') {
   const i = ch.indexOf(last.id);
   return i < 0 ? null : i === 0 ? n.id : 'g:' + ch[i - 1];
  }
  if (last) {
   const d = registry.get(n.type),
    l = d && layerOf(d.domain);
   if (l && l !== last.id) return null;
  }
  return ch.length ? 'g:' + ch.at(-1) : n.id;
 }
 function buildNodes() {
  const out = [],
   seen = new Map(),
   sel = untrack(() => st.sel);
  for (const n of store.g.nodes) {
   const v = vid(n);
   if (!v) continue;
   if (v.startsWith('g:')) {
    const s = seen.get(v) ?? { n: 0, x: 0, y: 0 };
    s.n++;
    s.x += n.pos[0];
    s.y += n.pos[1];
    seen.set(v, s);
   } else out.push({ id: v, type: 'card', position: { x: n.pos[0], y: n.pos[1] }, data: {}, selected: sel.includes(v), hidden: !!st.hidden[v] });
  }
  for (const [v, s] of seen) out.push({ id: v, type: 'group', position: { x: s.x / s.n, y: s.y / s.n }, data: {}, selected: sel.includes(v) });
  return out;
 }
 function buildEdges() {
  const out = [];
  for (const l of store.g.links) {
   const a = vid(nodeOf(store.g, l.from[0]) ?? {}),
    b = vid(nodeOf(store.g, l.to[0]) ?? {});
   if (!a || !b || a === b) continue;
   const d = registry.get(nodeOf(store.g, l.from[0]).type);
   out.push({ id: linkId(l), source: a, target: b, sourceHandle: a.startsWith('g:') ? l.from.join('.') : l.from[1], targetHandle: b.startsWith('g:') ? l.to.join('.') : l.to[1], style: `stroke:${T[d?.outs[l.from[1]]?.id]?.color ?? '#888'};stroke-width:2`, hidden: !!st.hidden[a] || !!st.hidden[b] });
  }
  return out;
 }
 const rebuild = () => ((nodes = buildNodes()), (edges = buildEdges()));
 let lastPath = '';
 $effect(() => {
  st.rev;
  const p = JSON.stringify(st.path);
  untrack(rebuild);
  if (p !== lastPath) {
   lastPath = p;
   tick().then(() => setTimeout(() => fitView({ padding: 0.2, duration: 150 }), 30));
  }
 });

 function isValidConnection(c) {
  if (c.source.startsWith('g:') || c.target.startsWith('g:') || c.source === c.target) return false;
  const o = registry.get(nodeOf(store.g, c.source)?.type)?.outs[c.sourceHandle],
   i = registry.get(nodeOf(store.g, c.target)?.type)?.ins[c.targetHandle];
  return !!o && !!i && canLink(o.id, i.type) && (!i.param || i.desc.socketable);
 }
 function onconnect(c) {
  try {
   linkNodes(c.source, c.sourceHandle, c.target, c.targetHandle);
  } catch (e) {
   console.warn('link refused:', e.message);
   edges = buildEdges();
  }
 }
 const ondelete = ({ nodes: ns, edges: es }) => {
  for (const n of ns) if (n.id.startsWith('g:')) ungroupId(n.id.slice(2));
  const ids = ns.filter(n => !n.id.startsWith('g:')).map(n => n.id);
  removeAll(ids, es.filter(e => !ids.includes(e.source) && !ids.includes(e.target)).map(e => e.id));
  rebuild();
 };
 const onnodedragstop = ({ nodes: ns }) => {
  const gs = ns.filter(n => n.id.startsWith('g:'));
  moveNodes(ns.filter(n => !n.id.startsWith('g:')).map(n => [n.id, n.position.x, n.position.y]));
  gs.forEach(n => moveGroup(n.id.slice(2), n.position.x, n.position.y));
 };
 const onselectionchange = ({ nodes: ns }) => {
  const s = ns.map(n => n.id);
  if (s.join() !== st.sel.join()) st.sel = s;
 };

 function doGroup() {
  const ids = st.sel.filter(s => !s.startsWith('g:'));
  if (ids.length) groupNodes(ids);
 }
 function doUngroup() {
  const gs = st.sel.filter(s => s.startsWith('g:')).map(s => s.slice(2));
  const last = st.path.at(-1);
  if (!gs.length && last?.t === 'g') gs.push(last.id), (st.path = st.path.slice(0, -1));
  gs.forEach(ungroupId);
 }
 export const actions = { group: doGroup, ungroup: doUngroup, undo, redo, hide: () => toggleHidden(st.sel.filter(s => !s.startsWith('g:'))), add: openPal };

 function openPal() {
  /* the pointer position when it is over the canvas, else the middle of it */
  const r = host.getBoundingClientRect(),
   m = mouse && mouse[0] >= r.left && mouse[0] <= r.right && mouse[1] >= r.top && mouse[1] <= r.bottom ? mouse : [r.left + r.width / 2, r.top + r.height / 2];
  pal = screenToFlowPosition({ x: m[0], y: m[1] });
  q = '';
  pi = 0;
  tick().then(() => pin?.focus());
 }
 const list = $derived(
  registry
   .list()
   .filter(d => `${d.title} ${d.domain} ${d.id}`.toLowerCase().includes(q.toLowerCase()))
   .slice(0, 40)
 );
 function palKey(e) {
  e.stopPropagation();
  if (e.key === 'Escape') pal = null;
  else if (e.key === 'ArrowDown') (pi = Math.min(list.length - 1, pi + 1)), e.preventDefault();
  else if (e.key === 'ArrowUp') (pi = Math.max(0, pi - 1)), e.preventDefault();
  else if (e.key === 'Enter' || e.key === 'Tab') {
   e.preventDefault();
   pick(list[pi]);
  }
 }
 function pick(d) {
  if (!d) return;
  addNode(d.id, [pal.x, pal.y]);
  pal = null;
 }
 function key(e) {
  if (!hov && !host?.contains(document.activeElement)) return;
  if (pal) return;
  const k = e.key.toLowerCase(),
   c = e.ctrlKey || e.metaKey,
   typing = /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName);
  let hit = true;
  if (typing) hit = false;
  else if (k === 'tab' && !c) openPal();
  else if (c && k === 'z') e.shiftKey ? redo() : undo();
  else if (c && k === 'y') redo();
  else if (c && k === 'g') e.shiftKey ? doUngroup() : doGroup();
  else if (k === 'h' && !c) actions.hide();
  else hit = false;
  if (hit) e.preventDefault(), e.stopPropagation();
 }
 $effect(() => {
  addEventListener('keydown', key, true);
  return () => removeEventListener('keydown', key, true);
 });
</script>

<!-- svelte-ignore a11y_no_static_element_interactions -->
<div class="fl" bind:this={host} onpointerenter={() => (hov = true)} onpointerleave={() => (hov = false)} onpointermove={e => (mouse = [e.clientX, e.clientY])}>
 <SvelteFlow bind:nodes bind:edges {nodeTypes} {isValidConnection} {onconnect} {ondelete} {onnodedragstop} {onselectionchange} colorMode="dark" minZoom={0.2} maxZoom={1.6} deleteKey={['Delete', 'Backspace']} proOptions={{ hideAttribution: true }}>
  <Background gap={20} />
  <Controls showLock={false} />
 </SvelteFlow>
 {#if !nodes.length}<div class="empty">{st.path.length ? 'Press Tab to add a node' : 'Double-click a layer on the left to open its nodes, or press Tab to add one'}</div>{/if}
 {#if pal}
  <!-- svelte-ignore a11y_no_static_element_interactions -->
  <div class="pal" onkeydown={palKey}>
   <input bind:this={pin} bind:value={q} placeholder="Add node…" oninput={() => (pi = 0)} onblur={() => setTimeout(() => (pal = null), 120)} />
   {#each list as d, i (d.id)}
    <button class:on={i === pi} onpointerdown={e => (e.preventDefault(), pick(d))}><b>{d.title}</b><small>{d.domain}</small></button>
   {:else}
    <i>no node matches</i>
   {/each}
  </div>
 {/if}
</div>

<style>
 .fl { position: relative; flex: 1; min-height: 0; min-width: 0; }
 .fl :global(.svelte-flow) { --xy-background-color: #1b1d1f; background: #1b1d1f; }
 .empty { position: absolute; inset: 0; display: grid; place-items: center; pointer-events: none; opacity: 0.4; font-size: 13px; }
 .pal { position: absolute; left: 50%; top: 12%; transform: translateX(-50%); width: 260px; max-height: 60%; overflow: auto; background: #26292c; border: 1px solid #4a4e52; border-radius: 6px; box-shadow: 0 6px 24px #000a; z-index: 20; display: flex; flex-direction: column; }
 .pal input { background: #1a1c1e; color: #eef; border: 0; border-bottom: 1px solid #3a3d40; padding: 7px 9px; font-size: 12px; outline: none; }
 .pal button { display: flex; justify-content: space-between; background: none; border: 0; color: #dde; padding: 5px 9px; font-size: 12px; cursor: pointer; text-align: left; }
 .pal button.on, .pal button:hover { background: #3a4a5a; }
 .pal small { opacity: 0.5; }
 .pal i { padding: 8px 9px; opacity: 0.5; font-size: 12px; }
</style>
