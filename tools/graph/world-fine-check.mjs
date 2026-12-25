/*
 * world-fine-check - L3 equivalence: the fine world graph (src/graph/groups/world-fine.json, built by migrate.buildWorldFine) gives bit-identical outputs to the legacy wrapper nodes
 * (legacy.erosion / terrain / water / fog / snowfall / sky), which run today's real gen/terrain.js GT (through tools/graph/gtLoader.mjs) over
 *   - every built-in preset of src/scenes.js (terrain, sky, sun, fog, snowfall sections) x 20 random terrain seeds
 *   - extra stress settings x SEEDS: every landform, the round lake, streams, a river (also into the lake, also a drawn course), sculpt offsets and painted water / ice
 * compared by content hash: heights (grid + mesh positions), vertex tints, erosion, river centre line, water masks, lake plane, fog, snow, sky and sun.
 * Painted lakes: the legacy host's lakeH is the ORIGINAL water.js lkPrep, read from the source text of src/water.js and run here (it needs three.js to load).
 *   node tools/graph/world-fine-check.mjs [--seeds=4] [--macro-only]   (the stress cases use --seeds, default 3; presets always 20)
 * Second pass (world.on): the same comparison with a synthetic macro height M' set in src/macro/field.js MF (final window blend, M' under the stack, erosion hv with M'),
 * plus a synthetic macro river (MF.riv, plan 3b) handed into the window, so both height paths (makeTerrain + GT, and the terrain.noise ... terrain.mesh stack with macro: true) are proven to agree. The macro fields are reset after it.
 * Exit 1 on any difference. Called by tools/graph-check.mjs.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { register } from 'node:module';
import { pathToFileURL } from 'node:url';
import { loadNodes, rootDir } from './loadNodes.mjs';

register('./gtLoader.mjs', import.meta.url);
const imp = p => import(pathToFileURL(join(rootDir, p)).href);
const registry = await loadNodes();
const { hashAny } = await imp('src/graph/core/types.js');
const { Evaluator } = await imp('src/graph/core/eval.js');
const G = await imp('src/graph/core/graph.js');
const { buildWorldFine } = await imp('src/graph/migrate.js');
const { setLegacyHost } = await imp('src/graph/lib/legacyHost.js');
const { createNoise2D } = await imp('src/graph/lib/noise.js');
const { makeTerrain, decodeSculpt, terrainSettings, N1 } = await imp('src/graph/lib/terrainH.js');
const { mul, sstep } = await imp('src/lib/util.js');
const { SCENES } = await imp('src/scenes.js');
const { GT } = await imp('src/gen/terrain.js');
const { MF } = await imp('src/macro/field.js');

const argv = process.argv.slice(2);
const SEEDS = +(argv.find(a => a.startsWith('--seeds=')) || '--seeds=3').slice(8);
const NN = N1 * N1;
const fails = [];
const fail = m => {
 fails.push(m);
 console.error('FAIL ' + m);
};

/* ---------- the original lkPrep, from the source text of water.js ---------- */
const src = readFileSync(join(rootDir, 'src/water.js'), 'utf8');
const cut = (a, b) => {
 const i = src.indexOf(a);
 const j = src.indexOf(b, i);
 if (i < 0 || j < 0) throw new Error('world-fine-check: cannot find ' + a + ' in water.js');
 return src.slice(i, j);
};
const lkDecSrc = cut('const lkDec = (t, n) => {', '\nLK = {');
const lkPrepSrc = cut('function lkPrep() {', '\nconst lkDrop');
const makeLkPrep = new Function('LK', 'S', 'noise', 'H', 'N1', 'NN', 'sstep', 'lkBuild', 'queueMicrotask', `${lkDecSrc}\n${lkPrepSrc}\nreturn lkPrep;`);
const origLakeDelta = (Ts, noise, H0) => {
 const LK = { noise: null, off: false, kw: '', ki: '', W: new Uint8Array(NN), I: new Uint8Array(NN * 2), D: null };
 makeLkPrep(LK, { terrain: Ts }, noise, H0, N1, NN, sstep, () => {}, () => {})();
 return LK.D;
};
const bil = (A, x, z) => {
 const gx = (x + 450) / 3;
 const gz = (z + 450) / 3;
 const i = Math.floor(gx);
 const k = Math.floor(gz);
 if (i < 0 || k < 0 || i >= 300 || k >= 300) return;
 const fx = gx - i;
 const fz = gz - k;
 const a = k * N1 + i;
 return (A[a] * (1 - fx) + A[a + 1] * fx) * (1 - fz) + (A[a + N1] * (1 - fx) + A[a + N1 + 1] * fx) * fz;
};

/* ---------- cases ---------- */
const lkEnc = u => {
 const o = [];
 for (let i = 0; i < u.length; ) {
  if (u[i]) {
   o.push(u[i++]);
   continue;
  }
  let n = 0;
  while (i < u.length && !u[i] && n < 255) (i++, n++);
  o.push(0, n);
 }
 return Buffer.from(o).toString('base64');
};
const blob = (ci, ck, r, layers = 1) => {
 const u = new Uint8Array(NN * layers);
 for (let L = 0; L < layers; L++)
  for (let k = 0; k < N1; k++) for (let i = 0; i < N1; i++) if (Math.hypot(i - ci, k - ck) < r + 3 * Math.sin(i * 0.7)) u[L * NN + k * N1 + i] = 255;
 return lkEnc(u);
};
const sculptB64 = () => {
 const q = new Int16Array(NN);
 for (let k = 0; k < N1; k++) for (let i = 0; i < N1; i++) q[k * N1 + i] = Math.round(120 * Math.exp(-((i - 150) ** 2 + (k - 120) ** 2) / 900) - 40 * Math.exp(-((i - 60) ** 2 + (k - 220) ** 2) / 400));
 return Buffer.from(q.buffer).toString('base64');
};
const cases = [];
for (const [name, sc] of Object.entries(SCENES)) cases.push({ name: 'preset ' + name, S: sc.s || {}, seeds: 20 });
const T = o => ({ terrain: { hills: 3, ...o } });
for (const shape of ['flat', 'rolling', 'round hill', 'ridge', 'valley', 'basin']) cases.push({ name: 'shape ' + shape, S: T({ shape, shapeH: 20, shapeR: 100, shapeX: 40, shapeZ: -30, shapeA: 0.7 }) });
cases.push({ name: 'lake', S: T({ lake: true, lakeX: 30, lakeZ: -40, lakeR: 50, mirror: 0.5, ripples: 0.4, reeds: 80 }) });
cases.push({ name: 'lake + valley', S: T({ lake: true, shape: 'valley', shapeH: 30, drifts: 1.2 }) });
cases.push({ name: 'streams', S: T({ stream: true, streamN: 3, hills: 6 }) });
cases.push({ name: 'river', S: T({ river: true, riverW: 10, riverIce: false, hills: 5 }) });
cases.push({ name: 'river + lake', S: T({ river: true, lake: true, hills: 4 }) });
cases.push({ name: 'river + streams + ridge', S: T({ river: true, stream: true, streamN: 2, shape: 'ridge', shapeH: 25, shapeA: 1.2 }) });
cases.push({ name: 'drawn river', S: T({ river: true, riverPath: [[-300, -200], [-100, 0], [100, 60], [300, 250]] }) });
cases.push({ name: 'sculpt', S: T({ sculpt: sculptB64(), hills: 2 }) });
cases.push({ name: 'painted water + ice', S: T({ water: blob(100, 180, 9), frozen: blob(100, 180, 7, 2), ice: 0.8, hills: 2 }), painted: true });
cases.push({ name: 'painted water + round lake', S: T({ water: blob(200, 90, 6), lake: true, lakeX: 40, lakeZ: -60, lakeR: 40 }), painted: true });
cases.push({ name: 'sky / sun / fog / snow', S: { terrain: { hills: 1 }, sky: { top: '#aabbcc', bottom: '#112233', exponent: 2.2, intensity: 1.4 }, sun: { elev: 30, azim: 100, intensity: 0.9, color: '#ffeedd' }, fog: { on: false, density: 0.04, color: '#cccccc', glow: 0.9, height: 40, aniso: 0.3, falloff: 0.2, pockets: 3 }, snowfall: { on: true, count: 12000, size: 0.01, area: 70, streak: 0.4, wind: -20 } } });

const rs = mul(20260507);
const RSEEDS = Array.from({ length: 20 }, () => 1 + Math.floor(rs() * 9998));

/* ---------- compare ---------- */
const same = (what, a, b, tag) => {
 if (hashAny(a) === hashAny(b)) return;
 let at = '';
 const walk = (x, y, p) => {
  if (at) return;
  if (ArrayBuffer.isView(x) && ArrayBuffer.isView(y)) {
   for (let i = 0; i < Math.max(x.length, y.length); i++) if (!Object.is(x[i], y[i])) return (at = `${p}[${i}] ${x[i]} vs ${y[i]}`);
  } else if (x && typeof x === 'object' && y && typeof y === 'object') {
   if (x.tiles && y.tiles) return x.tiles.forEach((t, i) => walk(t, y.tiles[i], `${p}.tile${i}`));
   for (const k of new Set([...Object.keys(x), ...Object.keys(y)])) walk(x[k], y[k], `${p}.${k}`);
  } else if (!Object.is(x, y)) at = `${p} ${JSON.stringify(x)} vs ${JSON.stringify(y)}`;
 };
 walk(a, b, what);
 fail(`${tag}: ${what} differs${at ? ' at ' + at : ''}`);
};

const sec = (S, k) => ({ ...WD[k], ...(S[k] || {}) });
const WD = (await imp('src/graph/migrate.js')).WORLD_DEFAULTS;
const run = (id, i) => registry.get(id).run(i, { seed: 1 });
const FINE = ['mesh', 'shore', 'frozen', 'sun', 'fog', 'snowfall', 'rivers', 'erosion', 'paint'];
let combos = 0;
const t0 = Date.now();
const MACRO_CASES = new Set(['shape ridge', 'shape valley', 'lake', 'lake + valley', 'sculpt', 'streams', 'river', 'drawn river']);
const synM = (x, z) => 90 * Math.sin(x / 650 + 1) + 60 * Math.cos(z / 480) + 0.02 * x + 8 * Math.sin((x + z) / 37);

for (const pass of argv.includes('--macro-only') ? [1] : [0, 1]) {
 if (pass) {
  MF.M = synM;
  MF.key = 'syn1';
  /* plan 3b: a macro river handed into the window (both paths carve it instead of their own streams / river), ends on the +-450 edge */
  MF.riv = { path: [[-450, -120], [-200, -60], [0, 10], [220, 90], [450, 200]], w: 9 };
  MF.lyr = { treeline: 1150, snowline: 1300, cover: 0.6, L0: 300, expo: (x, z) => 0.5 + 0.5 * Math.sin(x / 90 + z / 70) };
 }
 for (const c of cases) {
 if (pass && !MACRO_CASES.has(c.name)) continue;
 const seeds = c.seeds ? RSEEDS.slice(0, c.seeds) : RSEEDS.slice(0, pass ? 2 : SEEDS);
 for (const seed of seeds) {
  const S = { ...c.S, terrain: { ...(c.S.terrain || {}), seed } };
  const tag = `${pass ? 'macro ' : ''}${c.name} seed ${seed}`;
  combos++;
  const Ts = { ...terrainSettings(sec(S, 'terrain')), ...(pass && { macro: true }) };
  /* legacy */
  let host = { GT, createNoise2D };
  setLegacyHost(host);
  run('legacy.terrain', Ts);
  if (c.painted) {
   const noise = createNoise2D(mul(Ts.seed * 7919));
   const H0 = makeTerrain(Ts, { noise, SC: decodeSculpt(Ts.sculpt), GT }).H;
   const D = origLakeDelta(Ts, noise, H0);
   if (!D) fail(`${tag}: the original lkPrep made no lake`);
   /* the original ran GT.prep before the lake delta existed: the lake term is off while GT prepares */
   let prepping = false;
   const GTp = Object.create(GT);
   GTp.prep = (T, n, H) =>
    GT.prep(T, n, (x, z) => {
     prepping = true;
     try {
      return H(x, z);
     } finally {
      prepping = false;
     }
    });
   host = { GT: GTp, createNoise2D, lakeH: (x, z, h) => (D && !prepping ? ((d = bil(D, x, z)) => (d === undefined ? h : h + d))() : h) };
   setLegacyHost(host);
  }
  const te = run('legacy.terrain', Ts);
  /* no window lake: terrain/mesh.js builds no drowned silt group (a dry valley floor below -0.8 m is ground, not a bed); the legacy reference node still splits the triangles below -0.8 m, so its index is put in the natural order here (the node is left as it is: saved scenes may use it) */
  if (!Ts.lake) {
   const o = [];
   for (let iz = 0; iz < 300; iz++) for (let ix0 = 0; ix0 < 300; ix0++) { const a0 = ix0 + 301 * iz, b0 = a0 + 301, c0 = b0 + 1, d0 = a0 + 1; o.push(a0, b0, d0, b0, c0, d0); }
   te.mesh = { ...te.mesh, index: Uint32Array.from(o), attrs: { ...te.mesh.attrs, groups: Uint32Array.of(0, o.length, 0, o.length, 0, 1) } };
  }
  const er = run('legacy.erosion', { terrain: Ts });
  const wa = run('legacy.water', { terrain: Ts });
  const fogS = sec(S, 'fog');
  const snowS = sec(S, 'snowfall');
  const lf = run('legacy.fog', fogS);
  const ls = run('legacy.snowfall', snowS);
  const lsky = run('legacy.sky', (({ elev, azim, intensity, color }) => ({ ...sec(S, 'sky'), sunElev: elev, sunAzim: azim, sunIntensity: intensity, sunColor: color }))(sec(S, 'sun')));
  /* fine */
  const { graph, warnings } = G.loadGraph(buildWorldFine(S, pass ? { mver: 7 } : {}), registry);
  if (warnings.length) fail(`${tag}: fine graph warnings ${warnings.slice(0, 2)}`);
  const r = new Evaluator(graph, { reg: registry }).evaluate({ targets: FINE });
  if (Object.keys(r.errors).length) {
   fail(`${tag}: fine graph errors ${JSON.stringify(r.errors)}`);
   continue;
  }
  const o = id => r.out.get(id);
  same('height grid', o('mesh').height, te.height, tag);
  same('mesh (positions, uv, tints, index, groups)', o('mesh').mesh, te.mesh, tag);
  same('erosion', o('erosion').erosion, er.erosion, tag);
  same('river', o('rivers').river, er.river, tag);
  if (pass && !(o('rivers').river.offsets[1] > 100)) fail(`${tag}: the handed-in macro river was not carved`);
  same('lake plane', o('shore').lake, wa.lake, tag);
  same('painted water mask', o('paint').mask, wa.mask, tag);
  same('ice masks', o('frozen').ice, wa.ice, tag);
  same('fog', o('fog').fog, lf.fog, tag);
  same('snow', o('snowfall').snow, ls.snow, tag);
  same('sky + sun', o('sun').env, lsky.env, tag);
 }
 }
}
MF.M = MF.lyr = MF.riv = null;
MF.key = '';
console.log(`world-fine-check: ${combos} cases in ${((Date.now() - t0) / 1000).toFixed(1)} s`);
if (fails.length) {
 console.error(`world-fine-check: ${fails.length} failure(s)`);
 process.exit(1);
}
console.log('world-fine-check: ok');
process.exit(0);
