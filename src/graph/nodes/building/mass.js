/*
 * building.mass - second stage: floors (count, storey heights, jetty), ground fitting and party walls.
 *   base   = lowest ground height under the footprint (vertices, edge midpoints, centroid of the optional `ground` Field; no Field = `groundH`); walls[i].gy = ground above base along edge i
 *   plinth = (highest - lowest ground) + plinth margin, so the stone foundation always reaches the ground on the uphill side and no corner floats
 * Jetty: floor k >= 1 grows by `jetty` m (edge i stays edge i, party edges stay put) and writes floors[k].footprint, max two jettied floors.
 * partyMask: bit i set = edge i is a party wall (blank, no openings, no roof overhang). Street wall = longest edge (shortest for gable-street styles).
 */
import { defineNode, num, int, enumOf } from '../../core/define.js';
import { T } from '../../core/types.js';
import { insetEdges, bbox, centroid } from '../../lib/poly.js';
import { normSpec, mul, styleOf, rr, clamp, fin } from './common.js';
import { STYLE_IDS } from './styles/index.js';
import LOOK from '../../../gen/buildingLook.json' with { type: 'json' };

const edgeLen = (r, i) => Math.hypot(r[(i + 1) % r.length][0] - r[i][0], r[(i + 1) % r.length][1] - r[i][1]);

/* every vertex, every edge midpoint, the centroid and the bbox corners */
export function groundSamples(ring) {
 const c = centroid(ring);
 const b = bbox(ring);
 const pts = [];
 for (let i = 0; i < ring.length; i++) {
  const p = ring[i];
  const q = ring[(i + 1) % ring.length];
  pts.push([p[0], p[1]], [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2]);
 }
 pts.push([c[0], c[1]]);
 for (const q of [[b.x0, b.z0], [b.x1, b.z1]]) pts.push(q);
 return pts;
}

/* mean ground height along edge i (ends + middle) relative to `lo`; 0 without a Field */
function wallGround(field, ring, i, groundH, lo) {
 if (!field || typeof field.sample !== 'function' || (field.nx === 1 && field.nz === 1)) return 0;
 const a = ring[i];
 const b = ring[(i + 1) % ring.length];
 let t = 0;
 for (const u of [0, 0.5, 1]) t += fin(field.sample(a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u), groundH);
 return Math.max(0, t / 3 - lo);
}

/* ground height range under the footprint; a default 1x1 Field means "no ground" */
export function groundRange(field, ring, groundH) {
 if (!field || typeof field.sample !== 'function' || (field.nx === 1 && field.nz === 1)) return [groundH, groundH];
 let lo = Infinity;
 let hi = -Infinity;
 for (const p of groundSamples(ring)) {
  const h = fin(field.sample(p[0], p[1]), groundH);
  lo = Math.min(lo, h);
  hi = Math.max(hi, h);
 }
 return lo > hi ? [groundH, groundH] : [lo, hi];
}

export function massStage(spec, o, ground) {
 const s = normSpec(spec);
 if (!s) return spec;
 const S = styleOf(o.style && o.style !== 'keep' ? o.style : s.style);
 s.style = S.id;
 const rng = mul((s.seed ^ 0x6d1) | 0);
 const n = o.floors > 0 ? Math.round(o.floors) : Math.round(rr(rng, S.floors));
 const sh = o.storeyH > 0 ? o.storeyH : S.storeyH;
 const jet = o.jetty >= 0 ? o.jetty : S.jetty || 0;
 const [lo, hi] = groundRange(ground, s.footprint, o.groundH);
 s.base = lo;
 s.plinth = Math.max(0.3, hi - lo + Math.max(0.15, S.plinth * 0.6));
 const np = s.footprint.length;
 s.walls = s.footprint.map((_, i) => ({ a: i, b: (i + 1) % np, party: !!((o.partyMask | 0) >> i & 1), street: false, bands: [], gy: Math.min(s.plinth, wallGround(ground, s.footprint, i, o.groundH, lo)) }));
 /* street wall: longest edge, or the shortest for gable-street styles; never a party wall */
 let si = -1;
 for (let i = 0; i < np; i++) {
  if (s.walls[i].party) continue;
  const l = edgeLen(s.footprint, i);
  if (si < 0 || (S.gableStreet ? l < edgeLen(s.footprint, si) : l > edgeLen(s.footprint, si))) si = i;
 }
 if (si >= 0) s.walls[si].street = true;
 s.floors = [];
 let prev = s.footprint;
 for (let k = 0; k < n; k++) {
  const h = (k === 0 ? S.groundH : sh) * (0.96 + 0.08 * rng());
  /* church tower (narrow church footprint, buildingLook.json church.tower): one tall storey of `height` m, exempt from the 12 m storey clamp up to maxFloorH */
  const TW = LOOK.church.tower;
  const bb = bbox(s.footprint);
  const tower = S.id === 'church' && Math.min(bb.x1 - bb.x0, bb.z1 - bb.z0) <= TW.maxSide;
  const f = { h: tower && k === 0 ? clamp(TW.height * (0.96 + 0.08 * rng()), 1.8, TW.maxFloorH) : clamp(h, 1.8, 12), inset: 0, jetty: 0 };
  if (k >= 1 && k <= 2 && jet > 0.01) {
   const grown = insetEdges(prev, s.walls.map(w => (w.party ? 0 : -jet)));
   if (grown) {
    f.jetty = jet;
    f.footprint = grown;
    prev = grown;
   }
  } else if (k >= 1 && prev !== s.footprint) {
   f.footprint = prev;
  }
  s.floors.push(f);
 }
 return s;
}

export default defineNode({
 id: 'building.mass',
 title: 'Building Mass',
 domain: 'building',
 version: 1,
 cost: 'fast',
 inputs: {
  spec: T.BuildingSpec,
  style: enumOf(['keep', ...STYLE_IDS], 'keep'),
  ground: T.Field,
  floors: int(0, { min: 0, max: 12 }),
  storeyH: num(0, { min: 0, max: 6, unit: 'm' }),
  jetty: num(-1, { min: -1, max: 1.2, unit: 'm' }),
  groundH: num(0, { min: -500, max: 2000, unit: 'm' }),
  partyMask: int(0, { min: 0, max: 255 })
 },
 outputs: { spec: T.BuildingSpec },
 run(i) {
  return { spec: massStage(i.spec, i, i.ground) };
 },
 examples: [
  {
   params: { floors: 3, jetty: 0.4 },
   inputs: { spec: { id: 'x', seed: 5, style: 'halfTimber', footprint: [[-5, -4], [5, -4], [5, 4], [-5, 4]], base: 0, plinth: 0.3, floors: [], roof: null, walls: [], modules: [] } },
   expect(o) {
    const s = o.spec;
    if (s.floors.length !== 3) return 'floors ' + s.floors.length;
    if (!s.floors[1].footprint) return 'jetty footprint missing';
    return s.floors[1].footprint[0][0] < -5 || 'jetty should grow the ring';
   }
  }
 ]
});
