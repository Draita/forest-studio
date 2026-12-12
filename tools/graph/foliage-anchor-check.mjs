/*
 * foliage-anchor-check - every foliage card (needle spray / leaf quad) of a grown tree sits on wood that is drawn, at rest and in wind.
 *   node tools/graph/foliage-anchor-check.mjs [--max=0.15] [--presets=Spruce Medium,Oak Medium] [--seeds=1,2,3]
 * Exit 1 when a card base is further than --max metres from the nearest drawn wood: bark ring-line or needle rod. Reads only the final tree.treeOutput geometry (what the renderer gets):
 * bark tubes -> ring centroids per curve, needle rods -> their two rings, card base = middle of the card's base edge.
 * 'rest' = as grown. 'wind' = the same after the live sway (windbake bakeAttrs / bakeCards + windkeys swayPose, amp 1.5) at 4 times, worst of them: a card whose rod
 * or host limb sways differently from the limb it hangs on floats off it only when the wind blows.
 * --lod  also the rendered LOD1 / LOD2 (gen/lod.js woodLOD / cardLOD on the live tree variant, sinks/groupGeo.js groupVariant): wood is its remaining triangle edges. Needs `npm i --no-save three@0.187.0`.
 */
import { join } from 'node:path';
import { existsSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { loadNodes, rootDir } from './loadNodes.mjs';

const imp = p => import(pathToFileURL(join(rootDir, p)).href);
await loadNodes();
const { growGroup, heightOf } = await imp('src/graph/lib/treeGroups.js');
const { bakeAttrs, bakeCards, packWind } = await imp('src/graph/lib/windbake.js');
const { swayPose } = await imp('src/graph/lib/windkeys.js');
const { WIND_DEFAULT } = await imp('src/graph/lib/windfn.js');
const arg = (k, d) => process.argv.find(a => a.startsWith('--' + k + '='))?.slice(k.length + 3) ?? d;
const MAX0 = +arg('max', 0.15);
const MAX = MAX0;
const MAX_LOD = +arg('max-lod', 0.45); /* cardLOD grows each kept card about its centre (up to 1.35x), so the base drifts a little off the wood it was culled against (0.3 m) */
const PRESETS = arg('presets', 'Spruce Medium,Pine Medium,Fir Medium,Oak Medium,Birch Medium').split(',');
const SEEDS = arg('seeds', '1,2,3').split(',').map(Number);
const WIND = { ...WIND_DEFAULT(), amp: 1.5 };
const TIMES = [2.3, 5.1, 8.7, 12.9];

const cen = (P, a, n) => {
 const c = [0, 0, 0];
 for (let k = a; k < a + n; k++) for (let d = 0; d < 3; d++) c[d] += P[3 * k + d] / n;
 return c;
};
/* wood segments and card bases from a vertex array P laid out like the geometry (bark rings first, then needle rods interleaved with the cards) */
function parts(geo, P) {
 const { part, curve, t } = geo.attrs;
 const nv = P.length / 3;
 const seg = [];
 const cards = [];
 const rings = [];
 let v = 0;
 while (v < nv && part[v] === 0) {
  let e = v + 1;
  while (e < nv && part[e] === 0 && curve[e] === curve[v] && t[e] === t[v]) e++;
  rings.push({ c: curve[v], at: cen(P, v, e - v) });
  v = e;
 }
 for (let k = 1; k < rings.length; k++) if (rings[k].c === rings[k - 1].c) seg.push([...rings[k - 1].at, ...rings[k].at]);
 while (v < nv) {
  if (part[v] === 0) {
   seg.push([...cen(P, v, 4), ...cen(P, v + 4, 4)]);
   v += 8;
  } else if (part[v] === 1) {
   cards.push(cen(P, v + 1, 1));
   v += 6;
  } else if (part[v] === 2) {
   cards.push(cen(P, v, 2));
   v += 4;
  } else v++;
 }
 return { seg, cards };
}
const dseg = (p, s) => {
 const ex = s[3] - s[0];
 const ey = s[4] - s[1];
 const ez = s[5] - s[2];
 const L = ex * ex + ey * ey + ez * ez || 1e-9;
 const u = Math.max(0, Math.min(1, ((p[0] - s[0]) * ex + (p[1] - s[1]) * ey + (p[2] - s[2]) * ez) / L));
 return Math.hypot(p[0] - s[0] - u * ex, p[1] - s[1] - u * ey, p[2] - s[2] - u * ez);
};
function far({ seg, cards }, MAX = MAX0) {
 const key = (x, y, z) => x + ',' + y + ',' + z;
 const grid = new Map();
 seg.forEach((s, i) => {
  const lo = [0, 1, 2].map(d => Math.floor(Math.min(s[d], s[d + 3]) - MAX));
  const hi = [0, 1, 2].map(d => Math.floor(Math.max(s[d], s[d + 3]) + MAX));
  for (let x = lo[0]; x <= hi[0]; x++) for (let y = lo[1]; y <= hi[1]; y++) for (let z = lo[2]; z <= hi[2]; z++) {
   const k = key(x, y, z);
   (grid.get(k) || grid.set(k, []).get(k)).push(i);
  }
 });
 let n = 0;
 let worst = 0;
 for (const p of cards) {
  let m = 1e9;
  for (const i of grid.get(key(Math.floor(p[0]), Math.floor(p[1]), Math.floor(p[2]))) || []) m = Math.min(m, dseg(p, seg[i]));
  if (m > MAX) (n++, (worst = Math.max(worst, m)));
 }
 return { n, worst };
}
/* the live sway: wood (part 0) baked from its own vertex attributes, cards from the nearest wood vertex; returns the full vertex array displaced at time t */
function swayed(geo, wood, card, bk, ck, H, t) {
 const out = Float32Array.from(geo.position);
 const put = (sel, rec) => {
  const pos = Float32Array.from(sel.flatMap(v => [geo.position[3 * v], geo.position[3 * v + 1], geo.position[3 * v + 2]]));
  const p = swayPose({ pos, wind: packWind(rec.data) }, WIND, 1, t, H);
  sel.forEach((v, i) => out.set(p.subarray(3 * i, 3 * i + 3), 3 * v));
 };
 put(wood, bk);
 put(card, ck);
 return out;
}
function bake(geo) {
 const nv = geo.position.length / 3;
 const { part } = geo.attrs;
 const wood = [];
 const card = [];
 for (let v = 0; v < nv; v++) (part[v] === 0 ? wood : part[v] <= 2 ? card : []).push(v);
 /* bark geometry = every part 0 vertex (bark + rods), cards geometry = parts 1 / 2 (snow and cones do not matter here) */
 const sub = (sel, f) => {
  const map = new Int32Array(nv).fill(-1);
  sel.forEach((v, i) => (map[v] = i));
  const index = [];
  for (let k = 0; k < geo.index.length; k += 3) if (map[geo.index[k]] >= 0) index.push(map[geo.index[k]], map[geo.index[k + 1]], map[geo.index[k + 2]]);
  return { position: Float32Array.from(sel.flatMap(v => [geo.position[3 * v], geo.position[3 * v + 1], geo.position[3 * v + 2]])), index: Uint32Array.from(index), attrs: Object.fromEntries(Object.entries(geo.attrs).map(([k, a]) => [k, f(a, k)])) };
 };
 const take = (sel, k) => a => Float32Array.from(sel.flatMap(v => Array.from(a.subarray(v * k, v * k + k))));
 const W = sub(wood, (a, k) => take(wood, k === 'pivot' ? 3 : 1)(a));
 const bk = bakeAttrs(W);
 const C = sub(card, (a, k) => take(card, k === 'pivot' ? 3 : 1)(a));
 const ck = bakeCards(process.argv.includes('--nocurve') ? C : { ...C, curve: C.attrs.curve }, bk); /* --nocurve: hang each card on the nearest wood vertex, as before the own-curve host */
 return { wood, card, bk, ck, H: bk.H };
}

/* LOD: the wood that is left at LOD k against the cards that are left */
async function lodCheck(preset, seed) {
 const { groupVariant } = await imp('src/graph/sinks/groupGeo.js');
 const { woodLOD, cardLOD, LODK } = await imp('src/gen/lod.js');
 await (await import('three/addons/libs/meshopt_simplifier.module.js')).MeshoptSimplifier.ready;
 const v = groupVariant({ preset, snow: 0.5, twigs: 1.3, branches: 1, leaves: true }, seed, heightOf(preset), null, { needleTex: () => ({}), frostTex: () => ({}), twigTex: () => ({ map: {} }) });
 const HEAD = existsSync(join(rootDir, 'src/gen/lod.head.js')) ? await imp('src/gen/lod.head.js') : null;
 const out = [];
 for (const k of [LODK[1], LODK[2]]) {
  const w = woodLOD(v.b, k);
  const c = cardLOD(v.l, k);
  const P = w.attributes.position.array;
  const I = w.index.array;
  const seg = [];
  for (let t = 0; t < I.length; t += 3) for (let e = 0; e < 3; e++) {
   const a = I[t + e];
   const b = I[t + ((e + 1) % 3)];
   seg.push([P[3 * a], P[3 * a + 1], P[3 * a + 2], P[3 * b], P[3 * b + 1], P[3 * b + 2]]);
  }
  const Q = c.userData.cardV ?? 4;
  const C = c.attributes.position.array;
  const cards = [];
  for (let q = 0; q < C.length / 3 / Q; q++) cards.push(Q === 6 ? cen(C, q * 6 + 1, 1) : cen(C, q * 4, 2));
  /* HEAD column: the same geometry through a copy of the committed gen/lod.js (git show HEAD:src/gen/lod.js > src/gen/lod.head.js), if present */
  const H = HEAD && { cards: HEAD.cardLOD(v.l, k).attributes.position.count / Q, wood: HEAD.woodLOD(v.b, k).index.count / 3 };
  out.push({ k, cards: cards.length, wood: w.index.array.length / 3, head: H, ...far({ seg, cards }, MAX_LOD) });
 }
 return out;
}
let bad = 0;
let badWind = 0;
let badLod = 0;
for (const preset of PRESETS) {
 for (const seed of SEEDS) {
  const p = { preset, count: 5, width: 20, depth: 20, seed: 3, scale: 1, vary: 0.25, lean: 5, twigs: 1.3, branches: 1, snow: 0.5, well: 1, bark: '#4b4640', leaves: true, leaf: '#56604a' };
  const geo = growGroup(p, seed, heightOf(preset));
  const rest = parts(geo, geo.position);
  const r0 = far(rest);
  const B = bake(geo);
  let rw = { n: 0, worst: 0 };
  for (const t of TIMES) {
   const r = far(parts(geo, swayed(geo, B.wood, B.card, B.bk, B.ck, B.H, t)));
   if (r.n > rw.n) rw = r;
  }
  bad += r0.n;
  badWind += rw.n;
  if (process.argv.includes('--lod')) for (const r of await lodCheck(preset, seed)) (badLod += r.n, console.log(`${preset.padEnd(14)} seed ${seed}  LOD k=${r.k}  cards ${String(r.cards).padStart(6)} (HEAD ${r.head ? r.head.cards : '-'})  wood tris ${r.wood} (HEAD ${r.head ? r.head.wood : '-'})  detached(>${MAX_LOD} m) ${String(r.n).padStart(5)} (worst ${r.worst.toFixed(2)} m)`));
  console.log(`${preset.padEnd(14)} seed ${seed}  cards ${String(rest.cards.length).padStart(6)}  detached(>${MAX} m)  rest ${String(r0.n).padStart(5)}  wind ${String(rw.n).padStart(5)} (worst ${rw.worst.toFixed(2)} m)`);
 }
}
console.log(bad + badWind + badLod ? `FAIL ${bad} detached at rest, ${badWind} in wind, ${badLod} at LOD` : 'ok');
process.exit(bad + badWind + badLod ? 1 : 0);
