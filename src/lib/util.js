

export const D2R = Math.PI / 180;
export const mul = a => () => { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
export const sstep = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
export const dist3 = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]), lerp3 = (a, b, f) => [0, 1, 2].map(d => a[d] + (b[d] - a[d]) * f), wrapA = a => Math.atan2(Math.sin(a), Math.cos(a));
export const nrm3 = v => { const l = Math.hypot(...v) || 1; return v.map(x => x / l); }, add3 = (a, b, f = 1) => a.map((x, d) => x + b[d] * f), dot3 = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const cross3 = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]], perp3 = d => nrm3(cross3(d, Math.abs(d[1]) < .9 ? [0, 1, 0] : [1, 0, 0]));
export const rot3 = (v, k, a) => { const c = Math.cos(a), s = Math.sin(a), kv = cross3(k, v), kd = dot3(k, v); return v.map((x, d) => x * c + kv[d] * s + k[d] * kd * (1 - c)); };
