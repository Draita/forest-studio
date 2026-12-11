/*
 * city.wards - ward type per patch. Idea after watabou's TownGeneratorOS (GPL-3, no code copied): the patch nearest the centre is the market
 * (empty plaza), one neighbour of it is the church, patches inside `inner` x radius are town (residential / craft by `craft` share),
 * the outer ring is farmland (a few get a farmstead).
 * Output `wards` = sites + per cell { ward: 'market'|'church'|'town'|'craft'|'farm', farmstead:bool, nb:[neighbour ids] }.
 */
import { defineNode, num } from '../../core/define.js';
import { T } from '../../core/types.js';

export function neighbours(sites) {
 const edge = new Map();
 sites.cells.forEach((c, ci) => {
  for (let k = 0; k < c.v.length; k++) {
   const a = c.v[k];
   const b = c.v[(k + 1) % c.v.length];
   edge.set(a * 1048576 + b, ci);
  }
 });
 return sites.cells.map(c => {
  const s = new Set();
  for (let k = 0; k < c.v.length; k++) {
   const a = c.v[k];
   const b = c.v[(k + 1) % c.v.length];
   const o = edge.get(b * 1048576 + a);
   if (o !== undefined) s.add(o);
  }
  return [...s];
 });
}

export default defineNode({
 id: 'city.wards',
 title: 'Wards',
 domain: 'city',
 version: 1,
 cost: 'fast',
 inputs: {
  sites: T.Any,
  inner: num(0.7, { min: 0.2, max: 1, step: 0.01 }),
  craft: num(0.3, { min: 0, max: 1, step: 0.01 }),
  farms: num(0.35, { min: 0, max: 1, step: 0.01 })
 },
 outputs: { wards: T.Any },
 run(i, ctx) {
  const s = i.sites;
  if (!s || !s.cells || !s.cells.length) return { wards: { cx: 0, cz: 0, R: 1, verts: [], cells: [] } };
  const rng = ctx.rng;
  const nb = neighbours(s);
  const cells = s.cells.map((c, k) => ({ ...c, ward: c.r < i.inner ? (rng() < i.craft ? 'craft' : 'town') : 'farm', farmstead: false, nb: nb[k] }));
  /* nearest to centre is cells[0] (townSites sorts by r) */
  cells[0].ward = 'market';
  const cand = cells[0].nb.filter(j => cells[j].ward !== 'farm').sort((a, b) => cells[b].area - cells[a].area);
  if (cand.length) cells[cand[Math.floor(rng() * Math.min(2, cand.length))]].ward = 'church';
  for (const c of cells) if (c.ward === 'farm') c.farmstead = rng() < i.farms;
  return { wards: { ...s, cells } };
 }
});
