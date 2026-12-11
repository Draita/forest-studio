<script>
 // Region { cx, cz, rMin, rMax, a0, a1 (degrees), hMin, hMax }: top-down ring with two angle handles, drag the middle to rotate, plus the height range.
 let { value, onchange } = $props();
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
 function move(e) {
  if (!mode) return;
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
  {#each ['a0', 'a1'] as k}
   {@const [x, y] = pt(v[k] ?? (k === 'a0' ? 0 : 360), R)}
   <circle cx={x} cy={y} r="5" fill="#7986cb" onpointerdown={e => down(e, k)} />
  {/each}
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
 path, circle { cursor: grab; }
 .g { display: grid; gap: 2px; font-size: 10px; }
 label { display: flex; gap: 2px; align-items: center; }
 input { width: 40px; background: #1a1c1e; color: inherit; border: 1px solid #3a3d40; border-radius: 3px; font-size: 10px; padding: 0 2px; }
</style>
