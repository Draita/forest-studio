<script>
 let { value, onchange } = $props();
</script>

<input class="nodrag" type="checkbox" checked={!!value} onchange={e => onchange(e.currentTarget.checked)} />
