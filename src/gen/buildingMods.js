/*
 * buildingMods - geometry for the BuildingSpec modules: windows (sash / arched / hatch), doors, shutters, timber posts and braces, signs, dormers, chimneys,
 * and basic versions of the modern modules (ribbon window, curtain grid, balcony, canopy, rooftop units). Every function draws into a BGeo `B`
 * in a wall frame f (local x along the wall, y world up, z out of the wall); `pal` is the building palette { frame, trim, glass, ... } in sRGB.
 */
import { toW, frameOf } from './bgeo.js';
import KIT from '../lib/streetKit.json' with { type: 'json' };
import LOOK from './buildingLook.json' with { type: 'json' };
import { dressWindow_, aerial_, acUnit_, balconyClutter_, mullion_, transom_, sillStain_, revealSill_ } from './buildingDetail.js';
import MM from '../graph/nodes/building/styles/modernModules.json' with { type: 'json' };
import ML from '../graph/nodes/building/styles/modernLook.json' with { type: 'json' };
import { signQuad, signWord, wordEm } from './signText.js';

/* colours and the window / door kit: buildingLook.json; modern module sizes shared with styles/modernModules.json */
const FD = LOOK.facadeDetail; /* per-window variation: buildingLook.json facadeDetail */
const lerp = (r, t) => r[0] + (r[1] - r[0]) * t;
const SC = LOOK.snowCaps; /* snow cap tuning: buildingLook.json snowCaps */
const { glass: GLASS, dark: DARK, white: WHITE, alu: ALU, blinds: BLINDS, brightDoors: BRIGHT_DOORS, grid: GRID, replaced: RP, modern: MC } = LOOK;

/* integer hash -> [0,1): a stream separate from mul(seed), so adding variation never shifts the seeded rng draws */
export const hh = (a, b = 0, c = 0) => {
 let x = Math.imul(a | 0, 0x27d4eb2d) ^ Math.imul(b | 0, 0x165667b1) ^ Math.imul(c | 0, 0x9e3779b1);
 x = Math.imul(x ^ (x >>> 15), 0x85ebca6b);
 x = Math.imul(x ^ (x >>> 13), 0xc2b2ae35);
 x ^= x >>> 16;
 return (x >>> 0) / 4294967296;
};
/* smooth 2D value noise [0,1) on an integer lattice keyed by s */
/* per-window hash (own stream): keyed by wall, u and y, so a window module and its shutter module draw the same values */
export const wh = (sd, m, salt) => hh(sd + salt * 7919, (m.wall | 0) * 4099 + Math.round(m.u * 10), Math.round(m.y * 10));
export const vn = (s, x, y) => {
 const ix = Math.floor(x);
 const iy = Math.floor(y);
 const fx = x - ix;
 const fy = y - iy;
 const ux = fx * fx * (3 - 2 * fx);
 const uy = fy * fy * (3 - 2 * fy);
 const a = hh(s, ix, iy);
 const b = hh(s, ix + 1, iy);
 const c = hh(s, ix, iy + 1);
 const d = hh(s, ix + 1, iy + 1);
 return a + (b - a) * ux + (c - a + (a - b - c + d) * ux) * uy;
};

/* snow on a flat top of a facade module (sill, box, ledge, canopy, rail ...): a rounded pillow (buildingLook.json snowCaps.round): a lofted grid, tucked against the wall (z0 = wall side),
   crest at `peak` of the depth, a front roll that overhangs the edge and droops below the surface, rounded run ends, lumpy per vertex (world-keyed noise, so neighbours agree), resting
   exactly on the host's top surface `top` (bottom row on the surface, no gap, no float). Thickness from the scene snow like the roof slabs, varied per place (own hash). Runs longer than
   the kind's seg are cut into pieces of slightly different depth, only the true run ends are rounded. Merged into the 'rsnow' buffer, so no extra draw call. Records B.caps for the checks. */
export function snowCap(B, f, pal, kind, cx, top, z0, z1, w, meta, kk = 1) {
 const S = SC[kind];
 /* modern metalwork: a ledge under 10 cm deep holds no snow, and the deeper ones only keep it in patches (own hash), never a continuous ruler line */
 if (pal.mod && kind === 'ledge') {
  if (z1 - z0 < 0.1) return;
  if (hh(pal.seed + 231, Math.round(cx * 10) + Math.round(top * 7), Math.round(z1 * 100)) < 0.45) return;
 }
 if (!S || !(pal.sn >= SC.minSn) || w < 0.05 || z1 <= z0) return;
 const R = SC.round;
 const p = toW(f, cx, top, (z0 + z1) / 2);
 const th = kk * S.k * (SC.base + SC.gain * pal.sn) * (0.8 + 0.4 * hh(pal.seed + 211, Math.round(p[0] * 10), Math.round(p[1] * 10) + Math.round(p[2] * 10) * 977));
 let n = S.seg && w > S.seg ? Math.ceil(w / S.seg) : 1;
 if (w > R.gapMin && n < 2) n = 2;
 const sw = w / n;
 /* broken run: a melted / blown-off gap at some piece boundaries (own hash), the pieces beside it get rounded ends */
 const gapAt = i => i > 0 && i < n && w > R.gapMin && hh(pal.seed + 215, Math.round(p[0] * 10) + i, Math.round(p[1] * 10) + Math.round(p[2] * 10) * 977) < R.gapOdds;
 const hw = hh(pal.seed + 216, Math.round(p[0] * 10), Math.round(p[1] * 10) + Math.round(p[2] * 10) * 977);
 const windDir = hw < 0.5 ? 1 : -1;
 const windK = R.windLip * (0.4 + 1.2 * hh(pal.seed + 217, Math.round(p[0] * 10), Math.round(p[1] * 10) + Math.round(p[2] * 10) * 977));
 const zf = z1 + S.lip + R.lip;
 const zb = z0 - 0.01;
 (B.caps ||= []);
 const buf = B.buf('rsnow');
 for (let i = 0; i < n; i++) {
  const gL = gapAt(i);
  const gR = gapAt(i + 1);
  const xa = cx - w / 2 + sw * i - (i === 0 ? S.lip : 0.02) + (gL ? R.gapW / 2 : 0);
  const xb = cx - w / 2 + sw * (i + 1) + (i === n - 1 ? S.lip : 0.02) - (gR ? R.gapW / 2 : 0);
  const rL = i === 0 || gL;
  const rR = i === n - 1 || gR;
  const k = n > 1 ? 0.85 + 0.3 * hh(pal.seed + 212, Math.round(p[0] * 10) + i, Math.round(p[1] * 10) + Math.round(p[2] * 10) * 977) : 1;
  const T = th * k;
  const endR = Math.min(R.endR, (xb - xa) / 2);
  /* columns: uniform along the run, plus extra ones inside the rounded true ends so the end stays round */
  const x0c = xa + (rL ? endR : 0);
  const x1c = xb - (rR ? endR : 0);
  const mid = Math.max(1, Math.ceil((x1c - x0c) / (pal.mod ? R.colsMod : R.cols)));
  const xsC = [xa, ...(rL ? [xa + endR * 0.22, xa + endR * 0.5, xa + endR * 0.78] : [])];
  for (let c = rL ? 0 : 1; c <= mid; c++) xsC.push(x0c + ((x1c - x0c) * c) / mid);
  if (rR) xsC.push(xb - endR * 0.78, xb - endR * 0.5, xb - endR * 0.22, xb);
  const xs = xsC.filter((x, q) => !q || x - xsC[q - 1] > 1e-4);
  const nc = xs.length - 1;
  const nr = pal.mod ? R.rowsMod : R.rows;
  /* surface point of the pillow at local x and depth share s (s > 1: the closing row under the front lip) */
  const F = (x, s) => {
   const zfx = zf + windK * (Math.max(0, windDir > 0 ? (x - xa) / (xb - xa) : (xb - x) / (xb - xa)) ** 1.6);
   if (s > 1) return [x, top + 0.002, zfx - 0.025];
   const q = toW(f, x, 0, zb + s * (zfx - zb));
   const t = s <= R.peak ? 0 : (s - R.peak) / (1 - R.peak);
   let prof = s <= R.peak ? R.wall + (1 - R.wall) * Math.sin((Math.PI / 2) * (s / R.peak)) : Math.cos((Math.PI / 2) * t ** 1.2);
   const de = Math.min(rL ? x - xa : 1e9, rR ? xb - x : 1e9);
   const e = de >= endR ? 1 : Math.sqrt(Math.max(0, 1 - (1 - de / endR) ** 2));
   const bm = 1 + R.bulge * Math.sin((Math.PI * (x - xa)) / (xb - xa));
   const nz = 1 + R.noise * 2 * (vn(pal.seed + 213, q[0] * 2.3 + q[1] * 1.7, q[2] * 2.3) - 0.5);
   /* slow thickness waves along the run (drifts piling and thinning) */
   const wv = 1 + R.wave * 2 * (vn(pal.seed + 214, (q[0] + q[2]) * R.waveF, q[1] * 0.3 + 0.5) - 0.5);
   return [x, top + (T * bm * prof * nz * wv - R.droop * T * t ** 2.5) * e, zb + s * (zfx - zb)];
  };
  const sRow = j => (j > nr ? 1.05 : j / nr);
  const base = buf.P.length / 3;
  for (let j = 0; j <= nr + 1; j++) {
   for (let c = 0; c <= nc; c++) {
    const x = xs[c];
    const s = sRow(j);
    const P0 = F(x, s);
    const dx = F(Math.min(xb, x + 0.02), s);
    const dx0 = F(Math.max(xa, x - 0.02), s);
    const ds = F(x, Math.min(1, s + 0.02));
    const ds0 = F(x, Math.max(0, s - 0.02));
    const tx = [dx[0] - dx0[0], dx[1] - dx0[1], dx[2] - dx0[2]];
    const ts = [ds[0] - ds0[0], ds[1] - ds0[1], ds[2] - ds0[2]];
    const ln = j > nr ? [0, -0.3, 1] : [ts[1] * tx[2] - ts[2] * tx[1], ts[2] * tx[0] - ts[0] * tx[2], ts[0] * tx[1] - ts[1] * tx[0]];
    const ll = Math.hypot(ln[0], ln[1], ln[2]) || 1;
    const wp = toW(f, P0[0], P0[1], P0[2]);
    buf.P.push(wp[0], wp[1], wp[2]);
    buf.N.push((f.r[0] * ln[0] + f.n[0] * ln[2]) / ll, ln[1] / ll, (f.r[2] * ln[0] + f.n[2] * ln[2]) / ll);
    buf.C.push(Math.min(0.9, pal.SNOW[0]), Math.min(0.9, pal.SNOW[1]), Math.min(0.9, pal.SNOW[2]));
    /* uv skewed by height (SC.round.uvSkew): the front roll and the sides are steep, a plain (x, z) projection stretched the grain into vertical streaks there */
    buf.U.push(wp[0] + R.uvSkew * (wp[1] - top), wp[2] + R.uvSkew * (wp[1] - top));
   }
  }
  const W = nc + 1;
  for (let j = 0; j <= nr; j++) {
   for (let c = 0; c < nc; c++) {
    const a0 = base + j * W + c;
    const b0 = a0 + 1;
    const c0 = a0 + W + 1;
    const d0 = a0 + W;
    for (const [u, v, q] of [[a0, d0, c0], [a0, c0, b0]]) {
     const g = [0, 1, 2].map(m => [u, v, q].map(id => buf.P[id * 3 + m]));
     const e1 = [g[0][1] - g[0][0], g[1][1] - g[1][0], g[2][1] - g[2][0]];
     const e2 = [g[0][2] - g[0][0], g[1][2] - g[1][0], g[2][2] - g[2][0]];
     const cr = [e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]];
     const nv = [u, v, q].reduce((acc, id) => acc + cr[0] * buf.N[id * 3] + cr[1] * buf.N[id * 3 + 1] + cr[2] * buf.N[id * 3 + 2], 0);
     if (nv >= 0) buf.I.push(u, v, q);
     else buf.I.push(u, q, v);
    }
   }
  }
  B.caps.push({ kind, bottom: top, surface: top, top: top + T * (1 + R.bulge * 0.5), wall: meta ? meta.wall : -1, u: meta ? meta.u : 0, y: meta ? meta.y : 0 });
 }
}

/* arch outline from the left spring (-w/2, yb) to the right spring (w/2, yb) as [x, y] points: semicircle, or equilateral pointed (gothic, apex yb + 0.866 w) */
export const archPts = (w, yb, gothic) => {
 const o = [];
 if (gothic) {
  for (let i = 0; i <= 4; i++) {
   const t = Math.PI - (Math.PI / 3) * (i / 4);
   o.push([w / 2 + w * Math.cos(t), yb + w * Math.sin(t)]);
  }
  for (let i = 1; i <= 4; i++) {
   const t = Math.PI / 3 - (Math.PI / 3) * (i / 4);
   o.push([-w / 2 + w * Math.cos(t), yb + w * Math.sin(t)]);
  }
  return o;
 }
 for (let i = 0; i <= 8; i++) o.push([Math.cos(Math.PI * (1 - i / 8)) * w / 2, yb + Math.sin(Math.PI * i / 8) * w / 2]);
 return o;
};
export const archRise = (w, gothic) => (gothic ? 0.866 * w : w / 2);

/* strip of quads between two arch outlines (same point count) on the plane z of frame f, facing out */
const archStrip = (B, k, f, o, i, z, col) => {
 for (let j = 0; j + 1 < o.length; j++) B.quad(k, toW(f, o[j][0], o[j][1], z), toW(f, o[j + 1][0], o[j + 1][1], z), toW(f, i[j + 1][0], i[j + 1][1], z), toW(f, i[j][0], i[j][1], z), f.n, col);
};
/* a thin stone bar from (x0, y0) to (x1, y1), t wide, on plane z */
const barQ = (B, k, f, x0, y0, x1, y1, t, z, col) => {
 const l = Math.hypot(x1 - x0, y1 - y0) || 1;
 const nx = ((y1 - y0) / l) * t / 2;
 const ny = ((x0 - x1) / l) * t / 2;
 B.quad(k, toW(f, x0 + nx, y0 + ny, z), toW(f, x1 + nx, y1 + ny, z), toW(f, x1 - nx, y1 - ny, z), toW(f, x0 - nx, y0 - ny, z), f.n, col);
};
/* church lancet window (gothic data: buildingLook.json "gothic.window"): stone surround on the wall, stepped chamfer reveal, a mullion with Y tracery and an oculus in the head,
   leaded glass (tinted cells + came bars). f = frame set back by rc, fo = wall frame. lit: glass glows warm, cells vary. */
function gothicWindow_(B, m, f, fo, pal, lv, g, gk, rc) {
 const GW = LOOK.gothic.window;
 const { w, h, y } = m;
 const rise = archRise(w, true);
 const yb = y + h - rise;
 const st = pal.trim.map(x => x * GW.stone);
 const sd = st.map(x => x * GW.stoneDark);
 const sw = GW.surroundW;
 const cs = GW.stepW;
 const zs = rc * GW.stepAt;
 /* stone surround proud of the wall: two jambs and a pointed arch ring */
 for (const s of [-1, 1]) B.box(pal.wk, fo, s * (w / 2 + sw / 2), (y + yb) / 2, GW.surroundD / 2, sw, yb - y, GW.surroundD, st, 'bd');
 archStrip(B, pal.wk, fo, archPts(w + 2 * sw, yb, true), archPts(w, yb, true), GW.surroundD, st);
 /* chamfer: a narrower step half way into the reveal */
 for (const s of [-1, 1]) B.box(pal.wk, f, s * (w / 2 - cs / 2), (y + yb) / 2, zs / 2 + 0.02, cs, yb - y, zs - 0.04, sd, 'bd');
 archStrip(B, pal.wk, f, archPts(w, yb, true), archPts(w - 2 * cs, yb, true), zs, sd);
 /* glass: tinted cells in the straight part (two lights), one pane in the head */
 const wi = w - 2 * cs;
 const mw = GW.mullionW;
 const tint = (i, j) => {
  const t = GW.tints[Math.floor(hh(pal.seed + 41, i, j) * GW.tints.length)];
  const v = lv ? 1 + GW.litVar * (hh(pal.seed + 42, i, j) - 0.5) * 2 : 1 + GW.tintVar * (hh(pal.seed + 43, i, j) - 0.5) * 2;
  return (lv ? g : t).map(x => x * v);
 };
 const nr = Math.max(1, Math.round((yb - y) / GW.cellH));
 const ch = (yb - y) / nr;
 const lights = [[-wi / 2, -mw / 2], [mw / 2, wi / 2]];
 const k0 = Math.round(m.u * 10) + (m.wall | 0) * 97;
 lights.forEach(([x0, x1], li) => {
  const nc = GW.cols;
  for (let r = 0; r < nr; r++) for (let c = 0; c < nc; c++) {
   const xa = x0 + ((x1 - x0) * c) / nc;
   const xb = x0 + ((x1 - x0) * (c + 1)) / nc;
   B.quad(gk, toW(f, xa, y + ch * r, 0.015), toW(f, xb, y + ch * r, 0.015), toW(f, xb, y + ch * (r + 1), 0.015), toW(f, xa, y + ch * (r + 1), 0.015), f.n, tint(k0 + li * 5 + c, r + Math.round(y * 3)));
  }
  /* came: horizontal bars across the light, vertical bars between cells */
  for (let r = 0; r <= nr; r++) barQ(B, pal.fk, f, x0, y + ch * r, x1, y + ch * r, GW.bar, 0.03, GW.came);
  for (let c = 0; c <= nc; c++) {
   const xc = x0 + ((x1 - x0) * c) / nc;
   barQ(B, pal.fk, f, xc, y, xc, yb, GW.bar, 0.03, GW.came);
  }
 });
 const A = archPts(wi, yb, true);
 B.poly(gk, [[-wi / 2, yb], ...A.slice(1)].map(p => toW(f, p[0], p[1], 0.015)), f.n, tint(k0 + 9, 77), { concave: true });
 /* head: mullion up into a Y of two arms, an oculus ring above */
 const ym = yb + rise * GW.mullionTop;
 B.box(pal.wk, f, 0, (y + ym) / 2, GW.mullionZ, mw, ym - y, GW.mullionD, st, 'bd');
 const ax = w * GW.armX;
 const ay = yb + rise * GW.armY;
 for (const s of [-1, 1]) barQ(B, pal.wk, f, 0, ym, s * ax, ay, GW.armW, GW.mullionZ + GW.mullionD / 2, st);
 const R = w * GW.oculusR;
 const oy = yb + rise * GW.oculusY;
 const N = GW.oculusSeg;
 const ring = r => [...Array(N)].map((_, i) => [Math.cos((i / N) * 6.2832) * r, oy + Math.sin((i / N) * 6.2832) * r]);
 archStrip(B, pal.wk, f, [...ring(R), ring(R)[0]], [...ring(R - GW.ringW), ring(R - GW.ringW)[0]], GW.mullionZ + GW.mullionD / 2, st);
 /* impost band where the arch springs */
 B.box(pal.wk, f, 0, yb, GW.mullionZ, w, 0.05, GW.mullionD, sd, 'bd');
}

/* church door (gothic data: buildingLook.json "gothic.door"): pointed-arch oak double leaf set back in a deep stone surround, planks, a centre gap, iron straps and ring handles */
function gothicDoor_(B, m, f, pal) {
 const GD = LOOK.gothic.door;
 const { w, h, y } = m;
 const yb = y + h;
 const rise = archRise(w, true);
 const oak = GD.oak[Math.floor(wh(pal.seed, m, 9) * GD.oak.length)];
 const st = pal.trim.map(x => x * GD.stone);
 const sdk = st.map(x => x * GD.soffit);
 const sw = GD.surroundW;
 const rv = GD.reveal;
 const z = GD.leafZ;
 /* leaves: planks (vertex colour varies per plank), the pointed head filled with boards */
 const np = GD.planks;
 for (const s of [-1, 1]) {
  for (let i = 0; i < np; i++) {
   const xa = s * ((w / 2) * (i / np)) + (s > 0 ? GD.gap / 2 : -GD.gap / 2);
   const xb = s * ((w / 2) * ((i + 1) / np));
   const v = 1 + GD.plankVar * (hh(pal.seed + 51, i, s + 2 + (m.wall | 0) * 7) - 0.5) * 2;
   const c = oak.map(x => x * v);
   B.quad(pal.fk, toW(f, xa, y, z), toW(f, xb, y, z), toW(f, xb, yb, z), toW(f, xa, yb, z), f.n, c);
  }
 }
 const A = archPts(w, yb, true);
 const half = (pts, c) => B.poly(pal.fk, pts.map(p => toW(f, p[0], p[1], z)), f.n, c, { concave: true });
 half([[-w / 2, yb], ...A.slice(1)], oak.map(x => x * 0.9));
 B.quad(pal.fk, toW(f, -GD.gap / 2, y, z + 0.004), toW(f, GD.gap / 2, y, z + 0.004), toW(f, GD.gap / 2, yb + rise * 0.55, z + 0.004), toW(f, -GD.gap / 2, yb + rise * 0.55, z + 0.004), f.n, GD.iron);
 /* iron straps: a hinge strap from each outer edge, plus a ring handle at the centre */
 for (const s of [-1, 1]) {
  for (const fy of GD.strapY) {
   const yc = y + h * fy;
   B.box(pal.fk, f, s * (w / 2) * (1 - GD.strapLen / 2), yc, z + 0.012, (w / 2) * GD.strapLen, GD.strapH, 0.02, GD.iron, 'bd');
  }
  B.box(pal.fk, f, s * 0.14, y + h * 0.48, z + 0.03, GD.ring, GD.ring, 0.02, GD.iron);
 }
 /* stone surround, deep: two jambs and a pointed arch ring, with the soffit between the leaf plane and the surround face */
 for (const s of [-1, 1]) B.box(pal.wk, f, s * (w / 2 + sw / 2), (y + yb) / 2, rv / 2, sw, h, rv, st, 'bd');
 archStrip(B, pal.wk, f, archPts(w + 2 * sw, yb, true), A, rv, st);
 for (let j = 0; j + 1 < A.length; j++) {
  const dx = A[j + 1][0] - A[j][0];
  const dy = A[j + 1][1] - A[j][1];
  const l = Math.hypot(dx, dy) || 1;
  const nrm = [dy / l, -dx / l];
  const cxm = (A[j][0] + A[j + 1][0]) / 2;
  const inward = nrm[0] * -cxm + nrm[1] * (y + h / 2 - (A[j][1] + A[j + 1][1]) / 2) > 0 ? 1 : -1;
  const nw = [f.r[0] * nrm[0] * inward, nrm[1] * inward, f.r[2] * nrm[0] * inward];
  B.quad(pal.wk, toW(f, A[j][0], A[j][1], z), toW(f, A[j + 1][0], A[j + 1][1], z), toW(f, A[j + 1][0], A[j + 1][1], rv), toW(f, A[j][0], A[j][1], rv), nw, sdk);
 }
 /* keystone-ish stone cap over the apex is the ring itself; snow on the surround top is left to the wall caps */
}

/* rc = recess: glass and frame sit rc behind the wall plane (the wall has a hole, see buildings.js); sill and lintel stay proud on the wall plane */
/* window spill (streetKit.json road.windowSpill): a lit pane / shop pane / door at local x = xc, sill y, half width hw records a warm patch for the street light bake (poolLight.js makeSpillLight);
   u = hash draw against the odds, s = strength (0 = dark = nothing). Dark windows never call it. Recorded in B.spills as [x, y, z, nx, nz, rx, rz, hw, s] (street frame, y above the base) */
export function spill_(B, f, xc, y, hw, s, u, odds) {
 if (!(s > 0) || u >= odds) return;
 const o = toW(f, xc, y, 0);
 (B.spills ??= []).push([o[0], y, o[2], f.n[0], f.n[2], f.r[0], f.r[2], hw, s]);
}
export function window_(B, m, f, pal, lit, rc = 0) {
 const { w, h, y } = m;
 const fr = 0.06;
 /* lit: 0 dark, 1 curtains drawn (dim 2400K), 2 warm (2800K), 3 bright (3200K); true = 3 */
 const lv = lit === true ? 3 : lit || 0;
 spill_(B, f, 0, y, w / 2, [0, 0.35, 0.8, 1][lv], wh(pal.seed, m, 13), KIT.road.windowSpill.odds);
 const g = lv ? [[0, 0, 0], [0.55, 0.36, 0.2], [0.85, 0.62, 0.34], [0.95, 0.78, 0.52]][lv] : GLASS;
 const gk = lv ? 'wglass' + lv : 'wglass';
 const c = y + h / 2;
 const fo = f;
 if (rc) f = { ...f, o: f.o.map((x, i) => x - f.n[i] * rc) };
 const sillD = 0.15 + 0.9 * rc;
 const sillZ = (0.15 - 0.9 * rc) / 2;
 const trim = pal.trim;
 const sill = () => {
  B.box(pal.fk, fo, 0, y - 0.03, sillZ, w + 0.2, 0.07, sillD, trim);
  B.box(pal.fk, fo, 0, y - 0.1, 0.05, w + 0.08, 0.07, 0.1, trim.map(x => x * 0.93));
  /* snow on the proud part of the sill (top = y + 0.005), banked against the wall plane, clear of the recessed glass */
  /* per window (own hash): some sills are bare, the cap is thin or thick, and some cover only part of the sill */
  const SV = FD.sill;
  if (wh(pal.seed, m, 31) >= SV.bare) {
   const cw = wh(pal.seed, m, 32) < SV.partial ? (w + 0.2) * lerp(SV.partialW, wh(pal.seed, m, 33)) : w + 0.2;
   const cc = (wh(pal.seed, m, 34) - 0.5) * (w + 0.2 - cw);
   snowCap(B, fo, pal, 'sill', cc, y + 0.005, 0, 0.15, cw, m, lerp([SV.thin, SV.thick], wh(pal.seed, m, 35)));
  }
 };
 /* pane, a hair proud of the frame plane; arched windows get a round or pointed head */
 if (m.var === 'arched' && h > w * 1.3 && pal.gothic) {
  gothicWindow_(B, m, f, fo, pal, lv, g, gk, rc);
  sill();
  return;
 }
 if (m.var === 'arched' && h > w * 1.3) {
  const rise = archRise(w, pal.gothic);
  const yb = y + h - rise;
  const A = archPts(w, yb, pal.gothic);
  const pts = [[-w / 2, y], [w / 2, y], ...A.slice().reverse()];
  B.poly(gk, pts.map(p => toW(f, p[0], p[1], 0.015)), f.n, g, { concave: true });
  B.box(pal.fk, f, 0, y + (h - rise) / 2, 0.04, fr, h - rise, 0.06, pal.frame);
  B.box(pal.fk, f, -w / 2, y + (h - rise) / 2, 0.04, fr, h - rise, 0.08, pal.frame);
  B.box(pal.fk, f, w / 2, y + (h - rise) / 2, 0.04, fr, h - rise, 0.08, pal.frame);
  B.box(pal.fk, f, 0, yb, 0.04, w, fr, 0.06, pal.frame);
  if (pal.gothic) B.box(pal.fk, f, 0, yb + rise * 0.45, 0.04, fr, rise * 0.9, 0.06, pal.frame);
  sill();
  return;
 }
 /* replaced windows (own hash): a modern single pane in a white or grey frame, or a white tilt-turn with a heavy centre post; the rest the house's old pane grid */
 const rp = wh(pal.seed, m, 1);
 const kind = m.var === 'hatch' ? 'hatch' : rp < RP.single ? 'single' : rp < RP.tilt ? 'tilt' : 'grid';
 const fc = kind === 'single' ? (wh(pal.seed, m, 2) < RP.singleWhite ? WHITE : ALU) : kind === 'tilt' ? WHITE : pal.frame;
 const wk = hh(pal.seed + 3, Math.round(fo.o[0] * 10), Math.round(y * 10) + Math.round(fo.o[2] * 10) * 977);
 /* dark panes pick up a little sky (varied per window); lit ones are warm */
 const gc = lv ? g : [GLASS[0] * (0.7 + 0.9 * wk), GLASS[1] * (0.7 + 0.9 * wk), GLASS[2] * (0.8 + 1.1 * wk)];
 /* lit pane: own dim and warm / cool shift per window, pane-local uv (0..1) for the ceiling-light falloff (propmats wglassq, buildingLook winGlow) */
 const WG = LOOK.winGlow;
 /* per-window room seed carried in the integer part of the pane uv.x (propmats wglassq decodes it: u = (fract(x) - 0.001) / 0.998, seed = floor(x)); constant over the window so frost grids and blind quads agree */
 const WK = Math.floor(wh(pal.seed, m, 6) * 64);
 const wu = (u, v) => [0.001 + 0.998 * u + WK, v];
 const wd = WG.dim[0] + (WG.dim[1] - WG.dim[0]) * wk;
 const ww = (wh(pal.seed, m, 5) - 0.5) * 2 * WG.warm;
 const gl = lv ? [g[0] * wd * (1 + ww), g[1] * wd, g[2] * wd * (1 - ww)] : gc;
 /* frost at the lower corners of old-town panes with snow lying (facadeDetail.frost): the glass becomes a small grid whose vertex colours fade to frost white towards a lower corner, with a noisy edge (soft gradient, no extra translucent geometry); own hash per window and corner */
 const FR = FD.frost;
 const fc2 = [];
 if (FR && kind !== 'hatch' && pal.sn >= SC.minSn && !pal.mod) {
  for (const sd of [-1, 1]) {
   if (wh(pal.seed, m, 80 + sd) >= FR.odds * Math.min(1, pal.sn * 2)) continue;
   fc2.push({ sd, r: lerp(FR.r, wh(pal.seed, m, 90 + sd)) * Math.min(w, h * 0.8) / 0.8 });
  }
 }
 if (!fc2.length) {
  B.quad(lv ? 'wglassq' + lv : gk, toW(f, -w / 2, y, 0.015), toW(f, w / 2, y, 0.015), toW(f, w / 2, y + h, 0.015), toW(f, -w / 2, y + h, 0.015), f.n, gl, lv ? { uv: [wu(0, 0), wu(1, 0), wu(1, 1), wu(0, 1)] } : undefined);
 } else {
  const NX = FR.grid[0];
  const NY = FR.grid[1];
  /* rows crowd towards the bottom edge (power rowPow) where the frost lives: a fine ragged fringe without more triangles */
  const vc = (ix, iy) => {
   const x = -w / 2 + (w * ix) / NX;
   const ry = (iy / NY) ** FR.rowPow;
   const yy = y + h * ry;
   let t = 0;
   for (const C of fc2) {
    const d = Math.hypot((x - C.sd * w / 2) / C.r, (yy - y) / (C.r * 1.15));
    const nz = 0.8 + 0.3 * wh(pal.seed + 7 * ix + 13 * iy, m, 120 + C.sd);
    t = Math.max(t, Math.min(1, Math.max(0, 1 - d * nz)) ** FR.soft);
   }
   /* the bottom edge: a broken band edgeH of the pane tall, patchy along the width (noise per column and row) */
   const eb = Math.max(0, 1 - (ry * h) / (FR.edgeH * h * (0.5 + wh(pal.seed + 5 * ix, m, 130))));
   t = Math.max(t, FR.edge * eb * (0.75 + 0.5 * wh(pal.seed + 11 * ix + 3 * iy, m, 131)));
   t = Math.min(1, t * FR.gain) * FR.k;
   /* vertex colour keeps a soft base share (FR.base, the tracer reads it); the crystalline frost shader (propmats frostMask) reads f = (amount, pane-local x, y) */
   return { p: toW(f, x, yy, 0.015), u: [ix / NX, ry], f: [t, x + 40 * wh(pal.seed, m, 140), yy - y + 40 * wh(pal.seed, m, 141)], c: gl.map((v, i) => v + (Math.max(FR.col[i], v) - v) * t * FR.base) };
  };
  const G = [];
  for (let iy = 0; iy <= NY; iy++) {
   G.push([]);
   for (let ix = 0; ix <= NX; ix++) G[iy].push(vc(ix, iy));
  }
  for (let iy = 0; iy < NY; iy++) {
   for (let ix = 0; ix < NX; ix++) {
    const q = [G[iy][ix], G[iy][ix + 1], G[iy + 1][ix + 1], G[iy + 1][ix]];
    B.quad(lv ? 'wglassq' + lv : gk, q[0].p, q[1].p, q[2].p, q[3].p, f.n, (p, i) => q[i].c, { ...(lv && { uv: q.map(v => wu(v.u[0], v.u[1])) }), fr: q.map(v => v.f) });
   }
  }
 }
 /* inner reveal: the wall thickness around the opening */
 const rv = pal.wall.map(x => x * 0.8);
 B.box(pal.wk, f, -w / 2 - 0.02, c, 0.0, 0.04, h, 0.06, rv);
 B.box(pal.wk, f, w / 2 + 0.02, c, 0.0, 0.04, h, 0.06, rv);
 B.box(pal.wk, f, 0, y + h + 0.02, 0.0, w + 0.08, 0.04, 0.06, rv);
 B.box(pal.wk, f, 0, y - 0.02, 0.0, w + 0.08, 0.04, 0.06, rv);
 B.box(pal.fk, f, -w / 2, c, 0.04, fr, h, 0.07, fc);
 B.box(pal.fk, f, w / 2, c, 0.04, fr, h, 0.07, fc);
 B.box(pal.fk, f, 0, y + h, 0.04, w + fr, fr, 0.07, fc);
 B.box(pal.fk, f, 0, y, 0.04, w + fr, fr, 0.07, fc);
 /* curtain shadow bands in front of the glow: a side curtain, a valance, sometimes both sides */
 if (lv) {
  const cc = lv === 1 ? [0.3, 0.14, 0.08] : [0.2 + 0.2 * wk, 0.1 + 0.1 * wk, 0.05];
  const cw = w * (lv === 1 ? 0.5 : 0.1 + 0.12 * wk);
  const bl = wh(pal.seed, m, 3);
  /* about a third: a roller blind pulled a quarter to three quarters down instead of the side curtains and valance; a few have no curtains at all */
  if (bl < 0.32) {
   const bh = h * (0.25 + 0.5 * wh(pal.seed, m, 4));
   /* lit room: the blind is lit from behind (a dimmer warm fabric, same ceiling-light falloff as the pane, brightest at the top), not a flat grey slab beside a bright strip */
   const v0 = 1 - bh / h;
   B.quad('wglassq' + lv, toW(f, -w / 2, y + h - bh, 0.022), toW(f, w / 2, y + h - bh, 0.022), toW(f, w / 2, y + h, 0.022), toW(f, -w / 2, y + h, 0.022), f.n, gl.map((x, i) => x * WG.blind * [1, 0.95, 0.85][i]), { uv: [wu(0, v0), wu(1, v0), wu(1, 1), wu(0, 1)] });
  } else if (bl > 0.9) {
   /* bare window */
  } else {
   B.box('plain', f, -w / 2 + cw / 2, c, 0.022, cw, h * 0.98, 0.012, cc);
   if (wk > 0.45 || lv === 1) B.box('plain', f, w / 2 - cw / 2, c, 0.022, cw, h * 0.98, 0.012, cc);
   B.box('plain', f, 0, y + h - h * 0.07, 0.022, w, h * 0.14, 0.012, cc);
  }
 }
 if (m.var !== 'hatch') dressWindow_(B, m, f, pal, lv, BLINDS);
 if (m.var !== 'hatch') {
  /* glazing bars: the house's 2 / 4 / 6 / 9 pane grid (one more column on wide windows); tilt-turn: one heavy centre post; single pane: none */
  if (kind === 'tilt') B.box(pal.fk, f, 0, c, 0.04, 0.08, h, 0.07, fc);
  if (kind === 'grid') {
   const [gc0, gr] = GRID[pal.panes] || GRID[6];
   const gcn = gc0 + (w > 1.1 ? 1 : 0);
   for (let i = 1; i < gcn; i++) B.box(pal.fk, f, -w / 2 + (w * i) / gcn, c, 0.04, 0.035, h, 0.05, fc);
   for (let i = 1; i < gr; i++) B.box(pal.fk, f, 0, y + (h * i) / gr, 0.04, w, 0.035, 0.05, fc);
  }
  sill();
  /* window box on some sills (rate per house), with a snow cap */
  if (m.wall >= 0 && m.y > 1 && wh(pal.seed, m, 5) < pal.wbox) {
   const FB = FD.box;
   const bc = FB.colors[Math.floor(wh(pal.seed, m, 6) * FB.colors.length)];
   const bw = w * lerp(FB.w, wh(pal.seed, m, 36));
   const bh = lerp(FB.h, wh(pal.seed, m, 37));
   const bd = lerp(FB.d, wh(pal.seed, m, 38));
   const bx = (wh(pal.seed, m, 39) - 0.5) * (w * 0.95 - bw);
   const top = y - 0.05;
   /* tapered trough (buildingLook.json facadeDetail.box.taper): narrower and shallower at the foot, front of horizontal planks with a dark gap between, rim boards round the top */
   const ti = Math.min(bd * 0.5, FB.taper);
   const yb0 = top - bh;
   const Q = (x, y, z) => toW(fo, x, y, z);
   const zt = 0.15 + bd;
   const zbt = zt - ti;
   const x0t = bx - bw / 2;
   const x1t = bx + bw / 2;
   const sx = ti * 0.8;
   const nF = [0, ti / bh, 1];
   const np2 = Math.max(2, Math.round(bh / FB.plank));
   const tone = q => bc.map(x => x * q);
   B.quad(pal.fk, Q(x0t + sx, yb0, zbt - 0.004), Q(x1t - sx, yb0, zbt - 0.004), Q(x1t, top, zt - 0.004), Q(x0t, top, zt - 0.004), nF, tone(0.4));
   for (let q = 0; q < np2; q++) {
    const ta = q / np2 + 0.02 / np2;
    const tb = (q + 1) / np2 - 0.02 / np2;
    const at = t => [x0t + sx * (1 - t), x1t - sx * (1 - t), yb0 + bh * t, zbt + ti * t];
    const A = at(ta);
    const Bq = at(tb);
    B.quad(pal.fk, Q(A[0], A[2], A[3]), Q(A[1], A[2], A[3]), Q(Bq[1], Bq[2], Bq[3]), Q(Bq[0], Bq[2], Bq[3]), nF, tone(0.9 + 0.2 * wh(pal.seed + 17 * q, m, 60)));
   }
   for (const sd2 of [-1, 1]) {
    const xs = sd2 < 0 ? x0t : x1t;
    B.quad(pal.fk, Q(xs + sd2 * -sx, yb0, 0.15), Q(xs + sd2 * -sx, yb0, zbt), Q(xs, top, zt), Q(xs, top, 0.15), [sd2, 0.05, 0], tone(0.78));
   }
   B.quad(pal.fk, Q(x0t + sx, yb0, 0.15), Q(x1t - sx, yb0, 0.15), Q(x1t - sx, yb0, zbt), Q(x0t + sx, yb0, zbt), [0, -1, 0], tone(0.4));
   const rim = tone(0.85);
   B.box(pal.fk, fo, bx, top - 0.02, zt + 0.006, bw + 0.03, 0.045, 0.02, rim, 'bd');
   for (const sd2 of [-1, 1]) B.box(pal.fk, fo, bx + sd2 * (bw / 2 + 0.006), top - 0.02, 0.15 + bd / 2, 0.02, 0.045, bd, rim, 'bd');
   /* plant kind (own hash): snow only, evergreen sprigs, blooms, dry stalks */
   let kr = wh(pal.seed, m, 40);
   let kind = 0;
   while (kind < 3 && (kr -= FB.kinds[kind]) >= 0) kind++;
   const np = Math.max(3, Math.round(bw / 0.11));
   for (let i = 0; i < np && kind > 0; i++) {
    const hk = k => wh(pal.seed + 131 * i, m, 41 + k);
    const px = bx - bw / 2 + 0.05 + (bw - 0.1) * ((i + 0.2 + 0.6 * hk(0)) / np);
    const pz = 0.15 + bd * (0.3 + 0.4 * hk(1));
    const base = toW(fo, px, top, pz);
    const leaf = FB.leaf[Math.floor(hk(2) * FB.leaf.length)];
    if (kind === 3) {
     B.box('plain', fo, px, top + 0.1 + 0.08 * hk(3), pz, 0.012, 0.2 + 0.16 * hk(3), 0.012, FB.dry);
    } else {
     /* evergreen sprig: dark, uneven size, sunk into the snow, a few leaning; two crossed pyramids look like a clump rather than a toy cone */
     const PL = FB.plant;
     const sz = hk(4) * hk(4);
     const ph = PL.h[0] + (PL.h[1] - PL.h[0]) * sz;
     const pr = PL.r[0] + (PL.r[1] - PL.r[0]) * (0.4 + 0.6 * hk(3));
     const sb = [base[0], base[1] - PL.sink * (0.3 + 0.7 * hk(7)), base[2]];
     B.cone('plain', sb, pr, 0.006, ph + PL.sink * 0.5, 5, leaf.map(x => x * (0.8 + 0.4 * hk(8))));
     if (hk(9) < 0.6) B.cone('plain', [sb[0] + (hk(10) - 0.5) * 0.05, sb[1], sb[2] + (hk(11) - 0.5) * 0.05], pr * 0.7, 0.005, ph * 0.65, 4, leaf);
     if (kind === 2 && hk(5) < 0.8) B.box('plain', fo, px, top + 0.15 + 0.1 * hk(4), pz, 0.05, 0.05, 0.05, FB.bloom[Math.floor(hk(6) * FB.bloom.length)]);
    }
   }
   /* snow heaped on the soil (box top = y - 0.05), thinner where plants stand in it */
   snowCap(B, fo, pal, 'box', bx, top, 0.15, 0.15 + bd, bw, m, FB.snowK[kind]);
  }
  if (h > 0.6) {
   B.box(pal.fk, fo, 0, y + h + 0.06, 0.06, w + 0.26, 0.1, 0.12, trim);
   B.box(pal.fk, fo, 0, y + h + 0.14, 0.04, w + 0.14, 0.06, 0.08, trim.map(x => x * 0.93));
   snowCap(B, fo, pal, 'lintel', 0, y + h + 0.17, 0, 0.08, w + 0.14, m);
  }
 }
}

export function door_(B, m, f, pal) {
 if (pal.lit) spill_(B, f, 0, m.y, m.w / 2, KIT.road.windowSpill.doorGain, wh(pal.seed, m, 14), KIT.road.windowSpill.doorOdds);
 if (pal.gothic && m.var === 'arched') {
  gothicDoor_(B, m, f, pal);
  stepOf(B, m, f, pal);
  return;
 }
 const { w, h, y } = m;
 const dk = wh(pal.seed, m, 9);
 const col0 = m.var === 'barn' ? pal.wall : dk < 0.22 ? BRIGHT_DOORS[Math.floor(wh(pal.seed, m, 10) * BRIGHT_DOORS.length)] : pal.door || DARK;
 const col = col0 === pal.wall ? col0 : col0.map(x => Math.min(0.95, x * FD.door.lift));
 B.box(pal.fk, f, 0, y + h / 2, 0.025, w, h, 0.05, col);
 /* plank doors (own hash): raised-panel, half-glazed, or plank with a round-headed light */
 const fq = (x0, y0, x1, y1, k, c) => B.quad(k, toW(f, x0, y0, 0.052), toW(f, x1, y0, 0.052), toW(f, x1, y1, 0.052), toW(f, x0, y1, 0.052), f.n, c);
 const ds = wh(pal.seed, m, 11);
 if (m.var === 'plank' && ds < 0.35) {
  const pc = col.map(x => x * 0.8);
  for (const sx of [-1, 1]) {
   fq(sx * 0.06, y + 0.15, sx * (w / 2 - 0.1), y + h * 0.42, pal.fk, pc);
   fq(sx * 0.06, y + h * 0.5, sx * (w / 2 - 0.1), y + h - 0.15, pal.fk, pc);
  }
 } else if (m.var === 'plank' && ds < 0.6) {
  fq(-w / 2 + 0.12, y + h * 0.55, w / 2 - 0.12, y + h - 0.12, pal.lit ? 'wglass1' : 'wglass', GLASS);
  fq(-0.02, y + h * 0.55, 0.02, y + h - 0.12, pal.fk, col);
  fq(-w / 2 + 0.12, y + 0.15, w / 2 - 0.12, y + h * 0.45, pal.fk, col.map(x => x * 0.82));
 } else if (m.var === 'plank' && ds < 0.75) {
  /* round-headed glazed light inside the leaf's top (stays within the door height, so fascias and signs above keep their room) */
  const aw = w - 0.24;
  const yb = y + h - aw / 2 - 0.1;
  B.poly(pal.lit ? 'wglass1' : 'wglass', archPts(aw, yb, false).map(p => toW(f, p[0], p[1], 0.053)), f.n, GLASS);
  fq(-aw / 2, yb - 0.04, aw / 2, yb, pal.fk, col);
 }
 /* relief and hardware on the plain doors (own hash): raised panels or plank joints, paint scuffs, kick plate, handle, letterbox, hinges */
 const DD = FD.door;
 const hd = k => wh(pal.seed, m, 70 + k);
 const plainLeaf = m.var !== 'barn' && !(m.var === 'plank' && ds < 0.75);
 if (plainLeaf) {
  if (hd(0) < DD.panelOdds) {
   const rows = h > 2 ? 3 : 2;
   const pc = col.map(x => x * FD.door.panelTone);
   const ph = (h - 0.3 - 0.1 * rows) / rows;
   for (const sx of [-1, 1]) {
    for (let r = 0; r < rows; r++) {
     const yc = y + 0.15 + 0.1 * r + ph * (r + 0.5) + 0.05;
     B.box(pal.fk, f, sx * (w / 4 + 0.02), yc, 0.056, w / 2 - 0.16, ph, DD.relief, pc, 'bd');
    }
   }
  } else {
   const nb = Math.max(3, Math.round(w / 0.16));
   for (let i = 1; i < nb; i++) B.quad(pal.fk, toW(f, -w / 2 + (w * i) / nb - 0.005, y + 0.02, 0.0525), toW(f, -w / 2 + (w * i) / nb + 0.005, y + 0.02, 0.0525), toW(f, -w / 2 + (w * i) / nb + 0.005, y + h - 0.02, 0.0525), toW(f, -w / 2 + (w * i) / nb - 0.005, y + h - 0.02, 0.0525), f.n, col.map(x => x * 0.55));
   B.box(pal.fk, f, 0, y + 0.25, 0.057, w - 0.1, 0.1, 0.012, col.map(x => x * 1.05), 'bd');
   B.box(pal.fk, f, 0, y + h - 0.25, 0.057, w - 0.1, 0.1, 0.012, col.map(x => x * 1.05), 'bd');
  }
  /* scuffed foot and a flaked patch */
  B.quad(pal.fk, toW(f, -w / 2, y, 0.0645), toW(f, w / 2, y, 0.0645), toW(f, w / 2, y + 0.3 + 0.2 * hd(1), 0.0645), toW(f, -w / 2, y + 0.3 + 0.2 * hd(1), 0.0645), f.n, col.map(x => x * (1 - DD.scuff * 0.45)));
  if (hd(2) < 0.5) {
   const fx = (hd(3) - 0.5) * (w - 0.3);
   B.quad(pal.fk, toW(f, fx, y + h * 0.4, 0.0655), toW(f, fx + 0.12, y + h * 0.4, 0.0655), toW(f, fx + 0.12, y + h * 0.4 + 0.16, 0.0655), toW(f, fx, y + h * 0.4 + 0.16, 0.0655), f.n, FD.shutter.flakeCol);
  }
  B.box('plain', f, 0, y + h * 0.7, 0.062, 0.3, 0.06, 0.014, hd(5) < 0.5 ? DD.brass : DD.iron);
  B.box('plain', f, 0, y + h * 0.7, 0.07, 0.24, 0.02, 0.004, [0.02, 0.02, 0.02]);
 }
 if (m.var !== 'barn') {
  const hx = (hd(4) < 0.5 ? 1 : -1) * (w / 2 - 0.13);
  const metal = hd(5) < 0.5 ? DD.brass : DD.iron;
  const gold = metal === DD.brass;
  /* handle plate and bar (or knob), letterbox slot, kick plate, hinges on the other side */
  B.box('plain', f, hx, y + h * 0.46, 0.066, 0.05, 0.16, 0.014, metal);
  if (hd(6) < 0.5) B.box('plain', f, hx, y + h * 0.46, 0.08, 0.025, 0.025, 0.04, metal);
  else B.box('plain', f, hx - Math.sign(hx) * 0.02, y + h * 0.44, 0.08, 0.02, 0.14, 0.03, metal);
  if (hd(7) < DD.kickOdds) B.box('plain', f, 0, y + DD.kick / 2 + 0.03, 0.062, w - 0.12, DD.kick, 0.012, gold ? DD.brass.map(x => x * 0.8) : DD.iron);
  for (const hy of [0.22, 0.5, 0.78]) B.box('plain', f, -Math.sign(hx) * (w / 2 - 0.02), y + h * hy, 0.062, 0.06, 0.09, 0.014, DD.iron);
 }
 if (m.var === 'arched') B.quad(pal.fk, toW(f, -w / 2, y + h, 0.03), toW(f, w / 2, y + h, 0.03), toW(f, 0, y + h + w * 0.35, 0.03), toW(f, 0, y + h + w * 0.35, 0.03), f.n, col);
 B.box(pal.fk, f, -w / 2 - 0.07, y + h / 2, 0.05, 0.14, h + 0.1, 0.1, pal.frame);
 B.box(pal.fk, f, w / 2 + 0.07, y + h / 2, 0.05, 0.14, h + 0.1, 0.1, pal.frame);
 B.box(pal.fk, f, 0, y + h + 0.07, 0.05, w + 0.28, 0.14, 0.1, pal.frame);
 snowCap(B, f, pal, 'door', 0, y + h + 0.14, 0, 0.1, w + 0.28, m);
 stepOf(B, m, f, pal);
 if (m.var === 'barn') B.box(pal.fk, f, 0, y + h / 2, 0.06, 0.06, h, 0.04, pal.frame);
}

/* door step (and a lower second one) with snow on them */
function stepOf(B, m, f, pal) {
 const { w, y } = m;
 const dk = wh(pal.seed, m, 9);
 const sh = 0.18 + (m.drop || 0);
 B.box('stone', f, 0, y - sh / 2, 0.3, w + 0.5, sh, 0.6, pal.base);
 /* a thin cover on the step, kept off the door leaf (people walk it, the door is warm) */
 snowCap(B, f, pal, 'step', 0, y, 0.12, 0.6, w + 0.5, m);
 /* a lower second step on some doors (hash), always when the door sits high */
 if (m.drop > 0.25 || dk > 0.7) {
  B.box('stone', f, 0, y - sh + (sh * 0.5) / 2 - 0.02, 0.75, w + 0.7, sh * 0.5, 0.35, pal.base.map(x => x * 0.92));
  snowCap(B, f, pal, 'step', 0, y - sh * 0.5 - 0.02, 0.6, 0.925, w + 0.7, m);
 }
}

/* shutters: style per house (louvred, panelled, board-and-batten); per window (own hash) some are gone, some hang on one side only, some stand ajar at an angle,
   and now and then one leaf pair was repainted another colour */
export function shutter_(B, m, f, pal) {
 const q = wh(pal.seed, m, 6);
 if (q < 0.08) return;
 const sw = m.w / 2 - 0.02;
 const col = wh(pal.seed, m, 8) < 0.06 ? pal.shutterOdd : pal.shutter;
 const dc = col.map(x => x * 0.72);
 const one = q < 0.17 ? (wh(pal.seed, m, 7) < 0.5 ? -1 : 1) : 0;
 for (const s of [-1, 1]) {
  if (one && s !== one) continue;
  /* hinge on the window edge; a = 0 folds the leaf flat back against the wall, larger swings it out */
  const a = q > 0.75 ? 0.4 + 1.0 * wh(pal.seed, m, 12 + s) : 0;
  const rx = [s * Math.cos(a) * f.r[0] + Math.sin(a) * f.n[0], s * Math.cos(a) * f.r[2] + Math.sin(a) * f.n[2]];
  const nx = [-s * Math.sin(a) * f.r[0] + Math.cos(a) * f.n[0], -s * Math.sin(a) * f.r[2] + Math.cos(a) * f.n[2]];
  const L = frameOf(toW(f, s * (m.w / 2 + 0.05), 0, 0.01), rx[0], rx[1], nx[0], nx[1]);
  const cx = sw / 2;
  const SF = FD.shutter;
  const hs = k => wh(pal.seed + 977 * (s + 2), m, 50 + k);
  /* per leaf paint: tone varies, the foot is grimed, flaked patches show bare grey wood */
  const tone = 1 + SF.toneVar * (hs(0) - 0.5) * 2;
  const cl = col.map(x => x * tone);
  const gap = cl.map(x => x * SF.gap);
  const wz = [0.08, 0.0605, 0.0635][pal.shStyle] || 0.0635;
  const fq = (x0, y0, x1, y1, c, z = 0.043) => B.quad(pal.fk, toW(L, x0, y0, z), toW(L, x1, y0, z), toW(L, x1, y1, z), toW(L, x0, y1, z), L.n, c);
  if (pal.shStyle === 0) {
   /* louvres: dark leaf, slanted slats (top edge in, bottom edge out) of the leaf colour, stiles and rails */
   B.box(pal.fk, L, cx, m.y + m.h / 2, 0.02, sw, m.h, 0.04, gap);
   const ns = Math.max(3, Math.floor((m.h - 0.2) / SF.slat));
   const x0 = 0.05;
   const x1 = sw - 0.05;
   const nn = [L.n[0] * 0.8, 0.5, L.n[2] * 0.8];
   for (let i = 0; i < ns; i++) {
    const yt = m.y + m.h - 0.1 - ((m.h - 0.2) * i) / ns;
    const yb = yt - SF.slat * 1.05;
    const sc = cl.map(x => x * (0.94 + 0.12 * wh(pal.seed + 31 * i + 977 * (s + 2), m, 60)));
    B.poly(pal.fk, [toW(L, x0, yb, 0.04 + SF.slatD), toW(L, x1, yb, 0.04 + SF.slatD), toW(L, x1, yt, 0.04), toW(L, x0, yt, 0.04)], nn, sc);
   }
   B.box(pal.fk, L, 0.03, m.y + m.h / 2, 0.035, 0.06, m.h, 0.05, cl);
   B.box(pal.fk, L, sw - 0.03, m.y + m.h / 2, 0.035, 0.06, m.h, 0.05, cl);
   B.box(pal.fk, L, cx, m.y + m.h - 0.05, 0.035, sw, 0.1, 0.05, cl);
   B.box(pal.fk, L, cx, m.y + 0.05, 0.035, sw, 0.1, 0.05, cl);
  } else if (pal.shStyle === 1) {
   /* panelled: raised frame, two recessed panels with a lighter bevel */
   B.box(pal.fk, L, cx, m.y + m.h / 2, 0.02, sw, m.h, 0.04, cl);
   const pc = cl.map(x => x * 0.7);
   const lc = cl.map(x => x * 1.06);
   for (const [ya, yb] of [[m.y + 0.1, m.y + m.h * 0.47], [m.y + m.h * 0.53, m.y + m.h - 0.1]]) {
    fq(0.08, ya, sw - 0.08, yb, pc, 0.041);
    B.box(pal.fk, L, 0.065, (ya + yb) / 2, 0.048, 0.03, yb - ya + 0.03, 0.02, lc);
    B.box(pal.fk, L, sw - 0.065, (ya + yb) / 2, 0.048, 0.03, yb - ya + 0.03, 0.02, lc);
    B.box(pal.fk, L, cx, ya - 0.0, 0.048, sw - 0.13, 0.03, 0.02, lc);
    B.box(pal.fk, L, cx, yb - 0.0, 0.048, sw - 0.13, 0.03, 0.02, lc);
   }
  } else {
   /* board and batten: planks with dark joints, each its own tone, ledges and a diagonal brace */
   B.box(pal.fk, L, cx, m.y + m.h / 2, 0.02, sw, m.h, 0.04, cl);
   const nb = SF.battens;
   for (let i = 0; i < nb; i++) {
    const pt = cl.map(x => x * (0.92 + 0.16 * wh(pal.seed + 17 * i + 977 * (s + 2), m, 61)));
    fq((sw * i) / nb + 0.004, m.y + 0.02, (sw * (i + 1)) / nb - 0.004, m.y + m.h - 0.02, pt, 0.0415);
   }
   for (let i = 1; i < nb; i++) fq((sw * i) / nb - 0.006, m.y + 0.02, (sw * i) / nb + 0.006, m.y + m.h - 0.02, gap, 0.042);
   const lc = cl.map(x => x * 0.9);
   B.box(pal.fk, L, cx, m.y + 0.17, 0.05, sw, 0.1, 0.022, lc);
   B.box(pal.fk, L, cx, m.y + m.h - 0.17, 0.05, sw, 0.1, 0.022, lc);
   B.poly(pal.fk, [toW(L, 0.02, m.y + 0.22, 0.062), toW(L, 0.1, m.y + 0.22, 0.062), toW(L, sw - 0.02, m.y + m.h - 0.22, 0.062), toW(L, sw - 0.1, m.y + m.h - 0.22, 0.062)], L.n, lc);
  }
  /* wear: grimed foot and flaked patches, on top of whatever style */
  fq(0.01, m.y, sw - 0.01, m.y + SF.grimeH * (0.6 + 0.8 * hs(1)), cl.map(x => x * (1 - SF.grime * 0.5)), wz);
  const nf = hs(2) < SF.flake ? 1 + Math.floor(hs(3) * 3) : 0;
  for (let i = 0; i < nf; i++) {
   const fx = 0.05 + (sw - 0.2) * hs(4 + i);
   const fy = m.y + 0.1 + (m.h - 0.3) * hs(8 + i);
   fq(fx, fy, fx + 0.04 + 0.1 * hs(12 + i), fy + 0.03 + 0.12 * hs(16 + i), SF.flakeCol.map(x => x * (0.8 + 0.4 * hs(20 + i))), wz + 0.001);
  }
 }
}

/* timber members stand 3-5 cm proud of the plaster, with a bevelled (narrower, lighter) front face; colour varies per beam */
const beamCol = (pal, f, m) => {
 const k = hh(pal.seed + 17, Math.round((f.o[0] + f.o[2]) * 7), Math.round(m.y * 10) + Math.round(m.w * 10) * 131);
 return pal.timber.map(x => x * (0.8 + 0.4 * k));
};
export function post_(B, m, f, pal) {
 const c = beamCol(pal, f, m);
 B.box(pal.fk, f, 0, m.y + m.h / 2, 0.04, m.w, m.h, 0.08, c);
 B.box(pal.fk, f, 0, m.y + m.h / 2, 0.075, m.w * 0.7, m.h, 0.02, c.map(x => x * 1.12));
}

/* diagonal brace across a panel: a prism (front face 5 cm proud, chamfer strips on both long edges), 0.1 m wide */
export function brace_(B, m, f, pal) {
 const w = Math.max(0.2, m.w);
 const d = m.var === 'a' ? 1 : -1;
 const x0 = -d * w / 2;
 const x1 = d * w / 2;
 const y0 = m.y + 0.1;
 const y1 = m.y + m.h - 0.1;
 const t = 0.05;
 const c = beamCol(pal, f, m);
 const A = [x0 - t, y0];
 const Bq = [x0 + t, y0];
 const C = [x1 + t, y1];
 const D = [x1 - t, y1];
 const Pz = (p, z) => toW(f, p[0], p[1], z);
 const nl = [-(y1 - y0), (x1 - x0)];
 B.poly(pal.fk, [Pz(A, 0.07), Pz(Bq, 0.07), Pz(C, 0.07), Pz(D, 0.07)], f.n, c.map(x => x * 1.1));
 for (const [p, q, sg] of [[A, D, -1], [Bq, C, 1]]) {
  const nn = [f.r[0] * nl[0] * sg + f.n[0] * 0.5, nl[1] * sg, f.r[2] * nl[0] * sg + f.n[2] * 0.5];
  B.poly(pal.fk, [Pz(p, 0.02), Pz(q, 0.02), Pz(q, 0.07), Pz(p, 0.07)], nn, c);
 }
}

export function sign_(B, m, f, pal) {
 B.box(pal.fk, f, 0, m.y + m.h + 0.05, 0.5, 0.05, 0.05, 1.0, DARK);
 B.box(pal.fk, f, 0, m.y + m.h / 2, 0.85, 0.04, m.h, m.w * 0.8, [0.55, 0.38, 0.2]);
}

/* dormer: per-house type from a hash stream - gable, shed, hipped, or a tiny gabled vent - with varied size, a sideways offset off the perfect row and cheeks that are
   wall or slate cladding. `pos` is the roof point under its front face. Snow follows the main roof (`snow`). */
export function dormer_(B, m0, pal, snow, SN) {
 const kx = Math.round(m0.pos[0] * 10);
 const ky = Math.round(m0.pos[1] * 10);
 const sc = 0.8 + 0.45 * hh(pal.seed, kx, ky);
 const tk = hh(pal.seed + 5, kx, ky);
 const type = tk < 0.4 ? 0 : tk < 0.62 ? 1 : tk < 0.85 ? 2 : 3;
 const big = hh(pal.seed + 6, kx, ky) < 0.25 ? 1.35 : 1;
 const sm = type === 3 ? 0.5 : 1;
 const m = { ...m0, w: m0.w * sc * big * (type === 3 ? 0.55 : 1), h: m0.h * (0.9 + 0.2 * sc / 1.25) * (type === 3 ? 0.45 : 1) * (type === 1 ? 0.85 : 1), d: m0.d * (0.9 + 0.15 * sc) * (type === 3 ? 0.6 : 1) };
 const fx = Math.sin(m.rot);
 const fz = Math.cos(m.rot);
 const sh = (hh(pal.seed + 7, kx, ky) - 0.5) * 0.7;
 const f = frameOf([m.pos[0] + fz * sh, 0, m.pos[1] - fx * sh], fz, -fx, fx, fz);
 const { w, h, d } = m;
 const y = m.y;
 const clad = hh(pal.seed + 8, kx, ky) < 0.35;
 const cheek = clad ? pal.roof.map(x => x * 0.9) : pal.wall;
 const bh = type === 1 ? h + 0.12 : h;
 B.box(clad ? pal.rk : pal.wk, f, 0, y + bh / 2, -d / 2 + 0.05, w, bh, d, cheek, 'd');
 if (type === 3) {
  /* tiny vent: a dark louvre with slats */
  B.quad('plain', toW(f, -w * 0.3, y + h * 0.15, 0.056), toW(f, w * 0.3, y + h * 0.15, 0.056), toW(f, w * 0.3, y + h * 0.85, 0.056), toW(f, -w * 0.3, y + h * 0.85, 0.056), f.n, [0.05, 0.04, 0.035]);
  for (let i = 1; i < 4; i++) B.box(pal.fk, f, 0, y + h * (0.15 + 0.175 * i), 0.07, w * 0.64, 0.02, 0.03, pal.frame);
 } else {
  const win = { w: w * (type === 1 ? 0.7 : 0.55), h: h * 0.62, y: y + h * 0.18, var: 'sash' };
  const wf = frameOf(toW(f, 0, 0, 0.05), f.r[0], f.r[2], f.n[0], f.n[2]);
  window_(B, win, wf, pal, false);
  /* cheek corner boards, and vertical boarding on clad cheeks */
  const tc = pal.trim.map(x => x * 0.95);
  for (const sx of [-1, 1]) B.box(pal.fk, f, sx * (w / 2 - 0.025), y + bh / 2, 0.062, 0.05, bh, 0.02, tc);
  if (clad) for (let i = 1; i < 6; i++) B.quad(pal.fk, toW(f, -w / 2 + (w * i) / 6 - 0.006, y, 0.0515), toW(f, -w / 2 + (w * i) / 6 + 0.006, y, 0.0515), toW(f, -w / 2 + (w * i) / 6 + 0.006, y + bh, 0.0515), toW(f, -w / 2 + (w * i) / 6 - 0.006, y + bh, 0.0515), f.n, cheek.map(x => x * 0.6));
  B.box(pal.fk, f, 0, y - 0.03, 0.09, w + 0.06, 0.06, 0.1, tc);
 }
 const r0 = w / 2 + 0.2 * sm;
 const P = (x, yy, z) => toW(f, x, yy, z);
 const sk = Math.min(1, snow);
 const sy = 0.08 * sk;
 if (type === 1) {
  /* shed: one shallow slope rising to the back */
  const yb = y + h - 0.05;
  const yt = y + h + 0.3;
  const nn = [f.n[0] * 0.3, 0.95, f.n[2] * 0.3];
  B.poly(pal.rk, [P(-r0, yb, 0.25), P(r0, yb, 0.25), P(r0, yt, -d - 0.1), P(-r0, yt, -d - 0.1)], nn, pal.roof);
  if (snow > 0.05) B.poly('rsnow', [P(-r0, yb + sy, 0.25), P(r0, yb + sy, 0.25), P(r0, yt + sy, -d - 0.1), P(-r0, yt + sy, -d - 0.1)], nn, SN);
 } else if (type === 2) {
  /* hipped: pyramid-ish roof, ridge shorter than the eave run */
  const yb = y + h - 0.05;
  const ru = yb + r0 * 0.6;
  const zr = 0.25 - r0 * 0.9;
  const tri = [[P(-r0, yb, 0.25), P(r0, yb, 0.25), P(0, ru, zr)], f.n.map(x => x * 0.7)];
  const sides = [-1, 1].map(s => [[P(s * r0, yb, 0.25), P(s * r0, yb, -d - 0.1), P(0, ru, -d - 0.1), P(0, ru, zr)], [s * f.r[0] * 0.75, 0.66, s * f.r[2] * 0.75]]);
  for (const [pts, nn] of [[tri[0], [f.n[0] * 0.75, 0.66, f.n[2] * 0.75]], ...sides]) {
   B.poly(pal.rk, pts, nn, pal.roof);
   if (snow > 0.05) B.poly('rsnow', pts.map(p => [p[0], p[1] + sy, p[2]]), nn, SN);
  }
 } else {
  const ru = y + h + w * (type === 3 ? 0.5 : 0.42);
  for (const s of [-1, 1]) {
   const nn = [s * f.r[0] * 0.75, 0.66, s * f.r[2] * 0.75];
   B.poly(pal.rk, [P(s * r0, y + h - 0.05, 0.25), P(s * r0, y + h - 0.05, -d - 0.1), P(0, ru, -d - 0.1), P(0, ru, 0.25)], nn, pal.roof);
   if (snow > 0.05) B.poly('rsnow', [P(s * r0, y + h - 0.05 + sy, 0.25), P(s * r0, y + h - 0.05 + sy, -d - 0.1), P(0, ru + sy, -d - 0.1), P(0, ru + sy, 0.25)], nn, SN);
  }
  B.poly(clad ? pal.rk : pal.wk, [P(-w / 2, y + h, 0.05), P(w / 2, y + h, 0.05), P(0, ru - 0.05, 0.05)], f.n, cheek);
  /* bargeboards along the gable edges */
  const bg = FD.dormer.barge;
  for (const s of [-1, 1]) B.poly(pal.fk, [P(s * r0, y + h - 0.05, 0.262), P(0, ru, 0.262), P(0, ru - bg, 0.262), P(s * r0, y + h - 0.05 - bg, 0.262)], f.n, pal.trim.map(x => x * 0.95));
 }
}

export function chimney_(B, m, pal, snow, SN) {
 const f = frameOf([m.pos[0], 0, m.pos[1]], Math.cos(m.rot), Math.sin(m.rot), -Math.sin(m.rot), Math.cos(m.rot));
 const q = k => hh(pal.seed + 911, Math.round(m.pos[0] * 10) + k * 31, Math.round(m.pos[1] * 10));
 const w = m.w * (0.8 + 0.55 * q(1));
 const d = m.d * (0.8 + 0.5 * q(2));
 const ex = 0.9 * q(3) - 0.2;
 const bricks = [[0.55, 0.3, 0.22], [0.46, 0.25, 0.2], [0.62, 0.4, 0.3], [0.5, 0.45, 0.4], [0.7, 0.62, 0.5]];
 const col = bricks[Math.floor(q(4) * bricks.length)];
 const top = m.y + m.h + ex;
 /* shaft runs up to the cap seat (top + 0.9), sunk 0.45 into the roof */
 const hs = m.h + ex + 1.35;
 B.box('brick', f, 0, m.y - 0.45 + hs / 2, 0, w, hs, d, col);
 const kind = Math.floor(q(5) * 3);
 /* corbelled top band: two stepped courses under the cap */
 const cb = col.map(x => x * 0.93);
 B.box('brick', f, 0, top + 0.72, 0, w + 0.05, 0.1, d + 0.05, cb);
 B.box('brick', f, 0, top + 0.81, 0, w + 0.1, 0.09, d + 0.1, cb);
 if (kind !== 2) B.box('stone', f, 0, top + 0.95, 0, w + 0.14, 0.12, d + 0.14, [0.45, 0.43, 0.4]);
 const ty = top + (kind === 2 ? 0.9 : 1.01);
 if (kind === 0) {
  B.box('plain', f, 0, ty - 0.01, 0, w * 0.5, 0.02, d * 0.5, [0.04, 0.04, 0.04]);
  /* flue liner rim */
  for (const s of [-1, 1]) {
   B.box('stone', f, s * w * 0.27, ty + 0.03, 0, w * 0.06, 0.06, d * 0.56, [0.4, 0.38, 0.35]);
   B.box('stone', f, 0, ty + 0.03, s * d * 0.27, w * 0.5, 0.06, d * 0.06, [0.4, 0.38, 0.35]);
  }
 }
 /* chimney pot(s): clay cylinder with a lip */
 if (kind === 1) {
  for (const s of [-1, 1]) {
   const pc = toW(f, s * w * 0.25, ty, 0);
   B.cone('brick', pc, w * 0.16, w * 0.13, 0.3, 8, [0.5, 0.26, 0.18]);
   B.cone('brick', [pc[0], pc[1] + 0.3, pc[2]], w * 0.16, w * 0.15, 0.04, 8, [0.5, 0.26, 0.18]);
  }
 } else if (kind === 2) {
  const pc = toW(f, 0, ty, 0);
  B.cone('brick', pc, Math.min(w, d) * 0.22, Math.min(w, d) * 0.18, 0.35, 8, [0.52, 0.28, 0.2]);
  B.cone('brick', [pc[0], pc[1] + 0.35, pc[2]], Math.min(w, d) * 0.22, Math.min(w, d) * 0.2, 0.04, 8, [0.52, 0.28, 0.2]);
 }
 aerial_(B, f, ty, w, d, kind, q);
 /* snow cap sits on the cap top: a low rounded cushion (two stepped slabs) with a small overhang, melted back around the flue / pots */
 if (snow > 0.05 && q(6) > 0.3) {
  const sk = Math.min(1, snow);
  const cw = kind === 2 ? w : w + 0.14;
  const cd = kind === 2 ? d : d + 0.14;
  const parts = kind === 2 ? [[0, 0, cw, cd]] : [[-1, 0, cw / 2 - w * 0.34, cd], [1, 0, cw / 2 - w * 0.34, cd], [0, -1, w * 0.68, cd / 2 - d * 0.34], [0, 1, w * 0.68, cd / 2 - d * 0.34]];
  for (const [ox, oz, pw, pd] of parts) {
   const cx = ox * (cw / 2 - pw / 2);
   const cz = oz * (cd / 2 - pd / 2);
   if (pw < 0.03 || pd < 0.03) continue;
   B.box('rsnow', f, cx, ty + 0.012, cz, pw + 0.03, 0.03 * sk + 0.01, pd + 0.03, SN);
   B.box('rsnow', f, cx, ty + 0.03 + 0.02 * sk, cz, pw * 0.82, 0.04 * sk + 0.01, pd * 0.82, SN);
  }
 }
}

/* modern modules: window glass, frames and evening light come from styles/modernLook.json; pal.mod = { look, sd, glass, frame, spandrel, wall, ... } (set by buildings.js for era 'modern' styles) */
const hx = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16) / 255);
const pickW = (list, r) => {
 let t = 0;
 for (const e of list) t += e[1];
 r *= t;
 for (const e of list) if ((r -= e[1]) <= 0) return e[0];
 return list[list.length - 1][0];
};
/* a lit window's vertex colour: the glow colour x brightness x enc, as sRGB (bgeo linearises it); the 'wlit' material multiplies it back up (propmats wlit) so the albedo stays dark in daylight */
const encLit = (c, b) => c.map(x => Math.pow(Math.min(1, x * b) * ML.light.enc, 1 / 2.2));
const qd = (B, k, f, x0, y0, x1, y1, z, col) => B.quad(k, toW(f, x0, y0, z), toW(f, x1, y0, z), toW(f, x1, y1, z), toW(f, x0, y1, z), f.n, col);
/* evening light of one window cell: null = dark, else { c: colour, b: brightness, blind: share of the pane a pulled blind covers }.
   Per building an occupancy share, per floor (shared by every wall) a fully lit cool office floor or an empty one, per cell a hash draw; warm 2700-4000 K or cool white */
export function litOf(M, wall, floor, cell, bonus = 0) {
 const L = M.look.lit;
 const sd = M.sd;
 let p = L.on[0] + (L.on[1] - L.on[0]) * hh(sd, 901);
 let cool = L.cool;
 const LT = ML.light;
 /* per floor: a busier or emptier floor, one tint family (office floor / flats floor), its own bulb level */
 p *= 1 + LT.floorVar * (2 * hh(sd, 920, floor) - 1);
 if (hh(sd, 921, floor) < LT.floorCool) cool = hh(sd, 922, floor) < 0.5 ? 0.85 : 0.1;
 const fb = LT.floorBright[0] + (LT.floorBright[1] - LT.floorBright[0]) * hh(sd, 923, floor);
 const fr = hh(sd, 902, floor);
 if (fr < L.fullFloor) {
  p = 0.93;
  cool = 0.9;
 } else if (fr < L.fullFloor + L.darkFloor) p = 0.05;
 const s2 = sd + wall * 7;
 if (hh(s2, 903 + floor, cell) >= Math.min(1, p + bonus)) return null;
 const tv = hh(s2, 925 + floor, cell) < LT.tv.chance;
 const col0 = tv ? pickW(LT.tv.pal, hh(s2, 926 + floor, cell)) : pickW(hh(s2, 905 + floor, cell) < cool ? LT.cool : LT.warm, hh(s2, 904 + floor, cell));
 let c = col0;
 let b = (LT.bright[0] + (LT.bright[1] - LT.bright[0]) * hh(s2, 906 + floor, cell)) * fb * (tv ? LT.tv.dim : 1);
 /* room character: a lamp-only dim room, or a saturated deep warm one (never on tv rooms) */
 if (!tv) {
  const rc = hh(s2, 930 + floor, cell);
  if (rc < LT.rooms.dim.chance) b *= LT.rooms.dim.k[0] + (LT.rooms.dim.k[1] - LT.rooms.dim.k[0]) * hh(s2, 931 + floor, cell);
  else if (rc < LT.rooms.dim.chance + LT.rooms.rich.chance) {
   c = pickW(LT.rooms.rich.pal, hh(s2, 932 + floor, cell));
   b *= LT.rooms.rich.k;
  }
 }
 return { c, b, blind: hh(s2, 907 + floor, cell) < L.blind ? 0.25 + 0.5 * hh(s2, 908 + floor, cell) : 0 };
}
/* dark pane: the building's glass tint, a little different per window (sky and room reflections) */
const darkGlass = (M, wall, floor, cell) => {
 const t = 1 + ML.dark.paneVar * (2 * hh(M.sd + wall * 7, 910 + floor, cell) - 1);
 return [M.glass[0] * t, M.glass[1] * t, M.glass[2] * t];
};
/* lit pane with an interior room: one quad, window-local packed uv for the 'wroom' interior-mapping material (roomNode.js: uv.x = 16 round(4w) + 1 + x, uv.y = 16 (mode + 8 round(4h)) + 1 + y;
   mode 0..6 = blind share in eighths, 7 = shop front). The window's room seed comes from the (quantised) vertex colour */
function roomQuad(B, f, x0, y0, x1, y1, z, col, mode, key = 'wroom') {
 const w = x1 - x0;
 const h = y1 - y0;
 const wq = Math.max(1, Math.round(w * 4));
 const hq = Math.max(1, Math.round(h * 4));
 const bx = 16 * wq + 1;
 const by = 16 * (mode + 8 * hq) + 1;
 const ux = wq / 4;
 const uy = hq / 4;
 B.quad(key, toW(f, x0, y0, z), toW(f, x1, y0, z), toW(f, x1, y1, z), toW(f, x0, y1, z), f.n, col, { uv: [[bx, by], [bx + ux, by], [bx + ux, by + uy], [bx, by + uy]] });
}
/* office zones: runs of 3-8 bays of one floor share one lit state and glow colour (a returned cell id per bay) */
export const zoneCells = (M, wall, k, n, salt = 0) => {
 const z = [];
 for (let i = 0; z.length < n; i++) {
  const [z0, z1] = M.look.zone || ML.zone;
  const len = z0 + Math.floor(hh(M.sd + wall * 7 + salt, 950 + k, i) * (z1 - z0 + 1));
  for (let j = 0; j < len && z.length < n; j++) z.push(500 + i);
 }
 return z;
};
/* one pane (x0..x1, y0..y1) in frame f at depth z: lit (a room behind it, key wroom, a pulled blind covers the top share) or unlit (key wdark: a dim room, sky reflection, an occasional pulled blind) */
function pane_(B, f, M, lit, x0, y0, x1, y1, z, wall, floor, cell) {
 if (lit) {
  if (lit.c[0] > lit.c[2]) spill_(B, f, (x0 + x1) / 2, y0, (x1 - x0) / 2, Math.min(1, lit.b) * (lit.blind > 0 ? 0.6 : 1), hh(M.sd + wall * 7, 915 + floor, cell), KIT.road.windowSpill.odds);
  roomQuad(B, f, x0, y0, x1, y1, z, encLit(lit.c, lit.b), lit.blind > 0 ? Math.min(6, Math.max(1, Math.round(lit.blind * 8))) : 0);
  return;
 }
 const g = darkGlass(M, wall, floor, cell);
 const bl = hh(M.sd + wall * 7, 909 + floor, cell);
 const share = bl < M.look.lit.blind * 0.45 ? 0.25 + 0.5 * hh(M.sd, 911, cell + floor * 131) : 0;
 roomQuad(B, f, x0, y0, x1, y1, z, g, share > 0 ? Math.min(6, Math.max(1, Math.round(share * 8))) : 0, 'wdark');
}
/* a zone-mate bay: same state and colour, brightness nudged a few % so every bay gets its own room (the room seed is the colour) */
const bayLit = (lit, c, sd) => (lit ? { ...lit, b: lit.b * (0.65 + 0.4 * hh(c, 960, sd)) } : lit);
/* punched window of a modern facade: recessed pane (the wall has a hole, buildings.js), thin metal frame with a centre post and an optional transom, concrete sill, lintel on brick */
export function mwin_(B, m, f, pal, k, rc) {
 const M = pal.mod;
 const L = M.look;
 const { w, h, y } = m;
 const rf = rc ? { ...f, o: f.o.map((x, i) => x - f.n[i] * rc) } : f;
 const x0 = -w / 2;
 const x1 = w / 2;
 const y1 = y + h;
 const cell = Math.round(m.u * 2);
 pane_(B, rf, M, litOf(M, m.wall, k, cell), x0, y, x1, y1, 0.02, m.wall, k, cell);
 const fw = L.frameW;
 qd(B, 'metal', rf, x0, y, x0 + fw, y1, 0.04, M.frame);
 qd(B, 'metal', rf, x1 - fw, y, x1, y1, 0.04, M.frame);
 qd(B, 'metal', rf, x0 + fw, y1 - fw, x1 - fw, y1, 0.04, M.frame);
 qd(B, 'metal', rf, x0 + fw, y, x1 - fw, y + fw, 0.04, M.frame);
 if (w > 1.5) qd(B, 'metal', rf, -fw / 2, y + fw, fw / 2, y1 - fw, 0.04, M.frame);
 if (L.transom && hh(M.sd, 912, k) < L.transom) qd(B, 'metal', rf, x0 + fw, y + h * 0.7, x1 - fw, y + h * 0.7 + fw, 0.04, M.frame);
 if (L.sill) {
  B.box('concrete', f, 0, y - 0.035, L.sill.d / 2, w + 0.18, 0.07, L.sill.d, M.wall.map(x => x * L.sill.tint), 'bd');
  snowCap(B, f, pal, 'sill', 0, y, 0, L.sill.d, w + 0.18, m);
 }
 if (rc) revealSill_(B, f, pal, x0, x1, y, rc);
 sillStain_(B, f, pal, m, 0, y - 0.07, Math.round(m.u * 10) + m.wall * 977 + Math.round(y * 10) * 31);
 if (L.lintel) {
  B.box('concrete', f, 0, y1 + L.lintel.h / 2 + 0.01, 0.03, w + 0.2, L.lintel.h, 0.06, M.wall.map(x => x * L.lintel.tint), 'bd');
  snowCap(B, f, pal, 'lintel', 0, y1 + L.lintel.h + 0.01, 0, 0.06, w + 0.2, m);
 }
}

/* modern modules (ribbon window, curtain grid, balcony, canopy, shop front) */
export function modern_(B, m, f, pal, k = 0) {
 const dep = m.d || MM['balcony/bar'].d;
 const M = pal.mod;
 if (m.type === 'window' && M) {
  /* ribbon: a glass cell per mullion bay, each lit or dark by itself, head and sill bars, mullion strips, a sill ledge */
  const fw = M.look.frameW;
  const RB = ML.facade.ribbon;
  const rc = m.rc || 0;
  const rf = rc ? { ...f, o: f.o.map((x, i) => x - f.n[i] * rc) } : f;
  const n = Math.max(1, Math.round(m.w / (m.mull || MM['window/ribbon'].mullEvery)));
  const cw = m.w / n;
  const y1 = m.y + m.h;
  const zc = zoneCells(M, m.wall, k, n, Math.round(m.u * 2));
  for (let c = 0; c < n; c++) {
   const cell = zc[c] + Math.round(m.u * 2) * 64;
   pane_(B, rf, M, bayLit(litOf(M, m.wall, k, cell), c + k * 64 + Math.round(m.u * 3) * 4099, M.sd), -m.w / 2 + c * cw, m.y, -m.w / 2 + (c + 1) * cw, y1, 0.02, m.wall, k, cell);
  }
  /* mullions stand mullionD in front of the glass (front + cheeks), head and sill bars, and a transom on some floors */
  for (let c = 0; c <= n; c++) mullion_(B, rf, -m.w / 2 + c * cw, m.y, y1, fw, RB.mullionD, 0.02, M.frame);
  qd(B, 'metal', rf, -m.w / 2, y1 - fw, m.w / 2, y1, 0.02 + RB.mullionD + 0.002, M.frame);
  qd(B, 'metal', rf, -m.w / 2, m.y, m.w / 2, m.y + fw, 0.02 + RB.mullionD + 0.002, M.frame);
  const hs = Math.round(m.u * 10) + m.wall * 977 + Math.round(m.y * 10) * 31;
  if (hh(M.sd, 990, hs) < RB.transom) {
   const ty = m.y + m.h * (RB.transomAt[0] + (RB.transomAt[1] - RB.transomAt[0]) * hh(M.sd, 991, hs));
   transom_(B, rf, -m.w / 2, m.w / 2, ty, ty + RB.transomW, RB.transomD, 0.02, M.frame);
  }
  if (rc) revealSill_(B, f, pal, -m.w / 2, m.w / 2, m.y, rc);
  B.box('concrete', f, 0, m.y - 0.04, 0.09, m.w + 0.1, 0.08, 0.18, M.wall.map(x => x * 1.12), 'bd');
  snowCap(B, f, pal, 'ledge', 0, m.y, 0, 0.18, m.w + 0.1);
  sillStain_(B, f, pal, m, 0, m.y - 0.08, hs);
  /* air-conditioning unit hung under some windows (buildingLook.json detail.modern.ac) */
  if (m.wall >= 0 && m.y > 0.5 && hh(M.sd, 975, m.wall * 977 + Math.round(m.u * 5) + Math.round(m.y * 3) * 131) < LOOK.detail.modern.ac) acUnit_(B, f, pal, (hh(M.sd, 976, Math.round(m.u * 5)) - 0.5) * (m.w - 1.2), m.y - 0.1);
 } else if (m.type === 'window') {
  B.box('wglass', f, 0, m.y + m.h / 2, 0.015, m.w, m.h, 0.03, GLASS);
  for (let x = -m.w / 2; x <= m.w / 2 + 1e-3; x += m.mull || MM['window/ribbon'].mullEvery) B.box('metal', f, x, m.y + m.h / 2, 0.04, MM['window/ribbon'].mullion, m.h, 0.06, MC.metal);
 } else if (m.type === 'curtain' && M) {
  /* spandrel strip at the floor edge, a glazed cell per bay (lit or dark by itself), mullion strips, a transom at the floor line */
  const lobby = m.var === 'lobby';
  const cols = m.cols || 1;
  const cw = m.w / cols;
  const sp = lobby ? 0 : MM['curtain/grid'].spandrelH * (M.band ? M.bandSp : 1);
  const mw = MM[lobby ? 'curtain/lobby' : 'curtain/grid'].mullionW;
  const yt = m.y + m.h - 0.1;
  const CF = ML.facade.curtain;
  /* spandrel panels: one per bay, tone varying (and an odd deeper shadow-box bay) round the floor's own tone */
  if (sp > 0) {
   const ft = 0.9 + 0.2 * hh(M.sd, 913, k + m.wall * 41);
   for (let c = 0; c < cols; c++) {
    const hv = hh(M.sd, 992, c + k * 131 + m.wall * 4099);
    const sb = hh(M.sd, 993, c + k * 131 + m.wall * 4099) < CF.shadowBox;
    qd(B, 'metal', f, -m.w / 2 + c * cw, m.y, -m.w / 2 + (c + 1) * cw, m.y + sp, sb ? 0.01 : 0.03, M.spandrel.map(x => x * ft * (1 + CF.spandrelVar * (hv * 2 - 1)) * (sb ? CF.shadowTint : 1)));
   }
  }
  const X = M.look.fx || ML.styles.curtainWall.fx;
  const zc = zoneCells(M, m.wall, k, cols);
  for (let c = 0; c < cols; c++) {
   const lit = bayLit(litOf(M, m.wall, k, zc[c], lobby ? M.look.lobby.on : 0), c + k * 64 + m.wall * 4099, M.sd);
   pane_(B, f, M, lit, -m.w / 2 + c * cw, m.y + sp, -m.w / 2 + (c + 1) * cw, yt, 0.03, m.wall, k, c, X.paneTilt);
  }
  /* protruding mullions (front + two cheeks standing on the glass plane, modernLook.json fx) and a slab edge band over the spandrel */
  const md = (lobby ? X.lobbyMullionD : X.mullionD) * (M.mullK || 1);
  const P = (x, y, z) => toW(f, x, y, z);
  for (let c = 0; c <= cols; c++) {
   const cx = -m.w / 2 + c * cw;
   const y0 = m.y + sp;
   const major = !lobby && CF.major > 0 && (c + Math.round(m.u * 2)) % CF.major === 0;
   /* banded towers: only the major mullions stay, the glass reads as long horizontal ribbons between the spandrels */
   if (M.band && !major && c > 0 && c < cols) continue;
   mullion_(B, f, cx, y0, yt, mw * (major ? CF.majorW : 1), md * (major ? CF.majorD : 1), 0.03, M.frame);
  }
  /* transoms: a head transom on the spandrel top, and on some floors a second one across the vision glass */
  if (sp > 0) {
   transom_(B, f, -m.w / 2, m.w / 2, m.y + sp - MM['curtain/grid'].transomW, m.y + sp, md * CF.transomD, 0.03, M.frame);
   if (hh(M.sd, 994, k + m.wall * 41) < CF.midTransom) {
    const ty = m.y + sp + (yt - m.y - sp) * CF.midAt;
    transom_(B, f, -m.w / 2, m.w / 2, ty, ty + MM['curtain/grid'].transomW, md * CF.transomD, 0.03, M.frame);
   }
  }
  qd(B, 'metal', f, -m.w / 2, yt, m.w / 2, m.y + m.h, 0.03 + md * 0.6, M.frame);
  if (!lobby) {
   const S = X.slab;
   const sc = M.spandrel.map(x => x * S.tint);
   const z1 = 0.03 + S.out;
   const yb = m.y - S.h * 0.35;
   const yu = m.y + S.h * 0.65;
   qd(B, 'metal', f, -m.w / 2, yb, m.w / 2, yu, z1, sc);
   B.quad('metal', P(-m.w / 2, yu, 0.03), P(-m.w / 2, yu, z1), P(m.w / 2, yu, z1), P(m.w / 2, yu, 0.03), [0, 1, 0], M.frame);
   snowCap(B, f, pal, 'ledge', 0, yu, 0.03, z1, m.w);
   B.quad('metal', P(-m.w / 2, yb, z1), P(-m.w / 2, yb, 0.03), P(m.w / 2, yb, 0.03), P(m.w / 2, yb, z1), [0, -1, 0], sc.map(x => x * 0.7));
  }
 } else if (m.type === 'curtain') {
  B.box('wglass', f, 0, m.y + m.h / 2, 0.03, m.w, m.h, 0.04, GLASS);
  const n = m.cols || 1;
  for (let i = 0; i <= n; i++) B.box('metal', f, -m.w / 2 + m.w * i / n, m.y + m.h / 2, 0.08, MM['curtain/grid'].mullionW, m.h, 0.1, MC.metal);
 } else if (m.type === 'shopfront' && M) shop_(B, m, f, pal);
 else if (m.type === 'balcony') balcony_(B, m, f, pal, dep);
 else if (m.type === 'vent') {
  /* louvred grille: dark box in a pale frame, four slats, a hood lip on top */
  const fr = M ? M.wall.map(x => x * 1.2) : MC.slab;
  B.box('metal', f, 0, m.y + m.h / 2, 0.02, m.w, m.h, 0.04, MC.metal);
  B.box('concrete', f, 0, m.y + m.h + 0.02, 0.05, m.w + 0.1, 0.04, 0.1, fr, 'bd');
  for (let i = 0; i < 4; i++) B.box('metal', f, 0, m.y + m.h * (i + 0.7) / 4.4, 0.055, m.w - 0.08, 0.035, 0.05, fr.map(x => x * 0.7));
 } else if (m.type === 'pier') {
  B.box('concrete', f, 0, m.y + m.h / 2, m.d / 2, m.w, m.h, m.d, M ? M.wall.map(x => x * 1.1) : MC.slab, 'bd');
 } else if (m.type === 'canopy') {
  B.box('metal', f, 0, m.y + m.h / 2, m.d / 2, m.w, m.h, m.d, MC.canopy);
  snowCap(B, f, pal, 'canopy', 0, m.y + m.h, 0, m.d, m.w);
  canopyDetail_(B, m, f);
 }
}

/* shop awning over one unit (x a..b, top edge at yT on the wall) and a projecting blade sign: sloped striped fabric with side gussets and a valance, a snow slab lying on the slope
   (thicker at the wall, a lip over the front and sides), the blade sign lit warm on a bracket with snow on top. Data: modernLook.json "awning" */
function awning_(B, f, pal, a, b, yT, i, wall, ty, door) {
 const A = ML.awning;
 const sd = pal.seed;
 if ((door > a && door < b || hh(sd, 940, i + wall * 17) < A.chance) && b - a > 2) { /* the unit with the entrance door always gets its awning (the shop front has no separate canopy slab) */
  const x0 = a + A.inset;
  const x1 = b - A.inset;
  const dp = A.depth * (0.9 + 0.2 * hh(sd, 941, i));
  const dr = A.drop;
  const va = A.valance;
  const col = A.colors[Math.floor(hh(sd, 942, i + wall * 5) * A.colors.length)];
  const alt = col.map(x => Math.min(1, x * 0.35 + 0.6));
  const P = (x, y, z) => toW(f, x, y, z);
  const sl = Math.hypot(dp, dr);
  const nT = [f.n[0] * dr / sl, dp / sl, f.n[2] * dr / sl];
  const ns = Math.max(1, Math.round((x1 - x0) / A.stripe));
  const sw = (x1 - x0) / ns;
  for (let q = 0; q < ns; q++) {
   const c = q % 2 ? alt : col;
   const xa = x0 + q * sw;
   const xb = xa + sw;
   B.quad('plaster', P(xa, yT, 0.02), P(xb, yT, 0.02), P(xb, yT - dr, dp), P(xa, yT - dr, dp), nT, c);
   B.quad('plaster', P(xa, yT - dr, dp), P(xb, yT - dr, dp), P(xb, yT - dr - va, dp), P(xa, yT - dr - va, dp), f.n, c);
  }
  for (const [x, sg] of [[x0, -1], [x1, 1]]) B.poly('plaster', [P(x, yT, 0.02), P(x, yT - dr, dp), P(x, yT - dr - va, dp), P(x, yT - va * 0.5, 0.02)], [f.r[0] * sg, 0, f.r[2] * sg], col.map(v => v * 0.8));
  B.quad('plaster', P(x0, yT - dr - va, dp), P(x1, yT - dr - va, dp), P(x1, yT - dr, dp - 0.02), P(x0, yT - dr, dp - 0.02), [0, -1, 0], col.map(v => v * 0.55));
  if (pal.sn >= SC.minSn) {
   const th = A.snowK * (SC.base + SC.gain * pal.sn) * (0.75 + 0.5 * hh(sd, 943, i));
   const tf = th * A.frontK;
   const lp = A.lip;
   const xs0 = x0 - lp;
   const xs1 = x1 + lp;
   const up = (x, z, t) => P(x, yT - dr * (z / dp) + t, z);
   /* top surface: thickest at the wall, thinner at the front, sagging between the side frames (snowSag), then a quarter-round lip (lipSeg strips) rolling over the front edge; side faces close it */
   const nx = A.snowNx;
   const lipSeg = A.lipSeg;
   const rows = [[0.02, th]];
   rows.push([dp * 0.5, th + (tf - th) * 0.5]);
   rows.push([dp, tf]);
   for (let k = 1; k <= lipSeg; k++) { const an = k / lipSeg * Math.PI / 2; rows.push([dp + lp * Math.sin(an), k === lipSeg ? -0.01 : tf * Math.cos(an)]); }
   const sag = (u, z) => 1 - A.snowSag * 4 * u * (1 - u) * (1 - Math.min(1, z / (dp + lp)) * 0.5);
   const pt = (xi, r) => { const u = xi / nx; return up(xs0 + (xs1 - xs0) * u, rows[r][0], rows[r][1] * (rows[r][1] > 0 ? sag(u, rows[r][0]) : 1)); };
   for (let r = 0; r + 1 < rows.length; r++) {
    const k = Math.max(0, r - 2) / lipSeg;
    const n = [nT[0] * (1 - k) + f.n[0] * k, nT[1] * (1 - k) + k * 0.3, nT[2] * (1 - k) + f.n[2] * k];
    for (let xi = 0; xi < nx; xi++) B.quad('rsnow', pt(xi, r), pt(xi + 1, r), pt(xi + 1, r + 1), pt(xi, r + 1), n, pal.SNOW);
   }
   for (const [xi, sg] of [[0, -1], [nx, 1]]) B.poly('rsnow', [...rows.map((_, r) => pt(xi, r)), up(xi ? xs1 : xs0, rows[rows.length - 1][0], 0), up(xi ? xs1 : xs0, 0.02, 0)], [f.r[0] * sg, 0, f.r[2] * sg], pal.SNOW);
   (B.caps ||= []).push({ kind: 'awning', bottom: yT - dr, surface: yT - dr, top: yT + th, wall, u: (x0 + x1) / 2, y: yT });
  }
 }
 const BL = A.blade;
 if (hh(sd, 944, i + wall * 31) < BL.chance && b - a > 3) {
  const x = a + (b - a) * (hh(sd, 945, i) < 0.5 ? 0.12 : 0.88);
  const y = yT + BL.y + BL.h / 2;
  const bc = pickW(ML.sign.boards.map(v => [v, 1]), hh(sd, 946, i));
  B.box('metal', f, x, y + BL.h / 2 + 0.02, BL.out / 2, 0.03, 0.03, BL.out, [0.18, 0.18, 0.2]);
  B.box('concrete', f, x, y, BL.out - BL.w / 2, BL.t, BL.h, BL.w, bc);
  const lc = pickW(ML.sign.letters.map(v => [v, 1]), hh(sd, 947, i));
  /* a short word of this shop's kind, as large as the board face allows (cap height from the face height and the word width) */
  const wk = signWord(ML.shop.types[ty].name, hh(sd, 948, i), BL.maxEm);
  const fw = BL.w * BL.faceW;
  const cap = Math.min(BL.h * BL.faceH * ML.sign.capK, (fw * 0.716) / wordEm(wk));
  for (const sg of [-1, 1]) qd2(B, f, x + sg * (BL.t / 2 + 0.004), y, BL.out - BL.w / 2, wk, cap, sg, lc, 'wsign');
  snowCap(B, f, pal, 'rail', x, y + BL.h / 2, BL.out - BL.w, BL.out, BL.t + 0.04);
 }
}
/* a word on the side of a blade sign: centre (x, y), z = distance out, word wk at capital height cap; sg = side (+1 / -1 along the wall axis), the text reads left to right seen from that side */
function qd2(B, f, x, y, z, wk, cap, sg, col, key) {
 const P = (xx, yy, zz) => toW(f, xx, yy, zz);
 const q = signQuad(wk, cap);
 const z0 = z - sg * q.w / 2;
 const z1 = z + sg * q.w / 2;
 B.quad(key, P(x, y - q.h / 2, z0), P(x, y - q.h / 2, z1), P(x, y + q.h / 2, z1), P(x, y + q.h / 2, z0), [f.r[0] * sg, 0, f.r[2] * sg], col, { uv: [[0, q.v0], [q.u1, q.v0], [q.u1, q.v1], [0, q.v1]] });
}

/* shop front: glazed units of 4-7 m (each open and lit warm or cool, or shuttered and dark), posts, a door bay under the canopy, a fascia board per unit with sign letters.
   The wall has a hole from the bulkhead up to the glass top (buildings.js holeOf), the glass sits in it */
function shop_(B, m, f, pal) {
 const M = pal.mod;
 const FR = ML.shop.frame[Math.floor(hh(pal.seed, 940, m.wall) * ML.shop.frame.length)];
 const SH = M.look.shop;
 const SP = MM['shopfront/glass'];
 const sd = pal.seed;
 const rf = { ...f, o: f.o.map((x, i) => x - f.n[i] * SP.recess) };
 const y0 = m.y + m.bulk;
 const y1 = y0 + m.gh;
 const x0 = -m.w / 2;
 const x1 = m.w / 2;
 const units = [];
 let u = x0;
 for (let i = 0; u < x1 - 0.5; i++) {
  let e = u + SH.unit[0] + (SH.unit[1] - SH.unit[0]) * hh(sd, 920, i + m.wall * 17);
  if (x1 - e < SH.unit[0] * 0.6) e = x1;
  units.push([u, e]);
  u = e;
 }
 const door = m.du - m.u;
 const dw = SP.door;
 units.forEach(([a, b], i) => {
  const open = hh(sd, 921, i) >= ML.shop.closed;
  const ty = pickW(ML.shop.types.map((t, j) => [j, t.w]), hh(sd, 929, i));
  const T = ML.shop.types[ty];
  const c = pickW(T.colors, hh(sd, 923, i));
  const br = (0.75 + 0.25 * hh(sd, 924, i)) * T.bright;
  const panes = Math.max(1, Math.round((b - a) / 2.2));
  const pw = (b - a) / panes;
  for (let p = 0; p < panes; p++) {
   const pa = a + p * pw;
   const pb = pa + pw;
   if (open) {
    const bb = br * (0.9 + 0.2 * hh(sd, 925, i * 9 + p));
    spill_(B, f, (pa + pb) / 2, y0, (pb - pa) / 2, KIT.road.windowSpill.shopGain, 0, 1);
    roomQuad(B, rf, pa, y0, pb, y1, 0.02, encLit(c, bb), ty, 'wshop');
   } else {
    roomQuad(B, rf, pa, y0, pb, y1, 0.02, encLit(c, br * 0.9), ty + 4, 'wshop');
   }
  }
  /* warm pavement spill of an open unit: an additive trapezoid decal on the ground in front of the glass (shop.spill) */
  if (open) {
   const WS = ML.shop.spill;
   const D = WS.depth * (0.8 + 0.4 * hh(sd, 930, i));
   const e = D * WS.spread;
   B.quad('wspill', toW(f, a, WS.y, 0.15), toW(f, b, WS.y, 0.15), toW(f, b + e, WS.y, D), toW(f, a - e, WS.y, D), [0, 1, 0], WS.col.map(v => v * br), { uv: [[0, 0], [1, 0], [1, 1], [0, 1]] });
  }
  for (let p = 0; p <= panes; p++) qd(B, 'metal', rf, a + p * pw - SP.post / 2, y0, a + p * pw + SP.post / 2, y1, 0.05, FR);
  /* fascia board and sign letters, proud of the wall plane above the opening */
  const bc = pickW(ML.sign.boards.map(x => [x, 1]), hh(sd, 926, i));
  const fy = y1 + 0.12 + m.fas / 2;
  B.box('concrete', f, (a + b) / 2, fy, SP.fasciaD / 2, b - a - 0.1, m.fas, SP.fasciaD, bc, 'bd');
  snowCap(B, f, pal, 'fascia', (a + b) / 2, fy + m.fas / 2, 0, SP.fasciaD, b - a - 0.1);
  awning_(B, f, pal, a, b, y1 + 0.1, i, m.wall, ty, door);
  /* the shop's name: a word of its kind in the sign atlas (backlit letters after dark, dim and unlit when shut) */
  const lc = pickW(ML.sign.letters.map(x => [x, 1]), hh(sd, 927, i));
  const wk = signWord(T.name, hh(sd, 928, i));
  const cap = Math.min(m.fas * ML.sign.capFit, ((b - a - 0.5) * 0.716) / wordEm(wk));
  const sq = signQuad(wk, cap);
  const zl = SP.fasciaD + 0.01;
  const cx = (a + b) / 2;
  B.quad(open ? 'wsign' : 'wsignd', toW(f, cx - sq.w / 2, fy - sq.h / 2, zl), toW(f, cx + sq.w / 2, fy - sq.h / 2, zl), toW(f, cx + sq.w / 2, fy + sq.h / 2, zl), toW(f, cx - sq.w / 2, fy + sq.h / 2, zl), f.n,
   open ? lc : lc.map(x => x * ML.sign.closedDim), { uv: [[sq.u1, sq.v0], [0, sq.v0], [0, sq.v1], [sq.u1, sq.v1]] });
 });
 qd(B, 'metal', rf, x0, y1 - 0.06, x1, y1, 0.05, FR);
 /* door bay: frame posts and head over the glass, handle bar */
 if (Math.abs(door) < m.w / 2 - dw) {
  qd(B, 'metal', rf, door - dw / 2 - 0.05, y0, door - dw / 2 + 0.03, y0 + 2.3, 0.06, FR);
  qd(B, 'metal', rf, door + dw / 2 - 0.03, y0, door + dw / 2 + 0.05, y0 + 2.3, 0.06, FR);
  qd(B, 'metal', rf, door - dw / 2, y0 + 2.22, door + dw / 2, y0 + 2.3, 0.06, FR);
  qd(B, 'metal', rf, door - 0.02, y0, door + 0.02, y0 + 2.22, 0.06, FR);
 }
}

/* local normal -> world (frame f: x = f.r, z = f.n) */
const nwOf = (f, v) => [f.r[0] * v[0] + f.n[0] * v[2], v[1], f.r[2] * v[0] + f.n[2] * v[2]];
/* quad in the y-z plane at x (a cheek / side face), facing +x for sg > 0, -x otherwise */
const sideQ = (B, k, f, x, ya, yb, z0, z1, sg, col) => {
 const P = (y, z) => toW(f, x, y, z);
 if (sg > 0) B.quad(k, P(ya, z1), P(ya, z0), P(yb, z0), P(yb, z1), f.r, col);
 else B.quad(k, P(ya, z0), P(ya, z1), P(yb, z1), P(yb, z0), f.r.map(x => -x), col);
};
/* thin rod in the y-z plane at x from (yA, zA) to (yB, zB): a face and a crossing face */
const rod_ = (B, f, x, yA, zA, yB, zB, r, col) => {
 const dy = yB - yA;
 const dz = zB - zA;
 const L = Math.hypot(dy, dz) || 1;
 const ny = dz / L;
 const nz = -dy / L;
 const P = (xx, y, z) => toW(f, xx, y, z);
 B.quad('metal', P(x - r, yA, zA), P(x + r, yA, zA), P(x + r, yB, zB), P(x - r, yB, zB), nwOf(f, [0, ny, nz]), col);
 B.quad('metal', P(x, yA - ny * r, zA - nz * r), P(x, yB - ny * r, zB - nz * r), P(x, yB + ny * r, zB + nz * r), P(x, yA + ny * r, zA + nz * r), f.r.map(v => -v), col);
};

/* balcony: slab + a railing by m.var (buildingLook.json modern.balc): bar = vertical balusters + top rail, solid = concrete / panel parapet with coping, glass = glass panel + metal top rail.
   Balusters are two quads each (front + one cheek), the whole balcony merges into the building buffers */
function balcony_(B, m, f, pal, dep) {
 const C = MC.balc;
 const slab = MM['balcony/bar'].slab;
 const w = m.w;
 const y0 = m.y + slab;
 const top = m.y + 0.6 + MC.railH / 2;
 const v = m.var === 'solid' || m.var === 'glass' ? m.var : 'bar';
 const zf = dep - 0.03;
 const hx = w / 2 - 0.02;
 B.box('concrete', f, 0, m.y + slab / 2, dep / 2, w, slab, dep, MC.slab);
 snowCap(B, f, pal, 'balcony', 0, y0, 0, dep - 0.05, w);
 if (v === 'bar') {
  const rl = C.rail;
  B.box('metal', f, 0, top - rl / 2, zf, w, rl, C.railD, MC.metal);
  for (const s of [-1, 1]) B.box('metal', f, s * hx, top - rl / 2, dep / 2, C.railD, rl, dep - 0.06, MC.metal);
  B.box('metal', f, 0, y0 + 0.04, zf, w, 0.04, 0.04, MC.metal);
  const yb = y0 + C.barBase;
  const yt = top - rl;
  const nb = Math.max(2, Math.round((w - 0.1) / C.gap));
  for (let i = 0; i <= nb; i++) {
   const x = -w / 2 + 0.05 + (w - 0.1) * i / nb;
   qd(B, 'metal', f, x - C.bar / 2, yb, x + C.bar / 2, yt, zf + C.railD / 2 - 0.005, C.baluster);
  }
  const nc = Math.max(1, Math.round((dep - 0.2) / C.gap2));
  for (let i = 0; i <= nc; i++) {
   const z = 0.1 + (dep - 0.2) * i / nc;
   for (const s of [-1, 1]) {
    sideQ(B, 'metal', f, s * hx + s * C.bar / 2, yb, yt, z - C.bar / 2, z + C.bar / 2, s, C.baluster);
   }
  }
 } else if (v === 'solid') {
  const T = C.parapetT;
  const cp = C.coping;
  const h = top - C.copingH - y0;
  const hv = hh(pal.seed, 950, Math.round(m.u * 10) + (m.wall | 0) * 977 + Math.round(m.y * 10) * 31);
  const col = hv < C.panelChance ? C.panel : MC.slab.map(x => x * C.parapetTint);
  const mat = hv < C.panelChance ? 'metal' : 'concrete';
  B.box(mat, f, 0, y0 + h / 2, dep - T / 2, w, h, T, col, 'bd');
  for (const s of [-1, 1]) B.box(mat, f, s * (w / 2 - T / 2), y0 + h / 2, (dep - T) / 2, T, h, dep - T, col, 'bd');
  const cc = MC.slab.map(x => x * 1.12);
  B.box('concrete', f, 0, top - C.copingH / 2, dep - T / 2, w + 2 * cp, C.copingH, T + 2 * cp, cc, 'd');
  for (const s of [-1, 1]) B.box('concrete', f, s * (w / 2 - T / 2), top - C.copingH / 2, (dep - T) / 2, T + 2 * cp, C.copingH, dep - T + cp, cc, 'd');
  snowCap(B, f, pal, 'rail', 0, top, dep - T - cp, dep + cp, w + 2 * cp);
  for (const s of [-1, 1]) snowCap(B, f, pal, 'rail', s * (w / 2 - T / 2), top, 0, dep - T - cp, T + 2 * cp);
 } else {
  const gt = C.glassT;
  const ya = y0 + C.glassLow;
  const yt = top - C.glassTop;
  const gh = yt - ya;
  B.box('wglass', f, 0, ya + gh / 2, zf, w - 0.1, gh, gt, GLASS, 'd');
  for (const s of [-1, 1]) B.box('wglass', f, s * hx, ya + gh / 2, dep / 2 - 0.02, gt, gh, dep - 0.1, GLASS, 'd');
  B.box('metal', f, 0, y0 + C.glassLow / 2, zf, w, C.glassLow, 0.05, MC.metal);
  B.box('metal', f, 0, top - C.glassTop / 2, zf, w, C.glassTop, C.railD, MC.metal);
  for (const s of [-1, 1]) {
   B.box('metal', f, s * hx, top - C.glassTop / 2, dep / 2, C.railD, C.glassTop, dep - 0.04, MC.metal);
   B.box('metal', f, s * (w / 2 - 0.03), (y0 + top) / 2 - C.glassTop / 2, zf, C.post, top - y0 - C.glassTop, C.post, MC.metal, 'd');
   B.box('metal', f, s * (w / 2 - 0.03), (y0 + top) / 2 - C.glassTop / 2, 0.05, C.post, top - y0 - C.glassTop, C.post, MC.metal, 'd');
  }
  snowCap(B, f, pal, 'rail', 0, top, zf - C.railD / 2, zf + C.railD / 2, w);
  for (const s of [-1, 1]) snowCap(B, f, pal, 'rail', s * hx, top, 0, dep - 0.04, C.railD);
 }
 balconyClutter_(B, m, f, pal, y0, dep, top);
}

/* canopy extras (buildingLook.json modern.canopyU): a drip lip along the front edge, a wall plate and a tie rod to the front edge every rodEvery m */
function canopyDetail_(B, m, f) {
 const U = MC.canopyU;
 const top = m.y + m.h;
 B.box('metal', f, 0, m.y + (m.h - U.lipH) / 2, m.d + U.lipT / 2, m.w, m.h + U.lipH, U.lipT, MC.canopy.map(x => x * 0.8), 'd');
 const n = Math.max(2, Math.round(m.w / U.rodEvery) + 1);
 for (let i = 0; i < n; i++) {
  const x = -m.w / 2 + 0.3 + (m.w - 0.6) * i / (n - 1);
  B.box('metal', f, x, top + U.rise, 0.015, U.plate * 2, U.plate * 2, 0.03, MC.metal);
  rod_(B, f, x, top + U.rise, 0.03, top + 0.01, m.d - 0.06, U.rod, MC.metal);
  B.box('metal', f, x, top + 0.02, m.d - 0.06, U.plate, 0.04, U.plate, MC.metal);
 }
}

/* solar rows: modules in aluminium frames on the tilted plane, snow covering part of the slope from the top with a ragged lower edge (slid off), some modules keep a ridge on the lower frame */
function solar_(B, m, f, pal) {
 const S = MC.solarU;
 const T = S.tilt;
 const sn = pal && pal.sn >= SC.minSn ? pal.sn : 0;
 const rows = Math.max(1, Math.floor(m.d / S.rowStep));
 const dy = T.rise;
 const dz = T.zHigh - T.zLow;
 const L = Math.hypot(dy, dz);
 const ny = dz / L;
 const nz = -dy / L;
 const nrm = nwOf(f, [0, ny, nz]);
 const dn = nwOf(f, [0, -dy / L, -dz / L]);
 const cols = Math.max(1, Math.round(m.w / S.panel));
 const pw = m.w / cols;
 for (let r = 0; r < rows; r++) {
  const zz = -m.d / 2 + (r + 0.5) * (m.d / rows);
  const pt = (u, s, o) => toW(f, u, m.y + T.y + dy * s + ny * o, zz + T.zLow + dz * s + nz * o);
  const hs = i => hh(Math.round(m.pos[0] * 10), Math.round(m.pos[1] * 10), 960 + r * 31 + i);
  for (let c = 0; c < cols; c++) {
   const u0 = -m.w / 2 + c * pw + S.gap;
   const u1 = -m.w / 2 + (c + 1) * pw - S.gap;
   const tint = 0.9 + 0.2 * hs(c);
   B.quad('wglass', pt(u0, 0, 0), pt(u1, 0, 0), pt(u1, 1, 0), pt(u0, 1, 0), nrm, MC.solar.map(x => x * tint));
   const fs = S.frame / L;
   const o = 0.012;
   B.quad('metal', pt(u0, 0, o), pt(u1, 0, o), pt(u1, fs, o), pt(u0, fs, o), nrm, S.alu);
   B.quad('metal', pt(u0, 1 - fs, o), pt(u1, 1 - fs, o), pt(u1, 1, o), pt(u0, 1, o), nrm, S.alu);
   B.quad('metal', pt(u0, 0, o), pt(u0 + S.frame, 0, o), pt(u0 + S.frame, 1, o), pt(u0, 1, o), nrm, S.alu);
   B.quad('metal', pt(u1 - S.frame, 0, o), pt(u1, 0, o), pt(u1, 1, o), pt(u1 - S.frame, 1, o), nrm, S.alu);
   if (!sn) continue;
   const cover = S.cover[0] + (S.cover[1] - S.cover[0]) * hs(100 + c);
   const th = (SC.base + SC.gain * sn) * S.k * (0.8 + 0.4 * hs(200 + c));
   const ns = 4;
   for (let j = 0; j < ns; j++) {
    const a = u0 + (u1 - u0) * j / ns;
    const b = u0 + (u1 - u0) * (j + 1) / ns;
    let lo = cover >= 0.98 ? 0 : Math.min(0.9, Math.max(0, 1 - cover + S.rag * (hs(300 + c * 4 + j) * 2 - 1)));
    if (lo <= 0 && hs(400 + c) > S.lip) lo = 0.05;
    B.quad('rsnow', pt(a, lo, th), pt(b, lo, th), pt(b, 1, th), pt(a, 1, th), nrm, pal.SNOW);
    B.quad('rsnow', pt(a, lo, 0), pt(b, lo, 0), pt(b, lo, th), pt(a, lo, th), dn, pal.SNOW);
    if (j === 0) B.quad('rsnow', pt(a, lo, 0), pt(a, lo, th), pt(a, 1, th), pt(a, 1, 0), nwOf(f, [-1, 0, 0]), pal.SNOW);
    if (j === ns - 1) B.quad('rsnow', pt(b, lo, th), pt(b, lo, 0), pt(b, 1, 0), pt(b, 1, th), nwOf(f, [1, 0, 0]), pal.SNOW);
   }
  }
  B.box('metal', f, 0, m.y + 0.08, zz - 0.1, m.w, 0.16, 0.12, MC.rooftop.map(x => x * 0.85), 'd');
 }
}

/* rooftop plant of the modern styles: m = { var, pos, rot, y, w, h, d }; every kind a few boxes / cylinders, colours from MC.rooftop varied per unit (own hash).
   pal = building palette (snow: every unit gets a snow cap, rect tops through snowCap 'box', round ones a snow cone); tuning in buildingLook.json modern.roofU / solarU */
export function rooftop_(B, m, pal) {
 const f = frameOf([m.pos[0], 0, m.pos[1]], Math.cos(m.rot), Math.sin(m.rot), -Math.sin(m.rot), Math.cos(m.rot));
 const q = j => hh(Math.round(m.pos[0] * 10), Math.round(m.pos[1] * 10), 940 + j);
 const t = 0.85 + 0.3 * q(1);
 const base = MC.rooftop.map(x => x * t);
 const dark = [0.08, 0.09, 0.1];
 const top = m.y + m.h;
 const v = m.var;
 const RU = MC.roofU;
 const N = RU.seg;
 const sn = pal && pal.sn >= SC.minSn ? pal.sn : 0;
 const sth = k => Math.min(0.2, (SC.base + SC.gain * sn) * RU.k * k * (0.85 + 0.3 * q(7)));
 /* snow cone over a round top: base radius r0 at y, tapering to r1 */
 const dome = (x, y, z, r0, r1, h) => {
  if (!sn) return;
  const th = sth(1);
  if (h < 0.1) B.poly('rsnow', [...Array(8)].map((_, i) => toW(f, x + Math.cos(i / 8 * 6.2832) * (r0 + th * 0.5), y + th, z + Math.sin(i / 8 * 6.2832) * (r0 + th * 0.5))), [0, 1, 0], pal.SNOW);
  else B.cone('rsnow', toW(f, x, y, z), r0 + th * 0.7, r1 + th * 0.5, h + th, 8, pal.SNOW);
 };
 const flat = (x, y, z0, z1, w) => sn && snowCap(B, f, pal, 'unit', x, y, z0, z1, w);
 /* fan grille: dark disc in a rim, two crossed bars and a hub */
 const fan = (x, z, y, r) => {
  const ring = [...Array(RU.fanSeg)].map((_, i) => toW(f, x + Math.cos(i / RU.fanSeg * 6.2832) * r, y + 0.02, z + Math.sin(i / RU.fanSeg * 6.2832) * r));
  B.poly('metal', ring, [0, 1, 0], RU.grille);
  B.box('metal', f, x, y + 0.03, z, 2 * r, 0.012, 0.025, RU.bar, 'db');
  B.box('metal', f, x, y + 0.03, z, 0.025, 0.012, 2 * r, RU.bar, 'db');
 };
 if (v === 'solar') return solar_(B, m, f, pal);
 if (v === 'tank') {
  const r = m.w / 2;
  B.cone('metal', toW(f, 0, m.y + 0.6, 0), r, r, m.h - 1.2, N, base);
  for (const hf of [0.3, 0.7]) B.cone('metal', toW(f, 0, m.y + 0.6 + (m.h - 1.2) * hf, 0), r + 0.012, r + 0.012, 0.05, N, RU.hoop);
  B.cone('metal', toW(f, 0, top - 0.6, 0), r, r * 0.3, 0.6, N, base.map(x => x * 0.9));
  for (const [sx, sz] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) B.box('metal', f, sx * r * 0.7, m.y + 0.3, sz * r * 0.7, 0.12, 0.6, 0.12, dark);
  dome(0, top - 0.6, 0, r, r * 0.3, 0.6);
  return;
 }
 if (v === 'antenna') {
  B.box('metal', f, 0, m.y + m.h / 2, 0, 0.14, m.h, 0.14, base);
  B.box('metal', f, 0, top - 1.4, 0, 1.6, 0.06, 0.06, base);
  B.box('metal', f, 0, top - 2.6, 0, 1.0, 0.06, 0.06, base);
  B.cone('metal', toW(f, 0.5, top - 3.6, 0.2), 0.45, 0.05, 0.25, 12, [0.85, 0.86, 0.86]);
  B.box('wlit', f, 0, top + 0.1, 0, 0.16, 0.16, 0.16, encLit([1, 0.08, 0.05], 1));
  return;
 }
 if (v === 'skylight') {
  B.box('metal', f, 0, m.y + 0.12, 0, m.w, 0.24, m.d, base);
  B.box('wglass', f, 0, m.y + 0.3, 0, m.w - 0.3, 0.12, m.d - 0.3, MC.solar);
  B.box('metal', f, 0, m.y + 0.365, 0, m.w - 0.3, 0.015, 0.03, RU.bar);
  const gd = m.d - 0.3;
  const open = q(8) < RU.skyOpen;
  flat(0, m.y + 0.36, -gd / 2 + (open ? gd * 0.45 : 0), gd / 2, m.w - 0.3);
  return;
 }
 /* duct run: a raised square duct on one centre leg; `corner` has an arm along +x and one along +z (WFC roof tiles, styles/modernWfc.json) */
 if (v === 'duct') {
  const dw = m.d * 0.8;
  const yc = m.y + 0.2 + dw / 2;
  B.box('metal', f, 0, m.y + 0.1, 0, 0.3, 0.2, 0.3, dark);
  if (m.shape === 'corner') {
   B.box('metal', f, m.w / 4 + dw / 4, yc, 0, m.w / 2 + dw / 2, dw, dw, base);
   B.box('metal', f, 0, yc, m.w / 4 - dw / 4, dw, dw, m.w / 2 - dw / 2, base);
   flat(m.w / 4 + dw / 4, yc + dw / 2, -dw / 2, dw / 2, m.w / 2 + dw / 2);
   flat(0, yc + dw / 2, dw / 2, m.w / 2 - dw / 2, dw);
  } else {
   B.box('metal', f, 0, yc, 0, m.w, dw, dw, base);
   flat(0, yc + dw / 2, -dw / 2, dw / 2, m.w);
  }
  return;
 }
 if (v === 'vent') {
  const r = m.w * 0.3;
  B.cone('metal', toW(f, 0, m.y, 0), r, r, m.h * 0.8, N, base);
  B.cone('metal', toW(f, 0, m.y + m.h * 0.8, 0), m.w * 0.5, m.w * 0.1, m.h * 0.2, N, base.map(x => x * 0.85));
  dome(0, m.y + m.h * 0.8, 0, m.w * 0.5, m.w * 0.1, m.h * 0.2);
  return;
 }
 if (v === 'cooling') {
  B.box('metal', f, 0, m.y + m.h / 2, 0, m.w, m.h, m.d, base);
  const fr = Math.min(m.w, m.d) * 0.3;
  for (const s of [-1, 1]) fan(s * m.w * 0.25, 0, top, fr);
  for (let i = 0; i < 4; i++) qd(B, 'metal', f, -m.w / 2 + 0.2, m.y + 0.4 + i * 0.5, m.w / 2 - 0.2, m.y + 0.55 + i * 0.5, m.d / 2 + 0.01, dark);
  if (m.d / 2 > fr + 0.15) {
   flat(0, top, fr + 0.06, m.d / 2, m.w);
   flat(0, top, -m.d / 2, -fr - 0.06, m.w);
  }
  return;
 }
 const stair = v === 'stair';
 const hvac = !stair && v !== 'lift' && v !== 'mech';
 const c0 = hvac ? RU.curb : 0;
 if (hvac) B.box('concrete', f, 0, m.y + c0 / 2, 0, m.w + 0.08, c0, m.d + 0.08, base.map(x => x * RU.curbTint), 'd');
 B.box(stair ? 'concrete' : 'metal', f, 0, m.y + c0 + (m.h - c0) / 2, 0, m.w, m.h - c0, m.d, stair ? [0.62 * t, 0.61 * t, 0.58 * t] : base);
 if (stair) {
  qd(B, 'metal', f, -0.5, m.y, 0.5, m.y + 2.1, m.d / 2 + 0.01, dark);
  B.box('concrete', f, 0, top + 0.05, 0, m.w + 0.2, 0.1, m.d + 0.2, [0.7, 0.7, 0.68], 'd');
  flat(0, top + 0.1, -m.d / 2 - 0.1, m.d / 2 + 0.1, m.w + 0.2);
 } else if (v === 'lift' || v === 'mech') {
  const rows = v === 'mech' ? 4 : 3;
  for (let i = 0; i < rows; i++) {
   const yy = m.y + m.h * (0.25 + 0.6 * i / rows);
   qd(B, 'metal', f, -m.w / 2 + 0.3, yy, m.w / 2 - 0.3, yy + 0.18, m.d / 2 + 0.01, dark);
   qd(B, 'metal', f, -m.d / 2 + 0.3, yy, m.d / 2 - 0.3, yy + 0.18, m.w / 2 + 0.01, dark);
  }
  B.box('metal', f, 0, top + 0.05, 0, m.w + 0.15, 0.1, m.d + 0.15, base.map(x => x * 1.1), 'd');
  flat(0, top + 0.1, -m.d / 2 - 0.075, m.d / 2 + 0.075, m.w + 0.15);
  if (v === 'mech') {
   for (let i = 0; i < 2; i++) {
    const x = (i - 0.5) * m.w * 0.45;
    B.cone('metal', toW(f, x, top + 0.1, 0), 0.35, 0.35, 0.8, N, base);
    dome(x, top + 0.9, 0, 0.35, 0.3, 0.02);
   }
  }
 } else {
  /* HVAC: curb, body with louvres, a fan housing on top carrying a grille; snow on the deck round the housing (the running fan stays clear) */
  B.box('metal', f, 0, top + 0.06, 0, m.w * 0.7, 0.12, m.d * 0.7, dark, 'd');
  fan(0, 0, top + 0.12, Math.min(m.w, m.d) * 0.26);
  qd(B, 'metal', f, -m.w * 0.4, m.y + c0 + 0.1, m.w * 0.4, m.y + m.h - 0.2, m.d / 2 + 0.01, base.map(x => x * 0.75));
  if (m.d * 0.15 > 0.06) {
   flat(0, top, m.d * 0.35, m.d / 2, m.w);
   flat(0, top, -m.d / 2, -m.d * 0.35, m.w);
  }
 }
}
