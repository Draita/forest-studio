/* field/remap - map a Field range to another, optional clamp and a Curve1D shaping curve (x 0..1 -> y). */
import { defineNode, num, bool, curve1d } from '../../core/define.js';
import { T } from '../../core/types.js';

const curveAt = (pts, t) => {
 if (t <= pts[0][0]) return pts[0][1];
 for (let k = 1; k < pts.length; k++) {
  if (t <= pts[k][0]) {
   const [x0, y0] = pts[k - 1];
   const [x1, y1] = pts[k];
   return y0 + (y1 - y0) * (x1 === x0 ? 0 : (t - x0) / (x1 - x0));
  }
 }
 return pts[pts.length - 1][1];
};

export default defineNode({
 id: 'field.remap',
 title: 'Remap',
 domain: 'field',
 version: 1,
 cost: 'fast',
 inputs: {
  field: T.Field,
  inMin: num(0, { min: -10, max: 10 }),
  inMax: num(1, { min: -10, max: 10 }),
  outMin: num(0, { min: -100, max: 100 }),
  outMax: num(1, { min: -100, max: 100 }),
  clamp: bool(true),
  curve: curve1d()
 },
 outputs: { field: T.Field },
 run(i) {
  const f = i.field.clone();
  const span = i.inMax - i.inMin || 1;
  const pts = i.curve.pts.length ? i.curve.pts : [[0, 0], [1, 1]];
  for (const t of f.tiles) {
   for (let k = 0; k < t.length; k++) {
    let u = (t[k] - i.inMin) / span;
    if (i.clamp) u = u < 0 ? 0 : u > 1 ? 1 : u;
    t[k] = i.outMin + (i.outMax - i.outMin) * curveAt(pts, u);
   }
  }
  return { field: f };
 }
});
