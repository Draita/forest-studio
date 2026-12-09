import { sstep, dist3, lerp3, nrm3, add3, cross3, perp3, rot3, D2R } from '../lib/util.js';

// Sketch trees: the user draws the skeleton, growBroad (trees.js) grows the twig haze, bark and snow on it.
// sk = { v, sp, H, gn, fu, S: [{ pa, t, P }], E }
//  S[0] is the trunk (pa -1); a limb has pa = parent stroke index (always lower) and t = arc fraction where it leaves the parent, P = tree-local points [x, y, z] (P[0] sits on the parent)
//  E = crown envelope lasso { u: [ux, uz] (horizontal axis of the drawing plane), c: depth of the plane, w: half thickness, P: [[a, y]...] }
// Strokes are smoothed with Catmull-Rom and resampled; wobble gives the gnarl. Radii come from growBroad's pipe model (da Vinci), so limbs taper by what they carry.
export const SKSP = ['Oak', 'Ash', 'Beech', 'Hornbeam', 'Alder', 'Birch', 'Aspen'];
export const skKey = sk => {
 let h = 5381;
 for (const c of JSON.stringify(sk)) h = (h * 33) ^ c.charCodeAt(0);
 return (h >>> 0).toString(36);
};
const arc = P => {
 const S = [0];
 for (let i = 1; i < P.length; i++) S.push(S[i - 1] + dist3(P[i], P[i - 1]));
 return S;
};
const at = (P, S, s) => {
 let i = 0;
 while (i < P.length - 2 && S[i + 1] < s) i++;
 return lerp3(P[i], P[i + 1], Math.min(1, Math.max(0, (s - S[i]) / (S[i + 1] - S[i] || 1))));
};
// Catmull-Rom through the drawn points, then even spacing
export const smooth = (P, step) => {
 if (P.length < 2) return P.slice();
 const D = [];
 for (let i = 0; i < P.length - 1; i++) {
  const a = P[Math.max(0, i - 1)], b = P[i], c = P[i + 1], d = P[Math.min(P.length - 1, i + 2)];
  for (let q = 0; q < 8; q++) {
   const t = q / 8, t2 = t * t, t3 = t2 * t;
   D.push([0, 1, 2].map(k => 0.5 * (2 * b[k] + (c[k] - a[k]) * t + (2 * a[k] - 5 * b[k] + 4 * c[k] - d[k]) * t2 + (3 * b[k] - a[k] - 3 * c[k] + d[k]) * t3)));
  }
 }
 D.push(P.at(-1));
 const S = arc(D), n = Math.max(3, Math.round(S.at(-1) / step));
 return [...Array(n + 1)].map((_, i) => at(D, S, (S.at(-1) * i) / n));
};
export const skEnv = sk => {
 const E = sk.E;
 if (!E) return (x, y, z) => y > 0.25;
 const [ux, uz] = E.u, P = E.P;
 return (x, y, z) => {
  if (y < 0.25 || Math.abs(-x * uz + z * ux - E.c) > E.w) return false;
  const a = x * ux + z * uz;
  let ins = false;
  for (let i = 0, j = P.length - 1; i < P.length; j = i++) if (P[i][1] > y !== P[j][1] > y && a < ((P[j][0] - P[i][0]) * (y - P[i][1])) / (P[j][1] - P[i][1]) + P[i][0]) ins = !ins;
  return ins;
 };
};
// Habit of what is grown on the drawn strokes: sb sub-limb density, tw twig density, fl flattening of the twigs into pads (0..1), up phototropism, dr droop, ang the sub-limb angle range (deg), gn wobble of fine growth
const SKG = { Oak: { sb: 1, tw: 1, fl: 0, up: 0.1, dr: 0, ang: [30, 62], gn: 1 }, Beech: { sb: 0.8, tw: 1.2, fl: 0.1, up: 0.12, dr: 0, ang: [26, 55], gn: 1 }, Hornbeam: { sb: 0.9, tw: 1.3, fl: 0.2, up: 0.1, dr: 0, ang: [28, 55], gn: 1 }, Alder: { sb: 0.6, tw: 1, fl: 0.1, up: 0.05, dr: 0.05, ang: [50, 85], gn: 0.8 } };
const GD = { sb: 0.8, tw: 1, fl: 0.1, up: 0.1, dr: 0, ang: [28, 58], gn: 1 };
// the strokes as branches for growBroad: parents before children, children hang on the parent's ring nearest their start
export const skBuild = (sk, SEG, r) => {
 const BR = [];
 const g = Math.max(0, sk.gn ?? 1);
 sk.S.forEach((st, si) => {
  const lv = si ? 1 : 0, par = si ? BR[st.pa] : null;
  let k = 0;
  let P = st.P.slice();
  if (par) {
   k = Math.min(par.pts.length - 1, Math.round(Math.min(1, st.t) * (par.pts.length - 1)));
   P[0] = par.pts[k];
  }
  P = smooth(P, SEG[lv]);
  const S = arc(P), L = S.at(-1), ch = nrm3(add3(P.at(-1), P[0], -1)), n1 = perp3(ch), n2 = cross3(ch, n1), w = [1, 2].map(q => [6.283 / (L * (0.35 + 0.7 * r()) * q), r() * 6.283]), A = g * 0.035 * L;
  const pts = P.map((p, i) => {
   const s = S[i], e = sstep(0, Math.max(0.3, L * 0.12), s) * A, a = Math.sin(s * w[0][0] + w[0][1]), b = Math.sin(s * w[1][0] + w[1][1]);
   return add3(add3(p, n1, a * e), n2, b * e);
  });
  if (par) pts[0] = P[0];
  const b = { pts, lv, len: L, kids: [], brk: false, dead: false };
  BR.push(b);
  if (par) par.kids.push({ k, b });
 });
 skGrow(sk, BR, SEG, r, g);
 return BR;
};
// after the drawn skeleton: generated sub-limbs (level 1, momentum walks like growBroad's grow), then fine twigs (levels 2 and 3) so the crown has the limb, branch and twig hierarchy of a real tree
// (drawn strokes alone are only a handful of tubes); the twigs get the card sprays (sc) that growBroad puts on its space-colonized shoots
function skGrow(sk, BR, SEG, r, gn) {
 const H = sk.H, ht = (H / 14) ** 0.4, hb = { ...GD, ...SKG[sk.sp], ...sk.G }, dn = Math.max(0.3, sk.fu ?? 1), env = skEnv(sk), U = BR.length;
 const gs = () => {
  let s = 0;
  for (let q = 6; q--;) s += r();
  return s - 3;
 };
 const j = (a, b) => a + r() * (b - a);
 const ok = (p, lv) => p[1] > 0.2 && (lv < 2 || !sk.E || env(...p));
 // a walk of len metres from ring k of par; w = wobble, fl = how flat it is pressed
 const walk = (par, k, d, len, lv, w, fl, sc) => {
  const n = Math.max(2, Math.round(len / SEG[lv])), sl = len / n, pts = [par.pts[k]];
  let bd = [0, 0, 0];
  for (let i = 0; i < n; i++) {
   const tm = 1 - ((1 - 0.5) * (i + 1)) / n;
   if (lv >= 2) {
    bd = add3(bd.map(x => x * 0.6), [j(-1, 1), j(-1, 1), j(-1, 1)], 0.55);
    d = nrm3(add3(add3(d, bd, w * 0.5), [0, 1, 0], hb.up * 0.5 - hb.dr));
   } else {
    d = nrm3(add3(add3(d.map(x => x * tm), nrm3(add3(d, [gs(), gs(), gs()], w * 1.25)), 1 - tm), [0, 1, 0], hb.up * (1 - i / n) * 0.35 - hb.dr * (i / n)));
   }
   if (fl) d = nrm3([d[0], d[1] * (1 - fl), d[2]]);
   const p = add3(pts[i], d, sl);
   if (p[1] < 0.2) {
    d[1] = Math.abs(d[1]);
    p[1] = 0.2;
   }
   pts.push(p);
  }
  if (lv >= 2 && !ok(pts.at(-1), lv)) return null;
  const b = { pts, lv, len, kids: [], brk: false, dead: false };
  if (sc) b.sc = 1;
  BR.push(b);
  par.kids.push({ k, b });
  return b;
 };
 const tan = (P, k) => nrm3(add3(P[Math.min(k + 1, P.length - 1)], P[Math.max(k - 1, 0)], -1));
 // direction of a side shoot: the parent's tangent turned by a (rad) about the parent, azimuth az
 const side = (T, a, az) => nrm3(add3(T.map(x => x * Math.cos(a)), rot3(perp3(T), T, az), Math.sin(a)));
 const sub = (par, t0, depth) => {
  const cnt = Math.round(hb.sb * dn * ((par.len * (1 - t0)) / (par.lv ? 1.7 : 1.5)) * (depth ? 0.7 : 1));
  let phi = r() * 6.283;
  for (let q = 0; q < cnt; q++) {
   const t = t0 + (1 - t0) * ((q + j(0.15, 0.85)) / cnt) ** 0.85, k = Math.min(par.pts.length - 2, Math.round(t * (par.pts.length - 1))), T = tan(par.pts, k);
   phi += 2.4 * j(0.8, 1.2);
   const len = Math.min(H * 0.38, par.len * (1 - t) * j(0.34, 0.62) * (depth ? 0.75 : 1) + 0.3), p0 = par.pts[k];
   if (len < (depth ? 0.7 : 1) || p0[1] < 1) continue;
   const d = side(T, j(...hb.ang) * D2R, phi), b = walk(par, k, d, len, 1, 0.2 * hb.gn * gn, hb.fl * 0.5, 0);
   if (b && depth < 1) sub(b, 0.15, depth + 1);
  }
 };
 for (let i = 0; i < U; i++) sub(BR[i], i ? 0.1 : 0.5, 0);
 // twigs: a budget keeps a big crown from exploding
 // bulk: pipe-model weight (like extra tips) hung on the drawn limbs and sub-limbs, so what carries the crown is thick, as old trees' limbs are
 for (let i = 0; i < BR.length; i++) {
  const b = BR[i];
  if (i && b.lv === 1) b.kids.push({ k: Math.floor(b.pts.length / 2), b: { N: [(i < U ? 10 : 3) * b.len * (sk.bk ?? 1)] } });
 }
 const L1 = BR.filter(b => b.lv === 1), tot = L1.reduce((a, b) => a + b.len, 0), rho = Math.min(2.2 * hb.tw * dn ** 0.6, 2600 / Math.max(1, tot * 1.6));
 // fine twigs get a budget too (about 2400): each carries card sprays and snow, and a dense habit (cypress, tw 3) grew 5000+ and froze the page for a minute
 const f3 = Math.min(1, 2400 / Math.max(1, tot * rho * 0.3 * ht * 4 * hb.tw));
 for (const par of L1) {
  const cnt = Math.round(par.len * rho);
  let phi = r() * 6.283;
  for (let q = 0; q < cnt; q++) {
   const t = 0.12 + 0.88 * ((q + j(0.15, 0.85)) / cnt) ** 0.8, k = Math.min(par.pts.length - 2, Math.round(t * (par.pts.length - 1))), T = tan(par.pts, k);
   phi += 2.4 * j(0.8, 1.2);
   const len = j(0.5, 1.5) * (1 - 0.4 * t) * ht, d = side(T, j(32, 62) * D2R, phi), b = walk(par, k, d, len, 2, 0.5 * hb.gn, hb.fl, 0);
   if (!b) continue;
   for (let m = Math.round(len * 4 * hb.tw * f3); m-- > 0; ) {
    const u = j(0.25, 1), kk = Math.min(b.pts.length - 2, Math.round(u * (b.pts.length - 1)));
    walk(b, kk, side(tan(b.pts, kk), j(30, 65) * D2R, r() * 6.283), j(0.22, 0.55) * ht, 3, 0.6 * hb.gn, hb.fl, 1);
   }
  }
 }
}

// ---------- presets ----------
// built from a few control points; limbs hang at arc fraction t of their parent and are given as offsets from there
const arcPt = (P, t) => {
 const S = arc(P);
 return at(P, S, S.at(-1) * t);
};
const mk = (sp, H, gn, fu, hd, trunk, limbs, E, G, bk) => {
 const S = [{ pa: -1, t: 0, P: trunk }];
 for (const [pa, t, off] of limbs) {
  const a = arcPt(S[pa].P, t);
  S.push({ pa, t, P: [a, ...off.map(o => add3(a, o))] });
 }
 return { v: 1, sp, H, gn, fu, hd, G, bk, S: S.map(s => ({ ...s, P: s.P.map(p => p.map(x => Math.round(x * 100) / 100)) })), E: E ?? null };
};
export const SKPRE = {
 'Gnarled oak': () =>
  mk('Oak', 14, 1.2, 1, 7.5, [[0, 0, 0], [0.5, 2, 0.2], [1.4, 4.2, 0.1], [1.2, 6, 0]], [
   [0, 1, [[-2.5, 2.2, 0.4], [-5.5, 3.6, 0.2], [-8, 6.5, 0.8], [-9.5, 9, 0.2]]],
   [0, 1, [[2.2, 2.6, -0.3], [4.6, 3.2, 0], [6.4, 5.8, 0.6], [6.8, 9, 0.4]]],
   [0, 0.97, [[-0.2, 2.8, -0.5], [0.3, 5.4, -0.3], [-0.8, 8, 0.2]]],
   [1, 0.5, [[-1.3, 2.4, 1.4], [-2.8, 4, 2], [-4.4, 5.6, 2.4]]],
   [2, 0.55, [[2.4, 1.4, -1.5], [4.4, 2, -2.6], [6.8, 1.6, -3.4]]],
   [1, 0.8, [[-0.8, 3, -1.4], [-1.6, 5.4, -2.2]]],
   [2, 0.85, [[2.4, 3.2, 1.8], [3.4, 5, 3.4]]]
  ]),
 // after the wind-sheared Monterey cypress: a trunk leaning hard to one side, a flat dense canopy swept the same way, foliage in layered pads (flattened twigs, many of them)
 'Windswept cypress': () =>
  mk('Hornbeam', 11, 0.8, 2.2, 6.5, [[0, 0, 0], [0.9, 1.8, 0.1], [2.4, 3.2, 0], [4.6, 4.2, 0.2], [6.6, 4.8, 0]], [
   [0, 0.9, [[2.6, 1.1, 0.5], [5.2, 1.5, 1.2], [8.2, 1.4, 1.4], [11, 0.9, 1.2]]],
   [0, 0.85, [[2, 2.3, -0.6], [4.6, 3, -1.6], [7.4, 3.2, -2.2], [10, 2.4, -2]]],
   [0, 1, [[2.4, 0.9, 0.2], [5, 0.9, 0.2], [8.2, 0.5, -0.4], [11.6, -0.3, -0.2]]],
   [0, 0.7, [[1.4, 1.4, 1.2], [3.6, 1.8, 2.6], [6.4, 1.2, 3.4]]],
   [0, 0.7, [[1.2, 1.2, -1.4], [3.2, 1.4, -2.8], [6, 0.8, -3.8]]],
   [2, 0.6, [[2, 0.5, 1.6], [4.6, 0.6, 2.8]]]
  ], { u: [1, 0], c: 0, w: 5, P: [[-1.2, 2.4], [2, 4.6], [6, 6], [10.4, 6.2], [14, 4.8], [14.4, 2.6], [10.5, 1.9], [6.4, 2.2], [2.6, 1.6], [-0.4, 1.8]] }, { sb: 0.7, tw: 3, fl: 0.82, up: 0, dr: 0.05, ang: [38, 75], gn: 0.8 }, 1.3),
 // after the fog laurel of Madeira: a massive contorted trunk, thick limbs twisting in hooks, moss-dark, the crown a hazy mass
 'Twisted laurel': () =>
  mk('Beech', 10, 1.9, 1.3, 5.2, [[0, 0, 0], [-0.4, 1.4, 0.3], [0.7, 2.8, 0], [0.1, 4.2, -0.3], [0.9, 5.2, 0]], [
   [0, 1, [[-2.4, 1.6, 0.4], [-3.6, 4, 0.6], [-2.4, 6.2, 0.2], [-4.2, 8.4, 0]]],
   [0, 1, [[2.2, 1.2, -0.2], [3.4, 3, 0], [5.2, 3.2, -0.6], [6.4, 4.8, 0.6]]],
   [0, 0.96, [[-1, 1.8, -0.8], [0.4, 4, -1.2], [0, 6.4, -0.8]]],
   [2, 0.6, [[2, 0.6, 0.6], [4.2, -0.2, 1.2], [5.6, 1.2, 1.4]]],
   [1, 0.7, [[1.4, 1, 0.8], [2.6, 2.4, 1.4]]]
  ], null, { sb: 0.9, tw: 1.3, fl: 0.15, up: 0.12, dr: 0, ang: [40, 85], gn: 1.6 }, 1.5),
 // needs a needle-card path in trees.js to read as a pine: here only the habit (straight lean, short drooping whorl limbs, dense twigs) is right
 'Leaning pine': () =>
  mk('Alder', 16, 0.5, 1.6, 24, [[0, 0, 0], [0.5, 4, 0], [1.4, 8, 0.2], [2.6, 12, 0], [3.6, 15.4, 0]], [
   [0, 0.45, [[2.6, 0.8, 0.4], [4.8, 0.2, 0.4]]],
   [0, 0.6, [[-2, 1, -0.4], [-4, 0.4, -0.6]]],
   [0, 0.75, [[2, 0.6, -0.6], [3.8, 0, -0.6]]],
   [0, 0.88, [[-1.4, 0.8, 0.3], [-2.6, 0.5, 0.3]]]
  ], null, { sb: 1.1, tw: 2.2, fl: 0.45, up: 0, dr: 0.12, ang: [60, 88], gn: 0.6 })
};
