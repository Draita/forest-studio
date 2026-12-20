/*
 * people-check - headless: the sparse pedestrians (gen/pedestrian.js figures, lib/streetPeople.js placement, townLife.json "people").
 * Checks: determinism of figures and placement; proportions (height 1.6-1.9 m, head = height / 7.5, shoulder width); triangle budget per figure and the total cap;
 * on real towns (modern, mixed, old): no one on a carriageway or in the plough bank at the kerb, none inside a building footprint, on pavements (modern) or the trodden lane strip (old),
 * at least one waiter at a shelter and one at a crossing corner on a grid, every townLife people value moves the result.
 *   node tools/graph/people-check.mjs        (three: FOREST_THREE, else node_modules/three, else NODE_PATH/three)
 */
import { register } from 'node:module';
import { existsSync } from 'node:fs';
import { join, delimiter } from 'node:path';
import { pathToFileURL } from 'node:url';
import { loadNodes, rootDir } from './loadNodes.mjs';

const cands = [process.env.FOREST_THREE, join(rootDir, 'node_modules/three'), ...(process.env.NODE_PATH ?? '').split(delimiter).filter(Boolean).map(p => join(p, 'three'))].filter(Boolean);
const found = cands.find(p => existsSync(join(p, 'build/three.module.js')));
if (!found) throw new Error('three not found: set FOREST_THREE to a node_modules/three folder (or NODE_PATH)');
process.env.FOREST_THREE = found;
register('./floorLoader.mjs', import.meta.url);
const imp = p => import(pathToFileURL(join(rootDir, p)).href);
const { pedestrian } = await imp('src/gen/pedestrian.js');
const { planStreets, findJunctions, nearestOn, demoCurves } = await imp('src/lib/streetPlan.js');
const { placeFurniture } = await imp('src/lib/streetPlace.js');
const { townPeople, crowdFactor } = await imp('src/lib/streetPeople.js');
const { mul } = await imp('src/lib/util.js');
const { pip, segDist } = await imp('src/graph/lib/citygeo.js');
const { default: LIFE } = await import(pathToFileURL(join(rootDir, 'src/lib/townLife.json')).href, { with: { type: 'json' } });
const P = LIFE.people;
const LK = P.look;

let bad = 0;
const ok = (c, m) => {
 if (!c) {
  bad++;
  console.error('FAIL ' + m);
 } else console.log('ok   ' + m);
};
const tris = g => (g.index ? g.index.count : g.attributes.position.count) / 3;
const box = g => {
 const p = g.attributes.position;
 const b = { lo: [1e9, 1e9, 1e9], hi: [-1e9, -1e9, -1e9], nan: 0 };
 for (let i = 0; i < p.count; i++)
  for (let d = 0; d < 3; d++) {
   const v = [p.getX(i), p.getY(i), p.getZ(i)][d];
   if (!Number.isFinite(v)) b.nan++;
   b.lo[d] = Math.min(b.lo[d], v);
   b.hi[d] = Math.max(b.hi[d], v);
  }
 return b;
};
const hash = o => JSON.stringify(o);

/* ---- figures ---- */
const BUDGET = [300, 900];
let totalTris = 0;
const seen = {};
for (const kind of ['stand', 'walk', 'pair', 'trio'])
 for (let v = 1; v <= 12; v++) {
  const G = pedestrian(kind, v);
  const g = G.g.plain;
  const n = G.meta.length;
  const t = tris(g) / n;
  const b = box(g);
  totalTris += tris(g);
  (seen[kind] ??= []).push(Math.round(t));
  ok(b.nan === 0, `${kind} ${v}: no NaN`);
  ok(t >= BUDGET[0] && t <= BUDGET[1], `${kind} ${v}: ${Math.round(t)} tris per figure (budget ${BUDGET.join('-')})`);
  ok(Math.abs(b.lo[1]) < 0.12 && b.hi[1] >= 1.55 && b.hi[1] <= 1.95, `${kind} ${v}: stands on the ground, ${b.hi[1].toFixed(2)} m tall`);
  const Hm = Math.max(...G.meta.map(m => m.h));
  ok(Math.abs(b.hi[1] - Hm) < (kind === "stand" ? 0.06 : 0.09), `${kind} ${v}: bounding height ${b.hi[1].toFixed(2)} within 6-9 cm of its stated ${Hm} m`);
  for (const m of G.meta) {
   ok(m.h >= LK.height[0] - 1e-9 && m.h <= LK.height[1] + 1e-9, `${kind} ${v}: height ${m.h} m in ${LK.height.join('-')}`);
   ok(Math.abs(m.h / m.head - 7.5) < 0.2, `${kind} ${v}: head ${(m.head * 100).toFixed(1)} cm = height / ${(m.h / m.head).toFixed(2)}`);
   ok(m.shoulder / m.h > 0.2 && m.shoulder / m.h < 0.27, `${kind} ${v}: shoulder width ${(m.shoulder * 100).toFixed(0)} cm`);
  }
  /* anatomy: arms hang (no T-pose), nothing floats, two legs with a gap */
  const gap = (a, b) => Math.hypot(Math.max(0, a.lo[0] - b.hi[0], b.lo[0] - a.hi[0]), Math.max(0, a.lo[1] - b.hi[1], b.lo[1] - a.hi[1]), Math.max(0, a.lo[2] - b.hi[2], b.lo[2] - a.hi[2]));
  for (const m of G.meta) {
   const P_ = m.parts;
   const hip = 0.5 * m.h;
   for (const side of ['armL', 'armR']) {
    const a = P_[side];
    const ext = Math.hypot(a.hi[0] - a.lo[0], a.hi[2] - a.lo[2]);
    ok(a.raised || a.lo[1] < hip, `${kind} ${v}: ${side} hangs below the hip line (${a.lo[1].toFixed(2)} < ${hip.toFixed(2)})`);
    ok(a.raised || a.hi[1] - a.lo[1] > ext, `${kind} ${v}: ${side} is more vertical than horizontal (no T-pose)`);
    ok(gap(a, P_.torso) <= 0.25, `${kind} ${v}: ${side} within 0.25 m of the torso (${gap(a, P_.torso).toFixed(2)})`);
   }
   const names = Object.keys(P_);
   const hit = (a, b) => gap(a, b) <= 0.005;
   const linked = new Set(['torso']);
   for (let go = true; go; ) {
    go = false;
    for (const n of names) if (!linked.has(n) && [...linked].some(q => hit(P_[n], P_[q]))) (linked.add(n), (go = true));
   }
   ok(names.every(n => linked.has(n)), `${kind} ${v}: every part (${names.join(', ')}) is attached to the body (${names.filter(n => !linked.has(n)).join(' ') || 'none loose'})`);
   if (m.bag) ok(hit(P_.handle, P_.armL) || hit(P_.handle, P_.armR), `${kind} ${v}: bag handle meets a hand`);
   if (kind !== 'trio') ok(gap(P_.legL, P_.legR) > 0.01, `${kind} ${v}: two separate legs, ${(gap(P_.legL, P_.legR) * 100).toFixed(1)} cm apart`);
  }
  const Z = box(g);
  ok(Z.hi[0] - Z.lo[0] < (kind === 'pair' ? 1.9 : kind === 'trio' ? 2.1 : 1.0) && Z.hi[2] - Z.lo[2] < (kind === 'trio' ? 2.1 : 1.1), `${kind} ${v}: footprint ${(Z.hi[0] - Z.lo[0]).toFixed(2)} x ${(Z.hi[2] - Z.lo[2]).toFixed(2)} m`);
  ok(hash([...g.attributes.position.array]) === hash([...pedestrian(kind, v).g.plain.attributes.position.array]), `${kind} ${v}: deterministic`);
 }
console.log('     tris per figure', JSON.stringify(seen));
const distinct = new Set(Array.from({ length: 12 }, (_, v) => hash(pedestrian('stand', v + 1).meta[0].coat) + pedestrian('stand', v + 1).meta[0].h));
ok(distinct.size >= 8, `${distinct.size} of 12 standing variants differ in coat or height`);
ok(totalTris < 48 * 1800, `all 48 cached variants: ${Math.round(totalTris)} triangles`);

/* ---- placement on a grid and on towns ---- */
const kerbBank = o => o.width / 2 + P.kerb + 0.5;
const FIG = {};
const figs = o => {
 const kind = o.type.slice(7);
 const vi = Math.floor(o.v * LIFE_NV) % LIFE_NV;
 return (FIG[kind + vi] ??= pedestrian(kind, vi + 1).meta);
};
const LIFE_NV = P.variants;
const luma = c => 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
const LUMA_FLOOR = 0.35;
const checkPlacement = (name, specs, people, foot, { oldTown = false } = {}) => {
 /* looks: distinct coat colours, mean coat luminance, share of figures standing in a group of 2+ within 1.5 m (pair / trio meshes, or neighbouring placements) */
 const fl = people.flatMap(figs);
 const coats = new Set(fl.map(m => m.coat.map(x => x.toFixed(1)).join(',')));
 const lum = fl.reduce((a, m) => a + luma(m.coat), 0) / Math.max(1, fl.length);
 let grouped = 0;
 for (const [i, o] of people.entries()) {
  const n = figs(o).length;
  if (n > 1 || people.some((q, k) => k !== i && Math.hypot(q.x - o.x, q.z - o.z) < 1.5)) grouped += n;
 }
 console.log(`     ${name}: ${coats.size} coat colours, mean coat luma ${lum.toFixed(2)}, ${((100 * grouped) / fl.length).toFixed(0)}% in groups`);
 ok(coats.size >= 5, `${name}: ${coats.size} distinct coat colours (>= 5)`);
 ok(lum >= LUMA_FLOOR, `${name}: mean coat luminance ${lum.toFixed(2)} >= ${LUMA_FLOOR}`);
 ok(grouped / fl.length >= 0.2, `${name}: ${((100 * grouped) / fl.length).toFixed(0)}% of people in groups of 2+ within 1.5 m (>= 20%)`);
 let onRoad = 0;
 let inHouse = 0;
 let close = 0;
 let off = 0;
 for (const o of people) {
  for (const q of specs) {
   const d = nearestOn(q.pts, o.x, o.z).d;
   if (q.era === 'old' ? d < q.width / 2 - P.old.inner - 0.15 : d < kerbBank(q)) onRoad++;
  }
  for (const f of foot) {
   if (pip(f, o.x, o.z)) inHouse++;
   else if (f.some((p, k) => segDist([o.x, o.z], p, f[(k + 1) % f.length]) < P.footprintPad - 0.05)) close++;
  }
  /* on a pavement: within its nearest modern street's sidewalk strip (junction corners and shelters sit in the same band), or on an old lane's trodden strip */
  const best = specs.map(q => ({ q, d: nearestOn(q.pts, o.x, o.z).d })).sort((a, b) => a.d - b.d)[0];
  if (best && best.q.era !== 'old' && best.d > best.q.width / 2 + P.kerb + (best.q.sidewalk || 0) + 2.2) off++;
 }
 ok(onRoad === 0, `${name}: ${people.length} people, none on a carriageway or in the kerb bank (${onRoad})`);
 ok(inHouse === 0 && close === 0, `${name}: none inside a building footprint (${inHouse}) or within ${P.footprintPad} m of one (${close})`);
 ok(off === 0 || oldTown, `${name}: all on a pavement strip (${off} strays)`);
 ok(people.length <= P.cap, `${name}: ${people.length} <= cap ${P.cap}`);
 ok(people.every(o => Number.isFinite(o.x + o.z + o.rot) && o.type.startsWith('person-') && o.v >= 0 && o.v < 1), `${name}: finite, typed, variant seed in [0, 1)`);
 ok(people.every((o, i) => people.every((q, k) => k <= i || Math.hypot(q.x - o.x, q.z - o.z) >= P.spacing * 0.99)), `${name}: at least ${P.spacing} m apart`);
};
const grid = () => {
 const L = [];
 for (let k = -2; k <= 2; k++) {
  L.push({ pts: [[-150, k * 50], [0, k * 50 + 2], [150, k * 50]], width: k === 0 ? 8 : 6, cls: k % 2 === 0 ? 'main' : 'lane' });
  L.push({ pts: [[k * 50, -150], [k * 50 + 1, 0], [k * 50, 150]], width: k === 0 ? 8 : 5, cls: k === 0 ? 'main' : 'lane' });
 }
 return L;
};
const furniture = (specs, opts, seed = 11) => placeFurniture(specs, findJunctions(specs), { lampSpacing: 30, ...opts }, mul(seed));
const people = list => list.filter(o => o.type.startsWith('person-'));
const counts = {};
for (const era of ['modern', 'mixed']) {
 const specs = planStreets(grid(), { seed: 3, era, coreX: 0, coreZ: 0, coreR: 70 });
 const all = furniture(specs);
 const pp = people(all);
 counts['grid ' + era] = pp.length;
 console.log(`     grid ${era}: ${pp.length} people (${['stand', 'walk', 'pair'].map(k => k + ' ' + pp.filter(o => o.type === 'person-' + k).length).join(', ')})`);
 checkPlacement('grid ' + era, specs, pp, []);
 ok(pp.length > 15, `grid ${era}: ${pp.length} people`);
 ok(hash(all) === hash(furniture(specs)), `grid ${era}: furniture incl. people deterministic`);
 ok(hash(all.filter(o => !o.type.startsWith('person-'))) === hash(furniture(specs, { people: false })), `grid ${era}: people switch off leaves every other prop untouched`);
 ok(furniture(specs, { peopleScale: 0 }).every(o => !o.type.startsWith('person-')), `grid ${era}: peopleScale 0 = none`);
 ok(people(furniture(specs, { peopleScale: 0.5 })).length < pp.length, `grid ${era}: peopleScale 0.5 thins them out`);
}
{
 /* bus shelters and crossing corners each draw someone */
 const specs = planStreets(grid(), { seed: 3, era: 'modern' });
 const all = furniture(specs);
 const pp = people(all);
 const sh = all.filter(o => o.type === 'bus-shelter');
 ok(sh.length === 0 || sh.some(s => pp.some(o => Math.hypot(o.x - s.x, o.z - s.z) < 2.2)), `${sh.length} shelters, a waiter under at least one`);
 const J = findJunctions(specs);
 ok(J.some(j => pp.some(o => Math.hypot(o.x - j.x, o.z - j.z) < j.R + 4.5)), 'someone waits at a crossing');
 /* every tuning value moves the result */
 const base = hash(pp);
 const tweak = (path, v) => {
  const t = path.split('.');
  const o = t.slice(0, -1).reduce((a, k) => a[k], P);
  const old = o[t.at(-1)];
  o[t.at(-1)] = v;
  const r = hash(people(furniture(planStreets(grid(), { seed: 3, era: 'modern' }))));
  o[t.at(-1)] = old;
  return r !== base;
 };
 for (const [k, v] of [['density', 2], ['cap', 5], ['kerbClear', 0.6], ['wallClear', 0.4], ['spacing', 14], ['propClear', 2.5], ['startClear', 40], ['kind.pair', 5], ['kind.trio', 5], ['cluster.odds', 1], ['kind.walk', 0], ['busStop.odds', 0], ['crossing.odds', 0.9], ['crossing.push', 2.6], ['lift.modern', 0.3], ['junctionK', 1.8]]) ok(tweak(k, v), `people.${k} moves the result`);
}
{
 /* walls: shop fronts draw standers toward the facade */
 const specs = planStreets(demoCurves('cross', 4), { era: 'modern', seed: 4 });
 const walls = [[-30, 5.6, 30, 5.6], [-30, -5.6, 30, -5.6]];
 const a = people(furniture(specs, { walls }, 4));
 ok(a.length > 0 && people(furniture(specs, { walls: [] }, 4)).length > 0, `cross layout: ${a.length} people with facade walls`);
 ok(a.every(o => walls.every(w => segDist([o.x, o.z], [w[0], w[1]], [w[2], w[3]]) >= P.wallPad - 0.01)), 'cross layout: none touching a facade wall');
}
/* night thinning: day count unchanged, dusk / night fractions, nested subsets, deterministic */
const N = P.night;
const key = o => `${o.type}@${o.x.toFixed(3)},${o.z.toFixed(3)}`;
function nightCheck(name, at, day) {
 const dayK = at(N.dayElev + 20).map(key);
 const dusk = at(N.duskElev);
 const night = at(N.nightElev - 4);
 ok(dayK.length === day.length && dayK.every((k, i) => k === key(day[i])), `${name}: daylight crowd unchanged (${day.length})`);
 const fd = dusk.length / day.length;
 const fn = night.length / day.length;
 console.log(`     ${name}: day ${day.length}, dusk ${dusk.length} (${(fd * 100).toFixed(0)}%), night ${night.length} (${(fn * 100).toFixed(0)}%)`);
 ok(Math.abs(fd - N.dusk) <= 0.1, `${name}: dusk keeps about ${N.dusk * 100}% (${(fd * 100).toFixed(0)}%)`);
 ok(Math.abs(fn - N.night) <= 0.1, `${name}: night keeps about ${N.night * 100}% (${(fn * 100).toFixed(0)}%)`);
 const dk = new Set(dayK);
 const uk = new Set(dusk.map(key));
 ok(night.every(o => uk.has(key(o))) && dusk.every(o => dk.has(key(o))), `${name}: night within dusk within day`);
 ok(JSON.stringify(night.map(key)) === JSON.stringify(at(N.nightElev - 4).map(key)), `${name}: night deterministic`);
}
ok(crowdFactor(30) === 1 && Math.abs(crowdFactor(N.duskElev) - N.dusk) < 1e-9 && Math.abs(crowdFactor(-30) - N.night) < 1e-9, 'crowdFactor hits day / dusk / night');
{
 let prev = 2;
 let mono = true;
 for (let e = 40; e >= -20; e -= 0.5) { const f = crowdFactor(e); if (f > prev + 1e-12) mono = false; prev = f; }
 ok(mono, 'crowdFactor falls monotonically as the sun sets');
}
/* towns: modern, mixed, old (the three snowy town presets), real lots */
const reg = await loadNodes();
const { runTown } = await imp('src/graph/sinks/townRun.js');
const { TiledField } = await imp('src/graph/core/tiles.js');
const { setExternal } = await imp('src/graph/lib/externals.js');
const height = (x, z) => 3 * Math.sin(x / 70) * Math.cos(z / 90);
const field = fn => {
 const f = new TiledField({ nx: 200, nz: 200, x0: -400, z0: -400, cell: 4, tile: 32 });
 f.fill(fn);
 f.takeDirty();
 return f;
};
setExternal('height', field(height));
setExternal('river', field(() => 0));
const PRESETS = [
 ['Modern city', { seed: 4, era: 'modern', radius: 200, cells: 125, wall: false, gates: 4, lanes: 0.4, streetW: 6, coreR: 80 }],
 ['Mixed town', { seed: 6, era: 'mixed', radius: 220, cells: 125, wall: false, gates: 4, lanes: 0.4, streetW: 6, coreR: 80 }],
 ['Snowy old town', { seed: 3, radius: 160, cells: 110, wall: true, gates: 4 }]
];
const { curvesToList } = await imp('src/lib/streetPlan.js');
for (const [name, p] of PRESETS) {
 const t = runTown(p, { H: height, wet: () => false, at: [0, 0] });
 const foot = (t.specs ?? []).map(s => s.footprint);
 if (t.era && t.era !== 'old') {
  const specs = planStreets(t.list, { era: t.era, coreX: 0, coreZ: 0, coreR: p.coreR, seed: p.seed });
  const run = () => furniture(specs, { footprints: foot }, p.seed * 7 + 1);
  const pp = people(run());
  console.log(`     ${name}: ${pp.length} people on ${specs.length} street pieces (${foot.length} buildings), ${pp.filter(o => o.lift === P.lift.old).length} on old cobbles`);
  checkPlacement(name, specs, pp, foot);
  ok(pp.length >= 20, `${name}: inhabited (${pp.length})`);
  ok(hash(pp) === hash(people(run())), `${name}: deterministic`);
  counts[name] = pp.length;
  nightCheck(name, e => people(furniture(specs, { footprints: foot, elev: e }, p.seed * 7 + 1)), pp);
 } else {
  const old = townPeople(t);
  const lanes = (t.streets.edges ?? []).map(e => ({ pts: [t.streets.verts[e.a], t.streets.verts[e.b]], width: e.w, era: 'old', cls: 'lane' }));
  console.log(`     ${name}: ${old.length} people on ${lanes.length} lane edges (${foot.length} buildings), ${t.life.people.length} rigged folk kept`);
  checkPlacement(name, lanes, old, foot, { oldTown: true });
  ok(old.length >= 6, `${name}: inhabited (${old.length})`);
  ok(hash(old) === hash(townPeople(t)), `${name}: deterministic`);
  ok(old.every(o => !t.life.cars.some(c => Math.hypot(c.x - o.x, c.z - o.z) < 2.9) && !t.life.people.some(c => Math.hypot(c.x - o.x, c.z - o.z) < 1.7)), `${name}: clear of parked cars and the rigged folk`);
  counts[name] = old.length;
  nightCheck(name, e => townPeople(t, { elev: e }), old);
 }
}
const tot = Object.values(counts).reduce((a, b) => a + b, 0);
console.log('     counts', JSON.stringify(counts));
console.log(bad ? `people-check: ${bad} failed` : `people-check: ok (${tot} placed over ${Object.keys(counts).length} layouts)`);
process.exit(bad ? 1 : 0);
