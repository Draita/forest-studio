/* node tools/graph/fog-analytic-check.mjs : the main fog layer taken analytically (vendor/gpt nodes/medium.wgsl.js fogMain, src/fog.js syncFogMain) against the old path, where the layer was a closed mesh whose
   boundary hits split the ray into segments (the medium changes at each) and each segment's depth was the closed form of height fog. The WGSL formulas are ported 1:1 (getFogMainWindow, getMediumDepth, getMediumDensity,
   sampleMediumDistance's piecewise inversion, getShadowMediumDepth). For rays above, below, inside and crossing the layer (up and down, horizontal, from the camera and from points inside pockets' stack) it compares:
     - transmittance to a surface at distance D (new closed form vs old segment sum)
     - the scatter distance for the same random numbers (new piecewise inversion vs the old: the distance where the old cumulative depth reaches the sampled depth, bisection)
     - the density at a scatter point, and the shadow ray's optical depth (new window formula vs a fine numeric integral of the density)
   and counts the BVH work the old path spent on the layer: the up-ray casts that find the camera's stack (every camera ray) and the boundary hits (each a restart of the trace and a transparent bounce). */
const REACH = 20000, fails = [], ok = (c, m) => { console.log((c ? 'ok   ' : 'FAIL ') + m); if (!c) fails.push(m); };
const fogE = x => (Math.abs(x) < 1e-3 ? 1 - x * (0.5 - x / 6) : (1 - Math.exp(-x)) / x);
const F = (hb, t) => t * fogE(hb * t);
/* the layer: base y0 (also the height falloff's base), top y1, extinction e0 at y0, falloff k; other volumes (pockets) share k, base yp, extinction ep */
const L = { y0: 1000, y1: 1500, e0: 0.01304 * 0.65, k: 0.7 / 120 * 0.4, yp: 1010, ep: 0.004, alb: 0.9 };
const mkMedium = (o, d, withPocket) => {
 const ex = L.e0 + (withPocket ? L.ep * Math.exp(L.k * (L.yp - L.y0)) : 0), mx = L.e0; /* combined at the layer's base, as getCombinedMedium */
 const hs = Math.exp(-L.k * (o[1] - L.y0)), hb = L.k * d[1];
 const w = windowOf(o[1], d[1]);
 return { ex, mx, hs, hb, mta: w[0], mtb: w[1] };
};
function windowOf(oy, dy) { let lo = 0, hi = -1; if (Math.abs(dy) < 1e-6) { if (oy >= L.y0 && oy <= L.y1) hi = REACH; } else { const a = (L.y0 - oy) / dy, b = (L.y1 - oy) / dy; lo = Math.max(Math.min(a, b), 0); hi = Math.min(Math.max(a, b), REACH); } return [lo, hi]; }
/* NEW */
const depthNew = (m, D) => { let d = Math.max(m.ex - m.mx, 0) * m.hs * F(m.hb, D); const t1 = Math.min(D, m.mtb); if (t1 > m.mta) d += m.mx * m.hs * (F(m.hb, t1) - F(m.hb, m.mta)); return d; };
const densNew = (m, t) => (Math.max(m.ex - m.mx, 0) + (t >= m.mta && t <= m.mtb ? m.mx : 0)) * m.hs * Math.exp(-m.hb * t);
function sampleNew(m, depth) {
 const ao = Math.max(m.ex - m.mx, 0) * m.hs, am = m.mtb > m.mta ? m.mx * m.hs : 0; let y = depth / Math.max(ao, 1e-30);
 if (am > 0) { const fa = F(m.hb, m.mta), fb = F(m.hb, m.mtb); if (depth < ao * fa) y = depth / ao; else if (depth < (ao + am) * fb - am * fa) y = (depth + am * fa) / (ao + am); else if (ao > 0) y = (depth - am * (fb - fa)) / ao; else return Infinity; } else if (ao <= 0) return Infinity;
 const x = y * m.hb; if (x >= 1) return Infinity; return y * (Math.abs(x) < 1e-3 ? 1 + x * (0.5 + x / 3) : -Math.log(1 - x) / x);
}
const shadowNew = (m, o, d, maxDist) => { let dep = 0; const w = windowOf(o[1], d[1]), reach = maxDist <= 0 || maxDist >= 1e30 ? REACH : Math.min(maxDist, REACH), hi = Math.min(w[1], reach); if (hi > w[0]) { const e = Math.exp(-L.k * (o[1] + d[1] * w[0] - L.y0)); dep += L.e0 * e * (hi - w[0]) * fogE(L.k * d[1] * (hi - w[0])); } return dep; };
/* OLD: the ray cut at the layer's boundary hits (the cylinder's lid and floor, its wall at the reach), the medium of each piece = the others, plus the layer inside; piece depth = getHeightFogDepth */
function pieces(o, d, D) {
 const cuts = [0, D]; const w = windowOf(o[1], d[1]); if (w[1] > w[0]) { if (w[0] > 0) cuts.push(w[0]); cuts.push(w[1]); }
 const ts = [...new Set(cuts.filter(t => t >= 0 && t <= D))].sort((a, b) => a - b), out = [];
 for (let i = 0; i + 1 < ts.length; i++) { const mid = (ts[i] + ts[i + 1]) / 2, y = o[1] + d[1] * mid, inside = y >= L.y0 && y <= L.y1 && mid <= REACH; out.push([ts[i], ts[i + 1], inside]); }
 return out;
}
const seg = (o, d, t0, t1, ext, y) => ext * Math.exp(-L.k * (o[1] + d[1] * t0 - y)) * (t1 - t0) * fogE(L.k * d[1] * (t1 - t0));
function depthOld(o, d, D, pocket) { let tot = 0; for (const [a, b, inside] of pieces(o, d, D)) { if (inside) tot += seg(o, d, a, b, L.e0, L.y0); if (pocket) tot += seg(o, d, a, b, L.ep, L.yp); } return tot; }
function sampleOld(o, d, depth, pocket, Dmax = 1e6) { /* where the old cumulative depth reaches the sampled depth */
 if (depthOld(o, d, Dmax, pocket) < depth) return Infinity; let lo = 0, hi = Dmax; for (let i = 0; i < 200; i++) { const mid = (lo + hi) / 2; (depthOld(o, d, mid, pocket) < depth ? (lo = mid) : (hi = mid)); } return (lo + hi) / 2;
}
const norm = v => { const l = Math.hypot(...v); return v.map(x => x / l); };
const rel = (a, b) => (a === b ? 0 : Math.abs(a - b) / Math.max(1e-12, Math.abs(a), Math.abs(b)));
let nTr = 0, wTr = 0, nSm = 0, wSm = 0, nDn = 0, wDn = 0, nSh = 0, wSh = 0, crossings = 0, rays = 0, inV = 0;
const cams = [['below the layer', 800], ['inside, near the base', 1005], ['inside, high', 1400], ['above the layer', 1800]];
for (const [name, y] of cams) for (const pocket of [false, true]) {
 let w = 0, n = 0, wS = 0, nS = 0;
 for (let i = 0; i < 600; i++) {
  const az = (i * 2.399963) % 6.283, el = Math.asin(((i * 7919 % 1999) / 999.5) - 1) * (i % 5 ? 0.35 : 1), d = norm([Math.cos(az) * Math.cos(el), Math.sin(el), Math.sin(az) * Math.cos(el)]), o = [0, y, 0], m = mkMedium(o, d, pocket), D = 300 + (i * 131 % 9000);
  const tNew = Math.exp(-depthNew(m, D)), tOld = Math.exp(-depthOld(o, d, D, pocket)); n++; if (rel(tNew, tOld) > 1e-9 && Math.abs(tNew - tOld) > 1e-12) w++;
  const u = 0.001 + ((i * 0.6180339887) % 1) * 0.998, dep = -Math.log(1 - u), sN = sampleNew(m, dep), sO = sampleOld(o, d, dep, pocket);
  nS++; if (!(sN === sO || rel(sN, sO) < 1e-7 || (sN > 1e5 && sO > 1e5))) { wS++; if (process.env.V) console.log('  scatter', name, pocket, i, 'new', sN, 'old', sO, 'u', u, 'win', m.mta, m.mtb, 'hb', m.hb); }
  const t = Math.min(D, 2000), dN = densNew(m, t), y1 = o[1] + d[1] * t, inL = y1 >= L.y0 && y1 <= L.y1 && t <= REACH, dO = ((inL ? L.e0 : 0) + (pocket ? L.ep : 0) * (pocket ? 1 : 0)) * 1; /* densities at the point, from each volume's own base */
  const dOld = ((inL ? L.e0 * Math.exp(-L.k * (y1 - L.y0)) : 0) + (pocket ? L.ep * Math.exp(-L.k * (y1 - L.yp)) : 0)); nDn++; if (rel(dN, dOld) > 1e-9 && Math.abs(dN - dOld) > 1e-15) wDn++;
  void dO;
  /* shadow ray: from a point on the ground to the sun (distant) and to a point 800 m away (the numeric integral stops at 1200 m: the rays leave the layer well before) */
  for (const md of [1e30, 800]) { const oo = [0, 950 + (i % 9) * 80, 0], dd = norm([Math.cos(az) * 0.5, 0.1 + 0.9 * Math.abs(Math.sin(el)), Math.sin(az) * 0.5]); const T = md >= 1e30 ? REACH : md; let first = -1, last = -1; for (let t = 0; t <= T; t += 25) { const yy = oo[1] + dd[1] * t; if (yy >= L.y0 && yy <= L.y1) { if (first < 0) first = t; last = t; } } let num = 0; if (first >= 0) { const a = Math.max(0, first - 25), b = Math.min(T, last + 25), N = 60000; for (let q = 0; q < N; q++) { const t = a + ((q + 0.5) / N) * (b - a), yy = oo[1] + dd[1] * t; if (yy >= L.y0 && yy <= L.y1) num += L.e0 * Math.exp(-L.k * (yy - L.y0)) * ((b - a) / N); } } const an = shadowNew(null, oo, dd, md); nSh++; if (rel(an, num) > 2e-3 && Math.abs(an - num) > 1e-6) { wSh++; if (process.env.V && wSh < 6) console.log('  shadow', md, oo, dd, 'an', an, 'num', num); } }
  /* the old path's work on this ray: the boundary hits of the layer along it (its way out to a surface at D) and, for a camera ray, the straight-up casts that find its stack */
  const pcs = pieces(o, d, D).filter(p => p[2]).length; rays++; crossings += (windowOf(y, d[1])[1] > windowOf(y, d[1])[0] && (windowOf(y, d[1])[0] > 0 && windowOf(y, d[1])[0] < D ? 1 : 0) + (windowOf(y, d[1])[1] < D ? 1 : 0)) || 0; inV += y >= L.y0 && y <= L.y1 ? 1 : 0; void pcs;
 }
 nTr += n; wTr += w; nSm += nS; wSm += wS;
 console.log(`${name.padEnd(24)} ${pocket ? 'with a pocket in the stack' : 'layer alone'.padEnd(26)} transmittance wrong ${w}/${n}, scatter distance wrong ${wS}/${nS}`);
}
ok(wTr === 0, `transmittance to a surface equals the old segment sum on all ${nTr} rays (rays above, below, inside, crossing the layer; with and without a pocket sharing the falloff)`);
ok(wSm === 0, `the scatter distance for the same random numbers equals the old cumulative-depth inversion on all ${nSm} rays`);
ok(wDn === 0, `the density at a scatter point equals the sum of the volumes' own densities (${nDn} points)`);
ok(wSh === 0, `the shadow ray's depth through the layer equals a numeric integral (${nSh} rays, distant and local lights)`);
console.log(`BVH work the old path spent on the layer, per 1000 rays: ${(1000 * crossings / rays).toFixed(0)} boundary hits (each a trace restart and a transparent bounce) and 2 straight-up casts per camera ray (the layer's lid, then a miss) = ${2000} casts; new: 0 boundary hits, 0 up-casts when the camera is in no other volume (cameraInVolume false)`);
console.log(fails.length ? 'FAIL ' + fails.length : 'ok   all');
process.exit(fails.length ? 1 : 0);
