/*
 * forest-path-check - the plant count of a real preset (scenes/forest-path.json: three pine layers, camera as saved) with the tree stand rows from the group trees (sinks/groupGeo.js) against the legacy
 * trees (gen/trees.js treeGeo): the ground-plant loop around the camera (features/plants.js rules, lib/plantRules.js) must keep within 3 % in total and 25 % per kind. Needs the legacy generator
 * (`npm i --no-save three@0.187.0 simplex-noise@4.0.3 @dgreenheck/ez-tree@1.1.0`).   node tools/graph/forest-path-check.mjs
 */
const ctx = () => new Proxy(function () {}, { get: (t, k) => (k === 'createLinearGradient' || k === 'createRadialGradient' ? () => ({ addColorStop() {} }) : k === 'getImageData' ? (x, y, w, h) => ({ data: new Uint8ClampedArray(w * h * 4) }) : () => {}), set: () => true });
const el = () => { const L = {}; return { getContext: ctx, style: {}, width: 0, height: 0, addEventListener: (k, f) => (L[k] = f), removeEventListener() {}, set src(v) { setTimeout(() => L.error?.(new Error('no images')), 0); } }; };
globalThis.document = { createElement: el, createElementNS: el };
globalThis.location = { protocol: 'http:' };
globalThis.window = globalThis;
import { register } from 'node:module';
import { readFileSync } from 'node:fs';
register('./legacyHook.mjs', import.meta.url);
const { loadNodes } = await import('./loadNodes.mjs');
await loadNodes();
const { treeGeo, REAL } = await import('../../src/gen/trees.js');
const { groupVariant } = await import('../../src/graph/sinks/groupGeo.js');
const { fitPlants, densities, SLOTS } = await import('../../src/graph/lib/plantRules.js');
const { mul, sstep } = await import('../../src/lib/util.js');
const s = JSON.parse(readFileSync('scenes/forest-path.json', 'utf8'));
let bad = 0;
const fail = m => (bad++, console.log('FAIL ' + m));
const host = { needleTex: () => ({}), frostTex: () => ({}), twigTex: () => ({ map: {} }) };
const rows = { legacy: [], group: [] };
for (const o of s.objs.filter(o => o[0] === 'trees')) {
 const p = o[1];
 const W = { legacy: [], group: [] };
 for (let k = 0; k < 6; k++) {
  const sd = p.seed + k * 17;
  for (const [n, g] of [['legacy', treeGeo(p.preset, sd, p.twigs, p.snow, null, REAL[p.preset], 0, undefined, 1)], ['group', groupVariant(p, sd, REAL[p.preset], null, host)]]) {
   const bb = g.b.boundingBox || (g.b.computeBoundingBox(), g.b.boundingBox);
   W[n].push([Math.max(bb.max.x, -bb.min.x, bb.max.z, -bb.min.z), bb.max.y]);
  }
 }
 const r = mul(p.seed);
 p.pts.forEach(([x, z], i) => {
  const sc = p.scale * (0.8 + r() * 0.4);
  for (const n of ['legacy', 'group']) {
   const w = W[n][i % 6];
   rows[n].push([x, z, sc * w[0], sc * w[1], 1]);
  }
 });
 console.log(p.preset, p.pts.length, 'width', ['legacy', 'group'].map(n => (W[n].reduce((a, b) => a + b[0], 0) / 6).toFixed(2)), 'h', ['legacy', 'group'].map(n => (W[n].reduce((a, b) => a + b[1], 0) / 6).toFixed(2)));
}
const cam = s.cam;
const R = 60;
const sdd = 7;
const run = TR => {
 const O = TR.map(w => [w[0], w[1], 0.45 + w[3] * 0.012]);
 const D = densities(TR, O);
 let n = [0, 0, 0, 0];
 const cx = cam[0];
 const cz = cam[2];
 const fx = cam[3] - cam[0];
 const fz = cam[5] - cam[2];
 const fl = Math.hypot(fx, fz);
 for (let iz = Math.floor((cz - R) / 3); iz <= (cz + R) / 3; iz++)
  for (let ix = Math.floor((cx - R) / 3); ix <= (cx + R) / 3; ix++) {
   const dx = ix * 3 - cx;
   const dz = iz * 3 - cz;
   if (dx * dx + dz * dz > R * R || (dx * fx + dz * fz) / fl < -8) continue;
   const r = mul(((ix * 73856093) ^ (iz * 19349663) ^ (sdd * 83492791)) | 0);
   for (const [kd, rate] of SLOTS) {
    const x = (ix + r()) * 3;
    const z = (iz + r()) * 3;
    const u = r();
    if (u > 0.95) continue;
    const rh = D.rho(x, z);
    const d = kd === 3 ? D.big(x, z) : kd === 0 ? 1 - sstep(0.1, 1, rh) : sstep(0.08, 0.5, rh) * (1 - sstep(1, 2.2, rh));
    if (u > d * rate || D.hit(x, z)) continue;
    n[kd]++;
   }
  }
 return n;
};
const A = run(rows.legacy);
const B = run(rows.group);
const sum = v => v.reduce((x, y) => x + y, 0);
console.log('plants per kind (grass fern bramble spruce): legacy trees', A.join(' '), ' group trees', B.join(' '));
if (Math.abs(sum(B) / sum(A) - 1) > 0.03) fail(`plants in view: ${sum(A)} vs ${sum(B)} (> 3 %)`);
A.forEach((a, k) => Math.abs(B[k] / a - 1) > 0.25 && fail(`plants kind ${k}: ${a} vs ${B[k]} (> 25 %)`));
console.log(bad ? `forest-path-check: ${bad} failed` : 'forest-path-check: ok');
process.exit(bad ? 1 : 0);
