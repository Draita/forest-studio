/*
 * city.roadBlocks - blocks of a road graph (phase 2a, modern towns): the bounded faces of the planar graph (half-edge walk, dead ends pruned),
 * each inset per edge by half the street width + kerb.
 * The lot splitter cuts convex polygons, so each face becomes the intersection of its inset edge half-planes (the whole face when it is convex,
 * its kernel otherwise; faces whose kernel is under 45% of the face are skipped). Output has the same shape as city.blocks.
 * radius > 0 (a town layer): blocks whose centre is farther than radius from the origin are dropped, the rest get rn = distance / radius.
 * coreR > 0 (mixed era): blocks inside coreR carry era 'core' (old-style lots), the rest era 'modern'; with coreR = 0 and radius > 0 all are 'modern'.
 */
import { defineNode, num } from '../../core/define.js';
import { T } from '../../core/types.js';
import { area, insetTagged, tagged, centroid } from '../../lib/citygeo.js';
import RC from '../../../lib/roadClasses.json' with { type: 'json' };

export default defineNode({
 id: 'city.roadBlocks',
 title: 'Road Blocks',
 domain: 'city',
 version: 1,
 cost: 'slow',
 inputs: {
  roads: T.Any,
  minArea: num(300, { min: 50, max: 5000, unit: 'm²' }),
  maxArea: num(30000, { min: 1000, max: 200000, unit: 'm²' }),
  radius: num(0, { min: 0, max: 800, unit: 'm' }),
  coreR: num(0, { min: 0, max: 800, unit: 'm' })
 },
 outputs: { blocks: T.Any },
 run(i) {
  const r = i.roads;
  if (!r || !r.edges || !r.edges.length) return { blocks: [] };
  const V = r.verts;
  let edges = r.edges.slice();
  /* prune dead ends */
  for (let g = 0; g < 1000; g++) {
   const deg = new Map();
   for (const e of edges) {
    deg.set(e.a, (deg.get(e.a) || 0) + 1);
    deg.set(e.b, (deg.get(e.b) || 0) + 1);
   }
   const keep = edges.filter(e => deg.get(e.a) > 1 && deg.get(e.b) > 1);
   if (keep.length === edges.length) break;
   edges = keep;
  }
  const nb = new Map();
  const ew = new Map();
  for (const e of edges) {
   if (!nb.has(e.a)) nb.set(e.a, []);
   if (!nb.has(e.b)) nb.set(e.b, []);
   nb.get(e.a).push(e.b);
   nb.get(e.b).push(e.a);
   ew.set(e.a * 1048576 + e.b, e.w);
   ew.set(e.b * 1048576 + e.a, e.w);
  }
  for (const [v, l] of nb) l.sort((p, q) => Math.atan2(V[p][1] - V[v][1], V[p][0] - V[v][0]) - Math.atan2(V[q][1] - V[v][1], V[q][0] - V[v][0]));
  const seen = new Set();
  const out = [];
  for (const e of edges) {
   for (const [s0, s1] of [[e.a, e.b], [e.b, e.a]]) {
    if (seen.has(s0 * 1048576 + s1)) continue;
    const face = [s0];
    let u = s0;
    let v = s1;
    let ok = true;
    for (let g = 0; g < 400; g++) {
     seen.add(u * 1048576 + v);
     face.push(v);
     const l = nb.get(v);
     const idx = l.indexOf(u);
     const w = l[(idx - 1 + l.length) % l.length];
     u = v;
     v = w;
     if (u === s0 && v === s1) break;
     if (g === 399) ok = false;
    }
    face.pop();
    if (!ok || face.length < 3) continue;
    const p = face.map(k => V[k]);
    const a = area(p);
    if (a < i.minArea || a > i.maxArea) continue;
    const sw = face.map((k, j) => ew.get(k * 1048576 + face[(j + 1) % face.length]) || RC.grown.lane);
    const rr = insetTagged(tagged(p), sw.map(x => x / 2 + 0.4));
    /* a concave face keeps only the kernel of its edge half-planes: skip it when that is much smaller than the face */
    if (!rr || area(rr.p) < 0.45 * a) continue;
    const b = { id: out.length, cell: out.length, ward: 'modern', p: rr.p, k: rr.t.map(() => 'street'), sw: rr.t.map(t => sw[t]) };
    if (i.radius > 0) {
     const c = centroid(rr.p);
     const d = Math.hypot(c[0], c[1]);
     if (d > i.radius) continue;
     b.rn = d / i.radius;
     b.era = d < i.coreR ? 'core' : 'modern';
    }
    out.push(b);
   }
  }
  return { blocks: out };
 }
});
