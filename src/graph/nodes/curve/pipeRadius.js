/*
 * curve/pipeRadius - radius per point.
 *  pipe:  da Vinci pipe model (tips carried above each ring, r = tip * N^e, e set so the base ring gets exactly R0), as growBroad.
 *  taper: excurrent conifer: trunk R0 (1 - y/H)^1.1 with a butt flare, limbs a fraction of the trunk radius where they leave, fast taper, as growConifer.
 * R0 = 0 picks it from the slenderness (height / diameter).
 */
import { defineNode, num, enumOf } from '../../core/define.js';
import { T } from '../../core/types.js';
import { toList, fromList, pipeRadii, treeHeight } from '../../lib/curves.js';

export default defineNode({
 id: 'curve.pipeRadius',
 title: 'Pipe Radius',
 domain: 'curve',
 version: 1,
 cost: 'fast',
 inputs: {
  curves: T.Curves,
  mode: enumOf(['pipe', 'taper'], 'pipe'),
  tip: num(0.0048, { min: 0.0005, max: 0.05, step: 0.0001, unit: 'm' }),
  baseRadius: num(0, { min: 0, max: 2, unit: 'm' }),
  slenderness: num(30, { min: 8, max: 80 }),
  flare: num(0.35, { min: 0, max: 2 }),
  flareHeight: num(0.6, { min: 0.05, max: 3, unit: 'm' }),
  limbRatio: num(0.2, { min: 0.02, max: 0.8 }),
  limbPerMeter: num(0.016, { min: 0, max: 0.1, step: 0.001 }),
  taperExp: num(1.8, { min: 0.5, max: 4 }),
  smooth: num(0, { min: 0, max: 1, step: 0.05 }) /* pipe mode: blend each limb's stepped radius (constant between side branches: a long limb read as a pipe) toward an even base-to-tip taper */
 },
 outputs: { curves: T.Curves },
 run(i) {
  const list = toList(i.curves);
  if (!list.length) return { curves: fromList(list) };
  const H = Math.max(treeHeight(list), 0.1);
  const taper = i.mode === 'taper';
  const R0 = i.baseRadius > 0 ? i.baseRadius : taper ? H / (2 * i.slenderness) : H / (2 * i.slenderness) / 1.2;
  if (!taper) {
   pipeRadii(list, { tip: i.tip, R0, flare: i.flare, flareH: i.flareHeight, smooth: i.smooth ?? 0 });
   return { curves: fromList(list) };
  }
  list.forEach((b, q) => {
   const n = b.pts.length - 1;
   if (b.par < 0 || b.par >= q) {
    /* trunk: steady taper with a butt flare */
    b.rr = b.pts.map(p => R0 * Math.max(0, 1 - p[1] / H) ** 1.1 * (1 + i.flare * 1.6 * Math.exp(-p[1] / Math.max(R0 * 3, i.flareHeight, 0.01))) + i.tip);
    return;
   }
   const par = list[b.par];
   const k = Math.min(par.pts.length - 1, Math.round(b.t * (par.pts.length - 1)));
   const pr = par.rr[k] || R0;
   let L = 0;
   for (let c = 1; c <= n; c++) L += Math.hypot(b.pts[c][0] - b.pts[c - 1][0], b.pts[c][1] - b.pts[c - 1][1], b.pts[c][2] - b.pts[c - 1][2]);
   const rb = Math.min(pr * i.limbRatio, i.tip * 0.6 + L * i.limbPerMeter);
   b.rr = b.pts.map((_, c) => rb * ((1 - c / Math.max(n, 1)) * 0.9 + 0.1) ** i.taperExp * (c ? 1 : 1.5) + i.tip * 0.25);
  });
  return { curves: fromList(list) };
 },
 examples: [{ params: { mode: 'taper' }, expect: o => o.curves.count === 0 || o.curves.radius.every(r => r >= 0) || 'negative radius' }]
});
