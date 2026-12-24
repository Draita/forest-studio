/*
 * tree/needles - conifer foliage: branchlets along each limb of `level`, alternating sides, each a thin rod ending in a V-folded spray card (6 verts, 4 tris, atlas UV like the legacy conifer).
 * density = branchlets per metre of limb; the lower and thinner the limb, the shorter the branchlet. Per-vertex attrs: curve, t, part = 1.
 * tuft > 0: rings of six upward sprays on the top of the trunk (legacy growConifer leader needles: top min(1.3 m, .3 H), card .24 F long, F = tuft * max(1, H/16)^.7).
 * reach > 0: each branchlet grows reach x limb length (shorter toward the limb tip, legacy growConifer cl = L*.34*(1-.75t)+.09) and carries a spray every half card length, so a bough is a full flat plate, not a strand along the limb.
 * hang > 0: the branchlets are the arcs of growConifer instead of straight rods (Norway spruce curtains): each leaves the limb level, then sags; `curtain` of them on the lower 3/4 of the crown hang straight down.
 *   Small sprays every 0.57 card length follow the arc (thin inside, dense at the tip), so a bough reads as drooping fringes, not one flat plate. length / width = one spray.
 */
import { defineNode, num, int, bool } from '../../core/define.js';
import { T } from '../../core/types.js';
import { toList, newGeo, tube, geoOut, atT, arc, jit, sprayCard, Y, treeVar } from '../../lib/curves.js';
import { add3, nrm3, cross3, D2R } from '../../../lib/util.js';

export default defineNode({
 id: 'tree.needles',
 title: 'Needles',
 domain: 'tree',
 version: 1,
 cost: 'slow',
 inputs: {
  curves: T.Curves,
  level: int(1, { min: 1, max: 5 }),
  density: num(9.5, { min: 0.5, max: 30, unit: '/m' }),
  start: num(0.06, { min: 0, max: 0.9 }),
  angle: num(52, { min: 10, max: 90, unit: '°' }),
  angleJitter: num(20, { min: 0, max: 45, unit: '°' }),
  length: num(0.55, { min: 0.05, max: 3, unit: 'm' }),
  width: num(0.5, { min: 0.05, max: 3, unit: 'm' }),
  sag: num(0.18, { min: 0, max: 0.6 }),
  reach: num(0, { min: 0, max: 1 }),
  tuft: num(0, { min: 0, max: 2 }),
  hang: num(0, { min: 0, max: 2 }),
  curtain: num(0.4, { min: 0, max: 1 }),
  rods: bool(true),
  max: int(6000, { min: 100, max: 20000 }),
  treeVar: num(0, { min: 0, max: 1 })
 },
 outputs: { geometry: T.Geometry },
 run(i, ctx) {
  const r = ctx.rng;
  const list = toList(i.curves);
  const G = newGeo();
  let made = 0;
  const full = treeVar(ctx.seed, i.treeVar).full;
  const rod = [];
  /* counts first: over the cap every bough is thinned alike (filling bottom-up left the top whorls bare) */
  const Ls = [], want = list.map((b, c) => { if ((b.at.level || 0) !== i.level || b.pts.length < 2 || b.at.dead) return 0; const S = arc(b.pts), L = (Ls[c] = S[S.length - 1]); return L < 0.15 ? 0 : Math.max(3, Math.round(L * i.density * full * jit(r, 0.45, 1.3))); });
  /* sprays along one branchlet at t (1 without reach) */
  const nb = (L, t) => (i.reach > 0 ? Math.max(1, Math.round((i.reach * L * (1 - 0.75 * t) + 0.09) / (i.length * (i.hang > 0 ? 0.57 : 0.5)))) * (i.hang > 0 ? 1.75 : 1) : 1);
  const per = c => { let s = 0; for (let k = 0; k < want[c]; k++) s += nb(Ls[c], i.start + ((k + 0.5) / want[c]) * (1 - i.start)); return s; };
  const tot = want.reduce((a, w, c) => a + (w ? per(c) : 0), 0), f = tot > i.max ? i.max / tot : 1;
  for (let c = 0; c < list.length; c++) {
   const b = list[c];
   if (!want[c]) continue;
   const n = ctx.budget.take(Math.min(Math.max(1, Math.round(want[c] * f)), i.max - made));
   if (i.hang > 0) {
    /* u: height in the tree; the sag differs bough to bough */
    const u = Math.min(1, b.pts[0][1] / (b.at.height || 1)), dv = i.hang * jit(r, 0.7, 1.3), L = Ls[c];
    for (let k = 0; k < n; k++) {
     const pd = u < 0.75 && r() < i.curtain;
     const t = i.start + ((k + jit(r, 0.2, 0.8)) / n) * (1 - i.start);
     const { p: pa, d: dp } = atT(b, t);
     const sd = k % 2 ? 1 : -1, s = nrm3(cross3(dp, Y)), a = (i.angle + jit(r, -i.angleJitter, i.angleJitter)) * D2R;
     const q = add3(dp.map(x => x * Math.cos(a)), s, sd * Math.sin(a));
     const jj = (pd ? jit(r, 1, 1.5) : jit(r, 0.05, 0.85)) * dv;
     const cd = pd ? nrm3([q[0] * 0.5, -jj, q[2] * 0.5]) : nrm3([q[0], q[1] * 0.3 - jj * (1.2 - u), q[2]]);
     let cl = (i.reach * L * (1 - 0.75 * t) + 0.09) * jit(r, 0.7, 1.2) * (pd ? 0.7 : 1);
     if (cd[1] < 0) cl = Math.min(cl, Math.max(0.04, (pa[1] - 0.06) / -cd[1]));
     /* quadratic arc pa, P1, P2 */
     const d0 = nrm3([q[0], q[1] * 0.3 + (pd ? 0.02 : 0.1), q[2]]);
     const P1 = add3(pa, d0, cl * (pd ? 0.32 : 0.45)), P2 = add3(P1, cd, cl * (pd ? 0.68 : 0.55));
     const B = f => add3(add3(pa.map(x => x * (1 - f) ** 2), P1, 2 * f * (1 - f)), P2, f * f);
     const BT = f => nrm3(add3(add3(P1, pa, -1).map(x => x * (1 - f)), add3(P2, P1, -1), f));
     if (i.rods) {
      const fs = cl > i.length * 0.83 ? [0, 0.35, 0.65, 0.95] : [0, 0.8], r0 = Math.max(0.003, (b.rr[0] || 0) * 0.35 * (1 - t));
      rod.push([G.P.length / 3]);
      tube(G, { pts: fs.map(B), rr: fs.map(f => r0 * (1 - f) ** 1.5 + 0.0011) }, c, 3, false);
      rod[rod.length - 1].push(G.P.length / 3);
     }
     /* shaded whorl interior: mostly bare, green on the outer shell */
     if (t < 0.22 && r() < 0.75) continue;
     const m = Math.max(1, Math.round(cl / (i.length * 0.57)));
     for (let e = 0; e < m && made < i.max; e++) {
      const f = (e + 0.3) / m;
      if (f < 0.75 && r() < 0.26 * (1 - f) ** 1.3) continue;
      const pp = B(f), tg = BT(f), z = 0.8 + 0.45 * f, out = nrm3([pp[0], 0.3 * Math.hypot(pp[0], pp[2]) + 0.05, pp[2]]);
      sprayCard(G, r, c, t, pp, nrm3(add3(tg, Y, 0.04)), i.length * jit(r, 0.8, 1.25) * z, i.width * jit(r, 0.75, 1.25) * z, sd * jit(r, 0.15, 1.25), out);
      made++;
      if (made < i.max && r() < 0.75) sprayCard(G, r, c, t, pp, tg, i.length * 0.87 * z, i.width * 0.64 * z, jit(r, 0.5, 1.5) * (r() < 0.5 ? 1 : -1), out), made++;
     }
    }
    /* sprays along the limb itself, out to its tip */
    for (let t = 0.28; t < 1 && made < i.max; t += (0.53 * i.length) / L) {
     const { p, d } = atT(b, t);
     sprayCard(G, r, c, t, p, d, i.length, i.width * 0.88, (r() < 0.5 ? 1 : -1) * jit(r, 0.3, 0.7), nrm3([p[0], 0.2, p[2]]));
     made++;
    }
    continue;
   }
   for (let k = 0; k < n; k++) {
    const t = i.start + ((k + 0.5) / n) * (1 - i.start);
    const a = atT(b, t);
    const side = k % 2 ? 1 : -1;
    const s = nrm3(cross3(a.d, Y));
    const ang = (i.angle + jit(r, -i.angleJitter, i.angleJitter)) * D2R;
    let d = nrm3(add3(add3(a.d, a.d, Math.cos(ang) - 1), add3(s, Y, 0.3 * jit(r, 0.3, 1)), side * Math.sin(ang)));
    const Lc = i.length * jit(r, 0.7, 1.15) * (0.4 + 0.6 * (1 - t) ** 0.5);
    d = nrm3(add3(d, Y, -i.sag));
    const out = nrm3([a.p[0], 0.2, a.p[2]]);
    const m = nb(Ls[c], t), Lb = m > 1 ? (i.reach * Ls[c] * (1 - 0.75 * t) + 0.09) * jit(r, 0.85, 1.15) : 0;
    if (i.rods) {
     const e = add3(a.p, d, Lb + Lc * 0.35);
     rod.push([G.P.length / 3]);
     tube(G, { pts: [a.p, e], rr: [Lb ? 0.006 : 0.004, 0.0025] }, c, 3, false);
     rod[rod.length - 1].push(G.P.length / 3);
    }
    /* the sprays of a long branchlet: tip one first, then back toward the limb, alternating sides (dense tips, thinner interior) */
    for (let q = 0; q < m && made < i.max; q++) {
     const at = Lb * (1 - q / m), sd = q ? (q % 2 ? 1 : -1) * 0.35 : 0, dq = q ? nrm3(add3(d, s, sd)) : d;
     sprayCard(G, r, c, t, add3(a.p, d, at + Lc * 0.3 - (q ? Lc * 0.5 : 0)), dq, Lc * 0.7, i.width * jit(r, 0.8, 1.15), r() * 6.283, out);
     made++;
    }
   }
  }
  const tr = i.tuft > 0 && list.find(b => !(b.at.level || 0) && b.pts.length > 1 && !b.at.dead);
  if (tr) {
   const S = arc(tr.pts), L = S[S.length - 1], Hc = tr.pts[tr.pts.length - 1][1] - tr.pts[0][1], F = i.tuft * Math.max(1, Hc / 16) ** 0.7, LT = Math.min(1.3, Hc * 0.3);
   for (let y = L - LT; y < L - 0.05 * F && made < i.max; y += 0.06 * F + 0.02) {
    const f = (y - L + LT) / LT, a = atT(tr, y / L), n = ctx.budget.take(Math.min(6, i.max - made));
    for (let q = 0; q < n; q++) {
     const az = q * 1.047 + y * 7 + jit(r, -0.3, 0.3), d = nrm3(add3(Y, [Math.cos(az), 0, Math.sin(az)], jit(r, 0.45, 0.8) * (1 - 0.4 * f)));
     sprayCard(G, r, list.indexOf(tr), 1 - f * 0.1, add3(a.p, Y, -0.05 * F), d, 0.24 * F * (1 - 0.55 * f), 0.14 * F * (1 - 0.4 * f), jit(r, -0.3, 0.3), nrm3([d[0], 0.2, d[2]]));
     made++;
    }
   }
  }
  /* the stems are wood: part 0, so the spray cards stay consecutive sets of 6 vertices (cardLOD) */
  const geo = geoOut(G, 1);
  for (const [a, b] of rod) geo.attrs.part.fill(0, a, b);
  return { geometry: geo };
 }
});
