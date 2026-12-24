/* node tools/graph/macro-undef-check.mjs [dir ...] (default src/macro and the tools' own helpers): every identifier a module uses that no scope declares, no import brings in and no known global provides.
   node --check, the build and the other checks passed a riverPaint.js that had lost all its imports (the app died at "uniform is not defined"); this is the check that catches that. A scope walk over acorn's tree:
   imports, var / let / const / function / class, parameters, catch parameters, patterns and hoisting are followed; property names, labels and export names are not references. */
import fs from 'fs';
import path from 'path';
import { createRequire } from 'module';
const require = createRequire(import.meta.url);
let acorn;
try { acorn = require('acorn'); } catch { acorn = await import('acorn'); }
const GLOBALS = new Set('window document globalThis self console Math JSON Object Array Number String Boolean Symbol Map Set WeakMap WeakSet WeakRef Promise Error TypeError RangeError SyntaxError Date RegExp parseInt parseFloat isNaN isFinite Infinity NaN undefined performance requestAnimationFrame cancelAnimationFrame setTimeout clearTimeout setInterval clearInterval queueMicrotask fetch URL URLSearchParams Blob File FileReader Image ImageData ImageBitmap HTMLElement HTMLCanvasElement OffscreenCanvas createImageBitmap Float32Array Float64Array Int8Array Int16Array Int32Array Uint8Array Uint8ClampedArray Uint16Array Uint32Array BigInt64Array BigUint64Array ArrayBuffer SharedArrayBuffer DataView Atomics structuredClone navigator location localStorage sessionStorage Worker postMessage TextEncoder TextDecoder atob btoa devicePixelRatio innerWidth innerHeight BigInt Intl Reflect Proxy encodeURIComponent decodeURIComponent encodeURI decodeURI escape unescape arguments AbortController CustomEvent Event EventTarget GPUBufferUsage GPUTextureUsage GPUShaderStage GPUMapMode ResizeObserver MutationObserver IntersectionObserver crypto indexedDB Path2D CanvasRenderingContext2D WebAssembly addEventListener removeEventListener dispatchEvent prompt confirm alert CSS getComputedStyle matchMedia open close focus scrollTo requestIdleCallback cancelIdleCallback AudioContext Audio DecompressionStream CompressionStream Response Request Headers getSelection WheelEvent PointerEvent KeyboardEvent MouseEvent TouchEvent caches WorkerGlobalScope onmessage MessageChannel BroadcastChannel $state $derived $effect $props $bindable MediaRecorder Notification History scrollX scrollY screen visualViewport process Buffer require module exports __dirname __filename'.split(' '));
const dirs = process.argv.slice(2).length ? process.argv.slice(2) : ['src'];
let bad = 0, files = 0;
class Scope { constructor(p) { this.p = p; this.n = new Set(); } has(k) { return this.n.has(k) || (this.p ? this.p.has(k) : false); } }
function patNames(p, out) {
 if (!p) return;
 switch (p.type) {
  case 'Identifier': out.push(p.name); break;
  case 'ObjectPattern': for (const q of p.properties) patNames(q.type === 'RestElement' ? q.argument : q.value, out); break;
  case 'ArrayPattern': for (const q of p.elements) patNames(q, out); break;
  case 'RestElement': patNames(p.argument, out); break;
  case 'AssignmentPattern': patNames(p.left, out); break;
 }
}
function declVars(node, set) { // var and function declarations hoisted to the function, not entering nested functions
 if (!node || typeof node.type !== 'string') return;
 if (node.type === 'VariableDeclaration' && node.kind === 'var') for (const d of node.declarations) { const o = []; patNames(d.id, o); o.forEach(n => set.add(n)); }
 if (/^Function/.test(node.type) || node.type === 'ArrowFunctionExpression' || node.type === 'ClassDeclaration' || node.type === 'ClassExpression') return;
 for (const k in node) { const v = node[k]; if (Array.isArray(v)) v.forEach(c => c && typeof c.type === 'string' && declVars(c, set)); else if (v && typeof v.type === 'string') declVars(v, set); }
}
function declBlock(body, scope) { // let / const / class / function at this block level, imports at the top
 for (const s of body) {
  let d = s;
  if (s.type === 'ExportNamedDeclaration' || s.type === 'ExportDefaultDeclaration') d = s.declaration ?? s;
  if (!d) continue;
  if (d.type === 'ImportDeclaration') d.specifiers.forEach(x => scope.n.add(x.local.name));
  else if (d.type === 'FunctionDeclaration' || d.type === 'ClassDeclaration') d.id && scope.n.add(d.id.name);
  else if (d.type === 'VariableDeclaration') for (const x of d.declarations) { const o = []; patNames(x.id, o); o.forEach(n => scope.n.add(n)); }
 }
}
function check(file) {
 const src = fs.readFileSync(file, 'utf8'), miss = [];
 let ast;
 try { ast = acorn.parse(src, { ecmaVersion: 'latest', sourceType: 'module', locations: true }); } catch (e) { console.log(`FAIL ${file}: parse error ${e.message}`); bad++; return; }
 const ref = (id, sc) => { if (!sc.has(id.name) && !GLOBALS.has(id.name)) miss.push(`${id.name} (line ${id.loc.start.line})`); };
 const pat = (p, sc) => { // defaults and computed keys of a declaring pattern are references; its names are not
  if (!p) return;
  switch (p.type) {
   case 'ObjectPattern': for (const q of p.properties) { if (q.type === 'RestElement') pat(q.argument, sc); else { if (q.computed) visit(q.key, sc); pat(q.value, sc); } } break;
   case 'ArrayPattern': p.elements.forEach(q => pat(q, sc)); break;
   case 'RestElement': pat(p.argument, sc); break;
   case 'AssignmentPattern': pat(p.left, sc); visit(p.right, sc); break;
  }
 };
 const fn = (node, sc) => {
  const f = new Scope(sc);
  if (node.type === 'FunctionExpression' && node.id) f.n.add(node.id.name);
  for (const p of node.params) { const o = []; patNames(p, o); o.forEach(n => f.n.add(n)); }
  node.params.forEach(p => pat(p, f));
  if (node.body.type === 'BlockStatement') { const vs = new Set(); declVars(node.body, vs); vs.forEach(n => f.n.add(n)); declBlock(node.body.body, f); node.body.body.forEach(s => visit(s, f)); } else visit(node.body, f);
 };
 function visit(node, sc) {
  if (!node || typeof node.type !== 'string') return;
  switch (node.type) {
   case 'Identifier': return ref(node, sc);
   case 'ImportDeclaration': return;
   case 'ExportNamedDeclaration': if (node.source) return; if (node.declaration) return visit(node.declaration, sc); return node.specifiers.forEach(s => ref(s.local, sc));
   case 'ExportAllDeclaration': return;
   case 'MemberExpression': visit(node.object, sc); if (node.computed) visit(node.property, sc); return;
   case 'Property': if (node.computed) visit(node.key, sc); return visit(node.value, sc);
   case 'PropertyDefinition': case 'MethodDefinition': if (node.computed) visit(node.key, sc); return visit(node.value, sc);
   case 'LabeledStatement': return visit(node.body, sc);
   case 'BreakStatement': case 'ContinueStatement': case 'MetaProperty': return;
   case 'FunctionDeclaration': case 'FunctionExpression': case 'ArrowFunctionExpression': return fn(node, sc);
   case 'ClassDeclaration': case 'ClassExpression': { const c = new Scope(sc); if (node.id) c.n.add(node.id.name); visit(node.superClass, c); return node.body.body.forEach(m => visit(m, c)); }
   case 'StaticBlock': { const b = new Scope(sc); declBlock(node.body, b); return node.body.forEach(s => visit(s, b)); }
   case 'CatchClause': { const c = new Scope(sc), o = []; patNames(node.param, o); o.forEach(n => c.n.add(n)); pat(node.param, c); return visit(node.body, c); }
   case 'BlockStatement': { const b = new Scope(sc); declBlock(node.body, b); return node.body.forEach(s => visit(s, b)); }
   case 'SwitchStatement': { visit(node.discriminant, sc); const b = new Scope(sc); node.cases.forEach(c => declBlock(c.consequent, b)); return node.cases.forEach(c => { visit(c.test, b); c.consequent.forEach(s => visit(s, b)); }); }
   case 'ForStatement': case 'ForInStatement': case 'ForOfStatement': { const b = new Scope(sc), init = node.init ?? node.left; if (init && init.type === 'VariableDeclaration') init.declarations.forEach(d => { const o = []; patNames(d.id, o); o.forEach(n => b.n.add(n)); }); for (const k of ['init', 'test', 'update', 'left', 'right', 'body']) if (node[k]) visit(node[k], b); return; }
   case 'VariableDeclaration': for (const d of node.declarations) { pat(d.id, sc); visit(d.init, sc); } return;
   case 'Program': break;
  }
  for (const k in node) { if (k === 'loc' || k === 'type') continue; const v = node[k]; if (Array.isArray(v)) v.forEach(c => c && typeof c.type === 'string' && visit(c, sc)); else if (v && typeof v.type === 'string') visit(v, sc); }
 }
 const top = new Scope(null), vs = new Set();
 declVars(ast, vs);
 vs.forEach(n => top.n.add(n));
 declBlock(ast.body, top);
 ast.body.forEach(s => visit(s, top));
 files++;
 const u = [...new Set(miss)];
 if (u.length) { bad++; console.log(`FAIL ${file}: ${u.length} undeclared: ${u.join(', ')}`); }
}
const walk = d => { for (const f of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, f.name); if (f.isDirectory()) walk(p); else if (/\.(m?js)$/.test(f.name)) check(p); } };
for (const d of dirs) fs.statSync(d).isDirectory() ? walk(d) : check(d);
console.log(`${files} modules scanned`);
console.log(bad ? `FAILED: ${bad}` : 'ALL OK');
process.exit(bad ? 1 : 0);
