/* Render mode from the air: where the ground colour texels should go, and which trees to trace. Pure arrays (node proves it: tools/graph/macro-tracer-plan-check.mjs); tracer.js and forestPT.js use it.
   A 35 mm lens on a full frame sensor sees 2 x 18 / 35 = 1.029 widths per metre of distance, so one image pixel covers PIXEL x d metres (d: the distance from the camera, slant), PIXEL = 1.029 / width:
   0.000536 d at 1920 px, 0.00114 d at 900 px. A colour texel should not be wider than K = 1.2 pixels. The old tiers (a 2.5 km square at 0.61 m, the 10 km map at 2.4 m, steep atlases 6 px/m to 400 m and
   0.6 px/m beyond) spend their texels on the whole map; from the air only the frustum's footprint is seen, and its texel need grows with the distance, so bands of the footprint (axis-aligned rectangles,
   ratio R in slant distance from one band to the next) are baked each at its own texel, within a memory budget. */
export const HALF_W = 18 / 35; // half the sensor width over the focal length
export const pixelAt = (d, W = 1920) => (2 * HALF_W * d) / W; // metres one image pixel covers at slant distance d
export const K_TEXEL = 1.0; // the widest a ground texel may be, in pixels
export const TILE_MAX = 4096;

/* the ground the camera sees: rays (unit vectors from o) marched against ground(x, z); [{ x, z, d (slant) }] for the rays that hit within maxT */
export function footprint(o, rays, ground, maxT = 3300, fine = false) { /* fine: short first steps, for ground at a person's feet */
 const pts = [];
 for (const r of rays) {
  let t = 0, y0 = o.y - ground(o.x, o.z), hit = -1;
  if (y0 <= 0) continue;
  for (let step = 8; t < maxT; ) {
   const t2 = t + Math.max(fine ? Math.min(step, 1 + t * 0.1) : step, t * 0.012), x = o.x + r[0] * t2, z = o.z + r[2] * t2, y = o.y + r[1] * t2 - ground(x, z);
   if (y <= 0) { let a = t, b = t2; for (let i = 0; i < 12; i++) { const m = (a + b) / 2; if (o.y + r[1] * m - ground(o.x + r[0] * m, o.z + r[2] * m) <= 0) b = m; else a = m; } hit = (a + b) / 2; break; }
   t = t2;
  }
  if (hit > 0) pts.push({ x: o.x + r[0] * hit, z: o.z + r[2] * hit, d: hit });
 }
 return pts;
}

/* bands of the footprint by slant distance: edges dmin, dmin R, dmin R^2 ...; per band the bounding rectangle of its points (padded), the texel K x pixel(its nearest distance) (coarser if the rectangle would
   need over TILE_MAX texels a side), rounded up to a multiple of 8 px. The smallest R (1.25 up to 3) and then K (up from 1.2) that keep the total under the budget (texels). */
export function planBands(pts, { W = 1920, k = K_TEXEL, budget = 16.7e6, pad = 30, dmaxCap = 3300, near = 20, padK = Infinity } = {}) { /* near: the nearest band starts there at the least; the pad is padK of the band's distance at most */
 if (!pts.length) return { bands: [], texels: 0, ratio: 1, k };
 const dmin = Math.max(near, Math.min(...pts.map(p => p.d)) * 0.98);
 for (let kk = k; kk <= k * 4; kk *= 1.15) for (let R = 1.25; R <= 3.01; R += 0.125) {
  const bands = [];
  for (let e = dmin, i = 0; e < dmaxCap; e *= R, i++) {
   const e1 = e * R, P = pts.filter(p => p.d >= e && p.d < e1);
   if (!P.length) continue;
   const w = Math.min(pad, e * padK);
   let x0 = Math.min(...P.map(p => p.x)) - w, x1 = Math.max(...P.map(p => p.x)) + w, z0 = Math.min(...P.map(p => p.z)) - w, z1 = Math.max(...P.map(p => p.z)) + w;
   let tex = kk * pixelAt(e, W);
   const need = Math.max((x1 - x0) / tex, (z1 - z0) / tex);
   if (need > TILE_MAX) tex = Math.max(x1 - x0, z1 - z0) / TILE_MAX;
   const pw = Math.ceil((x1 - x0) / tex / 8) * 8, ph = Math.ceil((z1 - z0) / tex / 8) * 8;
   bands.push({ d0: e, d1: e1, x0, z0, x1: x0 + pw * tex, z1: z0 + ph * tex, texel: tex, pw, ph, n: P.length });
  }
  const texels = bands.reduce((q, b) => q + b.pw * b.ph, 0);
  if (texels <= budget) return { bands, texels, ratio: R, k: kk, dmin };
 }
 return null;
}

/* steep atlases by slant distance: [reach (slant m), patch cell m, px per metre] nearest first; density 1 / (K pixel(edge)) of the nearest edge of each tier, the last tier open */
export function steepTiers(dmin, { W = 1920, k = K_TEXEL, n = 3, dmax = 3300, px = [] } = {}) {
 const R = Math.pow(dmax / Math.max(dmin, 30), 1 / n), t = [];
 for (let i = 0, e = Math.max(dmin, 30); i < n; i++, e *= R) t.push([i === n - 1 ? Infinity : e * R, Math.max(24, Math.min(240, e * R * 0.12)), Math.min(24, 1 / (k * pixelAt(e, W))), px[i] || TILE_MAX, true]);
 return t;
}

/* what the camera can see, for the steep atlases (a face that is out of view or hidden stays in the top tiles). B = { fwd, right, up (unit vectors), tanH, tanV } of the camera at o.
   Frustum: widened by `widen` plus the sphere radius r (40 m); behind the camera only the 60 m round it. Horizon: for each of nAz azimuths the running maximum of tan(elevation) of the ground along the ray, stored at
   log spaced distances (x 1.04 from 20 m); a point is hidden when its top (y + 25 m) lies under the horizon of everything nearer on that azimuth and its two neighbours (a 20 m grid is cheap, the bins are 0.5 degrees). */
export function horizonTable(o, ground, { maxD = 5200, nAz = 720 } = {}) {
 const nb = Math.ceil(Math.log(maxD / 20) / Math.log(1.04)) + 2, tab = new Float32Array(nAz * nb).fill(-9);
 for (let a = 0; a < nAz; a++) {
  const ca = Math.cos(((a + 0.5) / nAz) * Math.PI * 2), sa = Math.sin(((a + 0.5) / nAz) * Math.PI * 2);
  let mx = -9, k = 0;
  for (let d = 10; d <= maxD; d += Math.max(8, d * 0.008)) {
   const kb = Math.max(0, Math.floor(Math.log(d / 20) / Math.log(1.04)) + 1);
   while (k <= kb && k < nb) tab[a * nb + k++] = mx; // the horizon of everything nearer than this bin
   mx = Math.max(mx, (ground(o.x + ca * d, o.z + sa * d) - o.y) / d);
  }
  while (k < nb) tab[a * nb + k++] = mx;
 }
 return { tab, nAz, nb, o };
}
export function hiddenBy(H, x, y, z, up = 25) {
 const { tab, nAz, nb, o } = H, dx = x - o.x, dz = z - o.z, d = Math.hypot(dx, dz);
 if (d < 60) return false;
 const a = Math.floor(((Math.atan2(dz, dx) / (Math.PI * 2) + 1) % 1) * nAz), k = Math.min(nb - 1, Math.max(0, Math.floor(Math.log(d / 20) / Math.log(1.04))));
 const h = Math.min(tab[a * nb + k], tab[((a + 1) % nAz) * nb + k], tab[((a + nAz - 1) % nAz) * nb + k]);
 return (y + up - o.y) / d < h - 0.002;
}
export function cameraVis(o, B, H, { widen = 1.25, r = 40 } = {}) {
 return (x, y, z) => {
  const dx = x - o.x, dy = y - o.y, dz = z - o.z, zc = dx * B.fwd[0] + dy * B.fwd[1] + dz * B.fwd[2];
  if (zc <= 0) { if (Math.hypot(dx, dy, dz) > 60) return false; }
  else if (Math.abs(dx * B.right[0] + dy * B.right[1] + dz * B.right[2]) - r > zc * B.tanH * widen || Math.abs(dx * B.up[0] + dy * B.up[1] + dz * B.up[2]) - r > zc * B.tanV * widen) return false;
  return !(H && hiddenBy(H, x, y, z));
 };
}

/* trees to trace. rec: { data (x, y, z, w per tree, sorted by shape then priority high first), start[k], counts[k] }; keep(d): the share of trees kept at distance d (the painted canopy takes over where it falls),
   inView(x, y, z): the widened frustum. Returns [[d, k, x, y, z, w]] nearest first, at most max: over it every tree beyond near metres is thinned by priority (its rank in its shape) by one common step. */
export function pickTrees(recs, cp, inView, { max = 40000, near = 600, keep = () => 1, round = 60, minXZ = 0.8 } = {}) {
 const T = [];
 for (const r of recs)
  for (let k = 0; k < r.counts.length; k++)
   for (let n = r.counts[k], j = 0, i = r.start[k]; j < n; j++, i++) {
    const x = r.data[i * 4], y = r.data[i * 4 + 1], z = r.data[i * 4 + 2], w = r.data[i * 4 + 3], d = Math.hypot(x - cp.x, y - cp.y, z - cp.z);
    if (!w || Math.hypot(x - cp.x, z - cp.z) < minXZ) continue;
    if (d > round && !inView(x, y, z)) continue;
    if (j >= n * keep(d)) continue; // priority rank within its shape against the share kept at this distance
    T.push([d, k, x, y, z, w, j / Math.max(1, n)]);
   }
 if (T.length > max) {
  const nearN = T.filter(t => t[0] < near).length, far = T.filter(t => t[0] >= near).sort((a, b) => a[6] - b[6]);
  far.length = Math.max(0, Math.min(far.length, max - nearN));
  T.splice(0, T.length, ...T.filter(t => t[0] < near), ...far);
 }
 return T.sort((a, b) => a[0] - b[0]);
}
