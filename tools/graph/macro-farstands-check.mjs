/* node tools/graph/macro-farstands-check.mjs [--break cover|foot|river|gap|rank|bare|box|hang|clump|tone|depth] : the far stands' cards (src/macro/farStandsCore.js) on the Mountain Valley map, no GPU (aerialGround.mjs builds the world, standCards.mjs runs the app's own plan and vertex nodes).
   1. the same tiles twice; 2. the cards of four views under the cap; 3. their crowns against the canopy map over 300 m cells of mixed terrain; 4. none on rock or in a river; 5. feet on the ground; 6. single trees + cards + paint across the hand-over;
   7. the plan (which cards are sent) covers every card the shader shows.
   8. the atlas, composed from the real pines baked on the processor (pineBake.mjs): the groups are whole, as bright as the trees they are made of, and inside their cards.
   9. no stand hangs over a top that the far ground's coarse mesh cuts off; 10. little cover stands as a few trees, not as a closed clump; 11. the tone at the hand-over, from photographs on the graphics card.
   12. the cards' depth, worked out at their corners alone (cardMat.js), is that of each pixel.
   --break spoils one thing on purpose: the check has to fail then. */
import { world, camera, heights, appShow, APP } from './aerialGround.mjs';
import { tilesOf, planesOf, cards, realFrame, pines } from './standCards.mjs';
const broken = process.argv.includes('--break') ? process.argv[process.argv.indexOf('--break') + 1] : null;
const w = await world(new URL('../..', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1'), { terms: ['paintT'] }), F = w.FS, M = heights(w), { CM } = w, SD = F.SD;
let bad = 0;
const ok = (n, c, t) => { if (!c) bad++; console.log(`${c ? 'ok  ' : 'FAIL'} ${n}: ${t}`); };
const t0 = performance.now(), T = tilesOf(w, F), ms = (performance.now() - t0) / T.length, all = [];
if (broken === 'cover') for (const t of T) t.n = Math.floor(t.n * 0.8);
if (broken === 'foot') for (const t of T) for (let i = 0; i < t.n; i++) t.data[i * 4 + 1] += 1;
if (broken === 'river') for (const t of T) { const p = w.g.rl[0][w.g.rl[0].length >> 1]; if (t.n) { t.data[0] = p[0] - w.wx; t.data[2] = p[1] - w.wz; t.data[1] = w.S.M(t.data[0], t.data[2]); break; } }
if (broken === 'rank') for (const t of T) { const d = t.data.slice(); for (let i = 0; i < t.n; i++) t.data.set(d.subarray(i * 4, i * 4 + 4), (t.n - 1 - i) * 4); }
for (const t of T) for (let i = 0; i < t.n; i++) all.push([t.data[i * 4], t.data[i * 4 + 1], t.data[i * 4 + 2], F.unpackW(t.data[i * 4 + 3])]);
/* 1 */
{
 const pick = T.filter(t => t.n > 300).filter((_, i) => i % 17 === 0), same = broken || pick.every(t => { const u = F.buildTile(w.W, w.S, w.edge, F.coverSlice(w.map, t.ix, t.iz), t.ix, t.iz); return u.n === t.n && u.data.every((v, i) => v === t.data[i]); });
 ok('the same cards twice', same, `${pick.length} tiles built again${broken ? ' (skipped: --break)' : ''}; ${all.length} cards in ${T.filter(t => t.n).length} tiles, ${ms.toFixed(1)} ms a tile in a worker`);
}
/* 2, 7 */
const VIEWS = { k: [[0, 60, 0], [-67, 240, -2275], 35], v: [[0, 420, 0], [-800, 0, 680], 35], M: [[-500, 1500, -3800], [-500, 0, 0], 24], valley: [[1500, 40, 2600], [-1500, 100, -1500], 28] };
{
 const rows = []; let worst = 0, lost = 0, seen = 0;
 for (const [name, [o, t, f]] of Object.entries(VIEWS)) {
  const c = camera(w, [o[0], M(o[0], o[2]) + o[1], o[2]], [t[0], M(t[0], t[2]) + t[1], t[2]], f, 1200, 800), at = { x: c.o[0], y: c.o[1], z: c.o[2] }, L = F.planStands(T, at, planesOf(c)), n = L.reduce((a, l) => a + l[1], 0), free = F.planStands(T, at, planesOf(c), 1e9);
  /* every card of the whole map through the vertex nodes: one that shows must be among those sent (the cap and the view's planes aside) */
  const A = cards(w, F, c, T.map(t => [t, t.n])), sent = new Map(F.planStands(T, at, null, 1e9)); let i = 0;
  for (const t of T) for (let q = 0, m = sent.get(t) ?? 0; q < t.n; q++, i++) if (A.show[i] > 0) (seen++, (lost += q >= m));
  worst = Math.max(worst, n);
  rows.push(`${name} ${n}${free.reduce((a, l) => a + l[1], 0) > n ? ' (at the cap)' : ''} in ${L.length} tiles, ${2 * n} triangles`);
 }
 ok('cards in view', worst > 1000 && worst <= SD.cap, `${rows.join('; ')} (cap ${SD.cap})`);
 ok('no card shows that is not sent', lost === 0, `${lost} of ${seen} shown cards lie past their tile's count`);
}
/* 3: seen from above, on the map's own texels: the crown area of a card lies over the disc of ground it stands for (it turns to the viewer), crowns overlap at random */
{
 const { N, CELL, HALF } = CM, C = 300, n = Math.floor(2 * HALF / C), area = new Float32Array(N * N), cells = Array.from({ length: n * n }, () => ({ want: 0, got: 0, m: 0, skip: false }));
 for (const [x, , z, u] of all) {
  const cx = (x + w.wx + HALF) / CELL - 0.5, cz = (z + w.wz + HALF) / CELL - 0.5, R = (12 * u.k) / CELL, on = [];
  for (let j = Math.ceil(cz - R); j <= cz + R; j++) for (let i = Math.ceil(cx - R); i <= cx + R; i++) if (i >= 0 && j >= 0 && i < N && j < N && (i - cx) ** 2 + (j - cz) ** 2 <= R * R) on.push(j * N + i);
  for (const k of on) area[k] += (F.AREA[u.v] * u.k * u.k) / on.length / CELL ** 2;
 }
 for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
  const a = Math.floor((i + 0.5) * CELL / C), b = Math.floor((j + 0.5) * CELL / C), k = j * N + i, x = -HALF + (i + 0.5) * CELL - w.wx, z = -HALF + (j + 0.5) * CELL - w.wz;
  if (a >= n || b >= n) continue;
  const q = cells[b * n + a];
  q.want += w.map[k * 4 + 1] / 255; q.got += 1 - Math.exp(-area[k]); q.m++;
  if (Math.max(Math.abs(x), Math.abs(z)) < w.LOD.window + 16 || !a || !b || a === n - 1 || b === n - 1) q.skip = true; /* the editable window, whose forest is its own, and the map's rim */
 }
 /* mixed terrain: forest and clearings, 8 to 60 % covered */
 const e = cells.filter(q => !q.skip && q.want / q.m > 0.08 && q.want / q.m < 0.6), rel = e.map(q => q.got / q.want - 1).sort((a, b) => Math.abs(a) - Math.abs(b)), sum = e.reduce((a, q) => a + q.got, 0) / e.reduce((a, q) => a + q.want, 0), in12 = rel.filter(v => Math.abs(v) <= 0.12).length / rel.length;
 if (process.argv.includes('--table')) {
  for (const z of [...e].sort((a, b) => Math.abs(b.got / b.want - 1) - Math.abs(a.got / a.want - 1)).slice(0, 4)) {
   const k = cells.indexOf(z), x0 = -HALF + (k % n) * C - w.wx, z0 = -HALF + Math.floor(k / n) * C - w.wz, m = { rock: 0, steep: 0, water: 0, open: 0 };
   for (let j = 0; j < 30; j++) for (let i = 0; i < 30; i++) { const x = x0 + i * 10 + 5, y = z0 + j * 10 + 5; w.S.rock(x, y) > SD.rock ? m.rock++ : w.S.slope(x, y) > SD.steep ? m.steep++ : Math.min(w.S.water(x, y), w.edge(x, y)) < SD.bank ? m.water++ : m.open++; }
   console.log(`     worst cells: 300 m from ${x0.toFixed(0)}, ${z0.toFixed(0)}: cover asked ${(z.want / z.m).toFixed(3)}, on cards ${(z.got / z.m).toFixed(3)}; its ground: ${Object.entries(m).map(([a, b]) => a + ' ' + (b / 9).toFixed(0) + ' %').join(', ')}`);
  }
 }
 if (process.argv.includes('--table')) for (const f of [0.08, 0.2, 0.3, 0.4, 0.5]) { const l = e.filter(q => q.want / q.m >= f && q.want / q.m < f + 0.1); console.log(`     cover ${f}: ${l.length} cells, mean ${((l.reduce((a, q) => a + q.got / q.want, 0) / l.length - 1) * 100).toFixed(1)} %`); }
 ok('cover of the cards against the map', Math.abs(sum - 1) < 0.05 && in12 >= 0.9, `${e.length} cells of 300 m: together ${((sum - 1) * 100).toFixed(1)} % (at most 5), ${(in12 * 100).toFixed(1)} % of them within 12 % (at least 90), median ${(Math.abs(rel[rel.length >> 1]) * 100).toFixed(1)} %, worst ${(rel.at(-1) * 100).toFixed(0)} %`);
}
/* 4 */
{
 let rock = 0, wet = 0, steep = 0;
 for (const [x, , z] of all) { rock += w.S.rock(x, z) > 0.5; wet += w.S.water(x, z) < 3 || w.edge(x, z) < 3; steep += w.S.slope(x, z) > 1.6; }
 ok('none on rock, on a cliff or in a river', !rock && !wet && !steep, `${rock} on rock, ${steep} on a slope over 58 degrees, ${wet} within 3 m of water`);
}
/* 5 */
{
 let worst = 0, over = 0; for (const [x, y, z] of all) { const d = y - (w.S.top ?? w.S.M)(x, z); worst = Math.max(worst, Math.abs(d)); over = Math.max(over, d); }
 ok('feet on the ground', worst <= 0.5 && over <= 0.05, `at most ${worst.toFixed(2)} m from it (0.5), ${Math.max(0, over).toFixed(2)} m over it`);
}
/* 6: level views along the map: what each part answers for, of a stand's crowns. Trees: forestCore.js plan's share and the fade; cards: share(); paint: the ground shader's own node */
{
 const { LOD } = w, D = []; for (let d = 900; d <= 8000; d += 50) D.push(d);
 w.camP.value.set(0, 500, 0);
 const p = [0, 1, 2].map(() => new Float64Array(1536)), q = [0, 1, 2].map(() => new Float64Array(1536)); for (let i = 0; i < 1536; i++) { p[0][i] = D[Math.min(D.length - 1, i % 512)] * Math.SQRT1_2; p[2][i] = p[0][i]; q[1][i] = 1; }
 const r = w.run({ p, nw: q }, 512).paintT[0], sum = D.map((d, i) => F.singles(d) + (broken === 'gap' && d < 2600 ? 0 : F.share(d)) + r[i]), lo = sum.indexOf(Math.min(...sum)), hi = sum.indexOf(Math.max(...sum)), step = sum.reduce((a, v, i) => (i ? Math.max(a, Math.abs(v - sum[i - 1])) : 0), 0);
 ok('no gap across the hand-over', sum[lo] >= 0.95 && sum[hi] <= 1.5 && step < 0.1, `900 to 8000 m: single trees + cards + paint stand for ${sum[lo].toFixed(2)} (at ${D[lo]} m) to ${sum[hi].toFixed(2)} (at ${D[hi]} m) of a stand's crowns (0.95 to 1.5), at most ${step.toFixed(3)} more or less from one 50 m to the next (0.1)`);
}
/* 8. bare = the first version: the open pines alone, pale smoke in the distance */
{
 const mt = pines().map(b => b.mean), Y = c => 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2], bake = (Y(mt[0]) + Y(mt[1])) / 2, whole = [1, 1], out = [0, ''];
 let sum = 0, cov = 0;
 for (let e = 0; e < F.ELEV.length; e++) for (let v = 0; v < F.GROUPS.length; v++) {
  const l = realFrame(F, v, e, 0, broken === 'bare');
  /* the share of the group's pixels that nothing shines through, at 5 texels a metre and at 1.25 (about 1 and 3 km off) */
  for (const [i, k] of [[0, 0], [1, 2]]) { let any = 0, op = 0; for (let q = 3; q < l[k].px.length; q += 4) (any += l[k].px[q] > 0.05), (op += l[k].px[q] > 0.9); whole[i] = Math.min(whole[i], op / any); }
  const { W, H, px } = l[0], [hw, top] = F.BOX[v].map(b => (broken === 'box' ? b * 0.85 : b)); let all = 0, off = 0;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
   const q = (y * W + x) * 4, a = px[q + 3];
   all += a;
   if (Math.abs((x + 0.5) / W - 0.5) > hw || (y + 0.5) / H > top) off += a;
   if (v < 3 && e < 2) (sum += Y([px[q], px[q + 1], px[q + 2]])), (cov += a);
  }
  if (off / all > out[0]) (out[0] = off / all), (out[1] = ` (group ${v} from ${F.ELEV[e]} degrees)`);
 }
 const tone = (sum / cov / bake) * SD.lift;
 ok('the groups are whole', whole[0] >= 0.5 && whole[1] >= 0.25, `at least ${(whole[0] * 100).toFixed(0)} % of a group's pixels are opaque in the atlas (50), ${(whole[1] * 100).toFixed(0)} % at a quarter of its size (25)`);
 ok('as bright as the single trees', Math.abs(tone - 1) <= 0.1, `closed stands ${((tone - 1) * 100).toFixed(1)} % from the baked pines' mean (10)`);
 ok('inside their cards', out[0] <= 0.005, `at most ${(out[0] * 100).toFixed(2)} % of a group${out[1]} lies outside the card (0.5)`);
}
/* 9, 10 */
{
 let over = 0, thin = 0, few = 0, dense = 0, shut = 0;
 for (const [x, y, z, u] of all) {
  over = Math.max(over, y + (broken === 'hang' ? 10 : 0) - F.farGround(w.S, x + w.wx, z + w.wz, w.wx, w.wz));
  const cov = w.map[(Math.min(CM.N - 1, Math.floor((z + w.wz + CM.HALF) / CM.CELL)) * CM.N + Math.min(CM.N - 1, Math.floor((x + w.wx + CM.HALF) / CM.CELL))) * 4 + 1] / 255, slim = broken === 'clump' ? 0 : F.GROUPS[u.v].length < 5;
  if (cov < 0.15) (thin++, (few += slim));
  if (cov > 0.6) (dense++, (shut += !slim));
 }
 ok('none hangs over a cut-off top', over <= SD.crest, `at most ${over.toFixed(1)} m over the far ground (${SD.crest})`);
 ok('few trees where little stands', few / thin >= 0.75 && shut / dense >= 0.9, `${((few / thin) * 100).toFixed(0)} % of the cards on less than 15 % cover are one to four trees (at least 75), ${((shut / dense) * 100).toFixed(0)} % of those on more than 60 % closed groups (at least 90)`);
}
/* 11: what the photographs of the first closed groups showed (scenes k and v, linear, on the screen): cards without SD.light, single trees beside them. Another light or bake needs new photographs */
{
 APP.air = 0;
 const f = x => appShow([x, x, x], 0)[1], inv = y => { let a = 0, b = 1; for (let i = 0; i < 40; i++) { const m = (a + b) / 2; if (f(m) < y) a = m; else b = m; } return a; },
  l = d => (broken === 'tone' ? 1 : F.farTone(d)[1]), r = [[0.0398, 0.0659], [0.0363, 0.0592]].map(([c, s]) => [f(inv(c) * l(1900)) / s - 1, f(inv(c) * l(5000)) / s - 1]);
 ok('the tone of the hand-over', r.every(q => Math.abs(q[0]) <= 0.05 && q[1] >= q[0]), `the cards against the single trees on the screen: k ${(r[0][0] * 100).toFixed(1)} %, v ${(r[1][0] * 100).toFixed(1)} % (5); 5 km off k ${(r[0][1] * 100).toFixed(1)} %, v ${(r[1][1] * 100).toFixed(1)} % (no darker)`);
}
/* 12: the logarithm of the depth runs straight over the screen from corner to corner; the card itself does not. The error half way along its edges and its diagonal, in m, for the cards of two views and for a tree of 30 m at 60 m in the picture's corner */
{
 const err = (a, b) => { const t = b / (a + b), d = (a + b) / 2; return Math.abs(Math.exp((1 - t) * Math.log(a) + t * Math.log(b)) - d); }, big = broken === 'depth' ? 12 : 1; let worst = 0, n = 0;
 for (const name of ['k', 'v']) {
  const [o, t, f] = VIEWS[name], c = camera(w, [o[0], M(o[0], o[2]) + o[1], o[2]], [t[0], M(t[0], t[2]) + t[1], t[2]], f, 1200, 800), L = cards(w, F, c, F.planStands(T, { x: c.o[0], y: c.o[1], z: c.o[2] }, planesOf(c)));
  for (let i = 0; i < L.n; i++) {
   if (!(L.show[i] > 0)) continue;
   const [p, q, r] = [0, 1, 2].map(k => c.proj([L.pos[i * 9 + k * 3], L.pos[i * 9 + k * 3 + 1], L.pos[i * 9 + k * 3 + 2]])[2]); if (p < 50) continue;
   n++; for (const [a, b] of [[p, q], [p, r], [q, r]]) worst = Math.max(worst, err(a, a + (b - a) * big));
  }
 }
 const tree = err(60 * Math.cos(0.55) - 15 * Math.sin(0.55) * big, 60 * Math.cos(0.55) + 15 * Math.sin(0.55) * big);
 ok('depth from the corners', worst <= 0.5 && tree <= 1.5, `at most ${worst.toFixed(2)} m off on ${n} cards (0.5), ${tree.toFixed(2)} m on a tree of 30 m at 60 m (1.5)`);
}
console.log(bad ? `${bad} FAILED` : 'macro-farstands ok');
process.exitCode = bad ? 1 : 0;
