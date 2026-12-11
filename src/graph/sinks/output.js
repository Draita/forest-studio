/*
 * sinks/output.js - applies the output nodes the scene reads from: output.lod writes its triangle fractions into gen/lod.js LODK (the array main.js reads for the editor LOD levels) and
 * lodOf(spec) simplifies a geometry the way the node says. output.wind needs no sink step: world.wind() hands its `wind` to sinks/windsway.js setWind. output.scene is read by exporters (tracer bridge).
 *
 * apply(outputs, ctx)   ctx = { graph }
 * lodOf(spec) -> (geometry, k) => lodGeo(geometry, k, spec.open, spec.err)
 * dispose()
 */
import { LODK, lodGeo } from '../../gen/lod.js';

let last = '';

export const lodOf = spec => (g, k) => lodGeo(g, k, spec.open, spec.err === 0.1 && !spec.open ? undefined : spec.err);

export function apply(outputs, ctx) {
 const n = ctx.graph.nodes.find(q => q.type === 'output.lod' && outputs.get(q.id));
 const spec = n && outputs.get(n.id).lod;
 if (!spec) return;
 const key = spec.k.join();
 if (key === last) return;
 last = key;
 LODK.splice(0, LODK.length, ...spec.k);
}

export function dispose() {
 last = '';
}
