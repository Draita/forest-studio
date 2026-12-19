/*
 * building.setbacks - towers stepping back (phase 2b)).
 * Writes, per floor k of the BuildingSpec:
 *   floors[k].inset      absolute inset (m) of this floor's outline from spec.footprint
 *   floors[k].footprint  that outline (CCW, edge i stays edge i, so spec.walls indices still match)
 *   floors[k].terrace    depth (m) of the roof ledge left open below this floor (0 when it does not step)
 * Modes: none | stepped (every N floors) | podiumTower (full podium, then one big inset, then optional steps) | slab (only the top floors set back).
 * Insets are clamped so the outline never collapses (min width `minWidth`).
 */
import { defineNode, num, int, enumOf } from '../../core/define.js';
import { T } from '../../core/types.js';
import { inset, maxInset, area, fallbackSpec } from '../../lib/modernpoly.js';

const SPEC = T.BuildingSpec || T.Any;

/* inset in metres for each of n floors (monotonic non-decreasing) */
export function setbackProfile(n, o, rng) {
 const out = new Array(n).fill(0);
 const jit = () => 1 + (rng() * 2 - 1) * o.jitter;
 if (o.mode === 'none') return out;
 if (o.mode === 'slab') {
  const top = Math.max(1, Math.min(n - 1, o.stepEvery));
  for (let k = n - top; k < n; k++) out[k] = o.stepDepth * jit();
  return out;
 }
 let d = 0;
 let nextStep = o.podiumFloors;
 if (o.mode === 'podiumTower') {
  d = o.towerInset * jit();
  nextStep = o.podiumFloors + Math.max(1, o.stepEvery);
 } else {
  nextStep = Math.max(1, o.stepEvery);
 }
 for (let k = 0; k < n; k++) {
  if (o.mode === 'podiumTower' && k >= o.podiumFloors) out[k] = d;
  if (o.mode === 'stepped' && k >= nextStep) {
   d += o.stepDepth * jit();
   nextStep += Math.max(1, o.stepEvery);
  }
  if (o.mode === 'stepped') out[k] = d;
  if (o.mode === 'podiumTower' && k >= nextStep) {
   d += o.stepDepth * jit();
   nextStep += Math.max(1, o.stepEvery);
   out[k] = d;
  }
 }
 return out;
}

/* the node body as a function (specFromLot runs it for modern lots); i = { floors, mode, podiumFloors, stepEvery, stepDepth, towerInset, jitter, minWidth } */
export function setbackStage(spec, i, rng) {
 /* the socket default is an empty BuildingSpec: treat it like "no spec" */
 const s = spec && spec.footprint && spec.footprint.length >= 3 ? spec : fallbackSpec(rng);
 const base = s.footprint;
 let floors = (s.floors || []).map(f => ({ ...f }));
 /* optional storey count override: repeat the last upper floor */
 if (i.floors > 0) {
  const proto = floors[floors.length - 1] || { h: 3.2, inset: 0, jetty: 0 };
  floors = Array.from({ length: i.floors }, (_, k) => ({ ...(floors[k] || proto) }));
 }
 const want = setbackProfile(floors.length, i, rng);
 /* never inset below minWidth: cap by the largest valid inset of the base outline */
 const cap = Math.max(0, maxInset(base, 1) - i.minWidth / 2);
 let prev = 0;
 floors.forEach((f, k) => {
  let d = Math.min(Math.max(want[k], prev), cap);
  let fp = d > 0 ? inset(base, d) : base;
  while (d > 0 && (!fp || area(fp) < 1)) {
   d *= 0.8;
   fp = d > 0.01 ? inset(base, d) : base;
   if (d <= 0.01) d = 0;
  }
  f.inset = d;
  f.footprint = (fp || base).map(q => [q[0], q[1]]);
  f.terrace = d > prev ? d - prev : 0;
  prev = d;
 });
 return { ...s, floors };
}

export default defineNode({
 id: 'building.setbacks',
 title: 'Setbacks',
 domain: 'building',
 version: 1,
 cost: 'fast',
 inputs: {
  spec: SPEC,
  mode: enumOf(['stepped', 'podiumTower', 'slab', 'none'], 'stepped'),
  floors: int(0, { min: 0, max: 60 }),
  podiumFloors: int(3, { min: 0, max: 12 }),
  stepEvery: int(6, { min: 1, max: 20 }),
  stepDepth: num(1.6, { min: 0, max: 6, unit: 'm' }),
  towerInset: num(3, { min: 0, max: 10, unit: 'm' }),
  jitter: num(0.15, { min: 0, max: 0.6 }),
  minWidth: num(6, { min: 2, max: 20, unit: 'm' })
 },
 outputs: { spec: SPEC },
 run(i, ctx) {
  return { spec: setbackStage(i.spec, i, ctx.rng) };
 },
 examples: [
  {
   params: { mode: 'stepped', stepEvery: 3, stepDepth: 1.5, jitter: 0, minWidth: 4 },
   inputs: { spec: { ...fallbackSpec(() => 0.9, { floors: 10 }), footprint: [[-15, -10], [15, -10], [15, 10], [-15, 10]] } },
   expect(o) {
    const f = o.spec.floors;
    if (f.length !== 10) return 'floor count';
    if (f[0].inset !== 0 || f[3].inset !== 1.5 || f[6].inset !== 3 || f[9].inset !== 4.5) return 'insets ' + f.map(x => x.inset).join();
    for (let k = 1; k < f.length; k++) if (f[k].inset < f[k - 1].inset) return 'not monotonic';
    return f[9].footprint.length === 4 || 'footprint';
   }
  },
  {
   params: { mode: 'podiumTower', podiumFloors: 3, towerInset: 4, stepEvery: 4, stepDepth: 1, jitter: 0, floors: 12, minWidth: 4 },
   expect(o) {
    const f = o.spec.floors;
    if (f.length !== 12) return 'floors override';
    if (f[2].inset !== 0 || f[3].inset !== 4) return 'podium ' + f.map(x => x.inset).join();
    return f[3].terrace === 4 || 'terrace';
   }
  },
  {
   params: { mode: 'stepped', stepEvery: 1, stepDepth: 6, minWidth: 6 },
   expect(o) {
    for (const f of o.spec.floors) if (!f.footprint || f.footprint.length < 3) return 'collapsed outline';
    return true;
   }
  }
 ]
});
