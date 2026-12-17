<script>
 // Paint mask stub: the button emits 'fs-graph-paint' { nodeId, param }; the brush tools paint into the selected node (phase 2).
 let { nodeId, name } = $props();
 const go = () => dispatchEvent(new CustomEvent('fs-graph-paint', { detail: { nodeId, param: name } }));
</script>

<button class="nodrag" onclick={go}>Paint mask</button>

<style>
 button { background: #2c2a38; color: #bbf; border: 1px solid #7986cb; border-radius: 3px; font-size: 11px; padding: 1px 6px; cursor: pointer; }
</style>
