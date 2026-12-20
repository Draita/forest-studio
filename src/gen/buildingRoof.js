/*
 * buildingRoof - roof-edge and rooftop detail of the modern flat roofs (data: styles/modernLook.json "facade"; own hash stream only, never the seeded rng).
 *  - copingCap_: a metal coping cap with a drip lip on every parapet top, and rain drips hanging down the wall below it
 *  - roofKit_: a stair / lift overrun, HVAC units and vent stacks placed on free roof space, and a safety railing set back from a low parapet; everything under a little snow
 * Called from buildings.js after the roof faces; B = BGeo, roof = spec.roof, y0 = roof height, pal = the building palette (pal.mod set).
 */
import { frameOf } from './bgeo.js';
import { hh, snowCap, rooftop_ } from './buildingMods.js';
import { stain_ } from './buildingDetail.js';
import ML from '../graph/nodes/building/styles/modernLook.json' with { type: 'json' };

const FX = ML.facade;
const rr = (r, t) => r[0] + (r[1] - r[0]) * t;

/* the outer ring of a flat roof (its deck polygon) as [x, z] points */
const deckRing = (roof, y0) => {
 const f = roof.faces.find(q => q.kind === 'flat');
 return f ? f.poly3d.map(q => [q[0], q[2]]) : null;
};
const inPoly = (x, z, ring) => {
 let c = false;
 for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
  const a = ring[i];
  const b = ring[j];
  if (a[1] > z !== b[1] > z && x < (b[0] - a[0]) * (z - a[1]) / (b[1] - a[1]) + a[0]) c = !c;
 }
 return c;
};
const distEdge = (x, z, ring) => {
 let m = Infinity;
 for (let i = 0; i < ring.length; i++) {
  const a = ring[i];
  const b = ring[(i + 1) % ring.length];
  const dx = b[0] - a[0];
  const dz = b[1] - a[1];
  const l2 = dx * dx + dz * dz || 1;
  const t = Math.max(0, Math.min(1, ((x - a[0]) * dx + (z - a[1]) * dz) / l2));
  m = Math.min(m, Math.hypot(x - a[0] - dx * t, z - a[1] - dz * t));
 }
 return m;
};

export function copingCap_(B, roof, y0, pal) {
 const C = FX.coping;
 const sd = pal.seed;
 const t0 = hh(sd, 1010);
 const col = C.tint.map(v => v * (1 + C.tintVar * (t0 * 2 - 1)));
 let idx = 0;
 for (const f of roof.faces) {
  if (f.kind !== 'coping') continue;
  const p = f.poly3d.map(q => [q[0], y0 + q[1], q[2]]);
  const a = p[0];
  const b = p[1];
  const c = p[3];
  const len = Math.hypot(b[0] - a[0], b[2] - a[2]);
  if (len < 0.3) continue;
  const dx = (b[0] - a[0]) / len;
  const dz = (b[2] - a[2]) / len;
  let nx = dz;
  let nz = -dx;
  if (nx * (a[0] - c[0]) + nz * (a[2] - c[2]) < 0) {
   nx = -nx;
   nz = -nz;
  }
  const t = Math.abs(nx * (a[0] - c[0]) + nz * (a[2] - c[2]));
  const top = a[1];
  const fr = frameOf([a[0], 0, a[2]], dx, dz, nx, nz);
  const w = t + 2 * C.out;
  B.box('metal', fr, len / 2, top + (C.cap - C.lip) / 2, (C.out - t) / 2, len + 2 * C.out, C.cap + C.lip, w, col, 'd');
  /* rain drips below the cap: a few tapering dark streaks on the wall face */
  const S = C.stain;
  const ns = Math.floor(len / S.spacing);
  for (let j = 0; j <= ns; j++) {
   if (hh(sd, 1011 + idx, j) >= S.odds) continue;
   const u = Math.min(len - 0.3, Math.max(0.3, (j + 0.2 + 0.6 * hh(sd, 1012 + idx, j)) * S.spacing));
   stain_(B, fr, pal.wall, u, top - C.lip, rr(S.w, hh(sd, 1013 + idx, j)), rr(S.len, hh(sd, 1014 + idx, j)), S.k, pal.wk);
  }
  idx++;
 }
}

/* rooftop kit: items = [{ var, w, h, d, ... }] placed by hash on free deck space; returns how many were placed */
export function roofKit_(B, spec, roof, y0, pal, crown) {
 const K = FX.roof;
 const ring = deckRing(roof, y0);
 if (!ring || (spec.floors || []).length < K.minFloors) return 0;
 const sd = pal.seed;
 const t = (roof.parapet && roof.parapet.t) || 0.25;
 const ph = (roof.parapet && roof.parapet.h) || 0;
 const taken = (spec.modules || []).filter(m => m.type === 'rooftop' && m.pos).map(m => ({ x: m.pos[0], z: m.pos[1], r: Math.hypot(m.w, m.d) / 2 }));
 if (crown) taken.push({ x: crown.x, z: crown.z, r: crown.r });
 const items = [];
 if (hh(sd, 1020) < K.overrun.chance) {
  const lift = hh(sd, 1021) < K.overrun.lift;
  items.push({ var: lift ? 'lift' : 'stair', w: rr(K.overrun.w, hh(sd, 1022)), d: rr(K.overrun.d, hh(sd, 1023)), h: rr(K.overrun.h, hh(sd, 1024)) });
 }
 const nh = Math.floor(rr(K.hvac.count, hh(sd, 1025)) + 0.5);
 for (let i = 0; i < nh; i++) items.push({ var: 'hvac', w: rr(K.hvac.w, hh(sd, 1026, i)), d: rr(K.hvac.d, hh(sd, 1027, i)), h: rr(K.hvac.h, hh(sd, 1028, i)) });
 const nv = Math.floor(rr(K.vent.count, hh(sd, 1029)) + 0.5);
 for (let i = 0; i < nv; i++) {
  const w = rr(K.vent.w, hh(sd, 1030, i));
  items.push({ var: 'vent', w, d: w, h: rr(K.vent.h, hh(sd, 1031, i)) });
 }
 let placed = 0;
 items.forEach((it, q) => {
  const rad = Math.hypot(it.w, it.d) / 2;
  for (let tr = 0; tr < 24; tr++) {
   const i = Math.floor(hh(sd, 1040 + q, tr) * ring.length) % ring.length;
   const a = ring[i];
   const b = ring[(i + 1) % ring.length];
   const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
   if (len < 3) continue;
   const dx = (b[0] - a[0]) / len;
   const dz = (b[1] - a[1]) / len;
   const u = len * (0.15 + 0.7 * hh(sd, 1060 + q, tr));
   /* inward = against the outward normal (dz, -dx) of a CCW ring; the point-in-polygon test below catches the other winding */
   const dep = t + K.clear + rad + 2.5 * hh(sd, 1080 + q, tr);
   let x = a[0] + dx * u - dz * dep;
   let z = a[1] + dz * u + dx * dep;
   if (!inPoly(x, z, ring)) {
    x = a[0] + dx * u + dz * dep;
    z = a[1] + dz * u - dx * dep;
   }
   if (!inPoly(x, z, ring) || distEdge(x, z, ring) < t + K.clear + rad * 0.8) continue;
   if (taken.some(o => Math.hypot(o.x - x, o.z - z) < o.r + rad + K.clear * 0.6)) continue;
   taken.push({ x, z, r: rad });
   const rot = Math.atan2(dz, dx);
   rooftop_(B, { type: 'rooftop', ...it, pos: [x, z], rot, y: y0 });
   placed++;
   if (it.var !== 'vent') {
    const f = frameOf([x, 0, z], Math.cos(rot), Math.sin(rot), -Math.sin(rot), Math.cos(rot));
    const plate = it.var === 'hvac' ? [0.12, 0.7, 0.7] : [0.1, 1, 1];
    const pw = it.var === 'hvac' ? it.w * 0.7 : it.w + 0.15;
    const pd = it.var === 'hvac' ? it.d * 0.7 : it.d + 0.15;
    snowCap(B, f, pal, 'box', 0, y0 + it.h + plate[0], -pd / 2, pd / 2, pw);
   }
   break;
  }
 });
 /* safety railing set back from a low parapet along the longest edges: posts every `post` m, a top and a mid rail, snow on the top rail */
 const R = K.rail;
 if (ph < R.maxParapet && hh(sd, 1090) < R.chance) {
  const es = ring.map((a, i) => ({ a, b: ring[(i + 1) % ring.length] })).map(e => ({ ...e, len: Math.hypot(e.b[0] - e.a[0], e.b[1] - e.a[1]) })).filter(e => e.len >= R.minEdge).sort((x, y) => y.len - x.len).slice(0, R.edges);
  const col = R.tint.map(v => v * (0.95 + 0.1 * hh(sd, 1091)));
  for (const e of es) {
   const dx = (e.b[0] - e.a[0]) / e.len;
   const dz = (e.b[1] - e.a[1]) / e.len;
   const mid = [(e.a[0] + e.b[0]) / 2, (e.a[1] + e.b[1]) / 2];
   const inset = t + R.inset;
   /* outward normal of the edge: the side away from the ring interior */
   let nx = dz;
   let nz = -dx;
   if (inPoly(mid[0] + nx * 0.5, mid[1] + nz * 0.5, ring)) {
    nx = -nx;
    nz = -nz;
   }
   const l = e.len - 2 * (t + 0.6);
   if (l < 2) continue;
   const f = frameOf([e.a[0] + dx * (t + 0.6), 0, e.a[1] + dz * (t + 0.6)], dx, dz, nx, nz);
   const zc = -inset;
   const np = Math.max(1, Math.round(l / R.post));
   const P = (x, y, zz) => [f.o[0] + f.r[0] * x + f.n[0] * zz, f.o[1] + y, f.o[2] + f.r[2] * x + f.n[2] * zz];
   for (let j = 0; j <= np; j++) {
    const x = (l * j) / np;
    B.quad('metal', P(x - 0.025, y0, zc), P(x + 0.025, y0, zc), P(x + 0.025, y0 + R.h, zc), P(x - 0.025, y0 + R.h, zc), f.n, col);
    B.quad('metal', P(x, y0, zc - 0.025), P(x, y0, zc + 0.025), P(x, y0 + R.h, zc + 0.025), P(x, y0 + R.h, zc - 0.025), f.r, col);
   }
   B.box('metal', f, l / 2, y0 + R.h - 0.02, zc, l, 0.04, 0.05, col, 'd');
   B.box('metal', f, l / 2, y0 + R.h * 0.5, zc, l, 0.03, 0.04, col, 'd');
   snowCap(B, f, pal, 'roofRail', l / 2, y0 + R.h, zc - 0.03, zc + 0.03, l);
  }
 }
 return placed;
}
