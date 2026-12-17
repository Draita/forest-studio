<script>
 // Output thumbnail of a node card: a Field / Mask as a heat map, Points and Curves as a top-down scatter, a Geometry as its footprint with the bounds;
 // plus the instance count and the node's share of the instance budget. Evaluated lazily (the card's ▣ button) and debounced, because the graph runs a second time for it.
 import { st, peekNode } from '../store.svelte.js';
 import { heat } from '../FieldPreview.js';

 let { id, def } = $props();
 const Z = 72;
 let cv,
  info = $state(null),
  t = 0;

 function paint(out) {
  const ctx = cv.getContext('2d'),
   im = ctx.createImageData(Z, Z),
   d = im.data;
  d.fill(0);
  for (let i = 3; i < d.length; i += 4) d[i] = 255;
  const put = (x, y, r, g, b) => {
   x |= 0;
   y |= 0;
   if (x < 0 || y < 0 || x >= Z || y >= Z) return;
   const o = (y * Z + x) * 4;
   d[o] = r;
   d[o + 1] = g;
   d[o + 2] = b;
  };
  let n = 0,
   note = '';
  const dots = (P, stride, count) => {
   let x0 = Infinity,
    x1 = -Infinity,
    z0 = Infinity,
    z1 = -Infinity;
   const step = Math.max(1, Math.floor(count / 4000));
   for (let k = 0; k < count; k += step) {
    const x = P[k * stride],
     z = P[k * stride + 2];
    if (x < x0) x0 = x;
    if (x > x1) x1 = x;
    if (z < z0) z0 = z;
    if (z > z1) z1 = z;
   }
   const s = (Z - 4) / Math.max(x1 - x0, z1 - z0, 1e-6);
   for (let k = 0; k < count; k += step) put(2 + (P[k * stride] - x0) * s, 2 + (P[k * stride + 2] - z0) * s, 120, 230, 160);
   note = `${(x1 - x0).toFixed(1)} x ${(z1 - z0).toFixed(1)} m`;
  };
  for (const [name, v] of Object.entries(out)) {
   if (!v || typeof v !== 'object') continue;
   if (typeof v.sample === 'function' && v.nx) {
    /* Field / Mask */
    let lo = Infinity,
     hi = -Infinity;
    const g = new Float32Array(Z * Z);
    for (let y = 0; y < Z; y++)
     for (let x = 0; x < Z; x++) {
      const q = v.get(Math.floor((x / Z) * v.nx), Math.floor((y / Z) * v.nz));
      g[y * Z + x] = q;
      if (Number.isFinite(q)) (lo = Math.min(lo, q)), (hi = Math.max(hi, q));
     }
    for (let k = 0; k < g.length; k++) {
     const [r, gg, b] = heat((g[k] - lo) / (hi - lo || 1));
     put(k % Z, Math.floor(k / Z), r, gg, b);
    }
    n = v.nx * v.nz;
    note = `${name} ${lo.toFixed(2)}..${hi.toFixed(2)}`;
    break;
   }
   if (v.P && v.n != null) {
    dots(v.P, 3, v.n);
    n = v.n;
    break;
   }
   if (v.P && v.count != null) {
    dots(v.P, 3, v.P.length / 3);
    n = v.count;
    break;
   }
   if (v.position) {
    const a = v.position.array ?? v.position;
    dots(a, 3, Math.floor(a.length / 3));
    n = Math.floor(a.length / 3);
    break;
   }
  }
  ctx.putImageData(im, 0, 0);
  return { n, note };
 }
 function update() {
  const r = peekNode(id);
  if (!r || !cv) return (info = null);
  const { n, note } = paint(r.out);
  info = { n, note, share: r.total ? r.used / r.total : 0, used: r.used };
 }
 $effect(() => {
  st.pv;
  clearTimeout(t);
  t = setTimeout(update, 450);
  return () => clearTimeout(t);
 });
</script>

<div class="th nodrag">
 <canvas bind:this={cv} width={Z} height={Z}></canvas>
 <div class="tx">
  {#if info}
   <span title="cells / points / curves / vertices of the first output">{info.n.toLocaleString()} {def.outs && Object.values(def.outs)[0]?.id === 'Field' ? 'cells' : 'items'}</span>
   {#if info.used}<span title="instances this node took from the budget">{info.used.toLocaleString()} inst · {(info.share * 100).toFixed(1)}% budget</span>{/if}
   <span>{info.note}</span>
  {:else}<span>no output</span>{/if}
 </div>
</div>

<style>
 .th { display: flex; gap: 6px; padding: 3px 8px 5px; align-items: flex-start; }
 canvas { width: 72px; height: 72px; background: #111; border: 1px solid #3a3d40; image-rendering: pixelated; flex: none; }
 .tx { display: flex; flex-direction: column; gap: 1px; font-size: 10px; opacity: 0.75; min-width: 0; }
</style>
