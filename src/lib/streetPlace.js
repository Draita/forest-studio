/*
 * streetPlace.js - pure placement rules for street lights and furniture (used by the city.streetFurniture node). Pedestrians: lib/streetPeople.js (people / peopleScale / footprints options).
 * Output: [{ type, x, z, rot, scale, v }]; rot = yaw (rad) so the prop's +z faces `rot` direction (facing the street), v = variant seed 0..1.
 * y is left to the sink (rendered ground Ht). Rules: lamps along the
 * block edge on alternating sides, benches and bins sparse along the sidewalk, never on another carriageway. Old-town rules from doc city-generator.md 4b:
 * lamps every 25-35 m alternating on main streets, always at crossings, kept 0.6 m off walls and 2 m from doors; wall lanterns and hanging lamps in lanes < 5 m.
 */
import { mul } from './util.js';
import { polyLen, nearestOn, insideOther, junctionPoly } from './streetPlan.js';
import { placeStrings } from './streetLights.js';
import { oldTownCars } from './oldTownCars.js';
import { parkModern } from './modernParking.js';
import { placePeople } from './streetPeople.js';
import { segDist } from '../graph/lib/citygeo.js';
import KIT from './streetKit.json' with { type: 'json' };

/* lamp spacing, furniture steps and clutter odds per era (streetKit.json) */
const { clutter: CL, lamps: LAMP, every: EV, laneClutter: LANE, facadeClutter: FAC, signals: SIG, busShelter: BUS } = KIT;

const along = (pts, s) => {
 let a = 0;
 for (let i = 1; i < pts.length; i++) {
  const L = Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
  if (a + L >= s || i === pts.length - 1) {
   const t = L > 1e-9 ? Math.min(1, Math.max(0, (s - a) / L)) : 0;
   const tx = L > 1e-9 ? (pts[i][0] - pts[i - 1][0]) / L : 1;
   const tz = L > 1e-9 ? (pts[i][1] - pts[i - 1][1]) / L : 0;
   return { x: pts[i - 1][0] + (pts[i][0] - pts[i - 1][0]) * t, z: pts[i - 1][1] + (pts[i][1] - pts[i - 1][1]) * t, tx, tz };
  }
  a += L;
 }
 return { x: pts[0][0], z: pts[0][1], tx: 1, tz: 0 };
};
/* distance from (x, z) along unit direction (dx, dz) to the nearest wall segment [x1, z1, x2, z2], or Infinity */
const ray = (walls, x, z, dx, dz, max) => {
 let best = Infinity;
 for (const w of walls) {
  const ex = w[2] - w[0];
  const ez = w[3] - w[1];
  const den = dx * ez - dz * ex;
  if (Math.abs(den) < 1e-9) continue;
  const t = ((w[0] - x) * ez - (w[1] - z) * ex) / den;
  const u = ((w[0] - x) * dz - (w[1] - z) * dx) / den;
  if (t > 0 && t < best && t < max && u >= 0 && u <= 1) best = t;
 }
 return best;
};
/* bus shelters of the modern streets (placement and the gaps in the ploughed banks share it): on main streets, every BUS.step m from the first stop, on the left sidewalk, clear of the crossings */
export function busStops(specs, junctions) {
 const out = [];
 specs.forEach((s, i) => {
  const L = polyLen(s.pts);
  if (s.era === 'old' || s.cls !== 'main' || L <= BUS.minLen) return;
  const edge = s.width / 2 + 0.18 + (s.sidewalk ? s.sidewalk * 0.5 : 0.7);
  const d0 = L * BUS.first;
  for (let n = -Math.floor(d0 / BUS.step); d0 + n * BUS.step < L; n++) {
   const d = d0 + n * BUS.step;
   if (d < BUS.margin && n !== 0) continue;
   if (d < 0 || d > L) continue;
   const p = along(s.pts, d);
   const x = p.x - p.tz * (edge + BUS.offset);
   const z = p.z + p.tx * (edge + BUS.offset);
   if (insideOther(specs, i, x, z, 0.1) || junctions.some(j => Math.hypot(j.x - x, j.z - z) < j.R * BUS.junctionK)) continue;
   out.push({ spec: i, side: 1, x, z, yaw: Math.atan2(p.tz, -p.tx) });
  }
 });
 return out;
}
export function placeFurniture(specs, junctions, { lamps = true, furniture = true, lampSpacing = 30, density = 1, walls = [], anchors = [], footprints = [], people = true, peopleScale = 1, elev } = {}, rng) {
 const out = [];
 const add = (type, x, z, rot = 0, scale = 1) => out.push({ type, x, z, rot, scale, v: rng() });
 /* prop at distance off from the centreline on side (+1 = left normal (-tz, tx)); yaw faces the carriageway */
 const sideAt = (p, off, side) => {
  const nx = -p.tz * side;
  const nz = p.tx * side;
  return { x: p.x + nx * off, z: p.z + nz * off, yaw: Math.atan2(-nx, -nz) };
 };
 const nearJunction = (x, z, k = 1) => junctions.some(j => Math.hypot(j.x - x, j.z - z) < j.R * k);
 const free = (i, x, z) => !insideOther(specs, i, x, z, 0.1) && !nearJunction(x, z, 0.95);
 specs.forEach((s, i) => {
  const L = polyLen(s.pts);
  const hw = s.width / 2;
  const old = s.era === 'old';
  const edge = old ? hw + 0.55 : hw + 0.18 + (s.sidewalk ? s.sidewalk * 0.5 : 0.7);
  const lampSide = k => (k % 2 ? 1 : -1);
  const hr = mul((s.seed ?? 0) * 131 + i * 17 + 7);
  const addH = (type, x, z, rot = 0, scale = 1) => out.push({ type, x, z, rot, scale, v: hr() });
  if (lamps && (s.cls === 'main' || s.cls === 'lane') && L > 6) {
   const narrow = old && s.width < LAMP.narrowWidth;
   const sp = lampSpacing * (narrow ? LAMP.narrowSpacing : 1);
   let k = 0;
   for (let d = sp * (0.4 + 0.2 * rng()); d < L - 3; d += sp * (0.85 + 0.3 * rng()), k++) {
    const p = along(s.pts, d);
    const q = sideAt(p, edge, lampSide(k));
    if (!free(i, q.x, q.z)) continue;
    rng(); /* the old even-spaced lamp: its draw is kept so the furniture stream is unchanged */
   }
   /* irregular lamps from a separate hash stream: uneven gaps, side picked at random, wall lanterns where a facade is close, fewer free posts in old streets */
   const gap = sp * (old ? LAMP.gapOld : LAMP.gapModern);
   for (let d = gap * (0.3 + 0.5 * hr()), n = 0; d < L - 3; d += gap * (0.55 + 0.9 * hr()), n++) {
    if (narrow) break; /* narrow old lanes keep the wall lanterns and hanging lamps below */
    if (old && hr() < LAMP.oldSkip) continue;
    const p = along(s.pts, d);
    const side = hr() < (n % 2 ? 0.7 : 0.3) ? 1 : -1;
    const q = sideAt(p, edge + (hr() - 0.5) * 0.3, side);
    if (!free(i, q.x, q.z)) continue;
    const dw = old && walls.length ? ray(walls, p.x, p.z, -p.tz * side, p.tx * side, hw + 1.5) : Infinity;
    if (Number.isFinite(dw) && hr() < LAMP.wallLanternOdds) {
     const nx = -p.tz * side;
     const nz = p.tx * side;
     addH('wall-lantern', p.x + nx * (dw - 0.05), p.z + nz * (dw - 0.05), Math.atan2(-nx, -nz));
    } else addH(old ? 'lantern-post' : 'led-pole', q.x, q.z, q.yaw);
   }
  }
  if (lamps && old && s.cls === 'lane' && L > 8) {
   /* hanging lamps across the narrow lanes: wire anchored on the walls when known, else on the lane's own edges */
   const gap = LAMP.hangingGap;
   for (let d = gap * 0.5; d < L - 4; d += gap) {
    const p = along(s.pts, d);
    if (nearJunction(p.x, p.z, 1.1)) continue;
    let d1 = ray(walls, p.x, p.z, -p.tz, p.tx, hw + 2.5);
    let d2 = ray(walls, p.x, p.z, p.tz, -p.tx, hw + 2.5);
    if (!Number.isFinite(d1)) d1 = hw;
    if (!Number.isFinite(d2)) d2 = hw;
    add('hanging-lamp', p.x + (-p.tz * (d1 - d2)) / 2, p.z + (p.tx * (d1 - d2)) / 2, Math.atan2(-p.tx, -p.tz), d1 + d2);
   }
  }
  if (lamps && old && walls.length && s.width < LAMP.narrowWidth) {
   let last = -99;
   for (let d = 3; d < L - 3; d += LAMP.wallLanternStep) {
    const p = along(s.pts, d);
    for (const side of [1, -1]) {
     const dd = ray(walls, p.x, p.z, -p.tz * side, p.tx * side, hw + 1.5);
     if (!Number.isFinite(dd) || d - last < LAMP.wallLanternGap + rng() * LAMP.wallLanternGapJitter) continue;
     const nx = -p.tz * side;
     const nz = p.tx * side;
     const x = p.x + nx * (dd - 0.05);
     const z = p.z + nz * (dd - 0.05);
     if (nearJunction(x, z, 1.0)) continue;
     add('wall-lantern', x, z, Math.atan2(-nx, -nz));
     last = d;
    }
   }
  }
  if (!furniture) return;
  const dens = density;
  if (s.cls === 'plaza') {
   const mid = along(s.pts, L / 2);
   add(old ? 'fountain' : 'plaza-lamp', mid.x, mid.z, 0);
   for (let a = 0; a < 6; a++) {
    const th = (a / 6) * Math.PI * 2 + 0.3;
    add(old ? 'bollard' : 'bollard-modern', mid.x + Math.cos(th) * 4.2, mid.z + Math.sin(th) * 4.2, th);
   }
   for (const side of [1, -1]) {
    const q = sideAt(along(s.pts, L * 0.5), hw - 1.4, side);
    if (side > 0) add(old ? 'stall' : 'bench-modern', q.x, q.z, q.yaw);
   }
   const q1 = sideAt(along(s.pts, L * 0.3), hw - 1.2, -1);
   add(old ? CL.oldBench : 'bench-modern', q1.x, q1.z, q1.yaw);
   return;
  }
  if (s.cls === 'court' || s.cls === 'plaza') return;
  const bench = old ? CL.oldBench : 'bench-modern';
  const every = (step, jit, f) => {
   let k = 0;
   for (let d = step * (0.3 + 0.4 * rng()); d < L - 2; d += step * (1 + jit * (rng() - 0.5)), k++) f(along(s.pts, d), k);
  };
  if (s.cls === 'main') {
   every(EV.bench.step / dens, EV.bench.jitter, (p, k) => {
    const q = sideAt(p, edge + 0.1, lampSide(k + 1));
    if (free(i, q.x, q.z) && rng() < EV.bench.odds) add(bench, q.x, q.z, q.yaw);
   });
  }
  if (old) {
   /* barrels and crates by the doors (walls) or stacked at lane edges, a handcart now and then, a woodpile against a wall */
   every(EV.laneClutter.step / dens, EV.laneClutter.jitter, (p, k) => {
    const side = lampSide(k);
    const dw = walls.length ? ray(walls, p.x, p.z, -p.tz * side, p.tx * side, hw + 1.5) : Infinity;
    const off = Number.isFinite(dw) ? dw - 0.45 : hw - 0.3;
    const q = sideAt(p, off, side);
    if (!free(i, q.x, q.z)) return;
    const r = rng();
    add((LANE.find(([, below]) => r < below) ?? LANE[LANE.length - 1])[0], q.x, q.z, q.yaw + (rng() - 0.5) * 0.5);
   });
   /* human-scale clutter on the facades (hash stream): step with a boot scraper, a bicycle, a shovel, barrels, a crate */
   if (walls.length && s.cls !== 'plaza') {
    for (let d = FAC.start + hr() * FAC.startJitter; d < L - 3; d += FAC.step + hr() * FAC.stepJitter) {
     if (hr() < FAC.skip) continue;
     const p = along(s.pts, d);
     const side = hr() < 0.5 ? 1 : -1;
     const dw = ray(walls, p.x, p.z, -p.tz * side, p.tx * side, hw + 1.5);
     if (!Number.isFinite(dw)) continue;
     const nx = -p.tz * side;
     const nz = p.tx * side;
     const yaw = Math.atan2(-nx, -nz);
     const r = hr();
     const f = FAC.pick.find(c => r < c.below) ?? FAC.pick[FAC.pick.length - 1];
     const off = dw - f.off;
     const x = p.x + nx * off;
     const z = p.z + nz * off;
     if (!free(i, x, z)) continue;
     addH(f.type, x, z, yaw + (f.turn ? (hr() - 0.5) * 0.6 : 0));
    }
   }
   /* sparse parked cars on old streets >= 5 m (lib/oldTownCars.js), kept off gates, walls and the props above; hr is spent last, so nothing earlier moves */
   const carFree = (x, z) => free(i, x, z) && !walls.some(w => segDist([x, z], [w[0], w[1]], [w[2], w[3]]) < 0.3) && !out.some(o => Math.hypot(o.x - x, o.z - z) < 1.2);
   for (const c of oldTownCars([s], { gates: anchors.filter(a => a.type === 'gate').map(a => [a.x, a.z]), blocked: (x, z) => !carFree(x, z), rng: hr })) {
    hr(); /* the variant comes from the old-town colour mix; the draw is kept so the hash stream is unchanged */
    out.push({ type: 'car-modern', x: c.x, z: c.z, rot: c.rot, scale: 1, v: c.v });
   };
  } else {
   every(EV.bin.step / dens, EV.bin.jitter, (p, k) => {
    const q = sideAt(p, edge + 0.3, lampSide(k));
    if (free(i, q.x, q.z)) add('bin', q.x, q.z, q.yaw);
   });
   every(EV.hydrant.step / dens, EV.hydrant.jitter, (p, k) => {
    const q = sideAt(p, edge + 0.2, lampSide(k + 1));
    if (free(i, q.x, q.z)) add('hydrant', q.x, q.z, q.yaw);
   });
   every(EV.bikeRack.step / dens, EV.bikeRack.jitter, (p, k) => {
    const q = sideAt(p, edge - 0.3, lampSide(k));
    if (free(i, q.x, q.z) && rng() < EV.bikeRack.odds) add('bike-rack', q.x, q.z, q.yaw + Math.PI / 2);
   });
   every(EV.car.step / dens, EV.car.jitter, (p, k) => {
    if (rng() > EV.car.odds) return;
    const side = lampSide(k + (rng() < 0.5 ? 1 : 0));
    const q = sideAt(p, hw - 1.15, side);
    /* the two draws of the old single car (position / variant) are kept so the furniture stream after it is unchanged; the parked cars are placed by lib/modernParking.js below */
    if (free(i, q.x, q.z)) {
     rng();
     rng();
    }
   });
   every(EV.manhole.step / dens, EV.manhole.jitter, (p, k) => {
    const q = sideAt(p, 0.9 * lampSide(k), 1);
    if (free(i, q.x, q.z)) add('manhole', q.x, q.z, 0);
   });
   /* small clutter along the sidewalk (streetKit.json clutter.modern): own hash stream, so the props above stay put; clear of the props already placed */
   if (s.cls === 'main' || s.cls === 'lane') {
    const cr = mul((s.seed ?? 0) * 197 + i * 31 + 5);
    const CM = CL.modern;
    const put = (c, type, rot) =>
     {
      let k = 0;
      for (let d = c.step * (0.2 + 0.6 * cr()); d < L - 2; d += (c.step / dens) * (1 + c.jitter * (cr() - 0.5)), k++) {
       const p = along(s.pts, d);
       const roll = cr();
       const q = sideAt(p, edge + c.off, lampSide(k + type.length));
       if (roll >= c.odds || !free(i, q.x, q.z) || out.some(o => Math.hypot(o.x - q.x, o.z - q.z) < CM.clear)) continue;
       out.push({ type, x: q.x, z: q.z, rot: q.yaw + rot, scale: 1, v: cr() });
      }
     };
    put(CM.parkingMeter, 'parking-meter', 0);
    put(CM.newsBox, 'news-box', 0);
    put(CM.gritBin, 'grit-bin', 0);
    put(CM.bollard, 'bollard-modern', 0);
    put(CM.bikeStand, 'bike-stand', Math.PI / 2);
   }
  }
 });
 for (const b of busStops(specs, junctions)) add('bus-shelter', b.x, b.z, b.yaw);
 /* crossings: a lamp or signal at the corners, signs and bollards at the entrances */
 for (const j of junctions) {
  const ring = junctionPoly(j);
  const modernJ = j.arms.some(a => specs[a.spec].era !== 'old');
  /* signals: every arm modern (mixed streets: outside the old core) and at least SIG.minMainArms main-road arms */
  const signalJ = j.arms.every(a => specs[a.spec].era !== 'old') && j.arms.filter(a => specs[a.spec].cls === 'main').length >= SIG.minMainArms;
  const inRoad = (x, z) => specs.some(q => nearestOn(q.pts, x, z).d < q.width / 2 - 0.1);
  const onRoad = (x, z) => specs.some(q => nearestOn(q.pts, x, z).d < q.width / 2 + 0.1);
  const n = ring.length;
  ring.forEach((c, k) => {
   const dx = c[0] - j.x;
   const dz = c[1] - j.z;
   const l = Math.hypot(dx, dz) || 1;
   const push = modernJ ? SIG.push : 0.7;
   const x = c[0] + (dx / l) * push;
   const z = c[1] + (dz / l) * push;
   const yaw = Math.atan2(-dx, -dz);
   if (inRoad(x, z)) return;
   if (!modernJ) {
    if (lamps && k % 2 === 0) add('lantern-post', x, z, yaw);
    else if (furniture && rng() < 0.4) add('bollard', x, z, yaw);
   } else {
    /* corner k closes arm k+1 on its right (driver's) edge: that arm's signal stands here, facing the oncoming traffic */
    if (signalJ && lamps) {
     const arm = j.arms[(k + 1) % n];
     let sx = x;
     let sz = z;
     if (onRoad(sx, sz)) {
      sx += (dx / l) * SIG.retry;
      sz += (dz / l) * SIG.retry;
     }
     if (!onRoad(sx, sz) && !out.some(o => o.type === 'traffic-light' && Math.hypot(o.x - sx, o.z - sz) < SIG.minGap)) add('traffic-light', sx, sz, Math.atan2(Math.cos(arm.a), Math.sin(arm.a)));
    }
    if (k % 2 === 1) {
     const t = signalJ ? SIG.poleOffset : 0;
     const u = signalJ ? -SIG.signOffset : 0.8;
     if (lamps && !onRoad(x + (dz / l) * t, z - (dx / l) * t)) add('led-pole', x + (dz / l) * t, z - (dx / l) * t, yaw);
     if (furniture && !onRoad(x + (dz / l) * u, z - (dx / l) * u)) add('street-sign', x + (dz / l) * u, z - (dx / l) * u, yaw);
    }
   }
  });
  if (furniture && modernJ) add('manhole', j.x + 0.7, j.z - 0.5, 0);
  if (furniture && !modernJ && j.arms.length >= 3) add('signpost', ring[0][0] + (ring[0][0] - j.x) * 0.06, ring[0][1] + (ring[0][1] - j.z) * 0.06, 0.4);
 }
 /* anchors from a town graph: gates and the church door get bollards and lanterns, the market gets a fountain (unless a plaza street made one) */
 for (const a of anchors) {
  if (a.type === 'gate' || a.type === 'church') {
   if (lamps) add('lantern-post', a.x + 1.6, a.z, 0);
   if (furniture) {
    add('bollard', a.x - 1.2, a.z + 0.8, 0);
    add('bollard', a.x - 1.2, a.z - 0.8, 0);
   }
  } else if (a.type === 'market' && furniture && !out.some(o => o.type === 'fountain' && Math.hypot(o.x - a.x, o.z - a.z) < 12)) add('fountain', a.x, a.z, 0);
 }
 /* parked cars on the modern kerbs (lib/modernParking.js), placed last so they keep clear of the junction props, hydrants, signals and bus shelters above */
 if (furniture) out.push(...parkModern(specs, junctions, { along, blockers: out, stops: busStops(specs, junctions) }));
 /* sparse pedestrians on the pavements (lib/streetPeople.js): own hash streams, placed after everything else so nothing above moves; footprints = building outlines when the caller knows them */
 if (furniture && people && peopleScale > 0) out.push(...placePeople(specs, junctions, { along, ray, walls, footprints, blockers: out, stops: busStops(specs, junctions), scale: peopleScale, elev }));
 if (lamps) out.push(...placeStrings(specs.filter(s => s.era === 'old' && (s.cls === 'main' || s.cls === 'lane')).map(s => ({ pts: s.pts, w: s.width, cls: s.cls })), walls));
 return out;
}
