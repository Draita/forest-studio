/* foliage-fine-check - L3 equivalence of the fine forest / foliage nodes against the legacy wrappers.
 *   forest.generate vs legacy.forest over option sets x seeds: same scene (content hash), same terrain patch, layers' Points = the scene's pts rows (count, x / z / k / yaw)
 *   foliage.plants / foliage.life vs legacy.plants / legacy.life: same output hash for a set of settings
 *   foliage.grass / fern / bramble / spruce: finite, deterministic, indices in range, the 6 grass variants differ
 *   plant chain (plantPoints -> plantFit -> filters -> instances) vs the old lifePlants cell loop: counts per kind within 2 %, per-block distribution, nothing in water / trunks, deterministic
 *   foliageGeo ports vs the original gen/props.js + gen/life.js builders: vertex count, index count, bounds (needs three.core.js: set THREE_CORE, see threeLoader.mjs; skipped without it)
 *   node tools/graph/foliage-fine-check.mjs [--seeds=4]   Exit 1 on any difference. Called by tools/graph-check.mjs. */
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { loadNodes, rootDir } from './loadNodes.mjs';

const imp = p => import(pathToFileURL(join(rootDir, p)).href);
const registry = await loadNodes();
const { hashAny, makePoints } = await imp('src/graph/core/types.js');
const { buildInputs } = await imp('src/graph/core/eval.js');
const { Budget } = await imp('src/graph/core/budget.js');
const SEEDS = +(process.argv.find(a => a.startsWith('--seeds='))?.slice(8) ?? 4);
let bad = 0;
const fail = m => (bad++, console.log('FAIL ' + m));
const ctx = () => ({ rng: Math.random, seed: 1, nodeId: 'x', budget: new Budget({ total: 1e7 }).forNode('x'), tile: null, time: null });
const run = (type, linked = {}, params = {}) => {
 const def = registry.get(type);
 const node = { id: 'x', type, params: { ...Object.fromEntries(Object.entries(def.params).map(([k, p]) => [k, p.default])), ...params } };
 return def.run(buildInputs(def, node, linked), ctx());
};

/* forest */
const sets = [{}, { water: 'river', riverW: 6 }, { mix: 'spruce', trees: 800 }, { mix: 'broadleaf', clearings: 0.8 }, { shape: 'ridge', snow: 0.9 }, { mix: 'custom', wSpruce: 30, wBirch: 70, trees: 400 }, { water: 'lake', frozen: 'yes' }];
let nf = 0;
for (const s of sets)
 for (let seed = 1; seed <= SEEDS; seed++) {
  const p = { seed, area: 300, ...s };
  const a = run('legacy.forest', {}, p);
  const b = run('forest.generate', {}, p);
  nf++;
  if (hashAny(a.scene) !== hashAny(b.scene)) fail(`forest scene ${JSON.stringify(s)} seed ${seed}`);
  if (hashAny(a.terrain) !== hashAny(b.terrain)) fail(`forest terrain ${JSON.stringify(s)} seed ${seed}`);
  const rows = a.scene.objs.filter(o => o[0] === 'trees');
  if (rows.length !== b.layers.length) fail(`forest layers ${rows.length} vs ${b.layers.length}`);
  rows.forEach((o, k) => {
   const L = b.layers[k];
   const pts = o[1].pts;
   if (!L || L.points.n !== pts.length) return fail(`forest layer ${k} points ${L?.points.n} vs ${pts.length}`);
   pts.forEach((t, j) => {
    const x = o[2][0] + t[0];
    const z = o[2][2] + t[1];
    if (Math.abs(L.points.P[3 * j] - x) > 1e-4 || Math.abs(L.points.P[3 * j + 2] - z) > 1e-4 || L.points.scale[j] !== Math.fround(t[2]) || Math.abs(L.points.rot[j] - t[4]) > 1e-5) bad++ || console.log(`FAIL forest point ${k}/${j}`);
   });
  });
 }
console.log(`forest: ${nf} cases`);

/* a river Curves: runs, deterministic */
{
 const river = { count: 1, offsets: [0, 3], P: new Float32Array([-100, 0, 0, 0, 0, 0, 100, 0, 0]), radius: new Float32Array([3, 3, 3]), attrs: {} };
 const r1 = run('forest.generate', { river }, { seed: 2, water: 'river', riverW: 6 });
 const r2 = run('forest.generate', { river }, { seed: 2, water: 'river', riverW: 6 });
 if (hashAny(r1.scene) !== hashAny(r2.scene)) fail('forest.generate not deterministic');
}

/* life / plants contract */
for (const par of [{}, { plants: false }, { plantAmt: 0.5 }]) {
 const a = run('legacy.plants', {}, par);
 const b = run('foliage.plants', {}, par);
 if (hashAny(a) !== hashAny(b)) fail(`plants ${JSON.stringify(par)}`);
 const la = run('legacy.life', { plants: a }, { amount: 0.7, reroll: 3 });
 const lb = run('foliage.life', { plants: b }, { amount: 0.7, reroll: 3 });
 if (hashAny(la) !== hashAny(lb)) fail(`life ${JSON.stringify(par)}`);
}
console.log('life/plants: ok');

/* asset nodes */
const finite = (a, m) => a.every(Number.isFinite) || fail(m + ' not finite');
for (const [id, n] of [['foliage.grass', 6], ['foliage.fern', 4], ['foliage.bramble', 3], ['foliage.spruce', 3]]) {
 const a = run(id);
 const b = run(id);
 if (hashAny(a.asset) !== hashAny(b.asset)) fail(id + ' not deterministic');
 if (a.variants?.length !== n) fail(`${id} variants ${a.variants?.length} != ${n}`);
 const g = a.geometry;
 if (g) {
  finite(Array.from(g.position), id);
  if (g.index && Math.max(...g.index) >= g.position.length / 3) fail(id + ' index out of range');
 }
}
const g0 = run('foliage.grass');
if (new Set(g0.variants.map(v => hashAny(v))).size !== 6) fail('grass variants not distinct');
{
 /* seedling asset + optional plant kind: seedlings 0 (default) leaves the candidates exactly as they were, > 0 adds kind 4 points */
 const s = run('foliage.seedling', {}, { kind: 'mixed' });
 if (s.variants.length !== 3 || hashAny(s.asset) !== hashAny(run('foliage.seedling', {}, { kind: 'mixed' }).asset)) fail('foliage.seedling variants / determinism');
 finite(Array.from(s.geometry.position), 'foliage.seedling');
 const p0 = run('foliage.plantPoints', {}, { radius: 30 }).points;
 const p1 = run('foliage.plantPoints', {}, { radius: 30, seedlings: 1 }).points;
 const keep5 = Array.from(p1.attrs.kind.keys()).filter(k => p1.attrs.kind[k] !== 4);
 if (p0.attrs.kind.some(k => k === 4) || p1.n !== p0.n / 5 * 6 || keep5.length !== p0.n) fail('plantPoints seedlings: slot count');
 if (hashAny(p0.attrs.kind) !== hashAny(Uint8Array.from(keep5.map(k => p1.attrs.kind[k])))) fail('plantPoints seedlings: moved the other kinds');
}
console.log('assets: ok');

/* plant chain vs the old lifePlants cell loop (features/plants.js, source logic copied: per 3 m cell five draws -> density map -> water / trunk tests -> sink) */
{
 const { mul, sstep } = await imp('src/lib/util.js');
 const { SLOTS, sinkOf } = await imp('src/graph/lib/plantRules.js');
 const hq = (L, c) => {
  const m = new Map();
  for (const t of L) {
   const k = Math.floor(t[0] / c) * 7919 + Math.floor(t[1] / c);
   (m.get(k) ?? m.set(k, []).get(k)).push(t);
  }
  return (x, z, f) => {
   const i = Math.floor(x / c);
   const j = Math.floor(z / c);
   for (let a = i - 1; a <= i + 1; a++) for (let b = j - 1; b <= j + 1; b++) m.get(a * 7919 + b)?.forEach(f);
  };
 };
 const legacy = (TR, O, wet, depth, amt, seed, R) => {
  const tq = hq(TR, 12);
  const rho = (x, z) => {
   let s = 0;
   tq(x, z, t => {
    const d2 = (x - t[0]) ** 2 + (z - t[1]) ** 2;
    if (d2 < 144) s += Math.exp(-d2 / 25) * Math.min(1.5, 0.4 + t[2] / 3);
   });
   return s;
  };
  const big = hq(TR.filter(t => t[4] && t[3] > 6), 12);
  const ob = hq(O, 8);
  const out = [[], [], [], []];
  const KS = ['g', 'f', 'b', 's'];
  const NV = [6, 4, 3, 3];
  for (let iz = Math.floor(-R / 3); iz <= R / 3; iz++)
   for (let ix = Math.floor(-R / 3); ix <= R / 3; ix++) {
    if ((ix * 3) ** 2 + (iz * 3) ** 2 > R * R) continue;
    const r = mul(((ix * 73856093) ^ (iz * 19349663) ^ (seed * 83492791)) | 0);
    for (const [kd, rate] of SLOTS) {
     const k = KS[kd];
     const x = (ix + r()) * 3;
     const z = (iz + r()) * 3;
     const u = r();
     const ry = r() * 6.283;
     const sc = 0.75 + r() * 0.5;
     const vi = (r() * NV[kd]) | 0;
     if (u > 0.95 * amt) continue;
     const rh = rho(x, z);
     const d = k === 'g' ? 1 - sstep(0.1, 1, rh) : k === 's' ? (() => { let y = 0; big(x, z, t => { const dd = Math.hypot(x - t[0], z - t[1]); if (dd > t[2]) y += Math.exp(-(((dd - t[2] * 1.8) / (t[2] * 0.8)) ** 2)); }); return Math.min(1, y); })() : sstep(0.08, 0.5, rh) * (1 - sstep(1, 2.2, rh));
     if (u > d * rate * amt || wet(x, z)) continue;
     let hit = 0;
     ob(x, z, t => (hit ||= Math.hypot(x - t[0], z - t[1]) < t[2] + 0.2));
     if (hit) continue;
     out[kd].push([x, z, sinkOf(kd, depth(x, z), sc), vi]);
     r();
     r();
    }
   }
  return out;
 };
 const stands = run('forest.generate', {}, { seed: 1 }).stands;
 const TR = Array.from({ length: stands.n }, (_, k) => [stands.P[3 * k], stands.P[3 * k + 2], stands.attrs.r[k], stands.attrs.h[k], stands.attrs.con[k]]);
 const ob = makePoints(40);
 const rb = mul(5);
 for (let k = 0; k < 40; k++) ob.P.set([(rb() - 0.5) * 280, 0, (rb() - 0.5) * 280], 3 * k), (ob.scale[k] = 0.4 + rb() * 0.6);
 const O = Array.from({ length: 40 }, (_, k) => [ob.P[3 * k], ob.P[3 * k + 2], ob.scale[k]]);
 const mask = { sample: (x, z) => (x > 40 && z < 20 ? 255 : 0) };
 const wet = (x, z) => x > 40 && z < 20;
 const ground = { sample: (x, z) => 2 * Math.sin(x / 30) + Math.cos(z / 40) };
 const depth = (x, z) => 0.08 + 0.15;
 const R = 150;
 const tot = [[0, 0], [0, 0], [0, 0], [0, 0]];
 const blk = (new Array(4)).fill(0).map(() => new Map());
 const bl = (m, x, z, d) => m.set(`${Math.floor(x / 50)},${Math.floor(z / 50)}`, (m.get(`${Math.floor(x / 50)},${Math.floor(z / 50)}`) ?? [0, 0]).map((v, j) => v + (j === d ? 1 : 0)));
 let det = '';
 for (let seed = 1; seed <= 24; seed++) {
  const A = legacy(TR, O, wet, depth, 1, seed, R);
  const pts = run('foliage.plantPoints', { height: ground }, { seed, radius: R }).points;
  const fit = run('foliage.plantFit', { points: pts, stands, obstacles: ob, height: ground, mask }, { snow: 0.5, amount: 1 }).points;
  const keep = run('scatter.filter', { points: fit }, { mode: 'attr', attr: 'keep', min: 0.5, max: 1 }).points;
  const asset = [run('foliage.grass').asset, run('foliage.fern').asset, run('foliage.bramble').asset, run('foliage.spruce').asset];
  const inst = asset.map((a, kd) => run('scatter.instanceOnPoints', { points: run('scatter.filter', { points: keep }, { mode: 'attr', attr: 'kind', min: kd, max: kd }).points, asset: a }, { scaleMin: 1, scaleMax: 1, variants: [6, 4, 3, 3][kd] }));
  const again = run('foliage.plantFit', { points: pts, stands, obstacles: ob, height: ground, mask }, { snow: 0.5, amount: 1 }).points;
  if (hashAny(again) !== hashAny(fit)) fail('plantFit not deterministic');
  inst.forEach((o, kd) => {
   tot[kd][0] += A[kd].length;
   tot[kd][1] += o.points.n;
   for (const t of A[kd]) bl(blk[kd], t[0], t[1], 0);
   for (let j = 0; j < o.points.n; j++) {
    const x = o.points.P[3 * j];
    const z = o.points.P[3 * j + 2];
    if (wet(x, z)) fail(`plant in water ${x},${z}`);
    if (O.some(t => Math.hypot(x - t[0], z - t[1]) < t[2] + 0.2)) fail('plant inside a trunk');
    if (!(o.points.attrs.variant[j] < [6, 4, 3, 3][kd])) fail('variant out of range');
    bl(blk[kd], x, z, 1);
   }
  });
 }
 tot.forEach(([a, b], kd) => {
  const e = (100 * (b - a)) / Math.max(1, a);
  det += `${['grass', 'fern', 'bramble', 'spruce'][kd]} ${a} vs ${b} (${e.toFixed(1)} %)  `;
  if (Math.abs(e) > 2) fail(`plant count ${['grass', 'fern', 'bramble', 'spruce'][kd]} ${a} vs ${b} = ${e.toFixed(1)} % (> 2 %)`);
 });
 /* per 50 m block: summed |difference| of the two distributions relative to the total, where the legacy count of the block is >= 40 */
 let dev = 0;
 let sum = 0;
 blk.forEach(m => {
  for (const [, [a, b]] of m) if (a >= 40) { dev += Math.abs(a - b); sum += a; }
 });
 if (dev / sum > 0.1) fail(`plant distribution per 50 m block: ${(100 * dev / sum).toFixed(1)} % apart (> 10 %)`);
 console.log(`plant chain vs legacy loop, 24 seeds: ${det}\n  per-block deviation ${(100 * dev / sum).toFixed(1)} % over ${sum} plants`);
}

/* the foliageGeo ports vs the original builders (needs three.core.js) */
{
 const { threeCore } = await import(pathToFileURL(join(rootDir, 'tools/graph/threeLoader.mjs')).href);
 if (!threeCore()) console.log('foliage geometry vs original builders: SKIPPED (no three.core.js: set THREE_CORE, see tools/graph/threeLoader.mjs)');
 else {
  const { register } = await import('node:module');
  register('./threeLoader.mjs', import.meta.url);
  const THREE = await import(pathToFileURL(threeCore()).href);
  const P = await imp('src/gen/props.js');
  const L = await imp('src/gen/life.js');
  const { mul } = await imp('src/lib/util.js');
  const stat = a => {
   const lo = [1e9, 1e9, 1e9];
   const hi = [-1e9, -1e9, -1e9];
   for (let i = 0; i < a.length; i += 3) for (let c = 0; c < 3; c++) (lo[c] = Math.min(lo[c], a[i + c]), (hi[c] = Math.max(hi[c], a[i + c])));
   return { n: a.length / 3, lo, hi };
  };
  const cmp = (tag, orig, port) => {
   if (!orig || !port) return orig === port || fail(`${tag}: one side missing`);
   const a = stat(orig.attributes.position.array);
   const b = stat(port.position);
   if (a.n !== b.n) return fail(`${tag}: ${a.n} vs ${b.n} vertices`);
   for (let c = 0; c < 3; c++) if (Math.abs(a.lo[c] - b.lo[c]) > 1e-4 || Math.abs(a.hi[c] - b.hi[c]) > 1e-4) fail(`${tag}: bounds differ on axis ${c}`);
   const oi = orig.index ? orig.index.count : 0;
   if (oi !== (port.index?.length ?? 0)) fail(`${tag}: ${oi} vs ${port.index?.length} indices`);
   cnt.v += a.n;
  };
  const cnt = { v: 0 };
  const col = new THREE.Color('#7a6c55');
  const gr = run('foliage.grass').variants;
  gr.forEach((v, i) => {
   const o = P.grassGeo(mul(900 + i * 37), true, 0.5, col);
   cmp(`grass ${i}`, o, v.geometry);
   cmp(`grass ${i} snow`, o.userData.snow, v.snow);
   const ca = o.attributes.color?.array;
   if (ca && v.geometry.attrs.color && Math.max(...Array.from(ca, (x, j) => Math.abs(x - v.geometry.attrs.color[j]))) > 1e-4) fail(`grass ${i}: colours differ`);
  });
  run('foliage.fern').variants.forEach((v, i) => cmp(`fern ${i}`, L.fernGeo(i), v));
  run('foliage.bramble').variants.forEach((v, i) => cmp(`bramble ${i}`, L.brambleGeo(i), v));
  run('foliage.spruce').variants.forEach((v, i) => {
   const o = L.spruceGeo(i, 0.5);
   cmp(`spruce ${i} cards`, o.c, v.cards);
   cmp(`spruce ${i} wood`, o.w, v.wood);
   cmp(`spruce ${i} snow`, o.s, v.snow);
  });
  console.log(`foliage geometry vs original builders: ${cnt.v} vertices compared (grass 6, fern 4, bramble 3, spruce 3 variants)`);
 }
}
console.log(bad ? `foliage-fine-check: ${bad} FAIL` : 'foliage-fine-check: ok');
process.exit(bad ? 1 : 0);
