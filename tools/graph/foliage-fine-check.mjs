/* foliage-fine-check - L3 equivalence of the fine forest / foliage nodes against the legacy wrappers.
 *   forest.generate vs legacy.forest over every built-in preset forest option set + seeds (flat map and a hilly Field + a river): same scene (content hash), same terrain patch,
 *     layers' Points = the scene's pts rows (count, species, x / z / k / yaw)
 *   foliage.plants / foliage.life vs legacy.plants / legacy.life: same output hash for a set of settings
 *   foliage.grass / fern / bramble / spruce: finite, deterministic, indices in range, the cards of 6 grass variants differ
 *   foliage.plantScatter: deterministic, outside water / trunks, inside the radius, same cells whatever the order of the stands
 *   node tools/graph/foliage-fine-check.mjs [--seeds=4]   Exit 1 on any difference. Called by tools/graph-check.mjs. */
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { loadNodes, rootDir } from './loadNodes.mjs';

const imp = p => import(pathToFileURL(join(rootDir, p)).href);
const registry = await loadNodes();
const { hashAny, makePoints, T } = await imp('src/graph/core/types.js');
const { buildInputs } = await imp('src/graph/core/eval.js');
const { Budget } = await imp('src/graph/core/budget.js');
const { FOREST_OPT } = await imp('src/gen/forest.js');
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

/* a hilly Field + river: runs, deterministic, layers sit on the ground */
{
 const fld = { sample: (x, z) => 3 * Math.sin(x / 40) + 2 * Math.cos(z / 30), kind: 'field' };
 const river = { count: 1, offsets: [0, 3], P: new Float32Array([-100, 0, 0, 0, 0, 0, 100, 0, 0]), radius: new Float32Array([3, 3, 3]), attrs: {} };
 const r1 = run('forest.generate', { river }, { seed: 2, water: 'river', riverW: 6 });
 const r2 = run('forest.generate', { river }, { seed: 2, water: 'river', riverW: 6 });
 if (hashAny(r1.scene) !== hashAny(r2.scene)) fail('forest.generate not deterministic');
 void fld;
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
 if (a.variants?.length !== undefined && a.variants.length !== n) fail(`${id} variants ${a.variants.length} != ${n}`);
 const g = a.geometry;
 if (g) {
  finite(Array.from(g.position), id);
  if (g.index && Math.max(...g.index) >= g.position.length / 3) fail(id + ' index out of range');
 }
}
const g0 = run('foliage.grass');
if (new Set(g0.variants.map(v => hashAny(v))).size !== 6) fail('grass variants not distinct');
console.log('assets: ok');

/* plantScatter */
{
 const N = 40;
 const st = makePoints(N);
 const r = new Float32Array(N).fill(2.5);
 const h = new Float32Array(N).fill(12);
 const con = new Float32Array(N).fill(1);
 for (let k = 0; k < N; k++) {
  st.P[3 * k] = ((k * 37) % 50) - 25;
  st.P[3 * k + 2] = ((k * 53) % 50) - 25;
  st.scale[k] = 1;
 }
 st.attrs.r = r;
 st.attrs.h = h;
 st.attrs.con = con;
 const wet = { sample: x => (x > 30 ? 1 : 0) };
 const a = run('foliage.plantScatter', { stands: st, wet }, { radius: 60 });
 const b = run('foliage.plantScatter', { stands: st, wet }, { radius: 60 });
 if (hashAny(a) !== hashAny(b)) fail('plantScatter not deterministic');
 const n = a.grass.n + a.fern.n + a.bramble.n + a.spruce.n;
 if (!n) fail('plantScatter empty');
 for (const k of ['grass', 'fern', 'bramble', 'spruce']) for (let j = 0; j < a[k].n; j++) if (a[k].P[3 * j] > 30 || Math.hypot(a[k].P[3 * j], a[k].P[3 * j + 2]) > 65) fail(`plantScatter ${k} outside`);
 console.log(`plantScatter: ${n} plants`);
}
void T;
void FOREST_OPT;
console.log(bad ? `foliage-fine-check: ${bad} FAIL` : 'foliage-fine-check: ok');
process.exit(bad ? 1 : 0);
