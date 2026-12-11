/*
 * output/lod - the level-of-detail setting of gen/lod.js lodGeo (meshoptimizer simplify) as a node. The simplifier itself needs three.js + wasm, so the node is pure: it outputs the spec
 * { k: [1, mid, far], err, open } and passes the geometry through; the sink (sinks/output.js) applies it: it writes `k` into gen/lod.js LODK (the triangle fractions main.js uses) and lodOf(spec) calls lodGeo.
 * Defaults are today's LODK = [1, .3, .08] and err 0.1 (0.2 for open meshes such as grass blades): the default graph changes nothing.
 *   lod  { k, err, open }       geometry  the input, unchanged
 */
import { defineNode, num, bool } from '../../core/define.js';
import { T } from '../../core/types.js';

export default defineNode({
 id: 'output.lod',
 title: 'LOD Output',
 domain: 'output',
 version: 1,
 cost: 'fast',
 inputs: {
  geometry: T.Geometry,
  mid: num(0.3, { min: 0.02, max: 1, step: 0.01 }),
  far: num(0.08, { min: 0.01, max: 1, step: 0.01 }),
  err: num(0.1, { min: 0.005, max: 0.5, step: 0.005 }),
  open: bool(false)
 },
 outputs: { lod: T.Any, geometry: T.Geometry },
 run(i) {
  const mid = Math.min(1, Math.max(0.01, i.mid));
  const far = Math.min(mid, Math.max(0.005, i.far));
  return { lod: { k: [1, mid, far], err: i.open && i.err === 0.1 ? 0.2 : i.err, open: !!i.open }, geometry: i.geometry };
 }
});
