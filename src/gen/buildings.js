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
import { mul } from '../lib/util.js';
import { window_, door_, shutter_, post_, brace_, sign_, dormer_, chimney_, modern_, rooftop_ } from './buildingMods.js';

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
  trim: hex(C.trim || '#e8e0d0'),
  frame: hex(C.frame || '#3b2a1c'),
  base: hex(C.base || '#8a867d'),
  timber: hex(C.frame || '#3b2a1c'),
  shutter: hex(['#3f5a46', '#5a3a30', '#41506b', '#6b5a3a'][Math.floor(rng() * 4)])
 };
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
 /* walls, soffits, bands */
 const wallCol = k => tint(pal.wall, 0.96 + 0.08 * ((k * 7 + (spec.seed & 7)) % 5) / 4);
 for (let k = 0; k < fl.length; k++) {
  const r = ring(k);
  for (let i = 0; i < n; i++) {
   const e = edge(r, i);
   const nn = [e.nx, 0, e.nz];
   const y0 = ys[k];
   const y1 = ys[k + 1];
   B.quad(pal.wk, [e.a[0], y0, e.a[1]], [e.b[0], y0, e.b[1]], [e.b[0], y1, e.b[1]], [e.a[0], y1, e.a[1]], nn, wallCol(k));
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
    B.poly(rk, p, nn, f.kind === 'flat' ? [0.18, 0.18, 0.19] : tint(pal.roof, 0.92 + 0.16 * rng()), { concave: true });
    const down = [-nn[0], -nn[1], -nn[2]];
    B.poly(pal.fk, p.map(q => [q[0] + down[0] * 0.1, q[1] + down[1] * 0.1, q[2] + down[2] * 0.1]), down, tint(pal.timber, 0.8), { concave: true });
    slabs.push({ f, p });
   } else if (f.kind === 'gable' || f.kind === 'parapetOuter' || f.kind === 'parapetInner') B.poly(pal.wk, p, nn, wallCol(fl.length - 1), { concave: true });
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
    const dep = (f.kind === 'coping' ? 0.05 : 0.07 + 0.24 * sn) * (1 - Math.min(0.85, Math.max(0, (pitch - 0.5) / 0.7)));
    const top = p.map(q => [q[0], q[1] + dep, q[2]]);
    B.poly('rsnow', top, f.normal, SNOW, { concave: true });
    let lo = Infinity;
    for (const q of p) lo = Math.min(lo, q[1]);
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
     if (isEave) {
      /* cornice lip: bulge over the eave, in-plane run s up the slope */
      const nh = Math.hypot(f.normal[0], f.normal[2]) || 1;
      const out = [f.normal[0] / nh, 0, f.normal[2] / nh];
      const tp = Math.sqrt(Math.max(0, 1 - ny * ny)) / ny;
      const lip = [[0.35, dep], [0.12, dep * 1.55], [-0.04, dep * 1.3], [-0.13, dep * 0.5]];
      const P = (q, s, h) => [q[0] - out[0] * s, q[1] + h + s * tp, q[2] - out[2] * s];
      for (let j = 0; j < lip.length - 1; j++) {
       const [s0, h0] = lip[j];
       const [s1, h1] = lip[j + 1];
       B.quad('rsnow', P(a, s0, h0), P(b, s0, h0), P(b, s1, h1), P(a, s1, h1), [out[0] * 0.4, 1, out[2] * 0.4], SNOW);
      }
      B.quad('rsnow', [a[0] + out[0] * 0.13, a[1] + dep * 0.5, a[2] + out[2] * 0.13], [b[0] + out[0] * 0.13, b[1] + dep * 0.5, b[2] + out[2] * 0.13], [b[0] + out[0] * 0.1, b[1] - 0.04, b[2] + out[2] * 0.1], [a[0] + out[0] * 0.1, a[1] - 0.04, a[2] + out[2] * 0.1], out, SNOW);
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
     } else B.quad('rsnow', a, b, [b[0], b[1] + dep, b[2]], [a[0], a[1] + dep, a[2]], nrm, SNOW);
    }
   }
  }
 }
 /* modules */
 const lit = !!spec.lit;
 for (const m of spec.modules || []) {
  if (m.wall === -1 || m.pos) {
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
  if (m.type === 'window' && !MODERN.has(m.var)) window_(B, m, f, pal, lit && rng() < 0.7);
  else if (m.type === 'door') door_(B, { ...m, drop: Math.min(2, Math.max(0, m.y - (((spec.walls || [])[m.wall] || {}).gy || 0))) }, f, pal);
  else if (m.type === 'shutter') shutter_(B, m, f, pal);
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
