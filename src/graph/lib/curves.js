/*
 * lib/curves.js - shared curve and tree math for the curve/* and tree/* nodes (pure, no three.js, no DOM).
 *
 * Working form ("list"): toList(Curves) -> [{ pts:[[x,y,z]..], rr:[radius..], par, t, at:{perCurveAttr}, pa:{perPointAttr:[..]} }], fromList(list) -> Curves.
 *   par = parent curve index (-1 root), t = arc fraction (0..1) of the parent where the curve leaves it.
 * Borrowed techniques (credit in CREDITS.md):
 *   rand_path momentum walk, pull_dir and pipe model radii after Infinigen (Princeton, BSD-3), as ported in src/gen/trees.js growBroad / growConifer
 *   smooth() is a copy of src/gen/sketchtree.js smooth (Catmull-Rom through the points, then even spacing)
 */
import { makeCurves, makePoints } from '../core/types.js';
import { add3, nrm3, cross3, dot3, perp3, rot3, lerp3, dist3, sstep, mul, D2R } from '../../lib/util.js';

export const Y = [0, 1, 0];
export const lvOf = b => b.at.level || 0;
const fin = x => (Number.isFinite(x) ? x : 0);

/* ---------- list <-> Curves ---------- */
export function toList(C) {
 const out = [];
 const m = C.P.length / 3;
 for (let c = 0; c < C.count; c++) {
  const a = C.offsets[c];
  const e = C.offsets[c + 1];
  const pts = [];
  const rr = [];
  for (let k = a; k < e; k++) {
   pts.push([C.P[3 * k], C.P[3 * k + 1], C.P[3 * k + 2]]);
   rr.push(C.radius[k] || 0);
  }
  const at = {};
  const pa = {};
  for (const [name, v] of Object.entries(C.attrs || {})) {
   if (!v || !v.length) continue;
   if (v.length === C.count) at[name] = v[c];
   else if (v.length === m) pa[name] = Array.from(v.subarray(a, e));
  }
  out.push({ pts, rr, par: C.parent[c], t: C.t[c], at, pa });
 }
 return out;
}

export function fromList(list) {
 let m = 0;
 for (const b of list) m += b.pts.length;
 const C = makeCurves(list.length, m);
 const names = new Set();
 const pnames = new Set();
 for (const b of list) {
  for (const k of Object.keys(b.at)) names.add(k);
  for (const k of Object.keys(b.pa || {})) pnames.add(k);
 }
 for (const k of names) C.attrs[k] = new Float32Array(list.length);
 for (const k of pnames) C.attrs[k] = new Float32Array(m);
 let o = 0;
 list.forEach((b, c) => {
  C.offsets[c] = o;
  C.parent[c] = b.par ?? -1;
  C.t[c] = b.t || 0;
  for (const k of names) C.attrs[k][c] = fin(b.at[k] || 0);
  for (let i = 0; i < b.pts.length; i++, o++) {
   C.P[3 * o] = fin(b.pts[i][0]);
   C.P[3 * o + 1] = fin(b.pts[i][1]);
   C.P[3 * o + 2] = fin(b.pts[i][2]);
   C.radius[o] = fin(b.rr?.[i] || 0);
   for (const k of pnames) C.attrs[k][o] = fin(b.pa?.[k]?.[i] || 0);
  }
 });
 C.offsets[list.length] = o;
 return C;
}

export const cloneBranch = b => ({ pts: b.pts.map(p => p.slice()), rr: b.rr.slice(), par: b.par, t: b.t, at: { ...b.at }, pa: Object.fromEntries(Object.entries(b.pa || {}).map(([k, v]) => [k, v.slice()])) });

/* ---------- polylines ---------- */
export const arc = P => {
 const S = [0];
 for (let i = 1; i < P.length; i++) S.push(S[i - 1] + dist3(P[i], P[i - 1]));
 return S;
};
export const arcLen = P => (P.length < 2 ? 0 : arc(P)[P.length - 1]);
export const pointAtS = (P, S, s) => {
 if (P.length < 2) return P[0] ? P[0].slice() : [0, 0, 0];
 let i = 0;
 while (i < P.length - 2 && S[i + 1] < s) i++;
 return lerp3(P[i], P[i + 1], Math.min(1, Math.max(0, (s - S[i]) / (S[i + 1] - S[i] || 1))));
};
export const tangentAt = (P, k) => (P.length < 2 ? [0, 1, 0] : nrm3(add3(P[Math.min(k + 1, P.length - 1)], P[Math.max(k - 1, 0)], -1)));
/* position and direction at arc fraction t of a branch */
export function atT(b, t) {
 const P = b.pts;
 const S = b.S || (b.S = arc(P));
 const L = S[S.length - 1];
 const s = Math.min(1, Math.max(0, t)) * L;
 let i = 0;
 while (i < P.length - 2 && S[i + 1] < s) i++;
 const f = Math.min(1, Math.max(0, (s - S[i]) / (S[i + 1] - S[i] || 1)));
 const p = P.length < 2 ? (P[0] || [0, 0, 0]).slice() : lerp3(P[i], P[i + 1], f);
 return { p, d: P.length < 2 ? Y.slice() : nrm3(add3(P[Math.min(i + 1, P.length - 1)], P[i], -1)), k: i + f, L };
}

/* Catmull-Rom through the points, then even spacing (copy of sketchtree.js smooth) */
export const smooth = (P, step) => {
 if (P.length < 2) return P.slice();
 const D = [];
 for (let i = 0; i < P.length - 1; i++) {
  const a = P[Math.max(0, i - 1)];
  const b = P[i];
  const c = P[i + 1];
  const d = P[Math.min(P.length - 1, i + 2)];
  for (let q = 0; q < 8; q++) {
   const t = q / 8;
   const t2 = t * t;
   const t3 = t2 * t;
   D.push([0, 1, 2].map(k => 0.5 * (2 * b[k] + (c[k] - a[k]) * t + (2 * a[k] - 5 * b[k] + 4 * c[k] - d[k]) * t2 + (3 * b[k] - a[k] - 3 * c[k] + d[k]) * t3)));
  }
 }
 D.push(P[P.length - 1]);
 const S = arc(D);
 const total = S[S.length - 1];
 const n = Math.max(3, Math.min(400, Math.round(total / Math.max(step, 1e-3))));
 return [...Array(n + 1)].map((_, i) => pointAtS(D, S, (total * i) / n));
};

/* even spacing along the polyline (no corner rounding) */
export function resamplePts(P, spacing) {
 if (P.length < 2) return P.slice();
 const S = arc(P);
 const L = S[S.length - 1];
 if (L < 1e-9) return [P[0].slice(), P[P.length - 1].slice()];
 const n = Math.max(1, Math.min(2000, Math.round(L / Math.max(spacing, 1e-3))));
 return [...Array(n + 1)].map((_, i) => pointAtS(P, S, (L * i) / n));
}

/* ---------- random helpers ---------- */
/* roughly gaussian, -3..3 (sum of six uniforms, as growBroad gs()) */
export const gauss = rng => {
 let s = 0;
 for (let q = 6; q--;) s += rng();
 return s - 3;
};
export const jit = (rng, a, b) => a + rng() * (b - a);
export const hash2 = (a, b) => {
 const q = Math.sin(a * 127.1 + b * 311.7) * 43758.5453;
 return q - Math.floor(q);
};

/* ---------- 1D curve ---------- */
export const curveAt = (c, t) => {
 const pts = c && c.pts && c.pts.length ? c.pts : [[0, 0], [1, 1]];
 if (t <= pts[0][0]) return pts[0][1];
 for (let k = 1; k < pts.length; k++) {
  if (t <= pts[k][0]) {
   const [x0, y0] = pts[k - 1];
   const [x1, y1] = pts[k];
   return y0 + (y1 - y0) * (x1 === x0 ? 0 : (t - x0) / (x1 - x0));
  }
 }
 return pts[pts.length - 1][1];
};
/* the silhouette node stores its profile as per-curve attributes sil0..sil8 */
export const SIL = 9;
export const silFrom = (curve, at) => {
 for (let i = 0; i < SIL; i++) at['sil' + i] = curveAt(curve, i / (SIL - 1));
};
export const silAt = (at, u) => {
 if (!('sil0' in at)) return 1;
 const f = Math.min(1, Math.max(0, u)) * (SIL - 1);
 const k = Math.min(SIL - 2, f | 0);
 return at['sil' + k] + (at['sil' + (k + 1)] - at['sil' + k]) * (f - k);
};
/* crown seen from above (silhouette top): compass x 0..1 = 0..360 deg -> reach x 2y, wrapped; stored as top0..top11 only when not flat */
export const TOP = 12;
export const topFrom = (curve, at) => {
 const v = Array.from({ length: TOP }, (_, i) => 2 * curveAt(curve, i / TOP));
 if (v.every(x => Math.abs(x - 1) < 1e-6)) return;
 v.forEach((x, i) => (at['top' + i] = x));
};
export const topAt = (at, f) => {
 if (!('top0' in at)) return 1;
 const g = (((f % 1) + 1) % 1) * TOP, k = g | 0, a = at['top' + k], b = at['top' + ((k + 1) % TOP)];
 return a + (b - a) * (g - k);
};
/* compass heading of a direction in the tree's own frame, degrees: 0 = north (-z), 90 = east (+x) */
export const heading = d => (Math.atan2(d[0], -d[2]) / D2R + 360) % 360;
/* weight 0..1 of one range rule at height y (m) and heading h (deg); soft = edge width (m or deg); direction ranges wrap (350 -> 20) */
export const ruleW = (R, y, h) => {
 if (!R || R.on === false) return 0;
 const s = Math.max(R.soft ?? 0, 1e-3), st = R.strength ?? 1;
 if (R.by === 'dir') {
  const span = (((R.to - R.from) % 360) + 360) % 360, x = (((h - R.from) % 360) + 360) % 360;
  return sstep(-s / 2, s / 2, x <= span ? Math.min(x, span - x) : -Math.min(x - span, 360 - x)) * st;
 }
 const lo = Math.min(R.from, R.to), hi = Math.max(R.from, R.to);
 return sstep(lo - s / 2, lo + s / 2, y) * (1 - sstep(hi - s / 2, hi + s / 2, y)) * st;
};
/* the range rules on one limb: lift (rad, upward), length factor, keep (false = drop by density) */
export const rulesOn = (list, p, dir) => {
 let lift = 0, len = 1, keep = true;
 if (!list?.length) return { lift, len, keep };
 const h = heading(dir);
 list.forEach((R, k) => {
  const w = ruleW(R, p[1], h);
  if (w <= 0) return;
  lift += (R.lift ?? 0) * D2R * w;
  len *= 1 + ((R.length ?? 1) - 1) * w;
  if ((R.density ?? 1) < 1 && hash2(p[0] * 7.31 + k, p[2] * 5.17 + p[1] * 3.3) < (1 - R.density) * w) keep = false;
 });
 return { lift, len, keep };
};
/* turn a direction up (a > 0) or down in its vertical plane, elevation kept within +-85 deg */
export const liftDir = (d, a) => {
 if (!a) return d;
 const hl = Math.hypot(d[0], d[2]) || 1e-6, e = Math.max(-1.48, Math.min(1.48, Math.atan2(d[1], hl) + a)), c = Math.cos(e);
 return [(d[0] / hl) * c, Math.sin(e), (d[2] / hl) * c];
};

/* ---------- region mask ---------- */
/* azimuth in degrees 0..360 of (x, z) around (cx, cz); the mask passes when it lies in [a0, a1] (wraps), the height in [hMin, hMax], the radius in [rMin, rMax] */
export function inRegion(R, p, dir) {
 const dx = p[0] - R.cx;
 const dz = p[2] - R.cz;
 const r = Math.hypot(dx, dz);
 if (p[1] < R.hMin || p[1] > R.hMax || r < R.rMin || r > R.rMax) return false;
 const v = dir || [dx, 0, dz];
 let a = (Math.atan2(v[2], v[0]) / D2R + 360) % 360;
 if (!Number.isFinite(a)) a = 0;
 const a0 = ((R.a0 % 360) + 360) % 360;
 const span = Math.min(360, Math.max(0, R.a1 - R.a0));
 if (span >= 360) return true;
 return ((a - a0 + 360) % 360) <= span;
}

/* ---------- growth ---------- */
/*
 * momentum random walk (Infinigen rand_path): d eases toward a fresh jittered direction (momentum looser toward the tip), then bends by gravity (g, plus gt toward the tip) and an upturn at the tip.
 * o: seg (m), momentum, wander, gravity (<0 droops), tipUp, kink (extra per-node jitter), flat (0..1 pressed flat), minY
 */
export function growWalk(rng, p0, d0, len, o) {
 const n = Math.max(2, Math.min(80, Math.round(len / Math.max(o.seg, 0.02))));
 const sl = len / n;
 const pts = [p0.slice()];
 let d = nrm3(d0);
 const m = o.momentum ?? 0.5;
 for (let k = 0; k < n; k++) {
  const tm = 1 - (1 - m) * (k + 1) / n;
  const nw = nrm3(add3(d, [gauss(rng), gauss(rng), gauss(rng)], (o.wander ?? 0.1) * 1.25));
  if (o.bend) {
   /* branch curve: the vertical heading eases toward the drawn side view's slope (y 0..1 = rise -1..1 limb lengths), gravity and tip upturn off */
   d = nrm3(add3(d.map(x => x * tm), nw, 1 - tm));
   const x = (k + 0.5) / n, e = 0.04, sl = ((curveAt(o.bend, Math.min(1, x + e)) - curveAt(o.bend, Math.max(0, x - e))) * 2) / (Math.min(1, x + e) - Math.max(0, x - e)), ty = d[1] + (sl / Math.hypot(1, sl) - d[1]) * (o.bendK ?? 0.6), hl = Math.hypot(d[0], d[2]) || 1e-6, hs = Math.sqrt(Math.max(0, 1 - ty * ty));
   d = [(d[0] / hl) * hs, ty, (d[2] / hl) * hs];
  } else d = nrm3(add3(add3(d.map(x => x * tm), nw, 1 - tm), Y, (o.gravity ?? 0) * (1 - k / n) + (o.tipUp ?? 0) * (k / n) ** 2));
  if (o.kink && k) d = nrm3(add3(d, [gauss(rng), gauss(rng), gauss(rng)], o.kink));
  if (o.flat) d = nrm3([d[0], d[1] * (1 - o.flat), d[2]]);
  const q = add3(pts[k], d, sl);
  if (o.minY !== undefined && q[1] < o.minY) {
   q[1] = o.minY;
   d = nrm3([d[0], Math.max(0, d[1]), d[2]]);
  }
  pts.push(q);
 }
 return pts;
}

/* direction of a side shoot: the parent tangent dp turned by angle (rad) about it; az picks the side (frame: horizontal for 'level' frames, else any perpendicular) */
export const sideDir = (dp, ang, az, level) => {
 const base = level ? (Math.abs(dp[1]) > 0.95 ? perp3(dp) : nrm3(cross3(dp, Y))) : perp3(dp);
 return nrm3(add3(dp.map(x => x * Math.cos(ang)), rot3(base, dp, az), Math.sin(ang)));
};

/* ---------- Points on Curves ---------- */
/*
 * pointsAlong(list, opt, rng) -> Points whose N is the new branch direction. attrs: parent (curve index), t (arc fraction), u (crown fraction 0..1), az (rad), len (parent length)
 * opt: levels (parent level), mode rings|spiral|opposite|alternate|random|tips, count (per ring / random count per metre), spacing (m), offset (deg per step), start, end (arc fractions),
 *      angle, angleTop (deg from the tangent at crown base / top), angleJitter, crownBase, crownTop (m, y), mask, useMask, max
 */
export function pointsAlong(list, opt, rng) {
 const P = [];
 const mode = opt.mode;
 const sp = Math.max(opt.spacing, 0.03);
 const max = opt.max ?? 800;
 list.forEach((b, bi) => {
  if (b.pts.length < 2 || lvOf(b) !== opt.level || P.length >= max) return;
  const L = arcLen(b.pts);
  if (L < 1e-6) return;
  const crown = (b.at.crownTop || 0) > 0;
  const cb = crown ? b.at.crownBase : null;
  const ct = crown ? b.at.crownTop : null;
  let t0 = opt.start;
  let t1 = opt.end;
  if (cb !== null) {
   const y0 = b.pts[0][1];
   const yEnd = b.pts[b.pts.length - 1][1];
   t0 = Math.min(1, Math.max(0, (cb - y0) / ((yEnd - y0) || 1)));
   if (ct !== null) t1 = Math.min(1, Math.max(t0, (ct - y0) / ((yEnd - y0) || 1)));
  }
  if (t1 <= t0) return;
  const ys = atT(b, t0).p[1];
  const ye = atT(b, t1).p[1];
  const place = (t, az, k = 1) => {
   const { p, d } = atT(b, t);
   const u = ye > ys ? Math.min(1, Math.max(0, (p[1] - ys) / (ye - ys))) : t;
   const ang = (opt.angle + (opt.angleTop - opt.angle) * u ** 1.6 + (opt.angleJitter || 0) * (rng() * 2 - 1)) * D2R;
   let dir = sideDir(d, ang, az, opt.level0 ?? true);
   if (opt.useMask && !inRegion(opt.mask, p, dir)) return;
   if (opt.dropLimb > 0 && rng() < opt.dropLimb) return;
   let sil = crown ? silAt(b.at, b.at.reachAbs ? p[1] / ct : u) : 1;
   sil *= k;
   if (crown && b.at.baseTaper) sil *= 0.55 + 0.45 * sstep(0, b.at.baseTaper, p[1] - cb);
   if ('top0' in b.at) sil *= topAt(b.at, heading(dir) / 360);
   if (opt.rules?.length) {
    const R = rulesOn(opt.rules, p, dir);
    if (!R.keep) return;
    dir = liftDir(dir, R.lift);
    sil *= R.len;
   }
   P.push({ p, dir, t, u, az, L, bi, y: p[1], sil });
  };
  let az0 = rng() * 6.283;
  if (mode === 'rings') {
   for (let s = t0 * L; s <= t1 * L && P.length < max; s += sp * (0.55 + 0.9 * rng())) {
    let nB = Math.max(1, Math.round(opt.count * (0.7 + 0.6 * rng())));
    az0 += (opt.offset * D2R) * (0.7 + 0.6 * rng());
    /* a whorl lost to snow break or browsing; an aborted one keeps a single limb or two (growConifer) */
    if (opt.skipRing > 0 && rng() < opt.skipRing) continue;
    if (opt.sparseRing > 0 && rng() < opt.sparseRing) nB = 1 + ((rng() * 2) | 0);
    for (let q = 0; q < nB; q++) place(s / L, az0 + (q * 6.283) / nB + (rng() - 0.5) * 1.0);
    /* a few shorter limbs between the whorls (growConifer interwhorl shoots) */
    if (opt.shoots > 0) for (let q = (rng() * (opt.shoots + 1)) | 0; q-- > 0; ) place(Math.min(t1, (s + sp * (0.2 + 0.5 * rng())) / L), rng() * 6.283, 0.35 + 0.35 * rng());
   }
  } else if (mode === 'spiral' || mode === 'opposite' || mode === 'alternate') {
   const opp = mode === 'opposite';
   let az = az0;
   let flip = 0;
   const n = Math.max(1, Math.round(((t1 - t0) * L) / sp));
   for (let g = 0; g < n && P.length < max; g++) {
    const t = t0 + (t1 - t0) * ((g + 0.15 + 0.7 * rng()) / n);
    if (mode === 'alternate') {
     flip ^= 1;
     place(t, flip ? 0 : Math.PI);
    } else {
     az += opp ? Math.PI / 2 : opt.offset * D2R * (0.9 + 0.2 * rng());
     place(t, az);
     if (opp) place(t, az + Math.PI);
    }
   }
  } else if (mode === 'tips') {
   for (let q = 0; q < Math.max(1, Math.round(opt.count)); q++) place(1, rng() * 6.283);
  } else {
   const n = Math.max(1, Math.round(opt.count * (t1 - t0) * L));
   for (let g = 0; g < n && P.length < max; g++) place(t0 + (t1 - t0) * rng(), rng() * 6.283);
  }
 });
 const pts = makePoints(P.length);
 const attrs = { sil: new Float32Array(P.length), parent: new Float32Array(P.length), t: new Float32Array(P.length), u: new Float32Array(P.length), az: new Float32Array(P.length), len: new Float32Array(P.length) };
 P.forEach((q, i) => {
  pts.P.set(q.p, 3 * i);
  pts.N.set(q.dir, 3 * i);
  pts.rot[i] = q.az;
  pts.id[i] = i;
  attrs.parent[i] = q.bi;
  attrs.sil[i] = q.sil;
  attrs.t[i] = q.t;
  attrs.u[i] = q.u;
  attrs.az[i] = q.az;
  attrs.len[i] = q.L;
 });
 pts.attrs = attrs;
 return pts;
}

/* ---------- pipe model radii (da Vinci / Infinigen reverse depth) ---------- */
/*
 * N = number of tips carried above each ring; r = tip * N^e, e = ln(R0 / tip) / ln(N0) so the base ring gets exactly R0.
 * Returns radii per branch (writes b.rr). o: tip, R0 (m), flare (butt swell fraction), flareH (m)
 */
export function pipeRadii(list, o) {
 const nb = list.length;
 const A = list.map(b => new Array(b.pts.length).fill(0));
 const N = list.map(b => new Array(b.pts.length).fill(1));
 const kids = list.map(() => []);
 list.forEach((b, i) => {
  if (b.par >= 0 && b.par < nb && b.par !== i) kids[b.par].push(i);
 });
 /* children carry their own totals into the ring nearest to where they leave: reverse order, children come after parents */
 const tot = list.map(() => 1);
 for (let q = nb - 1; q >= 0; q--) {
  const b = list[q];
  const n = b.pts.length - 1;
  const a = A[q];
  for (const c of kids[q]) {
   const k = Math.min(n, Math.round(Math.min(1, list[c].t) * n));
   a[k] += tot[c];
  }
  const hasKids = kids[q].length > 0;
  let w = hasKids ? 0 : 1;
  const nn = [];
  for (let k = n; k >= 0; k--) {
   w += a[k];
   nn[k] = w;
  }
  N[q] = nn;
  tot[q] = Math.max(1, nn[0]);
 }
 const root = list.findIndex(b => b.par < 0);
 const N0 = Math.max(2, root >= 0 ? N[root][0] : 2);
 const ex = Math.log(Math.max(o.R0, o.tip * 1.01) / o.tip) / Math.log(N0);
 list.forEach((b, q) => {
  const n = b.pts.length - 1;
  b.rr = N[q].map((w, k) => {
   const base = Math.min(o.R0, o.tip * Math.max(1, w) ** ex);
   const y = b.pts[k] ? b.pts[k][1] : 0;
   return fin(base * (b.par >= 0 ? 1 + 0.08 * (1 - k / Math.max(n, 1)) : 1 + 0.22 * (1 - k / Math.max(n, 1)) + (o.flare ?? 0.35) * Math.exp(-y / Math.max(o.flareH, 0.01))));
  });
  /* smooth (0 = off): a limb's radius eases from its base to its tip ring instead of holding steady between side branches */
  const s = o.smooth ?? 0;
  if (s > 0 && b.par >= 0 && n > 1) {
   const r0 = b.rr[0],
    r1 = b.rr[n];
   b.rr = b.rr.map((r, k) => fin(r * (1 - s) + s * Math.min(r0, r1 + (r0 - r1) * (1 - k / n) ** 1.3)));
  }
 });
 return list;
}

/* ---------- tubes ---------- */
/*
 * tube(b, sides, rings) writes vertices into the builder G { P:[], NR:[], UV:[], I:[], C:[] (curve index), T:[] (t along 0..1) }.
 * Parallel-transport frame, v along the branch is metric (bark texels stay square), closed with a cone cap at the tip.
 */
const RING = []; /* cos, sin of a ring's corners per side count */
const hz = (a, b) => {
 const q = Math.sin(a * 127.1 + b * 311.7) * 43758.5453;
 return q - Math.floor(q);
};
export function tube(G, b, ci, sides, cap, lobe, tex) {
 const P = b.pts;
 const n = P.length - 1;
 if (n < 1) return;
 const S = arc(P);
 const L = S[n] || 1e-6;
 let N;
 const s = sides;
 const cs = RING[s] ??= Float64Array.from({ length: 2 * s + 2 }, (_, k) => (k & 1 ? Math.sin : Math.cos)((6.283185 * (k >> 1)) / s));
 let vv = 0;
 let last = G.P.length / 3;
 let prev = -1;
 /* tex = { tile, ry, hf, amp, zone, oval }: bark with a physical scale. The photo covers tile metres: nu = round(circumference / tile) repeats round (no seam), and the texel along the
    trunk is as long as the one round it (square). Where nu steps (the trunk tapers) the ring is doubled with no band between: the pattern changes at a hairline, in the relief. v is in
    tile units / ry (the material repeats v by ry). hf (u, v) -> 0..1 is the photo's height: a ring moves out by (h - .5) x amp, amp fading out over zone..1.6 zone metres up the trunk;
    oval: a slight 2-4 lobe cross-section drifting with the height */
 let vt = 0;
 const nuK = [];
 const teK = [];
 if (tex) {
  for (let k = 0; k <= n; k++) {
   const C = 6.283185 * Math.max(b.rr[k] || 0, 1e-4);
   nuK.push(Math.max(1, Math.round(C / tex.tile)));
  }
  /* where the repeats step (the trunk tapers) they change smoothly over about 2 x blend m: the texel size eases instead of jumping, the u wrap seam of those rings is a short vertical line in the bark's own cracks */
  const nf = nuK.map((_, k) => {
   let a = 0;
   let m = 0;
   for (let q = k; q >= 0 && S[k] - S[q] <= tex.blend; q--, m++) a += nuK[q];
   for (let q = k + 1; q <= n && S[q] - S[k] <= tex.blend; q++, m++) a += nuK[q];
   return a / m;
  });
  for (let k = 0; k <= n; k++) {
   nuK[k] = nf[k];
   teK.push((6.283185 * Math.max(b.rr[k] || 0, 1e-4)) / nf[k]);
  }
 }
 const u0 = tex ? hz(Math.max(...b.rr) * 811, 5.1) : 0; /* a random turn and v offset per trunk (hashed from its girth): no two trees wear the same stretch of bark */
 const voff = tex ? hz(Math.max(...b.rr) * 397, 1.7) * 8 : 0;
 const ob = tex?.oval ? hz(Math.max(...b.rr) * 811, 3.3) : 0;
 for (let k = 0; k <= n; k++) {
  const T = tangentAt(P, k);
  N = N ? nrm3(add3(N, T, -dot3(N, T))) : perp3(T);
  const Bn = cross3(N, T);
  const r = Math.max(b.rr[k] || 0, 1e-4);
  if (k && !tex) vv += (S[k] - S[k - 1]) / (6.283 * r);
  if (k && tex) vt += (S[k] - S[k - 1]) / ((teK[k] + teK[k - 1]) / 2);
  const step = false;
  const ph = [tex ? nuK[k] : 1];
  const ar = tex?.hf && tex.amp ? Math.min(tex.amp, 0.12 * r) * (1 - sstep(tex.zone, 1.6 * tex.zone, S[k])) : 0;
  const ov = tex?.oval ? tex.oval * (1 - 0.85 * sstep(0.8, 1, S[k] / L)) * sstep(0, 1.5, S[k]) : 0;
  for (let q = 0; q < ph.length; q++) {
   const nu = ph[q];
   const row = G.P.length / 3;
   for (let i = 0; i <= s; i++) {
    const c = cs[2 * i];
    const sn = cs[2 * i + 1];
    let rl = r;
    /* lobe: root buttresses, n ridges round the butt that fade over h metres up the trunk */
    if (lobe) rl = r * (1 + lobe.a * Math.exp(-(P[k][1] - P[0][1]) / lobe.h) * Math.max(0, Math.cos(lobe.n * ((6.283185 * i) / s + lobe.p) + 0.6 * Math.sin(3 * ((6.283185 * i) / s)))) ** 3);
    if (ov) {
     const a = (6.283185 * i) / s;
     const nl = 2 + ((ob * 3) | 0);
     rl *= 1 + ov * (0.6 + 0.5 * ob) * (Math.cos(nl * a + ob * 40 + S[k] * 0.05) + 0.6 * Math.cos((nl + 1) * a + ob * 90 - S[k] * 0.07));
    }
    if (ar) {
     /* a doubled ring takes the mean of both patterns' heights: no ledge at the hairline */
     let h = 0;
     for (const m of ph) h += tex.hf(u0 + (i / s) * m, vt + voff);
     if (i === 0 || i === s) h = (tex.hf(u0, vt + voff) + tex.hf(u0 + ph[0], vt + voff)) / 2; /* the u seam of a ring with fractional repeats: both sides take the mean height */
     else h /= ph.length;
     rl += (h - 0.5) * ar;
    }
    G.P.push(P[k][0] + (N[0] * c + Bn[0] * sn) * rl, P[k][1] + (N[1] * c + Bn[1] * sn) * rl, P[k][2] + (N[2] * c + Bn[2] * sn) * rl);
    G.NR.push(N[0] * c + Bn[0] * sn, N[1] * c + Bn[1] * sn, N[2] * c + Bn[2] * sn);
    if (tex) G.UV.push(u0 + (i / s) * nu, (vt + voff) / tex.ry);
    else G.UV.push(i / s, vv);
    G.C.push(ci);
    G.T.push(S[k] / L);
   }
   if (prev >= 0 && !(step && q === ph.length - 1)) {
    for (let i = 0; i < s; i++) {
     const g = prev + i;
     G.I.push(g, g + s + 1, g + 1, g + 1, g + s + 1, g + s + 2);
    }
   }
   prev = row;
   last = row;
  }
 }
 if (cap) {
  /* cap: its own ring (planar UVs) closed by a centre vertex, so the cut face never smears bark */
  const T = tangentAt(P, n);
  const g0 = G.P.length / 3;
  const e = P[n];
  const r = Math.max(b.rr[n] || 0, 1e-4);
  for (let i = 0; i <= s; i++) {
   G.P.push(G.P[3 * (last + i)], G.P[3 * (last + i) + 1], G.P[3 * (last + i) + 2]);
   G.NR.push(T[0], T[1], T[2]);
   G.UV.push(0.5 + 0.5 * Math.cos((6.283185 * i) / s), 0.5 + 0.5 * Math.sin((6.283185 * i) / s));
   G.C.push(ci);
   G.T.push(1);
  }
  const ctr = G.P.length / 3;
  G.P.push(e[0] + T[0] * r * 0.15, e[1] + T[1] * r * 0.15, e[2] + T[2] * r * 0.15);
  G.NR.push(T[0], T[1], T[2]);
  G.UV.push(0.5, 0.5);
  G.C.push(ci);
  G.T.push(1);
  for (let i = 0; i < s; i++) G.I.push(g0 + i, ctr, g0 + i + 1);
 }
}
export const newGeo = () => ({ P: [], NR: [], UV: [], I: [], C: [], T: [], A: [] });

/* ---------- cards ---------- */
/* conifer spray card: 6 vertices (base L C R, tip L C R), 4 triangles, V-folded and arched (growConifer card) */
export const CARD_I = [0, 1, 4, 0, 4, 3, 1, 2, 5, 1, 5, 4];
const CARD_V = [[-0.5, 0], [0, 0], [0.5, 0], [-0.5, 1], [0, 1], [0.5, 1]];
export function sprayCard(G, rng, ci, t, p, d, len, wid, roll, out) {
 const base = add3(p, d, -len * 0.06);
 let s = rot3(Math.abs(d[1]) < 0.95 ? nrm3(cross3(d, Y)) : perp3(d), d, roll);
 let nc = nrm3(cross3(s, d));
 if (dot3(nc, out) < 0) {
  s = s.map(v => -v);
  nc = nc.map(v => -v);
 }
 const g = G.P.length / 3;
 const vm = Math.floor(rng() * 4) / 4;
 const sd = rng() < 0.5 ? 1 : -1;
 /* normal: card normal blended with the crown-outward direction (soft volume shading), the same for all 6 vertices */
 const nn = nrm3(add3([nc[0] * 0.45, nc[1] * 0.45, nc[2] * 0.45], out, 0.55));
 for (const [x, y] of CARD_V) {
  /* base + s x wid + d y len + nc (fold) + Y (arch), written out in add3's order */
  const fs = x * wid, fd = y * len, fn = x ? 0 : y * wid * 0.12, fy = -y * len * 0.08;
  G.P.push(base[0] + s[0] * fs + d[0] * fd + nc[0] * fn + Y[0] * fy, base[1] + s[1] * fs + d[1] * fd + nc[1] * fn + Y[1] * fy, base[2] + s[2] * fs + d[2] * fd + nc[2] * fn + Y[2] * fy);
  G.NR.push(nn[0], nn[1], nn[2]);
  G.UV.push((sd * x + 0.5) / 4 + vm, y);
  G.C.push(ci);
  G.T.push(t);
 }
 for (const i of CARD_I) G.I.push(g + i);
}

/* ---------- editing a list ---------- */
/* children ride their parent: translate each child rigidly so its first point sits on the parent at t (parents come before children) */
export function reanchor(list) {
 for (const b of list) b.S = null;
 list.forEach((b, i) => {
  if (b.par < 0 || b.par >= i || b.pts.length < 1 || list[b.par].pts.length < 1) return;
  const q = atT(list[b.par], b.t).p;
  const dx = q[0] - b.pts[0][0];
  const dy = q[1] - b.pts[0][1];
  const dz = q[2] - b.pts[0][2];
  if (!dx && !dy && !dz) return;
  for (const p of b.pts) {
   p[0] += dx;
   p[1] += dy;
   p[2] += dz;
  }
  b.S = null;
 });
 return list;
}

/* new points for a branch (same arc positions); radius and per-point attributes follow by arc fraction */
export function remap(b, pts) {
 const S0 = arc(b.pts);
 const L0 = S0[S0.length - 1] || 1;
 const S1 = arc(pts);
 const L1 = S1[S1.length - 1] || 1;
 const samp = arr => {
  if (!arr || arr.length !== b.pts.length || b.pts.length < 2) return arr ? pts.map((_, i) => arr[Math.min(i, arr.length - 1)] ?? 0) : arr;
  return pts.map((_, i) => {
   const s = (S1[i] / L1) * L0;
   let k = 0;
   while (k < b.pts.length - 2 && S0[k + 1] < s) k++;
   const f = Math.min(1, Math.max(0, (s - S0[k]) / (S0[k + 1] - S0[k] || 1)));
   return arr[k] + (arr[k + 1] - arr[k]) * f;
  });
 };
 const rr = samp(b.rr);
 const pa = {};
 for (const [k, v] of Object.entries(b.pa || {})) pa[k] = samp(v);
 b.pts = pts;
 b.rr = rr;
 b.pa = pa;
 b.S = null;
}

/* height of a tree: the tallest point of any curve */
export const treeHeight = list => list.reduce((m, b) => b.pts.reduce((a, p) => Math.max(a, p[1]), m), 0);

/* ---------- geometry builder -> T.Geometry ---------- */
export function geoOut(G, part) {
 const n = G.P.length / 3;
 return { position: new Float32Array(G.P), normal: new Float32Array(G.NR), uv: new Float32Array(G.UV), index: new Uint32Array(G.I), attrs: { curve: new Float32Array(G.C), t: new Float32Array(G.T), part: new Float32Array(n).fill(part) } };
}
export const tris = g => (g && g.index ? g.index.length / 3 : 0);

/* per-tree variety of growConifer (crown breadth, needle fullness, now and then a thin crown), seeded by the graph seed so a seed keeps its tree. Means 1; k = 0 (off) .. 1 */
export function treeVar(seed, k) {
 const r = mul((seed | 0) * 7717 + 3);
 const wide = (0.75 + r() * 0.45) / 0.975 * (r() < 0.1 ? 0.7 : 1) / 0.97;
 const full = (0.75 + r() * 0.55) / 1.025;
 return { wide: 1 + (wide - 1) * k, full: 1 + (full - 1) * k };
}
