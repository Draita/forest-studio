/* One macro chunk into caller arrays (chunks.js fillChunk, chunkWorker.js). Pure: no three.js, no DOM, so a worker can run it.
   E = { S: sampler, grid, world: { wx, wz, L0 }, lyr: MF.lyr, Ht }. Ht is the editable window ground (main thread only): without it a chunk must stay clear of the window (inWindow). */
import { buildChunk, NC } from './chunkgrid.js';
import { COARSE } from './sample.js';
import { N, HALF, CELL } from './height.js';
import { lakeSurf, lakeIce, bankLimit } from './lakeSurf.js';
import LOOK from './presets/look.json' with { type: 'json' };

const ICE = LOOK.ice;
/* lakes (grid.lakes and grid.lakeId per cell, water grid 0 inside lakes and on rivers): the lake level under (x, z), or null; river cells by the outlet stay at their own height */
export function lakeLevel(E, x, z) {
 const w = E.world;
 const gx = x + w.wx;
 const gz = z + w.wz;
 if (E.S.water(x, z) > 0.5) return null;
 const id = E.grid.lakeId;
 const u = Math.min(Math.max((gx + HALF) / CELL, 0), N - 1.001);
 const v = Math.min(Math.max((gz + HALF) / CELL, 0), N - 1.001);
 const c = (v | 0) * N + (u | 0);
 const l = Math.max(id[c], id[c + 1], id[c + N], id[c + N + 1]);
 return l >= 0 ? E.grid.lakes[l].level - w.L0 : null;
}
/* does the chunk read the window ground? Its samples reach c + 24 m (layer slope) past its edge */
export const inWindow = c => {
 const p = c.size / 32 + 30;
 return c.x0 - p < 450 && c.x0 + c.size + p > -450 && c.z0 - p < 450 && c.z0 + c.size + p > -450;
};
const noHt = () => { throw new Error('chunk reads the window ground without Ht'); };
/* nowin: placeholders only (the coarse cover): the window ground is taken as not there (the macro height itself) */
export function fillMacro(E, c, o, nowin) {
 const { S } = E, dtl = c.size <= 640, dres = c.size / 32;
 const Ht = nowin ? () => Infinity : E.Ht || noHt;
 const Mice = (x, z) => {
  const m = dres > COARSE ? S.Mc(x, z) : S.M(x, z); /* cells of 6.5 m and more read the low-passed grid (no top, side, top, side on a one-cell crest) */
  const d = Math.max(Math.abs(x), Math.abs(z));
  /* under the window the macro lies 3 m below the window ground, so depth hides it: no discard (a discarded macro fragment left a sky-coloured hole over window crests) */
  if (d < 450) return Math.min(m, Ht(x, z) - 3);
  const ls = lakeSurf(E, x, z, m);
  if (ls !== m) return ls;
  /* near chunks (<= 160 m): 5 m rock detail on steep faces, faded in over 450-520 m so it meets the window edge */
  return dtl ? bankLimit(E, x, z, m, S.top(x, z, dres)) : m;
 };
 Mice.base = (x, z) => {
  const m = S.M(x, z), d = Math.max(Math.abs(x), Math.abs(z));
  if (d < 450) return Math.min(m, Ht(x, z) - 3);
  return lakeSurf(E, x, z, m);
 };
 const r = buildChunk(Mice, E.lyr, c.x0, c.z0, c.size, o);
 const { pos, col } = o;
 for (let p = 0; p < NC * NC; p++) {
  const x = pos[p * 3];
  const z = pos[p * 3 + 2];
  if (Math.max(Math.abs(x), Math.abs(z)) < 450) continue;
  const ik = lakeIce(E, x, z, () => (dres > COARSE ? S.Mc(x, z) : S.M(x, z)));
  if (ik > 0) for (let i = 0; i < 3; i++) col[p * 3 + i] += (ICE[i] - col[p * 3 + i]) * ik;
  else if (S.flow(x, z) >= 400) for (let i = 0; i < 3; i++) col[p * 3 + i] *= LOOK.river;
 }
 return r;
}
