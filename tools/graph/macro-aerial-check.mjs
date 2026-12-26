/* node tools/graph/macro-aerial-check.mjs [root] [part] : the three faults of a picture from the air, as numbers (no GPU: aerialGround.mjs runs the ground shader's own source at the pixel's true footprint). root = another checkout (or -).
   Parts, each a check of its own of about a minute: pits, river, tone-300, tone-500, tone-700 ... tone-2500 (the distances from there on; each starts with the last one of the part before it, for the step between them), lattice, low, shimmer. Without a part all of them run side by side.
   1. no lattice: pits of the 20 m height grid that stand in rows, and the strongest regular wave in the holes of a closed painted stand on level ground (peak of the holes' power spectrum over its mean: 1 = the same
      everywhere, pure chance gives about ln(number of waves));
   2. the forest's tone: a stand as Live draws it (thinned, fading trees over the painted canopy) against the same stand with every tree and no paint, at each distance of the hand-over;
   3. the river: the water a stream shows in all has to stay the same as the pixel grows, its darkest pixel has to fall with the stream's width in pixels, and part of its length is closed;
   4. shimmer: what one sample a pixel misses of the far ground;
   5. a low view (11 degrees, a valley from the slope above it): an open wood keeps snow between its clumps, and the clumps are not pressed into streaks; low = the painted clumps (localStorage noFarStands), low-cards = the far stands' cards.
   The far stands' cards (standCards.mjs) are in the lattice, tone and low-cards parts, as they stand where those look. */
import fs from 'fs';
import os from 'os';
import path from 'path';
import { execFileSync } from 'child_process';
import { world, camera, heights, march, shade, splat } from './aerialGround.mjs';
import { texDirty } from './tslcpu.mjs';
import { runParts } from './parts.mjs';
import { flatWorld, drawCards } from './standCards.mjs';
import { CRN } from '../../src/macro/canopy.js';
import { mul } from '../../src/lib/util.js';
const HERE = process.argv[2] && process.argv[2] !== '-' ? process.argv[2] : path.join(import.meta.dirname, '../..'), root = path.resolve(HERE), part = process.argv[3], DIST = [300, 400, 500, 600, 700, 850, 1000, 1150, 1300, 1450, 1600, 1750, 1900, 2050, 2200, 2350, 2500, 2650, 2800, 3500], TONE = Object.fromEntries(DIST.flatMap((d, i) => (i % 2 || i > 17 ? [] : [['tone-' + d, i === 16 ? DIST.slice(16) : DIST.slice(i, i + 3)]]))), PARTS = [...Object.keys(TONE), 'shimmer', 'lattice', 'low', 'low-cards', 'river', 'pits'];
if (!part) { await world(root); /* makes the canopy map all parts read */ await runParts(process.argv[1], [root], PARTS); process.exit(); }
if (!PARTS.includes(part)) throw new Error(`no part ${part}: ${PARTS.join(', ')}`);
if (part === 'low') process.env.NOSTANDS = '1'; /* the painted clumps, which the app still has with noFarStands; the cards: low-cards */
const w = await world(root), M = heights(w), lum = (a, o = 0) => 0.2126 * a[o] + 0.7152 * a[o + 1] + 0.0722 * a[o + 2];
let bad = 0, t0 = performance.now();
const ok = (n, c, t) => { if (!c) bad++; console.log(`${c ? 'ok  ' : 'FAIL'} ${n}: ${t} [${((performance.now() - t0) / 1000).toFixed(0)} s]`); };
/* 1a. a pit lies more than 2 m under all eight neighbours; in a row = another pit within two cells */
if (part === 'pits') {
 const n = 501, h = w.g.h, P = new Uint8Array(n * n); let pits = 0, rows = 0;
 for (let j = 2; j < n - 2; j++) for (let i = 2; i < n - 2; i++) { const c = j * n + i; let m = 1e9; for (let b = -1; b <= 1; b++) for (let a = -1; a <= 1; a++) if (a || b) m = Math.min(m, h[c + b * n + a]); if (m - h[c] > 2) P[c] = 1, pits++; }
 for (let j = 2; j < n - 2; j++) for (let i = 2; i < n - 2; i++) if (P[j * n + i]) { let k = 0; for (let b = -2; b <= 2; b++) for (let a = -2; a <= 2; a++) k += (a || b) && P[(j + b) * n + i + a]; if (k) rows++; }
 ok('pits in rows on the 20 m grid', rows <= 110, `${rows} of ${pits} pits have another within 57 m (at most 110)`);
}
/* 3. before the maps are flattened: water points of the real streams from above, by footprint */
if (part === 'river') {
 const V = (pts, D, lane) => { const n = pts.length, out = []; for (let s = 0; s < n; s += 512) { const p = [0, 1, 2].map(() => new Float64Array(1536)), q = [0, 1, 2].map(() => new Float64Array(1536)); for (let i = 0; i < 512; i++) for (let l = 0; l < 3; l++) { const [x, z] = pts[Math.min(n - 1, s + i)], o = i + l * 512; p[0][o] = x + (l === 1 ? lane : 0); p[1][o] = 0; p[2][o] = z + (l === 2 ? lane : 0); q[1][o] = 1; } const r = w.river({ p, nw: q }, 512); for (let i = 0; i < Math.min(512, n - s); i++) out.push(r.water[0][i]); } return out; };
 /* one valley with the river of the picture: 1 x 1 km at 2 m */
 const box = []; for (let z = -900; z < 700; z += 2) for (let x = -900; x < 100; x += 2) box.push([x + 0.37 * ((z * 7) % 5), z]);
 const rows = [];
 for (const pf of [0.6, 3, 6, 12, 24]) { const D = pf / (2 * 0.486 / 799); w.camP.value.set(-400, D, -100); const o = V(box, D, pf).sort((a, b) => b - a), k = o.reduce((a, b) => a + b, 0) * 4; rows.push([pf, k, o[Math.floor(k / 4 * 0.2)]]); }
 const A = rows[0][1], r = rows.map(([pf, a, p]) => `${pf} m/px: area ${(a / A).toFixed(2)}, dark pixel ${p.toFixed(2)}`).join('; ');
 ok('river tone against its width in pixels', A > 500 && rows.every(([, a]) => Math.abs(a / A - 1) < 0.2) && rows[4][2] < 0.6 && rows.every((q, i) => !i || q[2] <= rows[i - 1][2] + 0.01), `${r} (area within 20 %, the dark pixels fall, under 0.6 at 24 m/px)`);
}
/* 2. closed stands seen under 25 degrees. A stand of 160 m is one draw of the clumps: painted and planted differ by 17 % (one deviation), so the mean of the 9 stands that stood here went from +6 to -18 % when others were picked; 24 of them over the whole window hold it within about 4 % */
if (part.startsWith('tone')) {
 const { N, CELL, HALF } = w.CM, map = w.map, at = (x, z) => (Math.floor((z + w.wz + HALF) / CELL) * N + Math.floor((x + w.wx + HALF) / CELL)) * 4, sites = [], G = w.tex.shTex.image.data, D = TONE[part];
 for (let z = -3200; z <= 3200; z += 200) for (let x = -3600; x <= 3600; x += 200) {
  let c = 0, k = 0, b = 0; for (let v = -80; v <= 80; v += 16) for (let u = -80; u <= 80; u += 16) { const q = at(x + u, z + v); c += map[q + 1]; b += map[q + 2]; k++; }
  if (c / k > 77 /* the crowns cover 30 % from above, 85 % at the 25 degrees they are looked at here */ && Math.abs(M(x + 80, z) - M(x - 80, z)) < 70 && Math.abs(M(x, z + 80) - M(x, z - 80)) < 70) sites.push([x, z, b / k / 255]);
 }
 const use = sites.filter((s, i) => i % Math.ceil(sites.length / 24) === 0), sum = D.map(() => [0, 0]), keep = Uint8Array.from(G);
 const paint = on => { for (let i = 1; i < G.length; i += 4) G[i] = on ? keep[i] : 0; texDirty(w.tex.shTex); };
 const view = (x, z, d, full) => {
  const y = M(x, z), az = 2.4, c = camera(w, [x + Math.sin(az) * d, y + d * Math.tan(25 * Math.PI / 180), z + Math.cos(az) * d], [x, y, z], 24, 1200, 799), px = [], x0 = 572, y0 = 372, cw = 56, ch = 56, img = new Float32Array(cw * ch * 3), dep = new Float32Array(cw * ch).fill(1e9), own = [];
  for (let j = 0; j < ch; j++) for (let i = 0; i < cw; i++) { const f = c.ray(x0 + i + 0.5, y0 + j + 0.5), t = march(M, c.o, f); if (!t) continue; const hx = c.o[0] + f[0] * t - x, hz = c.o[2] + f[2] * t - z; dep[j * cw + i] = t; if (Math.hypot(hx, hz) < 80) own.push(j * cw + i), px.push([t, f, c.ray(x0 + i + 1.5, y0 + j + 0.5), c.ray(x0 + i + 0.5, y0 + j + 1.5)]); }
  if (own.length < 40) return null;
  const R = shade(w, c, M, px); own.forEach((k, i) => { for (let q = 0; q < 3; q++) img[k * 3 + q] = R[i * 8 + q]; });
  splat(w, c, M, { x0, y0, cw, ch, img, dep, full, R: d + 700 }, 1);
  return own.reduce((s, k) => s + lum(img, k * 3), 0) / own.length;
 };
 const drawn = [], ref = [];
 for (const s of use) drawn.push(D.map(d => view(s[0], s[1], d, false)));
 paint(false); for (const s of use) ref.push(D.map(d => view(s[0], s[1], d, true))); paint(true);
 const m = D.map((_, i) => { let a = 0, b = 0, k = 0; use.forEach((_, s) => { if (drawn[s][i] != null && ref[s][i] != null) a += drawn[s][i], b += ref[s][i], k++; }); return [a / k, b / k]; });
 console.log(`     ${use.length} stands, conifer share ${use.map(s => s[2].toFixed(1)).join(' ')}`);
 console.log(D.map((d, i) => `     ${d} m: drawn ${m[i][0].toFixed(3)}, every tree ${m[i][1].toFixed(3)}, ${((m[i][0] / m[i][1] - 1) * 100).toFixed(0)} %`).join('\n'));
 const e = m.map(([a, b]) => a / b - 1), far = D.map((d, i) => i).filter(i => D[i] >= 500 && D[i] <= 2800), st = D.map((d, i) => (i && d <= 2800 ? Math.abs((1 + e[i]) / (1 + e[i - 1]) - 1) : 0)), worst = I => I.reduce((a, i) => Math.max(a, Math.abs(e[i])), 0);
 ok('forest tone where the trees thin out', worst(far) < 0.15, `${D[far[0]]} to ${D[far.at(-1)]} m within ${(worst(far) * 100).toFixed(1)} % of the stand with every tree (at most 15)`);
 if (D[0] >= 1900) ok('forest tone at the hand-over', worst(far.filter(i => D[i] >= 1900)) < 0.1, `1900 to 2800 m within ${(worst(far.filter(i => D[i] >= 1900)) * 100).toFixed(1)} % (at most 10)`);
 ok('no ring of another tone', Math.max(...st) < 0.06, `from one distance to the next (100 to 150 m), ${D[0]} to ${Math.min(2800, D.at(-1))} m, the tone against every tree changes by at most ${(Math.max(...st) * 100).toFixed(1)} % (at most 6), at ${D[st.indexOf(Math.max(...st))]} m`);
}
/* the far stands' cards on the check's level ground: painted ground alone is no picture of the forest where they stand (from LOD.stands.in on). F: the sampled ground, n x n pixels, row 0 nearest; its picture with the cards drawn over it by a camera that sees the same pixels */
const withCards = (F, n, cov, con, o, pf, own = new Float32Array(n * n)) => {
 if (!w.FS) return F;
 const f = flatWorld(w, w.FS, cov, con), D = Math.hypot(...o), tanV = (pf * n) / 2 / D, c = camera(f, o, [0, 0, 0], 0.5 * 35 / 1.5 / tanV, n, n), img = new Float32Array(n * n * 3), dep = new Float32Array(n * n);
 for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) { const d = c.ray(x + 0.5, y + 0.5), k = y * n + x; dep[k] = d[1] < 0 ? -o[1] / d[1] : 1e9; img.fill(F[(n - 1 - y) * n + x], k * 3, k * 3 + 3); }
 drawCards(f, w.FS, c, { x0: 0, y0: 0, cw: n, ch: n, img, dep, own }, 1);
 return Float64Array.from({ length: n * n }, (_, k) => lum(img, k * 3));
};
/* 1b. level ground, a closed conifer stand everywhere, sun: only the canopy's own noise is left. Sampled as the picture shows it (the step along the view as much longer as the view shortens it): rows on the screen are the fault, and so are
   streaks (a grain that is round on the ground lies pressed flat there); the grain itself is stretched along the view on purpose */
if (part === 'lattice') {
 for (const k of ['grTex', 'fnTex']) { const d = w.tex[k].image.data; d.fill(d instanceof Uint8Array ? 128 : 0); texDirty(w.tex[k]); }
 const G = w.tex.shTex.image.data; for (let i = 0; i < G.length; i += 4) G[i] = 255, G[i + 1] = 190, G[i + 2] = 255, G[i + 3] = 0; texDirty(w.tex.shTex);
 if (w.FS) w.FS.SD.swing = 0; /* as the two noises above: the tone of whole stands is no part of the pattern */
 const res = [];
 for (const D of [3000, 4500]) {
  w.camP.value.set(0, 1500, -D); const n = 160, st = 7, F0 = new Float64Array(n * n), pf = Math.hypot(D, 1500) * 2 * 0.486 / 799; let mean = 0;
  for (let s = 0; s < n * n; s += 512) { const p = [0, 1, 2].map(() => new Float64Array(1536)), q = [0, 1, 2].map(() => new Float64Array(1536)); for (let i = 0; i < 512; i++) for (let l = 0; l < 3; l++) { const k = Math.min(n * n - 1, s + i), o = i + l * 512; p[0][o] = (k % n - n / 2) * st + (l === 1 ? pf : 0); p[2][o] = (Math.floor(k / n) - n / 2) * st * D / 1500 + (l === 2 ? pf / 0.4 : 0); q[1][o] = 1; } const r = w.run({ p, nw: q }, 512); for (let i = 0; i < Math.min(512, n * n - s); i++) F0[s + i] = lum([0, 1, 2].map(k => (r.col[k] ?? r.col[0])[i])); }
  const F = withCards(F0, n, 190, 255, [0, 1500, -D], st);
  const srt = Float64Array.from(F).sort(), thr = srt[Math.floor(n * n * 0.9)]; for (let i = 0; i < n * n; i++) mean += F[i] = F[i] > thr ? 1 : 0; mean /= n * n;
  /* the cards are a real view: more gaps show in the near rows than in the far ones. That slow change (a curve of the 2nd degree through the rows' means) ends abruptly at the picture's edge, which would read as waves along the rows */
  const c2 = [0, 0, 0], leg = [() => 1, t => t, t => 1.5 * t * t - 0.5]; if (w.FS) for (let j = 0; j < n; j++) { const t = (2 * j + 1) / n - 1; let m = 0; for (let i = 0; i < n; i++) m += (F[j * n + i] - mean) / n; leg.forEach((f, q) => (c2[q] += m * f(t) * (2 * q + 1) / n)); }
  const slow = j => leg.reduce((a, f, q) => a + c2[q] * f((2 * j + 1) / n - 1), 0);
  /* power of every wave longer than 16 m, smoothed by nothing: rows of holes stand out as single tall peaks */
  const K = Math.floor(n * st / 16), row = new Float64Array(n * (K + 1) * 2); let sum = 0, cnt = 0, top = [0]; const P = [];
  for (let j = 0; j < n; j++) for (let a = 0; a <= K; a++) for (let i = 0; i < n; i++) { const f = -2 * Math.PI * a * i / n, v = F[j * n + i] - mean - slow(j); row[(j * (K + 1) + a) * 2] += v * Math.cos(f); row[(j * (K + 1) + a) * 2 + 1] += v * Math.sin(f); }
  for (let a = 0; a <= K; a++) for (let b = -K; b <= K; b++) { if (a * a + b * b < 9 || a * a + b * b > K * K || (!a && b < 0)) continue; let re = 0, im = 0; for (let j = 0; j < n; j++) { const f = -2 * Math.PI * b * j / n, u = row[(j * (K + 1) + a) * 2], v = row[(j * (K + 1) + a) * 2 + 1]; re += u * Math.cos(f) - v * Math.sin(f); im += u * Math.sin(f) + v * Math.cos(f); } P.push([re * re + im * im, a, b, Math.hypot(a, b)]); }
  /* against the mean of the waves of the same length (the noise has its own size: a ring, no fault) */
  for (const p of P) { let s = 0, k = 0; for (const q of P) if (Math.abs(q[3] - p[3]) < 2.5) s += q[0], k++; const r = p[0] / (s / k); if (r > top[0]) top = [r, n * st / p[3], Math.atan2(p[2], p[1]) * 180 / Math.PI]; }
  res.push([D, top, Math.log(P.length)]);
 }
 ok('no lattice in the painted stands', res.every(([, t, l]) => t[0] < l * 1.8), res.map(([D, t, l]) => `${D} m: strongest wave ${t[0].toFixed(1)} x the mean (${t[1].toFixed(0)} m, ${t[2].toFixed(0)} degrees), chance ${l.toFixed(1)}`).join('; '));
}
/* 5. level ground, a wood that covers 30 % from above, half conifer, one sample a screen pixel. Closed to one flat tone it is the grey smear of the valley floors; streaks = how much longer the pattern holds on along a pixel row than down a column */
if (part === 'low' || (part === 'low-cards' && w.FS)) {
 for (const k of ['grTex', 'fnTex']) { const d = w.tex[k].image.data; d.fill(d instanceof Uint8Array ? 128 : 0); texDirty(w.tex[k]); }
 const G = w.tex.shTex.image.data; for (let i = 0; i < G.length; i += 4) G[i] = 255, G[i + 1] = 77, G[i + 2] = 128, G[i + 3] = 0; texDirty(w.tex.shTex);
 const cot = 1 / Math.tan(11 * Math.PI / 180), n = 128, res = [], { N, CELL } = w.CM, wood = new Float32Array(N * N), rnd = mul(5);
 /* the same wood in the canopy map as canopy.js would write it: trees of 20 m2 at random, together 30 % */
 for (let k = (-Math.log(1 - 77 / 255) * (N * CELL) ** 2) / 20; k > 0; k--) wood[Math.floor(rnd() * N) * N + Math.floor(rnd() * N)] += 20 / CELL ** 2;
 wood.forEach((a, k) => (wood[k] = 255 * (1 - Math.exp(-a))));
 for (const D of [3000, 4200]) {
  const pf = Math.hypot(D, D / cot) / 1200, F0 = new Float64Array(n * n); w.camP.value.set(0, D / cot, -D); /* 1200 pixels a radian: 35 mm lens */
  for (let s = 0; s < n * n; s += 512) { const p = [0, 1, 2].map(() => new Float64Array(1536)), q = [0, 1, 2].map(() => new Float64Array(1536)); for (let i = 0; i < 512; i++) for (let l = 0; l < 3; l++) { const k = s + i, o = i + l * 512; p[0][o] = (k % n - n / 2 + (l === 1)) * pf; p[2][o] = (Math.floor(k / n) - n / 2 + (l === 2)) * pf * Math.hypot(1, cot); q[1][o] = 1; } const r = w.run({ p, nw: q }, 512); for (let i = 0; i < 512; i++) F0[s + i] = lum([0, 1, 2].map(k => (r.col[k] ?? r.col[0])[i])); }
  const own = new Float32Array(n * n), F = withCards(F0, n, wood, 128, [0, D / cot, -D], pf, own);
  const m = F.reduce((a, b) => a + b, 0) / n / n, v = F.reduce((a, b) => a + (b - m) ** 2, 0) / n / n, cor = (a, b) => { let c = 0, k = 0; for (let y = 0; y < n - b; y++) for (let x = 0; x < n - a; x++) c += (F[y * n + x] - m) * (F[(y + b) * n + x + a] - m), k++; return c / k / v; }, len = f => { let i = 1; while (i < 40 && f(i) > 0.4) i++; const a = f(i - 1), b = f(i); return i - 1 + (a - 0.4) / Math.max(1e-6, a - b); };
  res.push([D, part === 'low' ? F.filter(v => v > 0.4).length / n / n : own.reduce((a, b) => a + 1 - b, 0) / n / n, len(i => cor(i, 0)) / len(i => cor(0, i))]);
 }
 if (part === 'low-cards') {
  /* standing trees hide more of the ground at 11 degrees than a pattern painted on it: single trees put down at random (the groups' own sizes, as full cones) leave open what no crown nor its shadow along the view covers. The cards' groups stand closer together, so more has to be left */
  const { GROUPS, SD } = w.FS, k = (SD.size[0] + SD.size[1]) / 2, sum = f => [3, 4, 5].reduce((a, v) => a + GROUPS[v].reduce((b, t) => b + f(t, Math.sqrt(CRN[t.s][0] / Math.PI) * t.h * k), 0), 0), open = Math.exp(Math.log(1 - 77 / 255) * sum((t, r) => r * t.h * k * cot + Math.PI * r * r / 2) / sum((t, r) => Math.PI * r * r));
  ok('an open wood of cards in a low view', res.every(([, s, r]) => s >= open && s < 0.5 && r < 2), res.map(([D, s, r]) => `${D} m: ${(s * 100).toFixed(1)} % of the picture between the crowns (at least the ${(open * 100).toFixed(1)} that single trees at random leave), the pattern ${r.toFixed(1)} times as wide as high (at most 2)`).join('; '));
 } else ok('an open wood in a low view', res.every(([, s, r]) => s > 0.12 && r < 2), res.map(([D, s, r]) => `${D} m: snow in ${(s * 100).toFixed(0)} % of the pixels (at least 12), the pattern ${r.toFixed(1)} times as wide as high (at most 2)`).join('; '));
}
/* 4. shimmer: the ground of the aerial picture (macro-aerial-look.mjs, a slope of stands and clearings about 3 km away) with one sample a pixel, as the card draws it, against nine: what differs is what flickers as the camera moves */
if (part === 'shimmer') {
 const crop = [440, 530, 520, 575], W = crop[2] - crop[0], H = crop[3] - crop[1], dir = fs.mkdtempSync(path.join(os.tmpdir(), 'aerial-')), L = [1, 3].map(ss => { const f = path.join(dir, ss + '.bin'); execFileSync(process.execPath, [path.join(import.meta.dirname, 'macro-aerial-look.mjs'), path.join(dir, 'o.png'), crop.join(','), root], { env: { ...process.env, SS: ss, NOTREES: 1, DUMP: f }, stdio: 'ignore' }); const b = fs.readFileSync(f), a = new Float32Array(b.buffer, b.byteOffset, b.length / 4), o = new Float64Array(W * H); for (let i = 0; i < W * H * ss * ss; i++) { const x = i % (W * ss), y = Math.floor(i / (W * ss)); o[Math.floor(y / ss) * W + Math.floor(x / ss)] += lum(a, i * 3) / ss / ss; } return o; });
 fs.rmSync(dir, { recursive: true });
 const mean = L[1].reduce((a, b) => a + b, 0) / (W * H), con = Math.sqrt(L[1].reduce((a, b) => a + (b - mean) ** 2, 0) / (W * H)), rms = Math.sqrt(L[0].reduce((a, b, i) => a + (b - L[1][i]) ** 2, 0) / (W * H));
 ok('shimmer of the far ground', rms < 0.0238, `one sample a pixel is ${rms.toFixed(4)} off the mean of nine (rms; at most 0.0238: the smooth paint before it had 0.019), contrast of the picture ${con.toFixed(3)}`);
}
console.log(bad ? `${bad} FAILED` : 'all ok');
process.exitCode = bad ? 1 : 0;
