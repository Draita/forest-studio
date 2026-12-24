/* Share of steep rock per chunk square (pure): the 5 m fine grid hf (n x n, cell FC, origin -HALF) read at the level-6 squares of the 10 km quadtree (64 x 64 of 156.25 m);
   share = part of the cells steeper than 50 degrees. selectChunks splits steep level-5 chunks (9.75 m cells) once more inside 1.2 km: a steep face at 10 m cells is 11 pixels a cell at 1 km. */
export const STEEP_TAN = 1.19; /* 50 degrees */
export function steepMap(hf, n, FC, half) {
  const L = 64, out = new Float32Array(L * L), cnt = new Float32Array(L * L), sq = (2 * half) / L;
  for (let j = 1; j < n - 1; j++) {
    const bj = Math.min(L - 1, ((j * FC) / sq) | 0);
    for (let i = 1; i < n - 1; i++) {
      const gx = hf[j * n + i + 1] - hf[j * n + i - 1], gz = hf[(j + 1) * n + i] - hf[(j - 1) * n + i], k = bj * L + Math.min(L - 1, ((i * FC) / sq) | 0);
      cnt[k]++; if (gx * gx + gz * gz > 4 * FC * FC * STEEP_TAN * STEEP_TAN) out[k]++;
    }
  }
  for (let k = 0; k < L * L; k++) out[k] = cnt[k] ? out[k] / cnt[k] : 0;
  /* share(x0, z0, s): x0, z0 = the square's corner in scene metres, ox, oz = the scene position of the grid's corner (cx - ROOT / 2) */
  return (ox, oz) => (x0, z0, s) => {
    const a = Math.max(0, Math.round((x0 - ox) / sq)), b = Math.max(0, Math.round((z0 - oz) / sq)), m = Math.max(1, Math.round(s / sq)); let t = 0, c = 0;
    for (let j = b; j < Math.min(L, b + m); j++) for (let i = a; i < Math.min(L, a + m); i++) { t += out[j * L + i]; c++; }
    return c ? t / c : 0;
  };
}
