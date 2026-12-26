/* The far stands, pure part (no three.js, no DOM; Node and worker): past the reach of the single trees the forest of the 10 km map stands on cards, each the picture of a small GROUP of trees (farStands.js draws them).
   Here: which groups there are, where their cards stand, how a card is packed, which of them are drawn from a camera. Settings: presets/lod.json `stands`. */
import { mul } from '../lib/util.js';
import { CM, CRN } from './canopy.js';
import { vn } from '../gen/forest.js';
import LOD from './presets/lod.json' with { type: 'json' };
import CR from './presets/crowns.json' with { type: 'json' };

export const SD = LOD.stands;
const { cell: CELL, tile: TILE } = SD;
export const NT = Math.ceil((2 * CM.HALF) / TILE); /* tiles a side */
const SUB = [3, 2], /* places in a cell, across and down: at most one card each */
 SHAPES = [[0, 1, 17, 17], [3, 6, 9]]; /* the tree shapes of a group (trees.js): spruces, broadleaf trees */

/* ---- the groups. A frame of the atlas is FRAME.w x FRAME.h m, the ground line FRAME.y m over its lower edge. A tree: x m across, z m toward the viewer, h m high, dy m of uneven ground, s its shape, yaw. Tops of unlike height on purpose:
   a stand is known by its ragged row of points */
export const FRAME = { w: 32, h: 40, y: 8 };
const group = (seed, con, brd, wide, lo, hi) => {
 const r = mul(seed), n = con + brd, out = [];
 for (let i = 0; i < n; i++) {
  /* across: one tree in each of n strips, the strips taken in a jumbled order in depth */
  const x = ((i + 0.15 + 0.7 * r()) / n - 0.5) * 2 * wide, broad = (i * 7 + seed) % n < brd, side = Math.abs(x) / wide;
  const h = broad ? 11 + 7 * r() : lo + (hi - lo) * r() ** 1.2 * (1 - 0.45 * side * side);
  const list = SHAPES[broad ? 1 : 0];
  out.push({ x, z: (r() - 0.5) * 2 * SD.deep, h, dy: (r() - 0.5) * 1.2, s: list[Math.floor(r() * list.length)], yaw: r() * Math.PI * 2 });
 }
 return out.sort((a, b) => a.z - b.z); /* back to front */
};
/* 0-2 closed spruce stands, 4 mixed, 5 broadleaf; 3, 6, 7 a few slim trees apart from each other, for thin cover and the woods' edges (7 with broadleaf trees) */
export const GROUPS = [group(3, 17, 0, 12, 13, 29), group(11, 16, 0, 12, 12, 28), group(23, 19, 0, 12, 10, 26), group(37, 3, 0, 11, 12, 30), group(41, 7, 8, 12, 12, 26), group(59, 2, 7, 10, 12, 20), group(71, 3, 0, 11, 13, 31), group(83, 1, 2, 10, 17, 28)];
/* the ground the crowns of a group cover from straight above, m2, as canopy.js counts a tree */
export const AREA = GROUPS.map(g => g.reduce((a, t) => a + CRN[t.s][0] * t.h * t.h, 0));
/* the broadleaf trees' part of that */
const BROAD = GROUPS.map((g, v) => g.reduce((a, t) => a + (t.s >= 3 && t.s < 15 ? CRN[t.s][0] * t.h * t.h : 0), 0) / g.reduce((a, t) => a + CRN[t.s][0] * t.h * t.h, 0));
/* the part of its frame a group fills: [half its width, its top] in shares of the frame. A card is no larger than that, the rest of the frame would only be discarded pixels (macro-farstands-check `outside the card`) */
export const BOX = GROUPS.map(g => [
 Math.min(0.5, Math.max(...g.map(t => Math.abs(t.x) + 1.15 * t.h * Math.max(...CR.shapes[t.s].w) + 1.2)) / FRAME.w),
 Math.min(1, (FRAME.y + Math.max(...g.map(t => t.h * 1.02 + t.dy)) + 0.4) / FRAME.h)
]);
/* the elevations of the atlas' frames, degrees */
export const ELEV = [0, 25, 55];

/* ---- the picture of a group, one row of the atlas (elevation ELEV[e]): its trees from back to front, each as triangles in metres on the frame (0, 0 = its lower left corner). farStands.js draws them on the graphics card, tools/graph/standCards.mjs on the processor.
   A tree is two things. Its MASS: the crown its shape has (crowns.json, the same that the cover map counts), as ragged tiers without a hole in them. And over it the tree itself, as it was baked. The grown pines are open: a stem, a few boughs and the sky between. In a stand that sky is
   the dark of the trees behind, so a group of such trees alone came out as a third snow and two thirds twigs, and in the distance as pale smoke.
   bake(s): { U: { hc, Rw, R, yc }, kd } of the impostor a shape is drawn from, or null: only the mass. near: the baked frames [i, j] round this elevation, HG frames a side.
   Per corner: pos 2, uv 2, tint 1 (light tops, dark feet and gaps, a tone per tree), nrm 3 (0..1, the mass' own), mass 1 (1 = the mass, in the bake's mean colour). Returns [{ bake, s, pos, uv, tint, nrm, mass, idx }] */
const wide = (s, v) => {
 const w = CR.shapes[s].w, a = Math.min(9, Math.max(0, v * 10 - 0.5)), i = a | 0;
 return w[i] + ((w[i + 1] ?? 0) - w[i]) * (a - i);
};
/* the mass' colour in shares of the bake's mean: that holds stems and snow, the inside of a stand is needles */
export const MASS_HUE = [0.84, 0.97, 0.93];
export function groupTrees(v, e, { bake, near, HG }) {
 const el = (ELEV[e] * Math.PI) / 180, ce = Math.cos(el), se = Math.sin(el), M = SD.mass, r = mul(v * 131 + 5);
 return GROUPS[v].map(t => {
  const B = bake(t.s), kd = B?.kd ?? (t.s >= 3 && t.s < 15 ? 1 : 0), s = kd ? t.s : t.s === 0 || t.s === 1 ? t.s : 17, o = { bake: B, s: t.s, pos: [], uv: [], tint: [], nrm: [], mass: [], idx: [] },
   cx = FRAME.w / 2 + t.x, y0 = FRAME.y + t.dy * ce - t.z * se,
   /* the trees at the back stand in the shade of those before them */
   d = (1 - M.back + (M.back * (t.z / SD.deep + 1)) / 2) * (1 + M.tone * (2 * r() - 1)),
   put = (x, y, u, w, tint, n, m) => (o.pos.push(x, y), o.uv.push(u, w), o.tint.push(tint), o.nrm.push(...n.map(q => q * 0.5 + 0.5)), o.mass.push(m)) && o.pos.length / 2 - 1;
  if (!kd || !B) {
   const slim = GROUPS[v].length < 5 ? M.slim : 1;
   const N = Math.min(14, Math.max(5, Math.round(t.h / M.tier))), K = 14;
   for (let i = 0; i < N; i++) {
    const q = i / N, w = wide(s, q + 0.5 / N) * t.h * M.wide * slim * (0.8 + 0.4 * r()) * (0.5 + 0.5 * ss(0, 0.4, q)); /* narrower at the foot: a stand is no hedge */
    if (w < 0.45) continue; /* the bare stem */
    const y = y0 + (q + 0.05 * (1 - q)) * t.h * ce, H = (t.h / N) * ce, lit = d * (M.foot + (M.top - M.foot) * q), mid = put(cx, y + H * (i === N - 1 ? 1.15 : 1.9), 0, 0, lit * M.gap, [0, 0.35 * ce, 0.9], 1);
    for (let k = 0; k < K; k++) {
     const a = (k / K) * Math.PI * 2, c = Math.cos(a), f = Math.sin(a), jag = 0.68 + 0.5 * r(); /* f: -1 = toward the viewer */
     put(cx + c * w * jag, y + f * w * jag * se - H * (0.15 + 0.7 * r()), 0, 0, lit, [c * 0.8, 0.35 * ce - 0.45 * se, 0.45], 1);
    }
    for (let k = 0; k < K; k++) o.idx.push(mid, mid + 1 + k, mid + 1 + ((k + 1) % K));
   }
  }
  if (B) {
   const { U } = B, S = t.h / U.hc.value, X = U.Rw.value * S, Y = U.R.value * S, yc = y0 + U.yc.value * S * ce, [i, j] = near[Math.floor((t.yaw / (Math.PI * 2)) * near.length) % near.length], a = o.pos.length / 2;
   for (const [x, y] of [[0, 0], [1, 0], [1, 1], [0, 1]]) put(cx + (2 * x - 1) * X, yc + (2 * y - 1) * Y, (i + x) / HG, (j + 1 - y) / HG, d * (y ? M.crown[1] : M.crown[0]), [0, 0, 1], 0);
   o.idx.push(a, a + 1, a + 2, a, a + 2, a + 3);
  }
  return o;
 });
}

/* the cards' light against the single trees': SD.light [at the hand-over, far off, from m, to m]; SD.haze = the colour of the far end. dist: a number or a node (T = three/tsl) */
export const farTone = (d, T) => {
 const [a, b, m0, m1] = SD.light;
 if (T) return T.mix(T.vec3(a), T.vec3(...SD.haze.map(c => c * b)), T.smoothstep(m0, m1, d));
 return SD.haze.map(c => a + (c * b - a) * ss(m0, m1, d));
};
/* ---- a card: [x, y, z, w]. x and z in quarters of a metre, their rest (0..1 over a quarter metre) carries two random numbers: x a tone, z the rank (cards leave by rank as the distance grows). w, an integer below 2^23: size 5 bits | mirrored 1 |
   group 3 | slope along x 7 | slope along z 7 */
export const pack = { q: 4, k0: SD.scale[0], k1: SD.scale[1], g: 1.27 };
export const packW = (k, mir, v, gx, gz) => Math.round(((k - pack.k0) / (pack.k1 - pack.k0)) * 31) + (mir ? 32 : 0) + v * 64 + slopeBits(gx) * 512 + slopeBits(gz) * 65536;
const slopeBits = g => Math.round((Math.max(-pack.g, Math.min(pack.g, g)) / pack.g) * 63) + 63;
export const unpackW = w => ({ k: pack.k0 + ((w % 32) / 31) * (pack.k1 - pack.k0), mir: Math.floor(w / 32) % 2, v: Math.floor(w / 64) % 8, gx: ((Math.floor(w / 512) % 128) - 63) / 63 * pack.g, gz: ((Math.floor(w / 65536) % 128) - 63) / 63 * pack.g });

/* the share of a tile's cards that stands at a distance, and how much of a card of rank r is drawn (one card after another comes and goes, each over a narrow band, instead of all of them at once half see-through) */
const ss = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
/* the share of the single trees still standing there (forestCore.js plan's thinning, by the nearest point of a chunk, and the fade at their end): the cards stand for the others */
const G0 = LOD.canopyLook.veil[3] + LOD.keepFrom;
export const singles = d => (1 - (1 - LOD.farKeep) * Math.min(1, Math.max(0, (d - G0) / (LOD.far - LOD.keepFrom))) ** LOD.keepPow) * (1 - ss(LOD.fade[0], LOD.fade[1], d));
export const share = d => (1 - singles(d)) * ss(SD.in[0], SD.in[1], d) * (1 - ss(SD.out[0], SD.out[1], d)) * (1 - (1 - SD.keep[2]) * ss(SD.keep[0], SD.keep[1], d));
/* where most of them stand: share() climbs to it and falls from there */
const PEAK = Array.from({ length: 300 }, (_, i) => 500 + i * 25).reduce((a, d) => (share(d) > share(a) ? d : a));
export const shown = (r, d) => Math.min(1, Math.max(0, (share(d) * (1 + SD.soft) - r) / SD.soft));

/* ---- the canopy map's part a tile needs: cover and conifer share of its texels with one more round it. data: canopy.js' map, RGBA8 (G cover, B conifer share) */
const TX = TILE / CM.CELL, SL = TX + 2;
export function coverSlice(data, ix, iz, g = CM) {
 const out = new Uint8Array(SL * SL * 2);
 for (let j = 0, q = 0; j < SL; j++) for (let i = 0; i < SL; i++, q += 2) {
  const a = ix * TX + i - 1, b = iz * TX + j - 1;
  if (a < 0 || b < 0 || a >= g.N || b >= g.N) continue;
  const o = (b * g.N + a) * 4;
  out[q] = data[o + 1];
  out[q + 1] = data[o + 2];
 }
 return out;
}

/* one tile -> { ix, iz, n, data: Float32Array(n x 4) by rank, bb }, in scene coordinates. The cards' crowns add up to the map's: each place of the grid adds the crown area of its own ground, and a card is put down when there is enough for one (error
   diffusion along the rows, from a random start, and to the next row), so cover, clearings and ragged edges are the map's at every size and no row or grid shows (each card lies anywhere in its place). What a refused place (rock, water, a cliff) would have had goes to its neighbour. */
/* two noises turned against the map's axes and each other, so that their own grid does not show, -1..1 or so */
const swell = (x, z, s) => vn((x * 0.79 + z * 0.61) / SD.tone, (z * 0.79 - x * 0.61) / SD.tone, s) + 0.6 * vn((x * 0.42 - z * 0.91) / SD.tone / 0.37, (z * 0.42 + x * 0.91) / SD.tone / 0.37, s + 9);
/* the ground as the chunks far away draw it (chunkgrid.js: 33 vertices a side, FAR m apart from about 3 to 6 km, each the mean of four points: chunkFill.js): a sharp top is cut off there, and a stand on it would hang in the air */
const FAR = CM.HALF / 128;
export const farGround = (S, mx, mz, wx, wz) => {
 const i = Math.floor(mx / FAR) * FAR, j = Math.floor(mz / FAR) * FAR, a = (mx - i) / FAR, b = (mz - j) / FAR, o = FAR * 0.35, M = S.Mc ?? S.M, m = (x, z) => (M(x - o, z - o) + M(x + o, z - o) + M(x - o, z + o) + M(x + o, z + o)) / 4, h = (u, v) => m(i + u * FAR - wx, j + v * FAR - wz);
 return (h(0, 0) * (1 - a) + h(1, 0) * a) * (1 - b) + (h(0, 1) * (1 - a) + h(1, 1) * a) * b;
};
export function buildTile(world, S, edge, slice, ix, iz) {
 const { wx, wz, seed, treeline: TL } = world, x0 = -CM.HALF + ix * TILE, z0 = -CM.HALF + iz * TILE, NC = TILE / CELL, sx = CELL / SUB[0], sz = CELL / SUB[1], out = [], c = [0, 0];
 const at = (mx, mz) => {
  const u = Math.min(SL - 1.001, Math.max(0, (mx - x0) / CM.CELL + 0.5)), v = Math.min(SL - 1.001, Math.max(0, (mz - z0) / CM.CELL + 0.5)), i = u | 0, j = v | 0, a = u - i, b = v - j, o = (j * SL + i) * 2;
  for (let k = 0; k < 2; k++) c[k] = ((slice[o + k] * (1 - a) + slice[o + 2 + k] * a) * (1 - b) + (slice[o + SL * 2 + k] * (1 - a) + slice[o + SL * 2 + 2 + k] * a) * b) / 255;
  return c;
 };
 const T = S.top ?? S.M, below = new Float32Array(NC * SUB[0]); /* what each place left for the one in the next row */
 for (let j = 0; j < NC * SUB[1]; j++) {
  /* owe: the crown area not yet put down, m2; the next card comes when it holds `start` of that card (0.5: as often too early as too late) */
  const start = 0.5;
  let acc = 0, owe = (mul(seed ^ Math.imul(iz * 997 + j, 83492791) ^ Math.imul(ix, 73856093))() - 0.5) * 150;
  for (let i = 0; i < NC * SUB[0]; i++) {
   const r = mul(seed ^ Math.imul(ix * 4096 + i + 7, 73856093) ^ Math.imul(iz * 4096 + j + 7, 19349663));
   let again = true;
   owe += below[i];
   /* small groups cover little: up to three of them stand in one place; and a refused spot is tried again beside it */
   for (let q = 0; q < 6 && again; q++) {
    const mx = x0 + (i + r()) * sx, mz = z0 + (j + r()) * sz, rk = r(), rt = r(), rv = r(), rs = r(), rm = r(), rb = r();
    again = false;
    if (Math.max(Math.abs(mx), Math.abs(mz)) >= CM.HALF - 12) continue;
    /* the cover is read a few metres beside the place: a wood's edge breaks up into groups and single trees instead of following the map's line */
    const [cov, con] = at(mx + (r() + r() - 1) * SD.ragged, mz + (r() + r() - 1) * SD.ragged), few = cov * (0.6 + 0.8 * r()) < SD.thin;
    if (cov < SD.least) continue;
    /* the tone: a swing per stand (another age, more or less snow on the boughs) and one per group. It and the rank go in the low bits, and the ground is read at the very place that is stored */
    const tone = Math.min(1, Math.max(0, 0.5 + 0.4 * swell(mx, mz, (seed & 0xffff) + 41) + 0.8 * (rt - 0.5))),
     x = Math.fround((Math.floor((mx - wx) * pack.q) + tone * 0.98 + 0.01) / pack.q), z = Math.fround((Math.floor((mz - wz) * pack.q) + rk * 0.98 + 0.01) / pack.q);
    /* the stand's height: lower towards the treeline */
    const k = Math.min(pack.k1, Math.max(pack.k0, (SD.size[0] + (SD.size[1] - SD.size[0]) * rs) * (1 - SD.high * ss(TL - 220, TL + 40, S.alt(x, z)))));
    const m = few ? 7 : con > 1 - BROAD[4] ? 4 : 5, /* as often as brings the crowns of broadleaf trees to their share of the map */ broad = rb * BROAD[m] < 1 - con, v = broad ? m : few ? (rv < 0.5 ? 3 : 6) : Math.floor(rv * 3), one = AREA[v] * k * k;
    if (!q) owe = Math.min(SD.debt, owe - Math.log(1 - Math.min(0.95, cov)) * SD.lap * sx * sz);
    acc = owe / one;
    if (acc < start) continue;
    if (!world.fill && Math.max(Math.abs(x), Math.abs(z)) < LOD.window) continue; /* the editable window has a forest of its own */
    again = true;
    if (S.rock(x, z) > SD.rock || S.water(x, z) < SD.bank || (edge && edge(x, z) < SD.bank)) continue;
    const gx = (S.M(x + 8, z) - S.M(x - 8, z)) / 16, gz = (S.M(x, z + 8) - S.M(x, z - 8)) / 16, sl = Math.hypot(gx, gz);
    if (sl > SD.steep || S.slope(x, z) > SD.steep * 1.2 || T(x, z) - farGround(S, x + wx, z + wz, wx, wz) > SD.crest) continue;
    owe -= one;
    acc = owe / one;
    again = acc >= 1;
    out.push([x, T(x, z) - 0.1 - 0.3 * Math.min(1, sl) /* a little into the snow */, z, packW(k, rm > 0.5, v, gx, gz), rk]);
   }
   below[i] = owe * 0.4;
   owe *= 0.6;
  }
 }
 out.sort((a, b) => a[4] - b[4]);
 const n = out.length, data = new Float32Array(n * 4), bb = n ? [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity] : [0, 0, 0, 0, 0, 0];
 out.forEach((p, i) => {
  data.set(p.slice(0, 4), i * 4);
  for (let q = 0; q < 3; q++) (bb[q] = Math.min(bb[q], p[q] - (q === 1 ? 10 : 16))), (bb[q + 3] = Math.max(bb[q + 3], p[q] + (q === 1 ? 40 : 16)));
 });
 return { ix, iz, n, data, bb };
}

/* ---- what is drawn from a camera: the tiles in reach and in view, nearest first, each with the first cards by rank that its nearest point still shows, all of them thinned alike when they are more than the cap; the counts go in steps of a 16th of a tile, so that a moving camera does not send new ones every frame.
   planes: [[nx, ny, nz, d] ...], inside n.p + d >= 0, null = everything. Returns [[tile, count] ...] */
/* the number of cards of a tile whose rank lies under r (they are sorted by it) */
const firstPast = (t, r) => {
 if (r >= 1) return t.n;
 let a = 0, b = t.n;
 while (a < b) {
  const m = (a + b) >> 1, z = t.data[m * 4 + 2] * pack.q;
  if (z - Math.floor(z) < r) a = m + 1;
  else b = m;
 }
 return a;
};
const boxIn = (b, planes) => planes.every(([x, y, z, d]) => (x > 0 ? b[3] : b[0]) * x + (y > 0 ? b[4] : b[1]) * y + (z > 0 ? b[5] : b[2]) * z + d >= 0);
export function planStands(tiles, cam, planes, cap = SD.cap) {
 const list = [];
 let tot = 0;
 for (const t of tiles) {
  if (!t.n) continue;
  const b = t.bb, near = Math.hypot(Math.max(b[0] - cam.x, 0, cam.x - b[3]), Math.max(b[2] - cam.z, 0, cam.z - b[5])), far = Math.hypot(Math.max(cam.x - b[0], b[3] - cam.x), Math.max(cam.z - b[2], b[5] - cam.z));
  if (far < SD.in[0] || near > SD.out[1] || (planes && !boxIn(b, planes))) continue;
  /* the largest share over the tile's stretch of distances: share() climbs to its top and falls from there */
  const top = Math.min(far, Math.max(near, PEAK)), n = firstPast(t, Math.ceil(share(top) * (1 + SD.soft) * 16 + 0.1) / 16);
  if (n) list.push([t, n, near]), (tot += n);
 }
 list.sort((a, b) => a[2] - b[2] || a[0].iz - b[0].iz || a[0].ix - b[0].ix);
 const f = Math.min(1, cap / Math.max(1, tot));
 return list.map(([t, n]) => [t, Math.floor(n * f)]).filter(l => l[1]);
}
/* every tile of the map, nearest to the camera first */
export function tileOrder(cx, cz, wx, wz) {
 const l = [];
 for (let iz = 0; iz < NT; iz++) for (let ix = 0; ix < NT; ix++) l.push([ix, iz, Math.hypot(-CM.HALF + (ix + 0.5) * TILE - wx - cx, -CM.HALF + (iz + 0.5) * TILE - wz - cz)]);
 return l.sort((a, b) => a[2] - b[2]);
}

/* ---- the card in the world, as shader nodes. T: the node functions (three/tsl in the app, tslcpu.mjs in the checks), inst: the packed card, cam: the camera, q: the quad's corner (0..1, 0 = its lower edge). The card faces the camera; its row of feet follows
   the slope across the view, and it stands SD.front m in front of its feet so that the ground behind them does not cut it. f = the place between the atlas' elevations: the view's own, and half the slope that faces the viewer on top (a stand on such a slope
   shows its rows over one another) */
export function cardNodes(T, inst, cam, q) {
 const { vec2, vec3, float, mix, smoothstep, fract } = T, w = inst.w, bits = (div, n) => w.div(div).floor().mod(n),
  k = bits(1, 32).div(31).mul(pack.k1 - pack.k0).add(pack.k0),
  mir = bits(32, 2),
  v = bits(64, 8),
  gx = bits(512, 128).sub(63).div(63).mul(pack.g),
  gz = bits(65536, 128).sub(63).div(63).mul(pack.g),
  foot = inst.xyz,
  vw = cam.sub(foot).sub(vec3(0, k.mul(12), 0)).normalize(),
  hd = vec2(vw.x, vw.z).length().max(1e-3),
  rw = vec3(vw.z.div(hd), 0, vw.x.negate().div(hd)),
  uw = vec3(vw.y.mul(rw.z), vw.z.mul(rw.x).sub(vw.x.mul(rw.z)), vw.y.mul(rw.x).negate()), /* vw x rw */
  toward = gx.mul(vw.x).add(gz.mul(vw.z)).div(hd),
  el = vw.y.max(0).atan(hd).add(toward.negate().max(0).atan(float(1)).mul(0.5)).mul(180 / Math.PI),
  f = mix(el.div(ELEV[1]), el.sub(ELEV[1]).div(ELEV[2] - ELEV[1]).add(1), T.step(ELEV[1], el)).clamp(0, 2),
  dist = vec2(cam.x.sub(foot.x), cam.z.sub(foot.z)).length(),
  rnd = c => fract(c.mul(pack.q)).sub(0.01).div(0.98).clamp(0, 1),
  one = dist.sub(G0).div(LOD.far - LOD.keepFrom).clamp(0, 1).pow(LOD.keepPow).mul(1 - LOD.farKeep).oneMinus().mul(smoothstep(LOD.fade[0], LOD.fade[1], dist).oneMinus()),
  part = one.oneMinus().mul(smoothstep(SD.in[0], SD.in[1], dist)).mul(smoothstep(SD.out[0], SD.out[1], dist).oneMinus()).mul(smoothstep(SD.keep[0], SD.keep[1], dist).mul(1 - SD.keep[2]).oneMinus()),
  show = part.mul(1 + SD.soft).sub(rnd(inst.z)).div(SD.soft).clamp(0, 1),
  on = T.step(1e-4, show), /* a card that is not there has no size */
  lo = f.mul(0.1).oneMinus().sub(0.85).max(0), /* the frame's lower strip is empty in a level view (FRAME.y is for the feet of a view from above): not drawn */
  /* BOX of this group */
  box = i => BOX.slice(1).reduce((a, b, n) => a.add(T.step(n + 0.5, v).mul(b[i] - BOX[n][i])), float(BOX[0][i])),
  qx = q.x.sub(0.5).mul(2).mul(box(0)).add(0.5),
  qy = mix(lo, box(1), q.y),
  px = qx.sub(0.5).mul(FRAME.w).mul(k).mul(on),
  py = qy.mul(FRAME.h).sub(FRAME.y).mul(k).mul(on),
  pos = foot.add(rw.mul(px)).add(uw.mul(py)).add(vec3(0, gx.mul(rw.x).add(gz.mul(rw.z)).mul(px), 0)).add(vw.mul(k.mul(SD.front)));
 return { pos, show, f, v, k, vw, rw, uw, tone: rnd(inst.x), u: mix(qx, qx.oneMinus(), mir), t: qy, side: mir.mul(-2).add(1), dist };
}
