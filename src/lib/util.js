

export const D2R = Math.PI / 180;
export const mul = a => () => { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
// tileable 4D-noise heights over an N² torus: f(n, u, v) with n(fu, fv, s) (lib/tex.js normTex turns them into a normal map; snowgen.js uses them raw)
export function normH(createNoise4D, N, f, k = 2) {
 const n4 = createNoise4D(mul(N + k * 97)), h = new Float32Array(N * N), T = 6.2832;
 for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) { const a = i / N * T, b = j / N * T; h[j * N + i] = f((u, v, s = 1) => n4(Math.cos(a) * u * s, Math.sin(a) * u * s, Math.cos(b) * v * s, Math.sin(b) * v * s), i / N, j / N); }
 return h;
}
/* Math.hypot of two finite numbers, bit for bit (V8 scales by the larger one, then roots the sum), without the call and its array */
export const hyp = (a, b) => { a = Math.abs(a); b = Math.abs(b); const m = a > b ? a : b; if (m === 0) return 0; const r = (a > b ? b : a) / m; return Math.sqrt(1 + r * r) * m; };
export const sstep = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
export const dist3 = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]), lerp3 = (a, b, f) => [0, 1, 2].map(d => a[d] + (b[d] - a[d]) * f), wrapA = a => Math.atan2(Math.sin(a), Math.cos(a));
/* 3-vectors written out (same arithmetic as the map forms, which stay for other lengths): these run per vertex in the tree nodes */
export const nrm3 = v => { if (v.length !== 3) { const l = Math.hypot(...v) || 1; return v.map(x => x / l); } const l = Math.hypot(v[0], v[1], v[2]) || 1; return [v[0] / l, v[1] / l, v[2] / l]; }, add3 = (a, b, f = 1) => (a.length === 3 ? [a[0] + b[0] * f, a[1] + b[1] * f, a[2] + b[2] * f] : a.map((x, d) => x + b[d] * f)), dot3 = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const cross3 = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]], perp3 = d => nrm3(cross3(d, Math.abs(d[1]) < .9 ? [0, 1, 0] : [1, 0, 0]));
export const rot3 = (v, k, a) => { const c = Math.cos(a), s = Math.sin(a), kv = cross3(k, v), kd = dot3(k, v); return v.map((x, d) => x * c + kv[d] * s + k[d] * kd * (1 - c)); };
export const catmull = (a, b, c, d, t) => { const t2 = t * t, t3 = t2 * t; return [0, 1, 2].map(k => .5 * (2 * b[k] + (c[k] - a[k]) * t + (2 * a[k] - 5 * b[k] + 4 * c[k] - d[k]) * t2 + (3 * b[k] - a[k] - 3 * c[k] + d[k]) * t3)); }; // Catmull-Rom point between b and c (a, d: the neighbours)
export const rj = r => (a, b) => a + r() * (b - a), rg = r => () => { let s = 0; for (let q = 6; q--;) s += r(); return s - 3; }; // from a r() stream: uniform in [a, b), and a ~N(0, .7) draw (six uniforms summed)
