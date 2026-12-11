/*
 * wind-check - L8 wind loop (plain Node, no browser). Run alone (node tools/graph/wind-check.mjs) or from graph-check.mjs.
 * Builds a synthetic tree in the format treeGeo returns (bark tubes with wl + aux, twig cards), bakes it with src/graph/lib/windbake.js and sways it with
 * src/graph/lib/windfn.js swayDisp() (the JS twin of the TSL node in src/graph/sinks/windsway.js).
 *   - sway 0 gives exactly zero displacement
 *   - no NaN / Infinity over 60 s at 30 Hz, bounded displacement per frame
 *   - trunk tip within 2% of the tree height (also at the strongest wind setting)
 *   - twigs move more than limbs; thick limbs stiffer than thin ones (r^4); chain pivots: a level-2 branch rides on its level-1 limb's pivot
 *   - the wind signal does not repeat within 20 s
 */
import { pathToFileURL } from 'node:url';
import { join } from 'node:path';
import { rootDir } from './loadNodes.mjs';

const imp = p => import(pathToFileURL(join(rootDir, p)).href);

/* ---- synthetic tree ---- */
function makeTree() {
 const P = [];
 const I = [];
 const WL = [];
 const AX = [];
 const cards = { P: [], I: [] };
 let hash = 0;
 const tube = (pts, rad, level, cont, S = 6) => {
  const v0 = P.length / 3;
  const wl = level + (((hash++ * 2654435761) >>> 0) / 4294967296) * 0.999;
  let s = 0;
  for (let k = 0; k < pts.length; k++) {
   if (k) s += Math.hypot(pts[k][0] - pts[k - 1][0], pts[k][1] - pts[k - 1][1], pts[k][2] - pts[k - 1][2]);
   const q = pts[Math.min(k + 1, pts.length - 1)].map((x, d) => x - pts[Math.max(k - 1, 0)][d]);
   const ql = Math.hypot(...q);
   const ax = q.map(x => x / ql);
   const up = Math.abs(ax[1]) > 0.9 ? [1, 0, 0] : [0, 1, 0];
   const e1 = [ax[1] * up[2] - ax[2] * up[1], ax[2] * up[0] - ax[0] * up[2], ax[0] * up[1] - ax[1] * up[0]];
   const e1l = Math.hypot(...e1);
   const f1 = e1.map(x => x / e1l);
   const f2 = [ax[1] * f1[2] - ax[2] * f1[1], ax[2] * f1[0] - ax[0] * f1[2], ax[0] * f1[1] - ax[1] * f1[0]];
   for (let i = 0; i <= S; i++) {
    const a = (i / S) * Math.PI * 2;
    for (let d = 0; d < 3; d++) P.push(pts[k][d] + (Math.cos(a) * f1[d] + Math.sin(a) * f2[d]) * rad[k]);
    WL.push(wl);
    AX.push(level, level && !cont ? s / rad[0] : 99, 0, 0);
   }
  }
  for (let k = 0; k < pts.length - 1; k++)
   for (let i = 0; i < S; i++) {
    const a = v0 + k * (S + 1) + i;
    const b = a + S + 1;
    I.push(a, b, a + 1, a + 1, b, b + 1);
   }
 };
 const line = (a, b, m) => Array.from({ length: m }, (_, k) => a.map((x, d) => x + ((b[d] - x) * k) / (m - 1)));
 const taper = (r0, r1, m) => Array.from({ length: m }, (_, k) => r0 + ((r1 - r0) * k) / (m - 1));
 const H = 20;
 tube(line([0, -0.3, 0], [0, H, 0], 24), taper(0.3, 0.04, 24), 0, false, 8);
 let limbs = 0;
 for (let l = 0; l < 8; l++) {
  const y = 6 + l * 1.6;
  const a = l * 2.4;
  const dir = [Math.cos(a), 0.25, Math.sin(a)];
  const rt = 0.3 - ((0.26 * (y + 0.3)) / H);
  const b0 = [dir[0] * rt * 0.7, y, dir[2] * rt * 0.7];
  const e0 = b0.map((x, d) => x + dir[d] * 4);
  tube(line(b0, e0, 10), taper(0.08, 0.02, 10), 1, false);
  limbs++;
  for (let c = 0; c < 3; c++) {
   const t = 0.35 + c * 0.25;
   const b1 = b0.map((x, d) => x + (e0[d] - x) * t);
   const a1 = a + (c - 1) * 1.1;
   const e1 = [b1[0] + Math.cos(a1) * 1.5, b1[1] + 0.5, b1[2] + Math.sin(a1) * 1.5];
   tube(line(b1, e1, 6), taper(0.02, 0.008, 6), 2, false, 5);
   for (let w = 0; w < 3; w++) {
    const b2 = b1.map((x, d) => x + (e1[d] - x) * (0.4 + w * 0.25));
    const a2 = a1 + (w - 1) * 0.9;
    const e2 = [b2[0] + Math.cos(a2) * 0.5, b2[1] + 0.15, b2[2] + Math.sin(a2) * 0.5];
    tube(line(b2, e2, 4), taper(0.006, 0.002, 4), 3, false, 4);
    const c0 = cards.P.length / 3;
    cards.P.push(e2[0] - 0.1, e2[1], e2[2], e2[0] + 0.1, e2[1], e2[2], e2[0] + 0.1, e2[1] + 0.3, e2[2], e2[0] - 0.1, e2[1] + 0.3, e2[2]);
    cards.I.push(c0, c0 + 1, c0 + 2, c0, c0 + 2, c0 + 3);
   }
  }
 }
 return { position: Float32Array.from(P), index: Uint32Array.from(I), wl: Float32Array.from(WL), aux: Float32Array.from(AX), cards: { position: Float32Array.from(cards.P), index: Uint32Array.from(cards.I) }, H, limbs };
}

export async function windCheck(ok, fail) {
 const { SWAY, WIND_DEFAULT, swayDisp, windSig, windMask } = await imp('src/graph/lib/windfn.js');
 const { bakeBark, bakeAttrs, bakeCards, WIND_STRIDE, stiffness } = await imp('src/graph/lib/windbake.js');
 const tree = makeTree();
 const t0 = performance.now();
 const bark = bakeBark(tree);
 const card = bakeCards(tree.cards, bark);
 const ms = performance.now() - t0;
 ok(ms < 3000, `wind bake took ${ms.toFixed(0)} ms`);
 ok(card.orphans === 0, `wind bake: ${card.orphans} cards found no host tube`);
 ok(bark.tubes.length === 1 + tree.limbs * (1 + 3 + 9), `wind bake: expected ${1 + tree.limbs * 13} tubes, got ${bark.tubes.length}`);

 const rec = (data, v) => {
  const o = v * WIND_STRIDE;
  return { piv: data.subarray(o, o + 12), flex: data.subarray(o + 12, o + 16), level: data[o + 16], H: data[o + 17], flutter: data[o + 18], flutPhase: data[o + 19] };
 };
 const P = tree.position;
 const verts = [];
 for (let v = 0; v < bark.n; v += 7) verts.push({ x: P[v * 3], y: P[v * 3 + 1], z: P[v * 3 + 2], ...rec(bark.data, v), v });
 const cp = tree.cards.position;
 for (let v = 0; v < card.n; v++) verts.push({ x: cp[v * 3], y: cp[v * 3 + 1], z: cp[v * 3 + 2], ...rec(card.data, v), card: true });

 /* bake structure */
 const trunk = verts.filter(a => a.level === 0 && !a.card);
 ok(trunk.length > 20 && trunk.every(a => a.flex.every(f => f === 0)), 'bake: trunk vertices must have no limb flex');
 const lvl = n => verts.filter(a => a.level === n && !a.card);
 const meanFlex = (arr, k) => arr.reduce((s, a) => s + a.flex[k], 0) / arr.length;
 ok(meanFlex(lvl(1), 0) < meanFlex(lvl(2), 1) && meanFlex(lvl(2), 1) < meanFlex(lvl(3), 2), 'bake: flex must rise with level (thick limbs stiff, twigs loose)');
 ok(stiffness(0.2) / stiffness(0.1) === 16, 'bake: stiffness must go with r^4');
 const l2 = lvl(2)[0];
 ok(l2.flex[0] > 0 && l2.flex[1] > 0 && l2.flex[2] === 0, 'bake: level-2 branch must carry its limb and its own pivot');
 const l1 = lvl(1).find(a => a.y > 5);
 ok(Math.hypot(l1.piv[0], l1.piv[2]) < 0.35 && l1.piv[1] >= 5.9, 'bake: level-1 limb pivot must sit on the trunk');
 ok(card.data[18] === 1 && Math.hypot(...Array.from(card.data.subarray(0, 12))) > 0, 'bake: cards must inherit a pivot chain and flutter');

 const w = WIND_DEFAULT();
 const a30 = (Math.PI * 30) / 180;
 w.dir = [Math.cos(a30), Math.sin(a30)];
 /* sway 0 is exactly today */
 {
  const o = [0, 0, 0];
  let bad = 0;
  for (const a of verts) {
   swayDisp(a, w, 0, 12.3, o);
   if (o[0] !== 0 || o[1] !== 0 || o[2] !== 0) bad++;
  }
  ok(bad === 0, `sway 0 displaced ${bad} vertices`);
 }
 /* 60 s at 30 Hz */
 const frames = 60 * 30;
 const o = [0, 0, 0];
 const prev = new Float64Array(verts.length * 3);
 let nan = 0;
 let maxStep = 0;
 let maxD = 0;
 const sum = { 0: 0, 1: 0, 2: 0, 3: 0, card: 0 };
 const cnt = { 0: 0, 1: 0, 2: 0, 3: 0, card: 0 };
 let tipMax = 0;
 let tip = verts.reduce((b, a) => (!a.card && a.level === 0 && a.y > b.y ? a : b), trunk[0]);
 const strong = { ...w, amp: 3, gust: 1 };
 let tipStrong = 0;
 for (let f = 0; f <= frames; f++) {
  const t = f / 30;
  for (let i = 0; i < verts.length; i++) {
   const a = verts[i];
   swayDisp(a, w, 1, t, o);
   const d = Math.hypot(o[0], o[1], o[2]);
   if (!Number.isFinite(d)) {
    nan++;
    continue;
   }
   maxD = Math.max(maxD, d);
   if (f) {
    const st = Math.hypot(o[0] - prev[i * 3], o[1] - prev[i * 3 + 1], o[2] - prev[i * 3 + 2]);
    if (st > maxStep) {
     maxStep = st;
    
    }
   }
   prev[i * 3] = o[0];
   prev[i * 3 + 1] = o[1];
   prev[i * 3 + 2] = o[2];
   const g = a.card ? 'card' : a.level;
   sum[g] += d;
   cnt[g]++;
  }
  swayDisp(tip, w, 1, t, o);
  tipMax = Math.max(tipMax, Math.hypot(o[0], o[2]));
  swayDisp(tip, strong, 1, t, o);
  tipStrong = Math.max(tipStrong, Math.hypot(o[0], o[2]));
 }
 ok(nan === 0, `wind: ${nan} non-finite displacements over 60 s`);
 ok(maxStep < 0.08, `wind: per-frame displacement ${maxStep.toFixed(3)} m exceeds 0.08 m`);
 ok(maxD < 1.2, `wind: displacement ${maxD.toFixed(2)} m is not bounded`);
 ok(tipMax <= 0.02 * tree.H, `wind: trunk tip ${tipMax.toFixed(3)} m exceeds 2% of ${tree.H} m`);
 ok(tipMax > 0.003 * tree.H, `wind: trunk tip barely moves (${tipMax.toFixed(4)} m)`);
 ok(tipStrong <= 0.06 * tree.H, `wind: trunk tip at strength 3 is ${tipStrong.toFixed(3)} m (over 6%)`);
 const avg = g => sum[g] / cnt[g];
 ok(avg(3) > avg(1), `wind: twigs (${avg(3).toFixed(3)} m) must move more than limbs (${avg(1).toFixed(3)} m)`);
 ok(avg(2) > avg(1) * 0.9, `wind: branches (${avg(2).toFixed(3)} m) should not be calmer than limbs (${avg(1).toFixed(3)} m)`);
 ok(avg('card') > avg(1), 'wind: needle cards must move more than limbs');

 /* the wind field itself: aperiodic under 20 s */
 const ts = Array.from({ length: 1800 }, (_, i) => i / 30);
 const sig = ts.map(t => windSig(w, 5, -3, t));
 const mean = sig.reduce((s, x) => s + x, 0) / sig.length;
 const rms = Math.sqrt(sig.reduce((s, x) => s + (x - mean) ** 2, 0) / sig.length);
 let worst = Infinity;
 let worstLag = 0;
 for (let lag = 15; lag <= 600; lag++) {
  let d = 0;
  for (let i = 0; i + lag < sig.length; i++) d += (sig[i] - sig[i + lag]) ** 2;
  const r = Math.sqrt(d / (sig.length - lag)) / rms;
  if (r < worst) {
   worst = r;
   worstLag = lag / 30;
  }
 }
 ok(worst > 0.2, `wind signal repeats: lag ${worstLag.toFixed(2)} s differs by only ${(worst * 100).toFixed(0)}% of its spread`);
 ok(ts.every((t, i) => Number.isFinite(sig[i]) && Math.abs(sig[i]) < 3 * 1.4), 'wind signal out of range');
 /* a region mask calms the wind inside, leaves the rest */
 const sh = { ...w, shelter: 0.8, region: { cx: 0, cz: 0, rMin: 0, rMax: 10, a0: 0, a1: 360 } };
 ok(Math.abs(windMask(sh, 3, 0) - 0.2) < 1e-6 && windMask(sh, 30, 0) === 1, 'wind region mask');
 /* autocorrelation of the 60 s signal: decorrelates (< 0.2) well before 20 s and never comes back (no peak above 0.8 after that) */
 {
  const c = sig.map(x => x - mean);
  const ac0 = c.reduce((s, x) => s + x * x, 0);
  const ac = lag => c.reduce((s, x, i) => (i + lag < c.length ? s + x * c[i + lag] : s), 0) / ac0;
  let first = -1;
  let back = 0;
  for (let lag = 1; lag <= 600; lag++) {
   const a = ac(lag);
   if (first < 0 && a < 0.2) first = lag;
   else if (first >= 0) back = Math.max(back, a);
  }
  ok(first > 0 && first / 30 < 20, `wind autocorrelation stays above 0.2 until ${(first / 30).toFixed(1)} s`);
  ok(back < 0.8, `wind autocorrelation returns to ${back.toFixed(2)} after decorrelating (the signal repeats)`);
  console.log(`L8 wind autocorrelation: below 0.2 at ${(first / 30).toFixed(1)} s, later peak ${back.toFixed(2)}`);
 }
 /* the Region is honoured by every consumer: snowfall / weather scale by ampAt, tree and grass shaders apply the same mask */
 {
  const { setWindNow, windNow, ampAt } = await imp('src/graph/lib/windstate.js');
  const keep = windNow();
  setWindNow({ ...sh, amp: 2 });
  ok(Math.abs(ampAt(3, 0) - 0.4) < 1e-6 && ampAt(30, 0) === 2, 'ampAt applies the region shelter');
  setWindNow({ ...w, amp: 2 });
  ok(ampAt(3, 0) === 2, 'ampAt without a shelter is the plain amp');
  setWindNow(keep);
  const { readFileSync } = await import('node:fs');
  const src = f => readFileSync(join(rootDir, f), 'utf8');
  const sway = src('src/graph/sinks/windsway.js');
  ok((sway.match(/U\.shelter/g) || []).length >= 2, 'windsway.js: tree and grass shaders must both apply the shelter mask');
  ok(/ampAt\(/.test(src('src/fog.js')) && !/windNow\(\)\.amp/.test(src('src/fog.js')), 'fog.js snowfall must scale by ampAt (region aware)');
  ok(/ampAt\(/.test(src('src/gen/weather.js')), 'weather.js must scale by ampAt (region aware)');
 }
 /* a tree grown from nodes: bakeAttrs from the Tree Output attributes (pivot, level, stiffness) sways like the geometry bake of the same tree */
 {
  const nb = bark.n;
  const at = { pivot: new Float32Array(nb * 3), level: new Float32Array(nb), stiffness: new Float32Array(nb), phase: new Float32Array(nb) };
  for (let v = 0; v < nb; v++) {
   const L = Math.round(bark.data[v * WIND_STRIDE + 16]);
   at.level[v] = L;
   at.stiffness[v] = L > 0 ? 1 - bark.data[v * WIND_STRIDE + 12 + L - 1] : 1;
   if (L > 0) for (let d = 0; d < 3; d++) at.pivot[v * 3 + d] = bark.data[v * WIND_STRIDE + (L - 1) * 3 + d];
  }
  const nbk = bakeAttrs({ position: tree.position, attrs: at });
  const o1 = [0, 0, 0];
  const o2 = [0, 0, 0];
  let s1 = 0;
  let s2 = 0;
  let hit = 0;
  for (let v = 0; v < nb; v += 7) {
   const xyz = { x: P[v * 3], y: P[v * 3 + 1], z: P[v * 3 + 2] };
   swayDisp({ ...xyz, ...rec(bark.data, v) }, w, 1, 8.7, o1);
   swayDisp({ ...xyz, ...rec(nbk.data, v) }, w, 1, 8.7, o2);
   s1 += Math.hypot(...o1);
   s2 += Math.hypot(...o2);
   if (rec(nbk.data, v).level === rec(bark.data, v).level) hit++;
  }
  ok(hit > 0.99 * Math.ceil(nb / 7) && s2 > 0.5 * s1 && s2 < 2 * s1, `bakeAttrs: levels ${hit}, mean sway ${(s2 / s1).toFixed(2)}x the geometry bake (want 0.5..2)`);
  ok(nbk.data[17] > 0 && bakeCards(tree.cards, nbk).orphans === 0, 'bakeAttrs: cards must find a host');
 }
 /* tracer time sampling: K pose keyframes (lib/windkeys.js) are the shader's sway at slot times, static at keys = 1 */
 {
  const { slotTimes, fitKeys, swayPose } = await imp('src/graph/lib/windkeys.js');
  const { packWind } = await imp('src/graph/lib/windbake.js');
  const wind = packWind(bark.data);
  const times = slotTimes(10, 0.5, 5);
  ok(Math.abs(times[2] - 10) < 1e-12 && Math.abs(times[0] - 9.8) < 1e-9 && Math.abs(times[4] - 10.2) < 1e-9, `slotTimes: ${times}`);
  ok(fitKeys(9, 1000, 1e6) === 9 && fitKeys(9, 1e6, 3e6) === 3 && fitKeys(9, 1e6, 0.5e6) === 1 && fitKeys(1, 5, 1e6) === 1 && fitKeys(4, 5, 1e6) % 2 === 1, 'fitKeys budget');
  const H = tree.H;
  const base = { pos: tree.position, wind };
  const at = t => swayPose(base, w, 1, t, H);
  /* one instance at the origin == the per-vertex swayDisp the shader mirrors (unpacked records, same H) */
  const p8 = at(8.7);
  let worst = 0;
  const oo = [0, 0, 0];
  for (let v = 0; v < bark.n; v += 5) {
   swayDisp({ x: P[v * 3], y: P[v * 3 + 1], z: P[v * 3 + 2], ...rec(bark.data, v), H }, w, 1, 8.7, oo);
   for (let d = 0; d < 3; d++) worst = Math.max(worst, Math.abs(p8[v * 3 + d] - (P[v * 3 + d] + oo[d])));
  }
  ok(worst < 2e-4, `windkeys pose differs from swayDisp by ${worst}`);
  /* poses across the shutter differ, a zero shutter or sway 0 gives one pose / the rest pose */
  const a = at(times[0]);
  const b = at(times[4]);
  let diff = 0;
  for (let k = 0; k < a.length; k++) diff = Math.max(diff, Math.abs(a[k] - b[k]));
  ok(diff > 1e-3, `keyframes over a shutter are identical (${diff})`);
  const z = swayPose(base, w, 0, 3, H);
  ok(z.every((x, k) => x === Math.fround(tree.position[k])), 'sway 0 keyframe is the rest pose');
  /* an instance moved 40 m along the wind samples another phase, and a slot's instances stay in the mesh frame */
  const mats = new Float32Array(32);
  for (const o of [0, 16]) for (let d = 0; d < 4; d++) mats[o + d * 5] = 1;
  mats[16 + 12] = 40 * w.dir[0];
  mats[16 + 14] = 40 * w.dir[1];
  const two = swayPose({ ...base, mats, n: 2 }, w, 1, 8.7, H);
  const V = tree.position.length / 3;
  let moved = 0;
  for (let v = 0; v < V; v += 9) moved = Math.max(moved, Math.abs(two[(V + v) * 3] - 40 * w.dir[0] - (two[v * 3])));
  ok(moved > 1e-3, 'a moved instance must sway with its own phase');
  ok(Math.abs(two[3 * 10] - p8[3 * 10]) < 1e-6, 'instance 0 equals the single pose');
 }
 void SWAY;
 console.log(`L8 wind: ${bark.tubes.length} tubes, ${card.cards} cards baked in ${ms.toFixed(0)} ms; tip ${tipMax.toFixed(2)} m of ${tree.H} m, step ${maxStep.toFixed(3)} m, rms limb ${avg(1).toFixed(3)} branch ${avg(2).toFixed(3)} twig ${avg(3).toFixed(3)} card ${avg('card').toFixed(3)}, min repeat diff ${(worst * 100).toFixed(0)}%`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
 const fails = [];
 await windCheck(
  (c, m) => c || (fails.push(m), console.error('FAIL ' + m)),
  m => (fails.push(m), console.error('FAIL ' + m))
 );
 if (fails.length) process.exit(1);
 console.log('wind-check: ok');
}
