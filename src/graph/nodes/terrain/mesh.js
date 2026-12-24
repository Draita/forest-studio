/*
 * terrain.mesh - samples the height Field on the 301x301 terrain grid (3 m cells, -450..450) and builds the render mesh, the grid half of main.js buildTerrain():
 * position (y = height), planar world uv, vertex tint (terrainField.tCol: slopes, patches, the dark silt of the lake bed) and the index with the drowned triangles last.
 * Normals are left to the sink (carve() recomputes them). The three.js geometry, textures and shore skirt stay in sinks/terrain.js.
 *   height  Field     the height sampled on the grid (what legacy.terrain outputs)
 *   mesh    Geometry  position, uv, index (non-drowned first), attrs.color, attrs.groups [start, count, material] x 2
 *   tex     Number    the terrain texture scale slider (S.terrain.tex), read by the sink
 */
import { defineNode, num } from '../../core/define.js';
import { T } from '../../core/types.js';
import { TiledField } from '../../core/tiles.js';
import { asFn } from '../../lib/heightField.js';
import { makeTerrain, decodeSculpt } from '../../lib/terrainH.js';
import { mkNoise, tpOf, N1 } from '../../lib/terrainStages.js';
import { MF, blend } from '../../../macro/field.js';

export default defineNode({
 id: 'terrain.mesh',
 title: 'Terrain Mesh',
 domain: 'terrain',
 version: 1,
 cost: 'slow',
 inputs: {
  height: T.Field,
  tex: num(1, { min: 0.3, max: 1.3, step: 0.01 })
 },
 outputs: {
  height: T.Field,
  mesh: T.Geometry,
  tex: T.Number
 },
 run(i) {
  const tp = tpOf(i.height);
  const noise = mkNoise(tp.seed);
  const H0 = asFn(i.height);
  /* world.on: the final window blend H = M + w (Hdetail - M); the stack below already sits on M' */
  const H = tp.macro && MF.M ? (x, z) => blend(tp, x, z, (a, b) => H0(a, b)) : H0;
  /* only Hg and tCol are used: they read the grid, never H, so the GT stand-in is never called */
  const t = makeTerrain(tp, { noise, SC: decodeSculpt(''), GT: { dh: () => 0, cut: (x, z, h) => h } });
  /* PlaneGeometry(900, 900, 300, 300).rotateX(-PI/2): x = 3 ix - 450, z = 3 iz - 450, rows along z */
  const n = N1 * N1;
  const pos = new Float32Array(n * 3);
  const uv = new Float32Array(n * 2);
  for (let iz = 0, p = 0; iz < N1; iz++) {
   for (let ix = 0; ix < N1; ix++, p++) {
    const x = ix * 3 - 450;
    const z = iz * 3 - 450;
    pos[p * 3] = x;
    pos[p * 3 + 1] = H(x, z);
    pos[p * 3 + 2] = z;
   }
  }
  const height = new TiledField({ nx: N1, nz: N1, x0: -451.5, z0: -451.5, cell: 3, tile: 32 });
  height.fill((x, z, ix, iz) => pos[(iz * N1 + ix) * 3 + 1]);
  height.takeDirty();
  /* colours read the new grid through Ht = Hg(base) (no bank, no stream ribbon yet), like buildTerrain */
  /* Hg of makeTerrain, but the off-grid corners (the border ring reads x +- 3) come from the real height function */
  const Ht = (x, z) => {
   const gx = (x + 450) / 3;
   const gz = (z + 450) / 3;
   const ix = Math.floor(gx);
   const iz = Math.floor(gz);
   const fx = gx - ix;
   const fz = gz - iz;
   /* like makeTerrain's Hg: an index outside the 301 x 301 grid falls back to H (no wrap into the next row) */
   const h = (a, k) => (a < 0 || a >= N1 || k < 0 || k >= N1 ? undefined : pos[(k * N1 + a) * 3 + 1]) ?? H(-450 + a * 3, -450 + k * 3);
   return fx + fz <= 1
    ? h(ix, iz) + (h(ix + 1, iz) - h(ix, iz)) * fx + (h(ix, iz + 1) - h(ix, iz)) * fz
    : h(ix + 1, iz + 1) + (h(ix, iz + 1) - h(ix + 1, iz + 1)) * (1 - fx) + (h(ix + 1, iz) - h(ix + 1, iz + 1)) * (1 - fz);
  };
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
  /* no window lake: the ground can dip below -0.8 without any water (macro valley floor), so nothing is a drowned silt bed (it showed as flat cream patches) */
  const dry = !tp.lake;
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
  return { height, mesh, tex: i.tex };
 }
});
