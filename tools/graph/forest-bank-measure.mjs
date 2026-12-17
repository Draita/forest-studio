/* forest-bank-measure - how far forest.generate's river bank (distance from the 4 m centre-line Curves of the fine terrain) is from legacy.forest's (GT.wd on the full-resolution stream), on forest growth presets with a river.
 *   node tools/graph/forest-bank-measure.mjs [--seeds=6]
 * Prints, per case: wd error in a +-20 m band (mean / max, m), trees that moved or came or went (of N). Report only, exit 0. */
import { join } from 'node:path';
import { register } from 'node:module';
import { pathToFileURL } from 'node:url';
import { loadNodes, rootDir } from './loadNodes.mjs';

register('./gtLoader.mjs', import.meta.url);
const imp = p => import(pathToFileURL(join(rootDir, p)).href);
const registry = await loadNodes();
const { Evaluator } = await imp('src/graph/core/eval.js');
const G = await imp('src/graph/core/graph.js');
const { buildWorldFine, WORLD_DEFAULTS } = await imp('src/graph/migrate.js');
const { setLegacyHost } = await imp('src/graph/lib/legacyHost.js');
const { createNoise2D } = await imp('src/graph/lib/noise.js');
const { makeTerrain, decodeSculpt, terrainSettings } = await imp('src/graph/lib/terrainH.js');
const { mul } = await imp('src/lib/util.js');
const { GT } = await imp('src/gen/terrain.js');
const { forest, forestTerrain } = await imp('src/gen/forest.js');
const { asFn } = await imp('src/graph/lib/heightField.js');
const { riverEnv } = await imp('src/graph/nodes/forest/generate.js');
const SEEDS = +(process.argv.find(a => a.startsWith('--seeds='))?.slice(8) ?? 6);

let tot = { n: 0, moved: 0, gone: 0, wdMean: 0, wdMax: 0 };
for (const [tag, o] of [['river', { water: 'river' }], ['river, mixed wide', { water: 'river', riverW: 10, mix: 'mixed' }], ['river + lake', { water: 'both' }]]) {
 for (let seed = 1; seed <= SEEDS; seed++) {
  const patch = forestTerrain(seed, o);
  const S = { terrain: { ...WORLD_DEFAULTS.terrain, ...patch, seed: patch.seed ?? seed } };
  const Ts = terrainSettings(S.terrain);
  setLegacyHost({ GT, createNoise2D });
  const noise = createNoise2D(mul(Ts.seed * 7919));
  registry.get('legacy.terrain').run(Ts, { seed: 1 });
  const H = makeTerrain(Ts, { noise, SC: decodeSculpt(Ts.sculpt), GT }).H;
  const env = { H, wd: (x, z) => GT.wd(x, z), rpts: () => GT.rpts() };
  const { graph } = G.loadGraph(buildWorldFine(S), registry);
  const r = new Evaluator(graph, { reg: registry }).evaluate({ targets: ['paint', 'rivers'] });
  const river = r.out.get('rivers').river;
  const fine = riverEnv(river);
  const hf = asFn(r.out.get('paint').height);
  /* wd in a band round the stream */
  const rp = GT.rpts();
  let n = 0;
  let sum = 0;
  let mx = 0;
  const rs = mul(seed);
  for (let k = 0; k < 4000 && rp.length; k++) {
    const q = rp[Math.floor(rs() * rp.length)];
    const x = q[0] + (rs() - 0.5) * 40;
    const z = q[1] + (rs() - 0.5) * 40;
    const a = GT.wd(x, z);
    if (a >= 99) continue;
    const d = Math.abs(a - fine.wd(x, z));
    sum += d;
    mx = Math.max(mx, d);
    n++;
  }
  /* the forests */
  const A = forest(seed, o, env);
  const B = forest(seed, o, { H: hf, ...fine });
  const key = L => new Map(L.map(t => [`${t[0].toFixed(3)},${t[1].toFixed(3)}`, t]));
  let N = 0;
  let gone = 0;
  const trees = s => s.objs.filter(q => q[0] === 'trees').map(q => q[1].pts.map(t => [q[2][0] + t[0], q[2][2] + t[1]]));
  const ta = trees(A).flat();
  const tb = key(trees(B).flat());
  for (const t of ta) {
   N++;
   if (!tb.has(`${t[0].toFixed(3)},${t[1].toFixed(3)}`)) gone++;
  }
  const ext = tb.size - (N - gone);
  console.log(`${tag} seed ${seed}: river ${rp.length ? 'yes' : 'NO'}  wd error mean ${(sum / Math.max(n, 1)).toFixed(3)} m max ${mx.toFixed(3)} m (${n} samples)  trees ${N} legacy / ${tb.size} fine, ${gone} legacy trees missing, ${ext} new`);
  tot.n += N;
  tot.gone += gone;
  tot.wdMean += sum / Math.max(n, 1);
  tot.wdMax = Math.max(tot.wdMax, mx);
  tot.moved += ext;
 }
}
console.log(`total: ${tot.n} trees, ${tot.gone} (${((100 * tot.gone) / tot.n).toFixed(2)} %) differ, wd mean error ${(tot.wdMean / (3 * SEEDS)).toFixed(3)} m, max ${tot.wdMax.toFixed(3)} m`);
