// tile helpers shared by the toolbar and the home / New scene dialogs (no engine imports)
import { mk } from './dom.js';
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
