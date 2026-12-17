<script>
 let { value, p, onchange } = $props();
</script>

<select class="nodrag nowheel" {value} onchange={e => onchange(e.currentTarget.value)}>
 {#each p.options as o}<option value={o}>{o}</option>{/each}
</select>

<style>
 select { flex: 1; min-width: 0; background: #1a1c1e; color: inherit; border: 1px solid #3a3d40; border-radius: 3px; font-size: 11px; padding: 1px 3px; }
</style>
