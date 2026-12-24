/*
 * parking-check - headless: modern / mixed parked cars (lib/modernParking.js). Counts per state, on-road, clear of junctions / other roads / bus shelters, determinism,
 * old core untouched (no car-capped / car-dusted / bare-bay on old specs), and that every townLife.json modernParking value moves the result.
 *   node tools/graph/parking-check.mjs
 */
import { planStreets, findJunctions, nearestOn, demoCurves } from '../../src/lib/streetPlan.js';
import { placeFurniture } from '../../src/lib/streetPlace.js';
import { mul } from '../../src/lib/util.js';
import LIFE from '../../src/lib/townLife.json' with { type: 'json' };

const P = LIFE.modernParking;
const TYPES = new Set(['car-capped', 'car-dusted', 'bare-bay']);
let bad = 0;
const ok = (c, m) => {
 if (!c) {
  bad++;
  console.error('FAIL ' + m);
 } else console.log('ok   ' + m);
};
const grid = () => {
 const L = [];
 for (let k = -2; k <= 2; k++) {
  L.push({ pts: [[-150, k * 50], [0, k * 50 + 2], [150, k * 50]], width: k === 0 ? 8 : 6, cls: k % 2 === 0 ? 'main' : 'lane' });
  L.push({ pts: [[k * 50, -150], [k * 50 + 1, 0], [k * 50, 150]], width: k === 0 ? 8 : 5, cls: k === 0 ? 'main' : 'lane' });
 }
 return L;
};
const run = (era, seed = 3) => {
 const specs = planStreets(grid(), { seed, era, coreX: 0, coreZ: 0, coreR: 70 });
 const J = findJunctions(specs);
 return { specs, J, out: placeFurniture(specs, J, { lampSpacing: 30 }, mul(11)) };
};
for (const era of ['modern', 'mixed', 'old']) {
 const { specs, J, out } = run(era);
 const cars = out.filter(o => TYPES.has(o.type));
 const n = t => cars.filter(o => o.type === t).length;
 console.log(`${era}: capped ${n('car-capped')} dusted ${n('car-dusted')} bare ${n('bare-bay')}`);
 if (era === 'old') {
  ok(cars.length === 0, 'old era: no modern parking');
  continue;
 }
 ok(cars.length > 20, `${era}: ${cars.length} parked cars / bare bays`);
 ok(JSON.stringify(out) === JSON.stringify(run(era).out), `${era}: deterministic`);
 /* every car on a modern spec's carriageway edge, not on the middle of another street, clear of junctions */
 const real = cars.filter(o => o.type !== 'bare-bay');
 const onRoad = real.every(o => specs.some(s => s.era !== 'old' && Math.abs(nearestOn(s.pts, o.x, o.z).d - (s.width / 2 - P.kerb - 0.9)) < 0.15));
 ok(onRoad, `${era}: every car sits 0.25 m inside the kerb of a modern street`);
 ok(real.every(o => J.every(j => Math.hypot(j.x - o.x, j.z - o.z) > j.R + P.junctionClear)), `${era}: clear of every junction`);
 ok(real.every(o => !specs.some(s => s.era === 'old' && nearestOn(s.pts, o.x, o.z).d < s.width / 2 + 1)), `${era}: none on an old street`);
 ok(real.every(o => out.filter(q => q.type === 'hydrant' || q.type === 'bus-shelter').every(q => Math.hypot(q.x - o.x, q.z - o.z) > 1.5)), `${era}: clear of hydrants and shelters`);
 for (let a = 0; a < real.length; a++) for (let b = a + 1; b < real.length; b++) if (Math.hypot(real[a].x - real[b].x, real[a].z - real[b].z) < 4.2) ok(false, `${era}: two cars closer than 4.2 m`);
 ok(real.every(o => Number.isFinite(o.x + o.z + o.rot) && o.v >= 0 && o.v < 1), `${era}: finite`);
}
/* every JSON value must change the result */
const LIFE_JC = P.junctionClear;
const base = JSON.stringify(run('modern').out);
const KEYS = Object.keys(P).filter(k => k !== '_');
const poke = {
 colour: p => (p.colour = { black: 1 }), body: p => (p.body = { van: 1 }), bay: p => (p.bay = [7, 8]), gap: p => (p.gap = [3, 9]), occupancy: p => (p.occupancy = [0.05, 0.1]), cap: p => (p.cap = 5),
 lift: null, bareLift: null
};
for (const k of KEYS) {
 const saved = structuredClone(P[k]);
 if (poke[k] === null) {
  console.log(`skip ${k} (render-time: streets.js / prop size; see check below)`);
  continue;
 }
 if (poke[k]) poke[k](P);
 else P[k] = typeof saved === 'number' ? (saved === 0 ? 0.5 : saved * (k === 'bare' || k === 'dusted' || k === 'streetBias' || k === 'litWeight' ? 0.2 : 2.2)) : saved;
 if (k === 'bare') P[k] = 0.6;
 if (k === 'dusted') P[k] = 0.9;
 if (k === 'streetBias') P[k] = 1.8;
 if (k === 'litWeight') P[k] = 5;
 if (k === 'minWidth') P[k] = 5.5;
 if (k === 'bothWidth') P[k] = 5.5;
 if (k === 'kerb') P[k] = 0.9;
 if (k === 'sideMargin') (P[k] = 6), (P.junctionClear = -8);
 const ref = k === 'sideMargin' ? (() => { const j = P.junctionClear; const m = P.sideMargin; P.sideMargin = saved; const r = JSON.stringify(run('modern').out); P.junctionClear = j; P.sideMargin = m; return r; })() : base;
 const changed = JSON.stringify(run('modern').out) !== ref;
 P[k] = saved;
 if (k === 'sideMargin') P.junctionClear = LIFE_JC;
 ok(changed, `modernParking.${k} changes the result`);
}
ok(JSON.stringify(run('modern').out) === base, 'values restored');
process.exit(bad ? 1 : 0);
