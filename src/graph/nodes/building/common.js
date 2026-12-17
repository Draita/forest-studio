/*
 * building/common - helpers shared by the building nodes (plain exports, no run(): the node registry ignores this file).
 * BuildingSpec shape: see docs/city-generator.md section 2 and src/graph/core/types.js. Nodes never mutate their input spec: `copySpec` first.
 * Fields written by the nodes: footprint, base, plinth, floors[{h,inset,jetty,footprint?,terrace?}], roof{type,pitch,overhang,ridgeDir,y0,faces,eaves,ridges},
 * walls[{a,b,party,street,bands}], modules[{type,wall,u,y,w,h,var,...}]; rooftop modules use wall -1 with pos [x,z], rot, y.
 */
import { mul } from '../../../lib/util.js';
import { ccw, rectRing, area } from '../../lib/poly.js';
import { styleOf } from './styles/index.js';

export { mul, styleOf };
export const lerp = (a, b, t) => a + (b - a) * t;
export const rr = (rng, r) => (Array.isArray(r) ? lerp(r[0], r[1], rng()) : r);
export const pickOf = (rng, a) => a[Math.min(a.length - 1, Math.floor(rng() * a.length))];
export const fin = (v, d = 0) => (Number.isFinite(v) ? v : d);
export const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

export const copySpec = s => ({
 ...s,
 footprint: (s.footprint || []).map(p => [p[0], p[1]]),
 floors: (s.floors || []).map(f => ({ ...f, footprint: f.footprint ? f.footprint.map(p => [p[0], p[1]]) : undefined })),
 walls: (s.walls || []).map(w => ({ ...w, bands: (w.bands || []).slice() })),
 modules: (s.modules || []).map(m => ({ ...m, pos: m.pos ? m.pos.slice() : undefined }))
});

/* a usable CCW footprint ring from any spec: no footprint at all gets a 8 x 6 m box, a degenerate one gives null (callers skip it) */
export const ringOf = s => {
 const f = s && s.footprint;
 if (!Array.isArray(f) || !f.length) return rectRing(8, 6);
 const ok = f.length >= 3 && f.every(p => Array.isArray(p) && Number.isFinite(p[0]) && Number.isFinite(p[1]));
 return ok && Math.abs(area(f)) > 0.5 ? ccw(f) : null;
};

/* same, as a normalised spec copy with sane floors/walls arrays (null for a degenerate footprint) */
export const normSpec = s => {
 const ring = ringOf(s);
 if (!ring) return null;
 const c = copySpec(s || {});
 c.footprint = ring;
 c.seed = fin(c.seed, 0) | 0;
 c.style = c.style || 'plasterTown';
 c.base = fin(c.base, 0);
 c.plinth = Math.max(0, fin(c.plinth, 0.3));
 c.floors = c.floors.map(f => ({ ...f, h: Math.max(0.5, fin(f.h, 3)), inset: fin(f.inset, 0), jetty: fin(f.jetty, 0) }));
 const n = c.footprint.length;
 if (c.walls.length !== n) c.walls = c.footprint.map((_, i) => ({ a: i, b: (i + 1) % n, party: false, street: i === 0, bands: [] }));
 return c;
};

/* outline of floor k (setbacks and jetties write floors[k].footprint; edge i stays edge i) */
export const floorRing = (s, k) => {
 const f = s.floors[k];
 return f && f.footprint && f.footprint.length === s.footprint.length ? f.footprint : s.footprint;
};
export const topRing = s => floorRing(s, Math.max(0, s.floors.length - 1));
/* y (relative to spec.base) of the bottom of every floor, and of the roof level as the last entry */
export const floorYs = s => {
 const ys = [];
 let y = s.plinth || 0;
 for (const f of s.floors) {
  ys.push(y);
  y += f.h;
 }
 ys.push(y);
 return ys;
};
