/*
 * flatSnow - snow on the flat parapet roofs of the modern styles (called from buildingMesh, pitched roofs keep their own sh() code in buildings.js).
 * One even slab inside the parapet, thickness from the town snow (modernLook.json "snow".slab = [base, per snow]); in the slab:
 *   - melt holes (earcut holes, bevelled down to the deck, wet dark floor) round warm plant: running hvac, cooling, vents, skylights, and a shovelled path from the penthouse door
 *   - drifts: wedges along the inner parapet and on the lee face of the plant (wind azimuth + per-building jitter from the same json)
 *   - caps on top of hvac, penthouse, lift, tank and a snow layer on the solar rows (cooling units and vents stay warm)
 * Tri budget: slab + holes + drifts first, caps while the budget (json "budget") lasts. All random draws are hashes of the building seed (no rng stream use).
 * Technique: earcut holes + bevel skirt are original; parameters in styles/modernLook.json "snow".
 */
import earcut from 'earcut';
import { frameOf } from './bgeo.js';
import { hh, vn } from './buildingMods.js';
import { edges, inset, ensureCCW, pointIn } from '../graph/lib/modernpoly.js';
import ML from '../graph/nodes/building/styles/modernLook.json' with { type: 'json' };

const K = ML.snow;
const DARK = K.melt.wet;
const lerp = (a, b, t) => a + (b - a) * t;

/* rounded (chamfered) rectangle round (cx, cz) with half sizes (hw along u, hd along v), CCW in (x, z) */
function chamf(cx, cz, ux, uz, hw, hd) {
 const vx = -uz;
 const vz = ux;
 const c = Math.min(hw, hd) * 0.45;
 const pts = [[hw - c, -hd], [hw, -hd + c], [hw, hd - c], [hw - c, hd], [-hw + c, hd], [-hw, hd - c], [-hw, -hd + c], [-hw + c, -hd]];
 return pts.map(([a, b]) => [cx + ux * a + vx * b, cz + uz * a + vz * b]);
}

export function flatSnow(B, spec, roof, y0, pal, sn, SNOW, crown) {
 const deck = roof.faces.find(f => f.kind === 'flat');
 if (!deck) return;
 const fp = ensureCCW(deck.poly3d.map(q => [q[0], q[2]]));
 const t0 = roof.parapet ? roof.parapet.t : 0;
 const ph = roof.parapet ? roof.parapet.h : 0;
 const wall = t0 > 0 ? inset(fp, t0) : fp;
 const slab = wall && inset(wall, 0.03);
 if (!slab) return;
 const sd = pal.seed;
 const buf = B.buf('rsnow');
 const used = () => buf.I.length / 3;
 const start = used();
 const T = (K.slab[0] + K.slab[1] * sn) * (0.9 + 0.2 * hh(sd, 960));
 const hAt = (x, z) => T * (1 - K.noise + 2 * K.noise * vn(sd + 31, x * 0.5, z * 0.5));
 const wa = (K.wind + (hh(sd, 961) - 0.5) * 2 * K.windJit) * Math.PI / 180;
 const wx = Math.cos(wa);
 const wz = Math.sin(wa);

 /* plant: rooftop modules of this roof, with their footprint frame */
 const mods = [];
 for (const m of spec.modules || []) {
  if (m.type !== 'rooftop' || !m.pos) continue;
  if (crown && Math.hypot(m.pos[0] - crown.x, m.pos[1] - crown.z) < crown.r + Math.hypot(m.w, m.d) / 2) continue;
  /* some plant hashed out in buildings.js? (dormer / chimney only) - rooftop modules are all built */
  const rot = m.rot || 0;
  mods.push({ m, ux: Math.cos(rot), uz: Math.sin(rot), hw: m.w / 2, hd: m.d / 2, hit: hh(Math.round(m.pos[0] * 10), Math.round(m.pos[1] * 10), 962) });
 }

 /* melt holes: { out, inn } polygons in (x, z); accepted when inside the slab and clear of the other holes */
 const holes = [];
 const rad = h => Math.hypot(h.hw, h.hd);
 const clear = (cx, cz, r) => holes.every(h => Math.hypot(h.cx - cx, h.cz - cz) > h.r + r + 0.15);
 const inside = poly => poly.every(p => pointIn(slab, p[0], p[1]) && edges(slab).every(e => (p[0] - e.a[0]) * e.nx + (p[1] - e.a[1]) * e.nz < -0.25));
 const addHole = (cx, cz, ux, uz, hw, hd, mg) => {
  const out = chamf(cx, cz, ux, uz, hw + mg, hd + mg);
  const inn = chamf(cx, cz, ux, uz, hw + 0.04, hd + 0.04);
  const r = Math.hypot(hw + mg, hd + mg);
  if (holes.length >= K.melt.maxHoles || !clear(cx, cz, r) || !inside(out)) return false;
  holes.push({ out, inn, cx, cz, r, hw, hd });
  return true;
 };

 /* shovelled path from the penthouse door along its door normal, stopped by plant and the parapet */
 const pent = mods.find(o => o.m.pent);
 if (pent && hh(sd, 963) < K.path.chance) {
  const nx = -pent.uz;
  const nz = pent.ux;
  const [px, pz] = pent.m.pos;
  const s0 = pent.hd - 0.05;
  let L = K.path.maxLen;
  for (let s = s0; s <= s0 + K.path.maxLen; s += 0.4) {
   const x = px + nx * s;
   const z = pz + nz * s;
   const hit = !pointIn(slab, x + nx * 0.5, z + nz * 0.5) || mods.some(o => o !== pent && Math.hypot(o.m.pos[0] - x, o.m.pos[1] - z) < Math.hypot(o.hw, o.hd) + K.path.w / 2 + K.melt.margin.hvac + 0.2);
   if (hit) {
    L = s - s0 - 0.2;
    break;
   }
  }
  if (L >= K.path.minLen) {
   /* the path runs in the door's frame: u = across, v = out; chamf() takes (u along ux): rotate so the long side lies along n */
   const cx = px + nx * (s0 + L / 2);
   const cz = pz + nz * (s0 + L / 2);
   addHole(cx, cz, nx, nz, L / 2, K.path.w / 2, 0.18);
  }
 }
 /* warm plant rings */
 for (const o of mods) {
  const v = o.m.var;
  const mg = K.melt.margin[v];
  const run = K.melt.run[v];
  if (!mg || o.m.pent || !(run >= 1 || o.hit < run)) continue;
  o.warm = addHole(o.m.pos[0], o.m.pos[1], o.ux, o.uz, o.hw, o.hd, mg);
 }

 /* the slab: outer ring + holes, earcut with hole indices, vertex heights from hAt, snow colour */
 const flat = [];
 const ring = [];
 const hi = [];
 for (const p of slab) ring.push(p);
 for (const h of holes) {
  hi.push(ring.length);
  for (const p of h.out) ring.push(p);
 }
 for (const p of ring) flat.push(p[0], p[1]);
 const tri = earcut(flat, hi);
 const base = buf.P.length / 3;
 const pushV = (x, y, z, n, col) => {
  buf.P.push(x, y, z);
  buf.N.push(n[0], n[1], n[2]);
  buf.C.push(col[0], col[1], col[2]);
  buf.U.push(x, z);
 };
 /* uv: world x,z in metres like the pitched snow (snowFit rewrites it later) */
 ring.forEach(p => pushV(p[0], y0 + hAt(p[0], p[1]), p[1], [0, 1, 0], SNOW));
 for (let i = 0; i < tri.length; i += 3) {
  /* earcut winds in (x, z) plane: +y facing needs x-z cross < 0 flipped, test one triangle */
  const a = ring[tri[i]];
  const b = ring[tri[i + 1]];
  const c = ring[tri[i + 2]];
  const cr = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
  if (cr < 0) buf.I.push(base + tri[i], base + tri[i + 1], base + tri[i + 2]);
  else buf.I.push(base + tri[i], base + tri[i + 2], base + tri[i + 1]);
 }
 /* bevel from the hole rim down to the wet deck floor, then the wet floor itself */
 for (const h of holes) {
  const n = h.out.length;
  const yd = y0 + K.melt.floor;
  const e = [];
  for (let i = 0; i < n; i++) {
   const a = h.out[i];
   const b = h.inn[i];
   const ya = y0 + hAt(a[0], a[1]);
   const nr = Math.hypot(a[0] - b[0], a[1] - b[1]) || 1;
   const nv = [(a[0] - b[0]) / nr * 0.5, 0.85, (a[1] - b[1]) / nr * 0.5];
   e.push({ a, b, ya, nv });
  }
  for (let i = 0; i < n; i++) {
   const p = e[i];
   const q = e[(i + 1) % n];
   const o = buf.P.length / 3;
   pushV(p.a[0], p.ya, p.a[1], p.nv, SNOW);
   pushV(q.a[0], q.ya, q.a[1], q.nv, SNOW);
   pushV(q.b[0], yd + 0.03, q.b[1], q.nv, [0.7, 0.74, 0.78]);
   pushV(p.b[0], yd + 0.03, p.b[1], p.nv, [0.7, 0.74, 0.78]);
   buf.I.push(o, o + 1, o + 2, o, o + 2, o + 3);
  }
  /* wet floor: a dark film on the deck inside the rim (the deck itself is bitumen, this darkens it) */
  const fl = h.inn.map(p => [p[0], yd + 0.012, p[1]]);
  B.poly('bitumen', fl, [0, 1, 0], DARK, { concave: true });
 }

 /* drifts along the parapet: wedges on the slab, deeper on the lee (downwind) edges and in the corners */
 const wallE = edges(wall);
 for (const e of wallE) {
  const lee = Math.max(0, e.nx * wx + e.nz * wz);
  const segs = Math.max(1, Math.round(e.len / K.drift.seg));
  for (let s = 0; s < segs; s++) {
   const u0 = s / segs * e.len;
   const u1 = (s + 1) / segs * e.len;
   const mk = (u, edgeY, off) => [e.a[0] + e.dx * u - e.nx * off, edgeY, e.a[1] + e.dz * u - e.nz * off];
   const dh = u => {
    const x = e.a[0] + e.dx * u;
    const z = e.a[1] + e.dz * u;
    const d = (K.drift.base + K.drift.lee * lee) * (0.6 + 0.8 * vn(sd + 33, x * 0.4, z * 0.4)) * sn;
    return Math.min(ph * 0.8, d * K.drift.depth) + 0.02;
   };
   const h0 = dh(u0);
   const h1 = dh(u1);
   const run = K.drift.run * (0.7 + 0.6 * lee);
   const ya = u => y0 + hAt(e.a[0] + e.dx * u, e.a[1] + e.dz * u);
   B.quad('rsnow', mk(u0, ya(u0) + h0, 0.03), mk(u1, ya(u1) + h1, 0.03), mk(u1, ya(u1), run), mk(u0, ya(u0), run), [-e.nx * 0.5, 0.85, -e.nz * 0.5], SNOW);
  }
 }

 /* plant: lee drift wedge on the downwind face, then the top caps, while the budget lasts */
 for (const o of mods) {
  if (used() - start > K.budget) break;
  const m = o.m;
  const v = m.var;
  if (o.warm || v === 'antenna' || v === 'duct' || v === 'skylight' || v === 'vent' || v === 'cooling' || v === 'solar' || v === 'tank') continue;
  const faces = [[0, 1, o.hd], [0, -1, o.hd], [1, 0, o.hw], [-1, 0, o.hw]].map(([a, b, e]) => ({ nx: o.ux * a - o.uz * b, nz: o.uz * a + o.ux * b, e, half: a ? o.hd : o.hw }));
  faces.forEach(f => (f.d = f.nx * wx + f.nz * wz));
  const f = faces.sort((a, b) => b.d - a.d)[0];
  if (f.d < 0.35) continue;
  const hd = Math.min(m.h * 0.4, K.mod.depth * (0.5 + 0.5 * o.hit) * sn + 0.04);
  const cx = m.pos[0] + f.nx * f.e;
  const cz = m.pos[1] + f.nz * f.e;
  const tx = -f.nz;
  const tz = f.nx;
  const run = hd * K.mod.run;
  const yb = y0 + T;
  const W = f.half;
  B.quad('rsnow', [cx - tx * W, yb + hd, cz - tz * W], [cx + tx * W, yb + hd, cz + tz * W], [cx + tx * W + f.nx * run, yb, cz + tz * W + f.nz * run], [cx - tx * W + f.nx * run, yb, cz - tz * W + f.nz * run], [f.nx * 0.5, 0.85, f.nz * 0.5], SNOW);
 }
 for (const o of mods) {
  if (used() - start > K.budget) break;
  const m = o.m;
  const v = m.var;
  const share = K.cap.vars[v];
  if (!share || (o.warm && v !== 'solar') || o.hit > share || hh(sd, 964, Math.round(m.pos[0] * 10)) < K.cap.bare) continue;
  const top = m.y + m.h;
  const cap = lerp(K.cap.h[0], K.cap.h[1], sn) * (0.7 + 0.6 * o.hit);
  const f = frameOf([m.pos[0], 0, m.pos[1]], o.ux, o.uz, -o.uz, o.ux);
  if (v === 'tank') {
   const r = m.w / 2;
   B.cone('rsnow', [m.pos[0], top - 0.22, m.pos[1]], r * 0.6, r * 0.22, 0.32 + cap, 8, SNOW);
  } else if (v === 'solar') {
   /* panel rows tilt 0.55 over 0.55 m: a quad on each row, the upper part only when the lower has slid off */
   const rows = Math.max(1, Math.floor(m.d / 1.0));
   for (let r = 0; r < rows; r++) {
    const zz = -m.d / 2 + (r + 0.5) * (m.d / rows);
    const slid = hh(sd, 965, r + Math.round(m.pos[1] * 10)) < K.cap.solarSlid;
    const t0v = slid ? 0.55 : 0;
    const Pn = (x, t) => [f.o[0] + f.r[0] * x + f.n[0] * (zz - 0.35 + 0.55 * t), m.y + 0.15 + 0.55 * t + 0.03 + cap * 0.35, f.o[2] + f.r[2] * x + f.n[2] * (zz - 0.35 + 0.55 * t)];
    B.quad('rsnow', Pn(-m.w / 2, t0v), Pn(m.w / 2, t0v), Pn(m.w / 2, 1), Pn(-m.w / 2, 1), [0, 0.8, 0.6], SNOW);
   }
  } else {
   const ins = K.cap.inset;
   const bw = v === 'stair' ? m.w + 0.2 : v === 'lift' || v === 'mech' ? m.w + 0.15 : m.w * 0.96;
   const bd = v === 'stair' ? m.d + 0.2 : v === 'lift' || v === 'mech' ? m.d + 0.15 : m.d * 0.96;
   const lift = v === 'stair' || v === 'lift' || v === 'mech' ? 0.15 : 0.12;
   B.box('rsnow', f, 0, top + (lift + cap) / 2, 0, Math.max(0.2, bw - ins), lift + cap, Math.max(0.2, bd - ins), SNOW, 'db');
  }
 }
}
