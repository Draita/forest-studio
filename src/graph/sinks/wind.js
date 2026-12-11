/*
 * sinks/wind.js - bakes legacy.windPlaster into the tree geometry's vertex colours (main.js windCol / windG / windSync, moved here; the copies in main.js go away at integration).
 *
 * apply(outputs, ctx)   re-bakes every tree geometry already in the scene when the plaster strengths changed (windSync)
 * windG(G, bc, sn, plaster)   called by sinks/trees.js right after the variants are grown (the windG call inside builders.trees)
 * dispose()
 *
 * host: host.eachLodGeo(f)  calls f(L) for every o.userData.lod of the tree layers (objs.traverse(m => m.userData.lod))
 *       host.lodReset()     lodKey = ''; lodP = null        host.dirty('scene')
 */
import { hashAny } from '../core/types.js';
import { sstep } from '../../lib/util.js';
import { WIND } from '../../gen/trees.js';
import { cardRime } from '../../gen/frost.js';
import { lodC } from '../../gen/lod.js';
import { pick, windK } from '../lib/legacy.js';

/* wet snow stuck to the windward side of trunks and limbs, rime on the windward sprays, baked from a pristine copy of the vertex colours (raster and path tracer alike) */
export function windCol(g, kind, k, ST, R = 0) {
 const c = g?.attributes.color;
 const kk = k + '|' + R + '|' + ST;
 if (!c || g.userData.wk === kk) return;
 const c0 = (g.userData.c0 ??= c.array.slice());
 const P = g.attributes.position;
 const N = g.attributes.normal;
 const wc = Math.cos(WIND);
 const ws = Math.sin(WIND);
 const top = (g.boundingBox ?? (g.computeBoundingBox(), g.boundingBox)).max.y || 1;
 const bb = g.boundingBox;
 const rad = Math.max(bb.max.x, -bb.min.x, bb.max.z, -bb.min.z) || 1;
 for (let i = 0; i < P.count; i++) {
  const x = P.getX(i);
  const y = P.getY(i) / top;
  const z = P.getZ(i);
  const q = i * 3;
  if (kind) {
   const f = 1 + k * 0.35 * sstep(0.05, 0.7, (x * wc + z * ws) / (Math.hypot(x, z) + 0.02 * top)) * sstep(0.1, 0.6, y);
   const rm = R ? Math.min(0.7, R * 0.6 * cardRime(x, y, z, rad, top)) : 0;
   for (let d = 0; d < 3; d++) {
    const v = c0[q + d] * f;
    c.array[q + d] = v + (1.7 - v) * rm;
   }
  } else {
   const w = Math.min(0.7, k * sstep(0.1, 0.7, N.getX(i) * wc + N.getZ(i) * ws) * sstep(-0.6, 0.1, N.getY(i)) * sstep(0.02, 0.12, y) * (0.55 + 0.45 * Math.sin(((x * 9.1) / top) * 10 + y * 23) * Math.sin(((z * 8.7) / top) * 10 - y * 19)));
   for (let d = 0; d < 3; d++) c.array[q + d] = c0[q + d] + (ST - c0[q + d]) * w;
  }
 }
 c.needsUpdate = true;
 g.userData.wk = kk;
 lodC.delete(g);
}

const K = (p, sn) => windK(p.wd, p.ri, p.fogOn, p.fogDensity, sn);

/* G: [{ b: bark geometry, t: twig geometry, l: leaf geometry }] of one layer, bc: bark base colour (null when a bark map is used), sn: layer snow */
export function windG(G, bc, sn, plaster) {
 if (!plaster) return;
 const [kb, kr, ri] = K(plaster, sn);
 const ST = bc ? 2.3 : 7;
 G.forEach(g => {
  if (g.b) {
   g.b.userData.ws = [0, ST, sn];
   windCol(g.b, 0, kb, ST);
  }
  for (const t of [g.t, g.l])
   if (t) {
    t.userData.ws = [1, 0, sn];
    windCol(t, 1, kr, 0, ri);
   }
 });
}

let last = '';
let seen = false;
export function apply(outputs, ctx) {
 const n = pick(outputs, ctx.graph, 'legacy.windPlaster')[0];
 if (!n) return;
 const p = n.out.plaster;
 const k = hashAny(p);
 const first = !seen;
 seen = true;
 if (k === last) return;
 last = k;
 if (first) return; /* the first apply only records: the layers bake with windG while they are built */
 ctx.host.eachLodGeo(L => {
  const w = L.geo.userData.ws;
  if (!w) return;
  const kk = K(p, w[2]);
  windCol(L.geo, w[0], kk[w[0]], w[1], w[0] ? kk[2] : 0);
  L.G = [L.geo];
 });
 ctx.host.lodReset();
 ctx.host.dirty('scene');
}

export function dispose() {
 last = '';
}
