/* The measured relief of the rock tiles (rockTiles.js): the height of the very cliff scan the ground material shows (Poly Haven marble_cliff_03 displacement, CC0, Amal Kumar; the blue channel of rock_cliff_pack_2k.jpg,
   packed to 512 x 512 raw by tools/pack-rock-height.py). groundNodes (chunks.js) reads that jpg triplanar at 14 m per tile: u = z, v = y for the x axis; u = x, v = z for y; u = x, v = y for z (y = the height across the beds, yL there; the caller gives it), uv = P / 14, three.js flipY
   (v = 1 is the top row of the file) and RepeatWrapping. photoRel reads the same file in the same planes with the same weights (|n|^WPOW, sharper than the shader's 4 so two projections rarely mix), so the ledges, blocks and cracks of
   the mesh lie under those of the photo. Pure (no DOM): workers, main thread and node checks all call it after setRockPhoto(bytes).
   A mip chain (2 x 2 boxes) stands for the blur to a tier's cell size: a sample at spacing h reads the level whose texel is BLUR * h (trilinear), or the 8 bit steps and the 2.7 cm crack edges alias. */
export const REL_AMP = 0.45; /* metres between the 5 % and the 95 % quantile of the height at the full 14 m scale: the one constant for the size of the relief */
export const WPOW = 6, BLUR = 0.5, TILE_M = 14, NP = 512;
let LV = null, MED = 0, SC = 0;
export function setRockPhoto(bytes) {
  const a = Float32Array.from(bytes), q = Float32Array.from(a).sort(), lv = [a];
  MED = q[(q.length * 0.5) | 0]; SC = REL_AMP / (q[(q.length * 0.95) | 0] - q[(q.length * 0.05) | 0]);
  for (let n = NP; n > 1; n >>= 1) { const s = lv[lv.length - 1], h = n >> 1, d = new Float32Array(h * h); for (let r = 0; r < h; r++) for (let c = 0; c < h; c++) d[r * h + c] = (s[2 * r * n + 2 * c] + s[2 * r * n + 2 * c + 1] + s[(2 * r + 1) * n + 2 * c] + s[(2 * r + 1) * n + 2 * c + 1]) / 4; lv.push(d); }
  LV = lv;
}
export const photoReady = () => LV !== null;
/* the mip level whose texel is BLUR * h metres at 14 m per tile */
export const levelFor = h => Math.min(NP.toString(2).length - 1, Math.max(0, Math.log2(BLUR * h * NP / TILE_M)));
const samp = (A, n, u, v) => { const c = u * n - 0.5, r = (1 - v) * n - 0.5, c0 = Math.floor(c), r0 = Math.floor(r), fc = c - c0, fr = r - r0, m = n - 1, a = c0 & m, b = (c0 + 1) & m, p = r0 & m, q = (r0 + 1) & m; return (A[p * n + a] * (1 - fc) + A[p * n + b] * fc) * (1 - fr) + (A[q * n + a] * (1 - fc) + A[q * n + b] * fc) * fr; };
const lev = (l, u, v) => { const l0 = Math.min(Math.floor(l), 8), f = Math.min(1, l - l0); return samp(LV[l0], NP >> l0, u, v) * (1 - f) + samp(LV[l0 + 1], NP >> (l0 + 1), u, v) * f; };
/* the weights of the three planes from the (smooth) normal: |n|^WPOW, sum 1 */
export function planeW(nx, ny, nz, out = [0, 0, 0]) { const a = Math.abs(nx) ** WPOW, b = Math.abs(ny) ** WPOW, c = Math.abs(nz) ** WPOW, s = a + b + c; out[0] = a / s; out[1] = b / s; out[2] = c / s; return out; }
/* the relief height in metres at the world point (x, y, z): 0 at the median, REL_AMP between the 5 and 95 % quantile; l = mip level (levelFor(h)); w = planeW */
export function photoRel(x, y, z, w, l) {
  let s = 0;
  if (w[0] > 0.002) s += w[0] * lev(l, z / TILE_M, y / TILE_M);
  if (w[1] > 0.002) s += w[1] * lev(l, x / TILE_M, z / TILE_M);
  if (w[2] > 0.002) s += w[2] * lev(l, x / TILE_M, y / TILE_M);
  return globalThis.NOREL ? 0 : (s - MED) * SC;
}
/* the albedo planes for the preview and the checks use the same uv: texture reads of the jpg itself are in tools/graph/macro-rocktiles-look.mjs */
