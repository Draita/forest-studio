import { defineConfig } from 'vite';
import { svelte } from '@sveltejs/vite-plugin-svelte';
import { viteSingleFile } from 'vite-plugin-singlefile';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

// three.js, the path tracer and friends stay on the CDN through the page's importmap,
// so dev and build leave these bare imports untouched
const CDN = /^(three|three-mesh-bvh|gpt|@dgreenheck\/ez-tree|lil-gui|simplex-noise|oidn-webgpu)(\/|$)/;
// (the dev server can't leave a bare import alone, so there it points at the importmap's URL)
const MAP = JSON.parse(readFileSync('index.html', 'utf8').match(/<script type="importmap">([\s\S]*?)<\/script>/)[1]).imports;
const url = id => MAP[id] ?? Object.entries(MAP).filter(([k]) => k.endsWith('/') && id.startsWith(k)).map(([k, v]) => v + id.slice(k.length))[0];
let dev = false;
// the build inlines the local path tracer (gpt/ -> vendor/gpt), since file:// pages can't load local module files; CDN imports still work there
const cdn = { name: 'importmap-cdn', enforce: 'pre', configResolved: c => { dev = c.command === 'serve'; }, resolveId: id => !dev && id.startsWith('gpt/') ? resolve('vendor', id) : CDN.test(id) ? { id: dev ? url(id)?.replace(/^\.\//, '/') ?? id : id, external: true } : null,
 // the build starts at main.js (it imports home.js first): Rolldown wraps a dynamically imported main.js in a lazy init that the modules in its import cycle await, and boot deadlocks
 transformIndexHtml: { order: 'pre', handler: h => (dev ? h : h.replace('/src/home.js', '/src/main.js')) } };

// GPU_DUTY=0.3 (set by the test tools): the dev page rests between frames, see tools/live-audit/gpu-limit.js; never in a build
const limit = { name: 'gpu-limit', apply: 'serve', transformIndexHtml: h => +process.env.GPU_DUTY > 0 ? h.replace('<head>', () => '<head><script>' + readFileSync('tools/live-audit/gpu-limit.js', 'utf8').replace('(DUTY)', `(${+process.env.GPU_DUTY})`) + '</script>') : h };

export default defineConfig({
  plugins: [cdn, limit, svelte(), viteSingleFile()],
  optimizeDeps: { exclude: ['three', 'three-mesh-bvh', 'lil-gui', 'simplex-noise', 'oidn-webgpu', '@dgreenheck/ez-tree'], noDiscovery: true, include: ['straight-skeleton', 'earcut', 'js-angusj-clipper'] },
  build: { outDir: 'build', emptyOutDir: true, target: 'es2022', rollupOptions: { external: id => CDN.test(id) && !id.startsWith('gpt/') } },
});
