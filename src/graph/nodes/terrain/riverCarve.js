/*
 * terrain.riverCarve - frozen streams and one river carved into the height: springs on the highest ground flow downhill, the river runs edge to edge
 * (or into the round lake, or along a drawn course), and a smooth bowl is cut below their centre line (lib/erode.js, adapted from Infinigen's river surfaces,
 * BSD-3-Clause). The stream / ice meshes need three.js: sinks/terrain.js applyStreams().
 * The lake comes from the upstream terrain.noise, the landform kind from terrain.noise too. Sliders and ranges are today's S.terrain ones.
 *   height  Field   the input with the bed cut in (before painted lakes), still a sampler
 *   river   Curves  the river's centre line every 4 m, radius = half width, attrs.normal = bank direction (what legacy.erosion outputs)
 */
import { defineNode, num, int, bool } from '../../core/define.js';
import { T, makeCurves, hashAny } from '../../core/types.js';
import { asFn, keyOf } from '../../lib/heightField.js';
import { path } from '../../lib/params.js';
import { buildStreams, makeCut, rptsOf } from '../../lib/erode.js';
import { mkHF, tpOf } from '../../lib/terrainStages.js';

export default defineNode({
 id: 'terrain.riverCarve',
 title: 'Streams and River',
 domain: 'terrain',
 version: 1,
 cost: 'slow',
 inputs: {
  height: T.Field,
  stream: bool(false),
  streamN: int(1, { min: 1, max: 4 }),
  river: bool(false),
  riverW: num(8, { min: 4, max: 14, step: 0.1 }),
  riverIce: bool(true),
  riverPath: path([])
 },
 outputs: {
  height: T.Field,
  river: T.Curves
 },
 run(i) {
  const own = { stream: i.stream, streamN: i.streamN, river: i.river, riverW: i.riverW, riverIce: i.riverIce, riverPath: i.riverPath };
  const tp = tpOf(i.height, own);
  const h = asFn(i.height);
  const ST = buildStreams(tp, h);
  const cut = makeCut(ST);
  const pts = rptsOf(ST);
  const river = makeCurves(pts.length ? 1 : 0, pts.length);
  if (pts.length) {
   river.offsets[1] = pts.length;
   const nrm = new Float32Array(pts.length * 2);
   pts.forEach(([x, z, nx, nz, w], k) => {
    river.P[3 * k] = x;
    river.P[3 * k + 2] = z;
    river.radius[k] = w;
    nrm[2 * k] = nx;
    nrm[2 * k + 1] = nz;
   });
   river.attrs.normal = nrm;
  }
  const key = ['terrain.riverCarve', hashAny(own), keyOf(i.height)];
  return { height: mkHF(ST ? (x, z) => cut(x, z, h(x, z)) : h, tp, key), river };
 }
});
