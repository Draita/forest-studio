/* node tools/graph/macro-beds-check.mjs [root] [out.f32] : the bedding of a big face as Live draws it from the air. The face 670 to 1000 m from the camera 420 m over the window (looking at (-800, 680), 35 mm, 1200 x 800; the crop 520,430 to
   820,730) stood in level courses of one thickness: the 23 m read of the cliff photo, lit through the bump map. The ground shader's own source with the photo itself (aerialGround.mjs, photo) on the mesh the chunks draw (sample.js top at
   the cells of selectChunks), lit by the sun and the sky; in windows of 48 pixels that are all rock, the share of the contrast at 4 to 22 pixels (2.5 to 14 m) that lies in lines within 10 degrees of level: 0.11 where no direction is
   favoured, 0.09 for this face without the bump map, 0.17 for the courses (a still of the app gave 0.14 the same way).
   [out.f32]: 300 x 300 x 8 floats a pixel: distance, x, y, z, albedo, n . sun, n.y, rock. No GPU, no browser; about 50 s. */
import fs from 'fs';
import path from 'path';
import { pathToFileURL } from 'url';
import { world, camera, heights, march, shade } from './aerialGround.mjs';
const root = path.resolve(process.argv[2] ?? path.join(import.meta.dirname, '../..')), U = f => import(pathToFileURL(path.join(root, 'src/macro', f)).href), N = 300, X0 = 520, Y0 = 430;
const [CG, ST, FI, H] = await Promise.all(['chunkgrid.js', 'steepMap.js', 'fine.js', 'height.js'].map(U));
const w = await world(root, { scene: { s: { sun: { azim: 300, elev: 40, intensity: 2 } } }, photo: true, terms: ['rockD'] }), M = heights(w), { S, wx, wz } = w;
const c = camera(w, [0, M(0, 0) + 420, 0], [-800, M(-800, 680), 680], 35, 1200, 800);
/* the mesh: the chunks' cells and triangles */
const sel = CG.selectChunks(-wx, -wz, ...c.o, 300, S.M(0, 0), null, ST.steepMap(w.g.hf, FI.NF, FI.FCELL, H.HALF)(-wx - 5000, -wz - 5000)), Q = 78.125, cells = new Map(), top = new Map();
for (const k of sel) { const n = Math.max(1, Math.round(k.size / Q)), a = Math.floor((k.x0 + wx + 5000) / Q + 0.01), b = Math.floor((k.z0 + wz + 5000) / Q + 0.01); for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) cells.set(a + i + ',' + (b + j), k.size / 32); }
const V = (i, j, e) => { const k = e + ',' + i + ',' + j; let v = top.get(k); if (v === undefined) top.set(k, (v = S.top(i * e - wx - 5000, j * e - wz - 5000, e))); return v; };
const D = (x, z) => { const a = x + wx + 5000, b = z + wz + 5000, e = cells.get(Math.floor(a / Q) + ',' + Math.floor(b / Q)) ?? 19.53125, i = Math.floor(a / e), j = Math.floor(b / e), u = a / e - i, v = b / e - j; return u + v <= 1 ? V(i, j, e) * (1 - u - v) + V(i + 1, j, e) * u + V(i, j + 1, e) * v : V(i + 1, j + 1, e) * (u + v - 1) + V(i, j + 1, e) * (1 - u) + V(i + 1, j, e) * (1 - v); };
const px = [], out = new Float32Array(N * N * 8), terms = [];
for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) { const x = X0 + i + 0.5, y = Y0 + j + 0.5, d = c.ray(x, y), t = march(M, c.o, d) || 9000; let s = t - 40; while (s < t + 80 && c.o[1] + d[1] * s > D(c.o[0] + d[0] * s, c.o[2] + d[2] * s)) s += 0.7; px.push([s, d, c.ray(x + 1, y), c.ray(x, y + 1)]); }
const run = w.run; w.run = (a, b) => { const r = run(a, b); r.cov = r.rockD; return r; }; /* shade() hands one named term through */
const R = shade(w, c, D, px, 4.88), lum = new Float64Array(N * N), rock = new Uint8Array(N * N);
for (let p = 0; p < N * N; p++) {
 const [s, d] = px[p], n = [R[p * 8 + 3], R[p * 8 + 4], R[p * 8 + 5]], a = R[p * 8] * 0.2126 + R[p * 8 + 1] * 0.7152 + R[p * 8 + 2] * 0.0722, ns = n[0] * w.sun[0] + n[1] * w.sun[1] + n[2] * w.sun[2];
 lum[p] = a * (1.2 * Math.max(0, ns) + 0.5 + 0.5 * n[1]); rock[p] = R.cov[p] > 0.9 ? 1 : 0; out.set([s, c.o[0] + d[0] * s, c.o[1] + d[1] * s, c.o[2] + d[2] * s, a, ns, n[1], R.cov[p]], p * 8);
}
if (process.argv[3]) fs.writeFileSync(process.argv[3], Buffer.from(out.buffer));
/* the windows' spectra (a plain DFT: 48 x 48) */
const B = 48, han = Array.from({ length: B }, (_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (B - 1))), cs = Array.from({ length: B }, (_, i) => Math.cos((2 * Math.PI * i) / B)), sn = Array.from({ length: B }, (_, i) => Math.sin((2 * Math.PI * i) / B));
let nw = 0, lev = 0; const per = [0, 0, 0, 0];
for (let j = 0; j + B < N; j += 12) for (let i = 0; i + B < N; i += 12) {
 let r = 0, a0 = 1e9, a1 = 0; const v = []; for (let b = 0; b < B; b++) for (let a = 0; a < B; a++) { const p = (j + b) * N + i + a; r += rock[p]; a0 = Math.min(a0, px[p][0]); a1 = Math.max(a1, px[p][0]); v.push(lum[p]); }
 if (r < 0.985 * B * B || a1 - a0 > 160) continue;
 const md = [...v].sort((p, q) => p - q)[(B * B) / 2]; let m = 0; const f = v.map(q => Math.min(3, q / md)); for (const q of f) m += q / f.length;
 const rowR = [], rowI = []; for (let b = 0; b < B; b++) for (let k = 0; k < B; k++) { let x = 0, y = 0; for (let a = 0; a < B; a++) { const q = (f[b * B + a] - m) * han[a] * han[b], t = (a * k) % B; x += q * cs[t]; y -= q * sn[t]; } rowR.push(x); rowI.push(y); }
 let all = 0, le = 0; const pe = [0, 0, 0, 0];
 for (let l = 0; l < B; l++) for (let k = 0; k < B; k++) {
  const fy = (l < B / 2 ? l : l - B) / B, fx = (k < B / 2 ? k : k - B) / B, q = Math.hypot(fx, fy); if (q <= 1 / 22 || q >= 1 / 4) continue;
  let x = 0, y = 0; for (let b = 0; b < B; b++) { const t = (b * l) % B, A = rowR[b * B + k], C = rowI[b * B + k]; x += A * cs[t] + C * sn[t]; y += C * cs[t] - A * sn[t]; }
  const E = x * x + y * y; all += E; if (Math.abs(fx) < Math.abs(fy) * Math.tan(Math.PI / 18)) { le += E; pe[1 / q < 6 ? 0 : 1 / q < 8 ? 1 : 1 / q < 14 ? 2 : 3] += E; }
 }
 nw++; lev += le / all; pe.forEach((q, k) => (per[k] += q / all));
}
const ok = nw > 40 && lev / nw < 0.13;
console.log(`${ok ? 'ok  ' : 'FAIL'} ${nw} windows of rock: ${(lev / nw).toFixed(3)} of the contrast lies in level lines (at most 0.130; no favoured direction 0.111); by their period of 4-6, 6-8, 8-14, 14-22 pixels (0.64 m of height each): ${per.map(v => (v / nw).toFixed(3)).join(' ')}`);
process.exit(ok ? 0 : 1);
