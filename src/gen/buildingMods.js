/*
 * buildingMods - geometry for the BuildingSpec modules: windows (sash / arched / hatch), doors, shutters, timber posts and braces, signs, dormers, chimneys,
 * and basic versions of the modern modules (ribbon window, curtain grid, balcony, canopy, rooftop units). Every function draws into a BGeo `B`
 * in a wall frame f (local x along the wall, y world up, z out of the wall); `pal` is the building palette { frame, trim, glass, ... } in sRGB.
 */
import { toW, frameOf } from './bgeo.js';
import LOOK from './buildingLook.json' with { type: 'json' };
import MM from '../graph/nodes/building/styles/modernModules.json' with { type: 'json' };

/* colours and the window / door kit: buildingLook.json; modern module sizes shared with styles/modernModules.json */
const { glass: GLASS, dark: DARK, white: WHITE, alu: ALU, blinds: BLINDS, boxes: BOXES, brightDoors: BRIGHT_DOORS, grid: GRID, replaced: RP, modern: MC } = LOOK;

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

/* rc = recess: glass and frame sit rc behind the wall plane (the wall has a hole, see buildings.js); sill and lintel stay proud on the wall plane */
export function window_(B, m, f, pal, lit, rc = 0) {
 const { w, h, y } = m;
 const fr = 0.06;
 /* lit: 0 dark, 1 curtains drawn (dim 2400K), 2 warm (2800K), 3 bright (3200K); true = 3 */
 const lv = lit === true ? 3 : lit || 0;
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
 };
 /* pane, a hair proud of the frame plane; arched windows get a round or pointed head */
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
 B.quad(gk, toW(f, -w / 2, y, 0.015), toW(f, w / 2, y, 0.015), toW(f, w / 2, y + h, 0.015), toW(f, -w / 2, y + h, 0.015), f.n, gc);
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
   B.box('plain', f, 0, y + h - bh / 2, 0.022, w, bh, 0.012, BLINDS[Math.floor(bl * 12.4) % BLINDS.length]);
  } else if (bl > 0.9) {
   /* bare window */
  } else {
   B.box('plain', f, -w / 2 + cw / 2, c, 0.022, cw, h * 0.98, 0.012, cc);
   if (wk > 0.45 || lv === 1) B.box('plain', f, w / 2 - cw / 2, c, 0.022, cw, h * 0.98, 0.012, cc);
   B.box('plain', f, 0, y + h - h * 0.07, 0.022, w, h * 0.14, 0.012, cc);
  }
 }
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
   const bc = BOXES[Math.floor(wh(pal.seed, m, 6) * BOXES.length)];
   B.box(pal.fk, fo, 0, y - 0.15, 0.24, w * 0.9, 0.2, 0.18, bc, 'b');
   if (pal.sn > 0.05) B.box('rsnow', fo, 0, y - 0.05 + 0.04 * pal.sn, 0.24, w * 0.9 + 0.03, 0.02 + 0.08 * pal.sn, 0.2, pal.SNOW, 'bd');
  }
  if (h > 0.6) {
   B.box(pal.fk, fo, 0, y + h + 0.06, 0.06, w + 0.26, 0.1, 0.12, trim);
   B.box(pal.fk, fo, 0, y + h + 0.14, 0.04, w + 0.14, 0.06, 0.08, trim.map(x => x * 0.93));
  }
 }
}

export function door_(B, m, f, pal) {
 const { w, h, y } = m;
 const dk = wh(pal.seed, m, 9);
 const col = m.var === 'barn' ? pal.wall : dk < 0.22 ? BRIGHT_DOORS[Math.floor(wh(pal.seed, m, 10) * BRIGHT_DOORS.length)] : pal.door || DARK;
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
 if (m.var === 'arched') B.quad(pal.fk, toW(f, -w / 2, y + h, 0.03), toW(f, w / 2, y + h, 0.03), toW(f, 0, y + h + w * 0.35, 0.03), toW(f, 0, y + h + w * 0.35, 0.03), f.n, col);
 B.box(pal.fk, f, -w / 2 - 0.07, y + h / 2, 0.05, 0.14, h + 0.1, 0.1, pal.frame);
 B.box(pal.fk, f, w / 2 + 0.07, y + h / 2, 0.05, 0.14, h + 0.1, 0.1, pal.frame);
 B.box(pal.fk, f, 0, y + h + 0.07, 0.05, w + 0.28, 0.14, 0.1, pal.frame);
 /* step */
 const sh = 0.18 + (m.drop || 0);
 B.box('stone', f, 0, y - sh / 2, 0.3, w + 0.5, sh, 0.6, pal.base);
 /* a lower second step on some doors (hash), always when the door sits high */
 if (m.drop > 0.25 || dk > 0.7) B.box('stone', f, 0, y - sh + (sh * 0.5) / 2 - 0.02, 0.75, w + 0.7, sh * 0.5, 0.35, pal.base.map(x => x * 0.92));
 if (m.var === 'barn') B.box(pal.fk, f, 0, y + h / 2, 0.06, 0.06, h, 0.04, pal.frame);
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
  B.box(pal.fk, L, cx, m.y + m.h / 2, 0.02, sw, m.h, 0.04, col);
  const fq = (x0, y0, x1, y1) => B.quad(pal.fk, toW(L, x0, y0, 0.042), toW(L, x1, y0, 0.042), toW(L, x1, y1, 0.042), toW(L, x0, y1, 0.042), L.n, dc);
  if (pal.shStyle === 0) {
   const ns = Math.max(3, Math.round(m.h / 0.22));
   for (let i = 0; i < ns; i++) fq(0.04, m.y + 0.08 + ((m.h - 0.16) * (i + 0.3)) / ns, sw - 0.04, m.y + 0.08 + ((m.h - 0.16) * (i + 0.55)) / ns);
  } else if (pal.shStyle === 1) {
   fq(0.05, m.y + 0.08, sw - 0.05, m.y + m.h * 0.46);
   fq(0.05, m.y + m.h * 0.54, sw - 0.05, m.y + m.h - 0.08);
  } else {
   fq(0, m.y + 0.12, sw, m.y + 0.22);
   fq(0, m.y + m.h - 0.22, sw, m.y + m.h - 0.12);
   B.poly(pal.fk, [toW(L, 0.02, m.y + 0.22, 0.042), toW(L, 0.1, m.y + 0.22, 0.042), toW(L, sw - 0.02, m.y + m.h - 0.22, 0.042), toW(L, sw - 0.1, m.y + m.h - 0.22, 0.042)], L.n, dc);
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

/* modern modules (basic) */
export function modern_(B, m, f, pal) {
 const dep = m.d || MM['balcony/bar'].d;
 if (m.type === 'window') {
  B.box('wglass', f, 0, m.y + m.h / 2, 0.015, m.w, m.h, 0.03, GLASS);
  for (let x = -m.w / 2; x <= m.w / 2 + 1e-3; x += m.mull || MM['window/ribbon'].mullEvery) B.box('metal', f, x, m.y + m.h / 2, 0.04, MM['window/ribbon'].mullion, m.h, 0.06, MC.metal);
 } else if (m.type === 'curtain') {
  B.box('wglass', f, 0, m.y + m.h / 2, 0.03, m.w, m.h, 0.04, GLASS);
  const n = m.cols || 1;
  for (let i = 0; i <= n; i++) B.box('metal', f, -m.w / 2 + m.w * i / n, m.y + m.h / 2, 0.08, MM['curtain/grid'].mullionW, m.h, 0.1, MC.metal);
 } else if (m.type === 'balcony') {
  const slab = MM['balcony/bar'].slab;
  B.box('concrete', f, 0, m.y + slab / 2, dep / 2, m.w, slab, dep, MC.slab);
  B.box('metal', f, 0, m.y + 0.6, dep - 0.03, m.w, MC.railH, 0.04, MC.metal);
 } else if (m.type === 'canopy') {
  B.box('metal', f, 0, m.y + m.h / 2, m.d / 2, m.w, m.h, m.d, MC.canopy);
 }
}

export function rooftop_(B, m) {
 const f = frameOf([m.pos[0], 0, m.pos[1]], Math.cos(m.rot), Math.sin(m.rot), -Math.sin(m.rot), Math.cos(m.rot));
 B.box(m.var === 'stair' ? 'concrete' : 'metal', f, 0, m.y + m.h / 2, 0, m.w, m.h, m.d, m.var === 'solar' ? MC.solar : MC.rooftop);
}
