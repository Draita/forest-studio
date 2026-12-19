/*
 * townTrails.js - seeded boot-print paths in the snow of a town (plan R35: the street rut / trail idea of nkihrk/SnowTrail and Noniv/snowflow_demo, here as placed print decals,
 * not a depth target). Pure placement; sinks/townPrints.js draws them as one instanced mesh.
 * townTrails(town, seed, { wet, snow }) -> { n, p: [[x, z, yaw, side, len, wid, kind]..] }
 *  yaw = rotation.y of the print's length axis (+z) = travel direction, side = +-1 (left / right foot), kind 0 ground, 1 old street / plaza (ribbon), 2 modern sidewalk (kerb height lift).
 * Where they go: modern / mixed sidewalks (a walker line in the middle of the shovelled band), old lanes (the side strips, never the wheel grooves or the trodden-slush middle of a
 * wide street), plaza paths from the market centre toward the doors around it, and short door-to-street paths. Never inside a house, near the wall ring, a well / stall, a parked car or on water.
 * Density and look: townLife.json "trails".
 */
import { mul } from './util.js';
import { pip, centroid, segDist, bbox } from '../graph/lib/citygeo.js';
import LIFE from './townLife.json' with { type: 'json' };
import ERA from './streetEras.json' with { type: 'json' };

const T = LIFE.trails;

export function townTrails(town, seed = 1, { wet = () => false, snow = 0.6 } = {}) {
 const S = town?.streets;
 const out = { n: 0, p: [], bands: [] };
 if (!S?.verts?.length || !S.edges?.length || snow <= T.minSnow) return out;
 const rng = mul(seed * 887 + 41);
 const rr = (a, b) => a + (b - a) * rng();
 const era = town.era ?? 'old';
 const coreR = era === 'mixed' ? town.coreR ?? 0 : era === 'modern' ? 0 : 1e9;
 const oldAt = (x, z) => Math.hypot(x, z) < coreR;
 const boxes = (town.specs ?? []).map(s => ({ p: s.footprint, b: bbox(s.footprint) }));
 const house = (x, z, pad) => boxes.some(({ p, b }) => x > b[0] - pad && x < b[2] + pad && z > b[1] - pad && z < b[3] + pad && (pip(p, x, z) || p.some((q, k) => segDist([x, z], q, p[(k + 1) % p.length]) < pad)));
 const ring = town.wall?.enabled ? town.wall.pts ?? [] : [];
 const nearWall = (x, z, pad) => ring.some((q, k) => segDist([x, z], q, ring[(k + 1) % ring.length]) < pad);
 const specials = (town.specials ?? []).map(s => s.p);
 const nearSpecial = (x, z, pad) => specials.some(p => Math.hypot(p[0] - x, p[1] - z) < pad);
 const cars = town.life?.cars ?? [];
 const nearCar = (x, z, pad) => cars.some(c => Math.hypot(c.x - x, c.z - z) < pad);
 const deg = new Map();
 for (const e of S.edges) {
  deg.set(e.a, (deg.get(e.a) ?? 0) + 1);
  deg.set(e.b, (deg.get(e.b) ?? 0) + 1);
 }
 const junctions = [...deg].filter(([, n]) => n >= 3).map(([v]) => S.verts[v]);
 const nearJunction = (x, z, pad) => junctions.some(j => Math.hypot(j[0] - x, j[1] - z) < pad);
 /* old-town wheel grooves and the wet / ploughed carriageway: an old street wider than narrowBelow has grooves at 0.55..1.05 m from its axis, a modern one is asphalt */
 const O = T.old;
 const lanes = S.edges.map(e => ({ a: S.verts[e.a], b: S.verts[e.b], hw: e.w / 2 }));
 const onRoad = (x, z) => {
  const old = oldAt(x, z);
  for (const l of lanes) {
   const d = segDist([x, z], l.a, l.b);
   if (d > l.hw + 0.3) continue;
   if (old ? l.hw * 2 >= O.narrowBelow && d > O.wheelLo && d < O.wheelHi : d < l.hw + T.modern.kerb) return true;
  }
  return false;
 };
 const blocked = (x, z) => house(x, z, T.pad.house) || nearWall(x, z, T.pad.wall) || nearSpecial(x, z, T.pad.special) || nearCar(x, z, T.pad.car) || wet(x, z);
 const plaza = S.market?.plaza?.length > 2 ? S.market.plaza : null;
 const stride = () => T.stride * (1 + (rng() - 0.5) * 2 * T.strideJitter);
 /* lay prints along a straight run a -> b, one walker; `ok(x, z)` vetoes single prints (a run then has a gap, like a path crossing a groove) */
 const lay = (ax, az, bx, bz, kind, ok) => {
  const L = Math.hypot(bx - ax, bz - az);
  if (L < 1) return;
  const dx = (bx - ax) / L;
  const dz = (bz - az) / L;
  const yaw = Math.atan2(dx, dz);
  let sd = rng() < 0.5 ? 1 : -1;
  const first = out.p.length;
  for (let d = stride() * 0.5; d < L && out.p.length < T.cap; d += stride()) {
   sd = -sd;
   const j = (rng() - 0.5) * 0.06;
   const x = ax + dx * d - dz * sd * T.side + j;
   const z = az + dz * d + dx * sd * T.side + j;
   /* the veto and the rng stream stay in step whether or not the print lands */
   const w = T.width * (1 + (rng() - 0.5) * 2 * T.sizeJitter);
   const l = T.shoe * (1 + (rng() - 0.5) * 2 * T.sizeJitter);
   const a = yaw + sd * 0.07 + (rng() - 0.5) * 2 * T.yawJitter;
   if (blocked(x, z) || !ok(x, z)) continue;
   out.p.push([+x.toFixed(3), +z.toFixed(3), +a.toFixed(3), sd, +l.toFixed(3), +w.toFixed(3), kind]);
  }
  /* a faint trodden band under a run of prints, in `piece` m lengths so it follows the ground; from the first to the last print placed */
  const n = out.p.length - first;
  if (T.band.on && n >= T.band.minPrints) {
   const f = out.p[first];
   const e = out.p[out.p.length - 1];
   const bl = Math.hypot(e[0] - f[0], e[1] - f[1]);
   const m = Math.max(1, Math.round(bl / T.band.piece));
   for (let i = 0; i < m && out.bands.length < T.band.cap; i++) {
    const x = f[0] + ((e[0] - f[0]) * (i + 0.5)) / m;
    const z = f[1] + ((e[1] - f[1]) * (i + 0.5)) / m;
    if (!blocked(x, z)) out.bands.push([+x.toFixed(2), +z.toFixed(2), +yaw.toFixed(3), +(bl / m + 0.4).toFixed(2), kind]);
   }
  }
 };
 const yes = () => true;
 /* 1. street side strips: walker runs along each edge's sidewalk (modern) or side strip (old) */
 for (const e of S.edges) {
  const a = S.verts[e.a];
  const b = S.verts[e.b];
  const L = Math.hypot(b[0] - a[0], b[1] - a[1]);
  if (L < T.walk.endClear * 2 + 4) continue;
  const dx = (b[0] - a[0]) / L;
  const dz = (b[1] - a[1]) / L;
  const nx = -dz;
  const nz = dx;
  const mx = (a[0] + b[0]) / 2;
  const mz = (a[1] + b[1]) / 2;
  const isOld = oldAt(mx, mz);
  /* lateral centre of the walkable band, and its half width */
  let lo;
  let hi;
  if (isOld) {
   if (e.w < O.narrowBelow) (lo = -O.narrowOff), (hi = O.narrowOff);
   else if (e.w >= O.minWidth) (lo = O.inner), (hi = Math.max(O.inner, e.w / 2 - O.outer));
   else continue;
  } else {
   const sw = ERA.modern.sidewalk[e.cls === 'main' ? 'main' : 'lane'] ?? ERA.modern.sidewalk['*'] ?? 0;
   if (!sw) continue;
   lo = e.w / 2 + T.modern.kerb + T.modern.edge;
   hi = e.w / 2 + T.modern.kerb + sw - T.modern.edge;
  }
  const kind = isOld ? 1 : 2;
  for (const side of isOld && e.w < O.narrowBelow ? [1] : [1, -1]) {
   const runs = Math.round((L / 100) * T.walk.runsPer100 * (0.6 + 0.8 * rng()) + rng() - 0.5);
   for (let r = 0; r < runs; r++) {
    const len = rr(...T.walk.len);
    const d0 = rr(T.walk.endClear, Math.max(T.walk.endClear, L - T.walk.endClear - len));
    const d1 = Math.min(L - T.walk.endClear, d0 + len);
    const o = side * rr(lo, hi);
    const dir = rng() < 0.5;
    const pair = rng() < T.walk.pairOdds;
    const at = (d, off) => [a[0] + dx * d + nx * off, a[1] + dz * d + nz * off];
    const [sx, sz] = at(dir ? d0 : d1, o);
    const [ex, ez] = at(dir ? d1 : d0, o);
    const clear = (x, z) => !onRoad(x, z) && (isOld || !nearJunction(x, z, T.walk.junctionClear));
    lay(sx, sz, ex, ez, kind, clear);
    if (pair) {
     const po = o + side * (T.walk.pairGap * (rng() < 0.5 ? 1 : -1));
     if (Math.abs(po) >= Math.min(Math.abs(lo), Math.abs(hi)) - 0.05 && Math.abs(po) <= Math.max(Math.abs(lo), Math.abs(hi)) + 0.05) {
      const [px, pz] = at(dir ? d0 + 0.8 : d1 - 0.8, po);
      const [qx, qz] = at(dir ? d1 : d0, po);
      lay(px, pz, qx, qz, kind, clear);
     }
    }
   }
  }
 }
 /* 2. plaza: from a door around the market toward its centre, only inside the square (the ribbon's own cobbles) and clear of the stalls */
 const mc = S.market?.c ?? centroid(plaza ?? [S.verts[0]]);
 const doors = [];
 for (const s of town.specs ?? []) {
  const c = centroid(s.footprint);
  const w = (s.walls ?? []).find(q => q.street);
  if (!w) continue;
  const mx = (w.a[0] + w.b[0]) / 2;
  const mz = (w.a[1] + w.b[1]) / 2;
  const l = Math.hypot(mx - c[0], mz - c[1]) || 1;
  const nx = (mx - c[0]) / l;
  const nz = (mz - c[1]) / l;
  doors.push({ x: mx + nx * T.doors.out, z: mz + nz * T.doors.out, nx, nz });
 }
 if (plaza) {
  const near = doors.filter(d => Math.hypot(d.x - mc[0], d.z - mc[1]) < T.plaza.reach).sort((p, q) => Math.hypot(p.x - mc[0], p.z - mc[1]) - Math.hypot(q.x - mc[0], q.z - mc[1]));
  for (let k = 0; k < T.plaza.paths && near.length; k++) {
   const d = near.splice(Math.floor(rng() * Math.min(near.length, 8)), 1)[0];
   /* the path bows to one side by `wander` (a sine over its length, so the start and end stay put) */
   const dx = mc[0] - d.x;
   const dz = mc[1] - d.z;
   const L = Math.hypot(dx, dz);
   if (L < T.plaza.stopAt + 2) continue;
   const ux = dx / L;
   const uz = dz / L;
   const bow = (rng() - 0.5) * 2 * T.plaza.wander;
   const pt = t => [d.x + dx * t - uz * Math.sin(t * Math.PI) * bow, d.z + dz * t + ux * Math.sin(t * Math.PI) * bow];
   const m = 12;
   const tEnd = 1 - T.plaza.stopAt / L;
   for (let i = 0; i < m; i++) {
    const [x0, z0] = pt((tEnd * i) / m);
    const [x1, z1] = pt((tEnd * (i + 1)) / m);
    lay(x0, z0, x1, z1, 1, (x, z) => pip(plaza, x, z) && !onRoad(x, z));
   }
  }
 }
 /* 3. door paths: a random share of the houses leave a short track from the door out to the street's walkable band (old lanes) or sidewalk (modern) */
 const picks = doors.map(d => [rng(), d]).filter(([r]) => r < T.doors.odds).slice(0, T.doors.max);
 for (const [, d] of picks) {
  let best = null;
  for (const e of S.edges) {
   const a = S.verts[e.a];
   const b = S.verts[e.b];
   const dd = segDist([d.x, d.z], a, b);
   if (!best || dd < best.d) best = { d: dd, a, b, w: e.w, cls: e.cls };
  }
  if (!best) continue;
  const isOld = oldAt(d.x, d.z);
  /* where it stops: lateral distance from the street axis */
  let stop;
  if (isOld) {
   if (best.w < O.narrowBelow) stop = O.narrowOff;
   else if (best.w >= O.minWidth) stop = rr(O.inner, Math.max(O.inner, best.w / 2 - O.outer));
   else continue;
  } else {
   const sw = ERA.modern.sidewalk[best.cls === 'main' ? 'main' : 'lane'] ?? 0;
   if (!sw) continue;
   stop = best.w / 2 + T.modern.kerb + sw / 2;
  }
  if (best.d < stop + T.doors.minRun) continue;
  /* the closest point on the axis, then back off to `stop` metres from it */
  const abx = best.b[0] - best.a[0];
  const abz = best.b[1] - best.a[1];
  const t = Math.max(0, Math.min(1, ((d.x - best.a[0]) * abx + (d.z - best.a[1]) * abz) / (abx * abx + abz * abz || 1)));
  const cx = best.a[0] + abx * t;
  const cz = best.a[1] + abz * t;
  const l = Math.hypot(d.x - cx, d.z - cz) || 1;
  const ex = cx + ((d.x - cx) / l) * stop;
  const ez = cz + ((d.z - cz) / l) * stop;
  /* the door is the walker's start or end */
  const out = rng() < 0.5;
  lay(out ? d.x : ex, out ? d.z : ez, out ? ex : d.x, out ? ez : d.z, isOld ? 1 : 2, (x, z) => !onRoad(x, z));
 }
 out.n = out.p.length;
 return out;
}
