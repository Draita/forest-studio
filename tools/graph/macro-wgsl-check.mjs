/* node tools/graph/macro-wgsl-check.mjs [k v] : the WGSL that the real app hands to createShaderModule for the 10 km world (ground chunks, steep and rock tiles, the window, the shadow pass, trees, ...), without a graphics card.
   The app runs in Node on the counting device (tools/headless/countGpu.mjs, FS_GPU=count), which hands every shader descriptor to GPU.shader; each unique module is then compiled by Tint on Dawn's null backend
   (create(['backend=null']), not d3d12: no card) with getCompilationInfo. Fails on a compile error, on "NaN" / "Infinity" in the text (a JavaScript number operator on a node, such as S * 25, writes NaN into the shader: the card's
   createShaderModule then dies where the CPU twin does not notice), and on more than 16 sampled textures or 16 samplers in one module (the limit per stage). Two processes (the app's Dawn and the null backend do not live in one):
   the app writes the modules to a file, a second run (--compile) compiles them. */
import nodefs from 'fs';
import os from 'os';
import path from 'path';
import { spawnSync } from 'child_process';
const say = s => nodefs.writeSync(1, s + '\n');
if (process.argv[2] === '--compile') {
 const mods = JSON.parse(nodefs.readFileSync(process.argv[3], 'utf8')).slice(+process.argv[4], +process.argv[5]);
 const { create } = await import('webgpu');
 const gpu = create(['backend=null']), ad = await gpu.requestAdapter(), dev = await ad.requestDevice({ requiredFeatures: ['subgroups', 'shader-f16'].filter(f => ad.features.has(f)) });
 globalThis.__held = [gpu, ad, dev]; /* referenced to the end: when node collected the instance in the middle of a batch, the next call into Dawn crashed (0xC0000005) */
 const texOf = c => new Set([...c.matchAll(/var\s+(\w+)\s*:\s*texture_(?!storage)\w+/g)].map(x => x[1])).size, smpOf = c => new Set([...c.matchAll(/var\s+(\w+)\s*:\s*sampler\w*/g)].map(x => x[1])).size;
 const out = [], keep = []; /* the modules stay referenced: a collected one crashed Dawn */
 for (const [code, label] of mods) {
  const sm = dev.createShaderModule({ code }); keep.push(sm);
  const info = await sm.getCompilationInfo(), err = info.messages.filter(x => x.type === 'error' && !/extension '(subgroups|f16)'/.test(x.message));
  out.push({ label, err: err.slice(0, 1).map(x => `${x.message.slice(0, 200)} (line ${x.lineNum})`), n: err.length, tex: texOf(code), smp: smpOf(code), nan: code.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '').match(/.{0,70}\b(NaN|-?Infinity)\b.{0,30}/)?.[0] ?? null });
 }
 nodefs.writeSync(1, 'RESULT ' + JSON.stringify(out) + '\n');
 process.exit(0);
} else {
 process.env.FS_GPU = 'count';
 const { vs, boot, step, ready } = await import('../headless/app.mjs');
 const { GPU, hookRenderer } = await import('../headless/countGpu.mjs');
 const { busyWorkers } = await import('../headless/workerHost.mjs');
 const sleep = ms => new Promise(r => setTimeout(r, ms)), exit = process.exit.bind(process);
 setInterval(() => {}, 1000);
 globalThis.__streamMs = 240000;
 const mods = new Map();
 GPU.shader = d => { if (typeof d?.code === 'string' && !mods.has(d.code)) mods.set(d.code, d.label ?? ''); };
 const world = { on: true, mtnH: 1500, erosion: 0.6, treeline: 1000, snowline: 1150 }, trees = ['trees', { preset: 'Pine Medium', leaves: true, count: 24, width: 160, depth: 40, scale: 0.45, vary: 0.4 }, [0, 0, -120]];
 const VIEWS = { k: { azim: 200, cam: [0, 60, 0, -67, 240, -2275] }, v: { azim: 300, cam: [0, 420, 0, -800, 0, 680] } };
 const fs = await boot({ width: 1240, height: 840 }).catch(e => { say('boot: ' + (e.stack ?? e)); exit(1); });
 hookRenderer(fs.renderer, c => (c.camera?.isPerspectiveCamera && c.textures?.length > 2 ? 'main' : c.textures?.[0]?.name || 'other'));
 const C = await vs().ssrLoadModule('/src/macro/chunks.js'), F = await vs().ssrLoadModule('/src/macro/forest.js'), { farStands } = await vs().ssrLoadModule('/src/macro/farStands.js'), cards = [];
 for (const n of process.argv.slice(2).length ? process.argv.slice(2) : Object.keys(VIEWS)) {
  const V = VIEWS[n];
  await fs.setMode('edit');
  fs.applyState({ s: { world, fog: { density: 0.00025, height: 120, on: false }, cam: { focal: 35, aspect: '3:2' }, sun: { azim: V.azim, elev: 40, intensity: 2 } }, cam: V.cam, objs: [trees] });
  fs.setView('cam');
  await ready({ timeout: 20000 });
  const m = fs.world(true);
  for (let i = 0; i < 480 && !m.grid; i++) await sleep(250);
  fs.layout(); fs.setLq(true);
  await sleep(3000);
  await Promise.race([fs.lqReady?.(), sleep(90000)]);
  fs.ctlC.enabled = false; fs.applyCam(); fs.lodNow?.();
  const t0 = performance.now(), busy = () => C.updateChunks(fs.pcam) || C.chunksLeft() > 0 || F.macroForest.update(fs.pcam) || busyWorkers() > 0;
  let quiet = 0;
  while (quiet < 40 && performance.now() - t0 < 300000) { GPU.take(); step(1); fs.pass(); const L = GPU.take(); quiet = !busy() && ![...L.values()].some(r => r.newShaders) ? quiet + 1 : 0; await sleep(5); }
  cards.push(farStands.state.mesh?.visible ? farStands.state.n : 0);
  say(`view ${n}: ${mods.size} shader modules so far, ${cards.at(-1)} far cards`);
 }
 const file = path.join(os.tmpdir(), 'wgsl-' + process.pid + '.json');
 nodefs.writeFileSync(file, JSON.stringify([...mods]));
 const all = []; let crashed = 0;
 for (let a = 0; a < mods.size; a += 8) {
  const r = spawnSync(process.execPath, [import.meta.filename, '--compile', file, a, a + 8], { encoding: 'utf8', maxBuffer: 1 << 26 }), line = r.stdout?.split('\n').find(l => l.startsWith('RESULT '));
  if (line) all.push(...JSON.parse(line.slice(7))); else { crashed++; say(`FAIL modules ${a} to ${a + 7}: the null backend crashed (status ${r.status})`); }
 }
 if (!process.env.WGSL_KEEP) nodefs.rmSync(file);
 const TEX = 48; /* the app asks the device for 48 sampled textures a stage (countGpu LIM, as the card gives) and the 16 samplers of the default limit */
 const fails = [], ok = (c, m) => { say((c ? 'ok   ' : 'FAIL ') + m); if (!c) fails.push(m); };
 ok(cards.every(n => n > 0) && all.some(o => /macroFarStands/.test(o.label)), `the far stands' cards are drawn (${cards.join(', ')}) and their shader is among the modules`);
 /* the far quads (cardMat.js): a shader that writes its own depth is run for every hidden pixel, and what does not decide whether a pixel stays belongs after the first discard */
 const quads = [...mods].filter(([c, l]) => /@fragment/.test(c) && /macroFarStands|macroTreesImp/.test(l)).map(([c]) => c), reads = quads.map(c => (c.slice(c.lastIndexOf('@fragment'), c.indexOf('discard')).match(/textureSample|textureLoad/g) ?? []).length);
 ok(quads.length > 1 && quads.every(c => !/frag_depth/.test(c)), `the shaders of the far trees and stands (${quads.length}) leave the depth to the card's early test`);
 ok(quads.every(c => c.includes('discard')) && Math.max(...reads) <= 3, `they read at most ${Math.max(...reads)} textures before a pixel is dropped (at most 3)`);
 for (const o of all) {
  if (o.n) say(`FAIL ${o.label || '(no label)'}: ${o.n} compile errors, first: ${o.err[0]}`);
  if (o.nan) say(`FAIL ${o.label || '(no label)'}: NaN or Infinity in the shader text: ${o.nan}`);
  if (o.tex > TEX || o.smp > 16) say(`FAIL ${o.label || '(no label)'}: ${o.tex} textures (at most ${TEX}), ${o.smp} samplers (at most 16)`);
 }
 ok(all.length > 10, `${all.length} shader modules compiled (the ground, tiles, window, shadow pass and trees among them)`);
 ok(!crashed, 'the null backend did not crash');
 ok(!all.some(o => o.n), `${all.filter(o => !o.n).length} of ${all.length} modules compile on the null backend`);
 ok(!all.some(o => o.nan), 'no NaN or Infinity in any shader text');
 ok(!all.some(o => o.tex > TEX || o.smp > 16), `at most ${Math.max(...all.map(o => o.tex))} sampled textures and ${Math.max(...all.map(o => o.smp))} samplers in one module (limits ${TEX} and 16)`);
 say(fails.length ? `macro-wgsl-check: ${fails.length} failed` : 'macro-wgsl-check: ok');
 exit(fails.length ? 1 : 0);
}
