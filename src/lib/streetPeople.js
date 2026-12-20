/*
 * streetPeople.js - sparse static pedestrians (gen/pedestrian.js figures) on the pavements. Pure placement, deterministic (own hash streams per street, nothing drawn from the furniture rng).
 * placePeople(specs, junctions, { along, ray, walls, footprints, blockers, stops, scale }) -> [{ type, x, z, rot, scale, v, lift }], lift = height of the feet over the ground sample (kerb top on modern pavements, P.lift), type person-stand | person-walk | person-pair, rot = yaw of the figure's +z
 *  (a pair lies along local x: rot turns that axis along the street). Called by placeFurniture last, so the lamps, signals, shelters and parked cars are known.
 * Where: modern / mixed streets: the sidewalk strip between the kerb bank and the facade, both sides, a few standing at shop fronts (the facade segments `walls`), waiting at bus shelters
 *  and at crossing corners. Old lanes (no pavement): the trodden strip beside the facade. Never on a carriageway, in a junction patch, inside a footprint, or within the clearances of townLife.json people.
 * townPeople(town) -> the same for an old-town layer (runTown data: road graph edges + building footprints), in the propSet shape.
 */
import { mul } from './util.js';
import { polyLen, nearestOn, junctionPoly } from './streetPlan.js';
import { pip, segDist, bbox } from '../graph/lib/citygeo.js';
import LIFE from './townLife.json' with { type: 'json' };

const P = LIFE.people;
const IGN = new Set(P.ignore);
const GROUP = new Set(['person-pair', 'person-trio']);
const pickKind = r => {
 const KINDS = Object.entries(P.kind);
 let a = r * KINDS.reduce((s, e) => s + e[1], 0);
 for (const [k, w] of KINDS) if ((a -= w) <= 0) return 'person-' + k;
 return 'person-' + KINDS[KINDS.length - 1][0];
};
/* night thinning (townLife.json people.night): share of the day crowd out at sun elevation `elev` (deg): 1 by day, `dusk` at duskElev, `night` below nightElev, smoothstep between */
const sm = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
export function crowdFactor(elev) {
 const N = P.night;
 if (!N || !Number.isFinite(elev)) return 1;
 return elev >= N.duskElev ? N.dusk + (1 - N.dusk) * sm(N.duskElev, N.dayElev, elev) : N.night + (N.dusk - N.night) * sm(N.nightElev, N.duskElev, elev);
}
/* a person of band `tier` shows at crowd factor f when the band starts below f (bands are rank ranges, so shown sets nest: night within dusk within day) */
export const crowdShown = (tier, f) => (tier > 0 ? P.night.bands[tier - 1] : 0) < f - 1e-9 || f >= 1;
/* show / hide the crowd tiers of a built layer for sun elevation `elev` (meshes tagged userData.crowdTier by the sinks): uniform-free, no rebuild */
export function setCrowd(root, elev) {
 const f = crowdFactor(elev);
 root.traverse(o => { if (o.userData.crowdTier != null) o.visible = crowdShown(o.userData.crowdTier, f); });
}
/* footprint index: polygon + bbox, tested with a pad */
const prep = polys => (polys ?? []).filter(p => p?.length > 2).map(p => ({ p, b: bbox(p) }));
const inFoot = (F, x, z, pad) => F.some(({ p, b }) => x > b[0] - pad && x < b[2] + pad && z > b[1] - pad && z < b[3] + pad && (pip(p, x, z) || p.some((q, k) => segDist([x, z], q, p[(k + 1) % p.length]) < pad)));

export function placePeople(specs, junctions, { along, ray = () => Infinity, walls = [], footprints = [], blockers = [], stops = [], scale = 1, elev } = {}) {
 const out = [];
 const fav = new Set();
 const F = prep(footprints);
 const props = blockers.filter(o => !IGN.has(o.type));
 const nearProp = (x, z, r, shelter = true) => props.some(o => (shelter || o.type !== 'bus-shelter') && Math.hypot(o.x - x, o.z - z) < (o.type === 'bus-shelter' ? r + 1.6 : r));
 const nearJunction = (x, z, k) => junctions.some(j => Math.hypot(j.x - x, j.z - z) < j.R * k);
 /* on any modern carriageway's kerb bank / road: nearer than half width + kerb + clearance to a centreline */
 const onRoad = (x, z) => specs.some(q => (q.era === 'old' ? q.width / 2 - P.old.inner - 0.1 : q.width / 2 + P.kerb + P.kerbClear - 0.1) > nearestOn(q.pts, x, z).d);
 const nearWall = (x, z, pad) => walls.some(w => segDist([x, z], [w[0], w[1]], [w[2], w[3]]) < pad);
 const okAt = (x, z, pair, shelter = true) => {
  if (out.length >= P.cap * scale) return false;
  const sp = P.spacing * (pair ? 1.2 : 1);
  if (out.some(o => Math.hypot(o.x - x, o.z - z) < sp * (GROUP.has(o.type) ? 1.2 : 1))) return false;
  if (nearJunction(x, z, P.junctionK) || onRoad(x, z) || inFoot(F, x, z, P.footprintPad) || nearProp(x, z, P.propClear, shelter)) return false;
  return !nearWall(x, z, P.wallPad);
 };
 const emit = (type, x, z, rot, v, old = false, near = false) => { out.push({ type, x, z, rot, scale: 1, v, lift: old ? P.lift.old : P.lift.modern }); if (near) fav.add(out.length - 1); };
 const pairRot = (tx, tz) => Math.atan2(-tz, tx);
 specs.forEach((s, i) => {
  if (s.cls !== 'main' && s.cls !== 'lane') return;
  const old = s.era === 'old';
  if (old ? s.width < P.old.minWidth : !s.sidewalk) return;
  const L = polyLen(s.pts);
  const hw = s.width / 2;
  const hr = mul((s.seed ?? 0) * 1013 + i * 61 + 3);
  const dens = (old ? P.old.density : 1) * P.density * scale;
  if (dens <= 0) return;
  for (const side of [1, -1]) {
   const gap = 100 / dens;
   for (let d = P.startClear + gap * hr() * 0.6; d < L - P.endClear; d += hr() < P.cluster.odds ? P.cluster.step * (0.8 + 0.6 * hr()) : gap * (0.4 + 1.2 * hr())) {
    const p = along(s.pts, d);
    const nx = -p.tz * side;
    const nz = p.tx * side;
    const type = pickKind(hr());
    const f = hr();
    const v = hr();
    const dir = hr() < 0.5 ? 1 : -1;
    const j = hr();
    const shop = hr() < P.shopFront.odds;
    let lat;
    if (old) {
     const dw = ray(walls, p.x, p.z, nx, nz, hw + 2);
     lat = Number.isFinite(dw) ? Math.min(hw - P.old.outer, dw - P.old.wallGap) : hw - P.old.outer - (P.old.inner - P.old.outer) * f;
     if (shop && Number.isFinite(dw) && type === 'person-stand') lat = dw - P.shopFront.gap;
    } else {
     const a = hw + P.kerb + P.kerbClear;
     const b = hw + P.kerb + s.sidewalk - P.wallClear;
     lat = a + (b - a) * f;
     const dw = walls.length ? ray(walls, p.x, p.z, nx, nz, hw + P.kerb + s.sidewalk + 1) : Infinity;
     if (shop && Number.isFinite(dw) && type === 'person-stand') lat = Math.min(b, dw - P.shopFront.gap);
    }
    const x = p.x + nx * lat;
    const z = p.z + nz * lat;
    if (!okAt(x, z, GROUP.has(type))) continue;
    if (type === 'person-pair') emit(type, x, z, pairRot(p.tx, p.tz), v, old);
    else if (type === 'person-trio') emit(type, x, z, j * 6.2832, v, old);
    else if (type === 'person-walk') emit(type, x, z, Math.atan2(p.tx * dir, p.tz * dir) + (j - 0.5) * 0.2, v, old);
    else {
     /* standing: toward the shop front when at one, else facing the road or along the pavement */
     const toWall = shop && lat > hw + P.kerb + P.kerbClear;
     emit(type, x, z, toWall ? Math.atan2(nx, nz) + (j - 0.5) * 0.4 : f < 0.5 ? Math.atan2(-nx, -nz) + (j - 0.5) * 0.9 : Math.atan2(p.tx * dir, p.tz * dir) + (j - 0.5) * 0.5, v, old, toWall);
    }
   }
  }
 });
 /* bus shelters: a waiter or two beside each, facing the carriageway (stop.yaw) */
 const hs = mul(1777 + stops.length * 13);
 for (const b of stops) {
  if (hs() > P.busStop.odds * Math.min(1, scale)) continue;
  const n = 1 + (hs() < 0.4 && P.busStop.max > 1 ? 1 : 0);
  const tx = -Math.cos(b.yaw);
  const tz = Math.sin(b.yaw);
  for (let k = 0; k < n; k++) {
   /* under the roof, a little in front of the glass: P.busStop.along from the shelter centre along the street, 0.2 m toward the road */
   const off = (k ? -1 : 1) * (P.busStop.along * 0.5 + 0.35 * k);
   const x = b.x + tx * off + Math.sin(b.yaw) * 0.2;
   const z = b.z + tz * off + Math.cos(b.yaw) * 0.2;
   const v = hs();
   const yaw = b.yaw + (hs() - 0.5) * 0.7;
   /* the shelter itself is a prop: clear of everything else but it */
   if (okAt(x, z, false, false)) emit('person-stand', x, z, yaw, v, false, true);
  }
 }
 /* crossing corners: someone waiting to cross, facing the junction */
 const hc = mul(2999 + junctions.length * 7);
 for (const j of junctions) {
  if (j.arms.some(a => specs[a.spec].era === 'old')) continue;
  const ring = junctionPoly(j);
  for (const c of ring) {
   if (hc() > P.crossing.odds * Math.min(1, scale)) continue;
   const dx = c[0] - j.x;
   const dz = c[1] - j.z;
   const l = Math.hypot(dx, dz) || 1;
   const x = c[0] + (dx / l) * P.crossing.push;
   const z = c[1] + (dz / l) * P.crossing.push;
   const v = hc();
   const yaw = Math.atan2(-dx, -dz) + (hc() - 0.5) * 0.8;
   const t = hc() < 0.2 ? 'person-pair' : 'person-stand';
   if (!okAt(x, z, t === 'person-pair')) continue;
   emit(t, x, z, t === 'person-pair' ? pairRot(-dz / l, dx / l) : yaw, v, false, true);
  }
 }
 /* night crowd: every person gets a rank (0..1, an order by position hash, shelter / crossing / shop-front people ranked early) and the band `tier` it falls in;
    the people shown at crowd factor f are exactly those below f, so night is a subset of dusk is a subset of day and nothing reshuffles */
 const key = out.map((o, i) => { const h = Math.sin(o.x * 127.1 + o.z * 311.7) * 43758.5453; return h - Math.floor(h) - (fav.has(i) ? P.night?.prefer ?? 0 : 0); });
 const order = out.map((_, i) => i).sort((a, b) => key[a] - key[b] || a - b);
 order.forEach((i, r) => { out[i].rank = (r + 0.5) / out.length; out[i].tier = (P.night?.bands ?? [1]).findIndex(e => out[i].rank < e); });
 const f = crowdFactor(elev);
 return f >= 1 ? out : out.filter(o => o.rank < f);
}

/* old-town layer (runTown data { specs, streets, life }): the lane edges as polylines, the building footprints; returns props in the propSet shape */
export function townPeople(town, { scale = 1, elev } = {}) {
 const S = town?.streets;
 if (!S?.verts?.length || !(P.density > 0)) return [];
 const lines = S.edges.map((e, k) => ({ pts: [S.verts[e.a], S.verts[e.b]], width: e.w, cls: 'lane', era: 'old', sidewalk: 0, seed: k + 1 })).filter(l => l.width >= P.old.minWidth);
 const deg = new Map();
 for (const e of S.edges) {
  deg.set(e.a, (deg.get(e.a) ?? 0) + 1);
  deg.set(e.b, (deg.get(e.b) ?? 0) + 1);
 }
 const junctions = [...deg].filter(([, n]) => n >= 3).map(([v]) => ({ x: S.verts[v][0], z: S.verts[v][1], R: 4, arms: [] }));
 const along = (pts, d) => {
  const a = pts[0];
  const b = pts[1];
  const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
  const t = Math.min(1, d / l);
  return { x: a[0] + (b[0] - a[0]) * t, z: a[1] + (b[1] - a[1]) * t, tx: (b[0] - a[0]) / l, tz: (b[1] - a[1]) / l };
 };
 const taken = [...(town.life?.cars ?? []).map(c => ({ type: 'car-parked', x: c.x, z: c.z })), ...(town.life?.people ?? []).map(q => ({ type: 'folk', x: q.x, z: q.z }))];
 const gates = (S.gates ?? []).map(v => ({ type: 'gate', x: S.verts[v][0], z: S.verts[v][1] }));
 const ring = town.wall?.enabled ? town.wall.pts ?? [] : [];
 const wallSegs = ring.map((q, k) => [q[0], q[1], ring[(k + 1) % ring.length][0], ring[(k + 1) % ring.length][1]]);
 const out = placePeople(lines, junctions, { along, walls: wallSegs, footprints: (town.specs ?? []).map(s => s.footprint), blockers: [...taken.map(t => ({ ...t, type: t.type === 'folk' ? 'bollard' : t.type })), ...gates], scale, elev });
 /* parked cars are ignored by the generic rule (they stand on the carriageway); here they share the lane edge: keep 3 m off */
 return out.filter(o => !taken.some(t => Math.hypot(t.x - o.x, t.z - o.z) < (t.type === 'folk' ? 1.8 : 3)));
}
