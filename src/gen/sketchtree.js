import { sstep, dist3, lerp3, nrm3, add3, cross3, perp3 } from '../lib/util.js';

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
 return BR;
};

// ---------- presets ----------
// built from a few control points; limbs hang at arc fraction t of their parent and are given as offsets from there
const arcPt = (P, t) => {
 const S = arc(P);
 return at(P, S, S.at(-1) * t);
};
const mk = (sp, H, gn, fu, hd, trunk, limbs, E) => {
 const S = [{ pa: -1, t: 0, P: trunk }];
 for (const [pa, t, off] of limbs) {
  const a = arcPt(S[pa].P, t);
  S.push({ pa, t, P: [a, ...off.map(o => add3(a, o))] });
 }
 return { v: 1, sp, H, gn, fu, hd, S: S.map(s => ({ ...s, P: s.P.map(p => p.map(x => Math.round(x * 100) / 100)) })), E: E ?? null };
};
export const SKPRE = {
 'Gnarled oak': () => mk('Oak', 14, 1.2, 1, 9, [[0, 0, 0], [0.5, 2, 0.2], [1.4, 4.2, 0.1], [1.2, 6, 0]], [
  [0, 1, [[-2.5, 2.2, 0.4], [-5.5, 3.6, 0.2], [-8, 6.5, 0.8], [-9.5, 9, 0.2]]],
  [0, 1, [[2.2, 2.6, -0.3], [4.6, 3.2, 0], [6.4, 5.8, 0.6], [6.8, 9, 0.4]]],
  [0, 0.97, [[-0.2, 2.8, -0.5], [0.3, 5.4, -0.3], [-0.8, 8, 0.2]]],
  [1, 0.5, [[-1.3, 2.4, 1.4], [-2.8, 4, 2], [-4.4, 5.6, 2.4]]],
  [2, 0.55, [[2.4, 1.4, -1.5], [4.4, 2, -2.6], [6.8, 1.6, -3.4]]],
  [1, 0.8, [[-0.8, 3, -1.4], [-1.6, 5.4, -2.2]]],
  [2, 0.85, [[2.4, 3.2, 1.8], [3.4, 5, 3.4]]],
 ]),
 'Windswept cypress': () => mk('Hornbeam', 11, 0.9, 1.5, 11, [[0, 0, 0], [1.4, 1.2, 0.1], [3.2, 2.4, 0], [5.6, 3.8, 0.2], [7.4, 4.6, 0]], [
  [0, 0.9, [[2.6, 1.1, 0.5], [5.2, 1.4, 1.2], [7.8, 1.2, 1.4]]],
  [0, 0.85, [[2, 2.3, -0.6], [4.4, 3.4, -1.6], [7, 4, -2.2]]],
  [0, 1, [[2.4, 0.6, 0.2], [4.6, 0.3, 0.2], [7.4, 0.4, -0.4]]],
  [2, 0.6, [[2, 0.5, 1.6], [4.6, 0.6, 2.8]]],
 ], { u: [1, 0], c: 0, w: 4, P: [[-1.4, 2.2], [1.5, 4.4], [5, 5.2], [9.6, 5.8], [11.6, 4.8], [11.4, 3], [8.2, 3.2], [5.4, 2.4], [2.6, 1.2], [-0.5, 1.6]] }),
 'Twisted laurel': () => mk('Beech', 10, 1.8, 0.8, 7, [[0, 0, 0], [-0.3, 1.5, 0.2], [0.5, 3.2, 0], [0.2, 4.6, -0.2]], [
  [0, 1, [[-2.4, 2.4, 0.4], [-4, 5, 0.6], [-3.2, 7.6, 0.2], [-4.6, 9.4, 0]]],
  [0, 1, [[2.6, 1.6, -0.2], [3.4, 4, 0], [4, 6, -0.6], [5.6, 6.6, 0.6]]],
  [0, 0.96, [[-1, 1.8, -0.8], [0.4, 4, -1.2], [0, 6.4, -0.8]]],
  [2, 0.6, [[2, 0.6, 0.6], [4.2, -0.2, 1.2], [5.6, 1.2, 1.4]]],
  [1, 0.7, [[1.4, 1, 0.8], [2.6, 2.4, 1.4]]],
 ]),
 'Leaning pine': () => mk('Alder', 16, 0.5, 1, 24, [[0, 0, 0], [0.5, 4, 0], [1.4, 8, 0.2], [2.6, 12, 0], [3.6, 15.4, 0]], [
  [0, 0.45, [[2.6, 0.8, 0.4], [4.8, 0.2, 0.4]]],
  [0, 0.6, [[-2, 1, -0.4], [-4, 0.4, -0.6]]],
  [0, 0.75, [[2, 0.6, -0.6], [3.8, 0, -0.6]]],
  [0, 0.88, [[-1.4, 0.8, 0.3], [-2.6, 0.5, 0.3]]],
 ]),
};
