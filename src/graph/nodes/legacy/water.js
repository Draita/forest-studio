/*
 * legacy.water - phase 0 wrapper around water.js / the water part of main.js buildTerrain().
 * Pure data only: the round lake's plane and material numbers (the exact formulas buildTerrain feeds waterMat.userData), and the painted-lake
 * masks decoded from S.terrain.water / S.terrain.frozen (water.js lkDec). The meshes, materials, shore skirt and ice sheets stay in water.js
 * (three.js, reads S) and are driven by sinks/water.js.
 *   lake   Volume  items[0] = { kind:'lake', visible, x, z, y, radius, segments, color, roughness, ripple, mirror }   (radius = lakeR * 1.22)
 *   mask   Field   painted water mask on the 301x301 vertices (0 / 1, run-length decoded)
 *   ice    Field   painted ice masks, two layers of 301 rows (rows 0..300 and 301..601)
 * `terrain` is the normalised S.terrain legacy.terrain / legacy.erosion pass on.
 */
import { defineNode } from '../../core/define.js';
import { T } from '../../core/types.js';
import { TiledField } from '../../core/tiles.js';
import { terrainSettings, N1 } from '../../lib/terrainH.js';

const NN = N1 * N1;
/* water.js lkDec: zero runs are stored as (0, count) */
const lkDec = (t, n) => {
 const u = new Float32Array(n);
 if (!t) return u;
 const b = atob(t);
 for (let i = 0, j = 0; i < b.length && j < n; i++) {
  const v = b.charCodeAt(i);
  if (v) u[j++] = v;
  else j += b.charCodeAt(++i);
 }
 return u;
};
const mask = (data, nz) => TiledField.fromFlat(data, { nx: N1, nz, x0: -451.5, z0: -451.5, cell: 3, tile: 32 });

export default defineNode({
 id: 'legacy.water',
 title: 'Legacy Water',
 domain: 'legacy',
 version: 1,
 cost: 'fast',
 inputs: {
  terrain: T.Any
 },
 outputs: {
  lake: T.Volume,
  mask: T.Field,
  ice: T.Field
 },
 run(i) {
  const Ts = terrainSettings(i.terrain);
  const item = {
   kind: 'lake',
   visible: !!Ts.lake,
   x: Ts.lakeX,
   z: Ts.lakeZ,
   y: -0.8,
   radius: Ts.lakeR * 1.22,
   segments: 128,
   color: 0.06 + (1 - Ts.mirror) * 0.12,
   roughness: 0.004 + (1 - Ts.mirror) ** 1.5 * 0.3,
   ripple: Ts.ripples * 0.2 * (1.2 - 0.8 * Ts.mirror) ** 2,
   mirror: Ts.mirror
  };
  return { lake: { items: [item] }, mask: mask(lkDec(Ts.water, NN), N1), ice: mask(lkDec(Ts.frozen, NN * 2), N1 * 2) };
 }
});
