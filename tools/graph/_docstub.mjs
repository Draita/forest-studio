/* a minimal document for modules that build canvases or load images at import or build time (node checks only): an image "loads" the tick after src is set */
const ctx = () => ({ createImageData: (w, h) => ({ data: new Uint8ClampedArray(w * h * 4) }), putImageData() {}, getContext() { return this; }, drawImage() {}, fillRect() {}, width: 1, height: 1 });
const el = () => { const L = {}, o = Object.assign(ctx(), { style: {}, addEventListener(t, f) { (L[t] ??= []).push(f); }, removeEventListener() {} }); let s = ''; Object.defineProperty(o, 'src', { get: () => s, set: v => { s = v; setTimeout(() => (L.load ?? []).forEach(f => f({ type: 'load' })), 0); } }); return o; };
globalThis.document = { createElement: el, createElementNS: el };
globalThis.location = { protocol: 'http:', href: 'http://localhost/', origin: 'http://localhost' }; globalThis.navigator ??= { userAgent: 'node' };
