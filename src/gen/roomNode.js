/*
 * roomNode - interior mapping for the lit windows of the modern styles ('wroom' material key, propmats.js).
 * Technique: interior mapping (J. van Dongen, "Interior Mapping: A new technique for rendering realistic buildings", CGI 2008), the ray-box variant the
 * "cubemap-free" implementations use: the eye ray is cast through the window into a box room (back wall, side walls, floor, ceiling) and shaded procedurally.
 * No texture: per-window hash -> depth 3-5 m, wall tint, a ceiling lamp, desk / cabinet silhouettes, a monitor glow, optional side curtains and a pulled blind.
 *
 * Geometry contract (buildingMods.js roomQuad): the quad's uv is window-local, packed so one attribute carries everything the shader needs:
 *   uv.x = 16 * round(4 w) + 1 + x   (x = metres from the pane's left edge, rescaled to the packed width)
 *   uv.y = 16 * (mode + 8 * round(4 h)) + 1 + y   (y = metres from the pane's bottom; mode 0..6 = blind share in eighths, 7 = shop front)
 * The window id (a room seed) comes from the quantised vertex colour (one colour per window / zone, so a lit zone shows one room style).
 * Vertex colour = glow colour x brightness x R.enc (see buildingMods encLit); the emissive intensity (townLight: 2.4 on / 0 off) stays the on/off switch.
 * Raster only (Live / editor): the path tracer reads the plain emissive, main.js cardMats swaps in a flat warm fallback for it.
 */
import { materialEmissive, vertexColor, uv, vec2, positionWorld, normalWorld, cameraPosition, vec3, float, floor, fract, dot, mix, smoothstep, min, max, abs, sin, step, select, exp, length, pow, reflect } from 'three/tsl';

export const roomEmissive = R => {
 const q = vertexColor().rgb.mul(2000).add(0.5).floor();
 const seed = fract(sin(dot(q, vec3(12.9898, 78.233, 37.719))).mul(43758.5453));
 const H = k => fract(sin(seed.mul(127.1).add(k * 37.7)).mul(43758.5453));
 const glow = vertexColor().rgb.mul(1 / R.enc);
 /* unpack the window-local uv */
 const ex = uv().x;
 const ey = uv().y;
 const wq = floor(ex.div(16));
 const w = wq.div(4);
 const xm = ex.sub(wq.mul(16)).sub(1);
 const pk = floor(ey.div(16));
 const hq = floor(pk.div(8));
 const mode = pk.sub(hq.mul(8));
 const h = hq.div(4);
 const ym = ey.sub(pk.mul(16)).sub(1);
 const shop = step(6.5, mode);
 /* eye ray into the room, in the window's frame (x right along the wall, y up, z out of the wall) */
 const n = normalWorld.normalize();
 const V = cameraPosition.sub(positionWorld);
 const dx = dot(V, vec3(n.z, 0, n.x.negate())).negate();
 const dy = V.y.negate();
 const dz = min(dot(V, n).negate(), -0.03);
 const sg = v => select(abs(v).lessThan(1e-4), float(1e-4), v);
 const D = mix(R.depth[0], R.depth[1], H(1));
 const tx = select(dx.greaterThan(0), w.sub(xm).div(sg(dx)), xm.negate().div(sg(dx)));
 const ty = select(dy.greaterThan(0), h.sub(ym).div(sg(dy)), ym.negate().div(sg(dy)));
 const tz = D.negate().div(dz);
 const t = min(min(tx, ty), tz);
 const hx = xm.add(dx.mul(t));
 const hy = ym.add(dy.mul(t));
 const hz = dz.mul(t);
 const isBack = step(tz.sub(0.0001), min(tx, ty));
 const isSide = (float(1).sub(isBack)).mul(step(tx, ty));
 const isFlat = float(1).sub(isBack).sub(isSide);
 const isCeil = isFlat.mul(step(0.0, dy));
 /* surface albedo: a pastel wall tint per room, darker carpet, near-white ceiling */
 const grey = vec3(R.tint[0] + (R.tint[1] - R.tint[0]) * 0.5);
 const tintRaw = vec3(H(4), H(5), H(6)).mul(R.tint[1] - R.tint[0]).add(R.tint[0]);
 const tint = mix(grey, tintRaw, R.sat);
 const floorC = tint.mul(R.floorK ?? 0.4);
 const ceilC = tint.mul(R.ceilK ?? 0.85);
 let alb = mix(tint, tint.mul(R.sideDim ?? 0.85), isSide);
 alb = mix(alb, mix(floorC, ceilC, isCeil), isFlat);
 /* a ceiling lamp: light falls off from it; its own disc (or strip) shows on the ceiling */
 const lx = w.mul(H(2).mul(0.4).add(0.3));
 const lz = D.mul(H(3).mul(0.4).add(0.3).negate());
 const dl = length(vec3(hx.sub(lx), hy.sub(h.sub(0.03)), hz.sub(lz)));
 const lit = float(R.ambient).add(float(R.lamp).div(dl.mul(dl).mul(0.3).add(1)));
 const strip = step(0.5, H(8));
 const lampMask = isCeil.mul(select(strip.greaterThan(0.5), step(abs(hx.sub(lx)), 0.7).mul(step(abs(hz.sub(lz)), 0.1)), step(length(vec3(hx.sub(lx), 0, hz.sub(lz))), 0.3)));
 /* back-wall furniture: a cabinet, a desk with a monitor, a picture; silhouettes darken the wall, the monitor glows cool */
 const fur = step(H(11), R.furniture).mul(isBack).mul(float(1).sub(shop));
 const bx = hx.div(w);
 const ca = H(12).mul(0.45);
 const cabinet = step(ca, bx).mul(step(bx, ca.add(H(13).mul(0.2).add(0.18)))).mul(step(hy, H(14).mul(0.9).add(1.0)));
 const da = H(15).mul(0.2).add(0.45);
 const desk = step(da, bx).mul(step(bx, 0.95)).mul(step(hy, 0.78));
 const mon = step(H(16), 0.55).mul(step(da.add(0.1), bx)).mul(step(bx, da.add(0.1 + 0.18 / 1.5 * 1.5))).mul(step(0.8, hy)).mul(step(hy, 1.2)).mul(isBack);
 const picture = step(H(17), 0.4).mul(step(0.55, bx)).mul(step(bx, 0.55 + 0.15)).mul(step(1.4, hy)).mul(step(hy, 1.9)).mul(isBack);
 const dark = max(cabinet, desk).mul(fur);
 alb = alb.mul(float(1).sub(dark.mul(0.78))).mul(float(1).sub(picture.mul(fur).mul(0.5)));
 /* shop interiors: shelving bands on the back wall */
 const shelf = shop.mul(isBack).mul(step(0.5, fract(hy.mul(1.6)))).mul(step(0.15, bx)).mul(step(bx, 0.85));
 alb = alb.mul(float(1).sub(shelf.mul(0.45)));
 let col = alb.mul(glow).mul(lit);
 col = col.add(glow.mul(lampMask).mul(R.lampDisc));
 col = col.add(vec3(0.45, 0.7, 1.0).mul(mon).mul(fur).mul(0.9));
 col = col.mul(mix(1.0, R.shopGain, shop));
 /* mid-depth silhouette plane (R.sil): a 2D cut-out standing at a hashed depth, hit before the back wall; offices get a desk with a partition, flats a sofa with a floor lamp (its shade glows) */
 const sil = R.sil;
 if (sil) {
  const dp = D.mul(H(40).mul(sil.depth[1] - sil.depth[0]).add(sil.depth[0]));
  const tp = dp.negate().div(dz);
  const pxn = xm.add(dx.mul(tp)).div(w);
  const py = ym.add(dy.mul(tp));
  const inFront = step(tp, t).mul(step(0, tp)).mul(float(1).sub(shop));
  const office = step(0.5, H(41));
  const a0 = H(42).mul(0.5).add(0.08);
  const desk = step(a0, pxn).mul(step(pxn, a0.add(H(43).mul(0.2).add(0.28)))).mul(step(py, 0.76));
  const part = step(a0.add(0.45), pxn).mul(step(pxn, a0.add(0.47))).mul(step(py, 1.4));
  const sofa = step(a0, pxn).mul(step(pxn, a0.add(0.32))).mul(step(py, 0.5).add(step(py, 0.85).mul(step(pxn, a0.add(0.07)))).min(1));
  const lampX = a0.add(0.4);
  const pole = step(abs(pxn.sub(lampX)), 0.008).mul(step(py, 1.45));
  const shade = step(length(vec2(pxn.sub(lampX).mul(w), py.sub(1.55))), 0.2);
  const shp = mix(max(sofa, pole), max(desk, part), office);
  const silM = inFront.mul(shp.max(shade.mul(float(1).sub(office))));
  col = mix(col, col.mul(sil.dark), silM.mul(float(1).sub(shade.mul(float(1).sub(office)))).mul(0.9));
  col = col.add(glow.mul(shade).mul(float(1).sub(office)).mul(inFront).mul(sil.lamp));
 }
 /* side curtains (fold ripples) and a pulled blind (slats): both sit on the window plane */
 const u01 = xm.div(w);
 const edge = min(u01, float(1).sub(u01));
 const cw = H(21).mul(0.15).add(0.12);
 const cMask = step(H(20), R.curtain).mul(step(edge, cw)).mul(float(1).sub(shop));
 const cTint = mix(vec3(0.7), vec3(H(22), H(23), H(24)).mul(0.5).add(0.5), 0.6);
 const curtain = cTint.mul(glow).mul(sin(xm.mul(38)).mul(0.2).add(0.72)).mul(0.6);
 col = mix(col, curtain, cMask.mul(0.92));
 const bMask = step(float(1).sub(mode.div(8)), ym.div(h)).mul(step(mode, 6.5));
 const slats = step(0.4, fract(ym.mul(22))).mul(0.3).add(0.7);
 col = mix(col, glow.mul(vec3(0.88, 0.84, 0.76)).mul(slats).mul(0.5), bMask.mul(0.95));
 /* frame vignette (the pane edge sits in shade), then a soft shoulder so a bright lamp never clips to flat white */
 const vin = smoothstep(0.0, 0.12, edge).mul(0.25).add(0.75);
 col = col.mul(vin).mul(R.gain);
 /* per-room exposure (a dim lamp next to a bright one) and a deeper room reads darker toward the back; the glass reflects the sky at grazing angles (fresnel), so lit panes lose depth there too */
 const ex2 = mix(float(R.expo[0]), float(R.expo[1]), H(30));
 /* distance: the room detail averages out (pull toward the room's mean tone, glow-coloured) and the exposure drops, so far panes read as a mid warm tone and not white blocks */
 const far = smoothstep(R.far.near, R.far.far, length(V));
 const avg = glow.mul(grey).mul(float(R.ambient).add(float(R.lamp).mul(0.25))).mul(R.far.avg);
 col = mix(col, avg, far.mul(R.far.flat)).mul(mix(float(1), float(R.far.gain), far));
 col = col.mul(ex2).mul(float(1).sub(isBack.mul(R.backDim)));
 const rf = glassFresnel(R, n, V);
 col = mix(col, col.mul(0.35).add(skyOf(R, n, V).mul(R.reflect)), rf);
 col = vec3(1).sub(exp(col.negate()));
 return col.mul(materialEmissive.r.div(R.on));
};

/* glass reflection shared by the lit and dark panes: schlick fresnel from the eye angle (f0 = head-on reflectance), and a sky colour looked up along the mirrored eye ray (zenith / horizon / ground,
   dimmed at night by the shared night uniform R.night) */
const glassFresnel = (R, n, V) => {
 const c = float(1).sub(abs(dot(V.normalize(), n)));
 return float(R.f0).add(float(1).sub(R.f0).mul(pow(c, float(R.fresnelPow))));
};
const skyOf = (R, n, V, off) => {
 let r = reflect(V.normalize().negate(), n);
 /* off = per-pane wobble of the mirrored ray (vec3, glass.wave): the sky and the neighbours break up across panels */
 if (off) r = r.add(off).normalize();
 const up = r.y.clamp(0, 1);
 const sky = mix(vec3(...R.sky.horizon), vec3(...R.sky.zenith), pow(up, float(0.6)));
 const g = vec3(...R.sky.ground);
 const col = mix(g, sky, smoothstep(-0.05, 0.1, r.y));
 return col.mul(mix(float(1), float(R.sky.night), R.night));
};

/*
 * darkEmissive - the unlit panes of the modern styles ('wdark' material key). Same window-local uv packing as roomEmissive (mode 0..6 = pulled blind share in eighths); the colour attribute is the glass tint and the room seed.
 * An unlit room is still a room: the eye ray is cast into the same kind of box (back wall, side walls, floor, ceiling) and shaded by dim daylight (ambient falling off with depth, so the far wall is darker),
 * with a per-window tint, depth, curtain / blind and the odd furniture shape. The fresnel term (schlick) then blends in a sky reflection that dominates at grazing angles, with a per-pane gradient so neighbouring panes do not mirror alike.
 * All numbers come from modernLook.json `dark`. Emissive is plain (reflection + daylit room), switched down by the night uniform, so the Live G-buffer keeps it as emissive.
 */
export const darkEmissive = R => {
 const q = vertexColor().rgb.mul(2000).add(0.5).floor();
 const seed = fract(sin(dot(q, vec3(12.9898, 78.233, 37.719))).mul(43758.5453));
 const H = k => fract(sin(seed.mul(127.1).add(k * 37.7)).mul(43758.5453));
 const ex = uv().x;
 const ey = uv().y;
 const wq = floor(ex.div(16));
 const w = wq.div(4);
 const xm = ex.sub(wq.mul(16)).sub(1);
 const pk = floor(ey.div(16));
 const hq = floor(pk.div(8));
 const mode = pk.sub(hq.mul(8));
 const h = hq.div(4);
 const ym = ey.sub(pk.mul(16)).sub(1);
 const n = normalWorld.normalize();
 const V = cameraPosition.sub(positionWorld);
 const dx = dot(V, vec3(n.z, 0, n.x.negate())).negate();
 const dy = V.y.negate();
 const dz = min(dot(V, n).negate(), -0.03);
 const sg = v => select(abs(v).lessThan(1e-4), float(1e-4), v);
 const D = mix(R.depth[0], R.depth[1], H(1));
 const tx = select(dx.greaterThan(0), w.sub(xm).div(sg(dx)), xm.negate().div(sg(dx)));
 const ty = select(dy.greaterThan(0), h.sub(ym).div(sg(dy)), ym.negate().div(sg(dy)));
 const tz = D.negate().div(dz);
 const t = min(min(tx, ty), tz);
 const hx = xm.add(dx.mul(t));
 const hy = ym.add(dy.mul(t));
 const hz = dz.mul(t);
 const isBack = step(tz.sub(0.0001), min(tx, ty));
 const isSide = float(1).sub(isBack).mul(step(tx, ty));
 const isFlat = float(1).sub(isBack).sub(isSide);
 const isCeil = isFlat.mul(step(0.0, dy));
 const grey = vec3(R.tint[0] + (R.tint[1] - R.tint[0]) * 0.5);
 const tintRaw = vec3(H(4), H(5), H(6)).mul(R.tint[1] - R.tint[0]).add(R.tint[0]);
 const tint = mix(grey, tintRaw, R.sat);
 let alb = mix(tint, tint.mul(R.sideDim ?? 0.85), isSide);
 alb = mix(alb, mix(tint.mul(R.floorK ?? 0.4), tint.mul(R.ceilK ?? 0.85), isCeil), isFlat);
 /* a back-wall cabinet / bookcase silhouette on some rooms */
 const bx = hx.div(w);
 const ca = H(12).mul(0.45);
 const cab = isBack.mul(step(H(11), R.furniture)).mul(step(ca, bx)).mul(step(bx, ca.add(H(13).mul(0.2).add(0.18)))).mul(step(hy, H(14).mul(0.9).add(1.0)));
 alb = alb.mul(float(1).sub(cab.mul(0.7)));
 /* dim daylight in the room: window light falls off with depth into the room, and the ceiling stays dark */
 const lit = float(R.ambient).mul(exp(hz.mul(R.falloff))).mul(float(1).sub(isCeil.mul(R.ceilDark ?? 0.4)));
 let room = alb.mul(lit);
 /* a curtain on one or both sides (fold ripples) or a pulled blind (slats), pale and lit by the day */
 const u01 = xm.div(w);
 const edge = min(u01, float(1).sub(u01));
 const cw = H(21).mul(0.15).add(0.12);
 const cMask = step(H(20), R.curtain).mul(step(edge, cw));
 const cTint = mix(vec3(0.7), vec3(H(22), H(23), H(24)).mul(0.5).add(0.5), 0.6);
 room = mix(room, cTint.mul(sin(xm.mul(38)).mul(0.2).add(0.72)).mul(R.ambient * 1.5), cMask.mul(0.92));
 const bMask = step(float(1).sub(mode.div(8)), ym.div(h)).mul(step(mode, 6.5)).mul(step(0.5, mode));
 const slats = step(0.4, fract(ym.mul(22))).mul(0.3).add(0.7);
 room = mix(room, vec3(0.88, 0.84, 0.76).mul(slats).mul(R.blindLevel), bMask.mul(0.95));
 const day = float(1).sub(R.night);
 room = room.mul(mix(float(R.nightRoom), float(1), day)).mul(R.roomGain);
 /* sky reflection: fresnel, a per-pane vertical gradient (the panes are never quite coplanar), a darker pane every now and then */
 const f = glassFresnel(R, n, V);
 const tilt = ym.div(h).sub(0.5).mul(H(30).mul(2).sub(1)).mul(R.tilt).add(1);
 const hg = float(1).sub(positionWorld.y.div(R.gradH).clamp(0, 1).mul(R.grad));
 /* per-pane normal waviness + a plane tilt across the pane, and neighbouring blocks (glass.bld: dark silhouettes by azimuth cell below a hashed height) in the mirrored view */
 const GW = R.wave ?? 0;
 const off = vec3(H(32).sub(0.5).add(xm.div(w).sub(0.5).mul(H(33).sub(0.5))), H(34).sub(0.5).add(ym.div(h).sub(0.5).mul(H(35).sub(0.5))).mul(0.6), H(36).sub(0.5)).mul(GW);
 let skyC = skyOf(R, n, V, off);
 if (R.bld) {
  const rr = reflect(V.normalize().negate(), n).add(off);
  const az = rr.x.div(rr.z.abs().add(0.3)).mul(R.bld.cells);
  const cell = floor(az);
  const bh = fract(sin(cell.mul(12.9898).add(4.1)).mul(43758.5453)).mul(R.bld.h[1] - R.bld.h[0]).add(R.bld.h[0]);
  const has = step(fract(sin(cell.mul(78.233).add(1.7)).mul(43758.5453)), R.bld.share);
  skyC = mix(skyC, skyC.mul(R.bld.dark), has.mul(step(rr.y, bh)).mul(step(-0.05, rr.y)));
 }
 const refl = skyC.mul(tilt).mul(hg).mul(mix(float(1), float(R.dimPane), step(H(31), R.dimOdds)));
 /* dusk curtain glass mirrors the sky: a reflectance floor (R.mirror) so the sky / neighbour gradient shows at street angles, not only at grazing ones */
 return mix(room, refl.mul(R.skyGain ?? 1), f.max(R.mirror ?? 0)).mul(R.gain);
};

/*
 * shopEmissive - interior mapping of the shop glazing ('wshop' material key). Same window-local uv / colour-seed contract as roomEmissive; the uv.y mode slot carries the shop type (0..3 = open, 4..7 = the same
 * type closed: dim, only a security light). A deeper box (R.types[i].depth), even cool or warm ceiling light with strip fittings, a tiled floor, back / side wall shelving rows (hashed cell id: goods boxes, gaps),
 * a counter (front + top plane) and display silhouettes near the glass; grazing angles darken and pick up a little sky (the glass reflection).
 * Per-type numbers (shelf density, counter, display, depth, gain) come from modernLook.json `shop.types`; the light colour is the vertex colour. Raster only: the tracer gets the flat fallback (main.js cardMats, userData.room).
 */
export const shopEmissive = R => {
 const q = vertexColor().rgb.mul(2000).add(0.5).floor();
 const seed = fract(sin(dot(q, vec3(12.9898, 78.233, 37.719))).mul(43758.5453));
 const H = k => fract(sin(seed.mul(127.1).add(k * 37.7)).mul(43758.5453));
 const Hc = (c, k) => fract(sin(dot(c, vec2(127.1, 311.7)).add(seed.mul(17.3)).add(k * 41.3)).mul(43758.5453));
 const glow = vertexColor().rgb.mul(1 / R.enc);
 const ex = uv().x;
 const ey = uv().y;
 const wq = floor(ex.div(16));
 const w = wq.div(4);
 const xm = ex.sub(wq.mul(16)).sub(1);
 const pk = floor(ey.div(16));
 const hq = floor(pk.div(8));
 const mode = pk.sub(hq.mul(8));
 const h = hq.div(4);
 const ym = ey.sub(pk.mul(16)).sub(1);
 const closed = step(3.5, mode);
 const ti = mode.sub(closed.mul(4));
 const byType = key => {
  const T = R.types.map(x => ({ ...x, d0: x.d[0], d1: x.d[1] }));
  const pick = c => {
   const v = i => (c < 0 ? T[i][key] : T[i][key][c]);
   let r = float(v(T.length - 1));
   for (let i = T.length - 2; i >= 0; i--) r = select(ti.lessThan(float(i + 0.5)), float(v(i)), r);
   return r;
  };
  return Array.isArray(T[0][key]) ? vec3(pick(0), pick(1), pick(2)) : pick(-1);
 };
 const n = normalWorld.normalize();
 const V = cameraPosition.sub(positionWorld);
 /* x axis from the uv gradient (direction AND uv-per-metre scale) instead of an assumed (n.z, 0, -n.x): a wrong sign or scale there mirrors / bends the whole box. The pane is vertical, so only the horizontal part of the position derivatives carries uv.x */
 const pdx = positionWorld.dFdx().mul(vec3(1, 0, 1));
 const pdy = positionWorld.dFdy().mul(vec3(1, 0, 1));
 const gux = ex.dFdx();
 const guy = ex.dFdy();
 const Pu = pdx.mul(gux).add(pdy.mul(guy)).div(gux.mul(gux).add(guy.mul(guy)).max(1e-12));
 const dx = dot(V, Pu).div(dot(Pu, Pu).max(1e-12)).negate();
 const dy = V.y.negate();
 const dz = min(dot(V, n).negate(), -0.03);
 const sg = v => select(abs(v).lessThan(1e-4), float(1e-4), v);
 const D = mix(byType('d0'), byType('d1'), H(1));
 const tx = select(dx.greaterThan(0), w.sub(xm).div(sg(dx)), xm.negate().div(sg(dx)));
 const ty = select(dy.greaterThan(0), h.add(0.3).sub(ym).div(sg(dy)), ym.negate().div(sg(dy)));
 const tz = D.negate().div(dz);
 const t = min(min(tx, ty), tz);
 const hx = xm.add(dx.mul(t));
 const hy = ym.add(dy.mul(t));
 const hz = dz.mul(t);
 const isBack = step(tz.sub(0.0001), min(tx, ty));
 const isSide = float(1).sub(isBack).mul(step(tx, ty));
 const isFlat = float(1).sub(isBack).sub(isSide);
 const isCeil = isFlat.mul(step(0.0, dy));
 const isFloor = isFlat.sub(isCeil);
 /* shelving: rows 0.42 m apart, a plank band, goods boxes per 0.22 m cell (density per type, hashed colour and height), only up to 2.1 m and clear of the wall corners */
 const shelves = (a, v, span) => {
  const rh = R.rowH ?? 0.42;
  const gcell = R.goodsCell ?? 0.22;
  const row = floor(v.div(rh));
  const cell = vec2(floor(a.div(gcell)), row);
  const plank = step(fract(v.div(rh)), 0.1);
  const SL0 = R.slot || { gap: 0.2, empty: 0.15 };
  const sx0 = fract(a.div(gcell));
  const goods = step(Hc(cell, 1), byType('shelf')).mul(float(1).sub(plank)).mul(step(fract(v.div(rh)), float(0.3).add(Hc(cell, 2).mul(0.5)))).mul(step(SL0.gap / 2, sx0).mul(step(sx0, 1 - SL0.gap / 2))).mul(step(SL0.empty, Hc(cell, 11)));
  const rc = vec3(Hc(cell, 3), Hc(cell, 4), Hc(cell, 5));
  const mn = min(min(rc.x, rc.y), rc.z);
  const mx = max(max(rc.x, rc.y), rc.z);
  let gc = rc.sub(mn).div(mx.sub(mn).add(0.05)).mul(float(R.goodsSat)).add(float(1).sub(R.goodsSat).mul(R.goodsLum ?? 0.6)).mul(Hc(cell, 9).mul(0.4).add(0.6));
  /* R.goodsPal: a palette of product colours (tins, packs, bottles, boxes) picked per cell, each a little brighter or darker, instead of the near-grey tint */
  if (R.goodsPal) {
   const np = R.goodsPal.length;
   /* product colour per group of R.goodsGroup cells (a row of the same pack), brightness and height per cell */
   const grp = vec2(floor(a.div(gcell * (R.goodsGroup ?? 3))), row);
   const pi = floor(Hc(grp, 3).mul(np));
   let pc = vec3(...R.goodsPal[np - 1]);
   for (let k = np - 2; k >= 0; k--) pc = select(pi.lessThan(float(k + 0.5)), vec3(...R.goodsPal[k]), pc);
   gc = pc.mul(Hc(cell, 9).mul(R.goodsVar ?? 0.7).add(1 - (R.goodsVar ?? 0.7) * 0.5));
   /* R.item { top, base, edge, label, labelP, labelCol }: per-item shading - a lit top, a darker base, darker side edges, and on labelP of the items a pale label stripe at mid height */
   if (R.item) {
    const I = R.item;
    const ht = float(0.35).add(Hc(cell, 2).mul(0.6));
    const iy = fract(v.div(rh)).div(ht).clamp(0, 1);
    const ix = fract(a.div(gcell));
    let sh = float(1).sub(float(I.base).mul(float(1).sub(iy).pow(2)));
    sh = sh.add(float(I.top).mul(step(0.82, iy)));
    sh = sh.mul(float(1).sub(float(I.edge).mul(float(1).sub(step(0.1, ix).mul(step(ix, 0.9))))));
    const lab = step(Hc(cell, 6), float(I.labelP)).mul(step(0.3, iy)).mul(step(iy, 0.62)).mul(step(0.1, ix)).mul(step(ix, 0.9));
    gc = mix(gc.mul(sh), vec3(...I.labelCol).mul(sh), lab.mul(0.85));
   }
  }
  gc = gc.mul(R.goodsGain ?? 1);
  /* R.slot { gap, empty, depth, shadow }: a gap between items (share of a cell), empty slots (share), a per-slot depth shade, and a dark band under each shelf plank above */
  const SL = R.slot || { gap: 0.2, empty: 0.15, depth: 0.45, shadow: 0.55 };
  const sx = fract(a.div(gcell));
  const gapM = step(SL.gap / 2, sx).mul(step(sx, 1 - SL.gap / 2));
  const emptyM = step(SL.empty, Hc(cell, 11));
  gc = gc.mul(float(1).sub(float(SL.depth).mul(Hc(cell, 12))));
  const gr = fract(v.div(rh));
  const topSh = float(1).sub(float(SL.shadow).mul(smoothstep(0.7, 1.0, gr)));
  gc = gc.mul(topSh);
  const zone = step(0.0, v).mul(step(v, 2.1)).mul(step(0.12, a)).mul(step(a, span.sub(0.12)));
  return { mask: zone, plank: plank.mul(zone), goods: goods.mul(zone), gc };
 };
 const bs = shelves(hx, hy, w);
 const ss = shelves(hz.negate(), hy, D);
 const wallC = byType('wall').mul(H(4).mul(0.2).add(0.9));
 let alb = mix(wallC, wallC.mul(0.88), isSide);
 /* R.boards: plank floor (stripes along the depth) instead of tiles; R.ceil: ceiling albedo (old shops: cream plaster) */
 const tile = R.boards ? step(0.08, fract(hx.div(0.16))) : step(0.25, fract(floor(hx.div(0.6)).add(floor(hz.div(0.6))).mul(0.5)));
 const floorC = byType('floor').mul(mix(float(0.65), float(1), tile));
 alb = mix(alb, mix(floorC, vec3(...(R.ceil || [0.92, 0.92, 0.92])), isCeil), isFlat);
 /* R.panel { h, col, groove }: wood wainscot on the back / side walls below h metres, vertical grooves every 0.3 m */
 if (R.panel) {
  const wa = isBack.mul(hx).add(isSide.mul(hz.negate()));
  const grv = step(0.9, fract(wa.div(0.3))).mul(R.panel.groove);
  alb = mix(alb, vec3(...R.panel.col).mul(float(1).sub(grv)), step(hy, R.panel.h).mul(float(1).sub(isFlat)));
 }
 const wallS = isBack.mul(bs.mask).add(isSide.mul(ss.mask));
 const goods = isBack.mul(bs.goods).add(isSide.mul(ss.goods).mul(R.sideShelves ?? 1));
 const plank = isBack.mul(bs.plank).add(isSide.mul(ss.plank));
 alb = mix(alb, wallC.mul(0.22), wallS.mul(R.shelfDark ?? 0.75));
 alb = mix(alb, mix(bs.gc, ss.gc, isSide), goods);
 alb = mix(alb, R.plank ? vec3(...R.plank) : byType('wall').mul(1.1), plank.mul(0.8));
 /* even ceiling light: a broad ambient plus strip fittings (rows along z every 1.6 m), a mild falloff with depth */
 const strip = isCeil.mul(step(abs(fract(hx.div(1.6)).sub(0.5)), 0.07)).mul(step(abs(fract(hz.div(1.8)).sub(0.5)), 0.32));
 let lit = float(R.ambient).add(float(R.lamp).mul(exp(hz.mul(R.fall ?? 0.16))).mul(hy.div(h.add(0.3)).clamp(0, 1).pow(R.vpow ?? 1).mul(R.vgrad ?? 0.6).add(1 - (R.vgrad ?? 0.6))));
 /* R.vgrad / vpow: how much the lamp light fades from the ceiling to the floor; R.slot / R.sideShelves: goods gaps, empty slots, depth shade, shelf shadow, side shelving on / off
 /* R.fall: depth falloff of the light (per m); R.pool { gain, rad, sp, spz }: warm downlight pools on the floor (and the wall tops) under a grid of ceiling fittings sp x spz m apart; R.back: extra darkening of the back wall */
 if (R.pool) {
  const px = fract(hx.div(R.pool.sp)).sub(0.5).mul(R.pool.sp);
  const pz = fract(hz.div(R.pool.spz)).sub(0.5).mul(R.pool.spz);
  const pd = px.mul(px).add(pz.mul(pz));
  lit = lit.add(float(R.pool.gain).mul(exp(pd.div(R.pool.rad * R.pool.rad).negate())).mul(isFloor).mul(exp(hz.mul(R.fall ?? 0.16))));
  lit = lit.add(float(R.pool.wash).mul(exp(hy.sub(h.add(0.3)).mul(2.2))).mul(float(1).sub(isFlat)).mul(exp(hz.mul(R.fall ?? 0.16))));
 }

 /* R.pendants { sp, drop, z, bright, rad, bulb }: hanging lamps every ~sp m across the window at depth fraction z: a light pool on whatever the eye ray hits, and the bare bulb with its halo where the ray passes it */
 const lampK = (px, nl) => floor(px.div(w.div(nl))).clamp(0, nl.sub(1));
 const nLamp = R.pendants ? max(float(1), floor(w.div(R.pendants.sp).add(0.5))) : float(1);
 const lampY = h.add(0.3).sub(R.pendants ? R.pendants.drop : 0);
 const lampZ = D.mul(R.pendants ? -R.pendants.z : 0);
 if (R.pendants) {
  const lx = lampK(hx, nLamp).add(0.5).mul(w.div(nLamp));
  const d2 = hx.sub(lx).pow(2).add(hy.sub(lampY).pow(2)).add(hz.sub(lampZ).pow(2));
  lit = lit.add(float(R.pendants.bright).mul(exp(d2.div(R.pendants.rad * R.pendants.rad).negate())));
 }
 /* counter (front plane z = -zc, top plane y = 1) and display silhouettes (plane z = -0.35): found by their own plane hits, kept when nearer than the room hit */
 const zc = D.mul(R.counterZ ?? 0.45);
 const cOn = step(0.5, byType('counter')).mul(step(0.3, H(7)));
 const cx0 = w.mul(0.12);
 const cx1 = w.mul(H(8).mul(0.15).add(0.62));
 const tcf = zc.negate().div(dz);
 const cfx = xm.add(dx.mul(tcf));
 const cfy = ym.add(dy.mul(tcf));
 const cFront = cOn.mul(step(tcf, t)).mul(step(0.0, tcf)).mul(step(cx0, cfx)).mul(step(cfx, cx1)).mul(step(0.0, cfy)).mul(step(cfy, 1.0));
 const tct = float(1).sub(ym).div(sg(dy));
 const ctx = xm.add(dx.mul(tct));
 const ctz = dz.mul(tct);
 const cTop = cOn.mul(step(0.0, tct)).mul(step(tct, t)).mul(step(1.0, ym)).mul(step(cx0, ctx)).mul(step(ctx, cx1)).mul(step(ctz, zc.negate())).mul(step(zc.negate().sub(0.6), ctz)).mul(float(1).sub(cFront));
 const cMask = max(cFront, cTop);
 /* R.till { w, h, off, screen, gain }: a till on the counter top (dark box with a lit screen) facing the street, found on the counter-front plane above the counter */
 let tillMask = float(0);
 let tillScr = float(0);
 if (R.till) {
  const tx0 = cx0.add(R.till.off);
  const tOnC = cOn.mul(step(tcf, t)).mul(step(0.0, tcf)).mul(step(tx0, cfx)).mul(step(cfx, tx0.add(R.till.w))).mul(step(1.0, cfy)).mul(step(cfy, 1.0 + R.till.h));
  tillMask = tOnC;
  tillScr = tOnC.mul(step(tx0.add(R.till.w * 0.15), cfx)).mul(step(cfx, tx0.add(R.till.w * 0.85))).mul(step(1.0 + R.till.h * 0.3, cfy)).mul(step(cfy, 1.0 + R.till.h * 0.85));
 }
 const tdz = float(-0.35).div(dz);
 const dxp = xm.add(dx.mul(tdz));
 const dyp = ym.add(dy.mul(tdz));
 const dcell = vec2(floor(dxp.div(0.55)), 0);
 const dOn = step(Hc(dcell, 6), byType('display')).mul(step(tdz, t)).mul(step(0.0, tdz));
 const dc = fract(dxp.div(0.55));
 const dBody = dOn.mul(step(abs(dc.sub(0.5)), float(0.12).add(Hc(dcell, 7).mul(0.1)))).mul(step(0.0, dyp)).mul(step(dyp, Hc(dcell, 8).mul(0.9).add(0.7)));
 const dMask = dBody.mul(float(1).sub(cMask));
 /* R.ao { k, r }: fake contact shading where the eye ray hits near a room edge (corners, floor / wall, wall / ceiling): up to k darker over r metres. R.wallVar: low-frequency tone drift of the walls (plaster patches, never one flat colour). R.art { p, sp }: framed pictures / posters on the back wall (share p of sp m bays). R.ceilDim: the ceiling is a dim bounce, not a light source */
 const wn = (a, b) => sin(a.mul(3.1).add(sin(b.mul(2.3)).mul(1.7))).mul(sin(b.mul(2.9).add(sin(a.mul(1.9)).mul(1.3))));
 if (R.ao) {
  const eD = min(min(min(hx, w.sub(hx)), min(hy, h.add(0.3).sub(hy))), D.add(hz));
  lit = lit.mul(mix(float(1 - R.ao.k), float(1), smoothstep(0, R.ao.r, eD)));
 }
 if (R.ceilDim !== undefined) lit = lit.mul(mix(float(1), float(R.ceilDim), isCeil));
 if (R.wallVar) alb = alb.mul(float(1).add(wn(hx.sub(hz).add(seed.mul(9)), hy.mul(1.3)).mul(R.wallVar).mul(float(1).sub(goods))));
 if (R.art) {
  const sp = R.art.sp;
  const ac = vec2(floor(hx.div(sp)), 3);
  const ax = abs(fract(hx.div(sp)).sub(0.5)).mul(sp);
  const ay = abs(hy.sub(Hc(ac, 21).mul(0.5).add(1.35)));
  const aw = Hc(ac, 22).mul(0.25).add(0.18);
  const aMask = isBack.mul(step(Hc(ac, 20), R.art.p)).mul(step(ax, aw)).mul(step(ay, aw.mul(0.8))).mul(float(1).sub(goods));
  const frameM = aMask.mul(step(aw.sub(0.04), ax).add(step(aw.mul(0.8).sub(0.04), ay)).clamp(0, 1));
  const artC = vec3(Hc(ac, 23), Hc(ac, 24), Hc(ac, 25)).mul(0.35).add(0.08);
  alb = mix(alb, mix(artC, vec3(0.06, 0.045, 0.03), frameM), aMask);
 }
 let col = alb.mul(glow).mul(lit);
 col = col.add(glow.mul(strip).mul(R.lampDisc));
 const woodC = vec3(0.5, 0.34, 0.2);
 /* counter front: a toe-kick shadow band and a light-catching top edge, darker overall (R.counterDim) */
 const cShade = smoothstep(0.0, 0.3, cfy).mul(0.5).add(0.5).mul(R.counterDim ?? 1).mul(step(0.03, fract(cfx.div(0.55))).mul(0.3).add(0.7));
 col = mix(col, woodC.mul(glow).mul(lit).mul(mix(cShade, float(1.3), cTop)), cMask);
 col = mix(col, alb.mul(glow).mul(lit).mul(0.08).add(glow.mul(0.02)), dMask);
 if (R.till) {
  col = mix(col, vec3(0.05, 0.05, 0.055).mul(glow).mul(lit), tillMask);
  col = mix(col, vec3(...R.till.screen).mul(R.till.gain), tillScr);
 }
/* R.tables: round tables (top plane y = 0.75, 1.1 m grid, hashed per cell, per type `tables` = share of cells), lit like the room, wood coloured */
 if (R.types.some(x => x.tables)) {
  const tt = float(0.75).sub(ym).div(sg(dy));
  const tpx = xm.add(dx.mul(tt));
  const tpz = dz.mul(tt);
  const tc = vec2(floor(tpx.div(1.1)), floor(tpz.div(1.1)));
  const tcen = vec2(tc.x.add(0.5).mul(1.1), tc.y.add(0.5).mul(1.1));
  const tOn = step(Hc(tc, 12), byType('tables')).mul(step(0.0, tt)).mul(step(tt, t)).mul(step(length(vec2(tpx, tpz).sub(tcen)), 0.34)).mul(step(0.4, tpz.negate())).mul(step(tpx, w.sub(0.3))).mul(step(0.3, tpx)).mul(float(1).sub(cMask));
  col = mix(col, vec3(0.42, 0.27, 0.15).mul(glow).mul(lit).mul(1.1), tOn);
 }
 col = col.mul(byType('gain'));
 if (R.pendants) {
  const tl = lampZ.div(dz);
  const pxl = xm.add(dx.mul(tl));
  const pyl = ym.add(dy.mul(tl));
  const lxl = lampK(pxl, nLamp).add(0.5).mul(w.div(nLamp));
  const dl = length(vec2(pxl.sub(lxl), pyl.sub(lampY)));
  const vis = step(0.0, tl).mul(step(tl, t));
  col = col.add(glow.mul(vis).mul(step(dl, 0.09).mul(R.pendants.bulb).add(exp(dl.mul(dl).div(0.05).negate()).mul(R.pendants.bulb * 0.25))));
 }
 /* closed: only a security light (a small cool blob on the back wall) over a near-black room */
 const secX = w.mul(H(9).mul(0.6).add(0.2));
 const sec = isBack.mul(step(length(vec2(hx.sub(secX), hy.sub(1.9))), 0.14));
 const night = col.mul(R.closedLevel).add(vec3(...(R.night || [0.5, 0.7, 1.0])).mul(sec).mul(R.nightAmt ?? 0.55));
 col = mix(col, night, closed);
 /* glass: darker and a little sky at grazing angles, and the pane edge in shade */
 const gr = float(1).sub(abs(dot(V.normalize(), n)));
if (R.refl) {
  /* street reflection: Schlick fresnel F; the reflected ray sees a dusk street (a cool dark ground, a lighter sky band, warm lamp blobs on a hashed azimuth grid, a lit window opposite); the interior shows through (1 - F) */
  const Vn = V.normalize();
  const cs = abs(dot(Vn, n));
  /* R.refl.smudge: dirt / finger-smudge mask on the glass (modulates the reflection strength, plus a grey veil of share veil where the dirt is thick); R.refl.bld { base, var, cells, col, wx, wy, win, winCol }: the street opposite (a hashed skyline of dim facades with a few lit windows) in the reflection */
  let F = float(R.refl.f0).add(float(1 - R.refl.f0).mul(pow(float(1).sub(cs), R.refl.pow))).clamp(0, 1);
  const sm1 = wn(xm.mul(2.7).add(seed.mul(11)), ym.mul(1.9));
  const sm2 = wn(xm.mul(16).add(seed.mul(5)), ym.mul(0.7));
  const dirt = sm1.mul(0.6).add(sm2.mul(0.4));
  if (R.refl.smudge) F = F.mul(float(1).add(dirt.mul(smoothstep(0.55, 0.0, ym.div(h.add(0.3)))).mul(smoothstep(0.55, 0.8, dirt)).mul(R.refl.smudge))).clamp(0, 1);
  const rv = reflect(Vn.negate(), n);
  const sky = smoothstep(-0.05, 0.5, rv.y);
  let rc = mix(vec3(...R.refl.ground), vec3(...R.refl.sky), sky);
  const az = rv.x.div(rv.z.abs().add(0.25));
  if (R.refl.bld) {
   const B = R.refl.bld;
   const sx = az.mul(B.cells);
   const bc = vec2(floor(sx), 0);
   const bh = float(B.base).add(Hc(bc, 30).mul(B.var));
   const inb = smoothstep(0.04, 0.0, rv.y.sub(bh)).mul(smoothstep(-0.03, 0.02, rv.y));
   const wc = vec2(floor(sx.mul(B.wx)), floor(rv.y.mul(B.wy)));
   const winOn = step(Hc(wc, 31), B.win).mul(step(0.35, fract(sx.mul(B.wx)))).mul(step(0.3, fract(rv.y.mul(B.wy))));
   const bcol = vec3(...B.col).mul(Hc(bc, 32).mul(0.8).add(0.6)).add(vec3(...B.winCol).mul(winOn));
   rc = mix(rc, bcol, inb);
  }
  const cell = floor(az.mul(R.refl.cells));
  const lampOn = step(fract(sin(cell.mul(12.9898).add(78.233)).mul(43758.5453)), R.refl.lampProb);
  const dx2 = fract(az.mul(R.refl.cells)).sub(0.5);
  const dy2 = rv.y.sub(R.refl.lampEl);
  rc = rc.add(vec3(...R.refl.lamp).mul(lampOn).mul(exp(dx2.mul(dx2).mul(R.refl.lampW).add(dy2.mul(dy2).mul(R.refl.lampH)).negate())).mul(R.refl.lampGain));
  col = col.mul(float(1).sub(F)).add(rc.mul(F).mul(R.refl.gain));
  if (R.refl.veil) col = col.add(vec3(...R.refl.veilCol).mul(smoothstep(0.1, 0.9, dirt).mul(R.refl.veil)));
 } else col = col.mul(float(1).sub(gr.mul(gr).mul(R.graze))).add(vec3(0.05, 0.07, 0.1).mul(gr.mul(gr).mul(gr)).mul(R.graze));
 const u01 = xm.div(w);
 const edge = min(u01, float(1).sub(u01));
 col = col.mul(smoothstep(0.0, 0.06, edge).mul(0.2).add(0.8)).mul(R.gain);
 col = vec3(1).sub(exp(col.negate()));
 return col.mul(materialEmissive.r.div(R.on)).mul(R.out ?? 1);
};
