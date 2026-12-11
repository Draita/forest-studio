import * as THREE from 'three/webgpu';
import { Tree, TreePreset } from '@dgreenheck/ez-tree';
import { createNoise3D, createNoise4D } from 'simplex-noise';
import { coverTex, hNorm, AS } from '../lib/tex.js';
import { tuft, TS } from './snow.js';
import { barkOn, barkUV, barkDense, barkSt, barkRelief } from './barkrelief.js';
import { skBuild, skEnv, skKey } from './sketchtree.js';
import { D2R, mul, sstep, dist3, lerp3, wrapA, nrm3, add3, dot3, cross3, perp3, rot3 } from '../lib/util.js';

// every variant gets its own jittered growth parameters, so no two trees share a silhouette.
// Broadleaves come from growBroad (own generator: Weber-Penn style level 0/1 skeleton, space-colonized crown, reverse-depth radii); pine/bush/trellis from ez-tree.
// Then every tube is reshaped: rings packed toward the base, branch collars, blunt bud tips, buttress roots, broken stubs, dead limbs, knots
// ---------- objects ----------
export const PRESETS = [...Object.keys(TreePreset), ...['Alder', 'Beech', 'Hornbeam', 'Birch'].flatMap(s => ['Large', 'Medium', 'Small'].map(z => s + ' ' + z))], treeCache = new Map();
// real heights (m) per species at scale 1, so trees sit right next to the 1.8 m people
export const REAL = { 'Birch Large': 20, 'Birch Medium': 14, 'Birch Small': 6, 'Ash Large': 22, 'Ash Medium': 14, 'Ash Small': 6, 'Aspen Large': 20, 'Aspen Medium': 12, 'Aspen Small': 5, 'Oak Large': 20, 'Oak Medium': 12, 'Oak Small': 6, 'Pine Large': 26, 'Pine Medium': 16, 'Pine Small': 7, 'Alder Large': 20, 'Alder Medium': 12, 'Alder Small': 5, 'Beech Large': 28, 'Beech Medium': 16, 'Beech Small': 6, 'Hornbeam Large': 18, 'Hornbeam Medium': 11, 'Hornbeam Small': 5, 'Bush 1': 2.2, 'Bush 2': 1.8, 'Bush 3': 1.3, Trellis: 2.5 };
// broadleaf habits, levels 0 trunk .. 4 twigs. cb crown base (fraction of height); fork: co-dominant leaders where the trunk splits (deliquescent), fa their angle;
// opp: opposite decussate buds (ash) vs 137.5 deg alternate; len: child length / parent; ang: branching angle; n: children per nominal parent length;
// g + gt*t: gravitropism per segment along the branch (<0 sags: ash limbs dip then turn up at the tips); gn: wander per segment; rt: twig tip radius (m); ls: leaf size (m)
export const TWIG = { Hornbeam: { s: 3, h: .8711, c: [[0,0,.3359,.4041,.1401,.398,.1929,.0034],[.3389,0,.4346,.3503,.7681,.2119,.3418,.1631],[0,.4075,.3223,.3335,.2285,.7354,.0366,.4568],[.3252,.4075,.1748,.1603,.4961,.5056,.3281,.4709],[.5029,.4075,.4199,.1463,.5078,.528,.9194,.5331],[0,.7444,.3301,.1435,.0044,.8346,.3267,.8716],[.333,.7444,.1304,.1396,.3398,.7674,.46,.8784],[.4663,.7444,.1919,.1312,.6538,.75,.4692,.7971],[.6611,.7444,.2974,.1267,.7046,.755,.9546,.8061],[0,.8913,.1108,.1048,.0044,.8957,.1074,.9922],[.1138,.8913,.144,.1003,.2534,.9311,.1167,.9137],[.2607,.8913,.1304,.0689,.3867,.9159,.2637,.9098],[.394,.8913,.1768,.06,.5664,.9098,.397,.8974],[.5737,.8913,.0981,.0291,.5776,.9114,.6685,.8991],[.6748,.8913,.1094,.0252,.7798,.9131,.6777,.9075]] }, Alder: { s: 3, h: 1.0117, c: [[0,0,.2627,.2881,.1162,.2823,.1333,.0029],[.2656,0,.2227,.2823,.3784,.277,.3472,.0029],[.4912,0,.2041,.2785,.5972,.2727,.5737,.0029],[.6982,0,.2119,.278,.8013,.2727,.7705,.0029],[0,.291,.1841,.2761,.1123,.5618,.1196,.2939],[.187,.291,.1089,.264,.2534,.5497,.2925,.2939],[.2988,.291,.2383,.2558,.4067,.5169,.3086,.3089],[.54,.291,.1577,.2302,.5977,.2958,.5522,.5179],[.7007,.291,.1426,.2239,.8105,.5097,.7876,.2939],[.8462,.291,.106,.2017,.8994,.4884,.9268,.2939],[0,.57,.0557,.1955,.0103,.5748,.0459,.7621],[.0586,.57,.0972,.1921,.1211,.7539,.1348,.5729],[.1587,.57,.0737,.1844,.1875,.75,.228,.5729],[.2354,.57,.084,.1771,.2407,.5763,.3159,.7428],[.3223,.57,.0571,.1699,.3442,.5738,.376,.7365],[.3823,.57,.0547,.1699,.4248,.736,.3853,.5729],[.4399,.57,.0303,.168,.4648,.7331,.4619,.5729],[.4731,.57,.0439,.168,.4854,.7331,.5098,.5729],[.52,.57,.0762,.1641,.563,.7297,.5508,.5729],[.5991,.57,.1025,.1636,.6406,.5738,.6416,.7302],[.7046,.57,.0635,.1612,.7285,.5748,.7217,.7278],[.771,.57,.0923,.1597,.8589,.5734,.8047,.7264],[.8662,.57,.0469,.1573,.8896,.5743,.896,.7239],[.916,.57,.0488,.1549,.9409,.7206,.9526,.5729],[0,.7683,.1006,.1496,.0225,.9131,.0786,.778],[.1035,.7683,.0771,.1491,.1436,.7722,.1548,.9141],[.1836,.7683,.0444,.1458,.1924,.7727,.1997,.9107],[.231,.7683,.0923,.14,.2563,.904,.3066,.7717],[.3262,.7683,.0771,.1395,.3652,.9035,.3398,.7712],[.4062,.7683,.0781,.1327,.4419,.7722,.4761,.8953],[.4873,.7683,.0669,.1298,.5171,.8938,.5508,.7712],[.5571,.7683,.0752,.1289,.5972,.8924,.6187,.7712],[.6353,.7683,.0522,.1221,.6572,.7722,.6382,.8871],[.6904,.7683,.0327,.1091,.7061,.8702,.7017,.7712],[.7261,.7683,.0317,.0989,.7407,.7717,.7339,.8639],[.7607,.7683,.02,.0888,.7671,.7732,.7646,.8538],[.7837,.7683,.2109,.0869,.8154,.7973,.9912,.7828],[0,.9208,.0688,.0763,.064,.9252,.0127,.9889],[.0718,.9208,.0361,.0565,.1006,.9725,.0747,.9257],[.1108,.9208,.0854,.0352,.1924,.9291,.1138,.9474]] } };
export const HAB = {
 Ash: { cb: .44, fork: [2, 3], fa: 30, opp: 1, len: [1, .5, .5, .38, .3], ang: [0, 50, 52, 45, 40], n: [0, 13, 13, 10, 8], g: [0, -.05, -.025, .02, .05], gt: [0, .1, .06, .05, 0], gn: [.03, .08, .12, .15, .15], rt: .0036, ls: .2 },
 Oak: { cb: .34, fork: [3, 4], fh: [.4, .52], fa: 36, opp: 0, len: [1, .62, .55, .42, .3], ang: [0, 64, 55, 50, 45], n: [0, 12, 13, 10, 7], g: [0, -.02, -.01, .01, .03], gt: [0, .03, .03, .02, 0], gn: [.05, .2, .3, .3, .25], rt: .0048, ls: .13 },
 // modelled on the Megascans scans: alder excurrent leader + conical tiers of short level limbs; beech broad dome of upswept limbs, very fine dense twigs; hornbeam several leaders, oval crown, dense twiggy shell
 Alder: { cb: .18, cone: 1, fork: 0, fa: 0, opp: 0, len: [1, .3, .5, .4, .3], ang: [0, 58, 50, 45, 40], n: [0, 15, 8, 6, 5], g: [0, -.01, .015, .03, .04], gt: [0, .05, .03, .02, 0], gn: [.025, .1, .14, .16, .16], rt: .0035, ls: .09 },
 Beech: { cb: .38, fork: [2, 3], fa: 24, opp: 0, len: [1, .55, .48, .4, .32], ang: [0, 42, 48, 50, 45], n: [0, 12, 14, 12, 12], g: [0, .03, .02, .02, .03], gt: [0, .02, .02, .02, .02], gn: [.03, .08, .12, .2, .26], rt: .0026, ls: .08 },
 Hornbeam: { cb: .2, fork: [3, 5], fh: [.22, .34], fa: 34, opp: 0, len: [1, .62, .52, .42, .32], ang: [0, 50, 52, 48, 45], n: [0, 15, 13, 9, 8], g: [0, .025, .02, .02, .03], gt: [0, .02, .02, .02, .02], gn: [.05, .14, .18, .22, .25], rt: .0028, ls: .08 },
 Birch: { cb: .3, fork: 0, fa: 0, opp: 0, weep: 1, len: [1, .42, .5, .45, .35], ang: [0, 42, 48, 40, 30], n: [0, 16, 12, 9, 8], g: [0, .05, -.05, -.25, -.3], gt: [0, .02, -.06, -.08, 0], gn: [.025, .09, .12, .12, .12], rt: .0018, ls: .06 }, // birch: slender excurrent stem, oval crown, limbs rising then the fine shoots hanging in curtains
 Aspen: { cb: .46, fork: 0, fa: 0, opp: 0, len: [1, .33, .45, .38, .28], ang: [0, 50, 45, 40, 35], n: [0, 18, 10, 7, 6], g: [0, .02, .03, .03, .03], gt: [0, .02, .02, .02, 0], gn: [.02, .06, .09, .12, .12], rt: .0036, ls: .07 },
};
for (const [s, k, tint] of [['Ash', 1.3, [.8, .81, .79]], ['Oak', 1.2, [.8, .72, .66]], ['Aspen', 1.05, [.8, .8, .75]], ['Beech', .85, [.77, .7, .71]], ['Birch', .72, [.64, .55, .58]]]) TWIG[s] ??= { ...TWIG.Hornbeam, f: 'hornbeam', s: TWIG.Hornbeam.s * k, tint }; // per species: spray scale (coarse ash/oak shoots, fine beech/birch) and bark tint of the shoots // species without their own scan borrow the hornbeam sprays: the fine twig haze is alpha cards, not tubes
export const SPACE_COL = true; // space-colonized levels 2-3 on broadleaves >= 5 m (after Infinigen, BSD-3); false = the plain Weber-Penn recursion everywhere
export function growBroad(sp, H, r, twigs, cls = 0, sk, br = 1) { // br: branch density (limbs and sub-branches; 1 = as before), denser trees get shorter laterals // cls: 1 stand-edge tree (low live limbs), 2 interior tree (high crown base, pruned stubs); with twigs < 0 (snag): 3 weathered grey trunk, few short broken limbs, 4 dead but unbroken (the leaning tree)
 const sn = twigs < 0, wk = sn ? cls : 0; twigs = Math.abs(twigs); // twigs < 0: dead snag (bare, broken top, no twig sprays)
 const h = sk ? { ...HAB[sp], cb: .03 } : HAB[sp], hcb = h.cb * (cls === 1 ? .45 : cls === 2 ? 1.35 : 1), tw = !sn && TWIG[sp], CV = [], CU = [], CI = [], CN = [], j = (a, b) => a + r() * (b - a), sA = [r() * 6.283, r() * 6.283, j(.15, .5), r() * 6.283], sec = (a, u) => .6 * Math.sin(2 * a + sA[0] + 2 * u) + .4 * Math.sin(3 * a + sA[1] - 3 * u), cyc = H * (hcb + 1) / 2, BR = [], rt = h.rt * (H / 14) ** .8, SEG = [.18, .3, .3, .15, .1].map(x => x * Math.max(.6, H / 14) ** .5), LN = h.len.map((_, L) => H * h.len.slice(1, L + 1).reduce((a, x) => a * x, 1));
 const FK = !sn && h.fork && H > 5 && r() < ({ Ash: .4, Oak: .6, Beech: .45, Hornbeam: .7 }[sp] ?? .5), forkH = sn ? H * (wk === 4 ? j(.9, 1) : wk === 3 ? j(.45, .7) : j(.5, .8)) : FK ? H * j(...(h.fh ?? [.35, .62])) : h.fork ? H * j(.86, 1) : H, // per tree: co-dominant fork (unequal leaders) or a decurrent leader with limbs at staggered heights
   LVM = H < 2.5 ? 2 : H < 5 || sn ? 3 : 4, LT = Math.max(3, LVM), Y = [0, 1, 0], SC = SPACE_COL && LVM === 4, SCN = 1350, TWD = 2.2, gs = () => { let s = 0; for (let q = 6; q--;) s += r(); return s - 3; }; // SC: space colonization grows levels 2-3 from the level 0/1 skeleton
 const sdir = (dp, L, az) => { const a = (h.ang[L] + j(-12, 12)) * D2R; const cd = nrm3(add3(dp.map(x => x * Math.cos(a)), rot3(perp3(dp), dp, az), Math.sin(a))); return L >= 2 ? nrm3([cd[0], cd[1] * .6, cd[2]]) : cd; }; // plagiotropic: side shoots spread flat
 const ML = !sn && H < 5 && /^(Beech|Hornbeam|Oak)$/.test(sp), DV = [], DU = [], DI = [], dry = (p, m) => { for (; m--;) { // marcescent: young beech/hornbeam/oak keep a few dead curled leaves all winter, hanging off the shoots
   const ls = (sp === 'Oak' ? j(.07, .11) : j(.045, .08)), ax = nrm3([gs(), -1.2 - r(), gs()]), sd = nrm3(cross3(ax, [gs(), gs(), gs()])), nn = cross3(ax, sd), c = r() * 4 | 0, u0 = (c & 1) * .5, v0 = (c >> 1) * .5, cu = j(.25, .6), g = DV.length / 3, b = add3(p, [gs(), gs(), gs()], .02);
   for (const [x, y, z] of [[0, 0, 0], [-.5, .5, cu], [0, 1, cu * .4], [.5, .5, cu]]) DV.push(...add3(add3(add3(b, ax, y * ls), sd, x * ls * .7), nn, z * ls * .5)); DU.push(u0 + .25, v0, u0, v0 + .25, u0 + .25, v0 + .5, u0 + .5, v0 + .25); DI.push(g, g + 1, g + 2, g, g + 2, g + 3); } }; // kite folded along the midrib, edges curled up
 const card = (p, d, cl) => { // scanned twig spray: sprite base on the shoot, sprite base->tip along d, plane rolled about d; a near-trunk third get a crossed twin
  if (h.weep) d = nrm3(add3(d, [0, -1, 0], 1.6)); let c, best = 1e9; const want = Math.min(1, Math.max(.28, cl * 2.4)) * j(.8, 1.25), len = k => Math.hypot(k[6] - k[4], (k[7] - k[5]) * tw.h) * tw.s;
  for (let q = 0; q < 4; q++) { const k = tw.c[r() * tw.c.length | 0], e = Math.abs(len(k) - want); if (e < best) best = e, c = k; }
  const sk = Math.min(1.8, Math.max(.75, want / len(c))) * tw.s, ax = c[6] - c[4], ay = (c[7] - c[5]) * tw.h, al = Math.hypot(ax, ay) || 1, a = [ax / al, ay / al], s0 = rot3(Math.abs(d[1]) < .95 ? nrm3(cross3(d, Y)) : perp3(d), d, j(-1, 1)), up = v => v[1] < 0 ? v.map(x => -x) : v;
  if (ML && r() < .22) dry(add3(p, d, want * j(.3, .9)), 1 + (r() * 2 | 0));
  for (const sv of (r() < .1 ? [s0, cross3(d, s0)] : [s0]).map(up)) { // the spray's +e side (where the snow rim is baked) faces the sky
   const g = CV.length / 3;
   for (const [x, y] of [[c[0], c[1]], [c[0] + c[2], c[1]], [c[0] + c[2], c[1] + c[3]], [c[0], c[1] + c[3]]]) { const dx = x - c[4], dy = (y - c[5]) * tw.h, f = (dx * a[0] + dy * a[1]) * sk - .02, e = (dx * a[1] - dy * a[0]) * sk; CV.push(p[0] + d[0] * f + sv[0] * e, p[1] + d[1] * f + sv[1] * e, p[2] + d[2] * f + sv[2] * e); CU.push(x, 1 - y); }
   const P = i => [CV[(g + i) * 3], CV[(g + i) * 3 + 1], CV[(g + i) * 3 + 2]], pc = lerp3(P(0), P(2), .5), out = nrm3([pc[0], (pc[1] - cyc) * .7 + .05, pc[2]]), fn = cross3(add3(P(1), P(0), -1), add3(P(2), P(0), -1));
   for (let q = 0; q < 4; q++) CN.push(...out); CI.push(...(dot3(fn, out) < 0 ? [g, g + 2, g + 1, g, g + 3, g + 2] : [g, g + 1, g + 2, g, g + 2, g + 3])); // front face outward, so the crown-rounded normals agree with the side seen
  }
  return { N: [.35] }; // a spray is (a third of) one tip for the pipe model: the shoot under a terminal cluster ends at ~rt
 };
 const grow = (p, d, len, lv, brk, dead) => {
  const n = Math.max(lv >= 3 ? 2 : 3, Math.round(len / SEG[lv])), sl = len / n, pts = [p], b = { pts, lv, len, kids: [], brk, dead };
  BR.push(b);
  let bd = [0, 0, 0]; const zv = rot3(perp3(d), d, r() * 6.283), zz = [0, .04, .14, .3, .38][lv] * j(.6, 1.3), u0 = p[1] / H, pl = lv ? .035 * sstep(.5, .85, u0) : 0, dr = lv ? -.03 * sstep(.2, .45, len / H) * sstep(.6, .3, u0) : 0, m = lv ? .5 : .8, lp = lv ? Y : rot3([j(.02, .22) / n, 0, 0], Y, r() * 6.283);
  // after Infinigen (Princeton, BSD-3) rand_path: momentum walk, momentum easing looser toward the tip (1 - (1 - m)(k + 1) / n), plus a pull_dir: phototropism on upper limbs, gravity droop on long lower ones
  for (let k = 0; k < n; k++) { if (lv <= 2) { const tm = 1 - (1 - m) * (k + 1) / n, nw = nrm3(add3(d, [gs(), gs(), gs()], h.gn[lv] * 1.25)); d = nrm3(add3(add3(add3(d.map(x => x * tm), nw, 1 - tm), Y, h.g[lv] + h.gt[lv] * k / n + pl + dr * k / n), lp, lv ? 0 : 1)); if (lv && k) d = nrm3(add3(d, [gs(), gs(), gs()], .16)); } // limbs kink a little at every node, never ruler-straight
   else { bd = add3(bd.map(x => x * .6), [j(-1, 1), j(-1, 1), j(-1, 1)], .55); d = nrm3(add3(add3(add3(d, bd, h.gn[lv]), Y, h.g[lv] + h.gt[lv] * k / n), zv, (k ? k % 2 ? 2 : -2 : -1) * zz * j(.7, 1.3))); } // fine shoots zig-zag bud to bud (sympodial), never straight
   pts.push(add3(pts[k], d, sl)); }
  if (brk || lv >= LVM || SC && lv) { if (ML && lv && lv >= LVM - 1 && !brk && r() < .3) dry(pts[n], 1 + (r() * 2 | 0)); return b; } // bushes (no spray level): dead leaves on the shoot tips
  const L = lv + 1, s0 = lv ? [0, .15, .12, .2][lv] : Math.min(.85, hcb * H / len), cnt = Math.max(1, Math.round(h.n[L] * len / LN[lv] * (L === LT ? twigs * (tw ? 1.6 : 1) : (L === 3 ? 1.15 : 1) * br) * (dead ? lv ? .3 : .55 : 1) * (wk === 3 ? .5 : 1) * j(.8, 1.2))), m2 = h.opp ? 2 : 1, G = Math.ceil(cnt / m2);
  const kid = (t, az, cl, cb, cd0) => { // attach a child at t along this branch
   const fk = Math.min(t, .999) * n, k = fk | 0, pa = lerp3(pts[k], pts[k + 1], fk - k), cd = cd0 ?? sdir(nrm3(add3(pts[k + 1], pts[k], -1)), L, az);
   b.kids.push({ k: t >= 1 ? n : k, b: L === LT && tw ? card(pa, cd, cl) : grow(pa, cd, cl, L, cb, dead || L <= 2 && r() < .05) });
  };
  let phi = r() * 6.283;
  for (let g = 0; g < G; g++) {
   const t = s0 + (1 - s0) * ((g + j(.15, .85)) / G) ** (L === LT ? .7 : 1); phi += h.opp ? Math.PI / 2 : 2.4 * j(.9, 1.1);
   for (let q = 0; q < m2; q++) {
    const bk = L <= 3 && r() < [0, .05, .07, .05][L] * (sn ? wk === 3 ? 11 : 6 : 1), u = (pts[0][1] + t * len) / H, cl = br ** (L < LT ? -.2 : 0) * (lv ? len * h.len[L] * (1 - .55 * t) : H * h.len[1] * (cls === 2 ? .82 : cls === 1 ? 1.12 : wk === 3 ? .55 : wk === 4 ? .85 : 1) * (.35 + .65 * (x => h.cone ? Math.min(1, 1.5 * (1 - x)) : Math.sin(Math.PI * x))(Math.min(1, Math.max(0, .12 + .88 * (u - hcb) / (1 - hcb)))))) * j(.75, 1.2); // ellipsoid crown, shoots shorten toward the tip
    const az = L === 1 ? phi + q * Math.PI : (pp => Math.atan2(pp[2], pp[0]))(pts[Math.round(t * n)]), sv = L <= 2 ? sec(az, u) : 0; if (sv > .5 && !bk) continue; // azimuth-sector gaps and lopsided lobes: no perfect ellipsoid
    kid(t, phi + q * Math.PI + j(-.3, .3), bk ? Math.min(cl * j(.1, .3), j(.2, 1) * H / 14) : L <= 2 ? cl * (1 + sA[2] * Math.cos(az - sA[3]) + .2 * sv) : cl, bk);
   }
  }
  if (L === LT && tw) for (let q = 2 + (r() < .5); q--;) kid(1, r() * 6.283, len * h.len[L] * j(.35, .6)); // terminal spray cluster: the crown edge is where the twig haze is densest
  if (!lv) { // lower trunk: a few old snapped-off limbs; deliquescent crowns split into co-dominant leaders
   for (let q = 1 + (r() * 3 | 0) + (cls === 2 ? 3 : 0); q--;) kid(j(.12, .9) * s0, r() * 6.283, j(.25, .7) * Math.min(1, H / 12), true); // stub length scales with the tree: a sapling has no 70 cm snags
   if (FK && b === BR[0]) for (let q = 0, F = Math.round(j(...h.fork)), a0 = r() * 6.283; q < F; q++) { const a = (q ? h.fa + j(-8, 16) : j(3, 14)) * D2R, az = a0 + q * 6.283 / F + j(-.9, .9), tf = q ? 1 - j(.04, .3) : 1; kid(tf, 0, (H - forkH * tf) * (q ? j(.55, .92) : j(.92, 1.05)) / Math.cos(a), false, [Math.sin(a) * Math.cos(az), Math.cos(a), Math.sin(a) * Math.sin(az)]); } // one dominant leader, the others leave lower, leaner and shorter: no slingshot
  }
  return b;
 };
 if (sk) BR.push(...skBuild(sk, SEG, r)); else grow([0, 0, 0], nrm3([j(-.04, .04), 1, j(-.04, .04)]), forkH, 0, false, sn); if (sn && wk !== 4) BR[0].brk = true; // snag: snapped leader, jagged pale top
 const BU = !sk && !sn && H < 2.6; for (let q = BU ? 2 + (r() * 4 | 0) : !sk && !sn && H > 3 && r() < ({ Hornbeam: .3, Alder: .18 }[sp] ?? .08) ? 1 : 0; q--;) { const a = r() * 6.283, tl = (BU ? j(15, 42) : j(7, 18)) * D2R, o = H / (BU ? 25 : 80); grow([Math.cos(a) * o, 0, Math.sin(a) * o], [Math.sin(tl) * Math.cos(a), Math.cos(tl), Math.sin(tl) * Math.sin(a)], H * (BU ? j(.5, .95) : j(.55, .85)), 0, false, false); } // occasional second stem from the root collar; a bush (H < 2.6): 2-5 splayed stems from one stool
 if (SC && !sn) { // after Infinigen (Princeton, BSD-3) space_colonization: attractors fill the species' crown envelope (lobes, sector gaps, denser shell); level 2/3 shoots grow from the skeleton toward unclaimed ones
  const SKE = sk && skEnv(sk), y0 = hcb * H, D = Math.min(.3, Math.max(.08, H * .011)), KS = D * 1.3, DI = D * 8, NA = Math.min(1500 * Math.max(1, br), Math.round(SCN * Math.sqrt(twigs) * br ** .8 * (H / 14) ** .4 * (sk?.fu ?? 1)));
  const AX = [], ck = (x, y, z) => (Math.floor(x / DI) + 512) * 1048576 + (Math.floor(y / DI) + 512) * 1024 + Math.floor(z / DI) + 512, GA = new Map(), KS2 = KS * KS, DI2 = DI * DI;
  // envelope = the reach the level 2/3 shoots had around the species' level 0/1 skeleton (its tiers, lobes and sector gaps), so the crown keeps each habit's shape and stays irregular
  const SK = BR.filter(b => b.lv <= 1 && !b.brk && !b.dead), SW = SK.map(b => b.len * (b.lv ? 1 : .35)), SWt = SW.reduce((a, x) => a + x, 0);
  for (let t = 0; AX.length < NA * 3 && t < NA * 30; t++) { let q = 0; for (let w = r() * SWt; q < SK.length - 1 && (w -= SW[q]) > 0;) q++;
   const b = SK[q], u = b.lv ? .1 + .9 * r() ** .7 : j(Math.min(.95, y0 / b.len), 1), fk = Math.min(u, .999) * (b.pts.length - 1), k = fk | 0, p = lerp3(b.pts[k], b.pts[k + 1], fk - k), Lc = (b.lv ? .78 * b.len * h.len[2] * (1 - .5 * u) * (1 + h.len[3]) : .3 * LN[1] * (1.2 - u)) * j(.8, 1.15);
   const v = nrm3([gs(), gs() + .35, gs()]), e = r() ** .4, x = p[0] + v[0] * Lc * e, y = p[1] + v[1] * Lc * e, z = p[2] + v[2] * Lc * e, sv = sec(Math.atan2(z, x), y / H);
   if ((sk ? SKE(x, y, z) : y > y0 * .7 && r() < sstep(H * 1.08, H * .9, y)) && !(sv > .55 && r() < .7) && r() < .25 + .75 * e * e) { const k2 = ck(x, y, z); (GA.get(k2) ?? GA.set(k2, []).get(k2)).push(AX.length / 3); AX.push(x, y, z); } } // shell-weighted (e ~ r^.4): dense crown edge, sparse shaded interior
  const nA = AX.length / 3, NP = [], NR = [], NC = [], cm = new Float32Array(nA).fill(1e9), mt = new Int32Array(nA).fill(-1), al = new Uint8Array(nA).fill(1), SX = new Float64Array(3 * 16384);
  const see = i => { const [x, y, z] = NP[i], cx = Math.floor(x / DI) + 512, cy = Math.floor(y / DI) + 512, cz = Math.floor(z / DI) + 512; // grid: only attractors in the 27 cells around a new node can see it
   for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) for (let c = -1; c <= 1; c++) { const L = GA.get((cx + a) * 1048576 + (cy + b) * 1024 + cz + c); if (L) for (const q of L) if (al[q]) { const dx = AX[q * 3] - x, dy = AX[q * 3 + 1] - y, dz = AX[q * 3 + 2] - z, dd = dx * dx + dy * dy + dz * dz; if (dd < KS2) al[q] = 0; else if (dd < DI2 && dd < cm[q]) cm[q] = dd, mt[q] = i; } } };
  BR.forEach((b, bi) => { if (b.lv <= 1 && !b.brk && !b.dead) b.pts.forEach((p, k) => { if (p[1] > y0 * .8) { NR.push([bi, k]); NC.push(0); NP.push(p); } }); });
  const S0 = NP.length, NPa = []; for (let i = 0; i < S0; i++) see(i);
  for (let st = 0; st < 200 && NP.length < 16000; st++) {
   const tc = []; for (let q = 0; q < nA; q++) if (al[q] && mt[q] >= 0) { const i = mt[q], p = NP[i], w = 1 / Math.sqrt(cm[q]); if (SX[i * 3] === 0 && SX[i * 3 + 1] === 0 && SX[i * 3 + 2] === 0) tc.push(i); for (let d = 0; d < 3; d++) SX[i * 3 + d] += (AX[q * 3 + d] - p[d]) * w; }
   const n0 = NP.length;
   for (const i of tc) { const s = [SX[i * 3], SX[i * 3 + 1], SX[i * 3 + 2]], l = Math.hypot(...s); SX.fill(0, i * 3, i * 3 + 3); if (NC[i] >= (i < S0 ? 6 : 3) || l < .2) continue;
    const dir = nrm3(add3(add3(s.map(x => x / l), Y, .12 + h.g[3]), [gs(), gs(), gs()], .1)); NP.push(add3(NP[i], dir, D * Math.exp(gs() * .15))); NPa.push(i); NC.push(0); NC[i]++; } // mean pull of its attractors + slight phototropism, dir_rand .1, mag_rand .15
   if (NP.length === n0) break; for (let i = n0; i < NP.length; i++) see(i);
  }
  // chains: follow the child with the deepest subtree (reverse depth), the others start side shoots; one level per side step (2, then 3)
  const NN = NP.length, RLn = new Float32Array(NN), bc = new Int32Array(NN).fill(-1), par = i => NPa[i - S0];
  for (let i = NN - 1; i >= S0; i--) { const p = par(i); if (p >= S0) { const w = RLn[i] + D; if (w > RLn[p] || bc[p] < 0) RLn[p] = w, bc[p] = i; } }
  const CH = new Array(NN), CK = new Int32Array(NN);
  for (let i = S0; i < NN; i++) { const p = par(i); if (p >= S0 && bc[p] === i) continue;
   const pb = p < S0 ? BR[NR[p][0]] : CH[p], pk = p < S0 ? NR[p][1] : CK[p], ids = [i]; for (let q = i; bc[q] >= 0;) ids.push(q = bc[q]);
   const F = [NP[p], ...ids.map(q => NP[q])], lv = Math.min(3, pb.lv + 1), m = Math.max(1, Math.round(SEG[lv] / D)), nk = Math.ceil(ids.length / m); for (let q = 1; q < F.length - 1; q++) F[q] = lerp3(F[q], lerp3(F[q - 1], F[q + 1], .5), .5); // one smoothing pass: SC steps are jittery
   const b = { pts: [...Array(nk + 1)].map((_, x) => F[Math.min(x * m, ids.length)]), lv, len: D * ids.length, kids: [], sc: 1 }; BR.push(b); pb.kids.push({ k: pk, b }); ids.forEach((q, x) => { CH[q] = b; CK[q] = Math.min(nk, Math.round((x + 1) / m)); }); // rings every SEG, not every step
  }
  // twig sprays along the new shoots, a cluster on every tip (and on bare skeleton limb tips)
  if (tw) for (const b of BR) { if (!(b.sc || b.lv === 1 && !b.brk && !b.dead && !b.kids.some(c => c.k === b.pts.length - 1))) continue;
   const n = b.pts.length - 1, ln = Math.min(b.len, LN[3]), G = Math.round(TWD * h.n[4] * b.len / LN[3] * twigs * j(.8, 1.2) * (b.lv === 2 ? .6 : 1) * (b.sc ? 1 : 0)), pt = t => { const fk = Math.min(t, .999) * n, k = fk | 0; return [k, lerp3(b.pts[k], b.pts[k + 1], fk - k), nrm3(add3(b.pts[k + 1], b.pts[k], -1))]; };
   let phi = r() * 6.283; for (let g = 0; g < G; g++) { const t = .2 + .8 * ((g + j(.15, .85)) / G) ** .5, [k, pa, dp] = pt(t); b.kids.push({ k, b: card(pa, sdir(dp, 4, phi += 2.4 * j(.9, 1.1)), ln * h.len[4] * (1 - .55 * t) * j(.75, 1.2)) }); }
   const [, pa, dp] = pt(1); for (let q = 2; q--;) b.kids.push({ k: n, b: card(pa, sdir(dp, 4, r() * 6.283), ln * h.len[4] * j(.6, .95)) });
  }
 }
 const WSP = { Oak: 1, Hornbeam: .8, Beech: .5 }[sp]; // water sprouts: thin straight epicormic shoots in tufts on the trunk below the crown and on the upper side of big limbs, most on open stand edges
 if (WSP && !sn && H > 5) for (const b of BR.filter(b => b.lv <= 1 && !b.brk && !b.dead && !b.sc && b.len > H * .15)) for (let q = Math.round(WSP * (b.lv ? .4 : 2.5) * (cls === 1 ? 2.2 : cls === 2 ? .5 : 1) * j(0, 2)); q-- > 0;) {
  const n = b.pts.length - 1, t = b.lv ? j(.1, .55) : j(.12, Math.max(.2, Math.min(.95, hcb * H / b.len))), fk = t * n, k = fk | 0, pa = lerp3(b.pts[k], b.pts[k + 1], fk - k), az = r() * 6.283;
  for (let m = 1 + (r() * 3 | 0); m--;) { const a2 = az + j(-.5, .5), o = [Math.cos(a2), 0, Math.sin(a2)]; b.kids.push({ k, b: grow(pa, nrm3(add3(add3(Y, o, j(.2, .5)), [gs(), gs(), gs()], .06)), j(.3, 1.3) * Math.min(1, H / 12), 3, false, false) }); }
 }
 if ((sn || H > 8) && r() < (sn ? .3 : .2)) { // hanging snapped limb: a broken stub with the torn-off piece dangling from it, dead and bare
  const b = BR[0], n = b.pts.length - 1, t = j(Math.min(.8, hcb * H / b.len), .92), fk = t * n, k = fk | 0, pa = lerp3(b.pts[k], b.pts[k + 1], fk - k), az = r() * 6.283, o = [Math.cos(az), 0, Math.sin(az)], st = grow(pa, nrm3(add3(o, Y, .35)), j(.3, .7) * Math.min(1, H / 12), 1, true, true);
  b.kids.push({ k, b: st }, { k, b: grow(st.pts.at(-1), nrm3([o[0] * .35 + j(-.15, .15), -1, o[2] * .35 + j(-.15, .15)]), j(1.2, 3.5) * Math.min(1.2, H / 14), 2, true, true) });
 }
 // pipe model (da Vinci): N = twig sprays / bare tips carried above each ring, r = rt N^e, e = ln(R0 / rt) / ln(N0) (~.4, i.e. r^2.5 conserved at forks): a limb carrying 3% of the crown is
 // ~.25 of the trunk, co-dominant leaders ~.6, tips exactly rt. Broken / dead limbs keep the bulk of the shoots they lost. Trunk H/D ~27..36 at the foot (open-grown shore/park trees, before the butt swell and root flare)
 let NT = 0; for (const b of BR) NT += b.kids.reduce((a, c) => a + !c.b.pts, 0) + !b.kids.length; NT = Math.max(NT, 8);
 for (let q = BR.length - 1; q >= 0; q--) { const b = BR[q], n = b.pts.length - 1, A = Array(n + 1).fill(0), F = NT * [.35, 1 / 14, 1 / 90, 1 / 400, 1 / 900][b.lv]; b.kids.forEach(c => A[c.k] += c.b.N[0]); b.N = [];
  for (let k = n, w = b.brk ? F : A[n] ? 0 : 1; k >= 0; k--) { w += A[k]; b.N[k] = b.dead ? Math.max(w, F * .5) : w; } }
 const R0 = H / (2 * (sk?.hd ?? { Oak: 27, Ash: 33, Hornbeam: 30, Alder: 36, Beech: 35, Birch: 46 }[sp] ?? 34) * j(.92, 1.08)) / 1.2, ex = Math.log(R0 / rt) / Math.log(Math.max(2, BR[0].N[0]));
 for (const b of BR) { const n = b.pts.length - 1; b.rr = b.N.map((w, k) => Math.min(R0, rt * Math.max(1, w) ** ex) * (b.lv ? 1 + .08 * (1 - k / n) : 1 + .22 * (1 - k / n) + .35 * Math.exp(-b.pts[k][1] / (.05 * H)))); } // trunk: steady taper + butt swell into the root flare
 const V = [], UV = [], ID = [], rec = [], LV = [], LU = [], LI = [];
 for (const b of BR) {
  barkDense(b, sp); // trunk: extra rings for the bark relief
  const n = b.pts.length - 1, r0 = b.rr[0], s = b.lv ? r0 > .05 ? 12 : r0 > .019 ? 6 : r0 > .009 ? 4 : 3 : barkOn(sp) ? 64 : 34, v0 = V.length / 3; let N;
  for (let k = 0; k <= n; k++) {
   const T = nrm3(add3(b.pts[Math.min(k + 1, n)], b.pts[Math.max(k - 1, 0)], -1)); N = N ? nrm3(add3(N, T, -dot3(N, T))) : perp3(T); const Bn = cross3(N, T); // parallel-transport frame
   for (let i = 0; i <= s; i++) { const a = 6.283 * i / s; V.push(...add3(add3(b.pts[k], N, Math.cos(a) * b.rr[k]), Bn, Math.sin(a) * b.rr[k])); UV.push(i / s, 0); }
   if (k < n) for (let i = 0; i < s; i++) { const g = v0 + k * (s + 1) + i; ID.push(g, g + s + 1, g + 1, g + 1, g + s + 1, g + s + 2); }
  }
  rec.push({ v0, n, s, lv: b.lv, brk: !!b.brk, dead: !!b.dead, cont: false, tip: true, sc: !!b.sc });
  if (b.lv === 4 && !b.dead) for (const t of [.45, .75, 1]) { // leaves (only shown when the layer turns them on): crossed cards along each twig
   const fk = t * n * .999, k = fk | 0, p = lerp3(b.pts[k], b.pts[k + 1], fk - k), d = nrm3(add3(b.pts[k + 1], b.pts[k], -1)), up = nrm3(add3(d, rot3(perp3(d), d, r() * 6.283), .8)), ls = h.ls * j(.7, 1.2);
   for (const w of [perp3(up), cross3(up, perp3(up))]) { const g = LV.length / 3; [[-.5, 1], [-.5, 0], [.5, 0], [.5, 1]].forEach(([x, y]) => LV.push(...add3(add3(p, w, x * ls), up, y * ls))); LU.push(0, 1, 0, 0, 1, 0, 1, 1); LI.push(g, g + 1, g + 2, g, g + 2, g + 3); }
  }
 }
 const lg = new THREE.BufferGeometry(); lg.setAttribute('position', new THREE.Float32BufferAttribute(LV, 3)); lg.setAttribute('uv', new THREE.Float32BufferAttribute(LU, 2)); lg.setIndex(LI); lg.computeVertexNormals();
 let tg; if (CV.length) { tg = new THREE.BufferGeometry(); tg.setAttribute('position', new THREE.Float32BufferAttribute(CV, 3)); tg.setAttribute('uv', new THREE.Float32BufferAttribute(CU, 2)); tg.setIndex(CI); tg.computeVertexNormals();
  const N = tg.attributes.normal.array; for (let i = 0; i < N.length; i += 3) N.set(nrm3([N[i] + CN[i], N[i + 1] + CN[i + 1], N[i + 2] + CN[i + 2]]), i); } // crown-outward normal blend (.5), as the conifer cards
 let dg; if (DV.length) { dg = new THREE.BufferGeometry(); dg.setAttribute('position', new THREE.Float32BufferAttribute(DV, 3)); dg.setAttribute('uv', new THREE.Float32BufferAttribute(DU, 2)); dg.setIndex(DI); dg.computeVertexNormals(); dg.userData.cardV = 4; }
 return { V, UV, ID, rec, R0t: BR[0].rr[0], lg, tg, dg };
}
export const CARDV = 6, CARDI = [0, 1, 4, 0, 4, 3, 1, 2, 5, 1, 5, 4]; // conifer card: 6 vertices (base L C R, tip L C R), 4 triangles
// scanned fir sprays (Poly Haven fir_twigs, CC0): pixel rects [x, y, w, h] of the four big sprays (stem base at the bottom centre); the bark strip on the left and the junk row at the bottom are skipped
const FIRR = [[310, 405, 352, 392], [646, 459, 337, 394], [190, 44, 252, 279], [664, 38, 299, 344]], imgL = f => new THREE.ImageLoader().loadAsync(`${AS}textures/${f}`).catch(() => null), [FIRI, FIRN] = await Promise.all([imgL('fir_twigs_1k.webp'), imgL('fir_twigs_nor_gl_1k.jpg')]);
// spruce cone scales (generated): overlapping rounded scales in offset rows, u around (2 repeats), v along (3 repeats); height -> normal map
let CTEX; export const coneTex = () => CTEX ??= (() => {
 const N = 128, h = new Float32Array(N * N), c = Object.assign(document.createElement('canvas'), { width: N, height: N }), x = c.getContext('2d'), id = x.createImageData(N, N), r = mul(77);
 for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
  const v = j / N * 6, row = Math.floor(v), fv = v - row, fu = (i / N * 4 + (row % 2) * .5) % 1, d = Math.hypot((fu - .5) * 1.6, fv - .75), e = Math.max(0, 1 - d), o = (j * N + i) * 4;
  h[j * N + i] = e ** .6 * (.5 + .5 * fv);
  const b = .35 + .65 * e * (.6 + .4 * fv) + (r() - .5) * .08;
  id.data.set([120 * b, 78 * b, 45 * b, 255], o);
 }
 x.putImageData(id, 0, 0); const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace; t.userData.nor = hNorm(N, h, 3); return t;
})();
let NTEX; export const needleTex = () => NTEX ??= (() => { // spruce sprays, 4 variants side by side (512 x 1024 cells): main twig + alternating side twigs clothed in tapered ~2 cm needles; userData.tw = twig segments, userData.nor = matching normal map
 const CW = 512, W = CW * 4, Hh = 1024, K = 2, mk = () => Object.assign(document.createElement('canvas'), { width: W, height: Hh }), c = mk(), cn = mk(), x = c.getContext('2d'), xn = cn.getContext('2d'), r = mul(606), tw = [];
 x.lineCap = xn.lineCap = 'round'; xn.fillStyle = 'rgb(128,128,255)'; xn.fillRect(0, 0, W, Hh);
 const twig = (x0, y0, x1, y1, w) => { tw.push([x0, y0, x1, y1]); x.strokeStyle = '#3e342b'; xn.strokeStyle = 'rgb(128,128,255)'; for (const g of [x, xn]) { g.lineWidth = w; g.beginPath(); g.moveTo(x0, y0); g.lineTo(x1, y1); g.stroke(); } };
 const enc = (vx, vy, vz) => `rgb(${(vx * .5 + .5) * 255 | 0},${(-vy * .5 + .5) * 255 | 0},${(vz * .5 + .5) * 255 | 0})`; // canvas y is down, texture v is up
 const needle = (px, py, dx, dy, l, w, col, cu) => { // filled sliver: full width at the base, curved, pointed tip; the normal map rounds it like a cylinder
  const nx = -dy, ny = dx, mx = px + dx * l * .45 + nx * cu, my = py + dy * l * .45 + ny * cu, tx = px + dx * l + nx * cu * 1.6, ty = py + dy * l + ny * cu * 1.6, path = g => { g.beginPath(); g.moveTo(px + nx * w / 2, py + ny * w / 2); g.quadraticCurveTo(mx + nx * w * .4, my + ny * w * .4, tx, ty); g.quadraticCurveTo(mx - nx * w * .4, my - ny * w * .4, px - nx * w / 2, py - ny * w / 2); g.closePath(); g.fill(); };
  x.fillStyle = col; path(x);
  const gr = xn.createLinearGradient(px - nx * w / 2, py - ny * w / 2, px + nx * w / 2, py + ny * w / 2); gr.addColorStop(0, enc(-nx * .8, -ny * .8, .6)); gr.addColorStop(.5, enc(0, 0, 1)); gr.addColorStop(1, enc(nx * .8, ny * .8, .6)); xn.fillStyle = gr; path(xn);
  if (l > 14) { x.strokeStyle = 'rgba(225,235,230,.22)'; x.lineWidth = .8; x.beginPath(); x.moveTo(px + nx * w * .2, py + ny * w * .2); x.quadraticCurveTo(mx + nx * w * .2, my + ny * w * .2, px + dx * l * .85 + nx * cu * 1.4, py + dy * l * .85 + ny * cu * 1.4); x.stroke(); } // pale stomata band
 };
 const M = 24 + 26 * K; // every needle ends >= 24 px inside its cell: no cut, straight card edges
 if (FIRI) for (let q = 0; q < 4; q++) { // the cards stretch a cell ~1.66x across, so the scanned sprays are drawn squeezed by that much
  const [ax, ay, aw, ah] = FIRR[q], o = q * CW, s = Math.min((Hh - 8) / ah, (CW - 16) * 1.66 / aw), dw = aw * s / 1.66, dh = ah * s, x0 = o + (CW - dw) / 2, y0 = Hh - dh, cx = o + CW / 2;
  x.drawImage(FIRI, ax, ay, aw, ah, x0, y0, dw, dh); if (FIRN) xn.drawImage(FIRN, ax, ay, aw, ah, x0, y0, dw, dh);
  tw.push([cx, Hh, cx, y0 + dh * .05]); for (const f of [.3, .5, .7]) for (const sd of [-1, 1]) tw.push([cx, y0 + dh * f, cx + sd * dw * .42, y0 + dh * (f - .2)]); // twig lines for the snow-on-spray textures
 }
 else for (let o = 0; o < W; o += CW) {
  const n0 = tw.length, a0 = o + CW / 2, a1 = a0 + (r() - .5) * 13 * K, a2 = a1 + (r() - .5) * 15 * K, top = M, AX = y => y > Hh / 2 ? a1 + (a0 - a1) * (y - Hh / 2) / (Hh / 2) : a2 + (a1 - a2) * (y - top) / (Hh / 2 - top);
  twig(a0, Hh, a1, Hh / 2, 3.5 * K); twig(a1, Hh / 2, a2, top, 2.5 * K);
  for (let y = Hh - 18 * K - r() * 20 * K, s = r() < .5 ? 1 : -1; y > M + 20; y -= (12 + r() * 36) * K, s = r() < .75 ? -s : s) { if (r() < .12) continue; // irregular spacing, skipped and same-side shoots
   const a = (42 + r() * 36) * D2R, X0 = AX(y), L = Math.min(CW * .62 * (1 - .45 * (1 - y / Hh)) * (.65 + r() * .45), (CW / 2 - M - Math.abs(X0 - a0)) / Math.sin(a), (y - M) / Math.cos(a)), x1 = X0 + s * Math.sin(a) * L, y1 = y - Math.cos(a) * L; twig(X0, y, x1, y1, 1.8 * K);
   for (let k2 = L > 30 * K ? 1 + (r() < .5) : 0; k2--;) { const t = .35 + r() * .35, bx = X0 + (x1 - X0) * t, by = y + (y1 - y) * t, b = a + (25 + r() * 25) * D2R * (r() < .5 ? 1 : -1), l2 = Math.min(L * (.25 + r() * .3), (CW / 2 - M - Math.abs(bx - a0)) / Math.max(.2, Math.abs(Math.sin(b))), (by - M) / Math.max(.2, Math.cos(b))); if (l2 > 8) twig(bx, by, bx + s * Math.sin(b) * l2, by - Math.cos(b) * l2, 1.2 * K); }
  }
  for (const [x0, y0, x1, y1] of tw.slice(n0)) { const L = Math.hypot(x1 - x0, y1 - y0), ux = (x1 - x0) / L, uy = (y1 - y0) / L, ph = r() * 6;
   for (let d = 0; d < L; d += 1.3 * K) { if (r() < .12 + .25 * Math.sin(d * .06 / K + ph) ** 8) continue; // thin and bald stretches
    for (const sd of [-1, 1, 0]) { if (!sd && r() < .4) continue; // sd 0: needles pointing at/away from the viewer, foreshortened across the twig (bottlebrush, hides the stem)
     const a = sd ? (25 + r() * 55) * D2R * sd : r() * 6.283, l = (sd ? 10 + r() * 15 : 3 + r() * 7) * K * (1 - .3 * d / L), ca = Math.cos(a), sa = Math.sin(a), g = 70 + r() * 80, q = r(); /* dark blue-green spruce, not light yellow-green: no glow in fog */
     needle(x0 + ux * d, y0 + uy * d, ux * ca - uy * sa, ux * sa + uy * ca, l, (1.6 + r() * 1.1) * K * (sd ? 1 : 1.2), q < .05 ? `rgb(${g * .92 | 0},${g * .7 | 0},${g * .45 | 0})` : q < .25 ? `rgb(${g * .72 | 0},${g * .9 | 0},${g * .96 | 0})` : `rgb(${g * .76 | 0},${g | 0},${g * .86 | 0})`, (r() - .5) * l * .12); } } }
 }
 const t = coverTex(c, .35); t.userData.tw = tw; t.userData.k = K; t.userData.cn = cn;
 const tn = new THREE.CanvasTexture(cn); tn.anisotropy = 8; t.userData.nor = tn; return t;
})();
// frosted twin of the spray atlas (8 cells: the 4 clean ones, then the same sprays dusted): snow settles on the flat tops of the needles, in the forks and at the twig tips, where small
// tufts bury the stem and leave the needles standing out of them. Cards pick the dusted half by exposure (treeGeo), so snow sits IN the sprays, not on them as chips
let FTEX; export const frostTex = () => FTEX ??= (() => {
 const t0 = needleTex(), cv = t0.userData.cv, cn = t0.userData.cn, W = cv.width, Hh = cv.height, mk = () => Object.assign(document.createElement('canvas'), { width: W * 2, height: Hh }), C = mk(), N = mk(), x = C.getContext('2d'), xn = N.getContext('2d'), r = mul(808);
 for (const [g, s] of [[x, cv], [xn, cn]]) { g.drawImage(s, 0, 0); g.drawImage(s, W, 0); }
 const hs = (a, b) => { const n = Math.sin(a * 127.1 + b * 311.7) * 43758.5453; return n - Math.floor(n); }, vn = (a, b) => { const i = Math.floor(a), j = Math.floor(b), fa = a - i, fb = b - j, u = fa * fa * (3 - 2 * fa), v = fb * fb * (3 - 2 * fb); return (hs(i, j) * (1 - u) + hs(i + 1, j) * u) * (1 - v) + (hs(i, j + 1) * (1 - u) + hs(i + 1, j + 1) * u) * v; };
 const B = Object.assign(document.createElement('canvas'), { width: W, height: Hh }), bx = B.getContext('2d');
 for (const [x0, y0, x1, y1] of t0.userData.tw) { // tufts at the twig tips and forks (a stem end, or part-way along a side shoot), long along the twig, flat underneath
  const L = Math.hypot(x1 - x0, y1 - y0); if (L < 24) continue;
  for (const [f, pr] of [[1, .6], [.62, .3], [.3, .12]]) { if (r() > pr) continue;
   const R = 7 + r() ** 1.6 * 24, cx = x0 + (x1 - x0) * f, cy = y0 + (y1 - y0) * f, an = Math.atan2(y1 - y0, x1 - x0), gr = bx.createLinearGradient(cx, cy - R, cx, cy + R * .7); gr.addColorStop(0, 'rgb(238,244,250)'); gr.addColorStop(.6, 'rgb(214,226,240)'); gr.addColorStop(1, 'rgb(150,168,195)');
   bx.fillStyle = gr; bx.beginPath(); for (let k = 0; k <= 16; k++) { const a = k / 16 * 6.2832, rr = 1 + .32 * Math.sin(a * 3 + cx) + .18 * Math.sin(a * 5 + cy), px = Math.cos(a) * R * 1.45 * rr, py = Math.sin(a) * R * .8 * rr * (Math.sin(a) > 0 ? .55 : 1); const X = cx + px * Math.cos(an) - py * Math.sin(an), Y = cy + px * Math.sin(an) + py * Math.cos(an); k ? bx.lineTo(X, Y) : bx.moveTo(X, Y); } bx.closePath(); bx.fill();
  }
 }
 const cd = x.getImageData(W, 0, W, Hh), nd = xn.getImageData(W, 0, W, Hh), bd = bx.getImageData(0, 0, W, Hh), D = cd.data, ND = nd.data, BD = bd.data, SN = [236, 243, 250];
 for (let y = 0; y < Hh; y++) for (let a = 0; a < W; a++) { const i = (y * W + a) * 4, bm = BD[i + 3] / 255, al = D[i + 3]; let fr = 0;
  if (al > 8) { const sl = Math.hypot(ND[i] - 128, ND[i + 1] - 128) / 128; fr = (.14 + .8 * vn(a / 40, y / 40) ** 1.3) * Math.max(0, 1 - sl * 1.7) * (.55 + .45 * hs(a * .5, y * .5)); fr = Math.min(.96, fr * fr * 2.2); }
  if (bm > .02) { const poke = al > 140 && hs(a / 2.3, y / 2.3) < .4 * (1 - bm * .3); // some needles stand out of the tuft
   if (!poke) { for (let d = 0; d < 3; d++) D[i + d] = D[i + d] * (1 - bm) + BD[i + d] * bm; D[i + 3] = Math.max(al, BD[i + 3]); ND[i] = 128; ND[i + 1] = 128; ND[i + 2] = 255; continue; } }
  if (fr > .01) for (let d = 0; d < 3; d++) D[i + d] += (SN[d] - D[i + d]) * fr;
 }
 x.putImageData(cd, W, 0); xn.putImageData(nd, W, 0);
 const t = coverTex(C, .35); t.userData.nor = Object.assign(new THREE.CanvasTexture(N), { anisotropy: 8 }); return t;
})();
const hash2 = (a, b) => {
 const q = Math.sin(a * 127.1 + b * 311.7) * 43758.5453;
 return q - Math.floor(q);
};
const HZ = (a, b = 0, c = 0) => { const q = Math.sin(a * 12.9898 + b * 78.233 + c * 37.719) * 43758.5453; return q - Math.floor(q); }; // stateless hash 0..1: the spruce's irregularity never touches the seed's r() stream
export function growConifer(H, r, twigs, wk = 0, snl = 0, br = 1) { // br: branch density: closer whorls, more limbs per whorl, more branchlets, each a little shorter // wk (snags): 3 = snapped low with a jagged splintered break, 4 = dead but unbroken (the leaning tree); snl: snow load 0..1, presses the boughs down (no extra r() calls: the same seed keeps its tree)
 const sng = twigs < 0; twigs = Math.abs(twigs) || .01; // twigs < 0: dead snag, bare grey limbs, often snapped
 const j = (a, b) => a + r() * (b - a), Y = [0, 1, 0], BR = [], LV = [], LU = [], LI = [], LF = [], SM = [], CN = [], lumps = [], gp = .5 * (H / 16) ** .3, jv = sstep(4, 1.5, H), cb0 = Math.min(H * j(.03, .13), 1.1) * (1 - jv), R0 = H / 66 * j(.85, 1.15), hz = (a, b = 0) => HZ(a, b, R0 * 977), rt = .004, F = H < 7 ? Math.max(.3, H / 7) : Math.max(1, H / 16) ** .7; // F: bigger trees, bigger sprays, same card count
 const full = j(.75, 1.3), crR = j(.75, 1.2) * (1 + .3 * jv), droop = j(.5, 1.15) * (1 - .7 * jv), thin = r() < .1, brk0 = r() < (sng ? .6 : .04), brk = wk ? wk === 3 : brk0, Ht = brk ? H * (wk === 3 ? j(.55, .78) : j(.8, .9)) : H, bd = [j(-1, 1), 0, j(-1, 1)], bt = j(.04, .12), asA = r() * 6.283, asK = j(.1, .45), shA = r() < .5 ? r() * 6.283 : NaN, wv = [j(1.5, 4), r() * 6.283, j(.08, .25)], dbl = r() < (H < 8 ? .15 : .05), gs = j(.8, 1.3), gc = [j(.25, .7), r() * 6.283, j(.15, .4)]; // character; gs, gc: the tree's whorl spacing and its good/lean growth-year cycles (bough rhythm differs tree to tree)
 const cq = mul(Math.round(R0 * 1e7) + 19), cbf = cq() < .3 ? .07 + .15 * cq() : .3 + .2 * cq(), cb = sng ? cb0 : Math.max(cb0, Math.min(H * cbf, 15) * (1 - jv)); // self-pruning: stand trees keep the live crown in the upper 50-70% (open-grown and edge trees carry it lower); own rng keeps the seed's tree
 const tr = y => R0 * Math.max(0, 1 - y / H) ** 1.1 * (1 + .55 * Math.exp(-y / (R0 * 3))) * (1 + .035 * Math.sin(y * 3.1 + hz(6) * 6.283) + .02 * Math.sin(y * 8.3 + hz(7) * 6.283)) + rt, /* butt flare + uneven annual growth */ nT = Math.max(16, Math.round(H / .3)), tp = [[0, 0, 0]]; let d = nrm3([j(-.02, .02), 1, j(-.02, .02)]);
 for (let k = 0; k < nT; k++) { d = nrm3(add3(add3(add3(d, [j(-1, 1), 0, j(-1, 1)], .012), Y, .04), bd, k > nT * .92 ? bt : 0)); tp.push(add3(tp[k], d, H / nT)); }
 { const sw = [hz(1) - .5, hz(2) - .5], ph = [hz(3) * 6.283, hz(4) * 6.283, hz(5) * 6.283, hz(8) * 6.283]; for (const p of tp) { const y = p[1], e = sstep(0, 2.5, y), kk = sstep(.8 * H, H, y); p[0] += e * sw[0] * H * .025 * (y / H) ** 1.6 + kk * Math.sin(y * 7 + ph[2]) * .03; p[2] += e * sw[1] * H * .025 * (y / H) ** 1.6 + kk * Math.sin(y * 8 + ph[1]) * .03; } } // a slight one-way sweep and a small leader kink: spruce stems are near straight, any wave along the height read as a wiggly trunk
 { const tq = brk ? tp.filter(p => p[1] <= Ht) : tp; BR.push({ pts: tq, rr: tq.map(p => tr(p[1])), lv: 0, brk, dead: sng }); }
 const at = y => { const f = Math.min(y / H, .999) * nT, k = f | 0; return lerp3(tp[k], tp[k + 1], f - k); };
 const card = (p, d, len, wid, roll, c, t0) => { if (sng) return; p = add3(p, d, -len * .06); // base tucked a little behind the attach point, so the spray's stem overlaps its twig instead of starting beside it
  const vm = [(r() * 4 | 0) / 4, r() < .5 ? 1 : -1]; let s = rot3(Math.abs(d[1]) < .95 ? nrm3(cross3(d, Y)) : perp3(d), d, roll); const g = LV.length / 3, pc = add3(p, d, len * .5), up = Math.abs(nrm3(cross3(s, d))[1]) ** 1.3,
   sm = Math.min(1, up * (pc[1] > H - 1.2 ? 1 : sstep(-.2, .35, Math.hypot(pc[0], pc[2]) - .8 * H * .29 * Math.max(0, 1 - (pc[1] + gp) / H) ** .95)) * (.6 + .8 * r()));
  const out = nrm3([pc[0], .3 * Math.hypot(pc[0], pc[2]) + .05, pc[2]]); let nc = nrm3(cross3(s, d)); if (dot3(nc, out) < 0) { s = s.map(v => -v); nc = nc.map(v => -v); } // front face outward, so the rounded normals below agree with the side seen from outside
  // V-folded, arched spray (centre ridge rising toward the tip, flat at the stem so it sits on the twig; tip sagging): never a flat tile, never a line edge-on
  [[-.5, 0, 0], [0, 0, 0], [.5, 0, 0], [-.5, 1, 1], [0, 1, 1], [.5, 1, 1]].forEach(([x, y, f]) => { LV.push(...add3(add3(add3(add3(p, s, x * wid), d, y * len), nc, x ? 0 : y * wid * .12), Y, -y * len * .08)); CN.push(...out); LU.push((vm[1] * x + .5) / 4 + vm[0], y); LF.push(Math.min(1, c * (.7 + .5 * up)), Math.min(1, t0 + f * .3), r()); SM.push(sm); });
  LI.push(...CARDI.map(i => g + i));
 };
 // after Infinigen (Princeton, BSD-3): limbs are rand_path momentum walks (momentum .5 easing looser toward the tip) + pull (droop, then upturn); no space colonization on conifers
 const limb = (y, az, el, L, u, dead) => { if (L < 0) { L = -L; dead = true; } const stub = dead && !sng; dead ||= sng; if (stub) el += (hash2(y * 19.3, az * 4.1) - .5) * 1.1 - (hash2(y * 3.7, az * 8.9) > .6 ? .55 : 0); /* broken stubs: irregular angle, some drooping */
  const bk = !dead && r() < .09; if (bk) L *= j(.25, .6); L *= 1 + asK * Math.cos(az - asA);
  const p0 = at(y), Lk = stub ? Math.min(L, .05 + .2 * hash2(y * 7.3, az * 3.1)) : L, n = Math.max(3, Math.round(L / .28)), ld = dead ? 0 : snl * Math.min(1, L / (H * .15)) * (1 - .6 * u) * (.4 + 1.2 * hash2(y * 13.7, az * 5.3)), /* uneven load: some boughs bowed under it, some shed it */ sl = Lk / n, pts = [p0], pts0 = ld ? [p0] : pts, g00 = (-.03 - .09 * (1 - u)) * droop * j(.6, 1.4) * Math.min(1.6, .6 + L / (H * .2)) * (1 + .6 * sstep(.08, .24, L / H)), g0 = g00 - .05 * ld, e1 = el - ld * .3, dv = e => [Math.cos(e) * Math.cos(az), Math.sin(e), Math.cos(e) * Math.sin(az)]; let dd = dv(e1), dd0 = dv(el); // ld: snow load presses the bough; pts0 = the same walk unloaded, which sets the counts below so the seed keeps its tree
  for (let k = 0; k < n; k++) { const tm = 1 - .5 * (k + 1) / n, rv = [j(-1, 1), j(-1, 1) * .45, j(-1, 1)], w = k && r() < .5 && [j(-1, 1), j(-1, 1), j(-1, 1)], st = (d, g, P) => { d = nrm3(add3(add3(d.map(x => x * tm), nrm3(add3(d, rv, .22)), 1 - tm), Y, g * (1 - k / n) + (.12 * u + .07) * (k / n) ** 2)); if (w) d = nrm3(add3(d, w, .12)); const q = add3(P[k], d, sl); if (q[1] < .07) { q[1] = .07; d = nrm3([d[0], Math.max(0, d[1]), d[2]]); } P.push(q); return d; };
   dd = st(dd, g0, pts); if (ld) dd0 = st(dd0, g00, pts0); }
  const rb = dead ? Math.min(tr(y) * .3, .012 + L * .07) : Math.min(tr(y) * .2, .003 + L * .016), rr = pts.map((_, k) => stub ? rb * (.35 + .2 * hash2(y * 2.9, az)) * (1 - .55 * k / n) * (k ? 1 : 1.4) + rt : rb * ((1 - k / n) * .9 + .1) ** 1.8 * (k ? 1 : 1.5) + rt); /* stubs: thin, narrowing to a snapped end, not thick flat-cut posts */ // excurrent: side branches ~.2 of the trunk there, fast taper, collar at the base
  BR.push({ pts, rr, lv: 1, dead, brk: dead || bk }); // radius from reverse depth (length still ahead), as the broadleaves
  if (dead) return;
  const G = Math.max(3, Math.round(L / (.105 * F) * Math.sqrt(twigs) * full * j(.45, 1.3) * br ** .5)), pt = t => { const f = Math.min(t, .999) * n, k = f | 0; return [lerp3(pts[k], pts[k + 1], f - k), nrm3(add3(pts[k + 1], pts[k], -1))]; }, pt0 = t => { const f = Math.min(t, .999) * n, k = f | 0; return [lerp3(pts0[k], pts0[k + 1], f - k), nrm3(add3(pts0[k + 1], pts0[k], -1))]; };
  for (let g = 0; g < G; g++) {
   const pd = u < .75 && r() < .4, t = .06 + .94 * (g + j(.2, .8)) / G, [pa, dp] = pt(t), sd = g % 2 ? 1 : -1, s = nrm3(cross3(dp, Y));
   let cl = (L * .34 * (1 - .75 * t) + .09) * j(.7, 1.2) * (pd ? .7 : 1) * br ** -.15; const wh = hash2(y * 41.3, R0 * 811), th = hash2(R0 * 1e3, 3.7), a = (52 + j(-20, 20) + (hash2(y * 3.3 + g, az) - .5) * 24 + (th - .5) * 16) * D2R, sv = (.85 + .3 * wh) * (.9 + .2 * th), dv = .7 + .6 * hash2(y * 5.9, az * 2.1 + R0 * 100); // per tree / per whorl / per bough: angle, scale, droop (hash only, no extra r() draws)
   
   const jj = (pd ? j(1, 1.5) : j(.05, .85)) * dv, cdf = q => { const c = add3(q.map(x => x * Math.cos(a)), nrm3(cross3(q, Y)), sd * Math.sin(a)); return pd ? nrm3([c[0] * .5, -jj, c[2] * .5]) : nrm3([c[0], c[1] * .3 - jj * (1.2 - u), c[2]]); }; let cd = cdf(dp); { const [q0, e0] = pt0(t), c0 = ld ? cdf(e0) : cd; if (c0[1] < 0) cl = Math.min(cl, Math.max(.04, (q0[1] - .06) / -c0[1])); }
   let cg = cl * (.85 + .3 * hash2(y * 11.1 + g, az * 7.3)); if (snl && !pd) { cd = nrm3([cd[0], cd[1] - .35 * snl, cd[2]]); if (cd[1] < 0) cg = Math.min(cl, Math.max(.04, (pa[1] - .06) / -cd[1])); } // snow load bends the branchlet's shape only: counts below keep the unloaded length, so the seed keeps its tree
   // branchlet = quadratic arc: leaves the limb level/outward, then sags or hangs along cd (Norway spruce curtains); rod, sprays and snow all follow the arc
   const d0 = (h => nrm3([h[0], h[1] * .3 + (pd ? .02 : .1), h[2]]))(nrm3(add3(dp.map(x => x * Math.cos(a)), s, sd * Math.sin(a)))), P1 = add3(pa, d0, cg * (pd ? .32 : .45)), P2 = add3(P1, cd, cg * (pd ? .68 : .55)), B = f => add3(add3(pa.map(x => x * (1 - f) ** 2), P1, 2 * f * (1 - f)), P2, f * f), BT = f => nrm3(add3(add3(P1, pa, -1).map(x => x * (1 - f)), add3(P2, P1, -1), f));
   { const r0 = Math.max(.003, rr[0] * .35 * (1 - t)), fs = cl > .25 * F ? [0, .22, .45, .68, .88] : [0, .4, .8]; BR.push({ pts: fs.map(B), rr: fs.map(f => r0 * (1 - f) ** 1.5 + .0011), lv: 2 }); } // every branchlet gets its rod: short ones had none, so their sprays hung in the air off the limb
   if (cl > .25 * F) { if (!pd && g % 2) lumps.push(Object.assign([.1, .3, .5, .7, .9].map(f => [...B(f), ...BT(f), .05 * F + cl * .12, f, 0, .004]), { sp: 1 })); } // tapered, ends inside its sprays
   const m = Math.max(1, Math.round(cl / (.17 * F)));
   if (t < .22 && r() < .75) { if (r() < .3) { const l = Math.min(cl, .25) * j(.5, 1), e = nrm3(add3(cd, Y, -.6)); BR.push({ pts: [pa, add3(pa, nrm3(add3(cd, e, 1)), l * .5), add3(add3(pa, nrm3(add3(cd, e, 1)), l * .5), e, l * .5)], rr: [.003, .0018, .0011], lv: 2, dead: true, brk: true }); } } // shaded whorl interior: a few short bare dead twigs bending down, green only on the outer shell
   else if (hz(pa[0] * 7.3 + pa[2] * 3.1, pa[1] * 11.7) > .03 + .1 * (1 - t) ** 2) for (let i = 0; i < m; i++) { const c = Math.min(1, .25 + .75 * t), f = (i + .3) / m, pp = B(f), tg = BT(f); /* thin interior, dense tips; some branchlets stay bare (light gaps) */ if (f < .75 && hz(pp[0] * 19 + pp[2] * 7, pp[1] * 23 + i) < .26 * (1 - f) ** 1.3) continue; const z = (.8 + .45 * f) * sv; card(pp, nrm3(add3(tg, Y, .04)), .3 * F * j(.8, 1.25) * z, .25 * F * j(.75, 1.25) * z, sd * (.15 + 1.1 * hz(pp[0] * 5, pp[2] * 5 + i)), c, i / m); if (r() < .75) card(pp, tg, .26 * F * z, .16 * F * z, j(.5, 1.5) * (r() < .5 ? 1 : -1), c * .8, i / m); if (f < .8 && hz(pp[0] * 13 + i, pp[2] * 17 + pp[1] * 3) < .2) card(pp, nrm3(add3(tg, Y, -.12)), .24 * F * z, .2 * F * z, 3.14 + hz(pp[2] * 9, pp[0] * 4 + i) * 1.2 - .6, c * .7, i / m); /* underside spray: depth in the crown mass */ }
  }
  for (let t = .28; t < 1; t += .16 * F / L) { const [pa, dp] = pt(t); card(pa, dp, .3 * F, .22 * F, (r() < .5 ? 1 : -1) * j(.3, .7), Math.min(1, .3 + .7 * t), t); }
  { const bs = []; for (let t = .03; t < .99; t += Math.max(.04, .12 / L)) { const [pa, dp] = pt(t); bs.push([...pa, ...dp, (L * .34 * (1 - .75 * t) + .09) * .85, t, .3 * (1.2 - u), rb * (1 - .8 * t) + rt]); } lumps.push(bs); } // bough samples: pos, dir, spray half-width, t, side droop
 };
 for (let y = j(.4, 1.2); y < cb; y += j(.35, 1.1) * (H / 16) ** .3 * (.7 + .9 * hash2(y * 6.1, R0 * 271))) { const nb = BR.length; limb(y, r() * 6.283, j(-.4, .1), r() < .18 ? j(.4, 1.1) * Math.min(1, H / 14) : j(.06, .3) * Math.min(1, H / 10), y / H, true); if (!sng && hash2(y * 13.1, R0 * 97) < .4 && BR.length === nb + 1 && BR[nb].dead) BR.length = nb; } // fewer stubs at uneven spacing // shaded-out lower whorls: sparse bare stubs, now and then a longer dead twig
 for (let y = cb, a0 = r() * 6.283; y < Ht - Math.min(.45, H * (.15 + .15 * jv)); y += ((g => g < .14 ? j(.1, .22) : g < .17 ? j(.5, .9) : j(.24, .6))(r())) * (H / 16) ** .3 * j(.7, 1.3) * gs / br ** .6 * (1 + gc[2] * Math.sin(y * gc[0] * 6.283 + gc[1])) * (.65 + .8 * hash2(y * 23.1, R0 * 733))) { /* hash spacing: uneven gaps and now and then a doubled whorl, no extra r() draws */
  const u = y / H, Lb = Math.max(Math.min(.12, H * .1), (.55 + .45 * sstep(cb, cb + H * .12, y)) * H * .29 * crR * (1 + wv[2] * Math.sin(u * wv[0] * 6.283 + wv[1])) * (thin ? .7 : 1) * j(.55, 1.25) * (r() < .12 ? .55 : 1) * (1 - u) ** .95), nB0 = Math.round((3 + (r() * 4 | 0)) * br ** .5), nB = u > .15 && hz(y * 29, 13) < .14 ? 1 + (hz(y * 7, 14) * 2 | 0) : nB0, tl = .7 + .6 * hz(Math.round(y * 1.7), 15); a0 += j(.4, 1.2); /* aborted whorls: one or two limbs left; tiers of uneven length */ const wd0 = (hash2(y * 9.1, R0 * 977) - .5) * .28; if ((u > .2 && u < .8 && r() < .07) || hash2(y * 17.3, R0 * 613) < (thin ? .17 : .09)) continue; /* a whorl lost to snow break or browsing */
  for (let q = 0, az; q < nB; q++) (az = a0 + q * 6.283 / nB + j(-.6, .6) + (hash2(y * 7.7 + q, R0 * 419) - .5) * 1.1, r() < (thin ? .4 : .08) || u < .6 && Math.cos(az - shA) > .5 && r() < .45) || limb(y, az, (-.12 + .75 * u ** 1.6) + j(-.22, .15) + wd0 + .35 * jv, Lb * tl * (.65 + .7 * hz(y * 17, q)) * j(.55, 1.15) * (u < .7 && r() < .1 ? -.5 : r() < .07 ? 1.3 : 1), u); /* now and then one long flagging bough */
  for (let q = r() * 4 * (1 - jv) | 0; q-- > 0;) limb(y + j(.08, .3), r() * 6.283, .2 * u + j(-.15, .1), Lb * j(.3, .65), u, false); // a few interwhorl shoots
 }
 if (brk) { if (wk === 3) for (let q = 2 + (r() * 3 | 0); q--;) { const a = r() * 6.283, o = tr(Ht) * .6, b = at(Ht - .15), p0 = add3(b, [Math.cos(a), 0, Math.sin(a)], o * j(.2, 1)), L = j(.35, 1.3) * Math.min(1, H / 12), d = nrm3(add3(Y, [Math.cos(a), 0, Math.sin(a)], j(-.15, .3))); BR.push({ pts: [p0, add3(p0, d, L * .5), add3(p0, d, L)], rr: [o * .5, o * .3, .003], lv: 1, dead: true, brk: true }); } /* splinters: long pale wood slivers standing out of the break */ else limb(Ht - .25, r() * 6.283, 1.2, H * .12, .9, false); }
 else for (let LT = Math.min(1.3, H * .3), y = H - LT; y < H - .05 * F; y += .06 * F + .02) { const p = at(y), f = (y - H + LT) / LT; for (let q = 0; q < 6; q++) { const a = q * 1.047 + y * 7 + j(-.3, .3); card(add3(p, Y, -.05 * F), nrm3(add3(Y, [Math.cos(a), 0, Math.sin(a)], j(.45, .8) * (1 - .4 * f))), .24 * F * (1 - .55 * f), .14 * F * (1 - .4 * f), j(-.3, .3), 1, f); } } // needles on the stiff leader
 if (dbl && !brk) limb(Ht * j(.72, .88), r() * 6.283, 1.2, H * j(.1, .2), .9, false); // second leader
 const V = [], UV = [], ID = [], rec = [];
 for (const b of BR) {
  barkDense(b, 'Pine'); // trunk: extra rings for the bark relief
  const n = b.pts.length - 1, r0 = b.rr[0], s = b.lv ? r0 > .03 ? 8 : r0 > .012 ? 5 : 3 : barkOn('Pine') ? 56 : 32, v0 = V.length / 3; let N;
  for (let k = 0; k <= n; k++) {
   const T = nrm3(add3(b.pts[Math.min(k + 1, n)], b.pts[Math.max(k - 1, 0)], -1)); N = N ? nrm3(add3(N, T, -dot3(N, T))) : perp3(T); const Bn = cross3(N, T);
   for (let i = 0; i <= s; i++) { const a = 6.283 * i / s; V.push(...add3(add3(b.pts[k], N, Math.cos(a) * b.rr[k]), Bn, Math.sin(a) * b.rr[k])); UV.push(i / s, 0); }
   if (k < n) for (let i = 0; i < s; i++) { const g = v0 + k * (s + 1) + i; ID.push(g, g + s + 1, g + 1, g + 1, g + s + 1, g + s + 2); }
  }
  rec.push({ v0, n, s, lv: b.lv, brk: !!b.brk, dead: !!b.dead, cont: false, tip: true });
 }
 const lg = new THREE.BufferGeometry(); lg.setAttribute('position', new THREE.Float32BufferAttribute(LV, 3)); lg.setAttribute('uv', new THREE.Float32BufferAttribute(LU, 2)); lg.setAttribute('lf', new THREE.Float32BufferAttribute(LF, 3)); lg.setAttribute('sn', new THREE.Float32BufferAttribute(SM, 1)); lg.setIndex(LI); lg.computeVertexNormals();
 { const N = lg.attributes.normal.array; for (let i = 0; i < N.length; i += 3) N.set(nrm3([N[i] * .45 + CN[i] * .55, N[i + 1] * .45 + CN[i + 1] * .55, N[i + 2] * .45 + CN[i + 2] * .55]), i); } // crown-rounded normals: soft volume shading, not a pile of facets
 // cones (Norway spruce): long brown cones, 10-15 cm, hanging in clusters near the bough tips of the upper crown; own rng, so the tree keeps its seed
 const CP = [], CU = [], CI = [], cr = mul(Math.round(R0 * 1e7) + 7);
 if (!sng && H > 6) for (const bs of lumps) {
  const u = bs[0][1] / H;
  if (bs.sp || u < .65 || cr() > (u - .62) * .9) continue;
  for (let q = 1 + (cr() * 2.6 | 0); q--;) {
   const [x, y, z, dx, , dz, , , , rr] = bs[Math.min(bs.length - 1, bs.length * (.78 + cr() * .2) | 0)], L = .1 + .05 * cr();
   const a = nrm3([dx * .3 + cr() * .2 - .1, -1, dz * .3 + cr() * .2 - .1]), e1 = nrm3(cross3(a, [1, 0, 0])), e2 = cross3(a, e1), p0 = [x + (cr() - .5) * .05, y - rr - .01, z + (cr() - .5) * .05], g = CP.length / 3;
   for (let i = 0; i <= 5; i++) {
    const f = i / 5, rad = L * .16 * Math.sin(Math.PI * f ** .75) + .002, c = add3(p0, a, f * L);
    for (let k = 0; k <= 5; k++) { const th = k / 5 * 6.2832; CP.push(...add3(add3(c, e1, Math.cos(th) * rad), e2, Math.sin(th) * rad)); CU.push(k / 2.5, f * 3); }
    if (i) for (let k = 0; k < 5; k++) { const o = g + (i - 1) * 6 + k; CI.push(o, o + 1, o + 6, o + 1, o + 7, o + 6); }
   }
  }
 }
 let co; if (CI.length) { co = new THREE.BufferGeometry(); co.setAttribute('position', new THREE.Float32BufferAttribute(CP, 3)); co.setAttribute('uv', new THREE.Float32BufferAttribute(CU, 2)); co.setIndex(CI); co.computeVertexNormals(); }
 lg.userData.cardV = CARDV; return { V, UV, ID, rec, R0t: BR[0].rr[0], lg, lumps, co };
}
// ez-tree path (bushes, trellis): gravitropism per level (rad per section at the branch's base radius; <0 droops)
export const GRAV = { Pine: [0, -.035, .02, .02, .02] };
export function treeGeo(preset, seed, twigs, snow, base, hh = 0, cls = 0, sk, br = 1) {
 const k = [preset, seed, twigs, snow, base?.getHexString() ?? 'map', hh, cls, sk ? skKey(sk) : '', br].join('|'); let v = treeCache.get(k);
 if (!v) {
  const SL = /^Pine/.test(preset) && twigs > 0 ? Math.round((snow ?? 0) * 10) / 10 : 0, rk = [preset, seed, twigs, hh, cls, SL, sk ? skKey(sk) : '', br].join('|'), sp = preset.split(' ')[0]; let raw = treeCache.get(rk);
  if (!raw) {
  const t = new Tree(), o = t.options, B = o.branch, r = mul(seed * 7717 + 1), j = (a, b) => a + r() * (b - a), G = GRAV[sp];
  o.copy(TreePreset[preset] ?? TreePreset[preset.replace(/^\w+/, 'Ash')]); // new species borrow ash leaves o.seed = seed;
  let V, UV, ID, rec, R0t, lg, map, tg, lumps, dg, co;
  if (sp === 'Pine') { map = frostTex(); ({ V, UV, ID, rec, R0t, lg, lumps, co } = growConifer(hh || (REAL[preset] ?? 16), r, twigs * (/Small/.test(preset) ? .7 : 1), twigs < 0 ? cls : 0, SL, br)); }
  else if (HAB[sp]) { // ez-tree only supplies the leaf texture here
   B.levels = 0; t.generate(); map = t.leavesMesh.material.map;
   ({ V, UV, ID, rec, R0t, lg, tg, dg } = growBroad(sp, hh || (REAL[preset] ?? 12), r, twigs * (/Small/.test(preset) ? .85 : 1), cls, sk, br));
  } else {
  // real radius ratios (trunk ~1/40 of height, shoots ~1 cm): the presets are ~3x too thick, which is what made twigs read as thorns
  B.radius[0] *= .62; for (const L in B.radius) if (+L) B.radius[L] = Math.min(B.radius[L], [0, .48, .5, .42, .5][L] ?? .5) * j(.9, 1.1);
  for (const L in B.angle) B.angle[L] *= j(.8, 1.2);
  for (const L in B.children) B.children[L] = Math.max(+L === B.levels ? 0 : 1, Math.round(B.children[L] * j(.7, 1.3) * (+L === B.levels - 1 ? twigs : 1)));
  for (const L in B.gnarliness) B.gnarliness[L] = +L >= 3 ? Math.sign(B.gnarliness[L] || 1) * .06 * j(.7, 1.5) : B.gnarliness[L] * j(.7, 1.7) * (+L >= 2 ? .7 : 1);
  for (const L in B.length) B.length[L] *= j(.85, 1.15);
  for (const L in B.twist) B.twist[L] += j(-.12, .12);
  for (const L in B.start) B.start[L] = Math.min(.8, Math.max(.05, B.start[L] + j(-.1, .1)));
  for (const L in B.sections) if (+L >= 1) { B.sections[L] = Math.max(3, Math.round(B.sections[L] * ([0, 1, .8, .7][L] ?? 1))); B.segments[L] = [0, 7, 5, 4][L] ?? 3; } // round limbs, cheap twigs
  B.gnarliness[0] *= .5; B.sections[0] = Math.round(B.sections[0] * 2.5); B.segments[0] = Math.max(28, B.segments[0]); // trunk is seen up close: smooth curve, round, room for the buttress lobes
  B.force.strength = .004 * B.radius[0] * j(.5, 1.5); B.force.direction = { x: j(-.25, .25), y: 1, z: j(-.25, .25) }; // mild phototropic lean instead of the presets' sag, which bowed thin trunks over
  // per-branch hook: gravitropism, broken stubs and dead limbs, with a record of each tube's vertex range for the reshaping pass
  const F0 = { strength: B.force.strength, direction: B.force.direction }, Q = t.branchQueue, gb = t.generateBranch.bind(t), dec = o.type === 'deciduous'; rec = [];
  t.generateBranch = A => {
   const LV = t.leaves, lv = A.level, side = lv && !A.cont, q0 = Q.length, l0 = [LV.verts.length, LV.normals.length, LV.uvs.length, LV.indices.length], v0 = t.branches.verts.length / 3;
   const brk = side && lv <= 3 && r() < [0, .06, .08, .05][lv], dead = A.dead || side && lv <= 2 && r() < .05;
   if (brk) A.length *= j(.1, .35);
   const g = A.g ?? (side && G ? G[Math.min(lv, 4)] * j(.6, 1.4) : null); // a continuation keeps its limb's habit; the leader keeps the trunk's lean
   if (g === null) Object.assign(B.force, F0); else { B.force.direction = { x: 0, y: g < 0 ? -1 : 1, z: 0 }; B.force.strength = Math.abs(g) * A.radius; }
   gb(A);
   const nq = Q.splice(q0);
   if (brk || dead && lv === B.levels) { LV.verts.length = l0[0]; LV.normals.length = l0[1]; LV.uvs.length = l0[2]; LV.indices.length = l0[3]; }
   if (!brk) nq.forEach((c, i) => { c.cont = dec && i === 0 && lv < B.levels; c.dead = dead; if (c.cont) c.g = g; if (!dead || c.cont || r() < .35) Q.push(c); }); // dead limbs shed most twigs
   rec.push({ v0, n: A.sectionCount, s: A.segmentCount, lv, brk, dead, cont: !!A.cont, tip: !dec || lv === B.levels || brk });
  };
  t.generate(); ({ verts: V, uvs: UV, indices: ID } = t.branches); R0t = B.radius[0]; lg = t.leavesMesh.geometry; map = t.leavesMesh.material.map;
  }
  const CL = [], AX = new Array(V.length / 3 * 4).fill(0), WL = [], ax = (i, a) => a.forEach((x, d) => AX[i * 4 + d] = x);
  for (const [ri, R] of rec.entries()) {
   const { v0, n, s, lv } = R, wl = lv + ((ri * 2654435761) >>> 0) / 4294967296 * .999, w = s + 1, C = [], O = [], S = [0], at = (k, i) => (v0 + k * w + i) * 3;
   for (let k = 0; k <= n; k++) { const c = [0, 1, 2].map(d => { let a = 0; for (let i = 0; i < s; i++) a += V[at(k, i) + d]; return a / s; }); C.push(c); O.push([...Array(w)].map((_, i) => [0, 1, 2].map(d => V[at(k, i) + d] - c[d]))); if (k) S.push(S[k - 1] + dist3(c, C[k - 1])); }
   const RL = !lv && barkOn(sp), BU = lv <= 2 && barkOn(sp) && barkUV(seed, ri); // bark relief: trunk geometry from the height map, anti-tiled UVs on trunk and limbs
   // pack rings toward the base (where collars, flare and crotches need them), resampled along the original centre line
   const Lb = S[n] || 1e-6, p = lv ? 1.35 : 1.3, NC = [], NO = [], NS = [];
   for (let k = 0, q = 0; k <= n; k++) { const st = barkSt(Lb, n, k, p, RL); while (q < n - 1 && S[q + 1] < st) q++; const f = Math.min(1, Math.max(0, (st - S[q]) / ((S[q + 1] - S[q]) || 1))); NC.push(lerp3(C[q], C[q + 1], f)); NO.push(O[q].map((x, i) => lerp3(x, O[q + 1][i], f))); NS.push(st); }
   if (lv > 1 || R.sc) { NC.splice(0, n + 1, ...C); NO.splice(0, n + 1, ...O); NS.splice(0, n + 1, ...S); } // thin shoots keep their own rings: resampling cut the corners of the long space-colonized segments, leaving the twig sprays up to 20 cm off the wood
   const RK = NO.map(ring => ring.slice(0, s).reduce((a, x) => a + Math.hypot(...x), 0) / s), r0 = RK[0] || 1e-4, T = RK.map((x, k) => x * (lv && !R.cont && k ? 1 + .35 * Math.exp(-Math.max(0, NS[k] - 2 * r0) / (1.5 * r0)) : 1) * (HAB[sp] && lv >= 3 && !R.cont && k < 2 ? 2.4 - 1.1 * k : 1)); // twigs and sprouts: a flared root where they leave the trunk, tapering over the first segment, never a bare wire stuck in the bark // branch collar swelling where the limb leaves its parent
   if (R.tip) T[n] = T[n - 1] * (R.brk ? .8 : .6); // blunt bud tip / broken end, closed by a cap below
   const AXk = k => { const a = [0, 1, 2].map(d => NC[Math.min(k + 1, n)][d] - NC[Math.max(k - 1, 0)][d]), l = Math.hypot(...a) || 1; return a.map(x => x / l); };
   // buttress roots: 3-5 smooth lobes, ~1.4x radius at the snow line, gone within about a trunk diameter; the base ring sinks into the snow
   const lobes = lv ? [] : [...Array(3 + (r() * 3 | 0))].map((_, i, a) => ({ a: (i + j(-.25, .25)) / a.length * 6.283, m: j(.3, 1.1), w: .55 + 1.1 * hash2(i * 3.7, r0 * 9100) }));
   const knots = lv > 1 || R.cont && lv ? [] : [...Array(lv ? +(r() < .5) : 3 + (r() * 4 | 0))].map(() => ({ S: j(.08, .75) * Lb, a: j(0, 6.283), z: j(.25, .5) * r0 * (lv ? 1.5 : 1) }));
   if (!lv) NC[0][1] -= (sp === 'Pine' ? 1 : .6) * r0; // the root flare runs on into the snow: the foot is anchored, never a cut cylinder standing on it
   let vv = r(), vprev = 0; const uo = hash2(r0 * 4513, Lb * 17 + lv * 3.1); /* per-branch bark offset around, hash only: trees never share the same pattern */ const HG = HGT[sp], um = sp === 'Pine' && !BP[sp] ? Math.max(1, Math.round(6.283 * r0 / .75)) : 1; /* spruce: bark tiles ~.75 m around (scale-sized flakes), not one tile per girth */
   if (lv <= (sp === 'Pine' ? 1 : 2)) CL.push({ lv, C: NC, T, n, brk: R.brk });
   for (let k = 0; k <= n; k++) {
    vv += (NS[k] - vprev) * 1.33 * um / (6.283 * Math.max(T[k], 1e-4)); vprev = NS[k]; // metric v: bark texels stay square along the branch
    const sc = T[k] / (RK[k] || 1e-4), a = AXk(k), e = Math.exp(-NS[k] / ((sp === 'Beech' || sp === 'Ash' ? 4.5 : sp === 'Pine' ? 2.2 : 3.2) * r0)), last = k === n;
    for (let i = 0; i < w; i++) {
     const ox = NO[k][i], an = Math.atan2(ox[2], ox[0]); let f = sc, kn = 0;
     if (!lv && sp === 'Hornbeam') f *= 1 + .07 * Math.sin(an * 5 + lobes[0].a + .4 * Math.sin(NS[k] * .7)) * (1 - .6 * NS[k] / Lb); // fluted, sinewy trunk
     const bu = BU && BU(i / s * um + uo, vv); if (RL && !(last && R.tip)) f += barkRelief(sp, bu[0], bu[1], RY[sp] ?? .7, T[k], NS[k], RK[k] || 1e-4);
     if (!RL && HG && lv <= 1 && !(last && R.tip)) f += (HG(i / s, vv) - .5) * Math.min(BA[sp] ?? .018, (BA[sp] ? .2 : .1) * T[k]) / (RK[k] || 1e-4); // scanned bark height: furrowed silhouette
     else if (!HG && !RL && lv <= 1 && !(last && R.tip) && (sp === 'Ash' || sp === 'Oak')) f += (Math.abs(Math.sin(an * (lv ? 5 : 11) + 1.3 * Math.sin(vv * (sp === 'Oak' ? 1.4 : 2.6) + an * 2))) - .62) * Math.min(.014, .07 * T[k]) / (RK[k] || 1e-4); // interlaced ridges, narrow furrows
     if (sp === 'Pine' && !HG && !RL && lv <= 1 && !(last && R.tip)) f += (Math.abs(Math.sin(an * (lv ? 4 : 9) + 1.6 * Math.sin(vv * 1.7 + an * 3))) * (.55 + .45 * Math.sin(vv * 5.3 + an * 2)) - .5) * Math.min(.022, .1 * T[k]) / (RK[k] || 1e-4); // spruce / pine: scaly plated bark, fissures between the plates
     if (!lv) f *= 1 + e * ((sp === 'Pine' ? .25 : .45) + (sp === 'Pine' ? 1.1 : .8) * lobes.reduce((m, L) => Math.max(m, L.m * Math.exp(-((wrapA(an - L.a) / ((sp === 'Pine' ? .32 : .45) * L.w)) ** 2))), 0));
     for (const K of knots) { const dd = Math.hypot((NS[k] - K.S) / K.z, wrapA(an - K.a) * RK[k] / (K.z * .7)); f *= 1 + (sp === 'Pine' ? .2 : .1) * Math.exp(-((dd - .9) ** 2) / .08) - (sp === 'Pine' ? .16 : .08) * Math.exp(-dd * dd / .25); kn = Math.max(kn, Math.exp(-dd * dd / .6)); }
     let sx = 0, sz = 0; // trunk only (hash, no r()): 2-4 lobe cross-section drifting along the height, a slow sweep and a local crook, so the outline is never a straight round column
     if (!lv) { const z = NS[k], tp = 1 - .85 * sstep(.8, 1, z / Lb), nl = 2 + (hash2(r0 * 811, 3.3) * 3 | 0), hs = [3.7, 5.1, 7.3, 9.9, 11.3, 13.1].map(q => hash2(r0 * 977 + q, Lb * 1.7 + q) * 6.283);
      f *= 1 + tp * (.05 + .045 * hash2(r0 * 313, 1.9)) * (Math.cos(nl * an + hs[0] + z * .05) + .6 * Math.cos((nl + 1) * an + hs[1] - z * .07)) * sstep(0, 1.5, z);
      const cr = Lb * (.3 + .5 * hash2(r0 * 521, 8.1)), kb = .01 * r0 * Math.exp(-(((z - cr) / (4 * r0)) ** 2)) * (hash2(r0 * 77, 2.2) < .5 ? 1 : -1), sw = .006 * r0 * sstep(0, 3, z) * tp;
      sx = sw * (Math.sin(z * .55 + hs[2]) + .5 * Math.sin(z * 1.7 + hs[3])) + kb * Math.cos(hs[4]); sz = sw * (Math.cos(z * .47 + hs[5]) + .5 * Math.cos(z * 1.9 + hs[0])) + kb * Math.sin(hs[4]); }
     const jag = last && R.brk ? T[k] * j(-.6, .25) : 0, id = at(k, i);
     for (let d = 0; d < 3; d++) V[id + d] = NC[k][d] + ox[d] * f + a[d] * jag + (d === 0 ? sx : d === 2 ? sz : 0);
     UV[id / 3 * 2] = i / s * um + uo; UV[id / 3 * 2 + 1] = vv; WL[id / 3] = wl; if (bu) { UV[id / 3 * 2] = bu[0]; UV[id / 3 * 2 + 1] = bu[1]; } ax(id / 3,[lv, lv && !R.cont ? NS[k] / r0 : 99, (R.dead ? 1 : 0) + (last && R.brk ? 2 : 0), kn]);
    }
    if (last && R.tip) { // cap: dome on a bud tip, recessed splintered face on a broken stub
     const ci = V.length / 3, tp = NC[n].map((x, d) => x + a[d] * T[n] * (R.brk ? -.25 : .7)), e1 = perp3(a), e2 = cross3(a, e1), ks = um / (6.283 * Math.max(T[n], 1e-4)), fl = (R.dead ? 1 : 0) + (R.brk ? 2 : 0);
     for (let i = 0; i < s; i++) { const id = at(n, i), q = [0, 1, 2].map(d => V[id + d] - tp[d]); WL[V.length / 3] = wl; V.push(V[id], V[id + 1], V[id + 2]); UV.push(uo + dot3(q, e1) * ks, vv + dot3(q, e2) * ks); AX.push(lv, 99, fl, 0); } // own ring with planar UVs: sharing the side ring's bark UVs smeared the whole texture across the end face
     WL[V.length / 3] = wl; V.push(...tp); UV.push(uo, vv); AX.push(lv, 99, fl, 0);
     for (let i = 0; i < s; i++) ID.push(ci + i, ci + s, ci + (i + 1) % s);
    }
   }
  }
  const bg = new THREE.BufferGeometry(); bg.setAttribute('position', new THREE.Float32BufferAttribute(V, 3)); bg.setAttribute('uv', new THREE.Float32BufferAttribute(UV, 2)); bg.setIndex(ID); bg.computeVertexNormals();
  const Nn = bg.attributes.normal; for (const { v0, n, s } of rec) for (let k = 0; k <= n; k++) { const a = v0 + k * (s + 1), b = a + s, x = Nn.getX(a) + Nn.getX(b), y = Nn.getY(a) + Nn.getY(b), z = Nn.getZ(a) + Nn.getZ(b), l = Math.hypot(x, y, z) || 1; Nn.setXYZ(a, x / l, y / l, z / l); Nn.setXYZ(b, x / l, y / l, z / l); } // weld the u seam
  bg.computeBoundingBox(); bg.computeBoundingSphere();
  raw = { b: bg, l: lg, t: tg, d: dg, cl: CL, map, aux: Float32Array.from(AX), wl: Float32Array.from(WL, x => x ?? 9), r0: R0t, lumps, co }; treeCache.set(rk, raw);
  }
  const b = raw.b.clone(); b.userData.wl = raw.wl; const P = b.attributes.position, n = b.attributes.normal, A = raw.aux, R0 = raw.r0, c = new Float32Array(P.count * 3), r = mul(seed * 31 + 7), j = (a, z) => a + r() * (z - a), ln = createNoise3D(mul(seed + 3));
  // weathering "decals" in vertex colour: moss on the north/lower trunk and limb tops, lichen patches and spots, peeling bark (black scars on aspen), dark knots, grey dead wood, pale broken faces;
  // damp and darker near the ground; snow on up-facing bark and lodged in branch crotches
  const WE = cls >= 3 && twigs < 0, bc = base ? base.toArray() : [.45, .45, .45], mix = (x, y, f) => { for (let d = 0; d < 3; d++) x[d] += (y[d] - x[d]) * f; };
  const tw = WIND + (((Math.imul(seed + 5, 2654435761) >>> 0) / 4294967296) - .5) * .9, tsv = .5 + (((Math.imul(seed + 9, 2246822519) >>> 0) / 4294967296)), WCs = Math.cos(tw), WSs = Math.sin(tw), WB = sp === 'Aspen' || sp === 'Birch', WC = Math.cos(WIND), WS = Math.sin(WIND), LI = [.62, .66, .55], SPOT = [.74, .76, .7], MOSS = [.27, .32, .16], KNOT = [.1, .09, .08], DEAD = sp === 'Pine' ? [.3, .28, .26] : [.52, .51, .49], WOOD = [.62, .55, .44], PEEL = WB ? [.12, .11, .1] : sp === 'Pine' ? [.55, .33, .22] : [.5, .4, .3];
  for (let i = 0; i < P.count; i++) {
   const x = P.getX(i), y = P.getY(i), z = P.getZ(i), ny = n.getY(i), lv = A[i * 4], sb = A[i * 4 + 1], fl = A[i * 4 + 2], kn = A[i * 4 + 3], X = x / R0, Y = y / R0, Z = z / R0, col = bc.slice();
   if (!SCAN[sp]) mix(col, LI, sstep(.35, .75, ln(X / 3, Y / 6, Z / 3)) * .5);
   if (lv <= 2 && !SCAN[sp]) mix(col, SPOT, sstep(.62, .72, ln(X * 2 + 40, Y * 2, Z * 2)) * .7);
   if (lv <= 1 && !WB && !SCAN[sp]) mix(col, PEEL, sstep(.6, .68, ln(X / 1.5 + 17, Y * 1.6, Z / 1.5 - 9)) * .8);
   if (sp === 'Birch' && lv <= 1) mix(col, [.08, .075, .07], sstep(.56, .7, ln(X / 2 + 3, Y * 5, Z / 2 - 7)) * .9); // birch: dark horizontal lenticel dashes
   if (lv && WB) mix(col, [.17, .15, .14], [0, .3, .62, .88, .92][lv]); // only trunk and big limbs are white: thin aspen branches are grey-brown
   if (!lv && WB) mix(col, [.09, .085, .08], sstep(.15, .55, sstep(7, 1, Y + 3 * ln(X * 1.2, Y / 2, Z * 1.2)) + .25 * ln(X * 4, Y * 6, Z * 4)) * .95);
   const mm = (lv === 0 ? sstep(12, 0, Y) * (.5 - .5 * n.getZ(i)) : lv === 1 ? sstep(.2, .9, ny) * .6 : 0) * (.6 + .8 * (ln(X / 2 + 9, Y / 3, Z / 2 + 9) * .5 + .5));
   mix(col, MOSS, sstep(.35, .75, mm) * (WB ? .25 : BA[sp] ? .3 : .85)); mix(col, KNOT, kn * .8);
   if (BA[sp] && lv <= 1) {
    mix(col, LI, sstep(.45, .7, ln(X * .9 + 13, Y * .6, Z * .9)) * .4); // pale grey patches of crust lichen
    mix(col, SPOT, sstep(.64, .72, ln(X * 3 + 40, Y * 3, Z * 3)) * .5); // small pale lichen spots
   }
   if (HAB[sp] && !WB) { if (lv) mix(col, LI, sstep(.5, .7, ln(X * 1.2 + 5, Y * 1.2, Z * 1.2)) * .35); if (lv <= 2) mix(col, BA[sp] ? [.4, .4, .37] : [.3, .37, .2], sstep(-.1, .7, -n.getZ(i)) * (lv ? .45 : .3)); // crust lichen, algae on the north side
    if (lv <= 1) { const wt = Math.min(1, sstep(-.05, .45, ln(X / 1.6 + 3, Y / 14, Z / 1.6 - 4)) * (.35 + .25 * sstep(.2, -.6, ny)) + (!lv && (sp === 'Beech' || sp === 'Hornbeam') ? sstep(.25, .6, ln(X / .5 + 11, Y / 22, Z / .5 + 5)) * .5 : 0)); for (let d = 0; d < 3; d++) col[d] *= 1 - wt * .5; } else for (let d = 0; d < 3; d++) col[d] *= .6 + .14 * sstep(-.5, .6, ny); for (let d = 0; d < 3; d++) col[d] *= .86; } // wet dark stemflow streaks (+ narrow vertical ones down smooth beech/hornbeam trunks); limbs darker, damp undersides
   if (fl % 2) mix(col, DEAD, .6); if (fl >= 2) mix(col, WOOD, .9);
   if (WE && !(fl >= 2)) { const pl = sstep(.5, .66, ln(X / 1.2 + 31, Y * 1.3, Z / 1.2 - 17)), cr = sstep(.07, 0, Math.abs(ln(X * 1.5 + 5, Y / 5, Z * 1.5 - 8))) * (lv ? .5 : 1); mix(col, [.46, .45, .44], .75); mix(col, [.6, .56, .5], pl * .6 * (1 - cr)); mix(col, [.16, .15, .14], Math.max(cr * .85, sstep(.62, .7, ln(X * 2 - 9, Y * 2.4, Z * 2 + 4)) * .5)); } // weathered silver-grey: peeling flakes of paler wood, dark checks and cracks along the grain
   if (sp === 'Pine') { const f = lv ? [.52, .5, .5] : [.38, .35, .34], ao = lv ? .45 + .55 * Math.min(1, (sb < 99 ? sb : 60) / 60) : 1 - .45 * sstep(.8, 2.2, y); for (let d = 0; d < 3; d++) col[d] *= f[d] * ao; if (lv) mix(col, [.42, .47, .36], sstep(.5, .75, ln(X * 3 + 7, Y * 3, Z * 3)) * .35); else { mix(col, [.3, .29, .28], .3); mix(col, [.46, .5, .4], sstep(.55, .68, ln(X * 6 + 21, Y * 5, Z * 6 - 5)) * .25); /* small faint grey-green lichen; metre-wide pale blobs read as white smudges */ } } // limbs darker and lichened; trunk and inner limbs shaded inside the crown (vertex AO, raster and path traced)
   if (sp === 'Pine' && lv <= 1) { const m = .82 + .36 * sstep(-.6, .6, ln(X * 2.3 + 60, Y * 1.2, Z * 2.3)) + .1 * ln(X * .9 + 5, Y * 5, Z * .9 - 2) + .12 * (ln(X * 7, Y * 3.5, Z * 7) - .2) * (1 - .5 * lv); for (let d = 0; d < 3; d++) col[d] *= m; } // break the scan's vertical stripes: blotchy tone across, banding along, so no run repeats top to bottom
   const dk = (.6 + .4 * sstep(0, 4, Y)) * (lv || !(HAB[sp] || sp === 'Pine') ? 1 : .5 + .5 * sstep(0, 2 + ln(X / 4, 7, Z / 4), y)), w = Math.min(1, ((lv <= 2 ? sstep(.6, .93, ny) * .9 : sstep(.15, .7, ny)) * j(.6, 1) + (sb < 6 ? Math.exp(-sb / 2.5) * sstep(-.1, .5, ny) * 1.4 : 0) + (lv ? 0 : sstep(.25, .8, n.getX(i) * WCs + n.getZ(i) * WSs) * sstep(BA[sp] ? .05 : -.2, BA[sp] ? .5 : .3, ln(X / 2, Y / 5, Z / 2)) * sstep(1, 6, Y) * (BA[sp] ? .2 * tsv * (.2 + .8 * sstep(.3, .62, ln(X * 7 + 3, Y * 8, Z * 7))) * (.6 + .4 * sstep(.2, .7, ln(X * 19 - 5, Y * 21, Z * 19 + 8) * .5 + .5)) : .9 * (.12 + .88 * sstep(.22, .5, ln(X * 6 + 3, Y * 7, Z * 6 - 4) + .3 * ln(X * 19, Y * 21, Z * 19)))))) * snow * (sp === 'Pine' && lv ? .3 * sstep(-.3, .3, ln(X * 1.5 + 21, Y * 1.5, Z * 1.5)) : [1.2, 1, 1, .6, .45][lv])), ST = base ? 2.3 : 7; // vertex colour multiplies the scanned bark (~.4), so white needs > 1
   let w2 = w;
   if (!lv && snow > .02) { // trunk: patchy snow plastered on the windward side, and piled against the foot (higher to windward, broken by bare root lobes and bark)
    const wd = n.getX(i) * WCs + n.getZ(i) * WSs, pl = sstep(.15, .75, wd) * sstep(.05, .6, ln(X * 4 + 3, Y * 2.2, Z * 4 - 6) + .3 * ln(X * 13, Y * 9, Z * 13)) * sstep(.4, 1.8, y) * (1 - .5 * sstep(8, 16, y)) * .85,
     pile = sstep(.18 + .55 * sstep(-.2, .8, wd) - .1 * ln(X * 3, 0, Z * 3), .02, y) * sstep(-.45, .05, ln(X * 2.2 + 7, Y * .5, Z * 2.2 - 3) + .25 * ln(X * 8, Y * 4, Z * 8));
    w2 = Math.max(w, Math.min(1, Math.max(pl, pile) * Math.min(1, snow * 1.3)));
   }
   for (let d = 0; d < 3; d++) { const cv = col[d] * dk / (base ? 1 : .45); c[i * 3 + d] = cv + (ST - cv) * w2; }
  }
  b.setAttribute('color', new THREE.BufferAttribute(c, 3));
  let t = raw.t?.clone(); if (t) { const tn = t.attributes.normal, tp = t.attributes.position, tY = raw.b.boundingBox.max.y || 1, tc = new Float32Array(tn.count * 3); for (let i = 0; i < tn.count; i++) { const f = 1 + .15 * sstep(.45, .95, Math.abs(tn.getY(i))) * sstep(.2, .9, tp.getY(i) / tY) * Math.min(1, snow * 1.4) * j(.5, 1); const tn0 = TWIG[sp]?.tint ?? [.74, .76, .86]; tc.set(tn0.map(x => x * f), i * 3); } t.setAttribute('color', new THREE.BufferAttribute(tc, 3)); } // cool purplish grey (winter twigs, not olive leaf mass; value ~ wet bark), light frost on flat, exposed upper sprays (<= x1.15: crowns stay darker than the fog)
  let l = raw.l; if (l?.attributes.lf) { l = l.clone(); const F = l.attributes.lf, S1 = l.attributes.sn, UVl = l.attributes.uv, lc = new Float32Array(F.count * 3), hh = q => ((Math.imul(q + 1, 2654435761) >>> 0) / 4294967296); for (let i = 0; i < F.count; i++) { const c = F.getX(i), tp = F.getY(i), z = F.getZ(i), v = (sp === 'Pine' ? .2 + 1.3 * c ** 1.8 : .32 + 1.4 * c ** 1.6) * (.8 + .4 * z), br = sstep(.6, .3, c) * (.3 + .7 * ((z * 7.31) % 1)); lc.set([v * (.78 + .12 * tp + .5 * br), v * (1.18 + .1 * tp + .05 * br), v * (.9 - .05 * tp - .25 * br + (z < .25 ? .1 : 0))].map(x => Math.min(1.15, x)), i * 3); /* interior AO, older inner sprays browner, a few bluer */
   if (sp === 'Pine') { const q = i / CARDV | 0, i0 = q * CARDV, fp = Math.min(1, snow * 1.3) * S1.getX(i0) * (.3 + .7 * F.getY(i0 + 3)) * sstep(.12, .45, F.getX(i0)) * 1.5; UVl.setX(i, UVl.getX(i) * .5 + (hh(q) < fp ? .5 : 0)); } } // dusted half of the atlas for the exposed, up-facing outer sprays
   l.setAttribute('color', new THREE.BufferAttribute(lc, 3)); }
  // snow ridges: a lumpy crescent along the top of trunk and limbs (level <= 2), thickest on level stretches, thinning out where the branch steepens, merging into the bark at its edges
  let sg; if (snow > .05 && raw.cl.length) {
   const SV = [], SI = [], SU = [], NA = sp === 'Pine' ? 7 : 5;
   for (const { C, T, n: nk, lv: cLv } of sp === 'Pine' ? [] : raw.cl) {
    let row0 = -1;
    const NQ = cLv <= 1 ? 7 : NA;
    const lift = .012 + .5 * (BA[sp] ?? .018); // crest height needed to clear the bark relief
    for (let k = 0; k <= nk; k += nk > 10 && sp !== 'Pine' ? 2 : 1) { // long limbs: every other ring is plenty for a soft ridge
     const a = nrm3(add3(C[Math.min(k + 1, nk)], C[Math.max(k - 1, 0)], -1)), up = add3([0, 1, 0], a, -a[1]), ul = Math.hypot(...up), m = sstep(.75, .22, Math.abs(a[1])) * sstep(0, 3, k) * sstep(nk, nk - 4, k) * sstep(-.75, -.3, ln(C[k][0] * 1.3 + 7, C[k][1] * 1.3, C[k][2] * 1.3 - 5)) * (.25 + .75 * sstep(-.5, -.05, ln(C[k][0] * 6 + 11, C[k][1] * 6, C[k][2] * 6 - 3))); // tapered runs, wind-cleared gaps, broken into clumps by a finer noise
     if (ul < .05 || m <= 0) { row0 = -1; continue; }
     const u = up.map(x => x / ul), sd = cross3(a, u), off = .5 * ln(C[k][0] * 4 - 6, C[k][1] * 4, C[k][2] * 4 + 2), wid = .7 + .5 * (ln(C[k][0] * 2.2 + 4, C[k][1] * 2.2, C[k][2] * 2.2) * .5 + .5), th = Math.min(T[k] < .03 ? .055 : .16, T[k] * 1.6, snow * (.05 + 1.1 * T[k]) * (.55 + .9 * (ln(C[k][0] * 3, C[k][1] * 3, C[k][2] * 3) * .5 + .5)) * m), g = SV.length / 3;
     for (let q = 0; q < NQ; q++) { const ph = (q / (NQ - 1) * 2 - 1) * 1.1 * wid + off, d = add3(u.map(x => x * Math.cos(ph)), sd, Math.sin(ph)), rr = T[k] * .99 - .004 + (th + lift * sstep(.004, .03, th)) * Math.max(0, Math.cos(ph * 1.4)) ** .7; SV.push(...add3(C[k], d, rr)); } // edges sink into the bark: no lip, the cover thins out into the furrows
     if (row0 >= 0) for (let q = 0; q < NQ - 1; q++) SI.push(row0 + q, row0 + q + 1, g + q, row0 + q + 1, g + q + 1, g + q);
     row0 = g;
    }
   }
   for (const { C, T, n: nk, brk } of raw.cl) if (brk && T[nk] > .008) { // snow on a break: only where the stub points up (snow cannot sit on a sideways end), a thin ragged crust, ragged radius, drifted to the windward side, base following the slope of the break plane
    const c = add3(C[nk], nrm3(add3(C[nk], C[Math.max(nk - 1, 0)], -1)), -.2 * T[nk]), hc = Math.min(.06, .005 + T[nk] * .3) * Math.min(1, snow * 1.5) * j(.5, 1.1), ax = nrm3(add3(c, C[Math.max(nk - 1, 0)], -1)); if (ax[1] < .35 || hash2(c[0] * 31, c[2] * 17 + c[1]) < .4) continue; /* smaller, softer, and not every stub wears one; centred on the jagged end (pulled back ~.2 T), skirt sunk into it so it never hovers */
    const R = T[nk] * .95, g0 = SV.length / 3, NB = 14, nz = (i, q, f) => ln(c[0] * 11 + i * f, c[1] * 9 + q, c[2] * 9);
    for (let q = 0; q < 3; q++) for (let i = 0; i < NB; i++) { const an = i / NB * 6.2832, rr = R * [1, .86, .5][q] * (1 + .2 * nz(i, q, 1.9)), dx = Math.cos(an) * rr, dz = Math.sin(an) * rr, dr = .45 + .8 * Math.max(0, Math.cos(an - WIND)), hh = hc * [0, .6, .9][q] * (.55 + .5 * (nz(i, 5, 1.3) * .5 + .5)) * dr;
     SV.push(c[0] + dx, c[1] - T[nk] * (q ? .1 : .75) - Math.max(-.04, Math.min(.04, (ax[0] * dx + ax[2] * dz) / ax[1])) + hh, c[2] + dz); }
    SV.push(c[0] + R * .1, c[1] + hc * .75, c[2]); for (let q = 0; q < 2; q++) for (let i = 0; i < NB; i++) { const a = g0 + q * NB + i, b = g0 + q * NB + (i + 1) % NB; SI.push(a, a + NB, b, b, a + NB, b + NB); }
    for (let i = 0; i < NB; i++) SI.push(g0 + 2 * NB + i, g0 + 3 * NB, g0 + 2 * NB + (i + 1) % NB);
   }
   const WX = Math.cos(WIND), WZ = Math.sin(WIND), BP = (raw.lumps ?? []).filter(b => !b.sp).flat().sort((a, b) => a[1] - b[1]), shf = (x, y, z) => { let lo = 0, hi = BP.length, m = 0; while (lo < hi) { const md = lo + hi >> 1; BP[md][1] <= y + .05 ? lo = md + 1 : hi = md; } for (let i = lo; i < BP.length && BP[i][1] < y + 3.5; i++) { const q = BP[i]; m = Math.max(m, (1 - Math.hypot(q[0] - x, q[2] - z) / q[6]) * (1 - (q[1] - y) / 4)); } return m; }; // shelter: boughs up to 3.5 m above
   // bough pillows (Norway spruce after snowfall): a thick rounded pillow on the top of each bough, heavier on its outer half, rolling over the sides and slumping over the tip in heavy
   // snow, pinching into separate clumps in light snow; small clumps on the side shoots. ov: overhang share, grows with the snow
   const ov = .3 + .5 * snow, PL = [], fillU = () => { while (SU.length / 2 < SV.length / 3) { const i = SU.length / 2; SU.push(SV[i * 3] * TS, SV[i * 3 + 2] * TS); } };
   // snow caught in the needle tufts (spruce after a fall, as photographed): lumpy clumps of every size sit where the sprays are densest, at the tips of the branchlets and along the boughs, half buried
   // in the needles that stand out of them; the rest of the sprays carry a fine dusting (the dusted half of the atlas, frostTex). No continuous pillows: those read as cotton balls and paper chips
   const tH = raw.b.boundingBox.max.y || 1, sc = Math.min(1, snow * 1.3), LO1 = { P: [], I: [], U: [] }, LO2 = { P: [], I: [], U: [] }, SO = { P: SV, I: SI }
   const put = (p, d, a, b, c) => { const ph = r() * 50, k1 = hash2(ph, 1.3), k2 = hash2(ph, 7.1); a *= .55 + 1.1 * k1; b *= .65 + .9 * k2; c *= .5 + 1.0 * hash2(ph, 3.9); /* every clump its own size and aspect (hash of ph, no extra draws) */ tuft(SO, ln, p, d, a, b, c, ph, 1); if (a > .045) tuft(LO1, ln, p, d, a, b, c, ph, 0); if (a > .09) tuft(LO2, ln, p, d, a, b, c, ph, 0) }
   for (const L of raw.lumps ?? []) {
    if (L.sp) { /* branchlet arc: samples f .1 .9; clumps at its outer half, where the card sprays are */
     for (const [x, y, z, tx, ty, tz, S, f] of L) {
      if (f < .45) continue
      const ex = (1 - shf(x, y, z) * 1.1) * sstep(.85, .35, Math.abs(ty)) * (1 - .4 * sstep(.8, 1, y / tH)), g = sstep(-.35, .25, ln(x * 2.2 + 4, y * 2.2, z * 2.2)), wv = .85 + .3 * Math.max(0, (x * WX + z * WZ) / (Math.hypot(x, z) || 1))
      if (r() > ex * sc * (.3 + .9 * g) * wv * (.5 + f * .8)) continue
      const s0 = Math.min(.07, S * (.25 + .55 * r() ** 1.5) * (.5 + .5 * sc))
      put([x, y + s0 * .22, z], [tx, ty, tz], s0 * (1 + .4 * r()), s0 * (.7 + .3 * r()), s0 * (.7 + .3 * r()))
     }
    } else { /* bough: rows every ~10 cm; a few tufts along the top of the exposed ones, rarely a big drift where the whole shelf is loaded */
     const hb = HZ(L[0][0] * 9.1, L[0][2] * 5.3, L[0][1] * 3.7), bf = (hb < .2 ? .12 : .35 + 1.35 * hb) * (.7 + .6 * (ln(L[0][0] * 3 + 4, L[0][1], L[0][2] * 3) * .5 + .5)) /* uneven load: some boughs stay bare, some carry a heavy shelf */
     for (const [x, y, z, dx, dy, dz, w, t, dr, rr] of L) {
      const dl = Math.hypot(dx, dy, dz) || 1, ex = (1 - shf(x, y, z) * 1.1) * sstep(.8, .4, Math.abs(dy / dl)) * (.5 + .5 * sstep(.05, .5, t)) * (1 - .5 * sstep(.8, .97, y / tH)), g = sstep(-.3, .3, ln(x * 3 + 7, y * 3, z * 3 - 2))
      if (ex < .15 || r() > ex * sc * bf * (.35 + .9 * g)) continue
      const big = r() < .05 * sc * ex, s0 = big ? Math.min(.11, w * (.4 + .4 * r())) : Math.min(.06, w * (.12 + .3 * r() ** 1.4) + .012)
      put([x, y + rr + s0 * .12, z], [dx, dy, dz], s0 * (big ? 2 : 1.1) * (1 + .6 * g), s0 * (big ? 1 : .8), s0 * (big ? .85 : .8))
     }
    }
   }
   fillU()
   const LO = [LO1, LO2]
   if (HAB[sp] || sp === 'Pine') { const g0 = SV.length / 3, NA = 16, h0 = Math.min(.18, .05 + R0 * .7) * Math.min(1, snow * 1.6) * j(.7, 1.2), wd = (r(), WIND); // snow banked on the windward side of the foot, a long low tail; leeward the dark wet foot and root flare stay bare
    for (let q = 0; q <= 4; q++) { const u = q / 4; for (let i = 0; i < NA; i++) { const a = i / NA * 6.283, ca = Math.cos(a - wd), w = .12 + .88 * Math.max(0, ca) ** 1.5, rd = R0 * (1.05 + u * (1.6 + 2.2 * w)) + u * (.08 + .3 * w), x = Math.cos(a) * rd, z = Math.sin(a) * rd; SV.push(x, .04 + h0 * (1 - u) ** 1.8 * w * (1 + .4 * ln(x * 4 + 9, 1, z * 4)), z); }
     if (q) for (let i = 0; i < NA; i++) { const a = g0 + (q - 1) * NA + i, b = g0 + (q - 1) * NA + (i + 1) % NA; SI.push(a, b, a + NA, b, b + NA, a + NA); } }
    // snow well: all the way round the foot a low rim of displaced snow sits outside the root flare with a dip between it and the bark (where the trunk's contact shadow falls); no extra r() draws
    const g1 = SV.length / 3, NW = 28, hw = (.022 + R0 * .22) * Math.min(1, snow * 1.6), PR = [[1.1, -.02], [1.7, .25], [2.5, 1], [3.2, .6], [4.2, .05]];
    for (const [rm, hm] of PR) for (let i = 0; i < NW; i++) { const a = i / NW * 6.283, n1 = ln(Math.cos(a) * 3 + 21, rm, Math.sin(a) * 3), rd = R0 * rm * (1 + .4 * n1 + .2 * ln(Math.cos(a) * 9 + 5, rm * 2, Math.sin(a) * 9)) + .02 * rm, x = Math.cos(a) * rd, z = Math.sin(a) * rd, n2 = ln(Math.cos(a) * 6 + 40, rm * 3, Math.sin(a) * 6); SV.push(x, hm < 0 ? hm * .5 : .02 + hw * hm * Math.max(.1, .6 + .8 * n1 + .6 * n2) * (.45 + .55 * Math.max(0, Math.cos(a - wd) * .5 + .5)), z); } // broken ring: ragged radius and height, thin on the lee side
    for (let q = 0; q < PR.length - 1; q++) for (let i = 0; i < NW; i++) { const a = g1 + q * NW + i, b = g1 + q * NW + (i + 1) % NW; SI.push(a, b, a + NW, b, b + NW, a + NW); }
   }
   fillU();
   const mk = (P, I, U) => { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(U, 2)); g.setIndex(I); g.computeVertexNormals(); const N = g.attributes.normal, CC = new Float32Array(N.count * 3); for (let i = 0; i < N.count; i++) { const k = ((sp === 'Pine' ? .5 : .62) + (sp === 'Pine' ? .5 : .38) * sstep(-.5, .5, N.getY(i))) * (.93 + .07 * ln(P[i * 3] * 6, P[i * 3 + 1] * 6, P[i * 3 + 2] * 6)); CC.set(sp === 'Pine' ? [k * .93, k * .96, k] : [k * .96, k * .975, k], i * 3); } g.setAttribute('color', new THREE.BufferAttribute(CC, 3)); return g; }; /* shade by facing: soft cool underside, bright top (path tracer reads it as albedo) */
   if (SI.length) { sg = mk(SV, SI, SU); if (LO1.I.length) sg.userData.lo = LO.map(o => mk(o.P, o.I, o.U)); } // lo: editor LOD 1/2 pillows
  }
  v = { ...raw, b, t, s: sg, l }; treeCache.set(k, v);
 }
 return v;
}
export const WIND = .52; // one prevailing wind (rad, as the terrain drifts): plastered trunk snow and the foot bank on its side for every tree
let DLT; export const dryLeafTex = () => DLT ??= (() => { // 2x2 atlas of curled dead leaves (tan, brown-veined, base at the bottom of each cell)
 const N = 256, c = Object.assign(document.createElement('canvas'), { width: N, height: N }), x = c.getContext('2d'), r = mul(4242);
 for (let q = 0; q < 4; q++) { const cx = (q & 1) * N / 2 + N / 4, by = (q >> 1) * N / 2, H = N / 2, Wd = H * (.28 + r() * .12), sh = [[.62, .5, .38], [.7, .55, .4], [.55, .42, .3], [.66, .58, .44]][q];
  x.save(); x.beginPath(); x.moveTo(cx, by + H * .04); for (let k = 0; k <= 20; k++) { const t = k / 20, w = Math.sin(Math.PI * t ** .8) * Wd * (1 + .12 * Math.sin(t * 40) * (q === 2 ? 2 : 1)); x.lineTo(cx - w, by + H * (.04 + .9 * t)); } for (let k = 20; k >= 0; k--) { const t = k / 20, w = Math.sin(Math.PI * t ** .8) * Wd * (1 + .12 * Math.sin(t * 40 + 1) * (q === 2 ? 2 : 1)); x.lineTo(cx + w, by + H * (.04 + .9 * t)); } x.closePath(); x.clip();
  const g = x.createLinearGradient(cx - Wd, 0, cx + Wd, 0); g.addColorStop(0, `rgb(${sh.map(v => v * 180 | 0)})`); g.addColorStop(.5, `rgb(${sh.map(v => v * 255 | 0)})`); g.addColorStop(1, `rgb(${sh.map(v => v * 150 | 0)})`); x.fillStyle = g; x.fillRect(cx - Wd, by, 2 * Wd, H);
  x.strokeStyle = `rgba(70,45,25,.55)`; x.lineWidth = 2; x.beginPath(); x.moveTo(cx, by + H * .02); x.lineTo(cx, by + H * .94); for (let k = 1; k < 7; k++) { const y = by + H * (.1 + k * .12); x.moveTo(cx, y); x.lineTo(cx - Wd * .8, y - H * .08); x.moveTo(cx, y); x.lineTo(cx + Wd * .8, y - H * .08); } x.lineWidth = 1; x.stroke();
  for (let k = 0; k < 30; k++) { x.fillStyle = `rgba(60,38,20,${.1 + r() * .25})`; x.beginPath(); x.arc(cx + (r() - .5) * 2 * Wd, by + r() * H, 1 + r() * 4, 0, 6.283); x.fill(); } x.restore(); }
 const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t;
})();
// procedural oak / ash bark: one tileable height field (a torus in 4D simplex noise, so it wraps around the trunk and along the tile) feeds the albedo, the normal map and the trunk displacement.
// Warped ridged octaves, stretched along the trunk, give deep furrows (oak) or sheared diamond fissured plates (ash); the tile is 3 girths tall so it never reads as a repeat
const BP = {}; // round 6: every species wears a scanned bark; the procedural field read as streaks (spruce) and camo worms (oak/ash) up close
const BPX = { Oak: { f: 1, sh: 0, lo: .22, hi: .9, c0: [40, 35, 31], c1: [122, 108, 96] }, Ash: { f: 1.35, sh: 2, lo: .15, hi: .88, c0: [44, 41, 38], c1: [132, 124, 114] }, Pine: { f: 2.4, sh: 3, lo: .15, hi: .88, c0: [50, 43, 38], c1: [134, 118, 104] } }; // kept for a later retry
const BW = 768;
const BH = 2304; // 3:1 tile, 2.25x the texels: ~2.6 mm/texel on a 2 m girth, so the small plates and crevices resolve
// octave: [rings around, rings along the 3-girth tile, weight]. Along = 1.2x around, so a feature is only ~2.5x longer than wide in the world (the old 5-8x streaked it); the last octave is ~2 cm plates on a 2 m girth
const OCT = [[.55, .66, 1], [1.2, 1.5, .55], [2.6, 3.2, .42], [5.5, 6.6, .34], [11, 13, .12]];
let BNZ;
const barkNoise = () => BNZ ??= [11, 23, 37, 51, 67, 83].map(s => createNoise4D(mul(s)));
// barkH: bark height 0 (furrow floor) .. 1 (ridge top); u around, v along (both period 1); no = octaves (the geometry takes 2, the texture all 4)
const barkH = (sp, u, v, no = 5) => {
 const q = BP[sp];
 const n = barkNoise();
 const TP = 6.283185;
 const vs = v + q.sh * u;
 const wr = .09 * n[4](Math.cos(u * TP) * .5, Math.sin(u * TP) * .5, Math.cos(vs * TP) * .35, Math.sin(vs * TP) * .35); // domain warp: furrows wander and split
 const wa = (u + wr) * TP;
 const wb = (vs + wr * .6) * TP;
 let s = 0;
 let t = 0;
 for (let o = 0; o < no; o++) {
  const [ru, rv, w] = OCT[o];
  const rr = ru * q.f;
  const e = 1 - Math.abs(n[o < 4 ? o : 5](Math.cos(wa) * rr, Math.sin(wa) * rr, Math.cos(wb) * rv, Math.sin(wb) * rv));
  s += w * e ** 3;
  t += w;
 }
 let h = Math.min(1, Math.max(0, (s / t - q.lo) / (q.hi - q.lo)));
 if (no > 2) h *= 1 - (sp === 'Pine' ? .85 : .7) * sstep(.88, .96, 1 - Math.abs(n[1](Math.cos(wa) * .8 + 3, Math.sin(wa) * .8, Math.cos(wb) * (sp === 'Pine' ? 5 : 3.5), Math.sin(wb) * (sp === 'Pine' ? 5 : 3.5)))); // horizontal cracks cut the plates (all species) // transverse breaks across the plates: bark does not run in unbroken vertical streaks
 return h; // lo..hi = the 2nd..98th percentile of the raw ridged sum, so the height spans 0..1 (the old fixed .08/.35 clamped 87% of it to 1: a flat plateau)
};
const BTX = {};
const BA = { Oak: .06, Ash: .045, Pine: .035 }; // furrow depth (m) the trunk silhouette carries, capped by the limb radius
const procBark = sp => BTX[sp] ??= (() => {
 const q = BP[sp];
 const H = new Float32Array(BW * BH);
 const D = new Uint8Array(BW * BH * 4);
 const N = new Uint8Array(BW * BH * 4);
 const AR = new Uint8Array(BW * BH * 4); // R = ao, G = roughness (plates dry and rough, crevices wet and smoother)
 const tn = barkNoise()[3];
 for (let y = 0; y < BH; y++) for (let x = 0; x < BW; x++) H[y * BW + x] = barkH(sp, x / BW, y / BH);
 for (let y = 0; y < BH; y++) {
  for (let x = 0; x < BW; x++) {
   const i = y * BW + x;
   const h = H[i];
   const gr = hash2(x * .731, y * 1.17), ca = sstep(.1, .62, h) ** 1.3 * (.85 + .3 * gr); // wide dark crevices, bright plates // deep dark crevices, plates with per-texel grain
   const tone = (.78 + .44 * (tn(Math.cos(x / BW * 6.283) * .8, Math.sin(x / BW * 6.283) * .8, Math.cos(y / BH * 6.283) * .6, Math.sin(y / BH * 6.283) * .6) * .5 + .5)) * (sp === 'Pine' ? .82 + .36 * (barkNoise()[5](Math.cos(x / BW * 6.283) * 2.2, Math.sin(x / BW * 6.283) * 2.2, Math.cos(y / BH * 6.283) * 3, Math.sin(y / BH * 6.283) * 3) * .5 + .5) : 1);
   const dx = (H[y * BW + (x + 1) % BW] - H[y * BW + (x + BW - 1) % BW]) * 26 + (gr - .5) * .25;
   const dy = (H[((y + 1) % BH) * BW + x] - H[((y + BH - 1) % BH) * BW + x]) * 26 + (hash2(y * .53, x * 1.31) - .5) * .25; // row y runs along +v (up)
   const l = Math.hypot(dx, dy, 1);
   const ch = barkNoise()[4](Math.cos(x / BW * 6.283) * 1.3, Math.sin(x / BW * 6.283) * 1.3, Math.cos(y / BH * 6.283) * 2, Math.sin(y / BH * 6.283) * 2) * .5 + .5, li = sstep(.64, .78, ch) * sstep(.25, .6, h) * (sp === 'Pine' ? .5 : 1); // lichen: pale grey-green crusts on the ridges, patchy
   const cu = x / BW * 6.283, cv = y / BH * 6.283, P1 = barkNoise()[5](Math.cos(cu) * .7 + 5, Math.sin(cu) * .7, Math.cos(cv) * 1.1, Math.sin(cv) * 1.1) * .5 + .5, P2 = barkNoise()[2](Math.cos(cu) * 1.1, Math.sin(cu) * 1.1 + 9, Math.cos(cv) * 1.8, Math.sin(cv) * 1.8) * .5 + .5;
   const wet = sstep(.55, .78, P1), gry = sstep(.58, .8, P2) * sstep(.2, .6, h); // large patches: dark wet bands, pale grey weathered blotches on the plates
   const tm = (1 - .5 * wet) * (1 + .22 * gry);
   for (let d = 0; d < 3; d++) D[i * 4 + d] = Math.min(255, ((q.c0[d] + (q.c1[d] - q.c0[d]) * ca) * tone * tm) * (1 - li) + li * [124, 134, 112][d] * (.8 + .4 * gr));
   AR[i * 4] = 255 * (.35 + .65 * sstep(0, .5, h)); AR[i * 4 + 1] = 255 * Math.min(1, (.6 + .4 * sstep(.05, .6, h) - .22 * wet) * (.95 + .1 * gr)); AR[i * 4 + 2] = 0; AR[i * 4 + 3] = 255;
   N[i * 4] = 127.5 - dx / l * 127.5;
   N[i * 4 + 1] = 127.5 - dy / l * 127.5;
   N[i * 4 + 2] = 127.5 + 127.5 / l;
   D[i * 4 + 3] = 255;
   N[i * 4 + 3] = 255;
  }
 }
 const T = (data, srgb) => {
  const t = new THREE.DataTexture(data, BW, BH, THREE.RGBAFormat);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(1, RY[sp]);
  t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  t.generateMipmaps = true;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.magFilter = THREE.LinearFilter;
  t.anisotropy = 8;
  t.needsUpdate = true;
  return t;
 };
 return { c: T(D, 1), n: T(N, 0), a: T(AR, 0), s: 2 };
})();
export const SCAN = { Ash: 'bark_brown_02', Oak: 'bark_brown_02', Pine: 'pine_bark', Alder: 'alder_bark', Hornbeam: 'hornbeam_bark' }, SCANA = { Alder: 1, Hornbeam: 1 }, RY = { Alder: .35, Hornbeam: .21, Oak: .25, Ash: .25, Pine: .25 }, SCANT = {}, HGT = {}, scanBark = sp => BP[sp] ? procBark(sp) : SCAN[sp] && (SCANT[sp] ??= (() => {
 const L = (ch, srgb) => { const t = new THREE.TextureLoader().load(`${AS}textures/${SCAN[sp]}_${ch}_1k.jpg`); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(1, RY[sp] ?? .7); t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace; return t; };
 return { c: L('diff', 1), n: L('nor_gl'), a: (SCANA[sp] || sp === 'Pine') && L('arm'), s: 1.3 }; // Pine (a spruce) wears the fir scan, arm = ao/roughness (its B is empty, so no HGT height)
})());
for (const sp of Object.keys(BP)) HGT[sp] = (u, v) => barkH(sp, u, v * RY[sp], sp === 'Pine' ? 2 : 3);
