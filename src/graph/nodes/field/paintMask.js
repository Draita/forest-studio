/* field/paintMask - a mask painted by a Stroke (x and z of each stroke point) with a round soft brush. Grid follows `base`, else size x res. */
import { defineNode, num, int, enumOf, stroke } from '../../core/define.js';
import { T } from '../../core/types.js';
import { makeLike, sstep, segDist } from '../../lib/fields.js';

export default defineNode({
 id: 'field.paintMask',
 title: 'Paint Mask',
 domain: 'field',
 version: 1,
 cost: 'slow',
 inputs: {
  base: T.Field,
  stroke: stroke(),
  radius: num(5, { min: 0.2, max: 60, unit: 'm' }),
  hardness: num(0.5, { min: 0, max: 1 }),
  strength: num(1, { min: 0, max: 1 }),
  op: enumOf(['max', 'add', 'erase'], 'max'),
  size: num(100, { min: 10, max: 400, unit: 'm' }),
  res: int(32, { min: 2, max: 128 })
 },
 outputs: { mask: T.Field },
 examples: [{
  params: { stroke: { pts: [[0, 0, 0], [4, 0, 0]] }, radius: 3, size: 20, res: 20 },
  expect: o => o.mask.sample(1, 0) > 0.9 && o.mask.sample(15, 15) === 0 || 'stroke centre must be painted, far corner empty'
 }],
 run(i) {
  const f = makeLike(i.base, i.size, i.res);
  if (!(i.base.nx === 1 && i.base.nz === 1)) f.fill((x, z, ix, iz) => i.base.get(ix, iz));
  const r = Math.max(i.radius, 1e-3);
  const brush = d => i.strength * (1 - sstep(i.hardness * r, r, d));
  /* stroke = { pts, strokes: [{ pts, erase? }] }: the viewport brush (graph/ui/viewportDraw.js) appends one entry per stroke, erase:true removes */
  const list = [{ pts: i.stroke.pts || [] }, ...(Array.isArray(i.stroke.strokes) ? i.stroke.strokes : [])];
  for (const { pts, erase } of list) {
   if (!pts || !pts.length) continue;
   const op = erase ? 'erase' : i.op;
   const segs = pts.length === 1 ? [[pts[0], pts[0]]] : pts.slice(1).map((p, k) => [pts[k], p]);
   for (const [a, b] of segs) {
    const c = f.cell;
    const x0 = Math.max(0, Math.floor((Math.min(a[0], b[0]) - r - f.x0) / c));
    const x1 = Math.min(f.nx - 1, Math.floor((Math.max(a[0], b[0]) + r - f.x0) / c));
    const z0 = Math.max(0, Math.floor((Math.min(a[2], b[2]) - r - f.z0) / c));
    const z1 = Math.min(f.nz - 1, Math.floor((Math.max(a[2], b[2]) + r - f.z0) / c));
    for (let iz = z0; iz <= z1; iz++) {
     for (let ix = x0; ix <= x1; ix++) {
      const v = brush(segDist(f.x0 + (ix + 0.5) * c, f.z0 + (iz + 0.5) * c, a[0], a[2], b[0], b[2]));
      if (v <= 0) continue;
      const old = f.get(ix, iz);
      f.set(ix, iz, op === 'add' ? Math.min(1, old + v) : op === 'erase' ? Math.max(0, old - v) : Math.max(old, v));
     }
    }
   }
  }
  f.takeDirty();
  return { mask: f };
 }
});
