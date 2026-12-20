/*
 * styles/modernModules - modern facade modules as data, plus the pure placer that fills BuildingSpec.modules.
 * Module slot idea from R12 (Kobranov configurator, idea only); window parameter rules from R29 (Infinigen window.py, BSD-3, rules only).
 * No run(), so the node registry ignores this file. building.modernMods (nodes/building/modernMods.js) wraps placeModernModules().
 *
 * MODERN_MODULES (modernModules.json) per `type/var`, all sizes in metres:
 *   window/ribbon   continuous strip window across a wall; mullions every `mullEvery` metres (also the mesh default in gen/buildingMods.js modern_), frame + glass material keys from the style
 *   curtain/grid    full-height glazed grid for one floor of one wall: cols x 1 cells, spandrel strip at the bottom, mullions + transoms; curtain/lobby = ground floor, no spandrel, taller panes
 *   balcony/<var>   balcony slab with railing; var picks the railing
 *   canopy/flat     flat entrance canopy over the street door
 *   rooftop/<var>   rooftop clutter: [w, h, d] box sizes, `parts` hint to the mesh builder
 * A placed module is { type, var, wall, u, y, w, h, ...extra } like the doc's modules[]:
 *   wall   index into spec.walls (edge i of the floor outline), or -1 for roof units
 *   u      distance along the wall from its start vertex to the module centre
 *   y      bottom of the module, relative to spec.base
 *   d      depth out of the wall (balcony, canopy) or footprint depth (roof units); pos [x, z] + rot (radians) for roof units
 */
import { partyOpenAt, floorTops, topFootprint, wallsOf, inset, area, bounds, pointIn, obb, obbPoint } from '../../../lib/modernpoly.js';
import { solve, expandTiles } from '../../../lib/wfc.js';
import { mul } from '../../../../lib/util.js';
import WFC from './modernWfc.json' with { type: 'json' };
import MM from './modernModules.json' with { type: 'json' };
import LOOK from './modernLook.json' with { type: 'json' };

export const MODERN_MODULES = MM;
const RIB = MM['window/ribbon'];

/* modules this file owns: the modernMods node strips them before it re-places */
export const isModernModule = m => m.type === 'shopfront' || m.type === 'balcony' || m.type === 'curtain' || m.type === 'canopy' || m.type === 'rooftop' || m.type === 'pier' || m.type === 'vent' || m.type === 'blank' || m.type === 'window' && m.var === 'ribbon';

/*
 * placeModernModules(spec, style, rng, o) -> modules[] (new array, only the modules this file owns)
 *   o = { balcony: 0..1 multiplier, rooftop: 0..1 multiplier, ribbon: bool|null (null = style), canopy: bool }
 */
export function placeModernModules(spec, style, rng, o = {}) {
 const out = [];
 const floors = spec.floors || [];
 const ys = floorTops(spec);
 const f = style.facade || {};
 const mw = style.mods || {};
 const bay = style.bay || 3;
 const edge = style.edge || 0;

 for (let k = 0; k < floors.length; k++) {
  const walls = wallsOf(spec, k);
  const fl = floors[k];
  walls.forEach((w, wi) => {
   const partyOpen = partyOpenAt(style, w, k, ys[k]);
   if ((w.party && !partyOpen) || w.len < 3) return;
   /* ribbon: decided per wall so a facade reads as one design */
   if (mw.ribbon > 0 && k > 0 && (o.ribbon ?? true)) {
    const on = wallRand(spec, wi, 1) < (f.ribbonChance ?? 0.3);
    if (on) out.push({ type: 'window', var: 'ribbon', wall: wi, u: w.len / 2, y: ys[k] + (style.sill || RIB.sill), w: w.len - 2 * Math.max(edge, 0.4), h: f.ribbonH || RIB.h, mull: f.mullionEvery || RIB.mullEvery, floor: k, ...(partyOpen ? { open: 1 } : {}) });
   }
   /* louvred vent / grille on plain side and back walls of punched-window blocks (variety.vent): a few per wall, low on the ground floor and every few floors above */
   if (!(mw.curtain > 0) && !w.street && !w.party && w.len >= LOOK.variety.vent.minWall) {
    const V = LOOK.variety.vent;
    for (let j = 0; j < V.perFloor; j++) {
     if (wallRand(spec, wi * 31 + k * 7 + j, 11) < (k === 0 ? V.ground : V.upper)) out.push({ type: 'vent', var: 'louvre', wall: wi, u: w.len * (0.12 + 0.76 * wallRand(spec, wi * 31 + k * 7 + j, 12)), y: ys[k] + (k === 0 ? 0.5 : fl.h * 0.55), w: V.w, h: V.h, floor: k });
    }
   }
   /* stair-core strip on a plain side / back wall of a punched-window block: one narrow full-height glazed bay per floor, same position on every floor (modernLook.json variety.stair) */
   if (!(mw.curtain > 0) && k > 0 && !w.street && !w.party && w.len >= LOOK.variety.stair.minWall && wallRand(spec, wi, 7) < LOOK.variety.stair.chance) {
    out.push({ type: 'curtain', var: 'grid', wall: wi, u: w.len * (0.25 + 0.5 * wallRand(spec, wi, 8)), y: ys[k], w: LOOK.variety.stair.w, h: fl.h, cols: 1 });
   }
   if (mw.curtain > 0) {
    const lobby = k === 0 && f.lobbyGlass;
    out.push({ type: 'curtain', var: lobby ? 'lobby' : 'grid', wall: wi, u: w.len / 2, y: ys[k], w: w.len, h: fl.h, cols: Math.max(1, Math.round(w.len / bay)), ...(partyOpen ? { open: 1 } : {}) });
   }
  });
 }

 out.push(...facadeWfc(spec, style, rng, o, ys));

 /* entrance canopy (else the longest) of floor 0 */
 if (mw.canopy > 0 && (o.canopy ?? true)) {
  const walls = wallsOf(spec, 0).filter(w => !w.party && w.len >= 4);
  const w = walls.find(q => q.street) || walls.sort((a, b) => b.len - a.len)[0];
  if (w) {
   const c = MODERN_MODULES['canopy/flat'];
   out.push({ type: 'canopy', var: 'flat', wall: w.i, u: w.len * (0.35 + 0.3 * rng()), y: (spec.plinth || 0) + (f.canopy?.clear ?? c.clear), w: f.canopy?.w ?? c.w, h: c.h, d: f.canopy?.d ?? c.d });
  }
 }

 /* shop front on the street wall's ground floor (modernLook.json styles.<id>.shop): wall hole + lit glass bays + fascia board, the door under the canopy when there is one */
 const shop = LOOK.styles[style.id]?.shop;
 if (shop && o.shop !== false && wallRand(spec, 99, 5) < shop.chance) {
  const w = wallsOf(spec, 0).find(q => q.street && !q.party && q.len >= shop.minWall);
  if (w) {
   const h0 = floors[0].h;
   const gh = Math.min(shop.glassH, h0 - shop.bulkhead - shop.fascia - 0.25);
   const can = out.find(q => q.type === 'canopy' && q.wall === w.i);
   const span = w.len - 1.6;
   if (gh > 1.6 && span > 5) { const du = can ? can.u : w.len / 2 + (wallRand(spec, 98, 6) - 0.5) * span * 0.5; if (can) out.splice(out.indexOf(can), 1) /* a shop bay carries an awning or its own fascia, never a second canopy slab in front of the sign */; out.push({ type: 'shopfront', var: 'glass', wall: w.i, u: w.len / 2, y: ys[0], w: span, h: shop.bulkhead + gh + shop.fascia, bulk: shop.bulkhead, gh, fas: shop.fascia, du, floor: 0 }); }
  }
 }

 /* rooftop plant: WFC roof grid (modernWfc.json "roof") inside the parapet */
 if (mw.rooftop > 0 && style.rooftop) {
  const par = (style.roof && style.roof.parapet || 0) + (style.roof && style.roof.parapetT || 0) + 0.6;
  const inner = inset(topFootprint(spec), par);
  if (inner) out.push(...roofWfc(spec, style, inner, ys[ys.length - 1], o.rooftop ?? 1));
 }
 return out;
}

/* stable per-wall random in 0..1 (does not consume the node rng, so adding a floor never reshuffles the ribbon walls) */
function wallRand(spec, wi, salt) {
 let h = (Math.imul((spec.seed | 0) + 0x9e3779b9, 0x85ebca6b) ^ Math.imul(wi + 1, 0xc2b2ae35) ^ Math.imul(salt, 0x27d4eb2f)) >>> 0;
 h = Math.imul(h ^ h >>> 15, 0x2c1b3c6d) >>> 0;
 h = Math.imul(h ^ h >>> 12, 0x297a2d39) >>> 0;
 return ((h ^ h >>> 15) >>> 0) / 4294967296;
}

/*
 * dropCovered(base, mods, spec) -> base modules without what the modern modules replace: punched windows under a ribbon (same wall and floor), and the windows, door and signs on the ground floor
 * of a shop front wall. Both callers (building.modernMods node, specFromLot) use it so the glass never sits behind a second set of openings.
 */
export function dropCovered(base, mods, spec) {
 const rib = new Set(mods.filter(m => m.type === 'window' && m.var === 'ribbon').map(m => m.wall + ':' + m.floor));
 const shop = new Set(mods.filter(m => m.type === 'shopfront').map(m => m.wall));
 const top0 = (spec.plinth || 0) + (spec.floors?.[0]?.h || 0);
 const blank = mods.filter(m => m.type === 'blank');
 if (!rib.size && !shop.size && !blank.length) return base;
 return base.filter(m => {
  if (m.type === 'window' && m.var !== 'ribbon' && rib.has(m.wall + ':' + m.floor)) return false;
  if (blank.length && m.type === 'window' && blank.some(q => q.wall === m.wall && q.floor === m.floor && Math.abs(q.u - m.u) < q.w / 2)) return false;
  if (shop.has(m.wall) && (m.type === 'window' || m.type === 'door' || m.type === 'sign' || m.type === 'shutter') && m.y < top0 - 0.2) return false;
  return true;
 });
}

/* WFC solver health, read by the check scripts: n solves, how many ran out of tries and took the fallback fill */
export const wfcStats = { roof: { n: 0, fail: 0, tries: 0 }, facade: { n: 0, fail: 0, tries: 0 } };

/* the style's say over a tile: kind-less tiles scale with density, kinded tiles with the style's rooftop.kinds weight (0 when the style lacks the kind) */
function roofTiles(style, dens) {
 const R = WFC.roof;
 const kinds = style.rooftop.kinds;
 const vals = Object.values(kinds || {});
 const mean = vals.length ? vals.reduce((s, v) => s + v, 0) / vals.length : 1;
 const sc = dens / R.refDensity;
 return expandTiles(R.tiles.map(t => {
  if (t.fixed) return t;
  const kw = t.kind ? (kinds ? (kinds[t.kind] || 0) / mean : 1) : 1;
  return { ...t, w: t.w * kw * sc };
 }));
}

/*
 * roofWfc(spec, style, inner, y, mult) -> rooftop modules. Grid of `cell` m cells on the roof's oriented box (cells inside the parapet inset `inner`),
 * one 2x2 stair/lift penthouse placed first (its door side and the two cells in front of it stay empty, its cells are holes), the rest collapsed by WFC:
 * ducts must lead from port to port (hvac ports, corners, straights), solar tiles come in rows of at least two.
 */
function roofWfc(spec, style, inner, y, mult) {
 const R = WFC.roof;
 const c = R.cell;
 const box = obb(inner);
 const phi = Math.atan2(box.uz, box.ux);
 const nu = Math.floor(box.w / c);
 const nv = Math.floor(box.d / c);
 if (nu < 1 || nv < 1 || nu * nv > 900) return [];
 const u0 = box.minU + (box.w - nu * c) / 2;
 const v0 = box.minV + (box.d - nv * c) / 2;
 const at = (x, z) => obbPoint(box, u0 + (x + 0.5) * c, v0 + (z + 0.5) * c);
 const mask = new Uint8Array(nu * nv);
 for (let z = 0; z < nv; z++) {
  for (let x = 0; x < nu; x++) {
   const h = c / 2;
   const ok = [[0, 0], [h, h], [h, -h], [-h, h], [-h, -h]].every(([dx, dz]) => {
    const p = obbPoint(box, u0 + (x + 0.5) * c + dx, v0 + (z + 0.5) * c + dz);
    return pointIn(inner, p[0], p[1]);
   });
   mask[z * nu + x] = ok ? 1 : 0;
  }
 }
 const rng = mul(((spec.seed | 0) ^ 0x40f3a1) >>> 0);
 const out = [];
 /* penthouse: only one, only on a roof big enough, door side kept clear */
 const kinds = style.rooftop.kinds || {};
 const P = R.penthouse;
 const pv = P.kinds.filter(k => kinds[k] > 0);
 const clear = new Set();
 if (area(inner) >= P.minArea && pv.length) {
  const s = P.cells;
  const cand = [];
  for (let z = 0; z + s <= nv; z++) {
   for (let x = 0; x + s <= nu; x++) {
    let all = true;
    for (let j = 0; j < s && all; j++) for (let i = 0; i < s && all; i++) all = mask[(z + j) * nu + x + i] === 1;
    if (!all) continue;
    /* door sides: model +z = +V (q 0), -U (1), -V (2), +U (3); the s cells in front must be free roof */
    for (let q = 0; q < 4; q++) {
     const fr = [];
     for (let k = 0; k < s; k++) fr.push(q === 0 ? [x + k, z + s] : q === 2 ? [x + k, z - 1] : q === 1 ? [x - 1, z + k] : [x + s, z + k]);
     if (fr.every(([a, b]) => a >= 0 && b >= 0 && a < nu && b < nv && mask[b * nu + a] === 1)) cand.push({ x, z, q, fr });
    }
   }
  }
  if (cand.length) {
   const pk = cand[Math.floor(rng() * cand.length)];
   let tot = 0;
   for (const k of pv) tot += kinds[k];
   let r = rng() * tot;
   let v = pv[pv.length - 1];
   for (const k of pv) {
    r -= kinds[k];
    if (r <= 0) {
     v = k;
     break;
    }
   }
   for (let j = 0; j < s; j++) for (let i = 0; i < s; i++) mask[(pk.z + j) * nu + pk.x + i] = 0;
   for (const [a, b] of pk.fr) clear.add(b * nu + a);
   const m = MODERN_MODULES['rooftop/' + v];
   const p = obbPoint(box, u0 + (pk.x + s / 2) * c, v0 + (pk.z + s / 2) * c);
   out.push({ type: 'rooftop', var: v, wall: -1, u: 0, y, w: m.size[0], h: m.size[1], d: m.size[2], pos: p, rot: phi + pk.q * Math.PI / 2, pent: 1 });
  }
 }
 const tiles = roofTiles(style, (style.rooftop.density || R.refDensity) * mult);
 const byId = new Map(tiles.map(t => [t.id, t]));
 const empty = tiles.find(t => t.id === R.fallback);
 const allow = tiles.map(t => t.id);
 const live = allow.filter(id => byId.get(id).w > 0);
 let res = null;
 for (let a = 0; a < 3; a++) {
  res = solve({ w: nu, h: nv, tiles, rng, mask, edge: R.edge, joins: R.joins, tries: R.tries, fallback: empty.id, domain: (x, z) => (clear.has(z * nu + x) ? [empty.id] : live) });
  wfcStats.roof.n++;
  wfcStats.roof.tries += res.tries;
  if (!res.ok) wfcStats.roof.fail++;
  if (res.cells.filter(id => id && id !== empty.id && !byId.get(id).shape).length <= R.maxUnits) break;
 }
 for (let z = 0; z < nv; z++) {
  for (let x = 0; x < nu; x++) {
   const t = byId.get(res.cells[z * nu + x]);
   if (!t || t === empty) continue;
   const m = MODERN_MODULES['rooftop/' + t.var];
   if (!m) continue;
   const p = at(x, z);
   let w = Math.min(m.size[0], c - 0.4);
   let d = Math.min(m.size[2], c - 0.4);
   if (t.span) {
    w = c - 0.1;
    d = Math.min(m.size[2], c - 0.8);
   }
   if (t.fit) {
    w = t.fit[0];
    d = t.fit[1];
   }
   if (t.shape) w = c + 0.02;
   out.push({ type: 'rooftop', var: t.var, wall: -1, u: 0, y, w, h: m.size[1], d, pos: p, rot: phi + (t.rot || 0) * Math.PI / 2, ...(t.shape ? { shape: t.shape } : {}) });
  }
 }
 return out;
}

/*
 * facadeWfc(spec, style, rng, o, ys) -> balcony / pier / blank modules. One WFC grid per non-party wall (columns = the facade bays, rows = floors):
 * balconies stack in columns (balc-top / mid / bot sockets), piers run the full height of a column and repeat after 1-3 bays, blank bays drop the punched window,
 * the street wall keeps its door bay free of piers. See modernWfc.json "facade".
 */
function facadeWfc(spec, style, rng, o, ys) {
 const out = [];
 const floors = spec.floors || [];
 const nF = floors.length;
 const mw = style.mods || {};
 const bal = style.balcony || {};
 const F = WFC.facade;
 if (!nF || mw.curtain > 0) return out;
 const bay = style.bay || 3;
 const edge = style.edge || 0;
 const balOn = mw.balcony > 0 && bal.chance > 0;
 const from = bal.from ?? 1;
 const every = bal.every || 1;
 const W = floors.map((_, k) => wallsOf(spec, k));
 const scale = (bal.chance || 0) * (o.balcony ?? 1);
 const ribbonP = style.facade?.ribbonChance ?? 0.3;
 const defs = F.tiles.map(t => ({ ...t, rolls: t.rolls === 'all' ? F.rolls : t.rolls, w: t.balc ? t.w * scale : t.w }));
 const tiles = expandTiles(defs);
 const baseOf = id => byBase(tiles, id);
 const win = tiles.find(t => t.base === 'win');
 const shopWi = shopWall(spec, style, o);
 W[0].forEach((w0, wi) => {
  if (w0.party) return;
  const lens = W.map(ws => ws[wi] ? ws[wi].len : 0);
  const minLen = Math.min(...lens);
  const n = Math.floor((minLen - 2 * edge) / bay);
  if (n < 2 || minLen < 6) return;
  const street = w0.street;
  const ribbon = mw.ribbon > 0 && (o.ribbon ?? true) && wallRand(spec, wi, 1) < ribbonP;
  const wr = mul(((spec.seed | 0) ^ Math.imul(wi + 1, 0x9e3779b1) ^ 0xfac4de) >>> 0);
  const res = solve({
   w: n, h: nF, tiles, rng: wr, edge: null, joins: F.joins, tries: F.tries, fallback: win.id,
   domain: (x, k) => {
    const shopRow = k === 0 && wi === shopWi;
    return tiles.filter(t => {
     const b = t.base || t.id;
     if (shopRow) return b === 'shop';
     if (t.shop) return false;
     if (t.balc) return balOn && k >= from && (k - from) % every === 0 && lens[k] >= 6;
     if (t.pier) return !street && !ribbon;
     if (b === 'blank') return k >= F.blankFrom && !ribbon;
     return true;
    }).map(t => t.id);
   }
  });
  wfcStats.facade.n++;
  wfcStats.facade.tries += res.tries;
  if (!res.ok) wfcStats.facade.fail++;
  const cellW = k => (lens[k] - 2 * edge) / n;
  const rails = bal.railing || ['bar'];
  for (let x = 0; x < n; x++) {
   let run = null;
   for (let k = 0; k <= nF; k++) {
    const b = k < nF ? baseOf(res.cells[k * n + x]) : '';
    if (run && (b !== 'pier' || Math.abs(lens[k] - lens[run.k0]) > 0.3)) {
     out.push({ type: 'pier', var: 'fin', wall: wi, u: run.u, y: ys[run.k0], w: run.w, h: ys[k] - ys[run.k0], d: F.pierDepth, floor: run.k0 });
     run = null;
    }
    if (k >= nF) break;
    const cw = cellW(k);
    const u = edge + (x + 0.5) * cw;
    if (b === 'balc') {
     const v = rails[Math.floor(wr() * rails.length)];
     const s2 = MODERN_MODULES['balcony/' + v];
     out.push({ type: 'balcony', var: v, wall: wi, u, y: ys[k], w: Math.min(s2.w, cw - 0.4), h: s2.rail, d: bal.depth || s2.d });
    } else if (b === 'blank' || b === 'pier') {
     out.push({ type: 'blank', var: b, wall: wi, u, y: ys[k], w: cw, h: floors[k].h, floor: k });
     if (b === 'pier' && !run) run = { k0: k, u, w: cw * F.pierW };
    }
   }
  }
 });
 return out;
}

const byBase = (tiles, id) => {
 const t = tiles.find(q => q.id === id);
 return t ? t.base || t.id : '';
};

/* the wall that carries the shop front (same test as the shopfront block of placeModernModules), or -1 */
function shopWall(spec, style, o) {
 const shop = LOOK.styles[style.id]?.shop;
 if (!shop || o.shop === false || !(wallRand(spec, 99, 5) < shop.chance)) return -1;
 const w = wallsOf(spec, 0).find(q => q.street && !q.party && q.len >= shop.minWall);
 return w ? w.i : -1;
}
