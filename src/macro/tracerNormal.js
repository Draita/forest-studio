/* Render mode's baked ground normal (tracer.js), pure arrays so node proves it (tools/graph/macro-tracer-normal-check.mjs), and the numbers the bake is sized by.
   The colour bake has a second target: the ground rule's own normal (beds, joints, the cliff photo's relief, the 5 m slope on the coarse far mesh, the snow's wind forms), out of the same pass. It is written in the frame the path
   tracer reads a normal map in (vendor/gpt material.wgsl.js): T = the interpolated vertex tangent, N = the interpolated vertex normal, B = normalize(cross(N, T) * w), normal = normalize(T c.x + B c.y + N c.z), T and N not made
   perpendicular there. encode() solves that for c exactly, so the tracer gets back the world normal the rule gave whatever the angle between T and N. */
export const CAP = 300, PIC_W = 1500, DMAX = 5200, BAND_TEXELS = 32e6; /* the chunks at most, the picture width the texels are sized for, the reach of the bands and steep tiers, the band memory (128 MB; the steep atlases add at most 180) */
/* the steep atlases' largest sizes, nearest first (each is as small as its patches allow). The nearest one was 2048: rock 60 to 450 m off had 2 to 4 pixels of the picture to a texel */
export const STEEP_PX = [3072, 4096, 4096, 2048], GROUND_TIERS = [[50, 24, 40, 2048], [200, 50, 12, 4096], [600, 120, 3.5, 4096], [Infinity, 240, 0.8, 2048]];
/* the bump follows the height's step from one pixel to the next (three.js bumpMap: the tilt goes by the difference, not by the slope): a bake whose texel is not the picture's pixel scales it by pixel / texel, in these limits.
   The upper one was 1.5: far steep rock has 2 to 3.5 texels to a pixel, so its relief came out 10 to 16 % too weak (walls at 1 km), and the mean normal turned by 6 degrees where a steep atlas meets a coarser band (macro-tracer-bump-check.mjs) */
export const BUMP = 3, BUMP_LIM = [0.25, 4];

const unit = v => { const l = Math.hypot(v[0], v[1], v[2]) || 1; return [v[0] / l, v[1] / l, v[2] / l]; }, dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
/* n: the world normal, N, T: the interpolated vertex normal and tangent (any length), w: the tangent's w. c, of unit length (tracer.js packNormal is the same in TSL) */
export function encode(n, N, T, w = -1) {
 N = unit(N); T = unit(T);
 const B = unit(cross(N, T).map(v => v * w)), d = dot(N, T), a = dot(n, T), b = dot(n, N), k = 1 / Math.max(0.05, 1 - d * d);
 return unit([(a - d * b) * k, dot(n, B), (b - d * a) * k]);
}
export const to8 = c => c.map(v => Math.round((v * 0.5 + 0.5) * 255)), from8 = c => c.map(v => (v / 255) * 2 - 1);
/* what the path tracer makes of it (material.wgsl.js) */
export function decode(c, N, T, w = -1) {
 N = unit(N); T = unit(T);
 const B = unit(cross(N, T).map(v => v * w));
 return unit([0, 1, 2].map(k => T[k] * c[0] + B[k] * c[1] + N[k] * c[2]));
}

/* The normals' memory: they and what the nearest steep atlas takes over 2048 px may have NRM_TEXELS (the tracer copies every texture once more, so 8 bytes a texel in all). maps: [{ n: texels, kind }]; returns for each whether its normal is stored at half the width and height (an average
   of 2 x 2 texels): the two maps of the wide ground always (only what is out of the picture or past 5.2 km wears them), then the largest band, then the largest steep atlas, until the rest fits. */
export const NRM_TEXELS = 40e6, NRM_NEAR = 58e6; /* NRM_NEAR: where a person stands on the ground (nearest band under 30 m): there the colour maps take less than they did, and the snow a few metres off wants its relief at full size */
export const nrmBudget = dmin => (dmin < 30 ? NRM_NEAR : NRM_TEXELS);
export function halves(maps, budget = NRM_TEXELS) {
 budget -= Math.max(0, (maps.find(m => m.kind === 'steep')?.n ?? 0) - 2048 * 2048);
 const h = maps.map(m => m.kind === 'wide'), sum = () => maps.reduce((q, m, i) => q + (h[i] ? m.n / 4 : m.n), 0);
 for (const kind of ['band', 'steep']) for (const [m, i] of maps.map((m, i) => [m, i]).filter(q => q[0].kind === kind).sort((a, b) => b[0].n - a[0].n)) { if (sum() <= budget) break; h[i] = true; }
 return { half: h, texels: sum(), budget };
}
