/*
 * city.lotSpecs - minimal BuildingSpec per lot (docs/city-generator.md section 2). Stand-in for the building.* node chain of phase 1a:
 * the footprint, base, plinth, floors, roof type / pitch / ridge direction and wall list (party, street, bands) are filled in;
 * roof faces and modules stay empty so the sink / buildingMesh derives them. Seeds are per lot id, so editing one lot never reshuffles others.
 * Style numbers (storey heights, pitch, jetty) are picked by eye and live in lotPresets.json; they differ from styles/*.js on purpose (specFromLot
 * keeps this file's floor count, pitch and overhang, and takes storey heights and jetties from the style).
 * Output `specs` = [BuildingSpec]
 */
import { defineNode, num, int } from '../../core/define.js';
import { T, hashStr } from '../../core/types.js';
import { mul } from '../../../lib/util.js';
import { dist } from '../../lib/citygeo.js';
import P from './lotPresets.json' with { type: 'json' };

/* per lot style: f floors [min, max], h storey m, pitch deg, jetty m, gableStreet / hip chances, over overhang m, roof forces a type, band the wall band kind */
const STYLE = P.styles;

export default defineNode({
 id: 'city.lotSpecs',
 title: 'Lot Specs',
 domain: 'city',
 version: 1,
 cost: 'slow',
 inputs: {
  lots: T.Any,
  extraFloors: int(0, { min: -1, max: 3 }),
  pitchScale: num(1, { min: 0.6, max: 1.4 })
 },
 outputs: { specs: T.Any },
 run(i, ctx) {
  const specs = [];
  for (const lot of Array.isArray(i.lots) ? i.lots : []) {
   const st = Object.hasOwn(STYLE, lot.style) ? STYLE[lot.style] : STYLE[P.styleDefault];
   const rng = mul((ctx.seed ^ hashStr(lot.id)) >>> 0);
   const nf = Math.max(1, st.f[0] + Math.floor(rng() * (st.f[1] - st.f[0] + 1)) + (st.f[1] > 1 ? i.extraFloors : 0));
   const floors = [];
   for (let k = 0; k < nf; k++) floors.push({ h: st.h * (0.95 + rng() * 0.1), inset: 0, jetty: k > 0 && st.jetty && lot.street.some(Boolean) ? st.jetty * (0.7 + rng() * 0.6) : 0 });
   const gs = rng() < st.gableStreet;
   const f = lot.front;
   const rd = gs ? [-f[1], f[0]] : [f[0], f[1]];
   const type = st.roof || (rng() < st.hip ? 'hip' : 'gable');
   const n = lot.p.length;
   const total = floors.reduce((s, q) => s + q.h, 0);
   const walls = lot.p.map((a, k) => {
    const bands = [{ y0: 0, y1: lot.plinth, kind: 'plinth' }];
    let y = lot.plinth;
    floors.forEach(fl => {
     bands.push({ y0: y, y1: y + fl.h, kind: st.band || 'floor' });
     y += fl.h;
    });
    bands.push({ y0: y, y1: y + 0.3, kind: 'cornice' });
    return { a: [a[0], a[1]], b: [lot.p[(k + 1) % n][0], lot.p[(k + 1) % n][1]], party: lot.party[k], street: lot.street[k], len: dist(a, lot.p[(k + 1) % n]), bands };
   });
   specs.push({
    id: lot.id,
    seed: Math.floor(rng() * 4294967296),
    style: lot.style,
    ward: lot.ward,
    footprint: lot.p.map(q => [q[0], q[1]]),
    base: lot.base,
    plinth: lot.plinth,
    height: total,
    floors,
    roof: { type, pitch: st.pitch * i.pitchScale * (0.95 + rng() * 0.1), overhang: st.over, ridgeDir: rd, faces: [], eaves: [], ridges: [] },
    walls,
    modules: []
   });
  }
  /* party walls: the height of the neighbour that shares the edge (wall.nbH), so a taller tower glazes its party wall from the neighbour's roof up (modernpoly partyOpenAt) */
  const near = (p, q) => Math.hypot(p[0] - q[0], p[1] - q[1]) < 0.7;
  for (const s of specs) {
   for (const w of s.walls) {
    if (!w.party) continue;
    for (const o of specs) {
     if (o === s) continue;
     const hit = o.walls.find(v => v.party && near(v.a, w.b) && near(v.b, w.a));
     if (hit) {
      w.nbH = Math.max(w.nbH || 0, o.height);
      break;
     }
    }
   }
  }
  return { specs };
 }
});
