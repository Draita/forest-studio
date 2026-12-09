<script>
  import { ui } from './bridge.svelte.js';
</script>
{#if ui.toast}
  <!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
  <div id="spT"><span>{ui.toast.t}</span><b class="x" onclick={() => ui.toast = null}>×</b></div>
{/if}
