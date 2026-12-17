<script>
 // Curve1D param { pts: [[x, y]...] } over 0..1. Drag a point, double-click empty space to add one, double-click a point to remove it.
 let { value, onchange } = $props();
 const W = 150,
  H = 70;
 let svg,
  drag = -1;
 const pts = $derived(value?.pts?.length ? value.pts : [[0, 0], [1, 1]]);
 const px = ([x, y]) => `${x * W},${(1 - y) * H}`;
 const at = e => {
  const r = svg.getBoundingClientRect();
  return [Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)), Math.min(1, Math.max(0, 1 - (e.clientY - r.top) / r.height))];
 };
 const put = p => onchange({ pts: p.map(q => [+q[0].toFixed(4), +q[1].toFixed(4)]) });
 function move(e) {
  if (drag < 0) return;
  const q = pts.map(a => [...a]),
   [x, y] = at(e);
  q[drag] = [drag === 0 ? 0 : drag === q.length - 1 ? 1 : Math.min(q[drag + 1][0], Math.max(q[drag - 1][0], x)), y];
  put(q);
 }
 function add(e) {
  const [x, y] = at(e),
   q = pts.map(a => [...a]);
  q.push([x, y]);
  put(q.sort((a, b) => a[0] - b[0]));
 }
 const del = i => i > 0 && i < pts.length - 1 && put(pts.filter((_, j) => j !== i));
</script>

<!-- svelte-ignore a11y_no_static_element_interactions -->
<svg class="wCu nodrag nowheel" bind:this={svg} viewBox="0 0 {W} {H}" onpointermove={move} onpointerup={() => (drag = -1)} onpointerleave={() => (drag = -1)} ondblclick={add}>
 <rect width={W} height={H} fill="#1a1c1e" stroke="#3a3d40" />
 <polyline points={pts.map(px).join(' ')} fill="none" stroke="#ffd54f" stroke-width="1.5" />
 {#each pts as q, i}
  <circle cx={q[0] * W} cy={(1 - q[1]) * H} r="4.5" fill="#ffd54f" onpointerdown={e => (e.stopPropagation(), e.currentTarget.setPointerCapture(e.pointerId), (drag = i))} ondblclick={e => (e.stopPropagation(), del(i))} />
 {/each}
</svg>

<style>
 .wCu { width: 100%; max-width: 190px; height: 70px; touch-action: none; }
 circle { cursor: grab; }
</style>
