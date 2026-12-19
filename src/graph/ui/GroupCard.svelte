<script>
 // A saved group shown as one node on the level above; double-click goes inside. Its ports are the links that cross its boundary (handle id "node.socket").
 import { Handle, Position } from '@xyflow/svelte';
 import { T } from '../core/types.js';
 import { st, store, groupChain, setRef } from './store.svelte.js';
 import { SPECIES_LIST } from '../lib/treeGroups.js';
 import { STYLE_IDS } from '../nodes/building/styles/index.js';
 import { registry } from '../core/registry.js';

 let { id } = $props();
 const gid = $derived(id.slice(2));
 const grp = $derived((st.rev, store.g.groups[gid]));
 const members = $derived((st.rev, new Set(store.g.nodes.filter(n => groupChain(n.group).includes(gid)).map(n => n.id))));
 const kids = $derived((st.rev, Object.values(store.g.groups).filter(h => h.parent === gid).length));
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
  <div class="hd"><b>{grp.name}</b><small>{grp.slot ? 'part' : 'group'} · {members.size} nodes{kids ? ` · ${kids} parts` : ''}</small></div>
  {#if grp.slot}
   <!-- a part of a tree group: pick the species it comes from (Oak crown on a Pine trunk) -->
   <select class="nodrag" value={grp.ref} onchange={e => setRef(gid, e.currentTarget.value)} onpointerdown={e => e.stopPropagation()}>
    {#each /^house\d+\./.test(gid) ? STYLE_IDS : SPECIES_LIST as s (s)}<option value={s}>{s}</option>{/each}
   </select>
  {/if}
  {#each ports.ins as p (p.join('.'))}
   <div class="row"><Handle type="target" position={Position.Left} id={p.join('.')} style="background:{T[typeOf(p, false)]?.color}" /><span>{p.join('.')}</span></div>
  {/each}
  {#each ports.outs as p (p.join('.'))}
   <div class="row out"><span>{p.join('.')}</span><Handle type="source" position={Position.Right} id={p.join('.')} style="background:{T[typeOf(p, true)]?.color}" /></div>
  {/each}
  <div class="hint">double-click or Tab to open</div>
 </div>
{/if}

<style>
 .gc { min-width: 190px; background: #2b2a33; color: #dde; border: 1px dashed #8a85c4; border-radius: 7px; font-size: 11px; }
 .hd { display: flex; gap: 8px; align-items: baseline; padding: 5px 9px; background: #33313f; border-radius: 6px 6px 0 0; }
 .hd small { opacity: 0.5; }
 .row { position: relative; padding: 3px 9px; opacity: 0.85; }
 .out { text-align: right; }
 select { margin: 3px 9px; width: calc(100% - 18px); background: #1f2023; color: #dde; border: 1px solid #55505f; border-radius: 4px; font-size: 11px; }
 .hint { padding: 3px 9px 5px; font-size: 9px; opacity: 0.4; }
</style>
