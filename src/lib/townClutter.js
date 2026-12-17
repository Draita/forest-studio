/*
 * townClutter.js - human clutter for the old town (docs/city-realism-report.md round 5, tell 3). Pure placement; the town sink draws the props (gen/streetProps.js) merged per material key.
 * townClutter(town, specs, gy) -> [{ type, x, z, rot, v, y?, scale? }] in the propSet shape: rot = yaw of the prop's +z (its front, away from the wall), y = group-local height
 *  for wall-mounted props (absent = on the ground).
 *  - by street doors: Christmas wreaths on the door leaf; wheelie / recycling / metal bins, snow shovels and brooms beside it
 *  - shop fronts (spec.shop): a pine garland with lit bulbs over the shop windows, decorated firs in tubs either side of the shop door
 *  - bicycles leaning on street walls, grit bins and street-name plaques (STREET_NAMES, drawn by gen/propmats.js) at junctions, a big lit tree in the market square
 * specs: finished BuildingSpecs (modules, shop, base) of the town's houses; gy: the group's ground y. Caps keep the whole set under ~35k triangles.
 */
import { mul } from './util.js';
import { floorRing } from '../graph/nodes/building/common.js';
import { centroid, segDist } from '../graph/lib/citygeo.js';

export const STREET_NAMES = ['MARKTGASSE', 'KIRCHSTRASSE', 'BÄCKERGASSE', 'SCHMIEDGASSE', 'BRUNNENGASSE', 'HAFENSTRASSE', 'MÜHLWEG', 'TORGASSE', 'ROSENGASSE', 'SALZGASSE', 'LINDENSTRASSE', 'SCHULGASSE', 'FISCHERGASSE', 'GERBERGASSE', 'BURGSTRASSE', 'KRAMERGASSE'];
const CAP = { wreath: 40, side: 50, bicycle: 5, 'fir-tub': 16, garland: 20, 'grit-bin': 8, 'name-plaque': 24 };
/* door-side props and their odds */
const SIDE = [['wheelie-bin', 0.4], ['recycle-bin', 0.15], ['bin', 0.1], ['shovel', 0.2], ['broom', 0.15]];

export function townClutter(town, specs, gy = 0) {
 const S = town?.streets;
 if (!S?.verts?.length) return [];
 const out = [];
 const n = {};
 const cars = town.life?.cars ?? [];
 const add = (type, x, z, rot, v = 0, more = {}) => {
  if ((n[type] ?? 0) >= (CAP[type] ?? 99)) return false;
  if (more.y === undefined && (cars.some(c => Math.hypot(c.x - x, c.z - z) < 3) || out.some(o => o.y === undefined && Math.hypot(o.x - x, o.z - z) < 0.7))) return false;
  n[type] = (n[type] ?? 0) + 1;
  out.push({ type, x, z, rot, v, ...more });
  return true;
 };
 const ring = [];
 for (const spec of specs) {
  if (!spec?.footprint) continue;
  const r = mul((spec.seed | 0) * 131 + 7);
  const R = floorRing(spec, 0);
  const k = R.length;
  const y0 = spec.base - gy;
  /* wall i: start a, unit direction (dx, dz), outward normal (dz, -dx), length */
  const at = i => {
   const a = R[i];
   const b = R[(i + 1) % k];
   const len = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
   const dx = (b[0] - a[0]) / len;
   const dz = (b[1] - a[1]) / len;
   return { a, b, len, dx, dz, rot: Math.atan2(dz, -dx) };
  };
  const W = (e, u, o) => [e.a[0] + e.dx * u + e.dz * o, e.a[1] + e.dz * u - e.dx * o];
  const street = (spec.walls ?? []).map((w, i) => (w?.street ? i : -1)).filter(i => i >= 0 && i < k);
  for (const i of street) ring.push({ e: at(i), y0 });
  const doors = (spec.modules ?? []).filter(m => m.type === 'door' && m.floor === 0 && street.includes(m.wall));
  const sh = spec.shop && street.includes(spec.shop.wall) ? spec.shop : null;
  for (const m of doors) {
   const e = at(m.wall);
   const shop = sh && m.wall === sh.wall;
   if (r() < (shop ? 0.55 : 0.3)) {
    const [x, z] = W(e, m.u, 0.06);
    add('wreath', x, z, e.rot, r(), { y: y0 + m.y + Math.min(m.h, 2.1) * 0.72 });
   }
   if (shop && r() < 0.65) {
    for (const sd of [-1, 1]) {
     const u = m.u + sd * (m.w / 2 + 0.4);
     if (u < 0.4 || u > e.len - 0.4) continue;
     const [x, z] = W(e, u, 0.4);
     add('fir-tub', x, z, e.rot, r());
    }
    continue;
   }
   const f = r();
   let acc = 0;
   const t = SIDE.find(([, p]) => (acc += p * 0.55) > f)?.[0];
   if (!t) continue;
   const sd = r() < 0.5 ? -1 : 1;
   const u = m.u + sd * (m.w / 2 + 0.5);
   if (u < 0.45 || u > e.len - 0.45) continue;
   const lean = t === 'shovel' || t === 'broom';
   const [x, z] = W(e, u, lean ? 0.12 : 0.45);
   if ((n.side ?? 0) < CAP.side && add(t, x, z, e.rot + (lean ? 0 : (r() - 0.5) * 0.3), r())) n.side = (n.side ?? 0) + 1;
  }
  /* garland over the shop windows, just under the fascia */
  if (sh && r() < 0.7) {
   const e = at(sh.wall);
   const top = Math.max(0, ...(spec.modules ?? []).filter(m => m.wall === sh.wall && m.floor === 0).map(m => m.y + m.h));
   const L = Math.min(e.len - 0.8, 7);
   if (top > 0 && L > 1.5) {
    const [x, z] = W(e, e.len / 2, 0.14);
    add('garland', x, z, e.rot, r(), { y: y0 + top + 0.12, scale: L });
   }
  }
  /* a bicycle on a door-less stretch of street wall */
  if (street.length && r() < 0.08) {
   const i = street[Math.floor(r() * street.length)];
   const e = at(i);
   const u = 1 + r() * (e.len - 2);
   if (e.len > 3 && !doors.some(m => m.wall === i && Math.abs(m.u - u) < m.w / 2 + 1)) {
    const [x, z] = W(e, u, 0.3);
    add('bicycle', x, z, e.rot, r());
   }
  }
 }
 /* junctions nearest the market: grit bins on a corner, a name plaque on the nearest street-wall corner */
 const rj = mul(S.verts.length * 389 + 17);
 const deg = new Map();
 for (const e of S.edges) {
  deg.set(e.a, (deg.get(e.a) ?? 0) + 1);
  deg.set(e.b, (deg.get(e.b) ?? 0) + 1);
 }
 const mc = S.market?.c ?? S.verts[0];
 const J = [...deg]
  .filter(([, d]) => d >= 3)
  .map(([v]) => S.verts[v])
  .sort((a, b) => Math.hypot(a[0] - mc[0], a[1] - mc[1]) - Math.hypot(b[0] - mc[0], b[1] - mc[1]));
 for (const j of J) {
  let best = null;
  for (const { e, y0 } of ring) {
   for (const [p, u] of [[e.a, 0.35], [e.b, e.len - 0.35]]) {
    const d = Math.hypot(p[0] - j[0], p[1] - j[1]);
    if (d < 9 && (!best || d < best.d)) best = { d, e, u, y0 };
   }
  }
  if (!best) continue;
  const { e, u, y0 } = best;
  const px = e.a[0] + e.dx * u + e.dz * 0.03;
  const pz = e.a[1] + e.dz * u - e.dx * 0.03;
  /* the street the plaque faces: the edge nearest it */
  let ei = 0;
  let ed = Infinity;
  S.edges.forEach((s, q) => {
   const d = segDist([px, pz], S.verts[s.a], S.verts[s.b]);
   if (d < ed) [ei, ed] = [q, d];
  });
  add('name-plaque', px, pz, e.rot, ((ei * 7) % STREET_NAMES.length + 0.5) / STREET_NAMES.length, { y: y0 + 2.7 });
  if (rj() < 0.5) {
   const [x, z] = [e.a[0] + e.dx * (u < 1 ? 1.2 : e.len - 1.2) + e.dz * 0.55, e.a[1] + e.dz * (u < 1 ? 1.2 : e.len - 1.2) - e.dx * 0.55];
   add('grit-bin', x, z, e.rot, rj());
  }
 }
 /* the market tree: on the square, clear of the well and stalls */
 const plaza = S.market?.plaza;
 if (plaza?.length > 2) {
  const c = centroid(plaza);
  const sp = (town.specials ?? []).map(s => s.p);
  for (let k = 0; k <= plaza.length; k++) {
   const q = k ? plaza[k - 1] : c;
   const x = c[0] + (q[0] - c[0]) * 0.35;
   const z = c[1] + (q[1] - c[1]) * 0.35;
   if (sp.some(p => Math.hypot(p[0] - x, p[1] - z) < 5)) continue;
   add('xmas-tree', x, z, 0, 0);
   break;
  }
 }
 return out;
}
