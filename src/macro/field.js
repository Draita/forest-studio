/* Macro field hook (plan 'How the heights combine'). Pure: no three.js, no DOM. world.js fills MF when a macro grid is ready and world.on is set;
   every height path (terrainH makeTerrain, terrainStages terrain.noise / terrain.mesh, erode hv) reads it. With MF.M null nothing changes (byte-identical). */
import { sstep } from '../lib/util.js';
import { vn } from './height.js';
import { detailH, gulleyH } from './detail.js';
import LOOK from './presets/look.json' with { type: 'json' };
import { EXT } from './rivers.js';

/* M(x, z) = M' (macro height minus L0, window coordinates); key identifies grid + window for cache keys; ver bumps on each rebuild; lyr = layer inputs for tCol */
export const MF = { M: null, key: '', ver: 0, lyr: null, riv: null, bank: null }; /* bank(x, z) 0..1: how much of the rock detail the window ground keeps beside a macro river (set by the river carve, gen/terrain.js / graph/lib/erode.js; null = 1) */

/* plan 3b: with world.on the window runs no auto-streams, only the macro river handed in (MF.riv = rivers.js windowRiver: a course ending on the +-450 edge).
   Returns the terrain params the window river code should use (its riverPath, width, the 450 clamp), or null when there is nothing to carve. */
export const riverT = T => (T.macro && MF.M ? (MF.riv ? { ...T, stream: false, river: true, riverPath: MF.riv.path, riverW: Math.min(30, Math.max(4, MF.riv.w)), riverWE: MF.riv.we, riverLim: 450 + EXT, riverEdge: true, riverMore: MF.rivs ?? [] } : null) : T);

/* 1 inside |x|,|z| < 400, 0 beyond 450 */
export const blendW = (x, z) => 1 - sstep(400, 450, Math.max(Math.abs(x), Math.abs(z)));

/* final window blend H = M + w (Hdetail - M); the detail function is only evaluated where w > 0 */
export const blend = (T, x, z, hd) => {
  const m = flatLake(T, x, z, MF.M(x, z)), w = blendW(x, z);
  const e = 4, gx = (MF.M(x + e, z) - MF.M(x - e, z)) / 8, gz = (MF.M(x, z + e) - MF.M(x, z - e)) / 8;
  let dt = detailH(x, z, m, Math.hypot(gx, gz), T.seed | 0, gx, gz, 8, 0.6, (px, pz) => [(MF.M(px + 8, pz) - MF.M(px - 8, pz)) / 16, (MF.M(px, pz + 8) - MF.M(px, pz - 8)) / 16]); /* the macro rock detail carries into the window so faces there are ribbed too */
  const gm = (px, pz) => [(MF.M(px + 8, pz) - MF.M(px - 8, pz)) / 16, (MF.M(px, pz + 8) - MF.M(px, pz - 8)) / 16];
  const dm = detailH(x, z, m, Math.hypot(gx, gz), (T.seed | 0) + 5, gx, gz, 8, 1, gm, 120, 30, 0.08, 0.4); /* 50-170 m spurs and gullies on the gentle slopes the rock detail skips (the foreground was one smooth pillow) */
  /* on gentle ground the spurs and gullies stay within about 4 m of M (they were up to 15 m: round pillows 10 m over the macro ground at the window); steeper ground keeps them whole */
  const gen = 1 - sstep(.9, 1.2, Math.hypot(gx, gz)), dmc = dm + gen * (2 * Math.tanh(dm / 2) - dm); /* snow ground (under 42 degrees) stays within about 3 m of M (spurs 2 m, gullies 3 m): the world's chunks do not carry this term, and above 4 m it stood as 12-17 m humps with 70 degree walls on the valley sides (K export, (-6,-222)); only faces steeper than 50 degrees (rock) keep it whole */
  dt += dmc + gulleyH(x, z, Math.hypot(gx, gz), (T.seed | 0) + 11, gm, 50, 3);
  if (w <= 0) return m;
  /* beside a macro river the rock detail fades out towards the bank: the carve's 35 degree slump from the water edge is the bank, and detail added on top of it stood up as a 2-6 m wall (the cut cube at the K bend) */
  const rb = MF.bank ? MF.bank(x, z) : 1;
  if (rb < 1) dt *= rb;
  const sl = Math.hypot(gx, gz), hv = hd(x, z, m) + dt, sd = T.seed | 0, ex = windowShape(x, z, m, hv, sl, gx, gz, sd) * rb;
  return w >= 1 ? hv + ex : m + w * (hv + ex - m);
};

/* extra window shape (all on the final height): arete sharpening of convex crests above the treeline, soft 2-4 m benches on 0.25-0.55 slopes (a monotonic stair of the height: no new pits),
   and talus aprons (a concave raise) on the flatter ground below steep faces */
function windowShape(x, z, m, hv, sl, gx, gz, sd) {
  const L = MF.lyr; if (!L) return 0;
  let r = 0;
  const cv = m - (MF.M(x + 24, z) + MF.M(x - 24, z) + MF.M(x, z + 24) + MF.M(x, z - 24)) / 4;
  if (cv > 0) r += Math.min(10, 1.3 * cv * sstep(L.treeline, L.treeline + 150, m + L.L0));
  const bt = 0; /* benches off: 2-4 m steps on the 3 m mesh read as faceted low-poly shading */
  if (bt > 0) { const st = 2 + 2 * vn(x / 200, z / 200, sd + 31), ph = hv / st, f = ph - Math.floor(ph); r += bt * 0.3 * st * (Math.floor(ph) + sstep(0, 1, f) - ph); }
  return r;
}

/* M' under the window lake disc (+ 30 m margin) is flattened to the water level 0 */
export const flatLake = (T, x, z, m) => (T.lake ? m * sstep(T.lakeR, T.lakeR + 30, Math.hypot(x - T.lakeX, z - T.lakeZ)) : m);

/* ---- shared ground layers (macro vertex tint and window tCol use the same function) ----
   alt = true altitude (M' + L0), slope = |grad h| (tan), expo = wind exposure 0 sheltered .. 1 exposed/neutral, n = a 0..1 patch noise.
   Colours are the multipliers of the snow material (window tCol ~1.0 on snow), in presets/look.json. */
export const LAYER = LOOK.layer;
/* sc = scree 0..1 (masks.scree), sw = strata wobble in m (strataW): G15 rubble tint below cliffs, horizontal rock bands on faces over ~40 deg */
export function layerCol(alt, slope, expo, n, L, sc = 0, sw = 0) {
  const tl = L.treeline, sl = L.snowline - 220 * (1 - expo), cover = L.cover;
  /* wind-scoured crests (windward, from 200 m below the treeline up) and faces steeper than ~40 deg (slope 0.84) hold no snow, even in winter: bare rock and scree */
  const crest = sstep(0.85, 1, expo) * sstep(tl - 200, tl, alt) * sstep(0.25, 0.5, slope);
  const shed = sstep(0.72, 0.98, slope);
  const rock = Math.max(sstep(LAYER.rockSlope[0], LAYER.rockSlope[1], slope), crest);
  const tree = (1 - sstep(tl - 60, tl + 40, alt)) * sstep(0.35 - 0.3 * cover, 0.65 - 0.3 * cover, n);
  /* lee slopes hold more snow (G6): the snowline drops up to 220 m and the cover is x1.3 where expo = 0; neutral (x1) on open ground, expo = 1 */
  const snow = Math.min(1, sstep(sl - 120, sl + 40, alt) * (1.3 - 0.3 * expo)) * (1 - crest) * (1 - shed);
  const ST = LAYER.strata, band = 1 + ST.amp * sstep(ST.slope[0], ST.slope[1], slope) * (Math.sin((alt + sw) * 2 * Math.PI / ST.period) * 0.7 + Math.sin((alt + 0.6 * sw) * 2 * Math.PI / (ST.period * 0.37)) * 0.3), scr = Math.min(1, sc) * 0.7 * (1 - 0.6 * snow);
  const o = [0, 0, 0];
  for (let i = 0; i < 3; i++) {
    const g = LAYER.meadow[i] + (LAYER.forest[i] - LAYER.meadow[i]) * tree;
    const s = g + (LAYER.snow[i] - g) * snow;
    const r = s + (LAYER.rock[i] * band - s) * rock * (1 - 0.7 * snow * (1 - crest));
    o[i] = r + (LAYER.scree[i] - r) * scr;
  }
  return o;
}
/* strata wobble (m) at a window xz: the bands tilt and pinch over ~90 m */
export const strataW = (x, z) => LAYER.strata.wobble * (vn(x / 90, z / 90, 93) - 0.5 + 0.5 * (vn(x / 23 + 2, z / 23, 94) - 0.5));
/* patch noise 0..1 of the layer function, in window coordinates (the same at a window vertex and a macro vertex) */
export const layerN = (x, z) => vn(x / 160, z / 160, 91) * 0.7 + vn(x / 40 + 5, z / 40, 92) * 0.3;
