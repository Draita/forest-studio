/*
 * city.blocks - building blocks: every built patch inset edge by edge (street edges by half the street width + kerb, wall edges by the
 * wall thickness, other edges by half an alley). Closing logic after magnificus/Procedural-Cities getSurroundingPolygons (MIT) but done
 * as per-edge convex half-plane insets, so each block edge keeps the kind of the patch edge it came from.
 * Output `blocks` = [{ id, cell, ward, p:[[x,z]] CCW, k:['street'|'wall'|'back' per edge], sw:[street width per edge] }]
 */
import { defineNode, num } from '../../core/define.js';
import { T } from '../../core/types.js';
import { ekey, insetTagged, tagged } from '../../lib/citygeo.js';

export default defineNode({
 id: 'city.blocks',
 title: 'Blocks',
 domain: 'city',
 version: 1,
 cost: 'fast',
 inputs: {
  wards: T.Any,
  streets: T.Any,
  wall: T.Any,
  alley: num(0.6, { min: 0.1, max: 3, unit: 'm' }),
  wallT: num(2.5, { min: 0.5, max: 6, unit: 'm' })
 },
 outputs: { blocks: T.Any },
 run(i) {
  const w = i.wards;
  const s = i.streets;
  if (!w || !w.cells || !s || !s.edges) return { blocks: [] };
  const sm = new Map();
  for (const e of s.edges) sm.set(ekey(e.a, e.b), e);
  const wall = new Set(i.wall && i.wall.enabled ? i.wall.edges : []);
  const out = [];
  for (const c of w.cells) {
   if (c.ward === 'farm' || c.ward === 'market') continue;
   const p = c.v.map(v => w.verts[v]);
   const d = [];
   const kind = [];
   const sw = [];
   for (let k = 0; k < c.v.length; k++) {
    const key = ekey(c.v[k], c.v[(k + 1) % c.v.length]);
    const e = sm.get(key);
    if (e) {
     d.push(e.w / 2 + 0.4);
     kind.push('street');
     sw.push(e.w);
    } else if (wall.has(key)) {
     d.push(i.wallT);
     kind.push('wall');
     sw.push(0);
    } else {
     d.push(i.alley);
     kind.push('back');
     sw.push(0);
    }
   }
   const r = insetTagged(tagged(p), d);
   if (!r) continue;
   out.push({ id: c.id, cell: c.id, ward: c.ward, p: r.p, k: r.t.map(t => kind[t]), sw: r.t.map(t => sw[t]) });
  }
  return { blocks: out };
 }
});
