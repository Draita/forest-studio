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
import { hh, vn, window_, door_, shutter_, post_, brace_, sign_, dormer_, chimney_, modern_, rooftop_ } from './buildingMods.js';

const PLASTER = ['#e4d8bd', '#d6bd82', '#ece8dd', '#dcb5a6', '#b9c7aa', '#b4c4cc', '#e0cf93', '#cf9d7e', '#c5bcc4', '#d8a590', '#a9c2b3', '#eadfc6', '#e8e2d2', '#c8a67a'];
const TILES = ['#a85a40', '#9c4f38', '#b5654a', '#8f4a36', '#a9694c'];
const FRAMES = ['#3b2a1c', '#efeae0', '#2f3d33', '#5a4a3a', '#e4dccb'];
const DOORS = [[0.16, 0.1, 0.06], [0.25, 0.16, 0.1], [0.2, 0.3, 0.24], [0.3, 0.14, 0.12], [0.2, 0.24, 0.35]];
export const SNOW = [0.82, 0.845, 0.87];
const MODERN = new Set(['ribbon']);
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const mix = (a, b, t) => a.map((x, i) => x + (b[i] - x) * t);
const pick = (rng, a) => (Array.isArray(a) ? a[Math.min(a.length - 1, Math.floor(rng() * a.length))] : a);
const hex = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16) / 255);
const ek = (a, b) => {
 const q = p => `${Math.round(p[0] * 50)},${Math.round(p[1] * 50)},${Math.round(p[2] * 50)}`;
 const x = q(a);
 const y = q(b);
 return x < y ? x + '|' + y : y + '|' + x;
};

export function buildingMesh(spec, snow = 0) {
 if (!spec || !spec.footprint || spec.footprint.length < 3) return { g: {}, r: 0, h: 0, lit: false };
 const S = styleOf(spec.style);
 const rng = mul((spec.seed * 2654435 + 77) | 0);
 const B = new BGeo();
 const M = S.materials || {};
 const C = S.colors || {};
 const pal = {
  wk: M.wall || 'plaster',
  rk: M.roof || 'slate',
  fk: 'htimber',
  wall: hex(pick(rng, C.wall || '#d9cdb4')),
  roof: hex(pick(rng, C.roof || '#555555')),
  seed: spec.seed | 0,
  trim: hex(C.trim || '#e8e0d0'),
  frame: hex(C.frame || '#3b2a1c'),
  base: hex(C.base || '#8a867d'),
  timber: hex(C.frame || '#3b2a1c'),
  shutter: hex(['#3f5a46', '#5a3a30', '#41506b', '#6b5a3a'][Math.floor(rng() * 4)])
 };
 const sd = spec.seed | 0;
 /* per-house look from a hash stream (rng draws above stay as they were): plaster colour, red-brown tiles on about half of the slate roofs, frame and door colours */
 if (pal.wk === 'plaster') {
  pal.wall = hex(PLASTER[Math.floor(hh(sd, 1) * PLASTER.length)]);
  if (S.facade && S.facade.kind !== 'timber') {
   pal.frame = hex(FRAMES[Math.floor(hh(sd, 2) * FRAMES.length)]);
   pal.trim = hex(hh(sd, 3) < 0.6 ? '#efe9dc' : '#cfc6b4');
  }
 }
 if (pal.rk === 'slate' && hh(sd, 4) < 0.55) {
  pal.rk = 'rtile';
  pal.roof = hex(TILES[Math.floor(hh(sd, 5) * TILES.length)]);
 } else if (pal.rk === 'rtile') pal.roof = hex(TILES[Math.floor(hh(sd, 5) * TILES.length)]);
 pal.door = hh(sd, 6) < 0.5 ? DOORS[Math.floor(hh(sd, 7) * DOORS.length)] : null;
 if (S.facade && S.facade.kind === 'timber') pal.timber = pal.frame;
 const sn = Math.max(0, Math.min(1, snow));
 const fl = spec.floors || [];
 const ys = [];
 let yy = spec.plinth || 0;
 for (const f of fl) {
  ys.push(yy);
  yy += f.h;
 }
 ys.push(yy);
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
  const o = 0.04;
  const A = [e.a[0] + e.nx * o, 0, e.a[1] + e.nz * o];
  const Bp = [e.b[0] + e.nx * o, 0, e.b[1] + e.nz * o];
  const up = h => [[A[0], h, A[2]], [Bp[0], h, Bp[2]]];
  const lo = up(-0.6 - 0.5 * Math.max(0, spec.plinth - 0.5));
  const hi = up(spec.plinth);
  B.quad('stone', lo[0], lo[1], hi[1], hi[0], nn, tint(pal.base, 0.9 + 0.2 * rng()));
 }
 /* walls, soffits, bands: wall faces are cut into ~1.2 m cells so the vertex colours can carry plinth soot, eave and sill streaks and blotches */
 const wins = [];
 for (const m of spec.modules || []) if (m.type === 'window' && m.wall >= 0) (wins[m.wall] ||= []).push(m);
 const topY = ys[ys.length - 1];
 const wallCol = (p, e, i) => {
  const u = (p[0] - e.a[0]) * e.dx + (p[2] - e.a[1]) * e.dz;
  const y = p[1];
  let v = 0.95 + 0.1 * hh(sd, i, 9);
  v *= 1 + 0.16 * (vn(sd + i, u * 0.45, y * 0.35) - 0.5);
  v *= 1 - 0.14 * Math.pow(vn(sd + 31 + i, u * 2.2, y * 0.12), 2);
  v *= 0.74 + 0.26 * sstep(spec.plinth - 0.1, spec.plinth + 1.0, y);
  v *= 1 - 0.1 * sstep(topY - 1.2, topY, y);
  for (const m of wins[i] || []) {
   const dx = Math.abs(u - m.u) / (m.w / 2 + 0.15);
   if (dx < 1 && y < m.y && y > m.y - 1.6) v *= 1 - 0.14 * (1 - dx) * (1 - (m.y - y) / 1.6);
  }
  const t = 0.97 + 0.06 * hh(sd, i, 10);
  return [pal.wall[0] * v * t, pal.wall[1] * v, pal.wall[2] * v * (2 - t)];
 };
 const wallGrid = (e, i, y0, y1) => {
  const nu = Math.max(1, Math.min(24, Math.ceil(e.len / 1.2)));
  const nv = Math.max(1, Math.ceil((y1 - y0) / 1.1));
  const P = (a, b) => [e.a[0] + e.dx * e.len * (a / nu), y0 + (y1 - y0) * (b / nv), e.a[1] + e.dz * e.len * (a / nu)];
  for (let a = 0; a < nu; a++) for (let b = 0; b < nv; b++) B.quad(pal.wk, P(a, b), P(a + 1, b), P(a + 1, b + 1), P(a, b + 1), [e.nx, 0, e.nz], p => wallCol(p, e, i));
 };
 for (let k = 0; k < fl.length; k++) {
  const r = ring(k);
  for (let i = 0; i < n; i++) {
   const e = edge(r, i);
   const nn = [e.nx, 0, e.nz];
   const y0 = ys[k];
   const y1 = ys[k + 1];
   wallGrid(e, i, y0, y1);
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
   const d = b.kind === 'cornice' ? 0.28 : 0.07;
   B.box(pal.wk, f, e.len / 2, b.y - (b.kind === 'cornice' ? b.h / 2 : 0), d / 2, e.len, b.h, d, tint(pal.trim, 0.98), 'bd');
  }
 }
 void f0;
 /* roof */
 const roof = spec.roof;
 const slabs = [];
 const chims = (spec.modules || []).filter(m => m.type === 'chimney' && m.pos).map(m => m.pos);
 if (roof) {
  const y0 = roof.y0 || 0;
  const W = q => [q[0], y0 + q[1], q[2]];
  const edgeUse = new Map();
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
    if (f.kind === 'slope' && p.length === 4) {
     /* bilinear grid, ~1 m cells: patchy tile colour (weathered, moss-dark, sun-faded) */
     const nu = Math.max(1, Math.min(10, Math.ceil(Math.hypot(...sub(p[1], p[0])))));
     const nv = Math.max(1, Math.min(10, Math.ceil(Math.hypot(...sub(p[3], p[0])))));
     const G = (a, b) => {
      const s0 = a / nu;
      const t0 = b / nv;
      return [0, 1, 2].map(d => (p[0][d] * (1 - s0) + p[1][d] * s0) * (1 - t0) + (p[3][d] * (1 - s0) + p[2][d] * s0) * t0);
     };
     const col = q => tint(rc, 0.82 + 0.3 * vn(sd + 77, q[0] * 0.9, q[2] * 0.9 + q[1] * 0.5) - 0.1 * Math.pow(vn(sd + 78, q[0] * 2.3, q[2] * 2.3), 2));
     for (let a = 0; a < nu; a++) for (let b = 0; b < nv; b++) B.quad(rk, G(a, b), G(a + 1, b), G(a + 1, b + 1), G(a, b + 1), nn, col);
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
   for (const { f, p } of slabs) {
    const ny = f.normal[1];
    if (ny < 0.3) continue;
    const pitch = Math.acos(Math.min(1, ny));
    const dep = (f.kind === 'coping' ? 0.05 : (0.07 + 0.24 * sn) * 1.25) * (1 - Math.min(0.85, Math.max(0, (pitch - 0.5) / 0.7)));
    let lo = Infinity;
    let hi = -Infinity;
    for (const q of p) {
     lo = Math.min(lo, q[1]);
     hi = Math.max(hi, q[1]);
    }
    const sid = sd + Math.round(p[0][0] * 7 + p[0][2] * 13);
    const slid = hh(sid, 5) > 0.8;
    /* snow height at a roof point: noise patches (negative = tile shows), thin at the ridge, thin around chimneys, thin on slid eave strips and steep pitches */
    const sh = q => {
     if (f.kind === 'coping') return dep;
     const nz = vn(sd + 5, q[0] * 0.7, q[2] * 0.7 + q[1] * 0.3) + 0.35 * (1 - sstep(0.4, 0.9, pitch)) - 0.1;
     let h = dep * (nz * 1.7 - 0.25);
     const t = (q[1] - lo) / (hi - lo || 1);
     h *= 1 - 0.9 * sstep(0.8, 1, t);
     if (slid) h *= 0.25 + 0.75 * sstep(0, 0.45, t);
     for (const c of chims) h *= 0.15 + 0.85 * sstep(0.7, 2.2, Math.hypot(q[0] - c[0], q[2] - c[1]));
     return Math.max(-0.05, h);
    };
    const lf = slid ? 0 : hh(sid, 6) < 0.3 ? 0.35 : 1;
    const top = p.map(q => [q[0], q[1] + Math.max(0.02, sh(q)), q[2]]);
    if (p.length === 4) {
     const nu = Math.max(1, Math.min(10, Math.ceil(Math.hypot(...sub(p[1], p[0])) / 1.2)));
     const nv = Math.max(1, Math.min(10, Math.ceil(Math.hypot(...sub(p[3], p[0])) / 1.2)));
     const G = (a, b) => {
      const s0 = a / nu;
      const t0 = b / nv;
      const q = [0, 1, 2].map(d => (p[0][d] * (1 - s0) + p[1][d] * s0) * (1 - t0) + (p[3][d] * (1 - s0) + p[2][d] * s0) * t0);
      q[1] += sh(q);
      return q;
     };
     for (let a = 0; a < nu; a++) for (let b = 0; b < nv; b++) B.quad('rsnow', G(a, b), G(a + 1, b), G(a + 1, b + 1), G(a, b + 1), f.normal, SNOW);
    } else B.poly('rsnow', top, f.normal, SNOW, { concave: true });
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
      /* cornice lip: bulge over the eave, in-plane run s up the slope */
      const nh = Math.hypot(f.normal[0], f.normal[2]) || 1;
      const out = [f.normal[0] / nh, 0, f.normal[2] / nh];
      const tp = Math.sqrt(Math.max(0, 1 - ny * ny)) / ny;
      const dl = dep * lf;
      const lip = [[0.35, dl], [0.12, dl * 1.55], [-0.04, dl * 1.3], [-0.13, dl * 0.5]];
      const P = (q, s, h) => [q[0] - out[0] * s, q[1] + h + s * tp, q[2] - out[2] * s];
      for (let j = 0; j < lip.length - 1; j++) {
       const [s0, h0] = lip[j];
       const [s1, h1] = lip[j + 1];
       B.quad('rsnow', P(a, s0, h0), P(b, s0, h0), P(b, s1, h1), P(a, s1, h1), [out[0] * 0.4, 1, out[2] * 0.4], SNOW);
      }
      B.quad('rsnow', [a[0] + out[0] * 0.13, a[1] + dl * 0.5, a[2] + out[2] * 0.13], [b[0] + out[0] * 0.13, b[1] + dl * 0.5, b[2] + out[2] * 0.13], [b[0] + out[0] * 0.1, b[1] - 0.04, b[2] + out[2] * 0.1], [a[0] + out[0] * 0.1, a[1] - 0.04, a[2] + out[2] * 0.1], out, SNOW);
      /* icicles under the lip */
      if (sn > 0.3) {
       const len = Math.hypot(d[0], d[2]);
       for (let t = 0.2; t < len - 0.2; t += 0.3 + rng() * 0.6) {
        if (rng() < 0.35) continue;
        const u = t / len;
        const L = (0.12 + rng() * 0.5) * sn;
        B.cone('rsnow', [a[0] + d[0] * u + out[0] * 0.1, a[1] - 0.04, a[2] + d[2] * u + out[2] * 0.1], 0.025, 0.003, -L, 5, [0.8, 0.88, 0.95]);
       }
      }
     } else B.quad('rsnow', a, b, [b[0], b[1] + Math.max(0, sh(b)), b[2]], [a[0], a[1] + Math.max(0, sh(a)), a[2]], nrm, SNOW);
    }
   }
  }
 }
 /* modules */
 const lit = !!spec.lit;
 for (const m of spec.modules || []) {
  if (m.wall === -1 || m.pos) {
   /* some houses have no dormers, some roofs no chimney (hash stream, not the seeded rng) */
   if (m.type === 'dormer' && hh(sd, 20, Math.round(m.pos[0] * 10) + Math.round(m.pos[1] * 10) * 977) < 0.4) continue;
   if (m.type === 'chimney' && hh(sd, 21, Math.round(m.pos[0] * 10) + Math.round(m.pos[1] * 10) * 977) < 0.15) continue;
   if (m.type === 'dormer') dormer_(B, m, pal, sn, SNOW);
   else if (m.type === 'chimney') chimney_(B, m, pal, sn, SNOW);
   else if (m.type === 'rooftop') rooftop_(B, m);
   continue;
  }
  if (!(m.wall >= 0 && m.wall < n)) continue;
  let k = 0;
  for (let q = 0; q < fl.length; q++) if (ys[q] <= m.y + 1e-3) k = q;
  const e = edge(ring(k), m.wall);
  const f = frameOf([e.a[0] + e.dx * m.u, 0, e.a[1] + e.dz * m.u], e.dx, e.dz, e.nx, e.nz);
  /* window size per house and per floor: width factor per house, height factor per floor, ground floor a little wider */
  const wf = (0.88 + 0.24 * hh(sd, 30)) * (k === 0 ? 1.1 : 1);
  const hf = (0.9 + 0.2 * hh(sd, 31, k)) * (k === 0 ? 1.05 : 1);
  const vm = (m.type === 'window' || m.type === 'shutter') && !MODERN.has(m.var) ? { ...m, w: m.w * wf, h: m.h * hf } : m;
  if (m.type === 'window' && !MODERN.has(m.var)) window_(B, vm, f, pal, lit && rng() < 0.7);
  else if (m.type === 'door') door_(B, { ...m, drop: Math.min(2, Math.max(0, m.y - (((spec.walls || [])[m.wall] || {}).gy || 0))) }, f, pal);
  else if (m.type === 'shutter') shutter_(B, vm, f, pal);
  else if (m.type === 'post') post_(B, m, f, pal);
  else if (m.type === 'brace') brace_(B, m, f, pal);
  else if (m.type === 'sign') sign_(B, m, f, pal);
  else modern_(B, m, f, pal);
 }
 /* drift wedges on the plinth ledge along non-party walls */
 if (sn > 0.1) {
  for (let i = 0; i < n; i++) {
   const w = (spec.walls || [])[i];
   if (w && w.party) continue;
   const e = edge(fp, i);
   const segs = Math.max(1, Math.round(e.len / 1.2));
   for (let s = 0; s < segs; s++) {
    const h = (0.12 + 0.3 * rng()) * sn;
    const u0 = (s / segs) * e.len;
    const u1 = ((s + 1) / segs) * e.len;
    const P = (u, o, y) => [e.a[0] + e.dx * u + e.nx * o, y, e.a[1] + e.dz * u + e.nz * o];
    /* sits on the ground along this wall (walls[i].gy, set by building.mass), not on the plinth top where the ground falls away */
    const y = w && w.gy >= 0 ? Math.min(w.gy, spec.plinth) : spec.plinth;
    B.quad('rsnow', P(u0, 0.04, y + h), P(u1, 0.04, y + h), P(u1, 0.5, y + 0.01), P(u0, 0.5, y + 0.01), [e.nx * 0.5, 0.85, e.nz * 0.5], SNOW);
   }
  }
 }
 let r = 0;
 for (const p of fp) r = Math.max(r, Math.hypot(p[0], p[1]));
 const h = ys[ys.length - 1] + (roof && roof.top ? roof.top : 0);
 return { g: B.geos(), r: Math.hypot(r, h / 2), h, lit };
}
