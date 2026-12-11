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
import { mul } from '../../lib/util.js';

export function makeBuildingSpec(p, ground = null) {
 const seed = p.seed | 0;
 const spec0 = buildFootprint({ style: p.style || 'plasterTown', shape: p.shape || 'auto', w: p.w || 0, d: p.d || 0, x: p.x || 0, z: p.z || 0, rot: p.rot || 0, seed }, mul(seed ^ 0x4f31));
 const spec1 = massStage(spec0, { floors: p.floors || 0, storeyH: 0, jetty: p.jetty ?? -1, groundH: p.groundH || 0, partyMask: p.party | 0 }, ground);
 const spec2 = facadeStage(spec1, { density: 1, door: true, shutters: -1, signs: -1 });
 const spec3 = roofStage(spec2, { type: p.roof || 'auto', pitch: p.pitch || 0, overhang: p.overhang ?? -1, dormers: -1, chimneys: -1 });
 return assembleStage(spec3, {});
}
