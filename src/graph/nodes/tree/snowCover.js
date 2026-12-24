/*
 * tree/snowCover - the snow a tree carries as geometry: lumpy tufts caught on the limbs (denser on flat, upper-side stretches, some limbs bare, some heavily loaded), a bank on the windward side of the trunk foot and the
 * ring of displaced snow round it. Port of the tuft / foot parts of gen/trees.js treeGeo (snow > .05); amount = the layer's snow. Planar UV (x, z) like the legacy snow. Per-vertex attrs: curve, t, part = 3.
 */
import { defineNode, num, int } from '../../core/define.js';
import { T } from '../../core/types.js';
import { toList, newGeo, geoOut, atT, arc } from '../../lib/curves.js';
import { vn } from '../../lib/noise.js';
import { add3, nrm3, cross3, sstep } from '../../../lib/util.js';

/* the prevailing wind of gen/trees.js (WIND): the trunk bank is thicker to windward */
const WIND = 0.52;
const TS = 1 / 900;
const n3 = (x, y, z) => vn(x + y * 0.77, z - y * 0.43 + 3.1, 7);

/* unit icosphere, one subdivision (42 vertices, 80 faces) */
const ICO = (() => {
 const t = (1 + Math.sqrt(5)) / 2;
 const P = [[-1, t, 0], [1, t, 0], [-1, -t, 0], [1, -t, 0], [0, -1, t], [0, 1, t], [0, -1, -t], [0, 1, -t], [t, 0, -1], [t, 0, 1], [-t, 0, -1], [-t, 0, 1]].map(nrm3);
 const F = [[0, 11, 5], [0, 5, 1], [0, 1, 7], [0, 7, 10], [0, 10, 11], [1, 5, 9], [5, 11, 4], [11, 10, 2], [10, 7, 6], [7, 1, 8], [3, 9, 4], [3, 4, 2], [3, 2, 6], [3, 6, 8], [3, 8, 9], [4, 9, 5], [2, 4, 11], [6, 2, 10], [8, 6, 7], [9, 8, 1]];
 const cache = new Map();
 const mid = (a, b) => {
  const k = a < b ? a + '_' + b : b + '_' + a;
  if (!cache.has(k)) cache.set(k, P.push(nrm3(add3(P[a], P[b], 1).map(v => v / 2))) - 1);
  return cache.get(k);
 };
 const I = [];
 const P0 = P.slice(), I0 = F.flat();
 for (const [a, b, c] of F) {
  const ab = mid(a, b);
  const bc = mid(b, c);
  const ca = mid(c, a);
  I.push(a, ab, ca, b, bc, ab, c, ca, bc, ab, bc, ca);
 }
 return { P, I, P0, I0 };
})();

/* octahedron (6 vertices, 8 faces) for the smallest crumbs: legacy twig crumbs are a handful of vertices each */
const OCT = { P: [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]], I: [0, 2, 4, 4, 2, 1, 1, 2, 5, 5, 2, 0, 4, 3, 0, 1, 3, 4, 5, 3, 1, 0, 3, 5] };

/* a squashed, noisy icosphere with a flat underside (gen/snow.js tuft): centre p, long axis d, radii a (along), b (across), c (up) */
function tuft(G, ci, tt, p, d, a, b, c, ph, lo) {
 const t = nrm3(d);
 const s0 = cross3(t, [0, 1, 0]);
 const sl = Math.hypot(...s0);
 const sd = sl < 1e-3 ? [0, 0, 1] : s0.map(x => x / sl);
 const up = cross3(sd, t);
 const g0 = G.P.length / 3;
 /* near tufts: uneven lumps, a ragged underside and a thickness that thins toward the limb tip (tt = 0 at the trunk, 1 at the tip) */
 const near = lo !== 2, tk = near ? 1 - 0.6 * tt ** 1.3 : 1;
 for (const [x, y, z] of lo === 2 ? OCT.P : lo ? ICO.P0 : ICO.P) {
  const f = 1 + (near ? 0.6 : 0.45) * n3(x * 2 + ph, y * 2, z * 2) + (near ? 0.38 : 0.25) * n3(x * 4.5 + ph, y * 4.5 + 3, z * 4.5) + (near ? 0.2 * n3(x * 9 + ph, y * 9 + 1, z * 9 + 4) : 0);
  const rag = near && y < 0 ? 0.5 + 0.9 * (n3(x * 5 + ph, y * 5 + 8, z * 5) * 0.5 + 0.5) : 1; /* the lower rim: some vertices pull in, some hang or spread */
  const yy = (y < 0 ? y * (near ? 0.18 + 0.5 * (rag - 0.5) : 0.3) : y) * c * tk * f * (1 + 0.25 * n3(x * 7 + ph, y * 7, z * 7 + 5));
  const sk = y < 0 ? (near ? 0.95 + 0.35 * rag : 1.25) : 1;
  const xx = x * a * f * sk;
  const zz = z * b * f * sk * (near ? 1 - 0.3 * tt : 1);
  const X = p[0] + t[0] * xx + sd[0] * zz + up[0] * yy;
  const Z = p[2] + t[2] * xx + sd[2] * zz + up[2] * yy;
  G.P.push(X, p[1] + t[1] * xx + sd[1] * zz + up[1] * yy, Z);
  G.C.push(ci);
  G.T.push(tt);
 }
 for (const k of lo === 2 ? OCT.I : lo ? ICO.I0 : ICO.I) G.I.push(g0 + k);
}

/* area weighted vertex normals */
function normals(G) {
 const P = G.P;
 const N = new Array(P.length).fill(0);
 for (let i = 0; i < G.I.length; i += 3) {
  const [a, b, c] = [G.I[i], G.I[i + 1], G.I[i + 2]];
  const u = [P[3 * b] - P[3 * a], P[3 * b + 1] - P[3 * a + 1], P[3 * b + 2] - P[3 * a + 2]];
  const v = [P[3 * c] - P[3 * a], P[3 * c + 1] - P[3 * a + 1], P[3 * c + 2] - P[3 * a + 2]];
  const w = cross3(u, v);
  for (const q of [a, b, c]) for (let d = 0; d < 3; d++) N[3 * q + d] += w[d];
 }
 for (let q = 0; q < P.length / 3; q++) G.NR.push(...nrm3([N[3 * q], N[3 * q + 1], N[3 * q + 2]]));
}

export default defineNode({
 id: 'tree.snowCover',
 title: 'Snow Cover',
 domain: 'tree',
 version: 1,
 cost: 'fast',
 inputs: {
  curves: T.Curves,
  amount: num(0.5, { min: 0, max: 1 }),
  level: int(1, { min: 1, max: 4 }),
  size: num(1, { min: 0.2, max: 3 }),
  foot: num(1, { min: 0, max: 1 }),
  footHeight: num(1, { min: 0.5, max: 4, step: 0.1 }) /* height scale of the foot bank and rim (lone open-grown trees: drifts pile well up the trunk) */,
  rate: num(1, { min: 0, max: 2 }),
  step: num(0.1, { min: 0.01, max: 0.5, unit: 'm' }),
  /* broadleaf twig snow: small low-poly crumbs strung along the level + 2 shoots (gen/trees.js snow on the fine twigs); 0 = none */
  twigRate: num(0, { min: 0, max: 2 })
 },
 outputs: { geometry: T.Geometry },
 run(i, ctx) {
  const r = ctx.rng;
  const G = newGeo();
  const snow = i.amount;
  if (snow <= 0.05) return { geometry: geoOut(G, 3) };
  const list = toList(i.curves);
  let H = 0;
  for (const b of list) for (const p of b.pts) H = Math.max(H, p[1]);
  H = H || 1;
  const sc = Math.min(1, snow * 1.3);
  const budget = ctx.budget.take(6000);
  let made = 0;
  const FC = [];
  for (let c = 0; c < list.length && made < budget; c++) {
   const b = list[c];
   const fine = (b.at.level || 0) === i.level + 2 && i.twigRate > 0;
   if ((b.at.level || 0) < i.level || ((b.at.level || 0) > i.level + 1 && !fine) || b.at.dead || b.pts.length < 2) continue;
   const S = arc(b.pts);
   const L = S[S.length - 1];
   if (L < (fine ? 0.08 : 0.3)) continue;
   if (fine) {
    /* crumb spots on the upper side of the near-level stretches of a twig; drawn after the limbs, capped per tree */
    for (let s = 0.03; s < L; s += i.step * 0.5) {
     const a = atT(b, s / L);
     const dl = Math.hypot(...a.d) || 1;
     if (r() < sstep(0.85, 0.35, Math.abs(a.d[1] / dl))) FC.push([c, s / L, a]);
    }
    continue;
   }
   /* uneven load: some limbs stay bare, some carry a heavy shelf */
   const hb = ((Math.imul(c + 1, 2654435761) >>> 0) / 4294967296 + n3(b.pts[0][0] * 9.1, b.pts[0][1] * 3.7, b.pts[0][2] * 5.3) * 0.15 + 0.075) % 1;
   const bf = (hb < 0.2 ? 0.12 : 0.35 + 1.35 * hb) * (0.7 + 0.6 * (n3(b.pts[0][0] * 3 + 4, b.pts[0][1], b.pts[0][2] * 3) * 0.5 + 0.5));
   for (let s = 0.08; s < L && made < budget; s += i.step) {
    const t = s / L;
    const a = atT(b, t);
    const [x, y, z] = a.p;
    const dl = Math.hypot(...a.d) || 1;
    const ex = sstep(0.8, 0.4, Math.abs(a.d[1] / dl)) * (0.5 + 0.5 * sstep(0.05, 0.5, t)) * (1 - 0.5 * sstep(0.8, 0.97, y / H));
    const g = sstep(-0.3, 0.3, n3(x * 3 + 7, y * 3, z * 3 - 2));
    /* gaps along the limb where the twigs and needles poke through: a patchy cover, not a continuous ribbon */
    if (n3(s * 6.5 + c * 3.1, y * 1.7, z * 2.3 + 11) > 0.42 || ex < 0.15 || r() > ex * sc * bf * (0.35 + 0.9 * g) * i.rate) continue;
    const k = Math.min(b.rr.length - 1, Math.round(t * (b.rr.length - 1)));
    const w = (0.12 + 0.3 * (1 - t)) * i.size;
    const big = r() < 0.03 * sc * ex;
    const s0 = big ? Math.min(0.11, w * (0.4 + 0.4 * r())) : Math.min(0.06, w * (0.1 + 0.3 * r() ** 1.9) + 0.012); /* many small, few big */
    const ph = r() * 50;
    tuft(G, c, t, [x, y + (b.rr[k] || 0) + s0 * 0.12, z], a.d, s0 * (big ? 2 : 1.1) * (1 + 0.6 * g) * (0.55 + 0.55 * (n3(ph, 1.3, 0) + 1)), s0 * (big ? 1 : 0.8) * (0.65 + 0.45 * (n3(ph, 7.1, 0) + 1)), s0 * (big ? 0.85 : 0.8) * (0.5 + 0.5 * (n3(ph, 3.9, 0) + 1)), ph);
    made++;
   }
  }
  /* twig crumbs: a share of the spots (legacy ~500 on a grown broadleaf, whatever its twig count) */
  for (let n = Math.min(FC.length, FC.length * sc * i.twigRate, 800 * i.twigRate * sc), q = 0; q < n && made < budget; q++, made++) {
   const j = q + Math.floor(r() * (FC.length - q));
   [FC[q], FC[j]] = [FC[j], FC[q]];
   const [c, t, a] = FC[q], b = list[c];
   const k = Math.min(b.rr.length - 1, Math.round(t * (b.rr.length - 1)));
   const s0 = (0.008 + 0.014 * r()) * i.size;
   tuft(G, c, t, [a.p[0], a.p[1] + (b.rr[k] || 0) + s0 * 0.3, a.p[2]], a.d, s0 * (1.6 + 1.6 * r()), s0 * 0.8, s0 * 0.6, r() * 50, 2);
  }
  /* the foot: snow banked on the windward side (a long low tail), and round the root flare a low rim of displaced snow with a dip between it and the bark */
  const R0 = Math.max(...(list[0]?.rr || [0.1]));
  if (i.foot > 0 && list[0]) {
   const bank = G.P.length / 3;
   const NA = 16;
   const fh = i.footHeight ?? 1;
   const h0 = Math.min(0.18, 0.05 + R0 * 0.7) * fh * Math.min(1, snow * 1.6) * (0.7 + 0.5 * r()) * i.foot;
   for (let q = 0; q <= 4; q++) {
    const u = q / 4;
    for (let k = 0; k < NA; k++) {
     const an = (k / NA) * 6.283;
     const w = 0.12 + 0.88 * Math.max(0, Math.cos(an - WIND)) ** 1.5;
     const rd = R0 * (1.05 + u * (1.6 + 2.2 * w)) + u * (0.08 + 0.3 * w);
     const x = Math.cos(an) * rd;
     const z = Math.sin(an) * rd;
     G.P.push(x, 0.04 + h0 * (1 - u) ** 1.8 * w * (1 + 0.4 * n3(x * 4 + 9, 1, z * 4)), z);
     G.C.push(0);
     G.T.push(0);
    }
    if (q) for (let k = 0; k < NA; k++) {
     const a = bank + (q - 1) * NA + k;
     const b = bank + (q - 1) * NA + ((k + 1) % NA);
     G.I.push(a, b, a + NA, b, b + NA, a + NA);
    }
   }
   const well = G.P.length / 3;
   const NW = 28;
   const hw = (0.022 + R0 * 0.22) * fh * Math.min(1, snow * 1.6) * i.foot;
   const PR = [[1.1, -0.02], [1.7, 0.25], [2.5, 1], [3.2, 0.6], [4.2, 0.05]];
   for (const [rm, hm] of PR)
    for (let k = 0; k < NW; k++) {
     const an = (k / NW) * 6.283;
     const m1 = n3(Math.cos(an) * 3 + 21, rm, Math.sin(an) * 3);
     const rd = R0 * rm * (1 + 0.4 * m1 + 0.2 * n3(Math.cos(an) * 9 + 5, rm * 2, Math.sin(an) * 9)) + 0.02 * rm;
     const x = Math.cos(an) * rd;
     const z = Math.sin(an) * rd;
     const m2 = n3(Math.cos(an) * 6 + 40, rm * 3, Math.sin(an) * 6);
     G.P.push(x, hm < 0 ? hm * 0.5 : 0.02 + hw * hm * Math.max(0.1, 0.6 + 0.8 * m1 + 0.6 * m2) * (0.45 + 0.55 * Math.max(0, Math.cos(an - WIND) * 0.5 + 0.5)), z);
     G.C.push(0);
     G.T.push(0);
    }
   for (let q = 0; q < PR.length - 1; q++)
    for (let k = 0; k < NW; k++) {
     const a = well + q * NW + k;
     const b = well + q * NW + ((k + 1) % NW);
     G.I.push(a, b, a + NW, b, b + NW, a + NW);
    }
  }
  for (let q = 0; q < G.P.length / 3; q++) G.UV.push(G.P[3 * q] * TS, G.P[3 * q + 2] * TS);
  normals(G);
  return { geometry: geoOut(G, 3) };
 }
});
