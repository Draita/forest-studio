/* Where a conifer's trunk meets the snow (forest.js near meshes and impostors). Real trunks in deep snow have an uneven snow line that rides up the bark a few cm, higher on the windward side and uphill, and open on the downhill
   side. The ground is smooth and planar there, so the plain bark/ground intersection was one straight horizontal cut. Here the lowest 5 to 40 cm of bark is blended to snow per pixel, by the height above the drawn ground (a plane per tree:
   footData), with noise round the trunk. lineJS is the same arithmetic in plain JS (tools/graph/macro-treefoot-look.mjs); changing one means changing the other. */
import { float, sin, smoothstep, clamp, max } from 'three/tsl';

export const WIND = 0.52; // trees.js WIND, the prevailing wind: the side whose normal points along (cos, sin) is windward
export const SNOWC = [0.8, 0.84, 0.9]; // the impostor's SNOW albedo
export const FOOT = { base: 0.05, rag: 0.2, wind: 0.12, up: 0.14, edge: 0.04, fringe: 0.08 }; // m

/* the ground plane under a tree in the tree's own frame: local ground height = g0 + gx * x + gz * z (local units), sc the tree's scale. T(x, z): the drawn ground (snow top), yaw: the instance's turn about Y, (ox, oy, oz): its origin */
export function footData(T, ox, oy, oz, sc, yaw, out = [0, 0, 0, 0]) {
 const d = 1.5, wx = (T(ox + d, oz) - T(ox - d, oz)) / (2 * d), wz = (T(ox, oz + d) - T(ox, oz - d)) / (2 * d), c = Math.cos(yaw), s = Math.sin(yaw);
 out[0] = (T(ox, oz) - oy) / sc; out[1] = wx * c - wz * s; out[2] = wx * s + wz * c; out[3] = sc;
 return out;
}
/* h: m above the ground, ang: round the trunk, wd: -1..1 how much the point faces the wind, up: -1..1 how much it faces uphill, sl: the slope (rise / run), seed: 0..6.3 per tree. Returns 0..1 snow */
export function lineJS(h, ang, wd, up, sl, seed) {
 const rag = 0.5 + 0.5 * (0.6 * Math.sin(ang * 5 + seed) + 0.25 * Math.sin(ang * 11 + 2.3 * seed + h * 9) + 0.15 * Math.sin(ang * 19 + h * 11 + seed * 3.7)),
  L = Math.max(0.01, FOOT.base + FOOT.rag * rag + FOOT.wind * Math.max(0, wd) + FOOT.up * up * Math.min(1, sl / 0.4)),
  hh = h + 0.03 * Math.sin(ang * 17 + h * 6 + seed),
  t = Math.min(1, Math.max(0, (hh - (L - FOOT.edge)) / (2 * FOOT.edge)));
 return 1 - t * t * (3 - 2 * t);
}
/* TSL: the same, returns { snow, fringe } nodes */
export function lineTSL(h, ang, wd, up, sl, seed) {
 const rag = float(0.5).add(float(0.5).mul(float(0.6).mul(sin(ang.mul(5).add(seed))).add(float(0.25).mul(sin(ang.mul(11).add(seed.mul(2.3)).add(h.mul(9))))).add(float(0.15).mul(sin(ang.mul(19).add(h.mul(11)).add(seed.mul(3.7))))))),
  L = max(float(0.01), float(FOOT.base).add(rag.mul(FOOT.rag)).add(wd.max(0).mul(FOOT.wind)).add(up.mul(FOOT.up).mul(sl.div(0.4).min(1)))),
  hh = h.add(sin(ang.mul(17).add(h.mul(6)).add(seed)).mul(0.03)),
  t = clamp(hh.sub(L.sub(FOOT.edge)).div(2 * FOOT.edge), 0, 1),
  snow = float(1).sub(t.mul(t).mul(float(3).sub(t.mul(2)))),
  fringe = smoothstep(L, L.add(0.03), hh).mul(float(1).sub(smoothstep(L.add(0.03), L.add(FOOT.fringe), hh)));
 return { snow, fringe };
}
