/*
 * buildingPipeline - runs footprint -> mass -> facade -> roof -> assemble as plain function calls (the same stage functions the building.* nodes wrap),
 * for the editor's KIND.building layer and for tools. Pure: no three.js, no DOM.
 * makeBuildingSpec(p, ground) with p = { seed, style, shape, w, d, floors, roof, pitch, overhang, x, z, rot, party, groundH }; ground is an optional Field-like { sample(x, z) }.
 */
import { buildFootprint } from '../nodes/building/footprint.js';
import { massStage } from '../nodes/building/mass.js';
import { facadeStage } from '../nodes/building/facade.js';
import { roofStage } from '../nodes/building/roof.js';
import { assembleStage } from '../nodes/building/assemble.js';
import { setbackStage } from '../nodes/building/setbacks.js';
import { styleOf } from '../nodes/building/styles/index.js';
import { placeModernModules, isModernModule, dropCovered } from '../nodes/building/styles/modernModules.js';
import { mul } from '../../lib/util.js';
import { makeSpec } from '../core/types.js';
import { area } from './poly.js';

export function makeBuildingSpec(p, ground = null) {
 const seed = p.seed | 0;
 const spec0 = buildFootprint({ style: p.style || 'plasterTown', shape: p.shape || 'auto', w: p.w || 0, d: p.d || 0, x: p.x || 0, z: p.z || 0, rot: p.rot || 0, seed }, mul(seed ^ 0x4f31));
 const spec1 = massStage(spec0, { floors: p.floors || 0, storeyH: 0, jetty: p.jetty ?? -1, groundH: p.groundH || 0, partyMask: p.party | 0 }, ground);
 const spec2 = facadeStage(spec1, { density: 1, door: true, shutters: -1, signs: -1 });
 const spec3 = roofStage(spec2, { type: p.roof || 'auto', pitch: p.pitch || 0, overhang: p.overhang ?? -1, dormers: -1, chimneys: -1 });
 return assembleStage(spec3, {});
}

export const LOT_ROOF = { gable: 'gabled', hip: 'hipped', pyramidal: 'pyramidal', flat: 'flat' };
export const LOT_STYLE = { churchTower: 'church' };
/* chance of a shop on the ground floor by ward (lot.ward from city.lotSpecs): most market houses, some in the town and craft streets */
const SHOP_P = { market: 0.75, town: 0.25, craft: 0.3 };

/*
 * specFromLot(lot, ground) - a city.lotSpecs spec (polygon footprint, floor count, roof type, party flags, world base) run through the same stages as makeBuildingSpec.
 * The lot ring is kept as is (edge i stays edge i; a CW ring is flipped together with its wall flags); the stages pick storey heights, jetties, facade modules, roof faces and the plinth.
 * Modern styles (style.era) also run building.setbacks (podium / tower / stepped outlines from the style's setbacks), drop the punched windows of a curtain-wall style,
 * take the style's own roof (parapet flat, sawtooth) and get the modern modules (ribbon windows, curtain grids, balconies, canopy, rooftop units); old styles take none of this.
 * Returns null for a degenerate footprint. ground is a Field-like { sample(x, z) } returning world y, so base and plinth follow the terrain under the lot; without it the lot's own base is used.
 */
export function specFromLot(lot, ground = null) {
 const fp = lot.footprint.map(q => [q[0], q[1]]);
 const n = fp.length;
 /* degenerate lot: no building (null), the caller skips it */
 if (n < 3 || !fp.every(q => Number.isFinite(q[0]) && Number.isFinite(q[1])) || Math.abs(area(fp)) <= 0.5) return null;
 const flip = area(fp) < 0;
 const ring = flip ? fp.slice().reverse() : fp;
 let mask = 0;
 const nbH = {};
 for (let i = 0; i < n; i++) {
  const src = flip ? (n - 2 - i + n) % n : i;
  if (lot.walls?.[src]?.party) mask |= 1 << i;
  if (lot.walls?.[src]?.nbH) nbH[i] = lot.walls[src].nbH;
 }
 const seed = (lot.seed >>> 0) % 99999;
 const style = LOT_STYLE[lot.style] || lot.style || 'plasterTown';
 const walls = ring.map((_, i) => ({ a: i, b: (i + 1) % n, party: false, street: false, bands: [] }));
 const spec0 = makeSpec({ id: lot.id, seed, style, footprint: ring, walls });
 const S = styleOf(style);
 const modern = S.era === 'modern';
 let spec1 = massStage(spec0, { floors: lot.floors?.length || 0, storeyH: 0, jetty: -1, groundH: lot.base || 0, partyMask: mask }, ground);
 for (const i in nbH) if (spec1.walls[i]) spec1.walls[i].nbH = nbH[i];
 if (modern) spec1 = setbackStage(spec1, { floors: 0, mode: 'none', podiumFloors: 3, stepEvery: 6, stepDepth: 1.6, towerInset: 3, jitter: 0.15, minWidth: 6, ...S.setbacks }, mul(seed ^ 0x5b7));
 const spec2 = facadeStage(spec1, { density: 1, door: true, shutters: -1, signs: -1, shops: SHOP_P[lot.ward] || 0 });
 if (modern && S.facade?.kind === 'curtain') spec2.modules = spec2.modules.filter(m => m.type !== 'window');
 const spec3 = roofStage(spec2, { type: modern ? 'auto' : LOT_ROOF[lot.roof?.type] || 'auto', pitch: modern ? 0 : lot.roof?.pitch || 0, overhang: modern ? -1 : lot.roof?.overhang ?? -1, dormers: -1, chimneys: -1, ridgeDir: lot.roof?.ridgeDir });
 if (modern) {
  const mods = placeModernModules(spec3, S, mul(seed ^ 0x6d0d), {});
  spec3.modules = [...dropCovered(spec3.modules.filter(m => !isModernModule(m)), mods, spec3), ...mods];
 }
 const out = assembleStage(spec3, {});
 out.id = lot.id;
 return out;
}
