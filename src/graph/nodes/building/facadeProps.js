/*
 * building/facadeProps - facade clutter for a finished BuildingSpec (plain exports, no run(): the node registry ignores this file; no three.js, the node loader walks this folder in plain node).
 * facadeProps(spec, snow, y0) -> { a, g }: raw arrays { P, N, C, U, I } (positions group-local, y + y0) for the atlas material (a) and the warm glow material (g).
 *  - eave gutters on non-party walls (zinc grey, a quarter copper-green), snow caps and a few icicles, one downpipe per house (gooseneck, pipe, shoe), on a street wall when there is one
 *  - an enamel house-number plaque beside every door (number from the seed)
 *  - shop houses (spec.shop, set by building.facade): a painted fascia board above the enlarged ground-floor windows, a wrought-iron bracket sign on the first floor,
 *    and an interior-mapped quad (material wshopold, oldShop.json: shelves, counter, pendant lamps; a share of shops shut and dark) in each shop window between the pane and the glazing bars
 * The town sink merges every house's arrays into one mesh per material (2 draw calls for the whole town). All text is in one 1024 px canvas atlas (drawFacadeAtlas);
 * the other pieces sample its white strip and carry their colour as vertex colour (linear).
 */
import { floorYs, floorRing, topRing, styleOf } from './common.js';
import SHOP from './shops.json' with { type: 'json' };
import OLD from './oldShop.json' with { type: 'json' };

/* shop word, board colour, letter colour (shops.json, shared with building.facade) */
export const SHOPS = SHOP.shops;
export { OLD };
/* old shop interior type (index into oldShop.json types) of a shop word index, by the word's `kinds` entry */
export const shopType = word => Math.max(0, OLD.types.findIndex(t => t.kinds.includes(SHOPS[word % SHOPS.length][0])));
/* window-local packed uv of the interior-mapping quad (same contract as buildingMods roomQuad / roomNode): corners bl br tr tl */
export const roomUv = (w, h, mode) => {
 const wq = Math.max(1, Math.round(w * 4));
 const hq = Math.max(1, Math.round(h * 4));
 const bx = 16 * wq + 1;
 const by = 16 * (mode + 8 * hq) + 1;
 return [[bx, by], [bx + wq / 4, by], [bx + wq / 4, by + hq / 4], [bx, by + hq / 4]];
};
export const ATLAS = 1024;
/* atlas layout (canvas px, y down): house numbers 1..32 in 128 x 96 cells (y 0..384), fascia boards 512 x 80 (y 384..704), bracket boards 256 x 144 (y 704..992), white strip (y 992..1024) */
const uvR = (x, y, w, h) => [x / ATLAS, 1 - (y + h) / ATLAS, (x + w) / ATLAS, 1 - y / ATLAS];
const WHITE = uvR(480, 1004, 64, 8);
/* seen from outside a wall (outward normal n = (dz, 0, -dx)) the reader's right is -d, so text laid along +d came out mirrored: the u range of wall-facing text quads runs reversed */
const flipU = r => [r[2], r[1], r[0], r[3]];
const NUM = k => flipU(uvR((k % 8) * 128, Math.floor(k / 8) * 96, 128, 96));
const FASCIA = k => flipU(uvR((k % 2) * 512, 384 + Math.floor(k / 2) * 80, 512, 80));
const BLADE = k => uvR((k % 4) * 256, 704 + Math.floor(k / 4) * 144, 256, 144);

/* the atlas, drawn into any 2D canvas context of ATLAS x ATLAS (the sink owns the canvas and texture) */
export function drawFacadeAtlas(ctx) {
 ctx.fillStyle = '#ffffff';
 ctx.fillRect(0, 0, ATLAS, ATLAS);
 ctx.textAlign = 'center';
 ctx.textBaseline = 'middle';
 /* fit a word into a box: shrink the font until it fits the width */
 const word = (t, cx, cy, w, h, col, face) => {
  let px = h;
  ctx.font = `bold ${px}px ${face}`;
  while (ctx.measureText(t).width > w && px > 8) {
   px -= 2;
   ctx.font = `bold ${px}px ${face}`;
  }
  ctx.fillStyle = col;
  ctx.fillText(t, cx, cy);
 };
 for (let k = 0; k < 32; k++) {
  const x = (k % 8) * 128;
  const y = Math.floor(k / 8) * 96;
  /* enamel plaque: white rim, cobalt field, white digits */
  ctx.fillStyle = '#f4f2ec';
  ctx.fillRect(x + 4, y + 4, 120, 88);
  ctx.fillStyle = '#1f3f7a';
  ctx.fillRect(x + 12, y + 12, 104, 72);
  word(String(k + 1), x + 64, y + 50, 90, 62, '#f4f2ec', 'Arial, sans-serif');
 }
 SHOPS.forEach(([t, bg, fg], k) => {
  const fx = (k % 2) * 512;
  const fy = 384 + Math.floor(k / 2) * 80;
  ctx.fillStyle = bg;
  ctx.fillRect(fx, fy, 512, 80);
  ctx.strokeStyle = fg;
  ctx.lineWidth = 3;
  ctx.strokeRect(fx + 8, fy + 8, 496, 64);
  word(t, fx + 256, fy + 42, 440, 54, fg, 'Georgia, serif');
  const bx = (k % 4) * 256;
  const by = 704 + Math.floor(k / 4) * 144;
  ctx.fillStyle = bg;
  ctx.fillRect(bx, by, 256, 144);
  ctx.strokeStyle = fg;
  ctx.lineWidth = 4;
  ctx.strokeRect(bx + 10, by + 10, 236, 124);
  word(t, bx + 128, by + 74, 210, 58, fg, 'Georgia, serif');
 });
 ctx.fillStyle = '#ffffff';
 ctx.fillRect(0, 992, ATLAS, 32);
}

/* integer hash -> [0,1): the same function as hh in src/gen/buildingMods.js (copied so this file stays free of three.js) */
const hh = (a, b = 0, c = 0) => {
 let x = Math.imul(a | 0, 0x27d4eb2d) ^ Math.imul(b | 0, 0x165667b1) ^ Math.imul(c | 0, 0x9e3779b1);
 x = Math.imul(x ^ (x >>> 15), 0x85ebca6b);
 x = Math.imul(x ^ (x >>> 13), 0xc2b2ae35);
 x ^= x >>> 16;
 return (x >>> 0) / 4294967296;
};
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const scl = (a, s) => [a[0] * s, a[1] * s, a[2] * s];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const nrm = a => scl(a, 1 / (Math.hypot(a[0], a[1], a[2]) || 1));
const lin = c => c.map(x => Math.min(1, x) ** 2.2);
const acc = () => ({ P: [], N: [], C: [], U: [], I: [] });

/* polygon of 3 or 4 points with normal n, uv rect [u0 v0 u1 v1] mapped a b c d = bottom-left, bottom-right, top-right, top-left; winding fixed to n */
function face(A, pts, n, col, uv = WHITE) {
 const o = A.P.length / 3;
 const U = [[uv[0], uv[1]], [uv[2], uv[1]], [uv[2], uv[3]], [uv[0], uv[3]]];
 pts.forEach((p, i) => {
  A.P.push(p[0], p[1], p[2]);
  A.N.push(n[0], n[1], n[2]);
  A.C.push(col[0], col[1], col[2]);
  A.U.push(U[i][0], U[i][1]);
 });
 const flip = dot(cross(sub(pts[1], pts[0]), sub(pts[2], pts[0])), n) < 0;
 const tri = pts.length === 3 ? [0, 1, 2] : [0, 1, 2, 0, 2, 3];
 for (let i = 0; i < tri.length; i += 3) A.I.push(o + tri[i], o + (flip ? tri[i + 2] : tri[i + 1]), o + (flip ? tri[i + 1] : tri[i + 2]));
}
/* square-section bar p -> q, open ends (8 tris): half width sw across, uw along `up` (a hint, made perpendicular) */
function bar(A, p, q, up, sw, uw, col) {
 const d = nrm(sub(q, p));
 let s = cross(d, up);
 if (Math.hypot(s[0], s[1], s[2]) < 1e-4) s = cross(d, [1, 0, 0]);
 s = nrm(s);
 const u = cross(s, d);
 const o = [add(scl(s, sw), scl(u, uw)), add(scl(s, -sw), scl(u, uw)), add(scl(s, -sw), scl(u, -uw)), add(scl(s, sw), scl(u, -uw))];
 for (let k = 0; k < 4; k++) {
  const a = o[k];
  const b = o[(k + 1) % 4];
  face(A, [add(p, a), add(p, b), add(q, b), add(q, a)], nrm(add(a, b)), col);
 }
}
/* icicle: a 3-sided spike hanging from `top` (3 tris) */
function spike(A, top, r, len, col) {
 const tip = [top[0], top[1] - len, top[2]];
 const B = [0, 1, 2].map(k => [top[0] + Math.cos(k * 2.094) * r, top[1], top[2] + Math.sin(k * 2.094) * r]);
 for (let k = 0; k < 3; k++) {
  const a = B[k];
  const b = B[(k + 1) % 3];
  face(A, [a, b, tip], nrm([Math.cos((k + 0.5) * 2.094), 0.1, Math.sin((k + 0.5) * 2.094)]), col);
 }
}

export function facadeProps(spec, snow = 0, y0 = 0) {
 const out = { a: acc(), g: acc() };
 const S = styleOf(spec && spec.style);
 if (!spec || !spec.roof || !spec.footprint) return out;
 /* modern and gothic walls carry no eave gutters (parapet roofs) but still a downpipe; out.stat counts eaves / gutters / pipes for the checks */
 const pipeOnly = S.era === 'modern' || S.era === 'gothic';
 out.stat = { eaves: 0, gutters: 0, party: 0, unmatched: 0, pipes: 0 };
 const sd = spec.seed | 0;
 const ys = floorYs(spec);
 const n = spec.footprint.length;
 const walls = spec.walls || [];
 /* wall i of ring R: start a, unit direction d, outward normal n (same frame as buildingMesh) */
 const at = (R, i) => {
  const a = R[i];
  const b = R[(i + 1) % n];
  const len = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
  const dx = (b[0] - a[0]) / len;
  const dz = (b[1] - a[1]) / len;
  return { a, len, dx, dz, nx: dz, nz: -dx, n: [dz, 0, -dx], r: [dx, 0, dz] };
 };
 /* point u along wall e, z out of it, y above spec.base */
 const W = (e, u, z, y) => [e.a[0] + e.dx * u + e.nx * z, y + y0, e.a[1] + e.dz * u + e.nz * z];
 const MT = SHOP.metal;
 const metal = lin(hh(sd, 70) < MT.copperOdds ? MT.copper : MT.zinc.map(x => x * (MT.zincShade[0] + MT.zincShade[1] * hh(sd, 71))));
 const iron = lin(SHOP.iron);
 const wood = lin(SHOP.wood);
 const SN = [0.82, 0.845, 0.87];
 const ICE = [0.75, 0.82, 0.88];
 const white = [1, 1, 1];
 const UP = [0, 1, 0];
 /* gutters: each roof eave is matched to the parallel wall right under it (top floor ring); party walls carry none */
 const R = topRing(spec);
 const R0 = floorRing(spec, 0);
 const ry = Number.isFinite(spec.roof.y0) ? spec.roof.y0 : ys[ys.length - 1];
 const gut = [];
 for (const [p, q] of pipeOnly ? [] : spec.roof.eaves || []) {
  const ex = q[0] - p[0];
  const ez = q[2] - p[2];
  const el = Math.hypot(ex, ez);
  if (el < 1) continue;
  const mx = (p[0] + q[0]) / 2;
  const mz = (p[2] + q[2]) / 2;
  let wi = -1;
  let off = 1e9;
  for (let i = 0; i < n; i++) {
   const e = at(R, i);
   if (Math.abs(e.dx * ex + e.dz * ez) / el < 0.97) continue;
   const o = (mx - e.a[0]) * e.nx + (mz - e.a[1]) * e.nz;
   if (o > -0.1 && o < off) {
    off = o;
    wi = i;
   }
  }
  out.stat.eaves++;
  if (wi < 0 || off > 1.5) out.stat.unmatched++;
  if (wi >= 0 && off <= 1.5 && walls[wi] && walls[wi].party) out.stat.party++;
  if (wi < 0 || off > 1.5 || (walls[wi] && walls[wi].party)) continue;
  out.stat.gutters++;
  const e = at(R, wi);
  const gy = ry + p[1] - 0.1;
  const o = off + 0.07;
  const u0 = (p[0] - e.a[0]) * e.dx + (p[2] - e.a[1]) * e.dz;
  const u1 = (q[0] - e.a[0]) * e.dx + (q[2] - e.a[1]) * e.dz;
  bar(out.a, W(e, u0, o, gy), W(e, u1, o, gy), UP, 0.065, 0.055, metal);
  if (snow > 0.2 && hh(sd, 72, wi) < 0.7) bar(out.a, W(e, u0, o, gy + 0.07), W(e, u1, o, gy + 0.07), UP, 0.075, 0.025 + 0.03 * snow, SN);
  if (snow > 0.3 && hh(sd, 73, wi) < 0.5) {
   const ni = 2 + Math.floor(hh(sd, 74, wi) * 4);
   for (let k = 0; k < ni; k++) spike(out.a, W(e, u0 + (u1 - u0) * hh(sd, 75 + k, wi), o, gy - 0.05), 0.018, 0.12 + 0.4 * hh(sd, 85 + k, wi), ICE);
  }
  gut.push({ wi, e, gy, o });
 }
 /* one downpipe per house, on a street wall when one has a gutter: gooseneck from the gutter back to the wall, pipe down, shoe kicking out at the foot */
 const pipe = gut.find(g => walls[g.wi] && walls[g.wi].street) || gut[0];
 let pipeU = -9;
 /* no eave to hang a pipe from (party eaves only, parapet roofs, churches): a plain downpipe on a free wall of the ground ring, up to the roof edge when the top ring is the ground ring, else to the first floor top */
 const wallPipe = () => {
  const same = R.length === R0.length && R.every((q, i) => q[0] === R0[i][0] && q[1] === R0[i][1]);
  const tallH = spec.style === 'church' ? spec.floors?.[0]?.h || 0 : 0; /* church tower (> 12 m storey): the pipe stops at the first string course, ~28% of the wall */
  const top = (tallH > 12 ? (spec.plinth || 0) + tallH * 0.2 : same ? ry : ys[1] || ry) - 0.15;
  const free = [...Array(n).keys()].filter(i => !(walls[i] && walls[i].party) && at(R0, i).len >= 1.2);
  const wi = free.find(i => walls[i] && walls[i].street) ?? free[0] ?? -1;
  if (wi < 0) return;
  const e = at(R0, wi);
  const off = spec.style === 'church' ? 1.0 : 0.22; /* churches: clear of the corner buttresses */
  const u = hh(sd, 76) < 0.5 ? off : e.len - off;
  const w = walls[wi] || {};
  const g0 = w.gy >= 0 ? Math.min(w.gy, spec.plinth || 0) : 0;
  /* churches: the plain pipe hangs in deep wall shade where a zinc pipe lit by the sky read as a bright white strip (u_wide9), so it is painted iron-dark */
  const pc = spec.style === 'church' ? iron : metal;
  bar(out.a, W(e, u, 0.11, g0 + 0.32), W(e, u, 0.11, top), e.n, 0.045, 0.045, pc);
  bar(out.a, W(e, u, 0.11, g0 + 0.32), W(e, u, 0.37, g0 + 0.06), e.r, 0.045, 0.045, pc);
  for (const t of [0.3, 0.7]) bar(out.a, W(e, u, 0, g0 + 0.3 + (top - g0 - 0.3) * t), W(e, u, 0.16, g0 + 0.3 + (top - g0 - 0.3) * t), UP, 0.05, 0.012, iron);
  out.stat.pipes++;
 };
 if (pipe) {
  const { e, gy, o, wi } = pipe;
  pipeU = hh(sd, 76) < 0.5 ? 0.22 : e.len - 0.22;
  const w = walls[wi] || {};
  const g0 = w.gy >= 0 ? Math.min(w.gy, spec.plinth || 0) : 0;
  out.stat.pipes++;
  const knee = gy - 0.55;
  const pz = 0.11;
  bar(out.a, W(e, pipeU, o, gy - 0.03), W(e, pipeU, pz, knee), e.r, 0.04, 0.04, metal);
  bar(out.a, W(e, pipeU, pz, knee + 0.04), W(e, pipeU, pz, g0 + 0.28), e.n, 0.045, 0.045, metal);
  bar(out.a, W(e, pipeU, pz, g0 + 0.32), W(e, pipeU, pz + 0.26, g0 + 0.06), e.r, 0.045, 0.045, metal);
  /* two wall clamps */
  for (const t of [0.3, 0.7]) bar(out.a, W(e, pipeU, 0, g0 + 0.3 + (knee - g0 - 0.3) * t), W(e, pipeU, pz + 0.05, g0 + 0.3 + (knee - g0 - 0.3) * t), UP, 0.05, 0.012, iron);
 }
 if (!pipe) wallPipe();
 if (pipeOnly) return out;
 /* house-number plaques beside the doors, at lintel height */
 for (const m of spec.modules || []) {
  if (m.type !== 'door' || !(m.wall >= 0 && m.wall < n)) continue;
  const e = at(R0, m.wall);
  let u = m.u + m.w / 2 + 0.36;
  if (u > e.len - 0.25) u = m.u - m.w / 2 - 0.36;
  const yc = m.y + Math.min(m.h, 2.1) - 0.12;
  const k = Math.floor(hh(sd, 77, m.wall) * 32);
  face(out.a, [W(e, u - 0.11, 0.025, yc - 0.0825), W(e, u + 0.11, 0.025, yc - 0.0825), W(e, u + 0.11, 0.025, yc + 0.0825), W(e, u - 0.11, 0.025, yc + 0.0825)], e.n, white, NUM(k));
 }
 /* shop: glow in the ground-floor shop windows, fascia board, bracket sign */
 const sh = spec.shop;
 if (!sh || !(sh.wall >= 0 && sh.wall < n)) return out;
 const e = at(R0, sh.wall);
 const wd = sh.word % SHOPS.length;
 /* ponytail: window size and recess mirror winOf in src/gen/buildings.js (floor 0, sash); keep the two in step or the glow misses the pane */
 const wf = (0.88 + 0.24 * hh(sd, 30)) * 1.1;
 const hf = (0.9 + 0.2 * hh(sd, 31, 0)) * 1.05;
 const rc = 0.15 + 0.08 * hh(sd, 32, 0);
 /* shop interior: type from the shop word, one shut-or-open draw per house, tungsten colour from the weighted list, brightness per type (linear vertex colour = colour x brightness x enc, as encLit) */
 const ty = shopType(sh.word);
 const shut = hh(sd, 79) < OLD.closed;
 let lw = hh(sd, 83) * OLD.light.reduce((q, x) => q + x[1], 0);
 const lc = (OLD.light.find(x => (lw -= x[1]) < 0) || OLD.light[0])[0];
 const lb = (OLD.bright[0] + (OLD.bright[1] - OLD.bright[0]) * hh(sd, 84)) * OLD.types[ty].bright * (shut ? 0.9 : 1);
 const glowC = lc.map(x => Math.min(1, x * lb) * OLD.enc);
 let top = 0;
 for (const m of spec.modules || []) {
  if (m.wall !== sh.wall || m.floor !== 0) continue;
  if (m.type === 'door') top = Math.max(top, m.y + m.h + 0.16);
  if (m.type !== 'window' || !m.shop) continue;
  const w = m.w * wf;
  const h = m.h * hf;
  top = Math.max(top, m.y + h + 0.2);
  const z = 0.02 - rc;
  const at0 = out.g.U.length;
  face(out.g, [W(e, m.u - w / 2, z, m.y), W(e, m.u + w / 2, z, m.y), W(e, m.u + w / 2, z, m.y + h), W(e, m.u - w / 2, z, m.y + h)], e.n, glowC.map(x => x * (0.9 + 0.2 * hh(sd, 82, m.u * 7 | 0))), white);
  roomUv(w, h, ty + (shut ? 4 : 0)).forEach((q, i) => {
   out.g.U[at0 + 2 * i] = q[0];
   out.g.U[at0 + 2 * i + 1] = q[1];
  });
 }
 /* fascia: 6.4 : 1 like its atlas cell, as tall as the room under the first-floor belt allows */
 const room = ys[1] - 0.08 - top;
 const fw = Math.min(Math.min(0.46, room) * 6.4, e.len - 0.8);
 const fh = fw / 6.4;
 if (fh > 0.2) {
  const uc = e.len / 2;
  const yb = top + (room - fh) / 2;
  face(out.a, [W(e, uc - fw / 2, 0.06, yb), W(e, uc + fw / 2, 0.06, yb), W(e, uc + fw / 2, 0.06, yb + fh), W(e, uc - fw / 2, 0.06, yb + fh)], e.n, white, FASCIA(wd));
  bar(out.a, W(e, uc - fw / 2 - 0.05, 0.035, yb + fh + 0.02), W(e, uc + fw / 2 + 0.05, 0.035, yb + fh + 0.02), UP, 0.04, 0.025, wood);
  bar(out.a, W(e, uc - fw / 2 - 0.03, 0.03, yb - 0.015), W(e, uc + fw / 2 + 0.03, 0.03, yb - 0.015), UP, 0.035, 0.018, wood);
  if (snow > 0.2) bar(out.a, W(e, uc - fw / 2 - 0.05, 0.04, yb + fh + 0.06), W(e, uc + fw / 2 + 0.05, 0.04, yb + fh + 0.06), UP, 0.04, 0.015 + 0.02 * snow, SN);
 }
 /* bracket sign: iron arm with a scroll brace on the first floor, near the wall end away from the downpipe; the board hangs edge-on to the wall, readable from both sides */
 if (spec.floors.length < 2) return out;
 const e1 = at(floorRing(spec, 1), sh.wall);
 let ub = hh(sd, 78) < 0.5 ? 0.5 : e1.len - 0.5;
 if (pipe && pipe.wi === sh.wall && Math.abs(pipeU - ub) < 1) ub = e1.len - ub;
 const ya = ys[1] + 0.5;
 bar(out.a, W(e1, ub, 0, ya), W(e1, ub, 1.08, ya), UP, 0.022, 0.022, iron);
 bar(out.a, W(e1, ub, 0, ya + 0.4), W(e1, ub, 0.62, ya), e1.r, 0.014, 0.014, iron);
 bar(out.a, W(e1, ub, 0.012, ya - 0.06), W(e1, ub, 0.012, ya + 0.46), e1.n, 0.03, 0.012, iron);
 const z0 = 0.36;
 const z1 = 1.02;
 const bh = (z1 - z0) / (256 / 144);
 const yt = ya - 0.045;
 const B = BLADE(wd);
 for (const s of [1, -1]) {
  const P = (z, y) => add(W(e1, ub, z, y), scl(e1.r, s * 0.018));
  const nn = scl(e1.r, s);
  /* seen from +r the reader's right is +z (out of the wall), from -r it is -z */
  if (s > 0) face(out.a, [P(z0, yt - bh), P(z1, yt - bh), P(z1, yt), P(z0, yt)], nn, white, B);
  else face(out.a, [P(z1, yt - bh), P(z0, yt - bh), P(z0, yt), P(z1, yt)], nn, white, B);
 }
 bar(out.a, W(e1, ub, z0, yt + 0.012), W(e1, ub, z1, yt + 0.012), UP, 0.022, 0.012, iron);
 return out;
}
