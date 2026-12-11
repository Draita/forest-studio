<script>
 // A saved group shown as one node on the level above; double-click goes inside. Its ports are the links that cross its boundary (handle id "node.socket").
 import { Handle, Position } from '@xyflow/svelte';
 import { T } from '../core/types.js';
 import { st, store } from './store.svelte.js';
 import { registry } from '../core/registry.js';

 let { id } = $props();
 const gid = $derived(id.slice(2));
 const grp = $derived((st.rev, store.g.groups[gid]));
 const members = $derived(new Set(store.g.nodes.filter(n => n.group === gid).map(n => n.id)));
 const ports = $derived.by(() => {
  st.rev;
  const ins = [],
   outs = [];
  for (const l of store.g.links) {
   const a = members.has(l.from[0]),
    b = members.has(l.to[0]);
   if (b && !a) ins.push(l.to);
   if (a && !b) outs.push(l.from);
  }
  const u = l => [...new Map(l.map(p => [p.join('.'), p])).values()];
  return { ins: u(ins), outs: u(outs) };
 });
 const typeOf = ([n, s], out) => {
  const d = registry.get(store.g.nodes.find(x => x.id === n)?.type);
  return (out ? d?.outs[s]?.id : d?.ins[s]?.type) ?? 'Any';
 };
</script>

{#if grp}
 <!-- svelte-ignore a11y_no_static_element_interactions -->
 <div class="gc" ondblclick={() => (st.path = [...st.path, { t: 'g', id: gid }])}>
  <div class="hd"><b>{grp.name}</b><small>group · {members.size} nodes</small></div>
  {#each ports.ins as p (p.join('.'))}
   <div class="row"><Handle type="target" position={Position.Left} id={p.join('.')} style="background:{T[typeOf(p, false)]?.color}" /><span>{p.join('.')}</span></div>
  {/each}
  {#each ports.outs as p (p.join('.'))}
   <div class="row out"><span>{p.join('.')}</span><Handle type="source" position={Position.Right} id={p.join('.')} style="background:{T[typeOf(p, true)]?.color}" /></div>
  {/each}
  <div class="hint">double-click to open</div>
 </div>
{/if}

<style>
 .gc { min-width: 190px; background: #2b2a33; color: #dde; border: 1px dashed #8a85c4; border-radius: 7px; font-size: 11px; }
 .hd { display: flex; gap: 8px; align-items: baseline; padding: 5px 9px; background: #33313f; border-radius: 6px 6px 0 0; }
 .hd small { opacity: 0.5; }
 .row { position: relative; padding: 3px 9px; opacity: 0.85; }
 .out { text-align: right; }
 .hint { padding: 3px 9px 5px; font-size: 9px; opacity: 0.4; }
</style>
