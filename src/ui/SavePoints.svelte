<script>
  import { ui } from './bridge.svelte.js';
  let { restore, del, add, fresh } = $props();
  let name = $state('');
  const when = t => new Date(t).toLocaleString([], { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
</script>
<svelte:window onkeydown={e => { if (ui.sp && e.key === 'Escape') ui.sp = false; }} />
{#if ui.sp}
  <!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
  <div id="spD" onclick={e => e.target === e.currentTarget && (ui.sp = false)}>
    <div class="dlg">
      <h5>Save points <b class="x" title="Close (Esc)" onclick={() => ui.sp = false}>×</b></h5>
      <form class="pf" onsubmit={e => { e.preventDefault(); add(name.trim()); name = ''; }}><input bind:value={name} placeholder="Name for a new save point"><button>＋ Save point</button></form>
      <div class="spl">
        {#each ui.saves as s (s.id)}
          <div class="it" title="Restore this save point" onclick={() => restore(s.id)}>{#if s.thumb}<img src={s.thumb} alt="">{:else}<i></i>{/if}<span>{s.name}<em>{s.auto ? 'Autosave' : 'Save point'} · {when(s.t)}</em></span><b class="x" title="Delete" onclick={e => { e.stopPropagation(); del(s.id); }}>×</b></div>
        {:else}<p>No save points yet. Changes are autosaved as you work.</p>{/each}
      </div>
    </div>
  </div>
{/if}
{#if ui.toast}
  <!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
  <div id="spT"><span>{ui.toast.t}</span>{#if ui.toast.fresh}<button onclick={fresh}>Start fresh</button><button onclick={() => { ui.sp = true; ui.toast = null; }}>Save points…</button>{/if}<b class="x" onclick={() => ui.toast = null}>×</b></div>
{/if}
