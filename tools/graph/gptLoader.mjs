/* module hooks of gptHook.mjs: the import-map alias gpt/, packages that are not installed or are CDN URLs, the worker imports and src/main.js become stand-ins so the app's node materials can be built in node */

import { pathToFileURL, fileURLToPath } from 'node:url';
const root = new URL('../../', import.meta.url).href;
export async function resolve(spec, ctx, next) {
 if (/(^|\/)(main|view|barktex|snowmat|water|saves)\.js$/.test(spec) && (ctx.parentURL?.includes('/src/') || spec.includes('/src/')) || (/(^|\/)trees\.js$/.test(spec) && ctx.parentURL?.includes('/src/gen/') || /gen\/trees\.js$/.test(spec))) return { url: 'mainstub:' + new URL(spec, ctx.parentURL).href, shortCircuit: true };
 if (/\?worker/.test(spec)) return { url: 'bvhstub:worker', shortCircuit: true };
 if (spec.startsWith('three-mesh-bvh')) return { url: 'bvhstub:' + spec, shortCircuit: true };
 if (spec.startsWith('gpt/')) return next(new URL('vendor/' + spec, root).href, ctx);
 try { return await next(spec, ctx); } catch (e) { if (e.code === 'ERR_MODULE_NOT_FOUND' && !spec.startsWith('.') && !spec.startsWith('file:') && !spec.startsWith('node:')) return { url: 'bvhstub:' + spec, shortCircuit: true }; throw e; }
}
export async function load(url, ctx, next) {
 if (process.env.LOADLOG) console.error('load', url.replace(/.*forest-studio\//, ''));
 if (url.startsWith('mainstub:')) {
  const fs = await import('node:fs'), src = fs.readFileSync(new URL(url.slice(9)), 'utf8'), names = new Set();
  for (const m of src.matchAll(/^export\s+(?:async\s+)?(?:const|let|var|function\*?|class)\s+([A-Za-z0-9_$]+)/gm)) names.add(m[1]);
  for (const m of src.matchAll(/^export\s*\{([^}]*)\}/gm)) for (const q of m[1].split(',')) { const n = q.trim().split(/\s+as\s+/).pop(); if (n) names.add(n); }
  const base = url.slice(9).split('/').pop().replace('.', '\\.');
  const walk = d => { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const q = d + '/' + e.name; if (e.isDirectory()) walk(q); else if (/\.js$/.test(e.name)) for (const m of fs.readFileSync(q, 'utf8').matchAll(new RegExp('import\\s*\\{([^}]*)\\}\\s*from\\s*\'[^\']*' + base + '\'', 'g'))) for (const x of m[1].split(',')) { const n = x.trim().split(/\s+as\s+/)[0]; if (n) names.add(n); } } };
  walk(fileURLToPath(new URL('../../src', import.meta.url)));
  return { format: 'module', shortCircuit: true, source: 'const f = () => new Proxy(function () {}, { get: (t, k) => (k === Symbol.toPrimitive ? () => 0 : f()), apply: () => f(), construct: () => f() });\n' + [...names].map(n => 'export const ' + n + ' = f();').join('\n') + '\nexport default f();' };
 }
 if (url.startsWith('http')) return { format: 'module', shortCircuit: true, source: 'const f = () => new Proxy(function () {}, { get: () => f(), apply: () => f() }); export const GenerateMeshBVHWorker = f; export default f();' };
 if (url.startsWith('bvhstub:')) return { format: 'module', shortCircuit: true, source: 'const f = () => new Proxy(function () {}, { get: () => f(), apply: () => f() }); export const wgslTagFn = f, wgslTagCode = f, contextProxy = f, contextProxyFn = f, rayStruct = f(), ndcToCameraRay = f(); export class MeshBVH {} ; export const initUNetFromURL = f, GenerateMeshBVHWorker = f; export const computeBoundsTree = f, disposeBoundsTree = f, acceleratedRaycast = f, SAH = 0, CENTER = 0, AVERAGE = 0; export default {};' };
 if (/\\.(css|svg|png|jpg|jpeg|glb|ktx2|wasm|svelte)(\\?.*)?$/.test(url)) return { format: 'module', shortCircuit: true, source: 'export default "";' };
 return next(url, ctx);
}