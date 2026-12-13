/* Live card sketches for the tree nodes: pure functions of the node params (no graph run). Each returns SVG inner markup for viewBox "0 0 200 80". */
import { curveAt } from '../../lib/curves.js';

const G = 76, W = 200, H = 80, D2R = Math.PI / 180;
const f = v => (+v).toFixed(1);
const cl = (v, a, b) => Math.max(a, Math.min(b, v));
const n = (v, d) => (typeof v === 'number' && isFinite(v) ? v : d);
const pts = a => a.map(([x, y]) => f(cl(x, 0, W)) + ',' + f(cl(y, 0, H))).join(' ');
const line = (a, col, w = 1.2, extra = '') => `<polyline points="${pts(a)}" fill="none" stroke="${col}" stroke-width="${w}" stroke-linecap="round" ${extra}/>`;
const ground = `<line x1="0" y1="${G}" x2="${W}" y2="${G}" stroke="#555" stroke-width="1"/>`;
const label = (x, y, t, a = 'start') => `<text x="${x}" y="${y}" font-size="7" fill="#aaa" text-anchor="${a}">${t}</text>`;
const curve = (c, d) => (c && c.pts && c.pts.length >= 2 ? c : d);
/* a limb: n segments from (x,y) heading a (rad from +x, up positive), sag adds gravity, curl adds an upturn at the tip; side = +1 right, -1 left */
function limb(x, y, a, len, sag, curl, side = 1, N = 12) {
 const o = [[x, y]]; let dx = Math.cos(a), dy = -Math.sin(a);
 for (let k = 0; k < N; k++) {
  dy += sag * 0.5 - curl * 0.5 * ((k + 1) / N) ** 2;
  const m = Math.hypot(dx, dy) || 1; dx /= m; dy /= m;
  x += side * dx * len / N; y += dy * len / N; o.push([x, y]);
 }
 return o;
}
/* a limb following a bend curve (y 0.5 = level, rise = (y-0.5)*2 limb lengths) */
const bendLimb = (x, y, len, bend, side, N = 14) => Array.from({ length: N + 1 }, (_, k) => [x + side * len * k / N, y - (curveAt(bend, k / N) - 0.5) * 2 * len]);

/* drag in the sketch: trunk top = height; silhouette = the crown base or top line nearest the press; branchLevel = up / down tilts the
   lower limbs (press low) or the top ones (press high), down = droop */
export const drag = {
 'tree.trunk': (p, x, y, x0, y0) => ({ height: +cl(n(p.height, 16) * (G - y) / Math.max(4, G - y0), 0.5, 60).toFixed(2) }),
 'tree.silhouette': (p, x, y, x0, y0) => {
  const b = n(p.crownBase, 0.3), t = n(p.crownTop, 0.97), v = cl((G - y) / 64, 0, 1);
  return Math.abs(G - 64 * b - y0) < Math.abs(G - 64 * t - y0) ? { crownBase: +cl(v, 0, t - 0.05).toFixed(3) } : { crownTop: +cl(v, b + 0.05, 1).toFixed(3) };
 },
 'tree.branchLevel': (p, x, y, x0, y0) => (y0 > G - 37 ? { angle: Math.round(cl(n(p.angle, 95) + (y - y0) * 1.2, 5, 170)) } : { angleTop: Math.round(cl(n(p.angleTop, 55) + (y - y0) * 1.2, 5, 170)) })
};

export default {
 'tree.trunk': p => {
  const h = cl(n(p.height, 16), 0.5, 60), s = 60 / Math.max(h, 20), hh = h * s, lean = n(p.lean, 0) * hh * 0.4, cx = 100;
  const hw = Math.max(1.2, 0.012 * 60 * (h / 16) ** 0.5 * 4), L = [], R = [];
  for (let k = 0; k <= 16; k++) {
   const t = k / 16, w = hw * (1 - 0.88 * t) * (1 + 0.8 * (1 - t) ** 6), x = cx + lean * t * t;
   L.push([x - w, G - hh * t]); R.push([x + w, G - hh * t]);
  }
  const lead = n(p.leaders, 0) > 0 ? line([[L[8][0] + hw * 0.3, L[8][1]], [cx + lean * 0.8 + 18, G - hh * 0.9]], '#8d6e63', 1.6) + line([[L[8][0] + hw * 0.3, L[8][1]], [cx + lean * 0.8 - 14, G - hh * 0.85]], '#8d6e63', 1.4) : '';
  return ground + `<polygon points="${pts(L.concat(R.reverse()))}" fill="#8d6e63" stroke="#d7ccc8" stroke-width="1"/>` + lead + label(cx + hw + lean + 6, 12, f(h) + ' m');
 },
 'tree.silhouette': p => {
  const b = cl(n(p.crownBase, 0.3), 0, 0.9), t = Math.max(cl(n(p.crownTop, 0.97), 0.2, 1), b + 0.05), prof = curve(p.profile, { pts: [[0, 1], [0.25, 0.76], [0.5, 0.52], [0.75, 0.27], [1, 0.03]] });
  const cx = 78, hh = 64, yb = G - hh * b, yt = G - hh * t, Lp = [], Rp = [];
  for (let k = 0; k <= 20; k++) {
   const u = k / 20, r = cl(curveAt(prof, u), 0, 1.5) * 34, y = yb + (yt - yb) * u;
   Lp.push([cx - r, y]); Rp.push([cx + r, y]);
  }
  let s = ground + line([[cx, G], [cx, yt]], '#8d6e63', 2) + `<polygon points="${Lp.concat(Rp.reverse()).map(q => f(q[0]) + ',' + f(q[1])).join(' ')}" fill="#66bb6a" fill-opacity=".25" stroke="#66bb6a" stroke-width="1.2"/>` + `<line x1="0" y1="${f(yb)}" x2="${W}" y2="${f(yb)}" stroke="#aaa" stroke-width=".6" stroke-dasharray="3 3"/><line x1="0" y1="${f(yt)}" x2="${W}" y2="${f(yt)}" stroke="#aaa" stroke-width=".6" stroke-dasharray="3 3"/>`;
  const top = p.top && p.top.pts && p.top.pts.length >= 2 ? p.top : null;
  if (top && top.pts.some(q => Math.abs(q[1] - 0.5) > 0.01)) {
   const o = [], c = [172, 56];
   for (let k = 0; k <= 36; k++) { const a = (k / 36) * 6.283, r = 14 * cl(curveAt(top, k / 36) * 2, 0, 2) / 1.4; o.push([c[0] + Math.sin(a) * r, c[1] - Math.cos(a) * r]); }
   s += `<circle cx="${c[0]}" cy="${c[1]}" r="14" fill="none" stroke="#555" stroke-width=".6"/>` + line(o, '#66bb6a', 1) + label(c[0], 76, 'top', 'middle');
  }
  return s;
 },
 'tree.branchLevel': p => {
  const cx = 70, a0 = n(p.angle, 95), a1 = n(p.angleTop, 55), g0 = n(p.gravity, -0.12), g1 = n(p.gravityTop, -0.03), tu = n(p.tipUp, 0.12), len = 60;
  const bend = p.bend && p.bend.pts && p.bend.pts.length >= 2 ? p.bend : null, N = 5;
  let s = '';
  const rules = (p.rules && p.rules.list) || [];
  for (const r of rules) {
   if (r.by && r.by !== 'height') continue;
   const y0 = G - cl(n(r.to, 0), 0, 20) * 3.5, y1 = G - cl(n(r.from, 0), 0, 20) * 3.5;
   s += `<rect x="0" y="${f(Math.min(y0, y1))}" width="${W}" height="${f(Math.abs(y1 - y0) || 1)}" fill="#ff9800" opacity=".25"/>`;
  }
  s += ground + line([[cx, G], [cx, 4]], '#8d6e63', 2.4);
  for (let k = 0; k < N; k++) {
   const t = k / (N - 1), y = G - 12 - t * 50, a = (a0 + (a1 - a0) * t) * D2R, gv = g0 + (g1 - g0) * t, L = len * (1 - 0.45 * t);
   for (const side of [1, -1]) {
    // 90 deg = horizontal, smaller angle tilts toward the trunk tangent (up)
    const ha = (90 - (a / D2R - 0)) * D2R + 0;
    const pl = bend ? bendLimb(cx, y, L, bend, side) : limb(cx, y, ha, L, -gv * 2.2, tu * 3, side);
    s += line(pl.map(([x, yy]) => [cl(x, 0, W), yy]), '#a1887f', 1.2);
   }
  }
  return s + label(W - 4, 10, bend ? 'bend' : a0 + '/' + a1 + '°', 'end');
 },
 'tree.needles': p => {
  const d = cl(n(p.density, 9.5), 0.5, 30), len = cl(n(p.length, 0.55), 0.05, 3), wid = cl(n(p.width, 0.5), 0.05, 3), reach = cl(n(p.reach, 0), 0, 1), ang = n(p.angle, 52) * D2R, sag = n(p.sag, 0.18);
  const cnt = Math.round(cl(d * 1.1, 3, 22)), x0 = 20, x1 = 180, y = 40, sc = 14;
  let s = line([[x0, y], [x1, y]], '#8d6e63', 2);
  for (let k = 0; k < cnt; k++) {
   const t = (k + 0.5) / cnt, x = x0 + (x1 - x0) * t, side = k % 2 ? 1 : -1, l = (reach > 0 ? 0.34 * reach * 8 * (1 - 0.75 * t) + 0.3 : 1) * len * sc;
   const e = [x + Math.cos(ang) * l * 0.8, y + side * Math.sin(ang) * l + sag * l * 0.5];
   s += line([[x, y], e], '#8d6e63', 0.8) + `<ellipse cx="${f(e[0])}" cy="${f(e[1])}" rx="${f(cl(wid * sc * 0.5, 1, 9))}" ry="${f(cl(len * sc * 0.35, 1, 9))}" transform="rotate(${f(side * 35)} ${f(e[0])} ${f(e[1])})" fill="#66bb6a" opacity=".7"/>`;
   if (reach > 0) for (let j = 1; j <= 2; j++) { const m = [x + (e[0] - x) * j / 3, y + (e[1] - y) * j / 3]; s += `<ellipse cx="${f(m[0])}" cy="${f(m[1])}" rx="${f(cl(wid * sc * 0.35, 1, 6))}" ry="${f(cl(len * sc * 0.25, 1, 6))}" fill="#66bb6a" opacity=".5"/>`; }
  }
  return s + label(x1, 10, d + '/m', 'end');
 },
 'tree.leaves': p => {
  const sz = cl(n(p.size, 0.55), 0.05, 3), along = Math.round(cl(n(p.along, 1), 0, 40)), span = cl(n(p.span, 0.35), 0.05, 1), jt = cl(n(p.sizeJitter, 0.3), 0, 0.8);
  const x0 = 20, x1 = 170, y = 44, r0 = cl(sz * 12, 2, 14);
  let s = line([[x0, y], [x1, y + 4]], '#8d6e63', 2);
  const leaf = (x, yy, r, a) => `<ellipse cx="${f(x)}" cy="${f(yy)}" rx="${f(r * 0.55)}" ry="${f(r)}" transform="rotate(${f(a)} ${f(x)} ${f(yy)})" fill="#66bb6a" opacity=".75" stroke="#a5d6a7" stroke-width=".5"/>`;
  s += leaf(x1 + 4, y + 4, r0, 90);
  const m = Math.min(along, 14);
  for (let k = 0; k < m; k++) {
   const t = 1 - span * (m > 1 ? k / (m - 1) : 0.5) * 1, x = x0 + (x1 - x0) * t, side = k % 2 ? 1 : -1, r = r0 * (1 + jt * (((k * 37) % 10) / 10 - 0.5));
   s += leaf(x, y + 4 * t + side * r * 0.9, r, side * 25);
  }
  return s + label(x0, 12, f(sz) + ' m');
 },
 'tree.snowLoad': p => {
  const am = cl(n(p.amount, 0.5), 0, 1), sg = cl(n(p.sag, 0.12), 0, 0.5), sn = am, L = 120, x = 30, y = 30;
  const un = Array.from({ length: 13 }, (_, k) => [x + (L * k) / 12, y]);
  const lo = Array.from({ length: 13 }, (_, k) => [x + (L * k) / 12, y + sg * sn * L * (k / 12) ** 2]);
  const cap = lo.slice(1).map(([a, b]) => `<circle cx="${f(a)}" cy="${f(b - 2)}" r="${f(1 + 2.5 * am)}" fill="#fff" opacity=".8"/>`).join('');
  return `<line x1="${x - 6}" y1="${y - 14}" x2="${x - 6}" y2="${y + 40}" stroke="#8d6e63" stroke-width="3"/>` + line(un, '#9e9e9e', 1.2, 'stroke-dasharray="3 2"') + line(lo, '#fff', 2) + cap + label(x + L, 74, 'sag ' + f(sg * sn * L / 10) + '', 'end');
 },
 'tree.stiffness': p => {
  const tr = cl(n(p.trunk, 1), 0, 1), pl = cl(n(p.perLevel, 0.55), 0.1, 1), tf = cl(n(p.tipFloor, 0.15), 0, 1), base = tr * pl, x = 30, y = 40, L = 120, N = 12;
  const un = Array.from({ length: N + 1 }, (_, k) => [x + (L * k) / N, y]);
  let bx = x, by = y, a = 0, s = '';
  const lo = [[bx, by]];
  for (let k = 0; k < N; k++) {
   const t = k / N, st = cl(base * (1 - (1 - tf) * t ** 1.5), 0, 1);
   a += (1 - st) * 0.22; bx += (L / N) * Math.cos(a); by += (L / N) * Math.sin(a); lo.push([bx, by]);
   s += `<circle cx="${f(bx)}" cy="${f(by)}" r="1.6" fill="#fff" opacity="${f(0.25 + 0.75 * st)}"/>`;
  }
  return `<line x1="${x - 6}" y1="${y - 20}" x2="${x - 6}" y2="${y + 30}" stroke="#8d6e63" stroke-width="3"/>` + line(un, '#9e9e9e', 1.2, 'stroke-dasharray="3 2"') + line(lo, '#fff', 2) + s + label(x + L, 74, 'stiff ' + f(base), 'end');
 }
};
