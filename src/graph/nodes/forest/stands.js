/* forest.stands - the stands the ground layers read: one row set per 'trees' layer, { W: [[x, z, crown, h]] (world metres), con (conifer), sn (layer snow), seed }
   (what nature.js buildLife keeps as ST from o.userData.W / o.userData.wp). Tiny adapter, pure.
   Inputs: `layers` (host / tree layers: already-built { W, con, sn, seed } rows, used as they are: exact crown and height from the grown meshes),
           `points` (forest.generate stands Points: r, h, con per tree, preferred), `scene` (legacy.forest scene: objs [['trees', p, [x, y, z], yaw]] with frozen p.pts rows [x, z, size k, ...] local to the layer).
   From a scene the rows are estimated: world position = layer position + yaw-rotated local point, h = REAL height of the preset x scale x k, crown = CROWN.stands x h (12 % conifer / 28 %;
   forest.generate's own estimate uses 17 / 26 %, both kept in gen/forestSpecies.json).
   Output `stands`. */
import { defineNode } from '../../core/define.js';
import { T } from '../../core/types.js';
import { REAL, CON } from '../../lib/legacy.js';
import { legacyHost } from '../../lib/legacyHost.js';
import { CROWN } from '../../../gen/forest.js';

export default defineNode({
 id: 'forest.stands',
 title: 'Stands',
 domain: 'forest',
 version: 1,
 cost: 'fast',
 inputs: { layers: T.Any, scene: T.Any, points: T.Points },
 outputs: { stands: T.Any },
 examples: [{
  params: {},
  expect: o => Array.isArray(o.stands) && o.stands.length === 0 || 'nothing in, no stands'
 }],
 run(i) {
  /* the editor's grown trees: the host hands in their rows (nature.js lifeRows) when nothing is linked */
  const L = Array.isArray(i.layers) && i.layers.length ? i.layers : legacyHost().stands?.();
  if (Array.isArray(L) && L.length) return { stands: L.filter(s => s && s.W).map(s => ({ W: s.W, con: !!s.con, sn: s.sn ?? 0.5, seed: s.seed | 0 })) };
  /* forest.generate's stands Points (attrs r, h, con): one source with the plants chain; grouped into a conifer and a broadleaf row set */
  if (i.points?.n) {
   const q = i.points;
   const sn = (i.scene?.objs ?? []).find(o => o[0] === 'trees')?.[1]?.snow ?? 0.5;
   const out = [];
   for (const con of [1, 0]) {
    const W = [];
    for (let k = 0; k < q.n; k++) if (((q.attrs.con?.[k] ?? 0) > 0.5 ? 1 : 0) === con) W.push([q.P[3 * k], q.P[3 * k + 2], q.attrs.r?.[k] ?? 2, q.attrs.h?.[k] ?? 10]);
    if (W.length) out.push({ W, con: !!con, sn, seed: 0 });
   }
   return { stands: out };
  }
  const stands = [];
  for (const o of i.scene?.objs ?? []) {
   const [kind, p, pos, yaw] = o;
   if (kind !== 'trees' || !p?.pts?.length) continue;
   const cx = pos?.[0] ?? 0;
   const cz = pos?.[2] ?? 0;
   const c = Math.cos(yaw || 0);
   const s = Math.sin(yaw || 0);
   const con = CON(p.preset || '');
   const real = (REAL[p.preset] ?? 12) * (p.scale ?? 1);
   const W = p.pts.map(t => {
    const h = real * (t[2] ?? 1);
    return [cx + t[0] * c + t[1] * s, cz - t[0] * s + t[1] * c, h * (con ? CROWN.stands.conifer : CROWN.stands.broadleaf), h];
   });
   stands.push({ W, con, sn: p.snow ?? 0.5, seed: p.seed | 0 });
  }
  return { stands };
 }
});
