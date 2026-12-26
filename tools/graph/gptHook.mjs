/* node --import ./tools/graph/gptHook.mjs file.mjs : maps the import-map alias gpt/ (index.html) to vendor/gpt/ and gives the DOM globals the app modules touch at import */
import { register } from 'node:module';
register('./gptLoader.mjs', import.meta.url);

const stub = () => new Proxy(function () {}, { get: (t, k) => (k === Symbol.toPrimitive ? () => '' : k === 'style' ? {} : k === 'getContext' ? () => stub() : k === 'width' || k === 'height' ? 1 : k === 'then' ? undefined : stub()), apply: () => stub(), construct: () => stub(), set: () => true });
const store = new Map();
const g = {
 document: { createElement: stub, createElementNS: stub, body: stub(), documentElement: stub(), addEventListener() {}, getElementById: () => stub(), querySelector: () => stub(), querySelectorAll: () => [], head: stub() },
 window: globalThis, location: { href: 'http://localhost/', search: '', hash: '', origin: 'http://localhost' }, localStorage: { getItem: k => store.get(k) ?? null, setItem: (k, v) => store.set(k, String(v)), removeItem: k => store.delete(k) },
 HTMLElement: class {}, HTMLCanvasElement: class {}, Image: class {}, requestAnimationFrame: () => 0, cancelAnimationFrame() {}, addEventListener() {}, removeEventListener() {}, devicePixelRatio: 1, innerWidth: 1280, innerHeight: 720, matchMedia: () => ({ matches: false, addEventListener() {} }), ResizeObserver: class { observe() {} }, MutationObserver: class { observe() {} },
};
for (const [k, v] of Object.entries(g)) if (!(k in globalThis)) Object.defineProperty(globalThis, k, { value: v, configurable: true, writable: true });
try { Object.defineProperty(globalThis.navigator, 'gpu', { value: { requestAdapter: async () => null }, configurable: true }); } catch { Object.defineProperty(globalThis, 'navigator', { value: { gpu: { requestAdapter: async () => null }, hardwareConcurrency: 4, userAgent: 'node' }, configurable: true }); }
globalThis.ImageData ??= class { constructor(w, h) { this.width = w; this.height = h; this.data = new Uint8ClampedArray(w * h * 4); } };
