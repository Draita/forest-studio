// tile helpers shared by the toolbar and the home / New scene dialogs (no engine imports)
import { mk, cvs } from './dom.js';
import { mul } from './util.js';
// a line-drawing icon (100x100 path) on a canvas
export function icon(d, px = 48) {
 const c = mk('canvas', { width: px, height: px }),
  x = c.getContext('2d');
 x.scale(px / 100, px / 100);
 x.strokeStyle = '#d8d8d8';
 x.lineWidth = 3.4;
 x.lineCap = x.lineJoin = 'round';
 x.stroke(new Path2D(d));
 return c;
}
// placeholder thumbnail for a scene without one: snowy hills and a few spruces, varied by the seed
export function snowTile(seed = 0, w = 320, h = 200) {
 const c = cvs(w, h),
  x = c.getContext('2d'),
  r = mul(seed * 977 + 3),
  g = x.createLinearGradient(0, 0, 0, h),
  tint = r() * 14;
 g.addColorStop(0, `rgb(${196 + tint},${206 + tint},${218})`);
 g.addColorStop(0.6, 'rgb(236,238,240)');
 x.fillStyle = g;
 x.fillRect(0, 0, w, h);
 for (const [y0, col] of [
  [0.52, '#e9edf0'],
  [0.66, '#f6f8f9']
 ]) {
  const y = y0 * h + (r() - 0.5) * 0.08 * h;
  x.fillStyle = col;
  x.beginPath();
  x.moveTo(0, h);
  x.lineTo(0, y);
  x.bezierCurveTo(w * 0.3, y - h * 0.16 * r(), w * 0.62, y + h * 0.1 * r(), w, y - h * 0.05);
  x.lineTo(w, h);
  x.fill();
 }
 for (let i = 0; i < 7; i++) {
  const tx = w * (0.08 + 0.84 * r()),
   ty = h * (0.56 + 0.3 * r()),
   s = h * (0.07 + 0.1 * (ty / h - 0.5));
  x.fillStyle = `rgba(58,72,66,${0.55 + 0.3 * r()})`;
  x.beginPath();
  x.moveTo(tx, ty - s * 2.6);
  x.lineTo(tx + s * 0.9, ty - s * 0.6);
  x.lineTo(tx + s * 0.4, ty - s * 0.6);
  x.lineTo(tx + s * 1.2, ty + s * 0.6);
  x.lineTo(tx - s * 1.2, ty + s * 0.6);
  x.lineTo(tx - s * 0.4, ty - s * 0.6);
  x.lineTo(tx - s * 0.9, ty - s * 0.6);
  x.fill();
 }
 return c;
}
