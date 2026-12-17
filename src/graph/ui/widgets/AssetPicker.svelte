<script>
 // Asset param { ref, params }: a reference to an asset graph. Free text plus a datalist of known asset node ids.
 import { registry } from '../../core/registry.js';
 let { value, onchange } = $props();
 const known = registry.list().filter(d => d.id.startsWith('asset.')).map(d => d.id);
</script>

<input class="nodrag" list="fsAssets" value={value?.ref ?? ''} placeholder="asset ref" onchange={e => onchange({ ...(value ?? { params: {} }), ref: e.currentTarget.value })} />
<datalist id="fsAssets">{#each known as k}<option value={k}></option>{/each}</datalist>

<style>
 input { flex: 1; min-width: 0; background: #1a1c1e; color: inherit; border: 1px solid #3a3d40; border-radius: 3px; font-size: 11px; padding: 1px 3px; }
</style>
