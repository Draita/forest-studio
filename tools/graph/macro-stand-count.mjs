/* node tools/graph/macro-stand-count.mjs: tree rows by species in the 800 m wide strip of view K (0,0 to -67,-2275) and in the 3 km corridor, to keep the mean density of a placement change. */
import { macroGrid } from '../../src/macro/height.js';
import { sampler, pickWindow } from '../../src/macro/sample.js';
import { chunkTrees, ROW } from '../../src/macro/trees.js';
const seed = 1, g = macroGrid({ seed, size: 10000, mtnH: 1500, mtnScale: 1, erosion: 0.6 }), pw = pickWindow(g), L0 = sampler(g, pw).alt(0, 0), S = sampler(g, { wx: pw.wx, wz: pw.wz, L0 });
const world = { seed, cover: 0.6, treeline: 1000, snowline: 1150, windDir: 0, wx: pw.wx, wz: pw.wz, fill: false, L0 };
const C = 312, tot = { strip: {}, all: {} };
for (let cz = Math.floor(-2800 / C); cz * C < 600; cz++) for (let cx = Math.floor(-1500 / C); cx * C < 1500; cx++) { const r = chunkTrees(world, S, cx * C, cz * C, C); for (let i = 0; i < r.length / ROW; i++) { const x = r[i * ROW], z = r[i * ROW + 2], sp = r[i * ROW + 6], sh = r[i * ROW + 5], k = sh >= 15 ? (sh === 18 ? 'young' : sh === 17 ? 'open' : 'snag') : 'sp' + sp, st = Math.abs(x + 67 * z / 2275) < 400 && z < 0 && z > -2275; tot.all[k] = (tot.all[k] ?? 0) + 1; if (st) tot.strip[k] = (tot.strip[k] ?? 0) + 1; } }
console.log(JSON.stringify(tot));
