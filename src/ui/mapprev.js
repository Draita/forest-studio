// Top-down map preview for the Generate form, drawn without the engine: terrain shading, water and every tree.
// The trees come from the same pure generator the engine runs (src/gen/forest.js) fed with an approximate terrain (own value noise, the same landform formulas as terrainField.js).
// The river is a wandering line: the real one follows the engine's flow routing, so trees along the water can differ a little in the finished scene.
import { forest, forestTerrain, vn, SP } from '../gen/forest.js';
import { sstep, mul } from '../lib/util.js';

export const TREE_COL = { spruce: '#2c5a3e', beech: '#8d6a34', hornbeam: '#7f8a3c', birch: '#c9c19a', alder: '#4f7d78' };
const PRESET_SP = Object.fromEntries(Object.entries(SP).map(([k, v]) => [v.preset, k]));
const shapeAt = (x, z, T) => {
 const R = T.shapeR,
  dx = x - (T.shapeX || 0),
  dz = z - (T.shapeZ || 0),
  ca = Math.cos(T.shapeA || 0),
  sa = Math.sin(T.shapeA || 0),
  u = dx * ca + dz * sa,
  d = Math.abs(dz * ca - dx * sa),
  f = 1 - sstep(360, 450, Math.max(Math.abs(x), Math.abs(z)));
 switch (T.shape) {
  case 'rolling':
   return T.shapeH * (vn(x / R + 17, z / R - 5, 9) * 0.35 + vn((x * 2.3) / R - 9, (z * 2.3) / R + 4, 10) * 0.15 + 0.5) * f;
  case 'round hill':
   return T.shapeH * Math.exp(-((dx * dx + dz * dz) / (R * R))) * f;
  case 'ridge':
   return T.shapeH * Math.exp(-((d / R) ** 2) - (u / (4 * R)) ** 2) * f;
  case 'valley':
   return T.shapeH * sstep(0.3 * R, 1.5 * R, d) * f;
  case 'basin':
   return T.shapeH * sstep(0.3 * R, 1.5 * R, Math.hypot(dx, dz)) * f;
 }
 return 0;
};
const heightFn = T => {
 const k = T.scale,
  flat = T.shape === 'flat' ? 0.2 : 1;
 return (x, z) => {
  let h = (vn(x * k, z * k, T.seed) * 0.7 + vn(x * k * 2.7 + 9, z * k * 2.7, T.seed + 1) * 0.3) * T.hills * flat + shapeAt(x, z, T);
  if (T.lake) {
   const d = Math.hypot(x - T.lakeX, z - T.lakeZ) / T.lakeR;
   h = -1 + (h + 1) * sstep(0.95, 1.5, d);
  }
  return h;
 };
};
// the river as a wandering line across the map: [x, z, normal x, normal z, half width] every 5 m
const riverLine = (T, A, seed) => {
 const r = mul(seed * 31 + 5),
  a = r() * Math.PI,
  ph = r() * 6.28,
  ph2 = r() * 6.28,
  off = (r() - 0.5) * A * 0.3,
  P = [],
  f = t => off + A * 0.17 * Math.sin(t / (A * 0.35) + ph) + A * 0.05 * Math.sin(t / (A * 0.13) + ph2);
 for (let t = -A * 0.75; t <= A * 0.75; t += 5) {
  const l = f(t),
   dl = (f(t + 1) - f(t - 1)) / 2,
   tx = Math.cos(a) - Math.sin(a) * dl,
   tz = Math.sin(a) + Math.cos(a) * dl,
   n = Math.hypot(tx, tz);
  P.push([Math.cos(a) * t - Math.sin(a) * l, Math.sin(a) * t + Math.cos(a) * l, -tz / n, tx / n, T.riverW / 2]);
 }
 return P;
};
// draw the map into a canvas; returns { trees, by: { species: count } }, or null when the generator failed
export function drawMap(cv, seed, o) {
 const W = cv.width,
  T = forestTerrain(seed, o),
  A = [150, 300, 600, 900].reduce((b, a) => (Math.abs(a - o.area) < Math.abs(b - o.area) ? a : b)),
  half = A / 2,
  H = heightFn(T),
  R = T.river ? riverLine(T, A, seed) : [],
  wd = (x, z) => {
   let m = 99;
   for (const p of R) {
    const d = Math.hypot(x - p[0], z - p[1]) - p[4];
    if (d < m) m = d;
   }
   return m;
  },
  c = cv.getContext('2d'),
  px = x => (x / A + 0.5) * W;
 // terrain: hill shading on a coarse grid, scaled up smooth
 const G = 96,
  g = document.createElement('canvas');
 g.width = g.height = G;
 const gx = g.getContext('2d'),
  im = gx.createImageData(G, G),
  hs = new Float32Array(G * G),
  cs = A / G;
 let lo = 1e9,
  hi = -1e9;
 for (let j = 0; j < G; j++) {
  for (let i = 0; i < G; i++) {
   const h = H(-half + (i + 0.5) * cs, -half + (j + 0.5) * cs);
   hs[j * G + i] = h;
   lo = Math.min(lo, h);
   hi = Math.max(hi, h);
  }
 }
 for (let j = 0; j < G; j++) {
  for (let i = 0; i < G; i++) {
   const q = (a, b) => hs[Math.min(G - 1, Math.max(0, b)) * G + Math.min(G - 1, Math.max(0, a))],
    sl = (q(i - 1, j) - q(i + 1, j) + (q(i, j - 1) - q(i, j + 1))) / (2 * cs),
    e = (hs[j * G + i] - lo) / Math.max(hi - lo, 4),
    sh = Math.min(1.18, Math.max(0.6, 1 + sl * 1.9)),
    b = (206 + 38 * e) * sh,
    k = (j * G + i) * 4;
   im.data.set([b * 0.93, b * 0.97, Math.min(255, b * 1.03), 255], k);
  }
 }
 gx.putImageData(im, 0, 0);
 c.clearRect(0, 0, W, W);
 c.imageSmoothingQuality = 'high';
 c.drawImage(g, 0, 0, W, W);
 // water
 const ice = o.water !== 'none' && T.riverIce,
  wc = ice ? '#dfeaf1' : '#6f9bbd';
 if (T.lake) {
  c.fillStyle = '#7ba5c4';
  c.beginPath();
  c.arc(px(T.lakeX), px(T.lakeZ), (T.lakeR * 1.04 * W) / A, 0, 7);
  c.fill();
 }
 if (R.length) {
  c.strokeStyle = wc;
  c.lineWidth = Math.max(1.5, (T.riverW * W) / A);
  c.lineCap = 'round';
  c.beginPath();
  R.forEach((p, i) => (i ? c.lineTo(px(p[0]), px(p[1])) : c.moveTo(px(p[0]), px(p[1]))));
  c.stroke();
 }
 // trees and camera
 let st = null;
 try {
  st = forest(seed, o, { H, wd, rpts: () => R });
 } catch (e) {
  console.warn('map preview', e);
 }
 const by = {};
 if (st) {
  const sc = W / A;
  for (const [kind, p, pos] of st.objs) {
   if (kind !== 'trees') continue;
   const sp = PRESET_SP[p.preset] ?? 'spruce';
   c.fillStyle = TREE_COL[sp];
   by[sp] = (by[sp] ?? 0) + p.pts.length;
   for (const t of p.pts) {
    const x = pos[0] + t[0],
     z = pos[2] + t[1];
    if ((T.lake && Math.hypot(x - T.lakeX, z - T.lakeZ) < T.lakeR) || wd(x, z) < 0) continue; /* the engine keeps trees out of the water */
    const r = Math.max(0.8, 0.075 * SP[sp].real * t[2] * sc);
    c.beginPath();
    c.arc(px(x), px(z), r, 0, 7);
    c.fill();
   }
  }
  const [x, , z, tx, , tz] = st.cam,
   a = Math.atan2(tz - z, tx - x),
   X = px(x),
   Z = px(z);
  c.fillStyle = '#3c8fe8';
  c.strokeStyle = '#fff';
  c.lineWidth = 1.2;
  c.beginPath();
  c.moveTo(X + Math.cos(a) * 11, Z + Math.sin(a) * 11);
  c.lineTo(X + Math.cos(a + 2.4) * 7, Z + Math.sin(a + 2.4) * 7);
  c.lineTo(X + Math.cos(a - 2.4) * 7, Z + Math.sin(a - 2.4) * 7);
  c.closePath();
  c.fill();
  c.stroke();
 }
 // frame and scale bar
 c.strokeStyle = '#0006';
 c.lineWidth = 2;
 c.strokeRect(0, 0, W, W);
 const bar = A <= 150 ? 25 : A <= 300 ? 50 : 100,
  bw = (bar * W) / A;
 c.fillStyle = '#000a';
 c.fillRect(8, W - 22, bw + 16 + 28, 16);
 c.fillStyle = '#fff';
 c.fillRect(16, W - 15, bw, 2);
 c.font = '10px "Segoe UI",sans-serif';
 c.fillText(bar + ' m', 16 + bw + 6, W - 11);
 return st ? { trees: st.info.trees, by } : null;
}
