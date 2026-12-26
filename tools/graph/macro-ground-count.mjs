/* node tools/graph/macro-ground-count.mjs [chunks.js]: what the ground shader (groundNodes in src/macro/chunks.js) evaluates per pixel, counted from its own node graph.
   The function's source is run against a recording stand-in for the TSL nodes (no GPU, no three.js): every call that makes a node is kept with its inputs, the If() branches a node was made in are kept
   with it, and the graph is walked from the material's outputs (colour, normal, roughness, emissive, clearcoat, sheen). A scenario fixes the distance, the rock mask and the far tier; a noise or texture read counts
   when it is reachable and every branch it sits in is taken. A node object used several times counts once (the shader keeps its result). Not counted: riverNodes (riverPaint.js) and floorNodes (floor.js), which are
   stand-ins here, the bumpMap's own derivative taps, and the sun-shadow texture of the ground (shade()). */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
const here = dirname(fileURLToPath(import.meta.url)), file = process.argv[2] ?? join(here, '../../src/macro/chunks.js');
const LOD = JSON.parse(readFileSync(join(here, '../../src/macro/presets/lod.json'), 'utf8'));
const src = readFileSync(file, 'utf8').replace(/\r\n/g, '\n');
const a = src.indexOf('export const groundNodes = '), b = src.indexOf('\nlet ctx = null;');
if (a < 0 || b < 0) throw new Error('groundNodes not found');
const body = src.slice(a + 'export '.length, b);

let gates = [], serial = 0;
/* a node is a callable proxy: reading a property gives a member node (a swizzle, or a method that makes the real op node when it is called) */
const wrap = raw => new Proxy(raw, {
 get(t, p, self) {
  if (p === '__node') return t.__node;
  if (p === Symbol.toPrimitive) return () => 1;
  if (p === 'then' || typeof p === 'symbol') return undefined;
  const prop = String(p), m = function () {};
  m.__node = { id: serial++, op: 'prop:' + prop, inputs: [self], gates: gates.slice() };
  m.__call = args => {
   if (prop === 'assign') { (t.__node.assigns ??= []).push({ v: args[0], gates: gates.slice() }); return self; }
   return Mk(prop, [self, ...args]);
  };
  return wrap(m);
 },
 apply: (t, th, args) => t.__call(args),
});
const Mk = (op, inputs) => { const raw = function () {}; raw.__node = { id: serial++, op, inputs, gates: gates.slice() }; raw.__call = args => Mk('call:' + op, [raw, ...args]); return wrap(raw); };
const N = n => (n && (typeof n === 'object' || typeof n === 'function') ? n.__node : undefined);
/* the TSL functions */
const fnNames = 'normalize attribute vec3 vec2 vec4 float length vertexColor dot cross abs max step smoothstep mix bumpMap transformNormalToView dFdx dFdy mx_worley_noise_float mx_noise_vec3 uniform texture mx_noise_float'.split(' ');
const scope = {};
for (const f of fnNames) scope[f] = (...args) => Mk('fn:' + f, args);
scope.positionWorld = Mk('positionWorld', []);
for (const k of ['normalWorld', 'cameraPosition', 'cameraViewMatrix', 'materialColor', 'materialNormal', 'materialClearcoat']) scope[k] = Mk(k, []);
scope.Fn = f => (...args) => { const out = f(...args); return out; };
scope.If = (cond, f) => { gates.push(cond); try { f(); } finally { gates.pop(); } return { ElseIf() { return this; }, Else() {} }; };
scope.FAR = LOD.canopy; scope.CL = LOD.canopyLook; scope.TR_ROCK = 0.5; scope.NOREL = false; scope.STANDS = !process.env.NOSTANDS; scope.LOD = LOD; scope.HALF = 5000; scope.CELL = 20; scope.FCELL = 5; scope.NF = 2001; scope.N = 501;
scope.THREE = new Proxy({}, { get: () => function () { return Mk('three', []); } });
const ext = ['wxu', 'wzu', 'rockT', 'grTex', 'fnTex', 'topU', 'shTex', 'shadowTex', 'gradTex', 'fineTex', 'riverNodes', 'floorNodes', 'shade', 'slopeF', 'mapUV', 'CRU', 'CSNOW', 'SNOWT', 'sssN', 'groundNodes'];
scope.riverNodes = () => ({ water: Mk('river', []), ice: Mk('river', []), paint: Mk('river', []), nrm: Mk('river', []), rough: Mk('river', []), col: Mk('river', []) });
scope.floorNodes = () => ({ rel: Mk('floor', []), dk: Mk('floor', []), lit: Mk('floor', []) });
for (const k of ext) if (!(k in scope)) scope[k] = Mk('ext:' + k, []);
scope.rockT = { d: Mk('tex:d', []), n: Mk('tex:n', []), sn: Mk('tex:sn', []) };
scope.shadowTex = () => Mk('shTex', []); scope.gradTex = () => Mk('grTex', []); scope.fineTex = () => Mk('fnTex', []);
scope.shade = () => Mk('ext:shade', []); scope.slopeF = () => Mk('ext:slopeF', []); scope.mapUV = () => Mk('ext:mapUV', []);
scope.shTex = null; scope.grTex = null; scope.fnTex = null;
const sc = new Proxy(scope, { has: (t, k) => typeof k === 'string' && !(k in globalThis) && k !== 'arguments', get: (t, k) => (k === Symbol.unscopables ? undefined : k in t ? t[k] : Mk('ext:' + String(k), [])), set: (t, k, v) => { t[k] = v; return true; } });
const run = new Function('sc', `with (sc) { return (${body.replace(/^const groundNodes = /, '').replace(/;\s*$/, '')}); }`);
const groundNodes = run(sc);
const m = { color: { set() {} }, sheenColor: { r: 1, g: 1, b: 1 }, sheen: 1 };
groundNodes(m, !!process.env.WIN, undefined);
const outs = ['colorNode', 'normalNode', 'roughnessNode', 'emissiveNode', 'clearcoatNode', 'sheenNode'].map(k => m[k]).filter(Boolean);

/* scenario: dist = distance to the camera (m), rock = rock mask > 0, far = the far canopy tier (dCam past FAR[0]) */
const evalCond = (c, S) => {
 const n = N(c); if (!n) return !!c;
 if (n.op === 'and') return evalCond(n.inputs[0], S) && evalCond(n.inputs[1], S);
 if (n.op === 'or') return evalCond(n.inputs[0], S) || evalCond(n.inputs[1], S);
 if (n.op === 'lessThan' || n.op === 'greaterThan') {
  const recv = n.inputs[0], lim = n.inputs[1], rn = N(recv);
  const kind = rn.op === 'fn:length' ? (N(N(rn.inputs[0]).inputs[0]).op === 'prop:xz' ? 'dCam' : 'dist') : 'rock';
  const d = S.dist;
  if (kind === 'rock') return S.rock;
  const lv = typeof lim === 'number' ? lim : scope.FAR[0];
  return n.op === 'lessThan' ? d < lv : d > lv;
 }
 return true;
};
const tag = n => { const r = N(n.inputs[0]); const s = x => { const q = N(x); return q ? (q.op + '(' + (q.inputs ?? []).slice(0, 1).map(s).join(',') + ')') : typeof x; }; return s(r.inputs[0]); };
const count = S => {
 const seen = new Set(), reads = new Set(), cons = new Set();
 let noise = 0, tex = 0, worley = 0;
 const visit = c => {
  const n = N(c); if (!n || seen.has(n.id)) return; seen.add(n.id);
  {
   if (n.op === 'fn:mx_noise_float') noise++;
   else if (n.op === 'fn:mx_worley_noise_float') worley++;
   else if (n.op === 'sample' || n.op === 'grad') { tex++; cons.add(N(n.inputs[0])?.id); if (process.env.LIST) (globalThis.__l ??= []).push(tag(n)); }
   else if (n.op === 'fn:texture') { reads.add(n); if (process.env.LIST) (globalThis.__t ??= []).push(n); }
  }
  for (const i of n.inputs) if (N(i)) visit(i);
  for (const as of n.assigns ?? []) if (N(as.v) && as.gates.every(g => evalCond(g, S))) visit(as.v);
 };
 for (const o of outs) visit(o);
 for (const n of reads) if (!cons.has(n.id)) tex++;
 return { noise: noise + worley, tex };
};
const scen = [['snow near', { dist: 60, rock: false }], ['snow far', { dist: 3000, rock: false }], ['rock 2 m', { dist: 2, rock: true }], ['rock 10 m', { dist: 10, rock: true }], ['rock near', { dist: 60, rock: true }], ['rock far', { dist: 3000, rock: true }], ['snow mid (800 m)', { dist: 800, rock: false }], ['rock mid (800 m)', { dist: 800, rock: true }]];
console.log(file.split(/[\\/]/).slice(-4).join('/'));
console.log('scenario'.padEnd(20), 'noise', 'tex reads');
for (const [name, S] of scen) { globalThis.__l = []; globalThis.__t = []; const r = count(S); if (process.env.LIST) { console.log(name, 'sample/grad:', globalThis.__l.join(' | ')); console.log(name, 'plain texture:', globalThis.__t.filter(n => !0).map(n => N(n.inputs[0])?.op + ':' + (N(n.inputs[0])?.op === 'ext:rockT' ? '' : '')).join(' | ')); } console.log(name.padEnd(20), String(r.noise).padStart(5), String(r.tex).padStart(9)); }
