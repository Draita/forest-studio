/*
 * buildingDetail - small facade and roof details that stop buildings reading as clean CG blocks (data: buildingLook.json "detail", all odds from the own hash stream, never the seeded rng).
 * Called from buildingMods (window_, chimney_, modern_) and buildings.js (per-building tone, rain streaks on the walls); each function draws into a BGeo `B` in a wall / module frame `f`.
 *  - windowLook: the dressing of one window (curtain / roller blind at one of a few heights / bare, sash open) and dressWindow_ draws it for the dark windows and the open sash
 *  - toneOf, streakOf: per-building colour tone, rain stain streaks hanging from the roof edge
 *  - aerial_, cowl_: a TV aerial or a rotating cowl on a chimney stack
 *  - acUnit_, balconyClutter_, dish_: air conditioners under modern ribbon windows, chairs / planters / bikes on balconies, satellite dishes on rails (all under a little snow)
 */
import { toW } from './bgeo.js';
import LOOK from './buildingLook.json' with { type: 'json' };
import ML from '../graph/nodes/building/styles/modernLook.json' with { type: 'json' };

const D = LOOK.detail;
const WD = D.window;
/* same integer hashes as buildingMods hh / wh (copied: buildingMods imports this file) */
const hh = (a, b = 0, c = 0) => {
 let x = Math.imul(a | 0, 0x27d4eb2d) ^ Math.imul(b | 0, 0x165667b1) ^ Math.imul(c | 0, 0x9e3779b1);
 x = Math.imul(x ^ (x >>> 15), 0x85ebca6b);
 x = Math.imul(x ^ (x >>> 13), 0xc2b2ae35);
 x ^= x >>> 16;
 return (x >>> 0) / 4294967296;
};
const wh = (sd, m, salt) => hh(sd + salt * 7919, (m.wall | 0) * 4099 + Math.round(m.u * 10), Math.round(m.y * 10));
const lerp = (r, t) => r[0] + (r[1] - r[0]) * t;

/* dressing of one window: kind = 'curtain' | 'blind' | 'bare', side/level = the variant, open = sash swung open. Lit windows keep the curtain logic of buildingMods (wh salt 3), dark ones
   draw their own (a share of them still has a curtain or blind, which is what real dark windows look like by day) */
export function windowLook(sd, m, lv = 0) {
 const open = m.h > 0.6 && m.var !== 'hatch' && wh(sd, m, 11) < WD.open;
 const bl = wh(sd, m, 3);
 const q = wh(sd, m, 14);
 let kind;
 if (lv) kind = bl < 0.32 ? 'blind' : bl > 0.9 ? 'bare' : 'curtain';
 else kind = wh(sd, m, 12) < WD.dress ? (wh(sd, m, 13) < WD.blind ? 'blind' : 'curtain') : 'bare';
 const level = kind === 'blind' ? Math.floor(q * WD.blindHeights.length) : kind === 'curtain' ? Math.floor(q * 3) : 0;
 return { kind, level, open, key: kind + level + (open ? 'O' : '') };
}

/* dark-window curtains / blinds and the open sash, drawn after the pane in window_; lit windows already got theirs there. (m.w, m.h, m.y = the window's own size, f = its frame) */
export function dressWindow_(B, m, f, pal, lv, blinds) {
 const { w, h, y } = m;
 const L = windowLook(pal.seed, m, lv);
 const c = y + h / 2;
 if (!lv && L.kind === 'blind') {
  const bh = h * WD.blindHeights[L.level];
  B.box('plain', f, 0, y + h - bh / 2, 0.022, w, bh, 0.012, blinds[Math.floor(wh(pal.seed, m, 15) * blinds.length)]);
 } else if (!lv && L.kind === 'curtain') {
  const cc = WD.curtains[Math.floor(wh(pal.seed, m, 16) * WD.curtains.length)];
  /* half drawn: one side, the other side, or both a third in */
  const cw = w * (L.level === 2 ? 0.3 : 0.5);
  if (L.level !== 1) B.box('plain', f, -w / 2 + cw / 2, c, 0.022, cw, h * 0.98, 0.012, cc);
  if (L.level !== 0) B.box('plain', f, w / 2 - cw / 2, c, 0.022, cw, h * 0.98, 0.012, cc);
 }
 if (L.open) {
  /* a casement leaf hinged on one side, swung outwards: dark opening behind, the glass leaf as a double-sided quad */
  const dir = wh(pal.seed, m, 17) < 0.5 ? 1 : -1;
  const a = (WD.openAngle * Math.PI) / 180;
  const lw = w * 0.5;
  const hx = -dir * w / 2;
  const tx = hx + dir * lw * Math.cos(a);
  const tz = 0.05 + lw * Math.sin(a);
  const nx = -dir * Math.sin(a);
  const nz = Math.cos(a);
  const n = [f.r[0] * nx + f.n[0] * nz, 0, f.r[2] * nx + f.n[2] * nz];
  const P = (x, yy, z) => toW(f, x, yy, z);
  B.quad('plain', P(-w / 2, y, 0.02), P(w / 2, y, 0.02), P(w / 2, y + h, 0.02), P(-w / 2, y + h, 0.02), f.n, [0.03, 0.025, 0.02]);
  for (const s of [1, -1]) B.quad('wglass', P(hx, y, 0.05 + 0.004 * s), P(tx, y, tz + 0.004 * s), P(tx, y + h, tz + 0.004 * s), P(hx, y + h, 0.05 + 0.004 * s), n.map(v => v * s), [0.2, 0.24, 0.28]);
 }
}

/* per-building tone multipliers: { wall, roof } */
export const toneOf = sd => ({ wall: lerp(D.tone.wall, hh(sd, 960)), roof: lerp(D.tone.roof, hh(sd, 961)) });

/* rain streak on a wall: darkening factor (<= 1) at wall position u, height y; stains hang from the roof edge (topY) down `len` m, one slot every `spacing` m along the wall */
export function streakOf(sd, i, u, y, topY) {
 const S = D.streak;
 const t = (topY - y) / S.len;
 if (t < 0 || t > 1) return 1;
 const c0 = Math.floor(u / S.spacing);
 let g = 0;
 for (let c = c0 - 1; c <= c0 + 1; c++) {
  if (hh(sd + 970, i, c) >= S.odds) continue;
  const cu = (c + 0.25 + 0.5 * hh(sd + 971, i, c)) * S.spacing;
  g = Math.max(g, Math.exp(-(((u - cu) / S.w) ** 2)) * (0.6 + 0.4 * hh(sd + 972, i, c)));
 }
 return 1 - S.k * g * (1 - t);
}

/* TV aerial or rotating cowl on a chimney stack (frame f of the chimney, ty = top of the cap, w x d = stack size, kind = the cap type of chimney_, q = its hash) */
export function aerial_(B, f, ty, w, d, kind, q) {
 const R = D.roof;
 const col = R.metal;
 if (q(7) < R.aerial) {
  const x = w * 0.5 - 0.05;
  const z = d * 0.5 - 0.05;
  const top = ty + R.mast;
  B.box('metal', f, x, ty + R.mast / 2, z, 0.03, R.mast, 0.03, col);
  B.box('metal', f, x, top - 0.02, z, 0.03, 0.03, R.boom, col);
  for (let k = 0; k < 3; k++) B.box('metal', f, x, top - 0.1 - k * 0.12, z, 0.5 - k * 0.1, 0.02, 0.02, col);
 } else if (kind === 0 && q(8) < R.cowl) {
  const r = R.cowlR;
  B.cone('metal', toW(f, 0, ty, 0), r, r, 0.22, 8, col);
  B.cone('metal', toW(f, 0, ty + 0.22, 0), r * 1.25, 0.03, 0.2, 8, col.map(x => x * 0.85));
 }
}

const snowPad = (B, f, pal, cx, top, cz, w, d) => {
 if (pal.sn > 0.1) B.box('rsnow', f, cx, top + 0.015 + 0.02 * pal.sn, cz, w + 0.04, 0.03 + 0.04 * pal.sn, d + 0.04, pal.SNOW, 'bd');
};

/* air-conditioning outdoor unit hanging below a window ledge at x = cx, centred on the module frame f */
export function acUnit_(B, f, pal, cx, top) {
 const M = D.modern;
 const [w, h, d] = M.acSize;
 const t = 0.9 + 0.2 * hh(pal.seed, Math.round(f.o[0] * 7), Math.round(f.o[2] * 7));
 const col = M.acColor.map(x => x * t);
 const cy = top - h / 2;
 B.box('metal', f, cx, cy, 0.14 + d / 2, w, h, d, col, 'b');
 B.box('plain', f, cx, cy, 0.14 + d + 0.005, w * 0.8, h * 0.8, 0.01, [0.1, 0.1, 0.11]);
 B.box('metal', f, cx, cy, 0.07, 0.05, h * 0.8, 0.14, [0.3, 0.3, 0.3]);
 snowPad(B, f, pal, cx, top, 0.14 + d / 2, w, d);
}

/* satellite dish bowl on a rail top (x = cx, rail top y, z out of the wall) */
export function dish_(B, f, cx, top, z) {
 const r = D.modern.dishR;
 B.box('metal', f, cx, top + 0.1, z, 0.03, 0.2, 0.03, [0.5, 0.5, 0.5]);
 B.cone('metal', toW(f, cx, top + 0.2, z), 0.04, r, 0.16, 10, [0.82, 0.83, 0.84]);
 B.box('metal', f, cx, top + 0.34, z, 0.02, 0.02, 0.02, [0.2, 0.2, 0.2]);
}

/* balcony clutter on the slab (top y = slabTop, depth dep, width w): a chair, a planter, a bike leaning on the rail, each by its own hash, and a dish on the rail; under a little snow */
export function balconyClutter_(B, m, f, pal, slabTop, dep, railTop) {
 const M = D.modern;
 const sd = pal.seed;
 const q = k => hh(sd + 980, (m.wall | 0) * 131 + Math.round(m.u * 10), Math.round(m.y * 10) + k * 977);
 const span = m.w / 2 - 0.5;
 if (span < 0.2) return;
 const at = k => (q(k) * 2 - 1) * span;
 if (q(1) < M.chair) {
  const x = at(2);
  const col = [0.3 + 0.2 * q(3), 0.3 + 0.2 * q(3), 0.28];
  B.box('metal', f, x, slabTop + 0.43, dep * 0.45, 0.42, 0.04, 0.42, col);
  B.box('metal', f, x, slabTop + 0.72, dep * 0.45 - 0.2, 0.42, 0.55, 0.04, col);
  for (const [sx, sz] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) B.box('metal', f, x + sx * 0.18, slabTop + 0.21, dep * 0.45 + sz * 0.18, 0.03, 0.42, 0.03, col);
  snowPad(B, f, pal, x, slabTop + 0.45, dep * 0.45, 0.42, 0.42);
 }
 if (q(4) < M.plant) {
  const x = at(5);
  B.box('concrete', f, x, slabTop + 0.17, dep - 0.3, 0.55, 0.34, 0.3, [0.5, 0.3, 0.22]);
  B.cone('plain', toW(f, x, slabTop + 0.34, dep - 0.3), 0.2, 0.05, 0.4, 7, [0.14, 0.26, 0.15]);
  snowPad(B, f, pal, x, slabTop + 0.34, dep - 0.3, 0.45, 0.25);
 }
 if (q(6) < M.bike) {
  const x = at(7);
  const col = [0.14, 0.15, 0.17];
  for (const s of [-0.45, 0.45]) B.box('plain', f, x + s, slabTop + 0.33, dep - 0.2, 0.7, 0.66, 0.04, col);
  B.box('plain', f, x, slabTop + 0.6, dep - 0.2, 0.9, 0.04, 0.05, [0.5 * q(8), 0.15, 0.12]);
  B.box('plain', f, x + 0.45, slabTop + 0.9, dep - 0.2, 0.04, 0.5, 0.04, col);
  B.box('plain', f, x - 0.45, slabTop + 0.78, dep - 0.2, 0.28, 0.04, 0.06, col);
  snowPad(B, f, pal, x, slabTop + 0.68, dep - 0.2, 0.9, 0.05);
 }
 if (q(9) < M.dish) dish_(B, f, at(10), railTop, dep - 0.08);
}

/* ---- modern facade depth (data: modernLook.json "facade") ---- */
const FX = ML.facade;
const rng2 = (r, t) => r[0] + (r[1] - r[0]) * t;
/* rain / drip stain hanging from yTop: a tapering quad on the wall plane (z = facade.weather.z), the top darkened by k, fading to the wall colour at the point.
   cx = centre along the wall, w = top width, len = length (m). Two triangles. */
export function stain_(B, f, wall, cx, yTop, w, len, k, key = 'concrete') {
 if (len < 0.1 || w < 0.03) return;
 const z = FX.weather.z;
 const P = (x, y) => toW(f, x, y, z);
 const g = (p, i) => wall.map(v => v * (i < 2 ? 1 : 1 - k));
 B.quad(key, P(cx - w * 0.17, yTop - len), P(cx + w * 0.17, yTop - len), P(cx + w / 2, yTop), P(cx - w / 2, yTop), f.n, g);
}
/* a mullion that stands d in front of z0: front face and the two cheeks (6 triangles), colour col, cheeks 20 % darker */
export function mullion_(B, f, x, y0, y1, w, d, z0, col) {
 const P = (px, py, pz) => toW(f, px, py, pz);
 const ch = col.map(v => v * 0.8);
 const z1 = z0 + d;
 B.quad('metal', P(x - w / 2, y0, z1), P(x + w / 2, y0, z1), P(x + w / 2, y1, z1), P(x - w / 2, y1, z1), f.n, col);
 B.quad('metal', P(x - w / 2, y0, z0), P(x - w / 2, y0, z1), P(x - w / 2, y1, z1), P(x - w / 2, y1, z0), f.r.map(v => -v), ch);
 B.quad('metal', P(x + w / 2, y0, z1), P(x + w / 2, y0, z0), P(x + w / 2, y1, z0), P(x + w / 2, y1, z1), f.r, ch);
}
/* a horizontal transom bar x0..x1 at y0..y1 standing d in front of z0: front face and the underside (4 triangles) */
export function transom_(B, f, x0, x1, y0, y1, d, z0, col) {
 const P = (px, py, pz) => toW(f, px, py, pz);
 const z1 = z0 + d;
 B.quad('metal', P(x0, y0, z1), P(x1, y0, z1), P(x1, y1, z1), P(x0, y1, z1), f.n, col);
 B.quad('metal', P(x0, y0, z1), P(x0, y0, z0), P(x1, y0, z0), P(x1, y0, z1), [0, -1, 0], col.map(v => v * 0.6));
}
/* sill stain under a window: odds, width share, length range and darkening from facade.weather.sill; `ground` = wall foot so it never runs below it */
export function sillStain_(B, f, pal, m, cx, yb, hs, ground = 0.3) {
 const S = FX.weather.sill;
 if (hh(pal.seed, 985, hs) >= S.odds) return;
 const len = Math.min(rng2(S.len, hh(pal.seed, 986, hs)), yb - ground);
 stain_(B, f, pal.wall, cx, yb, m.w * S.w * (0.7 + 0.6 * hh(pal.seed, 987, hs)), len, S.k, pal.wk);
}
/* the pale sill slab inside a window reveal (rc deep): top face, front lip, 4 triangles; stands `out` proud of the wall plane (facade.revealSill) */
export function revealSill_(B, f, pal, x0, x1, y, rc) {
 const R = FX.revealSill;
 const P = (px, py, pz) => toW(f, px, py, pz);
 const col = pal.wall.map(v => v * R.tint);
 const z0 = -rc + 0.02;
 const z1 = R.out;
 B.quad('concrete', P(x0, y + R.h, z0), P(x0, y + R.h, z1), P(x1, y + R.h, z1), P(x1, y + R.h, z0), [0, 1, 0], col);
 B.quad('concrete', P(x0, y, z1), P(x1, y, z1), P(x1, y + R.h, z1), P(x0, y + R.h, z1), f.n, col.map(v => v * 0.92));
}
