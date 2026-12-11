<script>
 let { value, onchange } = $props();
</script>

<span class="wCo nodrag"><input type="color" {value} oninput={e => onchange(e.currentTarget.value)} /><code>{value}</code></span>

<style>
 .wCo { display: flex; align-items: center; gap: 6px; }
 input { width: 34px; height: 20px; padding: 0; border: 1px solid #3a3d40; background: none; }
 code { font-size: 10px; opacity: 0.7; }
</style>
