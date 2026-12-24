/*
 * oldTownCars.js - sparse parked cars and a few passers-by for the old town. Pure placement; the sinks draw them.
 * oldTownCars(lines, opts) -> [{ x, z, rot, v }]: cars kerb-side along streets >= 5 m wide, never on the market square (pedestrian), never near a gate.
 *  rot = yaw of the car's +z (its length axis, streetProps car()), v = variant seed 0..1.
 * townLife(town, seed) -> { cars, people }: the same rules on a town layer's data (runTown), plus 8 figures at the market, doors and street corners:
 *  people = [{ x, z, rot, who, pose, tone }], rot = yaw of the figure's +z (where it faces). Only man / woman and five poses, so the figures reuse a few baked meshes.
 */
import { mul } from './util.js';
import { pip, centroid, segDist, bbox } from '../graph/lib/citygeo.js';
import LIFE from './townLife.json' with { type: 'json' };

/* car body, spacing and gate clearance; the passers-by and their tones (townLife.json) */
const CAR = LIFE.cars;
/* variant seed -> a car-modern combo from the old-town colour mix (hatch-heavy, townLife.json cars.mix) */
const pick = v => (CAR.mix[Math.floor(v * CAR.mix.length) % CAR.mix.length] + 0.5) / CAR.variants;

/* lines [{ pts: [[x, z]..], width }], gates [[x, z]..], blocked(x, z) true where no car may stand, rng 0..1 */
export function oldTownCars(lines, { gates = [], blocked = () => false, rng, step = CAR.step, cap = CAR.cap } = {}) {
 const out = [];
 const ok = (x, z, rot) => {
  if (out.length >= cap) return false;
  if (gates.some(g => Math.hypot(g[0] - x, g[1] - z) < CAR.gateR)) return false;
  if (out.some(c => Math.hypot(c.x - x, c.z - z) < CAR.spacing)) return false;
  /* centre and corners of the body (half width, half length), turned by rot */
  const s = Math.sin(rot);
  const c = Math.cos(rot);
  for (const [u, w] of [[0, 0], [CAR.halfWidth, CAR.halfLength], [-CAR.halfWidth, CAR.halfLength], [CAR.halfWidth, -CAR.halfLength], [-CAR.halfWidth, -CAR.halfLength]]) {
   if (blocked(x + u * c + w * s, z - u * s + w * c)) return false;
  }
  return true;
 };
 for (const l of lines) {
  if (l.width < CAR.minWidth) continue;
  /* outer side of the body CAR.kerb m from the carriageway edge */
  const off = l.width / 2 - CAR.kerb - CAR.halfWidth;
  for (let i = 1; i < l.pts.length; i++) {
   const [ax, az] = l.pts[i - 1];
   const [bx, bz] = l.pts[i];
   const L = Math.hypot(bx - ax, bz - az);
   if (L < CAR.minSegment) continue;
   const tx = (bx - ax) / L;
   const tz = (bz - az) / L;
   for (let d = CAR.endClear + step * 0.7 * rng(); d < L - CAR.endClear; d += step * (0.6 + 0.8 * rng())) {
    if (rng() < CAR.skip) continue;
    const side = rng() < 0.5 ? 1 : -1;
    const x = ax + tx * d - tz * side * off;
    const z = az + tz * d + tx * side * off;
    /* driving side: the car points along the street on the right, against it on the left */
    const rot = Math.atan2(tx, tz) + (side > 0 ? Math.PI : 0);
    if (ok(x, z, rot)) out.push({ x, z, rot, v: pick(rng()) });
   }
  }
 }
 return out;
}

const FOLK = LIFE.folk;
const TONES = LIFE.tones;

/* town = runTown's { specs, streets, wall, specials }; deterministic from seed */
/* cars = false: modern / mixed towns, whose parked cars come from streetPlace ('car-modern' in kerb lanes), never this old box car on the carriageway */
export function townLife(town, seed = 1, nPeople = 8, { cars: withCars = true } = {}) {
 const S = town?.streets;
 if (!S?.verts?.length) return { cars: [], people: [] };
 const rng = mul(seed * 613 + 29);
 const boxes = (town.specs ?? []).map(s => ({ p: s.footprint, b: bbox(s.footprint) }));
 const house = (x, z, pad) => boxes.some(({ p, b }) => x > b[0] - pad && x < b[2] + pad && z > b[1] - pad && z < b[3] + pad && (pip(p, x, z) || p.some((q, k) => segDist([x, z], q, p[(k + 1) % p.length]) < pad)));
 const ring = town.wall?.enabled ? town.wall.pts ?? [] : [];
 const nearWall = (x, z, pad) => ring.some((q, k) => segDist([x, z], q, ring[(k + 1) % ring.length]) < pad);
 const specials = (town.specials ?? []).map(s => s.p);
 const nearSpecial = (x, z, pad) => specials.some(p => Math.hypot(p[0] - x, p[1] - z) < pad);
 /* junctions: street vertices with three or more arms */
 const deg = new Map();
 for (const e of S.edges) {
  deg.set(e.a, (deg.get(e.a) ?? 0) + 1);
  deg.set(e.b, (deg.get(e.b) ?? 0) + 1);
 }
 const junctions = [...deg].filter(([, n]) => n >= 3).map(([v]) => S.verts[v]);
 const nearJunction = (x, z, pad) => junctions.some(j => Math.hypot(j[0] - x, j[1] - z) < pad);
 /* the market square is pedestrian: no car on it or within plazaPad of its edge, none at a street end on its edge, none at a facade door proxy */
 const plaza = S.market?.plaza ?? [];
 const onPlaza = (x, z) => plaza.length > 2 && (pip(plaza, x, z) || plaza.some((q, k) => segDist([x, z], q, plaza[(k + 1) % plaza.length]) < CAR.plazaPad));
 const wmax = Math.max(...S.edges.map(e => e.w));
 const mouths = plaza.length > 2 ? S.verts.filter(v => pip(plaza, v[0], v[1]) || plaza.some((q, k) => segDist(v, q, plaza[(k + 1) % plaza.length]) < 6)) : [];
 const nearMouth = (x, z) => mouths.some(m => Math.hypot(m[0] - x, m[1] - z) < CAR.mouthR + wmax / 2);
 const doorsAt = (town.specs ?? []).flatMap(s => (s.walls ?? []).filter(w => w.street).map(w => [(w.a[0] + w.b[0]) / 2, (w.a[1] + w.b[1]) / 2]));
 const nearDoor = (x, z) => doorsAt.some(d => Math.hypot(d[0] - x, d[1] - z) < CAR.doorClear);
 const cars = !withCars ? [] : oldTownCars(
  S.edges.map(e => ({ pts: [S.verts[e.a], S.verts[e.b]], width: e.w })),
  {
   gates: S.gates.map(v => S.verts[v]),
   blocked: (x, z) => onPlaza(x, z) || nearMouth(x, z) || nearDoor(x, z) || house(x, z, 0.05) || nearWall(x, z, 2) || nearSpecial(x, z, 3) || nearJunction(x, z, CAR.junctionR),
   rng
  }
 );
 /* candidate spots for people [x, z, yaw]: inside the market square, outside street doors near the market, at junction corners.
    People draw from their own stream (pr) so a change to car placement never re-rolls the figures */
 const pr = mul(seed * 613 + 4111);
 const mc = S.market?.c ?? S.verts[0];
 const market = [];
 for (let k = 0; k < 8 && plaza.length > 2; k++) {
  const q = plaza[Math.floor(pr() * plaza.length)];
  const t = 0.4 + 0.4 * pr();
  market.push([mc[0] + (q[0] - mc[0]) * t, mc[1] + (q[1] - mc[1]) * t, pr() * Math.PI * 2]);
 }
 const doors = [];
 const near = (town.specs ?? []).map(s => ({ s, c: centroid(s.footprint) })).sort((a, b) => Math.hypot(a.c[0] - mc[0], a.c[1] - mc[1]) - Math.hypot(b.c[0] - mc[0], b.c[1] - mc[1]));
 for (const { s, c } of near.slice(0, 16)) {
  const w = (s.walls ?? []).find(w => w.street);
  if (!w) continue;
  const mx = (w.a[0] + w.b[0]) / 2;
  const mz = (w.a[1] + w.b[1]) / 2;
  const l = Math.hypot(mx - c[0], mz - c[1]) || 1;
  const nx = (mx - c[0]) / l;
  const nz = (mz - c[1]) / l;
  /* 0.9 m out from the facade, half turned away from the door */
  doors.push([mx + nx * 0.9, mz + nz * 0.9, Math.atan2(nx, nz) + (pr() - 0.5) * 1.6]);
 }
 const corners = junctions
  .map(j => ({ j, d: Math.hypot(j[0] - mc[0], j[1] - mc[1]) }))
  .sort((a, b) => a.d - b.d)
  .slice(0, 10)
  .map(({ j }) => {
   const a = pr() * Math.PI * 2;
   return [j[0] + Math.cos(a) * 2.2, j[1] + Math.sin(a) * 2.2, pr() * Math.PI * 2];
  });
 const people = [];
 const take = (list, n) => {
  for (let k = 0; k < list.length && n > 0 && people.length < nPeople; k++) {
   const [x, z, rot] = list[(k * 7 + Math.floor(pr() * list.length)) % list.length];
   if (house(x, z, 0.4) || nearWall(x, z, 1.2) || nearSpecial(x, z, 1.8)) continue;
   if (cars.some(c => Math.hypot(c.x - x, c.z - z) < 3.2) || people.some(p => Math.hypot(p.x - x, p.z - z) < 1.6)) continue;
   const [who, pose] = FOLK[Math.floor(pr() * FOLK.length)];
   people.push({ x, z, rot, who, pose, tone: TONES[Math.floor(pr() * TONES.length)] });
   n--;
   /* a companion facing them (small talking groups, not lone figures) */
   if (pr() < LIFE.people.folk.groupOdds && people.length < nPeople) {
    const gx = x + Math.sin(rot) * LIFE.people.folk.gap;
    const gz = z + Math.cos(rot) * LIFE.people.folk.gap;
    const [w2, p2] = FOLK[Math.floor(pr() * FOLK.length)];
    const t2 = TONES[Math.floor(pr() * TONES.length)];
    if (!house(gx, gz, 0.4) && !nearWall(gx, gz, 1.2) && !nearSpecial(gx, gz, 1.8) && !cars.some(c => Math.hypot(c.x - gx, c.z - gz) < 3.2) && !people.some(p => Math.hypot(p.x - gx, p.z - gz) < 0.9)) {
     people.push({ x: gx, z: gz, rot: rot + Math.PI, who: w2, pose: p2 === 'walk' ? 'stand' : p2, tone: t2 });
     n--;
    }
   }
  }
 };
 take(market, 3);
 take(doors, 3);
 take(corners, nPeople);
 return { cars, people };
}
