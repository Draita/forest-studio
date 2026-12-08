import { defineConfig } from 'vite';
import { svelte } from '@sveltejs/vite-plugin-svelte';
import { viteSingleFile } from 'vite-plugin-singlefile';
import { readFileSync } from 'node:fs';

// three.js, the path tracer and friends stay on the CDN through the page's importmap,
// so dev and build leave these bare imports untouched
const CDN = /^(three|three-mesh-bvh|gpt|@dgreenheck\/ez-tree|lil-gui|simplex-noise|oidn-webgpu)(\/|$)/;
// (the dev server can't leave a bare import alone, so there it points at the importmap's URL)
const MAP = JSON.parse(readFileSync('studio/index.html', 'utf8').match(/<script type="importmap">([\s\S]*?)<\/script>/)[1]).imports;
const url = id => MAP[id] ?? Object.entries(MAP).filter(([k]) => k.endsWith('/') && id.startsWith(k)).map(([k, v]) => v + id.slice(k.length))[0];
let dev = false;
const cdn = { name: 'importmap-cdn', enforce: 'pre', configResolved: c => { dev = c.command === 'serve'; }, resolveId: id => CDN.test(id) ? { id: dev ? url(id) ?? id : id, external: true } : null };

export default defineConfig({
  root: 'studio',
  plugins: [cdn, svelte(), viteSingleFile()],
  optimizeDeps: { exclude: ['three', 'three-mesh-bvh', 'lil-gui', 'simplex-noise', 'oidn-webgpu', '@dgreenheck/ez-tree'], noDiscovery: true },
  build: { outDir: '../build', emptyOutDir: true, target: 'es2022', rollupOptions: { external: id => CDN.test(id) } },
});
