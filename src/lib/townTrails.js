/*
 * townTrails.js - seeded boot-print paths in the snow of a town (plan R35: the street rut / trail idea of nkihrk/SnowTrail and Noniv/snowflow_demo, here as placed print decals,
 * not a depth target). Pure placement; sinks/townPrints.js draws them as one instanced mesh.
 * townTrails(town, seed, { wet, snow }) -> { n, p: [[x, z, yaw, side, len, wid, kind]..] }
 *  yaw = rotation.y of the print's length axis (+z) = travel direction, side = +-1 (left / right foot), kind 0 ground, 1 old street / plaza (ribbon), 2 modern sidewalk (kerb height lift).
 * Where they go: modern / mixed sidewalks (a walker line in the middle of the shovelled band), old lanes (the side strips, never the wheel grooves or the trodden-slush middle of a
 * wide street), plaza paths from the market centre toward the doors around it, and short door-to-street paths. Never inside a house, near the wall ring, a well / stall, a parked car or on water.
 * Every print belongs to a walking line (p[7] = line id): alternating left / right prints one stride apart along a polyline, busy plaza paths shared by several walkers, lines with fewer than minRun prints dropped.
 * Density and look: townLife.json "trails".
 */
import { mul } from './util.js';
import { plazaFeatures } from './townSnow.js';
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
 let lineId = 0;
 /* one walker along a polyline (pts [[x, z]..]), `off` m to the side of it: alternating left / right prints one stride apart with a little jitter in spacing, position and angle.
    The veto and the rng stream stay in step whether or not a print lands; a line that keeps fewer than T.minRun prints is dropped (no stray single prints). band = lay the trodden band under it */
 const walk = (pts, off, kind, ok, band = true) => {
  const cum = [0];
  for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
  const L = cum[cum.length - 1];
  if (L < 1) return;
  let sd = rng() < 0.5 ? 1 : -1;
  const mine = [];
  let k = 0;
  for (let d = stride() * (0.3 + rng() * 0.7); d < L && out.p.length + mine.length < T.cap; d += stride()) {
   while (k + 2 < cum.length && cum[k + 1] < d) k++;
   const sl = cum[k + 1] - cum[k] || 1;
   const t = (d - cum[k]) / sl;
   const dx = (pts[k + 1][0] - pts[k][0]) / sl;
   const dz = (pts[k + 1][1] - pts[k][1]) / sl;
   const yaw = Math.atan2(dx, dz);
   sd = -sd;
   const lat = sd * T.side + off + (rng() - 0.5) * 2 * T.lateralJitter;
   const x = pts[k][0] + (pts[k + 1][0] - pts[k][0]) * t - dz * lat;
   const z = pts[k][1] + (pts[k + 1][1] - pts[k][1]) * t + dx * lat;
   const w = T.width * (1 + (rng() - 0.5) * 2 * T.sizeJitter);
   const l = T.shoe * (1 + (rng() - 0.5) * 2 * T.sizeJitter);
   const a = yaw + sd * 0.07 + (rng() - 0.5) * 2 * T.yawJitter;
   if (blocked(x, z) || !ok(x, z)) continue;
   mine.push([+x.toFixed(3), +z.toFixed(3), +a.toFixed(3), sd, +l.toFixed(3), +w.toFixed(3), kind, lineId + 1]);
  }
  if (mine.length < T.minRun) return;
  lineId++;
  out.p.push(...mine);
  /* a faint trodden band under a run of prints, in `piece` m lengths so it follows the ground; from the first to the last print placed */
  if (T.band.on && band && mine.length >= T.band.minPrints) {
   const f = mine[0];
   const e = mine[mine.length - 1];
   const bl = Math.hypot(e[0] - f[0], e[1] - f[1]);
   const m = Math.max(1, Math.round(bl / T.band.piece));
   const yaw = Math.atan2(e[0] - f[0], e[1] - f[1]);
   for (let i = 0; i < m && out.bands.length < T.band.cap; i++) {
    const x = f[0] + ((e[0] - f[0]) * (i + 0.5)) / m;
    const z = f[1] + ((e[1] - f[1]) * (i + 0.5)) / m;
    if (!blocked(x, z)) out.bands.push([+x.toFixed(2), +z.toFixed(2), +yaw.toFixed(3), +(bl / m + 0.4).toFixed(2), kind]);
   }
  }
 };
 const lay = (ax, az, bx, bz, kind, ok) => walk([[ax, az], [bx, bz]], 0, kind, ok);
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
 const churchDoors = [];
 for (const s of town.specs ?? []) {
  const c = centroid(s.footprint);
  const w = (s.walls ?? []).find(q => q.street);
  if (!w) continue;
  const mx = (w.a[0] + w.b[0]) / 2;
  const mz = (w.a[1] + w.b[1]) / 2;
  const l = Math.hypot(mx - c[0], mz - c[1]) || 1;
  const nx = (mx - c[0]) / l;
  const nz = (mz - c[1]) / l;
  if (/church/i.test(s.style ?? '')) churchDoors.push([mx + nx * T.doors.out, mz + nz * T.doors.out]);
  doors.push({ x: mx + nx * T.doors.out, z: mz + nz * T.doors.out, nx, nz });
 }
 if (plaza) {
  /* the desire paths of the square (townSnow.plazaFeatures: street mouth <-> church door / well / stalls): the busier the link (weight), the more walkers share it, spread across the path width, so a main path is a trampled band and a minor one single file */
  const F = plazaFeatures(plaza, { streets: S, specials: town.specials ?? [], churchDoors, doors: [] });
  const hubAt = (p, r) => F.hubs.find(h => Math.hypot(h.p[0] - p[0], h.p[1] - p[1]) < r);
  const inPlaza = (x, z) => pip(plaza, x, z) && !onRoad(x, z);
  const weighed = [];
  for (const path of F.paths) {
   const ends = [path[0], path[path.length - 1]].map(p => hubAt(p, T.plaza.hubR));
   const h = ends.find(Boolean);
   const wgt = h ? T.plaza.weight[h.kind] ?? 1 : T.plaza.weight.entry;
   weighed.push([path, wgt]);
   const n = Math.max(1, Math.round(wgt * T.plaza.walkersPerWeight));
   for (let i = 0; i < n; i++) {
    const off = (i - (n - 1) / 2) * T.plaza.laneGap + (rng() - 0.5) * 0.2;
    const rev = rng() < 0.5;
    walk(rev ? path.slice().reverse() : path, off, 1, inPlaza, i === 0);
   }
  }
  /* door to the nearest desire path: a short feeder line */
  const near = doors.filter(d => Math.hypot(d.x - mc[0], d.z - mc[1]) < T.plaza.reach && rng() < T.plaza.feederOdds);
  for (const d of near) {
   let best = null;
   for (const [path] of weighed) for (let k = 0; k + 1 < path.length; k++) {
    const a = path[k];
    const b = path[k + 1];
    const abx = b[0] - a[0];
    const abz = b[1] - a[1];
    const t = Math.max(0, Math.min(1, ((d.x - a[0]) * abx + (d.z - a[1]) * abz) / (abx * abx + abz * abz || 1)));
    const q = [a[0] + abx * t, a[1] + abz * t];
    const dd = Math.hypot(q[0] - d.x, q[1] - d.z);
    if (!best || dd < best.d) best = { d: dd, q };
   }
   if (best && best.d > 1.5 && best.d < T.plaza.feederMax) walk([[d.x, d.z], best.q], 0, 1, (x, z) => !onRoad(x, z));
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
