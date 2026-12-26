/* Headless Forest Studio: the real, unmodified app (index.html -> src/home.js -> src/main.js) running in plain Node.js. No browser of any kind.
 *   import { boot, step, readCanvas } from './tools/headless/app.mjs';  const fs = await boot({ width, height });   // fs = window.fs, the app's #dev handle
 *   node tools/headless/app.mjs --check "Fog Grove" [--w 960 --h 600 --log]   boots, loads the preset, waits for the trees, prints a JSON summary, exits 0
 * Nothing is drawn: requestAnimationFrame is a queue that only runs when step(n) / globalThis.__fsStep(n) is called.
 *
 * What is real: three.js r187 WebGPURenderer on Dawn (the `webgpu` npm package, D3D12, NVIDIA adapter), every app module through vite's SSR transform
 *   (Svelte, ?worker&inline, import.meta.glob, json), 2D canvases and images on @napi-rs/canvas, worker threads on node:worker_threads.
 * What is shimmed: the DOM (happy-dom, loaded with the real index.html body), the page canvas (a fake WebGPU context over a Dawn texture), fetch (files from this
 *   worktree, else the main checkout, no network), requestAnimationFrame, ResizeObserver layout (every box is the window size), Dawn's copyExternalImageToTexture.
 *
 * Log of obstacles and fixes (plain sentences):
 *  - The importmap points three at CDN urls and main.js imports one CDN url directly: a vite resolveId plugin (tools/headless/vite.mjs) maps all of them to node_modules.
 *  - three and three/tsl are loaded natively once (as external file URLs) so every module shares the single three.webgpu.js instance; everything else goes through vite (ssr.noExternal).
 *  - Svelte must compile for the client: vite-plugin-svelte would use generate:'server' in SSR, so a tiny plugin calls svelte/compiler with generate:'client' itself.
 *  - Browser export conditions are set for vite's resolver so svelte resolves to its client build and mount() works.
 *  - ?worker&inline imports become a global Worker (workerHost.mjs) on worker_threads, whose script loads through its own vite instance (workerBoot.mjs).
 *  - Dawn rejects canvases and images in copyExternalImageToTexture: the queue method is replaced by getImageData + writeTexture (shims.mjs).
 *  - The canvas texture is recreated whenever canvas.width/height change; readCanvas() copies it to a buffer and returns RGBA.
 */
import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(HERE, '..', '..');

export const issues = [];
export const vs = () => state.vite; /* the vite server: ssrLoadModule('/src/...') gives the app's own module */
let LOG = false;
let state = null;

/* ---------------- the frame loop that never runs by itself ---------------- */
let rafId = 0;
const rafQ = new Map();
export function step(n = 1) {
 let ran = 0;
 for (let i = 0; i < n; i++) {
  const q = [...rafQ];
  rafQ.clear();
  const t = performance.now();
  for (const [, f] of q) { try { f(t); ran++; } catch (e) { note('error', 'frame callback: ' + (e?.stack ?? e)); } }
 }
 return ran;
}
const pending = () => rafQ.size;

let FAST = false;
/* failFast(true): an uncaught exception or unhandled rejection prints and ends the process with code 1 at once (default: only collected in `issues`) */
export const failFast = on => { FAST = on !== false; };
function note(kind, msg) {
 const s = String(msg).slice(0, 600);
 if (FAST && /^(unhandledRejection|uncaughtException)/.test(s)) { state?.out?.('FATAL ' + s); shutdown(1); }
 if (!issues.some(i => i.kind === kind && i.msg === s)) issues.push({ kind, msg: s });
}

/* ---------------- fake page canvas over a Dawn texture ---------------- */
function fakeContext(canvas) {
 let dev = null, tex = null, cfg = null, w = 0, h = 0;
 const make = () => {
  tex?.destroy?.();
  w = canvas.width || 1; h = canvas.height || 1;
  tex = dev.createTexture({ size: [w, h], format: cfg.format, usage: 0x10 | 0x01 | 0x04 | 0x02 });
 };
 const ctx = {
  canvas,
  configure(c) { LOG && state.out('[gpu] configure ' + c.format); cfg = c; dev = c.device; make(); state && (state.dev = dev); },
  getCurrentTexture() { if (!tex || w !== canvas.width || h !== canvas.height) make(); return tex; },
  unconfigure() { tex?.destroy?.(); tex = null; },
  get tex() { return tex; },
  get format() { return cfg?.format; },
  get device() { return dev; }
 };
 return ctx;
}

export async function readCanvas() {
 if (!state.ctx.device) return { width: state.canvas.width, height: state.canvas.height, data: new Uint8Array(state.canvas.width * state.canvas.height * 4) }; /* the renderer has not configured the surface yet: nothing drawn */
 const ctx = state.ctx, tex = ctx.getCurrentTexture(), dev = ctx.device;
 const w = tex.width, h = tex.height, bpr = Math.ceil((w * 4) / 256) * 256;
 const buf = dev.createBuffer({ size: bpr * h, usage: 0x01 | 0x08 /* COPY_DST | MAP_READ */ });
 const enc = dev.createCommandEncoder();
 enc.copyTextureToBuffer({ texture: tex }, { buffer: buf, bytesPerRow: bpr }, [w, h]);
 dev.queue.submit([enc.finish()]);
 await buf.mapAsync(1);
 const src = new Uint8Array(buf.getMappedRange());
 const data = new Uint8Array(w * h * 4);
 const bgra = /^bgra/.test(ctx.format);
 for (let y = 0; y < h; y++) {
  const row = src.subarray(y * bpr, y * bpr + w * 4);
  if (bgra) for (let i = 0; i < w * 4; i += 4) { data[y * w * 4 + i] = row[i + 2]; data[y * w * 4 + i + 1] = row[i + 1]; data[y * w * 4 + i + 2] = row[i]; data[y * w * 4 + i + 3] = row[i + 3]; }
  else data.set(row, y * w * 4);
 }
 buf.unmap(); buf.destroy();
 return { width: w, height: h, data };
}

/* ---------------- boot ---------------- */
export async function boot({ width = 960, height = 600, log = false } = {}) {
 if (state) return state.fs;
 LOG = log;
 state = {};
 const origErr = console.error.bind(console), origWarn = console.warn.bind(console), origLog = console.log.bind(console);
 console.error = (...a) => { note('error', a.map(String).join(' ')); LOG && origErr(...a); };
 console.warn = (...a) => { note('warn', a.map(String).join(' ')); LOG && origWarn(...a); };
 console.log = console.info = console.debug = (...a) => { LOG && origLog(...a); };
 state.out = origLog;
 process.on('unhandledRejection', e => note('error', 'unhandledRejection: ' + (e?.stack ?? e)));
 process.on('uncaughtException', e => note('error', 'uncaughtException: ' + (e?.stack ?? e)));

 /* WebGPU on Dawn */
 const { create, globals } = await import('webgpu');
 const gpu = process.env.FS_GPU === 'count' ? (await import('./countGpu.mjs')).gpu : create(['backend=d3d12', 'adapter=NVIDIA']); /* count: no graphics card, no pictures, only counts (countGpu.mjs) */
 Object.defineProperty(globalThis, 'navigator', { value: ({ gpu, userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) FsHeadless/1', platform: 'Win32', hardwareConcurrency: 8, language: 'en-US', languages: ['en-US'], maxTouchPoints: 0, serviceWorker: undefined, clipboard: {}, mediaDevices: undefined }), configurable: true, writable: true });
 if (LOG) { const ra = gpu.requestAdapter.bind(gpu); gpu.requestAdapter = async o => { state.out('[gpu] requestAdapter'); const a = await ra(o); state.out('[gpu] adapter ' + !!a); if (a) { const rd = a.requestDevice.bind(a); a.requestDevice = async d => { state.out('[gpu] requestDevice'); try { const r = await rd(d); state.out('[gpu] device ok'); return r; } catch (e) { state.out('[gpu] device fail ' + e); throw e; } }; } return a; }; }
 if (LOG) { const T = await import('three/webgpu'); const B = T.WebGPUBackend.prototype; for (const k of ['init', 'updateSize', 'createDefaultTexture', 'getContext', 'initTimestampQuery', 'hasFeatureAsync']) { const f = B[k]; if (typeof f !== 'function') continue; B[k] = function (...a) { state.out('[three] ' + k); const r = f.apply(this, a); r?.then?.(() => state.out('[three] ' + k + ' done'), e => state.out('[three] ' + k + ' failed ' + e)); return r; }; } }
 const { installCommon, make2d, backCanvas, pageHook } = await import('./shims.mjs');
 installCommon(globals);
 const { FsWorker, workerStats: ws } = await import('./workerHost.mjs');
 globalThis.Worker = FsWorker;
 ws.onError = m => note('error', m);

 /* DOM */
 const { Window } = await import('happy-dom');
 const win = new Window({ url: 'http://localhost/#dev', width, height, settings: { disableJavaScriptEvaluation: true, disableJavaScriptFileLoading: true, disableCSSFileLoading: true, disableComputedStyleRendering: true, navigator: { userAgent: 'FsHeadless' } } });
 const html = readFileSync(join(ROOT, 'index.html'), 'utf8');
 const body = html.slice(html.indexOf('<body>') + 6, html.lastIndexOf('</body>')).replace(/<script[\s\S]*?<\/script>/g, '');
 win.document.body.innerHTML = body;
 for (const el of win.document.querySelectorAll('canvas')) if (el.id !== 'c') backCanvas(el);
 const keep = new Set(['setTimeout', 'setInterval', 'clearTimeout', 'clearInterval', 'setImmediate', 'clearImmediate', 'queueMicrotask', 'fetch', 'Response', 'Request', 'Headers', 'URL', 'URLSearchParams', 'Blob', 'File', 'FormData', 'TextEncoder', 'TextDecoder', 'performance', 'crypto', 'structuredClone', 'console', 'AbortController', 'AbortSignal', 'navigator', 'Worker', 'Image', 'ImageData', 'OffscreenCanvas', 'createImageBitmap', 'ImageBitmap', 'requestAnimationFrame', 'cancelAnimationFrame', 'self', 'window', 'globalThis', 'process', 'MessageChannel', 'MessagePort', 'MessageEvent', 'BroadcastChannel', 'WebSocket', 'XMLHttpRequest', 'atob', 'btoa', 'ReadableStream', 'WritableStream', 'TransformStream', 'CompressionStream', 'DecompressionStream', 'Atomics', 'SharedArrayBuffer', 'WebAssembly', 'eval', 'Function']);
 const force = new Set(['Event', 'EventTarget', 'CustomEvent']);
 const names = new Set([...Object.getOwnPropertyNames(win), ...Object.getOwnPropertyNames(Object.getPrototypeOf(win))]);
 for (const k of names) {
  if (keep.has(k) || /^(constructor|__)/.test(k)) continue;
  if (k in globalThis && !force.has(k) && !['location', 'document', 'localStorage', 'sessionStorage', 'addEventListener', 'removeEventListener', 'dispatchEvent', 'getComputedStyle', 'matchMedia', 'innerWidth', 'innerHeight', 'outerWidth', 'outerHeight', 'devicePixelRatio', 'history', 'screen', 'scrollTo', 'scroll', 'focus', 'blur', 'open', 'close', 'alert', 'confirm', 'prompt', 'getSelection', 'visualViewport', 'ResizeObserver', 'IntersectionObserver', 'MutationObserver'].includes(k)) continue;
  let v;
  try { v = win[k]; } catch { continue; }
  if (typeof v === 'function' && !/^[A-Z]/.test(k)) v = v.bind(win);
  try { Object.defineProperty(globalThis, k, { value: v, configurable: true, writable: true }); } catch {}
 }
 globalThis.window = globalThis;
 globalThis.self = globalThis;
 globalThis.top = globalThis.parent = globalThis;
 Object.assign(globalThis, { innerWidth: width, innerHeight: height, outerWidth: width, outerHeight: height, devicePixelRatio: 1 });
 globalThis.requestAnimationFrame = f => (rafQ.set(++rafId, f), rafId);
 globalThis.cancelAnimationFrame = id => rafQ.delete(id);
 globalThis.__fsStep = step;
 globalThis.requestIdleCallback = f => setTimeout(() => f({ didTimeout: false, timeRemaining: () => 10 }), 1);
 globalThis.cancelIdleCallback = clearTimeout;
 const doc = win.document;
 /* every element is as large as the window: the app lays its viewports out from getBoundingClientRect / clientWidth */
 const EP = Object.getPrototypeOf(doc.body).constructor.prototype;
 for (let p = EP; p && p !== Object.prototype; p = Object.getPrototypeOf(p)) {
  if (Object.prototype.hasOwnProperty.call(p, 'getBoundingClientRect')) {
   p.getBoundingClientRect = function () { return { x: 0, y: 0, left: 0, top: 0, width: this.width || innerWidth, height: this.height || innerHeight, right: innerWidth, bottom: innerHeight, toJSON() {} }; };
   /* happy-dom keeps these on HTMLElement, below the prototype that has getBoundingClientRect: #main read 0 x 0 and the app laid out no viewport */
   for (const [k, f] of [['clientWidth', e => e.width || innerWidth], ['clientHeight', e => e.height || innerHeight], ['offsetWidth', e => e.width || innerWidth], ['offsetHeight', e => e.height || innerHeight]]) for (const q of new Set([p, win.Element?.prototype, win.HTMLElement?.prototype].filter(Boolean))) Object.defineProperty(q, k, { get() { return f(this); }, configurable: true });
   break;
  }
 }
 const mkEl = doc.createElement.bind(doc);
 doc.createElement = (tag, o) => (String(tag).toLowerCase() === 'canvas' ? make2d(300, 150) : mkEl(tag, o));
 const mkNS = doc.createElementNS.bind(doc);
 doc.createElementNS = (ns, tag, o) => {
  const t = String(tag).toLowerCase();
  return t === 'canvas' ? make2d(300, 150) : t === 'img' ? globalThis.Image() : mkNS(ns, tag, o);
 };
 const c = doc.getElementById('c');
 if (!c) throw new Error('index.html has no #c canvas');
 const ctx = fakeContext(c);
 state.ctx = ctx;
 c.width = width; c.height = height;
 c.getContext = t => (LOG && state.out('[gpu] getContext ' + t), t === 'webgpu' ? ctx : null);
 c.getBoundingClientRect = () => ({ x: 0, y: 0, left: 0, top: 0, width: c.width, height: c.height, right: c.width, bottom: c.height });
 c.toBlob = async cb => { const r = await readCanvas(); const k = make2d(r.width, r.height); k.getContext('2d').putImageData(new ImageData(new Uint8ClampedArray(r.data), r.width, r.height), 0, 0); k.toBlob(cb); };
 state.canvas = c;
 pageHook.el = c;

 /* the app */
 const { createVite } = await import('./vite.mjs');
 const vite = (state.vite = await createVite());
 state.t0 = performance.now();
 await vite.ssrLoadModule('/src/home.js');
 const t = Date.now();
 while (!globalThis.fs?.setLq) {
  if (issues.some(i => /unhandledRejection|uncaughtException/.test(i.msg))) throw new Error('boot failed: ' + issues.map(i => i.msg).join('\n').slice(0, 2500));
  if (Date.now() - t > 240000) throw new Error('the app did not publish window.fs in time. Issues: ' + JSON.stringify(issues.slice(0, 8)));
  if (LOG && Date.now() - (state.lastTick ?? 0) > 10000) { state.lastTick = Date.now(); state.out('[boot] workers ' + JSON.stringify((await import('./workerHost.mjs')).workerStats) + ' ' + doc.getElementById('bootT').textContent + ' ; ' + [...vite.environments.ssr.moduleGraph.idToModuleMap.keys()].length + ' modules loaded, last: ' + [...vite.environments.ssr.moduleGraph.idToModuleMap.keys()].slice(-2).join(' | ') + ' raf queued ' + rafQ.size); }
  await new Promise(r => setTimeout(r, 200));
 }
 state.fs = globalThis.fs;
 (await import('./shims.mjs')).releaseHeld(); /* now the ground bake may finish: main.js has initialised everything it touches */
 await new Promise(r => setTimeout(r, 300));
 return state.fs;
}

/* A CPU copy of the page canvas for drawImage(#c, ...) (the app's grab / quick-render / film code draws the WebGPU canvas into a 2D canvas, which is synchronous,
   while reading the Dawn texture back is not). Call `await syncPage()` after the frame you want drawn, before calling anything that does drawImage(canvas). Returns the napi canvas. */
export async function syncPage() {
 const r = await readCanvas();
 const { pageHook, make2d } = await import('./shims.mjs');
 if (!pageHook.copy || pageHook.copy.width !== r.width || pageHook.copy.height !== r.height) pageHook.copy = make2d(r.width, r.height);
 pageHook.copy.getContext('2d').putImageData(new ImageData(new Uint8ClampedArray(r.data.buffer), r.width, r.height), 0, 0);
 return pageHook.copy;
}

/* Everything the scene waits on, without drawing a frame: trees grown, images decoded, worker jobs answered, and quiet for `settle` ms.
   Returns { ok, waitedMs, pendingImages, busyWorkers } (ok false = the timeout hit first; the numbers say what was still open). */
export async function ready({ timeout = 120000, settle = 400 } = {}) {
 const fs = state.fs, t0 = Date.now();
 const { stats } = await import('./shims.mjs');
 const { busyWorkers } = await import('./workerHost.mjs');
 let quiet = 0;
 while (Date.now() - t0 < timeout) {
  await fs.treesDone?.();
  await fs.wellsIdle?.();
  const open = stats.pendingImgs + busyWorkers();
  quiet = open ? 0 : quiet + 1;
  if (quiet * 100 >= settle) return { ok: true, waitedMs: Date.now() - t0, pendingImages: 0, busyWorkers: 0 };
  await new Promise(r => setTimeout(r, 100));
 }
 return { ok: false, waitedMs: Date.now() - t0, pendingImages: stats.pendingImgs, busyWorkers: busyWorkers() };
}

/* Ends the run for sure: worker threads terminated, vite closed (3 s at most), then process.exit. */
export async function shutdown(code = 0) {
 const kill = setTimeout(() => process.exit(code), 4000);
 try { await (await import('./workerHost.mjs')).terminateAll(); } catch {}
 try { await Promise.race([state?.vite?.close(), new Promise(r => setTimeout(r, 3000))]); } catch {}
 clearTimeout(kill);
 process.exit(code);
}

/* ---------------- CLI: --check ---------------- */
/* mean RGBA of the procedural snow maps and the ground bake (CPU side, nothing drawn): a dark ground can start here */
async function snowStats() {
 const m = await state.vite.ssrLoadModule('/src/snowmat.js');
 const { pixelsOf } = await import('./shims.mjs');
 const out = {};
 for (const k of ['snowN', 'snowF', 'snowC', 'snowA', 'snowR', 'groundN']) {
  const t = m[k];
  if (!t?.image) { out[k] = 'none'; continue; }
  try {
   const g = t.image.getContext('2d'), probe = g.getImageData(0, 0, 64, 64).data; out[k + '_big'] = [512, 1024, 2048].map(n => { try { const r = g.getImageData(0, 0, n, n); return [n, r.data?.length, r.width, r.height]; } catch (e) { return [n, 'ERR ' + e.message]; } });
   out[k + '_probe'] = [probe.length, probe[0], probe[1], probe[2], probe[3], t.image.width, t.image.height];
   const px = pixelsOf(t.image), { data, width, height } = px, mean = [0, 0, 0, 0], st = Math.max(1, ((width * height) / 20000) | 0);
   let n = 0;
   for (let i = 0; i < width * height; i += st, n++) for (let c = 0; c < 4; c++) mean[c] += data[i * 4 + c];
   void px.keep;
   out[k] = { kind: t.image.constructor?.name, dl: data?.length, size: width + 'x' + height, mean: mean.map(v => +(v / n).toFixed(1)), colorSpace: t.colorSpace, flipY: t.flipY, premultiplyAlpha: t.premultiplyAlpha };
  } catch (e) { out[k] = 'unreadable: ' + e.message; }
 }
 const sm = m.snowMat;
 out.snowMat = { color: sm.color?.getHexString?.(), map: !!sm.map, normalMap: !!sm.normalMap, roughness: sm.roughness, metalness: sm.metalness };
 return out;
}
async function check(name, o, live) {
 const fs = await boot(o);
 const t0 = performance.now();
 await fs.setMode('edit');
 fs.applyState(structuredClone(fs.SCENES[name]));
 fs.setView('cam');
 const sleep = ms => new Promise(r => setTimeout(r, ms));
 await sleep(500);
 if (typeof fs.treesDone === 'function') await fs.treesDone();
 await sleep(1500);
 if (typeof fs.treesDone === 'function') await fs.treesDone();
 let meshes = 0, tris = 0, objects = 0;
 const mats = new Set(), texs = new Set();
 fs.scene.traverse(ob => {
  objects++;
  if (ob.isMesh || ob.isInstancedMesh || ob.isPoints || ob.isLine) {
   meshes++;
   const g = ob.geometry, n = (g?.index?.count ?? g?.attributes?.position?.count ?? 0) / 3;
   tris += n * (ob.isInstancedMesh ? ob.count : 1);
   for (const m of [].concat(ob.material ?? [])) { mats.add(m); for (const v of Object.values(m)) if (v?.isTexture) texs.add(v); }
  }
 });
 const { stats } = await import('./shims.mjs');
 const { workerStats } = await import('./workerHost.mjs');
 const withImg = [...texs].filter(t => t.image && (t.image.width || t.image.data));
 let liveR;
 if (live) {
  const t1 = Date.now(), sl = ms => new Promise(r => setTimeout(r, ms));
  const { busyWorkers: bw } = await import('./workerHost.mjs');
  fs.setLq(true);
  /* Live's build is queued behind the scheduler's timers (hands off 800 ms, then 'tracer' 400 ms): wait those out, then for the queue itself, polling, no frames */
  let done = false, rounds = 0;
  await sl(3000);
  while (Date.now() - t1 < 90000) {
   rounds++;
   const t2 = Date.now();
   await Promise.race([fs.lqReady(), sl(5000)]);
   if (Date.now() - t2 < 4900) { await sl(600); if (!bw() || rounds > 2) { done = true; break; } }
  }
  liveR = { buildFinished: done, waitedMs: Date.now() - t1, rounds, lqState: fs.lqState?.(), busyWorkers: bw(), busy: (await import('./workerHost.mjs')).busyList(), giOk: fs.lqDbg?.().giOk, gi: !!fs.lqDbg?.().gi, ptScene: !!fs.pt?.(), pendingImages: stats.pendingImgs, note: 'no frames were drawn' };
 }
 return {
  live: liveR,
  scene: name, size: `${o.width}x${o.height}`, seconds: +((performance.now() - t0) / 1000).toFixed(1),
  sceneObjects: objects, meshes, triangles: Math.round(tris), materials: mats.size,
  uploads: { copied: stats.uploads, failed: stats.uploadErrors.slice(0, 5) },
  snow: o.snow ? await snowStats() : undefined,
  textures: { onMaterials: texs.size, withPixels: withImg.length, imagesDecoded: stats.textures, failedToLoad: stats.texFailed.length, failed: stats.texFailed.slice(0, 10) },
  files: { fetched: stats.fetched, missing: stats.missing.slice(0, 15) },
  workers: workerStats,
  pendingFrameCallbacks: pending(),
  issues: issues.filter(i => i.kind === 'error' || i.kind === 'warn').slice(0, 40)
 };
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
 const a = process.argv.slice(2);
 const arg = k => { const i = a.indexOf('--' + k); return i < 0 ? undefined : a[i + 1]; };
 const name = arg('check');
 if (!name) { console.error('usage: node tools/headless/app.mjs --check "Fog Grove" [--w 960 --h 600] [--log]'); process.exit(1); }
 const o = { width: +(arg('w') ?? 960), height: +(arg('h') ?? 600), log: a.includes('--log'), snow: a.includes('--snow') };
 let code = 0;
 try {
  failFast(a.includes('--failfast'));
  const r = await check(name, o, a.includes('--live'));
  const n = Math.min(2, +(arg('step') ?? 0));
  if (n) { r.stepped = step(n); await new Promise(k => setTimeout(k, 1500)); { const { stats } = await import('./shims.mjs'); r.uploadsAfterStep = { copied: stats.uploads, failed: stats.uploadErrors.slice(0, 5) }; } r.afterStep = issues.filter(i => i.kind === 'error' || i.kind === 'warn').slice(r.issues.length).slice(0, 20); }
  state.out(JSON.stringify(r, null, 1));
 } catch (e) {
  state?.out?.('FAILED: ' + (e?.stack ?? e));
  state?.out?.(JSON.stringify(issues.slice(0, 20), null, 1));
  code = 1;
 }
 await shutdown(code);
 process.exit(code);
}
