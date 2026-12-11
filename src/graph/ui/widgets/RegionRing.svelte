<script>
 // Region { cx, cz, rMin, rMax, a0, a1 (degrees), hMin, hMax }: top-down ring with two angle handles, drag the middle to rotate, a vertical bar for the height range,
 // and the softness (the node's `feather` param, when it has one) as a dashed edge with a drag handle.
 import { st, store, setParam } from '../store.svelte.js';
 import { nodeOf } from '../../core/graph.js';
 import { registry } from '../../core/registry.js';
 let { value, onchange, nodeId } = $props();
 const fdef = $derived(registry.get(nodeOf(store.g, nodeId)?.type)?.params.feather);
 const feather = $derived((st.pv, fdef ? (nodeOf(store.g, nodeId)?.params.feather ?? 0) : 0));
 const S = 90,
  C = S / 2,
  R = 40;
 let svg,
  mode = '',
  last = 0;
 const v = $derived(value ?? {});
 const rad = d => (d * Math.PI) / 180;
 const maxR = $derived(Math.max(1, v.rMax || 10) * 1.25);
 const pt = (a, r) => [C + Math.cos(rad(a)) * r, C - Math.sin(rad(a)) * r];
 const arc = $derived.by(() => {
  const a0 = v.a0 ?? 0,
   a1 = v.a1 ?? 360,
   ri = ((v.rMin || 0) / maxR) * R,
   ro = ((v.rMax || 10) / maxR) * R;
  if (a1 - a0 >= 359.9) return `M${C - ro},${C}a${ro},${ro} 0 1 0 ${2 * ro},0a${ro},${ro} 0 1 0 ${-2 * ro},0M${C - ri},${C}a${ri},${ri} 0 1 1 ${2 * ri},0a${ri},${ri} 0 1 1 ${-2 * ri},0`;
  const big = a1 - a0 > 180 ? 1 : 0,
   [x0, y0] = pt(a0, ro),
   [x1, y1] = pt(a1, ro),
   [x2, y2] = pt(a1, ri),
   [x3, y3] = pt(a0, ri);
  return `M${x0},${y0}A${ro},${ro} 0 ${big} 0 ${x1},${y1}L${x2},${y2}A${ri},${ri} 0 ${big} 1 ${x3},${y3}Z`;
 });
 const set = o => onchange({ ...v, ...o });
 const inf = x => !Number.isFinite(x) || Math.abs(x) > 1e5;
 const hLo = $derived(inf(v.hMin) || inf(v.hMax) ? -20 : Math.min(0, v.hMin ?? 0)),
  hHi = $derived(inf(v.hMin) || inf(v.hMax) ? 200 : Math.max(1, v.hMax ?? 100) * 1.25);
 const hy = h => S - 4 - ((Math.min(Math.max(h, hLo), hHi) - hLo) / (hHi - hLo)) * (S - 8);
 const hOf = y => Math.round(hLo + ((S - 4 - y) / (S - 8)) * (hHi - hLo));
 const ro = $derived(((v.rMax || 10) / maxR) * R),
  ri = $derived(((v.rMin || 0) / maxR) * R),
  fo = $derived(Math.min(R + 3, ro + (feather / maxR) * R));
 const ang = e => {
  const r = svg.getBoundingClientRect();
  return (Math.atan2(-(e.clientY - r.top - r.height / 2), e.clientX - r.left - r.width / 2) * 180) / Math.PI;
 };
 function down(e, m) {
  e.stopPropagation();
  e.currentTarget.setPointerCapture(e.pointerId);
  mode = m;
  last = ang(e);
 }
 let bar;
 const barY = e => e.clientY - bar.getBoundingClientRect().top;
 function move(e) {
  if (!mode) return;
  if (mode === 'hMin' || mode === 'hMax') {
   const h = hOf((barY(e) / bar.getBoundingClientRect().height) * S);
   return set(mode === 'hMin' ? { hMin: Math.min(h, (inf(v.hMax) ? 1e9 : v.hMax) - 1) } : { hMax: Math.max(h, (inf(v.hMin) ? -1e9 : v.hMin) + 1) });
  }
  if (mode === 'soft') {
   const r = svg.getBoundingClientRect(),
    d = Math.hypot(e.clientX - r.left - r.width / 2, e.clientY - r.top - r.height / 2) * (S / r.width);
   return setParam(nodeId, 'feather', Math.max(0, Math.min(fdef.max ?? 50, +(((d - ro) / R) * maxR).toFixed(1))));
  }
  const a = ang(e),
   norm = x => ((x % 360) + 360) % 360;
  if (mode === 'a0') set({ a0: Math.round(Math.min(norm(a), (v.a1 ?? 360) - 1)) });
  else if (mode === 'a1') set({ a1: Math.round(Math.max(norm(a), (v.a0 ?? 0) + 1)) });
  else {
   const d = a - last;
   last = a;
   set({ a0: Math.round((v.a0 ?? 0) + d), a1: Math.round((v.a1 ?? 360) + d) });
  }
 }
 const num = (k, x) => set({ [k]: +x });
</script>

<div class="wRg nodrag nowheel">
 <!-- svelte-ignore a11y_no_static_element_interactions -->
 <svg bind:this={svg} viewBox="0 0 {S} {S}" onpointermove={move} onpointerup={() => (mode = '')}>
  <circle cx={C} cy={C} r={R} fill="#1a1c1e" stroke="#3a3d40" />
  <path d={arc} fill="#7986cb55" stroke="#7986cb" fill-rule="evenodd" onpointerdown={e => down(e, 'mid')} />
  {#if fdef && feather > 0}
   <circle cx={C} cy={C} r={fo} fill="none" stroke="#7986cb" stroke-dasharray="2 2" opacity="0.7" />
   {#if ri > 0}<circle cx={C} cy={C} r={Math.max(0, ri - (feather / maxR) * R)} fill="none" stroke="#7986cb" stroke-dasharray="2 2" opacity="0.5" />{/if}
  {/if}
  {#if fdef}<rect x={C + fo - 3} y={C - 3} width="6" height="6" fill="#fc4" onpointerdown={e => down(e, 'soft')}><title>Softness {feather} m</title></rect>{/if}
  {#each ['a0', 'a1'] as k}
   {@const [x, y] = pt(v[k] ?? (k === 'a0' ? 0 : 360), R)}
   <circle cx={x} cy={y} r="5" fill="#7986cb" onpointerdown={e => down(e, k)} />
  {/each}
 </svg>
 <!-- svelte-ignore a11y_no_static_element_interactions -->
 <svg bind:this={bar} class="bar" viewBox="0 0 14 {S}" onpointermove={move} onpointerup={() => (mode = '')}>
  <rect x="5" y="4" width="4" height={S - 8} fill="#1a1c1e" stroke="#3a3d40" />
  <rect x="5" y={hy(inf(v.hMax) ? hHi : v.hMax)} width="4" height={Math.max(1, hy(inf(v.hMin) ? hLo : v.hMin) - hy(inf(v.hMax) ? hHi : v.hMax))} fill="#7986cb88" />
  <rect x="2" y={hy(inf(v.hMax) ? hHi : v.hMax) - 2} width="10" height="4" rx="1" fill="#7986cb" onpointerdown={e => down(e, 'hMax')}><title>Max height {v.hMax}</title></rect>
  <rect x="2" y={hy(inf(v.hMin) ? hLo : v.hMin) - 2} width="10" height="4" rx="1" fill="#7986cb" onpointerdown={e => down(e, 'hMin')}><title>Min height {v.hMin}</title></rect>
 </svg>
 <div class="g">
  <label>r<input type="number" value={v.rMin} onchange={e => num('rMin', e.currentTarget.value)} /><input type="number" value={v.rMax} onchange={e => num('rMax', e.currentTarget.value)} /></label>
  <label>h<input type="number" value={v.hMin} onchange={e => num('hMin', e.currentTarget.value)} /><input type="number" value={v.hMax} onchange={e => num('hMax', e.currentTarget.value)} /></label>
  <label>°<input type="number" value={v.a0} onchange={e => num('a0', e.currentTarget.value)} /><input type="number" value={v.a1} onchange={e => num('a1', e.currentTarget.value)} /></label>
 </div>
</div>

<style>
 .wRg { display: flex; gap: 6px; align-items: center; }
 svg { width: 90px; height: 90px; touch-action: none; flex: none; }
 svg.bar { width: 14px; }
 path, circle { cursor: grab; }
 .g { display: grid; gap: 2px; font-size: 10px; }
 label { display: flex; gap: 2px; align-items: center; }
 input { width: 40px; background: #1a1c1e; color: inherit; border: 1px solid #3a3d40; border-radius: 3px; font-size: 10px; padding: 0 2px; }
</style>
