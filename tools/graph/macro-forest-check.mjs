// node tools/graph/macro-forest-check.mjs : LRU, slot bookkeeping, culling counts, 150k impostor budget, windowPts -> layers, canopyAt determinism (stub sampler, no GPU)
import { buildChunk, order, plan, LRU, Slots, Streamer, freezeWindowTrees, isEdited, keyOf, NS, BUDGET, CHUNK, MID, WIN } from '../../src/macro/forestCore.js';
import { vn } from '../../src/gen/forest.js';
import { canopyAt, canopyCol, canopyJob, canopyRows } from '../../src/macro/canopy.js';
import { chunkTrees, ROW } from '../../src/macro/trees.js';
import FRM from '../../src/gen/treeForms.json' with { type: 'json' };

const fails = [];
const ok = (c, m) => {
 if (!c) {
  fails.push(m);
  console.error('FAIL ' + m);
 }
};
const W = { seed: 1234, cover: 0.6, treeline: 1800, snowline: 2400, windDir: 0.5 };
const Sm = {
 M: (x, z) => 40 * vn(x / 300, z / 300, 3),
 alt: (x, z) => 450 + 1300 * (0.5 + 0.5 * vn(x / 400, z / 400, 9)),
 slope: (x, z) => 0.27 + 0.27 * vn(x / 90, z / 90, 2),
 aspect: () => 1.2,
 flow: () => 0,
 region: () => ({ density: 0.9, roughness: 0.5, peak: 0, disturbance: 0, kind: null }),
 water: () => 20,
 rock: () => 0,
 avalanche: () => 0
};

// 1 LRU: evicts the oldest, never a pinned key, get refreshes
const l = new LRU(3);
['a', 'b', 'c'].forEach(k => l.set(k, k));
l.get('a');
l.set('d', 'd');
ok(!l.has('b') && l.has('a') && l.size === 3, 'LRU evicts the least recently used');
l.set('e', 'e', k => k === 'a');
ok(l.has('a') && l.size === 3, 'LRU keeps pinned');

// 2 Slots: alloc / release coalesce, no overlap
const sl = new Slots(100),
 a = sl.alloc(30),
 b = sl.alloc(30),
 c = sl.alloc(30);
ok(a === 0 && b === 30 && c === 60 && sl.alloc(20) === -1 && sl.end === 90, 'Slots first fit');
sl.release(b, 30);
ok(sl.alloc(31) === -1 && sl.alloc(30) === 30, 'Slots reuse a freed hole only if it fits');
sl.release(0, 30);
sl.release(30, 30);
sl.release(60, 30);
ok(sl.f.length === 1 && sl.f[0][1] === 100 && sl.end === 0, 'Slots coalesce back to one block');

// 3 chunk build: window masked, sorted by shape then priority, w exact
const R0 = buildChunk(W, Sm, 0, 0),
 R1 = buildChunk(W, Sm, 3, 2);
ok(R0.n === 0, 'chunk fully inside the window has no impostors');
ok(R1.n > 1000 && R1.counts.reduce((x, y) => x + y) === R1.n, 'chunk count ' + R1.n);
let sorted = true;
for (let s = 0; s < NS; s++) sorted &&= R1.start[s] + R1.counts[s] <= R1.n;
ok(sorted && R1.data.every(Number.isFinite) && R1.data.every((v, i) => i % 4 !== 3 || (v >= 0 && v === Math.floor(v) && v < 1 << 19)), 'instance data finite, w integer-valued < 2^19');
const edge = buildChunk(W, Sm, -2, -2); // x0 = -624: part of it is inside |x| < 450
ok(edge.data.every((v, i) => i % 4 !== 0 || v < -WIN || Math.abs(edge.data[i + 2]) >= WIN), 'nothing inside the window');

// 4 plan + Streamer bookkeeping on real chunks
const recs = new Map();
const need = (cx, cz) => {
 for (const c of order(cx, cz, 0, 1, { has: () => false }, MID + CHUNK)) {
  const k = keyOf(c.ix, c.iz);
  if (!recs.has(k)) recs.set(k, buildChunk(W, Sm, c.ix, c.iz));
 }
};
const spots = [[0, -900], [900, 0], [-600, 700]];
spots.forEach(([x, z]) => need(x, z));
console.log('chunks built', recs.size);
// frustum looking along +z with 90 degrees: planes [nx, ny, nz, d] through the camera
const frustum = (cx, cz) => [[1, 0, 1, -cx - cz], [-1, 0, 1, cx - cz], [0, 1, 1, -cz], [0, -1, 1, -cz], [0, 0, 1, -cz - 5]];
const cap = 48000,
 mem = [...Array(NS)].map(() => new Float32Array(cap * 4));
const sm = new Streamer(cap, { write: (s, o, v) => mem[s].set(v, o * 4), clear: (s, o, n) => mem[s].fill(0, o * 4, (o + n) * 4) });
const checkSlots = tag => {
 // every shape: ranges are disjoint, inside capacity, hold the chunk data (first and last instance), and the sum is what plan asked for
 for (let s = 0; s < NS; s++) {
  const rs = [...sm.act.values()].filter(a => a.cnt[s]).map(a => [a.off[s], a.cnt[s], a]).sort((p, q) => p[0] - q[0]);
  for (let i = 0; i < rs.length; i++) {
   const [o, n, ac] = rs[i];
   ok(o + n <= cap && (i === 0 || rs[i - 1][0] + rs[i - 1][1] <= o), tag + ' shape ' + s + ' ranges overlap');
   const st = ac.rec.start[s] * 4;
   ok(mem[s][o * 4] === ac.rec.data[st] && mem[s][(o + n - 1) * 4 + 2] === ac.rec.data[st + (n - 1) * 4 + 2], tag + ' shape ' + s + ' data at slot');
  }
  ok(sm.slots[s].used === rs.reduce((x, r) => x + r[1], 0), tag + ' shape ' + s + ' used == sum of ranges');
 }
};
for (const [x, z] of spots) {
 const all = plan(recs.values(), { x, z }, null),
  cul = plan(recs.values(), { x, z }, frustum(x, z)),
  tot = m => [...m.values()].reduce((q, w) => q + Math.floor(w.rec.n * w.frac), 0);
 ok(cul.size < all.size && cul.size > 0, `culling at ${x},${z}: ${cul.size} of ${all.size} chunks`);
 const full = [...recs.values()].reduce((q, r) => (Math.hypot(r.bb[0] - x, r.bb[2] - z) < MID ? q + r.n : q), 0);
 sm.sync(cul);
 checkSlots(`(${x},${z})`);
 ok(sm.total <= BUDGET, `budget at ${x},${z}: ${sm.total} <= ${BUDGET}`);
 console.log(`spot ${x},${z}: reach ${(full / 1e3) | 0}k trees, in view ${tot(cul)}, drawn ${sm.total}, chunks ${sm.act.size}`);
 const again = sm.sync(plan(recs.values(), { x, z }, frustum(x, z)));
 ok(again.written === 0 && again.freed === 0, 'an unchanged chunk set writes nothing');
}
ok([...plan(recs.values(), { x: 0, z: -900 }, null).values()].reduce((q, w) => q + Math.floor(w.rec.n * w.frac), 0) <= BUDGET, 'no culling (all round): thinned to the budget');
// forced over-budget: a tiny budget thins by common steps and stays under
const small = plan(recs.values(), { x: 0, z: -900 }, null, 20000);
ok([...small.values()].reduce((q, w) => q + Math.floor(w.rec.n * w.frac), 0) <= 20000, 'plan honours a small budget');
// beyond 1.5 km a chunk keeps 50 %
const far = [...plan(recs.values(), { x: 0, z: -900 }, null).values()].find(w => w.frac <= 0.5);
ok(far, 'mid tier thins beyond 1.5 km');
// shapes with no room: a small Streamer compacts and keeps every range valid
const tiny = new Streamer(4000, { write: () => {}, clear: () => {} });
tiny.sync(plan(recs.values(), { x: 0, z: -900 }, frustum(0, -900)));
const st2 = tiny.sync(plan(recs.values(), { x: 700, z: -300 }, frustum(700, -300)));
ok([...tiny.slots].every(q => q.used <= 4000), 'small streamer stays inside capacity (compacted: ' + st2.compacted + ')');
// leaving: a chunk set that empties frees all slots
sm.sync(new Map());
ok(sm.total === 0 && sm.slots.every(q => q.f.length === 1), 'all slots free after an empty plan');
ok(mem.every(m => m.every(v => v === 0)), 'freed ranges are zeroed (degenerate instances)');

// 5 windowPts -> layers
const objs = freezeWindowTrees(W, Sm, []);
const n = objs.reduce((q, o) => q + o[1].pts.length, 0);
ok(objs.length > 3 && n > 500 && n <= 6000 + 9 * 5, 'window layers ' + objs.length + ', trees ' + n);
let rowsOk = true;
for (const [t, p, pos, rot] of objs) {
 rowsOk &&= t === 'trees' && p.count === p.pts.length && pos.length === 3 && rot === 0 && p.gen?.tile && p.gen.worldHash;
 for (const r of p.pts) rowsOk &&= r.length === 10 && r.every(Number.isFinite) && (r[6] < 3 || (r[6] < 5 && p.preset === 'Pine Large') || r[6] === 100 || r[6] === 101) && r[2] > 0 && Math.abs(r[0]) <= 150 && Math.abs(r[1]) <= 150;
}
ok(rowsOk, 'pts rows valid (10 numbers, shape 0-2, 3-4 (the spruce open grown and young forms) or 100-101, inside the tile)');
ok(objs.every(o => !isEdited(o)), 'fresh layers read as unedited');
{ // growth forms (gen/treeForms.json): the spruce layers carry open grown (variant 3) and young (variant 4, the young form's base height from treeForms.json, 2-7 m trees) trees, slenderness and lean follow the yaw
 const sp = objs.filter(o => o[1].preset === 'Pine Large').flatMap(o => o[1].pts), c3 = sp.filter(r => r[6] === 3).length, c4 = sp.filter(r => r[6] === 4);
 ok(c3 > 0 && c4.length > 0 && c3 < sp.length * 0.5 && c4.every(r => r[2] * FRM.young.height >= 1.9 && r[2] * FRM.young.height <= FRM.pick.youngH[1] + 0.1), `window forms: ${c3} open grown, ${c4.length} young of ${sp.length} spruces`);
 ok(sp.every(r => Math.abs(r[5]) <= 0.0501 && r[7] >= 0.87 && r[7] <= 1.13 * 1.45 && r[7] === r[9]), 'window trees: lean within 2.9 degrees, one slenderness for both horizontal scales');
}
const user = ['trees', { name: 'mine', preset: 'Ash Large', pts: [[0, 0, 1, 0, 0, 0, 0, 1, 1, 1]], count: 1 }, [0, 0, 0], 0];
const ed = objs[0];
ed[1].pts.pop();
ed[1].count--;
ok(isEdited(ed), 'removing a tree marks the layer edited');
const re = freezeWindowTrees({ ...W, seed: 99 }, Sm, [...objs, user]);
ok(re.includes(ed) && re.includes(user) && re.filter(o => o[1].gen && o !== ed).every(o => o[1].gen.worldHash.startsWith('99|')), 'regeneration keeps edited and user layers, replaces the rest');
ok(re.filter(o => o[1].gen && o[1].gen.tile === ed[1].gen.tile && o[1].preset === ed[1].preset).length === 1, 'no duplicate of an edited tile + species');
ok(JSON.stringify(freezeWindowTrees(W, Sm, [])) === JSON.stringify(freezeWindowTrees(W, Sm, [])), 'freeze deterministic');

// 6 far canopy: deterministic, in range, pre-read slopes give the same answer, and its expected tree count follows chunkTrees (+-15 % per 200 m block)
let cOk = true;
for (let i = 0; i < 400; i++) {
 const x = (i * 97.3) % 4000 - 2000, z = (i * 61.7) % 4000 - 2000, a = canopyAt(W, Sm, x, z), b = canopyAt(W, Sm, x, z), q = canopyAt(W, Sm, x, z, { alt: Sm.alt(x, z), slope: Sm.slope(x, z), aspect: Sm.aspect(x, z) }), col = canopyCol(a, [1, 1, 1]);
 cOk &&= JSON.stringify(a) === JSON.stringify(b) && JSON.stringify(a) === JSON.stringify(q) && a.cover >= 0 && a.cover <= 1 && a.con >= 0 && a.con <= 1 && a.n >= 0 && col.every(v => v > 0 && v <= 1);
}
ok(cOk, 'canopyAt deterministic, in range, pre = sampler');
/* the density is judged on the mean over 12 blocks of 200 m a cover (the ratio of the sums: one block moves by +-20 % with where the groups and gaps of the placement fall, that was luck), with the tolerance of 15 % on the mean; the
   spread of the single blocks is printed. CFSEED=n tries another offset of the cluster noise (trees.js CF.seed) for the numbers in the notes. */
if (process.env.CFSEED) (await import('../../src/macro/trees.js')).CF.seed = +process.env.CFSEED;
const BLK = [[600, 0], [2000, 800], [-1500, 3000], [-300, 150], [900, -900], [0, 1500], [-2500, -1000], [1200, 2200], [-800, -2200], [3000, -500], [-3500, 1500], [500, 3500]];
for (const cov of [0.6, 0.3, 0.9]) {
 const w = { ...W, cover: cov }, per = []; let se = 0, sr = 0;
 for (const [x0, z0] of BLK) {
  const real = chunkTrees(w, Sm, x0, z0, 200).length / ROW / 40000;
  let e = 0, k = 0;
  for (let z = z0 + 2.5; z < z0 + 200; z += 5) for (let x = x0 + 2.5; x < x0 + 200; x += 5) (e += canopyAt(w, Sm, x, z).n), k++;
  per.push(e / k / real); se += e / k; sr += real;
 }
 const m = se / sr; per.sort((a, b) => a - b);
 console.log(`density mean of ${BLK.length} blocks, cover ${cov}: canopy / chunkTrees ${m.toFixed(3)} (single blocks ${per[0].toFixed(2)} .. ${per[per.length - 1].toFixed(2)})`);
 ok(Math.abs(m - 1) < 0.15, `canopy trees/m2 over chunkTrees, mean of ${BLK.length} blocks (cover ${cov}): ${m.toFixed(3)} (single blocks ${per[0].toFixed(2)} .. ${per[per.length - 1].toFixed(2)})`);
}
{ // the canopy map job: a small grid (N 60, 40 m texels), the coarse pass first, then every texel; each texel = canopyAt at its centre
 const g = { N: 60, CELL: 40, HALF: 1200, STRIDE: 5 }, data = new Uint8Array(60 * 60 * 4), w2 = { ...W, wx: 0, wz: 0 }, job = canopyJob(data, g);
 for (const [st, j0, j1] of job.q) job.put(st, j0, canopyRows(w2, Sm, st, j0, j1, g));
 let mism = 0;
 for (let j = 0; j < 60; j += 7) for (let i = 0; i < 60; i += 7) { const c = canopyAt(w2, Sm, -1200 + (i + 0.5) * 40, -1200 + (j + 0.5) * 40), o = (j * 60 + i) * 4; if (Math.abs(data[o + 1] - Math.round(c.cover * 255)) > 1 || Math.abs(data[o + 2] - Math.round(c.con * 255)) > 1) mism++; }
 ok(job.left === 0 && mism === 0 && data.some((v, i) => i % 4 === 1 && v > 100) && data.every((v, i) => i % 4 !== 0 || v === 0), `canopy map job: ${mism} texels differ from canopyAt, R channel untouched`);
}
const bare = canopyAt({ ...W, treeline: 300 }, Sm, 100, 100);
ok(bare.n === 0 && bare.cover === 0, 'no canopy above the treeline');

console.log(fails.length ? fails.length + ' FAILED' : 'macro-forest-check: all ok');
process.exit(fails.length ? 1 : 0);
