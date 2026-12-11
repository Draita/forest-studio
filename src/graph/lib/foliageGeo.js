/*
 * foliageGeo - the small winter plants of gen/props.js (grassGeo, bld) and gen/life.js (fernGeo, brambleGeo, spruceGeo) without three.js, so the foliage nodes can build them in Node.
 * The bodies are the originals with THREE.Vector3 swapped for the Vec3 below (same arithmetic as three's) and plain typed arrays instead of BufferGeometry.
 * Every builder returns a plain geometry { position, normal, color?, uv?, index }; grassGeo adds .snow (the snow ridges), spruceGeo returns { c: cards, w: wood, s: snow }.
 * Colours are vertex colours in linear rgb, as the originals; grassGeo takes the base colour as a linear [r, g, b] array (linearHex('#7a6c55')).
 */
import { mul, sstep, nrm3, add3, cross3 } from '../../lib/util.js';

export const CARDV = 6;
const CARDI = [0, 1, 4, 0, 4, 3, 1, 2, 5, 1, 5, 4];
const cl9 = a => a.map(x => Math.min(.9, Math.max(0, x)));
const SN = [.8, .82, .85];
const mix = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);
/* sRGB hex colour -> linear rgb, as THREE.Color(hex).toArray() */
export const linearHex = h => {
 const n = parseInt(h.replace('#', ''), 16);
 return [(n >> 16) & 255, (n >> 8) & 255, n & 255].map(v => { const c = v / 255; return c < 0.04045 ? c * 0.0773993808 : Math.pow(c * 0.9478672986 + 0.0521327014, 2.4); });
};

/* the Vector3 methods the builders use, with three's arithmetic */
class Vec3 {
 constructor(x = 0, y = 0, z = 0) { this.x = x; this.y = y; this.z = z; }
 set(x, y, z) { this.x = x; this.y = y; this.z = z; return this; }
 setY(y) { this.y = y; return this; }
 clone() { return new Vec3(this.x, this.y, this.z); }
 add(v) { this.x += v.x; this.y += v.y; this.z += v.z; return this; }
 sub(v) { this.x -= v.x; this.y -= v.y; this.z -= v.z; return this; }
 multiplyScalar(s) { this.x *= s; this.y *= s; this.z *= s; return this; }
 addScaledVector(v, s) { this.x += v.x * s; this.y += v.y * s; this.z += v.z * s; return this; }
 dot(v) { return this.x * v.x + this.y * v.y + this.z * v.z; }
 lengthSq() { return this.x * this.x + this.y * this.y + this.z * this.z; }
 length() { return Math.sqrt(this.lengthSq()); }
 normalize() { return this.multiplyScalar(1 / (this.length() || 1)); }
 crossVectors(a, b) { const ax = a.x, ay = a.y, az = a.z, bx = b.x, by = b.y, bz = b.z; this.x = ay * bz - az * by; this.y = az * bx - ax * bz; this.z = ax * by - ay * bx; return this; }
 toArray() { return [this.x, this.y, this.z]; }
}
const V3 = Vec3;
const TS = 1 / 900;
/* computeVertexNormals of an indexed geometry: face normals summed per vertex (area weighted), then normalised */
function vnorm(g) {
 const P = g.position, I = g.index, N = g.normal;
 for (let i = 0; i < I.length; i += 3) {
  const a = I[i] * 3, b = I[i + 1] * 3, c = I[i + 2] * 3;
  const f = cross3([P[c] - P[b], P[c + 1] - P[b + 1], P[c + 2] - P[b + 2]], [P[a] - P[b], P[a + 1] - P[b + 1], P[a + 2] - P[b + 2]]);
  for (const k of [a, b, c]) for (let d = 0; d < 3; d++) N[k + d] += f[d];
 }
 for (let i = 0; i < N.length; i += 3) { const l = 1 / (Math.sqrt(N[i] * N[i] + N[i + 1] * N[i + 1] + N[i + 2] * N[i + 2]) || 1); N[i] *= l; N[i + 1] *= l; N[i + 2] *= l; }
}

function bld() {
 const P = [], N = [], C = [], I = [], V3 = Vec3, tg = (c, k) => c[Math.min(k + 1, c.length - 1)].clone().sub(c[Math.max(k - 1, 0)]).normalize();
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
  geo() { return { position: new Float32Array(P), normal: new Float32Array(N), color: new Float32Array(C), index: Uint32Array.from(I) }; }, I
 };
}

export function grassGeo(r, sparse, snow, col) {
 const B = bld(), Sn = bld(), V3 = Vec3, n0 = sparse ? 4 + r() * 6 | 0 : 24 + r() * 10 | 0, R0 = .02 + r() * .035, H0 = .3 + r() * .2, la = r() * 6.283, lw = (.05 + r() * .15) * (.6 + snow), sink = .03 + r() * .03, bc0 = col, seg = 4;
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
 const g = B.geo(), sg = Sn.I.length ? Sn.geo() : null; if (sg) { const n = sg.position.length / 3; sg.uv = new Float32Array(n * 2); for (let i = 0; i < n; i++) { sg.uv[2 * i] = sg.position[3 * i] / 900; sg.uv[2 * i + 1] = sg.position[3 * i + 2] / 900; } } g.snow = sg; return g;
}

export function fernGeo(seed) {
 const r = mul(seed * 97 + 3), B = bld();
 for (let s = 0, n = 2 + r() * 3 | 0; s < n; s++) {
  const a = r() * 6.283, H = .35 + r() * .35, bend = .6 + r() * .5, c = [], m = 7, cb = [.3 + r() * .08, .17 + r() * .04, .08];
  for (let k = 0; k <= m; k++) { const t = k / m, out = Math.sin(t * bend * 1.9) * H * .9, up = H * Math.sin(Math.PI * .5 * Math.min(1, t * 1.6)) * (1 - t * t * bend * .9); c.push(new V3(Math.cos(a) * out, Math.max(.02, up), Math.sin(a) * out)); }
  B.rib(c, () => new V3(-Math.sin(a), 0, Math.cos(a)), k => .006 * (1 - k / m) + .002, () => cb.map(v => v * .8));
  for (let k = 2; k < m; k++) { const p = c[k], t = c[k + 1].clone().sub(c[k - 1]).normalize(), sd = new V3(-Math.sin(a), 0, Math.cos(a)), L = .11 * (1 - (k - 2) / m) + .03;
   for (const sg of [-1, 1]) { const d = sd.clone().multiplyScalar(sg).addScaledVector(t, .4).add(new V3(0, -.35 - r() * .3, 0)).normalize(), q = [p, p.clone().addScaledVector(d, L * .5), p.clone().addScaledVector(d, L).add(new V3(0, -.02, 0))]; q.forEach(v => v.y = Math.max(.01, v.y));
    const cc = mix(cb, [.42, .3, .18], r() * .5); B.rib(q, () => t.clone(), j => j === 2 ? 0 : .035 * (1 - j * .35), j => mix(cc, SN, j === 0 && r() < .3 ? .6 : 0), .3); } }
 }
 return B.geo();
}
// bramble: a few arching stems (thin purple-brown tubes) curving back down into the snow, a couple of hanging dead leaves (≈200 tris)

export function brambleGeo(seed) {
 const r = mul(seed * 131 + 7), B = bld();
 for (let s = 0, n = 2 + r() * 3 | 0; s < n; s++) { const a = r() * 6.283, L = .6 + r() * .9, H = .25 + r() * .3, c = [], m = 8, cc = [.2 + r() * .06, .08 + r() * .03, .1 + r() * .04];
  for (let k = 0; k <= m; k++) { const t = k / m; c.push(new V3(Math.cos(a) * L * t, Math.max(.0, H * Math.sin(Math.PI * t) * (1.1 - t * .4) - .03), Math.sin(a) * L * t)); }
  B.tube(c, k => .005 * (1 - k / m * .6), 3, (k, nn) => mix(cc, SN, sstep(.6, 1, nn.y) * .5));
  for (let k = 2; k < m; k += 2) if (r() < .5) { const p = c[k], d = new V3(r() - .5, -1, r() - .5).normalize(); B.rib([p, p.clone().addScaledVector(d, .03), p.clone().addScaledVector(d, .06)], () => new V3(Math.cos(a), 0, Math.sin(a)), j => [.02, .03, 0][j], () => [.25, .14, .07], .3); }
 }
 return B.geo();
}
// young spruce (0.8-1.6 m, base at y 0, to be sunk into the snow): leader + whorls of drooping shoots as dark needle ribbons, snow loading their upper side (≈300-450 tris)
// small spruce poking through the snow: thin wood, the conifer needle atlas on small V-folded cards (alternating along each branch, angled forward and pitched up so
// they shingle instead of cutting through each other), rounded snow pillows (ropeSnow) on the upper faces scaled by the snow amount sn. Returns { c: cards, w: wood, s: snow }

function ropeSnow(rows, angs, ov, o, nz = () => 0, ts = TS) {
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

export function spruceGeo(seed, sn = 0) {
 const r = mul(seed * 173 + 11), B = bld(), H = .9 + r() * .7, nw = 6 + r() * 3 | 0, top = new V3(0, H, 0), Y = [0, 1, 0], CP = [], CU = [], CI = [], SN_ = { P: [], I: [], U: [] };
 const card = (p, d, len) => {
  const s = nrm3(Math.abs(d[1]) > .95 ? [1, 0, 0] : cross3(d, Y)), wid = len * .83, vm = (r() * 4 | 0) / 4, m = r() < .5 ? 1 : -1, g = CP.length / 3;
  let n = nrm3(cross3(s, d)); if (n[1] < 0) n = n.map(v => -v);
  for (const [x, y] of [[-.5, 0], [0, 0], [.5, 0], [-.5, 1], [0, 1], [.5, 1]]) { CP.push(...add3(add3(add3(add3(p, s, x * wid), d, y * len), n, x ? 0 : y * wid * .12), Y, -y * len * .05)); CU.push((m * x + .5) / 4 + vm, y); }
  CI.push(...CARDI.map(i => g + i));
 };
 B.tube([new V3(0, 0, 0), new V3(0, H * .5, 0), top], k => .025 * (1 - k * .45), 4, () => [.15, .11, .08]);
 for (let w = 0; w < nw; w++) { const t = (w + .5 + (r() - .5) * .7) / nw, y = H * (.15 + .8 * t), L = ((1 - t) * H * .45 + .08) * (.7 + .6 * r()), nb = 4 + r() * 3 | 0, a0 = r() * 6.283; // uneven whorl spacing and length; some shoots missing or browsed short
  for (let b = 0; b < nb; b++) {
   if (r() < .12) continue;
   const a = a0 + b / nb * 6.283 + (r() - .5) * .7, d = [Math.cos(a), 0, Math.sin(a)], sd = [-d[2], 0, d[0]], Lq = L * (r() < .15 ? .5 : .75 + .4 * r()), dr = .6 + .8 * r(), P = q => [d[0] * Lq * q, y - Lq * (.15 * q + .2 * q * q) * dr, d[2] * Lq * q], T = q => nrm3(add3(d, Y, -(.15 + .4 * q)));
   B.tube([0, .5, 1].map(q => new V3(...P(q))), k => .008 * (1 - k * .7), 3, () => [.15, .11, .08]);
   const cl = .18 + .06 * r(); let side = r() < .5 ? 1 : -1, lift = 0;
   for (let q = .15; q < .98; q += cl * .4 / Lq) { const tq = T(q); for (const sg of [side, -side]) { card(add3(P(q), Y, lift), nrm3(add3(add3(tq, sd, sg * (.6 + .3 * r())), Y, .2)), cl * (1.05 - .3 * q)); lift += .002; } side = -side; } // a pair per step, the two diverge from a shared base: no crossing
   card(add3(P(.95), Y, lift), nrm3(add3(T(1), Y, .15)), cl);
   if (sn > .05) ropeSnow([0, .33, .66, 1].map(q => { const W = sn * (.025 + .02 * (1 - q)) * (Lq / .3 + .3) * (q > 0 && q < 1) * (.6 + .6 * r()); return [...add3(P(q), Y, .025), T(q), W, W * (.5 + .3 * sn), .01]; }), [0, 1.2, 1.94, 3.14, 4.71], sstep(.3, 1, sn), SN_);
  } }
 card(top.toArray(), Y, .2);
 const mk = (P, U, I) => { if (!I.length) return null; const n = P.length / 3, g = { position: new Float32Array(P), uv: new Float32Array(U), index: Uint32Array.from(I), normal: new Float32Array(n * 3) }; vnorm(g); return g; };
 const c = mk(CP, CU, CI);
 return { c, w: B.geo(), s: mk(SN_.P, SN_.U, SN_.I) };
}

/* seedling: a 15-45 cm sapling poking through the snow. kind 0 conifer (leader, three to five whorls of short needle ribbons), kind 1 broadleaf (thin curved stem, bare twigs, a few dead brown leaves). Base at y 0, sunk by the plant fit. */
export function seedlingGeo(seed, kind = 0) {
 const r = mul(seed * 211 + 5), B = bld(), H = .15 + r() * .3;
 if (kind === 0) {
  const nw = 3 + r() * 3 | 0, a0 = r() * 6.283;
  B.tube([new V3(0, 0, 0), new V3(0, H * .5, 0), new V3(0, H, 0)], k => .0035 * (1 - k * .5), 3, () => [.14, .1, .07]);
  for (let w = 0; w < nw; w++) {
   const t = (w + .6) / (nw + .4), y = H * (.2 + .78 * t), L = (1 - t) * H * .5 + .03, nb = 3 + r() * 2 | 0;
   for (let b = 0; b < nb; b++) {
    const a = a0 + w * 2.4 + b / nb * 6.283 + (r() - .5) * .6, d = new V3(Math.cos(a), 0, Math.sin(a)), c = [0, .5, 1].map(q => new V3(d.x * L * q, y - L * (.1 * q + .25 * q * q), d.z * L * q));
    B.rib(c, () => new V3(-d.z, 0, d.x), k => [.006, .012, 0][k], k => mix([.1, .15, .08], [.16, .2, .11], k / 2), .3);
   }
  }
  const T = new V3(0, H, 0);
  B.rib([T, T.clone().setY(H + .03), T.clone().setY(H + .06)], () => new V3(1, 0, 0), k => [.008, .006, 0][k], () => [.12, .17, .09], .3);
 } else {
  const a = r() * 6.283, lean = (r() - .5) * .3, m = 5, c = Array.from({ length: m + 1 }, (_, k) => new V3(Math.cos(a) * lean * H * (k / m) ** 2, H * k / m, Math.sin(a) * lean * H * (k / m) ** 2));
  B.tube(c, k => .003 * (1 - k / m * .6), 3, () => [.2, .13, .1]);
  for (let k = 2; k < m; k++) {
   const p = c[k], b = a + k * 2.1 + r() * 1.2, d = new V3(Math.cos(b), .7, Math.sin(b)).normalize(), e = p.clone().addScaledVector(d, H * .22);
   B.tube([p, e], () => .0018, 3, () => [.22, .15, .11]);
   if (r() < .6) B.rib([e, e.clone().addScaledVector(new V3(r() - .5, -1, r() - .5).normalize(), .035), e.clone().addScaledVector(new V3(r() - .5, -1, r() - .5).normalize(), .07)], () => new V3(Math.cos(b), 0, Math.sin(b)), j => [.012, .02, 0][j], () => [.3, .18, .08], .3);
  }
 }
 return B.geo();
}

export { bld };

/* a builder result as a graph Geometry (position, normal, uv, index, attrs.color) */
export const asGeometry = g => (g ? { position: g.position, normal: g.normal, uv: g.uv || new Float32Array(0), index: g.index, attrs: g.color ? { color: g.color } : {} } : { position: new Float32Array(0), normal: new Float32Array(0), uv: new Float32Array(0), index: new Uint32Array(0), attrs: {} });
