/*
 * building.roofFlat - flat roof with a parapet (phase 2b, R9 "flat" slot). Original construction, no copied code.
 * Works on any simple outline. Rooftop units are placed separately by building.modernMods.
 *
 * Roof object written to spec.roof (heights relative to the eave level `y0`, metres above spec.base):
 *   { type:'flat', pitch:0, overhang:0, ridgeDir:0, y0, parapet:{ h, t },
 *     faces:[{ kind:'flat'|'parapetOuter'|'parapetInner'|'coping', poly3d:[[x,y,z]..], normal:[x,y,z] }], eaves:[], ridges:[] }
 * `flat` is the deck at y 0, `coping` the parapet top at y h (snow code: deck and coping take snow, parapetInner gets a drift line).
 * buildParapetFlat(footprint, { parapet, thickness }) is exported so roof.js can call it directly.
 */
import { defineNode, num } from '../../../core/define.js';
import { T } from '../../../core/types.js';
import { ensureCCW, inset, edges, topFootprint, floorTops, fallbackSpec } from '../../../lib/modernpoly.js';

const SPEC = T.BuildingSpec || T.Any;

export function buildParapetFlat(footprint, p = {}) {
 const fp = ensureCCW(footprint);
 const h = Math.max(0, p.parapet ?? 0.6);
 const t0 = Math.max(0.05, p.thickness ?? 0.25);
 const inner = h > 0 ? inset(fp, t0) : null;
 const faces = [{ kind: 'flat', poly3d: fp.map(q => [q[0], 0, q[1]]), normal: [0, 1, 0] }];
 if (inner) {
  const eo = edges(fp);
  const ei = edges(inner);
  for (let i = 0; i < fp.length; i++) {
   const a = eo[i].a;
   const b = eo[i].b;
   const c = ei[i].a;
   const d = ei[i].b;
   faces.push({ kind: 'parapetOuter', poly3d: [[a[0], 0, a[1]], [b[0], 0, b[1]], [b[0], h, b[1]], [a[0], h, a[1]]], normal: [eo[i].nx, 0, eo[i].nz] });
   faces.push({ kind: 'parapetInner', poly3d: [[d[0], 0, d[1]], [c[0], 0, c[1]], [c[0], h, c[1]], [d[0], h, d[1]]], normal: [-ei[i].nx, 0, -ei[i].nz] });
   faces.push({ kind: 'coping', poly3d: [[a[0], h, a[1]], [b[0], h, b[1]], [d[0], h, d[1]], [c[0], h, c[1]]], normal: [0, 1, 0] });
  }
 }
 return { type: 'flat', pitch: 0, overhang: 0, ridgeDir: 0, parapet: { h: inner ? h : 0, t: inner ? t0 : 0 }, faces, eaves: [], ridges: [] };
}

export default defineNode({
 id: 'building.roofFlat',
 title: 'Flat Roof + Parapet',
 domain: 'building',
 version: 1,
 cost: 'fast',
 inputs: {
  spec: SPEC,
  parapet: num(0.6, { min: 0, max: 1.4, unit: 'm' }),
  thickness: num(0.25, { min: 0.1, max: 0.6, unit: 'm' })
 },
 outputs: { spec: SPEC },
 run(i, ctx) {
  const s = i.spec || fallbackSpec(ctx.rng);
  const y0 = floorTops(s).pop();
  const roof = buildParapetFlat(topFootprint(s), { parapet: i.parapet, thickness: i.thickness });
  return { spec: { ...s, roof: { ...roof, y0 } } };
 },
 examples: [
  {
   params: { parapet: 0.6, thickness: 0.25 },
   inputs: { spec: { ...fallbackSpec(() => 0.5), footprint: [[-8, -5], [8, -5], [8, 5], [-8, 5]] } },
   expect(o) {
    const r = o.spec.roof;
    const n = (k) => r.faces.filter(f => f.kind === k).length;
    if (n('flat') !== 1 || n('parapetOuter') !== 4 || n('parapetInner') !== 4 || n('coping') !== 4) return 'face counts';
    return r.parapet.h === 0.6 || 'parapet h';
   }
  },
  {
   params: { parapet: 0 },
   expect: o => o.spec.roof.faces.length === 1 || 'no parapet means deck only'
  }
 ]
});
