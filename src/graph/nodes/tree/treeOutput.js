/*
 * tree/treeOutput - merge bark, needle, leaf, snow and cone geometry into one tree mesh and give every vertex what a wind shader needs.
 * Per-vertex attrs: pivot (3: root point of the curve the vertex belongs to), level, stiffness (along the curve), phase, part (0 bark, 1 needles, 2 leaves, 3 snow, 4 cones), plus curve and t.
 */
import { defineNode } from '../../core/define.js';
import { T } from '../../core/types.js';
import { toList } from '../../lib/curves.js';

const ok = g => g && g.position && g.position.length >= 3 && g.index && g.index.length >= 3;

export default defineNode({
 id: 'tree.treeOutput',
 title: 'Tree Output',
 domain: 'tree',
 version: 1,
 cost: 'slow',
 inputs: { curves: T.Curves, bark: T.Geometry, needles: T.Geometry, leaves: T.Geometry, snow: T.Geometry, cones: T.Geometry },
 outputs: { geometry: T.Geometry },
 run(i) {
  const parts = [i.bark, i.needles, i.leaves, i.snow, i.cones].filter(ok);
  let nv = 0;
  let ni = 0;
  for (const g of parts) {
   nv += g.position.length / 3;
   ni += g.index.length;
  }
  const list = toList(i.curves);
  const A = k => new Float32Array(nv * k);
  const out = { position: new Float32Array(nv * 3), normal: new Float32Array(nv * 3), uv: new Float32Array(nv * 2), index: new Uint32Array(ni), attrs: { pivot: A(3), level: A(1), stiffness: A(1), phase: A(1), part: A(1), curve: A(1), t: A(1) } };
  let v = 0;
  let o = 0;
  for (const g of parts) {
   const n = g.position.length / 3;
   out.position.set(g.position, 3 * v);
   if (g.normal.length === 3 * n) out.normal.set(g.normal, 3 * v);
   if (g.uv.length === 2 * n) out.uv.set(g.uv, 2 * v);
   for (let k = 0; k < g.index.length; k++) out.index[o + k] = g.index[k] + v;
   const ca = g.attrs && g.attrs.curve;
   const ta = g.attrs && g.attrs.t;
   const pa = g.attrs && g.attrs.part;
   for (let k = 0; k < n; k++) {
    const q = v + k;
    const c = ca ? Math.round(ca[k]) : -1;
    const b = list[c];
    const t = ta ? ta[k] : 0;
    out.attrs.curve[q] = c;
    out.attrs.t[q] = t;
    out.attrs.part[q] = pa ? pa[k] : 0;
    if (!b) continue;
    const p0 = b.pts[0] || [0, 0, 0];
    out.attrs.pivot.set(p0, 3 * q);
    out.attrs.level[q] = b.at.level || 0;
    out.attrs.phase[q] = b.at.phase || 0;
    const st = b.pa.stiffness;
    if (st && st.length) {
     const f = Math.min(1, Math.max(0, t)) * (st.length - 1);
     const a = Math.floor(f);
     out.attrs.stiffness[q] = st[a] + ((st[Math.min(a + 1, st.length - 1)] - st[a]) * (f - a));
    } else out.attrs.stiffness[q] = 1;
   }
   v += n;
   o += g.index.length;
  }
  return { geometry: out };
 }
});
