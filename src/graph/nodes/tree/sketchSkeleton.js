/*
 * tree/sketchSkeleton - a drawn Stroke becomes the tree skeleton: the first stroke is the trunk (level 0), further strokes in stroke.strokes are branches hung on the nearest point of the trunk.
 * Strokes are smoothed (Catmull-Rom, then even spacing) with the same code as the sketch tool. Stroke shape: { pts:[[x,y,z]..], strokes:[{pts}] }.
 */
import { defineNode, num } from '../../core/define.js';
import { T } from '../../core/types.js';
import { stroke } from '../../core/define.js';
import { fromList, smooth, arc, treeHeight } from '../../lib/curves.js';

const clean = P => (Array.isArray(P) ? P.filter(p => Array.isArray(p) && p.length >= 3 && p.every(Number.isFinite)).map(p => [p[0], p[1], p[2]]) : []);

export default defineNode({
 id: 'tree.sketchSkeleton',
 title: 'Sketch Skeleton',
 domain: 'tree',
 version: 1,
 cost: 'fast',
 inputs: {
  stroke: stroke(),
  step: num(0.3, { min: 0.05, max: 2, unit: 'm' })
 },
 outputs: { curves: T.Curves },
 run(i) {
  const s = i.stroke || {};
  const all = [clean(s.pts), ...(Array.isArray(s.strokes) ? s.strokes.map(q => clean(q && q.pts)) : [])].filter(P => P.length >= 2);
  const list = all.map((P, q) => ({ pts: smooth(P, i.step), rr: [], par: -1, t: 0, at: { level: q ? 1 : 0, age: 0 }, pa: {} }));
  const H = treeHeight(list);
  list.forEach((b, q) => {
   b.rr = b.pts.map(() => 0);
   b.at.height = H;
   if (!q) return;
   const T0 = list[0];
   const S = arc(T0.pts);
   let best = 0;
   let bd = Infinity;
   T0.pts.forEach((p, k) => {
    const d = Math.hypot(p[0] - b.pts[0][0], p[1] - b.pts[0][1], p[2] - b.pts[0][2]);
    if (d < bd) {
     bd = d;
     best = k;
    }
   });
   b.par = 0;
   b.t = S[best] / (S[S.length - 1] || 1);
  });
  return { curves: fromList(list) };
 },
 examples: [{ params: {}, expect: o => (o.curves.count === 0 ? true : 'empty stroke gives no curves') }]
});
