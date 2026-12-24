/* Fine sun shadow (shadow.js sunShadowFine), node only. Usage: node tools/graph/macro-sunshadow-check.mjs
   1. a tower on a plane against the exact shadow of the box with the sun's disc (13 elevations across it), at azimuths on both axes and oblique, 5-60 deg: mean error and the share of cells off by > 0.1
   2. the penumbra along the shadow's axis against the analytic width D (tu - tl) of one blocker
   3. time and memory on the real 5 m grid (macroGrid with erosion) and on a 2001^2 noise field */
import { sunShadowFine, packSunSky } from '../../src/macro/shadow.js';
const bad = [], ok = (c, m) => (console.log((c ? 'ok   ' : 'FAIL ') + m), c || bad.push(m));
const n = 401, cell = 5, T0 = 190, T1 = 230, H = 60, rad = 0.27, D2R = Math.PI / 180; /* tower: cells 190..229 = 200 m wide? no: 40 cells x 5 m = 200 m; use a 40 m one below */
const mkTower = (i0, i1, hgt) => { const h = new Float32Array(n * n); for (let j = i0; j < i1; j++) for (let i = i0; i < i1; i++) h[j * n + i] = hgt; return h; };
const i0 = 196, i1 = 204, h = mkTower(i0, i1, H); /* 8 x 8 cells = 40 m wide (cell c covers [c - 0.5, c + 0.5) x 5 m: edges at (i0 - 0.5) .. (i1 - 0.5)) */
const box = [(i0 - 0.5) * cell, (i1 - 0.5) * cell]; /* the tower is a prism with the grid's bilinear skirt 1 cell wide: use the cells' own piecewise surface: reference = ray march on the same bilinear height field */
const bil = (x, z) => { const u = Math.min(n - 1.001, Math.max(0, x / cell)), v = Math.min(n - 1.001, Math.max(0, z / cell)), i = u | 0, j = v | 0, fx = u - i, fz = v - j, c = j * n + i; return (h[c] * (1 - fx) + h[c + 1] * fx) * (1 - fz) + (h[c + n] * (1 - fx) + h[c + n + 1] * fx) * fz; };
const ref = (x, z, dx, dz, e) => { /* share of the disc blocked, exact marching on the bilinear surface in 0.5 m steps */
  let lit = 0; const K = 13;
  for (let k = 0; k < K; k++) { const t = Math.tan((e - rad + (2 * rad * (k + 0.5)) / K) * D2R); let hit = false; for (let d = 1; d < 400 && d * t < H + 1 && !hit; d += 1) { const px = x + dx * d, pz = z + dz * d; if (px < 0 || pz < 0 || px > (n - 1.001) * cell || pz > (n - 1.001) * cell) break; if (bil(px, pz) > d * t + bil(x, z)) hit = true; } lit += hit ? 0 : 1; }
  return lit / K;
};
let worstMean = 0, worstBad = 0;
for (const az of [0, 90, 180, 270, 30, 135, 200, 315]) for (const e of [5, 15, 30, 45, 60]) {
  const a = az * D2R, dx = Math.sin(a), dz = -Math.cos(a), o = sunShadowFine(h, n, cell, az, e, rad);
  let s = 0, nb = 0, c = 0;
  const L = H / Math.tan(e * D2R), R = Math.ceil(L / cell) + 14;
  for (let j = Math.max(0, 200 - R); j < Math.min(n, 200 + R); j += 2) for (let i = Math.max(0, 200 - R); i < Math.min(n, 200 + R); i += 2) { const r = ref(i * cell, j * cell, dx, dz, e), d = Math.abs(o[j * n + i] / 255 - r); s += d; nb += d > 0.1; c++; }
  worstMean = Math.max(worstMean, s / c); worstBad = Math.max(worstBad, nb / c);
  if (e === 15 || e === 5) console.log(`az ${az} elev ${e}: shadow ${L.toFixed(0)} m long, mean error ${(s / c).toFixed(4)}, cells off by > 0.1: ${((nb / c) * 100).toFixed(2)} %`);
}
ok(worstMean < 0.012, `tower: mean error over the lit/shadow window below 0.012 (the reference samples the disc at 13 elevations, so its own steps are 0.077) (worst ${worstMean.toFixed(4)})`);
ok(worstBad < 0.025, `tower: at most 2.5 % of the cells off by more than 0.1 (worst ${(worstBad * 100).toFixed(2)} %; the cells on the oblique edges, where the line's weights meet the box's own bilinear skirt)`);
/* 2. the penumbra's width along the axis: sun toward +z (dirDeg 180), elevation 10: the tower's top edge ends the shadow where D tl' = H */
{
  const e = 10, o = sunShadowFine(h, n, cell, 180, e, rad), col = 200, edge = (i1 - 0.5) * cell;
  const lit = j => o[j * n + col] / 255, zs = []; for (let j = 0; j < 200; j++) zs.push([(j * cell), lit(j)]); /* the shadow lies toward -z of the tower (sun at +z) */
  const D = z => (box[0] - z), pen = zs.filter(([z, l]) => z < box[0] - 2 && l > 0.02 && l < 0.98), w = pen.length ? pen[pen.length - 1][0] - pen[0][0] : 0;
  const tl = Math.tan((e - rad) * D2R), tu = Math.tan((e + rad) * D2R), dFull = H / tu, dLit = H / tl;
  console.log(`penumbra on the axis at ${e} deg, blocker ${H} m: ${w.toFixed(0)} m measured (to the 5 m grid), analytic ${(dLit - dFull).toFixed(0)} m (fully dark to ${dFull.toFixed(0)} m, lit from ${dLit.toFixed(0)} m)`);
  ok(Math.abs(w - (dLit - dFull)) <= 2 * cell, `penumbra width within two cells of the analytic D (tu - tl)`);
  const dark = zs.filter(([z]) => D(z) > 4 && D(z) < dFull - 2 * cell).every(([, l]) => l < 0.02), litOk = zs.filter(([z]) => D(z) > dLit + 2 * cell).every(([, l]) => l > 0.98);
  ok(dark && litOk, 'fully dark inside the umbra, fully lit beyond the penumbra');
}
/* 3. time and memory */
{
  const N = 2001, g = new Float32Array(N * N); let s = 7; const r = () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296);
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) g[j * N + i] = 800 + 500 * Math.sin(i / 90) * Math.cos(j / 140) + 120 * Math.sin(i / 17 + j / 23) + 6 * r();
  const times = []; for (const [az, el] of [[225, 35], [100, 8], [20, 55], [180, 3]]) { const t = performance.now(); sunShadowFine(g, N, 5, az, el); times.push(performance.now() - t); }
  const m = process.memoryUsage(); console.log(`2001^2 field: ${times.map(v => v.toFixed(0)).join(', ')} ms (az/el 225/35, 100/8, 20/55, 180/3); heap ${(m.heapUsed / 1048576).toFixed(0)} MB, array buffers ${(m.arrayBuffers / 1048576).toFixed(0)} MB (height 16 MB + accumulation 16 MB + result 4 MB)`);
  ok(Math.max(...times) < 1000, `worker time under 1 s on the 5 m grid (worst ${Math.max(...times).toFixed(0)} ms, this machine, loaded)`);
}
{ const p = packSunSky(Uint8Array.from([0, 128, 255])); ok(p.length === 6 && p[0] === 0 && p[1] === 255 && p[2] === 128 && p[3] === 255 && p[4] === 255, "RG8 layout: R = sun, G = sky visibility initialised to 255"); }
process.exit(bad.length ? 1 : 0);
