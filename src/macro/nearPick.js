/* Which macro trees get a real mesh (forest.js nearUpdate). Pure: tools/graph/macro-near-check.mjs runs it.
   shapes: [{ s, b: its instances (x, y, z, w), end, h(w): height in m, light: it has a light shadow caster (shadowTree.js) }]; o: { x, z: the camera, R: reach in m, near: always taken within it, planes: the view [nx, ny, nz, c], sun: null or { d: unit vector to the sun, c: the middle of
   the shadow box, half: half its side }, max: trees at most, maxCast: light casters at most }.
   Returns { list: [[s, i, d2, caster]], seen, cut2 }: the nearest trees in view first (seen of them), then, in what is left of max, the nearest trees out of view whose shadow can fall into it (caster true): only the shadow pass
   shows these. cut2: the squared distance of the last tree in view when max cut some off, else null.
   A light shape's trees out of view are not in list: casters: [[s, i, d2]] holds every light tree, in view (also those past max) or not, whose shadow can fall into the view, the nearest maxCast of them. */
export const REACH = 170; /* m: the longest way a shadow is followed, the diagonal of the sun's 120 m box */
const SLACK = 8; /* m: the camera moves up to 8 m or turns 0.08 rad (6 m at the end of the reach) before the next pick */
const byD = (a, c) => a[2] - c[2];
export function pickNear(shapes, o) {
 const { x: cx, z: cz, planes, sun, max, maxCast = 0 } = o, R2 = o.R * o.R, N2 = o.near * o.near, seen = [], cast = [], light = [], S = sun && sun.d[1] > 0.02 ? sun : null;
 const inside = (x, y, z, r) => planes.every(p => p[0] * x + p[1] * y + p[2] * z + p[3] >= -r), mir = o.mirror ?? null; // mir: the reflected views of the water in view (forest.js): a tree only a mirror sees is taken like a caster: the cheapest mesh
 for (const { s, b, end, h, light: li } of shapes)
  for (let i = 0; i < end; i++) {
   const w = b[i * 4 + 3];
   if (!w) continue;
   const x = b[i * 4], y = b[i * 4 + 1], z = b[i * 4 + 2], dx = x - cx, dz = z - cz, d2 = dx * dx + dz * dz;
   if (d2 > R2) continue;
   const see = d2 <= N2 || inside(x, y + 10, z, 48);
   if (see) seen.push([s, i, d2, false]);
   const ms = !see && mir && mir.some(m => m.every(p => p[0] * x + p[1] * (y + 10) + p[2] * z + p[3] >= -48));
   if (ms) cast.push([s, i, d2, true, true]);
   if (li) { if (S && casts(x, y, z, h(w), S, planes)) light.push([s, i, d2]); continue; }
   if (!see && !ms && S && casts(x, y, z, h(w), S, planes)) cast.push([s, i, d2, true]);
  }
 const cut = seen.length >= max;
 if (seen.length > max) seen.sort(byD).length = max;
 const n = seen.length, room = max - n;
 if (cast.length > room) cast.sort(byD).length = room;
 if (light.length > maxCast) light.sort(byD).length = maxCast;
 return { casters: light, list: seen.concat(cast), seen: n, cut2: cut ? seen.reduce((m, c) => Math.max(m, c[2]), 0) : null };
}
/* can the shadow of a tree (foot x, y, z, height H) fall into the view? The ball round it, swept away from the sun until it is below the foot by the box's half side (ground that falls away) or REACH m on, against the view; and the ball
   against the sun's box, seen along the light: a tree outside it is not in the shadow map */
export function casts(x, y, z, H, S, planes) {
 const [a, b, c] = S.d, r = H * 0.55 + 2, m = y + H / 2, L = Math.min(REACH, (H + S.half) / b), rx = x - S.c[0], ry = m - S.c[1], rz = z - S.c[2], t = rx * a + ry * b + rz * c;
 if (Math.hypot(rx - a * t, ry - b * t, rz - c * t) > S.half * Math.SQRT2 + r) return false;
 /* the part of the way that lies on the inner side of every plane: empty = never in view */
 let t0 = 0, t1 = L;
 for (const p of planes) {
  const e = p[0] * x + p[1] * m + p[2] * z + p[3] + r + SLACK, v = -(p[0] * a + p[1] * b + p[2] * c);
  if (Math.abs(v) < 1e-9) { if (e < 0) return false; continue; }
  const q = -e / v;
  if (v > 0) t0 = Math.max(t0, q); else t1 = Math.min(t1, q);
  if (t0 > t1) return false;
 }
 return true;
}
