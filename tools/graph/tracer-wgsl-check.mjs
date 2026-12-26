/* node tools/graph/tracer-wgsl-check.mjs : every shader of Render mode's path tracer as the real app writes it for the 10 km world, both kernels (wavefront and mega), whole, without a graphics card. The app runs in Node on the counting device
   (tools/headless/countGpu.mjs, FS_GPU=count: plain JavaScript objects) and hands over each module's text; a second process compiles them with Tint on Dawn's null backend. After macro-wgsl-check.mjs, which does it for Live's materials. */
import nodefs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
const say = s => nodefs.writeSync(1, s + '\n');
if (process.argv[2] === '--compile') {
 const mods = JSON.parse(nodefs.readFileSync(process.argv[3], 'utf8')), { create, globals } = await import('webgpu'); Object.assign(globalThis, globals);
 const gpu = (globalThis.__gpu = create(['backend=null'])), ad = await gpu.requestAdapter(), dev = await ad.requestDevice({ requiredFeatures: ['subgroups', 'shader-f16', 'float32-filterable'].filter(f => ad.features.has(f)), requiredLimits: Object.fromEntries(['maxSampledTexturesPerShaderStage', 'maxStorageBuffersPerShaderStage', 'maxStorageTexturesPerShaderStage', 'maxBindingsPerBindGroup'].map(k => [k, ad.limits[k]])) });
 const keep = [], out = [];
 for (const m of mods) {
  const sm = dev.createShaderModule({ code: m.code }); keep.push(sm);
  const err = (await sm.getCompilationInfo()).messages.filter(x => x.type === 'error'), text = m.code.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
  let pipe = null; if (!err.length && /@compute/.test(text)) { dev.pushErrorScope('validation'); keep.push(dev.createComputePipeline({ layout: 'auto', compute: { module: sm, entryPoint: /@compute[\s\S]*?fn\s+(\w+)/.exec(text)[1] } })); pipe = (await dev.popErrorScope())?.message.slice(0, 300) ?? null; }
  out.push({ ...m, code: undefined, size: m.code.length, err: err.slice(0, 2).map(x => `${x.message.slice(0, 250)} | ${m.code.split('\n')[x.lineNum - 1]?.trim().slice(0, 160)}`), pipe, nan: text.match(/.{0,70}\b(NaN|Infinity)\b.{0,30}/)?.[0] ?? null, veil: /@compute/.test(text) && /fn getCloudVeil/.test(text) });
 }
 nodefs.writeSync(1, 'RESULT ' + JSON.stringify(out) + '\n'); process.exit(0);
}
process.env.FS_GPU = 'count';
const { boot, step, ready } = await import('../headless/app.mjs'), { GPU } = await import('../headless/countGpu.mjs');
const sleep = ms => new Promise(r => setTimeout(r, ms)), exit = process.exit.bind(process); setInterval(() => {}, 1000);
let now = null; const mods = new Map(); GPU.shader = d => { if (now && typeof d?.code === 'string' && !mods.has(d.code)) mods.set(d.code, { code: d.code, label: d.label ?? '', kernel: now }); };
const fs = await boot({ width: 340, height: 240 }).catch(e => { say('boot: ' + (e.stack ?? e)); exit(1); });
await fs.setMode('edit');
fs.applyState({ s: { world: { on: true, mtnH: 1500, erosion: 0.6, treeline: 1000, snowline: 1150 }, fog: { density: 0.00025, height: 120, on: false }, cam: { focal: 35, aspect: '3:2' }, sun: { azim: 200, elev: 40, intensity: 2 } }, cam: [0, 60, 0, -67, 240, -2275], objs: [['trees', { preset: 'Pine Medium', leaves: true, count: 4, width: 60, depth: 40, scale: 0.45, vary: 0.4 }, [0, 0, -60]]] });
fs.setView('cam'); await ready({ timeout: 20000 });
const m = fs.world(true); for (let i = 0; i < 480 && !m.grid; i++) await sleep(250);
fs.layout(); fs.applyCam(); const rs = fs.S().render; rs.samples = 4; rs.noise = 0; rs.denoise = true; fs.setLq(false);
now = 'wavefront'; const t = performance.now(), T = setTimeout(() => { say('FAIL Render mode did not start in 200 s'); exit(1); }, 200000);
await fs.setMode('render').catch(e => { say('setMode: ' + (e.stack ?? e)); exit(1); }); clearTimeout(T); say(`     render scene built in ${((performance.now() - t) / 1000).toFixed(1)} s`);
const run = async () => { for (let i = 0, q = 0, n = -1; i < 400 && q < 60; i++) { step(1); await sleep(20); q = mods.size === n ? q + 1 : 0; n = mods.size; } };
await run(); const pt = fs.pt(); say(`     wavefront: ${mods.size} modules`);
now = 'mega'; pt.useMegakernel(true); await run(); say(`     and mega: ${mods.size}`);
const file = path.join(os.tmpdir(), 'tracer-wgsl-' + process.pid + '.json'); nodefs.writeFileSync(file, JSON.stringify([...mods.values()]));
const r = spawnSync(process.execPath, [import.meta.filename, '--compile', file], { encoding: 'utf8', maxBuffer: 1 << 26 }), line = r.stdout?.split('\n').find(l => l.startsWith('RESULT '));
if (process.env.WGSL_KEEP) say(file); else nodefs.rmSync(file);
if (!line) { say(`FAIL the null backend crashed (status ${r.status}) ${r.stderr?.slice(0, 400)}`); exit(1); }
const all = JSON.parse(line.slice(7)), fails = [], ok = (c, m) => { say((c ? 'ok   ' : 'FAIL ') + m); if (!c) fails.push(m); };
for (const o of all) { if (process.env.TW || o.err.length || o.pipe || o.nan) say(`     ${o.kernel} ${o.label || '(no label)'} ${(o.size / 1024).toFixed(0)} kB ${o.err.join(' || ')} ${o.pipe ?? ''} ${o.nan ?? ''}`); }
for (const k of ['wavefront', 'mega']) ok(all.some(o => o.kernel === k && o.veil && !o.err.length), `${k}: the kernel with the cloud veil is among them, whole (${Math.max(0, ...all.filter(o => o.kernel === k).map(o => o.size / 1024)).toFixed(0)} kB)`);
ok(!all.some(o => o.err.length), `${all.filter(o => !o.err.length).length} of ${all.length} modules compile`);
ok(!all.some(o => o.pipe), 'each compute module makes a pipeline');
ok(!all.some(o => o.nan), 'no NaN or Infinity in the text');
say(fails.length ? `tracer-wgsl-check: ${fails.length} failed` : 'tracer-wgsl-check: ok'); exit(fails.length ? 1 : 0);
