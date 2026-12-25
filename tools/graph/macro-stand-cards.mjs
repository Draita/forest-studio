/* node tools/graph/macro-stand-cards.mjs: the near-mesh load of the forest in node: the grown crown cards of the conifers within 85 m (3D) of the cameras K (0,0, 60 m up), V (0,0, 420 m up, none), C (-3500,3200, 40 m up), by form (cards of the grown templates: v0 10473, v1 3953, v2 2191, open 11275, young 1889, snag 600), and the trees within 85 m. Compare before / after a change of trees.js. */
import { macroGrid } from '../../src/macro/height.js';
import { sampler, pickWindow } from '../../src/macro/sample.js';
import { chunkTrees, ROW } from '../../src/macro/trees.js';
const seed = 1, g = macroGrid({ seed, size: 10000, mtnH: 1500, mtnScale: 1, erosion: 0.6 }), pw = pickWindow(g), L0 = sampler(g, pw).alt(0, 0), S = sampler(g, { wx: pw.wx, wz: pw.wz, L0 });
const world = { seed, cover: 0.6, treeline: 1000, snowline: 1150, windDir: 0, wx: pw.wx, wz: pw.wz, fill: false, L0 };
const CARDS = { 0: 10473, 1: 3953, 2: 2191, 17: 11275, 18: 1889, 15: 600, 16: 600 }, C = 312;
const PTS = [['K', 0, 0, 60], ['V', 0, 0, 420], ['C', -3500, 3200, 40]]; for (let t = 100; t < 2275; t += 75) PTS.push(['K' + t, (-67 * t) / 2275, -t, 60]);
let sumA = 0, nA = 0;
for (const [name, cx0, cz0, hh] of PTS) {
 const R85 = Math.sqrt(Math.max(0, 85 * 85 - hh * hh));
 let n = 0, cards = 0, near = 0;
 for (let cz = Math.floor((cz0 - 90) / C); cz * C < cz0 + 90; cz++) for (let cx = Math.floor((cx0 - 90) / C); cx * C < cx0 + 90; cx++) { const r = chunkTrees(world, S, cx * C, cz * C, C); for (let i = 0; i < r.length / ROW; i++) { const d = Math.hypot(r[i * ROW] - cx0, r[i * ROW + 2] - cz0); if (d > R85) continue; const sh = r[i * ROW + 5], sp = r[i * ROW + 6]; n++; if (sp === 0 || sh >= 15) { const c = CARDS[sh >= 15 ? sh : sh % 3] * Math.min(1.6, r[i * ROW + 4]) ** 1; cards += c; near++; } } }
 if (name[0] === 'K' && name.length > 1) (sumA += cards), nA++;
 if (name.length < 3) console.log(`${name.padEnd(3)} trees within 85 m ${n}  conifers ${near}  crown cards (x scale) ${Math.round(cards / 1000)} k`);
}
console.log(`mean crown cards (x scale) within 85 m along the line of view K (${nA} points, every 75 m): ${Math.round(sumA / nA / 1000)} k`);
