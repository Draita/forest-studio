/*
 * building.roofSawtooth - industrial sawtooth roof (phase 2b, R9 flat/sawtooth slot). Original construction, no copied code.
 * Teeth run along the long box axis u; each tooth rises linearly across its span in v and drops through a vertical glazed face.
 * Needs a convex top outline; otherwise it falls back to a plain parapet flat roof.
 *
 * Roof object written to spec.roof (heights are relative to the eave level `y0`, which is metres above spec.base):
 *   { type:'sawtooth', pitch (deg, of the slope), overhang:0, ridgeDir (rad, direction of u), y0, teeth, span, rise,
 *     faces:[{ kind:'slope'|'glazing'|'gable', poly3d:[[x,y,z]..], normal:[x,y,z] }], eaves:[[a3,b3]], ridges:[[a3,b3]] }
 * buildSawtooth(footprint, p) is exported so roof.js can call it directly.
 */
import { defineNode, num, enumOf } from '../../../core/define.js';
import { T } from '../../../core/types.js';
import { ensureCCW, isConvex, obb, obbPoint, clipConvex, edges, topFootprint, floorTops, fallbackSpec } from '../../../lib/modernpoly.js';
import { buildParapetFlat } from './parapetFlat.js';

const SPEC = T.BuildingSpec || T.Any;

export function buildSawtooth(footprint, p = {}) {
 const fp = ensureCCW(footprint);
 if (!isConvex(fp)) return null;
 const box = obb(fp);
 /* ridge axis: along the long side (default) or the short side */
 const flip = p.axis === 'short';
 const b = flip ? { ...box, ux: box.vx, uz: box.vz, vx: -box.vz, vz: box.vx } : box;
 const minU = flip ? box.minV : box.minU;
 const maxU = flip ? box.maxV : box.maxU;
 const minV = flip ? -box.maxU : box.minV;
 const maxV = flip ? -box.minU : box.maxV;
 const D = maxV - minV;
 const span0 = Math.max(1.5, p.span || 6);
 const teeth = Math.max(1, Math.round(D / span0));
 const span = D / teeth;
 const rise = Math.max(0.2, p.rise || 1.8);
 const k = rise / span;
 const faces = [];
 const eaves = [];
 const ridges = [];
 const vN = [b.vx, 0, b.vz];
 const slopeN = (() => {
  const l = Math.hypot(k, 1);
  return [-k * b.vx / l, 1 / l, -k * b.vz / l];
 })();
 const V = q => q[0] * b.vx + q[1] * b.vz;
 const U = q => q[0] * b.ux + q[1] * b.uz;
 for (let t = 0; t < teeth; t++) {
  const v0 = minV + t * span;
  const v1 = v0 + span;
  const strip = [obbPoint(b, minU - 1, v0), obbPoint(b, maxU + 1, v0), obbPoint(b, maxU + 1, v1), obbPoint(b, minU - 1, v1)];
  const P = clipConvex(strip, fp);
  if (!P) continue;
  const poly = ensureCCW(P);
  const H = q => k * (V(q) - v0);
  faces.push({ kind: 'slope', poly3d: poly.map(q => [q[0], H(q), q[1]]), normal: slopeN });
  /* points of the strip on the low and high lines */
  const lo = poly.filter(q => Math.abs(V(q) - v0) < 1e-4).sort((a, c) => U(a) - U(c));
  const hi = poly.filter(q => Math.abs(V(q) - v1) < 1e-4).sort((a, c) => U(a) - U(c));
  if (lo.length >= 2 && Math.hypot(lo[0][0] - lo[lo.length - 1][0], lo[0][1] - lo[lo.length - 1][1]) > 0.05) {
   const a = lo[0];
   const c = lo[lo.length - 1];
   eaves.push([[a[0], 0, a[1]], [c[0], 0, c[1]]]);
  }
  if (hi.length >= 2 && Math.hypot(hi[0][0] - hi[hi.length - 1][0], hi[0][1] - hi[hi.length - 1][1]) > 0.05) {
   const a = hi[0];
   const c = hi[hi.length - 1];
   ridges.push([[a[0], rise, a[1]], [c[0], rise, c[1]]]);
   faces.push({ kind: 'glazing', poly3d: [[a[0], 0, a[1]], [c[0], 0, c[1]], [c[0], rise, c[1]], [a[0], rise, a[1]]], normal: vN });
  }
  /* gable fill on the building walls: the wall tops are flat, the tooth profile stands on them */
  for (const e of edges(poly)) {
   if (e.len < 1e-3) continue;
   const va = V(e.a);
   const vb = V(e.b);
   if (Math.abs(va - v1) < 1e-4 && Math.abs(vb - v1) < 1e-4) continue;
   if (Math.abs(va - v0) < 1e-4 && Math.abs(vb - v0) < 1e-4) continue;
   faces.push({ kind: 'gable', poly3d: [[e.a[0], 0, e.a[1]], [e.b[0], 0, e.b[1]], [e.b[0], H(e.b), e.b[1]], [e.a[0], H(e.a), e.a[1]]], normal: [e.nx, 0, e.nz] });
  }
 }
 return { type: 'sawtooth', pitch: Math.atan(k) * 180 / Math.PI, overhang: 0, ridgeDir: Math.atan2(b.uz, b.ux), teeth, span, rise, faces, eaves, ridges };
}

export default defineNode({
 id: 'building.roofSawtooth',
 title: 'Sawtooth Roof',
 domain: 'building',
 version: 1,
 cost: 'fast',
 inputs: {
  spec: SPEC,
  span: num(6, { min: 3, max: 14, unit: 'm' }),
  rise: num(1.8, { min: 0.6, max: 4, unit: 'm' }),
  axis: enumOf(['long', 'short'], 'long')
 },
 outputs: { spec: SPEC },
 run(i, ctx) {
  const s = i.spec || fallbackSpec(ctx.rng);
  const fp = topFootprint(s);
  const y0 = floorTops(s).pop();
  const roof = buildSawtooth(fp, { span: i.span, rise: i.rise, axis: i.axis }) || buildParapetFlat(fp, { parapet: 0.5, thickness: 0.25 });
  return { spec: { ...s, roof: { ...roof, y0 } } };
 },
 examples: [
  {
   params: { span: 6, rise: 1.8 },
   inputs: { spec: { ...fallbackSpec(() => 0.5), footprint: [[-12, -9], [12, -9], [12, 9], [-12, 9]] } },
   expect(o) {
    const r = o.spec.roof;
    if (r.type !== 'sawtooth') return 'type ' + r.type;
    if (r.teeth !== 3) return 'teeth ' + r.teeth;
    if (r.faces.filter(f => f.kind === 'glazing').length !== 3) return 'glazing faces';
    if (r.eaves.length !== 3 || r.ridges.length !== 3) return 'eaves/ridges';
    return Math.abs(r.pitch - Math.atan(1.8 / 6) * 180 / Math.PI) < 1e-6 || 'pitch';
   }
  },
  {
   params: {},
   inputs: { spec: { ...fallbackSpec(() => 0.5), footprint: [[0, 0], [10, 0], [10, 10], [5, 5], [0, 10]] } },
   expect: o => o.spec.roof.type === 'flat' || 'concave footprint should fall back to the flat roof'
  }
 ]
});
