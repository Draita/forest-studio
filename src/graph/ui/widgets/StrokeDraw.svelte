<script>
 // Stroke param stub: the button emits a window event 'fs-graph-stroke' { nodeId, param }; the viewport overlay (phase 3) listens, draws, and writes { pts } back with setParam.
 let { value, nodeId, name } = $props();
 const go = () => dispatchEvent(new CustomEvent('fs-graph-stroke', { detail: { nodeId, param: name } }));
</script>

<button class="nodrag" onclick={go}>Draw stroke</button><span>{value?.pts?.length ?? 0} pts</span>

<style>
 button { background: #26363a; color: #7fd; border: 1px solid #26a69a; border-radius: 3px; font-size: 11px; padding: 1px 6px; cursor: pointer; }
 span { font-size: 10px; opacity: 0.6; margin-left: 6px; }
</style>
