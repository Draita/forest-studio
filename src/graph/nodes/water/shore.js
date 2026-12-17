/*
 * water.shore - the round lake's surface: the plane's place and the exact material numbers buildTerrain feeds waterMat.userData (mirror -> colour, roughness, ripple),
 * and the reed count of its bank. The lake itself (on / position / size) comes from the upstream terrain.noise. The meshes, materials and shore skirt stay in
 * water.js / sinks/water.js. Sliders and ranges are today's S.terrain ones (state.js LIM).
 *   lake   Volume  items[0] = { kind:'lake', visible, x, z, y, radius, segments, color, roughness, ripple, mirror }   (radius = lakeR * 1.22)
 *   reeds  Number  the reed count slider (S.terrain.reeds)
 */
import { defineNode, num, int } from '../../core/define.js';
import { T } from '../../core/types.js';
import { tpOf } from '../../lib/terrainStages.js';

export default defineNode({
 id: 'water.shore',
 title: 'Lake Surface and Shore',
 domain: 'water',
 version: 1,
 cost: 'fast',
 inputs: {
  height: T.Field,
  mirror: num(0.7, { min: 0.3, max: 1, step: 0.01 }),
  ripples: num(0.25, { min: 0, max: 0.8, step: 0.01 }),
  reeds: int(150, { min: 0, max: 400 })
 },
 outputs: {
  lake: T.Volume,
  reeds: T.Number
 },
 run(i) {
  const tp = tpOf(i.height);
  const item = {
   kind: 'lake',
   visible: !!tp.lake,
   x: tp.lakeX,
   z: tp.lakeZ,
   y: -0.8,
   radius: tp.lakeR * 1.22,
   segments: 128,
   color: 0.06 + (1 - i.mirror) * 0.12,
   roughness: 0.004 + (1 - i.mirror) ** 1.5 * 0.3,
   ripple: i.ripples * 0.2 * (1.2 - 0.8 * i.mirror) ** 2,
   mirror: i.mirror
  };
  return { lake: { items: [item] }, reeds: i.reeds };
 }
});
