// node tools/graph/macro-trees-check.mjs : determinism, chunk seams, density targets, p-linearity, speed for src/macro/trees.js
import { chunkTrees, pack16, windowPts, ROW } from '../../src/macro/trees.js';
import { vn } from '../../src/gen/forest.js';

const fails = [];
const ok = (c, m) => {
 if (!c) {
  fails.push(m);
  console.error('FAIL ' + m);
 }
};
// stub sampler; the real one comes from src/macro/sample.js
const stub = (alt, dens = 1) => ({
 M: (x, z) => 40 * vn(x / 300, z / 300, 3),
 alt: () => alt,
 slope: () => 0.2,
 aspect: () => 1.2,
 flow: () => 0,
 region: () => ({ density: dens, roughness: 0.5, peak: 0, disturbance: 0, kind: null }),
 water: () => 99,
 rock: () => 0,
 avalanche: () => 0
});
const W = { seed: 1234, cover: 1, treeline: 1800, snowline: 2400, windDir: 0.5 };
const Sm = {
 ...stub(0),
 alt: (x, z) => 450 + 1300 * (0.5 + 0.5 * vn(x / 400, z / 400, 9)),
 slope: (x, z) => 0.35 + 0.5 * vn(x / 90, z / 90, 2),
 water: (x, z) => 8 + 8 * vn(x / 120, z / 120, 5),
 region: (x, z) => ({ density: 0.7, roughness: 0.5, peak: 0, disturbance: vn(x / 300, z / 300, 8) > 0.5 ? 1 : 0, kind: 'burn' })
};
const keys = r => {
 const a = [];
 for (let i = 0; i < r.length; i += ROW) a.push(Array.from(r.subarray(i, i + ROW)).join(','));
 return a.sort();
};

// 1 determinism
const a = chunkTrees(W, Sm, 100, -200, 312);
ok(a.length > 0 && keys(a).join('|') === keys(chunkTrees(W, Sm, 100, -200, 312)).join('|'), 'deterministic');
ok(pack16(a).byteLength === (a.length / ROW) * 16, 'pack16 size');
// 2 seams: 2x2 chunks of 156 vs one 312 over the same area
const parts = [];
for (const [dx, dz] of [[0, 0], [156, 0], [0, 156], [156, 156]]) parts.push(...keys(chunkTrees(W, Sm, 100 + dx, -200 + dz, 156)));
const one = keys(a);
console.log('seams: 4 chunks', parts.length, 'vs 1 chunk', one.length);
ok(parts.sort().join('|') === one.join('|'), 'seams identical');
// 3 trees/ha at p = 1 (no clump noise, constant altitude)
const flat = { ...W, noClump: true };
const ha = S => {
 const r = chunkTrees(flat, S, 0, 0, 400);
 return r.length / ROW / 16;
};
const sp = ha(stub(1300)),
 br = ha(stub(300));
console.log('spruce zone trees/ha', sp.toFixed(0), ' broadleaf zone', br.toFixed(0));
ok(sp >= 200 && sp <= 500, 'spruce 200-500/ha');
ok(br >= 65 && br <= 300, 'low zone 65-300/ha');
// 4 p-linearity
const ratio = ha(stub(1300, 0.3)) / ha(stub(1300, 1));
console.log('p-linearity 0.3 vs 1:', ratio.toFixed(3));
ok(Math.abs(ratio - 0.3) < 0.04, 'p-linearity ~0.3');
// 4b G4 size gradient: sparse stands (low p x density) grow smaller trees (k x 0.6-1), so edges don't stand like walls. Mean scale, birch groups and krummholz out
const meanK = S => {
 const r = chunkTrees(flat, S, 0, 0, 400);
 let k = 0, n = 0;
 for (let i = 0; i < r.length; i += ROW) if (!(r[i + 7] & 12)) (k += r[i + 4]), n++;
 return k / n;
};
const kD = meanK(stub(1300, 1)), kS = meanK(stub(1300, 0.15));
console.log('G4 mean scale dense', kD.toFixed(3), 'sparse', kS.toFixed(3));
ok(kS < kD * 0.8 && kS > kD * 0.5, 'G4 sparse stands 0.5-0.8 x the dense scale');
// 4c minimum spacing: no two trees closer than 1.2 m (trunks must not intersect; the clump factor of the hard-core radius is floored at 0.7)
{
 let minD = 1e9, n = 0;
 for (const [x0, z0, p] of [[0, 0, 1], [800, 400, 1], [0, 0, 0.5]]) {
  const r = chunkTrees(flat, stub(1300, p), x0, z0, 300), g = new Map(), key = (a, b) => a * 4099 + b;
  for (let i = 0; i < r.length; i += ROW) { const k = key(Math.floor(r[i] / 4), Math.floor(r[i + 2] / 4)); (g.get(k) ?? g.set(k, []).get(k)).push(i); }
  for (let i = 0; i < r.length; i += ROW) for (let a = -1; a <= 1; a++) for (let c = -1; c <= 1; c++) for (const j of g.get(key(Math.floor(r[i] / 4) + a, Math.floor(r[i + 2] / 4) + c)) ?? []) if (j > i) (minD = Math.min(minD, Math.hypot(r[i] - r[j], r[i + 2] - r[j + 2]))), n++;
 }
 console.log('minimum tree spacing', minD.toFixed(2), 'm over', n, 'close pairs');
 ok(minD >= 1.2, 'minimum tree spacing >= 1.2 m');
}
// 5 speed
chunkTrees(W, Sm, 0, 0, 312);
const t0 = performance.now();
let n = 0;
for (let i = 0; i < 10; i++) n += chunkTrees(W, Sm, i * 312, 5000, 312).length / ROW;
console.log('ms per 312 m chunk:', ((performance.now() - t0) / 10).toFixed(1), ' trees/chunk', (n / 10).toFixed(0));
const wp = windowPts(W, Sm, -450, -450, 900, 6000);
console.log('windowPts total', wp.total, Object.fromEntries(Object.entries(wp.groups).map(([k, v]) => [k, v.length])));
ok(wp.total <= 6000 && wp.total > 0, 'window cap');
console.log(fails.length ? 'FAILED ' + fails.length : 'all ok');
process.exit(fails.length ? 1 : 0);
