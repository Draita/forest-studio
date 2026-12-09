<script>
  import { ui } from './bridge.svelte.js';
  let { anim, A, addKey, delKey, setup, render, cancel } = $props();
  let open = $state(false), samples = $state(8), fmt = $state('webm');
  const a = $derived((ui.v, { ...A(), keys: [...A().keys] })), pct = t => a.dur ? t / a.dur * 100 : 0;
  const clock = $derived(`${Math.floor(a.t / 60)}:${(a.t % 60).toFixed(2).padStart(5, '0')} · f ${Math.round(a.t * a.fps)}`);
</script>
<div class="tlp">
  <div class="tlh">
    <!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
    <b onclick={() => open = !open} title="Animation timeline">{open ? '▾' : '▸'} Timeline</b>
    {#if open}
      <button title="To start" onclick={() => anim.set(0)}>⏮</button>
      <button title="Play / pause at the scene fps" onclick={() => anim.playing ? anim.pause() : anim.play()}>{(ui.v, anim.playing) ? '⏸' : '▶'}</button>
      <span class="tlt">{clock}</span><span class="grow"></span>
      <label class="tlg">Duration <input type="number" min=".5" max="600" step=".5" value={a.dur} onchange={e => setup('dur', e.target.value)} /> s</label>
      <label class="tlg">FPS <input type="number" min="1" max="60" value={a.fps} onchange={e => setup('fps', e.target.value)} /></label>
    {/if}
  </div>
  {#if open}
    <div class="tlb">
      <div class="tlr">
        <input type="range" min="0" max={a.dur} step={1 / a.fps} value={a.t} oninput={e => { anim.pause(); anim.set(+e.target.value); }} />
        {#each a.keys as k}<!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions --><i style="left:{pct(k.t)}%" title="Camera key at {k.t.toFixed(2)} s" onclick={() => { anim.pause(); anim.set(k.t); }}></i>{/each}
      </div>
      <button title="Store the current camera (position, target, focal, focus) as a key at this time" onclick={addKey}>◆ Add key</button>
      <button title="Delete the camera key at this time" onclick={delKey} disabled={!a.keys.some(k => Math.abs(k.t - a.t) <= 1 / a.fps - 1e-6)}>Delete key</button>
    </div>
    <div class="tlb">
      {#if ui.tl}
        <span class="tlt" style="min-width:0">{ui.tl.m ?? `Rendering frame ${ui.tl.i + 1} / ${ui.tl.n}`}</span>
        <button onclick={cancel}>Cancel</button>
      {:else}
        <label class="tlg">Samples / frame <input type="number" min="1" max="4096" bind:value={samples} /></label>
        <select bind:value={fmt} title="Output"><option value="webm">WebM video</option><option value="zip">PNG sequence (zip)</option></select>
        <button title="Path-trace every frame to the sample count, denoise, and download" onclick={() => render({ samples, fmt })}>Render animation</button>
        <span class="tlt" style="min-width:0">{Math.max(1, Math.round(a.dur * a.fps))} frames · {a.keys.length} key{a.keys.length === 1 ? '' : 's'}</span>
      {/if}
    </div>
  {/if}
</div>
