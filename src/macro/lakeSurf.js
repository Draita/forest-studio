/* Lake surface for the macro chunks (chunkFill.js). Pure. The old rule lifted a vertex to the lake level when one of the 4 lake cells (20 m) around it was a lake and max(m, level) was higher:
   a vertex just outside the lake mask, where the 5 m terrain lies below the level (the outlet, a cut bank), was left in its pit beside a vertex lifted by metres: spikes on the shore, straight
   20 m cell edges, vertical folds. Now a smooth weight w (1 over the lake cells, fading to 0 over about 40 m outside them) blends the ground towards the flat sheet:
   surface = m + w * max(0, level - m). Where the terrain is above the level nothing changes, so the shore is the terrain's own contour; past the mask the sheet ramps down into the ground (a soft bank). */
import { N } from './height.js';
import { sstep } from '../lib/util.js';

const cache = new WeakMap();
/* per 20 m cell: w (0..1) and the level of the lake the weight belongs to */
function field(g) {
 let F = cache.get(g);
 if (F) return F;
 const M = N * N, id = g.lakeId, ind = new Float32Array(M), lv = new Float32Array(M);
 for (let c = 0; c < M; c++) if (id[c] >= 0) (ind[c] = 1, lv[c] = g.lakes[id[c]].level);
 /* the level spreads 4 cells out (a cell takes the highest level among its neighbours, so two lakes never mix their levels) */
 for (let p = 0; p < 4; p++) {
  const o = Float32Array.from(lv);
  for (let j = 1; j < N - 1; j++) for (let i = 1; i < N - 1; i++) { const c = j * N + i; if (!o[c]) o[c] = Math.max(lv[c - 1], lv[c + 1], lv[c - N], lv[c + N], lv[c - N - 1], lv[c - N + 1], lv[c + N - 1], lv[c + N + 1]); }
  lv.set(o);
 }
 /* three 3 x 3 box blurs: about 2.5 cells of falloff */
 let a = ind;
 for (let p = 0; p < 3; p++) {
  const o = new Float32Array(M);
  for (let j = 1; j < N - 1; j++) for (let i = 1; i < N - 1; i++) { const c = j * N + i; o[c] = (a[c - N - 1] + a[c - N] + a[c - N + 1] + a[c - 1] + a[c] + a[c + 1] + a[c + N - 1] + a[c + N] + a[c + N + 1]) / 9; }
  a = o;
 }
 const w = new Float32Array(M);
 for (let c = 0; c < M; c++) w[c] = lv[c] ? sstep(0.04, 0.5, a[c]) : 0;
 return cache.set(g, (F = { w, lv })), F;
}
/* the weight alone at a macro xz (grid g = { lakeId, lakes }) */
export function lakeWeight(g, x, z) {
 const { w } = field(g), u = Math.min(Math.max((x + 5000) / 20, 0), N - 1.001), v = Math.min(Math.max((z + 5000) / 20, 0), N - 1.001), i = u | 0, j = v | 0, fx = u - i, fz = v - j, c = j * N + i;
 return (w[c] * (1 - fx) + w[c + 1] * fx) * (1 - fz) + (w[c + N] * (1 - fx) + w[c + N + 1] * fx) * fz;
}
/* the field at a window xz (bilinear in w, the level of the strongest corner) */
export function lakeAt(E, x, z) {
 const { w, lv } = field(E.grid), gx = x + E.world.wx, gz = z + E.world.wz;
 const u = Math.min(Math.max((gx + 5000) / 20, 0), N - 1.001), v = Math.min(Math.max((gz + 5000) / 20, 0), N - 1.001), i = u | 0, j = v | 0, fx = u - i, fz = v - j, c = j * N + i;
 const k = (w[c] * (1 - fx) + w[c + 1] * fx) * (1 - fz) + (w[c + N] * (1 - fx) + w[c + N + 1] * fx) * fz;
 if (k <= 0) return null;
 return { k, level: Math.max(lv[c], lv[c + 1], lv[c + N], lv[c + N + 1]) - E.world.L0 };
}
/* ONE ground truth: the frozen sheet is part of the height fields themselves (the 20 m grid h and the 5 m grid hf), written once when the grid is made (height.js, after the river beds are cut):
   ground = ground + w * max(0, level - ground), the same blend the chunks used to apply per vertex. Window ground (Ht reads S.M), chunks, tracer, trees, rocks, canopy map and walking all read the sheet.
   The lake beds below it stay in no field (nothing else needs them: the rivers' levels, the water mask and the tree keep-out are made before this). */
export function fillLakes(g) {
 const { w, lv } = field(g), h = g.h;
 for (let c = 0; c < h.length; c++) if (w[c] > 0 && lv[c] > h[c]) h[c] += w[c] * (lv[c] - h[c]);
 const f = g.hf;
 if (!f) return;
 const NF = Math.round(Math.sqrt(f.length)), FC = 2 * 5000 / (NF - 1);
 for (let j = 0; j < NF; j++) {
  const v = Math.min(Math.max(j * FC / 20, 0), N - 1.001), r = v | 0, fz = v - r;
  for (let i = 0; i < NF; i++) {
   const u = Math.min(Math.max(i * FC / 20, 0), N - 1.001), q = u | 0, fx = u - q, c = r * N + q;
   const k = (w[c] * (1 - fx) + w[c + 1] * fx) * (1 - fz) + (w[c + N] * (1 - fx) + w[c + N + 1] * fx) * fz;
   if (k <= 0) continue;
   const lev = Math.max(lv[c], lv[c + 1], lv[c + N], lv[c + N + 1]), p = j * NF + i;
   if (lev > f[p]) f[p] += k * (lev - f[p]);
  }
 }
}
/* the drawn height at (x, z) where the ground is m: the sheet is in the ground now, so this is the ground */
export function lakeSurf(E, x, z, m) {
 return m;
}
/* 0..1 how much of the vertex is ice sheet: the weight, and 0 where the ground (a function, read only inside the weight) stands more than 1.5 m over the level */
export function lakeIce(E, x, z, ground) {
 const a = lakeAt(E, x, z);
 return a ? a.k * (1 - sstep(0, 1.5, ground() - a.level)) : 0;
}
/* The rock detail (S.top = m + detail) stands as lips and pyramids on the rim of a river gully or a lake bank: a gully 8 m wide and 8 m deep leaves the 5 m detail on its edge, a chunk vertex lands on the peak
   and a 3-5 m pyramid stands over the snow. Within 90 m of the water the detail's rise over the macro ground is limited (soft, tanh): 1 m at the water, free from 90 m (steep walls keep their ribs) */
export function bankLimit(E, x, z, m, t) {
 const d = t - m;
 if (d <= 0) return t;
 const wd = E.S.water(x, z);
 if (wd >= 90) return t;
 const cap = 1 + 8 * sstep(30, 90, wd);
 return m + cap * Math.tanh(d / cap);
}
