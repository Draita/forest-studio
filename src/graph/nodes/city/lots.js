/*
 * city.lots - building lots, church and market.
 * Lot split: the cut goes through the street frontage at a jittered burgage width instead of the midpoint, a parallel cut limits the lot depth,
 * and a piece with no street edge is a yard (not built).
 * Footprints: street edge set back 0..setback, shared (cut) edges 0 and flagged party=true (terraces), back / wall edges 0.4 m.
 * Church: nave + tower rectangles on the longest street edge of the church block. Market: well + stalls on the plaza.
 * Farmsteads: cottage + barn beside the track edge of a farm patch. Ward styles and the farmstead / church recipes are in lotPresets.json.
 * Output `lots` = [{ id, ward, style, p:[[x,z]] CCW, party:[bool], street:[bool], front:[ux,uz], base, plinth, farm? }]
 *        `specials` = [{ type:'well'|'stall', p:[x,z], rot }]   `plaza` = polygon
 */
import { defineNode, num } from '../../core/define.js';
import { T } from '../../core/types.js';
import { area, clipHalf, insetTagged, obb, pip, fs, ekey, centroid, dist, isField } from '../../lib/citygeo.js';
import LP from './lotPresets.json' with { type: 'json' };

/* ward -> house style, farmstead and church recipes: lotPresets.json */
const kindFor = ward => Object.hasOwn(LP.wardStyle, ward) ? LP.wardStyle[ward] : LP.wardStyleDefault;

/* modern / mixed towns: lotPresets.json "era" by block.era (set by city.roadBlocks); a weighted style pick, by distance band when the era has bands */
const pickStyle = (E, rn, rng) => {
 const w = E.styles || (E.bands.find(b => rn <= b.to) || E.bands[E.bands.length - 1]).styles;
 const ks = Object.keys(w);
 let r = rng() * ks.reduce((s, k) => s + w[k], 0);
 for (const k of ks) {
  r -= w[k];
  if (r <= 0) return k;
 }
 return ks[ks.length - 1];
};

export default defineNode({
 id: 'city.lots',
 title: 'Lots',
 domain: 'city',
 version: 1,
 cost: 'slow',
 inputs: {
  blocks: T.Any,
  streets: T.Any,
  wards: T.Any,
  height: T.Field,
  frontage: num(6.5, { min: 3.5, max: 16, unit: 'm' }),
  maxDepth: num(18, { min: 8, max: 40, unit: 'm' }),
  minArea: num(30, { min: 12, max: 120, unit: 'm²' }),
  maxSlope: num(0.45, { min: 0.05, max: 2 }),
  setback: num(0.5, { min: 0, max: 2, unit: 'm' })
 },
 outputs: { lots: T.Any, specials: T.Any, plaza: T.Any },
 run(i, ctx) {
  const rng = ctx.rng;
  const lots = [];
  const specials = [];
  const S = i.streets;
  const blocks = Array.isArray(i.blocks) ? i.blocks : [];
  const flatH = !isField(i.height);
  const probe = p => {
   let lo = Infinity;
   let hi = -Infinity;
   const c = centroid(p);
   for (const q of [...p, c, ...p.map((q, k) => [(q[0] + p[(k + 1) % p.length][0]) / 2, (q[1] + p[(k + 1) % p.length][1]) / 2])]) {
    const h = fs(i.height, q[0], q[1]);
    lo = Math.min(lo, h);
    hi = Math.max(hi, h);
   }
   return [lo, hi];
  };
  /* lot inputs of the block being split: the node inputs, or those overridden by its era */
  let K = i;
  const emit = (b, poly, id) => {
   const fixed = Array.isArray(K.setback) ? K.setback[0] + rng() * (K.setback[1] - K.setback[0]) : -1;
   const d = poly.t.map(t => t === 'street' ? (fixed >= 0 ? fixed : rng() * K.setback) : t === 'cut' ? LP.cutInset : 0.4);
   const tg = { p: poly.p, t: poly.p.map((_, k) => k) };
   const r = insetTagged(tg, d);
   if (!r || area(r.p) < K.minArea) return;
   const bb = obb(r.p);
   if (bb.d < 3.2) return;
   const kinds = r.t.map(t => poly.t[t]);
   const street = kinds.map(k => k === 'street');
   let ok = false;
   for (let k = 0; k < r.p.length; k++) if (street[k] && dist(r.p[k], r.p[(k + 1) % r.p.length]) >= 2.5) ok = true;
   if (!ok) return;
   const [lo, hi] = probe(r.p);
   if (!flatH && (hi - lo) / Math.max(bb.d, 3) > i.maxSlope) return;
   let fi = 0;
   let fl = 0;
   street.forEach((s, k) => {
    const l = dist(r.p[k], r.p[(k + 1) % r.p.length]);
    if (s && l > fl) {
     fl = l;
     fi = k;
    }
   });
   const a = r.p[fi];
   const e = r.p[(fi + 1) % r.p.length];
   lots.push({ id, ward: b.ward, style: b.era ? pickStyle(LP.era[b.era], b.rn, rng) : kindFor(b.ward), p: r.p, party: kinds.map(k => k === 'cut'), street, front: [(e[0] - a[0]) / fl, (e[1] - a[1]) / fl], base: lo, plinth: hi - lo + 0.3, wd: bb.d, len: bb.w });
  };
  const split = (b, poly, id, depth) => {
   let fi = -1;
   let fl = 0;
   const n = poly.p.length;
   for (let k = 0; k < n; k++) {
    if (poly.t[k] !== 'street') continue;
    const l = dist(poly.p[k], poly.p[(k + 1) % n]);
    if (l > fl) {
     fl = l;
     fi = k;
    }
   }
   if (fi < 0 || depth > 14) return;
   const a = poly.p[fi];
   const e = poly.p[(fi + 1) % n];
   const ux = (e[0] - a[0]) / fl;
   const uz = (e[1] - a[1]) / fl;
   const nx = -uz;
   const nz = ux;
   let dp = 0;
   for (const q of poly.p) dp = Math.max(dp, (q[0] - a[0]) * nx + (q[1] - a[1]) * nz);
   if (dp > K.maxDepth * 1.15) {
    const cut = K.maxDepth * (0.85 + rng() * 0.15);
    const c = nx * a[0] + nz * a[1] + cut;
    split(b, clipHalf(poly, -nx, -nz, -c, 'back'), id, depth + 1);
    return;
   }
   const F = K.frontage * (0.85 + rng() * 0.3);
   if (fl > F * 1.45) {
    const pieces = Math.max(2, Math.round(fl / F));
    const t = Math.floor(pieces / 2) / pieces + (rng() - 0.5) * 0.12 / pieces;
    const cx = a[0] + ux * fl * t;
    const cz = a[1] + uz * fl * t;
    const c = ux * cx + uz * cz;
    split(b, clipHalf(poly, -ux, -uz, -c, 'cut'), id + 'a', depth + 1);
    split(b, clipHalf(poly, ux, uz, c, 'cut'), id + 'b', depth + 1);
    return;
   }
   emit(b, poly, id);
  };
  for (const b of blocks) {
   K = b.era ? { ...i, ...LP.era[b.era].lot } : i;
   const poly = { p: b.p, t: b.k };
   if (b.ward === 'church' && church(b, lots, i)) continue;
   split(b, poly, b.cell + '', 0);
  }
  /* farmsteads */
  const W = i.wards;
  if (W && W.cells && S && S.edges) {
   const em = new Map();
   for (const e of S.edges) em.set(ekey(e.a, e.b), e);
   for (const c of W.cells) {
    if (c.ward !== 'farm' || !c.farmstead) continue;
    let best = null;
    let bl = 0;
    for (let k = 0; k < c.v.length; k++) {
     const a = c.v[k];
     const b2 = c.v[(k + 1) % c.v.length];
     const e = em.get(ekey(a, b2));
     const l = dist(W.verts[a], W.verts[b2]);
     if (e && l > bl) {
      bl = l;
      best = [a, b2, e];
     }
    }
    const FS = LP.farmstead;
    if (!best || bl < FS.minEdge) continue;
    const A = W.verts[best[0]];
    const B = W.verts[best[1]];
    const ux = (B[0] - A[0]) / bl;
    const uz = (B[1] - A[1]) / bl;
    const nx = -uz;
    const nz = ux;
    const cellP = c.v.map(v => W.verts[v]);
    const setb = best[2].w / 2 + FS.setback;
    const house = (s0, L, D, id, style) => {
     if (s0 + L > bl - FS.endMargin) return;
     const p0 = [A[0] + ux * s0 + nx * setb, A[1] + uz * s0 + nz * setb];
     const p = [p0, [p0[0] + ux * L, p0[1] + uz * L], [p0[0] + ux * L + nx * D, p0[1] + uz * L + nz * D], [p0[0] + nx * D, p0[1] + nz * D]];
     if (!p.every(q => pip(cellP, q[0], q[1]))) return;
     const [lo, hi] = probe(p);
     lots.push({ id, ward: 'farm', style, p, party: [false, false, false, false], street: [true, false, false, false], front: [ux, uz], base: lo, plinth: hi - lo + 0.3, wd: D, len: L, farm: true });
    };
    const s0 = bl * (FS.start[0] + rng() * FS.start[1]);
    for (const h of FS.buildings) if (h.chance === undefined || rng() < h.chance) house(s0 + h.at, h.L, h.D, c.id + h.id, h.style);
   }
  }
  /* market */
  const plaza = S && S.market ? S.market.plaza : [];
  if (plaza.length) {
   const pc = centroid(plaza);
   specials.push({ type: 'well', p: pc, rot: 0 });
   const rad = Math.sqrt(Math.abs(area(plaza)) / Math.PI);
   const ns = Math.min(8, Math.floor(Math.abs(area(plaza)) / 90));
   const a0 = rng() * 6.283;
   for (let k = 0; k < ns; k++) {
    const an = a0 + k / ns * 6.283;
    const p = [pc[0] + Math.cos(an) * rad * 0.55, pc[1] + Math.sin(an) * rad * 0.55];
    if (pip(plaza, p[0], p[1])) specials.push({ type: 'stall', p, rot: an + 1.5708 });
   }
  }
  return { lots, specials, plaza };
 }
});

/* church nave + tower on the longest street edge; false when the block is too small */
function church(b, lots, i) {
 const C = LP.church;
 const P = b.p;
 const n = P.length;
 let fi = -1;
 let fl = 0;
 for (let k = 0; k < n; k++) {
  if (b.k[k] !== 'street') continue;
  const l = dist(P[k], P[(k + 1) % n]);
  if (l > fl) {
   fl = l;
   fi = k;
  }
 }
 if (fi < 0 || fl < C.minFront) return false;
 const a = P[fi];
 const e = P[(fi + 1) % n];
 const ux = (e[0] - a[0]) / fl;
 const uz = (e[1] - a[1]) / fl;
 const nx = -uz;
 const nz = ux;
 const rect = (s0, L, D, o) => {
  const p0 = [a[0] + ux * s0 + nx * o, a[1] + uz * s0 + nz * o];
  return [p0, [p0[0] + ux * L, p0[1] + uz * L], [p0[0] + ux * L + nx * D, p0[1] + uz * L + nz * D], [p0[0] + nx * D, p0[1] + nz * D]];
 };
 const inside = p => p.every(q => pip(P, q[0], q[1]));
 const L = Math.min(fl - C.margin, C.maxLen);
 for (let D = C.depth[0]; D >= C.depth[1]; D -= 1) {
  const s0 = C.start + (fl - C.margin - L) / 2;
  const nave = rect(s0, L, D, C.offset);
  const tower = rect(s0 + L, C.tower[0], C.tower[1], C.offset);
  if (!inside(nave) || !inside(tower)) continue;
  const mk = (p, style, id) => {
   let lo = Infinity;
   let hi = -Infinity;
   for (const q of p) {
    const h = fs(i.height, q[0], q[1]);
    lo = Math.min(lo, h);
    hi = Math.max(hi, h);
   }
   lots.push({ id, ward: 'church', style, p, party: [false, false, false, false], street: [true, false, false, false], front: [ux, uz], base: lo, plinth: hi - lo + 0.3, wd: D, len: L });
  };
  mk(nave, C.nave.style, b.cell + C.nave.id);
  mk(tower, C.towerLot.style, b.cell + C.towerLot.id);
  return true;
 }
 return false;
}
