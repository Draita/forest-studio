<script>
 // One node, built only from its defineNode() definition: sockets become handles, parameters become the widget their helper names.
 import { onDestroy } from 'svelte';
 import { Handle, Position } from '@xyflow/svelte';
 import { T } from '../core/types.js';
 import { nodeOf, isLinked } from '../core/graph.js';
 import { st, store, setParam, run, layerOf, layerVisible } from './store.svelte.js';
 import { registry } from '../core/registry.js';
 import { fieldPreview } from './FieldPreview.js';
 import { peek } from './store.svelte.js';
 import Slider from './widgets/Slider.svelte';
 import Enum from './widgets/Enum.svelte';
 import Toggle from './widgets/Toggle.svelte';
 import Color from './widgets/Color.svelte';
 import CurveEditor from './widgets/CurveEditor.svelte';
 import RegionRing from './widgets/RegionRing.svelte';
 import StrokeDraw from './widgets/StrokeDraw.svelte';
 import PaintMask from './widgets/PaintMask.svelte';
 import AssetPicker from './widgets/AssetPicker.svelte';
 import Thumb from './widgets/Thumb.svelte';
 import { hasViz, vizShown, vizToggle, vizOf, hasDrag, vizDrag } from './viz/index.js';
 import { labelOf } from '../labels.js';

 let { id, selected = false } = $props();
 let thumb = $state(false);
 let vz = $state(0);
 const showViz = $derived((vz, node && vizShown(node.type)));
 const sketch = $derived(showViz ? vizOf(node.type, vals) : '');
 const W = { slider: Slider, select: Enum, toggle: Toggle, color: Color, draw: StrokeDraw, curve: CurveEditor, ring: RegionRing, picker: AssetPicker, paint: PaintMask };
 const node = $derived((st.pv, nodeOf(store.g, id)));
 /* a fresh copy of the params on every change: the node object is mutated in place, so the widgets would never see an undo */
 const vals = $derived((st.pv, { ...nodeOf(store.g, id)?.params }));
 const def = $derived(node && registry.get(node.type));
 const lay = $derived(def && layerOf(def.domain));
 const dim = $derived(lay && !layerVisible(lay));
 const col = n => T[n]?.color ?? '#888';
 const exposed = name => (st.pv, store.g.exposed.some(e => e.node === id && e.param === name));
 const toggleExpose = name => run({ op: 'expose', node: id, param: name, label: exposed(name) ? null : `${def.title}: ${labelOf(node.type, name, def.params[name])}` }, false);
 const linked = name => (st.pv, isLinked(store.g, id, name));
 const hover = (sock, on) => {
  if (!on) return fieldPreview.hide();
  try {
   const v = peek(id, sock);
   if (v) fieldPreview.show(v);
  } catch (e) {
   console.warn('field preview', e);
  }
 };
 onDestroy(() => fieldPreview.hide());
 /* drag in the sketch (viz drag): params from the press, in viewBox units */
 let dg = null;
 const vbPt = (sv, e) => { const q = new DOMPoint(e.clientX, e.clientY).matrixTransform(sv.getScreenCTM().inverse()); return [q.x, q.y]; };
 let vsv = $state(null);
 $effect(() => {
  const sv = vsv;
  if (!sv) return;
  const up = () => (dg = null);
  /* direct listeners: Svelte delegates pointer events to the root, and the flow canvas stops them on the way */
  sv.addEventListener('pointerdown', vzDown);
  sv.addEventListener('pointermove', vzMove);
  sv.addEventListener('pointerup', up);
  sv.addEventListener('pointercancel', up);
  return () => (sv.removeEventListener('pointerdown', vzDown), sv.removeEventListener('pointermove', vzMove), sv.removeEventListener('pointerup', up), sv.removeEventListener('pointercancel', up));
 });
 const vzDown = e => {
  if (!hasDrag(node.type)) return;
  e.stopPropagation();
  e.currentTarget.setPointerCapture(e.pointerId);
  dg = { p: { ...vals }, at: vbPt(e.currentTarget, e) };
 };
 const vzMove = e => {
  if (!dg) return;
  const patch = vizDrag(node.type, dg.p, ...vbPt(e.currentTarget, e), ...dg.at);
  for (const k in patch || {}) patch[k] !== vals[k] && setParam(id, k, patch[k]);
 };
</script>

{#if node}
 <div class="card" class:sel={selected} class:dim style="--dc:{def ? col(Object.values(def.outs)[0]?.id) : '#a55'}">
  <div class="hd" title={node.type}>
   <b>{def?.title ?? node.type}</b>
   <small>{def?.domain ?? '?'}</small>
   {#if def}<em title="cost tier">{def.cost}</em>{/if}
   {#if def && Object.keys(def.outs).length}<button class="pin nodrag" class:on={thumb} title="Output thumbnail, instance count and budget share (runs the graph once more)" onclick={() => (thumb = !thumb)}>▣</button>{/if}
   {#if def && hasViz(node.type)}<button class="pin nodrag" class:on={showViz} title="Sketch of the settings" onclick={() => (vizToggle(node.type), vz++)}>◩</button>{/if}
  </div>
  {#if sketch}<svg class="viz" class:nodrag={hasDrag(node.type)} class:drg={hasDrag(node.type)} viewBox="0 0 200 80" preserveAspectRatio="xMidYMid meet" role="presentation" bind:this={vsv}>{@html sketch}</svg>{/if}
  {#if def && thumb}<Thumb {id} {def} />{/if}
  {#if !def}
   <div class="row err">unknown node type {node.type}</div>
  {:else}
   {#each Object.values(def.ins) as inp (inp.name)}
    <div class="row">
     {#if inp.param}
      {#if inp.desc.socketable}<Handle type="target" position={Position.Left} id={inp.name} style="background:{col(inp.type)}" />{/if}
      <span class="lb" title={inp.name}>{labelOf(node.type, inp.name, inp.desc)}</span>
      {#if linked(inp.name)}
       <span class="lk">linked</span>
      {:else}
       {@const Wd = W[inp.desc.widget]}
       {#if Wd}<Wd value={vals[inp.name]} p={inp.desc} nodeId={id} name={inp.name} onchange={v => setParam(id, inp.name, v)} />{/if}
      {/if}
      <button class="pin nodrag" class:on={exposed(inp.name)} title="Expose in the quick panel" onclick={() => toggleExpose(inp.name)}>◆</button>
     {:else}
      <Handle type="target" position={Position.Left} id={inp.name} style="background:{col(inp.type)}" />
      <span class="lb">{inp.name}</span><small>{inp.type}</small>
     {/if}
    </div>
   {/each}
   {#each Object.entries(def.outs) as [name, t] (name)}
    <!-- svelte-ignore a11y_no_static_element_interactions -->
    <div class="row out" onpointerenter={() => (t.id === 'Field' || t.id === 'Mask') && hover(name, true)} onpointerleave={() => hover(name, false)}>
     <small>{t.id}</small><span class="lb">{name}</span>
     <Handle type="source" position={Position.Right} id={name} style="background:{col(t.id)}" />
    </div>
   {/each}
  {/if}
 </div>
{/if}

<style>
 .card { min-width: 210px; background: #26292c; color: #dde; border: 1px solid #3a3d40; border-left: 4px solid var(--dc); border-radius: 5px; font-size: 11px; box-shadow: 0 2px 8px #0006; }
 .card.sel { border-color: #7ab; box-shadow: 0 0 0 1px #7ab, 0 2px 8px #0006; }
 .card.dim { opacity: 0.45; }
 .hd { display: flex; align-items: baseline; gap: 6px; padding: 4px 8px; background: #2f3336; border-radius: 4px 4px 0 0; }
 .hd b { font-size: 12px; }
 .hd small { opacity: 0.55; flex: 1; }
 .hd em { font-style: normal; font-size: 9px; padding: 0 4px; border: 1px solid #555; border-radius: 6px; opacity: 0.7; }
 .row { position: relative; display: flex; align-items: center; gap: 6px; padding: 3px 8px; min-height: 20px; }
 .row.out { justify-content: flex-end; }
 .row.err { color: #f88; }
 .lb { opacity: 0.8; min-width: 38px; }
 small { opacity: 0.45; font-size: 9px; }
 .lk { opacity: 0.5; font-style: italic; flex: 1; }
 .pin { margin-left: auto; background: none; border: 0; color: #666; font-size: 9px; cursor: pointer; padding: 0 2px; }
 .pin.on { color: #fc4; }
 .viz.drg { cursor: ns-resize; touch-action: none; }
 .viz { display: block; width: 100%; height: 80px; background: #1b1d1f; border-bottom: 1px solid #333; }
</style>
