/*
 * legacyMeasure - the legacy treeGeo numbers of tools/graph/legacyTrees.json, measured in Node.
 * Needs `npm i --no-save three@0.187.0 simplex-noise@4.0.3 @dgreenheck/ez-tree@1.1.0`; a document stub covers the canvases.
 *   node tools/graph/legacyMeasure.mjs [Species ...]   prints the JSON entries (tris / width / top, means over 8 seeds, twigs 1, snow 0)
 */
const ctx = () => new Proxy(function () {}, { get: (t, k) => (k === 'createLinearGradient' || k === 'createRadialGradient' ? () => ({ addColorStop() {} }) : k === 'getImageData' ? (x, y, w, h) => ({ data: new Uint8ClampedArray(w * h * 4) }) : k === 'measureText' ? () => ({ width: 0 }) : () => {}), set: () => true });
const el = () => { const L = {}; return { getContext: ctx, style: {}, width: 0, height: 0, addEventListener: (k, f) => (L[k] = f), removeEventListener() {}, set src(v) { setTimeout(() => L.error?.(new Error('no images')), 0); } }; };
globalThis.document = { createElement: el, createElementNS: el };
globalThis.location = { protocol: 'http:' };
globalThis.window = globalThis;
import { register } from 'node:module';
register('./legacyHook.mjs', import.meta.url);
const { treeGeo } = await import('../../src/gen/trees.js');
const SEEDS = [1, 2, 3, 4, 5, 6, 7, 8];
const tri = g => (g && g.index ? g.index.count / 3 : 0);
const sp = process.argv.slice(2);
const out = {};
for (const s of sp.length ? sp : ['Pine', 'Oak', 'Ash', 'Aspen', 'Birch', 'Alder', 'Beech', 'Hornbeam', 'Bush']) {
 out[s.toLowerCase()] = {};
 for (const z of s === 'Bush' ? ['1', '2', '3'] : ['Small', 'Medium', 'Large']) {
  let tris = 0;
  let width = 0;
  let top = 0;
  for (const sd of SEEDS) {
   const v = treeGeo(`${s} ${z}`, sd, 1, 0, null, 0, 0, undefined, 1);
   tris += tri(v.b) + tri(v.l) + tri(v.t) + tri(v.co);
   const bb = (v.b.computeBoundingBox(), v.b.boundingBox);
   width += Math.max(bb.max.x - bb.min.x, bb.max.z - bb.min.z);
   top += bb.max.y;
  }
  out[s.toLowerCase()][z] = { tris: Math.round(tris / 8), width: +(width / 8).toFixed(2), top: +(top / 8).toFixed(2) };
 }
}
console.log(JSON.stringify(out, null, 1));
