/*
 * city.wall - boundary of the built-up patches and the gates in it. Idea after TownGeneratorOS (GPL-3, no code copied).
 * Boundary edges are the cell edges whose reverse edge belongs to no town patch; chained into the longest loop.
 * Gates sit at ring vertices closest to evenly spaced bearings. `enabled` only decides whether a wall is drawn; gates are always road exits.
 * Output `wall` = { enabled, ring:[vertex index], pts:[[x,z]], gates:[{ v, p, n }] , edges: [key..] }  (n = outward unit normal, edges = ekey of ring edges)
 */
import { defineNode, int, bool } from '../../core/define.js';
import { T } from '../../core/types.js';
import { ekey } from '../../lib/citygeo.js';

export default defineNode({
 id: 'city.wall',
 title: 'Wall & Gates',
 domain: 'city',
 version: 1,
 cost: 'fast',
 inputs: {
  wards: T.Any,
  enabled: bool(true),
  gates: int(4, { min: 1, max: 8 })
 },
 outputs: { wall: T.Any },
 run(i, ctx) {
  const w = i.wards;
  const empty = { wall: { enabled: false, ring: [], pts: [], gates: [], edges: [] } };
  if (!w || !w.cells || !w.cells.length) return empty;
  const rng = ctx.rng;
  const built = w.cells.filter(c => c.ward !== 'farm');
  const dir = new Map();
  for (const c of built) {
   for (let k = 0; k < c.v.length; k++) dir.set(c.v[k] * 1048576 + c.v[(k + 1) % c.v.length], 1);
  }
  const next = new Map();
  for (const c of built) {
   for (let k = 0; k < c.v.length; k++) {
    const a = c.v[k];
    const b = c.v[(k + 1) % c.v.length];
    if (!dir.has(b * 1048576 + a)) {
     if (!next.has(a)) next.set(a, []);
     next.get(a).push(b);
    }
   }
  }
  /* chain loops, keep the longest */
  const used = new Set();
  let best = [];
  for (const s0 of next.keys()) {
   if (used.has(s0)) continue;
   const loop = [s0];
   used.add(s0);
   let cur = s0;
   for (let g = 0; g < 100000; g++) {
    const nx = (next.get(cur) || []).find(b => b === s0 || !used.has(b));
    if (nx === undefined || nx === s0) break;
    loop.push(nx);
    used.add(nx);
    cur = nx;
   }
   if (loop.length > best.length) best = loop;
  }
  if (best.length < 3) return empty;
  const pts = best.map(v => w.verts[v]);
  const edges = best.map((v, k) => ekey(v, best[(k + 1) % best.length]));
  const n = Math.min(Math.round(i.gates), best.length);
  const off = rng() * Math.PI * 2;
  const taken = new Set();
  const gates = [];
  for (let g = 0; g < n; g++) {
   const ang = off + g / n * Math.PI * 2;
   let bi = -1;
   let bd = 1e9;
   best.forEach((v, k) => {
    if (taken.has(k)) return;
    const q = w.verts[v];
    let d = Math.abs(Math.atan2(q[1] - w.cz, q[0] - w.cx) - ang) % (Math.PI * 2);
    d = Math.min(d, Math.PI * 2 - d);
    if (d < bd) {
     bd = d;
     bi = k;
    }
   });
   if (bi < 0) break;
   taken.add(bi);
   taken.add((bi + 1) % best.length);
   taken.add((bi + best.length - 1) % best.length);
   const q = w.verts[best[bi]];
   const l = Math.hypot(q[0] - w.cx, q[1] - w.cz) || 1;
   gates.push({ v: best[bi], p: [q[0], q[1]], n: [(q[0] - w.cx) / l, (q[1] - w.cz) / l] });
  }
  return { wall: { enabled: !!i.enabled, ring: best, pts, gates, edges } };
 }
});
