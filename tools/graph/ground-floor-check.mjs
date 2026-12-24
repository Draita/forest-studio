/*
 * ground-floor-check - the pure forest-floor placement (src/graph/lib/floorPlace.js, the code of the ground.floorPlace node) equals the original gen/floor.js buildFloor.
 *   always      placeFloor over synthetic stands x seeds (stand-in scan meshes from ref/scan.js), hashed against tools/graph/ground-golden.json (made from the original with --bless)
 *   when FOREST_THREE=<a node_modules/three folder> is set (three.js is loaded from a CDN in the app, so it is not in this repo): the frozen original (ref/floor.ref.js) and the real src/gen/floor.js
 *     both run in Node, their instanced meshes (matrices and colours, Float32 as three stores them) must be identical, and placeFloor's lists must match them
 *   node tools/graph/ground-floor-check.mjs [--bless]
 */
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { register } from 'node:module';
import { pathToFileURL } from 'node:url';
import { rootDir } from './loadNodes.mjs';

const THREE = process.env.FOREST_THREE;
if (THREE) register('./floorLoader.mjs', import.meta.url);
const imp = p => import(pathToFileURL(join(rootDir, p)).href);
const { hashAny } = await imp('src/graph/core/types.js');
const { floorRules, placeFloor } = await imp('src/graph/lib/floorPlace.js');
const { scanArrays } = await imp('tools/graph/ref/scan.js');
const { mul } = await imp('src/lib/util.js');
const bless = process.argv.includes('--bless');
const GOLD = join(rootDir, 'tools/graph/ground-golden.json');
const gold = existsSync(GOLD) ? JSON.parse(readFileSync(GOLD, 'utf8')) : {};
const fails = [];
const fail = m => {
 fails.push(m);
 console.error('FAIL ' + m);
};

const SEED = { log: [101, 7], stump: [211, 5] };
const scan = (type, vi) => {
 const [a, b] = SEED[type];
 return scanArrays(a + vi * b);
};
const ht = (x, z) => 0.3 * Math.sin(x * 0.05) + 0.2 * Math.cos(z * 0.07) + 0.02 * x * 0.01;
const depth = (x, z) => 0.2 + 0.1 * Math.sin(x * 0.1 + z * 0.05);
const wet = (x, z) => Math.hypot(x - 20, z + 15) < 6;
const scene = (seed, nTrees) => {
 const r = mul(seed);
 const stands = [];
 for (const [n, sn] of [[nTrees, 0.5], [Math.max(2, nTrees >> 2), 0.2], [2, 0.9]]) {
  const cx = (r() - 0.5) * 60;
  const cz = (r() - 0.5) * 60;
  const con = r() < 0.5;
  stands.push({ W: Array.from({ length: n }, () => [cx + (r() - 0.5) * 40, cz + (r() - 0.5) * 40, 2 + r() * 3, 6 + r() * 12]), con, sn, seed: (r() * 99) | 0 });
 }
 return { stands, TR: stands.flatMap(s => s.W.map(w => [...w, s.con])) };
};
const cases = [];
for (const seed of [1, 2, 3, 4, 5]) for (const [un, pl] of [[0.8, 1], [0, 0], [1, 0.3]]) cases.push({ name: `seed ${seed} un ${un} pl ${pl}`, seed, un, pl, n: 10 + seed * 12, sd: seed * 101 + 7919 * (seed % 2) });
const ctxOf = c => {
 const { stands, TR } = scene(c.seed, c.n);
 return { R: floorRules({ TR, ht, depth, wet, sd: c.sd }), stands, TR, amt: { un: c.un, pl: c.pl }, cam: { x: 5, z: -3 }, fw: c.seed % 2 ? { x: 0.6, z: 0.8 } : null, ht, depth, sd: c.sd, reach: 70 };
};

let any = 0;
for (const c of cases) {
 const p = placeFloor({ ...ctxOf(c), scan });
 any += p.nLogs + p.nSmall;
 const h = hashAny(p);
 if (bless) gold['floor ' + c.name] = h;
 else if (gold['floor ' + c.name] !== h) fail(`${c.name}: placement hash differs from the original (${gold['floor ' + c.name]} vs ${h})`);
}
if (!any) fail('the synthetic scenes placed nothing');
console.log(`ground-floor-check: placeFloor ${cases.length} cases, ${any} items`);

/* G9: inside a macro windthrow patch the logs lie downwind +-15 deg; outside one (windthrow 0) the placement is the same as with no macro world */
{
 const { MF } = await imp('src/macro/field.js'), c = cases.find(q => q.un > 0) ?? cases[0], DW = 0.7;
 const yaws = p => p.logs.filter(l => l.type === 'log').flatMap(l => l.items.map(m => Math.atan2(m[2], m[0])));
 MF.M = () => 0;
 MF.lyr = { windthrow: () => 0, downwind: () => DW };
 const calm = hashAny(placeFloor({ ...ctxOf(c), scan }));
 MF.lyr = { windthrow: () => 1, downwind: () => DW };
 const y = yaws(placeFloor({ ...ctxOf(c), scan })), off = y.map(a => Math.abs(((a - DW + 3 * Math.PI) % (2 * Math.PI)) - Math.PI));
 MF.M = MF.lyr = null;
 if (calm !== gold['floor ' + c.name]) fail(`G9: windthrow 0 changed the ${c.name} placement`);
 if (!y.length || off.some(d => d > 0.262)) fail(`G9: ${y.length} windthrow logs, max ${(Math.max(...off) * 57.3).toFixed(1)} deg off downwind (<= 15)`);
 console.log(`G9 windthrow: ${y.length} logs, all within ${(Math.max(...off) * 57.3).toFixed(1)} deg of downwind; windthrow 0 leaves the placement unchanged`);
}

/* track quads: pure lib, deterministic regression hash (the original lifeTracks needs the full app; the lib body is its unchanged transplant) */
const { standCtx, trackQuads } = await imp('src/graph/lib/trackPlace.js');
let nq = 0;
for (const seed of [1, 2, 3]) {
 const { stands } = scene(seed, 30 + seed * 20);
 const { TR, ob, rho } = standCtx(stands);
 const q = trackQuads({ TR, ob, rho, n: 1.5, sd: seed * 101, cam: { x: 5, z: -3 }, snowOn: seed > 1, snowCount: 8000, wet, ht, tcol: () => [0.8, 0.82, 0.86] });
 nq += q.I.length;
 const h = hashAny({ P: Array.from(q.P), U: Array.from(q.U), C: Array.from(q.C), I: Array.from(q.I) });
 if (bless) gold['tracks ' + seed] = h;
 else if (gold['tracks ' + seed] !== h) fail(`tracks seed ${seed}: quad hash changed`);
}
if (!nq) fail('track quads: nothing placed');
console.log(`ground-floor-check: trackQuads 3 cases, ${nq} indices`);

/* the chain on a real generated forest: forest.stands -> ground.floorPlace / trackQuads / frostPlace (the nodes of world-fine.json), with a host env of plain functions */
{
 const { forest, FOREST_OPT } = await imp('src/gen/forest.js');
 const N = async f => (await imp('src/graph/nodes/' + f)).default;
 const [stNode, fpNode, tqNode, frNode] = await Promise.all([N('forest/stands.js'), N('ground/floorPlace.js'), N('ground/trackQuads.js'), N('ground/frostPlace.js')]);
 const scene = forest(3, { ...FOREST_OPT, area: 200, trees: 400 }, { H: () => 0, wd: () => 99, rpts: () => [] });
 const { stands } = stNode.run({ scene });
 const rows = stands.reduce((n, s) => n + s.W.length, 0);
 if (!stands.length || rows < 100 || stands.some(s => s.W.some(w => w.length < 4 || w.some(v => !Number.isFinite(v))))) fail(`forest.stands: ${stands.length} stands, ${rows} rows`);
 const slab = { P: new Float32Array([-1, 0, -1, 1, 0, -1, 1, 0, 1, -1, 0, 1, -1, 0.12, -1, 1, 0.12, -1, 1, 0.12, 1, -1, 0.12, 1]), I: new Uint16Array([0, 2, 1, 0, 3, 2, 4, 5, 6, 4, 6, 7, 0, 1, 5, 0, 5, 4, 1, 2, 6, 1, 6, 5, 2, 3, 7, 2, 7, 6, 3, 0, 4, 3, 4, 7]) };
 const mk = (x, y, z) => ({ ...slab, M: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, x, y, z, 1] });
 const life = { amount: 1, a: { un: 0.8, pl: 1, tr: 1.2, ri: 0.5 } };
 const env = { cam: { x: 0, z: 0 }, fw: { x: 0, z: 1 }, ht, depth, wet, scans: scan, tint: () => [0.8, 0.82, 0.86], snow: { on: true, count: 6000 }, seed: 123, iceSeed: 7, jobs: [[[mk(2, 1.2, 1)], 18]] };
 const fp = fpNode.run({ stands, life, env, seed: 0, reach: 60 }).placement;
 const tq = tqNode.run({ stands, life, env, seed: 0, amount: 1 }).quads;
 const fr = frNode.run({ stands, life, fog: { on: true, density: 0.02 }, env, seed: 0 });
 if (!(fp.nLogs + fp.nSmall > 0)) fail('ground.floorPlace placed nothing from forest stands');
 if (!(tq.I.length > 0)) fail('ground.trackQuads made no prints from forest stands');
 if (!(fr.icicles.pts.length > 0 && fr.tint.k > 0)) fail('ground.frostPlace made no icicles / tint');
 const again = fpNode.run({ stands, life, env, seed: 0, reach: 60 }).placement;
 if (hashAny(again) !== hashAny(fp)) fail('ground.floorPlace is not deterministic');
 console.log(`ground-floor-check: forest.stands ${stands.length} stands ${rows} trees -> ${fp.nLogs} logs ${fp.nSmall} small, ${tq.I.length / 3 | 0} print triangles, ${fr.icicles.pts.length} icicles`);
}

if (THREE) {
 const T = await import(pathToFileURL(join(THREE, 'build/three.module.js')).href);
 const ref = await imp('tools/graph/ref/floor.ref.js');
 const real = await imp('src/gen/floor.js');
 const dump = f => (c, wood) => {
  const kids = [];
  const x = ctxOf(c);
  const o = { add: m => kids.push(m) };
  const r = f.buildFloor({ ...x, cam: new T.Vector3(x.cam.x, 0, x.cam.z), fw: x.fw && new T.Vector3(x.fw.x, 0, x.fw.z), out: o, wood });
  return { r, kids: kids.map(m => ({ n: m.count, m: Array.from(m.instanceMatrix.array), c: m.instanceColor ? Array.from(m.instanceColor.array) : null, cast: m.castShadow })) };
 };
 const wood = () => new T.MeshBasicMaterial();
 for (const c of cases) {
  const a = dump(ref)(c, wood);
  const b = dump(real)(c, wood);
  if (hashAny(a) !== hashAny(b)) fail(`${c.name}: gen/floor.js differs from the original buildFloor (${a.r.logs}/${a.r.small} vs ${b.r.logs}/${b.r.small})`);
  const p = placeFloor({ ...ctxOf(c), scan });
  if (p.nLogs !== a.r.logs || p.nSmall !== a.r.small) fail(`${c.name}: placeFloor counts ${p.nLogs}/${p.nSmall} vs original ${a.r.logs}/${a.r.small}`);
 }
 console.log(`ground-floor-check: original vs gen/floor.js ${cases.length} cases`);
} else console.log('ground-floor-check: FOREST_THREE not set, original comparison skipped (golden hashes only)');

if (bless) {
 writeFileSync(GOLD, JSON.stringify(gold, null, 1) + '\n');
 console.log('blessed ' + GOLD);
}
if (fails.length) {
 console.error(`ground-floor-check: ${fails.length} failure(s)`);
 process.exit(1);
}
console.log('ground-floor-check: ok');
process.exit(0);
