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
import { materialEmissive, vertexColor, uv, positionWorld, normalWorld, cameraPosition, vec3, float, floor, fract, dot, mix, smoothstep, min, max, abs, sin, step, select, exp, length } from 'three/tsl';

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
 const floorC = tint.mul(0.4);
 const ceilC = vec3(0.85, 0.85, 0.82);
 let alb = mix(tint, tint.mul(0.85), isSide);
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
 col = vec3(1).sub(exp(col.negate()));
 return col.mul(materialEmissive.r.div(R.on));
};
