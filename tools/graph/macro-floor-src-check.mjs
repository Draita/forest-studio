/* node tools/graph/macro-floor-src-check.mjs : the litter's trees (floor.js treesNear) read from the forest's loaded chunks give the same list as planting the chunks on the main thread (what floor.js did before),
   once every chunk round the camera is loaded; a missing chunk is left out and reported (lacks), never planted. ms: planting on the main thread vs reading. */
import { macroGrid } from '../../src/macro/height.js';
import { sampler, pickWindow } from '../../src/macro/sample.js';
import { buildChunk, CHUNK, treesFrom } from '../../src/macro/forestCore.js';
const g = macroGrid({ seed: 1, size: 10000, mtnH: 1500, mtnScale: 1, erosion: 0.6 }), pw = pickWindow(g), L0 = sampler(g, pw).alt(0, 0);
const S = sampler(g, { wx: pw.wx, wz: pw.wz, L0 });
const world = { wx: pw.wx, wz: pw.wz, L0, on: true, fill: false, windDir: 0 };
let fails = 0;
const ok = (c, m) => (console.log((c ? 'ok   ' : 'FAIL ') + m), c || fails++);
const R = 96;
for (const [cx, cz] of [[700, 500], [1200, -800], [2000, 900]]) {
 const plant = new Map();
 let t = performance.now();
 const a = treesFrom((ix, iz) => { const k = ix + ',' + iz; return plant.get(k) ?? (plant.set(k, buildChunk(world, S, ix, iz, undefined)), plant.get(k)); }, cx, cz, R, null), tA = performance.now() - t;
 const loaded = new Map(plant); /* what the forest's cache holds once its workers are done: the same chunks (floor.js reads r.o ?? r.data) */
 t = performance.now();
 const b = treesFrom((ix, iz) => loaded.get(ix + ',' + iz), cx, cz, R, null), tB = performance.now() - t;
 ok(a.length === b.length && b.miss === 0 && a.every((v, i) => v.every((q, j) => Object.is(q, b[i][j]))), `(${cx}, ${cz}): ${a.length} trees, same list; planting ${tA.toFixed(1)} ms, reading ${tB.toFixed(2)} ms`);
 const half = new Map([...loaded].slice(0, 1)), c = treesFrom((ix, iz) => half.get(ix + ',' + iz), cx, cz, R, null);
 ok(c.miss === loaded.size - 1, `  with ${half.size} of ${loaded.size} chunks loaded: ${c.miss} left out, none planted`);
}
process.exit(fails ? 1 : 0);
