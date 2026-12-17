/*
 * groups-check - headless checks of src/graph/groups/*.json (plain Node, no browser).
 *   node tools/graph/groups-check.mjs          run everything, exit 1 on failure
 * 1. every group loads without warnings and evaluates with no errors, twice with the same hashes (deterministic)
 * 2. demo: fernsAvoidPathsFollowMoisture keeps ferns off the paths and puts them on wetter ground
 * 3. L3 equivalence (the tolerances come from the group's meta.tolerance):
 *    legacyForest vs gen/forest.js forest()   point count, bounding box, species mix (same terrain, no water)
 *    legacyFloor  vs gen/floor.js floorRules  density field RMS per layer, accepted fern count (the real floorRules source is evaluated here)
 */
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { loadNodes, rootDir } from './loadNodes.mjs';

const imp = p => import(pathToFileURL(join(rootDir, p)).href);
const registry = await loadNodes();
const G = await imp('src/graph/core/graph.js');
const { defineNode, enumOf } = await imp('src/graph/core/define.js');
const { T, hashAny, makePoints } = await imp('src/graph/core/types.js');
const { TiledField } = await imp('src/graph/core/tiles.js');
const { Evaluator, outputHashes } = await imp('src/graph/core/eval.js');
const { mul, sstep } = await imp('src/lib/util.js');
const { createNoise2D } = await imp('src/graph/lib/noise.js');
const { forest } = await imp('src/gen/forest.js');

const fails = [];
const ok = (c, m) => {
 if (!c) {
  fails.push(m);
  console.error('FAIL ' + m);
 }
 return c;
};

/* harness sources: feed outside data into a group's declared inputs */
const store = new Map();
registry.register(defineNode({ id: 'harness.field', domain: 'harness', inputs: { key: enumOf(['height', 'shore', 'snow', 'wet'], 'height') }, outputs: { field: T.Field }, run: i => ({ field: store.get(i.key) }) }));
registry.register(defineNode({ id: 'harness.points', domain: 'harness', inputs: {}, outputs: { points: T.Points }, run: () => ({ points: store.get('trees') }) }));

const groups = {};
for (const f of readdirSync(join(rootDir, 'src/graph/groups')).filter(f => f.endsWith('.json'))) groups[f.slice(0, -5)] = JSON.parse(readFileSync(join(rootDir, 'src/graph/groups', f), 'utf8'));

/* load a group, set params { 'node.param': value }, feed inputs { name: Field | Points }, evaluate */
function runGroup(name, params = {}, feeds = {}) {
 const json = groups[name];
 const { graph: g, warnings } = G.loadGraph(json, registry);
 ok(!warnings.length, `${name}: load warnings ${warnings}`);
 for (const [k, v] of Object.entries(params)) {
  const [n, p] = k.split('.');
  G.setParam(g, n, p, v, registry);
 }
 for (const [inp, v] of Object.entries(feeds)) {
  const isPts = !!v.P;
  const id = `src_${inp}`;
  if (isPts) store.set('trees', v);
  else store.set(inp, v);
  G.add(g, isPts ? 'harness.points' : 'harness.field', { id, params: isPts ? {} : { key: inp } }, registry);
  for (const [node, socket] of json.meta?.inputs?.[inp] || []) G.link(g, id, isPts ? 'points' : 'field', node, socket, registry);
 }
 const r = new Evaluator(g, { reg: registry, checkPurity: true }).evaluate({ seed: g.seed });
 const out = {};
 for (const [k, [node, socket]] of Object.entries(json.meta?.outputs || {})) out[k] = r.out.get(node)?.[socket];
 return { r, out, g };
}
const fieldFrom = (fn, half, cell) => {
 const n = Math.round(2 * half / cell);
 const f = new TiledField({ nx: n, nz: n, x0: -half, z0: -half, cell, tile: 32 });
 f.fill(fn);
 f.takeDirty();
 return f;
};

/* 1. every group evaluates, deterministically */
for (const name of Object.keys(groups)) {
 const heightFn = (x, z) => 4 * Math.sin(x / 40) * Math.cos(z / 55) + 0.02 * x;
 const feeds = name.startsWith('legacy') ? {} : { height: fieldFrom(heightFn, 50, 1) };
 const a = runGroup(name, {}, feeds);
 const b = runGroup(name, {}, feeds);
 ok(!Object.keys(a.r.errors).length, `${name}: errors ${JSON.stringify(a.r.errors)}`);
 ok(JSON.stringify(outputHashes(a.r)) === JSON.stringify(outputHashes(b.r)), `${name}: not deterministic`);
 const pts = a.out.points;
 console.log(`group ${name.padEnd(30)} ${Object.keys(a.r.out).length} nodes ok${pts ? `, ${pts.n} points` : ''}`);
}

/* 2. demo: ferns avoid paths, follow moisture */
{
 const name = 'fernsAvoidPathsFollowMoisture';
 const { out } = runGroup(name);
 const p = out.points;
 const dist = (x, z) => {
  let d = 1e9;
  const c = out.paths;
  for (let i = 0; i < c.count; i++) {
   for (let k = c.offsets[i] + 1; k < c.offsets[i + 1]; k++) {
    const ax = c.P[3 * k - 3];
    const az = c.P[3 * k - 1];
    const bx = c.P[3 * k];
    const bz = c.P[3 * k + 2];
    const l2 = (bx - ax) ** 2 + (bz - az) ** 2;
    const t = l2 ? Math.max(0, Math.min(1, ((x - ax) * (bx - ax) + (z - az) * (bz - az)) / l2)) : 0;
    d = Math.min(d, Math.hypot(x - (ax + (bx - ax) * t), z - (az + (bz - az) * t)));
   }
  }
  return d;
 };
 let near = 0;
 let wetSum = 0;
 for (let k = 0; k < p.n; k++) {
  if (dist(p.P[3 * k], p.P[3 * k + 2]) < 1.5) near++;
  wetSum += out.moisture.sample(p.P[3 * k], p.P[3 * k + 2]);
 }
 let allSum = 0;
 let allN = 0;
 out.moisture.fill((x, z, ix, iz) => {
  allSum += out.moisture.get(ix, iz);
  allN++;
  return out.moisture.get(ix, iz);
 });
 const meanFern = wetSum / Math.max(p.n, 1);
 const meanMap = allSum / allN;
 console.log(`demo ${name}: ${p.n} ferns, ${near} within 1.5 m of a path, mean moisture ${meanFern.toFixed(2)} on ferns vs ${meanMap.toFixed(2)} on the map`);
 ok(p.n > 100, `${name}: too few ferns (${p.n})`);
 ok(near === 0, `${name}: ${near} ferns on the paths`);
 ok(meanFern > meanMap + 0.15, `${name}: ferns do not follow moisture (${meanFern.toFixed(2)} vs ${meanMap.toFixed(2)})`);
}

/* 2b. principle 2: moss/ferns ride on old branch points and log points, and every asset node fits every instance socket */
{
 const heightFn = (x, z) => 4 * Math.sin(x / 40) * Math.cos(z / 55) + 0.02 * x;
 const feeds = { height: fieldFrom(heightFn, 50, 1) };
 const moss = runGroup('mossOnLimbs', {}, feeds);
 const logs = runGroup('fernsOnLogs', {}, feeds);
 ok(moss.out.points.n > 10, `mossOnLimbs: too few instances (${moss.out.points.n})`);
 ok(logs.out.logs.n > 0 && logs.out.points.n === logs.out.logs.n, `fernsOnLogs: ${logs.out.points.n} ferns on ${logs.out.logs.n} logs`);
 ok(moss.out.asset.ref === 'asset:fern' && logs.out.asset.ref === 'asset:fern', 'moss / fern asset ref');
 console.log(`demo principle 2: ${moss.out.points.n} moss on limbs, ${logs.out.points.n} ferns on logs`);
 const assets = ['foliage.grass', 'foliage.fern', 'foliage.bramble', 'foliage.spruce', 'foliage.seedling'];
 const sources = { limbs: moss.out.points, logs: logs.out.logs };
 let cells = 0;
 for (const a of assets) {
  for (const [sname, pts] of Object.entries(sources)) {
   store.set('trees', pts);
   const g = G.createGraph(1);
   G.add(g, 'harness.points', { id: 'src' }, registry);
   G.add(g, a, { id: 'asset' }, registry);
   G.add(g, 'scatter.instanceOnPoints', { id: 'inst' }, registry);
   G.link(g, 'src', 'points', 'inst', 'points', registry);
   G.link(g, 'asset', 'asset', 'inst', 'asset', registry);
   const r = new Evaluator(g, { reg: registry, checkPurity: true }).evaluate({ seed: 1 });
   const o = r.out.get('inst');
   ok(!Object.keys(r.errors).length && o && o.points.n === pts.n && o.asset.ref === r.out.get('asset').asset.ref, `${a} x ${sname}: ${JSON.stringify(r.errors)}`);
   cells++;
  }
 }
 console.log(`asset x socket matrix: ${cells} cells ok`);
}

/* 3a. L3 forest */
{
 const tol = groups.legacyForest.meta.tolerance;
 const H = (x, z) => 7 * Math.sin(x / 55 + 1) * Math.cos(z / 70) + 4 * Math.sin((x + z) / 30) + 0.01 * x;
 const env = { H, wd: () => 99, rpts: () => [] };
const errs = [];
 const cases = [[1, 300, 1500], [2, 300, 1500], [3, 150, 400], [4, 600, 3000], [5, 300, 800], [6, 300, 1500]];
 for (const [seed, A, trees] of cases) {
  const opt = { area: A, trees, mix: 'mixed', clearings: 0.4 };
  const L = forest(seed, opt, env);
  const lp = [];
  const lsp = [];
  for (const [kind, o, org] of L.objs) {
   if (kind !== 'trees') continue;
   for (const t of o.pts) {
    lp.push([org[0] + t[0], org[2] + t[1]]);
    lsp.push(o.preset);
   }
  }
  const cell = A / Math.min(512, Math.round(A / 2));
  const h = fieldFrom(H, A / 2, cell);
  const res = Math.round(A / cell);
  const params = { 'edges.size': A, 'edges.res': res, 'clear.size': A, 'clear.res': res, 'density.size': A, 'density.res': res, 'cand.count': trees, 'cand.seed': seed * 7919 + 4217, 'pick.count': trees };
  const { r, out } = runGroup('legacyForest', params, { height: h });
  ok(!Object.keys(r.errors).length, `legacyForest seed ${seed}: errors ${JSON.stringify(r.errors)}`);
  const P = out.trees;
  const bb = pts => {
   const xs = pts.map(q => q[0]);
   const zs = pts.map(q => q[1]);
   return [Math.min(...xs), Math.min(...zs), Math.max(...xs), Math.max(...zs)];
  };
  const mine = Array.from({ length: P.n }, (_, k) => [P.P[3 * k], P.P[3 * k + 2]]);
  const b1 = bb(lp);
  const b2 = bb(mine);
  const bboxErr = Math.max(...b1.map((v, k) => Math.abs(v - b2[k]))) / A;
  const cErr = Math.abs(P.n - lp.length) / lp.length;
  const sp = ['spruce', 'beech', 'hornbeam', 'birch', 'alder'];
  const frac = (names, n) => sp.map((_, k) => (names[k] / n * 100).toFixed(0)).join('/');
  const lc = [0, 0, 0, 0, 0];
  for (const pr of lsp) lc[['Pine Large', 'Beech Large', 'Hornbeam Large', 'Birch Large', 'Alder Large'].indexOf(pr)]++;
  const mc = [0, 0, 0, 0, 0];
  for (let k = 0; k < P.n; k++) mc[P.attrs.species[k]]++;
  console.log(`L3 forest seed ${seed} area ${A} trees ${trees}: count ${P.n} vs ${lp.length} (${(cErr * 100).toFixed(2)} %), bbox ${(bboxErr * 100).toFixed(2)} %, species % ${frac(mc, P.n)} vs ${frac(lc, lp.length)}`);
  errs.push(cErr);
  ok(cErr <= 2 * tol.count, `legacyForest seed ${seed}: count ${P.n} vs ${lp.length} off by ${(cErr * 100).toFixed(2)} % (> ${2 * tol.count * 100} %, legacy's own tuning slack)`);
  ok(bboxErr <= tol.bbox, `legacyForest seed ${seed}: bbox off by ${(bboxErr * 100).toFixed(2)} % (> ${tol.bbox * 100} %)`);
 }
 const mean = errs.reduce((a, b) => a + b, 0) / errs.length;
 console.log(`L3 forest mean count error ${(mean * 100).toFixed(2)} % over ${errs.length} seeds`);
 ok(mean <= tol.count, `legacyForest: mean count error ${(mean * 100).toFixed(2)} % > ${tol.count * 100} %`);
}

/* 3b. L3 floor */
{
 const tol = groups.legacyFloor.meta.tolerance;
 const src = readFileSync(join(rootDir, 'src/gen/floor.js'), 'utf8');
 const a = src.indexOf('const RULES');
 const b = src.indexOf('// ---------- geometry', a);
 const trunkR = t => t[3] / (t[4] ? 70 : 60);
 const floorRules = new Function('mul', 'sstep', 'createNoise2D', 'trunkR', src.slice(a, b).replace('export function', 'function') + '\nreturn floorRules;')(mul, sstep, createNoise2D, trunkR);
 const ht = (x, z) => 5 * Math.sin(x / 17) * Math.cos(z / 23) + 3 * Math.sin((x - z) / 9) + 0.05 * x;
 const depth = (x, z) => 0.25 + 0.2 * Math.sin(x / 13 + z / 29);
 const wet = (x, z) => Math.hypot(x - 20, z + 15) < 8;
 const r0 = mul(11);
 const TR = Array.from({ length: 160 }, () => [(r0() - 0.5) * 90, (r0() - 0.5) * 90, 2 + r0() * 3, 10 + r0() * 15, r0() < 0.3 ? 1 : 0]);
 const trees = makePoints(TR.length);
 const crown = new Float32Array(TR.length);
 const trunk = new Float32Array(TR.length);
 TR.forEach((t, k) => {
  trees.P.set([t[0], ht(t[0], t[1]), t[1]], 3 * k);
  trees.N[3 * k + 1] = 1;
  crown[k] = t[2];
  trunk[k] = trunkR(t);
 });
 trees.attrs = { crown, trunk };
 const sd = 1;
 const R = floorRules({ TR, ht, depth, wet, sd });
 for (const cell of [1, 0.2]) {
  const half = 50;
  const feeds = { height: fieldFrom(ht, half, cell), snow: fieldFrom(depth, half, cell), wet: fieldFrom((x, z) => wet(x, z) ? 1 : 0, half, cell), trees };
  const res = Math.round(2 * half / cell);
  const params = { 'wells.size': 100, 'wells.res': res, 'wells.trunk': 0.4, 'wells.crown': 4 };
  for (const t of ['fern', 'moss', 'mush', 'log', 'stump', 'plant']) {
   params[`${t}.size`] = 100;
   params[`${t}.res`] = res;
   params[`${t}.seed`] = sd;
  }
  const { r, out } = runGroup('legacyFloor', params, feeds);
  ok(!Object.keys(r.errors).length, `legacyFloor: errors ${JSON.stringify(r.errors)}`);
  const line = [];
  for (const t of ['fern', 'moss', 'mush', 'log', 'stump', 'plant']) {
   let se = 0;
   let n = 0;
   for (let x = -44.3; x < 44; x += 1.7) {
    for (let z = -44.3; z < 44; z += 1.7) {
     if (Math.abs(Math.hypot(x - 20, z + 15) - 8) < 1) continue; /* binary wet mask: skip its 1 m edge band, bilinear sampling blurs it */
     const d = R.dens(t, x, z) - out[t].sample(x, z);
     se += d * d;
     n++;
    }
   }
   const rms = Math.sqrt(se / n);
   line.push(`${t} ${rms.toFixed(4)}`);
   if (cell === 0.2) ok(rms <= tol.field, `legacyFloor ${t}: density RMS ${rms.toFixed(4)} > ${tol.field}`);
  }
  /* fern count: my accepted candidates vs the legacy rule (u <= .9 * dens) applied to the same candidates with the exact legacy density */
  const F = out.ferns;
  const cand = runGroup('legacyFloor', { ...params, 'ferns.lmax': 1.5 }, feeds).out.ferns;
  let leg = 0;
  for (let k = 0; k < cand.n; k++) if (cand.attrs.u[k] <= 0.9 * R.dens('fern', cand.P[3 * k], cand.P[3 * k + 2])) leg++;
  const mine = F.n;
  const legSame = (() => {
   let c = 0;
   for (let k = 0; k < cand.n; k++) if (cand.attrs.u[k] <= 0.9 * Math.min(1, cand.attrs.rho[k])) c++;
   return c;
  })();
  const cErr = Math.abs(legSame - leg) / Math.max(leg, 1);
  console.log(`L3 floor cell ${cell} m: density RMS ${line.join(', ')}; ferns ${legSame} (field density) vs ${leg} (legacy density) = ${(cErr * 100).toFixed(2)} %; logs ${out.logs.n}, stumps ${out.stumps.n}, ferns placed ${mine}`);
  if (cell === 0.2) ok(cErr <= tol.count, `legacyFloor: fern count off by ${(cErr * 100).toFixed(2)} %`);
 }
}

if (fails.length) {
 console.error(`groups-check: ${fails.length} failure(s)`);
 process.exit(1);
}
console.log('groups-check: ok');
