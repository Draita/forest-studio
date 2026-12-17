/* deterministic stand-in for a log / stump scan mesh (pure): n vertices on a log-shaped tube along x. seed picks length and radius. */
export const scanArrays = (seed, n = 160) => {
 const P = new Float32Array(n * 3);
 const N = new Float32Array(n * 3);
 const len = 2.5 + (seed % 7) * 0.4;
 const r = 0.2 + (seed % 5) * 0.03;
 for (let i = 0; i < n; i++) {
  const a = (i * 2.399963) % 6.283185;
  const x = ((i * 0.618034) % 1) * len - len / 2;
  P.set([x, Math.sin(a) * r, Math.cos(a) * r], 3 * i);
  N.set([0, Math.sin(a), Math.cos(a)], 3 * i);
 }
 let lo = Infinity;
 let hi = -Infinity;
 for (let i = 0; i < n; i++) {
  lo = Math.min(lo, P[3 * i]);
  hi = Math.max(hi, P[3 * i]);
 }
 return { P, N, n, L: hi - lo };
};
