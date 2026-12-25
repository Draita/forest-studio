/*
 * legacy.terrain - phase 0 wrapper around terrainField.js (analytic H + sculpt grid + vertex tint) and the grid half of main.js buildTerrain().
 * `settings` is S.terrain. Outputs the same numbers today's buildTerrain produces:
 *   height  Field    H on the 301x301 vertices (cell centres at -450 + 3 i), y of g.userData.base
 *   mesh    Geometry position (xyz, y = H), uv (planar world XZ), index (non-drowned triangles first), attrs.color (tCol), attrs.groups [start, count, material] x 2
 *           normals are left to the sink: carve() recomputes them, as today.
 * Runs GT.prep (erosion field, stream paths) itself first, like buildTerrain: GT keeps module state that H reads (GT.dh / GT.cut), legacy.erosion samples it afterwards.
 * Every S.terrain key is a param of this node (see lib/legacyParams.js); `terrain` outputs the normalised settings the downstream wrappers take.
 * Needs the legacy host (GT, createNoise2D, optional lakeH); without it the outputs are empty.
 */
import { defineNode } from '../../core/define.js';
import { T } from '../../core/types.js';
import { TiledField } from '../../core/tiles.js';
import { mul } from '../../../lib/util.js';
import { legacyHost } from '../../lib/legacyHost.js';
import { paramsOf } from '../../lib/legacyParams.js';
import { WORLD_DEFAULTS } from '../../migrate.js';
import { makeTerrain, decodeSculpt, terrainSettings, N1 } from '../../lib/terrainH.js';

export default defineNode({
 id: 'legacy.terrain',
 title: 'Legacy Terrain',
 domain: 'legacy',
 version: 1,
 cost: 'slow',
 inputs: {
  ...paramsOf('terrain', WORLD_DEFAULTS.terrain)
 },
 outputs: {
  terrain: T.Any,
  height: T.Field,
  mesh: T.Geometry
 },
 run(i) {
  const h = legacyHost();
  const Ts = terrainSettings(i);
  if (!h.GT || !h.createNoise2D) return { terrain: Ts, height: T.Field.default, mesh: T.Geometry.default };
  const noise = h.createNoise2D(mul(Ts.seed * 7919));
  const SC = decodeSculpt(Ts.sculpt);
  h.GT.prep(Ts, noise, makeTerrain(Ts, { noise, SC, GT: h.GT, lakeH: h.lakeH }).Hu);
  const t = makeTerrain(Ts, { noise, SC, GT: h.GT, lakeH: h.lakeH });
  /* PlaneGeometry(900, 900, 300, 300).rotateX(-PI/2): x = 3 ix - 450, z = 3 iz - 450, rows along z */
  const n = N1 * N1;
  const pos = new Float32Array(n * 3);
  const uv = new Float32Array(n * 2);
  for (let iz = 0, p = 0; iz < N1; iz++) {
   for (let ix = 0; ix < N1; ix++, p++) {
    const x = ix * 3 - 450;
    const z = iz * 3 - 450;
    pos[p * 3] = x;
    pos[p * 3 + 1] = t.H(x, z);
    pos[p * 3 + 2] = z;
   }
  }
  const height = new TiledField({ nx: N1, nz: N1, x0: -451.5, z0: -451.5, cell: 3, tile: 32 });
  height.fill((x, z, ix, iz) => pos[(iz * N1 + ix) * 3 + 1]);
  height.takeDirty();
  /* colours read the new grid through Ht = Hg(base) (no bank, no stream ribbon yet), like buildTerrain */
  const Ht = t.Hg(pos);
  const tc = t.tCol(Ht);
  const color = new Float32Array(n * 3);
  for (let p = 0; p < n; p++) {
   const c = tc(pos[p * 3], pos[p * 3 + 2]);
   color[p * 3] = c[0];
   color[p * 3 + 1] = c[1];
   color[p * 3 + 2] = c[2];
   uv[p * 2] = 0.5 + pos[p * 3] / 900;
   uv[p * 2 + 1] = 0.5 - pos[p * 3 + 2] / 900;
  }
  /* triangles as PlaneGeometry orders them; fully drowned ones (all corners below -0.8) go last, in their own group (silt bed material) */
  const A = [];
  const B = [];
  /* no window lake: the ground can dip below -0.8 without any water (macro valley floor), so nothing is a drowned silt bed (as in terrain/mesh.js; this reference had kept the old split) */
  const dry = !Ts.lake;
  const tri = (a, b, c) => (!dry && Math.max(pos[a * 3 + 1], pos[b * 3 + 1], pos[c * 3 + 1]) < -0.8 ? B : A).push(a, b, c);
  for (let iz = 0; iz < 300; iz++) {
   for (let ix = 0; ix < 300; ix++) {
    const a = ix + N1 * iz;
    const b = ix + N1 * (iz + 1);
    const c = ix + 1 + N1 * (iz + 1);
    const d = ix + 1 + N1 * iz;
    tri(a, b, d);
    tri(b, c, d);
   }
  }
  const index = Uint32Array.from(A.concat(B));
  const mesh = {
   position: pos,
   normal: new Float32Array(0),
   uv,
   index,
   attrs: { color, groups: Uint32Array.of(0, A.length, 0, A.length, B.length, 1) }
  };
  return { terrain: Ts, height, mesh };
 }
});
