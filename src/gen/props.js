import * as THREE from 'three/webgpu';
import { mergeGeometries, mergeVertices, toCreasedNormals } from 'three/addons/utils/BufferGeometryUtils.js';
import { createNoise3D } from 'simplex-noise';
import { mul, sstep } from '../lib/util.js';
import { SNOW, snowCoat, capAlong, capTop, pillow, bank, ringFoot, lineFoot } from './snow.js';
import { WIND } from './trees.js';
export { SNOW, snowCoat };

// procedural plants/props for scatter and shore: vertex colours carry the real albedo (material stays white), clamped below .9 so the path tracer never sees albedo > 1
export const cl9 = a => a.map(x => Math.min(.9, Math.max(0, x)));
// mesh builder: tapered ribbons (normals tilted across the width so flat blades shade round, the Ghost of Tsushima trick) and tubes; winding always matches the stored normal, so DoubleSide back faces never shade black
export function bld() {
 const P = [], N = [], C = [], I = [], V3 = THREE.Vector3, tg = (c, k) => c[Math.min(k + 1, c.length - 1)].clone().sub(c[Math.max(k - 1, 0)]).normalize();
 const vx = (p, n, c) => (P.push(p.x, p.y, p.z), N.push(n.x, n.y, n.z), C.push(...cl9(c)), P.length / 3 - 1);
 return {
  // c: centreline, s(k): width direction (made perpendicular to the blade), w(k): width (0 = pointed tip), col(k): rgb
  rib(c, s, w, col, tl = .55) { let pr; c.forEach((p, k) => { const t = tg(c, k), sv = s(k), h = w(k) / 2, cc = col(k); sv.addScaledVector(t, -sv.dot(t)); if (sv.lengthSq() < 1e-8) sv.set(-t.z, 0, t.x); sv.normalize(); const nn = new V3().crossVectors(sv, t).normalize();
   const row = h > 1e-5 ? [vx(p.clone().addScaledVector(sv, -h), nn.clone().addScaledVector(sv, -tl).normalize(), cc), vx(p.clone().addScaledVector(sv, h), nn.clone().addScaledVector(sv, tl).normalize(), cc)] : [vx(p, nn, cc)];
   if (pr?.length > 1) row.length > 1 ? I.push(pr[0], pr[1], row[0], pr[1], row[1], row[0]) : I.push(pr[0], pr[1], row[0]); pr = row; }); },
  // m-sided tube, parallel-transported frame; col(k, normal) per vertex
  tube(c, rad, m, col) { let u, pr; c.forEach((p, k) => { const t = tg(c, k); u = u ? u.addScaledVector(t, -u.dot(t)).normalize() : new V3().crossVectors(t, Math.abs(t.y) < .9 ? new V3(0, 1, 0) : new V3(1, 0, 0)).normalize(); const v = new V3().crossVectors(t, u), row = [];
   for (let j = 0; j < m; j++) { const a = j / m * 6.283, nn = u.clone().multiplyScalar(Math.cos(a)).addScaledVector(v, Math.sin(a)); row.push(vx(p.clone().addScaledVector(nn, rad(k, a)), nn, col(k, nn))); }
   if (pr) for (let j = 0; j < m; j++) { const j1 = (j + 1) % m; I.push(pr[j], pr[j1], row[j], pr[j1], row[j1], row[j]); } pr = row; }); },
  geo() { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(C, 3)); g.setIndex(I); return g; }, I
 };
}
// winter grass tussock (≤ ~290 tris): flat tapered blades fanning out of one root crown, arching/drooping, some folded over to the snow or snapped off, a few seed culms with spindle heads; dark base, straw body, bleached tips; snow presses the tuft to one side
export function grassGeo(r, sparse, snow, col) {
 const B = bld(), Sn = bld(), V3 = THREE.Vector3, n0 = sparse ? 4 + r() * 6 | 0 : 24 + r() * 10 | 0, R0 = .02 + r() * .035, H0 = .3 + r() * .2, la = r() * 6.283, lw = (.05 + r() * .15) * (.6 + snow), sink = .03 + r() * .03, bc0 = col.toArray(), seg = 4;
 /* per-tuft variety (height, width, curve, taper, colour) from a hash of this tuft's own draws: a separate RNG, so r and every existing seed stay unchanged */
 const hh = mul((n0 * 7919 + Math.round(R0 * 1e5) * 31 + Math.round(H0 * 1e5) * 17) | 0),
  /* four very different archetypes (own hash): 0 dense tussock, 1 sparse 3-blade wisp, 2 flattened bent-over mat, 3 bare seed-head stalks; size spread ~x3 */
  ak = hh(), A = ak < .3 ? 0 : ak < .55 ? 1 : ak < .8 ? 2 : 3, sz = hh(),
  hs = [1 + sz * .7, .45 + sz * .45, .55 + sz * .5, .85 + sz * .7][A],
  n = [20 + n0 % 7, 3, 12 + n0 % 6, 4 + n0 % 4][A],
  ws = (.8 + hh() * .8) * (A === 3 ? .6 : 1),
  cu = (.7 + hh() * .9) * (A === 2 ? 2.3 : 1),
  hr = mul((hh() * 1e9) | 0), rime = hr() < .5 ? .5 + hr() * .5 : 0, /* frost on some tufts */
  tp = .6 + hh() * .35,
  GP = [[.62, .5, .28], [.56, .45, .31], [.4, .43, .31], [.32, .28, .21]],
  gk = GP[hh() * 4 | 0],
  gm = .55 + hh() * .3,
  bc = bc0.map((x, i) => x + (gk[i] - x) * gm),
  pale = [.84, .84, .8], PB = [[.62, .5, .28], [.48, .45, .4], [.58, .38, .16], [.26, .19, .13], [.74, .68, .5]];
 for (let s = 0; s < n; s++) {
  const a = r() * 6.283, rr = R0 * Math.sqrt(r()) * (A === 0 ? 1.3 : 1), bx = Math.cos(a) * rr, bz = Math.sin(a) * rr, head = r() < .1 || A === 3 && hh() < .85, h = H0 * hs * (.8 + hh() * .4) * (head ? 1.1 + r() * .4 : .4 + r() * r() * 1.1 + r() * .25);
  const fold = !head && r() < (A === 2 ? .55 : .12 + snow * .12), broke = !fold && !head && r() < .15, out = (.05 + rr / R0 * .3 + r() * .12) * (A === 2 ? 2 : A === 0 ? .8 : 1), dx = Math.cos(a) * out + Math.cos(la) * lw, dz = Math.sin(a) * out + Math.sin(la) * lw;
  const dr = (head ? r() * .15 : .1 + rr / R0 * .35 + r() * .45) * cu, kink = .3 + r() * .35, fa = a + (r() - .5) * 1.2, fd = new V3(Math.cos(fa) * .85, -.45 - r() * .4, Math.sin(fa) * .85).normalize(), sa = Math.atan2(dz, dx) + Math.PI / 2 + (r() - .5) * 1.2, tw = (r() - .5) * 2.5;
  const rb = rime && hr() < .7, w0 = (head ? .0025 : .004 + r() * .005) * ws * (.6 + hh() * .9), tone = .9 + r() * .6, gr = r() * .3, ht = (r() - .5) * .3, end = broke ? .55 + r() * .3 : 1, c = [], lat = (hh() - .5) * (head ? .1 : .7) * cu, wv = hh() * 6.283, at = q => { const sw = h * (lat * q * q + .05 * Math.sin(q * 7 + wv) * q), l = Math.hypot(dx, dz) || 1; return new V3(bx + dx * h * q * (1 + dr * q) - dz / l * sw, h * q * (1 - dr * .5 * q), bz + dz * h * q * (1 + dr * q) + dx / l * sw); }; let K, fi;
  for (let k = 0; k <= seg; k++) { const t = k / seg * end; let p; if (fold && t > kink) { K ??= at(kink); fi ??= k - 1; p = K.clone().addScaledVector(fd, (t - kink) * h); p.y = Math.max(sink + .006, p.y); } else p = at(t); c.push(p.setY(p.y - sink)); }
  /* per-blade palette from its own hash (r and hh untouched): straw, grey, ochre, dark brown, bleached; dark root, per-blade bleached tip */
  const bh = mul(s * 7717 + n0 * 131 + Math.round(H0 * 1e5)), pk = bh(), pb = pk < .3 ? PB[0] : pk < .5 ? PB[1] : pk < .68 ? PB[2] : pk < .85 ? PB[3] : PB[4], pm = .55 + bh() * .4, bl = .25 + bh() * 1.1, dk = .3 + bh() * .4;
  const body = bc.map((x, i) => { const l = (bc[0] + bc[1] + bc[2]) / 3, y = x + (pb[i] - x) * pm; return (y + (l - y) * gr) * tone * (1 + ht * [1, 0, -1.5][i]); }), cf = k => { const t = k / seg * end, m = dk + (1 - dk) * sstep(0, .4, t), b = Math.min(1, sstep(.5, 1, t) * (.5 + tp * .3) * bl), f = rb ? sstep(.2, 1, t) * rime * (k & 1 ? .95 : .6) : 0; return body.map((x, i) => { const v = x * m + (pale[i] - x * m) * b; return v + ([.9, .93, .96][i] - v) * f; }); }; /* rime: white rough tips, alternating brightness per ring */
  B.rib(c, k => new V3(Math.cos(sa + tw * k / seg), 0, Math.sin(sa + tw * k / seg)), k => k === seg && !broke ? 0 : w0 * (k ? 1.15 : .8) * (1 - tp * (k / seg) ** 1.4), cf);
  if (head) { const T = c[seg], d = T.clone().sub(c[seg - 1]).normalize(), hl = .07 + r() * .05, hc = body.map(x => x * .7), sp = [0, .35, .7, 1].map(q => T.clone().addScaledVector(d, hl * q)), hw = [.003, .006, .004, 0];
   for (const sv of [new V3(1, 0, 0), new V3(0, 0, 1)]) B.rib(sp, () => sv.clone(), k => hw[k], () => hc, .3); }
  // snow rides on a folded blade as a thin ridge
  if (fi != null && snow > .05) { const rad = .002 + .005 * snow * (.6 + r() * .8); Sn.tube(c.slice(fi).map(p => p.clone().setY(p.y + rad * .6)), () => rad, 3, () => [1, 1, 1]); }
 }
 if (snow > .05) { const rc = R0 * (1.1 + hh() * .5), ph0 = hh() * 6.283, cy = -sink + sink * .9, rd = .012 + .012 * snow * (.6 + hh() * .8); Sn.tube([...Array(8)].map((_, k) => { const q = ph0 + k / 7 * 6.283, w = 1 + .3 * Math.sin(k * 2.3 + ph0); return new V3(Math.cos(q) * rc * w, cy, Math.sin(q) * rc * w); }), () => rd, 4, () => [1, 1, 1]); }
 const g = B.geo(), sg = Sn.I.length ? Sn.geo() : null; if (sg) { const P = sg.attributes.position; sg.setAttribute('uv', new THREE.Float32BufferAttribute(Array.from({ length: P.count * 2 }, (_, i) => (i & 1 ? P.getZ(i >> 1) : P.getX(i >> 1)) / 900), 2)); } g.userData.snow = sg; return g;
}
// low snow mound hugging a tuft's base
export function moundGeo(r) {
 const R = .08 + r() * .07, g = new THREE.PlaneGeometry(R * 2.4, R * 2.4, 6, 6).rotateX(-Math.PI / 2), p = g.attributes.position;
 for (let i = 0; i < p.count; i++) { const d = Math.hypot(p.getX(i), p.getZ(i)) / R; p.setY(i, .03 + (d < 1 ? .03 * (1 - d * d) ** 1.5 * (.7 + r() * .6) : -.012)); }
 g.computeVertexNormals(); const u = g.attributes.uv, ox = r(), oz = r(); for (let i = 0; i < u.count; i++) u.setXY(i, ox + p.getX(i) / 900, oz - p.getZ(i) / 900); return g; // terrain-snow UV scale (repeat 300 = 3 m tile), random phase
}
// lake-edge reed clump (~1-2k tris): phragmites (5-sided tapered canes, 4-6 alternating ribbon leaves with the lowest dead, curled or snapped; feathery drooping panicles of
// branchlets and fine spikelets, pale buff going silver at the tip; ~1/4 snapped canes) or cattail (arching strap leaves, some broken, a few stems with brown heads, some fluffing).
// Clumps vary: ~30% are 1-3 lone canes, the rest 8-18, clump height ×.7-1.3. Each cane picks warm straw gold, bleached straw or dark brown off the base colour
export function reedGeo(r, col) {
 const B = bld(), V3 = THREE.Vector3, bc = col.toArray(), cat = r() < .25, la = r() * 6.283, lean = .04 + r() * .1, tint = f => bc.map(x => x * f), hk = .7 + r() * .6, few = r() < .3;
 const pal = () => { const p = r(); return (p < .35 ? bc.map((x, k) => x * [1.08, 1.02, .82][k]) : p < .6 ? bc.map((x, k) => x * [1.15, 1.15, 1.25][k]) : p < .8 ? bc.map((x, k) => x * [.8, .78, .75][k]) : bc.map((x, k) => x * [.55, .45, .35][k])).map(x => x * (.75 + r() * .5)); };
 // flat leaf: rises along azimuth b, arches over by droop; brk = snapped and hanging
 const leaf = (p0, b, L, w, up, hz, droop, cf) => { const d = new V3(Math.cos(b), 0, Math.sin(b)), m = 5, tw = (r() - .5) * 2.5, c = [];
  for (let k = 0; k <= m; k++) { const t = k / m, p = p0.clone().addScaledVector(d, L * hz * t).add(new V3(0, L * (up * t - droop * t * t), 0)); p.y = Math.max(.01, p.y); c.push(p); }
  B.rib(c, k => new V3(-d.z * Math.cos(tw * k / m), Math.sin(tw * k / m), d.x * Math.cos(tw * k / m)), k => k === m ? 0 : w * (1 - .6 * (k / m) ** 2), cf, .4); };
 const stem = (b0, h, a, snap, m) => { const ld = la + (r() - .5) * 2, ln = lean + r() * .16, kink = .5 + r() * .3, hq = mul((h * 1e5 | 0) ^ (la * 1e5 | 0)), bw = (hq() - .4) * 1.1, bd = hq() * 6.283, sg = hq() * .25, /* own stream: per-stem bow and top sag, no shared draws */
  at = t => b0.clone().add(new V3((Math.cos(ld) * ln * t + Math.cos(a) * .04 + Math.cos(bd) * bw * t) * h * t + Math.cos(ld) * sg * h * t ** 3, h * t - sg * h * t ** 3 * .5, (Math.sin(ld) * ln * t + Math.sin(a) * .04 + Math.sin(bd) * bw * t) * h * t + Math.sin(ld) * sg * h * t ** 3)), dn = new V3(Math.cos(a + 1) * .5, -.85, Math.sin(a + 1) * .5), c = []; let K;
  for (let k = 0; k <= m; k++) { const t = k / m; if (snap && t > kink) { K ??= at(kink); const p = K.clone().addScaledVector(dn, (t - kink) * h); p.y = Math.max(.02, p.y); c.push(p); } else c.push(at(t)); } return [c, ld]; };
 const on = (c, t) => { const q = t * (c.length - 1), i = Math.min(c.length - 2, q | 0); return c[i].clone().lerp(c[i + 1], q - i); };
 if (!cat) for (let s = 0, n = few ? 1 + r() * 3 | 0 : 8 + r() * 11 | 0; s < n; s++) {
  const a = r() * 6.283, rr = .03 + r() * (few ? .08 : .2), h = (.9 + r() * 1.5) * hk, snap = r() < .32, sc = pal(), m = 8, [c, ld] = stem(new V3(Math.cos(a) * rr, -.05, Math.sin(a) * rr), h, a, snap, m);
  B.tube(c, k => .0068 - .0038 * k / m, 5, k => sc.map(x => x * (.7 + .3 * k / m)));
  for (let j = 0, nl = 4 + r() * 3 | 0, b0 = r() * 6.283; j < nl; j++) { const dead = j < 2 && r() < .8, brk = dead && r() < .45, g = dead ? .3 + r() * .3 : r() * .12; // alternating sides, lowest dead: greyed, curled down or snapped
   leaf(on(c, .08 + .6 * j / nl + r() * .04), b0 + j * Math.PI + (r() - .5) * .6, (brk ? .1 : .28) + r() * .18, .015 + r() * .012, dead ? .15 + r() * .3 : .5 + r() * .4, brk ? .5 : 1, dead ? 1.6 + r() * 1.2 : .7 + r() * .6, () => sc.map(x => x * (.95 + r() * .15) + (.4 - x) * g)); }
  if (!snap && r() < .9) { const T = c[m], hd = new V3(Math.cos(ld), 0, Math.sin(ld)), Lp = .3 + r() * .2, pc = t => [.52, .42, .29].map((x, k) => (x + ([.82, .77, .68][k] - x) * t) * (.9 + r() * .2)); // panicle (big, pale, so it reads in the render): axis rises then droops downwind
   const ax = [0, 1, 2, 3, 4, 5].map(k => T.clone().addScaledVector(hd, Lp * .6 * k / 5).add(new V3(0, Lp * (.75 * k / 5 - .7 * (k / 5) ** 2), 0)));
   B.tube(ax, k => .003 - .0018 * k / 5, 3, k => pc(k / 5));
   for (let j = 0; j < 13; j++) { const t = .1 + .068 * j, p0 = on(ax, t), bb = ld + (j % 2 ? 1 : -1) * (.5 + r() * .9), L = (.15 - .07 * t) * (.8 + r() * .4), dd = new V3(Math.cos(bb) * .55, -.45 - r() * .4 - t * .3, Math.sin(bb) * .55).addScaledVector(hd, .5).normalize(), P = [0, .5, 1].map(u => p0.clone().addScaledVector(dd, L * u).add(new V3(0, -L * .25 * u * u, 0)));
    B.rib(P, () => new V3(-dd.z, .2, dd.x), k => [.012, .016, 0][k], k => pc(t * .6 + .2 * k), .5); // branchlet + 4 fine spikelets off it
    for (let e = 0; e < 4; e++) { const s0 = on(P, .25 + e * .2), sd = dd.clone().add(new V3((r() - .5) * .9, (r() - .3) * .5, (r() - .5) * .9)).normalize(); B.rib([s0, s0.clone().addScaledVector(sd, .035 + r() * .03)], () => new V3(-sd.z, .3, sd.x), k => k ? 0 : .011, () => pc(Math.min(1, t * .7 + .35)), .5); } } }
 } else {
  for (let s = 0, n = 9 + r() * 4 | 0; s < n; s++) { const a = r() * 6.283, brk = r() < .25, f = .8 + r() * .4; leaf(new V3(Math.cos(a) * .06 * r(), -.04, Math.sin(a) * .06 * r()), a + (r() - .5) * .8, .9 + r() * .7, .014 + r() * .008, 1.2 + r() * .7, .3 + r() * .25, brk ? 2.4 + r() : .4 + r() * 1.1, () => tint(f * (.85 + r() * .15)).map(x => x * .92)); }
  for (let s = 0, n = 2 + r() * 3 | 0; s < n; s++) {
   const a = r() * 6.283, h = 1.1 + r() * .5, m = 8, sc = pal(), [c] = stem(new V3(Math.cos(a) * .05, -.04, Math.sin(a) * .05), h, a, false, m), rh = .011 + r() * .005, fl = r() < .35, hl = .15 + r() * .07, T = c[m], d = T.clone().sub(c[m - 1]).normalize(), H0 = T.clone().addScaledVector(d, -.06 - hl);
   B.tube(c, k => .0055 - .0015 * k / m, 5, k => sc.map(x => x * (.8 + .2 * k / m)));
   B.tube([0, .1, .9, 1].map(q => H0.clone().addScaledVector(d, hl * q)), k => [.005, rh, rh, rh * .7][k], 6, () => r() < (fl ? .4 : .05) ? [.42, .37, .3] : [.1 + r() * .03, .06, .035]);
  }
 }
 return B.geo();
}
// boulder (2420 tris, ~.3 m radius) after infinigen's BoulderFactory: convex hull of 32 random points (as the radial distance to its support planes), sometimes a smaller block stacked on top (their top-face extrusion), squashed and sunk 15-30 %, then
// Worley F1 displacement at a coarse and a fine scale (their two voronoi DISPLACE passes) chips the faces, F2-F1 grooves crack them; crease-angle normals keep ridges sharp (their SHARP remesh + bevel).
// Albedo comes from the scanned map: vertex colour is only a multiplier (tint × cavity × damp base × lichen). Snow is a separate cap shell on up-facing parts in userData.snow (null without snow)
export function rockGeo(r, col, snow, o = {}) { // o.sink = [lo, hi] share of the height below ground (default .15-.3); o.cut = n extra flat fracture planes slicing the block (default 0)
 const n3 = createNoise3D(r), V3 = THREE.Vector3, v = new V3(), sd = r() * 1e6 | 0, S = .3, BV = .1, rq = mul(sd + 9); /* rq: own stream, so the new shape variety leaves the shared draws alone */
 // convex polytope: 16-23 random support planes of a random point cloud; ext(d, c) = where a ray from the origin along d leaves the body (0 if it misses)
 const hull = (sc, c) => { const P = [...Array(32)].map(() => new V3(r() * 2 - 1, r() * 2 - 1, r() * 2 - 1).multiply(sc)), m = P.reduce((a, q) => a.add(q), new V3()).divideScalar(32); P.forEach(q => q.sub(m));
  return { c, P: P.map(q => q.clone().add(c)), H: [...Array(13 + r() * 7 | 0)].map(() => { const n = new V3(r() * 2 - 1, r() * 2 - 1, r() * 2 - 1).normalize(); return [n, Math.max(...P.map(q => q.dot(n))) + n.dot(c)]; }) }; };
 // ext is clamped to the point cloud's own support along d: a direction few planes face left the polytope open there (a thin spike shooting out of the rock and its snow cap)
 const ext = ({ H, P }, d) => { let lo = 0, hi = 1e9, e = 0; for (const [n, o] of H) { const k = n.dot(d); if (Math.abs(k) < 1e-6) { if (o < 0) return 0; } else if (k > 0) { hi = Math.min(hi, o / k); e += Math.exp(-o / k / BV); } else lo = Math.max(lo, o / k); } const sp = Math.max(...P.map(q => q.dot(d))); return hi > lo && sp > 0 ? Math.min(-BV * Math.log(e), sp * 1.1) : 0; }; /* soft min = bevelled ridges (BV .1: sub-rounded glacial erratic; .055 was razor edged) */
 const A = hull(new V3(1, 1, 1), new V3()), B = r() < .4 ? hull(new V3(.45 + r() * .25, .4 + r() * .2, .45 + r() * .25), new V3((r() - .5) * .5, .5 + r() * .2, (r() - .5) * .5)) : null;
 for (let q = 0; q < (o.cut | 0); q++) A.H.push([new V3(r() * 2 - 1, r() * 1.2 - .4, r() * 2 - 1).normalize(), .4 + r() * .3]); // split along a crack: a big flat face
 const SC = [...Array(2 + r() * 3 | 0)].map(() => [new V3(r() * 2 - 1, r() * 1.4 - .5, r() * 2 - 1).normalize(), .72 + r() * .18, .04 + r() * .05]); // 2-4 shallow conchoidal flake scars: dished bites out of the ridges, so the outline is not a smooth pebble
 const hs = (i, j, k, s) => { let h = Math.imul(i, 73856093) ^ Math.imul(j, 19349663) ^ Math.imul(k, 83492791) ^ Math.imul(s + sd, 668265263); h = Math.imul(h ^ h >>> 13, 1274126177); return ((h ^ h >>> 16) >>> 0) / 4294967296; };
 const wor = (x, y, z) => { const X = Math.floor(x), Y = Math.floor(y), Z = Math.floor(z); let f1 = 9, f2 = 9; for (let a = -1; a < 2; a++) for (let b = -1; b < 2; b++) for (let e = -1; e < 2; e++) { const i = X + a, j = Y + b, k = Z + e, q = Math.hypot(i + hs(i, j, k, 0) - x, j + hs(i, j, k, 1) - y, k + hs(i, j, k, 2) - z); if (q < f1) { f2 = f1; f1 = q; } else if (q < f2) f2 = q; } return [f1, f2]; };
 // chunky, not a pancake: squash y .8-1.1; sh leans the upper half over one side (an overhang), uc pinches the foot in a little
 const sq = new V3(.85 + r() * .35, .8 + r() * .3, .85 + r() * .35), sh = new V3(r() - .5, 0, r() - .5).multiplyScalar(.35), uc = r() * .08, wc = 2.5 + r() * 2, cr = r() * 9, g = mergeVertices(new THREE.IcosahedronGeometry(1, 10).deleteAttribute('uv').deleteAttribute('normal')), p = g.attributes.position, n = p.count, F = new Float32Array(n), D = [], RA = new Float32Array(n);
 if (rq() < .35) sq.y *= .55 + rq() * .25; /* some rocks lie flattened */
 for (let i = 0; i < n; i++) { const d = v.fromBufferAttribute(p, i).normalize().clone(), ra = ext(A, d), rb = B ? ext(B, d) : 0; D.push(d); RA[i] = (rb ? BV * Math.log(Math.exp(ra / BV) + Math.exp(rb / BV)) : ra) * (1 - SC.reduce((a, [Dn, c, e]) => a + e * sstep(c, c + .2, d.dot(Dn)), 0)); }
 // the radius relaxed over the mesh (6 passes): polytope corners and knife ridges wear round, the big facets stay
 for (let it = 0, E = g.index.array; it < 6; it++) {
  const A = Float32Array.from(RA), W = new Float32Array(n).fill(1);
  for (let f = 0; f < E.length; f += 3) for (let k = 0; k < 3; k++) { const a = E[f + k], b = E[f + (k + 1) % 3]; A[a] += RA[b]; A[b] += RA[a]; W[a]++; W[b]++; }
  for (let i = 0; i < n; i++) RA[i] = A[i] / W[i];
 }
 const rm = RA.reduce((a, x) => a + x, 0) / n;
 for (let i = 0; i < n; i++) RA[i] += (rm - RA[i]) * .22; /* smoother large-scale form: pulled toward the mean radius, so fins and wedges fatten */
 for (let i = 0; i < n; i++) { const d = D[i], rad = RA[i], [f1, f2] = wor(d.x * wc * rad, d.y * wc * rad, d.z * wc * rad), [h1] = wor(d.x * 11 + 50, d.y * 11, d.z * 11);
  const crack = sstep(.09, 0, f2 - f1) * sstep(.1, .45, n3(d.x * 1.3 + cr, d.y * 1.3, d.z * 1.3)); F[i] = f1 - crack;
  v.copy(d).multiplyScalar(rad * (1 + f1 * .045 + h1 * .008 - crack * .03 + n3(d.x * 6, d.y * 6, d.z * 6) * .008)).multiply(sq);
  const pin = 1 - uc * sstep(0, -.65, d.y);
  v.x = v.x * pin + sh.x * Math.max(0, v.y + .3) ** 2;
  v.z = v.z * pin + sh.z * Math.max(0, v.y + .3) ** 2;
  p.setXYZ(i, v.x, v.y, v.z); }
 g.computeBoundingBox(); const bb = g.boundingBox, k = 4.4 / (bb.max.x - bb.min.x + bb.max.z - bb.min.z), sk = o.sink ?? [.15, .3], base = (bb.min.y + (bb.max.y - bb.min.y) * (sk[0] + r() * (sk[1] - sk[0]))) * k; g.scale(k, k, k).translate(0, -base, 0); g.computeVertexNormals(); // mean width 2.2 (.66 m)
 // NS / PB: normals and positions blurred over the mesh (6 neighbour passes), so the snow mask and the uv charts follow the rock's big shape, not its chips;
 // CV = (PB - p)·NS > 0 in hollows and creases, < 0 on knobs and arrises: the cavity term for the AO tint and where snow lies deeper
 const I0 = g.index.array, NS = Float32Array.from(g.attributes.normal.array), PB = Float32Array.from(p.array), CV = new Float32Array(n);
 const blur = (X, nrm) => {
  const A = Float32Array.from(X), W = new Float32Array(n).fill(1);
  for (let f = 0; f < I0.length; f += 3) for (let k = 0; k < 3; k++) { const a = I0[f + k], b = I0[f + (k + 1) % 3]; W[a]++; W[b]++; for (let q = 0; q < 3; q++) { A[a * 3 + q] += X[b * 3 + q]; A[b * 3 + q] += X[a * 3 + q]; } }
  for (let i = 0; i < n * 3; i += 3) { const l = nrm ? Math.hypot(A[i], A[i + 1], A[i + 2]) || 1 : W[i / 3]; X[i] = A[i] / l; X[i + 1] = A[i + 1] / l; X[i + 2] = A[i + 2] / l; }
 };
 for (let it = 0; it < 6; it++) {
  blur(NS, 1);
  blur(PB);
 }
 for (let i = 0; i < n; i++) CV[i] = (PB[i * 3] - p.getX(i)) * NS[i * 3] + (PB[i * 3 + 1] - p.getY(i)) * NS[i * 3 + 1] + (PB[i * 3 + 2] - p.getZ(i)) * NS[i * 3 + 2];
 // snow mask from the blurred normal: hollows hold it a little steeper, two noise octaves fray its edge; SB = the mask blurred again (depth, and the wet band under the cap's edge)
 const SN = new Float32Array(n), I = I0;
 for (let i = 0; i < n; i++) { v.fromBufferAttribute(p, i); SN[i] = Math.min(1, snow * 1.2) * sstep(.42, .8, NS[i * 3 + 1] + n3(v.x * 1.2, v.y * 1.2 + 5, v.z * 1.2) * .1 + n3(v.x * 4.5, v.y * 4.5, v.z * 4.5 + 3) * .07 + sstep(0, .06, CV[i]) * .15); }
 let SB = Float32Array.from(SN);
 for (let it = 0; it < 10 && snow > .02; it++) {
  const A = Float32Array.from(SB), W = new Float32Array(n).fill(1);
  for (let f = 0; f < I.length; f += 3) for (let k = 0; k < 3; k++) { const a = I[f + k], b = I[f + (k + 1) % 3]; A[a] += SB[b]; A[b] += SB[a]; W[a]++; W[b]++; }
  SB = A.map((x, i) => x / W[i]);
 }
 // colour multiplier: user tint (half desaturated, cooled to offset the warm scan), Worley pits and cracks, cavity AO, damp base, a wet band below the snow's edge, pale lichen on the upper sides, moss low down
 const c = new Float32Array(n * 3), cl = col.toArray(), lm = (cl[0] + cl[1] + cl[2]) / 3, tn = cl.map((x, k) => (lm + (x - lm) * .5) / (lm || 1) * .62 * (lm / .19) ** .4 * [.84, .98, 1.2][k]), LI = r() < .7 ? [.8, .86, .7] : [.85, .7, .45];
 for (let i = 0; i < n; i++) { v.fromBufferAttribute(p, i); const ny = NS[i * 3 + 1], ao = .5 + .5 * sstep(.05, -.03, CV[i]), cav = (.7 + .45 * sstep(0, .5, F[i]) + n3(v.x * 5, v.y * 5, v.z * 5) * .1) * ao, damp = (.5 + .5 * sstep(-.05, .35, v.y)) * (1 - .4 * sstep(.1, -.6, ny) * sstep(.9, 0, v.y)), /* undersides near the snow see little sky */ wet = 1 - .38 * sstep(.02, .18, SB[i]) * sstep(.45, .1, SN[i]) * sstep(.9, .5, ny), li = sstep(.4, .75, n3(v.x * 2.5 + 3, v.y * 2.5, v.z * 2.5)) * sstep(-.3, .4, ny) * .4;
  const mo = sstep(-.1, .45, n3(v.x * 3.3 + 9, v.y * 3.3, v.z * 3.3) + .25 * n3(v.x * 11, v.y * 11 + 4, v.z * 11)) * sstep(.45, -.1, ny) * sstep(.5, .05, v.y) * .6; /* moss on low, sky-shaded sides (dark green over the scan) */
  c.set(tn.map((x, k) => { const s = x * cav * damp * wet; const s2 = s + (LI[k] * x * 1.3 - s) * li; return s2 + ([.3, .46, .2][k] * wet - s2) * mo; }), i * 3); }
 g.setAttribute('color', new THREE.BufferAttribute(Float32Array.from(c, x => Math.min(.9, Math.max(0, x))), 3));
 // snow cap: a shell over the stone, lifted along the blurred normal by O, a smooth signed function of Q (the mask blurred 3 passes, less a frayed threshold). O leaves 0 with the same slope
 // it has going negative into the stone, so the cap's edge is where a smooth field crosses zero: a soft curve, not the stair of mesh triangles. Deeper towards the middle of the field (SB) and in hollows (CV);
 // then the shell is relaxed over itself away from its edge, so it drapes soft and thins over knobs until the stone breaks through, and the band just inside the edge is pushed out as an overhanging lip
 let cap = null;
 if (snow > .02) {
  let SQ = Float32Array.from(SN);
  for (let it = 0; it < 3; it++) {
   const A = Float32Array.from(SQ), W = new Float32Array(n).fill(1);
   for (let f = 0; f < I.length; f += 3) for (let k = 0; k < 3; k++) { const a = I[f + k], b = I[f + (k + 1) % 3]; A[a] += SQ[b]; A[b] += SQ[a]; W[a]++; W[b]++; }
   SQ = A.map((x, i) => x / W[i]);
  }
  const O = new Float32Array(n), Q = new Float32Array(n), sn = Math.min(1, snow * 1.3), M = new Int32Array(n).fill(-1), P = [], J = [], R = [];
  for (let i = 0; i < n; i++) {
   v.fromBufferAttribute(p, i);
   Q[i] = SQ[i] - .28 + .1 * n3(v.x * 2.5 + 11, v.y * 2.5, v.z * 2.5);
   const L = (.04 + (.24 * sstep(.1, .9, SB[i]) + 2 * Math.max(0, Math.min(.05, CV[i]))) * sn) * (1 + .3 * n3(v.x * 2.2 + 7, v.y * 2.2, v.z * 2.2) + .1 * n3(v.x * 6, v.y * 6 + 2, v.z * 6));
   O[i] = Q[i] > 0 ? L * (1 - Math.exp(-Q[i] / .07)) : Math.max(-.05, Q[i] * L / .07);
  }
  for (let f = 0; f < I.length; f += 3) {
   if (Math.max(O[I[f]], O[I[f + 1]], O[I[f + 2]]) <= 0) continue;
   for (let k = 0; k < 3; k++) {
    const i = I[f + k];
    if (M[i] < 0) {
     M[i] = P.length / 3;
     v.fromBufferAttribute(p, i).addScaledVector(new V3(NS[i * 3], NS[i * 3 + 1], NS[i * 3 + 2]), O[i] - .004);
     P.push(v.x, v.y, v.z);
     R.push(Q[i] > .12 ? .5 : 0);
    }
    J.push(M[i]);
   }
  }
  for (let it = 0; it < 4; it++) {
   const A = new Float32Array(P.length), W = new Float32Array(R.length);
   for (let f = 0; f < J.length; f += 3) for (let k = 0; k < 3; k++) { const a = J[f + k], b = J[f + (k + 1) % 3]; W[a]++; W[b]++; for (let q = 0; q < 3; q++) { A[a * 3 + q] += P[b * 3 + q]; A[b * 3 + q] += P[a * 3 + q]; } }
   for (let i = 0; i < R.length; i++) if (R[i] && W[i]) for (let q = 0; q < 3; q++) P[i * 3 + q] += (A[i * 3 + q] / W[i] - P[i * 3 + q]) * R[i];
  }
  for (const [i, j] of M.entries()) if (j >= 0) { const nx = NS[i * 3], nz = NS[i * 3 + 2], hl = Math.hypot(nx, nz) || 1, ov = 1.2 * Math.max(0, O[i]) * sstep(.35, .1, Q[i]); /* continuous through the edge (0 there), so the lip has no teeth */ P[j * 3] += nx / hl * ov; P[j * 3 + 2] += nz / hl * ov; }
  // contact drift: a bank against the stone's ground line (its footprint at y 0, per 11° sector), heavier on the windward side; its normals bend to straight up as it runs out, so it shades like the ground snow it tucks under
  const NF = 32, RF = new Float32Array(NF);
  for (let i = 0; i < n; i++) { const y = p.getY(i); if (y > -.06 && y < .12) { const a = (Math.atan2(p.getZ(i), p.getX(i)) / 6.2832 + 1) * NF | 0; RF[a % NF] = Math.max(RF[a % NF], Math.hypot(p.getX(i), p.getZ(i))); } }
  const R0 = Math.max(...RF), RS = RF.map((x, a) => ((RF[(a + NF - 1) % NF] || R0) + 2 * (x || R0) + (RF[(a + 1) % NF] || R0)) / 4), gs = [];
  if (J.length) { const cg = new THREE.BufferGeometry(); cg.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); cg.setIndex(J); cg.computeVertexNormals(); gs.push(cg); }
  if (o.bank !== false && R0 > 0) {
   const bg = bank(ringFoot(a => RS[Math.round(a / 6.2832 * NF - .5 + NF) % NF] * .88, NF), { n3, h: .12 + .42 * Math.min(1, snow), w: .5 + .6 * snow + R0 * .25, wind: WIND, lee: .25, o: 3 }), bp = bg.attributes.position, bn = bg.attributes.normal;
   for (let i = 0; i < bp.count; i++) { v.fromBufferAttribute(bp, i); bp.setY(i, v.y + Math.min(1, snow) * (1 - Math.min(1, (i / NF | 0) / 3)) ** 2 * (.2 * n3(v.x * 1.4, 7, v.z * 1.4) + .06 * n3(v.x * 6, 3, v.z * 6))); } /* the drift's top edge rides up and down the stone, no level waterline */
   bg.computeVertexNormals();
   for (let i = 0; i < bn.count; i++) { v.fromBufferAttribute(bn, i).lerp(new V3(0, 1, 0), sstep(2, 5, i / NF | 0)).normalize(); bn.setXYZ(i, v.x, v.y, v.z); }
   gs.push(bg);
  }
  if (gs.length) {
   cap = mergeGeometries(gs);
   cap.scale(S, S, S);
   const cp = cap.attributes.position;
   cap.setAttribute('color', new THREE.Float32BufferAttribute(Array.from({ length: cp.count }, () => SNOW).flat(), 3));
   cap.setAttribute('uv', new THREE.Float32BufferAttribute(Array.from({ length: cp.count * 2 }, (_, i) => (i & 1 ? cp.getZ(i >> 1) : cp.getX(i >> 1)) / 900), 2));
  }
 }
 // uv: box projection chosen per triangle from the blurred normal (out is g unindexed, vertex i = g.index[i]), so charts are large and no triangle straddles two projections (no smeared streaks)
 const out = toCreasedNormals(g, .5).scale(S, S, S), op = out.attributes.position, uv = new Float32Array(op.count * 2), U = 1.3;
 for (let f = 0; f < op.count; f += 3) {
  const a = [0, 1, 2].map(q => Math.abs(NS[I0[f] * 3 + q] + NS[I0[f + 1] * 3 + q] + NS[I0[f + 2] * 3 + q])), d = a.indexOf(Math.max(...a));
  for (let i = f; i < f + 3; i++) { const x = op.getX(i) * U, y = op.getY(i) * U, z = op.getZ(i) * U; uv.set(d === 1 ? [x, z] : d === 0 ? [z, y] : [x, y], i * 2); }
 }
 out.setAttribute('uv', new THREE.BufferAttribute(uv, 2)); out.userData.snow = cap; return out;
}
// fallen branch (≈200 tris): bent limb lying on the snow, 2-3 forks with twigs, grey-brown bark, snow on the upward faces
export function branchGeo(r, col, snow) {
 const B = bld(), V3 = THREE.Vector3, L = .8 + r() * .5, tn = col.toArray(), bk = tn.map((x, k) => .025 + x * .15 + [.01, .005, 0][k]);
 const cf = (f, sc = r()) => { const q = (L * 977 + f * 313) % 6.283; return (k, nn) => { const s = Math.min(1, snow * (.4 + sc) * sstep(.35, .9, nn.y)), st = .78 + .22 * Math.sin(Math.atan2(nn.x, nn.z) * 5 + k * 1.7 + q) * Math.sin(k * 3.1 + q * 2), kn = Math.sin(k * 5.3 + q) > .86 ? .55 : 1; const li = Math.sin(k * 2.1 + Math.atan2(nn.x, nn.z) * 2 + q) * Math.sin(k * .9 + q * 3) * (1 - s), lc = Math.max(0, Math.min(1, (li - .35) * 3)) * .75, lg = [.4, .45, .33]; return bk.map((x, i) => { const v = x * f * st * kn; return (v + (lg[i] - v) * lc) + (.86 - (v + (lg[i] - v) * lc)) * s; }); }; }; /* lichen: grey-green patches on the sides */
 const lim = (p0, d, len, r0, m, sides, y0, fx, tp = .8, q = r) => { const bend = new V3(q() - .5, (q() - .3) * .4, q() - .5).multiplyScalar(len * .25), c = [...Array(m + 1)].map((_, k) => { const p = p0.clone().addScaledVector(d, len * k / m).addScaledVector(bend, Math.sin(k / m * Math.PI)); p.y = Math.max(p.y, y0); fx?.(p, k / m); return p; }); const kk = (len * 1e3 | 0) % m; const rq = len * 777 % 6.283; B.tube(c, (k, a = 0) => r0 * (1 - tp * (k / m) ** 1.2) * (k === kk && k > 0 ? 1.45 : 1 + .12 * Math.sin(k * 2.9 + len * 40)) * (1 + .13 * Math.sin(a * 2 + k * .8 + rq) + .09 * Math.sin(a * 3 - k * 1.7 + rq * 2)), sides, cf(.8 + q() * .4, q())); return c; }; /* irregular cross-section: lumpy ridges that drift along the limb */
 const r0 = .018 + r() * .01;
 /* contact with the snow: a separate hash RNG (never shifts r). Lying limbs sink partly in, undulating along the length, with a sideways wobble; about 1 in 3 is propped at an angle, one end buried, the other raised */
 const hh = mul((L * 1e5 + r0 * 1e7) | 0),
  prop = hh() < .35,
  rise = .25 + hh() * .45,
  dip = .018 + hh() * .025,
  ph = hh() * 6.283,
  wob = (hh() - .5) * .12,
  kt = .3 + hh() * .4, kz = (hh() - .5) * .22, kx = (hh() - .5) * .1; // crooked limb: a sharp dog-leg at kt
 const fx = (p, t) => {
  p.z += wob * Math.sin(t * Math.PI * 1.5 + ph) + kz * Math.max(0, 1 - Math.abs(t - kt) * 3.5) + kz * .6 * (t > kt) * Math.min(1, (t - kt) * 3);
  p.x += kx * Math.max(0, 1 - Math.abs(t - kt) * 3.5);
  if (prop) p.y += rise * L * t - .03 * (1 - t);
  else p.y -= dip * (.5 + .5 * Math.sin(t * 7 + ph));
 };
 const main = lim(new V3(-L / 2, 0, 0), new V3(1, 0, (r() - .5) * .3).normalize(), L, r0, 10, 7, (prop ? .02 : .006) + r0 * .2, fx, .5);
 for (let i = 0, n = 2 + r() * 2 | 0; i < n; i++) { const fc = lim(main[1 + r() * 4 | 0], new V3(.7, .15 + r() * .35, (r() < .5 ? 1 : -1) * (.5 + r() * .5)).normalize(), .2 + r() * .3, .008, 4, 4, .03);
  for (let j = 0; j < 2; j++) if (r() < .7) lim(fc[1 + r() * 2 | 0], new V3(.6, .3 + r() * .4, (r() - .5) * 1.6).normalize(), .06 + r() * .12, .0035, 3, 3, .03); }
 /* snapped, jagged ends, extra side twigs, a late fork: own hash RNG, r never shifts */
 const M = main.length - 1, pale = f => () => [.5, .42, .31].map(x => x * f), splint = (c, i, up) => { const T = c[i], d = T.clone().sub(c[i + (up ? -1 : 1)]).normalize(), s0 = hh() * 6.283;
  for (let j = 0, n = 3 + (hh() * 3 | 0); j < n; j++) { const a = s0 + j * 2.2 + hh(), dd = d.clone().add(new V3(Math.cos(a) * .35, (hh() - .3) * .3, Math.sin(a) * .35)).normalize(), ln = .025 + hh() * .075, sv = new V3(-dd.z, 0, dd.x);
   B.rib([T.clone(), T.clone().addScaledVector(dd, ln * .55).add(new V3(0, (hh() - .5) * .01, 0)), T.clone().addScaledVector(dd, ln).add(new V3(0, (hh() - .5) * .02, 0))], () => sv, k => [r0 * .55, r0 * .35, 0][k], pale(.9 + hh() * .2), .3); } };
 splint(main, M, 1); if (hh() < .6) splint(main, 0, 0);
 for (let i = 0, n = 2 + (hh() * 3 | 0); i < n; i++) { const b = main[1 + (hh() * (M - 2) | 0)], tw = lim(b, new V3(.35 + hh() * .5, .2 + hh() * .5, (hh() < .5 ? 1 : -1) * (.5 + hh() * .5)).normalize(), .05 + hh() * .12, .0045, 3, 3, .02, undefined, .8, hh);
  if (hh() < .5) lim(tw[tw.length - 1], new V3(.5, .3 + hh() * .3, (hh() - .5) * 1.5).normalize(), .03 + hh() * .05, .0025, 2, 3, .02, undefined, .8, hh); }
 if (hh() < .6) { const fc = lim(main[M - 3], new V3(.75, .2 + hh() * .3, (hh() < .5 ? 1 : -1) * (.35 + hh() * .4)).normalize(), .15 + hh() * .2, r0 * .55, 4, 4, .02, undefined, .5, hh); splint(fc, fc.length - 1, 1); }
 const g = B.geo();
 /* contact snow: a drift hugging the buried stretch of the main limb (only where it lies low), same uv convention as grass snow */
 if (snow > .05) { const lo = main.filter(p => p.y < r0 * 3.2); if (lo.length > 1) { const Sn = bld(); Sn.tube(lo.map(p => p.clone().setY(p.y - r0 * .35)), k => r0 * (1.05 + .5 * snow) * (.8 + .3 * Math.sin(k * 2.3 + ph)), 5, () => [1, 1, 1]); const sg = Sn.geo(), P = sg.attributes.position; sg.setAttribute('uv', new THREE.Float32BufferAttribute(Array.from({ length: P.count * 2 }, (_, i) => (i & 1 ? P.getZ(i >> 1) : P.getX(i >> 1)) / 900), 2)); g.userData.snow = sg; } }
 return g;
}
export function propGeo(type, seed, snow, sparse, color = '#7a6c55') {
 const r = mul(seed * 613 + 5), col = new THREE.Color(color);
 return type === 'dry grass' ? grassGeo(r, sparse, snow, col) : type === 'rocks' ? rockGeo(r, col, snow) : type === 'branches' ? branchGeo(r, col, snow) : reedGeo(r, col);
}
// signpost place names, Old Norse-like, spelled for the 16 Younger Futhark runes (main.js RUNE): þ thorn, R = yr, ':' word divider
export const RUNEW = ['birka', 'hiþabu', 'skuhr', 'ulfstaþir', 'tunsbirk', 'haukaþal', 'kuþhaim', 'nurþrsta', 'fiskibu', 'stainbru', 'miþkarþ', 'hulmr', 'asbu', 'uiþir', 'sikþun', 'kaupaukR', 'raunis', 'bruhus', 'iarnbiri', 'skukr'];
// ---------- props: single placeable objects at real size (m), weathered, snow on up-facing surfaces, sunk a little; geometry cached per type+seed+snow, one merged mesh per material ----------
export const PROPS = ['fallen log', 'tree stump', 'woodpile', 'bench', 'split-rail fence', 'wire fence', 'signpost', 'lamp post', 'hunting hut', 'sled', 'boulder', 'cairn', 'bird feeder', 'snowman', 'broken branch', 'outcrop', 'spire', 'jetty'], propC = new Map();
export function propMake(type, seed, snow, run) { // run: a drawn fence, see fenceRun
 const r = mul(seed * 7919 + PROPS.indexOf(type) * 131 + 17), n3 = createNoise3D(r), wind = seed * 2.39996 % 6.2832, V3 = THREE.Vector3, M4 = THREE.Matrix4, G = {}, j = (a, b) => a + r() * (b - a), X = new V3(1, 0, 0), Y = new V3(0, 1, 0), sp = r() < .5 ? 'Oak' : 'Ash';
 const mix = (a, b, t) => a.map((x, i) => x + (b[i] - x) * t), SN = SNOW, GW = [.4, .37, .33], BK = [.19, .16, .13], IRON = [.05, .055, .05], PALE = [.6, .52, .4], MOSS = [.17, .22, .07], LICH = [.42, .44, .36];
 const T = (x, y, z, ry = 0, rx = 0, rz = 0) => new M4().compose(new V3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)), new V3(1, 1, 1));
 // colour c(v, n) (sRGB, made linear here except snow) in the part's own frame (wood grain along its x), place with m, uv projected per face (1 tile/m) unless the part brings its own; up faces collect snow
 const add = (k, g, c, m, sn = 1) => {
  for (const a in g.attributes) if (!['position', 'normal', 'uv', 'color'].includes(a)) g.deleteAttribute(a);
  if (g.index) g = g.toNonIndexed(); if (!g.attributes.normal) g.computeVertexNormals();
  const P = g.attributes.position, N = g.attributes.normal, n = P.count, v = new V3(), w = new V3(), C = g.attributes.color?.array ?? new Float32Array(n * 3), U = ['bark', 'scan', 'rock', 'rsnow', 'end', 'carrot', 'knit', 'rune', 'log', 'plank'].includes(k) && g.attributes.uv ? null : new Float32Array(n * 2);
  for (let i = 0; i < n; i++) { v.fromBufferAttribute(P, i); w.fromBufferAttribute(N, i); if (c) { const q = typeof c === 'function' ? c(v, w) : c; C.set(k === 'snow' || k === 'rsnow' ? q : q.map(x => x ** 2.2), i * 3); }
   if (U) { const ax = Math.abs(w.x), ay = Math.abs(w.y), az = Math.abs(w.z); const q = ay > ax && ay > az ? [v.x, v.z] : ax > az ? [v.z, v.y] : [v.x, v.y]; U.set(k === 'gwood' ? q.reverse() : q, i * 2); } } /* gwood: the scan's grain runs along v */
  if (U) g.setAttribute('uv', new THREE.BufferAttribute(U, 2)); if (m) g.applyMatrix4(m);
  if (sn && snow) { const { w } = snowCoat(g, { amount: Math.min(1, snow * 1.3) * sn, n3, cap: false }); for (let i = 0; i < n; i++) if (w[i] > 0) C.set(mix(C.subarray(i * 3, i * 3 + 3), SN, w[i]), i * 3); } // the shared snow-coat rule: up-facing, sheltered, lee side
  g.setAttribute('color', new THREE.BufferAttribute(C.map(x => Math.min(.9, Math.max(0, x))), 3)); (G[k] ??= []).push(g); return g;
 };
 // uv for the scanned wood (grain along v): grain along local axis ax, s m per tile, across = the face's other axis; one: fit one of the 5 planks of wood_planks_grey across the part (seams stay off a board)
 const guv = (g, ax, s, one) => {
  g.computeBoundingBox();
  const P = g.attributes.position, N = g.attributes.normal, sz = g.boundingBox.getSize(new V3()).toArray(), pk = r() * 5 | 0, o = r() * 9, U = new Float32Array(P.count * 2), fl = hh(pk * 7.1 + o, 9) > .5 ? -1 : 1, ss = s * (.85 + .3 * hh(o, 10)), sh = .04 * (hh(o, 11) - .5); // per-board: mirror, grain scale, which part of the plank map
  for (let i = 0; i < P.count; i++) {
   const p = [P.getX(i), P.getY(i), P.getZ(i)], n = [N.getX(i), N.getY(i), N.getZ(i)].map(Math.abs), d = n.indexOf(Math.max(...n)), c = [0, 1, 2].find(q => q !== ax && q !== d), l = d === ax ? 3 - ax - c : ax;
   U.set([one ? .2 * (pk + .5 + sh + .86 * fl * (p[c] / sz[c])) : p[c] / s, (p[l] + o) / ss], i * 2);
  }
  g.setAttribute('uv', new THREE.BufferAttribute(U, 2));
  return g;
 };
 // rock with its snow cap shell (rockGeo userData.snow)
 const rock = (g, m) => { const c = g.userData.snow; add('rock', g, null, m, 0); if (c) add('rsnow', c, null, m, 0); }; /* rsnow: the terrain's snow material, uv and tint set per placement in main.js builders.prop */
 // parametric grid f(u, v) -> xyz; closed: u wraps (seam normals averaged)
 const surf = (nu, nv, f, closed) => {
  const P = [], U = [], I = []; for (let b = 0; b <= nv; b++) for (let a = 0; a <= nu; a++) { P.push(...f(a / nu, b / nv)); U.push(a / nu, b / nv); }
  for (let b = 0; b < nv; b++) for (let a = 0; a < nu; a++) { const q = b * (nu + 1) + a, s = q + nu + 1; I.push(q, s, q + 1, s, s + 1, q + 1); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(U, 2)); g.setIndex(I); g.computeVertexNormals();
  if (closed) { const Nn = g.attributes.normal, a = new V3(), b = new V3(); for (let q = 0; q <= nv; q++) { const i = q * (nu + 1), k = i + nu; a.fromBufferAttribute(Nn, i).add(b.fromBufferAttribute(Nn, k)).normalize(); Nn.setXYZ(i, a.x, a.y, a.z); Nn.setXYZ(k, a.x, a.y, a.z); } }
  return g;
 };
 // tube p0 -> p1 bowed sideways by bow, radius rf(v, angle); angle 0 is the upper side; metric uv for bark
 const limb = (k, p0, p1, rf, c, o = {}) => {
  const d = p1.clone().sub(p0), L = d.length(); d.normalize(); const e1 = (Math.abs(d.y) < .95 ? Y.clone().addScaledVector(d, -d.y) : X.clone().addScaledVector(d, -d.x)).normalize(), e2 = new V3().crossVectors(d, e1), bw = o.bow ?? new V3();
  const at = v => p0.clone().addScaledVector(d, L * v).addScaledVector(bw, Math.sin(Math.PI * v)), g = surf(o.nu ?? 8, o.nv ?? 4, (u, v) => { const a = -u * 6.2832, R = rf(v, a); return at(v).addScaledVector(e1, Math.cos(a) * R).addScaledVector(e2, Math.sin(a) * R).toArray(); }, true);
  const uv = g.attributes.uv, nr = Math.max(1, Math.round(rf(.5, 0) * (o.tex ? 6.2832 * o.tex : 25))), sv = L * (o.tex ?? 1); for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * nr + (o.uo ?? 0), uv.getY(i) * sv + (o.vo ?? 0)); // tex: tiles per metre (scanned bark), else the procedural bark's repeat
  add(k, g, c, null, o.sn ?? 0); return { at, d, e1, e2, L };
 };
 // end cap of a limb (end 0/1): off(angle, rho) pushes it out along the axis (splinters); polar uv onto the end-grain texture
 const disc = (k, lb, end, rf, off, c, nu = 14, nv = 1, rot = r() * 6.28) => {
  const { at, d, e1, e2 } = lb, s = end ? 1 : -1, cp = at(end), g = surf(nu, nv, (u, v) => { const a = s * u * 6.2832, R = rf(end, a) * v; return cp.clone().addScaledVector(e1, Math.cos(a) * R).addScaledVector(e2, Math.sin(a) * R).addScaledVector(d, s * off(a, v)).toArray(); });
  const uv = g.attributes.uv; for (let i = 0; i < uv.count; i++) { const a = s * uv.getX(i) * 6.2832 + rot, q = uv.getY(i) * .5; uv.setXY(i, .5 + q * Math.cos(a), .5 + q * Math.sin(a)); }
  add(k, g, c, null, k === 'end' ? .7 : 1);
 };
 // snow (shapes from snow.js): cap along a limb sampled in n rings, pillow on a flat top, round cap on a post / stump top, bank around a post's foot
 const sn = (g, m) => snow > .02 && add('snow', g, SN, m, 0), so = () => r() * 50,
  /* rsnow: the terrain's snow material (world uv, terrain tint and normals set per placement in main.js builders.prop), so snow lying on the ground and on a log match */
  snT = (g, m) => snow > .02 && add('rsnow', g, SN, m, 0);
 const capL = (lb, rf, n, o) => sn(capAlong([...Array(n + 1)].map((_, k) => lb.at(k / n)), (k, a) => rf(k / n, a), { n3, r, o: so(), ...o }));
 const capT = (C, rad, o) => snT(capAlong(C, rad, { n3, r, o: so(), ...o }));
 const pil = (w, d, h, m, s = 3, ov = .12, po = {}) => sn(pillow(w, d, h, { n3, s, ov, o: so(), ...po }), m);
 const capP = (R, h, p, o) => h > .002 && sn(capTop(typeof R === 'function' ? R : () => R, h, { n3, o: so(), ...o }), T(p.x, p.y, p.z));
 const drift = (x, z, R = .3, rp = .05, y = 0) => sn(bank(ringFoot(() => rp * .8, 12), { n3, h: .02 + snow * .07, w: R, wind, o: so() }), T(x, y, z));
 // box beam a -> b (w across, h up), grain along it
 const bm = (k, a, b, w, h, c, up = Y, sn = 1, M) => {
  a = new V3(...a); b = new V3(...b); const x = b.clone().sub(a), L = x.length(); x.normalize(); const z = new V3().crossVectors(x, up); if (z.lengthSq() < 1e-6) z.crossVectors(x, X); z.normalize();
  const m = new M4().makeBasis(x, new V3().crossVectors(z, x), z).setPosition(a.add(b).multiplyScalar(.5)); const bx = new THREE.BoxGeometry(L, h, w, Math.max(1, Math.ceil(L * 3)), 1, 1); return add(k, k === 'plank' ? guv(bx, 0, .6, 1) : bx, c, M ? M.clone().multiply(m) : m, sn);
 };
 // hash noise that never touches the seeded rng, so adding weathering cannot shift existing placements
 const hh = (a, b = 0) => {
  const q = Math.sin(a * 12.9898 + b * 78.233 + seed * 3.17) * 43758.5453;
  return q - Math.floor(q);
 };
 // per-board weathering on a colour: value and warm/cool shift per board, dark grain streaks along the board
 const wear = (c, id) => {
  const val = .78 + .34 * hh(id, 1);
  const tint = [1 + .08 * (hh(id, 2) - .5), 1, 1 - .1 * (hh(id, 2) - .5)];
  return (v, w) => {
   const q = typeof c === 'function' ? c(v, w) : c;
   const st = 1 + .12 * n3(v.x * .6 + id, v.y * 26, v.z * 26), sn2 = 1 - .3 * hh(id, 6) * sstep(.45, .8, n3(v.x * 1.3 + id, 5, v.z * 9)); // water stain: a dark run on part of the board
   return q.map((x, i) => x * val * tint[i] * st * sn2);
  }
 }
 // weathered board a -> b: rounded (superellipse) section, bow, lean, slight twist and wobble; metal and paint stay straight beams
 const wbm = (k, a, b, w, h, c, up = Y, sn = 1, M, e = 6) => {
  if (!['gwood', 'wood', 'plank', 'twood'].includes(k)) return bm(k, a, b, w, h, c, up, sn, M);
  const id = a[0] * 7.3 + a[1] * 13.1 + a[2] * 5.7 + b[0] * 3.9 + b[1] * 2.3
  a = new V3(...a);
  b = new V3(...b);
  const x = b.clone().sub(a)
  const L = x.length()
  x.normalize()
  const z = new V3().crossVectors(x, up)
  if (z.lengthSq() < 1e-6) z.crossVectors(x, X);
  z.normalize()
  const m = new M4().makeBasis(x, new V3().crossVectors(z, x), z).setPosition(a.add(b).multiplyScalar(.5))
  const sg = (t, p) => Math.sign(t) * Math.abs(t) ** p
  const wy = (hh(id, 3) - .5) * .014 * Math.min(L, 2)
  const wz = (hh(id, 4) - .5) * .012 * Math.min(L, 2)
  const tw = (hh(id, 5) - .5) * .07
  const sec = (an, t, sc) => {
   let yy = sg(Math.cos(an), 2 / e) * h / 2 * sc
   let zz = sg(Math.sin(an), 2 / e) * w / 2 * sc
   const wob = .05 * Math.min(w, h) * n3(t * 4 + id, Math.cos(an), Math.sin(an))
   yy += wob;
   zz += wob;
   const ta = tw * (t - .5)
   const y2 = yy * Math.cos(ta) - zz * Math.sin(ta)
   const z2 = yy * Math.sin(ta) + zz * Math.cos(ta)
   const bw = Math.sin(Math.PI * t)
   return [(t - .5) * L, y2 + wy * bw, z2 + wz * bw]
  }
  const nx = Math.max(2, Math.min(14, Math.ceil(L * 6)))
  const body = surf(16, nx, (u, t) => sec(-u * 6.2832, t, 1), true)
  const cap = ec => surf(16, 2, (u, v) => sec((ec ? 1 : -1) * u * 6.2832, ec, v))
  const wc2 = wear(c, id)
  const mm = M ? M.clone().multiply(m) : m
  const bg = add(k, k === 'plank' ? guv(body, 0, .6, 1) : body, wc2, mm, sn)
  add(k, cap(0), wc2, mm, sn)
  add(k, cap(1), wc2, mm, sn)
  return bg
 }
 // prism: polygon in the (y, z) plane extruded along x; smooth(y, z) at an edge midpoint = round (bark) edge; caps -> group ck, uv around the log centre / uvR
 const prism = (k, poly, L, c, m, ck = k, cc = c, smooth, uvR, sn = 1) => {
  if (poly.reduce((s, p, i) => { const q = poly[(i + 1) % poly.length]; return s + p[0] * q[1] - q[0] * p[1]; }, 0) < 0) poly = poly.slice().reverse();
  const n = poly.length, h = L / 2, cy = poly.reduce((s, p) => s + p[0], 0) / n, cz = poly.reduce((s, p) => s + p[1], 0) / n, P = [], Nn = [], Pc = [], Nc = [], Uc = [];
  for (let i = 0; i < n; i++) {
   const [y0, z0] = poly[i], [y1, z1] = poly[(i + 1) % n], f = new V3(0, z1 - z0, y0 - y1).normalize(), rd = smooth?.((y0 + y1) / 2, (z0 + z1) / 2), nv = (y, z) => rd ? new V3(0, y, z).normalize() : f;
   for (const [x, y, z] of [[-h, y0, z0], [h, y1, z1], [h, y0, z0], [-h, y0, z0], [-h, y1, z1], [h, y1, z1]]) { P.push(x, y, z); Nn.push(...nv(y, z).toArray()); }
   for (const [x, y, z] of [[h, cy, cz], [h, y0, z0], [h, y1, z1], [-h, cy, cz], [-h, y1, z1], [-h, y0, z0]]) { Pc.push(x, y, z); Nc.push(Math.sign(x), 0, 0); Uc.push(.5 + y / (uvR || 1) * .5, .5 + z / (uvR || 1) * .5); }
  }
  const mk = (p, nn, u) => { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nn, 3)); if (u) g.setAttribute('uv', new THREE.Float32BufferAttribute(u, 2)); return g; };
  add(k, mk(P, Nn), c, m, sn); add(ck, mk(Pc, Nc, uvR && Uc), cc, m, sn);
 };
 // weathered wood colour, grain along axis ax of the part's frame; bark with moss on the shaded sides and lichen spots
 const wc = (b, f = 1, ax = 0) => { const o = r() * 99, t = f * j(.85, 1.12); return v => { const p = [v.x, v.y, v.z], g = n3(p[ax] * .7 + o, p[(ax + 1) % 3] * 18, p[(ax + 2) % 3] * 18), q = n3(v.x * 5, v.y * 5 + o, v.z * 5); return b.map(x => x * t * (1 + .15 * g + .08 * q)); }; };
 const bc = (moss = .6, b = BK) => { const o = r() * 99; return (v, w) => { const t = .7 + .6 * (n3(v.x * 6 + o, v.y * 6, v.z * 6) * .5 + .5), m = moss * sstep(.15, .55, n3(v.x * 2.2, v.y * 3 + o, v.z * 2.2)) * sstep(-.7, 0, w.y) * (1 - sstep(.6, .95, w.y)), l = sstep(.5, .75, n3(v.x * 8 + o, v.y * 8, v.z * 8)) * .7; return mix(mix(b.map(x => x * t), MOSS, m), LICH, l * (1 - m)).map(x => x * (.7 + .3 * sstep(0, .12, v.y))); }; };
 // bark breakage: patches where the bark has fallen away show pale grey wood; moss pads on the upper side (the part's own noise, no extra draws)
 const bk = (c, f = 1) => { const o = 37.7; return (v, w) => { const b = c(v, w), m = sstep(.55, .75, n3(v.x * 3 + o, v.y * 3, v.z * 3 + 4)) * f, mo = sstep(.2, .6, n3(v.x * 4 + 9, v.y * 4 + o, v.z * 4)) * sstep(.35, .85, w.y) * .55 * f; return mix(mix(b, [.58, .55, .5], m * .8), [.4, .55, .2], mo); }; };
 // multiplier over the scanned bark (its own albedo): tone patches, darker damp underside, moss on the shaded flanks
 const sk = (moss = .6) => { const o = r() * 99; return (v, w) => { const t = .6 + .4 * (n3(v.x * 1.6 + o, v.y * 1.6, v.z * 1.6) * .5 + .5), m = moss * sstep(.1, .5, n3(v.x * 2.2, v.y * 3 + o, v.z * 2.2)) * sstep(-.7, 0, w.y) * (1 - sstep(.6, .95, w.y)); return mix([.95, .9, .86].map(x => x * t), [.5, .66, .28], m).map(x => x * (.62 + .38 * sstep(-.02, .14, v.y))); }; };
 // weathered end grain around centre cp (axis ~x): darker heartwood, pale grey sapwood, darker rim; the ring map adds rings and checks
 const endF = (cp, d, R) => { const o = r() * 9, w = new V3(), u = new V3().crossVectors(d, Math.abs(d.y) < .9 ? Y : X).normalize(), t = new V3().crossVectors(d, u); return v => { w.subVectors(v, cp); const ca = Math.atan2(w.dot(u), w.dot(t)), q = w.addScaledVector(d, -w.dot(d)).length() / R, ck = sstep(.05, 0, Math.abs(n3(Math.cos(ca) * 2.2 + o, Math.sin(ca) * 2.2, o * .7))) * sstep(.12, .3, q); /* radial drying checks */ return mix([.42, .36, .31], [.74, .74, .73], sstep(.2, .6, q + .1 * n3(v.x * 14 + o, v.y * 14, v.z * 14))).map(x => x * (.85 + .15 * n3(v.x * 30, v.y * 30, v.z * 30 + o)) * (1 - .3 * sstep(.86, 1, q)) * (1 - .55 * ck)); }; };
 const splinter = v => mix(PALE, [.38, .35, .31], .45 + .3 * n3(v.x * 9, v.y * 9, v.z * 9)), endC = [.88, .86, .82];
 // pitched roof of scanned planks running down the slope; snow: one solid slab per half (no bare holes), thin at the ridge, full by mid-slope, a soft cornice rolling over the eave
 const roof = (W, Sl, ridge, pitch, th, c, hs) => {
  for (const s of [-1, 1]) {
   const nr = new V3(0, Math.cos(pitch), s * Math.sin(pitch)), dn = new V3(0, -Math.sin(pitch), s * Math.cos(pitch)), m = new M4().makeBasis(X, nr, new V3().crossVectors(X, nr)).setPosition(ridge.clone().addScaledVector(dn, Sl / 2).addScaledVector(nr, th / 2));
   add('plank', guv(new THREE.BoxGeometry(W, th, Sl, 4, 1, 4), 2, 1.5), c, m, 0);
   // local z runs ridge -> eave for s = 1, eave -> ridge for s = -1
   const hf = (cx, cz) => { const e = s * cz; return (.3 + .7 * sstep(-1, -.3, e)) * (1 + .5 * sstep(.4, 1, e) * (.5 + .9 * (n3(cx * 3.1, s * 4, 2) * .5 + .5))) * (.72 + .5 * (n3(cx * 1.6 + 3, cz * 1.9, s) * .5 + .5)); };
   if (snow > .02) sn(pillow(W - .02, Sl - .02, hs, { n3, bare: -2, s: 14, ov: .1, nz: .22, hf, o: so() }), m.multiply(T(0, th / 2, 0)));
  }
 };
 // multiplier over a scanned map (it brings its own albedo): soft tone patches around b, scaled by f
 const tm = (f = 1, b = [.95, .95, .95]) => { const o = r() * 99, t = f * j(.88, 1.06); return v => b.map(x => x * t * (1 + .1 * n3(v.x * 3 + o, v.y * 3, v.z * 3))); };
 // frost on the upper faces of a rail (rime, no extra draws) and a darkened underside where it shades the snow below
 const frost = (c, k = .55) => (v, w) => { const q = c(v, w), f = k * sstep(.15, .8, w.y) * (.6 + .4 * n3(v.x * 9, v.y * 9, v.z * 9)), d = 1 - .45 * sstep(-.1, -.7, w.y); return mix(q, [.82, .86, .9], f).map(x => x * d); };
 // worn paint: chips and rust bloom through the flat colour
 const chip = c => (v, w) => { const q = c(v, w), m = sstep(.35, .62, n3(v.x * 22 + 3, v.y * 22, v.z * 22)) * sstep(-.2, .3, n3(v.x * 3, v.y * 3 + 7, v.z * 3)); return mix(q, [.4, .27, .2], m * .8); };
 // lamp: light position (main.js adds the editor light, glows the bulb); signpost: carved rune lines per board face, drawn into a texture in main.js
 let lt = null;
 const rune = [];
 const B = {
  // ~2.5k tris: scanned bark, tapered, bowed, knobbly; ends weathered end grain (cupped, a torn step, checks) or snapped (splintered face + long splinters);
  // sunk ~40 %, snow cap with bare stretches that rounds over a cut end, lumps fallen off beside it, banked along both flanks (windward more)
  'fallen log'() {
   const L = j(2, 4), R0 = j(.13, .24), tp = j(.18, .3), kn = r() * 9, nn = (a, v, f, s, o = 0) => n3(Math.cos(a) * f + o, Math.sin(a) * f, v * L * s), rf = (v, a) => R0 * (1 - tp * v) * (1 - (.05 + .06 * Math.max(0, nn(a, v, 4, 0, 13))) * Math.max(sstep(.93, 1, v), sstep(.07, 0, v))) * (1 + .06 * nn(a, v, 1.5, 1) + .025 * nn(a, v, 5, 5, 9) + .07 * sstep(.5, .85, nn(a, v, 2.5, 2.5, kn)));
   const lb = limb('scan', new V3(-L / 2, R0 * .6, 0), new V3(L / 2, R0 * (1 - tp) * .6, 0), rf, bk(sk(.8)), { nu: 16, nv: Math.round(L * 5), bow: new V3(0, j(-.04, .02), j(-.2, .2)), tex: 1.4 });
   const brk = e => { disc('wood', lb, e, rf, (a, q) => R0 * (1 - q ** 1.4) * (j(.5, 1.3) * Math.max(0, nn(a, 0, 1.3, 1, 4 + e)) + .5 * Math.abs(nn(a, 0, 6, 1, 7 + e))), splinter, 24, 4);
    for (let i = 0, n = 2 + r() * 3 | 0, s = e ? 1 : -1; i < n; i++) { const a = j(-2.6, 2.6), q = j(.45, .9), b = lb.at(e).addScaledVector(lb.e1, Math.cos(a) * rf(e, a) * q).addScaledVector(lb.e2, Math.sin(a) * rf(e, a) * q), w = R0 * j(.05, .1); // long splinters off the break
     limb('wood', b.clone().addScaledVector(lb.d, -s * .02), b.addScaledVector(lb.d, s * j(.12, .35) * R0 / .18 * .6).addScaledVector(lb.e1, j(-.03, .04)), v => w * (1 - .7 * v) + .004, splinter, { nu: 4, nv: 1 }); } };
   const cut = e => { const s0 = r() * 6.28, cp = lb.at(e); disc('end', lb, e, rf, (a, q) => (1 - q ** 4) * R0 * (.04 * n3(Math.cos(a) * 3, Math.sin(a) * 3, q * 2 + e) - .025 * q - (Math.sin(a + s0) > .35 && q > .3 ? .06 : 0)), endF(cp, lb.d, rf(e, 0)), 20, 4); return 1; }; // cupped, a torn-out step across one side
   const ce = [0, 1].map(e => r() < .45 ? cut(e) : (brk(e), 0));
   for (let i = 0, n = 2 + r() * 4 | 0; i < n; i++) { // snapped-off side branches, never underneath
    const v = j(.12, .9), a = j(-1.8, 1.8), dir = lb.e1.clone().multiplyScalar(Math.cos(a)).addScaledVector(lb.e2, Math.sin(a)), b0 = lb.at(v).addScaledVector(dir, rf(v, a) * .7), rs = R0 * j(.15, .3), tip = b0.clone().addScaledVector(dir.addScaledVector(lb.d, j(.1, .7)).normalize(), j(.1, .45)); tip.y = Math.max(tip.y, .03);
    const kk = hh(i, 8) * 9
    const srf = (q, an) => rs * (1.4 - .85 * q ** .8) * (1 + .12 * n3(Math.cos(an) * 2 + kk, Math.sin(an) * 2, q * 3))
    const sl = limb('scan', b0, tip, srf, bk(sk(.4)), { nu: 12, nv: 6, tex: 1.4, bow: new V3((hh(i, 9) - .5) * .03, (hh(i, 10) - .5) * .02, 0) })
    disc('wood', sl, 1, srf, (an, q) => (1 - q ** 1.4) * rs * (.5 * Math.max(0, n3(Math.cos(an) * 1.5 + kk, Math.sin(an) * 1.5, 5)) + .3 * Math.abs(n3(Math.cos(an) * 6, Math.sin(an) * 6, kk))), splinter, 12, 3, 0)
    if (snow > .02) capT([...Array(7)].map((_, k) => b0.clone().lerp(tip, k / 6)), (k, an) => srf(k / 6, an), { th: Math.min(snow * j(.08, .13), rs * 2), A: 1.3, bare: .1, nA: 12, ends: [0, 1], soft: [.2, .25], edge: .5 });
   }
   const nc = Math.round(L * 24); capT([...Array(nc + 1)].map((_, k) => lb.at(k / nc)), (k, a) => rf(k / nc, a), { th: snow * j(.15, .22) * Math.sqrt(R0 / .18), A: j(1.15, 1.3), bare: j(.05, .15), nA: 24, ends: ce, drop: 0, soft: [.35, .45], edge: .45 });
   const C2 = [...Array(nc / 2 + 1 | 0)].map((_, k) => { const p = lb.at(k / (nc / 2 | 0)); return [p.x, p.z]; }); snT(bank(lineFoot(C2, k => R0 * (1 - tp * k / (C2.length - 1)) * .6), { n3, h: .03 + snow * j(.1, .16) * R0 / .18, w: R0 + j(.15, .3), wind, lee: .25, o: so() }));
   return L * .4;
  },
  'tree stump'() {
   const R = j(.17, .36), Hh = j(.3, .6), nl = 4 + r() * 3 | 0, ph = r() * 6, snap = r() < .35, y = v => -.15 + v * (Hh + .15);
   const rf = (v, a) => R * (1 + .35 * sstep(.2, -.05, y(v)) * (.25 + .75 * Math.max(0, Math.cos(a * nl + ph)) ** 2)) * (1 + .05 * n3(Math.cos(a) * 2, Math.sin(a) * 2, v * 3));
   const lb = limb('scan', new V3(0, -.15, 0), new V3(0, Hh, 0), rf, bk(sk(.7)), { nu: 20, nv: 7, tex: 1.4 });
   for (let k = 0; k < nl; k++) { const a = (k * 6.2832 - ph) / nl, d = new V3(Math.cos(a), 0, -Math.sin(a)); limb('scan', d.clone().multiplyScalar(R * .9).setY(.05), d.clone().multiplyScalar(R + j(.15, .4)).setY(-.14), q => R * .3 * (1 - .7 * q), sk(.5), { nu: 7, nv: 3, tex: 1.4 }); }
   if (!snap) { disc('end', lb, 1, rf, (a, q) => (1 - q ** 4) * R * (.03 * n3(Math.cos(a) * 3, Math.sin(a) * 3, q * 2) - .02 * q), endF(lb.at(1), Y, R), 20, 3); capP(a => rf(1, a) * .98, snow * j(.05, .1), new V3(0, Hh, 0), { bare: j(.1, .3) }); } // weathered top, pillow rolling over its rim
   else disc('wood', lb, 1, rf, (a, q) => (1 - q ** 1.5) * (R * j(.8, 1.6) * Math.max(0, n3(Math.cos(a) * 1.2, Math.sin(a) * 1.2, 3)) + R * .35 * Math.abs(n3(Math.cos(a) * 7, Math.sin(a) * 7, 8))), splinter, 30, 5);
   sn(bank(ringFoot(a => R * .85), { n3, h: .04 + snow * j(.08, .14), w: R + j(.15, .3), wind, o: so() })); // roots break through it
   return R * 1.2;
  },
  // split logs on two rails between posts. Snow: one continuous cap over the stack, following its real top (envelope of the logs, gaps bridged by a sag) and rolling over
  // the log ends; only logs open to the sky take snow on their up faces, none inside the stack
  woodpile() {
   const W = j(1.3, 2.3), Hp = j(.7, 1), L = j(.3, .42), c = (v, w) => { const rd = Math.hypot(v.y, v.z) || 1; return (w.y * v.y + w.z * v.z) / rd > .7 ? BK.map(x => x * j(.8, 1.3)) : splinter(v); };
   const lg = [], E = new Float32Array(Math.ceil(W / .02) + 21).fill(-9), bi = x => Math.min(E.length - 1, Math.max(0, Math.round((x + W / 2 + .2) / .02)));
   let y = .02, ty = 0;
   while (y < Hp) {
    const rr = j(.1, .14);
    for (let x = -W / 2 + rr * .6; x < W / 2 - rr * .5; x += rr * j(1.05, 1.3)) {
     if (y + rr > Hp && r() < .4) continue; const Rl = rr * j(.9, 1.15), sa = j(1.3, 2.1), mid = r() * 6.28, pts = [[.12 * Rl * Math.cos(mid), .12 * Rl * Math.sin(mid)], ...[0, 1, 2, 3].map(k => { const a = mid - sa / 2 + k * sa / 3; return [Rl * Math.cos(a), Rl * Math.sin(a)]; })];
     const cy = pts.reduce((s, p) => s + p[0], 0) / 5, cz = pts.reduce((s, p) => s + p[1], 0) / 5;
     // [poly, length, x, y, z, end colour, radius]; poly (y, z) -> world (y, x) under the quarter turn
     const lo = [pts, L * j(.9, 1.1), x - cz, y + rr * .45 - cy, j(-.03, .03), endC.map(q => q * j(.8, 1)), Rl];
     lg.push(lo);
     pts.forEach((p, i) => { const q = pts[(i + 1) % 5]; for (let t = 0; t < 1; t += .25) { const k = bi(lo[2] + p[1] + (q[1] - p[1]) * t); E[k] = Math.max(E[k], lo[3] + p[0] + (q[0] - p[0]) * t); } });
    }
    ty = y + rr * .5; y += rr * j(.78, .88);
   }
   // top of the stack at x: the log envelope, gaps bridged with a sag of 6 m⁻¹ · dx²
   const Sx = x => { const i0 = bi(x); let m = -9; for (let k = 0; k < E.length; k++) m = Math.max(m, E[k] - 6 * ((k - i0) * .02) ** 2); return m; };
   for (const [pts, Ll, px, py, pz, ec, Rl] of lg) prism('wood', pts, Ll, c, new M4().makeRotationY(Math.PI / 2).setPosition(px, py, pz), 'end', ec, (a, b) => Math.hypot(a, b) > Rl * .8, Rl, Math.max(...pts.map(p => py + p[0])) > Sx(px) - .06 ? .6 : 0);
   for (const s of [-1, 1]) { limb('wood', new V3(-W / 2 - .1, .04, s * L * .3), new V3(W / 2 + .1, .04, s * L * .3), () => .04, wc(GW, .8), { nu: 7, nv: 2 });
    for (const t of [-1, 1]) { const p = new V3(s * (W / 2 + .06), ty + .08, t * L * .3); limb('wood', new V3(p.x, -.15, p.z), p, () => .035, wc(GW, .9, 1), { nu: 7, nv: 2, sn: 1 }); capP(.04, snow * .04, p); } }
   if (snow > .02) {
    const g = pillow(W * .98, L * 1.12, snow * j(.07, .14), { n3, s: 4, bare: -2, nz: .15, o: so() }), P = g.attributes.position;
    for (let i = 0; i < P.count; i++) P.setY(i, P.getY(i) + Sx(Math.max(-W / 2, Math.min(W / 2, P.getX(i)))));
    g.computeVertexNormals();
    sn(g);
   }
   sn(bank(lineFoot([-W / 2, 0, W / 2].map(x => [x, 0]), () => L * .42, 5), { n3, h: .03 + snow * j(.06, .12), w: j(.2, .35), wind, o: so() }));
   return W * .5;
  },
  bench() {
   // weathered grey slats (rough_wood scan) on wooden or green-painted cast-iron ends, steel braces from the legs to the seat rail, bolt heads over the ends, snow on each slat
   const Lb = j(1.4, 1.9), iron = r() < .4, arm = iron || r() < .5, xl = Lb / 2 - j(.1, .18), fk = iron ? 'paint' : 'gwood', fc = () => iron ? chip(tm(1, [.55, .6, .55])) : tm(.9), yS = .45 - j(0, .04), dd = new V3(0, .45, -.1).normalize(), nf = new V3(0, .1, .45).normalize();
   const stl = tm(.5);
   const bolt = (p, d) => add('steel', new THREE.SphereGeometry(.009, 8, 4, 0, 6.2832, 0, Math.PI / 2), stl, new M4().compose(p, new THREE.Quaternion().setFromUnitVectors(Y, d), new V3(1, .5, 1)), 0);
   for (const s of [-1, 1]) {
    const x = s * xl;
    wbm(fk, [x, -.14, .19], [x, yS - .02, .19], .055, .055, fc());
    wbm(fk, [x, -.14, -.18], [x, yS, -.2], .055, .055, fc());
    wbm(fk, [x, yS, -.2], [x, yS + .45, -.3], .055, .045, fc());
    wbm(fk, [x, yS - .04, .25], [x, yS - .04, -.25], .045, .065, fc());
    wbm(fk, [x, .13, .19], [x, .13, -.19], .035, .035, fc());
    if (arm) {
     wbm(fk, [x, yS + .2, .23], [x, yS + .22, -.24], .05, .035, fc());
     wbm(fk, [x, yS - .02, .2], [x, yS + .2, .2], .035, .035, fc());
    }
    for (const z of [.19, -.19]) bm('steel', [x - s * .034, yS - .24, z * .95], [x - s * .034, yS - .07, z * .3], .006, .03, stl, Y, 0);
    for (const z of [.165, .055, -.055, -.165]) bolt(new V3(x, yS + .032, z), Y);
   }
   wbm(fk, [-xl, .13, 0], [xl, .13, 0], .035, .035, fc());
   for (const z of [.165, .055, -.055, -.165]) {
    const t = yS + .016 + j(-.004, .004);
    const zq = hh(z, 11) - .5, a0 = j(0, .02), a1 = j(0, .02), c0 = tm(j(.82, 1.05));
    wbm('gwood', [-Lb / 2 + a0, t + zq * .006, z + zq * .008], [Lb / 2 - a1, t - zq * .006, z - zq * .008], .09 + zq * .008, .032, c0, Y, 1, null, 4);
    pil(Lb - .05, .082, snow * j(.04, .08), T(0, t + .016, z), 4, .12, { nz: .55, bare: .3 });
   }
   for (const t of r() < .5 ? [.4, .8] : [.3, .6, .9]) {
    const p = new V3(0, yS, -.2).addScaledVector(dd, .46 * t).addScaledVector(nf, .04);
    wbm('gwood', [-Lb / 2, p.y, p.z], [Lb / 2, p.y, p.z], .025, .09, tm(j(.82, 1.05)), dd);
    for (const s of [-1, 1]) bolt(p.clone().setX(s * xl).addScaledVector(nf, .0125), nf);
   }
   for (const s of [-1, 1]) for (const z of [.19, -.18]) if (snow > .02) sn(bank(ringFoot(() => .03, 12), { n3, h: .015 + snow * .04, w: .11, wind, o: hh(s * 7 + z, 21) * 50 }), T(s * xl, 0, z)); // small mound round each foot: legs sit in the snow
   return Lb * .5;
  },
  'split-rail fence'() {
   const Ls = j(2.6, 3.2), nr = r() < .5 ? 2 : 3;
   for (const s of [-1, 1]) { const x = s * Ls / 2, rp = j(.065, .085), t = new V3(x + j(-.05, .05), j(1.05, 1.3), j(-.05, .05)); limb('wood', new V3(x, -.15, 0), t, (v, a) => rp * (1 + .1 * n3(Math.cos(a) * 2, Math.sin(a) * 2, v * 4 + x)) * (v > .99 ? .55 : 1), wc(GW, .85, 1), { nu: 9, nv: 4, sn: 1, bow: new V3(hh(x, 6) * .06 - .03, 0, hh(x, 7) * .06 - .03) }); capP(rp * .6, snow * .05, t); drift(x, 0, .3, rp); }
   for (let i = 0; i < nr; i++) {
    const y = .38 + i * .55 / (nr - 1) + j(-.04, .04), rr = j(.055, .075), m = T(j(-.05, .05), y, j(-.03, .03), j(-.03, .03), j(-.15, .15), j(-.02, .02));
    const rl = Ls + j(.25, .4)
    const rc = frost(wc(GW, j(.8, 1.1)))
    wc(GW, .7)
    wbm('wood', [-rl / 2 + (hh(i, 12) - .5) * .25, 0, 0], [rl / 2 + (hh(i, 13) - .5) * .25, 0, 0], rr * 1.5, rr * 1.9, rc, Y, 1, m, 3.2)
    if (snow > .02) pil(Ls + .2, rr * 1.7, snow * j(.025, .045), m, 3, .12, { nz: .5, bare: .35 });
   }
   return Ls * .5;
  },
  'wire fence'() {
   const Ls = j(3.5, 5), hw = [.25, .5, .75, 1].slice(r() < .5 ? 0 : 1), barb = r() < .6, P = [], rust = [.22, .17, .13];
   for (let i = 0; i < 3; i++) { const x = (i / 2 - .5) * Ls, rp = j(.045, .06), b = new V3(x, -.15, 0), t = new V3(x + j(-.06, .06), j(1.1, 1.3), j(-.05, .05)); limb('wood', b, t, (v, a) => rp * (1 + .12 * n3(Math.cos(a) * 2, Math.sin(a) * 2, v * 5 + i)) * (v > .99 ? .6 : 1), wc([.3, .27, .23], 1, 1), { nu: 8, nv: 4, sn: 1, bow: new V3(hh(x, 6) * .05 - .025, 0, hh(x, 7) * .05 - .025) }); P.push([b, t, rp]); capP(rp * .8, snow * .05, t); drift(x, 0, .25, rp); }
   const at = (i, h) => { const [b, t, rp] = P[i]; return b.clone().lerp(t, (h + .15) / (t.y + .15)).add(new V3(0, 0, rp)); };
   for (const h of hw) for (let i = 0; i < 2; i++) {
    const a = at(i, h), b = at(i + 1, h), sg = j(.01, .04); limb('metal', a, b, () => .0019, rust, { nu: 3, nv: 8, bow: new V3(0, -sg, 0) });
    if (barb && h === hw.at(-1)) for (let t = .05; t < .97; t += .13 / a.distanceTo(b)) { const p = a.clone().lerp(b, t).add(new V3(0, -sg * Math.sin(Math.PI * t), 0)); for (let k = 0; k < 2; k++) { const d = new V3(j(-.3, .3), j(-1, 1), j(-1, 1)).normalize().multiplyScalar(.012); limb('metal', p.clone().sub(d), p.clone().add(d), () => .0012, rust, { nu: 3, nv: 1 }); } }
   }
   return Ls * .5;
  },
  signpost() {
   // weathered grey post (rough_wood scan) leaning a little, 2-3 arrow boards bolted on, each face carved with a seeded Younger Futhark place name (rune decal: main.js draws the grooves), snow along the top edges
   const H = j(1.9, 2.3), Ln = T(0, 0, 0, 0, j(-.05, .05), j(-.05, .05)), stl = tm(.5), nb = 2 + (r() < .5);
   const rw = () => RUNEW[r() * RUNEW.length | 0] + (r() < .3 ? ':' + RUNEW[r() * RUNEW.length | 0] : '');
   bm('gwood', [0, -.25, 0], [0, H, 0], .1, .1, tm(.9), Y, 1, Ln);
   add('gwood', new THREE.ConeGeometry(.08, .07, 4, 1).rotateY(Math.PI / 4), tm(.85), Ln.clone().multiply(T(0, H + .035, 0)));
   capP(.045, snow * .03, new V3(0, H + .06, 0).applyMatrix4(Ln));
   drift(0, 0, .3, .06);
   for (let i = 0; i < nb; i++) {
    const y = H - .16 - i * j(.17, .2), Lb = j(.6, .85), hb = j(.12, .15), th = .028, Lt = Lb - hb * .6 - .1, m = Ln.clone().multiply(T(0, y, 0, r() * 6.28)).multiply(T(.05 + th / 2 + .002, 0, 0, 0, j(-.04, .04)));
    prism('gwood', [[-hb / 2, -.06], [-hb / 2, Lb - hb / 2], [0, Lb], [hb / 2, Lb - hb / 2], [hb / 2, -.06]], th, tm(j(.8, 1)), m);
    for (const s of [1, -1]) {
     const g = new THREE.PlaneGeometry(Lt, hb * .66).rotateY(s * Math.PI / 2).translate(s * (th / 2 + .0012), 0, .04 + Lt / 2), uv = g.attributes.uv, row = rune.length;
     for (let k = 0; k < uv.count; k++) uv.setY(k, (nb * 2 - 1 - row + uv.getY(k)) / (nb * 2));
     rune.push({ t: rw(), a: Lt / (hb * .66), s: r() * 1e4 | 0 });
     add('rune', g, [1, 1, 1], m, 0);
     for (const yy of [-.25, .25]) add('steel', new THREE.CylinderGeometry(.009, .009, .006, 8).rotateZ(Math.PI / 2), stl, m.clone().multiply(T(s * (th / 2 + .003), yy * hb, 0)), 0);
    }
    pil(th + .012, Lb - hb / 2 + .05, snow * j(.02, .04), m.clone().multiply(T(0, hb / 2, (Lb - hb / 2 - .06) / 2)), 3);
   }
   return .5;
  },
  'lamp post'() {
   // green-painted cast iron with rust wear (green_metal_rust scan), four glass panes round a frosted bulb; lt marks the bulb for the "Light on" option
   const H = j(2.9, 3.4), y0 = H + .2, c = tm(1, [.62, .68, .62]), q4 = g => g.rotateY(Math.PI / 4);
   add('paint', new THREE.LatheGeometry([[.17, -.1], [.17, .08], [.14, .1], [.13, .2], [.1, .24], [.09, .4], [.07, .5], [.075, .56], [.055, .62], [.045, H - .1], [.06, H - .06], [.06, H], [.035, H + .03], [.04, H + .12], [.11, H + .16], [.12, H + .19], [0, y0]].map(([a, b]) => new THREE.Vector2(a, b)), 12), c, null, .6);
   add('glass', q4(new THREE.CylinderGeometry(.16, .11, .34, 4, 1, true)), [1, 1, 1], T(0, y0 + .17, 0), 0);
   for (const [a, b] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) bm('paint', [.11 * a * .707, y0, .11 * b * .707], [.16 * a * .707, y0 + .34, .16 * b * .707], .018, .018, c);
   add('paint', q4(new THREE.CylinderGeometry(.19, .17, .03, 4)), c, T(0, y0 + .355, 0));
   add('paint', q4(new THREE.CylinderGeometry(.02, .25, .17, 4)), c, T(0, y0 + .455, 0));
   add('paint', new THREE.SphereGeometry(.03, 8, 6), c, T(0, y0 + .57, 0));
   add('steel', new THREE.CylinderGeometry(.022, .026, .05, 10), tm(.45), T(0, y0 + .025, 0), 0);
   add('bulb', new THREE.SphereGeometry(.045, 14, 10).scale(1, 1.35, 1), [1, .97, .9], T(0, y0 + .12, 0), 0);
   lt = [0, y0 + .12, 0];
   bm('paint', [-.28, H - .45, 0], [.28, H - .45, 0], .025, .025, c);
   drift(0, 0, .35, .17);
   return .3;
  },
  // log cabin: debarked weathered logs (scanned rough_wood, vertex colour only tints) notched at the corners with weathered end grain; gables, door, shutters and roof of scanned planks (wood_planks_grey)
  'hunting hut'() {
   const W = j(2.2, 2.8), D = j(1.8, 2.3), Hw = j(1.7, 2), rl = j(.085, .105), pitch = j(.55, .75), Hr = Hw + D / 2 * Math.tan(pitch), sk = -.12, lt = [.82, .76, .68];
   for (let y = sk + rl, i = 0; y < Hw; y += rl * .95, i++) { // log walls, front/back and side courses half a log apart so the corners interlock
    const sd = i % 2, o = .1 + .2 * hh(y * 43, 7), rr = rl * j(.9, 1.1), rf = (v, q) => rr * (1 + .05 * n3(Math.cos(q) * 2, Math.sin(q) * 2, v * 3 + y * 7 + sd)), lw = lc => { const o2 = hh(y * 37, sd + 4) * 9; return (v, w) => { const q = lc(v, w), e = sstep(Hw - .55, Hw, v.y), sf = 1 - sstep(sk + .35, sk + .05, v.y) * .25; const cr = 1 - .62 * sstep(.3, .85, Math.abs(w.y)) * (w.y < 0 ? 1 : .7); return q.map(x => x * cr * (1 - .28 * e * (.4 + .6 * hh(v.x * 5 + v.z * 5, 2))) * sf * (1 + .1 * n3(v.x * 1.4 + o2, v.y * 9, v.z * 1.4))); }; };
    for (const s of [-1, 1]) {
     const lb = limb('log', sd ? new V3(s * W / 2, y, -D / 2 - o) : new V3(-W / 2 - o, y, s * D / 2), sd ? new V3(s * W / 2, y, D / 2 + o) : new V3(W / 2 + o, y, s * D / 2), rf, lw(wc(lt, j(.8, 1.1), sd ? 2 : 0)), { nu: 10, nv: 3, sn: .4, tex: 1.6 + .8 * hh(y * 53, s + 2 * sd), uo: hh(y * 29, s + 9 * sd) * 7, vo: hh(y * 71, s + 5 * sd) * 11, bow: new V3(0, (hh(y * 91, s + 2 * sd) - .5) * .02, (hh(y * 57, s + 3 * sd) - .5) * .025) });
     for (const e of [0, 1]) disc('end', lb, e, rf, (a, q) => -.006 * q * q, endF(lb.at(e), lb.d, rr), 10);
    }
   }
   for (const s of [-1, 1]) for (let z = -D / 2 + .07; z < D / 2; z += .14) wbm('plank', [s * W / 2, Hw - .1, z + (hh(z * 31, s) - .5) * .012], [s * W / 2 + (hh(z * 17, s) - .5) * .015, Hw + (Hr - Hw) * (1 - Math.abs(z) / (D / 2 + .05)) - hh(z * 13, s + 5) * .05, z], .125 + .012 * hh(z * 23, s), .03, wc([.95, .92, .88], j(.85, 1.1)));
   roof(W + .6, D / 2 / Math.cos(pitch) + .4, new V3(0, Hr + .06, 0), pitch, .05, wc([.82, .8, .78]), snow * j(.16, .3));
   bm('plank', [-W / 2 - .3, Hr + .1, 0], [W / 2 + .3, Hr + .1, 0], .1, .05, wc([.8, .78, .75]));
   const dx = j(-.25, .25) * W, zf = D / 2 + rl + .015, dh = j(1.5, 1.7), dc = [1, .93, .85];
   for (let x = -.3; x < .36; x += .12) wbm('plank', [dx + x, sk, zf], [dx + x + (hh(x * 29, 1) - .5) * .012, sk + dh - hh(x * 19, 2) * .04, zf], .03, .105 + .012 * hh(x * 11, 3), wc(dc, j(.8, 1.1)));
   for (const y of [.35, dh - .3]) bm('plank', [dx - .36, sk + y, zf + .025], [dx + .36, sk + y, zf + .025], .025, .1, wc(dc));
   bm('plank', [dx - .3, sk + .4, zf + .025], [dx + .3, sk + dh - .35, zf + .025], .025, .09, wc(dc));
   bm('metal', [dx + .28, sk + .9, zf + .045], [dx + .28, sk + 1, zf + .045], .02, .02, IRON);
   const wz = j(-.2, .2) * D, wx = W / 2 + rl + .01, wy = sk + 1.15; add('glass', new THREE.BoxGeometry(.01, .4, .5), [1, 1, 1], T(wx, wy, wz), 0);
   for (const s of [-1, 1]) { bm('plank', [wx + .02, wy + s * .22, wz - .3], [wx + .02, wy + s * .22, wz + .3], .04, .05, wc(dc)); bm('plank', [wx + .02, wy - .25, wz + s * .27], [wx + .02, wy + .25, wz + s * .27], .04, .05, wc(dc, 1, 1)); }
   if (r() < .6) { const p = new V3(W * .25, Hr + .45, -D * .2); limb('metal', new V3(p.x, Hw - .5, p.z), p, () => .06, [.12, .11, .1], { nu: 10, nv: 1, sn: .5 }); capP(.07, snow * .04, p); }
   return Math.max(W, D) * .5;
  },
  sled() {
   // worn varnished wood (wood_table_worn scan), steel runner strips with rust (rusty_metal_02 scan), bolt heads where the slats cross the bars
   const L = j(.8, 1.1), w = j(.36, .42), Rc = j(.1, .125), h = Rc * 2, x0 = L / 2 - Rc * .6, c = tm(j(.8, 1)), sk = -.015, run = [], stl = tm(.5);
   for (let i = 0; i <= 3; i++) run.push([-L / 2 + (x0 + L / 2) * i / 3, .02]); for (let i = 1; i <= 7; i++) { const t = i / 7 * Math.PI * .95; run.push([x0 + Math.sin(t) * Rc, .02 + (1 - Math.cos(t)) * Rc]); }
   for (const s of [-1, 1]) { const z = s * (w / 2 - .02); for (let i = 0; i < run.length - 1; i++) bm('twood', [run[i][0], run[i][1] + sk, z], [run[i + 1][0], run[i + 1][1] + sk, z], .028, .045, c);
    bm('steel', [-L / 2, .002 + sk, z], [x0 + .05, .002 + sk, z], .02, .006, stl); for (const x of [-L / 2 + .1, x0 - .22]) bm('twood', [x, .04 + sk, z], [x, h + sk, z * .95], .03, .035, c); }
   for (let k = 0; k < 4; k++) {
    const z = (k / 3 - .5) * (w - .07);
    bm('twood', [-L / 2 + .02, h + .015 + sk, z], [x0 + .02, h + .015 + sk, z], .065, .02, tm(j(.85, 1.05)));
    for (const x of [-L / 2 + .1, x0 - .22, x0]) add('steel', new THREE.SphereGeometry(.007, 8, 4, 0, 6.2832, 0, Math.PI / 2).scale(1, .5, 1), stl, T(x, h + .025 + sk, z), 0);
   }
   for (const x of [-L / 2 + .1, x0 - .22, x0]) bm('twood', [x, h - .01 + sk, -w / 2], [x, h - .01 + sk, w / 2], .035, .03, c); bm('twood', [x0 + Rc * .95, Rc + sk, -w / 2 + .02], [x0 + Rc * .95, Rc + sk, w / 2 - .02], .025, .025, c);
   limb('plain', new V3(x0 + Rc, Rc + sk, 0), new V3(x0 + j(.4, .7), .005, j(-.3, .3)), () => .006, r() < .5 ? [.5, .14, .1] : [.45, .4, .3], { nu: 4, nv: 8, bow: new V3(0, -.04, 0) });
   if (snow > .02) pil(L * .72, w - .04, snow * j(.03, .06), T((x0 - L / 2) / 2, h + .026 + sk, 0), 4);
   return L * .5;
  },
  // cobble to 3 m boulder (log-uniform size, small ones commoner), 1-2 flat fracture planes, sunk 30-42 % (snow line near the widest girth: buried, not perched)
  boulder() { const s = .25 * 18 ** r() ** .9; rock(rockGeo(r, new THREE.Color('#827b70'), snow, { sink: [.3, .42], cut: 1 + (r() < .5) }), new M4().makeScale(s, s * j(.8, 1.1), s)); return s * .3; },
  // outcrop: a big split block with 2-5 smaller slabs and chunks leaning against it, each sunk 25-40 %
  outcrop() {
   const n = 3 + r() * 3 | 0, S0 = j(1.6, 3), R0 = S0 * .33, col = new THREE.Color('#7d776c');
   for (let i = 0; i < n; i++) {
    const s = i ? S0 * j(.3, .65) : S0, a = r() * 6.283, d = i ? (R0 + s * .33) * j(.55, .85) : 0, sy = s * j(.55, 1), g = rockGeo(r, col, snow * (i ? .8 : 1), { sink: [.25, .4], cut: i ? 1 : 2 + (r() < .5) });
    rock(g, new M4().compose(new V3(Math.cos(a) * d, i ? j(0, .12) * s : 0, Math.sin(a) * d), new THREE.Quaternion().setFromEuler(new THREE.Euler(j(-.15, .15), r() * 6.283, j(-.15, .15))), new V3(s, sy, s)));
   }
   return S0 * .6;
  },
  // spire / sea stack (8-30 m): 5-8 stacked irregular prisms (6-9 sided, flat shaded), each narrower and offset a little, so the pillar reads as jointed rock with ledges that catch snow (after infinigen's warped_rocks pillars, BSD-3)
  spire() {
   const n = 5 + r() * 4 | 0, H = j(8, 30), W0 = H * j(.2, .3), lx = j(-.05, .05), lz = j(-.05, .05), o = r() * 99;
   let y = -H * .04;
   for (let i = 0; i < n; i++) {
    const t = i / n, R = W0 * (1 - .55 * t) * j(.85, 1.1) / 2, h = H / n * j(.85, 1.25), k = 6 + r() * 4 | 0, a0 = r() * 6.283, rs = Array.from({ length: k }, () => j(.7, 1.15)), top = j(.8, .95);
    const g = new THREE.CylinderGeometry(1, 1, 1, k, 4, false, a0), P = g.attributes.position, v = new V3();
    for (let q = 0; q < P.count; q++) {
     v.fromBufferAttribute(P, q);
     const u = v.y + .5, f = ((Math.atan2(v.z, v.x) - a0) / 6.283 % 1 + 1) % 1 * k, fi = (f | 0) % k, w = rs[fi] + (rs[(fi + 1) % k] - rs[fi]) * (f - (f | 0)), d = (1 - (1 - top) * u) * w * (1 + .1 * n3(v.x * 3 + o, u * 4 + i, v.z * 3));
     P.setXYZ(q, v.x * d, v.y, v.z * d);
    }
    add('rock', g, (p, nn) => { const s = .9 + .25 * n3(p.x * 4 + o, p.y * 9, p.z * 4) - .15 * Math.max(0, -nn.y); return [.44 * s, .42 * s, .39 * s]; }, new M4().compose(new V3(lx * y + j(-.06, .06) * R, y + h / 2, lz * y + j(-.06, .06) * R), new THREE.Quaternion().setFromEuler(new THREE.Euler(j(-.05, .05), 0, j(-.05, .05))), new V3(R, h, R)), 1);
    y += h * .97;
   }
   return W0 * .6;
  },
  // jetty: a plank deck on two stringers and paired log posts, running 10-25 m out along +z from the shore (posts reach 3 m down, into the lake bed)
  jetty() {
   const L = j(10, 25), W = j(1.2, 1.6), Hd = j(.35, .55), dc = [.82, .8, .76];
   for (let z = .08; z < L; z += .17) bm('plank', [-W / 2, Hd, z + (hh(z * 31, 1) - .5) * .02], [W / 2, Hd + (hh(z * 17, 2) - .5) * .02, z], .15, .04, wc(dc, j(.75, 1.05)));
   for (const x of [-1, 1]) bm('plank', [x * (W / 2 - .15), Hd - .1, 0], [x * (W / 2 - .15), Hd - .1, L], .08, .14, wc(dc, .8));
   for (let z = .3; z < L; z += j(2.2, 2.8)) for (const x of [-1, 1]) limb('log', new V3(x * (W / 2 + .06), -3, z), new V3(x * (W / 2 + .06), Hd - .02, z), () => j(.09, .12), wc([.75, .72, .68], 1, 1), { nu: 8, nv: 2, tex: 2 });
   return Math.max(W, L) * .5;
  },
  cairn() {
   const n = 5 + r() * 2 | 0, S0 = j(1, 1.4); let y = 0;
   for (let i = 0; i < n; i++) { const s = S0 * (1 - i / n * .65) * j(.85, 1.1), sy = s * j(.32, .46), g = rockGeo(r, new THREE.Color('#8a8378'), snow * (i === n - 1 ? .8 : .25), { sink: i ? [.02, .05] : [.2, .3], bank: !i }), P = g.attributes.position; let lo = 9, hi = -9;
    for (let k = 0; k < P.count; k++) if (Math.hypot(P.getX(k), P.getZ(k)) < .12) { lo = Math.min(lo, P.getY(k)); hi = Math.max(hi, P.getY(k)); } /* rest on the centre faces, not the bbox: an off-centre knob left the stones floating */
    const py = i ? y - lo * sy - .015 * S0 : 0;
    rock(g, new M4().compose(new V3(j(-.04, .04) * S0, py, j(-.04, .04) * S0), new THREE.Quaternion().setFromEuler(new THREE.Euler(j(-.1, .1), r() * 6.28, j(-.1, .1))), new V3(s, sy, s))); y = py + hi * sy; }
   return S0 * .35;
  },
  'bird feeder'() {
   const H = j(1.4, 1.65), c = wc([.95, .88, .8], j(.8, 1.05)), pw = .4, pd = .32, pitch = .6;
   limb('log', new V3(0, -.25, 0), new V3(0, H, 0), () => .035, wc([.85, .8, .75], 1, 1), { nu: 8, nv: 2, tex: 2 }); drift(0, 0, .25, .035);
   bm('plank', [-pw / 2, H + .0125, 0], [pw / 2, H + .0125, 0], pd, .025, c);
   for (const s of [-1, 1]) { bm('plank', [-pw / 2, H + .04, s * (pd / 2 - .008)], [pw / 2, H + .04, s * (pd / 2 - .008)], .015, .03, c); bm('plank', [s * (pw / 2 - .008), H + .04, -pd / 2 + .015], [s * (pw / 2 - .008), H + .04, pd / 2 - .015], .015, .03, c); bm('plank', [0, H - .18, 0], [0, H, s * .12], .02, .025, c);
    for (const t of [-1, 1]) bm('plank', [s * (pw / 2 - .03), H + .025, t * (pd / 2 - .03)], [s * (pw / 2 - .03), H + .22, t * (pd / 2 - .03)], .022, .022, c); }
   roof(pw + .12, (pd / 2 + .06) / Math.cos(pitch), new V3(0, H + .23 + (pd / 2 - .03) * Math.tan(pitch), 0), pitch, .016, wc([.85, .8, .75]), snow * j(.04, .08));
   add('plain', surf(6, 5, (u, v) => [(u - .5) * (pw - .05), H + .026 + .012 * Math.sqrt(Math.max(0, (1 - Math.abs(2 * u - 1) ** 3) * (1 - Math.abs(2 * v - 1) ** 3))) * (.6 + .4 * n3(u * 20, v * 20, 1)), (v - .5) * (pd - .05)]), v => mix([.3, .23, .14], [.55, .5, .4], sstep(.3, .6, n3(v.x * 60, v.y * 60, v.z * 60))), null, 0);
   return .3;
  },
  snowman() {
   const R1 = j(.3, .42), R2 = R1 * j(.66, .76), R3 = R2 * j(.62, .72), y1 = R1 * .65, y2 = y1 + R1 * .75 + R2 * .62, y3 = y2 + R2 * .75 + R3 * .65, o = r() * 99, hc = new V3(0, y3, 0), mc = new V3(0, y2, 0);
   const ball = (R, det, y, dirt) => { const g = mergeVertices(new THREE.IcosahedronGeometry(R, det).deleteAttribute('uv').deleteAttribute('normal')), p = g.attributes.position, v = new V3();
    for (let i = 0; i < p.count; i++) { v.fromBufferAttribute(p, i); v.multiplyScalar(1 + .07 * n3(v.x * 3 / R + o, v.y * 3 / R, v.z * 3 / R) + .025 * n3(v.x * 9 / R, v.y * 9 / R + o, v.z * 9 / R)); if (v.y < -R * .75) v.y = -R * .75 + (v.y + R * .75) * .2; p.setXYZ(i, v.x, v.y + y, v.z); }
    g.computeVertexNormals(); add('snow', g, (v, w) => mix(mix(SN, [.72, .76, .82], sstep(0, -1, w.y) * .3), [.42, .37, .3], dirt * sstep(.45, .75, n3(v.x * 5 + o, v.y * 7, v.z * 5))), null, 0); };
   ball(R1, 5, y1, .5); ball(R2, 4, y2, .25); ball(R3, 4, y3, .05);
   const on = (c, R, x, y) => c.clone().addScaledVector(new V3(x, y, Math.sqrt(Math.max(0, 1 - x * x - y * y))), R * .96), coal = (p, s) => add('plain', new THREE.IcosahedronGeometry(s, 0), [.03, .03, .03], new M4().compose(p, new THREE.Quaternion().setFromEuler(new THREE.Euler(r() * 6, r() * 6, r() * 6)), new V3(1, j(.7, 1), j(.7, 1))), 0);
   for (const s of [-1, 1]) coal(on(hc, R3, s * .33, .28), R3 * .11); for (let k = 0, n = 5 + r() * 3 | 0; k < n; k++) { const t = (k / (n - 1) - .5) * 1.1; coal(on(hc, R3, t * .55, -.36 + .5 * t * t), R3 * .055); } for (const y of [.5, .15, -.2]) coal(on(mc, R2, j(-.03, .03), y), R2 * .08);
   // carrot nose: tapered root drooping a little and bent sideways; colour, rings and ridges come from the carrot texture (u around, v base to tip)
   const nl = R3 * j(.7, 1.1), nr0 = R3 * .13, bx = j(-.12, .12) * nl, bz = j(.02, .12) * nl;
   const nose = surf(12, 12, (u, v) => { const a = u * 6.2832, rr = nr0 * (1 - v) ** .8 * (1 + .06 * n3(v * 7, Math.cos(a), Math.sin(a) + o)); return [bx * v * v + Math.cos(a) * rr, v * nl - .02, bz * v * v + Math.sin(a) * rr]; }, true);
   add('carrot', nose, [1, 1, 1], new M4().compose(on(hc, R3, 0, .02), new THREE.Quaternion().setFromEuler(new THREE.Euler(Math.PI / 2 + j(.05, .25), j(-.2, .2), 0)), new V3(1, 1, 1)), 0);
   for (const s of [-1, 1]) { const b0 = mc.clone().add(new V3(s * R2 * .85, R2 * .2, 0)), d = new V3(s * .85, j(.25, .6), j(-.3, .3)).normalize(), ln = j(.35, .55), arm = limb('bark', b0, b0.clone().addScaledVector(d, ln), v => .014 * (1 - .6 * v), bc(0, [.22, .18, .14]), { nu: 5, nv: 3, bow: new V3(0, j(-.05, .05), j(-.05, .05)) });
    for (let k = 0; k < 2; k++) { const p = arm.at(j(.5, .85)); limb('bark', p, p.clone().addScaledVector(d.clone().add(new V3(j(-.6, .6), j(.2, .8), j(-.6, .6))).normalize(), j(.1, .2)), v => .006 * (1 - .6 * v), bc(0, [.22, .18, .14]), { nu: 4, nv: 2 }); } }
   const acc = r(), sc = [[.5, .08, .06], [.15, .25, .4], [.2, .35, .18]][r() * 3 | 0];
   if (acc < .45) {
    // knitted scarf (knitted_fleece scan, metric uv: KT m per tile): a soft thick band round the neck, sagging at the front, a knot off to one side, two tails over the belly with fringed ends; half have cream stripes on the tails
    const yn = y3 - R3 * .64, rn = R3 * .95, tk = .03, hh = .05, ak = Math.PI / 2 + (r() < .5 ? -1 : 1) * j(.5, .8), st = r() < .5 ? [.85, .82, .74] : null, KT = .25;
    const kuv = (g, su, sv) => { const u = g.attributes.uv; for (let i = 0; i < u.count; i++) u.setXY(i, u.getX(i) * su, u.getY(i) * sv); return g; };
    const band = surf(40, 8, (u, v) => { const a = u * 6.2832, b = Math.PI + v * 6.2832, f = 1 + .18 * n3(Math.cos(a) * 2, Math.sin(a) * 2, o), R = rn + tk * f * Math.cos(b); return [Math.cos(a) * R, yn + hh * f * Math.sin(b) - .025 * sstep(.5, 1, Math.cos(a - ak)), Math.sin(a) * R]; }, true);
    add('knit', kuv(band, rn * 6.28 / KT, (tk + hh) * 3.4 / KT), sc, null, 0);
    const kg = mergeVertices(new THREE.IcosahedronGeometry(.042, 3).deleteAttribute('normal')), kp = kg.attributes.position, w = new V3();
    for (let i = 0; i < kp.count; i++) { w.fromBufferAttribute(kp, i); w.multiplyScalar(1 + .1 * n3(w.x * 25, w.y * 25 + o, w.z * 25)); kp.setXYZ(i, w.x * .95, w.y * 1.15, w.z * .7); }
    kg.computeVertexNormals();
    add('knit', kuv(kg, .27 / KT, .14 / KT), sc, T(Math.cos(ak) * (rn + tk + .018), yn - .012, Math.sin(ak) * (rn + tk + .018), Math.PI / 2 - ak), 0);
    for (const [da, Lt, sw] of [[-.13, j(.28, .36), j(-.25, .05)], [.13, j(.36, .46), j(-.05, .25)]]) {
     const a0 = ak + da, ctr = v => { const y = yn - .035 - v * Lt, R = (y > y2 ? Math.sqrt(Math.max(0, R2 * R2 - (y - y2) ** 2)) : R2) * 1.05 + .01; return [a0 + sw * v, y, Math.max(R, rn + tk + .012 - v * .3)]; };
     const tail = surf(10, 24, (u, v) => { const [a, y, R] = ctr(v), cu = Math.cos(u * 6.2832), su = Math.sin(u * 6.2832), ex = Math.sign(cu) * Math.abs(cu) ** .5 * (.03 + .012 * v), ey = Math.sign(su) * Math.abs(su) ** .5 * .008; return [Math.cos(a) * (R + ey) - Math.sin(a) * ex, y, Math.sin(a) * (R + ey) + Math.cos(a) * ex]; }, true);
     const band3 = p => st && ((yn - p.y) / .04 | 0) % 3 === 2 ? st : sc;
     add('knit', kuv(tail, .09 / KT, Lt / KT), band3, null, 0);
     const [a, y, R] = ctr(1);
     for (let k = 0; k < 7; k++) { const e = (k / 6 - .5) * .075, p = new V3(Math.cos(a) * R - Math.sin(a) * e, y + .004, Math.sin(a) * R + Math.cos(a) * e); limb('knit', p, p.clone().add(new V3(j(-.01, .01), -j(.035, .055), j(-.01, .01))), q => .0045 * (1 - .4 * q), st && k % 2 ? st : sc, { nu: 4, nv: 2 }); }
    }
   }
   if (acc > .55) add('metal', new THREE.CylinderGeometry(R3 * .62, R3 * .75, R3 * .85, 16), [.15, .13, .12], T(j(-.03, .03), y3 + R3 * .95, 0, 0, j(-.2, .2), j(-.2, .2)), .8);
   return R1;
  },
  'broken branch'() {
   const L = j(1.3, 2.5), r0 = j(.03, .055), c = bc(.3, [.24, .21, .18]), rf = (v, a) => r0 * (1 - .55 * v) * (1 + .08 * n3(Math.cos(a) * 2, Math.sin(a) * 2, v * L * 3));
   const lb = limb('bark', new V3(-L / 2, r0 * .7, 0), new V3(L / 2, r0 * .5, 0), rf, c, { nu: 9, nv: Math.round(L * 5), bow: new V3(0, .015, j(-.25, .25)) });
   disc('wood', lb, 0, rf, (a, q) => r0 * 2.5 * (1 - q) * Math.abs(n3(Math.cos(a) * 4, Math.sin(a) * 4, 2)), splinter, 14, 3); disc('bark', lb, 1, rf, (a, q) => (1 - q) * r0 * .3, c, 9);
   for (let i = 0, n = 3 + r() * 3 | 0; i < n; i++) {
    const v = j(.2, .92), b0 = lb.at(v), dd = new V3(j(.4, .9), j(-.05, .5), (r() < .5 ? 1 : -1) * j(.5, 1)).normalize(), rs = rf(v, 0) * j(.4, .6), e = b0.clone().addScaledVector(dd, j(.25, .75) * (1 - v * .4)); e.y = Math.max(e.y, rs + .01);
    const sb = limb('bark', b0, e, q => rs * (1 - .75 * q), c, { nu: 6, nv: 3, bow: new V3(0, j(-.04, .06), 0) });
    for (let k = 0, m = 1 + r() * 3 | 0; k < m; k++) { const p0 = sb.at(j(.35, .9)), e2 = p0.clone().addScaledVector(dd.clone().add(new V3(j(-.8, .8), j(0, .7), j(-.8, .8))).normalize(), j(.08, .25)); e2.y = Math.max(e2.y, .01); limb('bark', p0, e2, t => rs * .35 * (1 - .8 * t), c, { nu: 4, nv: 2 }); }
   }
   capL(lb, rf, Math.round(L * 8), { th: snow * j(.025, .045), A: j(.7, 1), bare: j(.25, .45), nA: 7 });
   return L * .4;
  },
 };
 // a drawn fence (main.js kind 'fence'): the same posts, rails and wires as the two fence props, along run = { pts: [[x, y, z]] post feet on the ground, h: post height }.
 // A few seeded posts lean, wires sag between posts, rails rest on them, snow caps and foot drifts as on the props
 const fenceRun = rail => {
  const { pts, h: H } = run, k = H / 1.2, rust = [.22, .17, .13], barb = r() < .6, nr = r() < .5 ? 2 : 3;
  const hw = [.25, .5, .75, 1].slice(r() < .5 ? 0 : 1).map(y => y * k);
  const Q = pts.map(([x, y, z], i) => {
   const rp = rail ? j(.065, .085) : j(.045, .06), lean = r() < .15 ? j(.08, .22) : j(0, .03), a = r() * 6.2832;
   const b = new V3(x, y - .15, z), t = new V3(x + Math.cos(a) * lean * H, y + H * j(.94, 1.06), z + Math.sin(a) * lean * H);
   limb('wood', b, t, (v, q) => rp * (1 + .1 * n3(Math.cos(q) * 2, Math.sin(q) * 2, v * 4 + i)) * (v > .99 ? .6 : 1), wc(rail ? GW : [.3, .27, .23], rail ? .85 : 1, 1), { nu: rail ? 9 : 8, nv: 4, sn: 1 });
   capP(rp * .7, snow * .05, t);
   drift(x, z, .28, rp, y);
   return [b, t, rp];
  });
  // a point on post i at height y above its foot, pushed sideways by side (wires are stapled to the post's face)
  const at = (i, y, side) => { const [b, t, rp] = Q[i]; return b.clone().lerp(t, (y + .15) / (t.y - b.y)).addScaledVector(side, rp); };
  for (let i = 0; i + 1 < Q.length; i++) {
   const d = Q[i + 1][0].clone().sub(Q[i][0]).setY(0).normalize(), s = new V3(-d.z, 0, d.x), o = new V3();
   if (rail) for (let q = 0; q < nr; q++) {
    const y = (.38 + q * .55 / (nr - 1)) * k + j(-.04, .04), a = at(i, y, o), b = at(i + 1, y, o), rr = j(.055, .075), L = a.distanceTo(b), x = b.clone().sub(a).normalize(), zz = new V3().crossVectors(x, Y).normalize();
    const poly = [0, 1, 2, 3, 4].map(n => { const an = Math.PI + n * Math.PI / 4; return [rr * Math.sin(an) * .8, rr * Math.cos(an)]; }), m = new M4().makeBasis(x, new V3().crossVectors(zz, x), zz).setPosition(a.add(b).multiplyScalar(.5).addScaledVector(x, (hh(i * 5.3 + q, 8) - .5) * .22));
    prism('wood', poly, L + j(.25, .4), frost(wc(GW, j(.8, 1.1))), m, 'wood', wc(GW, .7), (u, v) => Math.hypot(u, v) > rr * .5);
    if (snow > .02) pil(L + .2, rr * 1.7, snow * j(.025, .045), m, 3);
   }
   else for (const y of hw) {
    const a = at(i, y, s), b = at(i + 1, y, s), sg = j(.01, .03) * a.distanceTo(b) / 2;
    limb('metal', a, b, () => .0019, rust, { nu: 3, nv: 8, bow: new V3(0, -sg, 0) });
    if (barb && y === hw.at(-1)) for (let t = .05; t < .97; t += .13 / a.distanceTo(b)) { const c = a.clone().lerp(b, t).add(new V3(0, -sg * Math.sin(Math.PI * t), 0)); for (let n = 0; n < 2; n++) { const e = new V3(j(-.3, .3), j(-1, 1), j(-1, 1)).normalize().multiplyScalar(.012); limb('metal', c.clone().sub(e), c.clone().add(e), () => .0012, rust, { nu: 3, nv: 1 }); } }
   }
  }
  return 0;
 };
 const fr = run ? fenceRun(type === 'split-rail fence') : B[type](), g = {}; for (const k in G) g[k] = mergeGeometries(G[k]);
 return { g, sp, r: fr, lt, rune };
}
