/*
 * building.footprint - first stage of the building pipeline: footprint -> mass -> facade -> roof -> assemble.
 * Makes a CCW footprint ring (rect / L / T / U) at world (x, z), rotated by `rot` degrees, sized from the style when w/d are 0, and a fresh BuildingSpec.
 * Edge i of the ring is edge i for the whole pipeline (walls[i], floors[k].footprint[i], modules[].wall).
 */
import { defineNode, num, int, enumOf } from '../../core/define.js';
import { T, makeSpec } from '../../core/types.js';
import { rotate, translate } from '../../lib/poly.js';
import { mul, styleOf, rr, pickOf, clamp } from './common.js';
import { STYLE_IDS } from './styles/index.js';
import SHAPE from './shapes.json' with { type: 'json' };

export const SHAPES = ['auto', 'rect', 'L', 'T', 'U'];

/* local ring (centred on the origin, CCW) of a named shape; the L / T / U proportions are in shapes.json */
const part = (size, [lo, sp], rng) => size * (lo + sp * rng());
export function shapeRing(shape, w, d, rng) {
 const h = w / 2;
 const k = d / 2;
 if (shape === 'L') {
  const cw = part(w, SHAPE.L.cw, rng);
  const cd = part(d, SHAPE.L.cd, rng);
  return [[-h, -k], [h, -k], [h, k - cd], [h - cw, k - cd], [h - cw, k], [-h, k]];
 }
 if (shape === 'T') {
  const sw = part(w, SHAPE.T.sw, rng);
  const bd = part(d, SHAPE.T.bd, rng);
  return [[-sw / 2, -k], [sw / 2, -k], [sw / 2, k - bd], [h, k - bd], [h, k], [-h, k], [-h, k - bd], [-sw / 2, k - bd]];
 }
 if (shape === 'U') {
  const aw = part(w, SHAPE.U.aw, rng);
  const ad = part(d, SHAPE.U.ad, rng);
  return [[-h, -k], [h, -k], [h, k], [h - aw, k], [h - aw, -k + ad], [-h + aw, -k + ad], [-h + aw, k], [-h, k]];
 }
 return [[-h, -k], [h, -k], [h, k], [-h, k]];
}

export function buildFootprint(o, rng) {
 const S = styleOf(o.style);
 const shape = o.shape === 'auto' ? pickOf(rng, S.footprint.shapes) : o.shape;
 const w = o.w > 0 ? o.w : rr(rng, S.footprint.w);
 const d = o.d > 0 ? o.d : rr(rng, S.footprint.d);
 const ring = translate(rotate(shapeRing(shape, clamp(w, 3, 80), clamp(d, 3, 80), rng), (o.rot * Math.PI) / 180), o.x, o.z);
 const n = ring.length;
 return makeSpec({
  id: `b${o.seed}`,
  seed: o.seed | 0,
  style: S.id,
  footprint: ring,
  walls: ring.map((_, i) => ({ a: i, b: (i + 1) % n, party: false, street: i === 0, bands: [] }))
 });
}

export default defineNode({
 id: 'building.footprint',
 title: 'Building Footprint',
 domain: 'building',
 version: 1,
 cost: 'fast',
 inputs: {
  style: enumOf(STYLE_IDS, 'plasterTown'),
  shape: enumOf(SHAPES, 'auto'),
  w: num(0, { min: 0, max: 60, unit: 'm' }),
  d: num(0, { min: 0, max: 60, unit: 'm' }),
  x: num(0, { min: -2000, max: 2000, unit: 'm' }),
  z: num(0, { min: -2000, max: 2000, unit: 'm' }),
  rot: num(0, { min: -180, max: 180, unit: 'deg' }),
  seed: int(1, { min: 0, max: 99999 })
 },
 outputs: { spec: T.BuildingSpec },
 run(i) {
  return { spec: buildFootprint(i, mul((i.seed | 0) ^ 0x4f31)) };
 },
 examples: [
  {
   params: { style: 'halfTimber', shape: 'L', w: 10, d: 8, seed: 3 },
   expect(o) {
    const s = o.spec;
    if (s.footprint.length !== 6) return 'L ring has 6 points, got ' + s.footprint.length;
    if (s.walls.length !== 6) return 'walls';
    return s.style === 'halfTimber' || 'style';
   }
  }
 ]
});
