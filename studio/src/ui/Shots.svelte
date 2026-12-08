<script>
  import { tick } from 'svelte';
  import { ui } from './bridge.svelte.js';
  let { shots, recall, update, del, rename, add } = $props();
  let ed = $state(-1);
  const list = $derived((ui.v, [...shots()]));
  const cls = e => e.target.classList;
  const click = (e, i) => cls(e).contains('x') ? del(i) : cls(e).contains('u') ? update(i) : ed === i || recall(i);
  async function edit(i, e) { const sp = e.currentTarget; ed = i; await tick(); sp.focus(); getSelection().selectAllChildren(sp); }
  function done(i, e) { const sp = e.currentTarget, n = sp.textContent.trim(); ed = -1; sp.textContent = n || list[i]?.name || ''; rename(i, n); }
</script>
<div id="shots">
  {#each list as s, i}
    <!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
    <div class="it" onclick={e => click(e, i)}><span title="Double-click to rename" contenteditable={ed === i} ondblclick={e => edit(i, e)} onblur={e => done(i, e)} onkeydown={e => { if (e.key === 'Enter') { e.preventDefault(); e.currentTarget.blur(); } }}>{s.name}</span><em>{i < 9 ? 'Alt ' + (i + 1) : ''}</em><b class="u" title="Update to the current camera">↻</b><b class="x" title="Delete">×</b></div>
  {/each}
</div>
<div class="pf"><button id="addShot" title="Save the current camera framing" onclick={add}>＋ Save shot</button></div>
