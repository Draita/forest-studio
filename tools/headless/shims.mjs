/* Shared Node shims for the headless app (main thread and worker threads): 2D canvas on @napi-rs/canvas, Image, createImageBitmap, OffscreenCanvas,
   a file-backed fetch and an image-aware copyExternalImageToTexture for Dawn. No DOM here: the main thread adds happy-dom on top (app.mjs). */
import { Canvas, createCanvas, loadImage, Image as NImage, ImageData as NImageData } from '@napi-rs/canvas';
import { existsSync, mkdirSync, readFileSync, renameSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
/* the main checkout holds assets/local (gitignored): read from there when a file is missing in the worktree. Read-only. */
const MAIN = process.env.FS_MAIN_ROOT || 'C:/Users/Thijmen/Documents/forest-studio';
export const stats = { uploads: 0, uploadErrors: [], pendingImgs: 0, fetched: 0, missing: [], textures: 0, texFailed: [] };

/* a URL or path as the app writes it ('assets/x', '/src/x', 'http://localhost/assets/x', 'file:///...') to a file on disk, or null */
export function localFile(u) {
 u = String(u);
 let p;
 if (u.startsWith('file:')) p = fileURLToPath(u);
 else {
  if (/^(data|blob):/.test(u)) return null;
  if (/^https?:\/\//.test(u)) {
   const x = new URL(u);
   if (x.hostname !== 'localhost' && x.hostname !== '127.0.0.1') return null;
   p = decodeURIComponent(x.pathname);
  } else p = decodeURIComponent(u.split(/[?#]/)[0]);
  p = join(ROOT, p.replace(/^\/+/, ''));
 }
 if (existsSync(p) && statSync(p).isFile()) return p;
 const rel = p.replace(/\\/g, '/').replace(ROOT.replace(/\\/g, '/') + '/', '');
 const alt = join(MAIN, rel);
 if (rel !== p && existsSync(alt) && statSync(alt).isFile()) return alt;
 const pub = join(ROOT, 'public', rel); /* vite serves public/ at the root */
 if (existsSync(pub)) return pub;
 return null;
}

/* the one thing read from the network: the weights of the noise filter (Intel Open Image Denoise, Apache-2.0, 1.8 MB), from the address src/film.js has, once: then from node_modules/.cache. Without them Render's filter failed
   without a word and never finished */
const OIDN = /^https:\/\/cdn\.jsdelivr\.net\/npm\/oidn-weights@([\d.-]+)\/(\w+\.tza)$/;
export async function oidnWeights(u, real, dir = join(ROOT, 'node_modules', '.cache', 'oidn-weights')) {
 const [, v, n] = OIDN.exec(u) ?? [], f = n && join(dir, v + '-' + n), good = b => b.length > 1e5 && b[0] === 0xd7 && b[1] === 0x41; /* the file's own mark */
 if (!n) return null;
 if (existsSync(f)) { const b = readFileSync(f); if (good(b)) return b; }
 const r = await real(u), b = Buffer.from(await r.arrayBuffer());
 if (!r.ok || !good(b)) throw new TypeError('headless: no noise filter weights from ' + u + ' (' + r.status + ')');
 mkdirSync(dir, { recursive: true });
 writeFileSync(f + '.part', b);
 renameSync(f + '.part', f);
 return b;
}

const MIME = { json: 'application/json', js: 'text/javascript', png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp', glb: 'model/gltf-binary', gltf: 'model/gltf+json', hdr: 'image/vnd.radiance', exr: 'image/x-exr', bin: 'application/octet-stream', txt: 'text/plain', svg: 'image/svg+xml', wasm: 'application/wasm', gz: 'application/gzip' };
export function installFetch() {
 const real = globalThis.fetch;
 globalThis.fetch = async (input, init) => {
  const u = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
  if (/^data:/.test(u) || /^blob:/.test(u)) return real(input, init);
  const f = localFile(u);
  if (f) {
   await gate(u);
   stats.fetched++;
   const b = readFileSync(f);
   return new Response(b, { status: 200, headers: { 'content-type': MIME[f.split('.').pop().toLowerCase()] ?? 'application/octet-stream' } });
  }
  if (/^https?:\/\/(localhost|127\.0\.0\.1)/.test(u) || !/^[a-z]+:/i.test(u)) {
   stats.missing.push(u);
   return new Response('not found', { status: 404, statusText: 'Not Found' });
  }
  const w = await oidnWeights(u, real);
  if (w) return new Response(w, { status: 200, headers: { 'content-type': 'application/octet-stream' } });
  stats.missing.push(u); /* the network is off: nothing else is downloaded */
  throw new TypeError('headless: network access is off (' + u + ')');
 };
}

const gate = u => (held.on && /snow_\w*nor/.test(String(u)) ? new Promise(go => held.q.push(go)) : null);
const toBuf = async src => {
 if (typeof src === 'string') {
  await gate(src);
  const f = localFile(src);
  if (f) return readFileSync(f);
  if (/^data:/.test(src)) return Buffer.from(src.slice(src.indexOf(',') + 1), /;base64/.test(src.slice(0, src.indexOf(','))) ? 'base64' : 'utf8');
  if (/^blob:/.test(src)) return Buffer.from(await (await fetch(src)).arrayBuffer());
  throw new Error('image not found: ' + src);
 }
 if (src instanceof Blob) return Buffer.from(await src.arrayBuffer());
 return Buffer.from(src);
};

/* ---- canvas: napi canvases made to look enough like DOM canvases ---- */
const dress = c => {
 if (c.__dressed) return c;
 c.__dressed = true;
 c.style = {};
 c.addEventListener = c.removeEventListener = () => {};
 c.setAttribute = c.removeAttribute = c.append = c.appendChild = c.remove = c.focus = c.blur = () => {};
 c.dataset = {};
 c.classList = { add() {}, remove() {}, toggle() {}, contains: () => false };
 c.tagName = 'CANVAS'; c.nodeType = 1; c.isConnected = false; c.parentNode = null; c.children = [];
 c.getBoundingClientRect = () => ({ left: 0, top: 0, width: c.width, height: c.height, right: c.width, bottom: c.height });
 c.toBlob = (cb, type = 'image/png', q) => { const b = c.toBuffer(type === 'image/jpeg' ? 'image/jpeg' : type === 'image/webp' ? 'image/webp' : 'image/png'); cb(new Blob([b], { type })); };
 c.convertToBlob = async ({ type = 'image/png' } = {}) => new Promise(ok => c.toBlob(ok, type));
 c.transferToImageBitmap = () => new FsImageBitmap(c);
 return c;
};
export const make2d = (w = 300, h = 150) => dress(createCanvas(w | 0, h | 0));
/* the page canvas (#c, a fake WebGPU surface): drawImage(#c) draws pageHook.copy, a napi canvas the caller refreshes with syncPage() (app.mjs) after a frame */
export const pageHook = { el: null, copy: null };
export const unwrap = s => (s && s.__napi ? s.__napi : s && s === pageHook.el ? (pageHook.copy ??= make2d(s.width || 1, s.height || 1)) : s);
/* a <canvas> from index.html (#grain, #bloom, ...): happy-dom gives it no 2D context, so it is backed by a napi canvas */
export function backCanvas(el) {
 const back = make2d(el.width || 300, el.height || 150);
 el.__napi = back;
 for (const k of ['width', 'height']) Object.defineProperty(el, k, { get: () => back[k], set: v => { back[k] = v; }, configurable: true });
 el.getContext = (t, o) => (t === '2d' ? back.getContext('2d', o) : null);
 el.toDataURL = (...a) => back.toDataURL(...a);
 el.toBlob = (...a) => back.toBlob(...a);
 el.convertToBlob = (...a) => back.convertToBlob(...a);
 return el;
}
/* drawImage / createPattern take a napi canvas: hand them the one behind a DOM canvas */
export function patchContext() {
 const P = Object.getPrototypeOf(createCanvas(1, 1).getContext('2d'));
 if (P.__hl) return;
 P.__hl = true;
 for (const k of ['drawImage', 'createPattern']) { const f = P[k]; P[k] = function (s, ...a) { return f.call(this, unwrap(s), ...a); }; }
}
export class OffscreenCanvas { constructor(w, h) { return make2d(w, h); } }
export class FsImageBitmap {
 constructor(canvas) { this.canvas = canvas; this.width = canvas.width; this.height = canvas.height; }
 close() {}
}
/* an <img>: a real napi Image (drawImage only accepts those) with an own src accessor that fetches through the file-backed loader; onload / addEventListener('load') fire */
/* a browser needs a few ms for every image: the app has start-up order that relies on a load never finishing in the same turn (snowmat's ground bake vs main.js reaching its `let SNL`) */
/* snow ground-bake sources are held until boot has finished, see releaseHeld() */
export const held = { on: true, q: [] };
export const releaseHeld = () => { held.on = false; held.q.splice(0).forEach(f => f()); };
const LATENCY = +(process.env.FS_IMG_LATENCY ?? 60);
const SRC = Object.getOwnPropertyDescriptor(NImage.prototype, 'src').set;
export function FsImage(w, h) {
 const im = new NImage(w, h), l = {};
 let cur = '';
 Object.defineProperties(im, {
  src: {
   configurable: true,
   get: () => cur,
   set(v) {
    cur = v;
    stats.pendingImgs++;
    toBuf(v).then(b => {
     SRC.call(im, b);
     stats.textures++;
     return true;
    }, e => {
     stats.texFailed.push(String(v).slice(0, 100) + ' : ' + String(e?.message ?? e).slice(0, 80));
     return e;
    }).then(r => setTimeout(() => {
     stats.pendingImgs--;
     if (r === true) { im.onload?.({ target: im }); for (const f of l.load ?? []) f.call(im, { target: im }); }
     else { im.onerror?.(r); for (const f of l.error ?? []) f.call(im, r); }
    }, LATENCY + (cur.length > 0 ? 0 : 0)));
   }
  },
  addEventListener: { value: (t, f) => (l[t] ??= []).push(f) },
  removeEventListener: { value: (t, f) => (l[t] = (l[t] ?? []).filter(x => x !== f)) },
  decode: { value: () => Promise.resolve() },
  style: { value: {} }
 });
 return im;
}
FsImage.prototype = NImage.prototype;
export const createImageBitmap = async (src, ...rest) => {
 let o = rest.length > 1 || typeof rest[0] === 'object' ? rest[rest.length - 1] : undefined;
 if (src instanceof Blob || src instanceof ArrayBuffer || ArrayBuffer.isView(src)) src = await loadImage(await toBuf(src));
 else if (src instanceof FsImageBitmap) src = src.canvas;
 const w = src.width, h = src.height;
 const c = make2d(o?.resizeWidth ?? w, o?.resizeHeight ?? h);
 const g = c.getContext('2d');
 if (o?.imageOrientation === 'flipY') { g.translate(0, c.height); g.scale(1, -1); }
 if (src.data && !(src.getContext)) g.putImageData(src, 0, 0); else g.drawImage(src, 0, 0, c.width, c.height);
 return new FsImageBitmap(c);
};

/* RGBA bytes of any image source three hands to the GPU */
export function pixelsOf(s) {
 s = unwrap(s);
 if (s instanceof FsImageBitmap) s = s.canvas;
 if (s?.data && typeof s.data !== 'function' && s.width) return { data: s.data, width: s.width, height: s.height };
 if (s?.getContext) { const g = s.getContext('2d'); const d = g.getImageData(0, 0, s.width, s.height); return { data: d.data, width: d.width, height: d.height, keep: d }; }
 if (s instanceof NImage) { const c = make2d(s.width, s.height); c.getContext('2d').drawImage(s, 0, 0); const d = c.getContext('2d').getImageData(0, 0, c.width, c.height); return { data: d.data, width: d.width, height: d.height, keep: [c, d] }; }
 throw new Error('copyExternalImageToTexture: unsupported source ' + (s?.constructor?.name ?? typeof s));
}

/* Dawn's copyExternalImageToTexture takes no canvas or image: do getImageData + writeTexture instead (flipY and premultiply handled here) */
export function patchQueue(globals) {
 const Q = globals.GPUQueue.prototype;
 if (Q.__patched) return;
 Q.__patched = true;
 Q.copyExternalImageToTexture = function (src, dst, size) {
  try {
   stats.uploads++;
   return copyImg.call(this, src, dst, size);
  } catch (e) { /* three swallows errors from this call: keep them */
   stats.uploadErrors.push(String(e?.message ?? e).slice(0, 160));
   throw e;
  }
 };
 const copyImg = function (src, dst, size) {
  const px = pixelsOf(src.source), { data, width, height } = px; /* px stays referenced to the end: the bytes belong to an ImageData that frees them when collected */
  const w = size.width ?? size[0] ?? width, h = size.height ?? size[1] ?? height;
  const bpr = w * 4;
  const out = new Uint8Array(bpr * h);
  const ox = src.origin?.x ?? src.origin?.[0] ?? 0, oy = src.origin?.y ?? src.origin?.[1] ?? 0;
  for (let y = 0; y < h; y++) {
   const sy = src.flipY ? h - 1 - y : y;
   out.set(data.subarray(((sy + oy) * width + ox) * 4, ((sy + oy) * width + ox + w) * 4), y * bpr);
  }
  if (dst.premultipliedAlpha) for (let i = 0; i < out.length; i += 4) { const a = out[i + 3] / 255; out[i] = out[i] * a + 0.5; out[i + 1] = out[i + 1] * a + 0.5; out[i + 2] = out[i + 2] * a + 0.5; }
  const bgra = /^bgra/.test(dst.texture.format);
  if (bgra) for (let i = 0; i < out.length; i += 4) { const t = out[i]; out[i] = out[i + 2]; out[i + 2] = t; }
  const keep = px; /* eslint-disable-line */
  this.writeTexture({ texture: dst.texture, mipLevel: dst.mipLevel ?? 0, origin: dst.origin ?? [0, 0, 0], aspect: dst.aspect }, out, { bytesPerRow: bpr, rowsPerImage: h }, [w, h, size.depthOrArrayLayers ?? size[2] ?? 1]);
  if (keep.keep === 0) throw new Error('unreachable');
 };
}

/* globals every thread needs */
export function installCommon(globals) {
 patchContext();
 Object.assign(globalThis, globals);
 installFetch();
 patchQueue(globals);
 globalThis.OffscreenCanvas = OffscreenCanvas;
 globalThis.ImageBitmap = FsImageBitmap;
 globalThis.createImageBitmap = createImageBitmap;
 globalThis.ImageData = NImageData;
 globalThis.Image = FsImage;
 globalThis.self ??= globalThis;
}
