<script>
 // Number param: range + number box. p = param descriptor { min, max, step, unit, int }
 let { value, p, onchange } = $props();
 const set = v => {
  v = Math.min(p.max, Math.max(p.min, +v));
  if (Number.isFinite(v)) onchange(p.int ? Math.round(v) : v);
 };
</script>

<div class="wSl nodrag nowheel">
 <input type="range" min={p.min} max={p.max} step={p.step || 0.01} {value} oninput={e => set(e.currentTarget.value)} />
 <input type="number" min={p.min} max={p.max} step={p.step || 0.01} {value} onchange={e => set(e.currentTarget.value)} />
 {#if p.unit}<i>{p.unit}</i>{/if}
</div>

<style>
 .wSl { display: flex; align-items: center; gap: 4px; min-width: 0; flex: 1; }
 input[type='range'] { flex: 1; min-width: 40px; accent-color: #7ab; }
 input[type='number'] { width: 52px; background: #1a1c1e; color: inherit; border: 1px solid #3a3d40; border-radius: 3px; font-size: 11px; padding: 1px 3px; }
 i { font-size: 10px; opacity: 0.6; font-style: normal; }
</style>
