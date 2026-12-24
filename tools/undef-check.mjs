/* undef-check.mjs - identifiers a src module reads but never binds (an import dropped as 'unused' killed the app at load once). node tools/undef-check.mjs [dir]; exit 1 on any. */
import { parse } from 'acorn';
import { readFileSync, readdirSync, statSync } from 'fs';
import { join } from 'path';
const root = process.argv[2] ?? new URL('../src', import.meta.url).pathname.replace(/^\/(\w:)/, '$1');
const files = [];
(function walk(d) { for (const f of readdirSync(d)) { const p = join(d, f); statSync(p).isDirectory() ? walk(p) : /\.m?js$/.test(f) && files.push(p); } })(root);
const G = new Set([...Object.getOwnPropertyNames(globalThis), 'window', 'document', 'localStorage', 'sessionStorage', 'requestAnimationFrame', 'cancelAnimationFrame', 'navigator', 'location', 'history', 'HTMLElement', 'HTMLCanvasElement', 'HTMLImageElement', 'Image', 'ImageData', 'ImageBitmap', 'createImageBitmap', 'OffscreenCanvas', 'Worker', 'Blob', 'File', 'FileReader', 'URL', 'getComputedStyle', 'innerWidth', 'innerHeight', 'devicePixelRatio', 'ResizeObserver', 'MutationObserver', 'IntersectionObserver', 'KeyboardEvent', 'MouseEvent', 'PointerEvent', 'CustomEvent', 'Event', 'EventTarget', 'DOMParser', 'XMLSerializer', 'alert', 'confirm', 'prompt', 'open', 'close', 'self', 'importScripts', 'postMessage', 'onmessage', 'GPUBufferUsage', 'GPUShaderStage', 'GPUTextureUsage', 'GPUMapMode', 'GPU', 'Path2D', 'DOMMatrix', 'VideoFrame', 'VideoEncoder', 'AudioContext', 'MediaRecorder', 'showSaveFilePicker', 'showOpenFilePicker', 'scrollTo', 'matchMedia', 'Node', 'NodeList', 'Element', 'SVGElement', 'ClipboardItem', 'Notification', 'indexedDB', 'caches', 'screen', 'visualViewport', 'CanvasRenderingContext2D', 'WebGL2RenderingContext', 'TextureDecoder', 'arguments', 'undefined', 'import', 'addEventListener', 'removeEventListener', 'getSelection', 'WorkerGlobalScope', 'WheelEvent', 'CSS', '$state']);
const bindPat = (p, s) => { if (!p) return; switch (p.type) { case 'Identifier': s.add(p.name); break; case 'ObjectPattern': p.properties.forEach(q => bindPat(q.type === 'RestElement' ? q.argument : q.value, s)); break; case 'ArrayPattern': p.elements.forEach(e => bindPat(e, s)); break; case 'RestElement': bindPat(p.argument, s); break; case 'AssignmentPattern': bindPat(p.left, s); break; } };
let bad = 0;
for (const f of files) {
 let ast;
 try { ast = parse(readFileSync(f, 'utf8'), { ecmaVersion: 'latest', sourceType: 'module', locations: true }); } catch (e) { console.log(`PARSE ${f}: ${e.message}`); bad++; continue; }
 const bound = new Set(), refs = [];
 (function v(n, parent, key) {
  if (!n || typeof n.type !== 'string') return;
  switch (n.type) {
   case 'ImportSpecifier': case 'ImportDefaultSpecifier': case 'ImportNamespaceSpecifier': bound.add(n.local.name); return;
   case 'VariableDeclarator': bindPat(n.id, bound); break;
   case 'FunctionDeclaration': case 'FunctionExpression': case 'ArrowFunctionExpression': n.id && bound.add(n.id.name); n.params.forEach(p => bindPat(p, bound)); break;
   case 'ClassDeclaration': case 'ClassExpression': n.id && bound.add(n.id.name); break;
   case 'CatchClause': bindPat(n.param, bound); break;
   case 'LabeledStatement': v(n.body, n, 'body'); return;
   case 'BreakStatement': case 'ContinueStatement': case 'ImportAttribute': return;
   case 'ExportSpecifier': if (parent?.source) return; break;
   case 'Identifier': {
    if (parent && ((parent.type === 'MemberExpression' && key === 'property' && !parent.computed) || (parent.type === 'Property' && key === 'key' && !parent.computed && !parent.shorthand) || (parent.type === 'MethodDefinition' && key === 'key' && !parent.computed) || (parent.type === 'PropertyDefinition' && key === 'key' && !parent.computed) || parent.type === 'ExportSpecifier' && key === 'exported' || parent.type === 'MetaProperty')) return;
    refs.push(n); return;
   }
  }
  for (const k of Object.keys(n)) { if (k === 'loc') continue; const c = n[k]; Array.isArray(c) ? c.forEach(x => v(x, n, k)) : c && typeof c.type === 'string' && v(c, n, k); }
 })(ast, null, null);
 const miss = new Map();
 for (const r of refs) if (!bound.has(r.name) && !G.has(r.name)) miss.has(r.name) || miss.set(r.name, r.loc.start.line);
 for (const [n, l] of miss) { console.log(`${f.replace(root, 'src')}:${l} ${n}`); bad++; }
}
/* three/tsl r187 exports that do not exist (the CDN import fails at load and the app never starts): atan2 is atan(y, x) */
for (const f of files) for (const m of readFileSync(f, 'utf8').matchAll(/import\s*\{([^}]*)\}\s*from\s*'three\/tsl'/g)) if (/atan2/.test(m[1])) (console.log(`${f.replace(root, 'src')}: atan2 is not exported by three/tsl r187, use atan(y, x)`), bad++);
console.log(bad ? `${bad} undefined` : 'undef-check clean');
process.exit(bad ? 1 : 0);
