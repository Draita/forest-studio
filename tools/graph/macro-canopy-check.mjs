/* node tools/graph/macro-canopy-check.mjs [seeds, default 1,7] : the far canopy (canopy.js) is the forest one walks into (trees.js chunkTrees). 24 forest chunks per seed, 312 m, over the 10 km: the trees chunkTrees plants,
   each with its shape's crown (presets/crowns.json) on the 8 m texels of the canopy map, against the map: the number of trees, the crown area, the mean cover from above, and the pattern: the cover of texel against texel (correlation),
   the texels that are closed in one and open in the other; and the share of trees left on steep ground (standShare). Limits on the sum over the chunks. */
import { macroGrid } from '../../src/macro/height.js';
import { sampler, pickWindow } from '../../src/macro/sample.js';
import { chunkTrees, standShare, ROW } from '../../src/macro/trees.js';
import { canopyAt, canopyRows, CM } from '../../src/macro/canopy.js';
import CR from '../../src/macro/presets/crowns.json' with { type: 'json' };
import { SP, SPECIES } from '../../src/gen/forest.js';
import FORMS from '../../src/gen/treeForms.json' with { type: 'json' };
const seeds = (process.argv[2] ?? '1,7').split(',').map(Number), C = 312, NT = 39;
let bad = 0; const ok = (c, m) => { if (!c) bad++; console.log((c ? 'ok   ' : 'FAIL ') + m); };
const crown = s => CR.shapes[s] ?? CR.shapes[s - (s % 3)] ?? CR.shapes[2], real = (s, sp) => (s === FORMS.young.shape ? FORMS.young.height : SP[SPECIES[sp]].real);
const corr = (a, b) => { const n = a.length, ma = a.reduce((x, y) => x + y, 0) / n, mb = b.reduce((x, y) => x + y, 0) / n; let ab = 0, aa = 0, bb = 0; for (let i = 0; i < n; i++) (ab += (a[i] - ma) * (b[i] - mb)), (aa += (a[i] - ma) ** 2), (bb += (b[i] - mb) ** 2); return ab / Math.sqrt(aa * bb || 1); };
const pool = (a, k) => { const m = Math.floor(NT / k), o = []; for (let c = 0; c < a.length / NT / NT; c++) for (let j = 0; j < m; j++) for (let i = 0; i < m; i++) { let s = 0; for (let v = 0; v < k; v++) for (let u = 0; u < k; u++) s += a[c * NT * NT + (j * k + v) * NT + i * k + u]; o.push(s / k / k); } return o; };
for (const seed of seeds) {
 const g = macroGrid({ seed, size: 10000, mtnH: 1500, mtnScale: 1, erosion: 0.6 }), pw = pickWindow(g), L0 = sampler(g, pw).alt(0, 0), S = sampler(g, { wx: pw.wx, wz: pw.wz, L0 }), W = { seed, cover: 0.6, treeline: 1000, snowline: 1150, windDir: 0, wx: pw.wx, wz: pw.wz, fill: false, L0 };
 /* chunks on the map's texels whose middle has forest, spread over the world */
 const cand = []; for (let j = 40; j < CM.N - 80; j += 47) for (let i = 40; i < CM.N - 80; i += 47) { const x0 = -CM.HALF + i * CM.CELL - pw.wx, z0 = -CM.HALF + j * CM.CELL - pw.wz; if (Math.hypot(x0, z0) < 1200) continue; let c = 0; for (const [a, b] of [[80, 80], [230, 80], [80, 230], [230, 230], [156, 156]]) c += canopyAt(W, S, x0 + a, z0 + b).cover; if (c > 1) cand.push([i, j, x0, z0]); }
 const use = cand.filter((_, k) => k % Math.ceil(cand.length / 24) === 0), tree = [], map = [], con = [0, 0], ST = Array.from({ length: 8 }, () => [0, 0, 0]), NOTOP = { ...S, top: undefined }; let nT = 0, nM = 0, AT = 0, AM = 0, ms = 0;
 for (const [i0, j0, x0, z0] of use) {
  const r = chunkTrees(W, S, x0 - 10, z0 - 10, C + 20), t = new Float64Array(NT * NT); let ca = 0, al = 0;
  for (let k = 0; k < r.length; k += ROW) {
   const s = r[k + 5], c = crown(s), h = real(s, r[k + 6]) * r[k + 4], A = h * h * Math.PI * c.r * c.r * (s < 3 || s > 16 ? 0.9 : 0.45), R = Math.max(0.5, c.r * h), x = r[k] - x0, z = r[k + 2] - z0;
   if (x >= 0 && z >= 0 && x < C && z < C) nT++, (al += A), s < 3 || s > 16 ? (ca += A) : 0;
   for (let q = 0; q < 13; q++) { const a = q * 2.4, d = R * Math.sqrt((q + 0.5) / 13), i = Math.floor((x + d * Math.cos(a)) / CM.CELL), j = Math.floor((z + d * Math.sin(a)) / CM.CELL); if (i >= 0 && j >= 0 && i < NT && j < NT) t[j * NT + i] += A / 13 / CM.CELL ** 2; }
  }
  con[0] += ca; AT += al;
  /* the steep ground rule: the trees planted with it and without it, by the slope of the macro ground */
  for (const [q, R2] of [[0, r], [1, chunkTrees(W, NOTOP, x0 - 10, z0 - 10, C + 20)]]) for (let k = 0; k < R2.length; k += ROW) { const sl = S.slope(R2[k], R2[k + 2]); if (sl > 0.5) { const b = ST[Math.min(7, Math.floor((sl - 0.5) * 10))]; b[q]++; if (q) b[2] += standShare(sl); } }
  const t0 = performance.now(), g2 = canopyRows(W, S, 1, j0, j0 + NT); ms += performance.now() - t0;
  let cn = 0; for (let j = 0; j < NT; j++) for (let i = 0; i < NT; i++) { const o = (j * CM.N + i0 + i) * 3, c = Math.min(0.997, g2[o] / 255), A = -Math.log(1 - c) * CM.CELL ** 2; tree.push(1 - Math.exp(-t[j * NT + i])); map.push(c); AM += A; cn += (A * g2[o + 1]) / 255; if (i % 3 === 1 && j % 3 === 1) nM += canopyAt(W, S, x0 + (i + 0.5) * CM.CELL, z0 + (j + 0.5) * CM.CELL).n * CM.CELL ** 2 * 9; }
  con[1] += cn;
 }
 const mean = a => a.reduce((x, y) => x + y, 0) / a.length, mt = mean(tree), mm = mean(map), c = [1, 2, 4].map(k => corr(pool(tree, k), pool(map, k))), open = map.filter((v, i) => tree[i] < 0.1).reduce((a, b) => a + b, 0) / tree.filter(v => v < 0.1).length, shut = map.filter((v, i) => tree[i] > 0.8).reduce((a, b) => a + b, 0) / tree.filter(v => v > 0.8).length;
 console.log(`     seed ${seed}: ${use.length} chunks, trees ${nT} / map ${Math.round(nM)} (${(nM / nT).toFixed(2)}), crown area x${(AM / AT).toFixed(2)}, conifer share ${(con[0] / AT).toFixed(2)} / ${(con[1] / AM).toFixed(2)}, cover ${mt.toFixed(3)} / ${mm.toFixed(3)}, correlation at 8, 16, 32 m ${c.map(v => v.toFixed(2)).join(' ')}, map cover where the trees leave it open ${open.toFixed(2)}, where they close it ${shut.toFixed(2)}, ${(ms / use.length / NT * CM.N / 1000).toFixed(0)} s for a whole map like this`);
 ok(Math.abs(nM / nT - 1) < 0.06 && Math.abs(AM / AT - 1) < 0.08 && Math.abs(mm / mt - 1) < 0.08 && Math.abs(con[0] / AT - con[1] / AM) < 0.08, `seed ${seed}: as many trees (6 %), as much crown (8 %) and cover (8 %), the same conifer share (0.08)`);
 const stB = ST.map(([a, b, m], i) => [0.5 + i / 10, b, a / b, m / b]).filter(b => b[1] >= 200);
 ok(stB.length > 3 && stB.every(b => Math.abs(b[2] - b[3]) < 0.1), `seed ${seed}: the share of trees that stands on steep drawn ground is trees.js standShare (0.1): ${stB.map(b => `slope ${b[0].toFixed(1)} ${b[2].toFixed(2)} / ${b[3].toFixed(2)}`).join(', ')}`);
 ok(c[0] > 0.78 && c[1] > 0.88 && c[2] > 0.92 && open < 0.08 && shut > 0.75, `seed ${seed}: the painted clumps are the planted ones (correlation over 0.78, 0.88, 0.92 at 8, 16, 32 m; under 0.08 painted in the gaps, over 0.75 in the closed groups)`);
}
process.exitCode = bad ? 1 : 0;
