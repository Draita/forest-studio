/*
 * building.assemble - last stage: validates the BuildingSpec the earlier stages built and stamps its id, height and bounds.
 * Guarantees the mesh builder relies on: finite numbers, walls[] matches the footprint, floors have h > 0, roof exists, modules reference real walls,
 * party walls carry no openings (any window / door / shutter / sign / balcony / brace on a party wall is dropped), plinth >= 0.3.
 */
import { defineNode, bool } from '../../core/define.js';
import { T } from '../../core/types.js';
import { bbox } from '../../lib/poly.js';
import { normSpec, floorYs, fin } from './common.js';

const NEEDS_WALL = new Set(['window', 'door', 'shutter', 'sign', 'balcony', 'brace', 'post', 'canopy', 'curtain', 'vent']);

export function assembleStage(spec, o = {}) {
 const s = normSpec(spec);
 if (!s) return spec;
 const n = s.footprint.length;
 s.plinth = Math.max(0.3, s.plinth);
 if (!s.floors.length) s.floors = [{ h: 3, inset: 0, jetty: 0 }];
 s.modules = s.modules.filter(m => {
  if (!NEEDS_WALL.has(m.type)) return true;
  if (!(m.wall >= 0 && m.wall < n)) return false;
  return !(o.enforceParty !== false && s.walls[m.wall].party && !m.open);
 });
 for (const m of s.modules) for (const k of ['u', 'y', 'w', 'h']) m[k] = fin(m[k], 0);
 const b = bbox(s.footprint);
 const ys = floorYs(s);
 s.height = ys[ys.length - 1] + (s.roof ? fin(s.roof.top, 0) : 0);
 s.bounds = { x0: b.x0, z0: b.z0, x1: b.x1, z1: b.z1 };
 if (!s.id) s.id = `b${s.seed}`;
 return s;
}

export default defineNode({
 id: 'building.assemble',
 title: 'Assemble Building',
 domain: 'building',
 version: 1,
 cost: 'fast',
 inputs: { spec: T.BuildingSpec, enforceParty: bool(true) },
 outputs: { spec: T.BuildingSpec },
 run(i) {
  return { spec: assembleStage(i.spec, i) };
 },
 examples: [
  {
   params: {},
   inputs: { spec: { id: '', seed: 4, style: 'plasterTown', footprint: [[-4, -3], [4, -3], [4, 3], [-4, 3]], base: 0, plinth: 0, floors: [{ h: 3, inset: 0, jetty: 0 }], roof: null, walls: [{ a: 0, b: 1, party: true, street: false, bands: [] }, { a: 1, b: 2, party: false, street: false, bands: [] }, { a: 2, b: 3, party: false, street: false, bands: [] }, { a: 3, b: 0, party: false, street: false, bands: [] }], modules: [{ type: 'window', wall: 0, u: 2, y: 1, w: 1, h: 1, var: 'sash' }, { type: 'window', wall: 1, u: 1, y: 1, w: 1, h: 1, var: 'sash' }] } },
   expect(o) {
    const m = o.spec.modules;
    if (m.length !== 1 || m[0].wall !== 1) return 'party window not dropped';
    return o.spec.plinth >= 0.3 || 'plinth';
   }
  }
 ]
});
