<script>
  import { ui } from './bridge.svelte.js';
</script>
<span id="stView">{ui.view}</span><span id="stXY">{ui.xy}</span><span id="stHint" class="grow">{ui.hint}</span>
