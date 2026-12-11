/*
 * legacy.erosion - phase 0 wrapper around gen/terrain.js GT.prep (erosion field + stream / river paths).
 * Samples the GT state legacy.terrain prepared (GT.prep runs there); `terrain` (the normalised settings) passes through.
 * GT keeps its module state (erosion grid, stream cells) exactly as today: legacy.terrain reads it through GT.dh / GT.cut, so link
 * this node's `erosion` output into legacy.terrain (order + cache key). The stream / ice MESHES (GT.build) need three.js: sinks/terrain.js applyStreams().
 * Needs the legacy host (GT, createNoise2D, see lib/legacyHost.js); without it the outputs are empty.
 */
import { defineNode } from '../../core/define.js';
import { T, makeCurves } from '../../core/types.js';
import { TiledField } from '../../core/tiles.js';
import { mul } from '../../../lib/util.js';
import { legacyHost } from '../../lib/legacyHost.js';
import { makeTerrain, decodeSculpt, terrainSettings, N1 } from '../../lib/terrainH.js';

export default defineNode({
 id: 'legacy.erosion',
 title: 'Legacy Erosion and Streams',
 domain: 'legacy',
 version: 1,
 cost: 'slow',
 inputs: {
  terrain: T.Any
 },
 outputs: {
  terrain: T.Any,
  erosion: T.Field,
  river: T.Curves
 },
 run(i) {
  const h = legacyHost();
  const Ts = terrainSettings(i.terrain);
  if (!h.GT || !h.createNoise2D) return { terrain: Ts, erosion: T.Field.default, river: T.Curves.default };
  const noise = h.createNoise2D(mul(Ts.seed * 7919));
  const t = makeTerrain(Ts, { noise, SC: decodeSculpt(Ts.sculpt), GT: h.GT, lakeH: h.lakeH });
  /* GT.dh sampled on the 301x301 terrain vertices (what H adds as erosion) */
  const erosion = new TiledField({ nx: N1, nz: N1, x0: -451.5, z0: -451.5, cell: 3, tile: 32 });
  erosion.fill((x, z) => h.GT.dh(x, z));
  erosion.takeDirty();
  /* the river centre line every 4 m (GT.rpts: x, z, normal x, normal z, half width) */
  const pts = h.GT.rpts();
  const river = makeCurves(pts.length ? 1 : 0, pts.length);
  if (pts.length) {
   river.offsets[1] = pts.length;
   const nrm = new Float32Array(pts.length * 2);
   pts.forEach(([x, z, nx, nz, w], k) => {
    river.P[3 * k] = x;
    river.P[3 * k + 2] = z;
    river.radius[k] = w;
    nrm[2 * k] = nx;
    nrm[2 * k + 1] = nz;
   });
   river.attrs.normal = nrm;
  }
  return { terrain: Ts, erosion, river };
 }
});
