/*
 * tree/trunk - the trunk curve (level 0) from the origin, plus optional co-dominant leaders (deliquescent forks).
 * Excurrent (spruce): near straight, slight one-way sweep, small leader kink (growConifer trunk). Decurrent (oak): looser wander and a lean, splitting at forkHeight.
 * stems: chance of a second stem from the root collar (growBroad: now and then a trunk has a twin, 7-18 deg off the vertical, .55-.85 of the height; a coppiced alder / hornbeam does it often).
 * Writes attrs height (tree height, m) on every curve.
 */
import { defineNode, num, int } from '../../core/define.js';
import { T } from '../../core/types.js';
import { Y, jit, growWalk, fromList } from '../../lib/curves.js';
import { add3, nrm3, sstep, D2R, mul } from '../../../lib/util.js';

export default defineNode({
 id: 'tree.trunk',
 title: 'Trunk',
 domain: 'tree',
 version: 1,
 cost: 'fast',
 inputs: {
  height: num(16, { min: 0.5, max: 60, unit: 'm' }),
  segment: num(0.3, { min: 0.05, max: 1, unit: 'm' }),
  wander: num(0.012, { min: 0, max: 0.2, step: 0.001 }),
  up: num(0.04, { min: 0, max: 0.2, step: 0.001 }),
  sweep: num(0.025, { min: 0, max: 0.2, step: 0.001 }),
  topBend: num(0.08, { min: 0, max: 0.3, step: 0.001 }),
  lean: num(0, { min: 0, max: 0.5 }),
  leaders: int(0, { min: 0, max: 6 }),
  forkHeight: num(0.45, { min: 0.15, max: 0.9 }),
  forkAngle: num(36, { min: 5, max: 70, unit: '°' }),
  leaderBend: num(0, { min: 0, max: 1, step: 0.01 }),
  leaderKink: num(0, { min: 0, max: 0.4, step: 0.01 }) /* random turn per segment that carries on (a wood limb's bends); 0 = the old smooth leaders */,
  leaderStagger: num(0, { min: 0, max: 1, step: 0.05 }) /* 0 = leaders leave together near the fork; up to 1 they leave at heights down the trunk, with uneven lengths and directions (an old tree, not a Y) */,
  leaderWander: num(0.04, { min: 0, max: 0.5, step: 0.01 }) /* random bend per segment of the leaders: 0.04 near straight, 0.2+ crooked (the gnarled veteran) */,
  stems: num(0, { min: 0, max: 1, step: 0.01 })
 },
 outputs: { curves: T.Curves },
 run(i, ctx) {
  const r = ctx.rng;
  const H = Math.max(i.height, 0.1);
  const forkH = i.leaders > 0 ? H * i.forkHeight * jit(r, 0.9, 1.1) : H;
  const nT = Math.max(16, Math.round(forkH / i.segment));
  const bd = [jit(r, -1, 1), 0, jit(r, -1, 1)];
  const bt = jit(r, 0.5, 1.5) * i.topBend;
  const lean = [jit(r, -1, 1) * i.lean, 0, jit(r, -1, 1) * i.lean];
  const sw = [r() - 0.5, r() - 0.5];
  const ph = [r() * 6.283, r() * 6.283];
  let d = nrm3([jit(r, -0.02, 0.02), 1, jit(r, -0.02, 0.02)]);
  const tp = [[0, 0, 0]];
  for (let k = 0; k < nT; k++) {
   d = nrm3(add3(add3(add3(add3(d, [jit(r, -1, 1), 0, jit(r, -1, 1)], i.wander), Y, i.up), bd, k > nT * 0.92 ? bt : 0), lean, 1 / nT));
   tp.push(add3(tp[k], d, forkH / nT));
  }
  /* a slight one-way sweep and a small leader kink: stems are near straight, a wave along the height reads as a wiggly trunk */
  for (const p of tp) {
   const y = p[1];
   const e = sstep(0, 2.5, y);
   const kk = sstep(0.8 * H, H, y);
   p[0] += e * sw[0] * H * i.sweep * (y / H) ** 1.6 + kk * Math.sin(y * 7 + ph[0]) * 0.03;
   p[2] += e * sw[1] * H * i.sweep * (y / H) ** 1.6 + kk * Math.sin(y * 8 + ph[1]) * 0.03;
  }
  const curves = [{ pts: tp, par: -1, t: 0 }];
  if (i.leaders > 0) {
   const a0 = r() * 6.283;
   for (let q = 0; q < i.leaders; q++) {
    const a = (q ? i.forkAngle + jit(r, -8, 16) : jit(r, 3, 14)) * D2R;
    const sg = i.leaderStagger ?? 0;
    const az = a0 + (q * 6.283) / i.leaders + jit(r, -0.9 - sg, 0.9 + sg);
    const tf = q ? 1 - jit(r, 0.04, 0.3 + sg * 0.45) : 1;
    const len = ((H - forkH * tf) * (q ? jit(r, 0.55 - sg * 0.3, 0.92) : jit(r, 0.92, 1.05))) / Math.cos(a);
    const k = Math.min(tp.length - 1, Math.round(tf * (tp.length - 1)));
    const pts = growWalk(r, tp[k], [Math.sin(a) * Math.cos(az), Math.cos(a), Math.sin(a) * Math.sin(az)], Math.max(len, 0.3), { seg: i.segment * 1.2, momentum: 0.8, wander: i.leaderWander ?? 0.04, gravity: 0.01, kink: i.leaderKink ?? 0 });
    /* a leader curves outward like an open crown: the far end shifts out along its fork azimuth by leaderBend of its length (quadratic, the base stays) */
    if (q && i.leaderBend > 0) {
     const L = pts.length - 1;
     for (let j = 1; j <= L; j++) {
      const o = i.leaderBend * len * (j / L) ** 2;
      pts[j][0] += Math.cos(az) * o;
      pts[j][2] += Math.sin(az) * o;
     }
    }
    curves.push({ pts, par: 0, t: tf });
   }
  }
  /* a second stem from the root collar: own rng, so the main trunk keeps its seed */
  if (i.stems > 0) {
   const q = mul((ctx.seed | 0) * 4099 + 17);
   if (q() < i.stems) {
    const a = jit(q, 7, 18) * D2R;
    const az = q() * 6.283;
    const o = H / 80;
    const len = H * jit(q, 0.55, 0.85);
    const pts = growWalk(q, [Math.cos(az) * o, 0, Math.sin(az) * o], [Math.sin(a) * Math.cos(az), Math.cos(a), Math.sin(a) * Math.sin(az)], len, { seg: i.segment, momentum: 0.8, wander: i.wander, gravity: 0.01 });
    curves.push({ pts, par: -1, t: 0, stem: true });
   }
  }
  const list = curves.map((c, ci) => ({ pts: c.pts, rr: c.pts.map(() => 0), par: c.par, t: c.t, at: { level: ci && !c.stem ? 1 : 0, age: 0, height: H }, pa: {} }));
  return { curves: fromList(list) };
 },
 examples: [{ params: { leaders: 3 }, expect: o => (o.curves.count === 4 ? true : 'expected trunk + 3 leaders') }]
});
