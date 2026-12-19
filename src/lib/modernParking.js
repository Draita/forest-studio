/*
 * modernParking.js - parallel-parked cars on the kerbs of modern / mixed streets. Pure placement (placeFurniture calls it last, once the lamps, signals, hydrants and bus shelters stand).
 * parkModern(specs, junctions, { along, blockers, stops }) -> [{ type, x, z, rot, scale, v }]
 *  type 'car-capped' (long-parked: thick snow cap on roof, bonnet and a little on the windscreen), 'car-dusted' (cleared a day ago: thin dusting and a windrow beside it),
 *  'bare-bay' (a car just left: a bare asphalt rectangle, no car). rot = yaw of the car's +z; cars point with the traffic (right-hand): along the street on its right side, against it on the left.
 * Rules (numbers: townLife.json modernParking): streets wide enough, bays of ~6 m in the lane next to the kerb with gaps, clear of junctions, ends, bus shelters, hydrants, signals and other carriageways.
 * Old streets (the old core of a mixed town) are skipped: they keep oldTownCars.
 */
import { mul } from './util.js';
import { polyLen, insideOther } from './streetPlan.js';
import LIFE from './townLife.json' with { type: 'json' };
import KIT from '../gen/carKit.json' with { type: 'json' };

const P = LIFE.modernParking;
/* props a parked car must not block (distance to the car's axis, m, P.poleClear) */
const KEEP_FREE = new Set(['hydrant', 'traffic-light', 'street-sign', 'bus-shelter']);
const segD = (px, pz, ax, az, bx, bz) => {
 const dx = bx - ax;
 const dz = bz - az;
 const t = Math.max(0, Math.min(1, ((px - ax) * dx + (pz - az) * dz) / (dx * dx + dz * dz || 1)));
 return Math.hypot(px - ax - dx * t, pz - az - dz * t);
};
/* combos of carKit.json with their weight (colour x body, lit cars rarer) and body size; read per call so the JSON is the one source */
const combos = () => {
 const C = KIT.combos.map(([b, c, lit], k) => ({ k, L: KIT.bodies[b].L, W: KIT.bodies[b].W, w: (P.colour[c] ?? 0) * (P.body[b] ?? 0) * (lit ? P.litWeight : 1) }));
 return { C, sum: C.reduce((a, c) => a + c.w, 0) };
};

export function parkModern(specs, junctions, { along, blockers = [], stops = [] }) {
 let out = [];
 const { C: COMBOS, sum: WSUM } = combos();
 const pickCombo = r => {
  let a = r * WSUM;
  for (const c of COMBOS) if ((a -= c.w) <= 0 && c.w > 0) return c;
  return COMBOS[COMBOS.length - 1];
 };
 const keep = blockers.filter(o => KEEP_FREE.has(o.type));
 specs.forEach((s, i) => {
  if (s.era === 'old' || s.cls === 'plaza' || s.cls === 'court' || s.cls === 'alley' || s.width < P.minWidth) return;
  const L = polyLen(s.pts);
  const hr = mul((s.seed ?? 0) * 977 + i * 31 + 5);
  const hw = s.width / 2;
  const sides = s.width >= P.bothWidth ? [1, -1] : [hr() < 0.5 ? 1 : -1];
  /* this street's own weather: a ploughed street has more clear cars */
  const bias = (hr() - 0.5) * P.streetBias;
  for (const side of sides) {
   const occ = P.occupancy[0] + (P.occupancy[1] - P.occupancy[0]) * hr();
   for (let d = P.startClear; d < L - P.endClear; ) {
    const bay = P.bay[0] + (P.bay[1] - P.bay[0]) * hr();
    const next = d + bay + P.gap[0] + (P.gap[1] - P.gap[0]) * hr() * (hr() < 0.35 ? 1 : 0);
    const filled = hr() < occ;
    const combo = pickCombo(hr());
    const r = hr();
    const v = hr();
    const len = Math.max(bay, combo.L + P.bayPad);
    const dc = d + len / 2;
    d = next + Math.max(0, len - bay);
    if (!filled || dc + len / 2 > L - P.endClear) continue;
    const p = along(s.pts, dc);
    /* body centre: outer side P.kerb from the carriageway edge; side +1 = left normal (-tz, tx) */
    const off = hw - P.kerb - combo.W / 2;
    const nx = -p.tz * side;
    const nz = p.tx * side;
    const x = p.x + nx * off;
    const z = p.z + nz * off;
    const hl = combo.L / 2;
    const ax = x - p.tx * hl;
    const az = z - p.tz * hl;
    const bx = x + p.tx * hl;
    const bz = z + p.tz * hl;
    /* corners of the body (and of a bare patch) must lie on this carriageway only */
    const m = P.sideMargin;
    let ok = true;
    for (const [u, w] of [[0, 0], [1, 1], [1, -1], [-1, 1], [-1, -1]]) {
     const cx = x + nx * u * (combo.W / 2) * -1 + p.tx * w * hl;
     const cz = z + nz * u * (combo.W / 2) * -1 + p.tz * w * hl;
     if (insideOther(specs, i, cx, cz, -m)) ok = false;
    }
    if (!ok) continue;
    if (junctions.some(j => Math.hypot(j.x - x, j.z - z) < j.R + P.junctionClear + hl)) continue;
    if (stops.some(b => Math.hypot(b.x - x, b.z - z) < P.busClear)) continue;
    if (keep.some(o => segD(o.x, o.z, ax, az, bx, bz) < P.poleClear)) continue;
    /* right-hand traffic: the right side (side -1) points along the street, the left side against it */
    const rot = Math.atan2(p.tx, p.tz) + (side > 0 ? Math.PI : 0);
    const pBare = P.bare;
    const pDust = Math.min(1 - pBare, Math.max(0, P.dusted + bias));
    const type = r < pBare ? 'bare-bay' : r < pBare + pDust ? 'car-dusted' : 'car-capped';
    out.push({ type, x, z, rot, scale: 1, v: type === 'bare-bay' ? v : (combo.k + 0.5) / KIT.combos.length, key: hr() });
   }
  }
 });
 /* over the cap: keep the cap lowest random keys of the whole town (an even thinning, not just the first streets), in street order */
 if (out.length > P.cap) {
  const lim = out.map(o => o.key).sort((a, b) => a - b)[P.cap - 1];
  out = out.filter(o => o.key <= lim);
 }
 return out.map(({ key, ...o }) => o);
}
