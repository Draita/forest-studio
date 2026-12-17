<script>
 // The "Node Graph" panel: breadcrumbs (World > Foliage > group), the systems panel (one row per domain: eye, solo, strength) and the Svelte Flow canvas.
 // Canvas library: @xyflow/svelte (Svelte Flow, MIT), see CREDITS.md.
 import { SvelteFlowProvider } from '@xyflow/svelte';
 import { st, store, LAYERS, layerOf, undo, redo, setLayer } from './store.svelte.js';
 import { registry } from '../core/registry.js';
 import Flow from './Flow.svelte';

 let flow = $state();
 let mm = $state(typeof localStorage !== 'undefined' && localStorage.getItem('fs-graph-minimap') === '1');
 const toggleMm = () => localStorage.setItem('fs-graph-minimap', (mm = !mm) ? '1' : '0');
 const crumbs = $derived(
  st.path.map(p => (p.t === 'd' ? LAYERS.find(l => l.k === p.id)?.t : (st.rev, store.g.groups[p.id]?.name)) ?? p.id)
 );
 const count = k => (st.rev, store.g.nodes.filter(n => layerOf(registry.get(n.type)?.domain) === k).length);
 const go = i => (st.path = st.path.slice(0, i));
 const nHidden = $derived(Object.values(st.hidden).filter(Boolean).length);
 const showAll = () => {
  for (const k in st.hidden) st.hidden[k] = false;
  st.rev++;
 };
</script>

<div class="gp">
 <div class="bar">
  <nav>
   <button class:cur={!st.path.length} onclick={() => go(0)}>World</button>
   {#each crumbs as c, i}<span>›</span><button class:cur={i === crumbs.length - 1} onclick={() => go(i + 1)}>{c}</button>{/each}
  </nav>
  <span class="sp"></span>
  {#if nHidden}<button onclick={showAll} title="Show hidden nodes">{nHidden} hidden</button>{/if}
  <button onclick={() => flow?.actions.add()} title="Add node (Shift+A)">+ Node</button>
  <button onclick={() => flow?.actions.group()} title="Group selection (Ctrl+G)">Group</button>
  <button onclick={() => flow?.actions.ungroup()} title="Ungroup (Ctrl+Alt+G)">Ungroup</button>
  <button onclick={() => flow?.actions.saveGroup()} title="Save the selected group to the group library (also downloads src/graph/groups/<name>.json)">Save group</button>
  <button onclick={() => flow?.actions.importGroup()} title="Import a group .json into the library (then Shift+A searches it)">Import</button>
  <button class:a={mm} onclick={toggleMm} title="Show / hide the minimap">Map</button>
  <button onclick={undo} disabled={!st.undoN} title="Undo (Ctrl+Z)">↶</button>
  <button onclick={redo} disabled={!st.redoN} title="Redo (Ctrl+Y)">↷</button>
 </div>
 {#if st.note}
  <div class="note"><span>{st.note.text}</span>{#if st.note.btn}<button onclick={() => st.note?.on?.()}>{st.note.btn}</button>{/if}</div>
 {/if}
 <div class="mid">
  <aside aria-label="Systems">
   <div class="sh">Systems</div>
   {#each LAYERS as l (l.k)}
    <!-- svelte-ignore a11y_no_static_element_interactions -->
    <div class="ly" class:off={!st.layers[l.k].eye} class:on={st.path[0]?.id === l.k} ondblclick={() => (st.path = [{ t: 'd', id: l.k }])} title="Double-click to go inside this system">
     <div class="r1">
      <button class:a={st.layers[l.k].eye} onclick={() => setLayer(l.k, { eye: !st.layers[l.k].eye })} title="Show / hide" aria-label="Show / hide">👁</button>
      <button class:a={st.layers[l.k].solo} onclick={() => setLayer(l.k, { solo: !st.layers[l.k].solo })} title="Solo: show only this system" aria-label="Solo">Solo</button>
      <span class="ic">{l.i}</span><b>{l.t}</b><small>{count(l.k)}</small>
     </div>
     <input type="range" min="0" max="1" step="0.01" value={st.layers[l.k].op} oninput={e => setLayer(l.k, { op: +e.currentTarget.value })} title="Strength {Math.round(st.layers[l.k].op * 100)}%" />
    </div>
   {/each}
  </aside>
  <SvelteFlowProvider><Flow bind:this={flow} {mm} /></SvelteFlowProvider>
 </div>
</div>

<style>
 :global(section[data-pn='graph']) { flex: 1; min-height: 0; }
 :global(#graphPanel) { flex: 1; display: flex; min-height: 0; }
 .gp { display: flex; flex-direction: column; width: 100%; height: 100%; min-height: 240px; background: #1b1d1f; color: #dde; font-size: 12px; }
 .bar { display: flex; align-items: center; gap: 4px; padding: 4px 6px; background: #232629; border-bottom: 1px solid #34383b; flex: none; }
 nav { display: flex; align-items: center; gap: 2px; }
 nav span { opacity: 0.4; }
 .sp { flex: 1; }
 button { background: #2c3033; color: inherit; border: 1px solid #3a3d40; border-radius: 3px; padding: 1px 7px; font-size: 11px; cursor: pointer; }
 button:disabled { opacity: 0.35; cursor: default; }
 nav button { background: none; border: 0; padding: 1px 3px; }
 nav .cur { font-weight: 600; color: #9cf; }
 .mid { display: flex; flex: 1; min-height: 0; }
 aside { width: 128px; flex: none; overflow: auto; background: #202325; border-right: 1px solid #34383b; }
 .note { display: flex; align-items: center; gap: 8px; padding: 3px 8px; background: #2a3440; border-bottom: 1px solid #34383b; color: #bcd; flex: none; }
 .note span { flex: 1; }
 .bar button.a { background: #3a5a7a; }
 .sh { padding: 3px 6px; font-size: 10px; text-transform: uppercase; letter-spacing: 0.05em; opacity: 0.5; border-bottom: 1px solid #2a2d30; }
 .ly { padding: 4px 6px; border-bottom: 1px solid #2a2d30; cursor: default; user-select: none; }
 .ly.on { background: #2a3440; }
 .ly.off b, .ly.off small { opacity: 0.4; }
 .r1 { display: flex; align-items: center; gap: 3px; }
 .r1 b { flex: 1; font-weight: 500; }
 .ic { font-size: 11px; opacity: 0.8; }
 .r1 small { opacity: 0.45; }
 .r1 button { padding: 0 3px; font-size: 10px; opacity: 0.5; }
 .r1 button.a { opacity: 1; background: #3a5a7a; }
 .ly input { width: 100%; margin: 2px 0 0; accent-color: #7ab; }
</style>
