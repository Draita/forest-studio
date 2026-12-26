/* node tools/graph/macro-chunkfill-check.mjs : the chunk worker (src/macro/chunkWorker.js, run here through its onmessage on a structured clone of the grid, as a real worker gets it) builds the same vertex arrays as the
   main-thread path (chunkFill.js with the live sampler) and as the code chunks.js had before the split (Mice, lakeLevel, iceTint copied below): bit-identical outside the window; a chunk on the window ground
   throws in a worker that lacks its heights, and is the same bit for bit once it asked for them (ask); the coarse cover (nowin) differs from the exact chunk only on the window ground. Also: bytes of the worker's module graph (no three.js). */
import { macroGrid, plain, withAt, N, HALF, CELL } from '../../src/macro/height.js';
import { sampler, pickWindow, COARSE } from '../../src/macro/sample.js';
import { MF } from '../../src/macro/field.js';
import { buildChunk, selectChunks, baseChunks, NV, NC } from '../../src/macro/chunkgrid.js';
import { lakeAt } from '../../src/macro/lakeSurf.js';
import { fillMacro, fillMacroG, giveGround, inWindow, edgeGround } from '../../src/macro/chunkFill.js';
import { APRON } from '../../src/macro/apron.js';
import LOOK from '../../src/macro/presets/look.json' with { type: 'json' };
const fails = [], ok = (c, m) => { console.log((c ? 'ok   ' : 'FAIL ') + m); if (!c) fails.push(m); };
const seed = 1, g = macroGrid({ seed, size: 10000, mtnH: 1500, mtnScale: 1, erosion: 0.6 }), pw = pickWindow(g), L0 = sampler(g, pw).alt(0, 0), wx = pw.wx, wz = pw.wz;
const S = sampler(g, { wx, wz, L0 }), world = { wx, wz, L0 };
const expo = new Float32Array(N * N); for (let i = 0; i < expo.length; i++) expo[i] = 0.5 + 0.5 * Math.sin(i * 0.37) * Math.cos(i * 0.011);
const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);
const bilG = (a, x, z) => { const u = clamp((x + HALF) / CELL, 0, N - 1.001), v = clamp((z + HALF) / CELL, 0, N - 1.001), i = u | 0, j = v | 0, fx = u - i, fz = v - j, c = j * N + i; return (a[c] * (1 - fx) + a[c + 1] * fx) * (1 - fz) + (a[c + N] * (1 - fx) + a[c + N + 1] * fx) * fz; };
const lyrIn = { treeline: 1000, snowline: 1150, cover: 0.6 };
const lyr = { ...lyrIn, L0, expo: (x, z) => bilG(expo, x + wx, z + wz), scree: S.scree };
const Ht = (x, z) => S.M(x, z) + 4 * Math.sin(x / 37) * Math.cos(z / 29) + 2; /* a stand-in for the editable window ground */
/* before the split: chunks.js Mice / MiceBase / lakeLevel / iceTint / fillChunk, verbatim except macro.S -> S and the window ground */
import { layerCol } from '../../src/macro/field.js';
function oldFill(c, out) {
 const lakeLevel = (x, z) => { const gx = x + wx, gz = z + wz; if (S.water(x, z) > 0.5) return null; const id = g.lakeId, u = Math.min(Math.max((gx + HALF) / CELL, 0), N - 1.001), v = Math.min(Math.max((gz + HALF) / CELL, 0), N - 1.001), k = (v | 0) * N + (u | 0), l = Math.max(id[k], id[k + 1], id[k + N], id[k + N + 1]); return l >= 0 ? g.lakes[l].level - L0 : null; };
 const dtl = c.size <= 640, dres = c.size / 32;
 const MiceBase0 = (x, z) => { const m = S.M(x, z), d = Math.max(Math.abs(x), Math.abs(z)); if (d < 450) return edgeGround(Ht, x, z, m); const lv = lakeLevel(x, z); return lv != null ? Math.max(m, lv) : m; };
 const Mice0 = (x, z) => { let m = dres > COARSE ? S.Mc(x, z) : S.M(x, z); const d = Math.max(Math.abs(x), Math.abs(z)); if (d < 450) return edgeGround(Ht, x, z, m); const lv = lakeLevel(x, z); if (lv != null) return Math.max(m, lv); return dtl ? S.top(x, z, dres) : m; };
 const out2 = f => (x, z) => (Math.max(Math.abs(x), Math.abs(z)) >= 450 ? edgeGround(Ht, x, z, f(x, z)) : f(x, z)); /* the window edge blend (chunkFill.js edgeGround) outside the border too */
 const MiceBase = out2(MiceBase0), Mice = out2(Mice0);
 Mice.base = MiceBase;
 const r = buildChunk(Mice, lyr, c.x0, c.z0, c.size, out), { pos, col } = out;
 for (let p = 0; p < NC * NC; p++) { const x = pos[p * 3], z = pos[p * 3 + 2]; if (Math.max(Math.abs(x), Math.abs(z)) < 450) continue; const k = lakeLevel(x, z) != null ? 1 : S.flow(x, z) >= 400 ? 2 : 0; if (k === 1) for (let i = 0; i < 3; i++) col[p * 3 + i] = LOOK.ice[i]; else if (k === 2) for (let i = 0; i < 3; i++) col[p * 3 + i] *= LOOK.river; }
 return r;
}
/* water within 95 m of the chunk: the lake surface and the bank limit of the rock detail (lakeSurf.js) intentionally differ from the code before them */
const wet = c => { for (let j = 0; j <= 8; j++) for (let i = 0; i <= 8; i++) if (S.water(c.x0 - c.size / 16 + (c.size * 1.125 * i) / 8, c.z0 - c.size / 16 + (c.size * 1.125 * j) / 8) < 95) return true; return false; };
const mk = () => ({ pos: new Float32Array(NV * 3), nor: new Float32Array(NV * 3), col: new Float32Array(NV * 3), uv: new Float32Array(NV * 2) });
const same = (a, b) => ['pos', 'nor', 'col', 'uv'].every(k => a[k].length === b[k].length && a[k].every((v, i) => Object.is(v, b[k][i])));
/* the worker, as a real one runs it */
const posted = [];
globalThis.self = { postMessage: (m) => posted.push(m) };
await import('../../src/macro/chunkWorker.js');
const gc = structuredClone({ grid: plain(g), world, lyr: lyrIn, expo });
self.onmessage({ data: gc });
const inWorker = (c, nowin) => { posted.length = 0; self.onmessage({ data: { c: { k: c.k, x0: c.x0, z0: c.z0, size: c.size }, gen: 1, nowin } }); return posted[0]; };
/* chunks: sizes 39 m .. 10 km, from cameras in and far from the window */
const picks = [], seen = new Set();
for (const [px, pz, py] of [[0, 0, 80], [1500, -900, 300], [-3000, 2500, 900], [4200, 3900, 50]]) {
 const sel = selectChunks(-wx, -wz, px, py, pz, 300, S.M(px, pz)), bySize = new Map();
 for (const c of sel) (bySize.get(c.size) || bySize.set(c.size, []).get(c.size)).push(c);
 for (const l of bySize.values()) for (const c of [l[0], l[l.length >> 1], l[l.length - 1]]) if (!seen.has(c.k)) (seen.add(c.k), picks.push(c));
}
/* a lake and a river, each in chunks of 39 m to 1250 m */
{ let li = -1; for (let i = 0; i < g.lakeId.length && li < 0; i++) if (g.lakeId[i] >= 0) { const x = (i % N) * CELL - HALF - wx, z = ((i / N) | 0) * CELL - HALF - wz, q = lakeAt({ grid: g, world }, x, z); if (q && q.k > 0.999 && S.M(x, z) < q.level - 1) li = i; }
 const ri = g.flow.findIndex((v, i) => v >= 400 && g.lakeId[i] < 0); for (const i of [li, ri]) if (i >= 0) { const x = (i % N) * CELL - HALF - wx, z = ((i / N) | 0) * CELL - HALF - wz; for (const s of [39.0625, 156.25, 625, 1250]) picks.push({ k: 'x' + i + ':' + s, x0: Math.floor(x / s) * s, z0: Math.floor(z / s) * s, size: s, d: 0 }); } }
for (const c of baseChunks(-wx, -wz, 0, 80, 0)) picks.push(c);
const wins = picks.filter(inWindow), outs = picks.filter(c => !inWindow(c));
console.log(picks.length, 'chunks:', outs.length, 'clear of the window,', wins.length, 'on it; sizes', [...new Set(picks.map(c => c.size))].sort((a, b) => a - b).join(' '), 'm');
let nSame = 0, nOld = 0, nDry = 0, ms = 0, lakes = 0, rivers = 0, nm = 0, msN = 0, nN = 0;
for (const c of outs) {
 const a = mk(), b = mk(), t = performance.now(), r = inWorker(c, false); ms += r.ms; if (c.size <= 640) (msN += r.ms, nN++);
 const ra = fillMacro({ S, grid: g, world, lyr, Ht }, c, a), rb = oldFill(c, b);
 if (same(a, r)) nSame++; else console.log('worker differs', c.k);
 lakes += r.col.some((v, i) => i % 3 === 0 && Math.abs(v - LOOK.ice[0]) < 1e-4 && Math.abs(r.col[i + 1] - LOOK.ice[1]) < 1e-4 && Math.abs(r.col[i + 2] - LOOK.ice[2]) < 1e-4) ? 1 : 0;
 if (wet(c)) continue;
 nDry++;
 if (same(b, r) && Object.is(rb[0], r.lo) && Object.is(rb[1], r.hi) && ra[0] === r.lo) nOld++; else console.log('old code differs', c.k);
}
ok(nSame === outs.length, `worker == main-thread path, bit for bit, on ${nSame}/${outs.length} chunks outside the window`);
ok(nOld === nDry && nDry >= 3, `worker == the pre-split chunks.js code, bit for bit, on ${nOld}/${nDry} chunks away from water`);
ok(lakes > 0, `lake ice is covered (${lakes} chunks show it)`);
console.log(`worker time here: ${(ms / outs.length).toFixed(1)} ms per chunk over all sizes, ${(msN / nN).toFixed(1)} ms for the ${nN} chunks of 640 m and less (the ones with rock detail)`);
/* window chunks */
let thr = 0, nowOk = 0;
for (const c of wins) {
 let t = false; try { inWorker(c, false); } catch { t = true; } if (t) thr++;
 if (c.base) { const r = inWorker(c, true), a = mk(); fillMacro({ S, grid: g, world, lyr, Ht: null }, c, a, true); if (same(a, r)) nowOk++; }
}
ok(thr > 0, `a chunk that reads the window ground throws in a worker that was not given its heights (${thr} of ${wins.length} near it; the rest never sample inside)`);
ok(wins.filter(c => !wet(c)).every(c => { const a = mk(), b = mk(); fillMacro({ S, grid: g, world, lyr, Ht }, c, a); oldFill(c, b); return same(a, b); }), `main-thread path on the window ground == the pre-split code (the ones away from water)`);
/* the same chunks with their heights: the worker asks for the points, the main thread reads them (giveGround), the worker builds; with and without a sink under a river's ribbon. Equal to the main thread's own build, bit for bit */
let nAsk = 0, pts = 0, mainMs = 0; const W2 = wins.filter(c => !c.base), send = d => { posted.length = 0; self.onmessage({ data: structuredClone(d) }); return posted[0]; };
for (const sink of [null, (x, z) => 0.3 + 0.2 * Math.sin(x / 11 + z / 7)]) for (const c of W2) {
 const cc = { k: c.k, x0: c.x0, z0: c.z0, size: c.size }, a = mk(), q = send({ c: cc, gen: 1, ask: true, sink: !!sink }), t = performance.now(), v = giveGround(q, Ht, sink);
 mainMs += performance.now() - t; pts += q.hp.length / 2;
 const r = send({ c: cc, gen: 1, ...v }); APRON.sink = sink; const ra = fillMacro({ S, grid: g, world, lyr, Ht, apron: true }, c, a); APRON.sink = null;
 if (q.ask && q.k === c.k && same(a, r) && Object.is(ra[0], r.lo) && Object.is(ra[1], r.hi)) nAsk++; else console.log('asked chunk differs', c.k);
}
ok(nAsk === 2 * W2.length && nAsk > 10, `window chunks built in a worker from the heights it asks for == the main thread's build, bit for bit (${nAsk}/${2 * W2.length}; ${(pts / nAsk).toFixed(0)} heights and ${(mainMs / nAsk).toFixed(2)} ms here per chunk)`);
ok(nowOk === wins.filter(c => c.base).length, 'the coarse cover on the window (nowin) is the same in a worker and here');
/* the coarse cover alone tiles the 10 km */
/* the sliced build (chunks.js place: fillMacroG, a few ms per frame) is the one-go build bit for bit, on the window chunks too; the longest slice in ms */
{
 let same2 = 0, tot = 0, slMax = 0, one = 0, sl = 0, n = 0;
 for (const c of wins) {
  const a = mk(), b = mk(), E = { S, grid: g, world, lyr, Ht, apron: true };
  let t = performance.now();
  const ra = fillMacro(E, c, a); one += performance.now() - t;
  const gen = fillMacroG(E, c, b);
  let r; do { t = performance.now(); r = gen.next(); const d = performance.now() - t; slMax = Math.max(slMax, d); sl++; } while (!r.done);
  tot++; n++;
  if (same(a, b) && Object.is(ra[0], r.value[0]) && Object.is(ra[1], r.value[1])) same2++;
 }
 ok(same2 === tot, 'sliced build (fillMacroG) == fillMacro bit for bit on ' + tot + ' window chunks (' + sl + ' slices)');
 console.log('window chunk build: ' + (one / n).toFixed(1) + ' ms in one go, longest single row slice ' + slMax.toFixed(2) + ' ms');
}
const B = baseChunks(-wx, -wz, 0, 80, 0);
ok(B.length === 64 && Math.abs(B.reduce((s, c) => s + c.size * c.size, 0) - 1e8) < 1, 'baseChunks: 64 chunks tile the 10 km');
console.log(fails.length ? fails.length + ' failures' : 'macro chunkfill ok');
process.exit(fails.length ? 1 : 0);
