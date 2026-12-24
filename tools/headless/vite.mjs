/* vite in middleware / SSR mode for the headless app (no server port, no browser): same transforms as the dev server, plus the tool's own plugins.
   Used by the main thread (app.mjs) and by every worker thread (workerBoot.mjs). */
import { createServer } from 'vite';
import { compile, compileModule } from 'svelte/compiler';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

export const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const req = createRequire(join(ROOT, 'package.json'));
const nm = (...p) => join(ROOT, 'node_modules', ...p);
/* a module Node loads itself (not vite): a virtual wrapper re-exports it, so vite never inlines or transforms it */
const ext = file => '\0native:' + pathToFileURL(file).href;

/* CommonJS packages: loaded by Node itself */
const NATIVE = new Set(['straight-skeleton', 'js-angusj-clipper']);
const plugin = {
 name: 'headless',
 enforce: 'pre',
 resolveId(id, importer) {
  /* three: the importmap points 'three' and 'three/webgpu' at the one webgpu build; load it natively once so every module shares it */
  if (id === 'three' || id === 'three/webgpu') return ext(nm('three', 'build', 'three.webgpu.js'));
  if (id === 'three/tsl') return ext(nm('three', 'build', 'three.tsl.js'));
  if (id.startsWith('three/addons/')) return nm('three', 'examples', 'jsm', id.slice(13));
  if (id.startsWith('three/examples/')) return nm('three', 'examples', id.slice(15));
  if (NATIVE.has(id)) return ext(req.resolve(id));
  if (id === 'three-mesh-bvh') return nm('three-mesh-bvh', 'src', 'index.js');
  if (id === 'three-mesh-bvh/webgpu') return nm('three-mesh-bvh', 'src', 'webgpu', 'index.js');
  if (id.startsWith('three-mesh-bvh/src/')) return nm(id);
  const cdn = /^https:\/\/cdn\.jsdelivr\.net\/npm\/three-mesh-bvh@[\d.]+\/(.*)$/.exec(id);
  if (cdn) return nm('three-mesh-bvh', cdn[1]);
  if (id.startsWith('gpt/')) return join(ROOT, 'vendor', id);
  if (/^https?:\/\//.test(id)) throw new Error('headless: no network imports (' + id + ')');
  /* a worker import: ./x.js?worker&inline becomes a thread running that file through this same vite */
  const m = /^(.*)\?worker(&inline)?$/.exec(id);
  if (m) {
   const file = m[1].startsWith('.') ? resolve(dirname(importer.replace(/\?.*$/, '')), m[1]) : m[1];
   return '\0hlworker:' + file.replace(/\\/g, '/');
  }
  return null;
 },
 async load(id) {
  if (id.startsWith('\0native:')) {
   const url = id.slice(8);
   const m = await import(url);
   (globalThis.__native ??= {})[url] = m;
   const names = Object.keys(m).filter(k => k !== 'default' && /^[A-Za-z_$][\w$]*$/.test(k));
   return `const m = globalThis.__native[${JSON.stringify(url)}];\n` + names.map(k => `export const ${k} = m.${k};`).join('\n') + `\nexport default 'default' in m ? m.default : m;`;
  }
  if (id.startsWith('\0hlworker:')) {
   const file = id.slice(10);
   return `export default function W(){ return new globalThis.Worker(${JSON.stringify(pathToFileURL(file).href)}, { type: 'module', __vite: true }); }`;
  }
 },
 transform(code, id) {
  const f = id.replace(/\?.*$/, '');
  /* vite never offers an https import to resolveId: point the CDN url at the package before it sees it */
  if (/\.js$/.test(f) && code.includes('cdn.jsdelivr.net/npm/three-mesh-bvh@')) return code.replace(/https:\/\/cdn\.jsdelivr\.net\/npm\/three-mesh-bvh@[\d.]+\//g, 'three-mesh-bvh/');
  if (f.endsWith('.svelte')) {
   const r = compile(code, { filename: f, generate: 'client', dev: false, css: 'injected', hmr: false });
   return { code: r.js.code, map: r.js.map };
  }
  if (/\.svelte\.(js|ts)$/.test(f)) {
   const r = compileModule(code, { filename: f, generate: 'client', dev: false });
   return { code: r.js.code, map: r.js.map };
  }
 }
};

export async function createVite() {
 const server = await createServer({
  root: ROOT,
  configFile: false,
  logLevel: 'error',
  appType: 'custom',
  clearScreen: false,
  plugins: [plugin],
  server: { middlewareMode: true, hmr: false, ws: false, watch: null },
  optimizeDeps: { noDiscovery: true, include: [] },
  resolve: { conditions: ['svelte', 'browser', 'module', 'import', 'development'] },
  ssr: { noExternal: true, resolve: { conditions: ['svelte', 'browser', 'module', 'import', 'development'], externalConditions: ['browser', 'module', 'import'] } },
  define: {}
 });
 return server;
}
