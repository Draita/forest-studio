/*
 * carModel.js - the modern parked car: lofted rounded body + sloped glasshouse (dark tinted), wheels with tyres and arches, head / tail lights, mirrors, door seams, plates,
 * snow caps and slush on the lower body. The shape is all carKit.json data: body stations (top / half width / sill), leaning glasshouse stations, tuck / shoulder / belly of the flanks. Variants (hatch, sedan, suv, van) and the colour / lights table come from carKit.json (combos, indexed by the variant).
 * makeCar(kit, vi, H) -> prop in the streetProps shape; H carries streetProps' helpers (put, newG, fin, box, ball, THREE). About 1.1k triangles when parked, merged per material key.
 * Old-town cars keep their own box car (streetProps car()); this one is only used for 'car-modern'.
 */
const lerp = (a, b, t) => a + (b - a) * t;
const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
/* piecewise linear column k of a station table at t */
const at = (tab, t, k) => {
 if (t <= tab[0][0]) return tab[0][k];
 for (let i = 1; i < tab.length; i++) if (t <= tab[i][0]) return lerp(tab[i - 1][k], tab[i][k], (t - tab[i - 1][0]) / (tab[i][0] - tab[i - 1][0]));
 return tab[tab.length - 1][k];
};
export function makeCar(kit, vi, H, state = null) {
 const { THREE, put, newG, fin, box, ball } = H;
 const [bn, cn, lit] = kit.combos[vi % kit.combos.length];
 /* parked states use the low-poly detail of kit.states.detail (fewer ring / wheel segments, no door seams); the plain car keeps the full one */
 const D = state ? kit.states.detail : { ring: 3, tyre: 16, rim: 12, arch: 14, seams: true, snow: [10, 6] };
 const B = kit.bodies[bn];
 const paint = kit.colours[cn];
 const { L, W } = B;
 const Z = t => (t - 0.5) * L;
 const top = t => at(B.body, t, 1);
 const G = newG(L * 0.6);
 /* a rounded-box ring of bottom half-width hwB (at y0) and top half-width hwT (at y1): the sides lean in (tumblehome), and hwM > 0 adds a belly point at mid height (the flanks swell out between sill and shoulder) */
 const ringPts = (hwB, y0, y1, r, hwT = hwB, hwM = 0) => {
  r = Math.max(0.01, Math.min(r, hwB - 0.01, hwT - 0.01, (y1 - y0) / 2 - 0.005));
  const out = [];
  const arc = (cx, cy, a0) => {
   for (let k = 0; k <= D.ring; k++) {
    const a = ((a0 + (k * 90) / D.ring) * Math.PI) / 180;
    out.push([cx + Math.cos(a) * r, cy + Math.sin(a) * r]);
   }
  };
  arc(hwB - r, y0 + r, -90);
  if (hwM) out.push([hwM, (y0 + y1) / 2]);
  arc(hwT - r, y1 - r, 0);
  arc(-hwT + r, y1 - r, 90);
  if (hwM) out.push([-hwM, (y0 + y1) / 2]);
  arc(-hwB + r, y0 + r, 180);
  return out;
 };
 /* a loft along z through stations [z, hwB, y0, y1, r, hwT, hwM]: smooth-shaded sides plus flat end caps; returns [sides, caps] geometries */
 const loft = st => {
  const rings = st.map(s => ringPts(s[1], s[2], s[3], s[4], s[5], s[6]));
  const n = rings[0].length;
  const pos = [];
  rings.forEach((rg, i) => rg.forEach(p => pos.push(p[0], p[1], st[i][0])));
  const idx = [];
  for (let i = 0; i < st.length - 1; i++)
   for (let j = 0; j < n; j++) {
    const a = i * n + j;
    const b = i * n + ((j + 1) % n);
    idx.push(a, b, a + n, b, b + n, a + n);
   }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  const cp = [];
  const cn2 = [];
  for (const [i, dir] of [[0, -1], [st.length - 1, 1]]) {
   const c = [0, (st[i][2] + st[i][3]) / 2, st[i][0]];
   for (let j = 0; j < n; j++) {
    const p = rings[i][j];
    const q = rings[i][(j + 1) % n];
    const tri = dir > 0 ? [c, [p[0], p[1], c[2]], [q[0], q[1], c[2]]] : [c, [q[0], q[1], c[2]], [p[0], p[1], c[2]]];
    for (const v of tri) {
     cp.push(...v);
     cn2.push(0, 0, dir);
    }
   }
  }
  const cg = new THREE.BufferGeometry();
  cg.setAttribute('position', new THREE.Float32BufferAttribute(cp, 3));
  cg.setAttribute('normal', new THREE.Float32BufferAttribute(cn2, 3));
  return [g, cg];
 };
 const lin = c => c.map(x => x ** 2.2);
 const mix = (a, b, t) => a.map((x, i) => lerp(x, b[i], t));
 const R = 0.11;
 const hwAt = t => (at(B.body, t, 2) * W) / 2;
 /* the body flank x at height y (the loft's own side lines: tucked sill, belly at mid height, shoulder), so wheels, arches, seams and lamps sit on the surface */
 const flankX = (t, y) => {
  const hw = hwAt(t);
  const y0 = at(B.body, t, 3);
  const y1 = top(t);
  const ym = (y0 + y1) / 2;
  const a = y0 + R;
  const b = y1 - R;
  if (y <= a) return hw * (1 - B.tuck);
  if (y <= ym) return lerp(hw * (1 - B.tuck), hw, (y - a) / (ym - a));
  if (y <= b) return lerp(hw, hw * (1 - B.shoulder), (y - ym) / (b - ym));
  return hw * (1 - B.shoulder);
 };
 /* body: paint, slush creeping up the lower body (more at the rear, where the spray lands), a dark underside, and the arches' dark wells under it */
 const bodyL = loft(B.body.map(s => [Z(s[0]), (s[2] * W) / 2 * (1 - B.tuck), s[3], s[1], R, (s[2] * W) / 2 * (1 - B.shoulder), (s[2] * W) / 2]));
 const pl = lin(paint);
 const sl = lin(kit.slush);
 const ul = lin(kit.under);
 const sill = Math.min(...B.body.map(s => s[3]));
 const dirt = (g, c0, under = false) => {
  const P = g.attributes.position;
  const col = new Float32Array(P.count * 3);
  for (let i = 0; i < P.count; i++) {
   const rear = clamp(1 - (P.getZ(i) / L + 0.5) * 1.4, 0, 1);
   const f = clamp(1 - (P.getY(i) - 0.24) / (0.2 + 0.14 * rear), 0, 1) * 0.9;
   const c = mix(c0, sl, f);
   col.set(under ? mix(c, ul, clamp((sill + 0.045 - P.getY(i)) / 0.03, 0, 1)) : c, i * 3);
  }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
 };
 for (const g of bodyL) {
  const pg = put(G, 'carpaint', g, { c: paint });
  dirt(pg, pl, true);
 }
 /* a dark shadow box between the wheels fills the gap under the sills */
 put(G, 'plain', box(W * 0.66, sill - 0.06, L * 0.62), { p: [0, 0.07, 0], c: kit.under });
 /* glasshouse: dark tinted loft from the beltline whose sides lean in (cab columns: t, roof y, half width at the belt, half width at the roof, as shares of W / 2); a painted roof slab and B pillars over it; the van's cargo part is painted sheet metal */
 const cab = B.cab.map(s => [Z(s[0]), (s[2] * W) / 2, top(s[0]) - 0.05, s[1], 0.1, (s[3] * W) / 2]);
 const blank = B.blank ?? 0;
 if (blank) for (const g of loft(cab.slice(0, blank))) dirt(put(G, 'carpaint', g, { c: paint }), pl);
 for (const g of loft(cab.slice(Math.max(0, blank - 1)))) put(G, 'carglass', g, { c: kit.glass });
 const [r0, r1] = B.roof;
 for (const g of loft(cab.slice(r0, r1 + 1).map(s => [s[0], s[5] + 0.012, s[3] - 0.045, s[3] + 0.004, 0.06]))) put(G, 'carpaint', g, { c: paint });
 const cabHW = t => (at(B.cab, t, 2) * W) / 2;
 const cabHT = t => (at(B.cab, t, 3) * W) / 2;
 const roofY = t => at(B.cab, t, 1);
 for (const t of B.pillars)
  for (const sd of [-1, 1]) {
   const h = roofY(t) - top(t) + 0.02;
   const lean = Math.atan2(cabHW(t) - cabHT(t), roofY(t) - top(t) + 0.05);
   put(G, 'carpaint', box(0.024, h, 0.07), { p: [sd * (cabHW(t) - 0.002 - (cabHW(t) - cabHT(t)) * 0.08), top(t) - 0.04, Z(t)], rz: sd * lean, c: paint });
  }
 /* wheels: tyre tucked just under the flank, a rim disc, and a dark arch round it (a disc on the flank, cut off at the sill) */
 const WR = B.wr ?? kit.wheel.r;
 const WW = B.ww ?? kit.wheel.w;
 for (const t of B.wheelT)
  for (const sd of [-1, 1]) {
   const fx = flankX(t, WR);
   const xo = sd * (fx + 0.012);
   put(G, 'plain', new THREE.CylinderGeometry(WR, WR, WW, D.tyre), { p: [xo - (sd * WW) / 2, WR, Z(t)], rz: Math.PI / 2, c: [0.035, 0.035, 0.038] });
   put(G, 'carmetal', new THREE.CircleGeometry(WR * 0.6, D.rim), { p: [xo + sd * 0.003, WR, Z(t)], ry: (sd * Math.PI) / 2, c: kit.wheel.rim });
   const ra = WR + kit.wheel.arch;
   const cut = Math.asin(clamp((WR - at(B.body, t, 3)) / ra, 0, 1));
   put(G, 'plain', new THREE.CircleGeometry(ra, D.arch, -cut, Math.PI + 2 * cut), { p: [sd * (fx + 0.004), WR, Z(t)], ry: (sd * Math.PI) / 2, c: [0.015, 0.015, 0.017] });
  }
 /* lights: head (front +z) and tail (rear), lit cars (parked with the lights on) emit at night, the rest keep a faint tail glow; plates and a dark lower valance */
 const LT = kit.lights;
 const tl = lit ? LT.tailOn : LT.tailOff;
 const hl = lit ? LT.headOn : LT.headOff;
 for (const sd of [-1, 1]) {
  put(G, 'carhead', box(0.3, 0.1, 0.06), { p: [sd * W * 0.31, top(0.972) - 0.2, Z(0.972)], c: hl });
  put(G, 'cartail', box(0.34, 0.1, 0.06), { p: [sd * W * 0.32, top(0.028) - 0.22, Z(0.028)], c: tl });
 }
 const ptop = (t, d) => ({ p: [0, 0.34, Z(t) + d], c: [0.88, 0.88, 0.84] });
 put(G, 'plain', box(0.52, 0.11, 0.02), ptop(1, 0.0));
 put(G, 'plain', box(0.52, 0.11, 0.02), ptop(0, -0.02));
 put(G, 'plain', box(hwAt(0.997) * 1.8, 0.14, 0.05), { p: [0, 0.38, Z(0.997)], c: kit.plastic });
 put(G, 'plain', box(hwAt(0.003) * 1.8, 0.14, 0.05), { p: [0, 0.32, Z(0.003)], c: kit.plastic });
 /* mirrors on stalks at the windscreen foot, door seams and handles on both flanks */
 const mt = B.mirrorT;
 for (const sd of [-1, 1]) {
  put(G, 'carpaint', box(0.12, 0.09, 0.2), { p: [sd * (cabHW(mt) + 0.06), top(mt) + 0.05, Z(mt)], c: paint });
  const y1 = top(0.5) - 0.07;
  const hw = flankX(0.5, 0.6);
  if (D.seams) for (const t of [B.cab[0][0] + 0.04, (B.cab[B.cab.length - 1][0] + B.cab[0][0]) / 2, B.cab[B.cab.length - 1][0] + 0.03].map(x => clamp(x, 0.08, 0.92))) {
   put(G, 'plain', box(0.01, y1 - 0.4, 0.014), { p: [sd * (hw + 0.002), 0.4, Z(t)], c: [0.03, 0.03, 0.035] });
   put(G, 'plain', box(0.02, 0.025, 0.16), { p: [sd * (hw + 0.004), y1 - 0.1, Z(t) - 0.12], c: [0.04, 0.04, 0.045] });
  }
 }
 /* snow caps: soft ellipsoids on the roof, bonnet and boot, pitched to the surface under them (the same tables as the loft); state (carKit.json states) = long-parked 'capped' (deep, plus a patch on the windscreen) or 'dusted' (thin, with a windrow on the road side) */
 const S = B.snow;
 const ST = state ? kit.states[state] : null;
 const kT = ST?.thick ?? 1;
 const kW = ST?.wide ?? 1;
 const kL = ST?.long ?? 1;
 const pitch = (f, t) => -Math.atan2(f(t + 0.01) - f(t - 0.01), 0.02 * L);
 const cap = (t, hl2, y, hw, th, f) => put(G, 'rsnow', ball(1, D.snow[0], D.snow[1]), { p: [0, y, Z(t)], rx: pitch(f, t), s: [hw * kW, th * kT, hl2 * L * kL] });
 cap(S.roof[0], S.roof[1], roofY(S.roof[0]) + 0.005, cabHT(S.roof[0]) * 0.88, 0.05, roofY);
 cap(S.hood[0], S.hood[1], top(S.hood[0]) - 0.005, (W / 2) * 0.72, 0.05, top);
 if (S.boot) cap(S.boot[0], S.boot[1], top(S.boot[0]) - 0.005, (W / 2) * 0.7, 0.045, top);
 if (ST?.screen) {
  /* the windscreen is the last slope of the glasshouse (front, +z): a flat ellipsoid lying on it */
  const c1 = B.cab[B.cab.length - 2];
  const c2 = B.cab[B.cab.length - 1];
  const sl2 = Math.atan2(c1[1] - c2[1], (c2[0] - c1[0]) * L);
  const tm = (c1[0] + c2[0]) / 2;
  put(G, 'rsnow', ball(1, 8, 5), { p: [0, (c1[1] + c2[1]) / 2 + 0.02, Z(tm)], rx: sl2, s: [((cabHW(tm) + cabHT(tm)) / 2) * ST.screen.w, ST.screen.th, ((c2[0] - c1[0]) * L * ST.screen.len) / Math.cos(sl2) / 2] });
 }
 if (ST?.windrow) {
  /* the brushed-off snow: a low, lumpy, grey ridge along the kerb side (local +x), overlapping balls of uneven size and height with ragged ends */
  const w = ST.windrow;
  const h = i => ((Math.sin(i * 12.9898 + vi * 4.1) * 43758.5453) % 1 + 1) % 1;
  for (let i = 0; i < w.lumps; i++) {
   const t = (i + 0.5) / w.lumps;
   const edge = Math.sin(t * Math.PI) ** 0.6;
   const r = w.w * (0.55 + 0.7 * h(i)) * (0.4 + 0.6 * edge);
   put(G, 'plain', ball(1, 5, 3), { p: [W / 2 + w.off + (h(i + 9) - 0.5) * w.wobble, 0.01, (t - 0.5) * L * w.len + (h(i + 5) - 0.5) * 0.3], s: [r, w.h * (0.5 + 0.8 * h(i + 3)) * (0.4 + 0.6 * edge), (L * w.len) / w.lumps * 0.75], c: w.colour });
  }
 }
 return fin(G);
}
