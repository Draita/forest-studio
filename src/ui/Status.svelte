<script>
  import { ui } from './bridge.svelte.js';
</script>
<span id="stView">{ui.view}</span><span id="stXY">{ui.xy}</span><span id="stHint" class="grow">{ui.hint}</span>{#if ui.warn.length}<span id="stWarn" title={ui.warn.join('\n')}>⚠ {ui.warn.length === 1 ? ui.warn[0].split(':')[0] : ui.warn.length + ' realism warnings'}</span>{/if}
