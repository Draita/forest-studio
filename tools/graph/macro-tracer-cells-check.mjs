/* node tools/graph/macro-tracer-cells-check.mjs : the chunks of Render mode's ground (tracerCells.js) and what pays for them (tracerGround.js shareVerts, clipSquare), without a graphics card. On steep rock in the picture between 150 m and 1.2 km a cell was 12 to 20 pixels wide,
   so a wall was a rounded shape without a ledge; now the seen ones are split, the unseen ones joined. */
import { ptGround, CAMS } from './ptGround.mjs';
import { chunkIndex, ROOT } from '../../src/macro/chunkgrid.js';
import { clipSquare, shareVerts } from '../../src/macro/tracerGround.js';
let bad = 0; const ok = (c, m) => { console.log((c ? 'ok   ' : 'FAIL ') + m); if (!c) bad++; };
/* the width of a cell in pixels (PIC_W), the median over the pixels of seen steep ground nearer than 1.2 km */
const cellPx = G => {
 const { P, I, p } = G, nT = chunkIndex().length / 3, L = [];
 for (let k = 0; k < G.nC; k++) {
  if (k % nT >= 2048) continue; /* skirts */
  const [a, b, c] = [0, 1, 2].map(i => { const v = I[k * 3 + i] * 3; return [P[v], P[v + 1], P[v + 2]]; }), e = b.map((q, i) => q - a[i]), f = c.map((q, i) => q - a[i]), n = [e[1] * f[2] - e[2] * f[1], e[2] * f[0] - e[0] * f[2], e[0] * f[1] - e[1] * f[0]], A = Math.hypot(...n);
  if (!A || n[1] / A > 0.64) continue;
  const m = a.map((q, i) => (q + b[i] + c[i]) / 3), d = [p.x - m[0], p.y - m[1], p.z - m[2]], D = Math.hypot(...d), q = (n[0] * d[0] + n[1] * d[1] + n[2] * d[2]) / A / D;
  if (q > 0 && D > 150 && D < 1200 && G.vis(...m)) L.push([G.cell[(k / nT) | 0] / (D * G.pixRad), (A * q) / (D * G.pixRad) ** 2]);
 }
 L.sort((a, b) => a[0] - b[0]); let s = L.reduce((q, l) => q + l[1], 0) / 2; for (const l of L) if ((s -= l[1]) <= 0) return l[0];
};
for (const n of ['v', 'k']) {
 const old = ptGround(...CAMS[n], { splits: 0 }), G = ptGround(...CAMS[n]), a = cellPx(old), b = cellPx(G);
 ok(b < 7.5, `${n}: a cell of the steep rock in view is ${b.toFixed(1)} pixels wide (Live's selection alone: ${a.toFixed(1)}; limit 7.5)`);
 ok(a > 10, `${n}: the check sees the old state (${a.toFixed(1)} > 10)`);
 ok(Math.abs(G.sel.reduce((q, c) => q + c.size ** 2, 0) / ROOT ** 2 - 1) < 1e-9 && new Set(G.sel.map(c => c.k)).size === G.sel.length, `${n}: ${G.sel.length} chunks (were ${old.sel.length}) cover the 10 km once`);
 ok(G.sel.length < old.sel.length + 140, `${n}: at most 135 chunks more`);
 const at = (S, x, z) => S.find(c => x >= c.x0 && x < c.x0 + c.size && z >= c.z0 && z < c.z0 + c.size)?.size; let worse = 0, seen = 0;
 for (let z = -4000; z < 4000; z += 90) for (let x = -4000; x < 4000; x += 90) { const y = G.S.M(x, z); if (!G.vis(x, y, z)) continue; const u = at(old.sel, x, z), v = at(G.sel, x, z); if (u) { seen++; worse += v > u; } }
 ok(!worse && seen > 200, `${n}: none of ${seen} seen places has a wider cell than Live's`);
 if (n !== 'v') continue;
 const I = G.I.subarray(0, G.nC * 3), A = { position: [G.P, 3], normal: [G.N, 3] }, q = (G.bands.bands ?? G.bands)[3], t = performance.now(), c = clipSquare(A, I, q.x0, q.z0, q.x1, q.z1, 0.03), ms = performance.now() - t, own = Uint32Array.from({ length: c.n }, (_, i) => i), arr = [c.A.position, c.A.normal], s = shareVerts(arr, own);
 ok(s.from.length < 0.45 * c.n, `shared vertices: ${s.from.length} instead of ${c.n} in band 3`);
 ok(own.every(i => arr.every(([B]) => [0, 1, 2].every(k => B[s.from[s.index[i]] * 3 + k] === B[i * 3 + k]))), 'and every corner keeps its numbers');
 let area = 0, out = 0; const B = c.A.position[0]; for (let i = 0; i < c.n; i += 3) { const o = i * 3; area += Math.abs((B[o + 3] - B[o]) * (B[o + 8] - B[o + 2]) - (B[o + 6] - B[o]) * (B[o + 5] - B[o + 2])) / 2; } for (let i = 0; i < c.n; i++) out += B[i * 3] < q.x0 - 0.05 || B[i * 3] > q.x1 + 0.05 || B[i * 3 + 2] < q.z0 - 0.05 || B[i * 3 + 2] > q.z1 + 0.05;
 ok(!out && Math.abs(area / ((q.x1 - q.x0) * (q.z1 - q.z0)) - 1) < 0.02, `the cut band fills its square (${((100 * area) / ((q.x1 - q.x0) * (q.z1 - q.z0))).toFixed(1)} %) and stays in it (${ms | 0} ms)`);
}
console.log(bad ? `macro-tracer-cells-check: ${bad} failed` : 'macro-tracer-cells-check: ok'); process.exit(bad ? 1 : 0);
