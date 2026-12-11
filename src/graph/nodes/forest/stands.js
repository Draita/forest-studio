/* forest.stands - the stands the ground layers read: one row set per 'trees' layer, { W: [[x, z, crown, h]] (world metres), con (conifer), sn (layer snow), seed }
   (what nature.js buildLife keeps as ST from o.userData.W / o.userData.wp). Tiny adapter, pure.
   Inputs: `layers` (host / tree layers: already-built { W, con, sn, seed } rows, used as they are: exact crown and height from the grown meshes),
           `scene` (legacy.forest scene: objs [['trees', p, [x, y, z], yaw]] with frozen p.pts rows [x, z, size k, ...] local to the layer).
   From a scene the rows are estimated: world position = layer position + yaw-rotated local point, h = REAL height of the preset x scale x k, crown = 12 % (conifer) / 28 % of h.
   Output `stands`. */
import { defineNode } from '../../core/define.js';
import { T } from '../../core/types.js';
import { REAL, CON } from '../../lib/legacy.js';

export default defineNode({
 id: 'forest.stands',
 title: 'Stands',
 domain: 'forest',
 version: 1,
 cost: 'fast',
 inputs: { layers: T.Any, scene: T.Any },
 outputs: { stands: T.Any },
 examples: [{
  params: {},
  expect: o => Array.isArray(o.stands) && o.stands.length === 0 || 'nothing in, no stands'
 }],
 run(i) {
  if (Array.isArray(i.layers) && i.layers.length) return { stands: i.layers.filter(s => s && s.W).map(s => ({ W: s.W, con: !!s.con, sn: s.sn ?? 0.5, seed: s.seed | 0 })) };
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
    return [cx + t[0] * c + t[1] * s, cz - t[0] * s + t[1] * c, h * (con ? 0.12 : 0.28), h];
   });
   stands.push({ W, con, sn: p.snow ?? 0.5, seed: p.seed | 0 });
  }
  return { stands };
 }
});
