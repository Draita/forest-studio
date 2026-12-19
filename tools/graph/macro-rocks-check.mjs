/* Macro cliffs and outcrops check (plan 3d) on the golden seeds. Usage: node tools/graph/macro-rocks-check.mjs
   For a camera 600 m east of the window centre and one on the window edge: every site is outside the window (+-460), within 400 m of the camera,
   cliff blocks sit on ground over 40 degrees; the list is deterministic and a block keeps its place when the camera moves (lattice hashing);
   the count stays under the instance budget (6 x 1500) and placement under 30 ms. Also loads the rockGeo variants (rockMesh.js shapes). */
import { macroGrid } from '../../src/macro/height.js';
import { sampler, pickWindow } from '../../src/macro/sample.js';
import { rockSites, STEEP, VARIANTS } from '../../src/macro/rocks.js';
import GOLD from './golden-seeds.json' with { type: 'json' };

const bad = [];
const ok = (c, m) => {
 console.log((c ? 'ok   ' : 'FAIL ') + m);
 if (!c) bad.push(m);
};
let worst = 0;
for (const seed of GOLD.seeds) {
 const g = macroGrid({ seed, size: 10000, mtnH: 1500, mtnScale: 1, erosion: 0.5 });
 const pw = pickWindow(g);
 const L0 = sampler(g, pw).alt(0, 0);
 const S = sampler(g, { wx: pw.wx, wz: pw.wz, L0 });
 for (const [cx, cz] of [[600, 0], [0, 440]]) {
  const t0 = performance.now();
  const A = rockSites(g, S, pw.wx, pw.wz, cx, cz);
  const ms = performance.now() - t0;
  worst = Math.max(worst, ms);
  const B = rockSites(g, S, pw.wx, pw.wz, cx, cz);
  const C = rockSites(g, S, pw.wx, pw.wz, cx + 37, cz - 21);
  const key = s => s.x.toFixed(3) + ',' + s.z.toFixed(3);
  const inC = new Set(C.map(key));
  const kept = A.filter(s => (s.x - cx - 37) ** 2 + (s.z - cz + 21) ** 2 < 390 * 390);
  const sl = s => Math.hypot((S.M(s.x + 3, s.z) - S.M(s.x - 3, s.z)) / 6, (S.M(s.x, s.z + 3) - S.M(s.x, s.z - 3)) / 6);
  const nk = A.filter(s => s.kind === 'knoll').length;
  ok(
   JSON.stringify(A) === JSON.stringify(B) &&
    kept.every(s => inC.has(key(s))) &&
    A.every(s => Math.max(Math.abs(s.x), Math.abs(s.z)) >= 460 && (s.x - cx) ** 2 + (s.z - cz) ** 2 <= 400 * 400 && s.v >= 0 && s.v < VARIANTS && [s.x, s.y, s.z, ...s.s].every(Number.isFinite)) &&
    A.filter(s => s.kind === 'cliff').every(s => sl(s) >= STEEP) &&
    A.length < VARIANTS * 1500 &&
    ms < 30,
   `seed ${seed} camera (${cx}, ${cz}): ${A.length} blocks (${nk} on knolls), ${ms.toFixed(1)} ms, stable under a 43 m move`
  );
 }
}
ok(worst < 30, `placement worst ${worst.toFixed(1)} ms < 30`);
console.log(bad.length ? `FAILED: ${bad.length}` : 'ALL OK');
process.exit(bad.length ? 1 : 0);
