/*
 * building.facade - third stage: windows, doors, shutters, timber posts and braces, belt courses, signs, by a split/repeat grammar on every wall rectangle.
 * Per wall and floor the scope { u 0..len, y floor..floor+h } is split edge | bays | edge; the bays repeat every style.bay metres (window fitting
 * n = round((len - 2 edge) / bay)) and each bay is pad | window | pad. Party walls get no openings at all.
 * Modules written: { type: window|door|shutter|post|brace|sign, wall (edge index), u (centre along the wall from its start vertex), y (bottom, above spec.base), w, h, var }.
 * Shops (o.shops = chance, own hash stream so the seeded rng draws stay as they were): spec.shop = { wall, word } on the street wall, whose ground-floor windows
 * are wider and taller (shop: 1, never dropped or shuttered; sizes in shops.json `shopfront`, word = a row of its `shops`); facadeProps.js draws the fascia, bracket sign and window glow from it.
 * Re-running replaces these module types; others (dormer, chimney, modern ribbons, balconies) are kept.
 */
import { defineNode, num, bool, enumOf } from '../../core/define.js';
import { T } from '../../core/types.js';
import { run as gRun } from '../../lib/grammar.js';
import { partyOpenAt } from '../../lib/modernpoly.js';
import { edgeDir } from '../../lib/poly.js';
import { normSpec, floorRing, floorYs, mul, styleOf, clamp } from './common.js';
import { STYLE_IDS } from './styles/index.js';
import SHOP from './shops.json' with { type: 'json' };

const OWN = new Set(['window', 'door', 'shutter', 'post', 'brace', 'sign']);
export const isFacadeModule = m => OWN.has(m.type) && !(m.type === 'window' && m.var === 'ribbon');

export function facadeStage(spec, o) {
 const s = normSpec(spec);
 if (!s) return spec;
 const S = styleOf(o.style && o.style !== 'keep' ? o.style : s.style) /* 'keep' = the spec's style; another style = a swapped part (lib/houseGroups.js) */;
 const rng = mul((s.seed ^ 0xfac) | 0);
 const ys = floorYs(s);
 const F = S.facade || {};
 const feat = S.feat || {};
 const shutP = o.shutters >= 0 ? o.shutters : feat.shutters || 0;
 const signP = o.signs >= 0 ? o.signs : feat.sign || 0;
 const timber = F.kind === 'timber';
 const out = [];
 const n = s.footprint.length;
 const shopR = mul((s.seed ^ 0x5409) | 0);
 const SF = SHOP.shopfront;
 let shopWall = -1;
 if ((o.shops || 0) > 0 && (feat.sign || 0) > 0 && shopR() < o.shops) shopWall = s.walls.findIndex((w, i) => w.street && !w.party && edgeDir(s.footprint, i).len >= SF.minWall);
 if (shopWall >= 0) s.shop = { wall: shopWall, word: Math.floor(shopR() * SHOP.shops.length) };
 else delete s.shop;
 for (const w of s.walls) w.bands = [];
 const dens = clamp(o.density, 0, 1.2);
 for (let k = 0; k < s.floors.length; k++) {
  const ring = floorRing(s, k);
  const h = s.floors[k].h;
  for (let i = 0; i < n; i++) {
   const wall = s.walls[i];
   const len = edgeDir(ring, i).len;
   /* style.partyFrom: a tall tower's party wall shows above the neighbours, so from this floor up it carries openings (modules flagged open, kept by assemble) */
   const partyOpen = partyOpenAt(S, wall, k, ys[k]);
   if ((wall.party && !partyOpen) || len < 1.4) continue;
   if (k >= 1 && S.cornice > 0) wall.bands.push({ kind: 'belt', y: ys[k], h: 0.14 });
   if (k === s.floors.length - 1 && S.cornice > 0) wall.bands.push({ kind: 'cornice', y: ys[k + 1], h: S.cornice });
   const shopWin = k === 0 && i === shopWall;
   const sill = shopWin ? SF.sill : S.sill;
   const winW = S.winW * (shopWin ? SF.winW : 1);
   const winH = Math.min(S.winH * (shopWin ? SF.winH : k === 0 ? 1 : 0.94), h - sill - 0.35);
   const edge = Math.min(S.edge, len * 0.3);
   const doorBay = k === 0 && o.door && wall.street && len >= S.doorW + 1.2;
   const mod = (type, u, y, ww, hh, v) => out.push({ type, wall: i, u, y, w: ww, h: hh, var: v, floor: k, ...(partyOpen ? { open: 1 } : {}) });
   const rules = {
    Wall: { split: 'u', parts: [[edge, 'EdgeL'], ['~1', 'Bays'], [edge, 'EdgeR']] },
    EdgeL: { emit: sc => timber && mod('post', sc.u0 + 0.04, sc.y0, 0.14, h, 'end') },
    EdgeR: { emit: sc => timber && mod('post', sc.u1 - 0.04, sc.y0, 0.14, h, 'end') },
    Bays: { repeat: 'u', tile: S.bay, rule: 'Bay' },
    Bay: {
     emit: (sc, ctx) => {
      if (timber && ctx.tileIndex > 0) mod('post', sc.u0, sc.y0, 0.14, h, 'mid');
      gRun(rules, doorBay && ctx.tileIndex === Math.floor(ctx.tileCount / 2) ? 'DoorBay' : 'WinBay', sc, ctx);
     }
    },
    WinBay: { split: 'u', parts: [['~1', 'Pad'], [winW, 'Win'], ['~1', 'Pad']] },
    DoorBay: { split: 'u', parts: [['~1', 'Pad'], [S.doorW, 'Door'], ['~1', 'Pad']] },
    Pad: {
     emit: (sc, ctx) => {
      const pw = sc.u1 - sc.u0;
      if (timber && F.brace > 0 && pw > 0.3 && rng() < F.brace) mod('brace', (sc.u0 + sc.u1) / 2, sc.y0, pw, h, ((ctx.tileIndex + k + i) & 1) ? 'a' : 'b');
     }
    },
    Win: {
     emit: sc => {
      if (winH < 0.4 || (rng() > dens && !shopWin)) return;
      const u = (sc.u0 + sc.u1) / 2;
      mod('window', u, sc.y0 + sill, winW, winH, shopWin ? 'sash' : F.arched ? 'arched' : F.kind === 'board' ? 'hatch' : 'sash');
      if (shopWin) out[out.length - 1].shop = 1;
      if (shutP > 0 && rng() < shutP && !shopWin) mod('shutter', u, sc.y0 + sill, winW, winH, 'pair');
     }
    },
    Door: { emit: sc => mod('door', (sc.u0 + sc.u1) / 2, sc.y0, S.doorW, Math.min(S.doorH, h - 0.3), F.kind === 'board' ? 'barn' : F.arched ? 'arched' : 'plank') }
   };
   gRun(rules, 'Wall', { u0: 0, u1: len, y0: ys[k], y1: ys[k] + h }, { rng, wall: i, k });
   if (k === 0 && wall.street && signP > 0 && rng() < signP && i !== shopWall) mod('sign', Math.min(len - 0.4, edge + 0.5), ys[0] + 2.35, 0.7, 0.5, 'blade');
  }
 }
 s.modules = [...s.modules.filter(m => !isFacadeModule(m)), ...out];
 return s;
}

export default defineNode({
 id: 'building.facade',
 title: 'Building Facade',
 domain: 'building',
 version: 1,
 cost: 'fast',
 inputs: {
  spec: T.BuildingSpec,
  style: enumOf(['keep', ...STYLE_IDS], 'keep'),
  density: num(1, { min: 0, max: 1.2 }),
  door: bool(true),
  shutters: num(-1, { min: -1, max: 1 }),
  signs: num(-1, { min: -1, max: 1 })
 },
 outputs: { spec: T.BuildingSpec },
 run(i) {
  return { spec: facadeStage(i.spec, i) };
 },
 examples: [
  {
   params: { door: true },
   inputs: { spec: { id: 'x', seed: 2, style: 'plasterTown', footprint: [[-6, -4], [6, -4], [6, 4], [-6, 4]], base: 0, plinth: 0.4, floors: [{ h: 3.4, inset: 0, jetty: 0 }, { h: 3.1, inset: 0, jetty: 0 }], roof: null, walls: [{ a: 0, b: 1, party: true, street: false, bands: [] }, { a: 1, b: 2, party: false, street: false, bands: [] }, { a: 2, b: 3, party: false, street: true, bands: [] }, { a: 3, b: 0, party: false, street: false, bands: [] }], modules: [] } },
   expect(o) {
    const m = o.spec.modules;
    if (m.some(q => q.wall === 0)) return 'party wall 0 must stay blank';
    if (!m.some(q => q.type === 'door' && q.wall === 2)) return 'door on the street wall';
    return m.filter(q => q.type === 'window').length >= 6 || 'too few windows';
   }
  }
 ]
});
