import * as THREE from 'three/webgpu';
import { mergeGeometries, mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';
import { createNoise3D } from 'simplex-noise';
import { sstep, mul, nrm3, add3, cross3 } from '../lib/util.js';
import { WIND } from './trees.js';
import KIT from '../lib/streetKit.json' with { type: 'json' };
export const DRIFT = KIT.snowDrift;

// shared snow for props: one albedo, and the three shapes snow takes on an object (cap along a limb, pillow on a top, bank against a side).
// Every builder returns a plain geometry (position + normal, faces up, local frame); the caller colours it SNOW and places it. n3 = simplex 3D, r = rng, o = noise phase
// one linear snow albedo for every prop/cap (≈ the terrain snow's mean, texture × colour × vertex tint), so props never read painted white
export const SNOW = [.82, .845, .87];
const V3 = THREE.Vector3, Y = new V3(0, 1, 0);
// rows of points (arrays of V3) -> grid; wrap closes each row; winding flipped so the faces point up
export function sheet(rows, wrap) {
 const m = rows[0].length, P = rows.flatMap(rw => rw.flatMap(p => [p.x, p.y, p.z])), I = [];
 for (let k = 1; k < rows.length; k++) for (let i = 0; i < (wrap ? m : m - 1); i++) { const a = (k - 1) * m + i, b = (k - 1) * m + (i + 1) % m; I.push(a, a + m, b, b, a + m, b + m); }
 const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setIndex(I); g.computeVertexNormals();
 const N = g.attributes.normal; let s = 0; for (let i = 0; i < N.count; i++) s += N.getY(i);
 if (s < 0) { for (let i = 0; i < I.length; i += 3) [I[i + 1], I[i + 2]] = [I[i + 2], I[i + 1]]; g.setIndex(I); g.computeVertexNormals(); }
 return g;
}
const merge = gs => mergeGeometries(gs.filter(Boolean).map(g => g.index ? g.toNonIndexed() : g));
// share of snow still lying (0 = slid / blown off): two octaves thresholded so ~`bare` of the surface is clear, with a short ramp so the patches end raggedly
export const keep = (n3, x, y, z, bare, o = 0, w0 = .05, w1 = .07) => { const t = (bare - .5) * .75; return sstep(t - w0, t + w1, n3(x + o, y, z) * .75 + n3(x * 3.9, y * 3.9 + o, z * 3.9) * .25); };
// fallen-off lump of snow lying on the ground (squashed, lumpy icosphere, 80 tris)
export function lump(n3, p, s, o = 0) {
 const g = mergeVertices(new THREE.IcosahedronGeometry(1, 1).deleteAttribute('uv').deleteAttribute('normal')), P = g.attributes.position, v = new V3();
 for (let i = 0; i < P.count; i++) { v.fromBufferAttribute(P, i); const f = 1 + .3 * n3(v.x * 1.7 + o, v.y * 1.7, v.z * 1.7); P.setXYZ(i, p.x + v.x * s * 1.3 * f, p.y + Math.max(v.y, -.3) * s * .55 * f, p.z + v.z * s * f); }
 g.computeVertexNormals(); return g;
}
// snow riding a limb: C centreline (V3[]), rad(k, a) its surface radius at point k, angle a from the top. A crescent ±A rad thick where the limb lies level (exposure), lumpy;
// bare stretches where it slid or blew off (mask over arc length, also varying across so the ends are ragged), there the sheet sinks just inside the bark. Its edge stands proud
// as a rounded lip, then tucks into the bark. ends[i]: round over that end of the limb as a small pillow (cut ends), else thin out. drop: ground y for lumps fallen off bare stretches
// soft: [w0, w1] widens the bare-patch ramp so the cover thins out gradually instead of ending in a hard edge; edge: thickness share left at the flank (.3 default, higher = a rounder pillow wrapping down the sides)
export function capAlong(C, rad, { n3, r, th, A = 1.05, bare = .3, nA = 9, ends = [0, 0], drop, o = 0, soft, edge = .3 }) {
 const n = C.length - 1, rows = [], gs = [], H = [], fr = [], S = C.map((p, k) => k ? p.distanceTo(C[k - 1]) : 0); let kp0 = 1;
 for (let k = 1; k <= n; k++) S[k] += S[k - 1];
 for (let k = 0; k <= n; k++) {
  const s = S[k];
  const t = C[Math.min(k + 1, n)].clone().sub(C[Math.max(k - 1, 0)]).normalize(), u = Y.clone().addScaledVector(t, -t.y); u.lengthSq() < 1e-4 ? u.set(1, 0, 0) : u.normalize();
  const sd = new V3().crossVectors(t, u), ex = sstep(.95, .45, Math.abs(t.y)) * (ends[0] ? 1 : sstep(0, .07, s)) * (ends[1] ? 1 : sstep(S[n], S[n] - .07, s)), row = [], hs = [];
  for (let q = -1; q <= nA; q++) {
   const f = Math.min(1, Math.max(-1, q / (nA - 1) * 2 - 1)), a = f * A * (q < 0 || q === nA ? 1.1 : 1), kp = keep(n3, s * 1.1, f * .35, 0, bare, o, ...(soft || [.05, .07])) * ex, h = th * kp * (edge + (1 - edge) * Math.sqrt(1 - f ** 4)) * (.75 + .4 * n3(s * 7, f * 2, o + 9));
   const R = rad(k, a) + (q < 0 || q === nA ? -.005 : -.004 + sstep(0, .006, h) * (.007 + h)); hs.push(kp);
   row.push(C[k].clone().addScaledVector(u, Math.cos(a) * R).addScaledVector(sd, Math.sin(a) * R));
  }
  rows.push(row); H.push(hs); fr.push([t, u, sd]);
  // a lump or two on the ground where the cover breaks off
  const kp = hs[nA >> 1]; if (drop != null && r && kp < .25 && kp0 > .6 && r() < .8) for (let i = 0, m = 1 + (r() < .4); i < m; i++) { const side = r() < .5 ? 1 : -1, p = C[k].clone().addScaledVector(sd, side * (rad(k, side * 1.57) + .03 + r() * .2)).addScaledVector(t, (r() - .5) * .2); p.y = drop; gs.push(lump(n3, p, th * (.5 + r() * .7) + .015, o + k)); }
  kp0 = kp;
 }
 // round over the cut ends: one row out past the end face at mid-thickness, one tucked back into it
 for (const e of [0, 1]) if (ends[e]) { const k = e ? n : 0, [t, u, sd] = fr[k], sg = e ? 1 : -1, ex = [], tk = [];
  for (let q = -1; q <= nA; q++) { const f = Math.min(1, Math.max(-1, q / (nA - 1) * 2 - 1)), a = f * A, h = th * H[k][q + 1] * (edge + (1 - edge) * Math.sqrt(1 - f ** 4)), R = rad(k, a), dir = u.clone().multiplyScalar(Math.cos(a)).addScaledVector(sd, Math.sin(a));
   ex.push(C[k].clone().addScaledVector(t, sg * h * .5).addScaledVector(dir, R + h * .45 - .004)); tk.push(C[k].clone().addScaledVector(t, -sg * .006).addScaledVector(dir, R * .7 + h * .3)); }
  e ? rows.push(ex, tk) : rows.unshift(tk, ex); }
 return merge([sheet(rows), ...gs]);
}
// profile shared by the top pillows: q = distance from the centre over the distance to the rim (1 = rim, up to 1 + ov past it); returns [xz scale, y].
// Domed, thick right up to the rim, rounding over it and hanging down the side, the overhang shrinking with the cover; bare: sunk just under the top
const prof = (q, kp, h, ov) => { const t = kp * h, l = sstep(0, .006, t); if (q <= 1) return [1, -.004 + l * (.007 + t * (.3 + .7 * Math.sqrt(Math.max(0, 1 - q ** 6))))];
 if (q > 1 + ov) return [1, -.015 - t * .9]; const e = (q - 1) / ov; return [(1 + (q - 1) * l) / q, -.004 + l * (.007 * (1 - e) - t * (.6 * e * e - .3 * (1 - e)))]; };
// pillow on a round top (y = 0 plane): rf(a) rim radius at angle a; the last ring tucks into the object just under the rim
export function capTop(rf, h, { n3, bare = .2, ov = .1, nu = 20, o = 0 }) {
 const Q = [0, .3, .55, .75, .88, .96, 1, 1 + ov * .6, 1 + ov, 1 + ov + 1e-3], rows = Q.map(q => [...Array(nu)].map((_, i) => { const a = i / nu * 6.2832, R = rf(a), x = Math.cos(a) * R, z = -Math.sin(a) * R, kp = keep(n3, x * 2.5, 0, z * 2.5, bare + .3 * Math.min(1, q) ** 4, o), [sc, y] = prof(q, kp, h * (.8 + .25 * n3(x * 9, z * 9, o + 3)), ov), qq = q > 1 + ov ? .97 : q * sc; return new V3(x * qq, y, z * qq); }));
 return sheet(rows, true);
}
// pillow on a flat rectangular top (y = 0, w along x, d along z, s = squareness): grid packed towards the rim so the roll-over stays crisp on long rails and seats.
// nz: share of the depth that is lumpy noise; hf(cx, cz): depth multiplier over the normalised top (±1 at the rim), e.g. a roof slab thin at the ridge with a cornice at the eave; bare < -1: one solid slab, no holes
export function pillow(w, d, h, { n3, s = 3, bare = .2, ov = .12, o = 0, nz = .25, hf }) {
 const nu = Math.min(22, Math.max(6, w * 9 | 0)), nv = Math.min(12, Math.max(5, d * 14 | 0)), g = t => Math.sign(t) * Math.abs(t) ** .6 * (1 + ov);
 const rows = [...Array(nv + 1)].map((_, b) => [...Array(nu + 1)].map((_, a) => { let cx = g(a / nu * 2 - 1), cz = g(b / nv * 2 - 1); const q0 = (Math.abs(cx) ** s + Math.abs(cz) ** s) ** (1 / s) || 1e-6, q = Math.min(q0, 1 + ov); cx *= q / q0; cz *= q / q0;
  const x = cx * w / 2, z = cz * d / 2, kp = keep(n3, x * 2.5, 0, z * 2.5, bare + .3 * Math.min(1, q) ** 4, o), [sc, y] = prof(q, kp, h * (1 - nz + nz * n3(x * 4 + o, z * 4, o)) * (hf ? hf(cx, cz) : 1), ov); return new V3(x * sc, y, z * sc); }));
 return sheet(rows);
}
// ground bank against an object lying or standing in snow: foot = closed loop [x, z, nx, nz] just inside its footprint at y0; rises to h there (hiding the contact line), runs out
// over w and tucks under the ground snow; heavier and longer on the windward side (wind = direction the snow comes from, local), lee = share left on the lee side
export function bank(foot, { n3, h, w, wind = 0, lee = .3, y0 = 0, o = 0, U = [0, .12, .3, .55, .8, 1], fq = 1 }) {
 const K = DRIFT, bf = K.bankFeather;
 return sheet(U.map(u => foot.map(([x, z, nx, nz]) => { const wv = lee + (1 - lee) * Math.max(0, Math.cos(Math.atan2(nz, nx) - wind)) ** 1.5, W = w * (.45 + .55 * wv) * (1 + .25 * n3(x * 2 * fq + o, 0, z * 2 * fq)), Hh = h * (.35 + .65 * wv) * (1 + .3 * n3(x * 3 * fq + o, 1, z * 3 * fq)) * (1 + K.bankLump * n3(x / K.lumpScale * 1.6 * fq + o, 6, z / K.lumpScale * 1.6 * fq)), p = 1 - u, prof = (1 - bf) * p ** 1.8 + bf * (1 - u * u * (3 - 2 * u));
  return new V3(x + nx * u * W, y0 - .035 + (Hh + .035) * prof, z + nz * u * W); })), true);
}
// snow pillow riding a bough or shoot: a closed ring swept along rows [x, y, z, d (unit tangent), W half-width, Hh height, lf fill down to the wood]. angs: ring angles, ascending
// (0 = one side, pi/2 = top). ov 0..1: heavy snow bulges past the sides and hangs a lip down over them. Rows with no width are skipped, so the gaps between clumps cost nothing.
// nz(x, y, z, cx, cy): lumpiness. Writes into o = { P, I, U } (uv in metres * ts, so it tiles like the terrain snow). Cheap enough for every bough of a forest
export const TS = 1 / 900;
export function ropeSnow(rows, angs, ov, o, nz = () => 0, ts = TS) {
 const NA = angs.length; let pr = -1, v = 0;
 rows.forEach((rw, k) => {
  const [x, y, z, d, W, Hh, lf] = rw, pv = rows[k - 1];
  if (pv) v += Math.hypot(x - pv[0], y - pv[1], z - pv[2]);
  if (!(W > .004 || pv?.[4] > .004 || rows[k + 1]?.[4] > .004)) { pr = -1; return; }
  const u = nrm3(add3([0, 1, 0], d, -d[1])), s = cross3(d, u), g = o.P.length / 3, per = 2 * W + 2 * Hh;
  for (const th of angs) {
   const cx = Math.cos(th), cy = Math.sin(th), m = 1 + .2 * nz(x, y, z, cx, cy), up = cy > -.01;
   const A = W * m * (up ? Math.sign(cx) * Math.abs(cx) ** .9 * (1 + .1 * ov) : cx * (.75 + .3 * ov));
   const B = m * (up ? Hh * Math.max(0, cy) ** .85 - Hh * .15 * ov * (1 - cy) ** 2 : -Math.max(Hh * .8, W * .3, lf) * (-cy) ** .6 - Hh * .3 * ov * Math.abs(cx));
   o.P.push(x + s[0] * A + u[0] * B, y + s[1] * A + u[1] * B, z + s[2] * A + u[2] * B);
   o.U.push(th / 6.2832 * per * ts, v * ts);
  }
  if (pr >= 0) for (let q = 0; q < NA; q++) { const q1 = (q + 1) % NA; o.I.push(pr + q, g + q, pr + q1, pr + q1, g + q, g + q1); }
  pr = g;
 });
}
// lumpy snow tuft caught on a twig or bough: a squashed, noisy icosphere with a flat underside. Centre p, long axis d, radii a (along), b (across), c (up). Appends to o = { P, I } (+ U when o.U exists)
const ICO = [];
export function tuft(o, n3, p, d, a, b, c, ph = 0, det = 1) {
 const T = ICO[det] ??= (g => ({ P: g.attributes.position.array, I: g.index.array }))(mergeVertices(new THREE.IcosahedronGeometry(1, det).deleteAttribute('uv').deleteAttribute('normal')));
 const t = nrm3(d), s0 = cross3(t, [0, 1, 0]), sl = Math.hypot(...s0), sd = sl < 1e-3 ? [0, 0, 1] : s0.map(x => x / sl), up = cross3(sd, t), g0 = o.P.length / 3;
 for (let i = 0; i < T.P.length; i += 3) {
  const x = T.P[i], y = T.P[i + 1], z = T.P[i + 2], f = 1 + .45 * n3(x * 2 + ph, y * 2, z * 2) + .25 * n3(x * 4.5 + ph, y * 4.5 + 3, z * 4.5), yy = (y < 0 ? y * .3 : y) * c * f * (1 + .25 * n3(x * 7 + ph, y * 7, z * 7 + 5)), sk = y < 0 ? 1.25 : 1, xx = x * a * f * sk, zz = z * b * f * sk; // drooping skirt and a lumpier crown: a drift, not a ball
  const X = p[0] + t[0] * xx + sd[0] * zz + up[0] * yy, Z = p[2] + t[2] * xx + sd[2] * zz + up[2] * yy;
  o.P.push(X, p[1] + t[1] * xx + sd[1] * zz + up[1] * yy, Z); o.U?.push(X * TS, Z * TS);
 }
 for (const k of T.I) o.I.push(g0 + k);
}
// drift against a straight base edge a -> b (plan [x, z]); n = unit outward normal [nx, nz]. Not a ball: across the edge a short steeper lee face climbs from the wall to a noisy crest
// (with a sharp undercut cornice where the noise says so), then a long gentle windward slope smoothsteps to 0 at the feather end, flush with the ground (the rim tucks `tuck` m under).
// Along the edge the crest height and the drift length wander, chunky low-frequency lumps (partly terraced) break the surface and both ends fade out. Tuning: streetKit.json snowDrift.
// Returns { g, windward, lee, rim }: the geometry plus, for checks, the windward and lee lengths (m) at mid-edge and the highest point of the outer edge above y0 over all columns
export function driftEdge(a, b, n, { n3, y0 = 0, o = 0, k = DRIFT, hMul = 1, lenMul = 1, cornice } = {}) {
 const Le = Math.hypot(b[0] - a[0], b[1] - a[1]), nu = Math.max(3, Math.ceil(Le / k.step)), nv = 7, rows = [], cols = [];
 for (let i = 0; i <= nu; i++) {
  const t = i / nu, x = a[0] + (b[0] - a[0]) * t, z = a[1] + (b[1] - a[1]) * t, ed = sstep(0, k.endFeather, t * Le) * sstep(0, k.endFeather, (1 - t) * Le);
  const hv = 1 + k.crestVar * n3(x * 1.3 + o, 5, z * 1.3), lv = 1 + k.lenVar * n3(x * 1.1 + o, 9, z * 1.1), L = k.len * lenMul * lv, sc = Math.min(k.lee, L * .4);
  const lump = 1 + k.lumpAmp * n3(x / k.lumpScale + o, 2, z / k.lumpScale), q = (n3(x * 2.6 / k.lumpScale + o, 4, z * 2.6 / k.lumpScale) * .5 + .5) * 3, tr = Math.floor(q) + sstep(.35, .65, q - Math.floor(q));
  const Hc = k.h * hMul * hv * (lump * (1 - k.chunk) + k.chunk * (.55 + .45 * tr / 3) * (1 + k.lumpAmp * n3(x / k.lumpScale + o, 2, z / k.lumpScale))) * ed;
  const cn = (cornice ?? k.cornice) > 0 ? sstep(.5 - (cornice ?? k.cornice), .5 - (cornice ?? k.cornice) + .35, n3(x * .9 + o, 11, z * .9) * .5 + .5) : 0;
  cols.push({ x, z, Hc, L, sc, pw: 1 + 2.2 * cn });
 }
 // sample distances from the wall (-.03 under it): dense at the crest and along the foot of the slope so the feather stays smooth
 const prof = (c, s) => {
  if (s <= c.sc) return c.Hc * (k.wallK + (1 - k.wallK) * (s / c.sc) ** c.pw);
  const e = (s - c.sc) / (c.L - c.sc), f = Math.min(1, e); return c.Hc * (1 - f * f * (3 - 2 * f));
 };
 let rim = 0;
 for (let j = 0; j <= nv; j++) {
  const row = [];
  for (let i = 0; i <= nu; i++) {
   const c = cols[i], s = j === 0 ? -.03 : (j === 1 ? c.sc : c.sc + (c.L - c.sc) * ((j - 1) / (nv - 1)) ** 1.15), h = prof(c, Math.max(0, s));
   row.push(new V3(c.x + n[0] * s, y0 + h - k.tuck * (j / nv) ** 3, c.z + n[1] * s));
   if (j === nv) rim = Math.max(rim, h - k.tuck);
  }
  rows.push(row);
 }
 const m = nu >> 1, c = cols[m];
 return { g: sheet(rows), windward: c.L - c.sc, lee: c.sc, rim };
}
// bank feet: around a round base (rf(a) radius), and around a lying limb (C2 = [x, z] centreline, rd(k) half-width) with round ends
export const ringFoot = (rf, n = 16) => [...Array(n)].map((_, i) => { const a = i / n * 6.2832, c = Math.cos(a), s = Math.sin(a), R = rf(a); return [c * R, s * R, c, s]; });
export function lineFoot(C2, rd, ne = 4) {
 const n = C2.length - 1, tg = k => { const a = C2[Math.min(k + 1, n)], b = C2[Math.max(k - 1, 0)], l = Math.hypot(a[0] - b[0], a[1] - b[1]) || 1; return [(a[0] - b[0]) / l, (a[1] - b[1]) / l]; }, F = [];
 const side = (k, s) => { const [tx, tz] = tg(k), R = rd(k); return [C2[k][0] - tz * s * R, C2[k][1] + tx * s * R, -tz * s, tx * s]; };
 const end = (k, s) => { const [tx, tz] = tg(k), R = rd(k); for (let i = 1; i < ne; i++) { const a = i / ne * Math.PI, nx = -tz * Math.cos(a) * s + tx * Math.sin(a) * s, nz = tx * Math.cos(a) * s + tz * Math.sin(a) * s; F.push([C2[k][0] + nx * R, C2[k][1] + nz * R, nx, nz]); } };
 for (let k = 0; k <= n; k++) F.push(side(k, 1)); end(n, 1); for (let k = n; k >= 0; k--) F.push(side(k, -1)); end(0, -1); return F;
}
// one snow-coat rule for every rock and prop (snow gathering per Infinigen's snowy-layer idea, https://github.com/princeton-vl/infinigen, BSD-3): per-vertex weight w in 0..1 from
//  - up-facing: normal.y against `up` (the y where snow starts to hold; full cover at up + .4), lee faces hold it a bit steeper, windward a bit flatter
//  - shelter: AO-like, the mesh's own height field (max y in the neighbouring cells of a coarse xz grid) minus the vertex y; ledges under an overhang or in a hollow get less
//  - wind: more on the lee side, less on the windward (wind = the angle the snow comes from, atan2(z, x) like the foot banks; default WIND from trees.js)
// amount scales it (1 = full, lower raises the threshold). cap (default on, smooth indexed meshes in y-up frame) also returns a thin lumpy shell over the faces holding snow (th = thickness at full cover, coloured SNOW);
// cap:false = weights only (props blend them into vertex colour). n3: reuse a noise instead of seeding one. Returns { w: Float32Array(count), cap: BufferGeometry | null }
export function snowCoat(geo, { up = .45, wind = WIND, amount = 1, seed = 1, cap = true, th = .1, n3 } = {}) {
 n3 ??= createNoise3D(mul(seed * 31 + 7)); if (!geo.attributes.normal) geo.computeVertexNormals();
 const P = geo.attributes.position, N = geo.attributes.normal, n = P.count, w = new Float32Array(n), v = new V3(); geo.computeBoundingBox();
 const bb = geo.boundingBox, R = Math.max(bb.max.x - bb.min.x, bb.max.z - bb.min.z, 1e-3), cs = R / 7, K = (i, j) => i * 4096 + j, top = new Map();
 for (let i = 0; i < n; i++) { const k = K(Math.floor(P.getX(i) / cs), Math.floor(P.getZ(i) / cs)); top.set(k, Math.max(top.get(k) ?? -1e9, P.getY(i))); }
 const lo = up + .25 * (1 - amount);
 for (let i = 0; i < n; i++) {
  v.fromBufferAttribute(P, i); const ny = N.getY(i), hz = Math.sqrt(Math.max(0, 1 - ny * ny)), c = Math.cos(Math.atan2(N.getZ(i), N.getX(i)) - wind), ci = Math.floor(v.x / cs), cj = Math.floor(v.z / cs);
  let hm = v.y; for (let a = -1; a < 2; a++) for (let b = -1; b < 2; b++) hm = Math.max(hm, top.get(K(ci + a, cj + b)) ?? -1e9);
  const shelter = 1 - .7 * sstep(.06, .35, (hm - v.y) / R), t = ny - .12 * hz * c + n3(v.x * 4, v.y * 4, v.z * 4) * .25;
  w[i] = Math.min(1, amount * 1.15) * sstep(lo, lo + .4, t) * shelter * (1 - .3 * hz * c);
 }
 if (!cap || amount < .02) return { w, cap: null };
 // shell: faces touching the weight, vertices lifted along the smooth normal by depth (sqrt: thick right up to a rounded lip), the lip band pushed out a little, rim tucked just inside
 const I = geo.index.array, M = new Int32Array(n).fill(-1), Q = [], J = [], C = [];
 for (let f = 0; f < I.length; f += 3) { if (Math.max(w[I[f]], w[I[f + 1]], w[I[f + 2]]) < .15) continue;
  for (let k = 0; k < 3; k++) { const i = I[f + k]; if (M[i] < 0) { M[i] = Q.length / 3; const nx = N.getX(i), nz = N.getZ(i), hl = Math.hypot(nx, nz) || 1, ov = th * .5 * sstep(.05, .35, w[i]) * sstep(.75, .35, w[i]);
    v.fromBufferAttribute(P, i).addScaledVector(v.clone().fromBufferAttribute(N, i), Math.sqrt(w[i]) * th * (1 + .5 * n3(v.x * 3, v.y * 3, v.z * 3)) - th * .1); v.x += nx / hl * ov; v.z += nz / hl * ov; Q.push(v.x, v.y, v.z); C.push(...SNOW); } J.push(M[i]); } }
 if (!J.length) return { w, cap: null };
 const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(Q, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(C, 3)); g.setIndex(J); g.computeVertexNormals(); return { w, cap: g };
}
