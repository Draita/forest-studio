/* Where a conifer's trunk meets the snow (forest.js near meshes and impostors). The ground is smooth and planar there, so the bare bark/ground intersection was one straight horizontal cut. Three parts:
   - the snow line: the lowest bark blends to the snow, by the height above the drawn ground (a plane per tree: footData). The line is a smooth uneven curve, one or two slow waves round the trunk, 2 to 6 cm high
     on flat ground, up to about 15 cm uphill and on the wind side, lower downhill; a fine crumbly grain (about 1 cm) dissolves its edge over 4 cm, so there is no outline. The snow on the bark is lit with the ground's
     normal (forest.js footNear), the tone of the ground's snow.
   - a damp, darker band on the bark just above the snow line (damp);
   - the contact shade: a soft dark multiply patch in the snow round each near tree (ringJS / ringTSL, forest.js footShade).
   lineJS, ringJS are the same arithmetic in plain JS (tools/graph/macro-treefoot-look.mjs); changing one means changing the other. */
import { float, sin, clamp, max, atan, length, vec3 } from 'three/tsl';

export const WIND = 0.52; // trees.js WIND, the prevailing wind: the side whose normal points along (cos, sin) is windward
export const SNOWC = [0.86, 0.88, 0.91]; // the ground snow's albedo (snow.json colour times the albedo map's mean), linear
export const FOOT = { base: 0.02, wave: 0.04, wind: 0.09, up: 0.09, down: 0.02, edge: 0.02, grain: 0.011, damp: 0.35 }; // m
export const RING = { R: 1.5, rho0: 0.25, dark: [0.74, 0.77, 0.84], near: 30, far: 40 }; // R: m of the patch round a scale 1 tree; dark: the multiply colour at the bark

/* the ground plane under a tree in the tree's own frame: local ground height = g0 + gx * x + gz * z (local units), sc the tree's scale; out[4], out[5]: the ground's slope in the world (x, z).
   T(x, z): the drawn ground (snow top), yaw: the instance's turn about Y, (ox, oy, oz): its origin */
export function footData(T, ox, oy, oz, sc, yaw, out = [0, 0, 0, 0, 0, 0, 0]) {
 /* the plane is fitted over the trunk's own radius (0.5 m x scale, not 1.5 m: a bank edge or a steep step is smoothed away by a wide stencil, the plane then stands above the ground beside the stem and the bark
    below it went white, up to the bank's height), and lowered to the lowest ground of the ring: on a convex edge the plane lies on the downhill ground, the uphill side may stand higher (FOOT.up) */
 const d = Math.max(0.2, 0.5 * sc), c = T(ox, oz), e = T(ox + d, oz), w = T(ox - d, oz), n = T(ox, oz + d), s = T(ox, oz - d),
  wx = (e - w) / (2 * d), wz = (n - s) / (2 * d), g0 = c + Math.min(0, (e + w) / 2 - c, (n + s) / 2 - c), co = Math.cos(yaw), si = Math.sin(yaw);
 out[0] = (g0 - oy) / sc; out[1] = wx * co - wz * si; out[2] = wx * si + wz * co; out[3] = sc; out[4] = wx; out[5] = wz; out[6] = g0;
 return out;
}
/* fine grain, +-1, cells of about 1 cm, from the point on the trunk (the tree's frame, m) */
export const grainJS = (x, y, z) => Math.sin(x * 311 + y * 191) * Math.sin(z * 257 - y * 233 + x * 61);
/* h: m above the ground, ang: round the trunk, wd: -1..1 how much the point faces the wind, up: -1..1 how much it faces uphill, sl: the slope (rise / run), seed: 0..6.3 per tree, g: grainJS.
   Returns { snow 0..1, damp 0..1 (the wet band above the line) } */
export function lineJS(h, ang, wd, up, sl, seed, g) {
 const wave = 0.5 + 0.5 * (0.65 * Math.sin(ang + seed) + 0.35 * Math.sin(2 * ang + seed * 2.7 + 1)),
  S = Math.min(1, sl / 0.4),
  L = Math.max(0.005, FOOT.base + FOOT.wave * wave + FOOT.wind * Math.max(0, wd) * 0.8 + FOOT.up * Math.max(0, up) * S - FOOT.down * Math.max(0, -up) * S),
  t = Math.min(1, Math.max(0, (h + FOOT.grain * g - (L - FOOT.edge)) / (2 * FOOT.edge))),
  d = Math.min(1, Math.max(0, (h - L) / FOOT.damp));
 return { snow: 1 - t * t * (3 - 2 * t), damp: 1 - d * d * (3 - 2 * d) };
}
export function lineTSL(h, ang, wd, up, sl, seed, g) {
 const wave = float(0.5).add(float(0.5).mul(float(0.65).mul(sin(ang.add(seed))).add(float(0.35).mul(sin(ang.mul(2).add(seed.mul(2.7)).add(1)))))),
  S = sl.div(0.4).min(1),
  L = max(float(0.005), float(FOOT.base).add(wave.mul(FOOT.wave)).add(wd.max(0).mul(FOOT.wind * 0.8)).add(up.max(0).mul(S).mul(FOOT.up)).sub(up.negate().max(0).mul(S).mul(FOOT.down))),
  t = clamp(h.add(g.mul(FOOT.grain)).sub(L.sub(FOOT.edge)).div(2 * FOOT.edge), 0, 1),
  d = clamp(h.sub(L).div(FOOT.damp), 0, 1);
 return { snow: float(1).sub(t.mul(t).mul(float(3).sub(t.mul(2)))), damp: float(1).sub(d.mul(d).mul(float(3).sub(d.mul(2)))) };
}
export const grainTSL = p => sin(p.x.mul(311).add(p.y.mul(191))).mul(sin(p.z.mul(257).sub(p.y.mul(233)).add(p.x.mul(61))));
/* the contact shade: u, v in -1..1 across the patch, r the tree's seed. Returns 0..1 how dark (1 at the bark): smooth, no edge (zero from 0.8 of the half size), the outline bent by noise */
export function ringJS(u, v, seed, str = 1) {
 const rho = Math.hypot(u, v), a = Math.atan2(v, u), bend = 1 + 0.16 * (0.5 * Math.sin(a * 2 + seed) + 0.3 * Math.sin(a * 3 + 2 * seed + 1) + 0.2 * Math.sin(a * 5 + seed * 3)),
  t = Math.min(1, Math.max(0, (rho * bend - RING.rho0) / (0.8 - RING.rho0))), k = (1 - t) * (1 - t), w = 1 - Math.min(1, Math.max(0, (rho * bend - 0.55) / 0.25)) ** 2 * (3 - 2 * Math.min(1, Math.max(0, (rho * bend - 0.55) / 0.25)));
 return k * w * str;
}
export function ringTSL(u, v, seed) {
 const rho = length(vec3(u, v, 0)), a = atan(v, u),
  rb = rho.mul(float(1).add(float(0.16).mul(float(0.5).mul(sin(a.mul(2).add(seed))).add(float(0.3).mul(sin(a.mul(3).add(seed.mul(2)).add(1)))).add(float(0.2).mul(sin(a.mul(5).add(seed.mul(3)))))))),
  t = clamp(rb.sub(RING.rho0).div(0.8 - RING.rho0), 0, 1), k = float(1).sub(t).mul(float(1).sub(t)),
  e = clamp(rb.sub(0.55).div(0.25), 0, 1), w = float(1).sub(e.mul(e).mul(float(3).sub(e.mul(2))));
 return k.mul(w);
}
