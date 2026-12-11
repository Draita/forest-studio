/*
 * styles/modernModules - modern facade modules as data, plus the pure placer that fills BuildingSpec.modules.
 * Module slot idea from R12 (Kobranov configurator, idea only); window parameter rules from R29 (Infinigen window.py, BSD-3, rules only).
 * No run(), so the node registry ignores this file. building.modernMods (nodes/building/modernMods.js) wraps placeModernModules().
 *
 * MODERN_MODULES is what src/gen/buildingMods.js reads to build one geometry per `type x var`. All sizes in metres.
 * A placed module is { type, var, wall, u, y, w, h, ...extra } like the doc's modules[]:
 *   wall   index into spec.walls (edge i of the floor outline), or -1 for roof units
 *   u      distance along the wall from its start vertex to the module centre
 *   y      bottom of the module, relative to spec.base
 *   d      depth out of the wall (balcony, canopy) or footprint depth (roof units); pos [x, z] + rot (radians) for roof units
 */
import { floorTops, topFootprint, wallsOf, inset, area, bounds, pointIn } from '../../../lib/modernpoly.js';

export const MODERN_MODULES = {
 /* continuous strip window across a wall; mullions every `mull` metres, frame + glass material keys come from the style */
 'window/ribbon': { type: 'window', var: 'ribbon', h: 1.5, sill: 0.9, frame: 0.06, mullion: 0.05, parts: ['frame', 'glass', 'sill'], mat: { glass: 'wglass', frame: 'metal' } },
 /* full-height glazed grid for one floor of one wall: cols x 1 cells, spandrel strip at the bottom, mullions + transoms */
 'curtain/grid': { type: 'curtain', var: 'grid', spandrelH: 0.9, mullionW: 0.07, transomW: 0.06, depth: 0.12, parts: ['mullion', 'transom', 'glass', 'spandrel'], mat: { glass: 'wglass', mullion: 'metal', spandrel: 'metal' } },
 /* ground floor lobby: no spandrel, taller panes */
 'curtain/lobby': { type: 'curtain', var: 'lobby', spandrelH: 0, mullionW: 0.09, transomW: 0.08, depth: 0.14, parts: ['mullion', 'transom', 'glass'], mat: { glass: 'wglass', mullion: 'metal' } },
 /* balcony slab with railing; var picks the railing */
 'balcony/bar': { type: 'balcony', var: 'bar', w: 2.6, d: 1.4, slab: 0.18, rail: 1.05, parts: ['slab', 'post', 'rail'], mat: { slab: 'concrete', rail: 'metal' } },
 'balcony/solid': { type: 'balcony', var: 'solid', w: 2.6, d: 1.4, slab: 0.18, rail: 1.0, parts: ['slab', 'parapet'], mat: { slab: 'concrete', rail: 'concrete' } },
 'balcony/glass': { type: 'balcony', var: 'glass', w: 2.8, d: 1.5, slab: 0.16, rail: 1.1, parts: ['slab', 'pane', 'cap'], mat: { slab: 'concrete', rail: 'wglass' } },
 /* flat entrance canopy over the street door */
 'canopy/flat': { type: 'canopy', var: 'flat', w: 3.4, d: 1.6, h: 0.22, clear: 2.7, parts: ['slab', 'rod'], mat: { slab: 'metal', rod: 'metal' } },
 /* rooftop clutter: [w, h, d] box sizes, `parts` hint to the mesh builder */
 'rooftop/hvac': { type: 'rooftop', var: 'hvac', size: [2.2, 1.3, 1.5], parts: ['box', 'grille', 'fan'], mat: { box: 'metal' } },
 'rooftop/stair': { type: 'rooftop', var: 'stair', size: [3.2, 2.7, 3.0], parts: ['box', 'door'], mat: { box: 'concrete' } },
 'rooftop/lift': { type: 'rooftop', var: 'lift', size: [4.5, 3.6, 4.0], parts: ['box', 'louvre'], mat: { box: 'metal' } },
 'rooftop/tank': { type: 'rooftop', var: 'tank', size: [2.4, 2.8, 2.4], parts: ['cylinder', 'legs'], mat: { box: 'metal' } },
 'rooftop/solar': { type: 'rooftop', var: 'solar', size: [4.0, 0.9, 2.0], parts: ['panel', 'frame'], mat: { box: 'wglass' } },
 'rooftop/antenna': { type: 'rooftop', var: 'antenna', size: [0.4, 9.0, 0.4], parts: ['mast', 'dish'], mat: { box: 'metal' } }
};

/* modules this file owns: the modernMods node strips them before it re-places */
export const isModernModule = m => m.type === 'balcony' || m.type === 'curtain' || m.type === 'canopy' || m.type === 'rooftop' || m.type === 'window' && m.var === 'ribbon';

const pickWeighted = (w, rng) => {
 const ks = Object.keys(w);
 let tot = 0;
 for (const k of ks) tot += w[k];
 if (!(tot > 0)) return null;
 let r = rng() * tot;
 for (const k of ks) {
  r -= w[k];
  if (r <= 0) return k;
 }
 return ks[ks.length - 1];
};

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
   if (w.party || w.len < 3) return;
   /* ribbon: decided per wall so a facade reads as one design */
   if (mw.ribbon > 0 && k > 0 && (o.ribbon ?? true)) {
    const on = wallRand(spec, wi, 1) < (f.ribbonChance ?? 0.3);
    if (on) out.push({ type: 'window', var: 'ribbon', wall: wi, u: w.len / 2, y: ys[k] + (style.sill || 0.9), w: w.len - 2 * Math.max(edge, 0.4), h: f.ribbonH || 1.5, mull: f.mullionEvery || 2.4 });
   }
   if (mw.curtain > 0) {
    const lobby = k === 0 && f.lobbyGlass;
    out.push({ type: 'curtain', var: lobby ? 'lobby' : 'grid', wall: wi, u: w.len / 2, y: ys[k], w: w.len, h: fl.h, cols: Math.max(1, Math.round(w.len / bay)) });
   }
   const bal = style.balcony || {};
   if (mw.balcony > 0 && bal.chance > 0 && k >= (bal.from ?? 1) && (k - (bal.from ?? 1)) % (bal.every || 1) === 0 && w.len >= 6) {
    const slots = Math.floor((w.len - 2 * edge) / (bay * 2));
    const rails = bal.railing || ['bar'];
    for (let s = 0; s < slots; s++) {
     if (rng() >= bal.chance * (o.balcony ?? 1)) continue;
     const v = rails[Math.floor(rng() * rails.length)];
     const spec2 = MODERN_MODULES['balcony/' + v];
     out.push({ type: 'balcony', var: v, wall: wi, u: edge + bay * (2 * s + 1), y: ys[k], w: spec2.w, h: spec2.rail, d: bal.depth || spec2.d });
    }
   }
  });
 }

 /* entrance canopy on the first street wall (else the longest) of floor 0 */
 if (mw.canopy > 0 && (o.canopy ?? true)) {
  const walls = wallsOf(spec, 0).filter(w => !w.party && w.len >= 4);
  const w = walls.find(q => q.street) || walls.sort((a, b) => b.len - a.len)[0];
  if (w) {
   const c = MODERN_MODULES['canopy/flat'];
   out.push({ type: 'canopy', var: 'flat', wall: w.i, u: w.len * (0.35 + 0.3 * rng()), y: (spec.plinth || 0) + c.clear, w: c.w, h: c.h, d: c.d });
  }
 }

 /* rooftop units, kept inside the parapet and away from each other */
 if (mw.rooftop > 0 && style.rooftop) {
  const par = (style.roof && style.roof.parapet || 0) + (style.roof && style.roof.parapetT || 0) + 0.6;
  const inner = inset(topFootprint(spec), par);
  if (inner) {
   const a = area(inner);
   const n = Math.min(12, Math.max(a > 60 ? 1 : 0, Math.round(a * (style.rooftop.density || 0.01) * (o.rooftop ?? 1))));
   const b = bounds(inner);
   const placed = [];
   for (let q = 0; q < n; q++) {
    const kind = pickWeighted(style.rooftop.kinds || { hvac: 1 }, rng);
    const m = MODERN_MODULES['rooftop/' + kind];
    if (!m) continue;
    const r = Math.hypot(m.size[0], m.size[2]) / 2;
    for (let t = 0; t < 14; t++) {
     const x = b.x0 + (b.x1 - b.x0) * rng();
     const z = b.z0 + (b.z1 - b.z0) * rng();
     const ok = pointIn(inner, x, z) && pointIn(inner, x + r, z) && pointIn(inner, x - r, z) && pointIn(inner, x, z + r) && pointIn(inner, x, z - r);
     if (!ok || placed.some(p => Math.hypot(p[0] - x, p[1] - z) < p[2] + r + 0.5)) continue;
     placed.push([x, z, r]);
     out.push({ type: 'rooftop', var: kind, wall: -1, u: 0, y: ys[ys.length - 1], w: m.size[0], h: m.size[1], d: m.size[2], pos: [x, z], rot: Math.floor(rng() * 4) * Math.PI / 2 });
     break;
    }
   }
  }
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
