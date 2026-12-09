import * as THREE from 'three/webgpu';
import { mergeGeometries, mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';
import { sstep } from '../lib/util.js';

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
export const keep = (n3, x, y, z, bare, o = 0) => { const t = (bare - .5) * .75; return sstep(t - .05, t + .07, n3(x + o, y, z) * .75 + n3(x * 3.9, y * 3.9 + o, z * 3.9) * .25); };
// fallen-off lump of snow lying on the ground (squashed, lumpy icosphere, 80 tris)
export function lump(n3, p, s, o = 0) {
 const g = mergeVertices(new THREE.IcosahedronGeometry(1, 1).deleteAttribute('uv').deleteAttribute('normal')), P = g.attributes.position, v = new V3();
 for (let i = 0; i < P.count; i++) { v.fromBufferAttribute(P, i); const f = 1 + .3 * n3(v.x * 1.7 + o, v.y * 1.7, v.z * 1.7); P.setXYZ(i, p.x + v.x * s * 1.3 * f, p.y + Math.max(v.y, -.3) * s * .55 * f, p.z + v.z * s * f); }
 g.computeVertexNormals(); return g;
}
// snow riding a limb: C centreline (V3[]), rad(k, a) its surface radius at point k, angle a from the top. A crescent ±A rad thick where the limb lies level (exposure), lumpy;
// bare stretches where it slid or blew off (mask over arc length, also varying across so the ends are ragged), there the sheet sinks just inside the bark. Its edge stands proud
// as a rounded lip, then tucks into the bark. ends[i]: round over that end of the limb as a small pillow (cut ends), else thin out. drop: ground y for lumps fallen off bare stretches
export function capAlong(C, rad, { n3, r, th, A = 1.05, bare = .3, nA = 9, ends = [0, 0], drop, o = 0 }) {
 const n = C.length - 1, rows = [], gs = [], H = [], fr = [], S = C.map((p, k) => k ? p.distanceTo(C[k - 1]) : 0); let kp0 = 1;
 for (let k = 1; k <= n; k++) S[k] += S[k - 1];
 for (let k = 0; k <= n; k++) {
  const s = S[k];
  const t = C[Math.min(k + 1, n)].clone().sub(C[Math.max(k - 1, 0)]).normalize(), u = Y.clone().addScaledVector(t, -t.y); u.lengthSq() < 1e-4 ? u.set(1, 0, 0) : u.normalize();
  const sd = new V3().crossVectors(t, u), ex = sstep(.95, .45, Math.abs(t.y)) * (ends[0] ? 1 : sstep(0, .07, s)) * (ends[1] ? 1 : sstep(S[n], S[n] - .07, s)), row = [], hs = [];
  for (let q = -1; q <= nA; q++) {
   const f = Math.min(1, Math.max(-1, q / (nA - 1) * 2 - 1)), a = f * A * (q < 0 || q === nA ? 1.1 : 1), kp = keep(n3, s * 1.1, f * .35, 0, bare, o) * ex, h = th * kp * (.3 + .7 * Math.sqrt(1 - f ** 4)) * (.75 + .4 * n3(s * 7, f * 2, o + 9));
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
  for (let q = -1; q <= nA; q++) { const f = Math.min(1, Math.max(-1, q / (nA - 1) * 2 - 1)), a = f * A, h = th * H[k][q + 1] * (.3 + .7 * Math.sqrt(1 - f ** 4)), R = rad(k, a), dir = u.clone().multiplyScalar(Math.cos(a)).addScaledVector(sd, Math.sin(a));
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
export function bank(foot, { n3, h, w, wind = 0, lee = .3, y0 = 0, o = 0 }) {
 const U = [0, .12, .3, .55, .8, 1];
 return sheet(U.map(u => foot.map(([x, z, nx, nz]) => { const wv = lee + (1 - lee) * Math.max(0, Math.cos(Math.atan2(nz, nx) - wind)) ** 1.5, W = w * (.45 + .55 * wv) * (1 + .25 * n3(x * 2 + o, 0, z * 2)), Hh = h * (.35 + .65 * wv) * (1 + .3 * n3(x * 3 + o, 1, z * 3));
  return new V3(x + nx * u * W, y0 - .035 + (Hh + .035) * (1 - u) ** 1.8, z + nz * u * W); })), true);
}
// bank feet: around a round base (rf(a) radius), and around a lying limb (C2 = [x, z] centreline, rd(k) half-width) with round ends
export const ringFoot = (rf, n = 16) => [...Array(n)].map((_, i) => { const a = i / n * 6.2832, c = Math.cos(a), s = Math.sin(a), R = rf(a); return [c * R, s * R, c, s]; });
export function lineFoot(C2, rd, ne = 4) {
 const n = C2.length - 1, tg = k => { const a = C2[Math.min(k + 1, n)], b = C2[Math.max(k - 1, 0)], l = Math.hypot(a[0] - b[0], a[1] - b[1]) || 1; return [(a[0] - b[0]) / l, (a[1] - b[1]) / l]; }, F = [];
 const side = (k, s) => { const [tx, tz] = tg(k), R = rd(k); return [C2[k][0] - tz * s * R, C2[k][1] + tx * s * R, -tz * s, tx * s]; };
 const end = (k, s) => { const [tx, tz] = tg(k), R = rd(k); for (let i = 1; i < ne; i++) { const a = i / ne * Math.PI, nx = -tz * Math.cos(a) * s + tx * Math.sin(a) * s, nz = tx * Math.cos(a) * s + tz * Math.sin(a) * s; F.push([C2[k][0] + nx * R, C2[k][1] + nz * R, nx, nz]); } };
 for (let k = 0; k <= n; k++) F.push(side(k, 1)); end(n, 1); for (let k = n; k >= 0; k--) F.push(side(k, -1)); end(0, -1); return F;
}
