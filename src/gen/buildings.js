/*
 * buildings - buildingMesh(spec, snow) -> { g: { matKey: BufferGeometry }, r (bounding radius), h (height), lit } for one BuildingSpec (see src/graph/core/types.js).
 * Same output shape as propMake, so builders can use propMesh(G, key, on) with the PM keys (plaster brick stone slate rtile htimber concrete metal bitumen wglass rsnow).
 * Geometry is local: x/z as in spec.footprint, y = 0 at spec.base (the lowest ground point). Parts: stone foundation down to y -0.6 (so slopes never show a gap),
 * walls per floor and edge (jettied floors use floors[k].footprint, soffits close the overhang), belt courses and cornice from walls[].bands, roof faces with a
 * thin underside, the modules (buildingMods.js), and snow: roof slabs lifted straight up so slabs of neighbouring faces meet on the ridge and hips, closed skirts at
 * eaves and verges, a rounded cornice lip at every eave, icicles under eaves and a drift wedge on the plinth ledge along the walls.
 * Party walls get no modules (the assemble node drops them) and no drift. Deterministic from spec.seed.
 */
import { BGeo, frameOf, toW } from './bgeo.js';
import { styleOf } from '../graph/nodes/building/styles/index.js';
import { mul, sstep } from '../lib/util.js';
import LOOK from './buildingLook.json' with { type: 'json' };
import { hh, wh, vn, window_, mwin_, door_, shutter_, post_, brace_, sign_, dormer_, chimney_, modern_, rooftop_, archPts, archRise, snowCap } from './buildingMods.js';
import { flatSnow } from './flatSnow.js';
import { copingCap_, roofKit_ } from './buildingRoof.js';
import { toneOf, streakOf } from './buildingDetail.js';
import ML from '../graph/nodes/building/styles/modernLook.json' with { type: 'json' };
import MM from '../graph/nodes/building/styles/modernModules.json' with { type: 'json' };

const WB = LOOK.wallBase; /* wall foot in snow: buildingLook.json wallBase */
const { plaster: PLASTER, tiles: TILES, frames: FRAMES, shutters: SHUTTERS, doors: DOORS } = LOOK /* palettes: buildingLook.json */;
export const SNOW = [0.82, 0.845, 0.87];
const MODERN = new Set(['ribbon']);
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const crs = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const mix = (a, b, t) => a.map((x, i) => x + (b[i] - x) * t);
const pick = (rng, a) => (Array.isArray(a) ? a[Math.min(a.length - 1, Math.floor(rng() * a.length))] : a);
const hex = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16) / 255);
const ek = (a, b) => {
 const q = p => `${Math.round(p[0] * 50)},${Math.round(p[1] * 50)},${Math.round(p[2] * 50)}`;
 const x = q(a);
 const y = q(b);
 return x < y ? x + '|' + y : y + '|' + x;
};

/* roof snow LOD, chosen once per building at build time (no per-frame rebuilds): a roof whose footprint centre lies within r metres of an anchor [x, z, r, cell]
   (x, z in the footprint's own frame) gets the fine contour mesh on that anchor's grid, with a rounded thick slab and a rounder eave cornice; every other roof
   keeps the cheap 0.75 m mesh. Anchors: the loaded scene's saved camera (main.js applyState moves anchor 0 there; default = the 'Snowy old town' camera at z 150), 0.25 m
   within 40 m, and the town centre (dense, so 0.375 m). Budget: about +50k triangles on the town scene, +67k on the Dusk street. Console-tunable before a rebuild. */
export const ROOF_LOD = { at: LOOK.roofLod.map(c => c.slice()) } /* anchors: buildingLook.json roofLod */;

/* crown of a tall modern tower: cornice, mechanical penthouse (pal.mod wall tone), red beacons on the corners; returns the penthouse circle { x, z, r } so rooftop units keep clear */
function crownOf(spec, R, y0, pal, sd, B, edge, frameOf) {
 const C = ML.crown;
 const n = R.length;
 const par = (spec.roof && spec.roof.parapet && spec.roof.parapet.h) || 0.6;
 const wall = pal.wall.map(x => x * 1.1);
 const E = Array.from({ length: n }, (_, i) => edge(R, i));
 for (const e of E) {
  const f = frameOf([e.a[0], 0, e.a[1]], e.dx, e.dz, e.nx, e.nz);
  B.box('concrete', f, e.len / 2, y0 + C.cornice.lift + par * 0.5, C.cornice.out / 2 - 0.1, e.len + C.cornice.out, C.cornice.h, C.cornice.out + 0.2, wall);
 }
 /* beacons: the four furthest-apart corners at most, lifted on a short mast; vertex colour = glow colour x enc, lit by townLight like the windows */
 const col = C.beacon.color.map(x => Math.pow(Math.min(1, x) * ML.light.enc, 1 / 2.2));
 const cx = R.reduce((a, q) => a + q[0], 0) / n;
 const cz = R.reduce((a, q) => a + q[1], 0) / n;
 const idx = R.map((q, i) => i).sort((a, b) => Math.hypot(R[b][0] - cx, R[b][1] - cz) - Math.hypot(R[a][0] - cx, R[a][1] - cz)).slice(0, 4);
 for (const i of idx) {
  const k = Math.max(0, 1 - 0.7 / (Math.hypot(R[i][0] - cx, R[i][1] - cz) || 1));
  const x = cx + (R[i][0] - cx) * k;
  const z = cz + (R[i][1] - cz) * k;
  const f = frameOf([x, 0, z], 1, 0, 0, 1);
  B.box('metal', f, 0, y0 + par + 0.3, 0, 0.06, 0.6, 0.06, [0.12, 0.12, 0.13]);
  B.box('wlit', f, 0, y0 + par + C.beacon.lift, 0, C.beacon.size, C.beacon.size, C.beacon.size, col);
 }
 /* mechanical screen: a louvred wall ring set in from the parapet (one box + slat bands per edge, height / inset / slats from crown.screen); its top is the crown line */
 const SC = C.screen;
 const scH = SC.h[0] + (SC.h[1] - SC.h[0]) * hh(sd, 963);
 const sc = pal.wall.map(x => x * SC.tone);
 const slat = pal.wall.map(x => x * SC.slatTone);
 for (const e of E) {
  if (e.len < SC.minLen) continue;
  const f = frameOf([e.a[0] - e.nx * SC.inset, 0, e.a[1] - e.nz * SC.inset], e.dx, e.dz, e.nx, e.nz);
  const len = e.len - 2 * SC.inset;
  B.box('concrete', f, e.len / 2, y0 + par + scH / 2, 0, len, scH, SC.t, sc, 'bd');
  for (let yy = y0 + par + SC.slat; yy < y0 + par + scH - SC.slat * 0.5; yy += SC.slat * 2) {
   B.quad('metal', toW(f, SC.pad, yy, SC.t / 2 + 0.03), toW(f, len - SC.pad, yy, SC.t / 2 + 0.03), toW(f, len - SC.pad, yy + SC.slat, SC.t / 2 + 0.03), toW(f, SC.pad, yy + SC.slat, SC.t / 2 + 0.03), f.n, slat);
  }
 }
 const P = C.penthouse;
 if (hh(sd, 960) >= P.chance) return null;
 let li = 0;
 for (let i = 1; i < n; i++) if (E[i].len > E[li].len) li = i;
 const d = E[li];
 const ext = (ax, az) => {
  const v = R.map(q => (q[0] - cx) * ax + (q[1] - cz) * az);
  return [Math.min(...v), Math.max(...v)];
 };
 const [u0, u1] = ext(d.dx, d.dz);
 const [v0, v1] = ext(d.nx, d.nz);
 const sh = P.share[0] + (P.share[1] - P.share[0]) * hh(sd, 961);
 const pw = (u1 - u0) * sh;
 const pd = (v1 - v0) * sh;
 const ux = (u0 + u1) / 2;
 const vz = (v0 + v1) / 2;
 const px = cx + d.dx * ux + d.nx * vz;
 const pz = cz + d.dz * ux + d.nz * vz;
 const inPoly = (x, z) => {
  let c = false;
  for (let i = 0, j = n - 1; i < n; j = i++) if (R[i][1] > z !== R[j][1] > z && x < ((R[j][0] - R[i][0]) * (z - R[i][1])) / (R[j][1] - R[i][1]) + R[i][0]) c = !c;
  return c;
 };
 for (const [sx, sz] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) if (!inPoly(px + d.dx * sx * pw * 0.6 + d.nx * sz * pd * 0.6, pz + d.dz * sx * pw * 0.6 + d.nz * sz * pd * 0.6)) return null;
 if (pw < 3 || pd < 3) return null;
 const ph = P.h[0] + (P.h[1] - P.h[0]) * hh(sd, 962);
 const f = frameOf([px, 0, pz], d.dx, d.dz, d.nx, d.nz);
 const pc = pal.wall.map(x => x * P.tone);
 B.box('concrete', f, 0, y0 + ph / 2, 0, pw, ph, pd, pc);
 B.box('concrete', f, 0, y0 + ph + 0.06, 0, pw + 0.3, 0.12, pd + 0.3, wall);
 for (let i = 0; i < 3; i++) {
  const yy = y0 + ph * (0.3 + 0.2 * i);
  B.quad('metal', toW(f, -pw / 2 + 0.3, yy, pd / 2 + 0.01), toW(f, pw / 2 - 0.3, yy, pd / 2 + 0.01), toW(f, pw / 2 - 0.3, yy + 0.2, pd / 2 + 0.01), toW(f, -pw / 2 + 0.3, yy + 0.2, pd / 2 + 0.01), f.n, [0.08, 0.09, 0.1]);
 }
 return { x: px, z: pz, r: Math.hypot(pw, pd) / 2 + 0.5 };
}

export function buildingMesh(spec, snow = 0) {
 if (!spec || !spec.footprint || spec.footprint.length < 3) return { g: {}, r: 0, h: 0, lit: false };
 /* swapped parts (lib/houseGroups.js): spec.looks.walls / .roof name the style the walls / roof take their materials and colours from; none = spec.style */
 const S = styleOf(spec.looks?.walls || spec.style);
 const R = spec.looks?.roof ? styleOf(spec.looks.roof) : spec.looks?.walls ? styleOf(spec.style) : S;
 const rng = mul((spec.seed * 2654435 + 77) | 0);
 const B = new BGeo();
 const M = S.materials || {};
 const C = S.colors || {};
 const pal = {
  wk: M.wall || 'plaster',
  rk: (R.materials || {}).roof || 'slate',
  fk: 'htimber',
  wall: hex(pick(rng, C.wall || '#d9cdb4')),
  roof: hex(pick(rng, (R.colors || {}).roof || '#555555')),
  seed: spec.seed | 0,
  trim: hex(C.trim || '#e8e0d0'),
  frame: hex(C.frame || '#3b2a1c'),
  base: hex(C.base || '#8a867d'),
  timber: hex(C.frame || '#3b2a1c'),
  shutter: hex(LOOK.baseShutters[Math.floor(rng() * LOOK.baseShutters.length)]),
  gothic: S.id === 'church'
 };
 const sd = spec.seed | 0;
 /* per-house look from a hash stream (rng draws above stay as they were): plaster colour, red-brown tiles on about half of the slate roofs, frame and door colours */
 if (pal.wk === 'plaster') {
  pal.wall = hex(PLASTER[Math.floor(hh(sd, 1) * PLASTER.length)]);
  if (S.facade && S.facade.kind !== 'timber') {
   pal.frame = hex(FRAMES[Math.floor(hh(sd, 2) * FRAMES.length)]);
   pal.trim = hex(hh(sd, 3) < LOOK.trim.lightOdds ? LOOK.trim.light : LOOK.trim.dark);
  }
 }
 if (R.id === 'church') pal.roof = hex(LOOK.roof.church);
 else if (pal.rk === 'slate' && hh(sd, 4) < LOOK.roof.redTileOdds) {
  pal.rk = 'rtile';
  pal.roof = hex(TILES[Math.floor(hh(sd, 5) * TILES.length)]);
 } else if (pal.rk === 'rtile') pal.roof = hex(TILES[Math.floor(hh(sd, 5) * TILES.length)]);
 const dTone = toneOf(sd);
 const hueT = (hh(sd, 60) - 0.5) * 2 * LOOK.detail.tone.hue;
 pal.wall = pal.wall.map((x, ci) => x * dTone.wall * (ci === 0 ? 1 + hueT : ci === 2 ? 1 - hueT : 1));
 pal.roof = pal.roof.map(x => x * dTone.roof);
 pal.door = hh(sd, 6) < LOOK.doorOdds ? DOORS[Math.floor(hh(sd, 7) * DOORS.length)] : null;
 if (S.facade && S.facade.kind === 'timber') pal.timber = pal.frame;
 const sn = Math.max(0, Math.min(1, snow));
 /* facade kit per house (hash stream): pane grid, shutter style and a wider shutter palette, an odd repainted shutter colour, window-box rate (style feat.flowerbox), snow for their caps */
 pal.panes = LOOK.panes[Math.floor(hh(sd, 70) * LOOK.panes.length)];
 pal.shStyle = Math.floor(hh(sd, 73) * 2.6);
 if (hh(sd, 74) < 0.4) pal.shutter = hex(SHUTTERS[Math.floor(hh(sd, 75) * SHUTTERS.length)]);
 pal.shutterOdd = hex(SHUTTERS[Math.floor(hh(sd, 76) * SHUTTERS.length)]).map(x => x * 0.85 + 0.08);
 pal.wbox = hh(sd, 71) < ((S.feat || {}).flowerbox || 0) * 1.3 ? 0.45 : 0.04;
 pal.sn = sn;
 pal.lit = !!spec.lit;
 pal.SNOW = SNOW;
 /* modern styles (era 'modern'): per-building wall tone, glass tint and frame colour from styles/modernLook.json (own hash stream); old styles never enter this */
 const modern = S.era === 'modern' && !!ML.styles[S.id];
 if (modern) {
  const look = ML.styles[S.id];
  const P = look.palettes[Math.floor(hh(sd, 950) * look.palettes.length)];
  const tone = look.tone[0] + (look.tone[1] - look.tone[0]) * hh(sd, 951);
  pal.wall = hex(P.spandrel || P.wall).map(x => x * tone);
  pal.trim = pal.wall.map(x => x * 1.15);
  pal.frame = hex(P.frame);
  /* per-building metalwork (modernLook.json variety): mullion colour, spandrel colour, mullion depth scale, horizontal banding */
  const VR = ML.variety;
  const pickC = (list, s) => { let r = hh(sd, s) * list.reduce((a, q) => a + q[1], 0); for (const q of list) { r -= q[1]; if (r <= 0) return hex(q[0]); } return hex(list[0][0]); };
  const frame = hh(sd, 970) < VR.frameChance ? pickC(VR.frames, 971) : pal.frame;
  pal.frame = frame;
  const spandrel = hh(sd, 972) < VR.spandrelChance ? pickC(VR.spandrels, 973).map(x => x * (0.9 + 0.2 * hh(sd, 974))) : hex(P.spandrel || P.glass);
  const mullK = VR.mullDepth[0] + (VR.mullDepth[1] - VR.mullDepth[0]) * hh(sd, 975);
  const band = hh(sd, 976) < VR.bandChance ? 1 : 0;
  pal.mod = { mullK, band, bandSp: VR.bandSpandrel, look, sd, tone, reveal: ML.facade.reveal[0] + (ML.facade.reveal[1] - ML.facade.reveal[0]) * hh(sd, 960), glass: hex(P.glass), frame: pal.frame, spandrel, wall: pal.wall };
 }
 const fl = spec.floors || [];
 const ys = [];
 let yy = spec.plinth || 0;
 for (const f of fl) {
  ys.push(yy);
  yy += f.h;
 }
 ys.push(yy);
 if (ys.length > 2) B.vOff.cpanel = -ys[1];
 const ring = k => {
  const f = fl[k];
  return f && f.footprint && f.footprint.length === spec.footprint.length ? f.footprint : spec.footprint;
 };
 const fp = spec.footprint;
 const n = fp.length;
 const edge = (r, i) => {
  const a = r[i];
  const b = r[(i + 1) % r.length];
  const len = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
  const dx = (b[0] - a[0]) / len;
  const dz = (b[1] - a[1]) / len;
  return { a, b, len, dx, dz, nx: dz, nz: -dx };
 };
 const tint = (c, t) => c.map(x => x * t);
 /* foundation */
 for (let i = 0; i < n; i++) {
  const e = edge(fp, i);
  const nn = [e.nx, 0, e.nz];
  const o = (spec.walls || [])[i] && spec.walls[i].party ? 0 : 0.04;
  /* mitred corners: both foundation quads meet at the offset corner point (a plain per-edge offset leaves a daylight gap at convex corners) */
  const pe = edge(fp, (i + n - 1) % n);
  const ne = edge(fp, (i + 1) % n);
  const mA = 1 / Math.max(0.3, 1 + pe.nx * e.nx + pe.nz * e.nz);
  const mB = 1 / Math.max(0.3, 1 + ne.nx * e.nx + ne.nz * e.nz);
  const A = [e.a[0] + (pe.nx + e.nx) * o * mA, 0, e.a[1] + (pe.nz + e.nz) * o * mA];
  const Bp = [e.b[0] + (ne.nx + e.nx) * o * mB, 0, e.b[1] + (ne.nz + e.nz) * o * mB];
  const up = h => [[A[0], h, A[2]], [Bp[0], h, Bp[2]]];
  const lo = up(-0.6 - 0.5 * Math.max(0, spec.plinth - 0.5));
  const hi = up(spec.plinth);
  B.quad('stone', lo[0], lo[1], hi[1], hi[0], nn, tint(pal.base, (0.9 + 0.2 * rng()) * LOOK.wallBase.plinthLift));
 }
 /* walls, soffits, bands: wall faces are cut into ~1.2 m cells so the vertex colours can carry plinth soot, eave and sill streaks and blotches */
 const wins = [];
 for (const m of spec.modules || []) if (m.type === 'window' && m.wall >= 0) (wins[m.wall] ||= []).push(m);
 const topY = ys[ys.length - 1];
 /* ground height along wall i: walls[i].gy (set by building.mass) but never above the plinth */
 const groundOf = i => {
  const w = (spec.walls || [])[i];
  return w && w.gy >= 0 ? Math.min(w.gy, spec.plinth) : spec.plinth;
 };
 const dampH = (i, u) => WB.damp.h[0] + (WB.damp.h[1] - WB.damp.h[0]) * vn(sd + 47 + i, u * 1.1, 0.3);
 /* road dirt only where a road is close: the street (frontage) wall gets it in full, back and side walls the share WB.back */
 const roadK = i => ((spec.walls || [])[i]?.street ? 1 : WB.back);
 const wallCol = (p, e, i) => {
  const u = (p[0] - e.a[0]) * e.dx + (p[2] - e.a[1]) * e.dz;
  const y = p[1];
  let v = 0.95 + 0.1 * hh(sd, i, 9);
  v *= 1 + 0.16 * (vn(sd + i, u * 0.45, y * 0.35) - 0.5);
  v *= 1 - 0.14 * Math.pow(vn(sd + 31 + i, u * 2.2, y * 0.12), 2);
  v *= 0.74 + 0.26 * sstep(spec.plinth - 0.1, spec.plinth + 1.0, y);
  /* damp rising from the plinth with a ragged top edge, paint fade patches, fine mottling (vertex colours, so ~1 m at best) */
  const dr = spec.plinth + 0.25 + 0.9 * vn(sd + 41 + i, u * 1.3, 0.5);
  v *= 1 - 0.2 * (1 - sstep(dr - 0.35, dr, y)) * sstep(spec.plinth - 0.05, spec.plinth + 0.1, y);
  /* splash band on the lowest 30-50 cm of the wall above the ground (snow melt and spray), ragged top, only with snow lying; not on modern walls */
  let spl = 0;
  if (sn > WB.minSn && !pal.mod) {
   const dh = dampH(i, u);
   const dm = 1 - sstep(dh - WB.damp.feather, dh + WB.damp.feather, y - groundOf(i));
   v *= 1 - WB.damp.k * sn * dm;
   /* dirty splash: the lowest band is browner and blotchy (road spray), densest at the ground */
   spl = WB.damp.dirt * roadK(i) * sn * (1 - sstep(0, WB.damp.dirtH, y - groundOf(i))) * (0.55 + 0.9 * vn(sd + 81 + i, u * 3.1, y * 5));
  }
  v *= 1 + 0.12 * (vn(sd + 43 + i, u * 1.7, y * 1.7) - 0.5) + 0.08 * (hh(sd + 44, Math.round(u * 1.5), Math.round(y * 1.5) + i * 97) - 0.5);
  v *= 1 - 0.1 * sstep(topY - 1.2, topY, y);
  v *= streakOf(sd, i, u, y, topY);
  for (const m of wins[i] || []) {
   const dx = Math.abs(u - m.u) / (m.w / 2 + 0.15);
   if (dx < 1 && y < m.y && y > m.y - 1.6) v *= 1 - 0.14 * (1 - dx) * (1 - (m.y - y) / 1.6);
  }
  const t = 0.97 + 0.06 * hh(sd, i, 10);
  const dc = WB.damp.dirtCol;
  const sk = Math.min(1, spl);
  return [pal.wall[0] * v * t * (1 - sk + dc[0] * sk), pal.wall[1] * v * (1 - sk + dc[1] * sk), pal.wall[2] * v * (2 - t) * (1 - sk + dc[2] * sk)];
 };
 /* window size per house and per floor: width factor per house, height factor per floor, ground floor a little wider; the wall gets a hole of that size (recessed window) */
 const wallColP = (e, i) => p => wallCol(p, e, i);
 const winOf = m => {
  let k = 0;
  for (let q = 0; q < fl.length; q++) if (ys[q] <= m.y + 1e-3) k = q;
  /* odd ones (own hash, never shop windows so facadeProps' shop glow still matches): a small narrow or squat window, or an upper one bricked up (no hole) */
  const q = m.shop || (m.var !== 'sash' && m.var !== 'pair') ? 1 : wh(sd, m, 20);
  const wf = (0.88 + 0.24 * hh(sd, 30)) * (k === 0 ? 1.1 : 1) * (q < 0.035 ? 0.6 : 1);
  const hf = (0.9 + 0.2 * hh(sd, 31, k)) * (k === 0 ? 1.05 : 1) * (q >= 0.035 && q < 0.06 ? 0.62 : 1);
  if (modern) return { k, vm: m, rc: pal.mod.reveal, blind: false };
  const rc = pal.gothic ? 0.3 : m.var === 'hatch' ? 0.08 : 0.15 + 0.08 * hh(sd, 32, k);
  return { k, vm: { ...m, w: m.w * wf, h: m.h * hf }, rc, blind: k > 0 && q > 0.975 };
 };
 const holes = [];
 for (const m of spec.modules || []) {
  if (m.type !== 'window' || !(m.wall >= 0 && m.wall < n) || (MODERN.has(m.var) && !modern)) continue;
  const o = winOf(m);
  if (o.blind) continue;
  const arch = m.var === 'arched' && o.vm.h > o.vm.w * 1.3;
  (holes[m.wall] ||= []).push({ ...o, arch, u0: m.u - o.vm.w / 2, u1: m.u + o.vm.w / 2, y0: m.y, y1: m.y + o.vm.h });
 }
 if (modern) {
  for (const m of spec.modules || []) {
   if (m.type !== 'shopfront' || !(m.wall >= 0 && m.wall < n)) continue;
   (holes[m.wall] ||= []).push({ k: 0, vm: m, rc: MM['shopfront/glass'].recess, blind: false, arch: false, u0: m.u - m.w / 2, u1: m.u + m.w / 2, y0: m.y + m.bulk, y1: m.y + m.bulk + m.gh });
  }
 }
 /* a cell minus axis-aligned rects -> remaining axis-aligned pieces */
 const clip = (c, rects) => {
  let ps = [c];
  for (const r of rects) {
   const nx = [];
   for (const q of ps) {
    if (r.u1 <= q[0] || r.u0 >= q[1] || r.y1 <= q[2] || r.y0 >= q[3]) {
     nx.push(q);
     continue;
    }
    const m0 = Math.max(q[2], r.y0);
    const m1 = Math.min(q[3], r.y1);
    if (r.y0 > q[2]) nx.push([q[0], q[1], q[2], r.y0]);
    if (r.y1 < q[3]) nx.push([q[0], q[1], r.y1, q[3]]);
    if (r.u0 > q[0]) nx.push([q[0], r.u0, m0, m1]);
    if (r.u1 < q[1]) nx.push([r.u1, q[1], m0, m1]);
   }
   ps = nx;
  }
  return ps;
 };
 /* church stone (buildingLook.json church.wall): broad tone patches, sooty streaks under the ledges, lichen blotches and a damp foot, in wall space so the repeat of the scan is broken up */
 const CW = LOOK.church.wall;
 const churchWear = (p, e, i) => {
  const u = (p[0] - e.a[0]) * e.dx + (p[2] - e.a[1]) * e.dz;
  const y = p[1];
  let v = 1 + CW.patch[2] * (vn(sd + 201 + i, u * CW.patch[0], y * CW.patch[1]) - 0.5) * 2;
  v *= 1 + 0.5 * CW.patch[2] * (vn(sd + 211 + i, u * 1.6, y * 1.1) - 0.5);
  v *= 1 - CW.soot[1] * Math.pow(vn(sd + 221 + i, u * CW.soot[0], y * 0.09), 3) * sstep(0, CW.soot[2], y - spec.plinth);
  const dh = spec.plinth + CW.damp[0] + CW.damp[1] * (vn(sd + 231 + i, u * 1.4, 0.7) - 0.5);
  return v * (1 - CW.damp[2] * (1 - sstep(dh - 0.9, dh, y)));
 };
 const churchLichen = (p, e, i) => {
  const u = (p[0] - e.a[0]) * e.dx + (p[2] - e.a[1]) * e.dz;
  const y = p[1];
  const g = sstep(CW.lichen[1], CW.lichen[1] + 0.2, vn(sd + 241 + i, u * 1.3, y * 0.8)) * CW.lichen[2] * 5 * (1 - sstep(2, 9, y));
  const dh = spec.plinth + CW.damp[0] + CW.damp[1] * (vn(sd + 231 + i, u * 1.4, 0.7) - 0.5);
  const dm = 1 - sstep(dh - 0.9, dh, y);
  const t = CW.lichen[3];
  const dt = CW.damp[3];
  return [1 + (t[0] - 1) * g + (dt[0] - 1) * dm, 1 + (t[1] - 1) * g + (dt[1] - 1) * dm, 1 + (t[2] - 1) * g + (dt[2] - 1) * dm];
 };
 const wallGrid = (e, i, y0, y1, k) => {
  B.gyCur = groundOf(i);
  const hs = (holes[i] || []).filter(h => h.k === k);
  /* modern: coarse cells (one per floor, ~2.6 m wide; a curtain wall is hidden behind its glass, one cell) - the facade detail is in the window modules, not in vertex colours */
  const cw = modern ? (S.facade?.kind === 'curtain' ? 1e3 : 2.6) : pal.gothic ? 0.6 : 1.2;
  const nu = Math.max(1, Math.min(pal.gothic ? 44 : 24, Math.ceil(e.len / cw)));
  const nv0 = modern ? 1 : Math.max(1, Math.min(pal.gothic ? 34 : 99, Math.ceil((y1 - y0) / (pal.gothic ? 0.3 : 1.1))));
  /* old walls with snow: the lowest cell row is cut at the damp band, so the vertex colours can carry a crisp splash line (church cells are 0.3 m already) */
  const sp = !modern && !pal.gothic && k === 0 && sn > WB.minSn && y1 - y0 > 1.5 * WB.damp.h[1] ? WB.damp.h[1] : 0;
  const nv = nv0 + (sp ? 1 : 0);
  const rowY = b => (sp ? (b === 0 ? y0 : y0 + sp + (y1 - y0 - sp) * ((b - 1) / nv0)) : y0 + (y1 - y0) * (b / nv));
  const W = (u, y, z = 0) => [e.a[0] + e.dx * u + e.nx * z, y, e.a[1] + e.dz * u + e.nz * z];
  const nn = [e.nx, 0, e.nz];
  for (let a = 0; a < nu; a++) {
   for (let b = 0; b < nv; b++) {
    /* church: a stone block per cell (0.6 x 0.3 m) with its own brightness; the lower edge a little darker reads as the mortar shadow */
    const h1 = hh(sd + 5, i * 131 + a, b + k * 53);
    const h2 = hh(sd + 6, i * 131 + a, b + k * 53);
    const cf = pal.gothic ? (LOOK.church.wall.block[0] + (LOOK.church.wall.block[1] - LOOK.church.wall.block[0]) * h1) * (0.95 + 0.1 * hh(sd + 7, b, k)) : 1;
    const col = (p, vi) => {
     const c = wallCol(p, e, i);
     if (!pal.gothic) return c;
     const sh = cf * (vi < 2 ? CW.cellEdge[0] : CW.cellEdge[1]) * churchWear(p, e, i);
     const lc = churchLichen(p, e, i);
     return [c[0] * sh * lc[0] * (1 + 0.05 * (h2 - 0.5)), c[1] * sh * lc[1], c[2] * sh * lc[2] * (1 - 0.05 * (h2 - 0.5))];
    };
    const cell = [e.len * (a / nu), e.len * ((a + 1) / nu), rowY(b), b + 1 === nv ? y1 : rowY(b + 1)];
    for (const q of hs.length ? clip(cell, hs) : [cell]) {
     if (q[1] - q[0] < 0.004 || q[3] - q[2] < 0.004) continue;
     B.quad(pal.wk, W(q[0], q[2]), W(q[1], q[2]), W(q[1], q[3]), W(q[0], q[3]), nn, col);
    }
   }
  }
  const wc = p => wallCol(p, e, i).map(x => x * 0.82);
  for (const h of hs) {
   const w = h.u1 - h.u0;
   const um = (h.u0 + h.u1) / 2;
   let out = [[h.u0, h.y0], [h.u0, h.y1], [h.u1, h.y1], [h.u1, h.y0]];
   if (h.arch) {
    const rise = archRise(w, pal.gothic);
    const A = archPts(w, h.y1 - rise, pal.gothic).map(q => [um + q[0], q[1]]);
    out = [[h.u0, h.y0], ...A, [h.u1, h.y0]];
    const mid = A.length >> 1;
    B.poly(pal.wk, [...A.slice(0, mid + 1).map(q => W(q[0], q[1])), W(h.u0, h.y1)], nn, wallColP(e, i), { concave: true });
    B.poly(pal.wk, [...A.slice(mid).map(q => W(q[0], q[1])), W(h.u1, h.y1)], nn, wallColP(e, i), { concave: true });
   }
   const cy = (h.y0 + h.y1) / 2;
   for (let j = 0; j + 1 < out.length; j++) {
    const p0 = out[j];
    const p1 = out[j + 1];
    let tu = -(p1[1] - p0[1]);
    let ty = p1[0] - p0[0];
    if (tu * (um - p0[0]) + ty * (cy - p0[1]) < 0) {
     tu = -tu;
     ty = -ty;
    }
    const tl = Math.hypot(tu, ty) || 1;
    B.quad(pal.wk, W(p0[0], p0[1]), W(p1[0], p1[1]), W(p1[0], p1[1], -h.rc), W(p0[0], p0[1], -h.rc), [e.dx * tu / tl, ty / tl, e.dz * tu / tl], wc);
   }
  }
 };
 for (let k = 0; k < fl.length; k++) {
  const r = ring(k);
  for (let i = 0; i < n; i++) {
   const e = edge(r, i);
   const nn = [e.nx, 0, e.nz];
   const y0 = ys[k];
   const y1 = ys[k + 1];
   wallGrid(e, i, y0, y1, k);
   B.gyCur = spec.plinth;
   /* modern punched facades: a floor slab edge line at every floor */
   if (modern && k > 0 && pal.mod.look.slab && !(spec.walls || [])[i]?.party && e.len > 1.4) {
    const sl = pal.mod.look.slab;
    const sf = frameOf([e.a[0], 0, e.a[1]], e.dx, e.dz, e.nx, e.nz);
    B.box('concrete', sf, e.len / 2, y0, sl.d / 2, e.len, sl.h, sl.d, pal.wall.map(x => x * sl.tint), 'bd');
    snowCap(B, sf, pal, 'ledge', e.len / 2, y0 + sl.h / 2, 0, sl.d, e.len);
   }
   /* modern ground floor: a dark plinth course (look.base) and a band of road dirt above it along every open wall, both broken where a shop front, a door or a lobby curtain stands */
   if (modern && k === 0 && !(spec.walls || [])[i]?.party && e.len > 1.4) {
    const bs = pal.mod.look.base;
    const DT = ML.facade.weather.dirt;
    const bf = frameOf([e.a[0], 0, e.a[1]], e.dx, e.dz, e.nx, e.nz);
    const gaps = (spec.modules || []).filter(m => m.wall === i && (m.type === 'shopfront' || m.type === 'door' || m.type === 'curtain')).map(m => [m.u - m.w / 2 - 0.05, m.u + m.w / 2 + 0.05]).sort((a, b) => a[0] - b[0]);
    let u = 0;
    for (const [g0, g1] of [...gaps, [e.len + 1, e.len + 2]]) {
     const u1 = Math.min(e.len, g0);
     if (bs && u1 - u > 0.3) B.box('stone', bf, (u + u1) / 2, y0, bs.d / 2, u1 - u, bs.h, bs.d, pal.wall.map(x => x * bs.tint), 'bd');
     u = Math.max(u, g1);
    }
    /* road dirt: darker at the foot, fading out over DT.h; also broken at the ground floor windows that reach into the band */
    if (DT) {
     const yb = y0 + (bs ? bs.h / 2 : 0);
     const z = ML.facade.weather.z;
     const dg = [...gaps, ...(spec.modules || []).filter(m => m.wall === i && m.type === 'window' && m.y < yb + DT.h + 0.05).map(m => [m.u - m.w / 2 - 0.05, m.u + m.w / 2 + 0.05])].sort((a, b) => a[0] - b[0]);
     u = 0;
     for (const [g0, g1] of [...dg, [e.len + 1, e.len + 2]]) {
      const u1 = Math.min(e.len, g0);
      if (u1 - u > 0.3) B.quad(pal.wk, toW(bf, u, yb, z), toW(bf, u1, yb, z), toW(bf, u1, yb + DT.h, z), toW(bf, u, yb + DT.h, z), [e.nx, 0, e.nz], (p, vi) => pal.wall.map(x => x * (1 - DT.k * (vi < 2 ? 1 : 0))));
      u = Math.max(u, g1);
     }
    }
   }
   if (k > 0 && r !== ring(k - 1)) {
    const p = edge(ring(k - 1), i);
    /* rings compared by value (copySpec clones them); the signed offset along the outward normal says jetty (+) or setback (-) */
    const off = (e.a[0] - p.a[0]) * e.nx + (e.a[1] - p.a[1]) * e.nz;
    const off2 = (e.b[0] - p.b[0]) * e.nx + (e.b[1] - p.b[1]) * e.nz;
    if (Math.abs(off) < 1e-3 && Math.abs(off2) < 1e-3 && Math.hypot(e.a[0] - p.a[0], e.a[1] - p.a[1], e.b[0] - p.b[0], e.b[1] - p.b[1]) < 1e-3) continue;
    if (off + off2 > 0) {
     B.quad(pal.fk, [p.a[0], y0, p.a[1]], [p.b[0], y0, p.b[1]], [e.b[0], y0, e.b[1]], [e.a[0], y0, e.a[1]], [0, -1, 0], pal.timber);
     B.quad(pal.fk, [e.a[0], y0 - 0.22, e.a[1]], [e.b[0], y0 - 0.22, e.b[1]], [e.b[0], y0, e.b[1]], [e.a[0], y0, e.a[1]], nn, pal.timber);
    } else B.quad(pal.fk, [p.a[0], y0, p.a[1]], [p.b[0], y0, p.b[1]], [e.b[0], y0, e.b[1]], [e.a[0], y0, e.a[1]], [0, 1, 0], pal.timber);
   }
  }
 }
 const f0 = ring(0);
 for (let i = 0; i < n; i++) {
  const w = (spec.walls || [])[i];
  if (!w) continue;
  for (const b of w.bands || []) {
   const k = Math.max(0, ys.findIndex(y => y >= b.y - 1e-3) - 1);
   const e = edge(ring(Math.min(k, fl.length - 1)), i);
   const f = frameOf([e.a[0], 0, e.a[1]], e.dx, e.dz, e.nx, e.nz);
   if (b.kind === 'cornice') {
    /* moulding profile, bottom to top: fillet, cove (darker), corona, cap */
    let yb = b.y - b.h;
    const prof = [[0.2, 0.11, 0.96], [0.26, 0.2, 0.84], [0.32, 0.31, 1.02], [0.22, 0.26, 0.98]];
    for (const [fh, d, t] of prof) {
     B.box(pal.wk, f, e.len / 2, yb + (b.h * fh) / 2, d / 2, e.len, b.h * fh, d, tint(pal.trim, t), 'bd');
     yb += b.h * fh;
    }
    continue;
   }
   B.box(pal.wk, f, e.len / 2, b.y, 0.045, e.len, b.h, 0.09, tint(pal.trim, 0.98), 'bd');
   B.box(pal.wk, f, e.len / 2, b.y + b.h / 2 + 0.02, 0.07, e.len, 0.04, 0.14, tint(pal.trim, 0.9), 'bd');
   if (!w.party) snowCap(B, f, pal, 'belt', e.len / 2, b.y + b.h / 2 + 0.04, 0, 0.14, e.len);
  }
 }
 void f0;
 /* church: projecting plinth course (broken at doors) and buttresses between the tall windows */
 if (pal.gothic) {
  const stoneCol = tint(pal.base, 1.05);
  for (let i = 0; i < n; i++) {
   const e = edge(fp, i);
   const f = frameOf([e.a[0], 0, e.a[1]], e.dx, e.dz, e.nx, e.nz);
   const gap = (spec.modules || []).filter(m => m.type === 'door' && m.wall === i).map(m => [m.u - m.w / 2 - 0.5, m.u + m.w / 2 + 0.5]);
   let u = 0;
   for (const [g0, g1] of [...gap.sort((a, b) => a[0] - b[0]), [e.len + 1, e.len + 2]]) {
    const u1 = Math.min(e.len, g0);
    if (u1 - u > 0.1) B.box('stone', f, (u + u1) / 2, spec.plinth - 0.1, 0.07, u1 - u, 0.5, 0.14, stoneCol, 'bd');
    u = Math.max(u, g1);
   }
   const ws = (wins[i] || []).map(m => m.u).sort((a, b) => a - b);
   const w = (spec.walls || [])[i];
   if (e.len < 7 || (w && w.party)) continue;
   const e0 = edge(ring(0), i);
   const f0 = frameOf([e0.a[0], 0, e0.a[1]], e0.dx, e0.dz, e0.nx, e0.nz);
   const gy = w && w.gy >= 0 ? Math.min(w.gy, spec.plinth) - 0.2 : -0.1;
   const top = ys[1] - 0.5;
   for (let j = 0; j + 1 < ws.length; j++) {
    if (ws[j + 1] - ws[j] < 2.2) continue;
    const bu = (ws[j] + ws[j + 1]) / 2;
    const t = tint(pal.wall, 0.9 + 0.1 * hh(sd, 60, j));
    B.box('stone', f0, bu, (gy + top * 0.62) / 2, 0.29, 0.62, top * 0.62 - gy, 0.58, t, 'bd');
    B.box('stone', f0, bu, (top * 0.62 + top * 0.92) / 2, 0.2, 0.52, top * 0.3, 0.4, t, 'bd');
    B.box('stone', f0, bu, top * 0.92 + 0.12, 0.14, 0.4, 0.25, 0.28, tint(t, 1.06), 'bd');
   }
  }
 }
 /* corner quoins on plaster houses: alternating long and short stone blocks, slightly proud, long on one face where short on the neighbour */
 if ((pal.wk === 'plaster' && !(S.facade && S.facade.kind === 'timber') && hh(sd, 50) < 0.6) || pal.gothic) {
  /* church: bigger, proud, lighter quoins (buildingLook.json church.quoin) */
  const CQ = LOOK.church.quoin;
  const qc = pal.gothic ? tint(pal.trim, CQ.tone) : mix(pal.wall, [0.8, 0.78, 0.72], 0.6);
  const rowH = pal.gothic ? CQ.rowH : 0.42;
  const qLong = pal.gothic ? CQ.long : 0.5;
  const qShort = pal.gothic ? CQ.short : 0.26;
  const qZ = pal.gothic ? CQ.proud : 0.035;
  for (let k = 0; k < fl.length; k++) {
   const r = ring(k);
   for (let i = 0; i < n; i++) {
    const w = (spec.walls || [])[i];
    if (w && w.party) continue;
    const e = edge(r, i);
    if (e.len < 3) continue;
    const top = ys[k + 1] - (k === fl.length - 1 ? 0.35 : 0.05);
    for (let y = ys[k] + (k === 0 ? 0.1 : 0), row = 0; y + rowH * 0.5 < top; y += rowH, row++) {
     const y1 = Math.min(top, y + rowH - 0.03);
     for (const end of [0, 1]) {
      const wd = (row + end) % 2 ? qShort : qLong;
      const u0 = end ? e.len - wd : 0;
      const u1 = end ? e.len : wd;
      const c = tint(qc, 0.9 + 0.2 * hh(sd, 61 + end, row + k * 40 + i * 997));
      const P = (u, yy, z) => [e.a[0] + e.dx * u + e.nx * z, yy, e.a[1] + e.dz * u + e.nz * z];
      B.quad('stone', P(u0, y, qZ), P(u1, y, qZ), P(u1, y1, qZ), P(u0, y1, qZ), [e.nx, 0, e.nz], c);
      B.quad('stone', P(u0, y1, 0), P(u1, y1, 0), P(u1, y1, qZ), P(u0, y1, qZ), [0, 1, 0], c);
      /* closed block: inner side face and underside, so the proud quoins show no gaps */
      const ui = end ? u0 : u1;
      const sn2 = end ? -1 : 1;
      B.quad('stone', P(ui, y, 0), P(ui, y, qZ), P(ui, y1, qZ), P(ui, y1, 0), [e.dx * sn2, 0, e.dz * sn2], c);
      B.quad('stone', P(u0, y, 0), P(u0, y, qZ), P(u1, y, qZ), P(u1, y, 0), [0, -1, 0], c);
     }
    }
   }
  }
 }
 /* church tower (buildingLook.json church.tower): stepped corner buttresses, string courses, louvred belfry openings and a clock face; a church-style building whose footprint is narrow */
 if (pal.gothic && n === 4) {
  const TW = LOOK.church.tower;
  const xs = fp.map(q => q[0]);
  const zs = fp.map(q => q[1]);
  const side = Math.min(Math.max(...xs) - Math.min(...xs), Math.max(...zs) - Math.min(...zs));
  if (side <= TW.maxSide) {
   const y0 = spec.plinth;
   const H = ys[ys.length - 1] - y0;
   const at = q => y0 + H * q;
   const stoneT = tint(pal.base, 1.05);
   const bt = tint(pal.wall, TW.buttress.tone);
   /* clock on the street wall unless a door sits on it, else the first free wall without a door */
   const doorWalls = new Set((spec.modules || []).filter(m => m.type === 'door').map(m => m.wall));
   const freeW = (spec.walls || []).map((w, i) => (!w.party && !doorWalls.has(i) ? i : -1)).filter(i => i >= 0);
   const clockWall = freeW.find(i => spec.walls[i].street) ?? freeW[0] ?? -1;
   for (let i = 0; i < n; i++) {
    const w = (spec.walls || [])[i];
    const e = edge(ring(0), i);
    const f = frameOf([e.a[0], 0, e.a[1]], e.dx, e.dz, e.nx, e.nz);
    const gy = w && w.gy >= 0 ? Math.min(w.gy, spec.plinth) - 0.2 : -0.1;
    /* stepped corner buttresses: both ends of the wall, each step narrower and shorter */
    const BW = TW.buttress.w;
    let yb = gy;
    TW.buttress.steps.forEach(([top, proj], j) => {
     const yt = at(top);
     for (const u of [BW / 2, e.len - BW / 2]) {
      B.box('stone', f, u, (yb + yt) / 2, proj / 2, BW - 0.06 * j, yt - yb, proj, tint(bt, 1 + 0.05 * hh(sd, 70 + j, i)), 'bd');
      B.box('stone', f, u, yt + 0.05, proj / 2 + 0.03, BW - 0.06 * j + 0.08, 0.1, proj + 0.06, tint(bt, 1.08), 'b');
      snowCap(B, f, pal, 'belt', u, yt + 0.1, 0, proj + 0.06, BW);
     }
     yb = yt;
    });
    /* string courses */
    for (const [q, th, pr] of TW.courses) {
     B.box('stone', f, e.len / 2, at(q), pr / 2, e.len, th, pr, tint(pal.trim, 0.96), 'bd');
     if (!(w && w.party)) snowCap(B, f, pal, 'belt', e.len / 2, at(q) + th / 2 + 0.02, 0, pr, e.len);
    }
    if (w && w.party) continue;
    /* louvred belfry opening: stone surround, dark recess, slanted louvre boards */
    const BF = TW.belfry;
    const by0 = at(BF.y0);
    const by1 = at(BF.y1);
    const um = e.len / 2;
    const sw = BF.surround;
    B.box('stone', f, um, (by0 + by1) / 2, 0.06, BF.w + sw * 2, by1 - by0 + sw, 0.12, tint(pal.trim, 1.0), 'bd');
    B.box('stone', f, um, (by0 + by1) / 2 - sw / 2, 0.13, BF.w, by1 - by0, 0.02, BF.dark, 'bd');
    const nb = BF.slats;
    const bh = (by1 - by0) / nb;
    for (let j = 0; j < nb; j++) B.box('htimber', f, um, by0 + bh * (j + 0.5) - sw / 2, 0.15, BF.w - 0.04, bh * 0.55, 0.05, tint(BF.slat, 0.9 + 0.2 * hh(sd, 80 + j, i)), 'bd');
    B.box('stone', f, um, by0 - sw / 2 - 0.02, 0.1, BF.w + sw * 2 + 0.1, 0.07, 0.2, tint(pal.trim, 1.05), 'bd');
    snowCap(B, f, pal, 'belt', um, by0 - sw / 2 + 0.02, 0, 0.2, BF.w + sw * 2 + 0.1);
    /* clock face on the street wall: dark rim, pale dial, two hands */
    if (i === clockWall) {
     const CK = TW.clock;
     const cy = at(CK.y);
     const P = (a, r, z) => toW(f, um + Math.cos(a) * r, cy + Math.sin(a) * r, z);
     const nrm = [e.nx, 0, e.nz];
     const seg = 20;
     const ring2 = r => Array.from({ length: seg }, (_, j) => P((j / seg) * Math.PI * 2, r, 0.05));
     B.poly('stone', ring2(CK.r + CK.ring), nrm, CK.rim, { concave: true });
     const dial = Array.from({ length: seg }, (_, j) => P((j / seg) * Math.PI * 2, CK.r, 0.065));
     B.poly('stone', dial, nrm, CK.face, { concave: true });
     const hand = (a, len, wd) => B.poly('stone', [P(a, 0, 0.075), toW(f, um + Math.cos(a) * len - Math.sin(a) * wd, cy + Math.sin(a) * len + Math.cos(a) * wd, 0.075), toW(f, um + Math.cos(a) * len + Math.sin(a) * wd, cy + Math.sin(a) * len - Math.cos(a) * wd, 0.075)], nrm, CK.hands);
     hand(Math.PI * (0.35 + 0.6 * hh(sd, 90)), CK.r * 0.55, 0.045);
     hand(Math.PI * (1.1 + 1.2 * hh(sd, 91)), CK.r * 0.85, 0.03);
    }
   }
   void stoneT;
  }
 }
 /* roof */
 const roof = spec.roof;
 const slabs = [];
 const flatModern = !!pal.mod && !!roof && roof.type === 'flat' && sn > 0.04;
 const chims = (spec.modules || []).filter(m => m.type === 'chimney' && m.pos).map(m => m.pos);
 if (roof) {
  const y0 = roof.y0 || 0;
  const W = q => [q[0], y0 + q[1], q[2]];
  const edgeUse = new Map();
  /* old roofs sag a few cm: smooth function of world x, z, so neighbouring faces stay watertight */
  const old = 0.25 + 0.75 * hh(sd, 40);
  const sag = q => 0.09 * old * (vn(sd + 81, q[0] * 0.25, q[2] * 0.25) - 0.5);
  /* quad (or triangle as a degenerate quad) rotated so p0-p1 is the lowest (eave) edge, p3 above p0; null for other shapes */
  const gridOf = p => {
   if (p.length !== 3 && p.length !== 4) return null;
   let bi = 0;
   let by = Infinity;
   for (let i = 0; i < p.length; i++) {
    const sy = p[i][1] + p[(i + 1) % p.length][1];
    if (sy < by - 1e-6) {
     by = sy;
     bi = i;
    }
   }
   const q = p.map((_, i) => p[(bi + i) % p.length]);
   return p.length === 3 ? [q[0], q[1], q[2], q[2]] : q;
  };
  for (const f of roof.faces) {
   const p = f.poly3d.map(W);
   for (let i = 0; i < p.length; i++) {
    const kk = ek(p[i], p[(i + 1) % p.length]);
    edgeUse.set(kk, (edgeUse.get(kk) || 0) + 1);
   }
  }
  for (const f of roof.faces) {
   const p = f.poly3d.map(W);
   const nn = f.normal;
   if (f.kind === 'slope' || f.kind === 'flat') {
    const rk = f.kind === 'flat' ? 'bitumen' : pal.rk;
    const rc = tint(pal.roof, 0.92 + 0.16 * rng());
    const gq = f.kind === 'slope' ? gridOf(p) : null;
    if (gq) {
     /* tile courses every ~0.33 m: each course is a strip whose lower edge stands 3 cm proud and darker (shadow line), plus per-course brightness and a slight sag of old roofs */
     const nu = Math.max(1, Math.min(8, Math.ceil(Math.hypot(...sub(gq[1], gq[0])) / 2)));
     const nv = Math.max(1, Math.min(40, Math.ceil(Math.hypot(...sub(gq[3], gq[0])) / 0.33)));
     const G = (a, b, l) => {
      const s0 = a / nu;
      const t0 = b / nv;
      const q = [0, 1, 2].map(d => (gq[0][d] * (1 - s0) + gq[1][d] * s0) * (1 - t0) + (gq[3][d] * (1 - s0) + gq[2][d] * s0) * t0);
      const sg = sag(q);
      return [q[0] + nn[0] * l, q[1] + nn[1] * l + sg, q[2] + nn[2] * l];
     };
     const col = q => tint(rc, 0.82 + 0.3 * vn(sd + 77, q[0] * 0.9, q[2] * 0.9 + q[1] * 0.5) - 0.1 * Math.pow(vn(sd + 78, q[0] * 2.3, q[2] * 2.3), 2));
     for (let a = 0; a < nu; a++) {
      for (let b = 0; b < nv; b++) {
       const rf = 0.93 + 0.14 * hh(sd + 90, b, a + Math.round(gq[0][0] * 3));
       B.quad(rk, G(a, b, 0.03), G(a + 1, b, 0.03), G(a + 1, b + 1, 0), G(a, b + 1, 0), nn, (q, vi) => tint(col(q), rf * (vi < 2 ? 0.8 : 1.03)));
      }
     }
    } else B.poly(rk, p, nn, f.kind === 'flat' ? [0.18, 0.18, 0.19] : rc, { concave: true });
    const down = [-nn[0], -nn[1], -nn[2]];
    B.poly(pal.fk, p.map(q => [q[0] + down[0] * 0.1, q[1] + down[1] * 0.1, q[2] + down[2] * 0.1]), down, tint(pal.timber, 0.8), { concave: true });
    slabs.push({ f, p });
   } else if (f.kind === 'gable' || f.kind === 'parapetOuter' || f.kind === 'parapetInner') B.poly(pal.wk, p, nn, pal.wall.map(x => x * 0.97), { concave: true });
   else if (f.kind === 'coping') {
    B.poly('concrete', p, nn, [0.6, 0.6, 0.58]);
    slabs.push({ f, p });
   } else if (f.kind === 'glazing') B.poly('wglass', p, nn, [0.1, 0.13, 0.16]);
  }
  /* snow on the roof */
  if (sn > 0.04) {
   let cx = 0;
   let cz = 0;
   for (const q of fp) {
    cx += q[0] / fp.length;
    cz += q[1] / fp.length;
   }
   const cell = Math.min(0.75, ...ROOF_LOD.at.map(c => (Math.hypot(cx - c[0], cz - c[1]) < c[2] ? c[3] : 0.75)));
   const fine = cell < 0.75;
   const dirty = mix(pal.roof.map(x => x ** 2.2 * 1.3), [0.4, 0.39, 0.38], 0.5);
   let sunK = 1;
   const snowCol = h => mix(dirty, SNOW, sstep(0.004, 0.07, h)).map(x => x * sunK);
   for (const { f, p } of slabs) {
    const ny = f.normal[1];
    if (ny < 0.3) continue;
    /* modern flat roofs: the deck snow is flatSnow's (slab, melt holes, drifts, caps) */
    if (flatModern && f.kind === 'flat') continue;
    const pitch = Math.acos(Math.min(1, ny));
    /* steep roofs (buildingLook.json roofSnow): the depth thins with the pitch (0.45..1.05 rad) but never below a floor fraction up to ~60 deg (church nave); spires above that keep only a light dusting */
    const RSN = LOOK.roofSnow;
    const keepK = Math.max(1 - sstep(0.45, 1.05, pitch), RSN.keep * sstep(RSN.from, RSN.to, pitch)) * (1 - sstep(RSN.spireFrom, RSN.spireTo, pitch) * (1 - RSN.spireKeep));
    const dep = (f.kind === 'coping' ? 0.05 : (0.07 + 0.24 * sn) * 1.25) * keepK;
    /* steep pitches (>~50 deg) only hold a thin dusting: no pillow islands, bullnose and mid-slab thickening fade with the pitch */
    const steepK = 1 - sstep(0.45, 1.05, pitch);
    let lo = Infinity;
    let hi = -Infinity;
    for (const q of p) {
     lo = Math.min(lo, q[1]);
     hi = Math.max(hi, q[1]);
    }
    const sid = sd + Math.round(p[0][0] * 7 + p[0][2] * 13);
    const slid = hh(sid, 5) > 0.8;
    const nh = Math.hypot(f.normal[0], f.normal[2]) || 1;
    const tx = -f.normal[2] / nh;
    const tz = f.normal[0] / nh;
    /* melt: per house (some fully covered, a few mostly bare from heat loss) and per slope azimuth (sun-facing 180-250 deg melts most) */
    const hw = hh(sd, 12);
    const houseMelt = hw < 0.12 ? 0.75 : hw > 0.7 ? 0 : 0.15 + 0.3 * hh(sd, 13);
    const az = (Math.atan2(f.normal[0], f.normal[2]) * 180 / Math.PI + 360) % 360;
    const sunMelt = Math.exp(-Math.pow((az - 215) / 55, 2)) * (0.5 + 0.5 * pitch / 0.9);
    sunK = 0.95 + 0.09 * Math.exp(-Math.pow((az - 200) / 70, 2)) * Math.min(1, pitch / 0.5);
    const thin = S.facade && S.facade.kind === 'timber' ? 0.6 : 1;
    const ridgeBare = hh(sid, 9) < 0.8 ? 0.6 : 0.3;
    /* snow height at a roof point (>= 0, tapering smoothly to 0): noise patches, melt stripes along the tile rows (over the rafters), a bare band along the ridge,
       thin around chimneys, slid eave strips and steep pitches. Where it gets thin the colour blends to dirty tile. */
    const sh = q => {
     if (f.kind === 'coping') return dep;
     const u = q[0] * tx + q[2] * tz;
     const t = (q[1] - lo) / (hi - lo || 1);
     /* continuous blanket: noise only varies the depth (0.6-1.3 of dep), it never cuts bare holes, so a snowed roof reads covered to the eaves and verges */
     const nz = vn(sd + 5, q[0] * 0.7, q[2] * 0.7 + q[1] * 0.3);
     let h = (dep) * (0.6 + 0.7 * nz);
     if (pitch > 0.45) h = Math.max(h, 0.03 * (1 - sstep(0.95, 1.2, pitch)) * (0.7 + 0.6 * nz));
     const mz = vn(sd + 9, u * 0.16 + sid * 0.01, t * 0.5 + q[1] * 0.1);
     const meltAmt = Math.min(1, houseMelt * 0.6 + sunMelt * 0.4);
     h *= thin * (1 - sstep(0.62 - 0.45 * meltAmt, 0.9 - 0.45 * meltAmt, mz) * (0.25 + 0.55 * houseMelt));
     const tt = t + 0.07 * (vn(sd + 11, u * 1.3, 0.5) - 0.5);
     h *= 1 - ridgeBare * sstep(0.78, 0.94, tt);
     if (slid) h *= 0.25 + 0.75 * sstep(0, 0.45, t);
     for (const c of chims) h *= 0.1 + 0.9 * sstep(0.8, 2.5, Math.hypot(q[0] - c[0], q[2] - c[1]));
     return h * sstep(0, 0.4 * dep, h);
    };
    const lf = slid ? 0 : hh(sid, 6) < 0.3 ? 0.35 : 1;
    const gq = gridOf(p);
    if (gq && f.kind === 'slope') {
     const nu = Math.max(1, Math.min(fine ? 60 : 18, Math.ceil(Math.hypot(...sub(gq[1], gq[0])) / cell)));
     const nv = Math.max(1, Math.min(fine ? 44 : 14, Math.ceil(Math.hypot(...sub(gq[3], gq[0])) / cell)));
     /* fine roofs: the slab rolls over in a quarter-circle bullnose of radius R (in snow height) at the clip contour, and thickens up to 25% toward the middle */
     const R = 0.6 * dep;
     const T = h => (h < R ? R * Math.sqrt(Math.max(0, (h / R) * (2 - h / R))) : h) * (1 + 0.25 * steepK * sstep(R, 2.5 * R, h));
     const Q = [];
     const H = [];
     for (let a = 0; a <= nu; a++) {
      Q[a] = [];
      H[a] = [];
      for (let b = 0; b <= nv; b++) {
       const s0 = a / nu;
       const t0 = b / nv;
       const q = [0, 1, 2].map(d => (gq[0][d] * (1 - s0) + gq[1][d] * s0) * (1 - t0) + (gq[3][d] * (1 - s0) + gq[2][d] * s0) * t0);
       const h0 = sh(q);
       /* wind ripples: 1-2 cm low undulation, zero at the contour */
       const h = h0 + 0.014 * (vn(sd + 17, q[0] * 1.1 + q[1] * 0.5, q[2] * 1.1) - 0.5) * sstep(0, 0.03, h0);
       H[a][b] = h;
       Q[a][b] = [q[0], q[1] + sag(q) + 0.02 + 0.03 * Math.min(1, h / 0.03) + (fine ? T(h) : h), q[2]];
      }
     }
     /* cells are clipped along the contour h = TH (interpolated), so the snow edge is a smooth curve instead of a staircase of cells */
     const TH = 0.004;
     for (let a = 0; a < nu; a++) {
      for (let b = 0; b < nv; b++) {
       const ci = [[a, b], [a + 1, b], [a + 1, b + 1], [a, b + 1]];
       const hv = ci.map(([i, j]) => H[i][j]);
       if (Math.max(...hv) < TH) continue;
       const pts = [];
       const cols = [];
       for (let i = 0; i < 4; i++) {
        const j = (i + 1) % 4;
        const [ia, ib] = ci[i];
        const [ja, jb] = ci[j];
        if (hv[i] >= TH) {
         pts.push(Q[ia][ib]);
         cols.push(snowCol(hv[i]));
        }
        if ((hv[i] >= TH) !== (hv[j] >= TH)) {
         const t = (TH - hv[i]) / (hv[j] - hv[i]);
         pts.push(Q[ia][ib].map((x, d) => x + (Q[ja][jb][d] - x) * t));
         cols.push(snowCol(TH));
        }
       }
       /* fine roofs shade the bullnose: normal of the cell's own diagonals (flipped up), coarse roofs keep the face normal */
       let cn = f.normal;
       if (fine) {
        cn = crs(sub(Q[a + 1][b + 1], Q[a][b]), sub(Q[a][b + 1], Q[a + 1][b]));
        if (cn[1] < 0) cn = cn.map(x => -x);
        if (Math.hypot(...cn) < 1e-6) cn = f.normal;
       }
       B.poly('rsnow', pts, cn, (q, vi) => cols[vi]);
      }
     }
    } else {
     const top = p.map(q => [q[0], q[1] + Math.max(0.05, sh(q)), q[2]]);
     B.poly('rsnow', top, f.normal, (q, vi) => snowCol(sh(p[vi])), { concave: true });
    }
    let ar = 0;
    for (let i = 0; i < p.length; i++) {
     const a = p[i];
     const b = p[(i + 1) % p.length];
     ar += a[0] * b[2] - b[0] * a[2];
    }
    const wind = ar < 0 ? -1 : 1;
    for (let i = 0; i < p.length; i++) {
     const a = p[i];
     const b = p[(i + 1) % p.length];
     const free = edgeUse.get(ek(a, b)) === 1;
     if (!free) continue;
     const isEave = f.kind === 'slope' && Math.abs(a[1] - lo) < 1e-3 && Math.abs(b[1] - lo) < 1e-3;
     const d = sub(b, a);
     /* outward = right of the edge for a CCW (x, z) face, left for a CW one (ridge / gambrel slopes are built both ways) */
     const hn = [d[2] * wind, 0, -d[0] * wind];
     const hl = Math.hypot(hn[0], hn[2]) || 1;
     const nrm = hn.map(x => x / hl);
     if (isEave && lf > 0) {
      /* cornice lip: bulge over the eave, in-plane run s up the slope; as thick as the snow at the eave, none where it has slid or melted */
      const out = [f.normal[0] / nh, 0, f.normal[2] / nh];
      const tp = Math.sqrt(Math.max(0, 1 - ny * ny)) / ny;
      const hm = (sh(a) + sh(b) + sh([(a[0] + b[0]) / 2, a[1], (a[2] + b[2]) / 2])) / 3;
      const dl = dep * lf * sstep(0.02, 0.5 * dep, hm);
      /* fine roofs: a rounder bullnose (more profile steps, bulge sampled along a half circle) that overhangs the eave by 18 cm instead of 13 */
      const ov = fine ? 0.18 : 0.13;
      const lip = fine ? [[0.35, dl], [0.22, dl * 1.38], [0.12, dl * 1.55], [0.03, dl * 1.58], [-0.05, dl * 1.48], [-0.12, dl * 1.22], [-0.16, dl * 0.88], [-0.18, dl * 0.5]] : [[0.35, dl], [0.12, dl * 1.55], [-0.04, dl * 1.3], [-0.13, dl * 0.5]];
      const P = (q, s, h) => [q[0] - out[0] * s, q[1] + h + s * tp, q[2] - out[2] * s];
      if (dl > 0.015) {
       /* sign that makes the profile normals of the fine lip point up on its first (top) step */
       const sg = Math.sign(crs(sub(P(a, lip[1][0], lip[1][1]), P(a, lip[0][0], lip[0][1])), d)[1]) || 1;
       for (let j = 0; j < lip.length - 1; j++) {
        const [s0, h0] = lip[j];
        const [s1, h1] = lip[j + 1];
        const ln = fine ? crs(sub(P(a, s1, h1), P(a, s0, h0)), d).map(x => x * sg) : [out[0] * 0.4, 1, out[2] * 0.4];
        B.quad('rsnow', P(a, s0, h0), P(b, s0, h0), P(b, s1, h1), P(a, s1, h1), ln, SNOW);
       }
       B.quad('rsnow', [a[0] + out[0] * ov, a[1] + dl * 0.5, a[2] + out[2] * ov], [b[0] + out[0] * ov, b[1] + dl * 0.5, b[2] + out[2] * ov], [b[0] + out[0] * (ov - 0.03), b[1] - 0.04, b[2] + out[2] * (ov - 0.03)], [a[0] + out[0] * (ov - 0.03), a[1] - 0.04, a[2] + out[2] * (ov - 0.03)], out, SNOW);
      }
      /* icicles under the lip (rng draws kept whether or not one is built) */
      if (sn > 0.3) {
       const len = Math.hypot(d[0], d[2]);
       for (let t = 0.2; t < len - 0.2; t += 0.3 + rng() * 0.6) {
        if (rng() < 0.35) continue;
        const u = t / len;
        const L0 = (0.12 + rng() * 0.5) * sn;
        if (dl > 0.05) {
         const IC = LOOK.ice;
         const L = L0 * (1 + IC.corner * Math.max(0, 1 - Math.min(t, len - t) / IC.cornerReach));
         /* tapered spikes (own hash stream, the rng draws above stay untouched): thickness grows with length, wobble and a slight bend per icicle, a milky frozen collar at the lip, sometimes a shorter twin beside it */
         const ph = hh(sd + 301, Math.round(u * 997), Math.round(t * 131));
         const base = [a[0] + d[0] * u + out[0] * 0.1, a[1] + 0.03, a[2] + d[2] * u + out[2] * 0.1];
         const near = Math.max(0, 1 - Math.min(t, len - t) / IC.cornerReach);
         const r0 = (IC.r[0] + IC.r[1] * Math.min(1, L / 0.5)) * (0.8 + 0.4 * ph);
         B.icicle('bice', base, r0, L, IC.sides, IC.base, IC.col, ph, [(ph - 0.5) * IC.bend, (hh(sd + 302, Math.round(u * 997), Math.round(t * 131)) - 0.5) * IC.bend]);
         /* no collar cone: the first ring of the icicle already sits inside the lip underside, so nothing floats or cups */
         if (ph > 1 - IC.twin - 0.4 * near) {
          const tw = d.map(x => x / len);
          const o2 = 0.06 + 0.05 * ph;
          B.icicle('bice', [base[0] + tw[0] * o2, base[1], base[2] + tw[2] * o2], r0 * 0.7, L * (0.4 + 0.3 * ph), IC.sides, IC.base, IC.col, ph + 0.3, [0, 0]);
         }
        }
       }
      }
     } else {
      const ha = sh(a);
      const hb = sh(b);
      if (ha + hb > 0.006) B.quad('rsnow', [a[0], a[1] + 0.02, a[2]], [b[0], b[1] + 0.02, b[2]], [b[0], b[1] + 0.02 + hb, b[2]], [a[0], a[1] + 0.02 + ha, a[2]], nrm, SNOW);
     }
    }
   }
  }
 }
 /* tower crown (modern styles over crown.minH, data in modernLook.json "crown"): cornice band round the top, a mechanical penthouse, red aviation beacons on the roof corners (hash stream, no rng) */
 const CR = ML.crown;
 const crown = pal.mod && topY >= CR.minH && fl.length ? crownOf(spec, ring(fl.length - 1), (spec.roof && spec.roof.y0) || topY, pal, sd, B, edge, frameOf) : null;
 if (flatModern) flatSnow(B, spec, roof, roof.y0 || 0, pal, sn, SNOW, crown);
 /* modern flat roofs: metal parapet cap with drips, rooftop kit (overrun, HVAC, vents, railing) */
 if (pal.mod && roof && roof.type === 'flat') {
  copingCap_(B, roof, roof.y0 || 0, pal);
  roofKit_(B, spec, roof, roof.y0 || 0, pal, crown);
 }
 /* modules */
 const lit = !!spec.lit;
 for (const m of spec.modules || []) {
  if (m.wall === -1 || m.pos) {
   /* some houses have no dormers, some roofs no chimney (hash stream, not the seeded rng) */
   if (m.type === 'dormer' && hh(sd, 20, Math.round(m.pos[0] * 10) + Math.round(m.pos[1] * 10) * 977) < 0.4) continue;
   if (m.type === 'chimney' && hh(sd, 21, Math.round(m.pos[0] * 10) + Math.round(m.pos[1] * 10) * 977) < 0.15) continue;
   if (m.type === 'rooftop' && crown && Math.hypot(m.pos[0] - crown.x, m.pos[1] - crown.z) < crown.r + Math.hypot(m.w, m.d) / 2) continue;
   if (m.type === 'dormer') dormer_(B, m, pal, sn, SNOW);
   else if (m.type === 'chimney') chimney_(B, m, pal, sn, SNOW);
   else if (m.type === 'rooftop') rooftop_(B, m, pal);
   continue;
  }
  if (!(m.wall >= 0 && m.wall < n)) continue;
  let k = 0;
  for (let q = 0; q < fl.length; q++) if (ys[q] <= m.y + 1e-3) k = q;
  const e = edge(ring(k), m.wall);
  const f = frameOf([e.a[0] + e.dx * m.u, 0, e.a[1] + e.dz * m.u], e.dx, e.dz, e.nx, e.nz);
  const wo = (m.type === 'window' || m.type === 'shutter') && !MODERN.has(m.var) ? winOf(m) : null;
  /* ribbon windows sit in a reveal like the punched ones (the wall has a hole, see holes above) */
  const mm = m.type === 'window' && m.var === 'ribbon' && modern ? { ...m, rc: pal.mod.reveal } : m;
  const vm = wo ? wo.vm : m;
  const lv = m.type === 'window' && !MODERN.has(m.var) && lit && rng() < 0.7 ? Math.floor(hh(sd, 61, Math.round(m.u * 10) + Math.round(m.y * 10) * 977 + m.wall * 31) * 3.999) : 0;
  /* bricked-up window: a faint infill panel and the old sill, no hole */
  if (m.type === 'window' && wo && wo.blind) {
   B.box(pal.wk, f, 0, vm.y + vm.h / 2, 0.01, vm.w, vm.h, 0.02, pal.wall.map(x => x * 0.86));
   B.box(pal.fk, f, 0, vm.y - 0.03, 0.08, vm.w + 0.2, 0.07, 0.16, pal.trim);
   snowCap(B, f, pal, 'sill', 0, vm.y + 0.005, 0, 0.16, vm.w + 0.2, m);
  } else if (m.type === 'window' && !MODERN.has(m.var)) {
   if (modern) mwin_(B, vm, f, pal, wo.k, wo.rc);
   else window_(B, vm, f, pal, lv, wo.rc);
  }
  else if (m.type === 'door') door_(B, { ...m, drop: Math.min(2, Math.max(0, m.y - (((spec.walls || [])[m.wall] || {}).gy || 0))) }, f, pal);
  else if (m.type === 'shutter' && !wo.blind) shutter_(B, vm, f, pal);
  else if (m.type === 'post') post_(B, m, f, pal);
  else if (m.type === 'brace') brace_(B, m, f, pal);
  else if (m.type === 'sign') sign_(B, m, f, pal);
  else modern_(B, mm, f, pal, k);
 }
 /* wall foot in snow (buildingLook.json wallBase): a low drift along every non-party wall, its height wandering along the wall (noise + a draw per station) and heavier on the windward
    side; none in front of a door (stations cut exactly at the doorway edge, the drift tapers to zero there), and beside a door a melt gap: lower and grey slush */
 const drifts = [];
 if (sn > WB.minSn) {
  const dc = WB.slush;
  for (let i = 0; i < n; i++) {
   const w = (spec.walls || [])[i];
   if (w && w.party) continue;
   const e = edge(fp, i);
   const y = groundOf(i);
   const stW = !!w?.street;
   const openA = !(spec.walls || [])[(i + n - 1) % n]?.party;
   const openB = !(spec.walls || [])[(i + 1) % n]?.party;
   const wv = WB.lee + (1 - WB.lee) * Math.max(0, Math.cos(Math.atan2(e.nz, e.nx) - WB.wind)) ** 1.5;
   const gaps = (spec.modules || []).filter(m => m.type === 'door' && m.wall === i).map(m => [m.u - m.w / 2 - 0.3, m.u + m.w / 2 + 0.3]);
   const segs = Math.max(1, Math.round(e.len / (modern ? WB.segMod : WB.seg)));
   const us = [0, e.len];
   for (let s = 1; s < segs; s++) us.push((s / segs) * e.len);
   for (const [a, b] of gaps) us.push(Math.max(0, Math.min(e.len, a)), Math.max(0, Math.min(e.len, b)));
   us.sort((p, q) => p - q);
   /* stations: height, width and melt share at u; zero inside a doorway */
   const st = us.filter((u, j) => !j || u - us[j - 1] > 1e-4).map(u => {
    const r = rng();
    const inGap = gaps.some(([a, b]) => u > a + 1e-4 && u < b - 1e-4);
    const edgeD = gaps.length ? Math.min(...gaps.map(([a, b]) => (u <= a ? a - u : u >= b ? u - b : 0))) : 1e9;
    const dGap = gaps.some(([a, b]) => Math.abs(u - a) < 1e-4 || Math.abs(u - b) < 1e-4);
    const melt = 1 - sstep(0, WB.doorGap, edgeD);
    const nz = Math.max(0, Math.min(1, WB.noise * (WB.mix[0] * vn(sd + 53 + i, u * 0.45, 0.7) + WB.mix[1] * vn(sd + 91 + i, u * WB.fine, 2.1) + (1 - WB.mix[0] - WB.mix[1]) * r) + (1 - WB.noise) * r));
    const cn = 1 + WB.corner[1] * ((openA ? 1 - sstep(0, WB.corner[0], u) : 0) + (openB ? 1 - sstep(0, WB.corner[0], e.len - u) : 0));
    const hh0 = inGap || dGap ? 0 : (WB.h[0] + (WB.h[1] - WB.h[0]) * nz) * sn * (0.35 + 0.65 * wv) * (WB.doorMelt + (1 - WB.doorMelt) * sstep(0, WB.doorGap, edgeD)) * (stW ? 1 : WB.open[0]) * cn;
    return { u, h: hh0, wd: (WB.w[0] + (WB.w[1] - WB.w[0]) * vn(sd + 59 + i, u * 0.6, 1.3)) * (0.5 + 0.5 * wv) * (stW ? 1 : WB.open[1]), melt, gap: inGap };
   });
   const P = (u, o, yy) => [e.a[0] + e.dx * u + e.nx * o, yy, e.a[1] + e.dz * u + e.nz * o];
   for (let j = 0; j + 1 < st.length; j++) {
    const p0 = st[j];
    const p1 = st[j + 1];
    if ((p0.gap && p1.gap) || (gaps.some(([a, b]) => (p0.u + p1.u) / 2 > a && (p0.u + p1.u) / 2 < b))) continue;
    if (p0.h + p1.h < 0.004) continue;
    /* soft rounded cross-section: wd-wide cosine bell, rows from just inside the wall (no seam) to the toe; per-vertex normals from the true height field, snow colour with a faint
       low-frequency tint and a hint of grey only toward the street side and beside doors (melt) */
    const nr = modern ? WB.rowsMod : WB.rows;
    const vtx = (pp, s, tt, sk) => {
     const o = s === 0 ? -WB.inset : s * pp.wd;
     const prf = q => (1 - WB.cove) * (0.5 + 0.5 * Math.cos(Math.PI * q)) ** WB.round * (1 - WB.scoop * (1 - sstep(0, WB.scoopW, q))) + WB.cove * (1 - q) ** WB.coveP;
     const pr = prf(s) * (s > 0 && s < 1 ? 1 + WB.ripple * (vn(sd + 97 + i, (p0.u + (p1.u - p0.u) * tt) * WB.rippleF, s * 2.6) - 0.5) : 1);
     const hh = (p0.h + (p1.h - p0.h) * tt) * pr;
     const w = (p0.wd + (p1.wd - p0.wd) * tt) * Math.max(s, 1e-3);
     const dp = s <= 0 || s >= 1 ? 0 : (prf(Math.min(1, s + 0.015)) - prf(Math.max(0, s - 0.015))) / (Math.min(1, s + 0.015) - Math.max(0, s - 0.015));
     const dhdo = ((p0.h + (p1.h - p0.h) * tt) * dp) / Math.max(1e-3, p0.wd + (p1.wd - p0.wd) * tt);
     const dhdu = ((p1.h - p0.h) / Math.max(0.3, p1.u - p0.u)) * pr;
     const n = [-dhdo * e.nx - dhdu * e.dx, 1, -dhdo * e.nz - dhdu * e.dz];
     const nl = Math.hypot(n[0], n[1], n[2]);
     const uu = p0.u + (p1.u - p0.u) * tt;
     const m = (p0.melt + (p1.melt - p0.melt) * tt) * WB.meltGrey + WB.toeGrey * s * s;
     const f = 1 + WB.tint * (vn(sd + 71 + i, uu * 0.35, s * 0.8) * 2 - 1);
     /* grime at the wall side of the wedge: brown splash, patchy along the wall, fading out by `dirt.reach` of the wedge width */
     const gr = WB.dirt.k * roadK(i) * (1 - sstep(0, WB.dirt.reach, s)) * (0.4 + 0.9 * vn(sd + 83 + i, uu * 2.3, 4.1));
     const col = mix(mix(SNOW, WB.dirt.col, Math.min(1, gr)), dc, Math.min(1, m)).map(x => x * f);
     const ys = spec.snowAt ? (spec.snowAt(e.a[0] + e.dx * uu + e.nx * Math.max(0, o), e.a[1] + e.dz * uu + e.nz * Math.max(0, o)) + WB.lift) : y;
     const pw = P(uu, o, ys + hh + (s >= 1 ? WB.toe : 0) - (sk ? WB.skirt : 0));
     /* world-aligned uv like the ground snow (same normal-map grain and direction at the toe, no seam) */
     return { p: pw, n: n.map(x => x / nl), c: col, uv: [pw[0], pw[2]] };
    };
    const buf = B.buf('rsnow');
    const base = buf.P.length / 3;
    for (let q = 0; q <= nr + 1; q++) {
     for (let t = 0; t < 2; t++) {
      const v = vtx(t ? p1 : p0, Math.min(1, q / nr), t, q > nr);
      buf.P.push(...v.p);
      buf.N.push(...v.n);
      buf.C.push(...v.c.map(x => Math.min(0.9, Math.max(0, x))));
      buf.U.push(...v.uv);
     }
    }
    for (let q = 0; q <= nr; q++) {
     const a = base + q * 2;
     const b = a + 1;
     const c = a + 3;
     const d = a + 2;
     buf.I.push(a, b, c, a, c, d); /* counter-clockwise seen from above: the wedge is a front face from outside */
    }
    /* closed solid: a vertical end curtain (profile down to the skirt line) where the run ends abruptly, so no side view looks under the sheet */
    if (!modern) {
     for (const [pe, sg, on] of [[p0, -1, j === 0], [p1, 1, j === st.length - 2]]) {
      if (!on || pe.h < 0.004 || pe.gap) continue;
      const cb = buf.P.length / 3;
      for (let q = 0; q <= nr + 1; q++) {
       const v = vtx(pe, Math.min(1, q / nr), sg < 0 ? 0 : 1, q > nr);
       for (const dn of [0, 1]) {
        buf.P.push(v.p[0], v.p[1] - (dn ? WB.skirt : 0), v.p[2]);
        buf.N.push(sg * e.dx, 0, sg * e.dz);
        buf.C.push(...v.c.map(x => Math.min(0.9, Math.max(0, x))));
        buf.U.push(v.uv[0], v.uv[1]);
       }
      }
      for (let q = 0; q <= nr; q++) {
       const a0 = cb + q * 2;
       const q0 = [a0, a0 + 2, a0 + 3, a0 + 1];
       if (sg < 0) buf.I.push(q0[0], q0[1], q0[2], q0[0], q0[2], q0[3]);
       else buf.I.push(q0[0], q0[2], q0[1], q0[0], q0[3], q0[2]);
      }
     }
    }
    drifts.push({ wall: i, u0: p0.u, u1: p1.u, h0: p0.h, h1: p1.h, vs: base, ve: base + (nr + 2) * 2 });
   }
  }
 }
 let r = 0;
 for (const p of fp) r = Math.max(r, Math.hypot(p[0], p[1]));
 const h = ys[ys.length - 1] + (roof && roof.top ? roof.top : 0);
 return { g: B.geos(), r: Math.hypot(r, h / 2), h, lit, caps: B.caps || [], drifts, spills: B.spills || [] };
}
