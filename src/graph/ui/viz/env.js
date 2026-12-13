/* Live card sketches drawn from node params only (viewBox 0 0 200 80). Each fn(p) returns SVG inner markup. */
const n = (v, d) => (typeof v === 'number' && isFinite(v) ? v : d);
const cl = (v, a, b) => (v < a ? a : v > b ? b : v);
const f1 = v => Math.round(v * 10) / 10;
const AX = '<path d="M20 70H190M20 70V8" stroke="#555" fill="none"/>';
const txt = (x, y, s, a = 'start') => `<text x="${x}" y="${y}" font-size="7" fill="#aaa" text-anchor="${a}">${s}</text>`;
const line = (pts, c = '#4fc3f7') => `<polyline points="${pts.map(q => f1(q[0]) + ',' + f1(q[1])).join(' ')}" fill="none" stroke="${c}" stroke-width="1.2"/>`;
const vline = (x, s) => `<line x1="${f1(x)}" y1="8" x2="${f1(x)}" y2="70" stroke="#aaa" stroke-width="1" stroke-dasharray="3 2"/>${txt(f1(x), 78, s, 'middle')}`;
const smooth = t => t * t * (3 - 2 * t);

const curveAt = (pts, t) => {
 if (t <= pts[0][0]) return pts[0][1];
 for (let k = 1; k < pts.length; k++) if (t <= pts[k][0]) {
  const [x0, y0] = pts[k - 1], [x1, y1] = pts[k];
  return y0 + (y1 - y0) * (x1 === x0 ? 0 : (t - x0) / (x1 - x0));
 }
 return pts[pts.length - 1][1];
};

const remap = p => {
 const a = n(p.inMin, 0), b = n(p.inMax, 1), o0 = n(p.outMin, 0), o1 = n(p.outMax, 1);
 const cp = p.curve && Array.isArray(p.curve.pts) && p.curve.pts.length ? p.curve.pts : [[0, 0], [1, 1]];
 const span = b - a || 1, lo = Math.min(o0, o1), hi = Math.max(o0, o1), r = hi - lo || 1;
 const pts = [];
 for (let k = 0; k <= 40; k++) {
  let u = k / 40;
  const inp = a + (b - a) * u;
  if (p.clamp === false) u = (inp - a) / span;
  const y = o0 + (o1 - o0) * curveAt(cp, u);
  pts.push([20 + 170 * k / 40, 70 - 62 * cl((y - lo) / r, -0.1, 1.1)]);
 }
 return AX + line(pts) + txt(20, 78, a) + txt(190, 78, b, 'end') + txt(18, 70, o0, 'end') + txt(18, 12, o1, 'end');
};

const band = p => {
 const lo = n(p.lo, 0), hi = n(p.hi, 10), fe = Math.max(0, n(p.feather, 2));
 const a = Math.min(lo, hi), b = Math.max(lo, hi);
 const x0 = a - fe - (b - a) * 0.25 - 1, x1 = b + fe + (b - a) * 0.25 + 1, w = x1 - x0;
 const X = v => 20 + 170 * (v - x0) / w;
 const pts = [];
 for (let k = 0; k <= 60; k++) {
  const h = x0 + w * k / 60;
  const up = fe > 0 ? smooth(cl((h - (a - fe)) / fe, 0, 1)) : h >= a ? 1 : 0;
  const dn = fe > 0 ? smooth(cl((h - b) / fe, 0, 1)) : h >= b ? 1 : 0;
  pts.push([X(h), 70 - 60 * up * (1 - dn)]);
 }
 return AX + line(pts) + vline(X(a), a) + vline(X(b), b);
};

const slope = p => {
 const deg = p.unit === 'degrees', d = n(p.d, 0.75);
 const pts = [];
 for (let k = 0; k <= 40; k++) {
  const s = 2 * k / 40;
  pts.push([20 + 170 * k / 40, 70 - 62 * (deg ? Math.atan(s) / (Math.PI / 2) : s / 2)]);
 }
 return AX + line(pts) + txt(190, 78, 'rise/run 2', 'end') + txt(22, 12, (deg ? 'deg' : 'run') + ' d=' + d) + vline(20 + 170 * 0.5, '1');
};

const hash = (x, z, s) => {
 let h = Math.imul(x, 0x27d4eb2d) ^ Math.imul(z, 0x165667b1) ^ s;
 h = Math.imul(h ^ h >>> 15, 0x2c1b3c6d);
 h = Math.imul(h ^ h >>> 12, 0x297a2d39);
 return ((h ^ h >>> 15) >>> 0) / 4294967296;
};
const vn = (x, z, s) => {
 const ix = Math.floor(x), iz = Math.floor(z), fx = smooth(x - ix), fz = smooth(z - iz);
 const a = hash(ix, iz, s), b = hash(ix + 1, iz, s), c = hash(ix, iz + 1, s), d = hash(ix + 1, iz + 1, s);
 return (a + (b - a) * fx) * (1 - fz) + (c + (d - c) * fx) * fz;
};
const swatch = (freq, oct, gain, seed) => {
 let s = '';
 for (let j = 0; j < 8; j++) for (let i = 0; i < 20; i++) {
  let amp = 1, fr = freq * 2, sum = 0, nm = 0;
  for (let o = 0; o < oct; o++) { sum += amp * vn(i * fr, j * fr, seed + o * 101); nm += amp; amp *= gain; fr *= 2; }
  const g = Math.round(255 * cl(sum / nm, 0, 1));
  s += `<rect x="${i * 10}" y="${j * 10}" width="10" height="10" fill="rgb(${g},${g},${g})"/>`;
 }
 return s;
};
// field.noise: scale in m over a 100 m size (sketch spans 40 cells = size)
const fnoise = p => swatch(cl(n(p.size, 100) / Math.max(n(p.scale, 20), 1) / 40, 0.01, 2), cl(Math.round(n(p.octaves, 3)), 1, 6), n(p.gain, 0.5), 7);
// terrain.noise: scale is 1/m; hills = contrast
const tnoise = p => {
 const k = cl(n(p.hills, 1.5) / 6, 0.15, 1);
 return swatch(cl(n(p.scale, 0.01) * 12, 0.01, 2), 2, 0.5, Math.round(n(p.seed, 3))).replace(/rgb\((\d+),\d+,\d+\)/g, (m, g) => { const v = Math.round(128 + (g - 128) * k); return `rgb(${v},${v},${v})`; });
};

const compass = (p, dirDeg, len) => {
 const a = dirDeg * Math.PI / 180, cx = 100, cy = 42, R = 30;
 const L = R * cl(len, 0.1, 1), x = cx + Math.cos(a) * L, y = cy + Math.sin(a) * L;
 const hx = Math.cos(a + 2.7) * 6, hy = Math.sin(a + 2.7) * 6, gx = Math.cos(a - 2.7) * 6, gy = Math.sin(a - 2.7) * 6;
 return `<circle cx="${cx}" cy="${cy}" r="${R}" fill="none" stroke="#555"/>${txt(cx, cy - R - 3, 'N', 'middle')}` +
  `<line x1="${cx}" y1="${cy}" x2="${f1(x)}" y2="${f1(y)}" stroke="#64b5f6" stroke-width="1.8"/>` +
  `<polygon points="${f1(x)},${f1(y)} ${f1(x + hx)},${f1(y + hy)} ${f1(x + gx)},${f1(y + gy)}" fill="#64b5f6"/>`;
};
const wind = p => compass(p, n(p.direction, 30), n(p.strength, 1) / 3) + txt(10, 78, 'dir ' + n(p.direction, 30)) + txt(190, 78, 'str ' + n(p.strength, 1), 'end');
const weather = p => compass(p, 0, n(p.gust, 0.5)) + txt(10, 78, (p.blow ? 'blow ' : '') + (p.drift ? 'drift' : '')) + txt(190, 78, 'gust ' + n(p.gust, 0.5), 'end');

const fog = p => {
 const dn = n(p.density, 0.013), h = n(p.height, 70), fa = cl(n(p.falloff, 0.7), 0, 1), on = p.on !== false;
 const cmax = 0.06, pts = [], bars = [];
 for (let k = 0; k <= 40; k++) {
  const t = k / 40, d = on ? dn * Math.exp(-t * (0.5 + 4 * fa)) : 0;
  const v = cl(d / cmax, 0, 1);
  pts.push([20 + 170 * t, 70 - 60 * v]);
  if (k < 40) bars.push(`<rect x="${f1(20 + 170 * t)}" y="72" width="4.4" height="4" fill="#e3e8ee" opacity="${f1(0.15 + 0.85 * cl(v * 2, 0, 1))}"/>`);
 }
 return AX + line(pts, '#cfd8dc') + bars.join('') + txt(20, 8, 'density ' + dn) + txt(190, 8, 'h ' + h + 'm', 'end');
};

export default {
 'field.remap': remap, 'field.heightBand': band, 'field.slope': slope,
 'field.noise': fnoise, 'terrain.noise': tnoise,
 'atmosphere.windField': wind, 'atmosphere.weather': weather, 'atmosphere.fog': fog
};
