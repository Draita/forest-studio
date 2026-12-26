/* The chunks Render mode's ground is made of (tracer.js), pure: Live's quadtree (chunkgrid.js selectChunks) and, on it, finer cells for the steep rock in the picture. Live's levels go by distance alone, and its photo material draws the ledges a cell
   is too wide for; the tracer lights the mesh, and on a wall 700 m off a cell of 9.8 m is 20 pixels: a rounded shape without a ledge, though the ground has 2 m of relief more at 4.9 m and 1 m more at 2.4 m (S.top).
   So: every chunk is split in four while its steep faces are seen (in the frame, turned to the camera, not behind a ridge) and its cells are wider than CELL_PX pixels, the most visible first, until SPLITS splits (3 chunks more each) are used. */
import { ROOT, MAXL } from './chunkgrid.js';
import { WIN } from './tracerWindow.js';
export const CELL_PX = 5, SPLITS = 45, STEEP_Y = 0.72;
const N = 6; /* probes a side: a chunk of 312 m is looked at every 52 m */

/* chunk: { x0, z0, size }; returns the seen steep ground in it in pixels (of the picture's pix = radians a pixel) and its nearest distance */
export function seenSteep(M, c, p, vis, pix) {
 const h = c.size / N, e = Math.min(8, h / 2);
 let px = 0, near = 1e9;
 for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
  const x = c.x0 + (i + 0.5) * h, z = c.z0 + (j + 0.5) * h, gx = (M(x + e, z) - M(x - e, z)) / (2 * e), gz = (M(x, z + e) - M(x, z - e)) / (2 * e), l = Math.hypot(gx, 1, gz);
  if (1 / l > STEEP_Y) continue;
  const y = M(x, z), d = [p.x - x, p.y - y, p.z - z], D = Math.hypot(...d), f = (-gx * d[0] + d[1] - gz * d[2]) / l / D;
  if (f < -0.05 || !vis(x, y, z)) continue;
  px += (h * h * l * Math.max(0.1, f)) / (D * pix) ** 2; near = Math.min(near, D);
 }
 return { px, near };
}

/* The room for them: four chunks that share a parent, none of them seen (behind the camera, beside the picture or behind a ridge, with a margin) and all past FAR metres, become that parent again: they only cast shadows and throw light. */
export const FAR = 400;
export function joinUnseen(sel, { M, p, vis }) {
 const have = new Map(sel.map(c => [c.k, c])), seen = c => { for (let j = 0; j <= 8; j++) for (let i = 0; i <= 8; i++) { const x = c.x0 + (i / 8) * c.size, z = c.z0 + (j / 8) * c.size, y = M(x, z); if (vis(x, y, z) || vis(x, y + 15, z)) return true; } return false; };
 for (let l = MAXL; l >= 5; l--) for (const c of [...have.values()]) {
  const [q, i, j] = c.k.split(':').map(Number);
  if (q !== l || i % 2 || j % 2) continue;
  const four = [0, 1, 2, 3].map(n => have.get(`${l}:${i + (n & 1)}:${j + (n >> 1)}`));
  if (four.some(f => !f || f.d < FAR || (Math.abs(f.x0 + f.size / 2) < WIN + f.size && Math.abs(f.z0 + f.size / 2) < WIN + f.size) || seen(f))) continue;
  const size = c.size * 2, k = `${l - 1}:${i / 2}:${j / 2}`;
  four.forEach(f => have.delete(f.k)); have.set(k, { k, x0: c.x0, z0: c.z0, size, d: Math.max(0, Math.hypot(c.x0 + size / 2 - p.x, c.z0 + size / 2 - p.z) - size * 0.71) });
 }
 return [...have.values()].sort((a, b) => a.d - b.d);
}

/* sel: selectChunks' list; keep(c): a chunk to leave as it is. Returns the new list, nearest first, and how many splits it took */
export function splitSeen(all, { cx, cz, M, p, vis, pix, splits = SPLITS, cellPx = CELL_PX, keep = null }) {
 const sel = splits ? joinUnseen(all, { M, p, vis }) : all, out = new Map(sel.map(c => [c.k, c])), Q = [], add = c => {
  const l = +c.k.split(':')[0];
  if (l < 3 || l >= MAXL || keep?.(c) || Math.max(Math.abs(c.x0 + c.size / 2), Math.abs(c.z0 + c.size / 2)) + c.size / 2 <= WIN) return; /* the last: hidden under the window's ground */
  const s = seenSteep(M, c, p, vis, pix), w = c.size / 32 / (s.near * pix);
  if (s.px > 60 && w > cellPx) Q.push({ c, v: s.px * w });
 };
 sel.forEach(add);
 let n = 0;
 for (; n < splits && Q.length; n++) {
  let b = 0; for (let i = 1; i < Q.length; i++) if (Q[i].v > Q[b].v) b = i;
  const { c } = Q.splice(b, 1)[0], [l, i, j] = c.k.split(':').map(Number), size = c.size / 2;
  out.delete(c.k);
  for (let q = 0; q < 4; q++) { const I = i * 2 + (q & 1), J = j * 2 + (q >> 1), x0 = cx - ROOT / 2 + I * size, z0 = cz - ROOT / 2 + J * size, k = { k: `${l + 1}:${I}:${J}`, x0, z0, size, d: Math.max(0, Math.hypot(x0 + size / 2 - p.x, z0 + size / 2 - p.z) - size * 0.71) }; out.set(k.k, k); add(k); }
 }
 return { sel: [...out.values()].sort((a, b) => a.d - b.d), splits: n, joined: (all.length - sel.length) / 3, left: Q.length };
}
