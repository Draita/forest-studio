/* macro-tracer-fog-check - the height fog of the 10 km map in Render (vendor/gpt nodes/clouds.wgsl.js fogDepth, twin macro/cloudVeil.js fogOD) against Live's, over the real terrain, without a graphics card:
     node tools/graph/macro-tracer-fog-check.mjs
   Before this the camera's rays met a flat layer, sampled by chance: with the fog off (Live: none at all) it put 28 % haze on the forest 1.5 km away and 4 % on the peaks, as grain; with it on, about twice Live's.
   The shader's own text is compiled by Dawn's null backend (WGSL validation, no device behind it). */
import './_docstub.mjs';
import { readFileSync } from 'node:fs';
import { view, ground } from './cloud-edge-check.mjs';
import { fogOD, FOGN, VW, VH, VAL } from '../../src/macro/cloudVeil.js';
const src = f => readFileSync(new URL('../../' + f, import.meta.url), 'utf8').replace(/\r/g, ''), P = JSON.parse(src('src/fog.json')).profile;
let bad = 0; const ok = (c, m) => { console.log((c ? 'ok   ' : 'FAIL ') + m); if (!c) bad++; }, pc = v => (100 * v).toFixed(1) + ' %';
/* fog.js applyFog on the 10 km map: Live's layer (s, k, y0, y1) and the flat one Render had (st, kt, yb) */
const W = P.t.map((t, i) => (1 + (P.k[i] - 1) * 0.7) * (t <= 0.7 ? 1 : (s => s * s * (3 - 2 * s))((1 - t) / 0.3))), AVG = W.reduce((a, x, i) => (i ? a + ((P.t[i] - P.t[i - 1]) * (x + W[i - 1])) / 2 : 0), 0);
const layer = (cam, on, height = 120) => {
 const hs = []; for (let x = -240; x <= 240; x += 30) for (let z = -240; z <= 240; z += 30) hs.push(ground(cam[0] + x, cam[2] + z)); hs.sort((a, b) => a - b);
 const g = Math.max(hs[Math.floor(hs.length * 0.75)], ground(cam[0], cam[2])), E = P.t.map(t => -4 + t * height + g), y0 = E[0], y1 = E[7], k = Math.max(Math.log(W[0] / W[4]) / (E[4] - y0), Math.log(6) / (y1 - y0));
 let yb = y0; for (let x = -2500; x <= 2500; x += 250) for (let z = -2500; z <= 2500; z += 250) yb = Math.min(yb, ground(cam[0] + x, cam[2] + z) - 4);
 const kt = Math.min(k, Math.log(4) / Math.max(1, y0 - yb)), d = on ? 0.00025 * (W[0] / AVG) * 0.3 : 3.912 / 12000 /* AIR, fogK = w0 / avg cancels */;
 return { s: d, k, y0, y1, st: d * Math.exp(kt * (y0 - yb + 5.6) - k * 5.6), kt, yb };
};
const IW = 150, IH = 100, dirOf = (x, y, ya, pi) => { const a = ya * Math.PI / 180, p = pi * Math.PI / 180, fx = IW * 35 / 36, u = (x + 0.5 - IW / 2) / fx, v = (IH / 2 - y - 0.5) / fx, d = [Math.sin(a) * Math.cos(p) + Math.cos(a) * u - Math.sin(a) * Math.sin(p) * v, Math.sin(p) + Math.cos(p) * v, -Math.cos(a) * Math.cos(p) + Math.sin(a) * u + Math.cos(a) * Math.sin(p) * v], l = Math.hypot(...d); return d.map(q => q / l); };
const flat = (F, cam, d, T) => { let o = 0; for (let i = 0; i < 400; i++) { const y = cam[1] + d[1] * (i + 0.5) / 400 * T; if (y >= F.yb && y <= F.y1) o += F.st * Math.exp(-F.kt * (y - F.yb)) * T / 400; } return o; };
const mean = a => a.reduce((x, y) => x + y, 0) / a.length, q = (a, p) => [...a].sort((x, y) => x - y)[Math.floor(p * (a.length - 1))];
for (const [n, cam, ya, pi] of [['k', [0, 60, 0], -1.7, 4.5], ['v', [0, 420, 0], -130.3, -6]]) {
 const r = view(cam, ya, pi, IW, IH), F = layer(cam, true), f = { ...F, amb: 0.3, lo: -200, hi: 2000, voAt: r.band.voAt }, A = [], B = [], C = [], far = [], off = [];
 for (let y = 0, i = 0; y < IH; y++) for (let x = 0; x < IW; x++, i++) if (r.mask[i]) { const d = dirOf(x, y, ya, pi), T = r.dist[i], o = v => 1 - Math.exp(-v); A.push(o(fogOD(f, cam, d, 0, T, 800)[0])); B.push(o(fogOD(f, cam, d, 0, Math.min(1500, T))[0] + fogOD(f, cam, d, Math.min(1500, T), T)[0])); C.push(o(flat(F, cam, d, T))); if (T > 1200 && T < 2200 && cam[1] + d[1] * T < 60) far.push(i), off.push(o(flat(layer(cam, false), cam, d, T))); }
 const e = B.map((b, i) => Math.abs(b - A[i])), h = C.map((b, i) => Math.abs(b - A[i]));
 console.log(`     ${n}, fog on: mean haze Live's layer ${pc(mean(A))}, Render ${pc(mean(B))}, the flat layer before ${pc(mean(C))}`);
 ok(q(e, 0.99) < 0.01, `${n}: ${FOGN} pieces follow Live's layer: error p99 ${pc(q(e, 0.99))} (limit 1 %), the flat layer's was ${pc(q(h, 0.99))}`);
 if (n === 'k') { ok(q(h, 0.99) > 0.03, 'k: the flat layer fails that limit three times over'); const m = mean(off); ok(m > 0.15, `k, fog off: the clear air Render drew and Live does not: ${pc(m)} haze on the valley floor at 1.2 - 2.2 km (${off.length} pixels), a random scatter each: noise of ${pc(Math.sqrt(m * (1 - m) / 64))} of the sky's light after 64 samples`); }
}
/* the sources: no layer with the fog off, camera segments never sample it, the shader's sizes are the map's */
const clouds = src('vendor/gpt/webgpu/nodes/clouds.wgsl.js'), med = src('vendor/gpt/webgpu/nodes/medium.wgsl.js'), fogjs = src('src/fog.js'), K = f => src('vendor/gpt/webgpu/compute/' + f);
ok(/on = fogAnalytic\(t\) && S\.fog\.on/.test(fogjs), 'fog.js: no main layer in Render with the fog off, as in Live (froxel.js fogDk)');
ok(/fogMain\.b\.value\.set\([^;]*on \? 1 : 0, 1\)/.test(fogjs) && [K('wavefront/CameraMediumKernel.js'), K('wavefront/MaterialKernel.js'), K('PathTracerMegaKernel.js')].every(s => /\$\{ setMediumRayFn \}\([^;]*;\s*(if \( (isCamera|bounce == 0u) \) \{\s*)?\$\{ clearCameraFogFn \}/.test(s)), 'camera segments leave the layer to the veil in all three kernels that start one');
ok(clouds.includes(`const W = ${VW};`) && clouds.includes(`const H = ${VH};`) && clouds.includes(`const VN = ${VAL};`) && clouds.includes(`const FOGN = ${FOGN};`), 'the shader has the sizes cloudVeil.js fills');
/* the WGSL itself, compiled */
const uni = [...clouds.matchAll(/^\t(\w+): uniform\(/gm)].map(m => m[1]), text = [];
for (const [, body] of (clouds + med.slice(med.indexOf('export const clearCameraFogFn'), med.indexOf('// the medium\'s transmittance over the first "dist"'))).matchAll(/wgslTagFn\/\* wgsl \*\/`([\s\S]*?)\n`;/g))
 text.push(body.replace(' -> void', '').replace(/\$\{ cloudVeil\.(\w+) \}/g, 'u_$1').replace(/\$\{ fogMain\.b \}/g, 'u_main').replace(/\$\{ mediumStruct \}/g, 'Medium').replace(/\$\{ mapNode \}/g, 'map_t').replace(/\$\{ mapSampler \}/g, 'map_s').replace(/\$\{ (\w+)Fn \}/g, '$1').replace(/\$\{ ([^}]*) \}/g, (_, e) => String(Function('W', 'H', 'VN', 'FOGN', 'return ' + e)(VW, VH, VAL, FOGN))));
const code = `struct Medium { mta: f32, mtb: f32 }\n@group(0) @binding(0) var map_t: texture_2d<f32>;\n@group(0) @binding(1) var map_s: sampler;\n@group(0) @binding(2) var<storage, read_write> out: array<vec4f>;\n${[...uni, 'main'].map(n => `var<private> u_${n}: vec4f;`).join('\n')}\n${text.join('\n')}\n@compute @workgroup_size(1) fn main() { var m: Medium; clearCameraFog( &m ); out[ 0 ] = getCloudVeil( vec3f( 0.0 ), vec3f( 0.0, 0.0, 1.0 ), 0.0, m.mtb, false ); }`;
try {
 const { create, globals } = await import('webgpu'); Object.assign(globalThis, globals);
 const gpu = create(['backend=null']), dev = await (await gpu.requestAdapter()).requestDevice(), info = await dev.createShaderModule({ code }).getCompilationInfo(), er = info.messages.filter(m => m.type === 'error'), er2 = (await dev.createShaderModule({ code: code.replace('fn getCloudVeil(', 'fn getCloudVeil( x: f33,') }).getCompilationInfo()).messages.filter(m => m.type === 'error');
 er.slice(0, 4).forEach(m => console.log('     ' + m.lineNum + ': ' + m.message + ' | ' + code.split('\n')[m.lineNum - 1]));
 ok(text.length === 6 && !er.length && er2.length > 0, `the shader text compiles (${text.length} functions, ${code.split('\n').length} lines; a broken copy is refused)`);
} catch (e) { ok(false, 'WGSL compiler: ' + e.message); }
if (bad) console.error('macro-tracer-fog-check: ' + bad + ' failure(s)'); else console.log('macro-tracer-fog-check: ok');
process.exit(bad ? 1 : 0);
