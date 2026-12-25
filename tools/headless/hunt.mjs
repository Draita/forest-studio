/*
 * hunt - scripted camera moves in one scene, checked for what a person sees while flying about in Live: blotches, flicker, flashes, stray pixels, hitches.
 *   node tools/headless/hunt.mjs "<scene or .json>" [--moves orbit,pan,dolly,strafe,tilt,stopgo,lens,relive|all] [--w 640] [--h 400] [--rest 80]
 *        [--out shots/hunt/<tag>] [--tag r1] [--save all|fail]
 * One scene per process, one run at a time (GPU). Each move starts from the scene's camera, is flown frame by frame (the app's loop, then a rest, so the
 * wall-clock timers of the moving/settled switch in src/main.js lqMoving run as for a person), and is then re-parked at 25 / 60 / 100 % of its path: the settled
 * picture there is compared with the moving frame (blotch). Failing checks are findings (exit 0); a crash is exit 1. Report: <out>/<scene>/report.json.
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { basename, resolve } from 'node:path';
import { createCanvas, ImageData } from '@napi-rs/canvas';
import { boot, step, readCanvas, ready, issues, shutdown } from './app.mjs';
import { guardStart, rest, peak } from './gpuSafe.mjs';
import { lum, blotch, flicker, flash, bad, diffImage, fit } from './metrics.mjs';

/* limits: a check fails above its value (settleFrames and hitches likewise) */
export const LIMITS = { blotchP99: 0.05, blotchMax: 0.1, parkedFlicker: 0.04 /* worst 16 px cell */, parkedP99: 0.006, flash: 0.04, fire: 20, black: 50, white: 50, settleFrames: 45, settleFlicker: 0.006 /* p99 of the cells */, hitchX: 3, hitchMs: 120, errors: 0 };

const a = process.argv.slice(2),
 opt = (k, d) => (a.includes('--' + k) ? a[a.indexOf('--' + k) + 1] : d),
 src = a[0],
 isFile = /\.(json|forest)$/i.test(src ?? ''),
 name = isFile ? basename(src).replace(/\.\w+$/, '') : src,
 W = +opt('w', 640),
 H = +opt('h', 400),
 REST = +opt('rest', 80),
 tag = opt('tag', 'r1'),
 save = opt('save', 'fail'),
 PROF = opt('prof', ''), /* --prof 120: CPU profile of every frame slower than this many ms */
 EVAL = opt('eval', ''), /* JS run after the scene is up, with fs in scope: an experiment switch, e.g. "fs.S().render.lq.gi=false; fs.lqReset()" */
 ALL = ['orbit', 'pan', 'dolly', 'strafe', 'tilt', 'stopgo', 'lens', 'relive'],
 want = opt('moves', 'all') === 'all' ? ALL : opt('moves').split(','),
 outDir = resolve(opt('out', `shots/hunt/${tag}`), (name ?? '').replace(/[^\w.-]+/g, '_'));
const say = s => process.stdout.write(s + '\n');
if (!src || want.some(m => ![...ALL, 'park'].includes(m))) {
 say('usage: node tools/headless/hunt.mjs "<scene or file>" [--moves ' + ALL.join(',') + '|all] [--w 640] [--h 400] [--rest 80] [--out dir] [--tag r1] [--save all|fail]');
 process.exit(1);
}
const sleep = ms => new Promise(r => setTimeout(r, ms));
let insp, gpuT, gpuL;
const prof = async m => { if (!insp) { insp = new (await import('node:inspector/promises')).Session(); insp.connect(); await insp.post('Profiler.enable'); await insp.post('Profiler.setSamplingInterval', { interval: 500 }); } return insp.post(m); };
try {
 await guardStart();
 globalThis.__streamMs = 240000;
 const fs = await boot({ width: W + 40, height: H + 40 }); /* the app keeps a 20 px margin round its view */
 if (!isFile && !fs.SCENES[name]) { say(`no scene "${name}". Scenes: ${Object.keys(fs.SCENES).join(', ')}`); await shutdown(1); }
 const st = isFile ? JSON.parse(readFileSync(src, 'utf8')) : structuredClone(fs.SCENES[name]);
 const dev = fs.renderer.backend.device;
 await fs.setMode('edit');
 fs.applyState(st);
 fs.setView('cam');
 const rd = await ready({ timeout: st.s?.world?.on ? 20000 : 90000 });
 if (!rd.ok) say('not everything finished loading: ' + JSON.stringify(rd));
 if (fs.S().world?.on) {
  const m = fs.world(true);
  for (let i = 0; i < 480 && !m.grid; i++) await sleep(250);
 }
 const { pcam, ctlC, THREE } = fs, RAD = Math.PI / 180;
 fs.setLq(true);
 await sleep(3000);
 await Promise.race([fs.lqReady?.(), sleep(90000)]);
 ctlC.enabled = false; /* last: Live lays the panes out again */
 fs.applyCam();
 fs.lodNow?.();
 const F0 = fs.S().cam.focal,
  P0 = { p: pcam.position.clone(), q: pcam.quaternion.clone(), t: ctlC.target.clone(), f: F0 };
 const dist = Math.max(2, P0.p.distanceTo(P0.t)), Y = new THREE.Vector3(0, 1, 0);
 const fwd = q => new THREE.Vector3(0, 0, -1).applyQuaternion(q), side = q => new THREE.Vector3(1, 0, 0).applyQuaternion(q);
 /* a pose: camera position, rotation, orbit target (kept dist ahead of the camera, or the control would turn the view back), focal */
 const mk = (p, q, f = F0) => ({ p, q, t: p.clone().add(fwd(q).multiplyScalar(dist)), f });
 const yaw = (q, deg) => new THREE.Quaternion().setFromAxisAngle(Y, deg * RAD).multiply(q);
 const setPose = o => {
  pcam.position.copy(o.p); pcam.quaternion.copy(o.q); ctlC.target.copy(o.t);
  if (fs.S().cam.focal !== o.f) (fs.S().cam.focal = o.f), fs.applyCam();
  pcam.updateMatrixWorld();
 };
 /* moves: n frames, pose(i) of frame i (null: leave the camera alone), hook(i) before the frame. Poses are relative to the scene camera P0 */
 const lerpTri = (i, n) => 1 - Math.abs((2 * i) / n - 1); /* 0 -> 1 -> 0 */
 const SG = i => (i < 12 ? i : i < 32 ? 12 : i < 44 ? i - 20 : 24); /* stopgo: moving frames so far */
 const MOVES = {
  /* out 12 degrees and back: it ends at the scene's own camera, a one-way 24 degree arc ended inside a wall in Snowy old town */
  orbit: { n: 48, pose: i => { const a = 12 * lerpTri(i, 47), q = yaw(P0.q, a), p = P0.t.clone().add(P0.p.clone().sub(P0.t).applyAxisAngle(Y, a * RAD)); return { p, q, t: P0.t.clone(), f: F0 }; } },
  pan: { n: 30, pose: i => mk(P0.p.clone(), yaw(P0.q, 3 * i)) },
  dolly: { n: 40, pose: i => mk(P0.p.clone().add(fwd(P0.q).multiplyScalar((20 * i) / 39)), P0.q) },
  strafe: { n: 40, pose: i => mk(P0.p.clone().add(side(P0.q).multiplyScalar((8 * i) / 39)), P0.q) },
  tilt: { n: 40, pose: i => mk(P0.p.clone(), P0.q.clone().multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), 25 * RAD * lerpTri(i, 39)))) },
  park: { n: 4, pose: () => mk(P0.p.clone(), P0.q.clone()) }, /* no move: only the parked checks */
  stopgo: { n: 44, pose: i => mk(P0.p.clone(), yaw(P0.q, 1.5 * SG(i))) },
  lens: { n: 80, pose: i => mk(P0.p.clone(), P0.q.clone(), [35, 85, 135, F0][Math.min(3, Math.floor(i / 20))]) },
  relive: { n: 36, pose: () => null, hook: i => { if (i === 0) fs.setLq(false); if (i === 5) fs.setLq(true); } }
 };
 const frame = async () => {
  const t = performance.now();
  step(1);
  fs.pass();
  await dev.queue.onSubmittedWorkDone();
  const ms = performance.now() - t;
  await rest(REST);
  return ms;
 };
 const run = async (n, each) => { for (let i = 0; i < n; i++) { const ms = await frame(); each?.(i, ms); } };
 const png = (img, rgba) => { const cv = createCanvas(img.width, img.height); cv.getContext('2d').putImageData(new ImageData(rgba ?? new Uint8ClampedArray(img.data.buffer, img.data.byteOffset, img.data.byteLength), img.width, img.height), 0, 0); return cv.toBuffer('image/png'); };
 const meanL = img => { const l = lum(img); let s = 0; for (let i = 0; i < l.length; i++) s += l[i]; return s / l.length; };
 const med = v => [...v].sort((x, y) => x - y)[v.length >> 1];
 mkdirSync(outDir, { recursive: true });
 const L = LIMITS, report = { scene: name, w: W, h: H, rest: REST, limits: L, moves: {} }, rows = [];
 const write = (f, buf) => writeFileSync(resolve(outDir, f), buf);

 /* the 10 km forest streams in while frames are drawn: wait until the picture stops changing, or its trees pop in during the first move (Mountain Valley: "blotch" 0.39) */
 if (fs.S().world?.on) {
  let prev = lum(await readCanvas()), calm = 0;
  for (let k = 0; k < 90 && calm < 3; k++) {
   await run(20);
   const cur = lum(await readCanvas());
   let d = 0;
   for (let i = 0; i < cur.length; i++) d += Math.abs(cur[i] - prev[i]);
   calm = d / cur.length < 0.0015 ? calm + 1 : 0;
   prev = cur;
  }
  say('forest settled');
 }
 if (EVAL) { await new Function('fs', `return (async () => { ${EVAL} })()`)(fs); await sleep(1500); await Promise.race([fs.lqReady?.(), sleep(90000)]); await run(40); say('eval done: ' + EVAL); }
 for (const mn of want) {
  const M = MOVES[mn], e0 = issues.length;
  say(`move ${mn} ...`);
  setPose(P0); /* back to the start and settle (relive may leave Live off) */
  await run(40);
  if (mn === 'relive') await Promise.race([fs.lqReady?.(), sleep(90000)]);
  ctlC.enabled = false;
  const base = await readCanvas(), baseL = meanL(base);
  const grabF = async () => fit(await readCanvas(), base.width, base.height); /* the moving picture is half size */
  const ms = [], imgs = [], bads = [];
  const t0 = performance.now();
  for (let i = 0; i < M.n; i++) {
   if (PROF) {
    if (!gpuT) {
     /* time spent inside the graphics calls themselves (shader and pipeline builds, uploads): the CPU profile only shows them as native time */
     gpuT = {};
     const wrap = (o, k) => { const f = o[k]; o[k] = function (...A) { const t = performance.now(), r = f.apply(this, A), g = (gpuT[k] ??= [0, 0, 0]); g[0]++; g[1] += performance.now() - t; if (k === 'writeBuffer') g[2] += A[4] ?? A[2]?.byteLength ?? 0; if (k === 'createRenderPipeline') (gpuL ??= []).push(A[0]?.label + ' ' + (A[0]?.fragment?.targets?.length ?? 0) + 't ' + (A[0]?.fragment?.module?.label ?? '')); return r; }; };
     for (const k of ['createRenderPipeline', 'createComputePipeline', 'createShaderModule', 'createBindGroup', 'createTexture', 'createBuffer', 'createBindGroupLayout', 'createPipelineLayout', 'createSampler']) wrap(dev, k);
     for (const k of ['submit', 'writeBuffer', 'writeTexture']) wrap(dev.queue, k);
    }
    for (const k in gpuT) gpuT[k] = [0, 0, 0];
    gpuL = [];
    await prof('Profiler.start');
   }
   M.hook?.(i);
   const o = M.pose(i);
   if (o) setPose(o);
   ctlC.enabled = false;
   if (mn === 'relive' && (i === 0 || i === 5)) await sleep(i === 5 ? 3000 : 0);
   ms.push(await frame());
   if (PROF) {
    const { profile: P } = await prof('Profiler.stop');
    if (ms.at(-1) > +PROF) {
     /* where a slow frame spent its CPU time: self time per function, with the callers of the top one */
     const dt = {}, par = {};
     P.samples.forEach((id, k) => (dt[id] = (dt[id] ?? 0) + (P.timeDeltas[k] ?? 0)));
     P.nodes.forEach(n => n.children?.forEach(c => (par[c] = n)));
     const by = {}, tot = {};
     for (const n of P.nodes) {
      const f = n.callFrame, key = `${f.functionName || '(anon)'} ${f.url.replace(/^.*[\\/]/, '')}:${f.lineNumber + 1}`, t = (dt[n.id] ?? 0) / 1000;
      by[key] = (by[key] ?? 0) + t;
      const seen = new Set();
      for (let q = n; q; q = par[q.id]) { const g = q.callFrame, k2 = `${g.functionName || '(anon)'} ${g.url.replace(/^.*[\\/]/, '')}:${g.lineNumber + 1}`; if (/main\.js|live[\\/]|view\.js/.test(g.url) && !seen.has(k2)) (seen.add(k2), (tot[k2] = (tot[k2] ?? 0) + t)); }
     }
     const top = o2 => Object.entries(o2).sort((x, y) => y[1] - x[1]).slice(0, 14).map(([k, v]) => `    ${Math.round(v)} ms  ${k}`).join('\n');
     if (gpuL.length) say('   pipelines: ' + gpuL.slice(0, 12).join(' | '));
     say('   gpu calls: ' + Object.entries(gpuT).filter(([, v]) => v[0]).map(([k, v]) => `${k} ${v[0]}x ${Math.round(v[1])} ms${v[2] ? ' ' + Math.round(v[2] / 1024) + ' KB' : ''}`).join(', '));
     say(`  profile ${mn} frame ${i} (${Math.round(ms.at(-1))} ms)\n   self:\n${top(by)}\n   app functions, with callees:\n${top(tot)}`);
    }
   }
   const im = await grabF();
   imgs.push(im);
   bads.push(bad(im));
  }
  const dbg = fs.lqDbg?.(), moving = fs.lqState?.().moving;
  /* path poses: 25 / 60 / 100 % (relive and the like have no path) */
  const idx = [0.25, 0.6, 1].map(f => Math.min(M.n - 1, Math.round(f * (M.n - 1))));
  /* park at the end, watch it settle */
  const endP = M.pose(M.n - 1);
  if (endP) setPose(endP);
  const settle = [];
  for (let i = 0; i < 90; i++) { await frame(); settle.push(await grabF()); }
  const fk9 = settle.slice(1).map((im, i) => flicker(settle[i], im)), fl = fk9.map(f => f.max), fp = fk9.map(f => f.p99);
  let sf = -1;
  for (let i = 0; i + 5 <= fp.length; i++) if (fp.slice(i, i + 5).every(v => v < L.settleFlicker)) { sf = i + 1; break; }
  const parked = Math.max(...fl.slice(-9));
  { /* the worst parked pair, for a look */
   const k = fl.length - 9 + fl.slice(-9).indexOf(parked), fk = flicker(settle[k], settle[k + 1]);
   say(`  parked flicker ${parked.toFixed(4)} at ${fk.at} (frames ${k},${k + 1}), mean ${fk.mean.toFixed(4)} p99 ${fk.p99.toFixed(4)}`);
   if (parked > L.parkedFlicker) { for (const [nm, b] of [['a', png(settle[k])], ['b', png(settle[k + 1])], ['diff', png(settle[k], diffImage(settle[k], settle[k + 1], 8))]]) write(`${mn}_parked_${nm}.png`, b); }
  }
  const last = imgs[imgs.length - 1], flashes = {
   stop2: flash(last, settle[1]), stop6: flash(last, settle[5]), stop20: flash(last, settle[19]), start: flash(base, imgs[Math.min(2, imgs.length - 1)])
  };
  /* blotch: moving frame vs the settled picture at the same pose */
  const bl = [];
  if (M.pose(0)) {
   for (const [k, ix] of idx.entries()) {
    let ref = settle[settle.length - 1];
    if (k < 2) { setPose(M.pose(ix)); await run(59); await frame(); ref = await grabF(); }
    /* the moving picture is drawn small and stretched: give the reference the same softness, or every edge counts as a blotch */
    const fr = imgs[ix].from;
    if (fr) ref = fit(fit(ref, fr[0], fr[1]), ref.width, ref.height);
    bl.push({ at: [25, 60, 100][k], ref, ...blotch(imgs[ix], ref), ix });
   }
  }
  const med0 = med(ms), hitch = ms.map((m, i) => (m > L.hitchX * med0 && m > L.hitchMs ? i : -1)).filter(i => i >= 0);
  const errs = issues.slice(e0).filter(i => i.kind === 'error');
  const fire = Math.max(...bads.map(b => b.fire)), black = Math.max(...bads.map(b => b.black)), white = Math.max(...bads.map(b => b.white));
  const bp = bl.length ? Math.max(...bl.map(b => b.p99)) : 0, bm = bl.length ? Math.max(...bl.map(b => b.max)) : 0;
  /* judged at the stop only: the first moving frames show another view (start), and Live off / on is another look */
  const fm = mn === 'relive' ? 0 : Math.max(flashes.stop2, flashes.stop6, flashes.stop20);
  const chk = [
   ['blotch p99', bp, L.blotchP99], ['blotch max', bm, L.blotchMax], ['parked flicker', parked, L.parkedFlicker], ['parked p99', Math.max(...fp.slice(-9)), L.parkedP99], ['flash', fm, L.flash],
   ['fire px', fire, L.fire], ['black px', black, L.black], ['white px', white, L.white], ['settle frames', sf < 0 ? 999 : sf, L.settleFrames],
   ['hitches', hitch.length, 0], ['errors', errs.length, L.errors]
  ].map(([c, v, lim]) => ({ check: c, value: +(+v).toFixed(4), limit: lim, pass: v <= lim }));
  const fails = chk.filter(c => !c.pass);
  report.moves[mn] = {
   frames: M.n, ms: ms.map(v => +v.toFixed(1)), medianMs: +med0.toFixed(1), hitchFrames: hitch, wallS: +((performance.now() - t0) / 1000).toFixed(1), movingAtEnd: moving, checks: chk,
   blotch: bl.map(({ ref, ...r }) => r), flashes, settleFrames: sf, parkedFlicker: parked, flickerCurve: fl.map(v => +v.toFixed(5)), bad: bads, errors: errs.map(i => i.msg.slice(0, 300)), lqDbg: dbg ? { giOk: dbg.giOk, fog: dbg.fog, bounce: dbg.bounce, env: dbg.env } : null, failed: fails.map(c => c.check)
  };
  for (const c of chk) rows.push([mn, c.check, c.value, c.limit, c.pass ? 'PASS' : 'FAIL']);
  if (fails.length || save === 'all') {
   for (const b of bl) {
    if (!(fails.length || save === 'all')) break;
    if (b.p99 > L.blotchP99 || b.max > L.blotchMax || save === 'all') {
     write(`${mn}_${b.at}_moving.png`, png(imgs[b.ix]));
     write(`${mn}_${b.at}_settled.png`, png(b.ref));
     write(`${mn}_${b.at}_diff.png`, png(imgs[b.ix], diffImage(imgs[b.ix], b.ref, 4)));
    }
   }
   if (!bl.length || fails.some(c => !/blotch/.test(c.check))) write(`${mn}_last_moving.png`, png(last));
   if (save === 'all') imgs.forEach((im, i) => i % 4 === 0 && write(`${mn}_f${String(i).padStart(3, '0')}.png`, png(im)));
  }
  say(`  ${mn}: ${fails.length ? 'FAIL ' + fails.map(c => c.check).join(', ') : 'ok'} (${(performance.now() - t0) / 1000 | 0} s, GPU peak ${peak()[0]} % ${peak()[1]} W ${peak()[2]} C)`);
 }
 writeFileSync(resolve(outDir, 'report.json'), JSON.stringify(report, null, 1));
 const pad = (s, n) => String(s).padEnd(n);
 say('\n' + pad('move', 8) + pad('check', 16) + pad('value', 10) + pad('limit', 8) + 'result');
 for (const r of rows) say(pad(r[0], 8) + pad(r[1], 16) + pad(r[2], 10) + pad(r[3], 8) + r[4]);
 say(`report: ${resolve(outDir, 'report.json')}`);
 await shutdown(0);
} catch (e) {
 say('hunt failed: ' + (e?.stack ?? e));
 issues.filter(i => i.kind === 'error').slice(0, 6).forEach(i => say(' - ' + i.msg.slice(0, 400)));
 await shutdown(1);
}
