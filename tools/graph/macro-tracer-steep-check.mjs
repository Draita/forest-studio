/* node tools/graph/macro-tracer-steep-check.mjs : the steep-face patches of Render mode (src/macro/tracerSteep.js) on a real 20 m macro grid window (the 2.5 km round the first peak) refined to 5 m cells:
   every triangle lands in exactly one group (top or one patch), no two patches overlap in the atlas, every uv is inside the atlas, tangents are unit, and the stretch factor is printed before (planar map
   from above) and after (patch projection) with a histogram; the atlas memory is printed. */
import { macroGrid } from '../../src/macro/height.js';
import { planSteep, stretchTop, stretchAtlas, histogram, CUT, STRETCH_BINS } from '../../src/macro/tracerSteep.js';
const fails = [], ok = (c, m) => { console.log((c ? 'ok   ' : 'FAIL ') + m); if (!c) fails.push(m); };
const g = macroGrid({ seed: 12345, size: 10000, mtnH: 1500, mtnScale: 1, erosion: .5 }), NF = 2001, S = 8, W = 400, i0 = Math.round((-1180 + 5000) / 5) - W / 2, j0 = Math.round((2580 + 5000) / 5) - W / 2; // 2 km round a big face, every 8th... 
const n = W / 2 + 1, P = new Float32Array(n * n * 3), N = new Float32Array(n * n * 3), I = [], hf = g.hf, H = (i, j) => hf[Math.min(NF - 1, Math.max(0, j)) * NF + Math.min(NF - 1, Math.max(0, i))];
for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) { const ii = i0 + i * 2, jj = j0 + j * 2, k = j * n + i, gx = (H(ii + 1, jj) - H(ii - 1, jj)) / 10, gz = (H(ii, jj + 1) - H(ii, jj - 1)) / 10, l = Math.hypot(gx, 1, gz); P.set([ii * 5 - 5000, H(ii, jj), jj * 5 - 5000], k * 3); N.set([-gx / l, 1 / l, -gz / l], k * 3); if (i < n - 1 && j < n - 1) I.push(k, k + n, k + 1, k + 1, k + n, k + n + 1); }
const Iu = Uint32Array.from(I), nt = Iu.length / 3, cx = -1180, cz = 2200;
const t0 = performance.now(), plan = planSteep(P, N, Iu, nt, { cx, cz }), ms = performance.now() - t0;
let steep = 0, inPatch = 0; for (let t = 0; t < nt; t++) steep += plan.steep[t];
const seen = new Uint8Array(nt); let dup = 0;
for (const at of plan.atlases) for (const p of at.patches) for (const t of p.tris) { inPatch++; if (seen[t]) dup++; seen[t] = 1; }
ok(steep === inPatch && dup === 0, `every steep triangle (${steep} of ${nt}, normal.y < ${CUT}) is in exactly one patch (${inPatch}, duplicates ${dup}); the other ${nt - steep} stay in the top tiles`);
let miss = 0; for (let t = 0; t < nt; t++) if (plan.steep[t] !== seen[t]) miss++;
ok(miss === 0, 'the patch members are exactly the steep triangles');
for (const [ai, at] of plan.atlases.entries()) {
  let over = 0, outside = 0; const R = at.patches.map(p => p.rect);
  for (let a = 0; a < R.length; a++) { const r = R[a]; if (r.x < 0 || r.y < 0 || r.x + r.w > at.PX || r.y + r.h > at.PX) outside++; for (let b = a + 1; b < R.length; b++) { const q = R[b]; if (r.x < q.x + q.w && q.x < r.x + r.w && r.y < q.y + q.h && q.y < r.y + r.h) over++; } }
  ok(over === 0 && outside === 0, `atlas ${ai ? 'far' : 'near'}: ${R.length} patches, ${over} overlaps, ${outside} outside, density ${at.dens.toFixed(2)} px/m`);
  let uvBad = 0, tanBad = 0; for (let i = 0; i < at.nv; i++) { const u = at.uv[i * 2], v = at.uv[i * 2 + 1]; if (!(u >= 0 && u <= 1 && v >= 0 && v <= 1)) uvBad++; const l = Math.hypot(at.tan[i * 4], at.tan[i * 4 + 1], at.tan[i * 4 + 2]); if (Math.abs(l - 1) > 1e-3) tanBad++; }
  ok(uvBad === 0 && tanBad === 0, `atlas ${ai ? 'far' : 'near'}: ${at.nv} vertices, uv outside ${uvBad}, tangents not unit ${tanBad}`);
}
const before = stretchTop(plan.F, plan.A, true), after = stretchAtlas(plan, P, Iu), fmt = H => STRETCH_BINS.slice(0, -1).map((b, k) => `${b}-${STRETCH_BINS[k + 1]}:${H[k]}`).join('  ');
const mean = a => a.reduce((x, y) => x + y, 0) / a.length, med = a => a.slice().sort((x, y) => x - y)[a.length >> 1];
console.log(`stretch before (top map, steep triangles): mean ${mean(before).toFixed(2)} median ${med(before).toFixed(2)} max ${Math.max(...before).toFixed(1)}\n  ${fmt(histogram(before))}`);
console.log(`stretch after (patches): mean ${mean(after).toFixed(2)} median ${med(after).toFixed(2)} max ${Math.max(...after).toFixed(1)}\n  ${fmt(histogram(after))}`);
ok(med(after) < med(before) && mean(after) < 2, 'the patches stretch less than the top map');
const mb = plan.atlases.reduce((q, a) => q + a.PX * a.PX * 4, 0) / 1048576;
ok(mb <= 200, `atlas memory ${mb.toFixed(0)} MB (RGBA8, no mips; limit 200)`);
console.log(`plan time ${ms.toFixed(0)} ms for ${nt} triangles`);
console.log(fails.length ? `\nFAILED: ${fails.length}` : '\nall ok'); process.exit(fails.length ? 1 : 0);
