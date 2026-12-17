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
import { plasterInto } from '../lib/plasterBake.js';
import { lodC } from '../../gen/lod.js';
import { pick, windK } from '../lib/legacy.js';

/* wet snow stuck to the windward side of trunks and limbs, rime on the windward sprays, baked from a pristine copy of the vertex colours (raster and path tracer alike) */
export function windCol(g, kind, k, ST, R = 0) {
 const c = g?.attributes.color;
 const kk = k + '|' + R + '|' + ST;
 if (!c || g.userData.wk === kk) return;
 const c0 = (g.userData.c0 ??= c.array.slice());
 const bb = g.boundingBox ?? (g.computeBoundingBox(), g.boundingBox);
 /* the amounts (k, ST, R) come from atmosphere.windPlaster; the maths is lib/plasterBake.js, the sink only writes the attribute */
 plasterInto(c.array, c0, g.attributes.position.array, g.attributes.normal?.array, kind, k, ST, R, { minX: bb.min.x, maxX: bb.max.x, minY: bb.min.y, maxY: bb.max.y, minZ: bb.min.z, maxZ: bb.max.z });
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
