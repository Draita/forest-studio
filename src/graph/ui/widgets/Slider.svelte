<script>
 // Number param: range + number box. p = param descriptor { min, max, step, unit, int }; a param stored in radians (labels.js isRad) is shown in degrees
 import { isRad, unitOf, radToDeg } from '../../labels.js';
 let { value, p, name, onchange } = $props();
 const k = $derived(isRad(name, p) ? radToDeg : 1);
 const lo = $derived(p.min * k);
 const hi = $derived(p.max * k);
 const stp = $derived((p.step || 0.01) * k);
 const shown = $derived(k === 1 ? value : Math.round(value * k * 100) / 100);
 const set = v => {
  v = Math.min(hi, Math.max(lo, +v)) / k;
  if (Number.isFinite(v)) onchange(p.int ? Math.round(v) : v);
 };
 /* a drag fires input faster than a frame: send one value per animation frame (the last wins); release / the number box send at once */
 let raf = 0,
  last = null;
 const send = () => {
  cancelAnimationFrame(raf);
  raf = 0;
  if (last !== null) (set(last), (last = null));
 };
 const drag = v => {
  last = v;
  raf ||= requestAnimationFrame(send);
 };
</script>

<div class="wSl nodrag nowheel">
 <input type="range" min={lo} max={hi} step={stp} value={shown} oninput={e => drag(e.currentTarget.value)} onchange={send} />
 <input type="number" min={lo} max={hi} step={stp} value={shown} onchange={e => set(e.currentTarget.value)} />
 {#if unitOf(name, p)}<i>{unitOf(name, p)}</i>{/if}
</div>

<style>
 .wSl { display: flex; align-items: center; gap: 4px; min-width: 0; flex: 1; }
 input[type='range'] { flex: 1; min-width: 40px; accent-color: #7ab; }
 input[type='number'] { width: 52px; background: #1a1c1e; color: inherit; border: 1px solid #3a3d40; border-radius: 3px; font-size: 11px; padding: 1px 3px; }
 i { font-size: 10px; opacity: 0.6; font-style: normal; }
</style>
