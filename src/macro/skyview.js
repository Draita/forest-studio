/* Sky view of the macro terrain: per grid point the cosine-weighted share of the sky it sees, from the 5 m eroded heights (fine.js hf) with a horizon sweep.
   Pure (no three.js, no DOM): runs in the macro worker (worker.js 'sky'), and node checks run it on known shapes (tools/graph/macro-skyview-check.mjs).
   V = mean over DIRS azimuths of cos^2(e'), e' = the horizon's elevation over the ground's own tangent plane along that azimuth (0 when the horizon lies below it):
   the irradiance of an overcast-free sky on a surface is the integral of cos(z) sin(z) dz = sin^2 z / 2 up to the horizon, so a flat open plane gives 1, a ridge top 1 and a V-gully with 45 degree walls
   1/sqrt(2) = 0.7071 at its bottom (the mean of 1 / (1 + cos^2 a)). A planar slope gives 1 whatever its tilt: the env light's own ground term is not counted twice.
   It depends on the terrain only (never the sun, the weather or the camera).
   Cost: a far pass on the 20 m lattice of hf (8 steps from 100 m to 1.9 km, DIRS tans stored per node), then per 10 m cell 4 near steps on hf (10-75 m) plus the far tans interpolated. */
export const SKY = { dirs: 16, near: [10, 22, 42, 75], far: [100, 160, 250, 380, 560, 830, 1250, 1900], step: 2 /* hf cells per output cell: 10 m */, lat: 4 /* hf cells per far node: 20 m */ };

export function skyView(hf, NF, FCELL, o = {}) {
 const t0 = Date.now();
 const D = o.dirs ?? SKY.dirs, NEAR = o.near ?? SKY.near, FAR = o.far ?? SKY.far, ST = SKY.step, LT = SKY.lat;
 const NS = ((NF - 1) / ST | 0) + 1, NL = ((NF - 1) / LT | 0) + 1;
 const dx = new Float64Array(D), dz = new Float64Array(D);
 for (let k = 0; k < D; k++) { dx[k] = Math.cos(2 * Math.PI * k / D); dz[k] = Math.sin(2 * Math.PI * k / D); }
 /* far lattice: heights every LT cells, the largest tan(elevation) per direction over the far steps, in cells of LT*FCELL metres */
 const LC = LT * FCELL, hc = new Float32Array(NL * NL);
 for (let j = 0; j < NL; j++) for (let i = 0; i < NL; i++) hc[j * NL + i] = hf[j * LT * NF + i * LT];
 const far = new Float32Array(D * NL * NL);
 const nfar = FAR.length, fsx = new Float64Array(D * nfar), fsz = new Float64Array(D * nfar);
 for (let k = 0; k < D; k++) for (let s = 0; s < nfar; s++) { fsx[k * nfar + s] = dx[k] * FAR[s] / LC; fsz[k * nfar + s] = dz[k] * FAR[s] / LC; }
 const lim = NL - 1.001;
 for (let j = 0; j < NL; j++) for (let i = 0; i < NL; i++) {
  const h0 = hc[j * NL + i];
  for (let k = 0; k < D; k++) {
   let m = -1e9;
   for (let s = 0; s < nfar; s++) {
    const x = i + fsx[k * nfar + s], z = j + fsz[k * nfar + s];
    if (x < 0 || z < 0 || x > lim || z > lim) break;
    const xi = x | 0, zi = z | 0, fx = x - xi, fz = z - zi, q = zi * NL + xi;
    const h = (hc[q] * (1 - fx) + hc[q + 1] * fx) * (1 - fz) + (hc[q + NL] * (1 - fx) + hc[q + NL + 1] * fx) * fz;
    const t = (h - h0) / FAR[s];
    if (t > m) m = t;
   }
   far[(k * NL + j) * NL + i] = m;
  }
 }
 /* the output: NS x NS cells of ST * FCELL metres */
 const out = new Uint8Array(NS * NS), CM = ST * FCELL, limf = NF - 1.001, nn = NEAR.length;
 const nsx = new Float64Array(D * nn), nsz = new Float64Array(D * nn);
 for (let k = 0; k < D; k++) for (let s = 0; s < nn; s++) { nsx[k * nn + s] = dx[k] * NEAR[s] / FCELL; nsz[k * nn + s] = dz[k] * NEAR[s] / FCELL; }
 const hs = (i, j) => hf[Math.min(NF - 1, Math.max(0, j)) * NF + Math.min(NF - 1, Math.max(0, i))];
 const ratio = CM / LC; /* output cell -> far node */
 for (let oj = 0; oj < NS; oj++) for (let oi = 0; oi < NS; oi++) {
  const ci = oi * ST, cj = oj * ST, h0 = hf[cj * NF + ci];
  const gx = (hs(ci + ST, cj) - hs(ci - ST, cj)) / (2 * ST * FCELL), gz = (hs(ci, cj + ST) - hs(ci, cj - ST)) / (2 * ST * FCELL);
  const fu = Math.min(lim, oi * ratio), fv = Math.min(lim, oj * ratio), fi = fu | 0, fj = fv | 0, fx0 = fu - fi, fz0 = fv - fj, fq = fj * NL + fi;
  let sum = 0;
  for (let k = 0; k < D; k++) {
   let m = -1e9;
   for (let s = 0; s < nn; s++) {
    const x = ci + nsx[k * nn + s], z = cj + nsz[k * nn + s];
    if (x < 0 || z < 0 || x > limf || z > limf) break;
    const xi = x | 0, zi = z | 0, fx = x - xi, fz = z - zi, q = zi * NF + xi;
    const h = (hf[q] * (1 - fx) + hf[q + 1] * fx) * (1 - fz) + (hf[q + NF] * (1 - fx) + hf[q + NF + 1] * fx) * fz;
    const t = (h - h0) / NEAR[s];
    if (t > m) m = t;
   }
   const b = k * NL * NL + fq, fa = (far[b] * (1 - fx0) + far[b + 1] * fx0) * (1 - fz0) + (far[b + NL] * (1 - fx0) + far[b + NL + 1] * fx0) * fz0;
   if (fa > m) m = fa;
   const sl = gx * dx[k] + gz * dz[k]; /* the tangent plane's own tan(elevation) along this azimuth */
   if (m > sl) { const c = 1 + m * sl; sum += (c * c) / ((1 + m * m) * (1 + sl * sl)); } else sum += 1;
  }
  out[oj * NS + oi] = Math.round(sum / D * 255);
 }
 return { v: out, n: NS, cell: CM, ms: Date.now() - t0 };
}

/* a box-filtered pyramid of the byte grid (level 0 = the grid), for per-vertex reads at the vertex spacing: [{ v, n, cell }] down to ~ 60 cells */
export function skyPyramid(sky) {
 const L = [sky];
 while (L.at(-1).n > 64) {
  const a = L.at(-1), n = ((a.n - 1) >> 1) + 1, v = new Uint8Array(n * n);
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
   let s = 0, c = 0;
   for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) {
    const x = i * 2 + di, y = j * 2 + dj, w = (di ? 1 : 2) * (dj ? 1 : 2); /* tent weights */
    if (x < 0 || y < 0 || x >= a.n || y >= a.n) continue;
    s += a.v[y * a.n + x] * w; c += w;
   }
   v[j * n + i] = Math.round(s / c);
  }
  L.push({ v, n, cell: a.cell * 2 });
 }
 return L;
}
/* the value (0..1) at macro grid coordinates (x, z in metres from the centre, HALF = 5000), reading the pyramid level whose cell is about `spacing` metres */
export function skyAt(pyr, x, z, spacing = 0, HALF = 5000) {
 let l = 0; while (l < pyr.length - 1 && pyr[l + 1].cell <= spacing * 1.01) l++;
 const g = pyr[l], u = Math.min(g.n - 1.001, Math.max(0, (x + HALF) / g.cell)), v = Math.min(g.n - 1.001, Math.max(0, (z + HALF) / g.cell)), i = u | 0, j = v | 0, fx = u - i, fz = v - j, q = j * g.n + i;
 return ((g.v[q] * (1 - fx) + g.v[q + 1] * fx) * (1 - fz) + (g.v[q + g.n] * (1 - fx) + g.v[q + g.n + 1] * fx) * fz) / 255;
}
