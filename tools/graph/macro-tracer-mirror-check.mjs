/* node tools/graph/macro-tracer-mirror-check.mjs : Render's low clouds in water and behind glass (vendor/gpt nodes/clouds.wgsl.js getMirrorVeil), without a graphics card. The kernels' own text, turned into JavaScript one colour channel at a time: a mirrored ray that leaves
   the scene must get the sky a camera ray gets there (getCloudVeil with the fog off), leave the fog out when it is on (the later segments meet it in the medium), and be asked for by narrow lobes only. Before, water showed a clear sky under a cloudy one. */
import { readFileSync } from 'node:fs';
let bad = 0; const ok = (c, m) => { console.log((c ? 'ok   ' : 'FAIL ') + m); if (!c) bad++; }, src = f => readFileSync(new URL('../../vendor/gpt/webgpu/' + f, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const T = src('nodes/clouds.wgsl.js'), saturate = x => Math.min(1, Math.max(0, x));
const lib = { exp: Math.exp, sqrt: Math.sqrt, abs: Math.abs, sign: Math.sign, max: Math.max, min: Math.min, asin: Math.asin, atan2: Math.atan2, pow: Math.pow, clamp: (x, a, b) => Math.min(b, Math.max(a, x)), select: (a, b, c) => (c ? b : a), mix: (a, b, t) => a + (b - a) * t, saturate, smoothstep: (a, b, x) => { const t = saturate((x - a) / (b - a)); return t * t * (3 - 2 * t); },
 u32: Math.floor, f32: x => x, dot: (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], normalize: v => { const l = Math.hypot(...v); return v.map(x => x / l); }, vec2f: (a, b = a) => [a, b], vec4f: (...a) => (a.length === 4 ? [a[0], a[3]] : a), array9: (...a) => a };
const fnOf = (name, args) => {
 const i = T.indexOf(`fn ${name}(`), a = T.indexOf('{\n', i), b = T.indexOf('\n\t}\n', a);
 const js = T.slice(a + 2, b).replace(/\/\/.*$/gm, '').replace(/\$\{ cloudVeil\.(\w+) \}/g, 'U.$1').replace(/\$\{ (\w+)Fn \}/g, 'F.$1').replace(/\$\{ mapNode \}, \$\{ mapSampler \}, /g, '').replace(/\$\{ ([^}]*) \}(\.0)?/g, '($1)').replace(/\btextureSampleLevel\(/g, 'tex(').replace(/array<f32, 9>/, 'array9')
  .replace(/dot\( d, U\.dir\.xyz \)/, 'dot( d, U.dir )').replace(/abs\( origin\.xz[^;]*/, '[ 0.0, 0.0 ]').replace(/\.(xyz|rgb)\b/g, '[ch]').replace(/\.([xyzwa])\b/g, (_, k) => `[${{ x: 0, y: 1, z: 2, w: 3, a: 3 }[k]}]`).replace(/\b(\d+)u\b/g, '$1').replace(/\bvar\b/g, 'let');
 return new Function('U', 'F', 'tex', 'ch', 'H', 'VN', ...Object.keys(lib), 'return ( ' + args + ' ) => {' + js + '};');
};
const [H, VN] = ['H', 'VN'].map(k => +new RegExp(`const ${k} = (\\d+);`).exec(T)[1]), mk = (U, tex, ch) => { const F = {}, f = (n, a) => fnOf(n, a)(U, F, tex, ch, H, VN, ...Object.values(lib)); F.cloudDepth = f('cloudDepth', 'a, b, span, t'); F.cloudHg = f('cloudHg', 'c, g'); F.fogDepth = (o, d, t0, t1) => (U.fog[0] > 0 && t1 > t0 ? [U.fog[0], U.fog[0]] : [0, 0]); return { cam: f('getCloudVeil', 'origin, direction, t0, t1, isSky'), mirror: f('getMirrorVeil', 'origin, direction, light') }; };
const U = { band: [60, 700, 1100, 0], sky: [0.8, 0.85, 0.95, 1], haze: [0.6, 0.66, 0.75, 1], sun: [2, 1.9, 1.7, 0], dir: [0.3, 0.6, 0.742, 0], land: [0, 0, 0, 0], air: [1, 1, 1, 30000], reach: [0, 0, 0, 0], fog: [0, 1, 0, 0] };
let k = 0; const thick = [0, 0.02, 0.1, 0.3, 0.7, 1.1, 1.6, 2.1, 2.4], rows = s => { k = 0; return () => (k++ % 2 ? thick.slice(5) : thick.slice(1, 5)).map(v => v * s); }, sky = [0.35, 0.5, 0.8, 1], org = [0, 60, 0];
let worst = 0, change = 0, fogged = 0;
for (const s of [0.1, 1, 3]) for (const el of [0.05, 0.3, 0.9, 1.4]) for (const az of [0, 1.1, 2.9]) for (let ch = 0; ch < 3; ch++) {
 const d = [Math.cos(el) * Math.cos(az), Math.sin(el), Math.cos(el) * Math.sin(az)], K = mk(U, rows(s), ch), [l, a] = K.cam(org, d, 0, 1e9, true), want = sky[ch] * a + l, [got, al] = K.mirror(org, d, sky), [foggy] = mk({ ...U, fog: [0.8, 1, 0, 0] }, rows(s), ch).mirror(org, d, sky);
 worst = Math.max(worst, Math.abs(got - want) / want, Math.abs(al - 1)); change = Math.max(change, Math.abs(want / sky[ch] - 1)); fogged = Math.max(fogged, Math.abs(foggy - got));
}
ok(worst < 1e-6, `the mirrored sky is the sky a camera ray sees, clouds included: off by ${(worst * 100).toFixed(4)} % at most (the clouds change it by up to ${(change * 100).toFixed(0)} %)`);
ok(change > 0.3 && fogged === 0, 'the test sky has clouds, and the fog layer is not counted a second time');
const off = mk({ ...U, sky: [0, 0, 0, 0] }, rows(1), 0).mirror(org, [0, 1, 0], sky); ok(off === sky, 'without clouds the light passes as it is');
const pane = mk(U, rows(1), 0).mirror(org, [0.6, 0.6, 0.53], [0, 0, 0, 0]); ok(pane[1] > 0.5 && pane[1] < 1 && Number.isFinite(pane[0]), 'before a transparent background the clouds have their own opacity');
for (const f of ['wavefront/LogicKernel.js', 'PathTracerMegaKernel.js']) { const t = src('compute/' + f); ok((t.match(/getMirrorVeilFn \}\(/g) ?? []).length === 3 && />\s*\$\{ MIRROR_PDF \}\.0 \) \{\s*skyLight = \$\{ getMirrorVeilFn/.test(t), f + ' asks for it on narrow lobes and through glass'); }
console.log(bad ? `macro-tracer-mirror-check: ${bad} failed` : 'macro-tracer-mirror-check: ok'); process.exit(bad ? 1 : 0);
